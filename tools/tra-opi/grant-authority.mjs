// Server-only capability issuer/validator. No default trust, persistence or public issue endpoint.
import {createHmac,timingSafeEqual,randomUUID} from "node:crypto";
import {startMetadata,normalizeLease,sameLeaseAuthority,sessionTokenValid,windowMetadata,MAX_GRANT_LIFETIME_MS} from "../../extension/tra-opi/relay-client.mjs";
const deny=()=>Object.assign(Error("capture-permission"),{code:"capture-permission"});
export function createOpiGrantAuthority({signingKey,readAuthority,now=Date.now,maxLifetimeMs=MAX_GRANT_LIFETIME_MS}){
  if(!(signingKey instanceof Uint8Array)||signingKey.byteLength<32||typeof readAuthority!=="function"||
    typeof now!=="function"||!Number.isSafeInteger(maxLifetimeMs)||maxLifetimeMs<1000||maxLifetimeMs>MAX_GRANT_LIFETIME_MS)throw Error("trusted authority prerequisites required");
  const key=Buffer.from(signingKey);
  const sign=body=>createHmac("sha256",key).update(body).digest();
  function checkSignal(signal){if(signal?.aborted)throw deny();}
  function unpack(token){
    if(!sessionTokenValid(token)||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))throw deny();
    const [body,signature]=token.split(".");
    const actual=Buffer.from(signature,"base64url"),expected=sign(body);
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw deny();
    let p;try{p=JSON.parse(Buffer.from(body,"base64url").toString("utf8"));}catch{throw deny();}
    if(p?.schema!=="msi-opi-grant/v1"||!Number.isFinite(p.issuedAt)||p.issuedAt>now()||
      p.lease?.expiresAt>p.issuedAt+maxLifetimeMs)throw deny();
    return normalizeLease(p.lease,p.lease?.binding,now());
  }
  async function current(phase,binding,sessionId,signal,window){
    checkSignal(signal);
    let value;try{value=await readAuthority({phase,binding,sessionId,window,signal});}catch{throw deny();}
    checkSignal(signal);
    // readAuthority is a separately trusted source of proof, not a function
    // that merely echoes the request or the signed capability.
    return normalizeLease({...value,sessionId},binding,now());
  }
  async function issueGrant(request,{signal,ttlMs=maxLifetimeMs}={}){
    const binding=startMetadata(request);
    if(!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>maxLifetimeMs)throw deny();
    const sessionId=randomUUID(),issuedAt=now();
    const verified=await current("issue",binding,sessionId,signal);
    const lease={...verified,expiresAt:Math.min(verified.expiresAt,issuedAt+ttlMs)};
    normalizeLease(lease,binding,now());
    const body=Buffer.from(JSON.stringify({schema:"msi-opi-grant/v1",issuedAt,lease})).toString("base64url");
    const token=body+"."+sign(body).toString("base64url");
    if(!sessionTokenValid(token))throw deny();
    return {token,expiresAt:lease.expiresAt,sessionId};
  }
  async function refresh(token,binding,phase,signal,window){
    const prior=unpack(token);
    normalizeLease(prior,binding,now());
    const fresh=await current(phase,binding,prior.sessionId,signal,window);
    if(!sameLeaseAuthority(prior,fresh))throw deny();
    return normalizeLease({...fresh,expiresAt:Math.min(prior.expiresAt,fresh.expiresAt)},binding,now());
  }
  async function authorizeStart({token,binding,signal}){
    try{return await refresh(token,startMetadata(binding),"start",signal);}catch{return null;}
  }
  function verifiedWindow({token,binding,signal}){
    checkSignal(signal);
    const meta=windowMetadata(binding),prior=unpack(token);
    if(prior.sessionId!==meta.sessionId||prior.binding.callId!==meta.callId||prior.binding.tabId!==meta.tabId||
      !prior.sources.some(s=>s.id===meta.source))throw deny();
    return {meta,prior};
  }
  // Signature and binding inspection only. NOT current processing authority.
  // Server composition uses this before its durable read, then obtains
  // independent live policy once, after that asynchronous boundary.
  function inspectWindowGrant(args){
    try{const {prior}=verifiedWindow(args);return Object.freeze({sessionId:prior.sessionId,expiresAt:prior.expiresAt});}catch{return null;}
  }
  async function authorizeSession({token,binding,signal}){
    try{
      const {meta,prior}=verifiedWindow({token,binding,signal});
      const lease=await refresh(token,prior.binding,"window",signal,meta);
      return {binding:meta,expiresAt:lease.expiresAt,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,
        zeroDataRetention:true,quotaConfirmed:true};
    }catch{return null;}
  }
  return Object.freeze({issueGrant,authorizeStart,authorizeSession,inspectWindowGrant});
}
