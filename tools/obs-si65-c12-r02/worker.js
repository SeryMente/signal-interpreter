// Isolated test extension ONLY. No actual AC/TRA, platform, microphone or Drive.
importScripts("telemetry-db.js","obs-rpc-runtime.js");
const BUILD="567a2dcf8c82f2def3aafbe9a77d7b21cf6fd4abe55c7c0f2f1763826f86858e";
const R=SignalObsRpcRuntime,K=R.INDEX_KEYS,open=()=>KhoraTelemetryDB.open();
const instance=crypto.randomUUID(),producers=new Map(),id=n=>n.toString(16).padStart(32,"0"),group=(s,e)=>s+":"+e;
const request=r=>new Promise((ok,bad)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});
const txdone=t=>new Promise((ok,bad)=>{t.oncomplete=ok;t.onerror=t.onabort=()=>bad(t.error||Error("aborted"))});
async function tx(mode,fn){const db=await open(),t=db.transaction("metadata",mode),d=txdone(t);d.catch(()=>{});try{const v=await fn(t.objectStore("metadata"),t);await d;return v}catch(e){try{t.abort()}catch{}await d.catch(()=>{});throw e}}
const read=k=>tx("readonly",s=>request(s.get(k))).then(x=>x?.value),put=(key,value)=>tx("readwrite",s=>request(s.put({key,value}))),root=()=>read(K.ROOT),floorCount=()=>tx("readonly",s=>request(s.count(IDBKeyRange.bound(K.PREFIX,K.PREFIX+"\uffff"))));
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,"0")).join("");

let results=[],times=[],proofMode="none",archiveMode="normal",archiveCalls=0,archiveWrites=0;
function check(name,v){results.push({name,pass:!!v});if(!v)throw Error(name)}
const cutKey=x=>x.source+":"+x.processEpoch+":"+x.segment;
const fingerprint=x=>JSON.stringify(x);
const eq=(a,b)=>fingerprint(a)===fingerprint(b);
const epoch=id(901);
function cuts(){
 let t=0;const j=R.createRotatingRpcJournal({source:"WORKER",processEpoch:epoch,clock:()=>++t});
 for(let n=1;n<=2;n++){const h=j.begin({traceRef:id(900+n),hop:"VALIDATE",ordinal:1});if(!h)throw Error("admission");h.mark("RECEIVE","OK");h.mark("RESPONSE_READY","DENIED");h.close();j.retire()}
 return {j,items:j.pending()};
}
async function remote(x,m){
 archiveCalls++;if(await hash(x)!==m.sha256)throw Error("digest");
 const k="fixture-remote/"+m.logicalId,old=await read(k);
 if(old&&!eq(old,x))throw Error("bytes conflict");
 if(!old){await put(k,x);archiveWrites++}
 if(archiveMode==="badReceipt")return {verified:true,sha256:"0".repeat(64),logicalId:m.logicalId,fileId:"fixture-file"};
 if(archiveMode==="interruption")throw Error("mock upload/readback interruption");
 const back=await read(k);if(!eq(back,x))throw Error("mock readback");
 return {verified:true,sha256:m.sha256,logicalId:m.logicalId,fileId:"fixture-file"};
}
function custodian(fresh=false){return R.createIndexedRpcCustodian({open,storage:chrome.storage.local,keyRange:IDBKeyRange,...(fresh?{freshInstallId:id(9999)}:{}),admit:x=>x.source==="WORKER",releaseProof:x=>{
 const p={source:x.source,processEpoch:x.processEpoch,through:x.segment,basis:"RETIRED_EPOCH"};
 if(proofMode==="wrongEpoch")return {...p,processEpoch:id(123)};
 if(proofMode==="short")return {...p,through:Math.max(0,x.segment-1)};
 if(proofMode==="wrongBasis")return {...p,basis:"SENT_ACK"};
 if(proofMode==="retired")return p;
 if(proofMode==="ack")return {...p,through:2,basis:"ACKED_PREFIX"};
 return null;
 },archive:remote})}
