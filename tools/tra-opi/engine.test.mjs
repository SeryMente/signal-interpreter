import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import {createOpiSession,PROFILE,ROLE,validateWav,projectDialogue} from "../../extension/tra-opi/engine.mjs";
import {createGroqTransport} from "./groq-transport.mjs";
import {startOpiCapture} from "../../extension/tra-opi/capture.mjs";
const binding={sessionId:"s1",callId:"c1",tabId:12,explicitStart:true};
const good=()=>({...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true});
function audio(){
  const b=new ArrayBuffer(208044),v=new DataView(b),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
  tag(0,"RIFF");v.setUint32(4,208036,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,208000,true);return b;
}
function window(source,sequence=1,extra={}){return {...binding,source,sequence,startMs:(sequence-1)*6000,endMs:(sequence-1)*6000+6500,wav:audio(),...extra};}
const response=(w,text="No, 5 mg.",extra={})=>({sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:PROFILE.model,segments:[{startMs:w.startMs,endMs:w.startMs+400,text,...extra}]});
const sources=[{id:"mic",kind:"microphone",role:ROLE.interpreter},{id:"remote",kind:"remote"}];
const setup=(options={})=>createOpiSession({binding,sources,getPolicy:good,send:async w=>response(w),delay:async()=>{},...options});
test("literal EN/ES; three verified sources, same language is not a role",async()=>{
 const s=setup({sources:[sources[0],{id:"a",kind:"remote",role:ROLE.client,verified:true},{id:"b",kind:"remote",role:ROLE.lep,verified:true}],send:async w=>response(w,w.source==="a"?"No, 5 mg.":w.source==="b"?"Yes, 5 mg.":"Sí, no 5 mg.",{language:"en"})});
 await Promise.all(["mic","a","b"].map(x=>s.enqueue(window(x))));
 const rows=s.snapshot().rows;assert.deepEqual(new Set(rows.map(x=>x.role)),new Set([ROLE.interpreter,ROLE.client,ROLE.lep]));assert.ok(rows.some(x=>x.text==="Sí, no 5 mg."));
});
test("mixed remote: no role inference, confirmation changes role only",async()=>{
 const s=setup({send:async w=>response(w,"No, 12.5 mg.",{language:"es",role:ROLE.lep,speakerId:"p1",speakerVerified:false})});
 await s.enqueue(window("remote"));let r=s.snapshot().rows[0];assert.equal(r.role,ROLE.unknown);assert.equal(s.assignRole(r.id,ROLE.client),true);r=s.snapshot().rows[0];assert.equal(r.role,ROLE.client);assert.equal(r.text,"No, 12.5 mg.");
});
test("verified session speaker ID confirmation across windows",async()=>{
 const s=setup({send:async w=>response(w,"Same language.",{speakerId:"speaker-A",speakerVerified:true})});
 await s.enqueue(window("remote",1));await s.enqueue(window("remote",2));let r=s.snapshot().rows[0];s.assignRole(r.id,ROLE.lep);assert.ok(s.snapshot().rows.every(x=>x.role===ROLE.lep));
});
test("dedupe only same attributed source and overlap; no removal of cross-speaker or unknown repetitions",()=>{
 const row={id:"a",source:"mic",sequence:1,index:0,startMs:6000,endMs:6400,text:"No.",role:ROLE.interpreter,speakerId:null};
 const repeat={...row,id:"b",sequence:2,startMs:6005,endMs:6405};
 assert.equal(projectDialogue([row,repeat]).length,1);
 assert.equal(projectDialogue([row,{...repeat,source:"remote",role:ROLE.client}]).length,2);
 assert.equal(projectDialogue([{...row,role:ROLE.unknown},{...repeat,role:ROLE.unknown}]).length,2);
 assert.equal(projectDialogue([row,{...repeat,startMs:7000,endMs:7300}]).length,2);
});
test("independent queues and backpressure are bounded and visible",async()=>{
 let release;const hold=new Promise(r=>release=r);
 const s=setup({send:async w=>{if(w.source==="mic")await hold;return response(w);}});
 const jobs=[1,2,3].map(n=>s.enqueue(window("mic",n)));
 assert.equal((await s.enqueue(window("mic",4))).code,"backlog");assert.equal((await s.enqueue(window("remote"))).ok,true);
 release();await Promise.all(jobs);assert.equal(s.snapshot().gaps[0].code,"backlog");
});
test("rate limit retry, bounded terminal failures, and late response rejection",async()=>{
 let n=0;const s=setup({send:async w=>{if(++n<3)throw Object.assign(new Error("private payload"),{code:"provider-rate-limit",retryAfterMs:5});return response(w);}});
 assert.equal((await s.enqueue(window("remote"))).ok,true);assert.equal(n,3);
 let release;const s2=setup({send:w=>new Promise(r=>release=()=>r(response(w)))});const pending=s2.enqueue(window("remote"));await new Promise(r=>setImmediate(r));s2.stop();release();assert.equal((await pending).ok,false);assert.equal(s2.snapshot().rows.length,0);
 const s3=setup({timeoutMs:5,send:()=>new Promise(()=>{})});assert.equal((await s3.enqueue(window("remote"))).code,"timeout");
});
test("explicit start, wrong tab, mute, revocation, malformed WAV and sequence gap fail closed",async()=>{
 assert.throws(()=>setup({binding:{...binding,explicitStart:false}}));
 let p=good(),sent=0;const s=setup({getPolicy:()=>p,send:async w=>{sent++;return response(w);}});
 assert.equal((await s.enqueue(window("remote",1,{tabId:99}))).ok,false);
 p={...p,microphoneAllowed:false};assert.equal((await s.enqueue(window("mic"))).code,"capture-permission");assert.equal(sent,0);
 assert.equal((await s.enqueue(window("remote",1,{wav:new ArrayBuffer(10)}))).code,"invalid-window");
 p={...p,callActive:false};assert.equal(s.check(),false);assert.equal(s.snapshot().state,"stopped");
 const q=setup();assert.equal((await q.enqueue(window("remote",2))).code,"sequence-gap");assert.equal(q.snapshot().state,"stopped");
});
test("server adapter exact profile, no prompt or language, no raw error body, gate before network",async()=>{
 let sends=0;const authorize=async meta=>({captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,binding:{...meta},expiresAt:Date.now()+60000});
 const tx=createGroqTransport({getCredential:async()=>"synthetic-secret",authorize,fetchImpl:async (url,init)=>{sends++;assert.match(url,/api\.groq\.com/);assert.equal(init.body.get("model"),PROFILE.model);assert.equal(init.body.get("temperature"),"0");assert.equal(init.body.get("response_format"),"verbose_json");assert.equal(init.body.has("prompt"),false);assert.equal(init.body.has("language"),false);return new Response(JSON.stringify({text:"No 5 mg.",language:"en",segments:[{start:0,end:.4,text:"No 5 mg."}]}),{status:200});}});
 assert.equal((await tx(window("remote"))).segments[0].text,"No 5 mg.");
 const denied=createGroqTransport({getCredential:async()=>{throw Error("must not read");},authorize:async()=>({}),fetchImpl:async()=>{sends++;}});
 await assert.rejects(()=>denied(window("remote")),e=>e.code==="capture-permission");assert.equal(sends,1);
 const rejected=createGroqTransport({getCredential:async()=>"synthetic-secret",authorize,fetchImpl:async()=>new Response("private audio and key",{status:400})});await assert.rejects(()=>rejected(window("remote")),e=>e.message==="provider-rejected");
});
test("worklet exact PCM window, anti-phase, zero output, short flush and discontinuity",()=>{
 let Klass;const emitted=[];
 const context=vm.createContext({sampleRate:16000,currentFrame:0,AudioWorkletProcessor:class{constructor(){this.port={postMessage:(m)=>emitted.push(m)};}},registerProcessor:(_,k)=>Klass=k,ArrayBuffer,DataView,Int16Array,Math,Number,String});
 vm.runInContext(fs.readFileSync(new URL("../../extension/tra-opi/pcm-worklet.js",import.meta.url),"utf8"),context);
 const work=new Klass({processorOptions:{source:"mic",originFrame:0}});
 for(let f=0;f<104000;f+=128){const n=Math.min(128,104000-f),a=new Float32Array(n).fill(.25),b=new Float32Array(n).fill(-.25),out=new Float32Array(n).fill(1);context.currentFrame=f;work.process([[a,b]],[[out]]);assert.ok(out.every(x=>x===0));}
 assert.equal(emitted.length,1);validateWav(emitted[0].wav);assert.equal(new DataView(emitted[0].wav).getInt16(44,true),8192);assert.equal(emitted[0].endMs,6500);
 work.port.onmessage({data:{type:"ack",sequence:1}});context.currentFrame=104000;work.process([[new Float32Array(160)]],[[]]);work.port.onmessage({data:{type:"flush"}});assert.equal(emitted[1].startMs,6000);assert.equal(emitted[1].endMs,6510);validateWav(emitted[1].wav);assert.equal(emitted[2].type,"flushed");
 const short=new Klass({processorOptions:{source:"mic",originFrame:0}});context.currentFrame=0;short.process([[new Float32Array(160)]],[[]]);short.port.onmessage({data:{type:"flush"}});assert.equal(emitted.at(-2).endMs,10);
 const broken=new Klass({processorOptions:{source:"mic",originFrame:0}});context.currentFrame=0;broken.process([[new Float32Array(128)]],[[]]);context.currentFrame=256;assert.equal(broken.process([[new Float32Array(128)]],[[]]),false);assert.equal(emitted.at(-1).code,"audio-discontinuity");
});

