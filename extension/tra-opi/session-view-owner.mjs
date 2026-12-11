// SI65 R04 R15: one ephemeral session, independent of either presentation.
// This module has no browser, storage, network, media or grant API. The calling
// isolated document must authenticate identity and view gestures/transport.
const validId=x=>typeof x==="string"&&x.length>0&&x.length<=200;
const validControllerBinding=b=>!!b&&validId(b.sessionId)&&validId(b.callId)&&validId(b.documentId)&&Number.isSafeInteger(b.tabId)&&b.tabId>=0&&typeof b.callStartedAt==="string"&&Number.isFinite(Date.parse(b.callStartedAt));
const validBinding=b=>validControllerBinding(b)&&Number.isSafeInteger(b.generation)&&b.generation>=1;
const same=(a,b)=>validBinding(a)&&validBinding(b)&&["sessionId","callId","documentId","tabId","callStartedAt","generation"].every(k=>a[k]===b[k]);
const sameContext=(a,b)=>!!a&&!!b&&["callId","documentId","tabId","callStartedAt"].every(k=>a[k]===b[k]);
const modes=new Set(["EMBEBIDO","PESTANA"]);
const reasons=new Set(["provider-unconfigured","grant-missing","session-active","identity-lost","source-topology-unresolved","source-unavailable","source-adapter-unavailable","source-route","source-track-changed","source-track-collision","outgoing-track-reference-unavailable","remote-track-reference-unavailable","capture-permission","invalid-window","provider-unavailable","provider-rejected","provider-rate-limit","provider-response","cancelled","timeout","operator-stop","backlog","sequence-gap","lab-active","view-unavailable"]);
const reason=x=>reasons.has(x)?x:"capture-permission";
const denied=reasonCode=>Object.freeze({ok:false,reasonCode});
const copy=x=>structuredClone(x);
function statusOf(code){
 if(code==="provider-unconfigured")return "PROVIDER_UNCONFIGURED";
 if(code==="grant-missing")return "GRANT_MISSING";
 if(code.startsWith("source-")||code.endsWith("track-reference-unavailable"))return "SOURCE_UNAVAILABLE";
 if(code==="identity-lost"||code==="capture-permission"||code==="cancelled")return "REVOKED";
 if(code==="operator-stop")return "STOPPED";
 if(code==="view-unavailable")return "VIEW_FAILURE";
 return "FAILED";
}
export function createOpiViewOwner({startController,authorizeStart,authorizeView,authorityCurrent,onHealth=()=>{},ackTimeoutMs=10000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 if([startController,authorizeStart,authorizeView,authorityCurrent].some(f=>typeof f!=="function"))throw Error("missing-authority");
 if(!Number.isSafeInteger(ackTimeoutMs)||ackTimeoutMs<1||ackTimeoutMs>10000)throw Error("invalid-timeout");
 let lifecycle=0,starting=false,session=null,controller=null,abort=null,latest=null,sequence=0,current=null,staged=null;
 let health=Object.freeze({schema:"si-tra-health/v1",stage:"IDLE",reasonCode:null,availability:"UNKNOWN",view:"CERRADO"});
 function report(stage,code=null,availability=health.availability){
   const view=current?.mode||"CERRADO";
   if(health.stage===stage&&health.reasonCode===code&&health.availability===availability&&health.view===view)return;
   health=Object.freeze({schema:"si-tra-health/v1",stage,reasonCode:code,availability,view});
   try{onHealth(health)}catch{}
 }
 function alive(b=session){if(!same(b,session))return false;try{return authorityCurrent(session)===true}catch{return false}}
 function clearPending(v){if(v&&v.timer!==null){clearTimer(v.timer);v.timer=null}if(v){v.pending=0;v.queued=null}}
 function purge(v){if(!v)return true;clearPending(v);v.closed=true;try{return v.purge()===true}catch{return false}}
 function failClosed(code="identity-lost"){
   code=reason(code);lifecycle++;starting=false;
   const old=controller,ac=abort,a=current,b=staged;
   controller=null;abort=null;session=null;latest=null;sequence=0;current=null;staged=null;
   if(ac&&!ac.signal.aborted)ac.abort();
   const cleanA=purge(a),cleanB=b===a||purge(b);
   try{old?.stop(code)}catch{}
   report(cleanA&&cleanB?statusOf(code):"VIEW_CLEANUP_UNVERIFIED",cleanA&&cleanB?code:"view-unavailable",code==="provider-unconfigured"?"UNCONFIGURED":code==="grant-missing"?"NO_GRANT":health.availability);
 }
 function requireLive(b){
   if(!same(b,session))return false;
   if(!alive(b)){failClosed("identity-lost");return false}
   return true;
 }
 function permitted(b,op,proof){
   if(!requireLive(b))return false;
   try{return authorizeView(session,op,proof)===true}catch{return false}
 }
 function viewFailure(v){
   if(v!==current&&v!==staged)return;
   if(v===staged){staged=null;if(!purge(v)){failClosed("view-unavailable");return}report("VIEW_FAILURE","view-unavailable");return}
   // Unknown disappearance of the committed view is not an authenticated close.
   failClosed("view-unavailable");
 }
 function send(v,packet){
   if(!v||v.closed||v.suspended||!packet||!requireLive(v.binding))return;
   if(v.pending){v.queued=packet;return}
   v.pending=packet.sequence;
   // Set pending first, and tolerate synchronous ACKs from an embedded renderer.
   v.timer=setTimer(()=>{if(v.pending===packet.sequence)viewFailure(v)},ackTimeoutMs);
   try{
     const ok=v.deliver(Object.freeze({type:"snapshot",binding:copy(session),sequence:packet.sequence,snapshot:copy(packet.snapshot)}));
     if(ok===false)viewFailure(v);
   }catch{viewFailure(v)}
 }
 function publish(snapshot,epoch){
   if(epoch!==lifecycle||!snapshot||!Array.isArray(snapshot.rows)||!Array.isArray(snapshot.gaps))return;
   if(snapshot.state!=="active"){failClosed(reason(snapshot.stopReason||"identity-lost"));return}
   if(!starting&&!requireLive(session))return;
   latest={sequence:++sequence,snapshot:copy(snapshot)};
   if(!session)return;
   if(current)send(current,latest);
   if(staged)send(staged,latest);
   if(epoch!==lifecycle||!session)return;
   // The engine already resolves order/role/deduplication. No text/count/ID in health.
   report(snapshot.rows.length?"ACTIVE":"ACTIVE_NO_TEXT",null,"AVAILABLE");
 }
 async function start({context,proof}={}){
   if(starting||session)return denied("session-active");
   if(!context||proof?.isTrusted!==true||proof?.explicitStart!==true)return denied("capture-permission");
   let authorized=false;try{authorized=authorizeStart(context,proof)===true}catch{}
   if(!authorized)return denied("capture-permission");
   starting=true;latest=null;sequence=0;const epoch=++lifecycle;abort=new AbortController();report("STARTING",null,"UNKNOWN");
   try{
     const c=await startController({context,signal:abort.signal,onSnapshot:s=>publish(s,epoch),onStop:code=>{if(epoch===lifecycle)failClosed(reason(code))}});
     if(epoch!==lifecycle){try{c?.stop("cancelled")}catch{}return denied("cancelled")}
     if(!c||!validControllerBinding(c.binding)||!sameContext(c.binding,context)||typeof c.snapshot!=="function"||typeof c.stop!=="function"||typeof c.assignRole!=="function"){try{c?.stop("capture-permission")}catch{}throw Object.assign(Error("binding"),{code:"capture-permission"})}
     controller=c;session=Object.freeze({...c.binding,generation:epoch});starting=false;
     if(!requireLive(session))return denied("identity-lost");
     publish(c.snapshot(),epoch);
     if(!session)return denied("identity-lost");
     return Object.freeze({ok:true,binding:copy(session)});
   }catch(e){const code=reason(e?.code);if(epoch===lifecycle)failClosed(code);return denied(code)}
 }
 function attach({binding,mode,proof,deliver,purge:erase}={}){
   if(!modes.has(mode)||staged||current?.mode===mode||typeof deliver!=="function"||typeof erase!=="function"||!permitted(binding,"attach:"+mode,proof))return denied("capture-permission");
   const v={binding:copy(session),mode,deliver,purge:erase,pending:0,queued:null,timer:null,closed:false,suspended:false,rendered:0};
   staged=v;
   const handle=Object.freeze({
     suspend(p){if(v.closed||(v!==current&&v!==staged)||!permitted(v.binding,"suspend:"+mode,p))return false;v.suspended=true;clearPending(v);return true},
     ack(n){
       if(v.closed||v.suspended||(v!==current&&v!==staged)||!requireLive(v.binding)||!Number.isSafeInteger(n)||n!==v.pending||n<=v.rendered)return false;
       clearTimer(v.timer);v.timer=null;v.pending=0;v.rendered=n;
       const q=v.queued;v.queued=null;if(q&&q.sequence>n)send(v,q);return true;
     },
     ready(){return !v.closed&&!v.suspended&&v===staged&&requireLive(v.binding)&&v.rendered>0},
     commit(p){
       if(v!==staged||v.closed||v.suspended||v.rendered===0||!permitted(v.binding,"commit:"+mode,p))return denied("capture-permission");
       const old=current;
       if(old&&!purge(old)){failClosed("view-unavailable");return denied("view-unavailable")}
       current=v;staged=null;report(latest?.snapshot.rows.length?"ACTIVE":"ACTIVE_NO_TEXT",null,"AVAILABLE");
       return Object.freeze({ok:true,binding:copy(session),shown:true,mode});
     },
     rollback(p){
       if(v!==staged||v.closed||!permitted(v.binding,"rollback:"+mode,p))return false;
       staged=null;if(!purge(v)){failClosed("view-unavailable");return false}return true;
     },
     detach(p){
       if(v.closed||v!==current||staged||!permitted(v.binding,"detach:"+mode,p))return false;
       current=null;if(!purge(v)){failClosed("view-unavailable");return false}
       report(latest?.snapshot.rows.length?"ACTIVE":"ACTIVE_NO_TEXT",null,"AVAILABLE");return true;
     },
     disconnect(){if(v===staged||v===current)viewFailure(v)},
     assign(id,role,p){
       if(v.closed||v.suspended||v!==current||!["CLIENTE","LEP"].includes(role)||typeof id!=="string"||id.length>512||!permitted(v.binding,"assign:"+mode,p))return false;
       try{return controller.assignRole(id,role)===true}catch{return false}
     }
   });
   // Caller can deliver synchronously, but cannot ACK before receiving handle;
   // it may queue the first packet until attach returns.
   if(latest)send(v,latest);
   if(v.closed)return denied("view-unavailable");
   return Object.freeze({ok:true,binding:copy(session),handle});
 }
 function stop({binding,proof}={}){
   if(proof?.isTrusted!==true||proof?.explicitStop!==true||!permitted(binding,"stop",proof))return false;
   failClosed("operator-stop");return true;
 }
 return Object.freeze({start,attach,stop,revoke:()=>failClosed("identity-lost"),getHealth:()=>health});
}