async function persist(c,x){
 if(!c.offer(x).ok)throw Error("offer");let t=performance.now();const d=await c.drain();times.push(performance.now()-t);
 if(d.acks.length!==1)throw Error("drain "+JSON.stringify(d));return d.acks[0];
}
async function phase1(){
 check("runtime-pinned-build",R.buildId===BUILD);
 const {j,items}=cuts(),[first,second]=items;
 check("two-segments-same-epoch",items.length===2&&first.segment===1&&second.segment===2&&first.closed&&second.closed);
 const c=custodian(true);const ack2=await persist(c,second);
 check("ack-second-does-not-release-first",j.acknowledge(ack2)&&j.health().releasedThrough===0);
 proofMode="retired";let before=await root(),out=await c.archiveOne();
 check("missing-prefix-denies-even-retired-proof",out.status==="NO_RELEASE_PROOF_OR_WATERMARK_CAP"&&archiveCalls===0&&eq(before,await root()));
 const ack1=await persist(c,first);
 check("contiguous-release-after-first-ack",j.acknowledge(ack1)&&j.health().releasedThrough===2);
 before=await root();
 for(const mode of ["none","wrongEpoch","short","wrongBasis"]){
  proofMode=mode;out=await c.archiveOne();
  check("proof-denied-"+mode,out.status==="NO_RELEASE_PROOF_OR_WATERMARK_CAP"&&archiveCalls===0&&eq(before,await root()));
 }
 proofMode="ack";archiveMode="badReceipt";out=await c.archiveOne();const frozen=await root();
 check("wrong-remote-digest-retains-two-cuts",out.status==="ARCHIVE_UNVERIFIED"&&frozen.entries.length===2&&frozen.floorCount===0&&frozen.pendingArchive?.key===cutKey(first));
 check("intent-frozen-with-first-cut",frozen.pendingArchive.sha256===await hash(first)&&archiveCalls===1&&archiveWrites===1);
 archiveMode="interruption";out=await c.archiveOne();
 check("retry-same-intent-no-duplicate",out.status==="ARCHIVE_UNVERIFIED"&&eq(await root(),frozen)&&archiveCalls===2&&archiveWrites===1);
 await put("fixture-first",first);await put("fixture-second",second);await put("fixture-frozen",frozen.pendingArchive);
 return {phase:1,results,times,archiveCalls,archiveWrites};
}
async function phase2(){
 const first=await read("fixture-first"),second=await read("fixture-second"),frozen=await read("fixture-frozen");
 check("restart-frozen-intent-exact",eq((await root()).pendingArchive,frozen)&&(await root()).entries.length===2);
 const c=custodian();proofMode="none";archiveMode="normal";let out=await c.archiveOne();
 check("restart-finishes-exact-previous-intent",out.status==="ARCHIVED_READBACK_VERIFIED"&&out.through===1&&archiveCalls===1&&archiveWrites===0&&(await root()).entries.length===1&&(await root()).floorCount===1);
 proofMode="retired";out=await c.archiveOne();
 check("second-archives-after-first",out.status==="ARCHIVED_READBACK_VERIFIED"&&out.through===2&&(await root()).entries.length===0&&archiveCalls===2&&archiveWrites===1&&(await root()).floorCount===1);
 for(const x of [first,second]){check("offer-replay-"+x.segment,c.offer(x).ok);const d=await c.drain();check("reject-archived-replay-"+x.segment,d.acks.length===0&&d.denied?.[0]?.reason==="ARCHIVED_SEGMENT_REPLAY")}
 const oldKey=K.PREFIX+"WORKER:"+epoch,prior=await read(oldKey),memberKey=K.MEMBER_PREFIX+"WORKER:"+epoch,member=await read(memberKey);
 // Adversarial fixture only: a delete and insertion preserve the global count.
 // This distinguishes cardinality checking from authenticated membership.
 const otherEpoch=id(999),otherKey=K.PREFIX+"WORKER:"+otherEpoch;
 await tx("readwrite",async s=>{await request(s.delete(oldKey));await request(s.put({key:otherKey,value:{...prior,processEpoch:otherEpoch}}))});
 check("equal-cardinality-substitution-injected",await read(oldKey)===undefined&&await floorCount()===1&&(await root()).floorCount===1);
 const suspect=custodian();check("replay-offered-after-corruption",suspect.offer(first).ok);const d=await suspect.drain();
 const defect=d.acks.length>0;
 check("equal-cardinality-substitution-fails-closed",!defect&&d.status==="PERSISTENCE_UNVERIFIED"&&d.acks.length===0);
 await tx("readwrite",async s=>{await request(s.delete(otherKey));await request(s.put({key:oldKey,value:prior}))});
 check("paired-membership-remains-exact",eq(await read(oldKey),await read(memberKey))&&eq(member,prior));
 await put(oldKey,{...prior,through:1});let probe=custodian();probe.offer(second);let neg=await probe.drain();
 check("stale-floor-same-count-fails-closed",neg.status==="PERSISTENCE_UNVERIFIED"&&neg.acks.length===0);
 await put(oldKey,prior);
 await put(memberKey,{...member,receipt:{...member.receipt,sha256:"f".repeat(64)}});probe=custodian();probe.offer(second);neg=await probe.drain();
 check("member-receipt-mismatch-fails-closed",neg.status==="PERSISTENCE_UNVERIFIED"&&neg.acks.length===0);
 await put(memberKey,member);
 await tx("readwrite",s=>request(s.delete(memberKey)));probe=custodian();probe.offer(second);neg=await probe.drain();
 check("missing-member-fails-closed",neg.status==="PERSISTENCE_UNVERIFIED"&&neg.acks.length===0);
 await put(memberKey,member);
 probe=custodian();probe.offer(second);neg=await probe.drain();
 check("restored-pair-still-rejects-replay",neg.acks.length===0&&neg.denied?.[0]?.reason==="ARCHIVED_SEGMENT_REPLAY");
 const rootBefore=await root(),newFloor=K.PREFIX+"WORKER:"+otherEpoch,newMember=K.MEMBER_PREFIX+"WORKER:"+otherEpoch;
 try{await tx("readwrite",async(s,t)=>{await request(s.put({key:newFloor,value:{...prior,processEpoch:otherEpoch}}));await request(s.put({key:newMember,value:{...member,processEpoch:otherEpoch}}));await request(s.put({key:K.ROOT,value:{...rootBefore,floorCount:2}}));t.abort()})}catch{}
 check("paired-index-abort-atomic",eq(await root(),rootBefore)&&await read(newFloor)===undefined&&await read(newMember)===undefined);
 return {phase:2,results,times,archiveCalls,archiveWrites,defect:null,corruptionStatus:d.status,corruptionAcks:d.acks.length};
}
chrome.runtime.onMessage.addListener((m,s,respond)=>{if(s.id!==chrome.runtime.id||s.url!==chrome.runtime.getURL("fixture.html"))return false;const run=m.phase===1?phase1:m.phase===2?phase2:null;if(!run)return false;run().then(respond,e=>respond({error:String(e.stack||e),results,times,archiveCalls,archiveWrites}));return true});
