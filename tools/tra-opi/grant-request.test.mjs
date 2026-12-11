// Exact C08 host; source/Chrome APIs synthetic, no media graph or network.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {randomBytes} from "node:crypto";
import "../../extension/tra-opi/protocol.js";
import "../../extension/tra-opi/live-broker.js";
import {createPortClient,PORT} from "../../extension/tra-opi/live-controller.mjs";
import {createOpiRelayService} from "./relay-service.mjs";
import {createPopupGrantInstaller} from "../../extension/tra-opi/popup-grant.mjs";
import {fixtureAdmissionStore} from "./fixture-admission-store.mjs";
const root=new URL("../../extension/tra-opi/",import.meta.url),hostFile=new URL("../../extension/tra-opi/call-document.js",import.meta.url);
const P=globalThis.SignalOpiProtocol;
const ctx={ok:true,callId:"synthetic-call",documentId:"synthetic-doc",tabId:4,callStartedAt:"2026-12-09T00:00:00Z",microphoneAllowed:false};
const independentBinding={callId:ctx.callId,tabId:ctx.tabId,documentId:ctx.documentId,callStartedAt:ctx.callStartedAt,sources:[{id:"mic",kind:"microphone",trackId:"M"},{id:"remote-1",kind:"remote",trackId:"A"},{id:"remote-2",kind:"remote",trackId:"B"}]};
const tracks=[{id:"M",kind:"audio",readyState:"live"},{id:"B",kind:"audio",readyState:"live"},{id:"A",kind:"audio",readyState:"live"}];
const baseTopo={ok:true,micGuardActive:true,outgoingTrackIds:["M"],renderedTrackIds:["B","A"]};
const flat=x=>JSON.parse(JSON.stringify(x));
function event(){const s=new Set();return {addListener:f=>s.add(f),removeListener:f=>s.delete(f),fire:(...a)=>{for(const f of [...s])f(...a)}}}
function pair(){const a=event(),b=event(),ad=event(),bd=event();let closed=false;
const close=()=>{if(closed)return;closed=true;queueMicrotask(()=>{ad.fire();bd.fire()})};
return {client:{name:PORT,onMessage:a,onDisconnect:ad,disconnect:close,postMessage:m=>{if(!closed)queueMicrotask(()=>!closed&&b.fire(structuredClone(m)))}},
broker:{name:PORT,sender:{tab:{id:ctx.tabId},frameId:0,documentId:ctx.documentId},onMessage:b,onDisconnect:bd,disconnect:close,postMessage:m=>{if(!closed)queueMicrotask(()=>!closed&&a.fire(structuredClone(m)))}}}}
async function setup({reply={configured:true,grantAvailable:false,active:false},context=()=>({...ctx}),probe=()=>({ok:true,context:{...ctx},topology:baseTopo}),objects=()=>tracks,holdProbe=false,realBroker=null}={}){
 let opens=0,reads=0,probes=0,domReads=0,binds=0,network=0;const ops=[],events=new Map();let release;const gate=new Promise(r=>release=r);
 const chrome={runtime:{id:"fixture",getURL:p=>new URL(p.replace("extension/tra-opi/",""),root).href,
 sendMessage:async m=>{if(m.type==="SIGNAL_OPI_SOURCE_PROBE"){probes++;if(holdProbe)await gate;return probe(probes)}reads++;return context(reads)},
 onMessage:event(),onConnect:event(),connect:()=>{opens++;if(realBroker){const p=pair();realBroker.attach(p.broker);const send=p.client.postMessage;p.client.postMessage=m=>{ops.push(m.op);send(m)};return p.client}
 const onMessage=event(),onDisconnect=event();return {onMessage,onDisconnect,disconnect(){onDisconnect.fire()},postMessage(m){ops.push(m.op);if(m.op==="availability")queueMicrotask(()=>onMessage.fire({id:m.id,ok:true,...reply}))}}
 }},storage:{onChanged:event()}};
 const sandbox={chrome,location:{origin:"https://app.cloudinterpreter.com",pathname:"/call/synthetic-call"},
 document:{querySelectorAll(){domReads++;return [{srcObject:{getAudioTracks:()=>objects(domReads)}}]}},
 fetch:()=>{network++;throw Error("no network")},AudioContext:class{constructor(){throw Error("no media")}},AbortController,
 Event:class {constructor(trusted){this.isTrusted=trusted}},addEventListener:(n,f)=>{if(!events.has(n))events.set(n,event());events.get(n).addListener(f)},removeEventListener:(n,f)=>events.get(n)?.removeListener(f),console};
 const realm=vm.createContext(sandbox);vm.runInContext("window=globalThis;window.top=window;",realm);
 vm.runInContext(fs.readFileSync(new URL("source-context.js",root),"utf8"),realm);
 new vm.Script(fs.readFileSync(hostFile,"utf8"),{filename:hostFile.pathname,importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER}).runInContext(realm);
 const api=realm.SignalOpiCallDocument;
 const host=await api.getR04Host({authorizeClaim:()=>false,authorizeAction:()=>false,bindObservation:()=>{binds++;throw Error("no attempt")}});
 return {host,api,click:()=>new realm.Event(true),fake:()=>new realm.Event(false),hide:()=>events.get("pagehide").fire(),release,counts:()=>({opens,reads,probes,domReads,binds,network,ops:[...ops]})};
}
async function until(f){for(let i=0;i<100;i++){if(f())return;await new Promise(r=>setImmediate(r))}throw Error("fixture timeout")}
test("explicit local request gives only canonical frozen non-audio binding; no start or OBS",async()=>{
 const f=await setup();const e=f.click(),r=await f.host.prepareGrantRequest(e);
 assert.deepEqual(flat(r),{state:"GRANT_REQUEST_PREPARED",reasonCode:null,captureVerified:false,providerVerified:false,binding:independentBinding});
 assert.equal(Object.isFrozen(r.binding),true);assert.equal(Object.isFrozen(r.binding.sources),true);assert.ok(r.binding.sources.every(Object.isFrozen));
 assert.deepEqual(f.counts(),{opens:1,reads:3,probes:1,domReads:2,binds:0,network:0,ops:["availability"]});
 assert.equal(f.host.getBinding(),null);assert.equal(f.api.prepareGrantRequest,undefined);
 assert.equal((await f.host.prepareGrantRequest(e)).state,"DENIED");assert.equal(f.counts().probes,1);
});
test("untrusted and forged events never probe, open port or produce metadata",async()=>{
 const f=await setup();for(const e of [f.fake(),{isTrusted:true},undefined]){const r=await f.host.prepareGrantRequest(e);assert.equal(r.state,"DENIED");assert.equal(r.binding,undefined)}
 assert.equal(f.counts().opens,0);assert.equal(f.counts().probes,0);assert.equal(f.counts().domReads,0)
});
test("normal C06 availability remains metadata free; no probe",async()=>{
 const f=await setup();const r=await f.host.checkAvailability(f.click());assert.equal(r.reasonCode,"grant-missing");assert.equal(r.binding,undefined);assert.equal(f.counts().probes,0)
});
test("unconfigured, existing grant, session active and malformed broker cannot probe",async()=>{
 for(const [reply,state] of [[{configured:false,grantAvailable:false,active:false},"UNAVAILABLE"],[{configured:true,grantAvailable:true,active:false},"PREFLIGHT_REQUIRED"],[{configured:true,grantAvailable:false,active:true},"SESSION_PRESENT"],[{configured:true,grantAvailable:null,active:false},"UNAVAILABLE"]]){
 const f=await setup({reply});const r=await f.host.prepareGrantRequest(f.click());assert.equal(r.state,state);assert.equal(r.binding,undefined);assert.equal(f.counts().probes,0)}
});
test("actual source resolution refuses missing outgoing track and duplicate object identities",async()=>{
 for(const [objects,reason] of [[()=>tracks.slice(1),"outgoing-track-reference-unavailable"],[()=>[...tracks,{...tracks[0]}],"source-track-collision"]]){
 const f=await setup({objects});const r=await f.host.prepareGrantRequest(f.click());assert.equal(r.reasonCode,reason);assert.equal(r.binding,undefined)}
});
test("actual source resolution refuses changed track object after async context",async()=>{
 const f=await setup({objects:n=>n===1?tracks:tracks.map(x=>({...x}))});const r=await f.host.prepareGrantRequest(f.click());assert.equal(r.reasonCode,"source-track-changed");assert.equal(r.binding,undefined)
});
test("changed document at probe or final context never exports binding",async()=>{
 for(const opt of [{probe:()=>({ok:true,context:{...ctx,documentId:"replacement"},topology:baseTopo})},{context:n=>({...ctx,documentId:n>=3?"replacement":ctx.documentId})}]){
 const f=await setup(opt);const r=await f.host.prepareGrantRequest(f.click());assert.equal(r.reasonCode,"identity-lost");assert.equal(r.binding,undefined)}
});
test("pagehide and concurrent start while explicit probe is pending",async()=>{
 const f=await setup({holdProbe:true});const pending=f.host.prepareGrantRequest(f.click());await until(()=>f.counts().probes===1);
 assert.equal((await f.host.start(f.click())).ok,false);assert.equal((await f.host.prepareGrantRequest(f.click())).state,"BUSY");f.hide();f.release();
 const r=await pending;assert.equal(r.reasonCode,"identity-lost");assert.equal(r.binding,undefined);assert.equal((await f.host.prepareGrantRequest(f.click())).reasonCode,"identity-lost");assert.equal(f.counts().binds,0)
});
test("exact prepared binding -> independently verified issuer -> existing popup adapter -> real broker preflight; no capture or provider",async()=>{
 const endpoint="https://fixture.invalid/opi",origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj";let provider=0,authorityReads=0,credentialReads=0,relayCalls=0;
 const admission=fixtureAdmissionStore();
 const service=createOpiRelayService({endpoint,allowedOrigin:origin,signingKey:randomBytes(32),admissionStore:admission.store,readAuthority:async({binding})=>{
 authorityReads++;if(!P.sameStart(binding,independentBinding))return null;
 return {binding:independentBinding,expiresAt:Date.now()+90000,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,sources:independentBinding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:i===0,role:i===0?P.ROLE.interpreter:null}))};
 },getCredential:async()=>{credentialReads++;return "synthetic-key"},fetchImpl:async()=>{provider++;throw Error("no provider")}});
 const broker=globalThis.SignalOpiLiveBroker.createOpiLiveBroker({endpoint,readContext:async()=>({...ctx}),inspectTopology:async()=>({ok:true,context:{...ctx},topology:baseTopo}),fetchImpl:async(url,init)=>{relayCalls++;const headers=new Headers(init.headers);headers.set("origin",origin);return service.handle(new Request(url,{...init,headers}))}});
 const f=await setup({realBroker:broker});let c,installer;
 try{
 const r=await f.host.prepareGrantRequest(f.click());assert.deepEqual(flat(r.binding),independentBinding);assert.equal(relayCalls,0);assert.equal(authorityReads,0);
 const grant=await service.issueGrant(r.binding,{ttlMs:60000});
 globalThis.Event=class FixtureEvent{constructor(trusted){this.isTrusted=trusted}};
 installer=createPopupGrantInstaller({chromeApi:{tabs:{query:async()=>[{id:ctx.tabId,url:"https://app.cloudinterpreter.com/call/synthetic-call"}]},storage:{local:{get:async()=>({effectifState:{...ctx,callSourceTabId:ctx.tabId}})}},runtime:{sendMessage:async m=>m.type==="SIGNAL_OPI_PROVIDER_STATUS"?broker.status(m.tabId):broker.installGrant(m.tabId,m.token)}}});
 const input={value:grant.token};const stored=await installer.install(new Event(true),input);assert.equal(stored.state,"GRANT_STORED_PREFLIGHT_REQUIRED");assert.equal(input.value,"");
 assert.equal((await f.host.prepareGrantRequest(f.click())).state,"PREFLIGHT_REQUIRED");assert.equal(f.counts().probes,1);
 const p=pair();broker.attach(p.broker);c=createPortClient(p.client);
 const started=await c.request("start",{explicitStart:true,binding:r.binding});
 assert.equal(started.lease.sessionId,grant.sessionId);assert.equal(Object.hasOwn(started.lease,"admissionProof"),false);assert.equal(admission.count(),1);assert.equal(started.microphoneAllowed,false);assert.equal(broker.status(ctx.tabId).grantAvailable,false);
 assert.equal(relayCalls,1);assert.equal(credentialReads,1);assert.equal(provider,0);assert.equal(f.counts().binds,0);assert.equal(f.counts().network,0);assert.equal(f.host.getBinding(),null)
 }finally{c?.close();installer?.dispose();broker.closeTab(ctx.tabId)}
});
