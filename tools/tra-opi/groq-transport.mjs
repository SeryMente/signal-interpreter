// Trusted server-side adapter only. No runtime activation, no default authorization.
// A deploying owner must provide a verified, per-request authorization and secret supplier.
import { PROFILE, validateWav } from "../../extension/tra-opi/engine.mjs";
import { windowMetadata, readBounded } from "../../extension/tra-opi/relay-client.mjs";
const error=(code,retryAfterMs)=>Object.assign(new Error(code),{code,retryAfterMs});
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
    form.set("file",new Blob([w.wav],{type:"audio/wav"}),"window.wav");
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
      if(typeof s?.text!=="string"||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<0||s.end<=s.start||s.end>6.5)throw error("provider-response");
      const text=s.text.trim();if(!text)continue;
      const startMs=w.startMs+Math.round(s.start*1000),endMs=Math.min(w.endMs,w.startMs+Math.round(s.end*1000));
      // A provider segment starting solely in padding is never silently treated as speech.
      if(startMs>=w.endMs||endMs<=startMs)throw error("provider-response");
      segments.push({startMs,endMs,text,language:typeof data.language==="string"?data.language:"unknown"});
    }
    const normalized=x=>x.trim().replace(/\s+/g," ");
    if(normalized(data.text)!==normalized(segments.map(s=>s.text).join(" ")))throw error("provider-response");
    await check(); // Revocation after provider I/O must also suppress the response.
    return {sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:PROFILE.model,segments};
  };
}
