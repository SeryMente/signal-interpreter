import {test} from "node:test";
import assert from "node:assert/strict";
import {createOpiSession,PROFILE,ROLE} from "../../extension/tra-opi/engine.mjs";
import {createRelayClient,WAV_BYTES} from "../../extension/tra-opi/relay-client.mjs";
import {createOpiRelayHandler} from "./relay-handler.mjs";
const origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj", endpoint="https://relay.invalid/opi";
const token="synthetic_session_token_only",binding={sessionId:"test-session",callId:"test-call",tabId:9,explicitStart:true};
const permit={captureAuthorized:true,providerAuthorized:true,zeroDataRetention:true,quotaConfirmed:true};
function window(source="remote",extra={}){
 const wav=new ArrayBuffer(WAV_BYTES),v=new DataView(wav),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 tag(0,"RIFF");v.setUint32(4,WAV_BYTES-8,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,WAV_BYTES-44,true);
 return {...binding,source,sequence:1,startMs:0,endMs:6500,wav,...extra};
}
function pair(options={}){
 let requests=0,secretReads=0,permitReads=0,valid=true;
 const handler=createOpiRelayHandler({allowedOrigin:origin,
   authorizeSession:async({token:t,binding:b})=>{permitReads++;return valid&&t===token&&b.sessionId===binding.sessionId&&b.callId===binding.callId&&b.tabId===binding.tabId&&["mic","remote"].includes(b.source)?permit:null;},
   getCredential:async()=>{secretReads++;if(options.revokeOnKey)valid=false;return "mock_provider_secret";},
   fetchImpl:async(url,init)=>{requests++;assert.equal(url,"https://api.groq.com/openai/v1/audio/transcriptions");assert.equal(init.headers.Authorization,"Bearer mock_provider_secret");assert.equal(init.body.get("model"),PROFILE.model);assert.equal(init.body.get("file").size,WAV_BYTES);return new Response(JSON.stringify({text:"No, 5 mg.",language:"en",segments:[{start:0,end:.4,text:"No, 5 mg."}]}));}
 });
 const client=createRelayClient({endpoint,getSessionToken:async()=>options.token??token,fetchImpl:async(url,init)=>{
   assert.equal(url,endpoint);assert.notEqual(init.headers.Authorization,"Bearer mock_provider_secret");
   const headers=new Headers(init.headers);headers.set("origin",options.origin??origin);
   return handler(new Request(url,{...init,headers}));
 }});
 return {client,handler,counts:()=>({requests,secretReads,permitReads})};
}
test("isolated browser contract -> authenticated server -> Groq adapter -> literal OPI engine",async()=>{
 const {client,counts}=pair();
 const s=createOpiSession({binding,sources:[{id:"mic",kind:"microphone",role:ROLE.interpreter},{id:"remote",kind:"remote"}],getPolicy:()=>({...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true}),send:client});
 assert.equal((await s.enqueue(window())).ok,true);const row=s.snapshot().rows[0];assert.equal(row.text,"No, 5 mg.");assert.equal(row.role,ROLE.unknown);assert.equal(counts().requests,1);assert.equal(counts().secretReads,1);
 assert.equal(s.assignRole(row.id,ROLE.lep),true);assert.equal(s.snapshot().rows[0].role,ROLE.lep);
});
test("wrong origin, token, binding and revocation all fail before provider network",async()=>{
 for(const opts of [{origin:"https://other.invalid"},{token:"incorrect_session_token"},{revokeOnKey:true}]){
   const {client,counts}=pair(opts);await assert.rejects(()=>client(window()),e=>e.code==="capture-permission");assert.equal(counts().requests,0);if(!opts.revokeOnKey)assert.equal(counts().secretReads,0);
 }
 const {client,counts}=pair();await assert.rejects(()=>client(window("remote",{callId:"other"})),e=>e.code==="capture-permission");assert.equal(counts().secretReads,0);
});
test("oversized and invalid WAV cannot reach the provider",async()=>{
 const {handler,counts}=pair();const w=window();
 const meta={sessionId:w.sessionId,callId:w.callId,tabId:w.tabId,source:w.source,sequence:w.sequence,startMs:w.startMs,endMs:w.endMs};
 const headers={origin,authorization:"Bearer "+token,"content-type":"application/octet-stream","x-msi-opi":JSON.stringify(meta)};
 const r=await handler(new Request(endpoint,{method:"POST",headers,body:new Uint8Array(WAV_BYTES+1)}));assert.equal(r.status,400);assert.equal(counts().requests,0);assert.equal(counts().secretReads,0);
});
test("relay client refuses mismatched response binding and insecure endpoint",async()=>{
 assert.throws(()=>createRelayClient({endpoint:"http://relay.invalid",getSessionToken:()=>token}));
 const client=createRelayClient({endpoint,getSessionToken:()=>token,fetchImpl:async()=>new Response(JSON.stringify({...binding,callId:"wrong",source:"remote",sequence:1,model:PROFILE.model,segments:[]}))});
 await assert.rejects(()=>client(window()),e=>e.code==="provider-response");
});
