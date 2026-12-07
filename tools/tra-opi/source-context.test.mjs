import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import "../../extension/tra-opi/source-context.js";
const api=globalThis.SignalOpiSource;
const url="https://app.cloudinterpreter.com/call/call-A";
function fixture(){
 const tab={id:17,url};
 return {extensionId:"ext",sender:{id:"ext",tab:{...tab},url,origin:"https://app.cloudinterpreter.com",frameId:0,documentId:"doc-A",documentLifecycle:"active"},
   tab,state:{callId:"call-A",callSourceTabId:17,callStartedAt:"2026-12-06T20:00:00Z",microphoneMuted:false,microphoneOutputMuted:false,microphoneMuteStatus:"applied",microphoneOutputStatus:"applied",microphoneOutputSenderCount:1,microphoneOutputTrackCount:1},labLocked:false};
}
test("exact browser source context, not capture permission",()=>{
 const x=api.bind(fixture());
 assert.equal(x.ok,true);assert.equal(x.microphoneAllowed,true);assert.equal(x.captureAuthorized,false);assert.equal(x.rolesVerified,false);
 assert.equal(x.documentId,"doc-A");assert.equal(x.tabId,17);
});
test("deny URL-only, wrong frame, sender, document, tab, route, pending call end, lab",()=>{
 const mutations=[
  f=>f.state={}, f=>f.sender.frameId=1, f=>f.sender.id="other", f=>delete f.sender.documentId,
  f=>f.sender.documentLifecycle="cached",f=>f.sender.origin="https://evil.invalid",f=>f.tab.id=99,
  f=>f.tab.url=url+"/rate",f=>f.tab.pendingUrl="https://app.cloudinterpreter.com/profile/a",
  f=>f.sender.tab.url="https://evil.invalid/call/call-A",f=>f.state.callId="other",f=>f.state.callSourceTabId=99,
  f=>f.state.pendingCallEnd={reason:"end"},f=>f.labLocked=true,f=>f.state.callStartedAt="invalid",
  f=>f.tab.discarded=true
 ];
 for(const mutate of mutations){const f=fixture();mutate(f);assert.equal(api.bind(f).ok,false);}
});
test("MIC permission fails closed independently of read-only source identity",()=>{
 for(const [k,v] of Object.entries({microphoneMuted:true,microphoneOutputMuted:true,microphoneMuteStatus:"pending",microphoneOutputStatus:"error",microphoneOutputSenderCount:0,microphoneOutputTrackCount:0})){
  const f=fixture();f.state[k]=v;const r=api.bind(f);assert.equal(r.ok,true);assert.equal(r.microphoneAllowed,false);
 }
});
test("revalidation detects document replacement, call reuse and tab switch",()=>{
 const a=api.bind(fixture());
 for(const mutate of [f=>f.sender.documentId="doc-B",f=>f.state.callStartedAt="2026-12-06T20:01:00Z",f=>f.tab.id=21]){
  const f=fixture();mutate(f);assert.equal(api.same(a,api.bind(f)),false);
 }
 assert.equal(api.same(a,api.bind(fixture())),true);
});
test("read-only real-object topology probe deduplicates and never attributes roles",()=>{
 const track=(id)=>Object.freeze({id,kind:"audio",readyState:"live",enabled:true,stop(){throw Error("unexpected stop");},clone(){throw Error("unexpected clone");}});
 const mic=track("mic-A"),remoteA=track("remote-A"),remoteB=track("remote-B");
 const w={__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__:{version:"2.0",active:true,emergencyReleased:false,senders:new Set([Object.freeze({track:mic})])}};
 w.top=w;
 const element=Object.freeze({srcObject:Object.freeze({getAudioTracks:()=>[mic,remoteA,remoteB]})});
 const keys=["window","location","document"],prior=Object.fromEntries(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 try{
  globalThis.window=w;globalThis.location={origin:"https://app.cloudinterpreter.com",pathname:"/call/call-A"};
  globalThis.document={querySelectorAll:s=>{assert.equal(s,"audio,video");return [element,element];}};
  const r=api.topology(api.probe("call-A"));assert.equal(r.ok,true);
  assert.deepEqual(r.outgoingTrackIds,["mic-A"]);assert.deepEqual(r.renderedTrackIds,["remote-A","remote-B"]);
  assert.equal(r.remoteTopology,"two-candidates");assert.equal(r.rolesVerified,false);assert.equal(r.captureAuthorized,false);
  assert.equal(api.probe("call-B").ok,false);
  w.__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__.emergencyReleased=true;
  assert.equal(api.topology(api.probe("call-A")).outboundCandidate,false);
 }finally{for(const k of keys){if(prior[k])Object.defineProperty(globalThis,k,prior[k]);else delete globalThis[k];}}
});
test("mixed, malformed or ambiguous source metadata does not grant capture",()=>{
 assert.equal(api.topology({ok:true,guardActive:true,outgoing:["mic"],rendered:["r"]}).remoteTopology,"single-or-mixed");
 for(const p of [{ok:true,guardActive:true,outgoing:["mic"],rendered:["mic"]},{ok:true,guardActive:false,outgoing:["mic"],rendered:[]},{ok:true,guardActive:true,outgoing:[],rendered:["r","r"]},{ok:true,guardActive:true,outgoing:[],rendered:["invalid id"]}])assert.equal(api.topology(p).ok,false);
});
test("production handler binds browser document before and after probe; no audio operation",()=>{
 const bg=fs.readFileSync(new URL("../../extension/background.js",import.meta.url),"utf8");
 const source=fs.readFileSync(new URL("../../extension/tra-opi/source-context.js",import.meta.url),"utf8");
 const overlay=fs.readFileSync(new URL("../../extension/tra-opi/call-document.js",import.meta.url),"utf8");
 assert.ok(bg.includes('"tra-opi/source-context.js"')&&bg.includes('documentIds:[before.documentId]')&&bg.includes("SignalOpiSource.same(before,after)"));
 assert.ok(bg.includes('message.type === "SIGNAL_OPI_SOURCE_CONTEXT"'));
 assert.ok(overlay.includes('requestOpiSource("SIGNAL_OPI_SOURCE_PROBE")'));
 assert.ok(!/\b(getUserMedia|captureStream|tabCapture|fetch|replaceTrack)\s*\(/.test(source));
});

test("resolve only the exact attested document track objects; never infer roles or grant capture",()=>{
 const t=id=>Object.freeze({id,kind:"audio",readyState:"live"});
 const mic=t("M"),a=t("A"),b=t("B"),other=t("X");
 const observed=api.topology({ok:true,guardActive:true,outgoing:["M"],rendered:["B","A"]});
 const doc=tracks=>({querySelectorAll:()=>tracks.map(track=>({srcObject:{getAudioTracks:()=>[track]}}))});
 const good=api.resolveDocumentTracks(doc([b,mic,a,other,a]),observed);
 assert.equal(good.ok,true);assert.equal(good.captureAuthorized,false);assert.equal(good.rolesVerified,false);
 assert.deepEqual(good.sources.map(s=>s.id),["mic","remote-1","remote-2"]);
 assert.equal(good.sources[0].track,mic);assert.equal(good.sources[1].track,a);assert.equal(good.sources[2].track,b);
 assert.ok(good.sources.every(s=>!s.role));
 assert.equal(api.resolveDocumentTracks(doc([a,b]),observed).reasonCode,"outgoing-track-reference-unavailable");
 assert.equal(api.resolveDocumentTracks(doc([mic,a]),observed).reasonCode,"remote-track-reference-unavailable");
 assert.equal(api.resolveDocumentTracks(doc([mic,a,b,t("B")]),observed).reasonCode,"source-track-collision");
 assert.equal(api.resolveDocumentTracks(doc([mic,a,b]),{...observed,micGuardActive:false}).ok,false);
 assert.equal(api.resolveDocumentTracks(doc([mic,a,b]),{...observed,renderedTrackIds:["A","A"]}).ok,false);
});

test("call document adapter performs no autonomous probe and rejects route changes",async()=>{
 const code=fs.readFileSync(new URL("../../extension/tra-opi/call-document.js",import.meta.url),"utf8");
 const f=fixture(),window={},location={origin:"https://app.cloudinterpreter.com",pathname:"/call/call-A"};
 window.top=window;let calls=0,resolve;
 const sandbox={window,location,SignalOpiSource:api,chrome:{runtime:{sendMessage:()=>{calls++;return new Promise(r=>resolve=r)}}}};
 vm.runInNewContext(code,sandbox);
 assert.equal(calls,0);
 const pending=sandbox.SignalOpiCallDocument.readContext();
 assert.equal(calls,1);location.pathname="/call/call-B";resolve(api.bind(f));
 assert.equal((await pending).reasonCode,"identity-lost");
 location.pathname="/profile/a";
 assert.equal((await sandbox.SignalOpiCallDocument.probe()).reasonCode,"source-route");
 assert.equal(calls,1);
});
