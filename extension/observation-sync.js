(function(global){
"use strict";

var MAX_BATCH=200;
var EVENT_THRESHOLD=50;
var MIN_GAP_MS=10000;
var timer=null,lastTriggerAt=0,pendingEvents=0,alarmScheduled=false,flushQueue=Promise.resolve();
var automaticFlight=null,syncMeta=null,syncQueueDepth=0,syncActiveSince=null,syncQueueEnqueued=0;
function rememberSync(state){syncMeta={at:Date.now(),ack:Number.isSafeInteger(state.ackedSequence)?state.ackedSequence:null,backlog:Number.isSafeInteger(state.pendingCount)?state.pendingCount:null,lastSuccess:Date.parse(state.lastSuccessAt),failures:Number.isSafeInteger(state.consecutiveFailures)?state.consecutiveFailures:null,retentionRecorded:Number.isSafeInteger(state.lastRetentionProofRecorded)&&state.lastRetentionProofRecorded>=0?state.lastRetentionProofRecorded:null,retentionUnbound:Number.isSafeInteger(state.lastRetentionProofUnbound)&&state.lastRetentionProofUnbound>=0?state.lastRetentionProofUnbound:null,verified:state.destination==="google-drive"&&typeof state.lastDriveFileId==="string"&&/^[a-f0-9]{64}$/i.test(state.lastDriveSha256||"")};return state;}
function metaSnapshot(){var now=Date.now(),m=syncMeta;return {metaRetentionProofState:!m||m.retentionRecorded===null||m.retentionUnbound===null?"UNKNOWN":m.failures>0?"DEGRADED":m.retentionUnbound>0?"PARTIAL_IDENTITY":m.retentionRecorded>0?"VERIFIED_LAST_BATCH":"UNKNOWN",metaRetentionProofRecorded:m?.retentionRecorded??null,metaRetentionProofUnbound:m?.retentionUnbound??null,metaSyncQueueDepth:syncQueueDepth,metaSyncQueueEnqueued:syncQueueEnqueued,metaSyncActiveAgeMs:syncActiveSince!==null&&now>=syncActiveSince?now-syncActiveSince:null,metaSyncAckSequence:m?.verified?m.ack:null,metaSyncBacklog:m?.backlog??null,metaSyncFailures:m?.failures??null,metaSyncSampleAgeMs:m&&now>=m.at?now-m.at:null,metaSyncAckAgeMs:m?.verified&&Number.isFinite(m.lastSuccess)&&now>=m.lastSuccess?now-m.lastSuccess:null};}
function queueFlush(fn){syncQueueDepth++;syncQueueEnqueued++;var run=flushQueue.then(function(){syncActiveSince=Date.now();return fn();},function(){syncActiveSince=Date.now();return fn();}).finally(function(){syncActiveSince=null;syncQueueDepth--;});flushQueue=run.catch(function(){});return run;}
var PERIODIC_ALARM="signal-observation-sync";
var RETRY_ALARM="signal-observation-sync-retry";

function iso(){return new Date().toISOString();}
function scrub(value,key,depth){
  if(depth>8)return"[MAX_DEPTH]";
  var k=String(key||"");
  // Preserve strictly typed technical authorization evidence, never credential strings.
  if(/^(?:authorizationLatencyMs|authorizationVerificationMs)$/.test(k)&&typeof value==="number"&&Number.isFinite(value)&&value>=0)return value;
  if(/api.?key|authorization|cookie|password|secret|bearer|credential/i.test(k))return"[REDACTED]";
  if(/rawAudio|rawTranscript|transcriptText|captionText|utterance|innerText|textContent|outerHTML|innerHTML|inputValue|requestBody|responseBody|bodyText|htmlText|cssText|javascriptSource|audioBlob|base64/i.test(k))return"[OMITTED]";
  if(/^(?:url|href|src|initiator)$/i.test(k))return safeEventUrl(value);
  if(typeof value==="string"){
    if(/^(?:requestRef|endpointRef|documentRef|browserDocumentRef|bootstrapRef)$/.test(k)&&/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/i.test(value))return value;
    if (/^(?:startedAt|endedAt|confirmedAt|capturedAt|createdAt|updatedAt|lastHeartbeatAt|checkpointAt|timestamp|detectedAt|clickedAt|closedAt|dialogClosedAt|classifiedAt|ratingConfirmationAt|observedAt|dispatchAt|answeredAt|contextWindowStartAt|contextWindowEndAt)$/.test(k) &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value))) return value;
    if(k==="platformStamp"&&/^(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}) \d{2}:\d{2}(?::\d{2})?(?: (?:Z|[+-]\d{2}:\d{2}))?$/.test(value))return value;
    if(k==="manifestSha256"&&/^[a-f0-9]{64}$/.test(value))return value;
    if(k==="manifestId"&&/^[A-Za-z0-9_-]{10,128}$/.test(value))return value;
    if(k==="noticeDedupKey"&&/^[a-f0-9]{64}$/.test(value))return value;
    if(k==="platformDay"&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
    return String(value)
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi,"Bearer [REDACTED]")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,"[EMAIL]")
      .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g,"[PHONE]")
      .slice(0,1200);
  }
  if(value===null||typeof value!=="object")return value;
  if(Array.isArray(value))return value.slice(0,240).map(function(v){return scrub(v,k,depth+1);});
  var o=Object.create(null),keys=Object.keys(value).filter(function(k){return k!=="__proto__"&&k!=="constructor"&&k!=="prototype";});
  if(keys.length>240)keys=keys.slice(0,240);
  keys.forEach(function(k2){o[k2]=scrub(value[k2],k2,depth+1);});
  return o;
}
function safeEventUrl(raw){
  try{
    var url=new URL(String(raw||""));
    if(url.origin!=="https://app.cloudinterpreter.com")return url.origin;
    var path=url.pathname.replace(/\/call\/[^/]+/g,"/call/<ID>").replace(/\/profile\/[^/]+/g,"/profile/<ID>");
    var keys=Array.from(url.searchParams.keys()).sort().slice(0,40);
    return url.origin+path+(keys.length?"?"+keys.map(function(k){return encodeURIComponent(k)+"=<VALUE>";}).join("&"):"");
  }catch(_){return String(raw||"").replace(/[?#].*$/,"").slice(0,500);}
}
function safeEvent(e){
  var out={
    schema:e.schema||"khora-effectif-event/v4",
    id:e.id||null,sequence:Number(e.sequence)||0,timestamp:e.timestamp||null,ingestedAt:e.ingestedAt||null,
    level:e.level||"info",category:e.category||"RUNTIME",component:e.component||e.source||"background",
    extensionVersion:e.extensionVersion||chrome.runtime.getManifest().version,host:String(e.host||"").slice(0,180),url:safeEventUrl(e.url||""),
    phase:e.phase||"event",action:e.action||"UNKNOWN",outcome:e.outcome||"observed",
    traceId:e.traceId||null,operationId:e.operationId||null,parentEventId:e.parentEventId||null,
    attempt:Number(e.attempt)||1,durationMs:e.durationMs==null?null:Number(e.durationMs),
    tabId:e.tabId==null?null:Number(e.tabId),session:scrub(e.session||{},"session",0),environment:scrub(e.environment||{},"environment",0),
    expected:scrub(e.expected||null,"expected",0),observed:scrub(e.observed||null,"observed",0),
    reasonCode:e.reasonCode||null,error:scrub(e.error||null,"error",0),
    metrics:scrub(e.metrics||{},"metrics",0),context:scrub(e.context||{},"context",0),
    privacy:scrub(e.privacy||{},"privacy",0),payload:scrub(e.payload||{},"payload",0)
  };
  if(out.session&&out.session.sourceOrigin){try{out.session.sourceOrigin=new URL(out.session.sourceOrigin).origin;}catch(_){}}
  // Keep these identifiers locally until the Drive projector pseudonymizes them.
  // This is not exported verbatim and does not alter pre-existing pending batches.
  var p=e.payload||{},s=e.session||{},c=e.context||{};
  out.correlation={incidentId:p.incidentId??null,attemptId:p.attemptId??e.attemptId??null,pendingId:p.pendingId??(e.action==="MISSED_CALL_CLASSIFIED"?p.id:null),callId:p.callId??s.callId??c.callId??p.finalCall?.callId??null,previousCallId:p.previousCallId??null,flowId:p.flowId??null,leaseId:p.leaseId??null,sessionId:s.sessionId??e.sessionId??p.sessionId??null,pageId:p.pageId??s.pageLifecycleId??e.pageLifecycleId??c.pageLifecycleId??null,tabId:e.tabId??p.tabId??p.sourceTabId??s.sourceTabId??null,windowId:p.windowId??p.sourceWindowId??s.sourceWindowId??null};
  return out;
}
async function getState(includeHighWater){
  var s=await chrome.storage.local.get(includeHighWater?["signalObservationSyncState","effectifEventSequence"]:["signalObservationSyncState"]);
  var state=rememberSync(Object.assign({
    ackedSequence:0,pendingCount:0,lastAttemptAt:null,lastSuccessAt:null,lastBatchId:null,
    lastRelayAcceptedAt:null,lastAutomaticPublishAt:null,lastAutomaticBatchId:null,lastManualPublishAt:null,lastManualBatchId:null,lastPackageBuildAt:null,consecutiveFailures:0,lastError:null,
    pendingCheckpointTargetSequence:0,pendingCheckpointReason:null,pendingCheckpointAt:null,
    lastCheckpointFlushAt:null,lastCheckpointSequence:0,lastCheckpointBatches:0
  },s.signalObservationSyncState||{}));
  return includeHighWater?{state:state,highRaw:s.effectifEventSequence}:state;
}
async function setState(state){await chrome.storage.local.set({signalObservationSyncState:state});rememberSync(state);}
function scheduleRetry(delayMs){
  try{chrome.alarms.create(RETRY_ALARM,{when:Date.now()+Math.max(1000,delayMs)});}catch(_){}
}
function mark(){
  pendingEvents+=1;
  if(!alarmScheduled){alarmScheduled=true;scheduleRetry(30000);}
  return{pendingCount:pendingEvents};
}
function validateSequences(events,ack,summary){
  if(!Array.isArray(events)||!events.length||events.length>MAX_BATCH||!Number.isSafeInteger(ack)||ack<0)throw new Error("invalid-observation-sequence");
  var previous=ack;
  for(var event of events){if(!Number.isSafeInteger(event.sequence)||event.sequence<=previous)throw new Error("invalid-observation-sequence");previous=event.sequence;}
  if(summary&&(summary.firstSequence!==events[0].sequence||summary.lastSequence!==previous))throw new Error("pending-summary-sequence-mismatch");
}
// Bounded positive membership. Older cursors and forgotten intervals never prove inclusion.
function membershipState(state){
  var stream=state.streamId,raw=state.verifiedProjectionMembership;
  var empty={schema:1,streamId:stream,ranges:[],overflow:false};
  if(state.destination!=="google-drive"||!/^stream-[a-f0-9-]{36}$/i.test(stream||"")||!raw||raw.schema!==1||raw.streamId!==stream||raw.fileId!==state.lastDriveFileId||!raw.fileId||raw.sha256!==state.lastDriveSha256||!/^[a-f0-9]{64}$/i.test(raw.sha256||"")||!Array.isArray(raw.ranges)||raw.ranges.length>256||typeof raw.overflow!=="boolean"||!Number.isSafeInteger(state.ackedSequence)||state.ackedSequence<0)return empty;
  var previous=0;
  for(var range of raw.ranges){if(!Array.isArray(range)||range.length!==2||!Number.isSafeInteger(range[0])||!Number.isSafeInteger(range[1])||range[0]<=previous||range[0]>range[1]||range[1]>state.ackedSequence)return empty;previous=range[1];}
  return {schema:1,streamId:stream,ranges:raw.ranges.map(r=>r.slice()),overflow:raw.overflow};
}
function verifiedMembershipAfter(state,payload,r){
  var proof=r.membership;
  if(!/^stream-[a-f0-9-]{36}$/i.test(payload.streamId||""))return null; // historical unknown stream, no proof
  if(!proof||proof.schema!==1||proof.streamId!==payload.streamId||payload.streamId!==state.streamId||proof.batchId!==payload.batchId||r.batchId!==payload.batchId||proof.projectionSha256!==r.sha256||!Array.isArray(proof.sequences)||proof.sequences.length!==payload.events.length||!proof.sequences.length||proof.sequences.length>MAX_BATCH||proof.sequences.some((n,i)=>!Number.isSafeInteger(n)||n<=0||n!==payload.events[i].sequence||(i>0&&n<=proof.sequences[i-1])))throw Error("drive-membership-not-verified");
  var base=membershipState(state),all=base.ranges.concat(proof.sequences.map(n=>[n,n])).sort((a,b)=>a[0]-b[0]),merged=[];
  for(var range of all){var last=merged[merged.length-1];if(last&&range[0]-1<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push(range.slice());}
  return {schema:1,streamId:payload.streamId,ranges:merged.slice(-256),overflow:base.overflow||merged.length>256,fileId:r.fileId,sha256:r.sha256};
}
function checkpointIncluded(state,sequence){return Number.isSafeInteger(sequence)&&sequence>0&&membershipState(state).ranges.some(r=>r[0]<=sequence&&sequence<=r[1]);}
function checkpointOutcome(state,sequence){
  var included=checkpointIncluded(state,sequence),acked=Number(state.ackedSequence||0);
  var missing=!included&&acked>=sequence&&state.lastCheckpointMissingSequence===sequence&&state.lastCheckpointMissingStreamId===state.streamId&&/^[a-f0-9]{64}$/i.test(state.lastCheckpointMissingReceiptSha256||"");
  return {ok:included,completed:included,incomplete:!included,error:included?null:missing?"checkpoint-sequence-missing":acked>=sequence?"checkpoint-membership-unverified":null,membership:included?"VERIFIED_INCLUDED":"UNKNOWN"};
}
function settleCheckpoint(state,sequence,knownMissing){
  if(checkpointIncluded(state,sequence)){state.lastCheckpointFlushAt=iso();state.lastCheckpointSequence=sequence;state.lastCheckpointMembership="VERIFIED_INCLUDED";}
  else{state.lastCheckpointUnverifiedSequence=sequence;state.lastCheckpointMembership="UNKNOWN";if(knownMissing&&state.verifiedProjectionMembership){state.lastCheckpointMissingSequence=sequence;state.lastCheckpointMissingAt=iso();state.lastCheckpointMissingStreamId=state.streamId;state.lastCheckpointMissingReceiptSha256=state.lastDriveSha256;}}
  state.pendingCheckpointTargetSequence=0;state.pendingCheckpointReason=null;state.pendingCheckpointAt=null;
}
async function collect(){
  // Include one scalar in the state read already required; no new storage IPC.
  var initial=await getState(true),state=initial.state,high=null,highWaterInvalid=false;
  if(initial.highRaw!=null){high=Number(initial.highRaw);if(!Number.isSafeInteger(high)||high<0){high=null;highWaterInvalid=true;}}
  if(state.pendingDriveBatch){var p=state.pendingDriveBatch;if(!p.summary)throw new Error("invalid-pending-drive-batch");validateSequences(p.events,Number(state.ackedSequence||0),p.summary);if(p.projectionRevision>=2&&p.previousAckedSequence!==Number(state.ackedSequence||0))throw new Error("pending-previous-cursor-mismatch");return{state:state,events:p.events,summary:p.summary,observedHighWater:high,highWaterInvalid:highWaterInvalid};}
  var events=KhoraTelemetryDB.getEventsAfter?await KhoraTelemetryDB.getEventsAfter(Number(state.ackedSequence)||0,MAX_BATCH):(await KhoraTelemetryDB.getEvents()).filter(function(e){return Number(e.sequence||0)>Number(state.ackedSequence||0);}).slice(0,MAX_BATCH);
  var ack=Number(state.ackedSequence||0);
  if(events.length)validateSequences(events,ack);
  var previous=ack,gap=false;
  for(var row of events){if(row.sequence>previous+1)gap=true;previous=row.sequence;}
  // The recorder also keeps its last 500 events in local storage. Recover recent
  // IndexedDB write failures before declaring a sequence gap or acknowledging it.
  if(events.length<MAX_BATCH){
    var highRaw=(await chrome.storage.local.get(["effectifEventSequence"])).effectifEventSequence;
    if(highRaw!=null){var currentHigh=Number(highRaw);if(!Number.isSafeInteger(currentHigh)||currentHigh<0)throw new Error("invalid-observation-highwater");high=high===null?currentHigh:Math.max(high,currentHigh);highWaterInvalid=false;}
    if(highWaterInvalid)throw new Error("invalid-observation-highwater");
    if(high!==null&&high>previous)gap=true;
  }
  if(gap){
    var cache=(await chrome.storage.local.get(["effectifEvents"])).effectifEvents;
    var known=new Map(events.map(function(row){return [row.sequence,row];}));
    if(Array.isArray(cache))for(var row of cache.slice(-500)){if(row&&Number.isSafeInteger(row.sequence)&&row.sequence>ack&&!known.has(row.sequence))known.set(row.sequence,row);}
    events=Array.from(known.values()).sort(function(a,b){return a.sequence-b.sequence;}).slice(0,MAX_BATCH);
  }
  // An empty read is not clean if the durable sequence proves newer records existed.
  if(!events.length){if(high!==null&&high>ack)throw new Error("observation-durable-gap-unrecoverable");return{state:state,events:[]};}
  validateSequences(events,ack);
  var critical=events.some(function(e){return e.level==="error"||/ERROR|FAILED|TIMEOUT|BLOCKED|REJECTED/i.test(String(e.action||""));});
  var summary={
    eventsTotal:events.length,
    errors:events.filter(function(e){return e.level==="error";}).length,
    warnings:events.filter(function(e){return e.level==="warn";}).length,
    critical:critical,
    scopeRejected:events.filter(function(e){return /SCOPE_REJECTED|DOMAIN_MISMATCH|SESSION_MISMATCH/.test(String(e.action||""));}).length,
    contextEvents:events.filter(function(e){return /CONTEXT/.test(String(e.action||""));}).length,
    invariantSignals:events.filter(function(e){return /INVARIANT|WITHOUT_VALID_SCOPE|AMBIGUOUS/.test(String(e.action||""));}).length,
    firstSequence:events[0].sequence,lastSequence:events[events.length-1].sequence,
    firstTimestamp:events[0].timestamp,lastTimestamp:events[events.length-1].timestamp,actions:Object.create(null),categories:Object.create(null)
  };
  events.forEach(function(e){
    summary.actions[e.action]=(summary.actions[e.action]||0)+1;
    summary.categories[e.category||"RUNTIME"]=(summary.categories[e.category||"RUNTIME"]||0)+1;
  });
  return{state:state,events:events.map(safeEvent),summary:summary,observedHighWater:high,highWaterInvalid:highWaterInvalid};
}
async function failAttempt(error,state,batchId,summary){
  state=state||await getState();
  state.consecutiveFailures=Math.min(30,Math.max(0,Number(state.consecutiveFailures)||0)+1);
  state.lastError=String(error).slice(0,180);
  var retryMs=Math.min(300000,15000*Math.pow(2,Math.min(4,state.consecutiveFailures-1)));
  state.retryNotBefore=Date.now()+retryMs;
  // Schedule even if storage is temporarily unavailable. Never advance an unverified cursor.
  alarmScheduled=true;scheduleRetry(retryMs);
  await setState(state);
  return{ok:false,batchId:batchId||null,error:state.lastError,retryMs:retryMs,summary:summary||null};
}
async function flushInternal(reason){
  var now=Date.now();
  var checkpointReason = reason === "call-answered" || reason === "call-ended";
  var callLifecycleReason = reason === "call-lifecycle";
  if(now-lastTriggerAt<MIN_GAP_MS&&reason!=="manual"&&reason!=="critical"&&reason!=="startup"&&!checkpointReason&&!callLifecycleReason)return{ok:true,skipped:"rate-limited"};
  lastTriggerAt=now;
  var initial=await getState();
  var wait=Number(initial.retryNotBefore||0)-now;
  if(wait>0&&reason!=="manual"){alarmScheduled=true;scheduleRetry(wait);return{ok:false,skipped:"retry-backoff",error:initial.lastError||"retry-backoff",retryMs:wait};}
  var status=await SignalObservabilityRelay.getStatus();
  if(!status.connected)return {ok:reason!=="manual",skipped:"developer-not-connected",error:reason==="manual"?"developer-not-connected":null,localOnly:true};
  var data;try{data=await collect();}catch(e){return failAttempt(e,initial,null,null);}
  if(!data.events.length){
    var emptyState=data.state;
    var outstanding=Number(emptyState.pendingCheckpointTargetSequence||0)>Number(emptyState.ackedSequence||0);
    emptyState.pendingCount=0;
    emptyState.lastError=null;emptyState.consecutiveFailures=0;emptyState.retryNotBefore=0;
    pendingEvents=0;
    alarmScheduled=outstanding;
    await setState(emptyState);
    if(outstanding){scheduleRetry(15000);}
    else{try{chrome.alarms.clear(RETRY_ALARM);}catch(_){}}
    return{ok:true,skipped:"clean",ackedSequence:Number(emptyState.ackedSequence||0),checkpointPending:outstanding};
  }
  var batchId=data.state.pendingDriveBatch?.batchId||("batch-"+crypto.randomUUID());
  var streamId=data.state.streamId||("stream-"+crypto.randomUUID());
  var payload=data.state.pendingDriveBatch||{
    schema:"signal-interpreter-observation-batch/v1",taxonomyVersion:"si-observability-taxonomy/v3",projectionRevision:11,previousAckedSequence:Number(data.state.ackedSequence||0),
    batchId:batchId,streamId:streamId,createdAt:iso(),trigger:reason||"scheduled",
    extensionVersion:chrome.runtime.getManifest().version,events:data.events,summary:data.summary
  };
  var state=data.state;
  if(state.destination!=="google-drive"){state.legacyGithubAckedSequence=Number(state.ackedSequence)||0;state.verifiedProjectionMembership=null;state.destination="google-drive";state.lastAutomaticPublishAt=null;state.lastManualPublishAt=null;state.lastRelayAcceptedAt=null;state.lastSuccessAt=null;}
  state.streamId=streamId;
  state.pendingDriveBatch=payload;
  state.lastAttemptAt=iso();state.lastBatchId=batchId;state.pendingCount=data.events.length;
  try{
    await setState(state);
    var r=await SignalObservabilityRelay.uploadBatch(payload);
    if(!r||r.verified!==true||typeof r.fileId!=="string"||!r.fileId||!/^[a-f0-9]{64}$/i.test(r.sha256||"")||(payload.projectionRevision>=2&&r.batchId!==batchId))throw new Error("drive-write-not-verified");
    var priorAck=Number(state.ackedSequence)||0;
    var exactMembership=verifiedMembershipAfter(state,payload,r);
    // The remote record is already verified; bind durable retention evidence
    // before making the local cursor eligible for any maintenance deletion.
    var retentionProof=exactMembership?await KhoraTelemetryDB.recordProjectionMembership(payload,r):{recorded:0,unbound:payload.events.length};
    state.lastRetentionProofRecorded=retentionProof.recorded;
    state.lastRetentionProofUnbound=retentionProof.unbound;
    state.pendingDriveBatch=null;state.lastDriveFileId=r.fileId;state.lastDriveSha256=r.sha256;
    state.lastDriveCreatedAt=r.remoteCreatedAt||null;state.lastDriveTimestampDeltaMs=Number.isFinite(r.remoteTimestampDeltaMs)?r.remoteTimestampDeltaMs:null;
    state.ackedSequence=Math.max(Number(state.ackedSequence)||0,Number(data.summary.lastSequence)||0);
    state.verifiedProjectionMembership=exactMembership;
    state.lastSuccessAt=iso();state.lastRelayAcceptedAt=r&&r.relayReceivedAt||state.lastSuccessAt;
    if(reason==="manual"){state.lastManualPublishAt=state.lastRelayAcceptedAt;state.lastManualBatchId=batchId;}
    else{state.lastAutomaticPublishAt=state.lastRelayAcceptedAt;state.lastAutomaticBatchId=batchId;}
    state.lastError=null;state.consecutiveFailures=0;state.retryNotBefore=0;
    if(r&&r.commitSha)state.lastRelayCommitSha=r.commitSha;
    if(Number(state.pendingCheckpointTargetSequence||0)>0 &&
       state.ackedSequence>=Number(state.pendingCheckpointTargetSequence||0)){
      var checkpoint=Number(state.pendingCheckpointTargetSequence);
      settleCheckpoint(state,checkpoint,checkpoint>priorAck&&!data.events.some(function(e){return e.sequence===checkpoint;}));
    }
    var remaining=null;
    try{
      remaining=KhoraTelemetryDB.getEventsAfter
        ? await KhoraTelemetryDB.getEventsAfter(Number(state.ackedSequence)||0,MAX_BATCH+1)
        : (await KhoraTelemetryDB.getEvents()).filter(function(e){return Number(e.sequence||0)>Number(state.ackedSequence||0);}).slice(0,MAX_BATCH+1);
    }catch(_){}
    // A verified batch ACK is independent of knowledge of the remaining backlog.
    if(!Array.isArray(remaining)||data.highWaterInvalid===true)remaining=null;
    // DB count is a bounded read, not the full backlog. A known cursor ahead of
    // an exhausted DB selection makes the remainder unknown until recollection.
    if(remaining!==null&&Number.isSafeInteger(data.observedHighWater)&&data.observedHighWater>state.ackedSequence&&remaining.length<MAX_BATCH+1){
      var remainingHigh=remaining.reduce(function(max,row){return Number.isSafeInteger(row?.sequence)?Math.max(max,row.sequence):max;},state.ackedSequence);
      if(remainingHigh<data.observedHighWater)remaining=null;
    }
    state.pendingCount=remaining===null?null:remaining.length;
    pendingEvents=remaining===null?0:remaining.length;
    alarmScheduled=remaining===null||remaining.length>0 || Number(state.pendingCheckpointTargetSequence||0)>Number(state.ackedSequence||0);
    await setState(state);
    if(alarmScheduled){scheduleRetry(Number(state.pendingCheckpointTargetSequence||0)>Number(state.ackedSequence||0)?15000:30000);}
    else{try{chrome.alarms.clear(RETRY_ALARM);}catch(_){}}
    return{
      ok:true,batchId:batchId,accepted:true,sequence:state.ackedSequence,
      remainingPending:state.pendingCount,checkpointPending:Number(state.pendingCheckpointTargetSequence||0)>Number(state.ackedSequence||0),
      summary:data.summary,remoteCommit:r&&r.commitSha||null
    };
  }catch(error){return failAttempt(error,state,batchId,data.summary);}

}
async function flushThroughInternal(targetSequence,reason,maxBatches){
  var requested=Number(targetSequence);
  if(!Number.isSafeInteger(requested)||requested<=0)return{ok:false,error:"invalid-checkpoint-sequence"};
  var state=await getState();
  var priorTarget=Number(state.pendingCheckpointTargetSequence||0);
  if(!Number.isSafeInteger(priorTarget)||priorTarget<0)throw Error("invalid-pending-checkpoint-sequence");
  var target=Math.max(priorTarget,requested);
  if(Number(state.ackedSequence||0)>=target){
    if(priorTarget>0){settleCheckpoint(state,target,false);await setState(state);}
    return {...checkpointOutcome(state,requested),targetSequence:requested,ackedSequence:Number(state.ackedSequence||0),batches:0,checkpointPending:false};
  }
  state.pendingCheckpointTargetSequence=target;
  state.pendingCheckpointReason=String(reason||state.pendingCheckpointReason||"call-ended").slice(0,80);
  state.pendingCheckpointAt=state.pendingCheckpointAt||iso();
  await setState(state);
  var status=await SignalObservabilityRelay.getStatus();
  if(!status.connected)return {...checkpointOutcome(state,requested),skipped:"developer-not-connected",localOnly:true,targetSequence:requested,ackedSequence:Number(state.ackedSequence||0),checkpointPending:true};
  var limit=Math.max(1,Math.min(24,Number(maxBatches)||12));
  var batches=0,lastResult=null;
  while(batches<limit){
    state=await getState();
    var required=Number(state.pendingCheckpointTargetSequence||target);
    if(Number(state.ackedSequence||0)>=required)break;
    lastResult=await flushInternal(state.pendingCheckpointReason||reason||"call-ended");
    batches+=1;
    if(!lastResult.ok||lastResult.skipped)break;
  }
  state=await getState();
  var requiredSequence=Number(state.pendingCheckpointTargetSequence||target);
  var ackedSequence=Number(state.ackedSequence||0),reached=ackedSequence>=requiredSequence;
  if(reached){
    if(Number(state.pendingCheckpointTargetSequence||0)>0)settleCheckpoint(state,requiredSequence,false);
    if(!Number.isSafeInteger(state.pendingCount)||state.pendingCount<0){state.pendingCount=null;alarmScheduled=true;scheduleRetry(30000);}
    else if(state.pendingCount>0){alarmScheduled=true;scheduleRetry(30000);}
    else{alarmScheduled=false;try{chrome.alarms.clear(RETRY_ALARM);}catch(_){}}
  }else{
    alarmScheduled=true;scheduleRetry(Math.max(15000,Number(lastResult&&lastResult.retryMs)||15000));
  }
  await setState(state);
  return {...checkpointOutcome(state,requested),targetSequence:requested,ackedSequence,batches,checkpointPending:!reached,remainingPending:Number.isSafeInteger(state.pendingCount)&&state.pendingCount>=0?state.pendingCount:null,lastResult:lastResult||null};
}
function flushThrough(targetSequence,reason,maxBatches){return queueFlush(function(){return flushThroughInternal(targetSequence,reason,maxBatches);});}
function flush(reason){return queueFlush(async function(){var state=await getState();var target=Number(state.pendingCheckpointTargetSequence||0);if(target>Number(state.ackedSequence||0))return flushThroughInternal(target,state.pendingCheckpointReason||reason||"call-ended",12);return flushInternal(reason);});}
function requestAutomaticFlush(reason){
  if(automaticFlight)return automaticFlight;
  var run=flush(reason);automaticFlight=run;
  run.finally(function(){automaticFlight=null;}).catch(function(){});
  return run;
}
function noteEvent(event){
  mark();
  var action=String(event&&event.action||"");
  var callLifecycleCritical=/^(?:INCOMING_RING_SIGNAL|INCOMING_DIALOG_DETECTED|INCOMING_DIALOG_CLOSED|INCOMING_DIALOG_CLOSED_OBSERVED|INCOMING_ATTEMPT_REGISTERED|INCOMING_ATTEMPT_SUPERSEDED|CONNECT_BUTTON_FOUND|CONNECT_BUTTON_NOT_FOUND|CONNECT_BUTTON_DISABLED|AUTO_ANSWER_BLOCKED|AUTO_ANSWER_AUTHORIZATION_BLOCKED|AUTO_ANSWER_ELIGIBLE|CONNECT_CLICKED|CONNECT_ACCEPTED_PENDING|ANSWER_FLOW_ROUTE_CONFIRMED|CALL_ROUTE_ENTERED|INCOMING_ATTEMPT_ANSWERED|MISSED_CALL_CLASSIFIED|MISSED_CALL_OFFICIAL_OBSERVED|INCOMING_ATTEMPT_UNCONFIRMED|MC_ATTEMPT_TIMELINE|MC_NOTICE_IDENTITY_AMBIGUOUS|MC_INCIDENT_ARCHIVE_VERIFIED|CONNECT_FLOW_FAILED_NO_CALL_ROUTE|CONNECT_ROUTE_TIMEOUT|CONNECT_ERROR)$/.test(action);
  var critical=!!(event&&(event.level==="error"||/ERROR|FAILED|TIMEOUT|BLOCKED|REJECTED/i.test(action)||action==="CALL_RATING_STARS_CONFIRMED"||callLifecycleCritical));
  if(critical){requestAutomaticFlush(callLifecycleCritical?"call-lifecycle":"critical").catch(function(){});return;}
  if(pendingEvents>=EVENT_THRESHOLD){requestAutomaticFlush("event-threshold").catch(function(){});return;}
  if(!timer)timer=setTimeout(function(){timer=null;requestAutomaticFlush("event-window").catch(function(){});},30000);
}
function start(){
  try{chrome.alarms.create(PERIODIC_ALARM,{delayInMinutes:1,periodInMinutes:1});}catch(_){}
}
global.SignalObservationSync={metaSnapshot,flushAutomatic:requestAutomaticFlush, noteEvent:noteEvent,flush:flush,flushThrough:flushThrough,start:start,safeEvent:safeEvent};
})(typeof self!=="undefined"?self:window);
