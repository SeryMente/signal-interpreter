import {test} from "node:test";
import assert from "node:assert/strict";
import {createOpiSession,PROFILE,ROLE} from "../../extension/tra-opi/engine.mjs";
import {createRelayClient,createRelayPreflight,sameStart,WAV_BYTES,readBounded} from "../../extension/tra-opi/relay-client.mjs";
import {createOpiGrantAuthority} from "./grant-authority.mjs";
import {randomBytes} from "node:crypto";
import {createGroqTransport,PROVIDER_LEAD_MS} from "./groq-transport.mjs";
import {startAuthorizedOpiCapture} from "../../extension/tra-opi/capture.mjs";
import {createOpiRelayHandler} from "./relay-handler.mjs";
const origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj", endpoint="https://relay.invalid/opi";
const token="synthetic_session_token_only",binding={sessionId:"test-session",callId:"test-call",tabId:9,explicitStart:true};
const permit={captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true};
const PROVIDER_BYTES=WAV_BYTES+11200;
function window(source="remote",extra={}){
 const wav=new ArrayBuffer(WAV_BYTES),v=new DataView(wav),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 tag(0,"RIFF");v.setUint32(4,WAV_BYTES-8,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,WAV_BYTES-44,true);
 return {...binding,source,sequence:1,startMs:0,endMs:6500,wav,...extra};
}
function pair(options={}){
 let requests=0,secretReads=0,permitReads=0,uploads=0,checks=0,valid=true;
 const handler=createOpiRelayHandler({allowedOrigin:origin,
   authorizeSession:async({token:t,binding:b})=>{permitReads++;return valid&&t===token&&b.sessionId===binding.sessionId&&b.callId===binding.callId&&b.tabId===binding.tabId&&["mic","remote"].includes(b.source)?{...permit,binding:{...b,...options.bindingOverride},expiresAt:Date.now()+(options.expired?-1:60000),...options.permitOverride}:null;},
   getCredential:async()=>{secretReads++;if(options.revokeOnKey)valid=false;return options.missingKey?null:"mock_provider_secret";},
   fetchImpl:async(url,init)=>{requests++;if(options.revokeOnResponse)valid=false;assert.equal(url,"https://api.groq.com/openai/v1/audio/transcriptions");assert.equal(init.headers.Authorization,"Bearer mock_provider_secret");assert.equal(init.body.get("model"),PROFILE.model);assert.equal(init.body.get("file").size,PROVIDER_BYTES);return new Response(JSON.stringify({text:"No, 5 mg.",language:"en",segments:[{start:.35,end:.75,text:"No, 5 mg."}]}));}
 });
 const client=createRelayClient({endpoint,getSessionToken:async()=>options.token??token,fetchImpl:async(url,init)=>{
   assert.equal(url,endpoint);assert.notEqual(init.headers.Authorization,"Bearer mock_provider_secret");
   const headers=new Headers(init.headers);headers.set("origin",options.origin??origin);
   if(headers.get("content-type")==="application/octet-stream")uploads++;
   else if(headers.get("content-type")==="application/json")checks++;
   return handler(new Request(url,{...init,headers}));
 }});
 return {client,handler,counts:()=>({requests,secretReads,permitReads,uploads,checks})};
}
test("isolated browser contract -> authenticated server -> Groq adapter -> literal OPI engine",async()=>{
 const {client,counts}=pair();
 const s=createOpiSession({binding,sources:[{id:"mic",kind:"microphone",role:ROLE.interpreter},{id:"remote",kind:"remote"}],getPolicy:()=>({...binding,callActive:true,captureAuthorized:true,providerAuthorized:true,microphoneAllowed:true}),send:client});
 assert.equal((await s.enqueue(window())).ok,true);const row=s.snapshot().rows[0];assert.equal(row.text,"No, 5 mg.");assert.equal(row.role,ROLE.unknown);assert.equal(counts().requests,1);assert.equal(counts().secretReads,2);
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

test("authorized capture -> PCM worklet handoff -> relay -> Groq adapter -> dialogue, with revocation",async()=>{
 const {handler,counts}=pair();
 let p={...binding,...permit,callActive:true,microphoneAllowed:true,processingAuthorized:true,relayEndpoint:endpoint,permitExpiresAt:Date.now()+60000,trackIds:{mic:"M",remote:"R"}};
 let listener,created=0,ctx,network=0;const worklets=new Map();
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";this.stops=0;}stop(){this.stops++;}}
 const mic=new Track("M"),remote=new Track("R");
 class AC{constructor(){created++;ctx=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){this.state="running";}createMediaStreamSource(){return{connect(){},disconnect(){}};}createGain(){return{gain:{value:1},connect(){},disconnect(){}};}async close(){this.closed=true;}}
 class WN{constructor(_,__,opts){this.port={postMessage(){}};worklets.set(opts.processorOptions.source,this);}connect(){}disconnect(){}}
 const options={binding,sources:[{id:"mic",kind:"microphone",role:ROLE.interpreter,track:mic},{id:"remote",kind:"remote",track:remote}],getPolicy:()=>p,subscribePolicy:f=>{listener=f;return()=>{listener=null;}},endpoint,getSessionToken:async()=>token,fetchImpl:async(url,init)=>{network++;const headers=new Headers(init.headers);headers.set("origin",origin);return handler(new Request(url,{...init,headers}));},workletUrl:"test.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:class{}};
 for(const field of ["processingAuthorized","zeroDataRetention","quotaConfirmed"]){
   const before=p;p={...p,[field]:false};await assert.rejects(()=>startAuthorizedOpiCapture(options),/capture-permission/);p=before;
 }
 const before=p;p={...p,permitExpiresAt:Date.now()-1};await assert.rejects(()=>startAuthorizedOpiCapture(options),/capture-permission/);p=before;
 p={...p,relayEndpoint:"https://wrong.invalid/opi"};await assert.rejects(()=>startAuthorizedOpiCapture(options),/capture-permission/);p=before;
 assert.equal(created,0);assert.equal(network,0);
 const cap=await startAuthorizedOpiCapture(options);
 worklets.get("remote").port.onmessage({data:{type:"window",source:"remote",sequence:1,startMs:0,endMs:6500,wav:window().wav}});
 await cap.waitForIdle();
 assert.equal(counts().requests,1);assert.equal(cap.snapshot().rows[0].text,"No, 5 mg.");assert.equal(cap.snapshot().rows[0].role,ROLE.unknown);
 p={...p,processingAuthorized:false};listener();
 assert.equal(ctx.closed,true);assert.equal(cap.snapshot().state,"stopped");assert.equal(mic.stops+remote.stops,0);
});
test("revoked permit during token issuance prevents relay I/O",async()=>{
 const {handler,counts}=pair();
 let p={...binding,...permit,callActive:true,microphoneAllowed:true,processingAuthorized:true,relayEndpoint:endpoint,permitExpiresAt:Date.now()+60000,trackIds:{mic:"M",remote:"R"}};
 const nodes=new Map();let network=0,ctx;
 class Track extends EventTarget{constructor(id){super();this.id=id;this.kind="audio";this.readyState="live";}}
 class AC{constructor(){ctx=this;this.sinkId={type:"none"};this.sampleRate=16000;this.currentTime=0;this.destination={};this.audioWorklet={addModule:async()=>{}};}async resume(){this.state="running";}createMediaStreamSource(){return{connect(){},disconnect(){}};}createGain(){return{gain:{value:0},connect(){},disconnect(){}};}async close(){this.closed=true;}}
 class WN{constructor(_,__,opts){this.port={postMessage(){}};nodes.set(opts.processorOptions.source,this);}connect(){}disconnect(){}}
 const cap=await startAuthorizedOpiCapture({binding,sources:[{id:"mic",kind:"microphone",role:ROLE.interpreter,track:new Track("M")},{id:"remote",kind:"remote",track:new Track("R")}],getPolicy:()=>p,subscribePolicy:()=>()=>{},endpoint,getSessionToken:async()=>{p={...p,quotaConfirmed:false};return token;},fetchImpl:async()=>{network++;throw Error("unexpected network");},workletUrl:"test.js",AudioContextImpl:AC,AudioWorkletNodeImpl:WN,MediaStreamImpl:class{}});
 nodes.get("remote").port.onmessage({data:{type:"window",source:"remote",sequence:1,startMs:0,endMs:6500,wav:window().wav}});
 await cap.waitForIdle();
 assert.equal(network,0);assert.equal(counts().requests,0);assert.equal(cap.snapshot().rows.length,0);
 cap.stop();assert.equal(ctx.closed,true);
});

test("server independently denies missing processing authority, expired and mismatched exact window permits before audio provider",async()=>{
 for(const opts of [{permitOverride:{processingAuthorized:false}},{permitOverride:{processingAuthorized:undefined}},{expired:true},{bindingOverride:{callId:"other"}},{bindingOverride:{source:"other"}},{bindingOverride:{sequence:2}},{bindingOverride:{endMs:1}}]){
   const {client,counts}=pair(opts);await assert.rejects(()=>client(window()),e=>e.code==="capture-permission");
   assert.equal(counts().requests,0);assert.equal(counts().secretReads,0);
 }
});
test("server suppresses transcription if permission is revoked during provider response",async()=>{
 const {client,counts}=pair({revokeOnResponse:true});
 await assert.rejects(()=>client(window()),e=>e.code==="capture-permission");
 assert.equal(counts().requests,1);assert.equal(counts().secretReads,2);
});

test("fresh exact-window authority is checked without audio; denial sends zero audio bytes to relay",async()=>{
 for(const opts of [{permitOverride:{processingAuthorized:false}},{expired:true},{bindingOverride:{sequence:2}},{token:"incorrect_session_token"}]){
   const {client,counts}=pair(opts);await assert.rejects(()=>client(window()),e=>e.code==="capture-permission");
   assert.equal(counts().checks,1);assert.equal(counts().uploads,0);assert.equal(counts().requests,0);
 }
});
test("local revocation after fresh server metadata check prevents actual upload",async()=>{
 const {handler,counts}=pair();let uploads=0;
 const client=createRelayClient({endpoint,getSessionToken:()=>token,checkUpload:()=>{throw Object.assign(Error("lost"),{code:"identity-lost"});},fetchImpl:async(url,init)=>{
   if(init.headers["Content-Type"]==="application/octet-stream")uploads++;
   const headers=new Headers(init.headers);headers.set("origin",origin);return handler(new Request(url,{...init,headers}));
 }});
 await assert.rejects(()=>client(window()),e=>e.code==="identity-lost");assert.equal(uploads,0);assert.equal(counts().requests,0);assert.equal(counts().secretReads,1);
});

test("withdrawn dedicated key and revocation during preflight prevent every audio upload",async()=>{
 for(const options of [{missingKey:true},{revokeOnKey:true}]){
  const {client,counts}=pair(options);
  await assert.rejects(()=>client(window()),e=>e.code===(options.missingKey?"provider-unavailable":"capture-permission"));
  assert.equal(counts().checks,1);assert.equal(counts().uploads,0);assert.equal(counts().requests,0);assert.equal(counts().secretReads,1);
 }
});
function audioHeaders(w){
 const {sessionId,callId,tabId,source,sequence,startMs,endMs}=w;
 return {origin,authorization:"Bearer "+token,"content-type":"application/octet-stream","x-msi-opi":JSON.stringify({sessionId,callId,tabId,source,sequence,startMs,endMs})};
}
test("oversized streamed audio wipes received chunks without credential or provider access",async()=>{
 const {handler,counts}=pair();
 const prefix=new Uint8Array(64).fill(71),excess=new Uint8Array(WAV_BYTES).fill(29);
 const body=new ReadableStream({start(c){c.enqueue(prefix);c.enqueue(excess);c.close();}});
 const r=await handler(new Request(endpoint,{method:"POST",headers:audioHeaders(window()),body,duplex:"half"}));
 assert.equal(r.status,400);assert.ok(prefix.every(x=>x===0));assert.ok(excess.every(x=>x===0));
 assert.equal(counts().requests,0);assert.equal(counts().secretReads,0);
});
test("aborted upload cancels stalled stream, wipes received audio, and never contacts provider",async()=>{
 const {handler,counts}=pair();
 const prefix=new Uint8Array(64).fill(97),controller=new AbortController();
 let cancelled=false,release;const next=new Promise(r=>{release=r;});
 const body=new ReadableStream({start(c){c.enqueue(prefix);},pull(){release();return new Promise(()=>{});},cancel(){cancelled=true;}});
 const request=new Request(endpoint,{method:"POST",headers:audioHeaders(window()),body,duplex:"half",signal:controller.signal});
 const pending=handler(request);
 await next;await new Promise(r=>setImmediate(r));controller.abort();
 const result=await pending;
 assert.equal(result.status,403);assert.equal(cancelled,true);assert.ok(prefix.every(x=>x===0));
 assert.equal(counts().requests,0);assert.equal(counts().secretReads,0);
});
test("cancelled unresponsive authority cannot hold the relay open or read audio",async()=>{
 let entered,release;const started=new Promise(r=>{entered=r;});
 const handler=createOpiRelayHandler({allowedOrigin:origin,authorizeSession:()=>{entered();return new Promise(r=>{release=r;});},
   getCredential:async()=>{assert.fail("credential read");},fetchImpl:async()=>{assert.fail("provider I/O");}});
 const controller=new AbortController();
 const body=JSON.stringify({schema:"msi-opi-window-preflight/v1",binding:window()});
 const pending=handler(new Request(endpoint,{method:"POST",headers:{origin,authorization:"Bearer "+token,"content-type":"application/json"},body,signal:controller.signal}));
 await started;controller.abort();assert.equal((await pending).status,403);release(null);
});


test("bounded response reader wipes consumed and overflowing chunks",async()=>{
 const prefix=new Uint8Array([1,2,3]),overflow=new Uint8Array([4,5,6]);
 let cancelled=false;
 const body=new ReadableStream({start(c){c.enqueue(prefix);c.enqueue(overflow);},cancel(){cancelled=true;}});
 await assert.rejects(()=>readBounded(body,4),e=>e.code==="provider-response");
 assert.ok(prefix.every(v=>v===0)&&overflow.every(v=>v===0));assert.equal(cancelled,true);
 const source=new Uint8Array([7,8,9]);
 const output=await readBounded(new ReadableStream({start(c){c.enqueue(source);c.close();}}),8);
 assert.deepEqual([...output],[7,8,9]);assert.ok(source.every(v=>v===0));output.fill(0);
});
test("abort cancels a stalled response and wipes received bytes",async()=>{
 const chunk=new Uint8Array([1,2,3]);const controller=new AbortController();
 let cancelled=false,entered;const started=new Promise(r=>{entered=r;});
 const body=new ReadableStream({start(c){c.enqueue(chunk);},pull(){entered();return new Promise(()=>{});},cancel(){cancelled=true;}});
 const pending=readBounded(body,32,controller.signal);
 await started;await new Promise(r=>setImmediate(r));controller.abort();
 await assert.rejects(()=>pending,e=>e.code==="cancelled");
 assert.ok(chunk.every(v=>v===0));assert.equal(cancelled,true);
});
test("provider-only 350 ms prefix preserves every PCM sample and original binding/timeline",async()=>{
 const w=window("remote",{startMs:6000,endMs:12500,sequence:2});
 const original=new Uint8Array(w.wav);
 // Include both boundary samples and a deterministic nonzero tail: dropping
 // any tail to fit the old provider duration must fail this regression.
 for(let i=44;i<original.length;i++)original[i]=(i%251)+1;
 const before=original.slice(),bindings=[];
 const send=createGroqTransport({authorize:async b=>{bindings.push({...b});return {...permit,binding:b,expiresAt:Date.now()+60000};},
   getCredential:async()=>"fixture-key",fetchImpl:async(_url,init)=>{
     const file=init.body.get("file"),bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer);
     try{
       assert.equal(PROVIDER_LEAD_MS,350);
       assert.equal(bytes.byteLength,PROVIDER_BYTES);
       assert.equal(v.getUint32(4,true),PROVIDER_BYTES-8);
       assert.equal(v.getUint32(40,true),PROVIDER_BYTES-44);
       assert.deepEqual(bytes.subarray(8,40),before.subarray(8,40));
       assert.ok(bytes.subarray(44,44+11200).every(b=>b===0));
       assert.deepEqual(bytes.subarray(44+11200),before.subarray(44));
       assert.deepEqual(original,before);
       return new Response(JSON.stringify({text:"No. Five milligrams.",language:"en",segments:[
         {start:.2,end:.75,text:"No."},{start:.85,end:6.85,text:"Five milligrams."}]}));
     }finally{bytes.fill(0);}
   }});
 try{
   const result=await send(w);
   assert.deepEqual(result.segments.map(s=>[s.startMs,s.endMs,s.text]),[[6000,6400,"No."],[6500,12500,"Five milligrams."]]);
   assert.ok(bindings.length>=3);
   for(const b of bindings)assert.deepEqual(b,{sessionId:w.sessionId,callId:w.callId,tabId:w.tabId,source:w.source,sequence:2,startMs:6000,endMs:12500});
   assert.deepEqual(original,before);
 }finally{before.fill(0);original.fill(0);}
});
test("provider timestamp mapping rejects text wholly in padding or beyond the extended WAV",async()=>{
 const w=window("remote",{startMs:1000,endMs:2000});
 for(const segment of [{start:0,end:.35},{start:1.35,end:1.8},{start:1,end:6.851}]){
   const send=createGroqTransport({authorize:async b=>({...permit,binding:b,expiresAt:Date.now()+60000}),getCredential:async()=>"fixture-key",
     fetchImpl:async()=>new Response(JSON.stringify({text:"No.",language:"en",segments:[{...segment,text:"No."}]}))});
   await assert.rejects(()=>send(w),e=>e.code==="provider-response");
 }
 const send=createGroqTransport({authorize:async b=>({...permit,binding:b,expiresAt:Date.now()+60000}),getCredential:async()=>"fixture-key",
   fetchImpl:async()=>new Response(JSON.stringify({text:"No.",language:"en",segments:[{start:.95,end:1.5,text:"No."}]}))});
 assert.deepEqual((await send(w)).segments.map(s=>[s.startMs,s.endMs]),[[1600,2000]]);
});
test("server Groq transport cancels stalled provider response after request abort",async()=>{
 const chunk=new TextEncoder().encode('{"text":"fixture');
 const controller=new AbortController();let cancelled=false,entered;
 const started=new Promise(r=>{entered=r;});
 const send=createGroqTransport({authorize:async b=>({...permit,binding:b,expiresAt:Date.now()+60000}),
   getCredential:async()=>"fixture-key",
   fetchImpl:async()=>new Response(new ReadableStream({start(c){c.enqueue(chunk);},pull(){entered();return new Promise(()=>{});},cancel(){cancelled=true;}}))});
 const pending=send(window(),{signal:controller.signal});
 await started;await new Promise(r=>setImmediate(r));controller.abort();
 await assert.rejects(()=>pending,e=>e.code==="cancelled");
 assert.equal(cancelled,true);assert.ok(chunk.every(v=>v===0));
});
test("failed provider and relay HTTP responses cancel unread bodies",async()=>{
 let providerCancelled=false,preflightCancelled=false;
 const send=createGroqTransport({authorize:async b=>({...permit,binding:b,expiresAt:Date.now()+60000}),
   getCredential:async()=>"fixture-key",
   fetchImpl:async()=>new Response(new ReadableStream({cancel(){providerCancelled=true;}}),{status:503})});
 await assert.rejects(()=>send(window()),e=>e.code==="provider-unavailable");assert.equal(providerCancelled,true);
 const client=createRelayClient({endpoint,getSessionToken:()=>token,fetchImpl:async()=>new Response(
   new ReadableStream({cancel(){preflightCancelled=true;}}),{status:403})});
 await assert.rejects(()=>client(window()),e=>e.code==="capture-permission");assert.equal(preflightCancelled,true);
});

// Exercise the same signed authority and dialogue path in mock CI and the
// exact-SHA opt-in real provider test. All identities and permissions here are
// synthetic fixtures; none attests a real platform, account or clinical call.
async function signedAcceptanceFixture(fetchProvider,getCredential){
 const start={callId:"synthetic-acceptance",tabId:9,documentId:"synthetic-doc",callStartedAt:"2026-12-06T20:00:00Z",
   sources:[{id:"mic",kind:"microphone",trackId:"synthetic-M"},{id:"remote-1",kind:"remote",trackId:"synthetic-A"},{id:"remote-2",kind:"remote",trackId:"synthetic-B"}]};
 const expected=[{source:"remote-1",startMs:0,endMs:6500,role:ROLE.client},
   {source:"remote-2",startMs:6500,endMs:13000,role:ROLE.lep}];
 let active=true,providerCalls=0;
 const providerStatuses=[];
 const expiresAt=Date.now()+120000,submitted=new Set();
 const exactWindow=w=>expected.some(e=>w?.source===e.source&&w.sequence===1&&w.startMs===e.startMs&&w.endMs===e.endMs);
 const authority=createOpiGrantAuthority({signingKey:randomBytes(32),readAuthority:async({phase,binding:b,window:w})=>{
   if(!active||!sameStart(b,start)||phase==="window"&&!exactWindow(w))return null;
   return {...permit,binding:start,expiresAt,sources:start.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:true,
     role:[ROLE.interpreter,ROLE.client,ROLE.lep][i]}))};
 }});
 const handler=createOpiRelayHandler({allowedOrigin:origin,...authority,getCredential,fetchImpl:async(url,init)=>{
   assert.equal(url,"https://api.groq.com/openai/v1/audio/transcriptions");
   assert.ok(providerCalls<2,"two-window synthetic allowance exhausted");
   providerCalls++;
   try{const response=await fetchProvider(url,init,providerCalls);providerStatuses.push(Number.isInteger(response.status)?response.status:0);return response;}
   catch(error){providerStatuses.push(0);throw error;}
 }});
 const send=async(url,init)=>{
   assert.equal(url,endpoint);
   const headers=new Headers(init.headers);headers.set("origin",origin);
   return handler(new Request(url,{...init,headers}));
 };
 const grant=await authority.issueGrant(start,{ttlMs:120000});
 const lease=await createRelayPreflight({endpoint,getSessionToken:()=>grant.token,fetchImpl:send})(start);
 assert.equal(lease.sessionId,grant.sessionId);assert.equal(providerCalls,0);
 const b={...lease.binding,sessionId:lease.sessionId,explicitStart:true};
 const client=createRelayClient({endpoint,getSessionToken:()=>grant.token,fetchImpl:send});
 const session=createOpiSession({binding:b,sources:lease.sources.map(s=>({...s,verified:s.roleVerified})),
   getPolicy:()=>({...b,callActive:active,...permit,microphoneAllowed:false}),
   send:async(w,options)=>{
     // At most one transmission attempt per approved synthetic source. The
     // production engine can retry, but this limited acceptance never spends
     // the second window's allowance on a repeat of the first.
     if(!active||!exactWindow(w)||submitted.has(w.source))throw Object.assign(Error("synthetic-window-denied"),{code:"provider-rejected"});
     submitted.add(w.source);return client(w,options);
   }});
 return {session,expected,packet:i=>window(expected[i].source,{...b,sequence:1,startMs:expected[i].startMs,endMs:expected[i].endMs}),
   providerCalls:()=>providerCalls,providerStatuses:()=>[...providerStatuses],close:()=>{active=false;session.clear();}};
}
test("signed synthetic provider acceptance preserves distinct verified remote roles and exact allowance",async()=>{
 const f=await signedAcceptanceFixture(async(_url,init,n)=>{
   assert.equal(init.body.get("file").size,PROVIDER_BYTES);
   const text=n===1?"No, 5 mg.":"No, cinco miligramos.";
   return new Response(JSON.stringify({text,language:n===1?"en":"es",segments:[{start:.35,end:.75,text}]}));
 },async()=>"fixture-key");
 try{
   for(let i=0;i<2;i++){const w=f.packet(i);try{assert.equal((await f.session.enqueue(w)).ok,true);}finally{new Uint8Array(w.wav).fill(0);}}
   assert.equal(f.providerCalls(),2);assert.deepEqual(f.providerStatuses(),[200,200]);
   const rows=f.session.snapshot().rows;
   assert.deepEqual(rows.map(r=>r.role),[ROLE.client,ROLE.lep]);assert.deepEqual(rows.map(r=>r.language),["en","es"]);
   assert.deepEqual(rows.map(r=>r.text),["No, 5 mg.","No, cinco miligramos."]);
   const extra=f.packet(0);try{assert.equal((await f.session.enqueue({...extra,sequence:2,startMs:6000,endMs:12500})).ok,false);}finally{new Uint8Array(extra.wav).fill(0);}
   assert.equal(f.providerCalls(),2);
 }finally{f.close();}
 assert.equal(f.session.snapshot().rows.length,0);
});
test("signed synthetic acceptance does not consume another window on a provider failure",async()=>{
 const f=await signedAcceptanceFixture(async()=>new Response(null,{status:503}),async()=>"fixture-key");
 const w=f.packet(0);
 try{assert.equal((await f.session.enqueue(w)).ok,false);assert.equal(f.providerCalls(),1);assert.deepEqual(f.providerStatuses(),[503]);}
 finally{new Uint8Array(w.wav).fill(0);f.close();}
});

