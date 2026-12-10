// Background-owned OPI session and relay. Credentials remain on the server;
// one-use session capabilities stay only in worker memory, never in content or storage.
(function(root){
"use strict";
const P=root.SignalOpiProtocol,PORT="signal-opi-live/v1";
const fail=code=>Object.assign(Error(code),{code});
const allowedCodes=new Set(["provider-unconfigured","grant-missing","session-active","identity-lost","source-topology-unresolved","capture-permission","invalid-window","provider-unavailable","provider-rejected","provider-rate-limit","provider-response","cancelled","timeout"]);
const codeOf=e=>allowedCodes.has(e?.code)?e.code:"capture-permission";
function createOpiLiveBroker({endpoint,readContext,inspectTopology,fetchImpl=root.fetch,now=Date.now}){
 if(!P||typeof readContext!=="function"||typeof inspectTopology!=="function"||typeof fetchImpl!=="function")throw Error("broker prerequisites");
 let url=null;try{const u=new URL(endpoint);if(u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash)url=u.href;}catch{}
 const grants=new Map(),active=new Map(),connections=new Set();
 function status(tabId){
   const grant=grants.get(tabId);
   if(grant&&now()-grant.installedAt>=P.MAX_GRANT_LIFETIME_MS)grants.delete(tabId);
   return {ok:true,configured:!!url,grantAvailable:grants.has(tabId),active:active.has(tabId)};
 }
 function installGrant(tabId,token){
   if(!url)return {ok:false,reasonCode:"provider-unconfigured"};
   if(!Number.isSafeInteger(tabId)||tabId<0||!P.sessionTokenValid(token))return {ok:false,reasonCode:"capture-permission"};
   if(active.has(tabId))return {ok:false,reasonCode:"session-active"};
   for(const id of grants.keys())status(id);
   if(grants.size>=4&&!grants.has(tabId))return {ok:false,reasonCode:"session-active"};
   grants.set(tabId,{token,installedAt:now()});return {ok:true};
 }
 function bindingFrom(probe){
   const t=probe?.topology,c=probe?.context;
   if(!probe?.ok||!c?.ok||!t?.ok||t.micGuardActive!==true||t.outgoingTrackIds?.length!==1||
      !Array.isArray(t.renderedTrackIds)||t.renderedTrackIds.length<1||t.renderedTrackIds.length>2)throw fail("source-topology-unresolved");
   return P.startMetadata({...c,sources:[
     {id:"mic",kind:"microphone",trackId:t.outgoingTrackIds[0]},
     ...[...t.renderedTrackIds].sort().map((trackId,i)=>({id:"remote-"+(i+1),kind:"remote",trackId}))
   ]});
 }
 function sameContext(meta,c){
   return !!(c?.ok&&c.callId===meta.callId&&c.tabId===meta.tabId&&c.documentId===meta.documentId&&c.callStartedAt===meta.callStartedAt);
 }
 function attach(port){
   if(port?.name!==PORT)return false;
   const sender=port.sender,tabId=sender?.tab?.id;
   if(!Number.isSafeInteger(tabId)||sender.frameId!==0||!sender.documentId){try{port.disconnect();}catch{}return true;}
   let closed=false,session=null,starting=false,generation=0,checking=false,checkAgain=false;
   const requests=new Map(),lanes=new Map();
   const connection={tabId,refresh,close:()=>shutdown("identity-lost")};
   connections.add(connection);
   function post(m){if(!closed)try{port.postMessage(m);}catch{shutdown("identity-lost");}}
   function invalidate(reason,notify=true){
     generation++;starting=false;session=null;lanes.clear();
     for(const r of requests.values())r.controller.abort();
     if(active.get(tabId)===connection)active.delete(tabId);
     if(notify)post({event:"revoked",reasonCode:reason});
   }
   function shutdown(reason){if(closed)return;closed=true;invalidate(reason,false);connections.delete(connection);try{port.disconnect();}catch{}}
   async function current({topology=false,source}={}){
     const s=session;
     if(!s)throw fail("capture-permission");
     if(s.lease.expiresAt<=now()){invalidate("capture-permission");throw fail("capture-permission");}
     let c;
     if(topology){
       let r;try{r=await inspectTopology(sender);if(!P.sameStart(bindingFrom(r),s.lease.binding))throw fail("identity-lost");}
       catch{if(session!==s)throw fail("cancelled");invalidate("identity-lost");throw fail("identity-lost");}
       c=r.context;
     }else {
       try{c=await readContext(sender);}
       catch{if(session!==s)throw fail("cancelled");invalidate("identity-lost");throw fail("identity-lost");}
     }
     // An old asynchronous operation must never revoke a replacement session.
     if(session!==s)throw fail("cancelled");
     // The lease can expire during an asynchronous identity check, including
     // the last check before upload or publication. Never use the stale result.
     if(s.lease.expiresAt<=now()){invalidate("capture-permission");throw fail("capture-permission");}
     if(!sameContext(s.lease.binding,c)){invalidate("identity-lost");throw fail("identity-lost");}
     if(source==="mic"&&c.microphoneAllowed!==true)throw Object.assign(fail("capture-permission"),{localMicrophonePaused:true});
     return {session:s,context:c};
   }
   async function refresh(){
     if(!session)return;
     if(checking){checkAgain=true;return;}
     checking=true;
     try{do{
       checkAgain=false;
       const observed=session;
       try{
         const {context}=await current();
         if(session===observed&&context.microphoneAllowed!==true)for(const r of requests.values())if(r.source==="mic")r.controller.abort();
       }catch{if(observed&&session===observed)invalidate("identity-lost");}
     }while(session&&checkAgain);}
     finally{checking=false;}
   }
   async function start(m,r){
     if(!url)throw fail("provider-unconfigured");
     if(starting||session||active.has(tabId))throw fail("session-active");
     if(m.explicitStart!==true)throw fail("capture-permission");
     status(tabId);const grant=grants.get(tabId);if(!grant)throw fail("grant-missing");
     // Reserve the exact tab before the first asynchronous operation.
     starting=true;const epoch=++generation;active.set(tabId,connection);grants.delete(tabId);
     const deadline=setTimeout(()=>r.controller.abort(),8000);
     try{
       const before=await inspectTopology(sender),meta=bindingFrom(before);
       if(meta.tabId!==tabId||!P.sameStart(meta,m.binding)||r.controller.signal.aborted)throw fail("identity-lost");
       const pre=P.createRelayPreflight({endpoint:url,getSessionToken:()=>grant.token,fetchImpl,requireAdmissionProof:true});
       const {admissionProof,...lease}=await pre(meta,{signal:r.controller.signal});
       const issuedNow=now();
       if(lease.expiresAt<=issuedNow||lease.expiresAt-issuedNow>P.MAX_GRANT_LIFETIME_MS)throw fail("capture-permission");
       const after=await inspectTopology(sender);
       if(closed||generation!==epoch||r.controller.signal.aborted||!P.sameStart(bindingFrom(after),meta))throw fail("identity-lost");
       if(lease.expiresAt<=now())throw fail("capture-permission");
       session={lease,token:grant.token,relay:P.createRelayClient({endpoint:url,getSessionToken:()=>grant.token,fetchImpl,admissionProof,checkUpload:async(meta)=>{await current({topology:true,source:meta.source});}})};
       lanes.clear();for(const s of lease.sources)lanes.set(s.id,{pending:false,last:null,attempts:0,success:false});
       return {lease,microphoneAllowed:after.context.microphoneAllowed===true};
     }finally{
       clearTimeout(deadline);
       // Only this reservation's generation may release the tab.
       if(generation===epoch){
         starting=false;
         if(!session&&active.get(tabId)===connection)active.delete(tabId);
       }
     }
   }
   async function sendWindow(m,r){
     const meta=P.windowMetadata(m.window);
     const s=session,lane=lanes.get(meta.source);
     if(!s||!lane||meta.sessionId!==s.lease.sessionId||meta.callId!==s.lease.binding.callId||meta.tabId!==tabId)throw fail("capture-permission");
     if(lane.pending)throw fail("provider-unavailable");
     if(lane.last&&meta.sequence<lane.last.sequence)throw fail("invalid-window");
     if(lane.last&&meta.sequence===lane.last.sequence){
       if(lane.success||lane.attempts>=3||meta.startMs!==lane.last.startMs||meta.endMs!==lane.last.endMs)throw fail("invalid-window");
     }else{lane.last=meta;lane.attempts=0;lane.success=false;}
     const size=4*Math.ceil(P.WAV_BYTES/3);
     if(typeof m.wav!=="string"||m.wav.length!==size||!/^[A-Za-z0-9+/]+$/.test(m.wav))throw fail("invalid-window");
     lane.pending=true;lane.attempts++;r.source=meta.source;
     let wav,phase="before";
     try{
       await current({topology:true,source:meta.source});
       if(r.controller.signal.aborted||session!==s)throw fail("cancelled");
       const decoded=atob(m.wav),bytes=new Uint8Array(decoded.length);
       for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);
       wav=bytes.buffer;P.validateWav(wav);
       phase="relay";const data=await s.relay({...meta,wav},{signal:r.controller.signal});
       phase="after";await current({topology:true,source:meta.source});
       if(r.controller.signal.aborted||session!==s)throw fail("cancelled");
       lane.success=true;return {data};
     }catch(e){
       if(session===s&&codeOf(e)==="capture-permission"&&(meta.source!=="mic"||phase==="relay"&&e?.localMicrophonePaused!==true))invalidate("capture-permission");
       throw e;
     }finally{if(wav)new Uint8Array(wav).fill(0);lane.pending=false;}
   }
   async function run(m,r){
     if(m.op==="availability"){
       if(!url)return {configured:false,grantAvailable:false,active:false};
       const c=await readContext(sender);if(!c?.ok||c.tabId!==tabId)throw fail("identity-lost");
       return status(tabId);
     }
     if(m.op==="start")return start(m,r);
     if(m.op==="check"){
       const {context,session:s}=await current();
       if(m.sessionId!==s.lease.sessionId)throw fail("capture-permission");
       return {microphoneAllowed:context.microphoneAllowed===true,expiresAt:s.lease.expiresAt};
     }
     if(m.op==="window")return sendWindow(m,r);
     throw fail("capture-permission");
   }
   port.onMessage.addListener(m=>{
     if(closed||!m||typeof m!=="object")return;
     if(m.op==="cancel"){requests.get(m.targetId)?.controller.abort();return;}
     if(typeof m.id!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(m.id)||requests.has(m.id))return;
     if(m.op==="stop"){invalidate("cancelled",false);post({id:m.id,ok:true});return;}
     if(requests.size>=12){post({id:m.id,ok:false,reasonCode:"provider-unavailable"});return;}
     const r={controller:new AbortController(),source:null};requests.set(m.id,r);
     const timer=setTimeout(()=>r.controller.abort(),30000);
     Promise.resolve().then(()=>run(m,r)).then(value=>{
       if(!r.controller.signal.aborted)post({id:m.id,ok:true,...value});
       else post({id:m.id,ok:false,reasonCode:"cancelled"});
     },e=>post({id:m.id,ok:false,reasonCode:codeOf(e),
       ...(codeOf(e)==="provider-rate-limit"?{retryAfterMs:Math.max(100,Math.min(5000,Number(e.retryAfterMs)||500))}:{})}))
       .finally(()=>{clearTimeout(timer);requests.delete(m.id);});
   });
   port.onDisconnect.addListener(()=>shutdown("identity-lost"));
   return true;
 }
 function refreshAll(){for(const c of connections)void c.refresh();}
 function closeTab(tabId){grants.delete(tabId);for(const c of [...connections])if(c.tabId===tabId)c.close();}
 return Object.freeze({attach,status,installGrant,refreshAll,closeTab});
}
root.SignalOpiLiveBroker=Object.freeze({createOpiLiveBroker,PORT});
})(globalThis);
