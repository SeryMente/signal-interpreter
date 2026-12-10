import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import "../../extension/tra-opi/protocol.js";
import "../../extension/tra-opi/live-broker.js";
import {createOpiRelayService} from "./relay-service.mjs";
const P=globalThis.SignalOpiProtocol,B=globalThis.SignalOpiLiveBroker;
const origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj",endpoint="https://relay.invalid/opi";
const context={ok:true,callId:"call-A",tabId:17,documentId:"doc-A",callStartedAt:"2026-12-06T20:00:00Z",microphoneAllowed:true};
const topology={ok:true,micGuardActive:true,outgoingTrackIds:["M"],renderedTrackIds:["B","A"]};
const binding=P.startMetadata({...context,sources:[{id:"mic",kind:"microphone",trackId:"M"},{id:"remote-1",kind:"remote",trackId:"A"},{id:"remote-2",kind:"remote",trackId:"B"}]});
const event=()=>{const f=new Set();return {addListener:x=>f.add(x),fire:x=>{for(const cb of [...f])cb(x);}};};
function mockPort(){
 const waiting=new Map(),events=[],onMessage=event(),onDisconnect=event();let serial=0,disconnected=false;
 const port={name:B.PORT,sender:{id:"ext",frameId:0,documentId:context.documentId,tab:{id:17}},onMessage,onDisconnect,
   postMessage:m=>{if(m.event){events.push(m);return;}const fn=waiting.get(m.id);if(fn){waiting.delete(m.id);fn(m);}},
   disconnect:()=>{if(disconnected)return;disconnected=true;onDisconnect.fire();}};
 const request=(op,args={})=>new Promise(resolve=>{const id="r"+(++serial);waiting.set(id,resolve);onMessage.fire({id,op,...args});});
 return {port,request,events,disconnect:port.disconnect,fire:onMessage.fire};
}
async function fixture(configured=true,options={}){
 let current={...context},liveTopology={...topology},allowed=true,network=0,preflights=0,uploads=0,sourceReads=0,secretReads=0;
 const rows=new Map(); // Test double only; never deployment storage.
 const admissionStore={async claimStart(r){if(rows.has(r.id))return false;rows.set(r.id,{...r});return true},async readStarted(id){return rows.has(id)?{...rows.get(id)}:null}};
 const authority=createOpiRelayService({endpoint,allowedOrigin:origin,admissionStore,signingKey:randomBytes(32),readAuthority:async({binding:b})=>{
   if(!allowed||!P.sameStart(b,binding))return null;
   return {binding,expiresAt:Date.now()+120000,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,
     sources:binding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:true,role:[P.ROLE.interpreter,P.ROLE.client,P.ROLE.lep][i]}))};
 },getCredential:async()=>{secretReads++;return "fixture-secret";},
   fetchImpl:async()=>{network++;return new Response(JSON.stringify({text:"No.",language:"en",segments:[{start:0,end:.4,text:"No."}]}));}});
 const fetchImpl=async(url,init)=>{assert.equal(url,endpoint);if(init.headers["Content-Type"]==="application/json")preflights++;else if(init.headers["Content-Type"]==="application/octet-stream")uploads++;
   const headers=new Headers(init.headers);headers.set("origin",origin);const response=await authority.handle(new Request(url,{...init,headers}));
   if(options.muteOnMicPreflight&&headers.get("content-type")==="application/json"){
     const input=JSON.parse(init.body);
     if(input.schema==="msi-opi-window-preflight/v1"&&input.binding.source==="mic")current={...current,microphoneAllowed:false};
   }
   return response;};
 let inspections=0;
 const broker=B.createOpiLiveBroker({endpoint:configured?endpoint:null,readContext:async()=>{sourceReads++;await options.beforeRead?.();return {...current};},
  inspectTopology:async()=>{sourceReads++;await options.beforeInspect?.(++inspections);return {ok:true,context:{...current},topology:liveTopology};},fetchImpl,now:options.now||Date.now});
 const grant=await authority.issueGrant(binding,{ttlMs:60000});
 return {broker,grant,newGrant:()=>authority.issueGrant(binding,{ttlMs:60000}),setContext:v=>{current={...current,...v};},setTopology:v=>{liveTopology={...liveTopology,...v};},revoke:()=>{allowed=false;},
   counts:()=>({network,preflights,uploads,sourceReads,secretReads})};
}
function audio(){
 const b=new ArrayBuffer(P.WAV_BYTES),v=new DataView(b),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 tag(0,"RIFF");v.setUint32(4,P.WAV_BYTES-8,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,P.WAV_BYTES-44,true);
 return Buffer.from(b).toString("base64");
}
function win(sessionId,source="remote-1",sequence=1){return {window:{sessionId,callId:binding.callId,tabId:binding.tabId,source,sequence,startMs:(sequence-1)*6000,endMs:(sequence-1)*6000+6500},wav:audio()};}
test("unconfigured provider and absent grant fail before source inspection or audio",async()=>{
 for(const configured of [false,true]){
   const f=await fixture(configured),p=mockPort();f.broker.attach(p.port);
   const r=await p.request("start",{explicitStart:true,binding});
   assert.equal(r.reasonCode,configured?"grant-missing":"provider-unconfigured");assert.equal(f.counts().sourceReads,0);assert.equal(f.counts().network,0);p.disconnect();
 }
});
test("live broker exact document grant, preflight before capture, bounded windows, independent MIC and role policy",async()=>{
 const f=await fixture(),p=mockPort();assert.equal(f.broker.installGrant(17,f.grant.token).ok,true);f.broker.attach(p.port);
 const start=await p.request("start",{explicitStart:true,binding});assert.equal(start.ok,true);
 assert.equal(start.lease.sessionId,f.grant.sessionId);assert.equal(start.lease.sources[1].role,P.ROLE.client);
 assert.ok(!JSON.stringify(start).includes(f.grant.token));assert.ok(!JSON.stringify(start).includes("fixture-secret"));assert.equal(Object.hasOwn(start.lease,"admissionProof"),false);
 assert.equal(f.counts().preflights,1);assert.equal(f.counts().network,0);assert.equal(f.broker.status(17).grantAvailable,false);
 const second=mockPort();f.broker.attach(second.port);assert.equal((await second.request("start",{explicitStart:true,binding})).reasonCode,"session-active");second.disconnect();
 assert.equal((await p.request("window",win(start.lease.sessionId))).data.segments[0].text,"No.");
 assert.equal(f.counts().network,1);
 assert.equal((await p.request("window",win(start.lease.sessionId))).reasonCode,"invalid-window");
 assert.equal(f.counts().network,1);
 f.setContext({microphoneAllowed:false});
 assert.equal((await p.request("check",{sessionId:start.lease.sessionId})).microphoneAllowed,false);
 assert.equal((await p.request("window",win(start.lease.sessionId,"mic"))).reasonCode,"capture-permission");
 assert.equal((await p.request("window",win(start.lease.sessionId,"remote-2"))).ok,true);
 assert.equal(f.counts().network,2);
 f.revoke();assert.equal((await p.request("window",win(start.lease.sessionId,"remote-1",2))).reasonCode,"capture-permission");
 assert.equal(f.counts().network,2);assert.equal(f.counts().uploads,2);assert.equal(p.events.at(-1).event,"revoked");
 assert.equal(f.broker.status(17).active,false);p.disconnect();
});
test("wrong document binding, replaced track, disconnected worker, and missing explicit start fail closed",async()=>{
 const a=await fixture(),p=mockPort();a.broker.installGrant(17,a.grant.token);a.broker.attach(p.port);
 assert.equal((await p.request("start",{explicitStart:false,binding})).reasonCode,"capture-permission");
 assert.equal((await p.request("start",{explicitStart:true,binding:{...binding,documentId:"doc-B"}})).reasonCode,"identity-lost");
 assert.equal(a.counts().preflights,0);p.disconnect();
 const f=await fixture(),q=mockPort();f.broker.installGrant(17,f.grant.token);f.broker.attach(q.port);
 const start=await q.request("start",{explicitStart:true,binding});assert.equal(start.ok,true);
 f.setTopology({renderedTrackIds:["C","A"]});
 assert.equal((await q.request("window",win(start.lease.sessionId))).reasonCode,"identity-lost");
 assert.equal(f.counts().network,0);q.disconnect();assert.equal(f.broker.status(17).active,false);
});

