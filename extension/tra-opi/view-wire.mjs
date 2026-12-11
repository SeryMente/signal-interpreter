// TRA R04 C03: independent erasure and view lifecycle. No Chrome APIs, media,
// provider authority, storage or automatic retries. The trusted adapter must
// bind each port to an exact claimed extension document and verify erasure.
const keys=["callId","tabId","documentId","callStartedAt","sessionId","generation"];
const valid=b=>!!b&&["callId","documentId","callStartedAt","sessionId"].every(k=>typeof b[k]==="string"&&b[k].length>0&&b[k].length<=200)&&Number.isSafeInteger(b.tabId)&&b.tabId>=0&&Number.isSafeInteger(b.generation)&&b.generation>=1&&Number.isFinite(Date.parse(b.callStartedAt));
export const equalViewBinding=(a,b)=>valid(a)&&valid(b)&&keys.every(k=>a[k]===b[k]);
const tokenOk=t=>typeof t==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(t);
const kindMode={EMBEDDED:"EMBEBIDO",TAB:"PESTANA"};
export function createOpiWireProducer({owner,authorizeClaim,nonceFactory=()=>crypto.randomUUID().replace(/-/g,""),onCleanup=()=>{},setTimer=setTimeout,clearTimer=clearTimeout}={}){
 if(!owner||typeof owner.attach!=="function"||typeof authorizeClaim!=="function"||typeof nonceFactory!=="function")throw Error("wire-authority-required");
 const views=new Map();
 const pending=new Map();
 function cleanup(){return Object.freeze({stage:pending.size?"VIEW_ERASURE_UNVERIFIED":"VIEW_ERASURE_CLEAR",pending:pending.size})}
 function report(){try{onCleanup(cleanup())}catch{}}
 function connect({binding,viewToken,kind,identity,send,purge,verifyErasure,proof}={}){
   if(!valid(binding)||!tokenOk(viewToken)||!kindMode[kind]||views.size>=2||views.has(viewToken)||pending.has(viewToken)||pending.size||typeof send!=="function"||typeof purge!=="function")return null;
   let authorized=false;try{authorized=authorizeClaim({binding,viewToken,kind,identity,proof})===true}catch{}
   if(!authorized)return null;
   const b=Object.freeze(Object.fromEntries(keys.map(k=>[k,binding[k]])));
   let handle=null,attached=false,closed=false,committed=false,firstReady=false,pendingAck=null,emitting=false,closing=false,disconnected=false,closeTimer=null;
   let erasing=false,verified=false,nonce=null,eraseTimer=null;
   function envelope(type,more={}){return {type,binding:b,viewToken,generation:b.generation,...more}}
   function transmit(type,more){try{return send(envelope(type,more))!==false}catch{return false}}
   function verifyLocal(){try{return purge()===true}catch{return false}}
   function markVerified(){
     if(verified)return true;verified=true;clearTimer(eraseTimer);eraseTimer=null;pending.delete(viewToken);if(closed)cleanupViews.delete(viewToken);report();return true
   }
   function attest(receipt){
     if(!erasing||verified||typeof verifyErasure!=="function"||!receipt||receipt.nonce!==nonce)return false;
     // The callback is bound to the actual port/document by the integration;
     // neither a bare receipt nor a token supplied by a page is authority.
     try{if(verifyErasure(receipt,{binding:b,viewToken,kind,identity})!==true)return false}catch{return false}
     return markVerified()
   }
   function beginErase(){
     if(erasing)return verified;
     erasing=true;clearTimeout(closeTimer);
     // Prevent any late snapshot or role action before asking the view to erase.
     if(handle&&!closed)handle.suspend(proof);
     if(verifyLocal())return markVerified();
     try{nonce=nonceFactory()}catch{nonce=null}
     // Retain only a technical cleanup record. No transcript, audio or grant.
     pending.set(viewToken,Object.freeze({binding:b,viewToken,kind}));report();
     if(tokenOk(nonce)&&typeof verifyErasure==="function")transmit("purge",{nonce});
     // Old adapters may clear synchronously on detached; a sent message alone
     // never verifies erasure.
     else transmit("detached");
     if(!verified&&verifyLocal())markVerified();
     if(!verified&&!closed)eraseTimer=setTimer(()=>{eraseTimer=null;if(!closed&&!verified)handle?.disconnect()},8000);
     return verified
   }
   function clear(){
     if(closed)return verified||(verifyLocal()&&markVerified());
     closed=true;clearTimeout(closeTimer);clearTimer(eraseTimer);eraseTimer=null;
     const ok=beginErase();
     views.delete(viewToken);
     if(verified)transmit("detached");
     // Retain a bounded cleanup-only capability even after capture is stopped.
     // Do not let a second clear upgrade an unverified receipt to success.
     if(!ok&&!verified){cleanupViews.set(viewToken,view)}
     else cleanupViews.delete(viewToken);
     return ok||verified
   }
   function ack(n){
     if(closed||erasing||!Number.isSafeInteger(n)||n<1)return false;
     if(!handle&&emitting){pendingAck=n;return true}
     if(!handle||!handle.ack(n))return false;
     if(!firstReady&&handle.ready()){firstReady=true;return transmit("view-ready",{sequence:n})}
     return true;
   }
   function expectClose(){
     if(closed||!handle)return false;if(erasing)return verified;
     if(closing)return true;closing=true;
     closeTimer=setTimeout(()=>{if(!closed&&closing&&!erasing)handle.disconnect()},8000);return true
   }
   function receive(m){
     if(!equalViewBinding(m?.binding,b)||m.viewToken!==viewToken||m.generation!==b.generation)return false;
     // The only command accepted after revocation is a matching erasure receipt.
     if(m.op==="purged"){
       if(!attest(m))return false;
       if(closed){cleanupViews.delete(viewToken);transmit("detached")}
       return true
     }
     if(closed||erasing)return false;
     if(m.op==="attach"){
       if(attached||m.kind!==kind)return false;
       attached=true;emitting=true;
       const a=owner.attach({binding:b,mode:kindMode[kind],proof,deliver:packet=>{
         if(erasing||closed)return false;
         return closing&&disconnected?true:transmit("snapshot",{sequence:packet.sequence,snapshot:packet.snapshot})
       },purge:clear});
       emitting=false;
       if(!a.ok){clear();return false}
       handle=a.handle;
       if(pendingAck!==null){const n=pendingAck;pendingAck=null;if(!ack(n)){handle.rollback(proof);clear();return false}}
       return true;
     }
     if(m.op==="ack")return ack(m.sequence);
     if(!handle)return false;
     if(m.op==="detach"){
       if(kind==="TAB"&&committed)return expectClose();
       return committed?handle.detach(proof):handle.rollback(proof);
     }
     return false;
   }
   const view=Object.freeze({
     receive,
     ready:()=>!closed&&!erasing&&firstReady&&handle?.ready()===true,
     commit(p){if(closed||erasing||!firstReady||!handle||pending.size||[...views.values()].some(x=>x!==view&&x.requiresErasure()&&!x.erasureVerified()))return false;const r=handle.commit(p);if(r.ok)committed=true;return r.ok===true},
     rollback(p){return !closed&&!!handle&&handle.rollback(p)===true},
     // Called by trusted coordinator AFTER new view is ready or explicit close.
     // Separate from physical removal: no tabs API and no AC guard here.
     requestErasure(p){
       if(closed||!handle||!handle.suspend(p))return false;
       beginErase();return true
     },
     matches:binding=>equalViewBinding(b,binding),
     requiresErasure:()=>!closed&&committed&&typeof verifyErasure==="function",
     erasureVerified:()=>verified,
     // Allowed only through adapter's exact cleanup authorization. A receipt
     // for physical removal is verified through the injected purge callback.
     verifyRemoval(){
       if(!erasing||!verifyLocal())return false;
       markVerified();if(closed)cleanupViews.delete(viewToken);return true
     },
     confirmedClose(p){if(closed)return verified;if(!handle){clear();return verified}return committed?handle.detach(p):handle.rollback(p)},
     expectClose,
     cancelClose(){if(closed||erasing||!closing)return false;closing=false;clearTimeout(closeTimer);if(disconnected){handle?.disconnect();return false}return true},
     disconnect(){if(closed)return;disconnected=true;if(erasing||closing)return;if(handle)handle.disconnect();else clear()},
     assign(id,role,p){return !closed&&!erasing&&committed&&!!handle&&handle.assign(id,role,p)===true}
   });
   views.set(viewToken,view);return view;
 }
 const cleanupViews=new Map();
 return Object.freeze({connect,get:token=>views.get(token)||cleanupViews.get(token)||null,hasPendingErasure:()=>pending.size>0,getCleanup:cleanup});
}

