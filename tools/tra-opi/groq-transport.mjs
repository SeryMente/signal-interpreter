// Trusted server-side adapter only. No runtime activation, no default authorization.
// A deploying owner must provide a verified, per-request authorization and secret supplier.
import { PROFILE, validateWav } from "../../extension/tra-opi/engine.mjs";
import { windowMetadata, readBounded } from "../../extension/tra-opi/relay-client.mjs";
const error=(code,retryAfterMs)=>Object.assign(new Error(code),{code,retryAfterMs});
// R30: the identical EN waveform recovered negation when moved 350 ms
// from the start. Add provider-only silence; never discard captured samples,
// delay capture, change the logical window, or modify the authorized WAV.
export const PROVIDER_LEAD_MS=350;
const LEAD_BYTES=PROFILE.sampleRate*2*PROVIDER_LEAD_MS/1000;
const PROVIDER_WINDOW_MS=PROFILE.windowMs+PROVIDER_LEAD_MS;
function providerWav(wav){
  const header=wav.slice(0,44),v=new DataView(header);
  v.setUint32(4,wav.byteLength+LEAD_BYTES-8,true);
  v.setUint32(40,wav.byteLength-44+LEAD_BYTES,true);
  // Blob takes its own snapshot; do not create an additional full PCM buffer.
  return new Blob([header,new Uint8Array(LEAD_BYTES),new Uint8Array(wav,44)],{type:"audio/wav"});
}
function cancelBody(body){try{if(body&&!body.locked)void body.cancel().catch(()=>{});}catch{}}
// A trusted server authorization must attest the exact current binding, not
// merely return a generic approval boolean. Expiry is checked on every use.
export function permitAllows(permit,meta,now=Date.now()){
  const b=permit?.binding;
  return !!(permit&&b&&permit.captureAuthorized===true&&permit.providerAuthorized===true&&
    permit.processingAuthorized===true&&permit.zeroDataRetention===true&&permit.quotaConfirmed===true&&
    Number.isFinite(permit.expiresAt)&&permit.expiresAt>now&&
    b.sessionId===meta.sessionId&&b.callId===meta.callId&&b.tabId===meta.tabId&&b.source===meta.source&&b.sequence===meta.sequence&&b.startMs===meta.startMs&&b.endMs===meta.endMs);
}
export function createGroqTransport({getCredential,authorize,fetchImpl=globalThis.fetch}){
  if(typeof getCredential!=="function"||typeof authorize!=="function"||typeof fetchImpl!=="function")throw new Error("secure transport prerequisites required");
  return async (w,{signal}={})=>{
    if(signal?.aborted)throw error("cancelled");
    const meta=Object.freeze(windowMetadata(w));validateWav(w.wav);
    async function check(){
      if(signal?.aborted)throw error("cancelled");
      let permit;try{permit=await authorize(meta);}catch{throw error("capture-permission");}
      if(signal?.aborted)throw error("cancelled");
      if(!permitAllows(permit,meta))throw error("capture-permission");
    }
    await check();
    let key;try{key=await getCredential();}catch{throw error("provider-rejected");}
    if(typeof key!=="string"||!key.trim())throw error("provider-rejected");
    // The policy may have changed while obtaining the secret.
    await check();
    const form=new FormData();
    form.set("file",providerWav(w.wav),"window.wav");
    form.set("model",PROFILE.model);form.set("temperature","0");form.set("response_format","verbose_json");form.append("timestamp_granularities[]","segment");
    // Match the literal, automatic-language Dialogo profile: no prompt, no translation.
    let response;
    try{response=await fetchImpl("https://api.groq.com/openai/v1/audio/transcriptions",{method:"POST",headers:{Authorization:"Bearer "+key},body:form,signal,cache:"no-store",redirect:"error"});}
    catch{throw error(signal?.aborted?"cancelled":"provider-unavailable");}
    if(signal?.aborted){cancelBody(response.body);throw error("cancelled");}
    if(!response.ok){
      cancelBody(response.body);
      if(response.status===429){let h=response.headers.get("retry-after");let n=Number(h);throw error("provider-rate-limit",h?(Number.isFinite(n)?n*1000:Math.max(0,Date.parse(h)-Date.now())):500);}
      throw error(response.status>=500||response.status===408?"provider-unavailable":"provider-rejected");
    }
    let bytes,data;
    try{bytes=await readBounded(response.body,256*1024,signal);data=JSON.parse(new TextDecoder().decode(bytes));}
    catch{throw error(signal?.aborted?"cancelled":"provider-response");}
    finally{bytes?.fill(0);}
    if(signal?.aborted)throw error("cancelled");
    if(!data||!Array.isArray(data.segments)||typeof data.text!=="string"||data.model&&data.model!==PROFILE.model)throw error("provider-response");
    const segments=[];
    for(const s of data.segments){
      if(typeof s?.text!=="string"||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<=s.start||s.end>PROVIDER_WINDOW_MS/1000)throw error("provider-response");
      const text=s.text.trim();if(!text)continue;
      // Convert provider time back to the original authorized capture timeline.
      // A segment spanning the prefix is clipped to capture start; text wholly
      // inside either padding region is invalid, not invented at a boundary.
      const startMs=w.startMs+Math.max(0,Math.round(s.start*1000)-PROVIDER_LEAD_MS);
      const endMs=Math.min(w.endMs,w.startMs+Math.round(s.end*1000)-PROVIDER_LEAD_MS);
      if(startMs>=w.endMs||endMs<=startMs)throw error("provider-response");
      segments.push({startMs,endMs,text,language:typeof data.language==="string"?data.language:"unknown"});
    }
    const normalized=x=>x.trim().replace(/\s+/g," ");
    if(normalized(data.text)!==normalized(segments.map(s=>s.text).join(" ")))throw error("provider-response");
    await check(); // Revocation after provider I/O must also suppress the response.
    return {sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:PROFILE.model,segments};
  };
}
