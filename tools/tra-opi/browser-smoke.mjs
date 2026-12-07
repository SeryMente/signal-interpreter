// Actual Chromium with an isolated unpacked extension profile. Synthetic sources only.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(process.env.TRA_PLAYWRIGHT_MODULE).href);
const root=process.cwd(),manifest=JSON.parse(fs.readFileSync("manifest.json","utf8"));
const id=[...createHash("sha256").update(Buffer.from(manifest.key,"base64")).digest().subarray(0,16)].map(x=>String.fromCharCode(97+(x>>4),97+(x&15))).join("");
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"tra-chromium-"));
let context;
try{
 const launch=()=>chromium.launchPersistentContext(profile,{channel:"chromium",headless:true,args:["--disable-extensions-except="+root,"--load-extension="+root,"--disable-background-networking","--no-proxy-server","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]});
 async function isolatedPage(){
   await context.route(/^https?:\/\//,route=>route.abort("blockedbyclient"));
   const p=await context.newPage();
   await p.goto("chrome-extension://"+id+"/extension/ui/lab.html");
   await p.locator("#opiStart").waitFor();
   return p;
 }
 // Provision only the disposable profile's existing lab lock, then terminate
 // the entire first browser. Any in-flight install/login bootstrap dies with it.
 context=await launch();
 const setup=await isolatedPage();
 await setup.evaluate(async()=>{
   await chrome.storage.local.set({signalLabLock:true});
   const s=await chrome.storage.local.get("signalLabLock");
   if(s.signalLabLock!==true)throw Error("lab-lock-not-persisted");
 });
 await context.close();context=null;
 // Restart with the persisted lock already active before onStartup runs.
 context=await launch();
 const page=await isolatedPage();
 assert.equal(await page.evaluate(async()=>(await chrome.storage.local.get("signalLabLock")).signalLabLock),true,"Lab lock not persisted across restart");
 await page.waitForFunction(async()=>{try{const r=await chrome.runtime.sendMessage({type:"SIGNAL_LAB_CONTEXT"});return r?.ok===true&&r.active!==true;}catch{return false;}},{},{timeout:15000});
 const isolation=await page.evaluate(async()=>{
   const stored=await chrome.storage.local.get("effectifState");
   if(stored.effectifState?.callId)return {ok:false,reason:"call-state-present"};
   const tabs=await chrome.tabs.query({});
   const platform=t=>[t.url,t.pendingUrl].some(u=>/^https:\/\/app\.cloudinterpreter\.com(?:\/|$)/i.test(u||""));
   const signin=t=>[t.url,t.pendingUrl].filter(u=>/^https:\/\/app\.cloudinterpreter\.com(?:\/|$)/i.test(u||"")).every(u=>/^https:\/\/app\.cloudinterpreter\.com\/auth\/signin(?:[?#].*)?$/i.test(u));
   const matches=tabs.filter(platform);
   if(matches.some(t=>!signin(t)))return {ok:false,reason:"unexpected-platform-tab"};
   // Only the bootstrap's login probe in this ephemeral CI profile.
   if(matches.length)await chrome.tabs.remove(matches.map(t=>t.id));
   const remaining=(await chrome.tabs.query({})).some(platform);
   return {ok:!remaining,reason:remaining?"platform-probe-remains":"isolated"};
 });
 assert.equal(isolation.ok,true,isolation.reason);
 await page.bringToFront();
 await page.locator("#opiStart").click();
 try{await page.waitForFunction(()=>["pass","fail"].includes(document.getElementById("opiStatus").dataset.result),{},{timeout:45000});}catch(e){const stage=await page.locator("#opiStatus").getAttribute("data-stage").catch(()=>null);throw Error("Chromium laboratory timed out at "+(stage||"before-start"));}
 const state=await page.locator("#opiStatus").evaluate(e=>({result:e.dataset.result,stage:e.dataset.stage,reason:e.dataset.reason}));
 assert.equal(state.result,"pass","Actual Chromium lab failed at "+state.stage+"; reason="+(state.reason||"unreported"));
 const cdp=await context.newCDPSession(page);
 const children=n=>[...(n.children||[]),...(n.shadowRoots||[]),...(n.contentDocument?[n.contentDocument]:[])];
 const collect=(n,cls,out=[])=>{const a=n.attributes||[];if(a.some((v,i)=>i%2===0&&v==="class"&&a[i+1].split(/\s+/).includes(cls))){const content=x=>x.nodeValue||children(x).map(content).join("");out.push(content(n));}for(const c of children(n))collect(c,cls,out);return out;};
 const dom=await cdp.send("DOM.getDocument",{depth:-1,pierce:true});
 const roles=collect(dom.root,"role"),texts=collect(dom.root,"text");
 for(const r of ["CLIENTE","LEP","INTÉRPRETE"])assert.ok(roles.includes(r),"Missing actual rendered role: "+r);
 for(const t of ["No, 5 mg.","Yes, 5 mg.","No, cinco miligramos."])assert.ok(texts.includes(t),"Missing actual rendered literal");
 await page.locator("#opiClear").click();
 await page.waitForFunction(()=>document.getElementById("opiStatus").dataset.result==="");
 const cleared=await cdp.send("DOM.getDocument",{depth:-1,pierce:true});
 assert.ok(!collect(cleared.root,"text").some(t=>["No, 5 mg.","Yes, 5 mg.","No, cinco miligramos."].includes(t)));
 console.log("TRA_CHROMIUM_LAB=PASS; actual worklet, three roles, overlay, clear; mock ASR only, no external network");
 // Exercise the actual production content-script/service-worker boundary in
 // an intercepted synthetic document. No network to the platform, no device.
 const fixtureUrl="https://app.cloudinterpreter.com/call/tra-fixture";
 await context.route(fixtureUrl,route=>route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><html><head><title>TRA isolated fixture</title></head><body><main>Controlled synthetic document</main></body></html>"}));
 const fixture=await context.newPage();
 await fixture.goto(fixtureUrl);
 const worker=context.serviceWorkers().find(w=>w.url().startsWith("chrome-extension://"+id+"/"))||await context.waitForEvent("serviceworker");
 const tabId=await worker.evaluate(async u=>(await chrome.tabs.query({})).find(t=>t.url===u)?.id,fixtureUrl);
 assert.ok(Number.isSafeInteger(tabId),"fixture tab missing");
 await fixture.waitForFunction(()=>!!window.__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__?.active,{},{timeout:15000});
 const trackIds=await fixture.evaluate(async()=>{
   const ctx=new AudioContext({sampleRate:16000,sinkId:{type:"none"}});
   const pc=new RTCPeerConnection({iceServers:[]});
   const destinations=Array.from({length:3},()=>ctx.createMediaStreamDestination());
   const streams=destinations.map(d=>d.stream);
   pc.addTrack(streams[0].getAudioTracks()[0],streams[0]);
   for(const stream of streams){const el=document.createElement("audio");el.muted=true;el.autoplay=false;el.srcObject=stream;document.body.append(el);}
   // Tones stay entirely inside the disposable fixture's MediaStream destinations.
   const tones=streams.map((stream,i)=>{
     const osc=ctx.createOscillator(),gain=ctx.createGain();
     osc.frequency.value=300+100*i;gain.gain.value=0.12;
     // Obtain the corresponding destination through the graph created above.
     osc.connect(gain);gain.connect(destinations[i]);osc.start();return {osc,gain};
   });
   window.__TRA_FIXTURE_ONLY__={ctx,pc,streams,tones};
   return streams.map(s=>s.getAudioTracks()[0].id);
 });
 await worker.evaluate(async tabId=>{
   const current=(await chrome.storage.local.get("effectifState")).effectifState||{};
   await chrome.storage.local.set({signalLabLock:false,effectifState:{...current,callId:"tra-fixture",callStartedAt:new Date().toISOString(),callSourceTabId:tabId,pendingCallEnd:null}});
 },tabId);
 const inspect=async()=>worker.evaluate(async tabId=>{
   const list=await chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:async()=>{
     const runtime=globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__;
     if(!runtime?.resolveOpiSources)return {ok:false,reasonCode:"overlay-unavailable"};
     const r=await runtime.resolveOpiSources();
     if(!r.ok)return {ok:false,reasonCode:r.reasonCode};
     return {ok:true,captureAuthorized:r.captureAuthorized,rolesVerified:r.rolesVerified,callId:r.context.callId,tabId:r.context.tabId,documentId:r.context.documentId,ids:r.sources.map(s=>s.track.id)};
   }});
   return list[0]?.result;
 },tabId);
 let result;
 for(let i=0;i<30;i++){result=await inspect();if(result?.ok)break;await new Promise(r=>setTimeout(r,150));}
 assert.equal(result?.ok,true,"Production source resolution failed: "+(result?.reasonCode||"no-response"));
 assert.equal(result.callId,"tra-fixture");assert.equal(result.tabId,tabId);assert.ok(result.documentId);
 assert.equal(result.captureAuthorized,false);assert.equal(result.rolesVerified,false);
 assert.equal(result.ids[0],trackIds[0]);assert.deepEqual(result.ids.slice(1).sort(),trackIds.slice(1).sort());
 const liveGate=await worker.evaluate(async tabId=>{
   const list=await chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:async()=>{
     const module=await import(chrome.runtime.getURL("extension/tra-opi/live-controller.mjs"));
     let resolved=false,created=false;
     try{
       await module.startDocumentOpiSession({explicitStart:true,openPort:()=>chrome.runtime.connect({name:module.PORT}),
         resolveSources:async()=>{resolved=true;return {ok:false};},sourceStillCurrent:()=>false,subscribeState:()=>()=>{},
         workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),captureImpl:async()=>{created=true;throw Error("unexpected capture");}});
       return {code:"unexpected-success",resolved,created};
     }catch(e){return {code:e.code,resolved,created};}
   }});
   return list[0]?.result;
 },tabId);
 assert.deepEqual(liveGate,{code:"provider-unconfigured",resolved:false,created:false});
 console.log("TRA_PRODUCTION_LIVE_GATE=PASS; actual extension module and worker port refuse unprovisioned provider before capture");
 // The production controller now runs its actual AudioWorklet against the exact
 // document-bound fixture tracks. Only its injected port is simulated, in CI.
 // Never configure the actual background provider or change its permission gate.
 await fixture.evaluate(()=>{
   const button=document.createElement("button");button.id="tra-fixture-clock";button.textContent="Start fixture clock";
   button.addEventListener("click",()=>void window.__TRA_FIXTURE_ONLY__.ctx.resume());document.body.append(button);
 });
 await fixture.bringToFront();
 await fixture.locator("#tra-fixture-clock").click();
 await fixture.waitForFunction(()=>window.__TRA_FIXTURE_ONLY__.ctx.state==="running");
 const controllerGraph=await worker.evaluate(async tabId=>{
   const list=await chrome.scripting.executeScript({target:{tabId},world:"ISOLATED",func:async()=>{
     const module=await import(chrome.runtime.getURL("extension/tra-opi/live-controller.mjs"));
     const runtime=globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__;
     const probe=await runtime.resolveOpiSources();
     if(!probe.ok)return {ok:false,stage:"source"};
     const sourceTracks=probe.sources.map(s=>s.track),initial=sourceTracks.map(t=>({id:t.id,enabled:t.enabled,readyState:t.readyState}));
     const evt=()=>{const set=new Set();return {addListener:f=>set.add(f),fire:x=>{for(const f of [...set])f(x);}};};
     const onMessage=evt(),onDisconnect=evt(),windows=[],errors=[];
     let closed=false,lease=null,latest=null,stopReason=null,session=null;
     const roles=["INTÉRPRETE","CLIENTE","LEP"],texts={"remote-1":"No, 5 mg.","remote-2":"No, cinco miligramos."};
     const port={name:module.PORT,onMessage,onDisconnect,disconnect(){if(!closed){closed=true;onDisconnect.fire();}},postMessage(m){
       if(m.op==="cancel")return;
       queueMicrotask(()=>{
         if(closed)return;
         const reply=value=>onMessage.fire({id:m.id,ok:true,...value});
         if(m.op==="availability")reply({configured:true,grantAvailable:true,active:false});
         else if(m.op==="start"){
           lease={binding:m.binding,sessionId:"ci-fixture-only",expiresAt:Date.now()+60000,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,
             sources:m.binding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:true,role:roles[i]}))};
           reply({lease,microphoneAllowed:false});
         }else if(m.op==="check")reply({microphoneAllowed:false,expiresAt:lease.expiresAt});
         else if(m.op==="window"){
           try{
             const w=m.window,raw=Uint8Array.from(atob(m.wav),x=>x.charCodeAt(0)),v=new DataView(raw.buffer);
             globalThis.SignalOpiProtocol.validateWav(raw.buffer);
             if(w.source==="mic"||w.sessionId!==lease.sessionId||w.callId!==probe.context.callId||w.tabId!==probe.context.tabId||w.endMs-w.startMs!==6500)throw Error("window-contract");
             let peak=0;for(let i=44;i<raw.length;i+=2)peak=Math.max(peak,Math.abs(v.getInt16(i,true)));
             if(peak<100)throw Error("silent-fixture-window");
             raw.fill(0);windows.push({source:w.source,sequence:w.sequence});
             reply({data:{sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:"whisper-large-v3",
               segments:[{startMs:w.startMs,endMs:w.startMs+500,text:texts[w.source],language:w.source==="remote-1"?"en":"es"}]}});
           }catch(e){errors.push(e.message);onMessage.fire({id:m.id,ok:false,reasonCode:"provider-response"});}
         }
       });
     }};
     try{
       session=await module.startDocumentOpiSession({explicitStart:true,openPort:()=>port,resolveSources:()=>runtime.resolveOpiSources(),
         sourceStillCurrent:(meta,sources)=>location.pathname==="/call/tra-fixture"&&sources.every((s,i)=>s.track===sourceTracks[i]&&s.track.readyState==="live"),
         subscribeState:fn=>{chrome.storage.onChanged.addListener(fn);return()=>chrome.storage.onChanged.removeListener(fn);},
         workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),
         onSnapshot:s=>{latest=s;},onStop:r=>{stopReason=r;}});
       const end=Date.now()+17000;
       while(Date.now()<end&&!(latest?.rows?.some(r=>r.role==="CLIENTE")&&latest?.rows?.some(r=>r.role==="LEP"))&&!stopReason&&!errors.length)await new Promise(r=>setTimeout(r,100));
       const before=latest;
       if(!before||errors.length||stopReason||!before.microphonePaused||!before.rows.some(r=>r.role==="CLIENTE"&&r.text===texts["remote-1"])||!before.rows.some(r=>r.role==="LEP"&&r.text===texts["remote-2"])||windows.some(w=>w.source==="mic"))
         return {ok:false,stage:"pcm",errors,stopReason,rows:before?.rows?.length??0,windows};
       const count=windows.length;
       onMessage.fire({event:"revoked",reasonCode:"capture-permission"});
       await new Promise(r=>setTimeout(r,400));
       const unchanged=sourceTracks.every((t,i)=>t.id===initial[i].id&&t.enabled===initial[i].enabled&&t.readyState===initial[i].readyState);
       return {ok:closed&&latest===null&&session.snapshot()===null&&windows.length===count&&unchanged&&stopReason==="capture-permission",stage:"revocation",count,unchanged,stopReason};
     }catch(e){return {ok:false,stage:"startup",code:e.code||"error",stopReason,errors};}
     finally{session?.stop();}
   },args:[]});
   return list[0]?.result;
 },tabId);
 assert.equal(controllerGraph?.ok,true,"Production controller PCM/revocation fixture failed: "+JSON.stringify(controllerGraph));
 console.log("TRA_PRODUCTION_CAPTURE_GRAPH=PASS; actual document-bound PCM and two remote roles, MIC paused, revocation/purge, call tracks unchanged; injected CI-only port");
 await fixture.evaluate(()=>document.querySelector("audio").remove());
 const unavailable=await inspect();assert.equal(unavailable.ok,false);assert.equal(unavailable.reasonCode,"outgoing-track-reference-unavailable");
 await worker.evaluate(()=>chrome.storage.local.set({signalLabLock:true}));
 const denied=await inspect();assert.equal(denied.ok,false);assert.equal(denied.reasonCode,"lab-active");
 await fixture.close();
 console.log("TRA_PRODUCTION_DOCUMENT=PASS; actual extension document binding, same-world track references, loss and lab revocation; synthetic fixture only");

}finally{await context?.close();fs.rmSync(profile,{recursive:true,force:true});}