// The critical meaning check is insensitive only to equivalent whitespace.
// Keep the same negation, quantity, unit and ordering criteria; do not log text.
const syntheticFixtures=[
  {voice:"en-us",phrase:"No. Five milligrams.",language:/^(en|eng|english)$/i,quantity:/\b(?:5|five)\b/i,unit:/\b(?:mg|milligrams?)\b/i,dose:/\b(?:5|five)\s*(?:mg|milligrams?)\b/i,meaning:/\bno\b.*\b(?:5|five)\s*(?:mg|milligrams?)\b/i},
  {voice:"es",phrase:"No. Cinco miligramos.",language:/^(es|spa|spanish)$/i,quantity:/\b(?:5|cinco)\b/i,unit:/\b(?:mg|miligramos?)\b/i,dose:/\b(?:5|cinco)\s*(?:mg|miligramos?)\b/i,meaning:/\bno\b.*\b(?:5|cinco)\s*(?:mg|miligramos?)\b/i}
];
function criticalDiagnostic(fixture,text){
  const normalized=text.trim().replace(/\s+/g," ");
  const rawMeaning=fixture.meaning.test(text),meaning=fixture.meaning.test(normalized);
  // Exact fixture semantics: numeric spelling/unit abbreviation and punctuation
  // may differ, but extra words, quantities or repeated negation are not accepted.
  const literal=fixture.voice==="en-us"?/^no[.,!?;:\s]+(?:5|five)\s*(?:mg|milligrams?)[.!?]?$/i:/^no[.,!?;:\s]+(?:5|cinco)\s*(?:mg|miligramos?)[.!?]?$/i;
  return {negation:/\bno\b/i.test(normalized),quantity:fixture.quantity.test(normalized),unit:fixture.unit.test(normalized),
    dosePhrase:fixture.dose.test(normalized),orderedMeaning:meaning,literalEquivalent:literal.test(normalized),whitespaceOnlyMismatch:!rawMeaning&&meaning};
}
test("synthetic content diagnostics preserve meaning across whitespace and separate critical failures",()=>{
  for(const [fixture,words,wrong] of [[syntheticFixtures[0],"Five milligrams","Fifty milligrams"],[syntheticFixtures[1],"Cinco miligramos","Cincuenta miligramos"]]){
    const accepted={negation:true,quantity:true,unit:true,dosePhrase:true,orderedMeaning:true,literalEquivalent:true,whitespaceOnlyMismatch:false};
    assert.deepEqual(criticalDiagnostic(fixture,"No. "+words+"."),accepted);
    assert.deepEqual(criticalDiagnostic(fixture,"No.\n"+words+"."),{...accepted,whitespaceOnlyMismatch:true});
    assert.equal(criticalDiagnostic(fixture,"No. "+wrong+".").quantity,false);
    assert.equal(criticalDiagnostic(fixture,"No. "+wrong+".").orderedMeaning,false);
    assert.equal(criticalDiagnostic(fixture,words+".").negation,false);
    assert.equal(criticalDiagnostic(fixture,words+".").orderedMeaning,false);
    assert.equal(criticalDiagnostic(fixture,"No. "+words.split(" ")[0]+".").unit,false);
    assert.equal(criticalDiagnostic(fixture,words+". No.").orderedMeaning,false);
    for(const extra of ["No. "+words+". "+wrong+".","No. No. "+words+".","No. "+words+" now.","No. "+words+". No."]){
      assert.equal(criticalDiagnostic(fixture,extra).literalEquivalent,false);
    }
    assert.equal(criticalDiagnostic(fixture,"No, 5 mg.").literalEquivalent,true);
  }
});

