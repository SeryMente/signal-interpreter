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
    const chrome={storage:{local,onChanged:{addListener:f=>changeListeners.push(f)}},identity:{getAuthToken:async({interactive:i})=>{authCalls++;if(i)interactive++;if(options.noGrant&&!i)throw Error("needs grant");return {token:"test",grantedScopes:["https://www.googleapis.com/auth/drive.file"]};},removeCachedAuthToken:async()=>{}},runtime:{getManifest:()=>manifest,id:"test",getURL:x=>"chrome-extension://test/"+x,onMessage:{addListener(){}},onStartup:{addListener:f=>startListeners.push(f)},onInstalled:{addListener(){}}},alarms:{create:(n,v)=>alarms.set(n,v),get:async n=>alarms.get(n),onAlarm:{addListener:f=>alarmListeners.push(f)},clear(){}}};
    const ctx=vm.createContext({chrome,fetch,crypto:{subtle:webcrypto.subtle,randomUUID},TextEncoder,URL,AbortController,setTimeout,clearTimeout,console,...(options.worker?{}:{document:{}})});ctx.self=ctx;vm.runInContext(options.old?old:src,ctx);
    return {api:ctx.SignalObservabilityRelay,store,alarms,alarmListeners,changeListeners,authCalls:()=>authCalls};
  }
  return {files,device,uploads:()=>uploads,interactive:()=>interactive,offline:x=>offline=x,ambiguous:()=>ambiguous=true};
}
const D=drive();
const aStore={effectifConfig:{volume:.35,overlayEnabled:false,opiRatePerMinute:.21,currency:"USD",autoAnswerEnabled:true,groqApiKey:"SENSITIVE"}};
const A=D.device(aStore,{old:true});await A.api.connectDeveloper();await A.api.syncSettings();
const existingUploads=D.uploads();
const bStore={effectifConfig:{volume:1,overlayEnabled:true,opiRatePerMinute:0.1,currency:"MXN",autoAnswerEnabled:false,groqApiKey:"LOCAL"}};
const B=D.device(bStore);
let res=await B.api.syncSettings();assert.equal(res.verified,true);assert.equal(bStore.effectifConfig.volume,.35);assert.equal(bStore.effectifConfig.overlayEnabled,false);assert.equal(bStore.effectifConfig.currency,"USD");assert.equal(bStore.effectifConfig.autoAnswerEnabled,false);assert.equal(bStore.effectifConfig.groqApiKey,"LOCAL");assert.equal(D.uploads(),existingUploads);assert.equal(D.interactive(),1);assert.equal((await B.api.getStatus()).connected,true);pass("new device silently enrolls and restores legacy cloud without overwriting");
const A2=D.device(aStore);await A2.api.syncSettings();assert.equal(D.uploads(),existingUploads);pass("legacy local upgrade preserves last settings and does not duplicate");
aStore.effectifConfig.volume=.52;bStore.effectifConfig.overlayEnabled=true;
await A2.api.syncSettings();await B.api.syncSettings();await A2.api.syncSettings();
assert.equal(aStore.effectifConfig.overlayEnabled,true);assert.equal(bStore.effectifConfig.volume,.52);assert.equal(aStore.effectifConfig.autoAnswerEnabled,true);pass("two devices merge disjoint field edits with paginated cloud journal");
aStore.effectifConfig.volume=.64;D.ambiguous();const before=D.uploads();
await assert.rejects(A2.api.syncSettings(),/mock-accepted-before-timeout/);assert.equal(D.uploads(),before+1);assert.ok(aStore.siDriveSettingsPendingV2);
const A3=D.device(aStore);await A3.api.syncSettings();assert.equal(D.uploads(),before+1);assert.equal(aStore.siDriveSettingsPendingV2,undefined);await B.api.syncSettings();assert.equal(bStore.effectifConfig.volume,.64);pass("worker restart after accepted timeout, no duplicate, remote restored");
D.offline(true);aStore.effectifConfig.opiRatePerMinute=.29;await assert.rejects(A3.api.syncSettings(),/mock-offline/);assert.equal(aStore.effectifConfig.opiRatePerMinute,.29);D.offline(false);await A3.api.syncSettings();await B.api.syncSettings();assert.equal(bStore.effectifConfig.opiRatePerMinute,.29);pass("offline local preference changes automatically recover");
const beforeCall=D.uploads();bStore.effectifState={callStartedAt:"2026-12-03T18:00:00Z"};bStore.effectifConfig.volume=.71;assert.equal((await B.api.syncSettings()).deferred,"active-call");assert.equal(D.uploads(),beforeCall);delete bStore.effectifState;await B.api.syncSettings();pass("settings deferral during call and recovery after call");
await B.api.disconnect();const other=D.device(bStore);await assert.rejects(other.api.syncSettings(),/developer-not-connected/);assert.equal((await other.api.getStatus()).connected,false);pass("explicit disconnect not silently reversed");
const noGrant=D.device({effectifConfig:{volume:1}},{noGrant:true});await assert.rejects(noGrant.api.syncSettings(),/google-authorization-required/);assert.equal((await noGrant.api.getStatus()).connected,false);pass("no authorization popup launched from background");
const worker=D.device({effectifConfig:{volume:1}},{worker:true});
for(let i=0;i<100&&!worker.store.siDriveAutoSyncHealthV2?.lastSettingsAt;i++)await new Promise(r=>setTimeout(r,10));
assert.ok(worker.store.siDriveAutoSyncHealthV2?.lastSettingsAt);assert.equal(worker.alarms.get("si-drive-autosync-v2").periodInMinutes,1);assert.equal(worker.store.effectifConfig.volume,.71);
const oldTime=worker.store.siDriveAutoSyncHealthV2.lastSettingsAt;await new Promise(r=>setTimeout(r,5));
worker.store.effectifConfig.volume=.8;for(const f of worker.alarmListeners)f({name:"si-drive-autosync-v2"});for(let i=0;i<100&&worker.store.siDriveAutoSyncHealthV2?.lastSettingsAt===oldTime;i++)await new Promise(r=>setTimeout(r,10));
assert.notEqual(worker.store.siDriveAutoSyncHealthV2.lastSettingsAt,oldTime);await A3.api.syncSettings();assert.equal(aStore.effectifConfig.volume,.8);pass("service worker startup and minute alarm run without UI");
for(const f of D.files.values())if(f.body){assert.ok(!f.body.includes("SENSITIVE"));assert.ok(!f.body.includes("groqApiKey"));assert.ok(!f.body.includes("autoAnswerEnabled"));}
pass("credentials and activation of Auto-Answer are not remotely restored");
const inv=JSON.parse(fs.readFileSync(path.join(root,"payload-sha256.json"),"utf8"));for(const f of inv.files)assert.equal(sha(fs.readFileSync(path.join(root,f.path))).toUpperCase(),f.sha256);
pass("complete candidate inventory");
console.log("TOTAL_PASS="+passes);