test("availability is safe and does not reveal the capability",async()=>{
 const f=await fixture(),p=mockPort();f.broker.installGrant(17,f.grant.token);f.broker.attach(p.port);
 const r=await p.request("availability");assert.equal(r.configured,true);assert.equal(r.grantAvailable,true);
 assert.ok(!JSON.stringify(r).includes(f.grant.token));assert.equal(f.counts().network,0);p.disconnect();
});

test("MIC mute between metadata approval and audio upload pauses only MIC; remote stays active",async()=>{
 const f=await fixture(true,{muteOnMicPreflight:true}),p=mockPort();f.broker.installGrant(17,f.grant.token);f.broker.attach(p.port);
 const start=await p.request("start",{explicitStart:true,binding});assert.equal(start.ok,true);
 const denied=await p.request("window",win(start.lease.sessionId,"mic"));assert.equal(denied.reasonCode,"capture-permission");
 assert.equal(f.counts().uploads,0);assert.equal(f.counts().network,0);assert.equal(f.broker.status(17).active,true);assert.equal(p.events.length,0);
 assert.equal((await p.request("window",win(start.lease.sessionId,"remote-1"))).ok,true);assert.equal(f.counts().uploads,1);assert.equal(f.counts().network,1);p.disconnect();
});

function deferred(){
 let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};
}
test("cancelled start cannot release a newer reservation on the same port",{timeout:5000},async()=>{
 const first=deferred(),second=deferred(),enteredFirst=deferred(),enteredSecond=deferred();
 const f=await fixture(true,{beforeInspect:async n=>{
   if(n===1){enteredFirst.resolve();await first.promise;}
   if(n===2){enteredSecond.resolve();await second.promise;}
 }}),p=mockPort(),rival=mockPort();
 f.broker.attach(p.port);f.broker.attach(rival.port);
 try{
   assert.equal(f.broker.installGrant(17,f.grant.token).ok,true);
   const oldStart=p.request("start",{explicitStart:true,binding});await enteredFirst.promise;
   assert.equal((await p.request("stop")).ok,true);
   const grant=await f.newGrant();assert.equal(f.broker.installGrant(17,grant.token).ok,true);
   const newStart=p.request("start",{explicitStart:true,binding});await enteredSecond.promise;
   first.resolve();assert.equal((await oldStart).ok,false);
   assert.equal(f.broker.status(17).active,true);
   assert.equal((await rival.request("start",{explicitStart:true,binding})).reasonCode,"session-active");
   second.resolve();const active=await newStart;assert.equal(active.ok,true);assert.equal(active.lease.sessionId,grant.sessionId);
   assert.equal(f.broker.status(17).active,true);assert.equal(f.counts().network,0);
 }finally{first.resolve();second.resolve();p.disconnect();rival.disconnect();}
});
test("a cancelled session check cannot revoke a replacement session",{timeout:5000},async()=>{
 const held=deferred(),entered=deferred();let pause=false;
 const f=await fixture(true,{beforeRead:async()=>{if(pause){pause=false;entered.resolve();await held.promise;}}}),p=mockPort();
 f.broker.attach(p.port);
 try{
   f.broker.installGrant(17,f.grant.token);
   const old=await p.request("start",{explicitStart:true,binding});assert.equal(old.ok,true);
   pause=true;const stale=p.request("check",{sessionId:old.lease.sessionId});await entered.promise;
   assert.equal((await p.request("stop")).ok,true);
   const grant=await f.newGrant();assert.equal(f.broker.installGrant(17,grant.token).ok,true);
   const active=await p.request("start",{explicitStart:true,binding});assert.equal(active.ok,true);
   held.resolve();assert.equal((await stale).ok,false);
   assert.equal(f.broker.status(17).active,true);assert.equal(p.events.length,0);
   assert.equal((await p.request("check",{sessionId:active.lease.sessionId})).ok,true);
   assert.equal(f.counts().network,0);
 }finally{held.resolve();p.disconnect();}
});

