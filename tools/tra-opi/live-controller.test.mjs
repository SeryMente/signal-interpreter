import {test} from "node:test";
import assert from "node:assert/strict";
import {startDocumentOpiSession,PORT} from "../../extension/tra-opi/live-controller.mjs";
import {WAV_BYTES} from "../../extension/tra-opi/relay-client.mjs";
const context={callId:"call-A",tabId:17,documentId:"doc-A",callStartedAt:"2026-12-06T20:00:00Z"};
const track=id=>({id,kind:"audio",readyState:"live",enabled:true,muted:false});
const sources=[{id:"mic",kind:"microphone",track:track("M")},{id:"remote-1",kind:"remote",track:track("A")},{id:"remote-2",kind:"remote",track:track("B")}];
const meta={...context,sources:sources.map(s=>({id:s.id,kind:s.kind,trackId:s.track.id}))};
const event=()=>{const set=new Set();return {addListener:f=>set.add(f),fire:m=>{for(const f of [...set])f(m);}};};
function fixture(options={}){
 let captured=0,resolved=0,cleared=0,closed=false,listener,capOptions,valid=true;
 let heldStart=null,markStart;
 const startObserved=new Promise(resolve=>{markStart=resolve;});
 const heldChecks=[];
 const events=[],messages=[],snapshots=[],onMessage=event(),onDisconnect=event();
 const lease={binding:meta,sessionId:"session-A",expiresAt:Date.now()+60000,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,
  zeroDataRetention:true,quotaConfirmed:true,sources:meta.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:true,role:["INTÉRPRETE","CLIENTE","LEP"][i]}))};
 const replyStart=m=>onMessage.fire({id:m.id,ok:true,lease:options.badLease?{...lease,binding:{...meta,documentId:"other"}}:lease,microphoneAllowed:true});
 const replyCheck=m=>onMessage.fire({id:m.id,ok:true,microphoneAllowed:true,expiresAt:lease.expiresAt});
 const port={name:PORT,onMessage,onDisconnect,disconnect(){if(closed)return;closed=true;onDisconnect.fire();},postMessage(m){
   messages.push(m);if(m.op==="cancel")return;
   queueMicrotask(()=>{
     if(closed)return;
     if(m.op==="availability")onMessage.fire({id:m.id,ok:true,configured:options.configured!==false,grantAvailable:options.grant!==false,active:false});
     else if(m.op==="start"){if(options.deferStart){heldStart=m;markStart();}else replyStart(m);}
     else if(m.op==="check"){if(options.deferChecks)heldChecks.push(m);else replyCheck(m);}
     else if(m.op==="window")onMessage.fire({id:m.id,ok:true,data:{sessionId:"session-A",source:m.window.source,sequence:m.window.sequence,model:"whisper-large-v3",segments:[]}});
   });
 }};
 const args={explicitStart:true,openPort:()=>port,resolveSources:async()=>{resolved++;return {ok:true,context,sources};},sourceStillCurrent:()=>valid,
   subscribeState:fn=>{listener=fn;return()=>{listener=null;};},workletUrl:"fixture.js",onSnapshot:s=>snapshots.push(s),onStop:r=>events.push(r),
   captureImpl:async opts=>{captured++;capOptions=opts;return {clear(){cleared++;},snapshot:()=>({state:"active",rows:[],gaps:[]}),assignRole:()=>true};}};
 return {args,messages,events,snapshots,counts:()=>({captured,resolved,cleared,closed}),opts:()=>capOptions,changeState:m=>listener?.(m,"local"),invalidate:()=>{valid=false;},revoke:()=>onMessage.fire({event:"revoked",reasonCode:"capture-permission"}),
   startObserved,releaseStart:()=>{assert.ok(heldStart);const m=heldStart;heldStart=null;replyStart(m);},
   pendingChecks:()=>heldChecks.length,releaseCheck:()=>{assert.ok(heldChecks.length);replyCheck(heldChecks.shift());}};
}
function audio(){
 const b=new ArrayBuffer(WAV_BYTES),v=new DataView(b),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 tag(0,"RIFF");v.setUint32(4,WAV_BYTES-8,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,WAV_BYTES-44,true);return b;
}
test("live document cannot reach capture without configured provider, temporary grant or matching document lease",async()=>{
 for(const options of [{configured:false},{grant:false},{badLease:true}]){
   const f=fixture(options);await assert.rejects(()=>startDocumentOpiSession(f.args));
   assert.equal(f.counts().captured,0);assert.equal(f.counts().closed,true);
   if(!options.badLease)assert.equal(f.counts().resolved,0);
 }
});
test("exact document lease creates real capture options and routes only bounded audio through the worker",async()=>{
 const f=fixture();const session=await startDocumentOpiSession(f.args);try{
   assert.equal(f.counts().captured,1);assert.deepEqual(f.opts().sources.map(s=>s.role),["INTÉRPRETE","CLIENTE","LEP"]);
   assert.equal(f.opts().getPolicy().microphoneAllowed,true);
   const w={...f.opts().binding,source:"remote-1",sequence:1,startMs:0,endMs:6500,wav:audio()};
   const result=await f.opts().send(w);assert.equal(result.sessionId,"session-A");
   const msg=f.messages.find(m=>m.op==="window");assert.equal(msg.wav.length,4*Math.ceil(WAV_BYTES/3));
   assert.equal(Object.hasOwn(msg,"token"),false);assert.equal(Object.hasOwn(msg.window,"wav"),false);
   f.changeState({effectifState:{newValue:{...context,callSourceTabId:17,microphoneMuted:true,microphoneOutputMuted:true,microphoneMuteStatus:"applied",microphoneOutputStatus:"applied"}}});
   assert.equal(f.opts().getPolicy().microphoneAllowed,false);
   await assert.rejects(()=>f.opts().send({...w,source:"mic"}),/capture-permission/);
   f.revoke();assert.equal(f.counts().cleared,1);assert.equal(session.snapshot(),null);assert.equal(f.snapshots.at(-1),null);
 }finally{session.stop();}
});
test("identity loss and external abort purge the session without late publication",async()=>{
 const f=fixture(),abort=new AbortController();const session=await startDocumentOpiSession({...f.args,signal:abort.signal});
 try{f.invalidate();assert.equal(f.opts().getPolicy(),null);abort.abort();assert.equal(session.snapshot(),null);assert.equal(f.counts().cleared,1);assert.equal(f.snapshots.at(-1),null);}
 finally{session.stop();}
});