// Report input bounds without recording the audio or recognized text.
function syntheticPcmBounds(pcm){
  let first=null,last=null;
  for(let i=0;i<pcm.length;i+=2)if(pcm[i]!==0||pcm[i+1]!==0){if(first===null)first=i/2;last=i/2;}
  return {firstNonzeroFrame:first,lastNonzeroFrame:last};
}
 // This branch is never registered by the ordinary synthetic suite. It is
 // activated only in the existing provider job after exact-SHA approval.
 // No call recording, microphone, user speech, persistent file, or extra service.
 if(process.env.TRA_GROQ_APPROVED_SHA!==undefined||process.env.TRA_GROQ_HEAD_SHA!==undefined){
   test("real Groq synthetic functional through the existing HTTP boundary",{timeout:85000},async()=>{
     const head=process.env.TRA_GROQ_HEAD_SHA,approval=process.env.TRA_GROQ_APPROVED_SHA;
     assert.ok(/^[a-f0-9]{40}$/.test(head||"")&&approval===head,"exact SHA approval required");
     const key=process.env.MSI_GROQ_API_KEY;
     assert.ok(typeof key==="string"&&key.trim().length>0,"dedicated MSI key required");
     const {execFileSync}=await import("node:child_process");
     const f=await signedAcceptanceFixture((url,init)=>globalThis.fetch(url,init),async()=>key);
     const failures=[];
     const fixtures=syntheticFixtures.map((f,i)=>({...f,label:i===0?"EN":"ES"}));
     const synthesize=fixture=>{
       let speech,pcm;
       try{
         speech=execFileSync("espeak-ng",["-v",fixture.voice,"-s","140","--stdout",fixture.phrase],{maxBuffer:1024*1024,timeout:10000,stdio:["ignore","pipe","ignore"]});
         pcm=execFileSync("ffmpeg",["-hide_banner","-loglevel","error","-i","pipe:0","-ac","1","-ar","16000","-f","s16le","-t","6.5","-af","apad","pipe:1"],{input:speech,maxBuffer:512*1024,timeout:10000,stdio:["pipe","pipe","ignore"]});
         assert.equal(pcm.byteLength,WAV_BYTES-44,"fixed PCM length");
         assert.ok(pcm.some(b=>b!==0),"synthetic speech required");
         return pcm;
       }catch(e){pcm?.fill(0);throw e;}finally{speech?.fill(0);}
     };
     try{
       for(let i=0;i<fixtures.length;i++){
         const fixture=fixtures[i],w=f.packet(i);
         let pcm;
         try{
           pcm=synthesize(fixture);
           new Uint8Array(w.wav,44).set(pcm);
           const start=performance.now(),result=await f.session.enqueue(w);
           const elapsed=Math.round(performance.now()-start);
           const rows=f.session.snapshot().rows.filter(r=>r.source===w.source);
           const text=rows.map(r=>r.text).join(" ");
           // Diagnostic metadata only. Never log the transcript, response body, key, token or raw exception.
           const critical=criticalDiagnostic(fixture,text);
           const accepted=result.ok===true&&rows.length>0&&critical.orderedMeaning&&critical.literalEquivalent;
           const languageAccepted=rows.length>0&&rows.every(r=>fixture.language.test(r.language));
           const roleAccepted=rows.length>0&&rows.every(r=>r.role===f.expected[i].role);
           const engineCodes=["timeout","cancelled","provider-response","provider-rate-limit","provider-unavailable","provider-rejected","capture-permission","identity-lost","invalid-window","speaker-attribution","backlog","sequence-gap","transport-error"];
           console.log("TRA_GROQ_SYNTHETIC_DIAGNOSTIC="+JSON.stringify({window:fixture.label,mode:"acceptance",providerLeadMs:PROVIDER_LEAD_MS,inputPcmBounds:syntheticPcmBounds(pcm),providerAttempts:f.providerCalls(),providerHttpStatuses:f.providerStatuses(),engineCode:result.ok===true?"ok":engineCodes.includes(result.code)?result.code:"unknown",rows:rows.length,criticalContent:accepted,criticalChecks:critical,language:languageAccepted,role:roleAccepted,elapsedMs:elapsed}));
           // Do not spend another window if the transport/authority failed.
           // A successful provider/engine response with a fidelity mismatch may
           // still be followed by the one independently approved other-language
           // fixture, so an EN lexical failure cannot hide ES evidence.
           assert.ok(result.ok===true&&f.providerCalls()===i+1,"synthetic transport failed; remaining window not submitted");
           if(!accepted||!languageAccepted||!roleAccepted)failures.push(fixture.label);
           else console.log("TRA_GROQ_SYNTHETIC_"+fixture.label+"=PASS; signed_dialogue_ms="+elapsed);
         }finally{
           pcm?.fill(0);new Uint8Array(w.wav).fill(0);
         }
       }
       assert.equal(f.providerCalls(),2);
       assert.equal(failures.length,0,"synthetic acceptance failed: "+failures.join(","));
       console.log("TRA_GROQ_SYNTHETIC_ACCEPTANCE=PASS; CALL_AUDIO_SENT=0");
     }finally{f.close();}
   });
 }
