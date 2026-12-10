// Proposed cloud-only suite; no real provider, devices, or external network.
// Apply the complete C09-R02 bundle to exact C08 first.
import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {createOpiRelayService} from "./relay-service.mjs";
import "../../extension/tra-opi/protocol.js";
const P=globalThis.SignalOpiProtocol;
const endpoint="https://fixture.invalid/opi",origin="chrome-extension://ldpbjhobnfgmhdoehehdmnbhhjckebmj";
const binding=P.startMetadata({callId:"fixture-call",tabId:4,documentId:"fixture-document",callStartedAt:"2026-12-10T00:00:00Z",
 sources:[{id:"mic",kind:"microphone",trackId:"M"},{id:"remote-1",kind:"remote",trackId:"A"}]});
function fixture({claimFailure=false,readFailure=false,revokeOnRead=false}={}){
 const rows=new Map();let allowed=true,credential=true,provider=0,claims=0,badRead=readFailure;
 // Test double ONLY: synchronous check-and-set represents the external
 // atomic transaction. Sharing it across service objects is not a
 // durability/replica certification.
 const store={async claimStart(r){claims++;if(claimFailure)throw Error("store unavailable");if(rows.has(r.id))return false;rows.set(r.id,{...r});return true},
 async readStarted(id){const r=rows.get(id);if(revokeOnRead&&r)allowed=false;return !r?null:badRead?{...r,expiresAt:r.expiresAt+1}:{...r}}};
 const signingKey=randomBytes(32);
 const common={endpoint,allowedOrigin:origin,signingKey,admissionStore:store,readAuthority:async({binding:b})=>{
   if(!allowed||!P.sameStart(b,binding))return null;
   return {binding,expiresAt:Date.now()+120000,captureAuthorized:true,providerAuthorized:true,processingAuthorized:true,zeroDataRetention:true,quotaConfirmed:true,
    sources:binding.sources.map((s,i)=>({...s,sourceVerified:true,roleVerified:i===0,role:i===0?P.ROLE.interpreter:null}))}
 },getCredential:async()=>credential?"synthetic-key":null,fetchImpl:async()=>{provider++;throw Error("provider forbidden")}};
 const create=()=>createOpiRelayService(common),svc=create();
 const issue=()=>svc.issueGrant(binding,{ttlMs:60000});
 const request=(s,t,schema,b,proof)=>s.handle(new Request(endpoint,{method:"POST",headers:{origin,authorization:"Bearer "+t,"content-type":"application/json",...(proof===undefined?{}:{"x-msi-opi-admission":proof})},body:JSON.stringify({schema,binding:b})}));
 const start=(s,g,b=binding)=>request(s,g.token,"msi-opi-preflight/v1",b);
 const window=(s,g,proof,id=g.sessionId)=>request(s,g.token,"msi-opi-window-preflight/v1",{sessionId:id,callId:binding.callId,tabId:binding.tabId,source:"remote-1",sequence:1,startMs:0,endMs:6500},proof);
 return {svc,create,issue,start,window,rows,common,revoke:()=>allowed=false,withdraw:()=>credential=false,restore:()=>credential=true,readOk:()=>badRead=false,counts:()=>({claims,provider})}
}
test("production service has no default admission store",()=>{const f=fixture();assert.throws(()=>createOpiRelayService({...f.common,admissionStore:undefined}))});
test("start once, second request on fresh service denied; original remains admitted",async()=>{
 const f=fixture(),g=await f.issue();const response=await f.start(f.svc,g);assert.equal(response.status,200);const {admissionProof:proof}=await response.json();assert.match(proof,/^[0-9a-f]{64}$/);
 assert.equal((await f.start(f.create(),g)).status,403);
 assert.equal((await f.window(f.create(),g,proof)).status,200);assert.equal((await f.window(f.create(),g)).status,403);
 assert.equal(f.rows.size,1);assert.equal(f.counts().provider,0);
 const row=[...f.rows.values()][0];assert.deepEqual(Object.keys(row).sort(),["expiresAt","id","proofDigest","retainUntil"]);
 assert.match(row.id,/^[0-9a-f]{64}$/);assert.ok(row.retainUntil>=row.expiresAt);assert.notEqual(row.proofDigest,proof);assert.ok(!JSON.stringify(row).includes(proof));
 assert.doesNotMatch(JSON.stringify(row),/fixture-call|fixture-document|synthetic-key/);
});
test("concurrent starts across two service instances: exactly one positive lease",async()=>{
 const f=fixture(),g=await f.issue();const answers=await Promise.all([f.start(f.svc,g),f.start(f.create(),g)]);
 assert.deepEqual(answers.map(r=>r.status).sort(),[200,403]);assert.equal(f.rows.size,1);assert.equal(f.counts().provider,0);
});
test("a signed grant that has never started cannot obtain a window permit",async()=>{
 const f=fixture(),g=await f.issue();assert.equal((await f.window(f.svc,g)).status,403);assert.equal(f.rows.size,0);assert.equal(f.counts().provider,0)
});
test("independent revocation after claim prevents new windows",async()=>{
 const f=fixture(),g=await f.issue();const response=await f.start(f.svc,g);assert.equal(response.status,200);const {admissionProof:proof}=await response.json();f.revoke();assert.equal((await f.window(f.svc,g,proof)).status,403);assert.equal(f.counts().provider,0)
});
test("credential withdrawn before start does not commit a claim",async()=>{
 const f=fixture(),g=await f.issue();f.withdraw();assert.equal((await f.start(f.svc,g)).status,503);assert.equal(f.counts().claims,0);f.restore();assert.equal((await f.start(f.svc,g)).status,200)
});
test("store failure denies lease, no in-memory fallback",async()=>{
 const f=fixture({claimFailure:true}),g=await f.issue();assert.equal((await f.start(f.svc,g)).status,403);assert.equal((await f.window(f.svc,g)).status,403);assert.equal(f.counts().provider,0)
});
test("claim with mismatched readback is denied and remains consumed",async()=>{
 const f=fixture({readFailure:true}),g=await f.issue();const rejected=await f.start(f.svc,g);assert.equal(rejected.status,403);assert.equal(Object.hasOwn(await rejected.json(),"admissionProof"),false);assert.equal(f.rows.size,1);f.readOk();assert.equal((await f.start(f.create(),g)).status,403);assert.equal((await f.window(f.create(),g)).status,403)
});
test("another signed session does not inherit previous admission",async()=>{
 const f=fixture(),a=await f.issue(),b=await f.issue();const response=await f.start(f.svc,a);assert.equal(response.status,200);const {admissionProof:proof}=await response.json();assert.equal((await f.window(f.svc,b,proof)).status,403);assert.equal((await f.window(f.svc,b,proof,a.sessionId)).status,403);assert.equal(f.counts().provider,0)
});

test("wrong proof cannot use a valid signed grant or committed admission",async()=>{
 const f=fixture(),g=await f.issue(),response=await f.start(f.svc,g);assert.equal(response.status,200);
 const {admissionProof:proof}=await response.json();const wrong=(proof[0]==="0"?"1":"0")+proof.slice(1);
 assert.equal((await f.window(f.create(),g,wrong)).status,403);assert.equal((await f.window(f.create(),g,proof)).status,200)
});
test("policy revocation during durable readback withholds the admission proof",async()=>{
 const f=fixture({revokeOnRead:true}),g=await f.issue(),r=await f.start(f.svc,g);
 assert.equal(r.status,403);assert.equal(Object.hasOwn(await r.json(),"admissionProof"),false);assert.equal(f.rows.size,1);assert.equal((await f.window(f.svc,g)).status,403)
});
