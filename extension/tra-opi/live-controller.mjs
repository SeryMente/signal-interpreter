// Existing call document only. No direct network, credential, storage write,
// microphone request, tab capture, or page-world injection.
import {startOpiCapture} from "./capture.mjs";
import {validateWav} from "./engine.mjs";
import {startMetadata,normalizeLease,windowMetadata} from "./relay-client.mjs";
export const PORT="signal-opi-live/v1";
const fail=code=>Object.assign(Error(code),{code});
const codes=new Set(["provider-unconfigured","grant-missing","session-active","identity-lost","source-topology-unresolved",
 "source-unavailable","source-adapter-unavailable","source-route","source-track-changed","source-track-collision",
 "outgoing-track-reference-unavailable","remote-track-reference-unavailable","capture-permission","invalid-window","provider-unavailable",
 "provider-rejected","provider-rate-limit","provider-response","cancelled","timeout","operator-stop","backlog","sequence-gap"]);
const codeOf=e=>codes.has(e?.code)?e.code:"capture-permission";
export function createPortClient(port,onRevoked=()=>{}){
 if(!port||typeof port.postMessage!=="function")throw fail("provider-unavailable");
 let closed=false,serial=0;
 const pending=new Map();
 function finish(id,error,value){
   const entry=pending.get(id);if(!entry)return;
   pending.delete(id);clearTimeout(entry.timer);entry.signal?.removeEventListener("abort",entry.abort);
   if(error)entry.reject(error);else entry.resolve(value);
 }
 function post(value){if(closed)throw fail("identity-lost");port.postMessage(value);}
 function close(reason="identity-lost",notify=false){
   if(closed)return;closed=true;
   for(const id of [...pending.keys()])finish(id,fail(reason));
   try{port.disconnect();}catch{}
   if(notify)try{onRevoked(reason);}catch{}
 }
 port.onMessage.addListener(m=>{
   if(m?.event==="revoked"){close(codes.has(m.reasonCode)?m.reasonCode:"identity-lost",true);return;}
   if(!pending.has(m?.id))return;
   if(m.ok===true)finish(m.id,null,m);
   else{const e=fail(codes.has(m.reasonCode)?m.reasonCode:"capture-permission");if(e.code==="provider-rate-limit")e.retryAfterMs=Number(m.retryAfterMs)||500;finish(m.id,e);}
 });
 port.onDisconnect.addListener(()=>close("identity-lost",true));
 function request(op,payload={}, {signal,timeoutMs=10000}={}){
   if(closed||signal?.aborted)return Promise.reject(fail(signal?.aborted?"cancelled":"identity-lost"));
   return new Promise((resolve,reject)=>{
     const id="r"+(++serial);
     const cancel=reason=>{try{post({op:"cancel",targetId:id});}catch{}finish(id,fail(reason));};
     const abort=()=>cancel("cancelled");
     const timer=setTimeout(()=>cancel("timeout"),timeoutMs);
     pending.set(id,{resolve,reject,signal,abort,timer});signal?.addEventListener("abort",abort,{once:true});
     try{post({id,op,...payload});}catch{finish(id,fail("identity-lost"));}
   });
 }
 return Object.freeze({request,close});
}
function encodeWav(wav){
 validateWav(wav);const bytes=new Uint8Array(wav);let raw="";
 for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(raw);
}
export async function startDocumentOpiSession({explicitStart,openPort,resolveSources,sourceStillCurrent,subscribeState,
 workletUrl,signal,onSnapshot=()=>{},onStop=()=>{},onTechnicalState=()=>{},captureImpl=startOpiCapture,now=Date.now}){
 if(explicitStart!==true||typeof openPort!=="function"||typeof resolveSources!=="function"||
    typeof sourceStillCurrent!=="function"||typeof subscribeState!=="function"||!workletUrl||signal?.aborted)throw fail("capture-permission");
 let closed=false,client=null,cap=null,meta=null,lease=null,sources=null,binding=null,checkedAt=0,brokerMic=false,timer=null,unsub=null,polling=false;
 // A broker response predating a local MIC transition cannot re-authorize
 // derivative capture. Only a fresh response after an attested unmute can.
 let micEpoch=0,localMicAllowed=null;
 const listeners=new Set();
 const sessionAbort=new AbortController();
 function technical(stage,reasonCode=null){try{onTechnicalState(Object.freeze({stage,reasonCode}));}catch{}}
 function notify(){for(const fn of [...listeners])try{fn();}catch{}}
 function close(reason="operator-stop"){
   if(closed)return;closed=true;sessionAbort.abort();clearInterval(timer);signal?.removeEventListener("abort",externalAbort);
   try{unsub?.();}catch{}notify();listeners.clear();try{cap?.clear();}catch{}
   client?.close("cancelled");
   try{onSnapshot(null,null);}catch{}
   technical("STOPPED",codeOf({code:reason}));
   try{onStop(reason);}catch{}
 }
 const externalAbort=()=>close("cancelled");
 signal?.addEventListener("abort",externalAbort,{once:true});
 function policy(){
   if(closed||!binding||!lease||!sources||now()>=lease.expiresAt||now()-checkedAt>3000)return null;
   try{if(!sourceStillCurrent(meta,sources))return null;}catch{return null;}
   const mic=sources[0].track;
   return {...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,
     zeroDataRetention:true,quotaConfirmed:true,permitExpiresAt:lease.expiresAt,
     microphoneAllowed:brokerMic&&localMicAllowed!==false&&mic?.enabled===true&&mic?.muted!==true,
     trackIds:Object.fromEntries(lease.sources.map(s=>[s.id,s.trackId])),
     participantRoles:Object.fromEntries(lease.sources.filter(s=>s.roleVerified).map(s=>[s.id,s.role]))};
 }
 function observe(changes,area){
   if(closed||area!=="local")return;
   if(changes.signalLabLock?.newValue===true){close("identity-lost");return;}
   if(!changes.effectifState||!meta)return;
   const s=changes.effectifState.newValue;
   if(!s||s.callId!==meta.callId||s.callSourceTabId!==meta.tabId||s.callStartedAt!==meta.callStartedAt||s.pendingCallEnd){
     close("identity-lost");return;
   }
   const allowed=s.microphoneMuted===false&&s.microphoneOutputMuted===false&&
     s.microphoneMuteStatus==="applied"&&s.microphoneOutputStatus==="applied"&&
     Number.isSafeInteger(s.microphoneOutputSenderCount)&&s.microphoneOutputSenderCount>0&&
     Number.isSafeInteger(s.microphoneOutputTrackCount)&&s.microphoneOutputTrackCount>0;
   if(allowed!==localMicAllowed){
     localMicAllowed=allowed;micEpoch++;brokerMic=false;notify();
   }else if(!allowed&&brokerMic){brokerMic=false;notify();}
 }
 async function poll(){
   if(closed||polling||!binding)return;
   polling=true;
   const epoch=micEpoch;
   try{
     const r=await client.request("check",{sessionId:binding.sessionId},{signal:sessionAbort.signal,timeoutMs:2000});
     if(closed)return;
     if(!Number.isFinite(r.expiresAt)||r.expiresAt<=now())throw fail("capture-permission");
     lease={...lease,expiresAt:Math.min(lease.expiresAt,r.expiresAt)};
     checkedAt=now();brokerMic=epoch===micEpoch&&localMicAllowed!==false&&r.microphoneAllowed===true;notify();
     if(!policy())close("identity-lost");
   }catch(e){if(!closed)close(codeOf(e));}finally{polling=false;}
 }
 try{
   client=createPortClient(openPort(),reason=>close(reason));
   technical("AVAILABILITY");
   const ready=await client.request("availability",{}, {signal:sessionAbort.signal,timeoutMs:3000});
   if(ready.configured!==true)throw fail("provider-unconfigured");
   if(ready.active===true)throw fail("session-active");
   if(ready.grantAvailable!==true)throw fail("grant-missing");
   technical("SOURCE_RESOLUTION");
   const resolved=await resolveSources();
   if(closed||!resolved?.ok)throw fail(closed?"cancelled":codes.has(resolved?.reasonCode)?resolved.reasonCode:"source-unavailable");
   meta=startMetadata({...resolved.context,sources:resolved.sources.map(s=>({id:s.id,kind:s.kind,trackId:s.track?.id}))});
   localMicAllowed=typeof resolved.context.microphoneAllowed==="boolean"?resolved.context.microphoneAllowed:null;
   // Subscribe before the asynchronous grant, not after: a mute or call end
   // during startup must not be lost.
   unsub=subscribeState(observe);
   if(closed){try{unsub?.();}catch{}throw fail("identity-lost");}
   if(typeof unsub!=="function")throw fail("capture-permission");
   const startEpoch=micEpoch;
   technical("GRANT_PREFLIGHT");
   const granted=await client.request("start",{explicitStart:true,binding:meta},{signal:sessionAbort.signal,timeoutMs:12000});
   if(closed)throw fail("identity-lost");
   lease=normalizeLease(granted.lease,meta,now());
   brokerMic=startEpoch===micEpoch&&localMicAllowed!==false&&granted.microphoneAllowed===true;checkedAt=now();
   binding=Object.freeze({sessionId:lease.sessionId,callId:meta.callId,tabId:meta.tabId,documentId:meta.documentId,explicitStart:true});
   sources=resolved.sources.map((s,i)=>({...s,role:lease.sources[i].role,verified:lease.sources[i].roleVerified===true}));
   if(!policy())throw fail("identity-lost");
   timer=setInterval(()=>void poll(),750);
   const send=async(w,{signal:windowSignal}={})=>{
     const current=policy();
     if(!current||windowSignal?.aborted||w.source==="mic"&&!current.microphoneAllowed)throw fail("capture-permission");
     technical("RELAY_REQUEST");
     let r;
     try{r=await client.request("window",{window:windowMetadata(w),wav:encodeWav(w.wav)},{signal:windowSignal,timeoutMs:26000});}
     catch(e){if(!closed)technical("RELAY_FAILED",codeOf(e));throw e;}
     if(!policy()||windowSignal?.aborted)throw fail("cancelled");
     technical("RELAY_RESPONSE");
     return r.data;
   };
   technical("CAPTURE_START");
   cap=await captureImpl({binding,sources,getPolicy:policy,subscribePolicy:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},
     send,workletUrl,onChange:snapshot=>{
       if(closed)return;
       if(snapshot.state==="stopped"){close(codeOf({code:snapshot.stopReason}));return;}
       try{onSnapshot(snapshot,(id,role)=>!closed&&cap?.assignRole(id,role)===true);}catch{}
     }});
   if(closed||!policy()){cap?.clear();throw fail("identity-lost");}
   try{onSnapshot(cap.snapshot(),(id,role)=>!closed&&cap?.assignRole(id,role)===true);}catch{}
   technical("ACTIVE");
   const viewBinding=Object.freeze({sessionId:binding.sessionId,callId:binding.callId,tabId:binding.tabId,documentId:binding.documentId,callStartedAt:meta.callStartedAt});
   // Presentation freshness only: the existing poll, storage revocation, and source checks remain authoritative.
   const isViewCurrent=()=>!closed&&!!lease&&now()<lease.expiresAt&&now()-checkedAt<=3000;
   return Object.freeze({binding:viewBinding,isViewCurrent,stop:close,snapshot:()=>closed?null:cap.snapshot(),assignRole:(id,role)=>!closed&&cap.assignRole(id,role)});
 }catch(e){const code=codeOf(e);close(code);throw fail(code);}
}
