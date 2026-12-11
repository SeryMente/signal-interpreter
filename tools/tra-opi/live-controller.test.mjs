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
     else if(m.op==="window")onMessage.fire(options.windowError?{id:m.id,ok:false,reasonCode:options.windowError}:{id:m.id,ok:true,data:{sessionId:"session-A",source:m.window.source,sequence:m.window.sequence,model:"whisper-large-v3",segments:[]}});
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


test("R04 controller exposes exact ephemeral view binding, no secret, and cheap lease freshness",async()=>{
 let time=Date.now();
 const f=fixture();
 const session=await startDocumentOpiSession({...f.args,now:()=>time});
 try{
   assert.deepEqual(session.binding,{sessionId:"session-A",callId:context.callId,tabId:context.tabId,documentId:context.documentId,callStartedAt:context.callStartedAt});
   assert.equal(session.isViewCurrent(),true);
   assert.equal(Object.isFrozen(session.binding),true);
   assert.equal(Object.hasOwn(session.binding,"token"),false);
   time+=3001;assert.equal(session.isViewCurrent(),false);
   f.revoke();assert.equal(session.isViewCurrent(),false);assert.equal(session.snapshot(),null);
 }finally{session.stop()}
});
test("R04 technical stages are explicit and omit tokens, audio, text and identity",async()=>{
 const f=fixture(), stages=[];
 const s=await startDocumentOpiSession({...f.args,onTechnicalState:v=>stages.push(v)});
 try{
   assert.deepEqual(stages.map(v=>v.stage),["AVAILABILITY","SOURCE_RESOLUTION","GRANT_PREFLIGHT","CAPTURE_START","ACTIVE"]);
   const w={...f.opts().binding,source:"remote-1",sequence:1,startMs:0,endMs:6500,wav:audio()};
   await f.opts().send(w);
   assert.deepEqual(stages.slice(-2).map(v=>v.stage),["RELAY_REQUEST","RELAY_RESPONSE"]);
   f.revoke();
   assert.equal(stages.at(-1).stage,"STOPPED");assert.equal(stages.at(-1).reasonCode,"capture-permission");
   for(const v of stages){assert.deepEqual(Object.keys(v).sort(),["reasonCode","stage"]);assert.doesNotMatch(JSON.stringify(v),/session-A|call-A|doc-A|token|wav|text/i)}
 }finally{s.stop()}
});
test("R04 failure identifies availability/grant before source or capture",async()=>{
 for(const [options,code] of [[{configured:false},"provider-unconfigured"],[{grant:false},"grant-missing"]]){
  const f=fixture(options),stages=[];await assert.rejects(()=>startDocumentOpiSession({...f.args,onTechnicalState:x=>stages.push(x)}),new RegExp(code));
  assert.deepEqual(stages.map(x=>x.stage),["AVAILABILITY","STOPPED"]);
  assert.equal(stages.at(-1).reasonCode,code);assert.equal(f.counts().captured,0);assert.equal(f.counts().resolved,0);
 }
});
test("R04 owner consumes actual live controller and repeated presentation handoff without restarting broker",async()=>{
 const f=fixture(), {createOpiViewOwner}=await import("../../extension/tra-opi/session-view-owner.mjs");
 let ctl;
 const proof={isTrusted:true,explicitStart:true,explicitStop:true,allowed:true};
 const owner=createOpiViewOwner({authorizeStart:()=>true,authorizeView:(_b,_op,p)=>p?.isTrusted&&p.allowed,authorityCurrent:()=>ctl?.isViewCurrent()===true,startController:async({signal,onSnapshot,onStop})=>{
  ctl=await startDocumentOpiSession({...f.args,signal,onSnapshot,onStop});return ctl
 }});
 try{
  const result=await owner.start({context,proof});assert.equal(result.ok,true);
  let previous=null,purges=0;
  for(let i=0;i<6;i++){
   let packet;
   const v=owner.attach({binding:result.binding,mode:i%2?"PESTANA":"EMBEBIDO",proof,deliver:p=>{packet=p;return true},purge:()=>{purges++;return true}});
   assert.equal(v.ok,true);assert.deepEqual(packet.binding,result.binding);assert.equal(v.handle.ack(packet.sequence),true);assert.equal(v.handle.commit(proof).ok,true);previous=v;
  }
  assert.equal(purges,5);assert.equal(f.messages.filter(m=>m.op==="start").length,1);assert.equal(f.counts().captured,1);
  f.revoke();assert.equal(purges,6);assert.equal(f.counts().cleared,1);assert.equal(ctl.isViewCurrent(),false);assert.equal(previous.handle.ready(),false);
 }finally{owner.revoke();ctl?.stop()}
});

import "./session-view-owner.test.mjs";


test("R04 provider failure surfaces exact reason without retry or extra transfer in controller",async()=>{
 const f=fixture({windowError:"provider-rate-limit"}),stages=[];
 const s=await startDocumentOpiSession({...f.args,onTechnicalState:x=>stages.push(x)});
 try{
   const w={...f.opts().binding,source:"remote-1",sequence:1,startMs:0,endMs:6500,wav:audio()};
   await assert.rejects(()=>f.opts().send(w),/provider-rate-limit/);
   assert.equal(stages.at(-1).stage,"RELAY_FAILED");
   assert.equal(stages.at(-1).reasonCode,"provider-rate-limit");
   assert.equal(f.messages.filter(m=>m.op==="window").length,1);
 }finally{s.stop()}
});
