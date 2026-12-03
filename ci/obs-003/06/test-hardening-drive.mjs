import assert from "node:assert/strict";import fs from "node:fs";import path from "node:path";import vm from "node:vm";import {createHash,webcrypto,randomUUID} from "node:crypto";import {fileURLToPath} from "node:url";
const task=path.dirname(fileURLToPath(import.meta.url)),root=path.join(task,"candidato");
const src=fs.readFileSync(path.join(root,"extension/observability-relay.js"),"utf8");
const old=fs.readFileSync(path.join(task,"..","01","candidato","extension","observability-relay.js"),"utf8");
const sha=s=>createHash("sha256").update(s).digest("hex"), clone=structuredClone;
const email="developer@example.test", who={sub:"developer-verified-subject",email,email_verified:true};
const manifest=JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));
let passes=0;
function pass(name){console.log("PASS "+name);passes++;}
function drive(){
  const files=new Map();let ids=0,now=Date.parse("2026-12-03T18:00:00Z"),offline=false,ambiguous=false,uploads=0,interactive=0;
  const reply=(status,data)=>({ok:status>=200&&status<300,status,json:async()=>clone(data),text:async()=>typeof data==="string"?data:JSON.stringify(data)});
  const fm=f=>{const {body,...m}=f;return m;};
  function add(m,body){const date=new Date(now+=1000).toISOString(),f={...m,ownedByMe:true,shared:false,trashed:false,createdTime:date,modifiedTime:date};if(body!==undefined){f.body=body;f.sha256Checksum=sha(body);}files.set(m.id,f);return f;}
  async function fetch(url,o={}){
    if(offline)throw Error("mock-offline");
    const u=new URL(url);assert.ok(["www.googleapis.com","openidconnect.googleapis.com"].includes(u.hostname));assert.equal(o.headers.Authorization,"Bearer test");
    if(u.hostname==="openidconnect.googleapis.com")return reply(200,who);
    if(u.pathname.endsWith("/generateIds"))return reply(200,{ids:["id-"+(++ids)]});
    if(u.pathname==="/drive/v3/files"&&(!o.method||o.method==="GET")){
      const q=u.searchParams.get("q")||"", parent=q.match(/'([^']+)' in parents/)?.[1], folder=q.match(/key='siFolder' and value='([^']+)'/)?.[1], kinds=[...q.matchAll(/key='siKind' and value='([^']+)'/g)].map(x=>x[1]);
      let list=[...files.values()].filter(f=>!f.trashed&&(!parent||f.parents?.includes(parent))&&(!folder||f.appProperties?.siFolder===folder)&&(!kinds.length||kinds.includes(f.appProperties?.siKind)));
      const offset=Number(u.searchParams.get("pageToken")||0);const page=list.slice(offset,offset+2);return reply(200,{files:page.map(fm),...(offset+2<list.length?{nextPageToken:String(offset+2)}:{})});
    }
    if(u.pathname==="/drive/v3/files"&&o.method==="POST"){const m=JSON.parse(o.body);if(files.has(m.id))return reply(409,{});return reply(200,fm(add(m)));}
    if(u.pathname==="/upload/drive/v3/files"&&o.method==="POST"){
      const seg=o.body.split("\r\n\r\n"),m=JSON.parse(seg[1].split("\r\n--")[0]),body=seg[2].split("\r\n--")[0];
      if(files.has(m.id))return reply(409,{});uploads++;const f=add(m,body);
      if(ambiguous){ambiguous=false;throw Error("mock-accepted-before-timeout");}
      return reply(200,fm(f));
    }
    if(u.pathname.startsWith("/drive/v3/files/")){const f=files.get(decodeURIComponent(u.pathname.split("/").at(-1)));if(!f)return reply(404,{});return reply(200,u.searchParams.get("alt")==="media"?f.body:fm(f));}
    throw Error("unexpected route "+u.pathname);
  }
  function device(store={},options={}){
    const alarmListeners=[],startListeners=[],changeListeners=[],alarms=new Map();let authCalls=0;
    const local={get:async keys=>Object.fromEntries(keys.filter(k=>Object.hasOwn(store,k)).map(k=>[k,clone(store[k])])),set:async values=>{for(const [k,v] of Object.entries(values))store[k]=clone(v);},remove:async key=>delete store[key]};
    const chrome={storage:{local,onChanged:{addListener:f=>changeListeners.push(f)}},identity:{getAuthToken:async({interactive:i})=>{authCalls++;if(i)interactive++;if(options.noGrant&&!i)throw Error("needs grant");return {token:"test",grantedScopes:["https://www.googleapis.com/auth/drive.file"]};},removeCachedAuthToken:async()=>{}},runtime:{getManifest:()=>({...manifest,version:options.version||manifest.version}),id:"test",getURL:x=>"chrome-extension://test/"+x,onMessage:{addListener(){}},onStartup:{addListener:f=>startListeners.push(f)},onInstalled:{addListener(){}}},alarms:{create:(n,v)=>alarms.set(n,v),get:async n=>alarms.get(n),onAlarm:{addListener:f=>alarmListeners.push(f)},clear(){}}};
    const ctx=vm.createContext({chrome,fetch,crypto:{subtle:webcrypto.subtle,randomUUID},TextEncoder,URL,AbortController,setTimeout,clearTimeout,console,...(options.worker?{}:{document:{}})});ctx.self=ctx;vm.runInContext(options.source|| (options.old?old:src),ctx);
    return {api:ctx.SignalObservabilityRelay,store,alarms,alarmListeners,changeListeners,authCalls:()=>authCalls};
  }
  return {files,device,uploads:()=>uploads,interactive:()=>interactive,offline:x=>offline=x,ambiguous:()=>ambiguous=true};
}