// Adapter for the exact OVE C02 view client. It intercepts only the erasure
// control, clears the actual renderer synchronously, and keeps the port alive
// to acknowledge erasure independently of Chrome tab removal. No capture API.
export function createErasureAwareTransport({binding,viewToken,transport,renderer}={}){
 if(!valid(binding)||!tokenOk(viewToken)||typeof transport?.send!=="function"||typeof transport?.subscribe!=="function"||typeof renderer?.clear!=="function")throw Error("erasure-client-contract");
 const b=Object.freeze(Object.fromEntries(keys.map(k=>[k,binding[k]])));
 let erased=false,disposed=false,subscribed=false,nonce=null,release=null;
 function send(m){
   if(disposed||!equalViewBinding(m?.binding,b)||m.viewToken!==viewToken||m.generation!==b.generation)return false;
   if(m.op==="purged"||erased&&m.op!=="detach")return false;
   try{return transport.send(m)!==false}catch{return false}
 }
 function subscribe(listener){
   if(subscribed||disposed||typeof listener!=="function")throw Error("erasure-subscription");
   subscribed=true;
   release=transport.subscribe(m=>{
     if(disposed)return;
     const same=equalViewBinding(m?.binding,b)&&m.viewToken===viewToken&&m.generation===b.generation;
     if(!same){listener(m);return}
     if(m.type==="purge"){
       if(!tokenOk(m.nonce)||nonce&&nonce!==m.nonce)return;
       erased=true;nonce=m.nonce;
       let ok=false;try{ok=renderer.clear()===true}catch{}
       if(!ok)return;
       // Only this trusted renderer path can generate the acknowledgement.
       try{transport.send({op:"purged",binding:b,viewToken,generation:b.generation,nonce})}catch{}
       return
     }
     if(erased&&m.type==="snapshot")return;
     listener(m)
   });
   return ()=>{try{release?.()}catch{}release=null}
 }
 function close(){if(disposed)return;disposed=true;erased=true;try{renderer.clear()}catch{}try{release?.()}catch{}try{transport.close?.()}catch{}}
 return Object.freeze({send,subscribe,onDisconnect:typeof transport.onDisconnect==="function"?fn=>transport.onDisconnect(fn):undefined,close,isErased:()=>erased})
}