test("lease expiring during final start inspection cannot activate capture or retain the tab",async()=>{
 let clock=Date.now(),expiresAt;
 const f=await fixture(true,{now:()=>clock,beforeInspect:async n=>{if(n===2)clock=expiresAt;}}),p=mockPort();
 expiresAt=f.grant.expiresAt;f.broker.attach(p.port);
 try{
   assert.equal(f.broker.installGrant(17,f.grant.token).ok,true);
   const result=await p.request("start",{explicitStart:true,binding});
   assert.equal(result.ok,false);assert.equal(result.reasonCode,"capture-permission");
   assert.equal(Object.hasOwn(result,"lease"),false);
   assert.equal(f.broker.status(17).active,false);assert.equal(f.broker.status(17).grantAvailable,false);
   assert.equal(f.counts().network,0);assert.equal(f.counts().uploads,0);
 }finally{p.disconnect();}
});
test("lease expiring while a context check is in flight revokes only the ASR session",async()=>{
 let clock=Date.now(),expiresAt,expire=false;
 const f=await fixture(true,{now:()=>clock,beforeRead:async()=>{if(expire)clock=expiresAt;}}),p=mockPort();
 expiresAt=f.grant.expiresAt;f.broker.attach(p.port);
 try{
   f.broker.installGrant(17,f.grant.token);
   const start=await p.request("start",{explicitStart:true,binding});assert.equal(start.ok,true);
   expire=true;
   const result=await p.request("check",{sessionId:start.lease.sessionId});
   assert.equal(result.ok,false);assert.equal(result.reasonCode,"capture-permission");
   assert.equal(f.broker.status(17).active,false);
   assert.deepEqual(p.events,[{event:"revoked",reasonCode:"capture-permission"}]);
   assert.equal(f.counts().network,0);assert.equal(f.counts().uploads,0);
 }finally{p.disconnect();}
});
test("unavailable context read fails closed immediately without a follow-up window",async()=>{
 let unavailable=false;
 const f=await fixture(true,{beforeRead:async()=>{if(unavailable)throw Error("fixture-read-failed");}}),p=mockPort();
 f.broker.attach(p.port);
 try{
   f.broker.installGrant(17,f.grant.token);
   const start=await p.request("start",{explicitStart:true,binding});assert.equal(start.ok,true);
   unavailable=true;
   const result=await p.request("check",{sessionId:start.lease.sessionId});
   assert.equal(result.ok,false);assert.equal(result.reasonCode,"identity-lost");
   assert.equal(f.broker.status(17).active,false);
   assert.deepEqual(p.events,[{event:"revoked",reasonCode:"identity-lost"}]);
   assert.equal(f.counts().network,0);
 }finally{p.disconnect();}
});
test("expiry during the last upload or publication check denies audio or discards late text",async()=>{
 for(const expiryInspection of [4,5]){
   let clock=Date.now(),expiresAt;
   const f=await fixture(true,{now:()=>clock,beforeInspect:async n=>{if(n===expiryInspection)clock=expiresAt;}}),p=mockPort();
   expiresAt=f.grant.expiresAt;f.broker.attach(p.port);
   try{
     f.broker.installGrant(17,f.grant.token);
     const start=await p.request("start",{explicitStart:true,binding});assert.equal(start.ok,true);
     const result=await p.request("window",win(start.lease.sessionId));
     assert.equal(result.ok,false);assert.ok(["capture-permission","cancelled"].includes(result.reasonCode));
     assert.equal(Object.hasOwn(result,"data"),false);assert.equal(f.broker.status(17).active,false);
     assert.deepEqual(p.events,[{event:"revoked",reasonCode:"capture-permission"}]);
     assert.equal(f.counts().uploads,expiryInspection===4?0:1);
     assert.equal(f.counts().network,expiryInspection===4?0:1); // mock provider only
   }finally{p.disconnect();}
 }
});
test("unused installed grant expires at the exact fifteen-minute boundary",async()=>{
 let clock=Date.now();
 const f=await fixture(true,{now:()=>clock});
 assert.equal(f.broker.installGrant(17,f.grant.token).ok,true);
 clock+=P.MAX_GRANT_LIFETIME_MS-1;assert.equal(f.broker.status(17).grantAvailable,true);
 clock++;assert.equal(f.broker.status(17).grantAvailable,false);
 assert.equal(f.counts().network,0);
});
