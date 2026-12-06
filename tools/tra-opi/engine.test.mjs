import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import {createOpiSession,PROFILE,ROLE,validateWav,projectDialogue} from "./engine.mjs";
import {createGroqTransport} from "./groq-transport.mjs";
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
 let sends=0;const authorize=async()=>({captureAuthorized:true,providerAuthorized:true,zeroDataRetention:true,quotaConfirmed:true});
 const tx=createGroqTransport({getCredential:async()=>"synthetic-secret",authorize,fetchImpl:async (url,init)=>{sends++;assert.match(url,/api\.groq\.com/);assert.equal(init.body.get("model"),PROFILE.model);assert.equal(init.body.get("temperature"),"0");assert.equal(init.body.get("response_format"),"verbose_json");assert.equal(init.body.has("prompt"),false);assert.equal(init.body.has("language"),false);return new Response(JSON.stringify({text:"No 5 mg.",language:"en",segments:[{start:0,end:.4,text:"No 5 mg."}]}),{status:200});}});
 assert.equal((await tx(window("remote"))).segments[0].text,"No 5 mg.");
 const denied=createGroqTransport({getCredential:async()=>{throw Error("must not read");},authorize:async()=>({}),fetchImpl:async()=>{sends++;}});
 await assert.rejects(()=>denied(window("remote")),e=>e.code==="capture-permission");assert.equal(sends,1);
 const rejected=createGroqTransport({getCredential:async()=>"synthetic-secret",authorize,fetchImpl:async()=>new Response("private audio and key",{status:400})});await assert.rejects(()=>rejected(window("remote")),e=>e.message==="provider-rejected");
});
test("worklet exact PCM window, anti-phase, zero output, short flush and discontinuity",()=>{
 let Klass;const emitted=[];
 const context=vm.createContext({sampleRate:16000,currentFrame:0,AudioWorkletProcessor:class{constructor(){this.port={postMessage:(m)=>emitted.push(m)};}},registerProcessor:(_,k)=>Klass=k,ArrayBuffer,DataView,Int16Array,Math,Number,String});
 vm.runInContext(fs.readFileSync(new URL("./pcm-worklet.js",import.meta.url),"utf8"),context);
 const work=new Klass({processorOptions:{source:"mic",originFrame:0}});
 for(let f=0;f<104000;f+=128){const n=Math.min(128,104000-f),a=new Float32Array(n).fill(.25),b=new Float32Array(n).fill(-.25),out=new Float32Array(n).fill(1);context.currentFrame=f;work.process([[a,b]],[[out]]);assert.ok(out.every(x=>x===0));}
 assert.equal(emitted.length,1);validateWav(emitted[0].wav);assert.equal(new DataView(emitted[0].wav).getInt16(44,true),8192);assert.equal(emitted[0].endMs,6500);
 context.currentFrame=104000;work.process([[new Float32Array(160)]],[[]]);work.port.onmessage({data:{type:"flush"}});assert.equal(emitted[1].startMs,6000);assert.equal(emitted[1].endMs,6510);validateWav(emitted[1].wav);assert.equal(emitted[2].type,"flushed");
 const short=new Klass({processorOptions:{source:"mic",originFrame:0}});context.currentFrame=0;short.process([[new Float32Array(160)]],[[]]);short.port.onmessage({data:{type:"flush"}});assert.equal(emitted.at(-2).endMs,10);
 const broken=new Klass({processorOptions:{source:"mic",originFrame:0}});context.currentFrame=0;broken.process([[new Float32Array(128)]],[[]]);context.currentFrame=256;assert.equal(broken.process([[new Float32Array(128)]],[[]]),false);assert.equal(emitted.at(-1).code,"audio-discontinuity");
});
