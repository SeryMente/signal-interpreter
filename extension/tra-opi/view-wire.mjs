// TRA R04 wire producer: read-only views. The adapter must authenticate the
// actual Chrome port/document and a claimed token before authorizing a view.
const keys=["callId","tabId","documentId","callStartedAt","sessionId","generation"];
export const equalViewBinding=(a,b)=>!!a&&!!b&&keys.every(k=>a[k]===b[k])&&Number.isSafeInteger(a.generation)&&a.generation>0;
const valid=b=>!!b&&["callId","documentId","callStartedAt","sessionId"].every(k=>typeof b[k]==="string"&&b[k].length>0&&b[k].length<=200)&&Number.isSafeInteger(b.tabId)&&b.tabId>=0&&Number.isSafeInteger(b.generation)&&b.generation>=1&&Number.isFinite(Date.parse(b.callStartedAt));
const tokenOk=t=>typeof t==="string"&&/^[A-Za-z0-9_-]{16,128}$/.test(t);
const kindMode={EMBEDDED:"EMBEBIDO",TAB:"PESTANA"};
export function createOpiWireProducer({owner,authorizeClaim}={}){
 if(!owner||typeof owner.attach!=="function"||typeof authorizeClaim!=="function")throw Error("wire-authority-required");
 const views=new Map();
 function connect({binding,viewToken,kind,identity,send,purge,proof}={}){
   if(!valid(binding)||!tokenOk(viewToken)||!kindMode[kind]||views.size>=2||views.has(viewToken)||typeof send!=="function"||typeof purge!=="function")return null;
   // A token, URL, or envelope is not proof; authenticate the transport in the adapter.
   let authorized=false;try{authorized=authorizeClaim({binding,viewToken,kind,identity,proof})===true}catch{}
   if(!authorized)return null;
   const b=Object.freeze(Object.fromEntries(keys.map(k=>[k,binding[k]])));
   let handle=null,attached=false,closed=false,committed=false,firstReady=false,pendingAck=null,emitting=false,closing=false,disconnected=false,closeTimer=null;
   function envelope(type,more={}){return {type,binding:b,viewToken,generation:b.generation,...more}}
   function transmit(type,more){try{return send(envelope(type,more))!==false}catch{return false}}
   function clear(){
     if(closed)return true;
     closed=true;clearTimeout(closeTimer);views.delete(viewToken);
     transmit("detached");
     // The adapter must attest local DOM erasure or exact owned-tab removal.
     // A sent IPC message alone is NOT an erasure receipt.
     try{return purge()===true}catch{return false}
   }
   function ack(n){
     if(closed||!Number.isSafeInteger(n)||n<1)return false;
     if(!handle&&emitting){pendingAck=n;return true}
     if(!handle||!handle.ack(n))return false;
     if(!firstReady&&handle.ready()){firstReady=true;return transmit("view-ready",{sequence:n})}
     return true;
   }
   function expectClose(){
     if(closed||!handle)return false;if(closing)return true;closing=true;
     closeTimer=setTimeout(()=>{if(!closed&&closing)handle.disconnect()},8000);return true;
   }
   function receive(m){
     if(closed||!equalViewBinding(m?.binding,b)||m.viewToken!==viewToken||m.generation!==b.generation)return false;
     if(m.op==="attach"){
       if(attached||m.kind!==kind)return false;
       attached=true;emitting=true;
       const a=owner.attach({binding:b,mode:kindMode[kind],proof,deliver:packet=>closing&&disconnected?true:transmit("snapshot",{sequence:packet.sequence,snapshot:packet.snapshot}),purge:clear});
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
       const ok=committed?handle.detach(proof):handle.rollback(proof);
       // During handoff the coordinator decides which view is committed.
       return ok;
     }
     // No START, STOP, assignment, or media operation on this wire.
     return false;
   }
   const view=Object.freeze({
     receive,
     ready:()=>!closed&&firstReady&&handle?.ready()===true,
     commit(p){if(closed||!firstReady||!handle)return false;const r=handle.commit(p);if(r.ok)committed=true;return r.ok===true},
     rollback(p){return !closed&&!!handle&&handle.rollback(p)===true},
     confirmedClose(p){if(closed)return true;if(!handle){clear();return true}return committed?handle.detach(p):handle.rollback(p)},
     expectClose,
     cancelClose(){if(closed||!closing)return false;closing=false;clearTimeout(closeTimer);if(disconnected){handle?.disconnect();return false}return true},
     disconnect(){if(closed)return;disconnected=true;if(closing)return;if(handle)handle.disconnect();else clear()}
   });
   views.set(viewToken,view);return view;
 }
 return Object.freeze({connect,get:token=>views.get(token)||null});
}
