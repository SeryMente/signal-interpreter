import assert from 'node:assert/strict';
import {createOpiSession, PROFILE, ROLE} from '../extension/tra-opi/engine.mjs';
// Provider labels are input evidence, never language detection/role inference.
// Mixed-window recognition is a separate real acceptance gate.
const cases=[
 [['Thank you for calling.','en'],['Muchas gracias por esperar.','es']],
 [['Muchas gracias por esperar.','es'],['We do not provide times.','en']],
 [['ocho y diez. A ocho y cuatro.','es']],
 [['Your appointment is at eight forty five.','en'],['Bueno entonces me pueden ayudar.','es']],
 [['No, we cannot provide times.','en']],
 [['No, no era todo lo que quería saber.','es']],
 [['atenderme.','es'],['Thank you so much for calling.','en']],
 [['We can help you.','en'],['zxqv 123',null],['Muchas gracias.','es']],
 [['123 456 789',null]],[['ZXQV',null]]
];
const binding={sessionId:'obs-compat',callId:'synthetic',tabId:7,explicitStart:true};
const policy=()=>({...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true});
const sources=[{id:'mic',kind:'microphone',role:ROLE.interpreter},{id:'remote',kind:'remote'}];
function wav(){
 const b=new ArrayBuffer(44+PROFILE.frames*2),v=new DataView(b),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 tag(0,'RIFF');v.setUint32(4,b.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,b.byteLength-44,true);return b;
}
for(const rows of cases){
 const session=createOpiSession({binding,sources,getPolicy:policy,send:async w=>({sessionId:w.sessionId,source:w.source,sequence:w.sequence,model:PROFILE.model,segments:rows.map(([text,language],i)=>({startMs:w.startMs+i*500,endMs:w.startMs+i*500+400,text,...(language?{language}:{}),role:ROLE.lep,speakerVerified:false}))})});
 for(const source of ['remote','mic'])assert.equal((await session.enqueue({...binding,source,sequence:1,startMs:0,endMs:PROFILE.windowMs,wav:wav()})).ok,true);
 for(const source of ['remote','mic']){
  const actual=session.snapshot().rows.filter(r=>r.source===source);
  assert.deepEqual(actual.map(r=>[r.text,r.language]),rows.map(([t,l])=>[t,l??'unknown']));
  assert(actual.every(r=>r.role===(source==='mic'?ROLE.interpreter:ROLE.unknown)&&r.speakerId===null));
 }
 session.clear();assert.deepEqual(session.snapshot().rows,[]);
}
console.log(JSON.stringify({suite:'caption-language-spans',cases:cases.length,result:'PASS',environment:'synthetic provider labels only',realRecognition:false,speakerDiarization:false}));
