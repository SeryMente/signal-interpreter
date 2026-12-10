// Server-only composition. Requires an independently authorized, durable,
// shared atomic admission store. Never use an in-process Map in production.
import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {createOpiGrantAuthority} from "./grant-authority.mjs";
import {createOpiRelayHandler} from "./relay-handler.mjs";
import {MAX_GRANT_LIFETIME_MS} from "../../extension/tra-opi/relay-client.mjs";
const denied=()=>Object.assign(Error("capture-permission"),{code:"capture-permission"});
export function createOpiRelayService({endpoint,allowedOrigin,signingKey,readAuthority,getCredential,fetchImpl,admissionStore,requestTimeoutMs=25000,maxLifetimeMs=MAX_GRANT_LIFETIME_MS}={}){
 let url;try{url=new URL(endpoint)}catch{throw denied()}
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||
    url.pathname==="/"||!/^chrome-extension:\/\/[a-p]{32}$/.test(allowedOrigin)||
    typeof readAuthority!=="function"||typeof getCredential!=="function"||typeof fetchImpl!=="function"||
    typeof admissionStore?.claimStart!=="function"||typeof admissionStore?.readStarted!=="function")throw denied();
 const authority=createOpiGrantAuthority({signingKey,readAuthority,maxLifetimeMs});
 const key=Buffer.from(signingKey);
 // Key the claim by signed session identity, not bearer spelling. Do not
 // store the bearer, call/document/track identifiers, text or audio.
 const admissionId=sessionId=>createHmac("sha256",key).update("msi-opi-admission/v1\0").update(sessionId).digest("hex");
 const validProof=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
 const proofDigest=(id,proof)=>createHmac("sha256",key).update("msi-opi-admission-proof/v1\0").update(id).update("\0").update(proof).digest("hex");
 const matches=(a,b)=>!!a&&a.id===b.id&&a.proofDigest===b.proofDigest&&a.expiresAt===b.expiresAt&&a.retainUntil===b.retainUntil;
 async function commitStart({lease,signal}){
   if(signal?.aborted||lease.expiresAt<=Date.now())return false;
   // Retain the consumed tombstone for the entire possible signed-token
   // lifetime, even if a subsequent policy check shortened the lease.
   const id=admissionId(lease.sessionId),proof=randomBytes(32).toString("hex");
   const record=Object.freeze({id,proofDigest:proofDigest(id,proof),expiresAt:lease.expiresAt,retainUntil:Date.now()+MAX_GRANT_LIFETIME_MS});
   if(await admissionStore.claimStart(record,{signal})!==true)return null;
   if(signal?.aborted)return null;
   const read=await admissionStore.readStarted(record.id,{signal});
   // The old bearer alone cannot authorize windows after ambiguous readback.
   return !signal?.aborted&&record.expiresAt>Date.now()&&matches(read,record)?proof:null;
 }
 async function authorizeSession(args){
   // Verify the signed grant before accessing the durable store. Inspect
   // is NOT live authority; fresh policy must be read AFTER the store.
   if(!validProof(args.admissionProof)||args.signal?.aborted)return null;
   const inspected=authority.inspectWindowGrant(args);
   if(!inspected||args.signal?.aborted)return null;
   const id=admissionId(inspected.sessionId);
   const record=await admissionStore.readStarted(id,{signal:args.signal});
   if(args.signal?.aborted||record?.id!==id||!Number.isFinite(record.expiresAt)||
      !Number.isFinite(record.retainUntil)||record.retainUntil<record.expiresAt||
      record.expiresAt<=Date.now()||record.retainUntil<=Date.now()||!validProof(record.proofDigest))return null;
   if(!timingSafeEqual(Buffer.from(record.proofDigest,"hex"),Buffer.from(proofDigest(id,args.admissionProof),"hex")))return null;
   const admittedUntil=Math.min(inspected.expiresAt,record.expiresAt);
   // One live policy lookup per authorization as before, now after the
   // asynchronous storage read so revocation during that read cannot pass.
   const permit=await authority.authorizeSession(args);
   if(!permit||args.signal?.aborted||admittedUntil<=Date.now()||permit.expiresAt<=Date.now())return null;
   return {...permit,expiresAt:Math.min(permit.expiresAt,admittedUntil)};
 }
 const relay=createOpiRelayHandler({allowedOrigin,authorizeStart:authority.authorizeStart,
   commitStart,authorizeSession,getCredential,fetchImpl,requestTimeoutMs});
 async function handle(request){
   let current;try{current=new URL(request.url)}catch{}
   if(!current||current.href!==url.href){
     try{if(request.body&&!request.body.locked)void request.body.cancel().catch(()=>{})}catch{}
     return new Response(null,{status:404,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
   }
   return relay(request);
 }
 // Private issuer, never an HTTP grant-issue route.
 return Object.freeze({handle,issueGrant:(binding,options)=>authority.issueGrant(binding,options)});
}
