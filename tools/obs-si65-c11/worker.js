// Isolated test extension ONLY. No actual AC/TRA, platform, microphone or Drive.
importScripts("telemetry-db.js","obs-rpc-runtime.js","adapter-diag.js");
const BUILD="82f5e89b3e8f2cdd1915c679cfe105ae39a5dd7d6a2cb4786b469ad2c3fe6fbc";
const R=SignalObsRpcRuntime,K=R.INDEX_KEYS,open=()=>KhoraTelemetryDB.open();
const instance=crypto.randomUUID(),producers=new Map(),id=n=>n.toString(16).padStart(32,"0"),group=(s,e)=>s+":"+e;
const request=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
const txdone=t=>new Promise((ok,bad)=>{t.oncomplete=ok;t.onerror=t.onabort=()=>bad(t.error||Error("aborted"))});
async function tx(mode,fn){const db=await open(),t=db.transaction("metadata",mode),d=txdone(t);d.catch(()=>{});try{const v=await fn(t.objectStore("metadata"),t);await d;return v}catch(e){try{t.abort()}catch{}await d.catch(()=>{});throw e}}
const read=k=>tx("readonly",s=>request(s.get(k))).then(x=>x?.value),put=(key,value)=>tx("readwrite",s=>request(s.put({key,value}))),root=()=>read(K.ROOT),floorCount=()=>tx("readonly",s=>request(s.count(IDBKeyRange.bound(K.PREFIX,K.PREFIX+"\uffff"))));
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,"0")).join("");
let results=[],times=[],mode="normal",archiveCalls=0;
function check(name,v){results.push({name,pass:!!v});if(!v)throw Error(name)}
function record(n){let t=0;const ep=id(n),j=R.createRotatingRpcJournal({source:"WORKER",processEpoch:ep,clock:()=>t});producers.set(group("WORKER",ep),j);const h=j.begin({traceRef:id(n),hop:"VALIDATE",ordinal:1});if(!h)throw Error("admission");h.mark("RECEIVE");t=551.4;h.mark("RESPONSE_READY","DENIED");h.close();j.retire();return {j,x:j.pending()[0]}}
async function archive(x,m){archiveCalls++;if(await hash(x)!==m.sha256)throw Error("wrong bytes");const k="fixture-remote/"+m.logicalId,old=await read(k);if(old&&JSON.stringify(old)!==JSON.stringify(x))throw Error("fixture conflict");if(!old)await put(k,x);if(mode==="network")throw Error("simulated remote interruption");return {verified:true,sha256:m.sha256,logicalId:m.logicalId,fileId:"fixture-file"}}
function custodian(fresh=false){return R.createIndexedRpcCustodian({open,storage:chrome.storage.local,keyRange:IDBKeyRange,...(fresh?{freshInstallId:id(9999)}:{}),admit:()=>true,releaseProof:x=>{const j=producers.get(group(x.source,x.processEpoch));return j?{source:x.source,processEpoch:x.processEpoch,through:j.health().releasedThrough,basis:"ACKED_PREFIX"}:null},archive})}
async function persist(c,f){if(!c.offer(f.x).ok)throw Error("offer");const start=performance.now(),d=await c.drain();times.push(performance.now()-start);if(d.acks.length!==1||!f.j.acknowledge(d.acks[0]))throw Error("drain/ack "+JSON.stringify(d))}
async function phase1(){
 const db=await open();check("exact-native-db-v2",db.version===2&&Array.from(db.objectStoreNames).join(",")==="events,metadata,signalSegments,snapshots");
 check("exact-runtime-build",R.buildId===BUILD&&Object.isFrozen(R));importScripts("obs-rpc-runtime.js","obs-rpc-runtime.js");check("actual-worker-duplicate-load-same-object",SignalObsRpcRuntime===R);
 await put("fixture-unrelated",{value:"preserve"});let c=custodian(),a=record(1);c.offer(a.x);let d=await c.drain();check("no-implicit-genesis",d.status==="PERSISTENCE_UNVERIFIED"&&!await root());
 c=custodian(true);let first=record(1);const direct=fixtureIndexedAdapter({open,storage:chrome.storage.local,keyRange:IDBKeyRange,freshInstallId:id(9999)});let stage="load";try{const l=await direct.load([first.x]);stage="save";await direct.save({...l,entries:[first.x]});stage="readback";const b=await direct.load();check("direct-native-adapter-readback",b.entries.length===1);}catch(e){throw Error("DIRECT_STAGE "+stage+" "+String(e.stack||e)+"; anchor="+JSON.stringify(await chrome.storage.local.get([K.ANCHOR,K.LEGACY]))+"; root="+JSON.stringify(await root())+"; floors="+await floorCount());}await persist(c,first);await put("fixture-first-cut",first.x);check("native-chrome-storage-anchor",!!(await chrome.storage.local.get(K.ANCHOR))[K.ANCHOR]);
 const archTimes=[];for(let n=1;n<=70;n++){if(n>1)await persist(c,record(n));const start=performance.now(),r=await c.archiveOne();archTimes.push(performance.now()-start);if(r.status!=="ARCHIVED_READBACK_VERIFIED")throw Error("archive "+n+" "+JSON.stringify(r))}
 check("70-native-IDB-epoch-records",(await root()).floorCount===70&&await floorCount()===70&&(await root()).entries.length===0);
 check("unrelated-metadata-preserved",(await read("fixture-unrelated")).value==="preserve");
 await persist(c,record(71));mode="network";const bad=await c.archiveOne();check("frozen-intent-before-browser-restart",bad.status==="ARCHIVE_UNVERIFIED"&&!!(await root()).pendingArchive&&(await root()).entries.length===1&&await floorCount()===70);
 await put("fixture-worker-instance",instance);return {phase:1,instance,results,times,archTimes,archiveCalls,dbVersion:db.version};
}
async function phase2(){
 check("new-native-worker-after-browser-relaunch",instance!==await read("fixture-worker-instance"));let c=custodian();const r=await c.archiveOne();check("frozen-intent-recovers-after-real-browser-restart",r.status==="ARCHIVED_READBACK_VERIFIED"&&(await root()).floorCount===71&&await floorCount()===71);
 const first=await read("fixture-first-cut");check("native-cold-index-first-replay-rejected",c.offer(first).ok&&(await c.drain()).denied[0].reason==="ARCHIVED_SEGMENT_REPLAY");
 const before=await root(),key=K.PREFIX+"WORKER:"+id(72);try{await tx("readwrite",async(s,t)=>{await request(s.put({key,value:{fixture:true}}));await request(s.put({key:K.ROOT,value:{...before,floorCount:72}}));t.abort()})}catch{}
 check("native-transaction-abort-atomic",JSON.stringify(await root())===JSON.stringify(before)&&await read(key)===undefined&&await floorCount()===71);
 const a=custodian(),b=custodian(),x=record(72),y=record(73);a.offer(x.x);b.offer(y.x);const ds=await Promise.all([a.drain(),b.drain()]);const num=ds.reduce((n,z)=>n+z.acks.length,0);check("concurrent-writers-no-lost-committed-cut",(await root()).entries.length===num&&num>=1&&num<=2);
 check("unrelated-metadata-preserved-after-restart",(await read("fixture-unrelated")).value==="preserve");
 await tx("readwrite",s=>request(s.delete(K.PREFIX+"WORKER:"+id(1))));c=custodian();c.offer(first);const bad=await c.drain();check("missing-cold-record-fails-closed",bad.status==="PERSISTENCE_UNVERIFIED"&&bad.acks.length===0);
 await tx("readwrite",s=>request(s.delete(K.ROOT)));c=custodian();c.offer(record(74).x);const lost=await c.drain();check("missing-root-no-silent-reinitialization",lost.status==="PERSISTENCE_UNVERIFIED"&&!await root()&&!!(await chrome.storage.local.get(K.ANCHOR))[K.ANCHOR]);
 return {phase:2,instance,results,times,archiveCalls};
}
chrome.runtime.onMessage.addListener((m,s,respond)=>{if(s.id!==chrome.runtime.id||s.url!==chrome.runtime.getURL("fixture.html"))return false;const run=m.phase===1?phase1:m.phase===2?phase2:null;if(!run)return false;run().then(respond,e=>respond({error:String(e.stack||e),instance,results,times,archiveCalls}));return true});