test("mic permission revocation cancels only mic and allows resumed noncontiguous time",async()=>{
 let p=good(),release;
 const s=setup({getPolicy:()=>p,send:async w=>w.source==="mic"&&w.sequence===1?new Promise(r=>release=()=>r(response(w))):response(w)});
 const old=s.enqueue(window("mic"));await new Promise(r=>setImmediate(r));
 p={...p,microphoneAllowed:false};assert.equal(s.check(),true);assert.equal(s.snapshot().microphonePaused,true);
 release();assert.equal((await old).ok,false);
 assert.equal((await s.enqueue(window("remote"))).ok,true);
 p={...p,microphoneAllowed:true};s.check();
 assert.equal((await s.enqueue(window("mic",2,{startMs:30000,endMs:36500}))).ok,true);
 assert.equal(s.snapshot().rows.length,2);
});
test("browser handoff checks track identities, does not capture muted mic, detaches on revocation",async()=>{
 let p={...good(),microphoneAllowed:false,trackIds:{mic:"M",remote:"R"}},listener,context,created=[];
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";this.stops=0;}stop(){this.stops++;}}
 const mic=new Track("M"),remote=new Track("R");
 class AC{constructor(){context=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){this.state="running";}createMediaStreamSource(stream){return {stream,connect(){},disconnect(){this.disconnected=true;}};}createGain(){return {gain:{value:1},connect(){},disconnect(){}};}async close(){this.closed=true;}}
 class WN{constructor(_,__,opts){this.id=opts.processorOptions.source;this.port={postMessage:m=>{this.last=m;}};created.push(this);}connect(){}disconnect(){this.disconnected=true;}}
 class MS{constructor(tracks){this.tracks=tracks;}}
 const options={binding,sources:[{...sources[0],track:mic},{...sources[1],track:remote}],getPolicy:()=>p,subscribePolicy:f=>{listener=f;return()=>{listener=null;}},send:async w=>response(w),workletUrl:"test-worklet.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:MS};
 const cap=await startOpiCapture(options);assert.deepEqual(created.map(x=>x.id),["remote"]);
 p={...p,microphoneAllowed:true};listener();assert.deepEqual(created.map(x=>x.id),["remote","mic"]);
 const micNode=created[1];p={...p,microphoneAllowed:false};listener();assert.equal(micNode.disconnected,true);assert.equal(micNode.last.type,"abort");
 context.currentTime=2;p={...p,tabId:99};listener();assert.equal(context.closed,true);assert.equal(remote.stops+mic.stops,0);assert.equal(cap.snapshot().state,"stopped");assert.ok(cap.snapshot().gaps.some(g=>g.code==="tail-not-transcribed"));
 p={...good(),trackIds:{mic:"WRONG",remote:"R"}};await assert.rejects(()=>startOpiCapture(options),/capture-permission/);
 p={...good(),trackIds:{mic:"M",remote:"R"}};await assert.rejects(()=>startOpiCapture({...options,sources:[options.sources[0],{...options.sources[1],role:ROLE.client,verified:true}]}),/capture-permission/);
});
test("provider cannot silently return incomplete text",async()=>{
 const tx=createGroqTransport({getCredential:async()=>"synthetic-secret",authorize:async meta=>({captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,binding:{...meta},expiresAt:Date.now()+60000}),fetchImpl:async()=>new Response(JSON.stringify({text:"No, 5 mg.",segments:[{start:0,end:.4,text:"5 mg."}]}),{status:200})});
 await assert.rejects(()=>tx(window("remote")),e=>e.code==="provider-response");
});

test("operator finish flushes only while authorized and does not stop original tracks",async()=>{
 let p={...good(),trackIds:{mic:"M",remote:"R"}},nodes=[],sourceNodes=[],gainNodes=[],sent=0,ended=0,ctx;
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";}stop(){ended++;}}
 class AC{constructor(){ctx=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=2;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){this.state="running";}createMediaStreamSource(){const n={connect(){},disconnect(){this.disconnected=true;}};sourceNodes.push(n);return n;}createGain(){const n={gain:{value:1},connect(){},disconnect(){}};gainNodes.push(n);return n;}async close(){this.closed=true;}}
 class WN{constructor(_,__,opts){this.id=opts.processorOptions.source;this.port={postMessage:m=>{if(m.type==="flush")queueMicrotask(()=>{this.port.onmessage?.({data:{type:"window",source:this.id,sequence:1,startMs:0,endMs:2000,wav:audio()}});this.port.onmessage?.({data:{type:"flushed"}});});}};nodes.push(this);}connect(){}disconnect(){}}
 const cap=await startOpiCapture({binding,sources:[{...sources[0],track:new Track("M")},{...sources[1],track:new Track("R")}],getPolicy:()=>p,subscribePolicy:()=>()=>{},send:async w=>{sent++;return response(w);},workletUrl:"test.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:class{}});
 assert.ok(gainNodes.every(n=>n.gain.value===0));const final=await cap.finish();
 assert.equal(sent,2);assert.equal(final.rows.length,2);assert.equal(final.stopReason,"operator-stop");assert.equal(final.gaps.length,0);assert.equal(ended,0);assert.equal(ctx.closed,true);assert.ok(sourceNodes.every(n=>n.disconnected));
});

test("clear never recreates transcript or gaps from an aborted pending request",async()=>{
 const s=setup({send:()=>new Promise(()=>{})});
 const pending=s.enqueue(window("remote"));await new Promise(r=>setImmediate(r));s.clear();await pending;
 assert.equal(s.snapshot().rows.length,0);assert.equal(s.snapshot().gaps.length,0);
});

test("policy revoked between provider validation and transcript commit cannot recreate cleared content",async()=>{
 let s,responded=false,scheduled=false;
 s=setup({send:async w=>{responded=true;return response(w);},getPolicy:()=>{if(responded&&!scheduled){scheduled=true;queueMicrotask(()=>s.clear());}return good();}});
 const result=await s.enqueue(window("remote"));
 assert.equal(result.ok,false);assert.equal(s.snapshot().rows.length,0);assert.equal(s.snapshot().gaps.length,0);
});
test("private queued WAV copy is wiped on success without altering caller buffer",async()=>{
 let copy;const w=window("remote");new Uint8Array(w.wav)[100]=42;
 const s=setup({send:async packet=>{copy=packet.wav;return response(packet);}});
 assert.equal((await s.enqueue(w)).ok,true);
 assert.ok(new Uint8Array(copy).every(x=>x===0));assert.equal(new Uint8Array(w.wav)[100],42);
});

test("capture startup is bounded and fails closed on a suspended worklet or audio context",async()=>{
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";this.stops=0;}stop(){this.stops++;}}
 const mic=new Track("M"),remote=new Track("R");const p={...good(),trackIds:{mic:"M",remote:"R"}};
 for(const stage of ["worklet-module","audio-resume"]){
   let ctx,unsubscribed=false,sends=0;
   const forever=()=>new Promise(()=>{});
   class AC{constructor(opts){ctx=this;assert.deepEqual(opts.sinkId,{type:"none"});this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:stage==="worklet-module"?forever:async()=>{}};}resume(){return stage==="audio-resume"?forever():Promise.resolve();}createMediaStreamSource(){return {connect(){},disconnect(){}};}createGain(){return {gain:{value:1},connect(){},disconnect(){}};}async close(){this.closed=true;}}
   class WN{constructor(){this.port={postMessage(){}};}connect(){}disconnect(){}}
   await assert.rejects(()=>startOpiCapture({binding,sources:[{...sources[0],track:mic},{...sources[1],track:remote}],getPolicy:()=>p,subscribePolicy:()=>()=>{unsubscribed=true;},send:async()=>{sends++;},workletUrl:"test.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:class{},startupTimeoutMs:10}),e=>e.message==="capture-permission"&&e.stage===stage);
   assert.equal(ctx.closed,true);assert.equal(unsubscribed,true);assert.equal(sends,0);
 }
 assert.equal(mic.stops+remote.stops,0);
});


test("TRN-11: reject unverified silent sink before connecting tracks, and revoke only ASR if sink changes",async()=>{
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";this.enabled=true;this.muted=false;this.stops=0;}stop(){this.stops++;}}
 const mic=new Track("M"),remote=new Track("R");
 const p={...good(),trackIds:{mic:"M",remote:"R"}};
 for(const initial of [undefined,"","physical-output",{type:"none"}]){
   let ctx,attached=0,sends=0,unsubscribed=false,disconnects=0;
   class AC extends EventTarget{constructor(opts){super();ctx=this;assert.deepEqual(opts.sinkId,{type:"none"});this.sinkId=initial;this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){this.state="running";}createMediaStreamSource(stream){attached++;assert.ok([mic,remote].includes(stream.tracks[0]));return {connect(){},disconnect(){disconnects++;}};}createGain(){return {gain:{value:1},connect(){assert.equal(this.gain.value,0);},disconnect(){}};}async close(){this.closed=true;}}
   class WN{constructor(){this.port={postMessage(){}};}connect(){}disconnect(){}}
   class MS{constructor(tracks){this.tracks=tracks;}}
   const opts={binding,sources:[{...sources[0],track:mic},{...sources[1],track:remote}],getPolicy:()=>p,subscribePolicy:()=>()=>{unsubscribed=true;},send:async()=>{sends++;},workletUrl:"fixture.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:MS};
   if(initial?.type!=="none"){
     await assert.rejects(()=>startOpiCapture(opts),e=>e.message==="capture-permission"&&e.stage==="audio-context");assert.equal(attached,0);
   }else{
     const cap=await startOpiCapture(opts);try{assert.equal(attached,2);ctx.sinkId="physical-output";ctx.dispatchEvent(new Event("sinkchange"));assert.equal(cap.snapshot().state,"stopped");assert.equal(disconnects,2);}finally{cap.clear();}
   }
   assert.equal(ctx.closed,true);assert.equal(unsubscribed,true);assert.equal(sends,0);
   for(const track of [mic,remote]){assert.equal(track.stops,0);assert.equal(track.enabled,true);assert.equal(track.muted,false);assert.equal(track.readyState,"live");}
 }
});


// Required browser-level NI evidence in the consolidated package CI. No extension,
// device, platform, live speech, provider, credentials, or non-loopback traffic.
if(process.env.TRA_PLAYWRIGHT_MODULE)test("TRN-11 Chromium bilateral synthetic loopback continuity and ASR revocation",{timeout:90000},async()=>{
 const {createServer}=await import("node:http");
 const {pathToFileURL}=await import("node:url");
 const {chromium}=await import(pathToFileURL(process.env.TRA_PLAYWRIGHT_MODULE).href);
 const allowed=new Set(["capture.mjs","engine.mjs","protocol.js","relay-client.mjs","pcm-worklet.js"]);
 const root=new URL("../../extension/tra-opi/",import.meta.url);
 const server=createServer((req,res)=>{
   const pathname=new URL(req.url,"http://127.0.0.1").pathname;
   res.setHeader("Cache-Control","no-store");
   if(pathname==="/"){res.setHeader("Content-Type","text/html");res.end("<!doctype html><title>Isolated synthetic bilateral audio</title>");return;}
   const name=pathname.slice(1);
   if(!allowed.has(name)){res.writeHead(404).end();return;}
   res.setHeader("Content-Type","text/javascript");res.end(fs.readFileSync(new URL(name,root)));
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 let browser;
 try{
   const origin="http://127.0.0.1:"+server.address().port;
   browser=await chromium.launch({channel:"chromium",headless:true,args:["--autoplay-policy=no-user-gesture-required","--disable-background-networking","--no-proxy-server","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1","--disable-features=WebRtcHideLocalIpsWithMdns"]});
   const page=await browser.newPage();
   await page.route("**/*",r=>r.request().url().startsWith(origin+"/")?r.continue():r.abort("blockedbyclient"));
   await page.goto(origin);
   const evidence=await page.evaluate(async()=>{
     const {startOpiCapture}=await import("/capture.mjs");
     const {ROLE}=await import("/engine.mjs");
     const sleep=ms=>new Promise(r=>setTimeout(r,ms));
     const must=(condition,code)=>{if(!condition)throw Error(code);};
     const until=async(fn,ms,code)=>{const end=performance.now()+ms;do{if(await fn())return;await sleep(50);}while(performance.now()<end);throw Error(code);};
     const context=new AudioContext({sampleRate:48000,sinkId:{type:"none"}});
     const a=new RTCPeerConnection({iceServers:[]}),b=new RTCPeerConnection({iceServers:[]});
     const tones=[],monitors=[],playouts=[],senderMonitors=[];let cap=null,listener=null,receiverContext=null;
     const binding={callId:"synthetic-call",sessionId:"synthetic-session",tabId:0,explicitStart:true};
     try{
       must(context.sinkId?.type==="none","fixture-silent-sink");
       await context.resume();
       for(const hz of [375,750]){
         const oscillator=context.createOscillator(),gain=context.createGain(),dest=context.createMediaStreamDestination();
         oscillator.frequency.value=hz;gain.gain.value=.2;oscillator.connect(gain);gain.connect(dest);oscillator.start();
         tones.push({oscillator,gain,dest,track:dest.stream.getAudioTracks()[0]});
       }
       const senders=[a.addTrack(tones[0].track,tones[0].dest.stream),b.addTrack(tones[1].track,tones[1].dest.stream)];
       const incoming=[new Promise(resolve=>a.addEventListener("track",e=>resolve(e.track),{once:true})),new Promise(resolve=>b.addEventListener("track",e=>resolve(e.track),{once:true}))];
       await a.setLocalDescription(await a.createOffer());
       await until(()=>a.iceGatheringState==="complete",10000,"ice-a");
       await b.setRemoteDescription(a.localDescription);
       await b.setLocalDescription(await b.createAnswer());
       await until(()=>b.iceGatheringState==="complete",10000,"ice-b");
       await a.setRemoteDescription(b.localDescription);
       const remote=await Promise.race([Promise.all(incoming),sleep(10000).then(()=>{throw Error("incoming-tracks");})]);
       // Host ICE only in this disposable runner: no STUN/TURN, no DNS dependency.
       // On failure report only counts/types/states, never candidate addresses or SDP.
       try{await until(()=>a.connectionState==="connected"&&b.connectionState==="connected",15000,"peer-connect");}
       catch{
         const diagnostics=await Promise.all([a,b].map(async pc=>{
           const all=[...(await pc.getStats()).values()];
           return {connection:pc.connectionState,ice:pc.iceConnectionState,gathering:pc.iceGatheringState,
             localCandidates:all.filter(x=>x.type==="local-candidate").map(x=>x.candidateType),
             remoteCandidates:all.filter(x=>x.type==="remote-candidate").map(x=>x.candidateType),
             pairStates:all.filter(x=>x.type==="candidate-pair").map(x=>x.state)};
         }));
         throw Error("peer-connect:"+JSON.stringify(diagnostics));
       }
       // Independent receive-side render clock and muted media playout; no physical output.
       receiverContext=new AudioContext({sampleRate:48000,sinkId:{type:"none"}});
       must(receiverContext.sinkId?.type==="none","fixture-receiver-sink");
       await receiverContext.resume();
       const monitor=(ctx,track)=>{
         const source=ctx.createMediaStreamSource(new MediaStream([track])),analyser=ctx.createAnalyser(),silent=ctx.createGain();
         analyser.fftSize=4096;analyser.smoothingTimeConstant=0;silent.gain.value=0;
         source.connect(analyser);analyser.connect(silent);silent.connect(ctx.destination);
         return {analyser,source,silent};
       };
       for(const {track} of tones)senderMonitors.push(monitor(context,track));
       for(const track of remote){
         const audio=document.createElement("audio");audio.muted=true;audio.autoplay=true;
         audio.srcObject=new MediaStream([track]);document.body.append(audio);playouts.push(audio);
         await audio.play();
         monitors.push(monitor(receiverContext,track));
       }
       const original=[...tones.map(t=>t.track),...remote];
       const initial=original.map(t=>({id:t.id,enabled:t.enabled,readyState:t.readyState}));
       const intact=()=>original.every((t,i)=>t.id===initial[i].id&&t.enabled===initial[i].enabled&&t.readyState===initial[i].readyState)&&
         a.getSenders().includes(senders[0])&&b.getSenders().includes(senders[1])&&senders[0].track===tones[0].track&&senders[1].track===tones[1].track&&
         a.getReceivers().some(r=>r.track===remote[0])&&b.getReceivers().some(r=>r.track===remote[1])&&a.connectionState==="connected"&&b.connectionState==="connected";
       function sample(list=monitors){
         return list.map(({analyser})=>{
           const pcm=new Float32Array(analyser.fftSize),freq=new Float32Array(analyser.frequencyBinCount);
           analyser.getFloatTimeDomainData(pcm);analyser.getFloatFrequencyData(freq);
           let sum=0,peak=0;for(const v of pcm)sum+=v*v;
           for(let i=1;i<freq.length;i++)if(freq[i]>freq[peak])peak=i;
           return {rms:Math.sqrt(sum/pcm.length),peak};
         });
       }
       const expected=[64,32]; // 750/375 Hz at 48 kHz / 4096, one FFT bin = 11.71875 Hz.
       must(context.sampleRate===48000&&receiverContext.sampleRate===48000,"fixture-clock");
       try{await until(()=>sample().every((v,i)=>v.rms>0&&Math.abs(v.peak-expected[i])<=1),10000,"baseline-signal");}
       catch{
         const network=await Promise.all([a,b].map(async pc=>[...(await pc.getStats()).values()]
           .filter(x=>["inbound-rtp","outbound-rtp","media-source"].includes(x.type)&&(x.kind==="audio"||x.mediaType==="audio"))
           .map(x=>({type:x.type,packetsReceived:x.packetsReceived,packetsSent:x.packetsSent,totalSamplesReceived:x.totalSamplesReceived,
             audioLevel:x.audioLevel,totalAudioEnergy:x.totalAudioEnergy,totalSamplesDuration:x.totalSamplesDuration}))));
         throw Error("baseline-signal:"+JSON.stringify({sender:sample(senderMonitors),receiver:sample(),
           clocks:[context.currentTime,receiverContext.currentTime],states:[context.state,receiverContext.state],
           muted:remote.map(t=>t.muted),playing:playouts.map(e=>!e.paused),network}));
       }
       const stats=async()=>Promise.all([a,b].map(async pc=>{
         const report=await pc.getStats(),s=[...report.values()].find(x=>x.type==="inbound-rtp"&&(x.kind==="audio"||x.mediaType==="audio"));
         must(s&&Number.isFinite(s.packetsReceived),"inbound-stats");
         const fields=["packetsReceived","packetsLost","totalSamplesReceived","concealedSamples","totalAudioEnergy","totalSamplesDuration","jitterBufferDelay","jitterBufferEmittedCount"];
         return Object.fromEntries(fields.map(k=>[k,Number.isFinite(s[k])?s[k]:null]));
       }));
       async function phase(label,ms){
         const before=await stats(),measurements=[[],[]],end=performance.now()+ms;
         do{
           must(intact(),label+"-original-track-or-peer-changed");
           for(const [i,v] of sample().entries())measurements[i].push(v);
           await sleep(200);
         }while(performance.now()<end);
         const after=await stats();
         return {label,lanes:measurements.map((values,i)=>{
           const delta=Object.fromEntries(Object.keys(before[i]).map(k=>[k,before[i][k]===null||after[i][k]===null?null:after[i][k]-before[i][k]]));
           // Each phase must carry the original tone in both directions.
           // This establishes continuity, NOT equivalence of clinical audio quality.
           must(delta.packetsReceived>0,label+"-no-received-packets-"+i);
           must(delta.totalSamplesReceived===null||delta.totalSamplesReceived>0,label+"-no-received-samples-"+i);
           must(values.every(v=>v.rms>0&&Math.abs(v.peak-expected[i])<=1),label+"-silence-or-tone-loss-"+i);
           return {samples:values.length,minRms:Math.min(...values.map(v=>v.rms)),maxRms:Math.max(...values.map(v=>v.rms)),peakBins:[...new Set(values.map(v=>v.peak))],delta};
         })};
       }
       const phases=[await phase("OFF-A",2000),await phase("OFF-B",2000)];
       let policy={...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true,trackIds:{mic:tones[0].track.id,remote:remote[0].id}};
       const sends=new Set(),aborts=new Set();
       cap=await startOpiCapture({binding,sources:[{id:"mic",kind:"microphone",role:ROLE.interpreter,track:tones[0].track},{id:"remote",kind:"remote",track:remote[0]}],
         getPolicy:()=>policy,subscribePolicy:f=>{listener=f;return()=>{listener=null;};},workletUrl:location.origin+"/pcm-worklet.js",
         send:(w,{signal})=>new Promise((resolve,reject)=>{
           sends.add(w.source);
           const cancel=()=>{aborts.add(w.source);reject(Object.assign(Error("cancelled"),{code:"cancelled"}));};
           if(signal.aborted)cancel();else signal.addEventListener("abort",cancel,{once:true});
         })});
       phases.push(await phase("ON-provider-stalled",8000));
       must(sends.has("mic")&&sends.has("remote"),"both-derivative-lanes-not-exercised");
       policy={...policy,captureAuthorized:false};listener();
       await cap.waitForIdle();
       must(cap.snapshot().state==="stopped"&&listener===null&&aborts.has("mic")&&aborts.has("remote"),"asr-revocation");
       phases.push(await phase("OFF-after-revocation",2000));
       must(intact(),"post-revocation-original-path");
       // Deliberately stall the next isolated session until its three-window
       // queue fills. The original peers remain connected in both directions.
       const pressureBinding={...binding,sessionId:"synthetic-pressure"};
       policy={...policy,...pressureBinding,captureAuthorized:true};
       const pressureSends=new Set(),pressureAborts=new Set();
       cap=await startOpiCapture({binding:pressureBinding,sources:[{id:"mic",kind:"microphone",role:ROLE.interpreter,track:tones[0].track},{id:"remote",kind:"remote",track:remote[0]}],
         getPolicy:()=>policy,subscribePolicy:f=>{listener=f;return()=>{listener=null;};},workletUrl:location.origin+"/pcm-worklet.js",
         send:(w,{signal})=>new Promise((resolve,reject)=>{
           pressureSends.add(w.source);
           const cancel=()=>{pressureAborts.add(w.source);reject(Object.assign(Error("cancelled"),{code:"cancelled"}));};
           if(signal.aborted)cancel();else signal.addEventListener("abort",cancel,{once:true});
         })});
       phases.push(await phase("ON-backlog-pressure",26000));
       must(cap.snapshot().state==="stopped"&&cap.snapshot().stopReason==="backlog","pressure-not-stopped");
       await cap.waitForIdle();
       must(cap.snapshot().pending===0&&listener===null&&pressureSends.size===2&&pressureAborts.size===2,"pressure-not-drained");
       phases.push(await phase("OFF-after-pressure",2000));must(intact(),"pressure-original-path");
       // Store aggregate phase metrics only. No audio, transcripts, identifiers, or credentials.
       return {continuity:true,originalTracksPreserved:true,asrOnlyRevoked:true,pressureStoppedAndDrained:true,frequencyBinHz:context.sampleRate/4096,providerRequests:0,phases};
     }finally{
       try{cap?.clear();}catch{}
       for(const m of [...monitors,...senderMonitors]){m.source.disconnect();m.analyser.disconnect();m.silent.disconnect();}
       for(const audio of playouts){audio.pause();audio.srcObject=null;audio.remove();}
       for(const t of tones){t.oscillator.stop();t.track.stop();}
       a.close();b.close();if(receiverContext)await receiverContext.close();await context.close();
     }
   });
   assert.equal(evidence.continuity,true);assert.equal(evidence.originalTracksPreserved,true);assert.equal(evidence.asrOnlyRevoked,true);assert.equal(evidence.pressureStoppedAndDrained,true);assert.equal(evidence.providerRequests,0);
   console.log("TRA_NI_BROWSER_LOOPBACK="+JSON.stringify(evidence));
 }finally{try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}}
});


test("TRN-11 indexed projection preserves reference deduplication, ordering and overlap exactly",()=>{
 const sort=(a,b)=>a.startMs-b.startMs||a.endMs-b.endMs||a.source.localeCompare(b.source)||a.sequence-b.sequence||a.index-b.index;
 const reference=raw=>{
   const out=[];
   for(const r of [...raw].sort(sort)){
     const d=out.findLast(x=>{
       const overlap=Math.min(x.endMs,r.endMs)-Math.max(x.startMs,r.startMs);
       const speaker=x.role===r.role&&(x.speakerId||r.speakerId?x.speakerId===r.speakerId:x.role!==ROLE.unknown);
       return x.source===r.source&&Math.abs(x.sequence-r.sequence)===1&&speaker&&x.text===r.text&&overlap>0&&overlap>=.7*Math.min(x.endMs-x.startMs,r.endMs-r.startMs);
     });
     if(d){d.startMs=Math.min(d.startMs,r.startMs);d.endMs=Math.max(d.endMs,r.endMs);d.ids.push(r.id);}
     else out.push({...r,ids:[r.id],overlap:false});
   }
   out.sort(sort);
   for(let i=0;i<out.length;i++)for(let j=i+1;j<out.length&&out[j].startMs<out[i].endMs;j++)
     if(out[i].source!==out[j].source||out[i].speakerId&&out[j].speakerId&&out[i].speakerId!==out[j].speakerId){out[i].overlap=true;out[j].overlap=true;}
   return out;
 };
 const rows=[];
 for(let n=1;n<=40;n++)for(let k=0;k<3;k++){
   const source=k===0?"mic":"remote",role=k===0?ROLE.interpreter:k===1?ROLE.client:ROLE.unknown;
   for(const [offset,text] of [[0,"No."],[5900,"Sí."],[6100,"No."]]){
     const startMs=(n-1)*6000+offset+(k===2?10:0),id=n+":"+k+":"+offset;
     rows.push({id,source,sequence:n,index:offset,startMs,endMs:startMs+400,text,role,speakerId:k===1?"A":null});
   }
 }
 // Reverse input simulates out-of-order lane responses; include a sequence+1
 // representative that starts earlier, testing both candidate buckets.
 rows.push({id:"late",source:"remote",sequence:3,index:99,startMs:5950,endMs:6350,text:"Sí.",role:ROLE.client,speakerId:"A"});
 rows.reverse();
 const before=JSON.stringify(rows);
 assert.deepEqual(projectDialogue(rows),reference(rows));
 assert.equal(JSON.stringify(rows),before);
});
test("TRN-11 cached snapshots are detached and invalidated by new evidence, role confirmation and clear",async()=>{
 const s=setup({send:async w=>response(w,"No.")});
 await s.enqueue(window("remote"));
 const first=s.snapshot();first.rows[0].text="mutated";first.rows[0].ids.push("fake");first.rows.length=0;
 assert.equal(s.snapshot().rows[0].text,"No.");assert.equal(s.snapshot().rows[0].ids.length,1);
 const id=s.snapshot().rows[0].id;
 assert.equal(s.assignRole(id,ROLE.lep),true);assert.equal(s.snapshot().rows[0].role,ROLE.lep);
 await s.enqueue(window("remote",2));assert.equal(s.snapshot().rows.length,2);
 s.clear();assert.deepEqual(s.snapshot().rows,[]);
});


test("TRN-11 context and processor failures revoke only derivative capture, including unsuccessful resume",async()=>{
 for(const mode of ["resume-not-running","context-suspended","processorerror"]){
   let context,listener,detached=0,transfers=0,closed=0;const nodes=[];
   class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";this.enabled=true;this.stops=0;}stop(){this.stops++;}}
   class AC extends EventTarget{
     constructor(){super();context=this;this.state="suspended";this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}
     async resume(){if(mode!=="resume-not-running")this.state="running";}
     createMediaStreamSource(){return {connect(){},disconnect(){detached++;}};}
     createGain(){return {gain:{value:1},connect(){assert.equal(this.gain.value,0);},disconnect(){}};}
     async close(){closed++;this.state="closed";}
   }
   class WN extends EventTarget{constructor(){super();this.port={postMessage(){}};nodes.push(this);}connect(){}disconnect(){}}
   const mic=new Track("M"),remote=new Track("R");
   const p={...good(),trackIds:{mic:"M",remote:"R"}};
   const opts={binding,sources:[{...sources[0],track:mic},{...sources[1],track:remote}],getPolicy:()=>p,subscribePolicy:f=>{listener=f;return()=>{listener=null;};},
     send:async()=>{transfers++;throw Error("unexpected provider");},workletUrl:"fixture.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:class{}};
   if(mode==="resume-not-running")await assert.rejects(()=>startOpiCapture(opts),e=>e.stage==="audio-resume");
   else{
     const c=await startOpiCapture(opts);
     try{
       if(mode==="context-suspended"){context.state="suspended";context.dispatchEvent(new Event("statechange"));}
       else nodes[0].dispatchEvent(new Event("processorerror"));
       assert.equal(c.snapshot().state,"stopped");
       assert.equal(c.snapshot().stopReason,"capture-permission");
     }finally{c.clear();}
   }
   assert.equal(listener,null);assert.equal(closed,1);assert.equal(detached,2);assert.equal(transfers,0);
   assert.equal(mic.stops+remote.stops,0);assert.equal(mic.readyState,"live");assert.equal(remote.readyState,"live");
   assert.equal(mic.enabled,true);assert.equal(remote.enabled,true);
 }
});


test("TRN-11 worklet transfer credit prevents unbounded audio messages and wipes derivative buffer",()=>{
 let Klass;const emitted=[];
 const context=vm.createContext({sampleRate:16000,currentFrame:0,AudioWorkletProcessor:class{constructor(){this.port={postMessage:m=>emitted.push(m)};}},registerProcessor:(_,k)=>Klass=k,ArrayBuffer,DataView,Int16Array,Uint8Array,Math,Number,String});
 vm.runInContext(fs.readFileSync(new URL("../../extension/tra-opi/pcm-worklet.js",import.meta.url),"utf8"),context);
 const work=new Klass({processorOptions:{source:"remote",originFrame:0}});
 let stopped=false;
 for(let f=0;f<200000;f+=128){
   const n=Math.min(128,200000-f),input=new Float32Array(n).fill(.25),out=new Float32Array(n).fill(1);
   context.currentFrame=f;
   if(!work.process([[input]],[[out]])){stopped=true;assert.ok(out.every(x=>x===0));break;}
   assert.ok(out.every(x=>x===0));
 }
 assert.equal(stopped,true);assert.equal(emitted.filter(m=>m.type==="window").length,1);
 assert.equal(emitted.at(-1).code,"backlog");assert.ok(work.buffer.every(v=>v===0));assert.equal(work.used,0);
 assert.equal(work.process([[new Float32Array(128)]],[[new Float32Array(128)]]),false);
});
test("TRN-11 derivative WAV ownership is erased on acceptance, revocation and stale delivery",async()=>{
 let p={...good(),trackIds:{mic:"M",remote:"R"}},listener,context;const nodes=new Map(),sent=[];
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";this.stops=0;}stop(){this.stops++;}}
 const mic=new Track("M"),remote=new Track("R");
 class AC{constructor(){context=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){this.state="running";}createMediaStreamSource(){return {connect(){},disconnect(){}};}createGain(){return {gain:{value:1},connect(){},disconnect(){}};}async close(){this.closed=true;}}
 class WN{constructor(_,__,opts){this.messages=[];this.port={postMessage:m=>this.messages.push(m)};nodes.set(opts.processorOptions.source,this);}connect(){}disconnect(){}}
 const cap=await startOpiCapture({binding,sources:[{...sources[0],track:mic},{...sources[1],track:remote}],getPolicy:()=>p,subscribePolicy:f=>{listener=f;return()=>{listener=null;}},send:async w=>{sent.push(new Uint8Array(w.wav)[100]);return response(w);},workletUrl:"fixture.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:class{}});
 const node=nodes.get("remote"),wav=audio();new Uint8Array(wav)[100]=42;
 const event={data:{type:"window",source:"remote",sequence:1,startMs:0,endMs:6500,wav}};
 node.port.onmessage(event);
 assert.ok(new Uint8Array(wav).every(v=>v===0));assert.deepEqual(node.messages.at(-1),{type:"ack",sequence:1});
 await cap.waitForIdle();assert.deepEqual(sent,[42]);
 const previous=node.port.onmessage;p={...p,captureAuthorized:false};listener();
 for(const handler of [previous,node.port.onmessage]){
   const stale=audio();new Uint8Array(stale)[100]=99;handler({data:{type:"window",source:"remote",sequence:2,startMs:6000,endMs:12500,wav:stale}});
   assert.ok(new Uint8Array(stale).every(v=>v===0));
 }
 assert.deepEqual(sent,[42]);assert.equal(context.closed,true);assert.equal(mic.stops+remote.stops,0);assert.equal(cap.snapshot().state,"stopped");
});

test("mixed-language segments within one window preserve literal chronology and independent roles",async()=>{
 const segments=[
  {startMs:100,endMs:900,text:"No, 12.5 mg.",language:"en"},
  {startMs:950,endMs:1900,text:"Muchas gracias por esperar.",language:"es"},
  {startMs:1950,endMs:2400,text:"ZXQV 123",language:"unknown"}
 ];
 const s=setup({send:async w=>({...response(w),segments})});
 assert.equal((await s.enqueue(window("remote"))).ok,true);
 const rows=s.snapshot().rows;
 assert.deepEqual(rows.map(({startMs,endMs,text,language})=>({startMs,endMs,text,language})),segments);
 assert.ok(rows.every(r=>r.role===ROLE.unknown&&r.speakerId===null));
 assert.equal(s.assignRole(rows[0].id,ROLE.client),true);
 assert.deepEqual(s.snapshot().rows.map(r=>r.role),[ROLE.client,ROLE.unknown,ROLE.unknown]);
 assert.deepEqual(s.snapshot().rows.map(r=>r.text),segments.map(r=>r.text));
});
test("one synthetic Groq response with code-switching retains all literal text without role inference",async()=>{
 const phrases=["No, 12.5 mg.","Muchas gracias por esperar.","ZXQV 123"];
 const providerSegments=[{start:.45,end:1.25,text:phrases[0]},
  {start:1.3,end:2.25,text:phrases[1]},{start:2.3,end:2.75,text:phrases[2]}];
 let calls=0;
 const authorize=async meta=>({captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,
  zeroDataRetention:true,quotaConfirmed:true,binding:{...meta},expiresAt:Date.now()+60000});
 const tx=createGroqTransport({getCredential:async()=>"synthetic-only",authorize,
  fetchImpl:async(url,init)=>{
   calls++;
   assert.equal(url,"https://api.groq.com/openai/v1/audio/transcriptions");
   assert.equal(init.body.has("language"),false);
   assert.equal(init.body.has("prompt"),false);
   return new Response(JSON.stringify({text:phrases.join(" "),language:"en",segments:providerSegments}),{status:200});
  }});
 const s=setup({send:tx});
 assert.equal((await s.enqueue(window("remote"))).ok,true);
 assert.equal(calls,1);
 const rows=s.snapshot().rows;
 assert.deepEqual(rows.map(r=>r.text),phrases);
 assert.deepEqual(rows.map(r=>[r.startMs,r.endMs]),[[100,900],[950,1900],[1950,2400]]);
 assert.ok(rows.every(r=>r.role===ROLE.unknown&&r.speakerId===null));
 // The provider supplied only a window-wide language label. This fixture
 // certifies literal content and identity separation, not per-segment LID.
});
