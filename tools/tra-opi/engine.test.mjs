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
 context.currentFrame=104000;work.process([[new Float32Array(160)]],[[]]);work.port.onmessage({data:{type:"flush"}});assert.equal(emitted[1].startMs,6000);assert.equal(emitted[1].endMs,6510);validateWav(emitted[1].wav);assert.equal(emitted[2].type,"flushed");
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
 class AC{constructor(){context=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){}createMediaStreamSource(stream){return {stream,connect(){},disconnect(){this.disconnected=true;}};}createGain(){return {gain:{value:1},connect(){},disconnect(){}};}async close(){this.closed=true;}}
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
 class AC{constructor(){ctx=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=2;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){}createMediaStreamSource(){const n={connect(){},disconnect(){this.disconnected=true;}};sourceNodes.push(n);return n;}createGain(){const n={gain:{value:1},connect(){},disconnect(){}};gainNodes.push(n);return n;}async close(){this.closed=true;}}
 class WN{constructor(_,__,opts){this.id=opts.processorOptions.source;this.port={postMessage:m=>{if(m.type==="flush")queueMicrotask(()=>{this.port.onmessage?.({data:{type:"window",startMs:0,endMs:2000,wav:audio()}});this.port.onmessage?.({data:{type:"flushed"}});});}};nodes.push(this);}connect(){}disconnect(){}}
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
   class AC extends EventTarget{constructor(opts){super();ctx=this;assert.deepEqual(opts.sinkId,{type:"none"});this.sinkId=initial;this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){}createMediaStreamSource(stream){attached++;assert.ok([mic,remote].includes(stream.tracks[0]));return {connect(){},disconnect(){disconnects++;}};}createGain(){return {gain:{value:1},connect(){assert.equal(this.gain.value,0);},disconnect(){}};}async close(){this.closed=true;}}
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
