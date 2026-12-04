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
  async function ensureEventCopy(value) {
    if(!value||!Number.isSafeInteger(value.sequence)||value.sequence<=0)throw Error("invalid-ring-event");
    var db=await open(),tx=db.transaction("events","readwrite"),done=transactionDone(tx),store=tx.objectStore("events");
    done.catch(function(){});
    try{
      var existing=await requestPromise(store.get(value.sequence));
      if(existing!==undefined&&existing!==null){
        if(JSON.stringify(existing)!==JSON.stringify(value))throw Error("ring-event-identity-conflict");
        await done;return {status:"present"};
      }
      await requestPromise(store.add(value));await done;return {status:"restored"};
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
  async function deleteBefore(storeName, indexName, cutoffIso, maxSequence) {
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
        if(storeName!=="events"||(Number.isSafeInteger(cursor.value.sequence)&&cursor.value.sequence<=maxSequence)){cursor.delete(); deleted += 1;}
        cursor.continue();
      };
      request.onerror = function () { reject(request.error); };
    });
    await done;
    return deleted;
  }
  async function trimEvents(maxEvents, maxSequence, protectedSince) {
    var total = await count("events");
    var excess = Math.max(0, total - Math.max(1000, Number(maxEvents) || 250000));
    if (!excess || maxSequence<=0) return 0;
    var db = await open();
    var tx = db.transaction("events", "readwrite");
    var done = transactionDone(tx);
    var request = tx.objectStore("events").openCursor(IDBKeyRange.upperBound(maxSequence));
    var deleted = 0;
    await new Promise(function (resolve, reject) {
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor || deleted >= excess) { resolve(); return; }
        if(!protectedSince||cursor.value.timestamp<protectedSince){cursor.delete(); deleted += 1;}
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
  async function confirmedEventCursor(){
    try{
      var s=(await chrome.storage.local.get(["signalObservationSyncState"])).signalObservationSyncState||{};
      return s.destination==="google-drive"&&Number.isSafeInteger(s.ackedSequence)&&s.ackedSequence>0&&typeof s.lastDriveFileId==="string"&&s.lastDriveFileId&&/^[a-f0-9]{64}$/i.test(s.lastDriveSha256||"")?s.ackedSequence:0;
    }catch(_){return 0;}
  }
  async function prune(options) {
    options = options || {};
    var days = Math.max(7, Number(options.retentionDays) || 180);
    var cutoff = new Date(Date.now() - days * 86400000).toISOString();
    // Retention is permitted only below the last durable, verified Drive ACK.
    var maxSequence=await confirmedEventCursor();
    // Preserve the rolling pre-incident window plus every unfinished dossier.
    var protect=new Date(Date.now()-600000).toISOString();
    try{var journal=(await chrome.storage.local.get(["siMissedCallJournalV1"])).siMissedCallJournalV1;
      if(journal&&(!journal.notices||journal.schema!==1))maxSequence=0;
      for(var n of Object.values(journal?.notices||{})){if(n.confirmed&&!n.archiveReceipt){var times=[Date.parse(n.firstObservedAt),Date.parse(n.payload?.contextWindowStartAt)];for(var time of times){if(Number.isFinite(time)){var start=new Date(time-120000).toISOString();if(start<protect)protect=start;}}}}
    }catch(_){maxSequence=0;}
    if(cutoff>protect)cutoff=protect;
    var expiredEvents = maxSequence>0?await deleteBefore("events", "timestamp", cutoff,maxSequence):0;
    var expiredSnapshots = await deleteBefore("snapshots", "capturedAt", cutoff);
    var expiredSignalSegments = await deleteBefore("signalSegments", "timestamp", cutoff);
    var excessEvents = await trimEvents(options.maxEvents || 250000,maxSequence,protect);
    var excessSignalSegments = await trimSignalSegments(options.maxSignalSegments || 100000);
    return {
      cutoff: cutoff,
      retentionAckedSequence: maxSequence,
      expiredEvents: expiredEvents,
      expiredSnapshots: expiredSnapshots,
      expiredSignalSegments: expiredSignalSegments,
      excessEvents: excessEvents,
      excessSignalSegments: excessSignalSegments
    };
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