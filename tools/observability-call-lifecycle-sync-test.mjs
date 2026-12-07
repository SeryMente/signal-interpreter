import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {webcrypto,createHash} from "node:crypto";
const source=fs.readFileSync("extension/observation-sync.js","utf8");
function fixture(){
  let stored={},events=[],uploads=[],mode="valid",proofWrites=0;
  const context={crypto:webcrypto,Date,Promise,URL,Map,Set,Array,Math,Number,String,Object,JSON,setTimeout,clearTimeout,console,
    chrome:{runtime:{getManifest:()=>({version:"0.10.62"})},storage:{local:{
      async get(keys){const value={signalObservationSyncState:stored,effectifEventSequence:events.at(-1)?.sequence??0,effectifEvents:events};return structuredClone(Object.fromEntries(keys.map(k=>[k,value[k]])))},
      async set(value){if(value.signalObservationSyncState)stored=structuredClone(value.signalObservationSyncState)}
    }},alarms:{create(){},clear(){}}},
    KhoraTelemetryDB:{async getEventsAfter(after,limit){return structuredClone(events.filter(e=>e.sequence>after).slice(0,limit))},
      async recordProjectionMembership(payload,receipt){if(mode==="proof-store-fail")throw Error("fixture-proof-store-failed");assert.equal(receipt.membership.sequences.length,payload.events.length);proofWrites++;return {recorded:payload.events.length,unbound:0}}},
    SignalObservabilityRelay:{async getStatus(){return {connected:true}},async uploadBatch(batch){
      uploads.push(structuredClone(batch));const sha256=createHash("sha256").update(JSON.stringify(batch)).digest("hex");
      const membership={schema:1,streamId:batch.streamId,batchId:batch.batchId,projectionSha256:sha256,sequences:batch.events.map(e=>e.sequence)};
      if(mode==="invalid-membership")membership.sequences[0]++;
      return {verified:true,fileId:"fixture-file-"+batch.batchId,sha256,batchId:batch.batchId,relayReceivedAt:new Date().toISOString(),membership};
    }}
  };context.self=context;context.window=context;vm.createContext(context);vm.runInContext(source,context,{filename:"extension/observation-sync.js"});
  const add=(sequence,action)=>{const timestamp=new Date().toISOString(),e={schema:"khora-effectif-event/v4",id:"fixture-"+sequence,sequence,timestamp,ingestedAt:timestamp,action,level:"info",source:"content",payload:{attemptId:"fixture-attempt"}};events.push(e);return e};
  return {api:context.SignalObservationSync,add,uploads,state:()=>stored,setMode:v=>{mode=v},proofWrites:()=>proofWrites};
}
async function waitFor(predicate,message){const deadline=Date.now()+3000;while(Date.now()<deadline){if(predicate())return;await new Promise(r=>setTimeout(r,10))}throw Error(message)}
const a=fixture();
a.api.noteEvent(a.add(1,"INCOMING_RING_SIGNAL"));await waitFor(()=>a.uploads.length===1&&a.state().ackedSequence===1,"first incoming ring event was not uploaded immediately");
assert.equal(a.uploads[0].trigger,"call-lifecycle");assert.equal(a.uploads[0].projectionRevision,11);
a.api.noteEvent(a.add(2,"INCOMING_DIALOG_DETECTED"));await waitFor(()=>a.uploads.length===2&&a.state().ackedSequence===2,"second lifecycle event was rate-limited inside the 10 second window");
assert.equal(a.uploads[1].trigger,"call-lifecycle");assert.ok(Date.parse(a.state().lastRelayAcceptedAt)>0);assert.equal(a.proofWrites(),2);
assert.equal(a.api.metaSnapshot().metaRetentionProofState,"VERIFIED_LAST_BATCH");
assert.equal((await a.api.flushThrough(1,"call-ended")).completed,true);
const b=fixture();b.add(2,"CONNECT_CLICKED");b.add(3,"CALL_ROUTE_ENTERED");assert.equal((await b.api.flush("manual")).accepted,true);assert.equal((await b.api.flushThrough(1,"call-ended")).completed,false);assert.equal((await b.api.flushThrough(2,"call-ended")).completed,true);
const c=fixture();c.setMode("invalid-membership");c.add(1,"CONNECT_CLICKED");assert.equal((await c.api.flush("manual")).ok,false);assert.equal(c.state().ackedSequence,0);assert.ok(c.state().pendingDriveBatch);assert.equal(c.proofWrites(),0);
const d=fixture();d.setMode("proof-store-fail");d.add(1,"CONNECT_CLICKED");assert.equal((await d.api.flush("manual")).ok,false);assert.equal(d.state().ackedSequence,0);assert.ok(d.state().pendingDriveBatch);
d.setMode("valid");assert.equal((await d.api.flush("manual")).accepted,true);assert.equal(d.state().ackedSequence,1);assert.deepEqual(d.uploads[0],d.uploads[1]);
console.log("OBSERVABILITY_CALL_LIFECYCLE_SYNC_TEST=PASS",JSON.stringify({uploads:a.uploads.length,ackedSequence:a.state().ackedSequence,proofWrites:a.proofWrites(),checkpointGapPreserved:true,failedReceiptPreserved:true,failedProofRetryFrozen:true}));