function localMicState(muted){
 return {effectifState:{newValue:{...context,callSourceTabId:context.tabId,microphoneMuted:muted,
   microphoneOutputMuted:muted,microphoneMuteStatus:"applied",microphoneOutputStatus:"applied",
   microphoneOutputSenderCount:1,microphoneOutputTrackCount:1}}};
}
test("MIC revoked during asynchronous startup cannot be restored by a stale grant",async()=>{
 const f=fixture({deferStart:true});
 const pending=startDocumentOpiSession(f.args);
 await f.startObserved;
 f.changeState(localMicState(true));
 f.releaseStart();
 const session=await pending;
 try{
   assert.equal(f.opts().getPolicy().microphoneAllowed,false);
   const w={...f.opts().binding,source:"mic",sequence:1,startMs:0,endMs:6500,wav:audio()};
   await assert.rejects(()=>f.opts().send(w),/capture-permission/);
   assert.equal((await f.opts().send({...w,source:"remote-1"})).source,"remote-1");
   assert.deepEqual(f.messages.filter(m=>m.op==="window").map(m=>m.window.source),["remote-1"]);
 }finally{session.stop();}
});
test("stale broker MIC check cannot override mute or authorize an unmute until a fresh check",async t=>{
 t.mock.timers.enable({apis:["setInterval"]});
 const f=fixture({deferChecks:true}),session=await startDocumentOpiSession(f.args);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const tick=async()=>{t.mock.timers.tick(750);await flush();assert.equal(f.pendingChecks(),1);};
 try{
   assert.equal(f.opts().getPolicy().microphoneAllowed,true);
   await tick();
   f.changeState(localMicState(true));
   assert.equal(f.opts().getPolicy().microphoneAllowed,false);
   f.releaseCheck();await flush();
   assert.equal(f.opts().getPolicy().microphoneAllowed,false);
   await tick();
   f.changeState(localMicState(false));
   assert.equal(f.opts().getPolicy().microphoneAllowed,false);
   f.releaseCheck();await flush();
   assert.equal(f.opts().getPolicy().microphoneAllowed,false);
   await tick();
   f.releaseCheck();await flush();
   assert.equal(f.opts().getPolicy().microphoneAllowed,true);
   // Unrelated updates to effectifState must not interrupt an attested lane.
   f.changeState(localMicState(false));
   assert.equal(f.opts().getPolicy().microphoneAllowed,true);
 }finally{session.stop();t.mock.timers.reset();}
});
