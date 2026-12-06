import {PROFILE,validateWav} from "./engine.mjs";
const fail=code=>Object.assign(new Error(code),{code});
export const WAV_BYTES=44+PROFILE.frames*2;
export function windowMetadata(w){
  const id=x=>typeof x==="string"&&x.length>0&&x.length<=160;
  const int=Number.isSafeInteger;
  if(!w||!id(w.sessionId)||!id(w.callId)||!id(w.source)||!int(w.tabId)||w.tabId<0||!int(w.sequence)||w.sequence<1||!int(w.startMs)||!int(w.endMs)||w.startMs<0||w.endMs<=w.startMs||w.endMs-w.startMs>PROFILE.windowMs)throw fail("invalid-window");
  const {sessionId,callId,tabId,source,sequence,startMs,endMs}=w;
  return {sessionId,callId,tabId,source,sequence,startMs,endMs};
}
export function sessionTokenValid(token){return typeof token==="string"&&token.length>=16&&token.length<=2048&&/^[A-Za-z0-9._~-]+$/.test(token);}
export async function readBounded(body,max){
  if(!body||typeof body.getReader!=="function")throw fail("provider-response");
  const reader=body.getReader(),chunks=[];let size=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>max){await reader.cancel().catch(()=>{});throw fail("provider-response");}chunks.push(value);}
    const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength;}return out;
  }finally{reader.releaseLock();}
}
export function createRelayClient({endpoint,getSessionToken,fetchImpl=globalThis.fetch}){
  const url=new URL(endpoint);
  if(url.protocol!=="https:"||url.username||url.password||url.hash||url.search||typeof getSessionToken!=="function"||typeof fetchImpl!=="function")throw fail("capture-permission");
  return async(w,{signal}={})=>{
    const meta=windowMetadata(w);validateWav(w.wav);
    if(signal?.aborted)throw fail("cancelled");
    let token;try{token=await getSessionToken(Object.freeze({...meta}));}catch{throw fail("capture-permission");}
    if(!sessionTokenValid(token))throw fail("capture-permission");
    if(signal?.aborted)throw fail("cancelled");
    let response;
    try{response=await fetchImpl(url.href,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/octet-stream","X-MSI-OPI":JSON.stringify(meta)},body:w.wav,signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"});}
    catch{throw fail(signal?.aborted?"cancelled":"provider-unavailable");}
    if(signal?.aborted)throw fail("cancelled");
    if(!response.ok){
      if(response.status===429){const e=fail("provider-rate-limit");e.retryAfterMs=Math.max(100,Math.min(5000,(Number(response.headers.get("retry-after"))||.5)*1000));throw e;}
      throw fail(response.status===401||response.status===403?"capture-permission":response.status>=500?"provider-unavailable":"provider-rejected");
    }
    let data;try{data=JSON.parse(new TextDecoder().decode(await readBounded(response.body,256*1024)));}catch{throw fail(signal?.aborted?"cancelled":"provider-response");}
    if(signal?.aborted)throw fail("cancelled");
    if(data?.callId!==meta.callId||data?.tabId!==meta.tabId||data?.sessionId!==meta.sessionId||data?.source!==meta.source||data?.sequence!==meta.sequence||data?.model!==PROFILE.model||!Array.isArray(data.segments))throw fail("provider-response");
    return data;
  };
}
