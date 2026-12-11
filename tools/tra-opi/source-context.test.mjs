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
function spaFixture(){
 const f=fixture(),profilePath="/profile/fixture-A",profileUrl="https://app.cloudinterpreter.com"+profilePath;
 f.sender.url=profileUrl;f.sender.tab.url=profileUrl;
 let calls=0,reads=0,states=0,rows=[{frameId:0,documentId:f.sender.documentId,result:true}],after=null,afterTab=null,afterLocked=false;
 const opts={sender:f.sender,extensionId:f.extensionId,profilePath,
   readTab:async id=>{assert.equal(id,f.tab.id);return {...(++reads>1&&afterTab?afterTab:f.tab)}},
   readState:async()=>({state:{...f.state,...(++states>1?after:null)},labLocked:states>1?afterLocked||f.labLocked:f.labLocked}),
   executeScript:async spec=>{calls++;assert.deepEqual(spec.target,{tabId:17,documentIds:["doc-A"]});
     assert.equal(spec.world,"ISOLATED");assert.deepEqual(spec.args,["call-A"]);return rows}};
 return {f,opts,count:()=>({calls,reads,states}),rows:v=>{rows=v},after:v=>{after=v},afterTab:v=>{afterTab=v},lock:()=>{afterLocked=true}};
}
test("SPA exact profile document is recovered with one isolated proof and fresh state, no capture authority",async()=>{
 const x=spaFixture();assert.equal(api.bind(x.f).ok,false);
 const r=await api.readBoundContext(x.opts);assert.equal(r.ok,true);
 assert.equal(r.callId,"call-A");assert.equal(r.documentId,"doc-A");assert.equal(r.captureAuthorized,false);assert.equal(r.rolesVerified,false);
 assert.deepEqual(x.count(),{calls:1,reads:2,states:2});
 const y=spaFixture();y.f.sender.url=url;y.f.sender.tab.url=url;
 assert.equal((await api.readBoundContext(y.opts)).ok,true);assert.deepEqual(y.count(),{calls:0,reads:1,states:1});
});
test("SPA stale other call, foreign profile, foreign origin, inactive document and unsafe live state deny without probe",async()=>{
 const mutations=[x=>{x.f.sender.url="https://app.cloudinterpreter.com/call/old"},x=>{x.f.sender.tab.url="https://evil.invalid/profile/fixture-A"},
  x=>{x.f.sender.url="https://app.cloudinterpreter.com/profile/other"},x=>{x.f.sender.frameId=1},
  x=>{x.f.sender.documentLifecycle="cached"},x=>{delete x.f.sender.documentId},x=>{x.f.sender.id="foreign"},
  x=>{x.f.tab.pendingUrl="https://app.cloudinterpreter.com/call/next"},x=>{x.f.tab.frozen=true},
  x=>{x.f.state.pendingCallEnd=true},x=>{x.f.state.callId="other"},x=>{x.f.labLocked=true}];
 for(const mutate of mutations){const x=spaFixture();mutate(x);assert.equal((await api.readBoundContext(x.opts)).ok,false);assert.equal(x.count().calls,0);}
});
test("SPA mismatched native document proof, route/frame/result or scripting failure deny",async()=>{
 for(const rows of [[],[{frameId:1,documentId:"doc-A",result:true}],[{frameId:0,documentId:"doc-B",result:true}],
   [{frameId:0,documentId:"doc-A",result:false}],[{frameId:0,documentId:"doc-A",result:true},{frameId:0,documentId:"doc-A",result:true}]]){
  const x=spaFixture();x.rows(rows);assert.equal((await api.readBoundContext(x.opts)).ok,false);
 }
 const x=spaFixture();x.opts.executeScript=async()=>{throw Error("navigation")};assert.equal((await api.readBoundContext(x.opts)).ok,false);
});
test("SPA recheck denies call replacement, route change, lock and end; MIC follows freshest state",async()=>{
 for(const after of [{callId:"other"},{callStartedAt:"2026-12-06T20:01:00Z"},{pendingCallEnd:true},{callSourceTabId:99}]){
  const x=spaFixture();x.after(after);assert.equal((await api.readBoundContext(x.opts)).ok,false);
 }
 const y=spaFixture();y.afterTab({...y.f.tab,url:"https://app.cloudinterpreter.com/profile/fixture-A"});assert.equal((await api.readBoundContext(y.opts)).ok,false);
 const z=spaFixture();z.lock();assert.equal((await api.readBoundContext(z.opts)).reasonCode,"lab-active");
 const m=spaFixture();m.after({microphoneMuted:true});const r=await api.readBoundContext(m.opts);assert.equal(r.ok,true);assert.equal(r.microphoneAllowed,false);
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
 const f=fixture(),window=new EventTarget(),location={origin:"https://app.cloudinterpreter.com",pathname:"/call/call-A"};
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
 // Reuse the actual EventTarget boundary. Retirement must reject the host
 // before any imports, source probe, IPC or capture can run.
 window.dispatchEvent(new Event("pagehide"));
 await assert.rejects(sandbox.SignalOpiCallDocument.getR04Host({}),/identity-lost/);
 assert.equal(calls,1);
});


