// Server-side HTTP boundary. No route registration, deployment, default allow or credential.
import {createGroqTransport,permitAllows} from "./groq-transport.mjs";
import {windowMetadata,sessionTokenValid,WAV_BYTES,startMetadata,normalizeLease,sameLeaseAuthority} from "../../extension/tra-opi/relay-client.mjs";
import {validateWav} from "../../extension/tra-opi/engine.mjs";
// Bound application-owned audio bytes; do not accumulate a list of chunks.
function cancelBody(body){try{if(body&&!body.locked)void body.cancel().catch(()=>{});}catch{}}
async function readBody(body,limit,signal,{exact=false}={}){
  if(!body||signal.aborted)throw Error("body");
  const reader=body.getReader(),out=new Uint8Array(limit);let used=0,success=false;
  const cancel=()=>{try{void reader.cancel().catch(()=>{});}catch{}};
  signal.addEventListener("abort",cancel,{once:true});
  try{
    if(signal.aborted)throw Error("cancelled");
    for(;;){
      const {done,value}=await reader.read();
      if(done){if(signal.aborted||exact&&used!==limit)throw Error("body");break;}
      if(!(value instanceof Uint8Array))throw Error("body");
      try{
        if(signal.aborted||value.byteLength>limit-used)throw Error("body");
        out.set(value,used);used+=value.byteLength;
      }finally{value.fill(0);}
    }
    success=true;return out.subarray(0,used);
  }finally{
    signal.removeEventListener("abort",cancel);
    if(!success){out.fill(0);cancel();}
    reader.releaseLock();
  }
}
async function readJson(body,signal){
  const bytes=await readBody(body,4096,signal);
  try{return JSON.parse(new TextDecoder().decode(bytes));}finally{bytes.fill(0);}
}
// No result from an unresponsive policy or credential supplier is accepted
// after the request deadline. Propagate the abort to the supplier as well.
function bounded(signal,fn){
  if(signal.aborted)return Promise.reject(Error("cancelled"));
  return new Promise((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener("abort",abort);reject(Error("cancelled"));};
    signal.addEventListener("abort",abort,{once:true});
    Promise.resolve().then(()=>{if(signal.aborted)throw Error("cancelled");return fn();}).then(
      value=>{signal.removeEventListener("abort",abort);if(signal.aborted)reject(Error("cancelled"));else resolve(value);},
      error=>{signal.removeEventListener("abort",abort);reject(error);});
  });
}
export function createOpiRelayHandler({allowedOrigin,authorizeSession,authorizeStart,commitStart,getCredential,fetchImpl=globalThis.fetch,requestTimeoutMs=25000}){
  if(!/^chrome-extension:\/\/[a-p]{32}$/.test(allowedOrigin)||typeof authorizeSession!=="function"||typeof getCredential!=="function"||!Number.isSafeInteger(requestTimeoutMs)||requestTimeoutMs<1000||requestTimeoutMs>25000)throw Error("relay prerequisites required");
  return async function handle(request){
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(requestTimeoutMs)]);
    const origin=request.headers.get("origin"), cors=origin===allowedOrigin;
    const credential=()=>bounded(signal,()=>getCredential({signal}));
    const authorize=(token,binding)=>bounded(signal,()=>authorizeSession({token,binding,signal,admissionProof:request.headers.get("x-msi-opi-admission")}));
    const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
    if(cors)Object.assign(headers,{"Access-Control-Allow-Origin":allowedOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, content-type, x-msi-opi, x-msi-opi-admission","Access-Control-Expose-Headers":"retry-after"});
    const reply=(status,body,extra={})=>{
      cancelBody(request.body);
      return new Response(body===null?null:JSON.stringify(body),{status,headers:{...headers,...extra,...(body===null?{}:{"Content-Type":"application/json"})}});
    };
    if(!cors)return reply(403,{code:"capture-permission"});
    if(request.method==="OPTIONS")return reply(204,null);
    if(request.method!=="POST")return reply(405,{code:"provider-rejected"},{Allow:"POST, OPTIONS"});
    const bearer=request.headers.get("authorization")||"",token=bearer.startsWith("Bearer ")?bearer.slice(7):"";
    if(!sessionTokenValid(token))return reply(401,{code:"capture-permission"});
    if(request.headers.get("content-type")==="application/json"){
      // Metadata-only session start or exact-window check. No audio read or provider I/O.
      let input;
      try{input=await readJson(request.body,signal);}
      catch{return signal.aborted?reply(403,{code:"capture-permission"}):reply(400,{code:"invalid-window"});}
      if(input?.schema==="msi-opi-window-preflight/v1"){
        let binding;try{binding=Object.freeze(windowMetadata(input.binding));}
        catch{return reply(400,{code:"invalid-window"});}
        let first;
        try{first=await authorize(token,binding);if(signal.aborted||!permitAllows(first,binding))throw Error("permission");}
        catch{return reply(403,{code:"capture-permission"});}
        // A withdrawn dedicated credential blocks audio before it leaves MSI.
        // Configuration inspection is not provider network I/O.
        try{const key=await credential();if(typeof key!=="string"||!key.trim())throw Error("credential");}
        catch{return signal.aborted?reply(403,{code:"capture-permission"}):reply(503,{code:"provider-unavailable"});}
        try{
          const fresh=await authorize(token,binding);
          if(signal.aborted||!permitAllows(fresh,binding)||!permitAllows(first,binding))throw Error("permission");
          return reply(200,{schema:"msi-opi-window-permit/v1",binding,expiresAt:Math.min(first.expiresAt,fresh.expiresAt)});
        }catch{return reply(403,{code:"capture-permission"});}
      }
      if(typeof authorizeStart!=="function")return reply(403,{code:"capture-permission"});
      let binding;
      try{
        if(input?.schema!=="msi-opi-preflight/v1")throw Error("schema");
        binding=startMetadata(input.binding);
      }catch{return reply(400,{code:"invalid-window"});}
      const check=async()=>normalizeLease(await bounded(signal,()=>authorizeStart({token,binding,signal})),binding);
      let first;
      try{first=await check();if(signal.aborted)throw Error("cancelled");}
      catch{return reply(403,{code:"capture-permission"});}
      try{const key=await credential();if(typeof key!=="string"||!key.trim())throw Error("credential");}
      catch{return signal.aborted?reply(403,{code:"capture-permission"}):reply(503,{code:"provider-unavailable"});}
      try{
        const fresh=await check();
        if(signal.aborted||!sameLeaseAuthority(first,fresh))throw Error("revoked");
        const lease={...fresh,expiresAt:Math.min(first.expiresAt,fresh.expiresAt)};
        // The production composition supplies an atomic durable start claim.
        // No positive lease is released before successful claim/readback.
        // Direct low-level historical fixtures may omit this hook; they are
        // not deployment entrypoints and do not prove replay protection.
        if(commitStart!==undefined){
          if(typeof commitStart!=="function")throw Error("start not admitted");
          const proof=await bounded(signal,()=>commitStart({lease,signal}));
          if(typeof proof!=="string"||!/^[0-9a-f]{64}$/.test(proof)||signal.aborted||lease.expiresAt<=Date.now())throw Error("start not admitted");
          const final=await check();
          // The durable claim already fixed lease.expiresAt. Never release
          // a shorter lease with a longer stored admission. If authority
          // contracts during claim, leave it consumed and withhold proof.
          if(signal.aborted||!sameLeaseAuthority(lease,final)||lease.expiresAt<=Date.now()||final.expiresAt<lease.expiresAt)throw Error("revoked after claim");
          return reply(200,{...lease,admissionProof:proof});
        }
        return reply(200,lease);
      }catch{return reply(403,{code:"capture-permission"});}
    }
    let meta;
    try{
      const h=request.headers.get("x-msi-opi")||"";
      if(h.length>1400||request.headers.get("content-type")!=="application/octet-stream")throw Error("invalid");
      meta=Object.freeze(windowMetadata(JSON.parse(h)));
    }catch{return reply(400,{code:"invalid-window"});}
    // Only a trusted server policy may authorize the exact session and source. A browser
    // header, consent Boolean, or language is never proof of authorization.
    const authorizeWindow=async m=>authorize(token,m);
    try{
      const permit=await authorizeWindow(meta);
      if(signal.aborted||!permitAllows(permit,meta))return reply(403,{code:"capture-permission"});
    }catch{return reply(403,{code:"capture-permission"});}
    let wav;
    try{
      const contentLength=request.headers.get("content-length");
      if(contentLength!==null&&Number(contentLength)!==WAV_BYTES)return reply(400,{code:"invalid-window"});
      const bytes=await readBody(request.body,WAV_BYTES,signal,{exact:true});wav=bytes.buffer;
      validateWav(wav);
    }catch{if(wav)new Uint8Array(wav).fill(0);return signal.aborted?reply(403,{code:"capture-permission"}):reply(400,{code:"invalid-window"});}
    try{
      const send=createGroqTransport({authorize:authorizeWindow,getCredential:credential,fetchImpl});
      const result=await bounded(signal,()=>send({...meta,wav},{signal}));
      return reply(200,{...result,callId:meta.callId,tabId:meta.tabId});
    }catch(e){
      if(e?.code==="provider-rate-limit")return reply(429,{code:e.code},{"Retry-After":String(Math.max(1,Math.min(5,Math.ceil((Number(e.retryAfterMs)||500)/1000))))});
      if(signal.aborted||e?.code==="capture-permission"||e?.code==="cancelled")return reply(403,{code:"capture-permission"});
      if(e?.code==="invalid-window")return reply(400,{code:"invalid-window"});
      if(e?.code==="provider-rejected"||e?.code==="provider-response")return reply(422,{code:"provider-rejected"});
      return reply(503,{code:"provider-unavailable"});
    }finally{new Uint8Array(wav).fill(0);}
  };
}
