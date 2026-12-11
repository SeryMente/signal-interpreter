/* Presence authorization is ephemeral: storage preferences never arm the guard. */
(function (root) {
  "use strict";
  var SESSION_KEY = "signalPresenceGuardSession";
  var armed = false, generation = 0, threshold = 0, lastContinuityAt = Date.now();
  var consumed = new Set(), busy = false, activeLease = null, pendingAuthIdentity=null, armIdentity=null;
  var deferredOffline = null;
  // A cold fallback is bounded independently of the preventative proof TTL.
  // The target is a 250ms complete path, not a 1000ms acceptance allowance.
  var COLD_AUTH_BUDGET_MS = 180, coldRawPending = 0, coldAuthTabId = null;
  var coldAuthStats = { starts:0, timeouts:0, quarantined:0, lastElapsedMs:null };
  function monotonicAuthClock() { return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now(); }
  function coldAuthTimeout() { return { ok:false,error:"authorization-verification-timeout",state:snapshot() }; }
  function coldIdleState(seconds) {
    return new Promise(function(resolve){
      if(!chrome.idle||!chrome.idle.queryState){resolve({state:"unavailable",error:"idle-api-unavailable"});return;}
      try{chrome.idle.queryState(seconds,function(state){
        if(chrome.runtime&&chrome.runtime.lastError){resolve({state:"unavailable",error:"query-error"});return;}
        resolve(state==="active"||state==="idle"||state==="locked"?{state:state,error:null}:{state:"unavailable",error:"unexpected-query-state"});
      });}catch(_){resolve({state:"unavailable",error:"query-exception"});}
    });
  }
  function boundedColdChecks(sender, seconds, started, monoStarted, repairSender, trace) {
    var timer=null;
    function read(fn,key) {
      coldRawPending++;
      return Promise.resolve().then(function(){if(trace)trace[key+"StartMs"]=Math.max(0,monotonicAuthClock()-monoStarted);return fn();}).then(function(v){if(trace){trace[key+"EndMs"]=Math.max(0,monotonicAuthClock()-monoStarted);trace[key+"Status"]=key==="document"?v:"RETURNED";}return v;},function(e){if(trace){trace[key+"EndMs"]=Math.max(0,monotonicAuthClock()-monoStarted);trace[key+"Status"]="API_ERROR";}throw e;}).finally(function(){coldRawPending--;});
    }
    if(trace){trace.budgetMs=COLD_AUTH_BUDGET_MS;trace.pendingAtStart=coldRawPending;}
    var raw=Promise.all([
      read(function(){return chrome.storage.local.get(["signalLabLock","effectifConfig"]);},"storage"),
      read(function(){return coldIdleState(seconds);},"idle"),
      read(function(){return chrome.tabs.query({url:"https://app.cloudinterpreter.com/call/*"});},"activeCalls"),
      read(function(){return chrome.tabs.get(sender.tab.id);},"tab"),
      ...(repairSender ? [read(function(){return pinnedProfileDocument(sender);},"document")] : [])
    ]);
    var remaining=COLD_AUTH_BUDGET_MS-Math.max(0,Date.now()-started,monotonicAuthClock()-monoStarted);
    var deadline=new Promise(function(resolve){if(trace)trace.deadlineScheduledMs=Math.max(0,monotonicAuthClock()-monoStarted)+Math.max(0,remaining);timer=setTimeout(function(){if(trace)trace.deadlineFiredMs=Math.max(0,monotonicAuthClock()-monoStarted);resolve(null);},Math.max(0,remaining));});
    return Promise.race([raw,deadline]).then(function(v){if(trace){trace.outcome=v?"RETURNED":"DEADLINE_EXCEEDED";trace.pendingAtDecision=coldRawPending;}return v;},function(e){if(trace){trace.outcome="API_ERROR";trace.pendingAtDecision=coldRawPending;}throw e;}).finally(function(){clearTimeout(timer);});
  }
  var sessionWriteQueue = Promise.resolve(), startupReady = Promise.resolve();
  var configWriteQueue = Promise.resolve(), policyQueue = Promise.resolve();
  var presencePublishQueue = Promise.resolve();
  var observationPending = false, observationDirty = false;
  var activeRestores = 0;
  var authStartupWait=null,authStartupSource=null;
  function waitAuthStartup() {
    if(!activeRestores)return startupReady.then(function(){return !activeRestores;},function(){return false;});
    var source=startupReady;
    if(authStartupSource===source&&authStartupWait)return authStartupWait;
    authStartupSource=source;
    var timer=null;
    var bounded=Promise.race([source.then(function(){return !activeRestores;},function(){return false;}),
      new Promise(function(resolve){timer=setTimeout(function(){resolve(false);},COLD_AUTH_BUDGET_MS);})])
      .finally(function(){clearTimeout(timer);});
    authStartupWait=bounded;
    return bounded;
  }
  // Prepared proofs remain in the service worker only. They are never restored from disk.
  // Bound the age from the START of the browser checks, not their completion.
  var PREPARED_TTL_MS = 1000, PREPARED_MIN_REMAINING_MS = 120;
  var preparedProof = null, prepareFlight = null, prepareRevision = 0, preparationEnabled = false;
  var prepareRawPending=0,prepareFlightStartedAt=null,preflightStats={starts:0,completed:0,timeouts:0,hits:0,misses:0,invalidations:0,outcome:"UNKNOWN",invalidation:null,completedAt:null,storageMs:null,idleMs:null,tabsMs:null,lastTickAt:null,timerGapMs:null};
  function writeConfig(patch, extra) {
    var work = configWriteQueue.then(async function () {
      var current = (await chrome.storage.local.get(["effectifConfig"])).effectifConfig || {};
      var delta = typeof patch === "function" ? patch(current) : patch;
      if (delta === null) return null;
      var next = Object.assign({}, current, delta || {});
      await chrome.storage.local.set(Object.assign({}, extra || {}, { effectifConfig: next }));
      return next;
    });
    configWriteQueue = work.catch(function () {});
    return work;
  }
  // Generic preferences may never overwrite the authorization policy.
  function writePreferences(patch, extra) {
    return writeConfig(function (current) {
      var delta = Object.assign({}, typeof patch === "function" ? patch(current) : patch);
      delete delta.autoAnswerEnabled;
      delete delta.presenceIdleSeconds;
      return delta;
    }, extra);
  }
  function policyOperation(fn) {
    var work = policyQueue.then(fn);
    policyQueue = work.catch(function () {});
    return work;
  }
  async function persistArm(result, seconds) {
    if (!result.ok) return result;
    var epoch = result.state.generation;
    try {
      var committed = await writeConfig(function () {
        return armed && generation === epoch ? { autoAnswerEnabled: true, presenceIdleSeconds: seconds } : null;
      });
      if (!committed || !armed || generation !== epoch) return { ok: false, error: "presence-state-changed", state: snapshot() };
      return { ok: true, state: snapshot(), autoAnswerEnabled: true };
    } catch (_) {
      if (armed && generation === epoch) disarm("configuration-persistence-unavailable");
      return { ok: false, error: "configuration-persistence-unavailable", state: snapshot() };
    }
  }
  async function pausePolicy() {
    var paused = disarm("manual-pause");
    await writeConfig({ autoAnswerEnabled: false });
    return { ok: true, state: paused, autoAnswerEnabled: false };
  }
  async function changeIdlePolicy(seconds) {
    if (!allowedSeconds.includes(seconds)) return { ok: false, error: "choose-idle-limit", state: snapshot() };
    var stored = await chrome.storage.local.get(["effectifConfig", "signalLabLock"]);
    if (stored.signalLabLock === true) return { ok: false, error: "laboratory-lock", state: snapshot() };
    var cfg = stored.effectifConfig || {};
    if (Number(cfg.presenceIdleSeconds) === seconds)
      return { ok: true, unchanged: true, state: snapshot(), idleSeconds: seconds, autoAnswerEnabled: cfg.autoAnswerEnabled === true && armed };
    var changed = disarm("idle-limit-changed-confirm-again");
    await writeConfig({ autoAnswerEnabled: false, presenceIdleSeconds: seconds });
    return { ok: true, confirmationRequired: true, state: changed, idleSeconds: seconds, autoAnswerEnabled: false };
  }
  var popupPreferenceKeys = ["observationEnabled","networkTelemetryEnabled","performanceTelemetryEnabled","interactionTelemetryEnabled","telemetryRetentionDays","telemetryMaxEvents","telemetryHeartbeatSeconds","overlayEnabled","overlaysGlobalEnabled","quickAutoAnswerWidgetEnabled","volume"];
  var overlayPreferenceKeys = ["overlayMinimized","overlayCompact","earningsDisplayCurrency"];
  async function handlePreferencePatch(message, sender) {
    var keys = popup(sender) ? popupPreferenceKeys : releaseSender(sender) ? overlayPreferenceKeys : null;
    if (!keys) return { ok: false, error: "sender-not-authorized" };
    var patch = message.patch;
    if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
        !Object.keys(patch).length || Object.keys(patch).some(function (key) {
          return !keys.includes(key) || !["boolean","number","string"].includes(typeof patch[key]);
        })) return { ok: false, error: "invalid-preference-patch" };
    await writePreferences(patch);
    return { ok: true };
  }
  var lastPresenceCheck = { state: "unknown", trigger: "startup", checkedAt: null, error: null };
  var RESTORE_RETRY_ALARM = "signal-presence-restore-retry";
  var restoreRetryPending = false;
  var PROFILE = "https://app.cloudinterpreter.com/profile/cmu2wuz1v0uwr07adbzb9djfz";
  var KEY = "signalPresenceGuard";
  var reason = "confirmation-required";
  var allowedSeconds = [60, 180, 300, 600];
  function snapshot() { return { armed: armed && !deferredOffline, generation: generation, armIdentity:armIdentity, idleSeconds: threshold, reason: deferredOffline ? "call-handoff-pending" : reason, handoffPending:!!deferredOffline, lastPresenceCheck: Object.assign({}, lastPresenceCheck) }; }
  function updatePresenceCheck(result, trigger) {
    lastPresenceCheck = {
      state: result && result.state || "unavailable",
      trigger: String(trigger || "unknown").slice(0, 60),
      checkedAt: new Date().toISOString(),
      error: result && result.error ? String(result.error).slice(0, 120) : null
    };
  }
  function recordPresenceCheck(result, trigger) {
    updatePresenceCheck(result, trigger);
    return publish();
  }
  function clearRestoreRetry() {
    restoreRetryPending = false;
    try {
      if (chrome.alarms && chrome.alarms.clear) {
        var cleared = chrome.alarms.clear(RESTORE_RETRY_ALARM);
        if (cleared && typeof cleared.catch === "function") cleared.catch(function () {});
      }
    } catch (_) {}
  }
  function scheduleRestoreRetry() {
    if (restoreRetryPending) return;
    restoreRetryPending = true;
    try {
      if (chrome.alarms && chrome.alarms.create) {
        chrome.alarms.create(RESTORE_RETRY_ALARM, { when: Date.now() + 30000 });
        return;
      }
    } catch (_) {}
    setTimeout(function () {
      restoreRetryPending = false;
      if (!activeRestores) startupReady = restorePresenceSession();
    }, 30000);
  }
  function publish() {
    // Only arm state, never input, captions or desktop content, is persisted locally.
    var work = presencePublishQueue.then(function () {
      return chrome.storage.local.set({ signalPresenceGuard: snapshot() });
    });
    presencePublishQueue = work.catch(function () {});
    return presencePublishQueue;
  }
  // Coalesce observation writes without making authorization wait on local storage.
  function scheduleObservationPublish() {
    observationDirty = true;
    if (observationPending) return;
    observationPending = true;
    (async function () {
      while (observationDirty) {
        observationDirty = false;
        await publish();
      }
    })().catch(function () {}).finally(function () {
      observationPending = false;
      if (observationDirty) scheduleObservationPublish();
    });
  }
  function queueSessionWrite(task) {
    var next = sessionWriteQueue.then(task);
    sessionWriteQueue = next.catch(function () {});
    return next;
  }
  function clearSessionArm() {
    if (!chrome.storage.session || !chrome.storage.session.remove) return Promise.resolve();
    return queueSessionWrite(function () { return chrome.storage.session.remove(SESSION_KEY); });
  }
  function saveSessionArm() {
    if (!chrome.storage.session || !chrome.storage.session.set) return Promise.reject(new Error("session-storage-unavailable"));
    var saved = {
      version: 1, explicit: true, armed: true, extensionId: chrome.runtime.id,
      generation: generation, armIdentity:armIdentity, idleSeconds: threshold, armedAt: Date.now()
    };
    return queueSessionWrite(function () {
      var patch = {}; patch[SESSION_KEY] = saved;
      return chrome.storage.session.set(patch);
    });
  }
  function notifyLeaseRevoked(lease, why, isDisarmed) {
    if (!lease || !chrome.tabs || typeof chrome.tabs.sendMessage !== "function") return;
    try {
      Promise.resolve(chrome.tabs.sendMessage(lease.tabId, {
        type: "SIGNAL_PRESENCE_REVOKED", requestId: lease.requestId,
        generation: generation, armIdentity:lease.armIdentity, reason: why, disarmed: isDisarmed
      }, { frameId: 0 })).catch(function () {});
    } catch (_) {}
  }
  function invalidatePrepared(why, revoke, removedTabId) {
    preparedProof = null;
    prepareRevision++;
    preflightStats.invalidations++;preflightStats.invalidation=why||"unknown";
    // Do not free an outstanding reservation: a prior click may already be in transit.
    if (revoke && activeLease && activeLease.invalidated) activeLease.retryTabRemoval=false;
    if (revoke && activeLease && !activeLease.invalidated) {
      activeLease.retryTabRemoval=why==="tab-removed"&&Number.isSafeInteger(removedTabId)&&removedTabId>=0&&removedTabId!==activeLease.tabId&&!activeLease.validated&&!activeLease.validating;
      activeLease.invalidated = true;
      notifyLeaseRevoked(activeLease, why || "prepared-state-invalidated", false);
    }
  }
  function isPotentialCallUrl(raw) {
    try {
      var u = new URL(String(raw || ""));
      return u.origin === "https://app.cloudinterpreter.com" && /^\/call(?:\/|$)/.test(u.pathname);
    } catch (_) { return false; }
  }
  function preparedFor(sender) {
    var p = preparedProof, now = Date.now();
    if (!preparationEnabled || !p || !armed || activeRestores ||
        p.generation !== generation || p.revision !== prepareRevision || p.threshold !== threshold ||
        now < p.startedAt || p.expiresAt - now < PREPARED_MIN_REMAINING_MS ||
        !p.tabIds.has(sender.tab.id) ||
        (sender.tab.pendingUrl && !isAuthorizedProfileUrl(sender.tab.pendingUrl))) return null;
    return p;
  }
  function preflightClock(){return typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():Date.now();}
  function preflightMeta(tabId){
    var now=Date.now(),p=preparedProof,age=p?now-p.startedAt:null,remaining=p?p.expiresAt-now:null;
    var valid=!!(preparationEnabled&&armed&&!activeRestores&&!busy&&!activeLease&&p&&p.generation===generation&&p.revision===prepareRevision&&p.threshold===threshold&&age>=0&&remaining>=PREPARED_MIN_REMAINING_MS&&p.tabIds.has(tabId));
    return {coldAuthPending:coldRawPending,coldAuthStarts:coldAuthStats.starts,coldAuthTimeouts:coldAuthStats.timeouts,coldAuthQuarantined:coldAuthStats.quarantined,coldAuthLastElapsedMs:coldAuthStats.lastElapsedMs,preflightState:!armed?"DISARMED":!preparationEnabled?"UNAVAILABLE":valid?"FRESH":prepareRawPending?"PENDING_OR_QUARANTINED":p?"STALE":"UNKNOWN",
      preflightValid:valid,preflightAgeMs:age>=0&&age!==null?age:null,preflightRemainingMs:remaining>=0&&remaining!==null?remaining:null,
      preflightGeneration:generation,preflightRevision:prepareRevision,preflightArmed:armed,preflightBusy:busy||!!activeLease||!!activeRestores,
      preflightFlightAgeMs:prepareFlightStartedAt!==null?Math.max(0,now-prepareFlightStartedAt):null,preflightRawPending:prepareRawPending,
      preflightStarts:preflightStats.starts,preflightCompleted:preflightStats.completed,preflightTimeouts:preflightStats.timeouts,preflightHits:preflightStats.hits,preflightMisses:preflightStats.misses,preflightInvalidations:preflightStats.invalidations,
      preflightLastOutcome:preflightStats.outcome,preflightLastInvalidation:preflightStats.invalidation,preflightLastCompletionAgeMs:preflightStats.completedAt===null?null:now>=preflightStats.completedAt?now-preflightStats.completedAt:null,
      preflightStorageMs:preflightStats.storageMs,preflightIdleMs:preflightStats.idleMs,preflightTabsMs:preflightStats.tabsMs,preflightTimerGapMs:preflightStats.timerGapMs,preflightWorkerOriginMs:typeof performance!=="undefined"&&Number.isFinite(performance.timeOrigin)?performance.timeOrigin:null};
  }
  function refreshPrepared() {
    var tick=Date.now();
    preflightStats.timerGapMs=preflightStats.lastTickAt===null||tick<preflightStats.lastTickAt?null:tick-preflightStats.lastTickAt;
    preflightStats.lastTickAt=tick;
    if (!preparationEnabled || !armed || deferredOffline || activeRestores || busy || prepareFlight || prepareRawPending) return;
    if (activeLease && Date.now() >= activeLease.expiresAt) activeLease = null;
    if (activeLease) return;
    var epoch = generation, revision = prepareRevision, seconds = threshold, startedAt = Date.now();
    var times={},deadline=null,timeout=false;
    prepareFlightStartedAt=startedAt;preflightStats.starts++;preflightStats.outcome="RUNNING";
    function measured(name,fn){
      var start=preflightClock();prepareRawPending++;
      return Promise.resolve().then(fn).finally(function(){times[name]=Math.max(0,preflightClock()-start);prepareRawPending--;});
    }
    // Each unresolved browser operation remains quarantined. Late results cannot create a proof.
    var raw=Promise.all([
      measured("storageMs",function(){return chrome.storage.local.get(["signalLabLock","effectifConfig"]);}),
      measured("idleMs",function(){return idleState(seconds);}),
      measured("tabsMs",function(){return chrome.tabs.query({});})
    ]);
    var bounded=Promise.race([raw,new Promise(function(resolve,reject){deadline=setTimeout(function(){timeout=true;reject(new Error("prepared-check-timeout"));},PREPARED_TTL_MS);})]);
    var work=bounded.then(function(checks){
      if (!armed || activeRestores || generation !== epoch || prepareRevision !== revision || threshold !== seconds){preflightStats.outcome="INVALIDATED";return;}
      var values = checks[0], presence = checks[1], tabs = checks[2], now = Date.now();
      if (presence.state === "idle" || presence.state === "locked") {
        preflightStats.outcome="INELIGIBLE";disarm(presence.state === "idle" ? "idle-confirm-again" : "locked-confirm-again");return;
      }
      if (!values || values.signalLabLock === true || !values.effectifConfig ||
          values.effectifConfig.autoAnswerEnabled !== true ||
          Number(values.effectifConfig.presenceIdleSeconds) !== seconds ||
          presence.state !== "active" || !Array.isArray(tabs) ||
          now < startedAt || now - startedAt >= PREPARED_TTL_MS ||
          tabs.some(function (t) { return t && (isPotentialCallUrl(t.url) || isPotentialCallUrl(t.pendingUrl)); })) {
        preflightStats.outcome="INELIGIBLE";invalidatePrepared("prepared-check-unavailable-or-ineligible", true);return;
      }
      var ids = new Set(tabs.filter(function (t) {
        return t && Number.isInteger(t.id) && isAuthorizedProfileUrl(t.url) &&
          (!t.pendingUrl || isAuthorizedProfileUrl(t.pendingUrl)) && t.discarded !== true && t.frozen !== true;
      }).map(function (t) { return t.id; }));
      if (!ids.size) { preflightStats.outcome="INELIGIBLE";invalidatePrepared("prepared-profile-unavailable", true); return; }
      preparedProof = {generation:epoch,revision:revision,threshold:seconds,startedAt:startedAt,checkedAt:now,expiresAt:startedAt+PREPARED_TTL_MS,tabIds:ids};
      preflightStats.outcome="COMPLETED";
    }).catch(function(){
      if(timeout){preflightStats.timeouts++;preflightStats.outcome="TIMEOUT";}else preflightStats.outcome="API_ERROR";
      if(generation===epoch&&prepareRevision===revision)invalidatePrepared(timeout?"prepared-check-timeout":"prepared-api-unavailable",true);
    }).finally(function(){
      clearTimeout(deadline);preflightStats.completed++;preflightStats.completedAt=Date.now();
      for(var k of ["storageMs","idleMs","tabsMs"])preflightStats[k]=Number.isFinite(times[k])?times[k]:null;
      if(prepareFlight===work){prepareFlight=null;prepareFlightStartedAt=null;}
    });
    prepareFlight=work;return work;
  }
  function disarm(why) {
    clearOfflineHandoff();
    var revoked = activeLease;
    armed = false; generation++; armIdentity=null; reason = why || "confirmation-required";
    consumed.clear(); activeLease = null;
    invalidatePrepared(reason, false);
    notifyLeaseRevoked(revoked, reason, true);
    clearRestoreRetry();
    clearSessionArm().catch(function () {});
    publish();
    return snapshot();
  }
  // MV3 may suspend an idle worker. Each authorization independently revalidates idle state.
  function continuity() { lastContinuityAt = Date.now(); }
  function idleState(seconds) {
    return new Promise(function (resolve) {
      if (!chrome.idle || !chrome.idle.queryState) { resolve({ state: "unavailable", error: "idle-api-unavailable" }); return; }
      var finished = false;
      var timer = setTimeout(function () {
        if (!finished) { finished = true; resolve({ state: "unavailable", error: "query-timeout" }); }
      }, 1500);
      try { chrome.idle.queryState(seconds, function (state) {
        if (finished) return;
        finished = true; clearTimeout(timer);
        if (chrome.runtime && chrome.runtime.lastError) { resolve({ state: "unavailable", error: "query-error" }); return; }
        if (state === "active" || state === "idle" || state === "locked") { resolve({ state: state, error: null }); return; }
        resolve({ state: "unavailable", error: "unexpected-query-state" });
      }); } catch (_) {
        clearTimeout(timer); finished = true;
        resolve({ state: "unavailable", error: "query-exception" });
      }
    });
  }
  function popup(sender) {
    if (!sender || sender.id !== chrome.runtime.id || sender.frameId > 0) return false;
    var manifest = chrome.runtime.getManifest ? chrome.runtime.getManifest() : null;
    var popupPath = manifest && manifest.action && manifest.action.default_popup;
    if (!sender.tab) {
      return typeof popupPath === "string" && popupPath.length > 0 &&
        sender.url === chrome.runtime.getURL(popupPath);
    }
    // The portable package uses an exact extension-owned full-tab dashboard,
    // not action.default_popup. Never accept a web page, a subframe, or another extension page.
    if (!manifest || !manifest.background ||
        manifest.background.service_worker !== "extension/action-router.js" ||
        popupPath || sender.frameId !== 0 || !Number.isInteger(sender.tab.id)) return false;
    var expected = chrome.runtime.getURL("extension/ui/popup.html");
    var clean = function (value) { return typeof value === "string" ? value.split("#")[0] : ""; };
    return clean(sender.url) === expected && clean(sender.tab.url) === expected;
  }
  async function arm(seconds) {
    await startupReady;
    if (!allowedSeconds.includes(seconds)) return { ok: false, error: "choose-idle-limit", state: snapshot() };
    disarm("checking-presence");
    var epoch = generation;
    var presence = await idleState(seconds);
    await recordPresenceCheck(presence, "explicit-arm");
    if (epoch !== generation) return { ok: false, error: "presence-state-changed", state: snapshot() };
    if (presence.state !== "active") {
      var armReason = presence.state === "idle" ? "idle-confirm-again" :
        presence.state === "locked" ? "locked-confirm-again" : "presence-unavailable-confirm-again";
      disarm(armReason);
      return { ok: false, error: armReason, state: snapshot() };
    }
    var stored = await chrome.storage.local.get(["signalLabLock"]);
    if (stored.signalLabLock === true || epoch !== generation) return { ok: false, error: "lab-or-state-changed", state: snapshot() };
    try { chrome.idle.setDetectionInterval(seconds); } catch (_) { return { ok: false, error: "idle-unavailable", state: snapshot() }; }
    threshold = seconds; lastContinuityAt = Date.now(); armIdentity=crypto.randomUUID(); armed = true; reason = "explicit-availability";
    try { await saveSessionArm(); }
    catch (_) {
      disarm("session-persistence-unavailable-confirm-again");
      return { ok: false, error: reason, state: snapshot() };
    }
    if (epoch !== generation || !armed) {
      await clearSessionArm().catch(function () {});
      return { ok: false, error: "presence-state-changed", state: snapshot() };
    }
    await publish();
    return { ok: true, state: snapshot() };
  }
  function isAuthorizedProfileUrl(raw) {
    try {
      var url = new URL(String(raw || ""));
      var expected = new URL(PROFILE);
      var path = url.pathname;
      if (path.length > 1 && path.charAt(path.length - 1) === "/") path = path.slice(0, -1);
      return url.origin === expected.origin && path === expected.pathname &&
        !url.username && !url.password;
    } catch (_) { return false; }
  }
  function profile(sender) {
    return sender && sender.id === chrome.runtime.id && sender.frameId === 0 && sender.tab &&
      Number.isInteger(sender.tab.id) && isAuthorizedProfileUrl(sender.url) &&
      isAuthorizedProfileUrl(sender.tab.url);
  }
  // Authorization uses browser-owned identity, never an event URL or a claimed document ID.
  function answerSenderFacts(sender) {
    var checkedAtMs=Date.now(), checkedMonoMs=monotonicAuthClock();
    var tab=sender&&sender.tab;
    function samePlatform(raw) {
      try { var u=new URL(String(raw||""));return u.origin===new URL(PROFILE).origin&&!u.username&&!u.password; }
      catch (_) { return false; }
    }
    var f={sameRuntime:!!sender&&sender.id===chrome.runtime.id,topFrame:!!sender&&sender.frameId===0,
      validTab:!!tab&&Number.isInteger(tab.id)&&tab.id>=0,originMatches:!!sender&&(!sender.origin||sender.origin===new URL(PROFILE).origin),documentPresent:!!sender&&typeof sender.documentId==="string"&&/^[a-f0-9-]{16,64}$/i.test(sender.documentId),
      documentActive:!!sender&&sender.documentLifecycle==="active",senderExact:!!sender&&isAuthorizedProfileUrl(sender.url),
      tabExact:!!tab&&isAuthorizedProfileUrl(tab.url),senderPlatform:!!sender&&samePlatform(sender.url),tabPlatform:!!tab&&samePlatform(tab.url),
      pendingSafe:!!tab&&(!tab.pendingUrl||isAuthorizedProfileUrl(tab.pendingUrl)),tabLive:!!tab&&tab.discarded!==true&&tab.frozen!==true};
    f.core=f.sameRuntime&&f.topFrame&&f.validTab&&f.originMatches&&f.documentPresent&&f.documentActive&&f.pendingSafe&&f.tabLive;
    f.exact=f.core&&f.senderExact&&f.tabExact;
    f.recoverable=f.core&&f.senderPlatform&&f.tabPlatform&&(f.senderExact!==f.tabExact)&&preparationEnabled;
    f.evaluatedAtMs=checkedAtMs; f.evaluatedMonoMs=checkedMonoMs; f.evaluationMs=Math.max(0,monotonicAuthClock()-checkedMonoMs);
    return f;
  }
  function exactLiveTab(tab,sender) {
    return !!tab&&tab.id===sender.tab.id&&isAuthorizedProfileUrl(tab.url)&&
      (!tab.pendingUrl||isAuthorizedProfileUrl(tab.pendingUrl))&&tab.discarded!==true&&tab.frozen!==true;
  }
  async function pinnedProfileDocument(sender, callPath) {
    if(!chrome.scripting||typeof chrome.scripting.executeScript!=="function")return "SCRIPTING_UNAVAILABLE";
    var expected=new URL(PROFILE);
    var rows;try{rows=await chrome.scripting.executeScript({target:{tabId:sender.tab.id,documentIds:[sender.documentId]},world:"ISOLATED",
      func:function(origin,pathname){
        try{var here=new URL(location.href);
          return window===window.top&&!document.prerendering&&here.origin===origin&&!here.username&&!here.password&&
            (here.pathname===pathname||here.pathname===pathname+"/");
        }catch(_){return false;}
      },args:[expected.origin,callPath || expected.pathname]});}catch(_){return "SCRIPT_ERROR";}
    if(!Array.isArray(rows)||rows.length!==1)return "DOCUMENT_RESULT_COUNT";
    if(rows[0].frameId!==0)return "DOCUMENT_FRAME_MISMATCH";
    if(rows[0].documentId!==sender.documentId)return "DOCUMENT_ID_MISMATCH";
    return rows[0].result===true?"VERIFIED":"DOCUMENT_ROUTE_MISMATCH";
  }
  // Revalidate only the exceptional snapshot mismatch. The exact prepared path adds no browser round trips.
  async function boundedPinnedRoute(sender,budget,trace,callPath) {
    var mono=monotonicAuthClock(),wall=Date.now(),timer=null;
    var timing=trace||null;
    function elapsed(){return Math.max(0,monotonicAuthClock()-mono);}
    function outcome(code,ok){if(timing){timing.outcome=code;timing.elapsedMs=elapsed();timing.pendingAtDecision=coldRawPending;}return ok;}
    if(timing){timing.budgetMs=Number.isFinite(budget)?Math.max(0,budget):null;timing.pendingAtStart=coldRawPending;}
    if(coldRawPending)return outcome("DEPENDENCY_QUARANTINED",false);
    if(!Number.isFinite(budget)||budget<=0)return outcome("BUDGET_EXHAUSTED",false);
    function read(fn,key){
      coldRawPending++;
      return Promise.resolve().then(function(){if(timing)timing[key+"StartMs"]=elapsed();return fn();}).then(function(v){
        if(timing){timing[key+"EndMs"]=elapsed();timing[key+"Status"]=key==="document"?v:"RETURNED";}
        return v;
      },function(e){if(timing){timing[key+"EndMs"]=elapsed();timing[key+"Status"]="API_ERROR";}throw e;}).finally(function(){coldRawPending--;});
    }
    try{
      var raw=Promise.all([read(function(){return chrome.tabs.get(sender.tab.id);},"tab"),read(function(){return pinnedProfileDocument(sender,callPath);},"document")]);
      var checks=await Promise.race([raw,new Promise(function(resolve){
        if(timing)timing.deadlineScheduledMs=elapsed()+budget;
        timer=setTimeout(function(){if(timing)timing.deadlineFiredMs=elapsed();resolve(null);},budget);
      })]);
      if(Date.now()<wall||monotonicAuthClock()<mono)return outcome("CLOCK_REGRESSED",false);
      if(!checks||Math.max(Date.now()-wall,monotonicAuthClock()-mono)>=budget)return outcome("DEADLINE_EXCEEDED",false);
      if(!(callPath ? exactHandoffTab(checks[0],sender,callPath) : exactLiveTab(checks[0],sender)))return outcome("TAB_UNVERIFIED",false);
      if(checks[1]!=="VERIFIED")return outcome(checks[1]||"DOCUMENT_UNVERIFIED",false);
      return outcome("VERIFIED",true);
    }catch(_){return outcome("API_ERROR",false);}finally{if(timer!==null)clearTimeout(timer);}
  }
  // AC diagnostic history: bounded and asynchronous; independent of the OBS ring and remote publishing.
  var acDiagQueue=[],acDiagWriting=false,acDiagDropped=0,acDiagFailures=0;
  function acOpaqueId(v){return typeof v==="string"&&/^[a-f0-9-]{16,64}$/i.test(v)?v:null;}
  // Diagnostic-only: use the already evaluated facts; never grant, revoke or retry here.
  function senderDenial(f,gate,proof) {
    var codes=[], predicates={};
    var profileGate=gate==="AUTHORIZE_IDENTITY"||gate==="AUTHORIZE_PINNED_PROOF"||gate==="PRESENCE_END_IDENTITY";
    var tests=[["SENDER_ID_MISMATCH","sameRuntime"],["SENDER_FRAME_INVALID","topFrame"],["SENDER_TAB_INVALID","validTab"],["SENDER_URL_INVALID","senderExact"],["SENDER_TAB_URL_INVALID","tabExact"],["SENDER_ORIGIN_INVALID","originMatches"],["SENDER_DOCUMENT_ID_INVALID","documentPresent"],["SENDER_DOCUMENT_INACTIVE","documentActive"],["SENDER_PENDING_ROUTE_INVALID","pendingSafe"],["SENDER_TAB_NOT_LIVE","tabLive"]];
    tests.forEach(function(test){var code=test[0],key=test[1],applicable=profileGate||["sameRuntime","topFrame","validTab","originMatches","documentPresent","documentActive","tabLive"].includes(key);
      var value=applicable&&((key!=="tabExact"&&key!=="pendingSafe"&&key!=="tabLive")||f.validTab)?f[key]===true:null;
      predicates[code]=value===null?"NOT_APPLICABLE":value?"PASS":"FAIL";if(value===false)codes.push(code);});
    // A failed recovery proof is distinct from a stale URL snapshot. Preserve both.
    var failedProof=gate==="AUTHORIZE_PINNED_PROOF";
    if(failedProof)codes.push("SENDER_DOCUMENT_PROOF_FAILED");
    if(gate==="RELEASE_ROUTE_OR_RESERVATION")codes.push("SENDER_RELEASE_ROUTE_OR_RESERVATION_UNVERIFIED");
    if(!codes.length)codes.push("SENDER_DIAGNOSIS_UNDETERMINED");
    return {schema:1,gate:gate,code:failedProof?"SENDER_DOCUMENT_PROOF_FAILED":codes[0],codes:codes,predicates:predicates,
      evaluatedAtMs:f.evaluatedAtMs,evaluatedMonoMs:f.evaluatedMonoMs,evaluationMs:f.evaluationMs,decisionAtMs:Date.now(),decisionMonoMs:monotonicAuthClock(),
      proof:proof||null,routeFacts:Object.assign({},f),scope:"ACTUAL_GATE_SNAPSHOT; GROUP_TIMING"};
  }
  function acDecisionDiagnostic(message,sender,result,lease,before) {
    var denial=result.senderDenial||null,f=denial?denial.routeFacts:answerSenderFacts(sender),s=snapshot();
    return {schema:1,senderDenial:denial,at:new Date().toISOString(),stage:message.type,reason:String(result.error||result.reason||"unknown").slice(0,80),
      attemptId:acOpaqueId(message.attemptId),requestId:acOpaqueId(message.requestId),tabId:f.validTab?sender.tab.id:null,
      armed:s.armed,generation:s.generation,expectedGeneration:Number.isInteger(message.generation)?message.generation:null,
      armIdentityMatches:!!before.armIdentity&&message.armIdentity===before.armIdentity,
      receivedGeneration:before.generation,receivedArmed:before.armed,receivedPresenceReason:before.reason,
      availability:message.availability==="offline"?"offline":null,priorAvailability:["online","offline","unknown"].includes(message.priorAvailability)?message.priorAvailability:null,
      presenceReason:s.reason,presenceState:s.lastPresenceCheck.state,modality:message.modality==="OPI"?"OPI":message.modality==="VRI"?"VRI":null,
      sameLeaseDocument:lease?f.documentPresent&&lease.documentId===sender.documentId:null,
      sameLeaseTab:lease?f.validTab&&lease.tabId===sender.tab.id:null,
      sameLeaseGeneration:lease?lease.generation===generation:null,leaseInvalidated:lease?!!lease.invalidated:null,
      leaseValidated:lease?!!lease.validated:null,leaseExpired:lease?Date.now()>=lease.grantExpiresAt:null,
      retryBeforeClick:result.retryBeforeClick==="TAB_REMOVED"?"TAB_REMOVED":null,
      documentProof:result.documentProof||null,proofTiming:result.proofTiming||null,obsRpc:result.obsRpc||null,routeFacts:f};
  }
  function queueAcDiagnostic(row) {
    if(acDiagQueue.length>=32){acDiagQueue.shift();acDiagDropped++;}
    acDiagQueue.push(row);
    if(acDiagWriting)return;
    acDiagWriting=true;
    Promise.resolve().then(async function(){
      while(acDiagQueue.length){
        var batch=acDiagQueue.splice(0,32),dropped=acDiagDropped,failures=acDiagFailures;
        try{
          var key="signalAutoAnswerDiagnosticsV1",stored=(await chrome.storage.local.get([key]))[key];
          var previous=stored&&stored.schema===1&&Array.isArray(stored.entries)?stored.entries:[];
          var entries=previous.concat(batch),trimmed=Math.max(0,entries.length-32);
          await chrome.storage.local.set({[key]:{schema:1,entries:entries.slice(-32),
            dropped:Number(stored&&stored.dropped||0)+dropped+trimmed,
            writeFailures:Number(stored&&stored.writeFailures||0)+failures}});
          acDiagDropped-=dropped;acDiagFailures-=failures;
        }catch(_){acDiagFailures++;acDiagDropped+=batch.length;}
      }
    }).catch(function(){}).finally(function(){acDiagWriting=false;if(acDiagQueue.length){var row=acDiagQueue.shift();queueAcDiagnostic(row);}});
  }
  function isQuickWidgetProfileUrl(raw) {
    try {
      var parsed = new URL(String(raw || ""));
      return parsed.origin === "https://app.cloudinterpreter.com" &&
        /^\/profile(?:\/[^/]+)?(?:\/(?:appointments|statistics))?$/.test(parsed.pathname) &&
        !parsed.username && !parsed.password;
    } catch (_) { return false; }
  }
  function isQuickWidgetCallUrl(raw) {
    try {
      var parsed = new URL(String(raw || ""));
      return parsed.origin === "https://app.cloudinterpreter.com" && /^\/call\/[^/]+\/?$/.test(parsed.pathname);
    } catch (_) { return false; }
  }
  async function quickWidgetContext(sender) {
    try {
      if (!sender || sender.id !== chrome.runtime.id || !sender.tab ||
          Number(sender.frameId || 0) !== 0 || !isQuickWidgetProfileUrl(sender.url)) return null;
      var tab = await chrome.tabs.get(Number(sender.tab.id));
      if (!tab || !isQuickWidgetProfileUrl(tab.url)) return null;
      var results = await Promise.all([
        chrome.storage.local.get(["effectifConfig", "effectifState", "signalLabLock"]),
        chrome.tabs.query({})
      ]);
      if (!Array.isArray(results[1])) return null;
      var stored = results[0] || {};
      var cfg = stored.effectifConfig || {};
      var state = stored.effectifState || {};
      var lease = state.hotLoadLease || {};
      var activeCallState = !!(
        String(state.callId || "").trim() || state.callStartedAt || state.pendingCall ||
        state.pendingCallEnd || lease.phase === "active-call" || String(lease.callId || "").trim()
      );
      var activeCallTab = results[1].some(function (item) {
        return item && (isQuickWidgetCallUrl(item.url) || isQuickWidgetCallUrl(item.pendingUrl));
      });
      return {
        tab: tab,
        config: cfg,
        state: state,
        labLocked: stored.signalLabLock === true,
        activeCall: activeCallState || activeCallTab
      };
    } catch (_) { return null; }
  }
  async function handleQuickWidgetMessage(message, sender) {
    var context = await quickWidgetContext(sender);
    if (!context) return { ok: false, allowed: false, visible: false, reason: "profile-route-not-authorized" };
    if (context.activeCall) return { ok: true, allowed: false, visible: false, activeCall: true, reason: "active-call" };
    var cfg = context.config || {};
    if (message.type === "SIGNAL_PROFILE_WIDGET_STATUS") {
      return {
        ok: true,
        allowed: true,
        visible: cfg.quickAutoAnswerWidgetEnabled !== false && cfg.overlaysGlobalEnabled !== false,
        activeCall: false,
        autoAnswerEnabled: cfg.autoAnswerEnabled === true && armed === true,
        armed: armed === true,
        idleSeconds: Number(cfg.presenceIdleSeconds) || 300,
        presence: snapshot(),
        answerEligibleProfile:answerSenderFacts(sender).exact&&isAuthorizedProfileUrl(context.tab.url),
        labLocked: context.labLocked
      };
    }
    if (message.type === "SIGNAL_PROFILE_WIDGET_HIDE") {
      await writePreferences({ quickAutoAnswerWidgetEnabled: false });
      return { ok: true, hidden: true, autoAnswerEnabled: cfg.autoAnswerEnabled === true && armed === true };
    }
    if (context.labLocked) return { ok: false, error: "laboratory-lock", state: snapshot() };
    if (message.type === "SIGNAL_PROFILE_WIDGET_PAUSE") {
      return pausePolicy();
    }
    var seconds = Number(message.idleSeconds || cfg.presenceIdleSeconds);
    if (!allowedSeconds.includes(seconds)) return { ok: false, error: "choose-idle-limit", state: snapshot() };
    if (message.type === "SIGNAL_PROFILE_WIDGET_IDLE_SET") {
      return changeIdlePolicy(seconds);
    }
    if (message.type === "SIGNAL_PROFILE_WIDGET_ARM") {
      var result = await arm(seconds);
      if (!result.ok) return result;
      var rechecked = await quickWidgetContext(sender);
      if (!rechecked || rechecked.activeCall || rechecked.labLocked) {
        var revoked = disarm("active-call-detected-confirm-again");
        await writeConfig({ autoAnswerEnabled: false });
        return { ok: false, error: "active-call-or-safety-state-changed", state: revoked };
      }
      return persistArm(result, seconds);
    }
    return { ok: false, error: "unsupported-widget-message" };
  }
  function releaseSender(sender) {
    if (!sender || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab ||
        !Number.isInteger(sender.tab.id)) return false;
    function normalizedPage(raw) {
      return String(raw || "").split(/[?#]/)[0].replace(/\/+$/, "");
    }
    function allowedPage(raw) {
      try {
        var url = new URL(normalizedPage(raw));
        if (url.origin !== "https://app.cloudinterpreter.com" || url.username || url.password) return false;
        var path = url.pathname.replace(/\/+$/, "");
        if (path === "/profile/cmu2wuz1v0uwr07adbzb9djfz") return true;
        if (path.indexOf("/call/") !== 0) return false;
        var callId = path.slice("/call/".length);
        return !!callId && callId.indexOf("/") === -1;
      } catch (_) { return false; }
    }
    return allowedPage(sender.url) && allowedPage(sender.tab.url) &&
      normalizedPage(sender.url) === normalizedPage(sender.tab.url);
  }
  // A post-Connect offline observation is provisional only for the validated,
  // single-use reservation that owns it. No new grant while proof is pending.
  function clearOfflineHandoff() {
    if (deferredOffline) clearTimeout(deferredOffline.timer);
    deferredOffline = null;
  }
  function currentHandoff(p) {
    return deferredOffline === p && armed && activeLease === p.lease &&
      generation === p.lease.generation && armIdentity === p.lease.armIdentity;
  }
  function endPresence() {
    return {ok:true,reason:"session-ended-confirm-again",state:disarm("session-ended-confirm-again")};
  }
  async function deferOfflineHandoff(message,sender) {
    var lease=activeLease, now=Date.now();
    if (!lease || !lease.validated || lease.generation!==generation || lease.armIdentity!==armIdentity ||
        lease.tabId!==sender.tab.id || lease.documentId!==sender.documentId ||
        !lease.attemptId || lease.attemptId!==acOpaqueId(message.attemptId) ||
        message.transitionRequestId!==lease.requestId || message.availability!=="offline" ||
        message.priorAvailability!=="online" || !Number.isFinite(lease.validatedAt) ||
        now<lease.validatedAt || now>=Math.min(lease.validatedAt+7000,lease.expiresAt) ||
        !chrome.storage.session || !chrome.storage.session.remove || !chrome.storage.session.set) return endPresence();
    if (deferredOffline) return endPresence();
    if (lease.invalidated) return endPresence();
    var p={lease:lease,deadline:Math.min(lease.validatedAt+7000,lease.expiresAt),mono:monotonicAuthClock(),timer:null};
    p.budget=p.deadline-now;
    deferredOffline=p;
    invalidatePrepared("call-handoff-offline",false);
    scheduleObservationPublish();
    p.timer=setTimeout(function(){if(deferredOffline===p)endPresence();},p.budget);
    // Do not restore a provisional arm after an interrupted MV3 handoff.
    p.cleared=clearSessionArm().then(function(){return true;},function(){return false;});
    var cleared=await p.cleared;
    if(!cleared&&currentHandoff(p))return endPresence();
    return {ok:cleared&&currentHandoff(p),reason:"call-handoff-pending",state:snapshot()};
  }
  function handoffCallPath(raw) {
    try {
      var u=new URL(raw), path=u.pathname.replace(/\/$/,"");
      return u.origin===new URL(PROFILE).origin && !u.username && !u.password &&
        /^\/call\/[^/]+$/.test(path) ? path : null;
    } catch (_) { return null; }
  }
  function exactHandoffTab(tab,sender,path) {
    return !!tab&&tab.id===sender.tab.id&&tab.discarded!==true&&tab.frozen!==true&&
      handoffCallPath(tab.url)===path&&(!tab.pendingUrl||handoffCallPath(tab.pendingUrl)===path);
  }
  async function settleOfflineHandoff(message,sender,facts,owns) {
    var p=deferredOffline;
    if (!owns(p.lease)) return {ok:false,error:"lease-mismatch"};
    if (p.settling) return {ok:false,error:"call-handoff-pending"};
    p.settling=true;
    var path=handoffCallPath(sender.tab.url);
    function timely() {
      var elapsed=monotonicAuthClock()-p.mono;
      return currentHandoff(p)&&Date.now()<p.deadline&&elapsed>=0&&elapsed<p.budget;
    }
    function deny() {
      if(currentHandoff(p))return endPresence();
      return {ok:false,error:"call-handoff-revoked",state:snapshot()};
    }
    if(message.cancelBeforeClick===true||message.routeConfirmed!==true||
       acOpaqueId(message.attemptId)!==p.lease.attemptId||!path||
       !(facts.senderExact||handoffCallPath(sender.url)===path)||
       !exactHandoffTab(sender.tab,sender,path)||!timely())return deny();
    // Native tab AND pinned live top-document must agree. No event URL can grant continuity.
    var verified=await boundedPinnedRoute(sender,Math.min(120,p.deadline-Date.now()),null,path);
    if(!verified||!timely()||!await p.cleared||!timely())return deny();
    // Save the SAME explicit arm, never create one. Revocation queues removal after this write.
    try{await saveSessionArm();}catch(_){return deny();}
    if(!timely())return deny();
    var releasedGeneration=generation;
    clearOfflineHandoff();
    activeLease=null;
    scheduleObservationPublish();
    return {ok:true,released:true,generation:releasedGeneration,reason:"call-handoff-confirmed"};
  }
  // Final worker-side check after the first grant crosses the IPC boundary.
  async function validateAuthorization(message, sender, rpcTrace) {
    if (!(await waitAuthStartup())) return {ok:false,error:"authorization-startup-unavailable"};
    var f=answerSenderFacts(sender),lease=activeLease;
    function valid() {
      return armed&&!deferredOffline&&lease&&activeLease===lease&&lease.requestId===String(message&&message.requestId||"")&&
        lease.tabId===sender.tab.id&&lease.documentId===sender.documentId&&lease.generation===generation&&lease.armIdentity===armIdentity&&
        Number.isInteger(message.generation)&&message.generation===generation&&message.armIdentity===armIdentity&&!lease.invalidated&&!lease.validated&&Date.now()<lease.grantExpiresAt;
    }
    if(f.core&&f.exact&&armed&&lease&&activeLease===lease&&lease.invalidated&&lease.retryTabRemoval===true&&!lease.validated&&!lease.validating&&lease.requestId===String(message.requestId||"")&&lease.attemptId&&lease.attemptId===acOpaqueId(message.attemptId)&&lease.tabId===sender.tab.id&&lease.documentId===sender.documentId&&lease.generation===generation&&message.generation===generation&&lease.armIdentity===armIdentity&&message.armIdentity===armIdentity&&Date.now()<lease.grantExpiresAt)
      return {ok:false,error:"authorization-revoked-or-expired",retryBeforeClick:"TAB_REMOVED",retryRequestId:lease.requestId};
    if(!f.core||(!f.exact&&!f.recoverable)||!valid()||lease.validating)return {ok:false,error:"authorization-revoked-or-expired"};
    if(rpcTrace)rpcTrace.verificationSource=f.exact?"EXACT":"PINNED";
    var proofTrace=null;
    if(!f.exact){
      var epoch=generation,revision=prepareRevision;lease.validating=true;
      try {
        proofTrace={};if(rpcTrace)rpcTrace.pinnedProof=proofTrace;
        var verified=await boundedPinnedRoute(sender,Math.min(120,lease.grantExpiresAt-Date.now()),proofTrace);
        if(!verified||epoch!==generation||revision!==prepareRevision||!valid()){
          if(verified)proofTrace.outcome="PROOF_INVALIDATED";
          return {ok:false,error:"authorization-document-revalidation-failed",documentProof:verified?"INVALIDATED":"UNVERIFIED",proofTiming:Object.assign({},proofTrace)};
        }
      } finally {lease.validating=false;}
    }
    if(!valid())return {ok:false,error:"authorization-revoked-or-expired"};
    lease.validated=true; lease.validatedAt=Date.now();
    return {ok:true,generation:generation,armIdentity:armIdentity,expiresAt:lease.grantExpiresAt,proofTiming:proofTrace?Object.assign({},proofTrace):null};
  }
  async function releaseAuthorization(message, sender) {
    if (!(await waitAuthStartup())) return {ok:false,error:"authorization-startup-unavailable"};
    continuity();
    var requestId = String(message && message.requestId || "");
    var facts=answerSenderFacts(sender),epoch=generation,identity=armIdentity;
    if(!facts.sameRuntime||!facts.topFrame||!facts.validTab||!facts.originMatches||!facts.documentPresent||!facts.documentActive||!facts.tabLive)return {ok:false,error:"sender-not-authorized",senderDenial:senderDenial(facts,"RELEASE_CORE")};
    function owns(reservation){return !!reservation&&facts.validTab&&facts.documentPresent&&reservation.requestId===requestId&&reservation.tabId===sender.tab.id&&reservation.documentId===sender.documentId&&reservation.generation===generation&&reservation.armIdentity===armIdentity;}
    if (deferredOffline) return settleOfflineHandoff(message,sender,facts,owns);
    var known=owns(activeLease)||owns(pendingAuthIdentity);
    var canCancel=message.cancelBeforeClick===true&&facts.core&&(facts.exact||(facts.recoverable&&known));
    if(!releaseSender(sender)&&!canCancel){
      var lease=activeLease,revision=prepareRevision;
      if(!facts.recoverable||!owns(lease)||!await boundedPinnedRoute(sender,120)||activeLease!==lease||generation!==epoch||armIdentity!==identity||revision!==prepareRevision)
        return {ok:false,error:"sender-not-authorized",senderDenial:senderDenial(facts,"RELEASE_ROUTE_OR_RESERVATION")};
    }
    if (!requestId) return { ok: false, error: "request-id-required" };
    if (activeLease && Date.now() >= activeLease.expiresAt) activeLease = null;
    if(message.cancelBeforeClick===true){
      if(!canCancel||!armed||!Number.isInteger(message.generation)||message.generation!==generation||message.armIdentity!==armIdentity||
          (activeLease&&activeLease.requestId===requestId&&(!owns(activeLease)||activeLease.validated))||
          (pendingAuthIdentity&&pendingAuthIdentity.requestId===requestId&&!owns(pendingAuthIdentity)))
        return {ok:false,error:"authorization-cancel-ineligible"};
      // A release can overtake a delayed AUTHORIZE. Tombstone only the exact
      // sender/request in the same generation; a different lease is untouched.
      consumed.add(sender.tab.id+":"+requestId);
      if(consumed.size>1000){disarm("confirmation-required");return {ok:false,error:reason};}
      if(!activeLease||activeLease.requestId!==requestId||activeLease.tabId!==sender.tab.id)
        return {ok:true,released:false,cancelled:true,reason:"authorization-request-cancelled"};
    }
    if (!activeLease) return { ok: true, released: false, reason: "no-active-lease" };
    if (activeLease.requestId !== requestId || activeLease.tabId !== sender.tab.id ||
        ((isAuthorizedProfileUrl(sender.url)||facts.recoverable)&&activeLease.documentId!==sender.documentId)) {
      return { ok: false, error: "lease-mismatch" };
    }
    var releasedGeneration = activeLease.generation;
    activeLease = null;
    return { ok: true, released: true, generation: releasedGeneration };
  }
  async function authorize(message, sender, rpcTrace) {
    if (!(await waitAuthStartup())) return {ok:false,error:"authorization-startup-unavailable",state:snapshot()};
    continuity();
    if (!armed && reason === "presence-verification-pending") {
      if (!activeRestores) startupReady = restorePresenceSession();
      if (!(await waitAuthStartup())) return {ok:false,error:"authorization-startup-unavailable",state:snapshot()};
    }
    if (!armed) return { ok: false, error: "presence-disarmed", state: snapshot() };
    if (deferredOffline) return {ok:false,error:"call-handoff-pending",state:snapshot()};
    if (busy) return { ok: false, error: "authorization-busy", state: snapshot() };
    var identity=answerSenderFacts(sender);
    if(!identity.exact&&!identity.recoverable)return {ok:false,error:"sender-not-authorized",senderDenial:senderDenial(identity,"AUTHORIZE_IDENTITY"),state:snapshot()};
    if(!Number.isInteger(message.generation)||message.generation!==generation||!armIdentity||message.armIdentity!==armIdentity)return {ok:false,error:"authorization-generation-mismatch",state:snapshot()};
    if (message.modality !== "OPI") return { ok: false, error: "modality-not-eligible", state: snapshot() };
    var requestId = String(message.requestId || "");
    if (!requestId) return { ok: false, error: "request-id-required", state: snapshot() };
    if (activeLease && Date.now() >= activeLease.expiresAt) activeLease = null;
    if (activeLease) return { ok: false, error: "authorization-lease-active", state: snapshot() };
    busy = true; coldAuthTabId = sender.tab.id; pendingAuthIdentity={requestId:requestId,tabId:sender.tab.id,documentId:sender.documentId,generation:generation,armIdentity:armIdentity};
    try {
      var epoch = generation, revision = prepareRevision, started = Date.now();
      if(consumed.has(sender.tab.id+":"+requestId))return {ok:false,error:"stale-or-used",state:snapshot()};
      var prepared = identity.exact ? preparedFor(sender) : null;
      if(rpcTrace)rpcTrace.verificationSource=prepared?"PREPARED":"COLD";
      if(prepared)preflightStats.hits++;else preflightStats.misses++;
      if (!prepared) {
      if (coldRawPending) {
        if(rpcTrace)rpcTrace.coldChecks={outcome:"DEPENDENCY_QUARANTINED",pendingAtStart:coldRawPending};
        coldAuthStats.quarantined++;
        return {ok:false,error:"authorization-dependency-quarantined",state:snapshot()};
      }
      // Cold or invalidated proof: run every original live guard, fail closed.
      // The incoming dialog is short-lived. Run independent read-only checks in parallel,
      // then apply the same authorization gates before granting the one-use lease.
      var coldMonoStarted=monotonicAuthClock();
      coldAuthStats.starts++;
      var coldTrace=rpcTrace?(rpcTrace.coldChecks={}):null;
      var checks=await boundedColdChecks(sender,threshold,started,coldMonoStarted,!identity.exact,coldTrace);
      var elapsed=Math.max(0,Date.now()-started,monotonicAuthClock()-coldMonoStarted);
      coldAuthStats.lastElapsedMs=elapsed;
      // A late completion (even if the scheduler delayed the timer) cannot grant,
      // update another generation, or disarm a newly armed operator.
      if(!armed||epoch!==generation||(preparationEnabled&&revision!==prepareRevision))
        return {ok:false,error:"stale-or-used",state:snapshot()};
      if(!checks||Date.now()<started||elapsed>=COLD_AUTH_BUDGET_MS){
        coldAuthStats.timeouts++;
        updatePresenceCheck({state:"unavailable",error:"authorization-verification-timeout"},"authorization-deadline");
        scheduleObservationPublish();
        return coldAuthTimeout();
      }
      var values = checks[0], presence = checks[1], activeCalls = checks[2], tab = checks[3];
      if(!values||!presence||!Array.isArray(activeCalls))
        return {ok:false,error:"authorization-verification-unavailable",state:snapshot()};
      updatePresenceCheck(presence, "authorization");
      scheduleObservationPublish();
      if (values.signalLabLock === true || !values.effectifConfig || values.effectifConfig.autoAnswerEnabled !== true) return { ok: false, error: "disabled-or-lab" };
      if (Number(values.effectifConfig.presenceIdleSeconds) !== threshold) {
        disarm("idle-limit-changed-confirm-again");
        return { ok: false, error: reason, state: snapshot() };
      }
      if (presence.state === "idle") { disarm("idle-confirm-again"); return { ok: false, error: reason, state: snapshot() }; }
      if (presence.state === "locked") { disarm("locked-confirm-again"); return { ok: false, error: reason, state: snapshot() }; }
      if (presence.state !== "active") return { ok: false, error: "presence-check-unavailable", state: snapshot() };
      if (activeCalls.length) return { ok: false, error: "call-already-open" };
      if(!exactLiveTab(tab,sender))return {ok:false,error:"route-changed",documentProof:"TAB_UNVERIFIED",state:snapshot()};
      if(!identity.exact&&checks[4]!=="VERIFIED")return {ok:false,error:"sender-not-authorized",documentProof:checks[4]||"DOCUMENT_UNVERIFIED",senderDenial:senderDenial(identity,"AUTHORIZE_PINNED_PROOF",checks[4]||"DOCUMENT_UNVERIFIED"),state:snapshot()};
      } else {
        lastPresenceCheck = { state: "active", trigger: "authorization-prepared",
          checkedAt: new Date(prepared.checkedAt).toISOString(), error: null };
        scheduleObservationPublish();
      }
      var key = sender.tab.id + ":" + requestId;
      if (consumed.has(key) || !armed || epoch !== generation || Date.now() < started || Date.now() - started > 1000 ||
          (preparationEnabled && revision !== prepareRevision) || (prepared && Date.now() >= prepared.expiresAt)) return { ok: false, error: "stale-or-used" };
      if (!prepared && Math.max(Date.now()-started,monotonicAuthClock()-coldMonoStarted)>=COLD_AUTH_BUDGET_MS) { coldAuthStats.timeouts++; return coldAuthTimeout(); }
      consumed.add(key);
      if (consumed.size > 1000) { disarm("confirmation-required"); return { ok: false, error: reason }; }
      var grantExpiresAt = Math.min(Date.now() + 500, prepared ? prepared.expiresAt : Infinity);
      activeLease = {
        requestId: requestId, attemptId:acOpaqueId(message.attemptId), tabId: sender.tab.id, documentId:sender.documentId, generation: generation, armIdentity:armIdentity,
        expiresAt: Date.now() + 15000, grantExpiresAt: grantExpiresAt, validated: false, invalidated: false
      };
      return { ok: true, generation: generation, armIdentity:armIdentity, expiresAt: grantExpiresAt, verificationMs: Date.now() - started,
        verificationSource: prepared ? "prepared" : "live", documentProof:identity.exact?"EXACT_SENDER":"PINNED_RECOVERY", preparedAgeMs: prepared ? Date.now() - prepared.startedAt : null, state: snapshot() };
    } catch (_) {
      // An unavailable browser/storage API rejects this attempt, not the explicit session authorization.
      if (generation === epoch && armed) { updatePresenceCheck({ state: "unavailable", error: "authorization-api-error" }, "authorization-exception"); scheduleObservationPublish(); }
      return { ok: false, error: "authorization-verification-unavailable", state: snapshot() };
    }
    finally { busy = false; coldAuthTabId = null; pendingAuthIdentity=null; }
  }
  async function toggleFromKeyboard() {
    await startupReady;
    return policyOperation(async function () {
      if (armed) return pausePolicy();
      var stored = await chrome.storage.local.get(["effectifConfig"]);
      var seconds = Number((stored.effectifConfig || {}).presenceIdleSeconds);
      return persistArm(await arm(seconds), seconds);
    });
  }
  async function restorePresenceSession() {
    var epoch = generation;
    activeRestores++;
    invalidatePrepared("session-restore", true);
    try {
      if (!chrome.storage.session || !chrome.storage.session.get) {
        await publish();
        return;
      }
      var session = await chrome.storage.session.get([SESSION_KEY]);
      var saved = session && session[SESSION_KEY];
      if (!saved || saved.armed !== true || saved.explicit !== true) {
        await publish();
        return;
      }
      var seconds = Number(saved.idleSeconds);
      if (saved.version !== 1 || saved.extensionId !== chrome.runtime.id || !allowedSeconds.includes(seconds) || !acOpaqueId(saved.armIdentity)) {
        disarm("session-state-invalid-confirm-again");
        return;
      }
      var current = await chrome.storage.local.get(["signalLabLock", "effectifConfig"]);
      if (current.signalLabLock === true || !current.effectifConfig ||
          current.effectifConfig.autoAnswerEnabled !== true) {
        disarm(current.signalLabLock === true ? "laboratory" : "settings-changed-confirm-again");
        return;
      }
      if (Number(current.effectifConfig.presenceIdleSeconds) !== seconds) {
        disarm("idle-limit-changed-confirm-again"); return;
      }
      var presence = await idleState(seconds);
      updatePresenceCheck(presence, "session-restore");
      if (presence.state === "idle" || presence.state === "locked") {
        disarm(presence.state === "idle" ? "idle-confirm-again" : "locked-confirm-again");
        return;
      }
      if (presence.state !== "active") {
        armed = false;
        reason = "presence-verification-pending";
        await publish();
        scheduleRestoreRetry();
        return;
      }
      if (epoch !== generation) return;
      var latest = await chrome.storage.local.get(["signalLabLock", "effectifConfig"]);
      if (epoch !== generation) return;
      if (latest.signalLabLock === true || !latest.effectifConfig || latest.effectifConfig.autoAnswerEnabled !== true) {
        disarm(latest.signalLabLock === true ? "laboratory" : "auto-answer-disabled-confirm-again"); return;
      }
      if (Number(latest.effectifConfig.presenceIdleSeconds) !== seconds) {
        disarm("idle-limit-changed-confirm-again"); return;
      }
      clearRestoreRetry();
      threshold = seconds;
      if (Number.isInteger(saved.generation)) generation = Math.max(generation, saved.generation);
      armIdentity=saved.armIdentity;
      armed = true;
      reason = "explicit-availability-resumed";
      lastContinuityAt = Date.now();
      consumed.clear();
      activeLease = null;
      scheduleObservationPublish();
    } catch (_) {
      armed = false;
      reason = "presence-verification-pending";
      await recordPresenceCheck({ state: "unavailable", error: "session-restore-api-error" }, "session-restore-exception");
      scheduleRestoreRetry();
    } finally { activeRestores--; }
  }
  root.SignalPresenceGuard = { preflightMeta:preflightMeta, snapshot: snapshot, disarm: disarm, arm: arm, authorize: authorize, releaseAuthorization: releaseAuthorization, toggleFromKeyboard: toggleFromKeyboard, writePreferences: writePreferences };
  if (!activeRestores) startupReady = restorePresenceSession();
  if (chrome.alarms && chrome.alarms.onAlarm) chrome.alarms.onAlarm.addListener(function (alarm) {
    if (!alarm || alarm.name !== RESTORE_RETRY_ALARM) return;
    restoreRetryPending = false;
    if (!activeRestores) startupReady = restorePresenceSession();
  });
  if (chrome.idle && chrome.idle.onStateChanged) chrome.idle.onStateChanged.addListener(function (state) {
    // Only a confirmed OS idle/locked transition revokes; active never rearms.
    if (state === "idle" || state === "locked") {
      disarm(state === "idle" ? "idle-confirm-again" : "locked-confirm-again");
      recordPresenceCheck({ state: state, error: null }, "os-state-change").catch(function () {});
      return;
    }
    if (state === "active") recordPresenceCheck({ state: state, error: null }, "os-state-change").catch(function () {});
  });
  setInterval(function () {
    continuity();
    if (armed) {
      var epoch = generation;
      idleState(threshold).then(async function (result) {
        await recordPresenceCheck(result, "periodic-query");
        if (epoch !== generation) return;
        if (result.state === "idle") disarm("idle-confirm-again");
        else if (result.state === "locked") disarm("locked-confirm-again");
        // An unavailable query is not proof of absence; it does not erase explicit authorization.
      }).catch(function () {});
    }
  }, 15000);
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local") return;
    if (changes.signalLabLock && changes.signalLabLock.newValue === true) disarm("laboratory");
    // A revocation must invalidate an in-flight session restore as well.
    if (changes.effectifConfig && (armed || activeRestores > 0)) {
      var before = changes.effectifConfig.oldValue || {}, after = changes.effectifConfig.newValue || {};
      if (before.autoAnswerEnabled === true && after.autoAnswerEnabled !== true) {
        disarm("auto-answer-disabled-confirm-again");
      } else if (after.autoAnswerEnabled === true &&
                 !Object.is(Number(before.presenceIdleSeconds), Number(after.presenceIdleSeconds)) &&
                 (!armed || Number(after.presenceIdleSeconds) !== threshold)) {
        disarm("idle-limit-changed-confirm-again");
      }
    }
  });
  // Enable the fast path only when all revocation channels are available.
  // Any relevant tab mutation invalidates the proof even while its checks are in flight.
  if (chrome.tabs && chrome.idle && chrome.idle.onStateChanged && chrome.storage.onChanged &&
      ["onCreated", "onUpdated", "onRemoved", "onReplaced"].every(function (name) {
        return chrome.tabs[name] && typeof chrome.tabs[name].addListener === "function";
      })) {
    chrome.tabs.onCreated.addListener(function () { invalidatePrepared("tab-created", true); });
    chrome.tabs.onRemoved.addListener(function (tabId) { invalidatePrepared("tab-removed", true, tabId); });
    chrome.tabs.onReplaced.addListener(function () { invalidatePrepared("tab-replaced", true); });
    chrome.tabs.onUpdated.addListener(function (tabId, change, tab) {
      if (!change) return;
      var relevant = (busy && coldAuthTabId === tabId) || (preparedProof && preparedProof.tabIds.has(tabId)) ||
        (activeLease && activeLease.tabId === tabId) ||
        (tab && (isAuthorizedProfileUrl(tab.url) || isAuthorizedProfileUrl(tab.pendingUrl) ||
          isPotentialCallUrl(tab.url) || isPotentialCallUrl(tab.pendingUrl))) ||
        isAuthorizedProfileUrl(change.url) || isPotentialCallUrl(change.url) || isPotentialCallUrl(change.pendingUrl);
      if (change.url !== undefined || change.pendingUrl !== undefined || change.status === "loading" ||
          change.discarded === true || change.frozen === true) {
        if (relevant || prepareFlight || !tab || !tab.url || change.status === "loading")
          invalidatePrepared("tab-state-changed", !!(relevant || !tab || !tab.url));
      }
    });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local") return;
      var c = changes.effectifConfig;
      var before = c && c.oldValue || {}, after = c && c.newValue || {};
      if (changes.signalLabLock || (c && (before.autoAnswerEnabled !== after.autoAnswerEnabled ||
          !Object.is(Number(before.presenceIdleSeconds), Number(after.presenceIdleSeconds)))))
        invalidatePrepared("policy-changed", true);
    });
    preparationEnabled = true;
    // One in-flight, read-only refresh; no polling writes or persistent grants.
    setInterval(function () { return refreshPrepared(); }, 125);
  }
  chrome.runtime.onMessage.addListener(function (message, sender, respond) {
    if (!message || (!/^SIGNAL_PRESENCE_/.test(message.type || "") &&
        !/^SIGNAL_PROFILE_WIDGET_/.test(message.type || ""))) return false;
    var traceRpc = /^(SIGNAL_PRESENCE_AUTHORIZE|SIGNAL_PRESENCE_VALIDATE)$/.test(message.type) && sender && sender.id === chrome.runtime.id && sender.frameId === 0 && sender.tab && typeof performance !== "undefined" && typeof performance.now === "function";
    var rpcStart = traceRpc ? performance.now() : null, rpcReady = null, rpcTrace=traceRpc?{}:null;
    var answerRpc=/^(SIGNAL_PRESENCE_AUTHORIZE|SIGNAL_PRESENCE_VALIDATE|SIGNAL_PRESENCE_RELEASE)$/.test(message.type);
    var leaseAtReceive=activeLease, presenceAtReceive=snapshot();
    var work = (answerRpc?waitAuthStartup():startupReady.then(function(){return true;})).then(function (startupOk) {
      if (traceRpc) rpcReady = performance.now();
      if(!startupOk)return {ok:false,error:"authorization-startup-unavailable"};
      if (message.type === "SIGNAL_PRESENCE_CONFIG_PATCH") return handlePreferencePatch(message, sender);
      if (/^SIGNAL_PROFILE_WIDGET_/.test(message.type || "")) {
        return message.type === "SIGNAL_PROFILE_WIDGET_STATUS" ? handleQuickWidgetMessage(message, sender) :
          policyOperation(function () { return handleQuickWidgetMessage(message, sender); });
      }
      if (message.type === "SIGNAL_PRESENCE_VALIDATE") return validateAuthorization(message, sender, rpcTrace);
      if (message.type === "SIGNAL_PRESENCE_RELEASE") return releaseAuthorization(message, sender);
      if (message.type === "SIGNAL_PRESENCE_AUTHORIZE") return authorize(message, sender, rpcTrace);
      if (message.type === "SIGNAL_PRESENCE_END") {
        var endFacts=answerSenderFacts(sender);
        if(!endFacts.exact)return {ok:false,error:"sender-not-authorized",senderDenial:senderDenial(endFacts,"PRESENCE_END_IDENTITY"),state:snapshot()};
        if(!Number.isInteger(message.generation)||message.generation!==generation||!armIdentity||message.armIdentity!==armIdentity)return {ok:false,error:"stale-offline-observation",state:snapshot()};
        return deferOfflineHandoff(message,sender);
      }
      if (!popup(sender)) return { ok: false, error: "popup-only" };
      if (message.type === "SIGNAL_PRESENCE_ARM") return policyOperation(async function () {
        var seconds = Number(message.idleSeconds);
        return persistArm(await arm(seconds), seconds);
      });
      if (message.type === "SIGNAL_PRESENCE_PAUSE") return policyOperation(pausePolicy);
      if (message.type === "SIGNAL_PRESENCE_IDLE_SET") return policyOperation(function () {
        return changeIdlePolicy(Number(message.idleSeconds));
      });
      return { ok: true, state: snapshot() };
    });
    work.then(function(result){
      if(traceRpc&&result&&typeof result==="object"){try{var end=performance.now();result=Object.assign({},result,{obsRpc:{handlerMs:end-rpcStart,startupMs:rpcReady===null?null:rpcReady-rpcStart,workerOriginMs:performance.timeOrigin,verificationSource:rpcTrace.verificationSource||null,coldChecks:rpcTrace.coldChecks?Object.assign({},rpcTrace.coldChecks):null,pinnedProof:rpcTrace.pinnedProof?Object.assign({},rpcTrace.pinnedProof):null}});}catch(_){} }
      var diagnostic=null;
      try{if((answerRpc&&result&&result.ok===false)||message.type==="SIGNAL_PRESENCE_END"){
        diagnostic=acDecisionDiagnostic(message,sender,result||{},leaseAtReceive,presenceAtReceive);
        if(result&&result.ok===false)result=Object.assign({},result,{authorizationDiagnostic:diagnostic});
      }}catch(_){}
      if(traceRpc&&result&&result.obsRpc){try{result.obsRpc.responseReadyMs=performance.now()-rpcStart;}catch(_){} }
      respond(result);
      try{if(diagnostic)queueAcDiagnostic(diagnostic);else if(traceRpc&&result&&result.obsRpc)queueAcDiagnostic({schema:1,kind:"RPC_TERMINAL",at:new Date().toISOString(),stage:message.type,reason:result.ok===true?"OK":"UNKNOWN",attemptId:acOpaqueId(message.attemptId),requestId:acOpaqueId(message.requestId),obsRpc:result.obsRpc});}catch(_){}
    }).catch(function () {
      if (["SIGNAL_PRESENCE_CONFIG_PATCH", "SIGNAL_PRESENCE_STATUS", "SIGNAL_PROFILE_WIDGET_STATUS", "SIGNAL_PROFILE_WIDGET_HIDE"].includes(message.type)) {
        respond({ ok: false, error: "preference-or-status-unavailable" }); return;
      }
      disarm("verification-error-confirm-again"); respond({ ok: false, error: reason });
    });
    return true;
  });
})(typeof self !== "undefined" ? self : globalThis);