const D=drive(),st={},A=D.device(st);
await A.api.connectDeveloper();
const at="2026-12-03T18:00:00Z";
const event=(sequence)=>({sequence,id:"event-"+sequence,timestamp:at,component:"content",action:"CONNECT_CLICKED",level:"info",payload:{authorizationLatencyMs:17,attemptId:"synthetic-attempt"}});
const batch={schema:"signal-interpreter-observation-batch/v1",taxonomyVersion:"si-observability-taxonomy/v3",projectionRevision:2,previousAckedSequence:5,batchId:"batch-"+randomUUID(),streamId:"stream-"+randomUUID(),createdAt:at,trigger:"alarm",extensionVersion:"0.10.54",events:[event(7),event(9)],summary:{firstSequence:7,lastSequence:9}};
D.ambiguous();await assert.rejects(A.api.uploadBatch(batch),/mock-accepted-before-timeout/);
const frozen=clone(st.siDrivePendingObservationProjectionV2);
assert.ok(frozen.body);assert.equal(sha(frozen.body),frozen.sha256);
const count=D.uploads(),parsed=JSON.parse(frozen.body);
assert.equal(parsed.projectionRevision,2);assert.equal(parsed.summary.missingSequences,2);
assert.deepEqual(parsed.summary.sequenceGaps,[[6,6],[8,8]]);
assert.equal(parsed.events[0].details.authorizationLatencyMs,17);
pass("explicit gaps and typed authorization metrics in frozen projection");
function reverse(v){if(v===null||typeof v!=="object")return v;if(Array.isArray(v))return v.map(reverse);return Object.fromEntries(Object.keys(v).reverse().map(k=>[k,reverse(v[k])]));}
const B=D.device(st,{version:"0.10.99"});
const result=await B.api.uploadBatch(reverse(batch));assert.equal(result.batchId,batch.batchId);assert.equal(result.sha256,frozen.sha256);assert.equal(D.uploads(),count);assert.equal(D.files.get(result.fileId).body,frozen.body);assert.equal(JSON.parse(D.files.get(result.fileId).body).extensionVersion,"0.10.54");
assert.ok(result.remoteCreatedAt);assert.equal(result.remoteTimestampDeltaMs,Date.parse(result.remoteCreatedAt)-Date.parse(at));
pass("accepted timeout, restart, reordered keys and new version preserve exact remote bytes");
const edited=clone(batch);edited.events[0].payload.authorizationLatencyMs=18;
await assert.rejects(B.api.uploadBatch(edited),/pending-projection-integrity-mismatch/);assert.equal(D.uploads(),count);
st.siDrivePendingObservationProjectionV2.body+=" ";await assert.rejects(B.api.uploadBatch(batch),/pending-projection-integrity-mismatch/);st.siDrivePendingObservationProjectionV2=frozen;
pass("tampered pending input and body rejected without new writes");
assert.equal((await B.api.getStatus()).reachable,true);st.signalObservationSyncState={lastError:"mock failure",pendingCount:2};const health=await B.api.getStatus();assert.equal(health.reachable,false);assert.equal(health.observationError,"observation-sync-pending");assert.equal(health.pendingObservationCount,2);pass("failure overrides historical green status");
const next={...batch,batchId:"batch-"+randomUUID(),previousAckedSequence:9,events:[event(10)],summary:{firstSequence:10,lastSequence:10}};const ok=await B.api.uploadBatch(next);assert.equal(D.uploads(),count+1);assert.equal(JSON.parse(D.files.get(ok.fileId).body).summary.missingSequences,0);pass("next verified batch replaces a single bounded frozen projection");
const D2=drive(),legacyStore={},legacySource=fs.readFileSync(path.join(task,"..","03","candidato","extension","observability-relay.js"),"utf8"),legacy=D2.device(legacyStore,{source:legacySource});await legacy.api.connectDeveloper();
const previous={...batch,batchId:"batch-"+randomUUID()};delete previous.projectionRevision;delete previous.previousAckedSequence;
D2.ambiguous();await assert.rejects(legacy.api.uploadBatch(previous),/mock-accepted-before-timeout/);
const oldFile=[...D2.files.values()].find(f=>f.appProperties?.logicalId===previous.batchId);assert.ok(oldFile);
const updated=D2.device(legacyStore);const done=await updated.api.uploadBatch(previous);assert.equal(done.sha256,sha(oldFile.body));assert.equal(D2.uploads(),1);assert.equal(JSON.parse(oldFile.body).projectionRevision,undefined);pass("pre-upgrade in-flight v3 lot remains byte-identical");
console.log("TOTAL_PASS="+passes);
