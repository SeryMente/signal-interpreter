import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
const source=fs.readFileSync('extension/observation-sync.js','utf8');
const events=Array.from({length:450},(_,i)=>({sequence:i+1,timestamp:'2026-10-10T20:39:38.065Z',action:i===449?'CALL_OBSERVABILITY_CHECKPOINT':'MEDIA_HEALTH',payload:{startedAt:'2026-10-10T20:25:07.643Z',endedAt:'2026-10-10T20:39:38.065Z',phone:'555-123-4567',captionText:'private'},session:{}}));
const local={effectifEventSequence:450},batches=[],attempts=[],alarms=[],proofs=[];let mode='network-fail',clock=Date.parse('2026-10-10T20:40:00.000Z');
class FixtureDate extends Date {
  constructor(...args){super(...(args.length?args:[clock]));}
  static now(){return clock;}
}
function boot(){
  const root={Date:FixtureDate,Promise,Math,Number,String,Object,Array,Map,Set,URL,crypto:webcrypto,console,setTimeout(){},clearTimeout(){},
    chrome:{runtime:{getManifest:()=>({version:'0.10.63'})},storage:{local:{async get(){return structuredClone(local);},async set(v){Object.assign(local,structuredClone(v));}}},alarms:{create(n,v){alarms.push({n,v});},clear(){}}},
    KhoraTelemetryDB:{getEventsAfter:async(seq,n)=>structuredClone(events.filter(e=>e.sequence>seq).slice(0,n)),
      async recordProjectionMembership(payload,receipt){assert.equal(receipt.membership.sequences.join(','),payload.events.map(e=>e.sequence).join(','));proofs.push(receipt.membership.sequences.length);return {recorded:payload.events.length,unbound:0};}},
    SignalObservabilityRelay:{async getStatus(){return {connected:true}},async uploadBatch(b){
      attempts.push(structuredClone(b));
      if(mode==='network-fail')throw new Error('fixture-network-unavailable');
      const sha256=createHash('sha256').update(JSON.stringify(b)).digest('hex');
      const membership={schema:1,streamId:b.streamId,batchId:b.batchId,projectionSha256:sha256,sequences:b.events.map(e=>e.sequence)};
      if(mode==='invalid-proof')membership.sequences[0]++;
      else batches.push(structuredClone(b));
      return {verified:true,fileId:'fixture-file-'+b.batchId,sha256,batchId:b.batchId,relayReceivedAt:new FixtureDate().toISOString(),membership};
    }}
  };
  root.self=root;vm.runInNewContext(source,root);return root.SignalObservationSync;
}
let sync=boot(),r=await sync.flushThrough(450,'call-ended');
assert.equal(r.ok,false);assert.equal(local.signalObservationSyncState.pendingCheckpointTargetSequence,450);
assert.equal(local.signalObservationSyncState.ackedSequence,0);assert.equal(proofs.length,0);
assert.ok(alarms.some(a=>a.n==='signal-observation-sync-retry'));
const frozen=structuredClone(local.signalObservationSyncState.pendingDriveBatch);
assert.ok(frozen.batchId);
mode='invalid-proof';sync=boot();r=await sync.flush('alarm');
assert.equal(r.ok,false);assert.equal(attempts.length,1,'worker restart must respect retry backoff');
clock=local.signalObservationSyncState.retryNotBefore+1;
r=await sync.flush('alarm');
assert.equal(r.ok,false);assert.equal(local.signalObservationSyncState.ackedSequence,0);assert.equal(proofs.length,0);
assert.equal(JSON.stringify(local.signalObservationSyncState.pendingDriveBatch),JSON.stringify(frozen),'invalid proof must not replace pending batch');
clock=local.signalObservationSyncState.retryNotBefore+1;
mode='valid';sync=boot();r=await sync.flush('alarm');
assert.equal(r.ok,true);assert.equal(r.completed,true);assert.equal(r.membership,'VERIFIED_INCLUDED');
assert.equal(r.ackedSequence,450,'worker restart resumes until terminal event is proven included');
assert.equal(batches.length,3);assert.ok(batches.every(b=>b.trigger==='call-ended'));
assert.deepEqual(proofs,[200,200,50]);
assert.deepEqual(attempts[0],attempts[1]);assert.deepEqual(attempts[1],attempts[2]);
assert.equal(local.signalObservationSyncState.pendingCheckpointTargetSequence,0);
assert.equal(local.signalObservationSyncState.lastCheckpointMembership,'VERIFIED_INCLUDED');
assert.equal(batches[0].events[0].payload.startedAt,'2026-10-10T20:25:07.643Z');assert.equal(batches[0].events[0].payload.endedAt,'2026-10-10T20:39:38.065Z');
assert.equal(batches[0].events[0].payload.phone,'[PHONE]');assert.equal(batches[0].events[0].payload.captionText,'[OMITTED]');
assert.ok(!JSON.stringify(batches).includes('555-123-4567'));
assert.equal(local.signalObservationSyncState.lastManualPublishAt,null);assert.ok(local.signalObservationSyncState.lastAutomaticPublishAt);
console.log('CALL_EXPORT_RUNTIME_TEST=PASS');

const live=fs.readFileSync("extension/ui/live.js","utf8");
let exportedBlob,clicked=false;
const manual={Promise,Date,Number,String,Object,Array,JSON,Blob,setTimeout(){},URL:{createObjectURL(b){exportedBlob=b;return "blob:fixture";},revokeObjectURL(){}},document:{createElement(){return{click(){clicked=true;}};}},chrome:{runtime:{getManifest:()=>({version:"0.10.47"})},storage:{local:{get:async()=>({effectifObservabilityExport:{status:"completed",ackedSequence:450,callId:"PRIVATE_CALL",secret:"PRIVATE_KEY"}})}}},KhoraTelemetryDB:{getEvents:async()=>[{action:"SIGNAL_CAPTION_NATIVE_TEXT_FORWARDED",timestamp:"2026-10-10T20:39:38.065Z",payload:{text:"PRIVATE_SPEECH",callId:"PRIVATE_CALL",groqApiKey:"PRIVATE_KEY",reasonCode:"native-text-not-exposed"}}],stats:async()=>({private:"PRIVATE_KEY"})},$:()=>({})};
vm.createContext(manual);vm.runInContext(live.slice(live.indexOf("function exportDiagnostic()"),live.indexOf("function setView")),manual);
manual.exportDiagnostic();await new Promise(resolve=>setImmediate(resolve));assert.equal(clicked,true);
const diagnostic=await exportedBlob.text();for(const secret of ["PRIVATE_SPEECH","PRIVATE_CALL","PRIVATE_KEY"])assert.equal(diagnostic.includes(secret),false);
const parsedDiagnostic=JSON.parse(diagnostic);
assert.equal(parsedDiagnostic.captureScope,"disabled");
assert.equal(parsedDiagnostic.rawTranscriptIncluded,false);
assert.equal(parsedDiagnostic.rawAudioIncluded,false);
console.log("MANUAL_DIAGNOSTIC_METADATA_ONLY_TEST=PASS");
