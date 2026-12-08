import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {createOpiGrantAuthority} from "./grant-authority.mjs";
import {createOpiRelayHandler} from "./relay-handler.mjs";
import {createRelayClient,createRelayPreflight,WAV_BYTES,MAX_GRANT_LIFETIME_MS} from "../../extension/tra-opi/relay-client.mjs";
const origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj",endpoint="https://relay.invalid/opi";
const binding={callId:"call-A",tabId:17,documentId:"doc-A",callStartedAt:"2026-12-06T20:00:00Z",
 sources:[{id:"mic",kind:"microphone",trackId:"M"},{id:"remote-1",kind:"remote",trackId:"A"},{id:"remote-2",kind:"remote",trackId:"B"}]};
function fixture(){
 let enabled=true,clock=Date.now(),keyAvailable=true,changed=false,reads=0,provider=0;
 const authority=createOpiGrantAuthority({signingKey:randomBytes(32),now:()=>clock,
  readAuthority:async({binding:b})=>{reads++;if(!enabled||b.documentId!==binding.documentId||JSON.stringify(b)!==JSON.stringify(binding))return null;
    return {binding,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,
      expiresAt:clock+120000,sources:binding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:true,role:["INTÉRPRETE",changed?"LEP":"CLIENTE",changed?"CLIENTE":"LEP"][i]}))};}});
 const handler=createOpiRelayHandler({allowedOrigin:origin,...authority,getCredential:async()=>keyAvailable?"fixture-key":null,
  fetchImpl:async()=>{provider++;return new Response(JSON.stringify({text:"No.",language:"en",segments:[{start:0,end:.4,text:"No."}]}));}});
 const send=async(url,init)=>{assert.equal(url,endpoint);const headers=new Headers(init.headers);headers.set("origin",origin);return handler(new Request(url,{...init,headers}));};
 return {authority,handler,send,revoke:()=>{enabled=false;},expire:()=>{clock+=600000;},removeKey:()=>{keyAvailable=false;},
   changeRoles:()=>{changed=true;},counts:()=>({reads,provider})};
}
function wav(){
 const b=new ArrayBuffer(WAV_BYTES),v=new DataView(b),tag=(o,t)=>{for(let i=0;i<t.length;i++)v.setUint8(o+i,t.charCodeAt(i));};
 tag(0,"RIFF");v.setUint32(4,WAV_BYTES-8,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,WAV_BYTES-44,true);return b;
}
test("signed grant, credential preflight and exact source route; no provider audio before activation",async()=>{
 const f=fixture(),g=await f.authority.issueGrant(binding,{ttlMs:60000});
 const pre=createRelayPreflight({endpoint,getSessionToken:()=>g.token,fetchImpl:f.send});
 const lease=await pre(binding);assert.equal(lease.sessionId,g.sessionId);assert.equal(lease.sources[1].role,"CLIENTE");
 assert.equal(f.counts().provider,0);
 const send=createRelayClient({endpoint,getSessionToken:()=>g.token,fetchImpl:f.send});
 const w={...binding,sessionId:g.sessionId,source:"remote-1",sequence:1,startMs:0,endMs:6500,wav:wav()};
 assert.equal((await send(w)).segments[0].text,"No.");assert.equal(f.counts().provider,1);
 await assert.rejects(()=>send({...w,source:"other"}),e=>e.code==="capture-permission");
 f.revoke();await assert.rejects(()=>pre(binding),e=>e.code==="capture-permission");
 await assert.rejects(()=>send(w),e=>e.code==="capture-permission");assert.equal(f.counts().provider,1);
});
test("tampered, expired, wrong-document and reattributed grants fail closed",async()=>{
 for(const mode of ["tamper","expire","document","roles","credential"]){
  const f=fixture(),g=await f.authority.issueGrant(binding,{ttlMs:60000});let token=g.token,request=binding;
  if(mode==="tamper"){const [p,s]=token.split(".");token=p+"."+(s[0]==="A"?"B":"A")+s.slice(1);}
  if(mode==="expire")f.expire();
  if(mode==="document")request={...binding,documentId:"doc-B"};
  if(mode==="roles")f.changeRoles();
  if(mode==="credential")f.removeKey();
  const pre=createRelayPreflight({endpoint,getSessionToken:()=>token,fetchImpl:f.send});
  await assert.rejects(()=>pre(request),e=>["capture-permission","provider-unavailable"].includes(e.code));
  assert.equal(f.counts().provider,0);
 }
});
test("authority cannot issue from request booleans alone or missing proof",async()=>{
 const a=createOpiGrantAuthority({signingKey:randomBytes(32),readAuthority:async()=>({captureAuthorized:true})});
 await assert.rejects(()=>a.issueGrant(binding),/capture-permission/);
 assert.throws(()=>createOpiGrantAuthority({signingKey:new Uint8Array(3),readAuthority:async()=>null}));
});

test("OPI grant lifetime is capped at fifteen minutes; issuer and client fail closed",async()=>{
 const clock=Date.now(),readAuthority=async({binding:b})=>({binding:b,expiresAt:clock+3600000,
  captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,
  sources:binding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:true,role:["INTÉRPRETE","CLIENTE","LEP"][i]}))});
 assert.equal(MAX_GRANT_LIFETIME_MS,900000);
 assert.throws(()=>createOpiGrantAuthority({signingKey:randomBytes(32),readAuthority,maxLifetimeMs:MAX_GRANT_LIFETIME_MS+1}));
 const a=createOpiGrantAuthority({signingKey:randomBytes(32),readAuthority,now:()=>clock});
 await assert.rejects(()=>a.issueGrant(binding,{ttlMs:MAX_GRANT_LIFETIME_MS+1}),/capture-permission/);
 const g=await a.issueGrant(binding);
 assert.equal(g.expiresAt,clock+MAX_GRANT_LIFETIME_MS);
 const lease=await a.authorizeStart({token:g.token,binding});
 assert.equal(lease.expiresAt,g.expiresAt);
 const pre=createRelayPreflight({endpoint,getSessionToken:()=>g.token,fetchImpl:async()=>
   new Response(JSON.stringify({...lease,expiresAt:Date.now()+MAX_GRANT_LIFETIME_MS+60000}))});
 await assert.rejects(()=>pre(binding),e=>e.code==="capture-permission");
});
