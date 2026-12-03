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
    if(u.pathname.endsWith("/generateIds"))return reply(200,{ids:["fixture-file-"+(++ids)]});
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
    const ctx=vm.createContext({chrome,fetch,crypto:{subtle:webcrypto.subtle,randomUUID},TextEncoder,URL,AbortController,setTimeout,clearTimeout,console,...(options.worker?{}:{document:{}})});ctx.self=ctx;store.fixtureMetadata=store.fixtureMetadata||{};ctx.KhoraTelemetryDB={getMetadata:async k=>clone(store.fixtureMetadata[k]||null),putMetadata:async(k,v)=>{store.fixtureMetadata[k]=clone(v);}};vm.runInContext(fs.readFileSync(path.join(root,"extension/observation-sync.js"),"utf8"),ctx);vm.runInContext(options.source|| (options.old?old:src),ctx);
    return {api:ctx.SignalObservabilityRelay,store,alarms,alarmListeners,changeListeners,authCalls:()=>authCalls};
  }
  return {files,device,uploads:()=>uploads,interactive:()=>interactive,offline:x=>offline=x,ambiguous:()=>ambiguous=true};
}


const D=drive(),store={siDriveCorrelationSaltV1:"fixture-archive-salt",signalObservationSyncState:{streamId:"stream-"+randomUUID()}},A=D.device(store);await A.api.connectDeveloper();
const incidentId=randomUUID(),at="2026-12-03T18:00:00Z",streamId=store.signalObservationSyncState.streamId,key="si-incident-archive-v1:"+incidentId;
const rows=Array.from({length:401},(_,i)=>({sequence:i+1,id:"event-"+(i+1),timestamp:at,component:"content",action:"AUTO_ANSWER_READINESS",level:"info",payload:{ready:true,patientName:"SECRET_CLINICAL_CONTENT",authorizationLatencyMs:19}}));
rows[99]={...rows[99],action:"MISSED_CALL_OFFICIAL_OBSERVED",payload:{incidentId,official:true,platformStamp:"2026-12-03 12:00",screen:"PROFILE",observedAt:at}};
const input={incidentId,streamId,observedAt:at,notice:rows[99].payload,officialSequence:100,officialSequencePresent:true,windows:[{basis:"OBSERVED_AT",startAt:"2026-12-03T17:58:00Z",endAt:"2026-12-03T18:00:45Z",dbReadOk:true,overflow:false,complete:true,beforeSequence:1,afterSequence:401,firstSequence:2,lastSequence:400,eventCount:399,gapCount:0}],events:rows};
D.offline(true);await assert.rejects(A.api.uploadIncident(input),/mock-offline/);const frozen=clone(store.fixtureMetadata[key]);assert.equal(frozen.parts.length,3);assert.equal(frozen.contextRecordCount,401);assert.equal(frozen.status,"COMPLETE_RECORDED_CONTEXT");for(const p of frozen.parts)assert.equal(sha(p.body),p.sha256);pass("offline immutable projection staged in persistent database");
D.offline(false);D.ambiguous();await assert.rejects(A.api.uploadIncident(input),/mock-accepted-before-timeout/);const first=[...D.files.values()].find(x=>x.appProperties?.siKind==="incident-part-v1");assert.ok(first);assert.equal(first.sha256Checksum,frozen.parts[0].sha256);pass("ambiguous first upload stored remotely without false manifest");
const B=D.device(store,{version:"0.10.99"});const restart={...input,events:[]};
const partial=await B.api.uploadIncident(restart);assert.equal(partial.pending,true);assert.equal(D.uploads(),2);assert.equal([...D.files.values()].filter(x=>x.appProperties?.siKind==="incident-manifest-v1").length,0);
const final=await B.api.uploadIncident(restart);assert.equal(final.verified,true);assert.equal(final.archiveStatus,"COMPLETE_RECORDED_CONTEXT");assert.equal(D.uploads(),4);const dossier=JSON.parse(D.files.get(final.fileId).body);assert.equal(final.sha256,sha(D.files.get(final.fileId).body));assert.equal(dossier.parts.length,3);assert.equal(dossier.officialSequence,100);assert.equal(dossier.contextRecordCount,401);
const sequences=[];for(const p of dossier.parts){const f=D.files.get(p.fileId);assert.equal(f.sha256Checksum,p.sha256);assert.equal(f.shared,false);const x=JSON.parse(f.body);for(const e of x.events){assert.equal(e.representation,undefined);sequences.push(e.sequence);}assert.ok(!f.body.includes("SECRET_CLINICAL_CONTENT"));assert.ok(!f.body.includes(incidentId));}
assert.deepEqual(sequences,rows.map(e=>e.sequence));assert.ok(store.fixtureMetadata[key].parts.every(p=>!p.body));assert.equal((await B.api.uploadIncident(input)).fileId,final.fileId);assert.equal(D.uploads(),4);pass("restart, exact retries, unaggregated 401 rows, private parts and manifest hashes");
const brokenId=randomUUID(),broken={...input,incidentId:brokenId,officialSequencePresent:false,windows:[{...input.windows[0],complete:false,gapCount:1}]};D.offline(true);await assert.rejects(B.api.uploadIncident(broken),/mock-offline/);D.offline(false);let brokenKey="si-incident-archive-v1:"+brokenId;store.fixtureMetadata[brokenKey].parts[0].body+=" ";await assert.rejects(B.api.uploadIncident(broken),/incident-part-integrity-mismatch/);assert.ok(!store.fixtureMetadata[brokenKey].manifest);pass("tampered local part blocks final manifest");
const incompleteId=randomUUID(),incomplete={...input,incidentId:incompleteId,officialSequencePresent:false,events:rows.slice(0,1),windows:[{...input.windows[0],complete:false,gapCount:1}]};const rr=await B.api.uploadIncident(incomplete);assert.equal(rr.archiveStatus,"INCOMPLETE_CONTEXT");pass("verified upload never upgrades incomplete evidence to complete");
console.log("TOTAL_PASS="+passes);
