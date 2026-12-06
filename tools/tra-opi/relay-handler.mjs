// Server-side HTTP boundary. No route registration, deployment, default allow or credential.
import {createGroqTransport,permitAllows} from "./groq-transport.mjs";
import {windowMetadata,sessionTokenValid,WAV_BYTES,readBounded,startMetadata,normalizeLease,sameLeaseAuthority} from "../../extension/tra-opi/relay-client.mjs";
import {validateWav} from "../../extension/tra-opi/engine.mjs";
export function createOpiRelayHandler({allowedOrigin,authorizeSession,authorizeStart,getCredential,fetchImpl=globalThis.fetch}){
  if(!/^chrome-extension:\/\/[a-p]{32}$/.test(allowedOrigin)||typeof authorizeSession!=="function"||typeof getCredential!=="function")throw Error("relay prerequisites required");
  return async function handle(request){
    const origin=request.headers.get("origin"), cors=origin===allowedOrigin;
    const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin"};
    if(cors)Object.assign(headers,{"Access-Control-Allow-Origin":allowedOrigin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, content-type, x-msi-opi","Access-Control-Expose-Headers":"retry-after"});
    const reply=(status,body,extra={})=>new Response(body===null?null:JSON.stringify(body),{status,headers:{...headers,...extra,...(body===null?{}:{"Content-Type":"application/json"})}});
    if(!cors)return reply(403,{code:"capture-permission"});
    if(request.method==="OPTIONS")return reply(204,null);
    if(request.method!=="POST")return reply(405,{code:"provider-rejected"},{Allow:"POST, OPTIONS"});
    const bearer=request.headers.get("authorization")||"",token=bearer.startsWith("Bearer ")?bearer.slice(7):"";
    if(!sessionTokenValid(token))return reply(401,{code:"capture-permission"});
    if(request.headers.get("content-type")==="application/json"){
      // Metadata-only session start or exact-window check. No audio read or provider I/O.
      let input;
      try{input=JSON.parse(new TextDecoder().decode(await readBounded(request.body,4096)));}
      catch{return reply(400,{code:"invalid-window"});}
      if(input?.schema==="msi-opi-window-preflight/v1"){
        let binding;try{binding=Object.freeze(windowMetadata(input.binding));}
        catch{return reply(400,{code:"invalid-window"});}
        try{
          const permit=await authorizeSession({token,binding,signal:request.signal});
          if(request.signal.aborted||!permitAllows(permit,binding))return reply(403,{code:"capture-permission"});
          return reply(200,{schema:"msi-opi-window-permit/v1",binding,expiresAt:permit.expiresAt});
        }catch{return reply(403,{code:"capture-permission"});}
      }
      if(typeof authorizeStart!=="function")return reply(403,{code:"capture-permission"});
      let binding;
      try{
        if(input?.schema!=="msi-opi-preflight/v1")throw Error("schema");
        binding=startMetadata(input.binding);
      }catch{return reply(400,{code:"invalid-window"});}
      const check=async()=>normalizeLease(await authorizeStart({token,binding,signal:request.signal}),binding);
      let first;
      try{first=await check();if(request.signal.aborted)throw Error("cancelled");}
      catch{return reply(403,{code:"capture-permission"});}
      try{const key=await getCredential();if(typeof key!=="string"||!key.trim())throw Error("credential");}
      catch{return reply(503,{code:"provider-unavailable"});}
      try{
        const fresh=await check();
        if(request.signal.aborted||!sameLeaseAuthority(first,fresh))throw Error("revoked");
        return reply(200,{...fresh,expiresAt:Math.min(first.expiresAt,fresh.expiresAt)});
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
    const authorize=async m=>authorizeSession({token,binding:m,signal:request.signal});
    try{
      const permit=await authorize(meta);
      if(request.signal.aborted||!permitAllows(permit,meta))return reply(403,{code:"capture-permission"});
    }catch{return reply(403,{code:"capture-permission"});}
    let wav;
    try{
      const contentLength=request.headers.get("content-length");
      if(contentLength!==null&&Number(contentLength)!==WAV_BYTES)return reply(400,{code:"invalid-window"});
      const bytes=await readBounded(request.body,WAV_BYTES);wav=bytes.buffer;
      validateWav(wav);
    }catch{if(wav)new Uint8Array(wav).fill(0);return reply(400,{code:"invalid-window"});}
    try{
      const send=createGroqTransport({authorize,getCredential,fetchImpl});
      const result=await send({...meta,wav},{signal:request.signal});
      return reply(200,{...result,callId:meta.callId,tabId:meta.tabId});
    }catch(e){
      if(e?.code==="provider-rate-limit")return reply(429,{code:e.code},{"Retry-After":String(Math.max(1,Math.min(5,Math.ceil((Number(e.retryAfterMs)||500)/1000))))});
      if(e?.code==="capture-permission"||e?.code==="cancelled")return reply(403,{code:"capture-permission"});
      if(e?.code==="invalid-window")return reply(400,{code:"invalid-window"});
      if(e?.code==="provider-rejected"||e?.code==="provider-response")return reply(422,{code:"provider-rejected"});
      return reply(503,{code:"provider-unavailable"});
    }finally{new Uint8Array(wav).fill(0);}
  };
}
