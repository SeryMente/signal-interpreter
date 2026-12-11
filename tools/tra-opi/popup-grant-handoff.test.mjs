// Isolated synthetic authority and Chrome boundary; actual relay, signer,
 // popup adapter, worker broker and port client. No real provider or devices.
import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import "../../extension/tra-opi/protocol.js";
import "../../extension/tra-opi/live-broker.js";
import {createPortClient,PORT} from "../../extension/tra-opi/live-controller.mjs";
import {createOpiRelayService} from "./relay-service.mjs";
import {createPopupGrantInstaller} from "../../extension/tra-opi/popup-grant.mjs";
import {fixtureAdmissionStore} from "./fixture-admission-store.mjs";
const P=globalThis.SignalOpiProtocol;
const endpoint="https://msi-fixture.invalid/opi",origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj";
const ctx={ok:true,callId:"synthetic-call",tabId:17,documentId:"synthetic-doc",callStartedAt:"2026-12-10T12:00:00Z",microphoneAllowed:false};
const binding=P.startMetadata({...ctx,sources:[{id:"mic",kind:"microphone",trackId:"M"},{id:"remote-1",kind:"remote",trackId:"A"}]});
globalThis.Event=class FixtureEvent{constructor(trusted){this.isTrusted=trusted}};
const click=()=>new Event(true),fake=()=>new Event(false);
function evt(){const set=new Set();return {addListener:f=>set.add(f),removeListener:f=>set.delete(f),fire:(...a)=>{for(const f of [...set])f(...a)}}}
function pair(){
 const a=evt(),b=evt(),ad=evt(),bd=evt();let closed=false;
 const close=()=>{if(closed)return;closed=true;queueMicrotask(()=>{ad.fire();bd.fire()})};
 return {client:{name:PORT,onMessage:a,onDisconnect:ad,disconnect:close,postMessage:m=>{if(!closed)queueMicrotask(()=>!closed&&b.fire(structuredClone(m)))}},
 broker:{name:PORT,sender:{tab:{id:ctx.tabId},frameId:0,documentId:ctx.documentId},onMessage:b,onDisconnect:bd,disconnect:close,postMessage:m=>{if(!closed)queueMicrotask(()=>!closed&&a.fire(structuredClone(m)))}}}
}
function setup({configured=true,policy=true,credential=true,readbackFault=false}={}){
 let allowed=policy,hasKey=credential,identity={...ctx},tab={id:ctx.tabId,url:"https://app.cloudinterpreter.com/call/synthetic-call"},lab=false;
 let providerCalls=0,credentialReads=0,authorityReads=0,relayCalls=0,requests=[],storageReads=0,tabReads=0,interceptStatus=null,interceptInstall=null;
 const admission=fixtureAdmissionStore({readbackFault});
 const service=createOpiRelayService({endpoint,allowedOrigin:origin,signingKey:randomBytes(32),admissionStore:admission.store,
   readAuthority:async({binding:requested})=>{authorityReads++;if(!allowed||!P.sameStart(requested,binding))return null;
   return {binding,expiresAt:Date.now()+90000,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,sources:binding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:i===0,role:i===0?P.ROLE.interpreter:null}))}},
   getCredential:async()=>{credentialReads++;return hasKey?"synthetic-key":null},
   fetchImpl:async()=>{providerCalls++;throw Error("provider I/O forbidden in handoff suite")}});
 const topology={ok:true,micGuardActive:true,outgoingTrackIds:["M"],renderedTrackIds:["A"]};
 const broker=globalThis.SignalOpiLiveBroker.createOpiLiveBroker({endpoint:configured?endpoint:null,
   readContext:async()=>({...identity}),inspectTopology:async()=>({ok:true,context:{...identity},topology}),
   fetchImpl:async(url,init)=>{relayCalls++;const h=new Headers(init.headers);h.set("origin",origin);return service.handle(new Request(url,{...init,headers:h}))}});
 const chromeApi={tabs:{query:async()=>{tabReads++;return [{...tab}]}},storage:{local:{get:async()=>{storageReads++;return {effectifState:{callId:identity.callId,callSourceTabId:identity.tabId,callStartedAt:identity.callStartedAt,pendingCallEnd:identity.pendingCallEnd},signalLabLock:lab}}}},
   runtime:{sendMessage:async m=>{requests.push({type:m.type,tabId:m.tabId,keys:Object.keys(m).sort()});
   if(m.type==="SIGNAL_OPI_PROVIDER_STATUS"){interceptStatus?.();return broker.status(m.tabId)}
   if(m.type==="SIGNAL_OPI_INSTALL_GRANT"){const r=broker.installGrant(m.tabId,m.token);interceptInstall?.();return r}
   throw Error("unexpected message")}}};
 const installer=createPopupGrantInstaller({chromeApi});
 return {service,broker,installer,admission,issue:()=>service.issueGrant(binding,{ttlMs:60000}),open:()=>{const p=pair();broker.attach(p.broker);return createPortClient(p.client)},
   revoke:()=>allowed=false,withdrawKey:()=>hasKey=false,change:()=>{identity={...identity,callStartedAt:"2026-12-10T12:01:00Z"}},setLab:()=>lab=true,setTab:x=>tab={...tab,...x},afterStatus:f=>interceptStatus=f,afterInstall:f=>interceptInstall=f,
   counts:()=>({providerCalls,credentialReads,authorityReads,relayCalls,requests,storageReads,tabReads}),cleanup:()=>{installer.dispose();broker.closeTab(ctx.tabId)}}
}
test("missing independent authority fails before token issuance or secret read",async()=>{
 const f=setup({policy:false});try{await assert.rejects(f.issue(),e=>e.code==="capture-permission");assert.equal(f.counts().credentialReads,0);assert.equal(f.counts().providerCalls,0)}finally{f.cleanup()}
});
test("no public issuance; only exact HTTPS route accepts metadata",async()=>{
 const f=setup();try{
  const g=await f.issue();const before=f.counts().authorityReads;
  for(const url of [endpoint+"/issue",endpoint+"?issue=true","https://elsewhere.invalid/opi","http://msi-fixture.invalid/opi"]){
   const r=await f.service.handle(new Request(url,{method:"POST",headers:{origin,authorization:"Bearer "+g.token,"content-type":"application/json"},body:JSON.stringify({schema:"msi-opi-issue/v1",binding})}));assert.equal(r.status,404);assert.equal(r.headers.get("cache-control"),"no-store")
  }
  assert.equal(f.counts().authorityReads,before);
  const q=await f.service.handle(new Request(endpoint,{method:"POST",headers:{origin,authorization:"Bearer "+g.token,"content-type":"application/json"},body:JSON.stringify({schema:"msi-opi-issue/v1",binding})}));assert.equal(q.status,400);assert.equal(f.counts().providerCalls,0)
 }finally{f.cleanup()}
});
test("signed grant -> popup -> actual broker -> server start preflight; no capture or provider",async()=>{
 const f=setup();let client;try{
 const g=await f.issue(),input={value:g.token};
 const r=await f.installer.install(click(),input);assert.equal(input.value,"");assert.deepEqual(r,{ok:true,state:"GRANT_STORED_PREFLIGHT_REQUIRED",reasonCode:null,captureVerified:false,providerVerified:false});
 assert.equal(f.broker.status(ctx.tabId).grantAvailable,true);assert.equal(f.broker.status(ctx.tabId).active,false);
 assert.equal(f.counts().relayCalls,0);assert.equal(f.counts().credentialReads,0);
 client=f.open();const started=await client.request("start",{explicitStart:true,binding});
 assert.equal(started.lease.sessionId,g.sessionId);assert.equal(started.lease.binding.documentId,ctx.documentId);
 assert.equal(Object.hasOwn(started.lease,"admissionProof"),false);assert.equal(f.admission.count(),1);
 assert.equal(started.microphoneAllowed,false);assert.equal(f.broker.status(ctx.tabId).grantAvailable,false);assert.equal(f.broker.status(ctx.tabId).active,true);
 assert.equal(f.counts().relayCalls,1);assert.equal(f.counts().providerCalls,0);
 assert.deepEqual(f.counts().requests.map(x=>x.type),["SIGNAL_OPI_PROVIDER_STATUS","SIGNAL_OPI_INSTALL_GRANT"]);
 assert.equal(JSON.stringify(r).includes(g.token),false);
 }finally{client?.close();f.cleanup()}
});
test("untrusted gesture and malformed token are denied without IPC",async()=>{
 const f=setup();try{const input={value:"not-a-token"};assert.equal((await f.installer.install(fake(),input)).ok,false);assert.equal(input.value,"not-a-token");assert.equal((await f.installer.install(click(),input)).ok,false);assert.equal(input.value,"");assert.equal(f.counts().requests.length,0);assert.equal(f.counts().storageReads,0)}finally{f.cleanup()}
});
test("unconfigured provider, lab lock, wrong route or pending navigation do not install",async()=>{
 for(const mode of ["unconfigured","lab","route","pending","discarded"]){
 const f=setup({configured:mode!=="unconfigured"});try{
 if(mode==="lab")f.setLab();if(mode==="route")f.setTab({url:"https://example.invalid/call/synthetic-call"});if(mode==="pending")f.setTab({pendingUrl:"https://app.cloudinterpreter.com/call/different"});if(mode==="discarded")f.setTab({discarded:true});
 const input={value:(await f.issue()).token};const r=await f.installer.install(click(),input);
 assert.equal(r.ok,false);assert.equal(input.value,"");assert.equal(f.counts().requests.some(x=>x.type==="SIGNAL_OPI_INSTALL_GRANT"),false);assert.equal(f.counts().relayCalls,0)
 }finally{f.cleanup()}}
});
test("call identity changes before install, no token passed to worker",async()=>{
 const f=setup();try{f.afterStatus(f.change);const input={value:(await f.issue()).token};const r=await f.installer.install(click(),input);assert.equal(r.reasonCode,"identity-lost");assert.equal(f.counts().requests.length,1);assert.equal(f.broker.status(ctx.tabId).grantAvailable,false)}finally{f.cleanup()}
});
test("revocation after grant storage denies start; grant consumed without provider",async()=>{
 const f=setup();let c;try{const g=await f.issue();assert.equal((await f.installer.install(click(),{value:g.token})).ok,true);f.revoke();c=f.open();await assert.rejects(c.request("start",{explicitStart:true,binding}),e=>e.code==="capture-permission");assert.equal(f.broker.status(ctx.tabId).grantAvailable,false);assert.equal(f.broker.status(ctx.tabId).active,false);assert.equal(f.counts().providerCalls,0)}finally{c?.close();f.cleanup()}
});
test("credential withdrawal after issuance denies preflight; not a real provider call",async()=>{
 const f=setup();let c;try{const g=await f.issue();assert.equal((await f.installer.install(click(),{value:g.token})).ok,true);f.withdrawKey();c=f.open();await assert.rejects(c.request("start",{explicitStart:true,binding}),e=>e.code==="provider-unavailable");assert.equal(f.counts().providerCalls,0);assert.equal(f.broker.status(ctx.tabId).active,false)}finally{c?.close();f.cleanup()}
});
test("wrong call after install is not reported ready and signed preflight cannot authorize replacement",async()=>{
 const f=setup();let c;try{const g=await f.issue();f.afterInstall(f.change);const r=await f.installer.install(click(),{value:g.token});assert.equal(r.reasonCode,"identity-lost");c=f.open();await assert.rejects(c.request("start",{explicitStart:true,binding:{...binding,callStartedAt:"2026-12-10T12:01:00Z"}}),e=>e.code==="capture-permission");assert.equal(f.broker.status(ctx.tabId).active,false);assert.equal(f.counts().providerCalls,0)}finally{c?.close();f.cleanup()}
});
test("server requires HTTPS route and explicitly provided authority and transport",()=>{
 const options={endpoint,allowedOrigin:origin,signingKey:randomBytes(32),admissionStore:fixtureAdmissionStore().store,readAuthority:async()=>null,getCredential:async()=>null,fetchImpl:async()=>{throw Error("forbidden")}};
 for(const delta of [{endpoint:"http://msi-fixture.invalid/opi"},{endpoint:"https://msi-fixture.invalid/"},{endpoint:endpoint+"?x=1"},{readAuthority:undefined},{fetchImpl:undefined},{allowedOrigin:"*"}])assert.throws(()=>createOpiRelayService({...options,...delta}))
});

test("ambiguous admission through popup stays consumed; reinstall cannot release a lease",async()=>{
 const f=setup({readbackFault:true});let c;
 try{
   const g=await f.issue();
   assert.equal((await f.installer.install(click(),{value:g.token})).ok,true);
   c=f.open();await assert.rejects(c.request("start",{explicitStart:true,binding}),e=>e.code==="capture-permission");
   assert.equal(f.admission.count(),1);assert.equal(f.broker.status(ctx.tabId).active,false);
   c.close();c=null;f.admission.restoreReadback();
   assert.equal((await f.installer.install(click(),{value:g.token})).ok,true);
   c=f.open();await assert.rejects(c.request("start",{explicitStart:true,binding}),e=>e.code==="capture-permission");
   assert.equal(f.admission.count(),1);assert.equal(f.broker.status(ctx.tabId).active,false);assert.equal(f.counts().providerCalls,0);
 }finally{c?.close();f.cleanup()}
});
