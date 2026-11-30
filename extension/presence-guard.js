/* Presence authorization is ephemeral: storage preferences never arm the guard. */
(function (root) {
  "use strict";
  var SESSION_KEY = "signalPresenceGuardSession";
  var armed = false, generation = 0, threshold = 0, lastContinuityAt = Date.now();
  var consumed = new Set(), busy = false, activeLease = null;
  var sessionWriteQueue = Promise.resolve(), startupReady = Promise.resolve();
  var lastPresenceCheck = { state: "unknown", trigger: "startup", checkedAt: null, error: null };
  var NOTIFICATION_SESSION_KEY = "signalNotificationPermission";
  var notificationPermissionState = { permission: "unknown", verifiedAt: 0, tabId: null };
  var RESTORE_RETRY_ALARM = "signal-presence-restore-retry";
  var restoreRetryPending = false;
  var PROFILE = "https://app.cloudinterpreter.com/profile/cmu2wuz1v0uwr07adbzb9djfz";
  var KEY = "signalPresenceGuard";
  var reason = "confirmation-required";
  var allowedSeconds = [60, 180, 300, 600];
  function isQuickWidgetProfileUrl(raw) {
    try {
      var parsed = new URL(String(raw || ""));
      return parsed.origin === "https://app.cloudinterpreter.com" && /^\/profile\/[^/]+(?:\/(?:appointments|logs))?$/.test(parsed.pathname);
    } catch (_) { return false; }
  }
  function isQuickWidgetCallUrl(raw) {
    try { var parsed = new URL(String(raw || "")); return parsed.origin === "https://app.cloudinterpreter.com" && /^\/call\//.test(parsed.pathname); }
    catch (_) { return false; }
  }
  async function quickWidgetContext(sender) {
    try {
      if (!sender || sender.id !== chrome.runtime.id || !sender.tab || Number(sender.frameId || 0) !== 0 || !isQuickWidgetProfileUrl(sender.url)) return null;
      var tab = await chrome.tabs.get(Number(sender.tab.id));
      if (!tab || !isQuickWidgetProfileUrl(tab.url)) return null;
      var results = await Promise.all([
        chrome.storage.local.get(["effectifConfig","effectifState","signalLabLock"]),
        chrome.tabs.query({})
      ]);
      if (!Array.isArray(results[1])) return null;
      var stored = results[0] || {};
      var cfg = stored.effectifConfig || {};
      var state = stored.effectifState || {};
      var lease = state.hotLoadLease || {};
      var activeCallState = !!(String(state.callId || "").trim() || state.callStartedAt || state.pendingCall || state.pendingCallEnd || lease.phase === "active-call" || String(lease.callId || "").trim());
      var activeCallTab = results[1].some(function (item) { return item && (isQuickWidgetCallUrl(item.url) || isQuickWidgetCallUrl(item.pendingUrl)); });
      return { tab: tab, config: cfg, state: state, labLocked: stored.signalLabLock === true, activeCall: activeCallState || activeCallTab };
    } catch (_) { return null; }
  }
  async function handleQuickWidgetMessage(message, sender) {
    var context = await quickWidgetContext(sender);
    if (!context) return { ok: false, allowed: false, visible: false, reason: "profile-route-not-authorized" };
    if (context.activeCall) return { ok: true, allowed: false, visible: false, activeCall: true, reason: "active-call" };
    var cfg = context.config || {};
    if (message.type === "SIGNAL_PROFILE_WIDGET_STATUS") {
      return { ok: true, allowed: true, visible: cfg.quickAutoAnswerWidgetEnabled !== false, activeCall: false,
        autoAnswerEnabled: cfg.autoAnswerEnabled === true && armed === true, armed: armed === true,
        idleSeconds: Number(cfg.presenceIdleSeconds) || 300, presence: snapshot(), labLocked: context.labLocked };
    }
    if (context.labLocked) return { ok: false, error: "laboratory-lock", state: snapshot() };
    if (message.type === "SIGNAL_PROFILE_WIDGET_PAUSE") {
      var paused = disarm("manual-pause");
      await chrome.storage.local.set({ effectifConfig: Object.assign({}, cfg, { autoAnswerEnabled: false }) });
      return { ok: true, state: paused, autoAnswerEnabled: false };
    }
    var seconds = Number(message.idleSeconds || cfg.presenceIdleSeconds);
    if (!allowedSeconds.includes(seconds)) return { ok: false, error: "choose-idle-limit", state: snapshot() };
    if (message.type === "SIGNAL_PROFILE_WIDGET_IDLE_SET") {
      var changed = disarm("settings-changed-confirm-again");
      await chrome.storage.local.set({ effectifConfig: Object.assign({}, cfg, { autoAnswerEnabled: false, presenceIdleSeconds: seconds }) });
      return { ok: true, state: changed, idleSeconds: seconds, autoAnswerEnabled: false };
    }
    if (message.type === "SIGNAL_PROFILE_WIDGET_ARM") {
      var result = await arm(seconds);
      if (!result.ok) return result;
      var rechecked = await quickWidgetContext(sender);
      if (!rechecked || rechecked.activeCall || rechecked.labLocked) {
        var revoked = disarm("active-call-detected-confirm-again");
        await chrome.storage.local.set({ effectifConfig: Object.assign({}, cfg, { autoAnswerEnabled: false }) });
        return { ok: false, error: "active-call-or-safety-state-changed", state: revoked };
      }
      await chrome.storage.local.set({ effectifConfig: Object.assign({}, rechecked.config || cfg, { autoAnswerEnabled: true, presenceIdleSeconds: seconds }) });
      return { ok: true, state: snapshot(), autoAnswerEnabled: true };
    }
    return { ok: false, error: "unsupported-widget-message" };
  }

  function snapshot() { return { armed: armed, generation: generation, idleSeconds: threshold, reason: reason, lastPresenceCheck: Object.assign({}, lastPresenceCheck) }; }
  function recordPresenceCheck(result, trigger) {
    lastPresenceCheck = {
      state: result && result.state || "unavailable",
      trigger: String(trigger || "unknown").slice(0, 60),
      checkedAt: new Date().toISOString(),
      error: result && result.error ? String(result.error).slice(0, 120) : null
    };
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
      startupReady = restorePresenceSession();
    }, 30000);
  }
  function publish() {
    // Only arm state, never input, captions or desktop content, is persisted locally.
    return chrome.storage.local.set({ signalPresenceGuard: snapshot() }).catch(function () {});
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
      generation: generation, idleSeconds: threshold, armedAt: Date.now()
    };
    return queueSessionWrite(function () {
      var patch = {}; patch[SESSION_KEY] = saved;
      return chrome.storage.session.set(patch);
    });
  }
  function disarm(why) {
    armed = false; generation++; reason = why || "confirmation-required";
    consumed.clear(); activeLease = null;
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
    var manifest = chrome.runtime.getManifest ? chrome.runtime.getManifest() : null;
    var popupPath = manifest && manifest.action && manifest.action.default_popup;
    return sender && sender.id === chrome.runtime.id && !sender.tab &&
      typeof popupPath === "string" && popupPath.length > 0 &&
      sender.url === chrome.runtime.getURL(popupPath);
  }
  async function arm(seconds) {
    await startupReady;
    if (!notificationGateReady()) return { ok:false,error:"notifications-permission-required",state:snapshot() };
    disarm("checking-presence");
    if (!allowedSeconds.includes(seconds)) return { ok: false, error: "choose-idle-limit", state: snapshot() };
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
    threshold = seconds; lastContinuityAt = Date.now(); armed = true; reason = "explicit-availability";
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
  function profileSenderFailureCode(sender) {
    if (!sender) return "sender-missing";
    if (sender.id !== chrome.runtime.id) return "extension-id-mismatch";
    if (sender.frameId !== 0) return "top-frame-required";
    if (!sender.tab) return "tab-missing";
    if (!Number.isInteger(sender.tab.id)) return "tab-id-invalid";
    if (!isAuthorizedProfileUrl(sender.url)) return "sender-url-not-authorized-profile";
    return null;
  }
  function profile(sender) {
    // sender.tab.url is a Chrome snapshot and can lag a SPA route transition.
    // authorize() independently re-reads the live tab with chrome.tabs.get() before granting.
    return profileSenderFailureCode(sender) === null;
  }
  function isAuthorizedReleaseUrl(raw) {
    try {
      var url = new URL(String(raw || ""));
      if (url.origin !== "https://app.cloudinterpreter.com" || url.username || url.password) return false;
      var path = url.pathname.replace(/\/+$/, "");
      if (path === "/profile/cmu2wuz1v0uwr07adbzb9djfz") return true;
      if (path.indexOf("/call/") !== 0) return false;
      var callId = path.slice("/call/".length);
      return !!callId && callId.indexOf("/") === -1;
    } catch (_) { return false; }
  }
  function releaseSender(sender) {
    // sender.tab.url is a potentially stale Chrome snapshot during a SPA navigation.
    // Trust the browser-provided frame URL, then verify the live tab asynchronously
    // in the lease consume/release paths below.
    return !!sender && sender.id === chrome.runtime.id && sender.frameId === 0 &&
      !!sender.tab && Number.isInteger(sender.tab.id) && isAuthorizedReleaseUrl(sender.url);
  }
  async function releaseSenderAndLiveTab(sender) {
    if (!releaseSender(sender)) return false;
    try {
      var currentTab = await chrome.tabs.get(sender.tab.id);
      return isAuthorizedReleaseUrl(currentTab && currentTab.url);
    } catch (_) { return false; }
  }

  function notificationSender(sender) {
    if (!sender || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab || !Number.isInteger(sender.tab.id)) return false;
    try { return new URL(String(sender.url || "")).origin === "https://app.cloudinterpreter.com" &&
      new URL(String(sender.tab.url || "")).origin === "https://app.cloudinterpreter.com"; } catch (_) { return false; }
  }
  function activeCallPage(raw) {
    try { var u=new URL(String(raw||"")); return u.origin==="https://app.cloudinterpreter.com" && u.pathname.indexOf("/call/")===0; } catch (_) { return false; }
  }
  function notificationGateReady() {
    return notificationPermissionState.permission==="granted" && Number.isFinite(Number(notificationPermissionState.verifiedAt)) &&
      Date.now()-Number(notificationPermissionState.verifiedAt)<=120000;
  }
  async function updateNotificationPermission(message,sender) {
    if(!notificationSender(sender))return{ok:false,error:"sender-not-authorized"};
    var permission=String(message&&message.permission||"unknown");
    if(!["default","denied","granted"].includes(permission))permission="unknown";
    var previous=notificationPermissionState.permission;
    notificationPermissionState={permission:permission,verifiedAt:Date.now(),tabId:Number(sender.tab.id)};
    try{await chrome.storage.session.set({[NOTIFICATION_SESSION_KEY]:notificationPermissionState});}catch(_){}
    if(permission!=="granted"){
      if(armed||activeLease)disarm("notifications-"+permission+"-confirm-again");
      else{reason="notifications-"+permission+"-confirm-again";await publish();}
    }else if(previous!=="granted")await publish();
    return{ok:true,permission:permission,state:snapshot()};
  }
  function invalidateHotGrant(reasonCode) {
    if(activeLease&&activeLease.hotGrant===true){activeLease=null;return{ok:true,invalidated:true,reason:reasonCode||"invalidated"};}
    return{ok:true,invalidated:false,reason:reasonCode||"no-hot-grant"};
  }
  async function refreshCallState() {
    if(!chrome.tabs||typeof chrome.tabs.query!=="function")return{ok:false,error:"tabs-api-unavailable"};
    var tabs=await chrome.tabs.query({url:"https://app.cloudinterpreter.com/*"});
    var calls=(tabs||[]).filter(function(tab){return activeCallPage(tab&&tab.url);});
    if(calls.length)invalidateHotGrant("active-call-tab");
    (tabs||[]).filter(function(tab){return isAuthorizedProfileUrl(tab&&tab.url);}).forEach(function(tab){
      try{var p=chrome.tabs.sendMessage(tab.id,{type:"SIGNAL_PRESENCE_ACTIVE_CALL_STATE",activeCallCount:calls.length});if(p&&p.catch)p.catch(function(){});}catch(_){}
    });
    return{ok:true,activeCallCount:calls.length};
  }
  async function consumeHotGrant(message,sender) {
    await startupReady;continuity();
    if(!await releaseSenderAndLiveTab(sender))return{ok:false,error:"sender-not-authorized"};
    var id=String(message&&message.requestId||"");
    if(!id||!activeLease||activeLease.hotGrant!==true||activeLease.requestId!==id||activeLease.tabId!==sender.tab.id)return{ok:false,error:"hot-grant-mismatch"};
    if(Date.now()>=activeLease.expiresAt||!notificationGateReady()||!armed){activeLease=null;return{ok:false,error:"hot-grant-expired-or-revoked"};}
    activeLease.hotGrant=false;activeLease.expiresAt=Date.now()+15000;
    return{ok:true,consumed:true,generation:activeLease.generation};
  }
  async function releaseAuthorization(message, sender) {
    await startupReady;
    continuity();
    if (!await releaseSenderAndLiveTab(sender)) return { ok: false, error: "sender-not-authorized" };
    var requestId = String(message && message.requestId || "");
    if (!requestId) return { ok: false, error: "request-id-required" };
    if (activeLease && Date.now() >= activeLease.expiresAt) activeLease = null;
    if (!activeLease) return { ok: true, released: false, reason: "no-active-lease" };
    if (activeLease.requestId !== requestId || activeLease.tabId !== sender.tab.id) {
      return { ok: false, error: "lease-mismatch" };
    }
    var releasedGeneration = activeLease.generation;
    activeLease = null;
    return { ok: true, released: true, generation: releasedGeneration };
  }
  async function authorize(message, sender) {
    await startupReady;
    continuity();
    if (!armed && reason === "presence-verification-pending") { startupReady = restorePresenceSession(); await startupReady; }
    var senderFailureCode = profileSenderFailureCode(sender);
    if (senderFailureCode) return { ok:false,error:"sender-not-authorized",senderFailureCode:senderFailureCode,state:snapshot() };
    if (!notificationGateReady()) { if(armed||activeLease)disarm("notifications-permission-required-confirm-again"); return{ok:false,error:"notifications-permission-required",state:snapshot()}; }
    if (!armed) return { ok:false,error:"presence-disarmed",state:snapshot() };
    if (busy) return { ok:false,error:"authorization-busy",state:snapshot() };
    if (message.modality !== "OPI") return { ok: false, error: "modality-not-eligible", state: snapshot() };
    var requestId = String(message.requestId || "");
    if (!requestId) return { ok: false, error: "request-id-required", state: snapshot() };
    if (activeLease && Date.now() >= activeLease.expiresAt) activeLease = null;
    if (activeLease) return { ok: false, error: "authorization-lease-active", state: snapshot() };
    busy = true;
    try {
      var epoch = generation, started = Date.now();
      // The incoming dialog is short-lived. Run independent read-only checks in parallel,
      // then apply the same authorization gates before granting the one-use lease.
      var checks = await Promise.all([
        chrome.storage.local.get(["signalLabLock", "effectifConfig"]),
        idleState(threshold),
        chrome.tabs.query({ url: "https://app.cloudinterpreter.com/call/*" }),
        chrome.tabs.get(sender.tab.id)
      ]);
      var values = checks[0], presence = checks[1], activeCalls = checks[2], tab = checks[3];
      await recordPresenceCheck(presence, "authorization");
      if(!notificationGateReady()){if(armed||activeLease)disarm("notifications-permission-required-confirm-again");return{ok:false,error:"notifications-permission-required",state:snapshot()};}
      if (values.signalLabLock === true || !values.effectifConfig || values.effectifConfig.autoAnswerEnabled !== true) return { ok: false, error: "disabled-or-lab" };
      if (presence.state === "idle") { disarm("idle-confirm-again"); return { ok: false, error: reason, state: snapshot() }; }
      if (presence.state === "locked") { disarm("locked-confirm-again"); return { ok: false, error: reason, state: snapshot() }; }
      if (presence.state !== "active") return { ok: false, error: "presence-check-unavailable", state: snapshot() };
      if (activeCalls.length) return { ok: false, error: "call-already-open" };
      if (!isAuthorizedProfileUrl(tab.url)) return { ok: false, error: "route-changed" };
      var key = sender.tab.id + ":" + requestId;
      if (consumed.has(key) || !armed || epoch !== generation || Date.now() - started > 1000) return { ok: false, error: "stale-or-used" };
      consumed.add(key);
      if (consumed.size > 1000) { disarm("confirmation-required"); return { ok: false, error: reason }; }
      var hotGrant=message.hotGrant===true;
      activeLease={requestId:requestId,tabId:sender.tab.id,generation:generation,expiresAt:Date.now()+(hotGrant?2500:15000),hotGrant:hotGrant};
      return{ok:true,hotGrant:hotGrant,requestId:requestId,generation:generation,expiresAt:hotGrant?activeLease.expiresAt:Date.now()+500,verificationMs:Date.now()-started,state:snapshot()};
    } catch (_) {
      // An unavailable browser/storage API rejects this attempt, not the explicit session authorization.
      recordPresenceCheck({ state: "unavailable", error: "authorization-api-error" }, "authorization-exception").catch(function () {});
      return { ok: false, error: "authorization-verification-unavailable", state: snapshot() };
    }
    finally { busy = false; }
  }
  async function toggleFromKeyboard() {
    await startupReady;
    if (armed) return { ok: true, state: disarm("manual-pause") };
    var stored = await chrome.storage.local.get(["effectifConfig"]);
    var cfg = stored.effectifConfig || {};
    var result = await arm(Number(cfg.presenceIdleSeconds));
    if (result.ok) await chrome.storage.local.set({ effectifConfig: Object.assign({}, cfg, { autoAnswerEnabled: true }) });
    return result;
  }
  async function restorePresenceSession() {
    var epoch = generation;
    try {
      if(chrome.storage.session&&chrome.storage.session.get){var perm=await chrome.storage.session.get([NOTIFICATION_SESSION_KEY]);if(perm&&perm[NOTIFICATION_SESSION_KEY])notificationPermissionState=Object.assign({},notificationPermissionState,perm[NOTIFICATION_SESSION_KEY]);}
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
      if (saved.version !== 1 || saved.extensionId !== chrome.runtime.id || !allowedSeconds.includes(seconds)) { disarm("session-state-invalid-confirm-again"); return; }
      if(!notificationGateReady()){disarm("notifications-permission-required-confirm-again");return;}
      var current = await chrome.storage.local.get(["signalLabLock", "effectifConfig"]);
      if (current.signalLabLock === true || !current.effectifConfig ||
          current.effectifConfig.autoAnswerEnabled !== true) {
        disarm(current.signalLabLock === true ? "laboratory" : "settings-changed-confirm-again");
        return;
      }
      var presence = await idleState(seconds);
      await recordPresenceCheck(presence, "session-restore");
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
      clearRestoreRetry();
      threshold = seconds;
      if (Number.isInteger(saved.generation)) generation = Math.max(generation, saved.generation);
      armed = true;
      reason = "explicit-availability-resumed";
      lastContinuityAt = Date.now();
      consumed.clear();
      activeLease = null;
      await publish();
    } catch (_) {
      armed = false;
      reason = "presence-verification-pending";
      await recordPresenceCheck({ state: "unavailable", error: "session-restore-api-error" }, "session-restore-exception");
      scheduleRestoreRetry();
    }
  }
  root.SignalPresenceGuard = { snapshot:snapshot,disarm:disarm,arm:arm,authorize:authorize,releaseAuthorization:releaseAuthorization,toggleFromKeyboard:toggleFromKeyboard,invalidateHotGrant:invalidateHotGrant,refreshCallState:refreshCallState,notificationGateReady:notificationGateReady };
  startupReady = restorePresenceSession();
  if (chrome.alarms && chrome.alarms.onAlarm) chrome.alarms.onAlarm.addListener(function (alarm) {
    if (!alarm || alarm.name !== RESTORE_RETRY_ALARM) return;
    restoreRetryPending = false;
    startupReady = restorePresenceSession();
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
    if (changes.effectifConfig) {
      var after = changes.effectifConfig.newValue || {};
      if (after.autoAnswerEnabled !== true || (armed && Number(after.presenceIdleSeconds) !== threshold)) disarm("settings-changed-confirm-again");
    }
  });
  chrome.runtime.onMessage.addListener(function (message, sender, respond) {
    if (!message || (!/^SIGNAL_PRESENCE_/.test(message.type || "") && !/^SIGNAL_PROFILE_WIDGET_/.test(message.type || ""))) return false;
    var work = startupReady.then(function () {
      if (message.type && /^SIGNAL_PROFILE_WIDGET_/.test(message.type)) return handleQuickWidgetMessage(message, sender);
      if(message.type==="SIGNAL_PRESENCE_NOTIFICATION_PERMISSION")return updateNotificationPermission(message,sender);
      if(message.type==="SIGNAL_PRESENCE_PREPARE_HOT_GRANT")return authorize({modality:"OPI",requestId:message.requestId,hotGrant:true},sender);
      if(message.type==="SIGNAL_PRESENCE_HOT_GRANT_CONSUME")return consumeHotGrant(message,sender);
      if(message.type==="SIGNAL_PRESENCE_HOT_GRANT_INVALIDATE"){if(!releaseSender(sender))return{ok:false,error:"sender-not-authorized"};return invalidateHotGrant(String(message.reason||"content-invalidated"));}
      if(message.type==="SIGNAL_PRESENCE_CALL_ACTIVE"){if(!releaseSender(sender))return{ok:false,error:"sender-not-authorized"};if(message.active===true)invalidateHotGrant("active-call-tab");return refreshCallState();}
      if (message.type === "SIGNAL_PRESENCE_RELEASE") return releaseAuthorization(message, sender);
      if (message.type === "SIGNAL_PRESENCE_AUTHORIZE") return authorize(message, sender);
      if (message.type === "SIGNAL_PRESENCE_END" && profile(sender)) return { ok: true, state: disarm("session-ended-confirm-again") };
      if (!popup(sender)) return { ok: false, error: "popup-only" };
      if (message.type === "SIGNAL_PRESENCE_ARM") return arm(Number(message.idleSeconds));
      if (message.type === "SIGNAL_PRESENCE_PAUSE") return { ok: true, state: disarm("manual-pause") };
      return { ok: true, state: snapshot() };
    });
    work.then(respond).catch(function () { disarm("verification-error-confirm-again"); respond({ ok: false, error: reason }); });
    return true;
  });
})(typeof self !== "undefined" ? self : globalThis);