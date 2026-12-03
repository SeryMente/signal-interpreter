(function(global){
"use strict";
// OBS-003 developer-only pilot. Configure locally before enrollment.
// No GitHub/Vercel fallback; no embedded secrets, no token persistence.
const DEVELOPER_EMAIL = "developer@example.test";
const DRIVE_SCOPE="https://www.googleapis.com/auth/drive.file";
const DRIVE="https://www.googleapis.com/drive/v3";
const UPLOAD="https://www.googleapis.com/upload/drive/v3";
const USERINFO="https://openidconnect.googleapis.com/v1/userinfo";
const BIND="siDriveDeveloperBindingV1";
const FIELDS="id,name,parents,mimeType,trashed,ownedByMe,shared,appProperties,sha256Checksum,createdTime,modifiedTime";
const PREF_REPLICA="siDriveSettingsReplicaV2", PREF_PENDING="siDriveSettingsPendingV2", HEALTH="siDriveAutoSyncHealthV2", AUTO_ALARM="si-drive-autosync-v2";
const FOLDER="application/vnd.google-apps.folder";
const ISO=()=>new Date().toISOString();
const email=x=>String(x||"").trim().toLowerCase();
const fail=x=>{throw new Error(x);};
const get=async k=>(await chrome.storage.local.get([k]))[k];
const set=async(k,v)=>chrome.storage.local.set({[k]:v});
const configReady=()=>DEVELOPER_EMAIL.includes("@") && /\.apps\.googleusercontent\.com$/.test(chrome.runtime.getManifest().oauth2?.client_id||"");
async function hash(text){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");}
async function req(token,url,options={}){
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),15000);
  try {
    const r=await fetch(url,{...options,headers:{...(options.headers||{}),Authorization:"Bearer "+token},signal:controller.signal,cache:"no-store"});
    if(!r.ok){if(r.status===401){try{await chrome.identity.removeCachedAuthToken({token});}catch(_){}}const e=new Error("drive-http-"+r.status);e.status=r.status;throw e;}
    return options.raw?await r.text():await r.json();
  } finally {clearTimeout(timer);}
}
async function auth(interactive,allowFresh=false){
  if(!configReady())fail("oauth-configuration-required");
  let response;try{response=await chrome.identity.getAuthToken({interactive:!!interactive});}catch(_){fail("google-authorization-required");}
  const token=typeof response==="string"?response:response?.token;
  if(!token)fail("google-authorization-required");
  if(Array.isArray(response?.grantedScopes)&&!response.grantedScopes.includes(DRIVE_SCOPE))fail("drive-permission-required");
  const who=await req(token,USERINFO);
  if(!who.sub||who.email_verified!==true||email(who.email)!==email(DEVELOPER_EMAIL)){
    try{await chrome.identity.removeCachedAuthToken({token});}catch(_){}
    fail("developer-account-not-authorized");
  }
  const previous=await get(BIND);
  if(previous?.subject && previous.subject!==String(who.sub))fail("developer-subject-mismatch");
  if(!interactive&&(previous?.enabled===false||(!allowFresh&&(!previous?.enabled||!previous.subject))))fail("developer-not-connected");
  return {token,subject:String(who.sub),email:email(who.email),previous};
}
async function connectDeveloper(){
  const active=(await get("effectifState"))||{};
  if(active.callStartedAt||active.inCall===true||active.callActive===true)fail("wait-until-call-ends");
  const s=await auth(true);
  await set(BIND,{...(s.previous||{}),subject:s.subject,email:s.email,enabled:true,connectedAt:ISO()});
  return {ok:true,role:"DEVELOPER",email:s.email};
}
async function disconnect(){
  const old=await get(BIND);if(old)await set(BIND,{...old,enabled:false,disconnectedAt:ISO()});
  // Binding and pending data remain pinned; revoke full Google grant in Google Account.
  return {ok:true};
}
async function session(){
  const b=await get(BIND);
  if(b?.enabled===false)fail("developer-not-connected");
  const s=await auth(false,!b);
  if(!b){
    const latest=await get(BIND);
    if(latest?.enabled===false||(latest?.subject&&latest.subject!==s.subject))fail("developer-disconnected");
    if(!latest)await set(BIND,{subject:s.subject,email:s.email,enabled:true,connectedAt:ISO(),enrollment:"silent-google-grant"});
  }
  await stillBound(s);
  return s;
}
async function stillBound(s){const b=await get(BIND);if(!b?.enabled||b.subject!==s.subject)fail("developer-disconnected");}
async function idFor(s){const r=await req(s.token,DRIVE+"/files/generateIds?count=1&space=drive");const id=r?.ids?.[0];if(!id)fail("drive-id-unavailable");return id;}
async function meta(s,id){return req(s.token,DRIVE+"/files/"+encodeURIComponent(id)+"?fields="+encodeURIComponent(FIELDS));}
function privateFile(f){return !!f && f.ownedByMe===true && f.shared===false && f.trashed!==true;}
function checkFolder(f,kind,parent){
  if(!privateFile(f)||f.mimeType!==FOLDER||f.appProperties?.siFolder!==kind||(parent&&!f.parents?.includes(parent)))fail("drive-folder-not-private-or-mismatched");
  return f.id;
}
async function folder(s,kind,name,parent){
  await stillBound(s);
  const key="siDriveFolderV1_"+kind, stored=await get(key);
  if(stored&&stored.subject!==s.subject)fail("folder-subject-mismatch");
  let id=stored?.id;
  if(!id){
    const q="trashed = false and appProperties has { key='siFolder' and value='"+kind+"' }"+(parent?" and '"+parent+"' in parents":"");
    const r=await req(s.token,DRIVE+"/files?spaces=drive&pageSize=100&fields="+encodeURIComponent("nextPageToken,files("+FIELDS+")")+"&q="+encodeURIComponent(q));
    if(r.nextPageToken||(r.files||[]).length>1)fail("ambiguous-drive-folder");
    if(r.files?.length===1){id=checkFolder(r.files[0],kind,parent);await set(key,{subject:s.subject,id});return id;}
    id=await idFor(s);await set(key,{subject:s.subject,id});
  }
  try{return checkFolder(await meta(s,id),kind,parent);}catch(e){if(e.status!==404)throw e;}
  await stillBound(s);
  const item={id,name,mimeType:FOLDER,appProperties:{siFolder:kind}};
  if(parent)item.parents=[parent];
  try{await req(s.token,DRIVE+"/files?fields="+encodeURIComponent(FIELDS),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(item)});}catch(e){if(e.status!==409)throw e;}
  return checkFolder(await meta(s,id),kind,parent);
}
async function rootFolder(s){return folder(s,"root-v1","Signal Interpreter");}
async function eventsFolder(s){const root=await rootFolder(s);const obs=await folder(s,"observability-v1","Observability",root);return folder(s,"events-v1","Events",obs);}
async function settingsFolder(s){return folder(s,"settings-v1","Settings",await folder(s,"userdata-v1","UserData",await rootFolder(s)));}
const number=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
const code=v=>typeof v==="string"&&/^[A-Za-z][A-Za-z0-9_.-]{0,95}$/.test(v)?v:null;
const timestamp=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)&&Number.isFinite(Date.parse(v))?v:null;
const TECH_KEYS=["durationMs","latencyMs","elapsedMs","timeoutMs","attempt","sequence","delayMs","ageMs","count","retryCount","pendingCount","buttonFound","buttonEnabled","autoAnswerEnabled","armed","eligible","clicked","accepted","confirmed","inCall","visible","success","ok","blocked","missed","connected","available","queueDepth","frameCount","sampleRate","dropCount","errorCount","warningCount"];
function tech(v){const o={};if(v&&typeof v==="object"){for(const k of TECH_KEYS){const x=v[k];if(typeof x==="boolean"||(typeof x==="number"&&Number.isFinite(x)))o[k]=x;}}return o;}
async function safeBatch(batch){
  if(batch?.schema!=="signal-interpreter-observation-batch/v1"||!/^batch-[a-f0-9-]{36}$/i.test(batch.batchId||"")||!Array.isArray(batch.events)||batch.events.length<1||batch.events.length>200)fail("invalid-observation-batch");
  let salt=await get("siDriveCorrelationSaltV1");if(!salt){salt=crypto.randomUUID();await set("siDriveCorrelationSaltV1",salt);}
  const opaque=async v=>v==null?null:hash(salt+":"+String(v).slice(0,512));
  const events=[];
  for(const e of batch.events){
    if(!Number.isSafeInteger(e.sequence)||e.sequence<=0)fail("invalid-event-sequence");
    events.push({schema:"signal-interpreter-safe-event/v1",sequence:e.sequence,timestamp:timestamp(e.timestamp),ingestedAt:timestamp(e.ingestedAt),id:await opaque(e.id),traceId:await opaque(e.traceId),operationId:await opaque(e.operationId),parentEventId:await opaque(e.parentEventId),category:code(e.category),component:code(e.component),level:code(e.level),phase:code(e.phase),action:code(e.action),outcome:code(e.outcome),reasonCode:code(e.reasonCode),attempt:number(e.attempt),durationMs:number(e.durationMs),metrics:tech(e.metrics),technical:tech(e.payload),expected:tech(e.expected),observed:tech(e.observed)});
  }
  const first=events[0],last=events[events.length-1];
  for(let i=1;i<events.length;i++)if(events[i].sequence<=events[i-1].sequence)fail("non-monotonic-sequences");
  return {schema:"signal-interpreter-drive-observation-batch/v1",batchId:batch.batchId,...(/^stream-[a-f0-9-]{36}$/i.test(batch.streamId||"")?{streamId:batch.streamId}:{}),createdAt:timestamp(batch.createdAt),trigger:code(batch.trigger),extensionVersion:chrome.runtime.getManifest().version,events,summary:{eventsTotal:events.length,firstSequence:first.sequence,lastSequence:last.sequence,errors:events.filter(x=>x.level==="error").length,warnings:events.filter(x=>x.level==="warn").length}};
}
async function verifyRecord(s,id,parent,kind,logicalId,digest){
  const f=await meta(s,id);
  if(!privateFile(f)||f.mimeType!=="application/json"||!f.parents?.includes(parent)||f.appProperties?.siKind!==kind||f.appProperties?.logicalId!==logicalId)fail("drive-record-identity-mismatch");
  const actual=f.sha256Checksum||await hash(await req(s.token,DRIVE+"/files/"+encodeURIComponent(id)+"?alt=media",{raw:true}));
  if(actual.toLowerCase()!==digest)fail("drive-record-sha256-mismatch");
  return f;
}
async function writeRecord(s,{key,logicalId,name,parent,kind,content}){
  await stillBound(s);
  const body=JSON.stringify(content), digest=await hash(body);
  let rec=await get(key);
  if(rec&&rec.subject!==s.subject)fail("record-subject-mismatch");
  if(rec?.logicalId===logicalId){if(rec.sha256!==digest||rec.parent!==parent)fail("pending-record-content-mismatch");}
  else{
    if(rec&&!rec.verified)fail("previous-record-unverified");
    rec={subject:s.subject,logicalId,sha256:digest,parent,id:await idFor(s),verified:false};
    await set(key,rec);
  }
  const md={id:rec.id,name,mimeType:"application/json",parents:[parent],appProperties:{siKind:kind,logicalId}};
  try{
    await verifyRecord(s,rec.id,parent,kind,logicalId,digest);
  }catch(e){
    if(e.status!==404)throw e;
    await stillBound(s);
    const boundary="si_"+crypto.randomUUID().replace(/-/g,"");
    const multipart="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(md)+"\r\n--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+body+"\r\n--"+boundary+"--\r\n";
    try{await req(s.token,UPLOAD+"/files?uploadType=multipart&fields="+encodeURIComponent(FIELDS),{method:"POST",headers:{"Content-Type":"multipart/related; boundary="+boundary},body:multipart});}
    catch(e2){if(e2.status!==409)throw e2;}
    await verifyRecord(s,rec.id,parent,kind,logicalId,digest);
  }
  await set(key,{...rec,verified:true,verifiedAt:ISO()});
  return {ok:true,fileId:rec.id,sha256:digest,relayReceivedAt:ISO(),remotePath:"drive://"+rec.id,verified:true};
}
let ioQueue=Promise.resolve();
function uploadBatch(batch){
  const run=ioQueue.then(async()=>{
    const s=await session(), safe=await safeBatch(batch), parent=await eventsFolder(s);
    const r=await writeRecord(s,{key:"siDrivePendingObservationV1",logicalId:safe.batchId,name:safe.batchId+".json",parent,kind:"observation-v1",content:safe});
    await set("siDriveLastObservationV1",{subject:s.subject,fileId:r.fileId,sha256:r.sha256,at:r.relayReceivedAt});
    return r;
  });ioQueue=run.catch(()=>{});return run;
}
const PREF_BOOL=["soundEnabled","overlayEnabled","overlaysGlobalEnabled","quickAutoAnswerWidgetEnabled","overlayCompact"];
const PREF_NUM=["volume","opiRatePerMinute","vriRatePerMinute","usdMxnRate"];
const PREF_KEYS=[...PREF_BOOL,...PREF_NUM,"currency"];
function prefs(cfg){
  const out={};cfg=cfg||{};
  for(const k of PREF_BOOL)if(typeof cfg[k]==="boolean")out[k]=cfg[k];
  for(const k of PREF_NUM)if(typeof cfg[k]==="number"&&Number.isFinite(cfg[k])&&cfg[k]>=0&&(k!=="volume"||cfg[k]<=1))out[k]=cfg[k];
  if(typeof cfg.currency==="string"&&/^[A-Z]{3}$/.test(cfg.currency))out.currency=cfg.currency;
  return out;
}
function difference(current,base){const out={};for(const k of PREF_KEYS)if(Object.hasOwn(current,k)&&current[k]!==base?.[k])out[k]=current[k];return out;}
function same(a,b){return PREF_KEYS.every(k=>a?.[k]===b?.[k]);}
function activeCall(st){return !!(st?.callStartedAt||st?.inCall===true||st?.callActive===true);}
async function preferenceRecords(s,parent){
  const q="'"+parent+"' in parents and trashed = false and (appProperties has { key='siKind' and value='settings-v1' } or appProperties has { key='siKind' and value='settings-delta-v2' })";
  const all=[];let page=null;const pages=new Set();
  do{
    await stillBound(s);
    const url=DRIVE+"/files?spaces=drive&pageSize=100&fields="+encodeURIComponent("nextPageToken,incompleteSearch,files("+FIELDS+")")+"&q="+encodeURIComponent(q)+(page?"&pageToken="+encodeURIComponent(page):"");
    const result=await req(s.token,url);
    if(result.incompleteSearch)fail("incomplete-preference-search");
    all.push(...(result.files||[]));page=result.nextPageToken||null;
    if(page){if(pages.has(page))fail("preference-page-loop");pages.add(page);}
  }while(page);
  const ids=new Set();
  for(const f of all){
    if(!privateFile(f)||f.mimeType!=="application/json"||!f.parents?.includes(parent)||!f.id||ids.has(f.id)||!Number.isFinite(Date.parse(f.createdTime)))fail("invalid-preference-record");
    ids.add(f.id);
  }
  return all.sort((a,b)=>Date.parse(a.createdTime)-Date.parse(b.createdTime)||a.id.localeCompare(b.id));
}
async function readPreferences(s,parent,records,replica){
  const lastSnapshot=records.filter(f=>f.appProperties?.siKind==="settings-v1").at(-1);
  // Legacy full snapshots form the base; all newer immutable field updates are replayed.
  const relevant=records.filter(f=>f.appProperties?.siKind==="settings-delta-v2"||f.id===lastSnapshot?.id);
  const cache={}, prior=replica?.cache||{}, merged={};let legacyLocal=null;
  const lastLocal=await get("siDriveLastSettingsV1");
  for(const f of relevant){
    const kind=f.appProperties?.siKind, logical=f.appProperties?.logicalId;
    const cached=prior[f.id];let content;
    if(cached&&f.sha256Checksum&&cached.sha256===f.sha256Checksum&&cached.kind===kind)content=cached.content;
    else{
      const raw=await req(s.token,DRIVE+"/files/"+encodeURIComponent(f.id)+"?alt=media",{raw:true});
      const digest=await hash(raw);
      if(f.sha256Checksum&&f.sha256Checksum.toLowerCase()!==digest)fail("preference-record-sha256-mismatch");
      if(kind==="settings-v1"&&logical!=="settings-"+digest)fail("legacy-preference-hash-mismatch");
      const p=JSON.parse(raw);
      if(kind==="settings-v1"&&p.schema==="signal-interpreter-user-settings/v1")content=prefs(p.settings);
      else if(kind==="settings-delta-v2"&&p.schema==="signal-interpreter-settings-delta/v2"&&p.operationId===logical)content=prefs(p.changes);
      else fail("preference-schema-mismatch");
    }
    cache[f.id]={sha256:f.sha256Checksum||null,kind,content};
    Object.assign(merged,content);
    if(f.id===lastLocal?.fileId&&lastLocal?.subject===s.subject)legacyLocal=content;
  }
  // An old local installation may have unshipped changes relative to its own last v1 write.
  if(!replica&&lastLocal?.subject===s.subject&&!legacyLocal){
    const f=records.find(x=>x.id===lastLocal.fileId&&x.appProperties?.siKind==="settings-v1");
    if(f){
      const raw=await req(s.token,DRIVE+"/files/"+encodeURIComponent(f.id)+"?alt=media",{raw:true});
      const digest=await hash(raw);
      if(digest!==lastLocal.sha256||f.appProperties.logicalId!=="settings-"+digest)fail("legacy-local-baseline-mismatch");
      const p=JSON.parse(raw);if(p.schema!=="signal-interpreter-user-settings/v1")fail("legacy-local-schema-mismatch");
      legacyLocal=prefs(p.settings);
    }
  }
  return {merged,cache,legacyLocal};
}
async function finishLegacyPending(s,parent){
  const item=await get("siDriveSettingsPendingContentV1");
  if(!item)return;
  if(item.subject!==s.subject||item.content?.schema!=="signal-interpreter-user-settings/v1")fail("legacy-pending-subject-or-schema");
  const r=await writeRecord(s,{key:"siDrivePendingSettingsV1",logicalId:item.logicalId,name:item.logicalId+".json",parent,kind:"settings-v1",content:item.content});
  await set("siDriveLastSettingsV1",{subject:s.subject,sha256:r.sha256,fileId:r.fileId,at:r.relayReceivedAt});
  await chrome.storage.local.remove("siDriveSettingsPendingContentV1");
}
async function saveSettings(){
  const s=await session();
  if(activeCall(await get("effectifState")))return {ok:true,deferred:"active-call"};
  const parent=await settingsFolder(s);
  let replica=await get(PREF_REPLICA);
  if(replica?.subject&&replica.subject!==s.subject)fail("preference-replica-subject-mismatch");
  await finishLegacyPending(s,parent);
  let records=await preferenceRecords(s,parent);
  // Do not treat a transient incomplete listing or a removed history as an empty cloud.
  if(replica?.cache){for(const id of Object.keys(replica.cache)){if(!records.some(x=>x.id===id)){const f=await meta(s,id);if(!privateFile(f)||f.mimeType!=="application/json"||!f.parents?.includes(parent)||!Number.isFinite(Date.parse(f.createdTime)))fail("preference-history-unavailable");records.push(f);}}records.sort((a,b)=>Date.parse(a.createdTime)-Date.parse(b.createdTime)||a.id.localeCompare(b.id));}
  let remote=await readPreferences(s,parent,records,replica);
  const cfg=(await get("effectifConfig"))||{}, before=prefs(cfg);
  let base=replica?.base||remote.legacyLocal;
  // Fresh installation never pushes defaults over existing cloud data.
  let dirty=base?difference(before,base):records.length?{}:before;
  let pending=await get(PREF_PENDING);
  if(pending&&pending.subject!==s.subject)fail("preference-pending-subject-mismatch");
  if(pending){
    // Retry the immutable operation before creating another. Do not replay fields
    // already sent if the server accepted the operation before a worker restart.
    const item=pending.content;
    if(item?.schema!=="signal-interpreter-settings-delta/v2"||item.operationId!==pending.logicalId)fail("preference-pending-schema");
    const r=await writeRecord(s,{key:"siDrivePendingSettingsWriteV2",logicalId:pending.logicalId,name:pending.logicalId+".json",parent,kind:"settings-delta-v2",content:item});
    if(!records.some(x=>x.id===r.fileId)){
      const f=await meta(s,r.fileId);records=[...records,f].sort((a,b)=>Date.parse(a.createdTime)-Date.parse(b.createdTime)||a.id.localeCompare(b.id));
    }
    remote=await readPreferences(s,parent,records,replica);
    for(const k of PREF_KEYS)if(Object.hasOwn(item.changes,k)&&dirty[k]===item.changes[k])delete dirty[k];
    base={...(base||{}),...prefs(item.changes)};
    await set(PREF_REPLICA,{subject:s.subject,base,cache:remote.cache,at:ISO()});
    await chrome.storage.local.remove(PREF_PENDING);
  }
  if(activeCall(await get("effectifState")))return {ok:true,deferred:"active-call"};
  const latestBefore=prefs((await get("effectifConfig"))||{});
  // Capture changes made while the network request was in flight.
  Object.assign(dirty,difference(latestBefore,before));
  for(const k of Object.keys(dirty))if(dirty[k]===remote.merged[k])delete dirty[k];
  let wrote=false;
  if(Object.keys(dirty).length){
    const operationId="pref-"+crypto.randomUUID(),content={schema:"signal-interpreter-settings-delta/v2",operationId,changes:prefs(dirty)};
    pending={subject:s.subject,logicalId:operationId,content};
    await set(PREF_PENDING,pending);
    const r=await writeRecord(s,{key:"siDrivePendingSettingsWriteV2",logicalId:operationId,name:operationId+".json",parent,kind:"settings-delta-v2",content});
    const f=await meta(s,r.fileId);
    records=[...records.filter(x=>x.id!==f.id),f].sort((a,b)=>Date.parse(a.createdTime)-Date.parse(b.createdTime)||a.id.localeCompare(b.id));
    remote=await readPreferences(s,parent,records,{cache:remote.cache});
    // Commit the local baseline first so a crash before removing the pending operation is safe.
    await set(PREF_REPLICA,{subject:s.subject,base:{...(base||{}),...content.changes},cache:remote.cache,at:ISO()});
    await chrome.storage.local.remove(PREF_PENDING);wrote=true;
  }
  await stillBound(s);
  if(activeCall(await get("effectifState")))return {ok:true,deferred:"active-call"};
  const current=(await get("effectifConfig"))||{}, currentPrefs=prefs(current);
  const desired={...remote.merged};
  // Never overwrite a local edit that arrived after we computed the upload.
  const concurrent=difference(currentPrefs,latestBefore);
  const applied={...desired,...concurrent};
  const mergedConfig={...current,...applied};
  const record={subject:s.subject,base:desired,cache:remote.cache,at:ISO()};
  const values={[PREF_REPLICA]:record};
  if(!same(currentPrefs,prefs(mergedConfig)))values.effectifConfig=mergedConfig;
  await chrome.storage.local.set(values);
  return {ok:true,verified:true,restored:!base&&records.length>0,wrote,unchanged:!wrote,records:records.length};
}
let settingsTask=null,debounce=null,autoRunning=false;
function syncSettings(){
  if(settingsTask)return settingsTask;
  const run=ioQueue.then(saveSettings);ioQueue=run.catch(()=>{});
  settingsTask=run.finally(()=>{settingsTask=null;});return settingsTask;
}
async function updateHealth(patch){const old=await get(HEALTH)||{};await set(HEALTH,{...old,...patch});}
async function automaticSync(){
  if(autoRunning)return;autoRunning=true;
  try{
    const b=await get(BIND);
    if(b?.enabled===false)return;
    if(!b)await session();
    const r=await syncSettings();
    if(r?.deferred)await updateHealth({lastAttemptAt:ISO(),deferred:r.deferred});
    else if(r?.verified)await updateHealth({lastAttemptAt:ISO(),lastSettingsAt:ISO(),error:null,deferred:null});
  }catch(e){await updateHealth({lastAttemptAt:ISO(),error:String(e?.message||e).slice(0,140)}).catch(()=>{});}
  finally{autoRunning=false;}
}
function scheduleAutomatic(){
  if(debounce)clearTimeout(debounce);
  debounce=setTimeout(()=>{debounce=null;automaticSync().catch(()=>{});},5000);
}
function armAutomatic(){
  Promise.resolve().then(async()=>{if(!chrome.alarms?.get||!await chrome.alarms.get(AUTO_ALARM))chrome.alarms?.create(AUTO_ALARM,{delayInMinutes:1,periodInMinutes:1});}).catch(()=>{});
  Promise.resolve().then(async()=>{const h=await get(HEALTH);if(!h?.lastAttemptAt||Date.now()-Date.parse(h.lastAttemptAt)>=30000)await automaticSync();}).catch(()=>{});
}
async function getStatus(){
  const b=await get(BIND), last=await get("siDriveLastObservationV1"), folder=await get("siDriveFolderV1_root-v1"), health=await get(HEALTH)||{};
  const connected=!!(configReady()&&b?.enabled&&b.subject);
  return {configured:configReady(),connected,reachable:connected&&last?.subject===b.subject,role:connected?"DEVELOPER":"UNBOUND",email:connected?b.email:null,repository:"Google Drive",mode:"direct-drive-developer-auto-v2",lastSettingsAt:health.lastSettingsAt||null,settingsSyncError:health.error||null,settingsDeferred:health.deferred||null,folderId:connected&&folder?.subject===b.subject?folder.id:null,lastObservationAt:connected&&last?.subject===b.subject?last.at:null,error:connected?null:(configReady()?"Vincula tu cuenta Developer":"Falta configurar el cliente OAuth y la cuenta Developer")};
}
async function uploadScreenshot(){fail("screenshots-disabled-pending-privacy-review");}
if(typeof document==="undefined"&&chrome.storage?.onChanged){
  chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
    if(message?.type!=="SI_DRIVE_SYNC_SETTINGS")return;
    if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL("extension/ui/popup.html")){sendResponse({ok:false,error:"untrusted-settings-request"});return false;}
    syncSettings().then(sendResponse,e=>sendResponse({ok:false,error:String(e.message||e)}));return true;
  });
  chrome.storage.onChanged.addListener((changes,area)=>{if(area!=="local")return;if(changes.siDriveDeveloperBindingV1||changes.effectifConfig&&!same(prefs(changes.effectifConfig.oldValue),prefs(changes.effectifConfig.newValue)))scheduleAutomatic();});
  chrome.alarms?.onAlarm?.addListener(a=>{if(a?.name===AUTO_ALARM)automaticSync().catch(()=>{});});
  chrome.runtime.onStartup?.addListener(armAutomatic);
  chrome.runtime.onInstalled?.addListener(armAutomatic);
  armAutomatic();
}
global.SignalObservabilityRelay={getStatus,connectDeveloper,disconnect,syncSettings,uploadBatch,uploadScreenshot,repository:"Google Drive",endpoint:DRIVE,screenshotEndpoint:null};
})(typeof self!=="undefined"?self:window);
