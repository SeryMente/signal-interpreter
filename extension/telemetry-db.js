(function (global) {
  "use strict";
  var DB_NAME = "signal-interpreter-telemetry";
  var DB_VERSION = 2;
  var dbPromise = null;

  function requestPromise(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error || new Error("IndexedDB request failed")); };
    });
  }
  function transactionDone(transaction) {
    return new Promise(function (resolve, reject) {
      transaction.oncomplete = function () { resolve(); };
      transaction.onerror = function () { reject(transaction.error || new Error("IndexedDB transaction failed")); };
      transaction.onabort = function () { reject(transaction.error || new Error("IndexedDB transaction aborted")); };
    });
  }
  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        var db = request.result;
        if (!db.objectStoreNames.contains("events")) {
          var events = db.createObjectStore("events", { keyPath: "sequence" });
          events.createIndex("timestamp", "timestamp", { unique: false });
          events.createIndex("action", "action", { unique: false });
          events.createIndex("level", "level", { unique: false });
          events.createIndex("sessionId", "sessionId", { unique: false });
        }
        if (!db.objectStoreNames.contains("snapshots")) {
          var snapshots = db.createObjectStore("snapshots", { keyPath: "id", autoIncrement: true });
          snapshots.createIndex("capturedAt", "capturedAt", { unique: false });
          snapshots.createIndex("key", "key", { unique: false });
        }
        if (!db.objectStoreNames.contains("signalSegments")) {
          var segments = db.createObjectStore("signalSegments", { keyPath: "id" });
          segments.createIndex("sessionId", "sessionId", { unique: false });
          segments.createIndex("timestamp", "timestamp", { unique: false });
        }
        if (!db.objectStoreNames.contains("metadata")) db.createObjectStore("metadata", { keyPath: "key" });
      };
      request.onsuccess = function () {
        var db = request.result;
        db.onversionchange = function () { db.close(); dbPromise = null; };
        resolve(db);
      };
      request.onerror = function () { dbPromise = null; reject(request.error || new Error("IndexedDB open failed")); };
    });
    return dbPromise;
  }
  async function put(storeName, value) {
    var db = await open();
    var tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    await transactionDone(tx);
    return value;
  }
  // Atomic check/add: never overwrite a conflicting event at the same sequence.
  async function ensureEventCopy(value, options) {
    if(!value||!Number.isSafeInteger(value.sequence)||value.sequence<=0)throw Error("invalid-ring-event");
    var db=await open(),tx=db.transaction("events","readwrite"),done=transactionDone(tx),store=tx.objectStore("events");
    done.catch(function(){});
    try{
      var existing=await requestPromise(store.get(value.sequence));
      if(existing!==undefined&&existing!==null){
        if(JSON.stringify(existing)!==JSON.stringify(value))throw Error("ring-event-identity-conflict");
        await done;return {status:"present"};
      }
      // An absent legacy copy may have been disposed under the earlier cursor-only policy.
      // Restore only a positively classified ring-only event; never resurrect on uncertainty.
      if(options?.knownRingOnly!==true)throw Error("ring-legacy-disposition-unverified");
      await requestPromise(store.add(value));await done;return {status:"restored"};
    }catch(error){try{tx.abort()}catch(_){}await done.catch(function(){});throw error;}
  }

  // A bounded, separate local quarantine. Never resurrect a disposed legacy
  // row or treat an ACK cursor as proof of membership in a remote projection.
  // Only legacy rows already below a valid Drive cursor may leave the ring
  // through this path; unacknowledged or uncertain streams still fail closed.
  var LEGACY_RING_INDEX="legacy-ring-custody/v1/index";
  var LEGACY_RING_MAX_ROWS=500, LEGACY_RING_MAX_BYTES=16*1024*1024;
  function legacyIndex(v){
    if(v==null)return {schema:1,entries:[],bytes:0};
    if(v.schema!==1||!Array.isArray(v.entries)||v.entries.length>LEGACY_RING_MAX_ROWS||
      !Number.isSafeInteger(v.bytes)||v.bytes<0||v.bytes>LEGACY_RING_MAX_BYTES||
      v.entries.some((e,i)=>!Number.isSafeInteger(e?.sequence)||e.sequence<=0||
      !Number.isSafeInteger(e.bytes)||e.bytes<1||e.bytes>1024*1024||
      (i>0&&e.sequence<=v.entries[i-1].sequence))||
      v.entries.reduce((n,e)=>n+e.bytes,0)!==v.bytes)throw Error("legacy-quarantine-index-invalid");
    return v;
  }
  function legacyKey(seq){return "legacy-ring-custody/v1/row/"+seq;}
  async function preserveLegacyRingCopy(value,cursor){
    if(!value||!Number.isSafeInteger(value.sequence)||value.sequence<=0||
      !validEventId(value.id)||!Number.isFinite(Date.parse(value.timestamp)))throw Error("legacy-quarantine-invalid-event");
    if(cursor?.destination!=="google-drive"||!validStream(cursor.streamId)||
      !Number.isSafeInteger(cursor.ackedSequence)||cursor.ackedSequence<value.sequence||
      typeof cursor.lastDriveFileId!=="string"||!cursor.lastDriveFileId||
      !validDigest(cursor.lastDriveSha256))throw Error("legacy-quarantine-cursor-unverified");
    var encoded=JSON.stringify(value),bytes=new TextEncoder().encode(encoded).length;
    if(bytes<1||bytes>1024*1024)throw Error("legacy-quarantine-row-limit");
    var db=await open(),tx=db.transaction(["events","metadata"],"readwrite"),done=transactionDone(tx),events=tx.objectStore("events"),meta=tx.objectStore("metadata"),key=legacyKey(value.sequence);
    done.catch(function(){});
    var saved,index,entry;
    try{
      var original=await requestPromise(events.get(value.sequence));
      if(original!=null&&JSON.stringify(original)===encoded){await done;return {status:"present"};}
      var indexRow=await requestPromise(meta.get(LEGACY_RING_INDEX));
      index=legacyIndex(indexRow?.value);
      var existing=await requestPromise(meta.get(key));
      entry=index.entries.find(e=>e.sequence===value.sequence);
      if(existing||entry){
        saved=existing?.value;
        if(!entry||saved?.schema!==1||saved.sequence!==value.sequence||
          saved.eventJson!==encoded||saved.bytes!==bytes||entry.bytes!==bytes||
          !["MISSING_PRIMARY","CONFLICT_PRIMARY"].includes(saved.disposition))throw Error("legacy-quarantine-identity-conflict");
      }else{
        if(index.entries.length>=LEGACY_RING_MAX_ROWS||index.bytes+bytes>LEGACY_RING_MAX_BYTES)throw Error("legacy-quarantine-capacity");
        saved={schema:1,sequence:value.sequence,eventJson:encoded,bytes:bytes,
          disposition:original==null?"MISSING_PRIMARY":"CONFLICT_PRIMARY",
          observedAt:new Date().toISOString(),cursorAtPreservation:cursor.ackedSequence,
          remoteMembership:"UNKNOWN",streamAtPreservation:cursor.streamId};
        index={schema:1,entries:[...index.entries,{sequence:value.sequence,bytes:bytes}].sort((a,b)=>a.sequence-b.sequence),bytes:index.bytes+bytes};
        await requestPromise(meta.add({key,value:saved}));
        await requestPromise(meta.put({key:LEGACY_RING_INDEX,value:index}));
      }
      await done;
    }catch(e){try{tx.abort()}catch(_){}await done.catch(function(){});throw e;}
    // Verify committed bytes independently before permitting eviction. A failed
    // readback retains the original ring and does not allocate a new sequence.
    var readback=await getMetadata(key),verified=legacyIndex(await getMetadata(LEGACY_RING_INDEX));
    if(JSON.stringify(readback)!==JSON.stringify(saved)||!verified.entries.some(e=>e.sequence===value.sequence&&e.bytes===bytes))throw Error("legacy-quarantine-readback");
    return {status:"quarantined",sequence:value.sequence,count:verified.entries.length,bytes:verified.bytes,disposition:saved.disposition};
  }
  async function getLegacyRingCustodyPage(after=0,limit=25,excluded=[]){
    if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>25||!Array.isArray(excluded)||excluded.length>500||new Set(excluded).size!==excluded.length||excluded.some(n=>!Number.isSafeInteger(n)||n<=0))throw Error("legacy-quarantine-page-invalid");
    var db=await open(),tx=db.transaction("metadata","readonly"),done=transactionDone(tx),meta=tx.objectStore("metadata");
    done.catch(function(){});
    try{
      var index=legacyIndex((await requestPromise(meta.get(LEGACY_RING_INDEX)))?.value),rows=[];
      var remaining=index.entries.filter(e=>e.sequence>after&&!excluded.includes(e.sequence));
      for(var e of remaining.slice(0,limit)){
        var v=(await requestPromise(meta.get(legacyKey(e.sequence))))?.value;
        if(v?.schema!==1||v.sequence!==e.sequence||v.bytes!==e.bytes||typeof v.eventJson!=="string"||new TextEncoder().encode(v.eventJson).length!==e.bytes)throw Error("legacy-quarantine-record-invalid");
        rows.push(v);
      }
      await done;return {schema:1,count:index.entries.length,bytes:index.bytes,rows,nextAfter:rows.at(-1)?.sequence??after,complete:remaining.length<=rows.length};
    }catch(e){try{tx.abort()}catch(_){}await done.catch(function(){});throw e;}
  }

  async function verifyLegacyRingCopies(values){
    if(!Array.isArray(values)||values.length>500)throw Error("legacy-ring-invalid");
    var db=await open(),tx=db.transaction("events","readonly"),done=transactionDone(tx),store=tx.objectStore("events");
    done.catch(function(){});
    var verified=0,missing=0,conflicts=0;
    try{
      for(var value of values){
        if(!Number.isSafeInteger(value?.sequence)||value.sequence<=0){conflicts++;continue;}
        var existing=await requestPromise(store.get(value.sequence));
        if(existing===undefined||existing===null)missing++;
        else if(JSON.stringify(existing)!==JSON.stringify(value))conflicts++;
        else verified++;
      }
      await done;return {verified:verified,missing:missing,conflicts:conflicts};
    }catch(error){try{tx.abort()}catch(_){}await done.catch(function(){});throw error;}
  }
  async function putMany(storeName, values) {
    if (!values || !values.length) return 0;
    var db = await open();
    var tx = db.transaction(storeName, "readwrite");
    var store = tx.objectStore(storeName);
    values.forEach(function (value) { store.put(value); });
    await transactionDone(tx);
    return values.length;
  }
  async function getAll(storeName) {
    var db = await open();
    var tx = db.transaction(storeName, "readonly");
    var done = transactionDone(tx);
    var values = await requestPromise(tx.objectStore(storeName).getAll());
    await done;
    return values;
  }
  async function count(storeName) {
    var db = await open();
    var tx = db.transaction(storeName, "readonly");
    var done = transactionDone(tx);
    var result = await requestPromise(tx.objectStore(storeName).count());
    await done;
    return result;
  }
  async function edge(storeName, direction) {
    var db = await open();
    var tx = db.transaction(storeName, "readonly");
    var done = transactionDone(tx);
    var request = tx.objectStore(storeName).openCursor(null, direction);
    var result = await new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result ? request.result.value : null); };
      request.onerror = function () { reject(request.error); };
    });
    await done;
    return result;
  }
  async function getEventsAfter(sequence, limit) {
    var db=await open(),tx=db.transaction("events","readonly"),done=transactionDone(tx),store=tx.objectStore("events"),max=Math.max(1,Math.min(1000,Number(limit)||200)),values=[];
    var request=store.openCursor(IDBKeyRange.lowerBound(Number(sequence)||0,true),"next");
    await new Promise(function(resolve,reject){request.onsuccess=function(){var cursor=request.result;if(!cursor||values.length>=max){resolve();return}values.push(cursor.value);cursor.continue()};request.onerror=function(){reject(request.error||new Error("Event cursor failed"))}});
    await done;return values;
  }
  async function getIncidentWindow(start,end){
    if(!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||start>=end)throw Error("invalid-incident-window");
    var db=await open(),tx=db.transaction("events","readonly"),done=transactionDone(tx),idx=tx.objectStore("events").index("timestamp");
    var range=IDBKeyRange.bound(start,end),values=requestPromise(idx.getAll(range,20001));
    var before=requestPromise(idx.openCursor(IDBKeyRange.upperBound(start,true),"prev"));
    var after=requestPromise(idx.openCursor(IDBKeyRange.lowerBound(end,true),"next"));
    var v=await Promise.all([values,before,after]);await done;
    var rows=v[0].sort(function(a,b){return a.sequence-b.sequence;});
    return {events:rows.slice(0,20000),overflow:rows.length>20000,before:v[1]?.value||null,after:v[2]?.value||null};
  }
  async function getEventBySequence(sequence){var db=await open(),tx=db.transaction("events","readonly"),done=transactionDone(tx);var row=await requestPromise(tx.objectStore("events").get(sequence));await done;return row||null;}
  async function getMetadata(key){
    var db=await open(),tx=db.transaction("metadata","readonly"),done=transactionDone(tx);
    var row=await requestPromise(tx.objectStore("metadata").get(key));await done;return row?.value||null;
  }
  async function getSignalSegments(sessionId, limit) {
    var db = await open();
    var tx = db.transaction("signalSegments", "readonly");
    var done = transactionDone(tx);
    var index = tx.objectStore("signalSegments").index("sessionId");
    var request = index.getAll(IDBKeyRange.only(sessionId));
    var values = await requestPromise(request);
    await done;
    var max = Math.max(1, Math.min(1000, Number(limit) || 200));
    values.sort(function (a, b) {
      var at = Date.parse(a && a.timestamp || 0), bt = Date.parse(b && b.timestamp || 0);
      if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at - bt;
      return String(a && a.id || "").localeCompare(String(b && b.id || ""));
    });
    return values.slice(-max);
  }
  async function deleteSignalSession(sessionId) {
    var db = await open();
    var tx = db.transaction("signalSegments", "readwrite");
    var done = transactionDone(tx);
    var index = tx.objectStore("signalSegments").index("sessionId");
    var request = index.openCursor(IDBKeyRange.only(sessionId));
    await new Promise(function (resolve, reject) {
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor) { resolve(); return; }
        cursor.delete();
        cursor.continue();
      };
      request.onerror = function () { reject(request.error); };
    });
    await done;
  }
  async function deleteBefore(storeName, indexName, cutoffIso) {
    if(storeName==="events")throw Error("event-retention-requires-proof");
    var db = await open();
    var tx = db.transaction(storeName, "readwrite");
    var done = transactionDone(tx);
    var index = tx.objectStore(storeName).index(indexName);
    var request = index.openCursor(IDBKeyRange.upperBound(cutoffIso, true));
    var deleted = 0;
    await new Promise(function (resolve, reject) {
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor) { resolve(); return; }
        cursor.delete(); deleted += 1;
        cursor.continue();
      };
      request.onerror = function () { reject(request.error); };
    });
    await done;
    return deleted;
  }
  async function trimSignalSegments(maxSegments) {
    var total = await count("signalSegments");
    var excess = Math.max(0, total - Math.max(1000, Number(maxSegments) || 100000));
    if (!excess) return 0;
    var db = await open();
    var tx = db.transaction("signalSegments", "readwrite");
    var done = transactionDone(tx);
    var request = tx.objectStore("signalSegments").openCursor();
    var deleted = 0;
    await new Promise(function (resolve, reject) {
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor || deleted >= excess) { resolve(); return; }
        cursor.delete(); deleted += 1; cursor.continue();
      };
      request.onerror = function () { reject(request.error); };
    });
    await done;
    return deleted;
  }
  // Retention evidence is scoped to the original event identity and the verified
  // projection receipt. It is not a claim that Drive preserves every raw field.
  function retentionProofKey(stream,seq){return "retention-proof/v1/"+stream+"/"+seq;}
  function validStream(stream){return /^stream-[a-f0-9-]{36}$/i.test(stream||"");}
  function validDigest(value){return /^[a-f0-9]{64}$/i.test(value||"");}
  function validEventId(value){return typeof value==="string"&&value.length>0&&value.length<=128;}
  async function recordProjectionMembership(payload,receipt){
    var proof=receipt?.membership,stream=payload?.streamId,events=payload?.events;
    if(!validStream(stream)||receipt?.verified!==true||!validDigest(receipt.sha256)||
       typeof receipt.fileId!=="string"||!receipt.fileId||receipt.batchId!==payload.batchId||
       !proof||proof.schema!==1||proof.streamId!==stream||proof.batchId!==payload.batchId||
       proof.projectionSha256!==receipt.sha256||!Array.isArray(events)||!events.length||events.length>200||
       !Array.isArray(proof.sequences)||proof.sequences.length!==events.length||
       events.some((row,i)=>!Number.isSafeInteger(row?.sequence)||row.sequence<=0||row.sequence!==proof.sequences[i]||(i&&row.sequence<=events[i-1].sequence)))throw Error("retention-proof-invalid");
    var db=await open(),tx=db.transaction("metadata","readwrite"),done=transactionDone(tx),store=tx.objectStore("metadata");
    done.catch(function(){});
    var recorded=0,unbound=0;
    try{
      for(var row of events){
        if(!validEventId(row.id)||!Number.isFinite(Date.parse(row.timestamp))){unbound++;continue;}
        var key=retentionProofKey(stream,row.sequence),value={schema:1,streamId:stream,sequence:row.sequence,eventId:row.id,eventTimestamp:row.timestamp,batchId:payload.batchId,fileId:receipt.fileId,sha256:receipt.sha256};
        var existing=await requestPromise(store.get(key));
        if(existing){if(JSON.stringify(existing.value)!==JSON.stringify(value))throw Error("retention-proof-conflict");}
        else await requestPromise(store.add({key:key,value:value}));
        recorded++;
      }
      await done;return {recorded:recorded,unbound:unbound};
    }catch(error){try{tx.abort()}catch(_){}await done.catch(function(){});throw error;}
  }
  async function retentionFence(){
    try{
      var stored=await chrome.storage.local.get(["signalObservationSyncState","effectifEvents","effectifEventSequence"]),s=stored.signalObservationSyncState||{},ring=stored.effectifEvents,high=stored.effectifEventSequence;
      var ack=s.destination==="google-drive"&&validStream(s.streamId)&&Number.isSafeInteger(s.ackedSequence)&&s.ackedSequence>0&&typeof s.lastDriveFileId==="string"&&s.lastDriveFileId&&validDigest(s.lastDriveSha256)?s.ackedSequence:0;
      if(!Array.isArray(ring)||ring.length>500||!Number.isSafeInteger(high)||high<0||(!ring.length&&high!==0)||ring.some((e,i)=>!Number.isSafeInteger(e?.sequence)||e.sequence<=0||(i&&e.sequence<=ring[i-1].sequence))||(ring.length&&ring[ring.length-1].sequence!==high)){
        return {status:"RING_UNKNOWN",ack:ack,maxSequence:0,stream:s.streamId||null,firstRingSequence:null};
      }
      var floor=ring.length?ring[0].sequence:1;
      return {status:ack>0?"FENCED":"NO_VERIFIED_CURSOR",ack:ack,maxSequence:Math.min(ack,floor-1),stream:s.streamId||null,firstRingSequence:ring.length?floor:null};
    }catch(_){return {status:"STORAGE_UNAVAILABLE",ack:0,maxSequence:0,stream:null,firstRingSequence:null};}
  }
  function proofMatches(value,row,stream){
    return value?.schema===1&&value.streamId===stream&&value.sequence===row.sequence&&validEventId(row.id)&&value.eventId===row.id&&value.eventTimestamp===row.timestamp&&typeof value.batchId==="string"&&!!value.batchId&&typeof value.fileId==="string"&&!!value.fileId&&validDigest(value.sha256);
  }
  // Keep each events/metadata write transaction bounded. Maintenance is hourly;
  // the 128-row chunk is a measured candidate, not a latency SLA. The snapshot
  // of the ring's lower fence stays conservative while the recorder advances.
  // Re-read only the unfinished-incident journal between chunks. A new journal
  // can narrow the cutoff, never expand it within a maintenance pass.
  var RETENTION_CHUNK_ROWS=128,pruneFlight=null;
  async function narrowIncidentProtection(fence){
    try{
      var journal=(await chrome.storage.local.get(["siMissedCallJournalV1"])).siMissedCallJournalV1;
      if(journal&&(!journal.notices||journal.schema!==1))throw Error("invalid-missed-call-journal");
      for(var n of Object.values(journal?.notices||{})){
        if(n.confirmed&&!n.archiveReceipt){
          var times=[Date.parse(n.firstObservedAt),Date.parse(n.payload?.contextWindowStartAt)];
          for(var time of times)if(Number.isFinite(time)){
            var start=new Date(time-120000).toISOString();if(start<fence.protect)fence.protect=start;
          }
        }
      }
      return true;
    }catch(_){fence.maxSequence=0;fence.status="JOURNAL_UNKNOWN";return false;}
  }
  async function deleteVerifiedChunk(fence,cutoff,limit,byTime,resume){
    var result={deleted:0,deferred:0,examined:0,resume:resume,more:false};
    if(fence.maxSequence<=0||limit<=0)return result;
    var upper=byTime?cutoff:fence.maxSequence;
    if(resume&&(byTime?indexedDB.cmp(resume.key,upper)>=0:indexedDB.cmp(resume.primary,upper)>=0))return result;
    var range=resume?IDBKeyRange.bound(byTime?resume.key:resume.primary,upper,!byTime,byTime):IDBKeyRange.upperBound(upper,byTime);
    var db=await open(),tx=db.transaction(["events","metadata"],"readwrite"),done=transactionDone(tx),store=tx.objectStore("events"),meta=tx.objectStore("metadata");
    done.catch(function(){});
    try{
      var request=byTime?store.index("timestamp").openCursor(range):store.openCursor(range);
      await new Promise(function(resolve,reject){
        request.onerror=function(){reject(request.error||Error("retention-cursor-failed"));};
        request.onsuccess=function(){
          var cursor=request.result;if(!cursor){resolve();return;}
          // Inclusive timestamp boundary; use primary key to resume within ties.
          // Previously deleted rows need not still exist for continuePrimaryKey.
          if(byTime&&resume&&indexedDB.cmp(cursor.key,resume.key)===0){
            var order=indexedDB.cmp(cursor.primaryKey,resume.primary);
            if(order<0){cursor.continuePrimaryKey(resume.key,resume.primary);return;}
            if(order===0){cursor.continue();return;}
          }
          var row=cursor.value;
          result.examined++;result.resume={key:cursor.key,primary:cursor.primaryKey};
          function next(){
            if(result.deleted>=limit||result.examined>=RETENTION_CHUNK_ROWS){
              result.more=result.deleted<limit;resolve();
            }else cursor.continue();
          }
          if(!Number.isSafeInteger(row?.sequence)||row.sequence<=0||row.sequence>fence.maxSequence||(cutoff&&!(row.timestamp<cutoff))){next();return;}
          var key=retentionProofKey(fence.stream,row.sequence),p=meta.get(key);
          p.onerror=function(){reject(p.error||Error("retention-proof-read-failed"));};
          p.onsuccess=function(){
            try{if(proofMatches(p.result?.value,row,fence.stream)){cursor.delete();meta.delete(key);result.deleted++;}else result.deferred++;next();}
            catch(error){reject(error);}
          };
        };
      });
      await done;return result;
    }catch(error){try{tx.abort()}catch(_){}await done.catch(function(){});throw error;}
  }
  async function deleteVerifiedEvents(fence,cutoff,limit,byTime){
    var deleted=0,deferred=0,resume=null,first=true;
    while(fence.maxSequence>0&&deleted<limit){
      if(!first&&!(await narrowIncidentProtection(fence)))break;
      first=false;
      var guardedCutoff=cutoff<fence.protect?cutoff:fence.protect;
      var batch=await deleteVerifiedChunk(fence,guardedCutoff,limit-deleted,byTime,resume);
      deleted+=batch.deleted;deferred+=batch.deferred;
      if(!batch.more||!batch.examined)break;
      resume=batch.resume;
      // transactionDone has released the write locks before the next journal
      // read and transaction. Already queued ingestion may run between chunks.
    }
    return {deleted:deleted,deferred:deferred};
  }
  async function pruneInternal(options) {
    options=options||{};
    var days=Math.max(7,Number(options.retentionDays)||180);
    var cutoff=new Date(Date.now()-days*86400000).toISOString();
    var fence=await retentionFence();
    fence.protect=new Date(Date.now()-600000).toISOString();
    await narrowIncidentProtection(fence);
    if(cutoff>fence.protect)cutoff=fence.protect;
    var expired=await deleteVerifiedEvents(fence,cutoff,Number.MAX_SAFE_INTEGER,true);
    if(cutoff>fence.protect)cutoff=fence.protect;
    var expiredSnapshots=await deleteBefore("snapshots","capturedAt",cutoff);
    var expiredSignalSegments=await deleteBefore("signalSegments","timestamp",cutoff);
    var total=await count("events"),excess=Math.max(0,total-Math.max(1000,Number(options.maxEvents)||250000));
    if(excess&&fence.maxSequence>0)await narrowIncidentProtection(fence);
    var trimmed=await deleteVerifiedEvents(fence,fence.protect,excess,false);
    var excessSignalSegments=await trimSignalSegments(options.maxSignalSegments||100000);
    return {
      cutoff:cutoff,
      retentionAckedSequence:fence.maxSequence,
      retentionRemoteCursor:fence.ack,
      retentionFenceStatus:fence.status,
      retentionFirstRingSequence:fence.firstRingSequence,
      retentionDeferredExpired:expired.deferred,
      retentionDeferredExcess:trimmed.deferred,
      expiredEvents:expired.deleted,
      expiredSnapshots:expiredSnapshots,
      expiredSignalSegments:expiredSignalSegments,
      excessEvents:trimmed.deleted,
      excessSignalSegments:excessSignalSegments
    };
  }
  function prune(options){
    if(pruneFlight)return pruneFlight;
    var run=pruneInternal(options);pruneFlight=run;
    run.finally(function(){if(pruneFlight===run)pruneFlight=null;}).catch(function(){});
    return run;
  }
  async function stats() {
    var results = await Promise.all([
      count("events"),
      count("snapshots"),
      count("signalSegments"),
      edge("events", "next"),
      edge("events", "prev")
    ]);
    var estimate = null;
    try { estimate = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (_) {}
    return {
      database: DB_NAME,
      events: results[0],
      snapshots: results[1],
      signalSegments: results[2],
      oldestEventAt: results[3] && results[3].timestamp || null,
      newestEventAt: results[4] && results[4].timestamp || null,
      usageBytes: estimate && estimate.usage || null,
      quotaBytes: estimate && estimate.quota || null
    };
  }
  async function getLatest(storeName, indexName) {
    var db=await open(),tx=db.transaction(storeName,"readonly"),done=transactionDone(tx),store=tx.objectStore(storeName),result=null;
    var request=indexName?store.index(indexName).openCursor(null,"prev"):store.openCursor(null,"prev");
    await new Promise(function(resolve,reject){request.onsuccess=function(){result=request.result?request.result.value:null;resolve()};request.onerror=function(){reject(request.error)}});await done;return result;
  }
  async function clear() {
    var db = await open();
    var tx = db.transaction(["events", "snapshots", "signalSegments", "metadata"], "readwrite");
    tx.objectStore("events").clear();
    tx.objectStore("snapshots").clear();
    tx.objectStore("signalSegments").clear();
    tx.objectStore("metadata").clear();
    await transactionDone(tx);
  }

  global.KhoraTelemetryDB = {
    open: open,
    putEvent: function (event) { return put("events", event); },
    putEvents: function (events) { return putMany("events", events); },
    getEvents: function () { return getAll("events"); },
    getEventsAfter: getEventsAfter,
    getIncidentWindow: getIncidentWindow,
    getEventBySequence: getEventBySequence,
    ensureEventCopy: ensureEventCopy,
    preserveLegacyRingCopy: preserveLegacyRingCopy,
    getLegacyRingCustodyPage: getLegacyRingCustodyPage,
    verifyLegacyRingCopies: verifyLegacyRingCopies,
    recordProjectionMembership: recordProjectionMembership,
    getMetadata: getMetadata,
    putSnapshot: function (snapshot) { return put("snapshots", snapshot); },
    getSnapshots: function () { return getAll("snapshots"); },
    putSignalSegment: function (segment) { return put("signalSegments", segment); },
    getSignalSegments: getSignalSegments,
    getAllSignalSegments: function () { return getAll("signalSegments"); },
    clearSignalSession: deleteSignalSession,
    putMetadata: function (key, value) { return put("metadata", { key: key, value: value, updatedAt: new Date().toISOString() }); },
    stats: stats,
    getLatest: getLatest,
    prune: prune,
    clear: clear
  };
})(typeof self !== "undefined" ? self : window);