// Exercise the actual packaged content-script/worker boundary only against
// a disposable local browser profile and an intercepted synthetic document.
// No account, platform request, physical device, live call, relay or provider.
if(process.env.TRA_PLAYWRIGHT_MODULE)test("TRN-11 Chromium source document binding and unconfigured provider gate",{timeout:90000},async()=>{
 const {pathToFileURL,fileURLToPath}=await import("node:url");
 const {createHash}=await import("node:crypto");
 const os=await import("node:os"),path=await import("node:path");
 const {chromium}=await import(pathToFileURL(process.env.TRA_PLAYWRIGHT_MODULE).href);
 const root=fileURLToPath(new URL("../../",import.meta.url));
 const manifest=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));
 const id=[...createHash("sha256").update(Buffer.from(manifest.key,"base64")).digest().subarray(0,16)].map(x=>String.fromCharCode(97+(x>>4),97+(x&15))).join("");
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),"tra-source-fixture-"));
 const fixtureUrl="https://app.cloudinterpreter.com/call/tra-r37-fixture";
 const bg=fs.readFileSync(path.join(root,"extension/background.js"),"utf8");
 const profilePath=/var AUTHORIZED_PROFILE_PATH = "([^"]+)"/.exec(bg)?.[1];
 assert.ok(profilePath,"existing authorized profile route");
 const profileUrl=new URL(profilePath,fixtureUrl).href;
 let ctx;
 try{
   ctx=await chromium.launchPersistentContext(profile,{channel:"chromium",headless:true,args:["--disable-extensions-except="+root,"--load-extension="+root,"--disable-background-networking","--no-proxy-server","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost","--autoplay-policy=no-user-gesture-required"]});
   await ctx.route(/^https?:\/\//,r=>(r.request().url()===fixtureUrl||r.request().url()===profileUrl)?
     r.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>TRA synthetic isolated fixture</title><main>Controlled fixture <button type='button'>End call</button><span>00:01</span></main>"}):r.abort("blockedbyclient"));
   // Use a positively identified packaged extension document for privileged
   // fixture administration. An arbitrary serviceworker event can refer to a
   // Chromium component rather than this extension.
   const control=await ctx.newPage();
   await control.goto("chrome-extension://"+id+"/extension/ui/popup.html");
   await control.waitForFunction(expected=>globalThis.chrome?.runtime?.id===expected&&
     !!chrome.storage?.local&&!!chrome.scripting?.executeScript,id,{timeout:15000});
   // Synthetic state only, with microphone fail-closed and auto-answer off.
   await control.evaluate(async()=>{
     const current=(await chrome.storage.local.get("effectifConfig")).effectifConfig||{};
     await chrome.storage.local.set({signalLabLock:true,effectifConfig:{...current,autoAnswerEnabled:false,transcriptionEnabled:false}});
   });
   // Wait for the actual extension startup before entering the synthetic call.
   // An initial lab lock suppresses ordinary EFFECTIF_EVENT handling; release
   // it BEFORE navigation so the real route event/telemetry can attest the call.
   // Never fabricate or rewrite effectifState to make a source check pass.
   await control.waitForFunction(async()=>{
     const {effectifState:s,effectifConfig:c}=await chrome.storage.local.get(["effectifState","effectifConfig"]);
     return !!s&&s.callId==null&&s.callStartedAt==null&&c?.autoAnswerEnabled===false&&c?.transcriptionEnabled===false;
   },{},{timeout:20000});
   await control.evaluate(()=>chrome.storage.local.set({signalLabLock:false}));
   const page=await ctx.newPage();await page.goto(profileUrl);
   const profileTabId=await control.evaluate(async u=>(await chrome.tabs.query({})).find(t=>t.url===u)?.id,profileUrl);
   assert.ok(Number.isSafeInteger(profileTabId));
   const [initialDoc]=await control.evaluate(async tabId=>chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:()=>location.pathname}),profileTabId);
   assert.ok(initialDoc.documentId);assert.equal(initialDoc.result,profilePath);
   await page.evaluate(u=>history.pushState({},"",u),fixtureUrl);
   await page.waitForURL(fixtureUrl);
   await page.waitForFunction(()=>window.__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__?.active===true,{},{timeout:15000});
   const ids=await page.evaluate(async()=>{
     const audioContext=new AudioContext({sampleRate:16000,sinkId:{type:"none"}});
     if(audioContext.sinkId?.type!=="none")throw Error("fixture silent sink");
     const pc=new RTCPeerConnection({iceServers:[]}),destinations=Array.from({length:3},()=>audioContext.createMediaStreamDestination());
     const tracks=destinations.map(d=>d.stream.getAudioTracks()[0]),elements=[];
     pc.addTrack(tracks[0],destinations[0].stream); // existing guard observes this synthetic sender
     for(const d of destinations){const el=document.createElement("audio");el.muted=true;el.autoplay=false;el.srcObject=d.stream;document.body.append(el);elements.push(el);}
     window.__TRA_R37_FIXTURE__={audioContext,pc,tracks,elements};
     return tracks.map(t=>t.id);
   });
   const tabId=await control.evaluate(async u=>(await chrome.tabs.query({})).find(t=>t.url===u)?.id,fixtureUrl);
   assert.ok(Number.isSafeInteger(tabId));
   // Require the background's own call attestation and fail-closed MIC.
   // The intercepted fixture is the only allowed platform document; no real
   // route, device, provider, or privileged state mutation is involved.
   await control.waitForFunction(async tabId=>{
     const {effectifState:s,signalLabLock:locked}=await chrome.storage.local.get(["effectifState","signalLabLock"]);
     return locked===false&&s?.callId==="tra-r37-fixture"&&s.callSourceTabId===tabId&&
       typeof s.callStartedAt==="string"&&Number.isFinite(Date.parse(s.callStartedAt))&&
       !s.pendingCallEnd&&s.microphoneMuted===true&&s.microphoneOutputMuted===true;
   },tabId,{timeout:20000});
   const inspect=()=>control.evaluate(async tabId=>{
     const [{result}]=await chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:async()=>{
       if(!globalThis.SignalOpiCallDocument)return {ok:false,reasonCode:"adapter-missing"};
       const r=await globalThis.SignalOpiCallDocument.resolveSources();
       if(!r.ok)return r;
       return {ok:true,callId:r.context.callId,tabId:r.context.tabId,documentId:r.context.documentId,
         captureAuthorized:r.captureAuthorized,rolesVerified:r.rolesVerified,ids:r.sources.map(s=>s.track.id),kinds:r.sources.map(s=>s.kind),micAllowed:r.context.microphoneAllowed};
     }});
     return result;
   },tabId);
   let result;
   for(let i=0;i<30;i++){result=await inspect();if(result?.ok)break;await new Promise(r=>setTimeout(r,150));}
   if(!result?.ok){
     const flags=await control.evaluate(async tabId=>{
       const {effectifState:s,signalLabLock:locked}=await chrome.storage.local.get(["effectifState","signalLabLock"]);
       return {labLocked:locked===true,callMatches:s?.callId==="tra-r37-fixture",tabMatches:s?.callSourceTabId===tabId,
         startValid:typeof s?.callStartedAt==="string"&&Number.isFinite(Date.parse(s.callStartedAt)),pendingEnd:!!s?.pendingCallEnd};
     },tabId);
     console.log("TRA_FIXTURE_ATTESTATION_FLAGS="+JSON.stringify(flags));
   }
   assert.equal(result?.ok,true,"packaged adapter: "+(result?.reasonCode||"no-response"));
   assert.equal(result.callId,"tra-r37-fixture");assert.equal(result.tabId,tabId);assert.equal(result.documentId,initialDoc.documentId,"SPA retains native document");
   console.log("TRA_SPA_NATIVE_SAME_DOCUMENT=PASS");
   assert.equal(result.captureAuthorized,false);assert.equal(result.rolesVerified,false);assert.equal(result.micAllowed,false);
   assert.deepEqual(result.kinds,["microphone","remote","remote"]);
   assert.equal(result.ids[0],ids[0]);assert.deepEqual(result.ids.slice(1).sort(),ids.slice(1).sort());
   const availability=await control.evaluate(async tabId=>{
     const [{result}]=await chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:()=>new Promise((resolve,reject)=>{
       const port=chrome.runtime.connect({name:"signal-opi-live/v1"});
       const timer=setTimeout(()=>{port.disconnect();reject(Error("availability timeout"));},3000);
       port.onMessage.addListener(m=>{if(m.id!=="fixture-availability")return;clearTimeout(timer);resolve({ok:m.ok,configured:m.configured,grantAvailable:m.grantAvailable,active:m.active});port.disconnect();});
       port.postMessage({id:"fixture-availability",op:"availability"});
     })});return result;
   },tabId);
   assert.deepEqual(availability,{ok:true,configured:false,grantAvailable:false,active:false});
   // Existing extension-owned TAB: the actual content-script/broker
   // readiness path must keep capture disabled with an unconfigured provider.
   const reader=await ctx.newPage();
   await reader.goto("chrome-extension://"+id+"/extension/ui/live.html");
   await reader.waitForFunction(()=>document.getElementById("groqText")?.textContent==="Proveedor no configurado"&&document.getElementById("captureToggle")?.disabled===true,{},{timeout:15000});
   const denied=await reader.evaluate(async tabId=>new Promise(resolve=>{
     const port=chrome.tabs.connect(tabId,{name:"signal-opi-view/v1",frameId:0});
     const done=reason=>{clearTimeout(timer);try{port.disconnect();}catch{}resolve(reason);};
     const timer=setTimeout(()=>done("timeout"),6000);
     port.onMessage.addListener(m=>{if(m.type==="stopped")done(m.reasonCode);else if(m.type==="snapshot")done("unexpected-capture");});
     port.onDisconnect.addListener(()=>done("disconnected"));
     chrome.storage.local.get("effectifState").then(({effectifState:s})=>port.postMessage({op:"start",explicitStart:true,binding:{tabId,callId:s.callId,callStartedAt:s.callStartedAt}})).catch(()=>done("fixture-error"));
   }),tabId);
   assert.equal(denied,"provider-unconfigured","real TAB bridge must deny start before capture");
   // The positive projection is a synthetic port fixture in the extension
   // page only, not a provider or a platform modification.
   await reader.evaluate(()=>{
     const realSend=chrome.tabs.sendMessage.bind(chrome.tabs),realConnect=chrome.tabs.connect.bind(chrome.tabs);
     let starts=0,acks=0,stops=0,assigns=0;
     const fixtureText=["R38-FIXTURE-CLIENTE","R38-FIXTURE-LEP","R38-FIXTURE-INTERPRETE","R38-FIXTURE-UNKNOWN"];
     const rows=fixtureText.map((text,i)=>({id:"fixture-"+i,role:["CLIENTE","LEP","INTÉRPRETE","POR IDENTIFICAR"][i],text,language:i%2?"es":"en",source:"synthetic",startMs:i*1000,endMs:i*1000+500,overlap:false}));
     chrome.tabs.sendMessage=(id,m,...args)=>m?.type==="SIGNAL_OPI_VIEW_STATUS"?Promise.resolve({ok:true,configured:true,grantAvailable:true,active:false}):realSend(id,m,...args);
     chrome.tabs.connect=(id,opts)=>{
       if(opts?.name!=="signal-opi-view/v1")return realConnect(id,opts);
       const messages=[],disconnects=[];let closed=false;
       const port={onMessage:{addListener:f=>messages.push(f)},onDisconnect:{addListener:f=>disconnects.push(f)},
         postMessage:m=>{
           if(m.op==="start"){starts++;queueMicrotask(()=>messages.forEach(f=>f({type:"snapshot",sequence:1,snapshot:{state:"active",rows,gaps:[],microphonePaused:true}})));}
           if(m.op==="ack")acks++;
           if(m.op==="assign")assigns++;
           if(m.op==="stop")stops++;
         },disconnect(){if(!closed){closed=true;disconnects.forEach(f=>f());}}};
       return port;
     };
     window.__TRA_READER_FIXTURE__={counts:()=>({starts,acks,stops,assigns}),restore:()=>{chrome.tabs.sendMessage=realSend;chrome.tabs.connect=realConnect;}};
     window.dispatchEvent(new Event("focus"));
   });
   await reader.waitForFunction(()=>document.getElementById("captureToggle")?.disabled===false,{},{timeout:10000});
   await reader.evaluate(()=>document.getElementById("captureToggle").click());
   assert.equal((await reader.evaluate(()=>window.__TRA_READER_FIXTURE__.counts())).starts,0,"synthetic click must not start");
   await reader.locator("#captureToggle").click();
   await reader.waitForFunction(()=>document.querySelectorAll("#timeline [data-opi-role]").length===4,{},{timeout:10000});
   assert.deepEqual(await reader.locator("#timeline [data-opi-role]").evaluateAll(nodes=>nodes.map(n=>n.dataset.opiRole)),["CLIENTE","LEP","INTÉRPRETE","POR IDENTIFICAR"]);
   assert.equal((await reader.evaluate(()=>window.__TRA_READER_FIXTURE__.counts())).acks,1);
   await reader.getByRole("button",{name:"Confirmar LEP",exact:true}).click();
   assert.equal((await reader.evaluate(()=>window.__TRA_READER_FIXTURE__.counts())).assigns,1);
   await reader.locator("#focusBtn").click();
   await reader.locator("#focusExit").click();
   await reader.locator("#clear").click();
   assert.equal(await reader.evaluate(()=>document.body.textContent.includes("R38-FIXTURE-")),false);
   const privateState=await reader.evaluate(async()=>JSON.stringify(await chrome.storage.local.get(null)).includes("R38-FIXTURE-")||JSON.stringify(localStorage).includes("R38-FIXTURE-"));
   assert.equal(privateState,false,"ephemeral transcript must never enter persistent state");
   assert.equal((await reader.evaluate(()=>window.__TRA_READER_FIXTURE__.counts())).stops,1);
   await reader.evaluate(()=>window.__TRA_READER_FIXTURE__.restore());await reader.close();
   console.log("TRA_NI_EXISTING_TAB=PASS; unconfigured provider denied, trusted explicit start, three roles and unknown, ephemeral projection and purge; synthetic only");
   // Removing the outgoing reference is not a reason to invent an alternative
   // capture path. The read-only resolver must fail closed.
   await page.evaluate(()=>window.__TRA_R37_FIXTURE__.elements[0].remove());
   const unavailable=await inspect();assert.equal(unavailable.ok,false);assert.equal(unavailable.reasonCode,"outgoing-track-reference-unavailable");
   await control.evaluate(()=>chrome.storage.local.set({signalLabLock:true}));
   const locked=await inspect();assert.equal(locked.ok,false);assert.equal(locked.reasonCode,"lab-active");
   const preserved=await page.evaluate(()=>window.__TRA_R37_FIXTURE__.tracks.every(t=>t.readyState==="live"));
   assert.equal(preserved,true);
   await page.evaluate(async()=>{const f=window.__TRA_R37_FIXTURE__;f.pc.close();for(const t of f.tracks)t.stop();await f.audioContext.close();});
   console.log("TRA_NI_PACKAGED_DOCUMENT=PASS; exact source objects, MIC fail-closed, no capture/role authority, unconfigured provider, missing-reference and lab-lock denial; synthetic only");
 }finally{try{await ctx?.close();}finally{fs.rmSync(profile,{recursive:true,force:true});}}
});
