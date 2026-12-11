importScripts("presence-guard.js","transcription-disabled.js","dialogue-engine.js","telemetry-db.js","observability-relay.js","observation-sync.js","platform-screenshot.js","auth-bootstrap.js","missed-call-observation.js");
importScripts("tra-opi/source-context.js","tra-opi/protocol.js","tra-opi/live-broker.js");

  function broadcastQuickWidgetRemoval(reason) {
    chrome.tabs.query({ url: "https://app.cloudinterpreter.com/profile/*" }).then(function (tabs) {
      (tabs || []).forEach(function (tab) {
        if (tab && Number.isInteger(Number(tab.id))) {
          chrome.tabs.sendMessage(Number(tab.id), {
            type: "SIGNAL_PROFILE_WIDGET_FORCE_REMOVE",
            reason: reason || "active-call-detected"
          }).catch(function () {});
        }
      });
    }).catch(function () {});
  }
  chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
    var url = String(changeInfo && changeInfo.url || tab && tab.url || "");
    if (/^https:\/\/app\.cloudinterpreter\.com\/call\/[^/]+/.test(url)) {
      broadcastQuickWidgetRemoval("call-route-opened");
    }
  });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local" || !changes.effectifState) return;
    var state = changes.effectifState.newValue || {};
    var lease = state.hotLoadLease || {};
    if (String(state.callId || "").trim() || state.callStartedAt || state.pendingCall ||
        state.pendingCallEnd || lease.phase === "active-call" || String(lease.callId || "").trim()) {
      broadcastQuickWidgetRemoval("active-call-state");
    }
  });
(function () {
  "use strict";
  // OPI requires positive source document identity, unlike native-text URL fallback.
  // No mutation, telemetry, permission prompt, capture or provider grant in these handlers.
  async function readOpiSourceContext(sender){
    if(!sender||sender.id!==chrome.runtime.id||sender.frameId!==0||!Number.isSafeInteger(sender.tab?.id))return {ok:false,reasonCode:"source-sender"};
    if(!globalThis.SignalOpiSource)return {ok:false,reasonCode:"source-unavailable"};
    return SignalOpiSource.readBoundContext({sender,extensionId:chrome.runtime.id,profilePath:AUTHORIZED_PROFILE_PATH,
      readTab:tabId=>chrome.tabs.get(tabId),
      readState:async()=>{const stored=await chrome.storage.local.get(["effectifState","signalLabLock"]);
        return {state:stored.effectifState,labLocked:stored.signalLabLock===true||SignalCaptionLab.active()};},
      executeScript:spec=>chrome.scripting.executeScript(spec)});
  }
  async function inspectOpiSourceTopology(sender){
    const before=await readOpiSourceContext(sender);
    if(!before.ok)return before;
    const result=await chrome.scripting.executeScript({target:{tabId:before.tabId,documentIds:[before.documentId]},world:"MAIN",func:SignalOpiSource.probe,args:[before.callId]});
    const after=await readOpiSourceContext(sender);
    if(!SignalOpiSource.same(before,after)||result.length!==1||result[0].frameId!==0||result[0].documentId!==before.documentId)
      return {ok:false,reasonCode:"identity-lost"};
    const topology=SignalOpiSource.topology(result[0].result);
    return topology.ok?{ok:true,context:after,topology,captureAuthorized:false,rolesVerified:false}:topology;
  }
  // No provider endpoint or secret is provisioned in the current MSI release.
  // Set only the exact independently attested MSI relay URL when deploying it,
  // with a matching CSP allowlist. Never reuse the Observability relay.
  const MSI_OPI_RELAY_ENDPOINT = null;
  const opiLiveBroker=globalThis.SignalOpiLiveBroker&&typeof globalThis.fetch==="function"?SignalOpiLiveBroker.createOpiLiveBroker({
    endpoint:MSI_OPI_RELAY_ENDPOINT,readContext:readOpiSourceContext,inspectTopology:inspectOpiSourceTopology
  }):null;
  function trustedOpiGrantSender(sender){
    return sender?.id===chrome.runtime.id&&sender.url===chrome.runtime.getURL(extensionResource("ui/popup.html"));
  }
  chrome.runtime.onConnect.addListener(port=>{opiLiveBroker?.attach(port);});
  chrome.tabs.onRemoved.addListener(tabId=>opiLiveBroker?.closeTab(tabId));
  chrome.tabs.onUpdated.addListener((tabId,change)=>{
    if(change.url||change.discarded===true)opiLiveBroker?.closeTab(tabId);
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=="local")return;
    const a=changes.effectifState?.oldValue,b=changes.effectifState?.newValue;
    const keys=["callId","callSourceTabId","callStartedAt","pendingCallEnd","microphoneMuted","microphoneOutputMuted","microphoneMuteStatus","microphoneOutputStatus","microphoneOutputSenderCount","microphoneOutputTrackCount"];
    if(changes.signalLabLock||changes.effectifState&&keys.some(k=>a?.[k]!==b?.[k]))opiLiveBroker?.refreshAll();
  });


  function extensionResource(path) { if(path === "manifest.json") return path; var m=chrome.runtime.getManifest(); return m.background && String(m.background.service_worker).indexOf("extension/")===0 ? "extension/"+path : path; }
  function runExtensionScript(spec) { if(spec.files) spec=Object.assign({},spec,{files:spec.files.map(extensionResource)}); return chrome.scripting.executeScript(spec); }
  var GROQ_MODEL = "whisper-large-v3-turbo";
  var AUTHORIZED_ORIGIN = "https://app.cloudinterpreter.com";
  var AUTHORIZED_PROFILE_PATH = "/profile/cmu2wuz1v0uwr07adbzb9djfz";
  var OFFICIAL_STATS_URL = AUTHORIZED_ORIGIN + "/profile/cmu2wuz1v0uwr07adbzb9djfz/logs";
  var GROQ_USD_PER_AUDIO_HOUR = 0.04;
  var DEFAULT_CONFIG = {
    targetHost: "app.cloudinterpreter.com",
    autoAnswerEnabled: false,
    observationEnabled: true,
    networkTelemetryEnabled: true,
    performanceTelemetryEnabled: true,
    interactionTelemetryEnabled: true,
    telemetryRetentionDays: 180,
    telemetryMaxEvents: 250000,
    telemetryHeartbeatSeconds: 30,
    soundEnabled: true,
    volume: 0.8,
    transcriptionAvailable: false,
    transcriptionEnabled: false,
    liveCaptionOverlayEnabled: false,
    liveCaptionInterpreterEnabled: false,
    liveCaptionBilingualTabEnabled: false,
    instantPreviewEnabled: false,
    audioSafetyMode: true,
    opiRatePerMinute: 0.20,
    vriRatePerMinute: 0.25,
    currency: "USD",
    billingRule: "pro_rata_by_second_assumed",
    overlayEnabled: true,
    overlaysGlobalEnabled: true,
  quickAutoAnswerWidgetEnabled: true,
    overlayCompact: true,
    usdMxnRate: null,
    exchangeRateDate: null,
    exchangeRateUpdatedAt: null,
    exchangeRateSource: "Frankfurter / European Central Bank",
    groqModel: GROQ_MODEL,
    groqEstimatedUsdPerAudioHour: GROQ_USD_PER_AUDIO_HOUR
  };
  var offscreenCreation = null;
  var captionCaptureBlock = null;
  var eventQueue = Promise.resolve(), lastCommitTiming=null, eventQueueFailures=0, eventSequenceHighWater=null, lastRingCustodyEvidence=null;
  var eventQueueDepth=0,eventQueueOldestMono=null;
  var stateQueue = Promise.resolve();
  var cachedConfig = Object.assign({}, DEFAULT_CONFIG);
  var signalGroqQueue = Promise.resolve();
  var earningsSyncQueue = Promise.resolve();
  var microphoneMuteQueue = Promise.resolve();
  var captionPreviewDispatcher = null;
  var captionPreviewLastErrorAt = Object.create(null);

  var CAPTION_SESSION_KEY = "signalCaptionOverlaySession";
  var CAPTION_HISTORY_LIMIT = 800;
  var YOUTUBE_CAPTION_SESSION_KEY = "signalYoutubeCaptionPreview";
  var captionHistoryQueue = Promise.resolve();
  var captionSessionMemory = { callId: null, sourceTabId: null, rows: [], ended: false, updatedAt: 0 };

  function isCaptionTestVideoUrl(value) {
    try {
      var parsed = new URL(String(value || ""));
      return parsed.hostname === "www.youtube.com" && parsed.pathname === "/watch" &&
        parsed.searchParams.get("v") === "TshOFzKQfG8";
    } catch (_) { return false; }
  }

  async function readYoutubeCaptionPreviewState() {
    try {
      var stored = await chrome.storage.session.get([YOUTUBE_CAPTION_SESSION_KEY]);
      return stored[YOUTUBE_CAPTION_SESSION_KEY] || { active: false, tabId: null, sessionId: null };
    } catch (_) { return { active: false, tabId: null, sessionId: null }; }
  }

  async function setYoutubeCaptionPreviewState(value) {
    var next = Object.assign({ active: false, tabId: null, sessionId: null, startedAt: null }, value || {});
    try { await chrome.storage.session.set({ [YOUTUBE_CAPTION_SESSION_KEY]: next }); } catch (_) {}
    return next;
  }

  async function notifyYoutubeCaptionPreview(tabId, active, reason) {
    var id = validCaptionTabId(tabId);
    if (id == null) return;
    try {
      await chrome.tabs.sendMessage(id, {
        type: "SIGNAL_YOUTUBE_CAPTION_PREVIEW_STATUS", active: active === true,
        reason: String(reason || (active ? "started" : "stopped")).slice(0, 80)
      });
    } catch (_) {}
  }

  async function startYoutubeCaptionPreview() {
    return { ok: false, reasonCode: "transcription-temporarily-disabled", error: "Solo se muestra el texto nativo de Chrome; la captura de audio está deshabilitada." };
  }

  async function stopYoutubeCaptionPreview(tabId, reason) {
    var current = await readYoutubeCaptionPreviewState();
    var id = validCaptionTabId(tabId);
    if (current.active !== true) return { ok: true, active: false };
    if (id != null && Number(current.tabId) !== id) return { ok: false, active: true, error: "La captura activa pertenece a otra pestaña." };
    await setYoutubeCaptionPreviewState({
      active: false, tabId: current.tabId, sessionId: current.sessionId,
      startedAt: current.startedAt, stoppedAt: Date.now()
    });
    try {
      await chrome.runtime.sendMessage({
        target: "offscreen", type: "SIGNAL_STOP_YOUTUBE_CAPTION_PREVIEW",
        tabId: current.tabId, sessionId: current.sessionId, reason: String(reason || "user-stop")
      });
    } catch (_) {}
    await notifyYoutubeCaptionPreview(current.tabId, false, reason || "stopped");
    record("SIGNAL_YOUTUBE_CAPTION_PREVIEW_STOPPED", {
      tabId: current.tabId, sessionId: current.sessionId, reason: String(reason || "user-stop").slice(0, 80)
    }, "info", "caption");
    return { ok: true, active: false };
  }

  async function openCaptionLookup(kind, query) {
    var text = String(query || "").replace(/\s+/g, " ").trim().slice(0, 180);
    var mode = String(kind || "");
    if (!text) return { ok: false, error: "No hay texto para buscar." };
    var url;
    if (mode === "address") {
      url = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(text);
    } else if (mode === "phone") {
      url = "https://www.google.com/search?q=" + encodeURIComponent('"' + text + '" phone');
    } else if (mode === "term") {
      url = "https://www.linguee.com/english-spanish/search?source=auto&query=" + encodeURIComponent(text);
    } else {
      return { ok: false, error: "Tipo de búsqueda no permitido." };
    }
    await chrome.tabs.create({ url: url, active: true });
    return { ok: true, kind: mode };
  }

  function validCaptionTabId(value) {
    return value != null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  }

  function withCaptionSession(mutator) {
    var task = captionHistoryQueue.then(async function () {
      var stored = {};
      try {
        if (chrome.storage.session) stored = await chrome.storage.session.get([CAPTION_SESSION_KEY]);
      } catch (_) {}
      var current = stored[CAPTION_SESSION_KEY] || captionSessionMemory;
      current = {
        callId: current.callId == null ? null : String(current.callId),
        sourceTabId: validCaptionTabId(current.sourceTabId),
        rows: Array.isArray(current.rows) ? current.rows.filter(function (row) { return row.source === "chrome-live-caption"; }).slice(-CAPTION_HISTORY_LIMIT) : [],
        ended: current.ended === true,
        updatedAt: Number(current.updatedAt) || 0
      };
      var next = await mutator(current) || current;
      next.updatedAt = Date.now();
      captionSessionMemory = next;
      try {
        if (chrome.storage.session) await chrome.storage.session.set({ [CAPTION_SESSION_KEY]: next });
      } catch (_) {}
      return next;
    });
    captionHistoryQueue = task.catch(function () {});
    return task;
  }

  async function readCaptionSession() {
    await captionHistoryQueue;
    try {
      if (chrome.storage.session) {
        var stored = await chrome.storage.session.get([CAPTION_SESSION_KEY]);
        if (stored && stored[CAPTION_SESSION_KEY]) {
          captionSessionMemory = stored[CAPTION_SESSION_KEY];
          captionSessionMemory.rows = (captionSessionMemory.rows || []).filter(function (row) { return row.source === "chrome-live-caption"; });
          return captionSessionMemory;
        }
      }
    } catch (_) {}
    return captionSessionMemory;
  }

  function resetCaptionOverlaySession(sourceTabId, reason) {
    return withCaptionSession(function (current) {
      var newSource = validCaptionTabId(sourceTabId);
      return {
        callId: null,
        sourceTabId: newSource != null ? newSource : current.sourceTabId,
        rows: [],
        ended: false,
        resetReason: String(reason || "session-reset").slice(0, 80),
        updatedAt: Date.now()
      };
    }).then(function (session) {
      return dispatchCaptionOverlayMessage("SIGNAL_CAPTION_SESSION_RESET", {
        reason: String(reason || "session-reset")
      }, session.sourceTabId);
    }).catch(function () {});
  }

  function appendCaptionOverlayHistory(caption, sourceTabId) {
    return withCaptionSession(async function (current) {
      var tabId = validCaptionTabId(sourceTabId);
      var stateStored = await chrome.storage.local.get(["effectifState", "effectifConfig"]);
      var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stateStored.effectifState || {})));
      var config = Object.assign({}, DEFAULT_CONFIG, stateStored.effectifConfig || {});
      if (config.liveCaptionOverlayEnabled === false) return current;
      var stateSource = validCaptionTabId(state.callSourceTabId);
      var callId = state.callId == null ? current.callId : String(state.callId);
      if (current.sourceTabId != null && tabId != null && current.sourceTabId !== tabId) {
        current.rows = [];
        current.ended = false;
      }
      current.sourceTabId = tabId != null ? tabId : (stateSource != null ? stateSource : current.sourceTabId);
      current.callId = callId == null ? null : String(callId);
      var text = SignalCaptionCore.normalizeText(caption && caption.text).slice(0, 1500);
      if (!text) return current;
      var source = caption.source === "yo" ? "yo" : (caption.source === "chrome-live-caption" ? "chrome-live-caption" : "cliente");
      var language = SignalCaptionCore.resolveLanguage(caption.language, text);
      var now = Date.now();
      var lane = source === "yo" ? "yo" : "cliente";
      var candidate = null;
      for (var i = current.rows.length - 1; i >= 0; i -= 1) {
        var prior = current.rows[i];
        if ((prior.source === "yo" ? "yo" : "cliente") !== lane) continue;
        if (now - Number(prior.at || 0) > 12000) break;
        candidate = prior;
        break;
      }
      if (candidate) {
        var relation = SignalCaptionCore.captionRelation(candidate.text, text);
        if (relation === "duplicate") {
          candidate.at = now;
          if (language !== "unknown") candidate.language = language;
          candidate.live = caption.live === true;
          return current;
        }
        if (relation === "stale") return current;
        if (relation !== "new") {
          candidate.text = SignalCaptionCore.mergeCaptionText(candidate.text, text).slice(0, 1500);
          candidate.at = now;
          if (language !== "unknown" || candidate.language === "unknown") candidate.language = language;
          candidate.source = source;
          candidate.live = caption.live === true;
          return current;
        }
      }
      current.rows.push({
        id: String(caption.sequence || "") + "-" + now + "-" + current.rows.length,
        text: text,
        language: language,
        source: source,
        live: caption.live === true,
        at: now
      });
      if (current.rows.length > CAPTION_HISTORY_LIMIT) current.rows.splice(0, current.rows.length - CAPTION_HISTORY_LIMIT);
      current.ended = false;
      return current;
    });
  }

  async function dispatchCaptionOverlayMessage(type, payload, sourceTabId) {
    var stored = await chrome.storage.local.get(["effectifConfig", "effectifState"]);
    var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {});
    if (config.liveCaptionOverlayEnabled === false) return;
    var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
    var session = await readCaptionSession();
    var rememberedSource = validCaptionTabId(session.sourceTabId);
    var explicitSource = validCaptionTabId(sourceTabId);
    var stateSource = validCaptionTabId(state.callSourceTabId);
    var activeSource = explicitSource != null ? explicitSource :
      (hasActiveCall(state) && stateSource != null ? stateSource : rememberedSource != null ? rememberedSource : stateSource);
    var globalScope = config.liveCaptionOverlayScope === "all-tabs";
    var tabs = [];
    try { tabs = await chrome.tabs.query({}); } catch (_) {}
    var sends = tabs.map(function (tab) {
      if (!tab || tab.id == null || !/^https?:\/\//i.test(String(tab.url || ""))) return Promise.resolve();
      if (!globalScope && type !== "SIGNAL_CAPTION_SESSION_RESET" && Number(tab.id) !== activeSource) return Promise.resolve();
      try {
        var pending = chrome.tabs.sendMessage(tab.id, Object.assign({ type: type }, payload || {}));
        return pending && typeof pending.catch === "function" ? pending.catch(function () {}) : Promise.resolve();
      } catch (_) { return Promise.resolve(); }
    });
    await Promise.all(sends);
  }

  async function publishCaptionToOverlay(caption, sourceTabId) {
    if (!caption || !caption.text) return {forwarded:false};
    if (caption.source !== "chrome-live-caption" || caption.native !== true) {
      record("SIGNAL_CAPTION_NON_NATIVE_BLOCKED", { reasonCode: "transcription-temporarily-disabled", captureScope: "transcription-temporarily-disabled" }, "warn", "caption"); return {forwarded:false};
    }
    var stored = await chrome.storage.local.get(["effectifConfig"]);
    var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {});
    if (config.liveCaptionOverlayEnabled === false) return {forwarded:false};
    var session = await appendCaptionOverlayHistory(caption, sourceTabId);
    var latestRow = session.rows && session.rows.length ? session.rows[session.rows.length - 1] : null;
    await dispatchCaptionOverlayMessage("SIGNAL_CAPTION_UPDATE", {
      caption: Object.assign({}, caption, {
        text: String(caption.text).slice(0, 1500),
        timestamp: Date.now()
      })
    }, session.sourceTabId);
    // Send only a short-lived reader event. Do not persist ASR/native caption text
    // to the durable transcript database, call report, or telemetry relay.
    var captionTabId = validCaptionTabId(session.sourceTabId);
    if (latestRow && latestRow.source === "chrome-live-caption" &&
        Date.now() - Number(latestRow.at || 0) <= 5000 && signalActiveSessionId &&
        captionTabId != null) {
      var liveData = await loadSignalSessions();
      var liveSession = liveData.sessions.find(function (item) { return item.id === signalActiveSessionId; });
      if (liveSession && validCaptionTabId(liveSession.sourceTabId) === captionTabId) {
        broadcastSignalEvent({
          type: "signal.transcript.segment", sessionId: signalActiveSessionId,
          segment: {
            id: String(latestRow.id), speaker: "CLIENTE", text: String(latestRow.text || "").slice(0, 1500),
            timestamp: new Date(Number(latestRow.at) || Date.now()).toISOString(),
            source: "chrome-live-caption", language: String(latestRow.language || "unknown"),
            reason: "native-live-caption"
          }
        });
      }
    }
    return {forwarded:true};
  }

  async function getCaptionOverlayContext(senderTab, senderUrl) {
    if (SignalCaptionLab.isLabUrl(senderUrl || senderTab && senderTab.url)) return SignalCaptionLab.context();
    var stored = await chrome.storage.local.get(["effectifConfig", "effectifState"]);
    var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {});
    var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
    var session = await readCaptionSession();
    var callActive = hasActiveCall(state);
    var stateSource = validCaptionTabId(state.callSourceTabId);
    var savedSource = validCaptionTabId(session.sourceTabId);
    var sourceTabId = callActive && stateSource != null ? stateSource : (savedSource != null ? savedSource : stateSource);
    var currentTabId = senderTab && validCaptionTabId(senderTab.id);
    var sourceOnly = config.liveCaptionOverlayScope !== "all-tabs";
    var isSourceTab = sourceTabId != null && currentTabId === sourceTabId;
    var hasHistory = Array.isArray(session.rows) && session.rows.length > 0;
    var youtubeTarget = false;
    var cloudCallRoute = false;
    try {
      var parsedUrl = new URL(String(senderTab && senderTab.url || ""));
      youtubeTarget = parsedUrl.hostname === "www.youtube.com" && parsedUrl.pathname === "/watch" &&
        parsedUrl.searchParams.get("v") === "TshOFzKQfG8";
      cloudCallRoute = parsedUrl.hostname.toLowerCase() === "app.cloudinterpreter.com" &&
        /^\/call\/[^/?#]+\/?$/.test(parsedUrl.pathname);
    } catch (_) {}
    // La URL activa de la llamada reconcilia el origen aunque el estado durable
    // del service worker esté unos instantes retrasado respecto de la navegación SPA.
    var routeEvidenceApplied = !!(cloudCallRoute && currentTabId != null &&
      (!callActive || stateSource == null || stateSource === currentTabId));
    if (routeEvidenceApplied) {
      sourceTabId = currentTabId;
      isSourceTab = true;
      callActive = true;
    }
    var pageAllowed = config.liveCaptionOverlayEnabled !== false && (
      youtubeTarget || (sourceOnly
        ? isSourceTab && (callActive || hasHistory || cloudCallRoute)
        : callActive || hasHistory || cloudCallRoute)
    );
    return {
      ok: true,
      enabled: config.liveCaptionOverlayEnabled !== false,
      scope: sourceOnly ? "source-only" : "all-tabs",
      sourceTabId: sourceTabId,
      isSourceTab: isSourceTab,
      callActive: callActive,
      activeCallRoute: cloudCallRoute,
      routeEvidenceApplied: routeEvidenceApplied,
      sessionEnded: !youtubeTarget && session.ended === true,
      pageAllowed: pageAllowed,
      history: pageAllowed && !youtubeTarget ? session.rows.slice(-CAPTION_HISTORY_LIMIT) : [],
      nativeStatus: SignalCaptionBridge.getStatus ? SignalCaptionBridge.getStatus() : null,
      captionMode: "transcription-temporarily-disabled"
    };
  }
  var captionControlQueue = Promise.resolve();
  var captionDurableReservationUntil = 0;
  var captionNativeCleanupDone = false;
  function captionMicrophoneAllowed() { return false; }
  function setCaptionPreviewForActiveCall(tabEnabled, reason, allowInterpreterPreview) {
    var run = captionControlQueue.then(function () { return setCaptionPreviewForActiveCallInternal(tabEnabled, reason, allowInterpreterPreview); });
    captionControlQueue = run.catch(function () {}); return run;
  }
  async function setCaptionPreviewForActiveCallInternal(tabEnabled, reason) {
    if (SignalCaptionLab.active()) return {ok:true,enabled:true,captionMode:"transcription-temporarily-disabled",environment:"lab"};
    // Native text is the only caption source. Never acquire tab audio, decode audio or invoke Groq.
    var stored = await chrome.storage.local.get(["effectifState", "effectifConfig"]);
    var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
    var enabled = (stored.effectifConfig || {}).liveCaptionOverlayEnabled !== false && hasActiveCall(state);
    if (!captionNativeCleanupDone) {
      if (chrome.offscreen && typeof chrome.offscreen.hasDocument === "function" && await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument();
      captionNativeCleanupDone = true;
      record("SIGNAL_CAPTION_NATIVE_ONLY_AUDIO_ISOLATED", { callId: state.callId || null, tabId: state.callSourceTabId || null,
        captureScope: "transcription-temporarily-disabled", tabAudio: false, microphone: false, audioReplay: false, trigger: String(reason || "startup").slice(0,80) }, "info", "caption");
    }
    if (!enabled) { SignalCaptionBridge.stop(); return { ok: true, enabled: false, captionMode: "transcription-temporarily-disabled" }; }
    var context = SignalCaptionBridge.getContext();
    if (context.callId !== state.callId || Number(context.tabId) !== Number(state.callSourceTabId)) SignalCaptionBridge.start(state.callSourceTabId, state.callId);
    return { ok: true, enabled: true, captionMode: "transcription-temporarily-disabled", audioCaptured: false, audioReplayed: false };
  }

  try {
    SignalCaptionBridge.onCaption = function (caption, sourceTabId) {
      if (SignalCaptionLab.active()) { SignalCaptionLab.caption(caption); return; }
      publishCaptionToOverlay(caption, sourceTabId).then(function (result) {
        if (!result || !result.forwarded) return;
        record("SIGNAL_CAPTION_NATIVE_TEXT_FORWARDED", {callId:SignalCaptionBridge.getContext().callId,tabId:sourceTabId,captureScope:"transcription-temporarily-disabled",characterCount:String(caption.text || "").length}, "info", "caption");
      }).catch(function (error) {
        record("SIGNAL_CAPTION_OVERLAY_PUBLISH_ERROR", { errorType: String(error && error.name || "Error").slice(0, 80) }, "warn", "caption");
      });
    };
    SignalCaptionBridge.onSessionEvent = function (type, payload, sourceTabId) {
      if (SignalCaptionLab.active()) return;
      if (type === "SIGNAL_CAPTION_SESSION_RESET") {
        resetCaptionOverlaySession(sourceTabId, payload && payload.reason || "session-reset");
      } else if (type === "SIGNAL_CAPTION_SESSION_END") {
        withCaptionSession(function (current) { current.ended = true; return current; })
          .then(function (session) { return dispatchCaptionOverlayMessage("SIGNAL_CAPTION_SESSION_END", payload || {}, session.sourceTabId); })
          .catch(function () {});
      }
    };
    SignalCaptionBridge.onStatus = function (status) {
      if (SignalCaptionLab.active()) { SignalCaptionLab.status(status); return; }
      record("SIGNAL_CAPTION_NATIVE_STATUS", { callId: status && status.callId || null,
        tabId: status && status.tabId || null, active: !!(status && status.active),
        visible: !!(status && status.visible), captionFresh: !!(status && status.captionFresh),
        lastCaptionAgeMs: status && status.lastCaptionAgeMs, reasonCode: status && status.reason }, "info", "caption");
      chrome.storage.local.get(["effectifState"]).then(function (stored) {
        var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
        return dispatchCaptionOverlayMessage("SIGNAL_CAPTION_NATIVE_STATUS", status || {}, state.callSourceTabId);
      }).catch(function () {});
      setCaptionPreviewForActiveCall(!(status && status.active === true), status && status.reason || "native-status")
        .catch(function () {});
    };
    SignalCaptionBridge.onError = function (reasonCode, context) {
      if (SignalCaptionLab.active()) { SignalCaptionLab.error(reasonCode); return; }
      record("SIGNAL_CAPTION_NATIVE_BRIDGE_ERROR", {
        callId: context && context.callId || null, tabId: context && context.tabId || null,
        reasonCode: reasonCode, errorType: "NativeMessagingError"
      }, "warn", "caption");
      setCaptionPreviewForActiveCall(true, "native-bridge-error").catch(function () {});
    };
  } catch (_) {}
  var HOTLOAD_SCHEMA = "signal-hotload/v1";
  var HOTLOAD_HEARTBEAT_MIN_MS = 15000;
  var hotloadLastHeartbeatAt = 0;
  var hotloadLastRecoveryAt = 0;
  var hotloadReloadScheduled = false;
  var HOTLOAD_EXISTING_TAB_SCAN_MIN_MS = 5000;
  var hotloadLastExistingTabScanAt = 0;
  var tabAvailability = new Map();
  var tabReadiness = new Map();
  var actionIconCache = new Map();
  var READINESS_MAX_AGE_MS = 5000;

  function hasActiveCall(state) {
    return !!(state && state.callId && state.callStartedAt);
  }
  function hasPendingCallContext(state) {
    var pending = state && state.pendingCall;
    return !!(pending && (!pending.closedAt || pending.clickedAt));
  }
  function hasProtectedCallContext(state) {
    return hasActiveCall(state) || hasPendingCallContext(state) ||
      !!(state && state.pendingCallEnd && state.pendingCallEnd.callId);
  }
  async function readHotloadSafetySnapshot(trigger) {
    try {
      var stored = await chrome.storage.local.get(["effectifState"]);
      if (!stored || !stored.effectifState) {
        record("HOTLOAD_CALL_STATE_UNVERIFIED", {
          trigger: trigger || "unknown", reasonCode: "effectif-state-missing"
        }, "warn", "runtime");
        return null;
      }
      var tabs = await chrome.tabs.query({ url: [AUTHORIZED_ORIGIN + "/*"] });
      if (!Array.isArray(tabs)) throw new Error("cloud-tabs-query-invalid");
      return {
        state: normalizeHotloadState(normalizeStateShape(
          Object.assign(baseState(), stored.effectifState)
        )),
        callRoutePresent: tabs.some(function (tab) {
          return !!(tab && isAuthorizedCloudUrl(tab.url) && isCloudCallUrl(tab.url));
        })
      };
    } catch (error) {
      record("HOTLOAD_CALL_STATE_UNVERIFIED", {
        trigger: trigger || "unknown", error: String(error)
      }, "warn", "runtime");
      return null;
    }
  }
  function hotloadSnapshotBlocked(snapshot) {
    return !snapshot || hasProtectedCallContext(snapshot.state) || snapshot.callRoutePresent === true;
  }
  function protectedCallReference(state) {
    return state && (state.callId ||
      state.pendingCallEnd && state.pendingCallEnd.callId ||
      state.pendingCall && (state.pendingCall.attemptId || state.pendingCall.id)) || null;
  }
  function enqueueEarningsSync(operation, task) {
    var run = earningsSyncQueue.then(task, task);
    earningsSyncQueue = run.catch(function (error) {
      record("EARNINGS_SYNC_QUEUE_ERROR", { operation: operation || "unknown", error: String(error) }, "warn", "background");
    });
    return run;
  }
  function normalizeHotloadState(state) {
    if (!state || typeof state !== "object") state = baseState();
    if (!state.hotLoadLease || typeof state.hotLoadLease !== "object" || Array.isArray(state.hotLoadLease)) {
      state.hotLoadLease = baseState().hotLoadLease;
    }
    if (!state.hotLoadUpdate || typeof state.hotLoadUpdate !== "object" || Array.isArray(state.hotLoadUpdate)) {
      state.hotLoadUpdate = baseState().hotLoadUpdate;
    }
    return state;
  }
  async function scheduleSafeRuntimeReload(trigger) {
    if (hotloadReloadScheduled) return false;
    var snapshot = await readHotloadSafetySnapshot(trigger);
    if (!snapshot) return false;
    var state = snapshot.state;
    if (hotloadSnapshotBlocked(snapshot)) {
      var deferredCallId = protectedCallReference(state);
      if (state.hotLoadUpdate && state.hotLoadUpdate.availableVersion) {
        state.hotLoadUpdate = Object.assign({}, state.hotLoadUpdate, {
          phase: "deferred-protected-call", deferredForCallId: deferredCallId
        });
        await chrome.storage.local.set({ effectifState: cloneStateForStorage(state) });
      }
      record("HOTLOAD_RELOAD_BLOCKED_PROTECTED_CALL_CONTEXT", {
        trigger: trigger || "unknown", callId: deferredCallId,
        activeCall: hasActiveCall(state),
        pendingIncoming: hasPendingCallContext(state),
        pendingCallEnd: !!(state.pendingCallEnd && state.pendingCallEnd.callId),
        callRoutePresent: snapshot.callRoutePresent === true,
        policy: "no-runtime-reload-no-page-injection-until-confirmed-safe-boundary"
      }, "warn", "runtime");
      return false;
    }
    hotloadReloadScheduled = true;
    state.hotLoadUpdate = Object.assign({}, state.hotLoadUpdate || baseState().hotLoadUpdate, {
      schema: HOTLOAD_SCHEMA, phase: "applying",
      applyingAt: iso(), applyTrigger: trigger || "safe-boundary",
      deferredForCallId: null, currentVersion: chrome.runtime.getManifest().version
    });
    await chrome.storage.local.set({ effectifState: cloneStateForStorage(state) });
    record("HOTLOAD_UPDATE_APPLYING_SAFE", {
      trigger: trigger || "safe-boundary",
      availableVersion: state.hotLoadUpdate.availableVersion || null,
      currentVersion: chrome.runtime.getManifest().version,
      policy: "apply-only-after-call-state-and-call-route-are-clear"
    }, "info", "runtime");
    setTimeout(function () {
      try { chrome.runtime.reload(); } catch (error) {
        hotloadReloadScheduled = false;
        record("HOTLOAD_RELOAD_ERROR", { trigger: trigger || "safe-boundary", error: String(error) }, "error", "runtime");
      }
    }, 75);
    return true;
  }
  async function coordinateUpdateAvailability(details) {
    var availableVersion = String(details && details.version || "");
    if (!availableVersion) return false;
    // Do not reconcile or probe a live call merely because an update is waiting.
    var snapshot = await readHotloadSafetySnapshot("update-available");
    if (!snapshot) {
      record("HOTLOAD_UPDATE_DEFERRED_STATE_UNVERIFIED", {
        availableVersion: availableVersion,
        policy: "no-reload-when-call-state-cannot-be-verified"
      }, "warn", "runtime");
      return false;
    }
    var state = snapshot.state;
    var protectedContext = hotloadSnapshotBlocked(snapshot);
    var deferredCallId = protectedContext ? protectedCallReference(state) : null;
    state.hotLoadUpdate = Object.assign({}, state.hotLoadUpdate, {
      schema: HOTLOAD_SCHEMA, availableVersion: availableVersion, detectedAt: iso(),
      phase: protectedContext ? "deferred-protected-call" : "ready-safe",
      deferredForCallId: deferredCallId,
      currentVersion: chrome.runtime.getManifest().version
    });
    await chrome.storage.local.set({ effectifState: cloneStateForStorage(state) });
    record(protectedContext ? "HOTLOAD_UPDATE_DEFERRED_PROTECTED_CALL_CONTEXT" : "HOTLOAD_UPDATE_READY_SAFE", {
      availableVersion: availableVersion, currentVersion: chrome.runtime.getManifest().version,
      callId: deferredCallId, callActive: hasActiveCall(state),
      pendingIncoming: hasPendingCallContext(state),
      pendingCallEnd: !!(state.pendingCallEnd && state.pendingCallEnd.callId),
      callRoutePresent: snapshot.callRoutePresent === true,
      policy: protectedContext ? "preserve-current-call-and-wait-for-safe-boundary" : "apply-at-safe-boundary"
    }, protectedContext ? "warn" : "info", "runtime");
    if (protectedContext) return false;
    return scheduleSafeRuntimeReload("update-available-no-call");
  }
  async function ensureMainMicrophoneGuards(tabId) {
    var targetTabId = Number(tabId);
    if (!Number.isFinite(targetTabId)) throw new Error("No hay una pestaña de llamada controlable.");
    var frameStates = await runExtensionScript({
      target: { tabId: targetTabId, allFrames: true },
      world: "MAIN",
      func: function () {
        var guard = window.__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__;
        return { present: !!guard, version: guard && guard.version || null, emergencyReleased: !!(guard && guard.emergencyReleased) };
      }
    });
    var missingFrameIds = (frameStates || []).filter(function (frame) {
      return !frame || !frame.result || frame.result.present !== true;
    }).map(function (frame) { return Number(frame.frameId); }).filter(Number.isFinite);
    if (missingFrameIds.length) {
      await runExtensionScript({
        target: { tabId: targetTabId, frameIds: missingFrameIds },
        world: "MAIN",
        files: ["mic-guard-main.js"],
        injectImmediately: true
      });
    }
    return {
      frameCount: (frameStates || []).length,
      injectedFrameIds: missingFrameIds,
      existingVersions: (frameStates || []).map(function (frame) {
        return frame && frame.result && frame.result.version || null;
      })
    };
  }

  async function executeMainMicrophoneCommand(tabId, op, muted, source, allowEmpty) {
    var targetTabId = Number(tabId);
    if (!Number.isFinite(targetTabId)) {
      return { ok: false, verified: false, muted: !!muted, trackCount: 0, senderCount: 0, error: "No hay una pestaña de llamada controlable." };
    }
    try {
      await ensureMainMicrophoneGuards(targetTabId);
      var executions = await runExtensionScript({
        target: { tabId: targetTabId, allFrames: true },
        world: "MAIN",
        func: async function (input) {
          var commandEvent = "__SIGNAL_INTERPRETER_MIC_COMMAND_V1__";
          var ackEvent = "__SIGNAL_INTERPRETER_MIC_ACK_V1__";
          var requestId = crypto.randomUUID();
          var guard = window.__SIGNAL_INTERPRETER_MAIN_MIC_GUARD_V1__;
          if (!guard || guard.emergencyReleased === true) {
            return {
              ok: false, verified: false, muted: !!input.muted, trackCount: 0, senderCount: 0,
              noTracks: true, error: guard ? "emergency-release-active" : "guard-not-installed"
            };
          }
          return await new Promise(function (resolve) {
            var settled = false;
            var timeout = null;
            function finish(value) {
              if (settled) return;
              settled = true;
              if (timeout) clearTimeout(timeout);
              window.removeEventListener(ackEvent, onAck, true);
              resolve(value);
            }
            function onAck(event) {
              var ack = null;
              try { ack = JSON.parse(String(event && event.detail || "")); } catch (_) {}
              if (!ack || ack.requestId !== requestId) return;
              finish(ack);
            }
            window.addEventListener(ackEvent, onAck, true);
            try {
              document.dispatchEvent(new CustomEvent(commandEvent, {
                detail: JSON.stringify({
                  schema: "signal-main-mic-command/v1",
                  op: input.op,
                  requestId: requestId,
                  muted: !!input.muted,
                  allowEmpty: input.allowEmpty === true,
                  reason: input.source || "background-direct"
                })
              }));
            } catch (error) {
              finish({ ok: false, verified: false, muted: !!input.muted, error: String(error) });
              return;
            }
            timeout = setTimeout(function () {
              finish({
                ok: false, verified: false, muted: !!input.muted,
                error: "MAIN microphone guard did not acknowledge the request."
              });
            }, 1600);
          });
        },
        args: [{ op: op, muted: !!muted, allowEmpty: allowEmpty === true, source: source || "background-direct" }]
      });
      var frames = (executions || []).map(function (entry) {
        return Object.assign({ frameId: Number(entry && entry.frameId) }, entry && entry.result || {
          ok: false, verified: false, muted: !!muted, trackCount: 0, senderCount: 0,
          error: "Frame returned no microphone result."
        });
      });
      var trackFrames = frames.filter(function (frame) {
        return Number(frame.trackCount || 0) > 0 || Number(frame.senderCount || 0) > 0;
      });
      var trackCount = trackFrames.reduce(function (sum, frame) { return sum + Number(frame.trackCount || 0); }, 0);
      var senderCount = trackFrames.reduce(function (sum, frame) { return sum + Number(frame.senderCount || 0); }, 0);
      var frameErrors = frames.filter(function (frame) {
        if (frame.noTracks === true && Number(frame.trackCount || 0) === 0 && Number(frame.senderCount || 0) === 0) return false;
        if (op === "set" && muted === true && Number(frame.trackCount || 0) === 0 && Number(frame.senderCount || 0) === 0) {
          return frame.verified !== true || frame.muted !== true;
        }
        if (Number(frame.trackCount || 0) === 0 && Number(frame.senderCount || 0) === 0) return false;
        return frame.verified !== true || (op === "set" && !!frame.muted !== !!muted);
      });
      var emptyAllowed = op === "set" && muted === false && allowEmpty === true && trackFrames.length === 0 &&
        frames.length > 0 && frames.every(function (frame) { return frame.verified === true && frame.muted === false; });
      if (op === "set" && muted === false && allowEmpty !== true && trackFrames.length === 0) {
        return {
          ok: false, verified: false, muted: true, trackCount: 0, senderCount: 0,
          frameCount: frames.length, frameResults: frames,
          error: "No se encontró ninguna pista WebRTC saliente en los frames de la llamada."
        };
      }
      if (frames.length === 0 || frameErrors.length > 0) {
        var firstError = frameErrors[0] && frameErrors[0].error;
        return {
          ok: false, verified: false, muted: !!muted, trackCount: trackCount, senderCount: senderCount,
          frameCount: frames.length, frameResults: frames,
          error: firstError || "La verificación del micrófono falló en uno o más frames."
        };
      }
      if (op === "probe") {
        var probeVerified = trackFrames.length > 0 && trackFrames.every(function (frame) { return frame.verified === true; });
        return {
          ok: probeVerified, verified: probeVerified, muted: trackFrames.length ? !!trackFrames[0].muted : false,
          trackCount: trackCount, senderCount: senderCount, frameCount: frames.length,
          frameResults: frames, noTracks: trackFrames.length === 0,
          error: probeVerified ? null : "No se pudo verificar una pista WebRTC saliente en los frames de la llamada."
        };
      }
      if (muted === false && !emptyAllowed && trackFrames.length === 0) {
        return {
          ok: false, verified: false, muted: true, trackCount: 0, senderCount: 0,
          frameCount: frames.length, frameResults: frames,
          error: "No hay una pista saliente que permita confirmar la activación del micrófono."
        };
      }
      return {
        ok: true, verified: true, muted: !!muted, trackCount: trackCount,
        senderCount: senderCount, frameCount: frames.length, frameResults: frames,
        transport: "all-frames", preCall: !!emptyAllowed
      };
    } catch (error) {
      return {
        ok: false, verified: false, muted: !!muted, trackCount: 0, senderCount: 0,
        error: String(error)
      };
    }
  }

  async function probeMainClientMicrophone(tabId, source) {
    var result = await executeMainMicrophoneCommand(tabId, "probe", false, source || "heartbeat", false);
    return Object.assign({}, result, {
      ok: result && result.verified === true,
      attempts: 1,
      transport: "all-frames"
    });
  }

  async function hotloadHeartbeat(trigger) {
    var now = Date.now();
    if (now - hotloadLastHeartbeatAt < HOTLOAD_HEARTBEAT_MIN_MS) return;
    hotloadLastHeartbeatAt = now;
    var stored = await chrome.storage.local.get(["effectifState"]);
    var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
    if (!hasActiveCall(state)) return;
    state.hotLoadLease = Object.assign({}, state.hotLoadLease || baseState().hotLoadLease, {
      schema: HOTLOAD_SCHEMA, phase: "active-call", lastHeartbeatAt: iso(), runtimeVersion: chrome.runtime.getManifest().version
    });
    var expectedMuted=!!state.microphoneMuted;
    var micProbe=await probeMainClientMicrophone(state.callSourceTabId,"hotload-heartbeat").catch(function(error){return{ok:false,verified:false,muted:false,trackCount:0,senderCount:0,error:String(error)}});
    state.microphoneOutputTrackCount=Number(micProbe&&micProbe.trackCount||0);
    state.microphoneOutputSenderCount=Number(micProbe&&micProbe.senderCount||0);
    var micProbeMatches=micProbe&&micProbe.verified===true&&!!micProbe.muted===expectedMuted;
    if(micProbeMatches){
      state.microphoneOutputMuted=expectedMuted;
      state.microphoneOutputStatus="applied";
      if(state.microphoneMuteStatus==="pending")state.microphoneMuteStatus="applied";
      state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:expectedMuted});
      record("EXTENSION_MICROPHONE_OUTPUT_HEARTBEAT_VERIFIED",{callId:state.callId,tabId:state.callSourceTabId,muted:expectedMuted,trackCount:state.microphoneOutputTrackCount,senderCount:state.microphoneOutputSenderCount,attempts:Number(micProbe.attempts||1),trigger:trigger||"alarm"},"info","microphone");
    }else{
      state.microphoneOutputMuted=expectedMuted;
      state.microphoneOutputStatus="pending";
      if(state.microphoneMuteStatus!=="error")state.microphoneMuteStatus="pending";
      state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:expectedMuted});
      record("EXTENSION_MICROPHONE_OUTPUT_HEARTBEAT_VERIFY_DEFERRED",{
        callId:state.callId,
        tabId:state.callSourceTabId,
        expectedMuted:expectedMuted,
        observedMuted:micProbe&&typeof micProbe.muted==="boolean"?micProbe.muted:null,
        verified:!!(micProbe&&micProbe.verified),
        trackCount:state.microphoneOutputTrackCount,
        senderCount:state.microphoneOutputSenderCount,
        error:micProbe&&micProbe.error||"verification-pending",
        trigger:trigger||"alarm",
        policy:"verify-only-no-state-change"
      },"warn","microphone");
      if(expectedMuted){
        var reaffirm=await setMainClientMicrophoneMuted(state.callSourceTabId,true,"heartbeat-reaffirm-muted").catch(function(error){return{ok:false,verified:false,error:String(error)}});
        if(reaffirm&&reaffirm.verified===true){
          state.microphoneOutputMuted=true;
          state.microphoneOutputStatus="applied";
          state.microphoneMuteStatus="applied";
          record("EXTENSION_MICROPHONE_OUTPUT_HEARTBEAT_REASSERTED",{callId:state.callId,tabId:state.callSourceTabId,muted:true,trackCount:Number(reaffirm.trackCount||0),senderCount:Number(reaffirm.senderCount||0)},"info","microphone");
        }
      }
    }
    await chrome.storage.local.set({ effectifState: cloneStateForStorage(state) });
    record("HOTLOAD_CALL_LEASE_HEARTBEAT", {
      callId: state.callId, leaseId: state.hotLoadLease.leaseId || null,
      trigger: trigger || "alarm", runtimeVersion: chrome.runtime.getManifest().version,
      transcriptionActive: !!state.transcriptionActive, captureStatus: state.groqCapture && state.groqCapture.status || "idle",
      microphoneMuted: !!state.microphoneMuted, microphoneOutputMuted: !!state.microphoneOutputMuted, microphoneOutputStatus: state.microphoneOutputStatus || "unknown",
      microphoneOutputTrackCount: Number(state.microphoneOutputTrackCount||0), microphoneOutputSenderCount: Number(state.microphoneOutputSenderCount||0),
      updatePhase: state.hotLoadUpdate && state.hotLoadUpdate.phase || "steady"
    }, "info", "runtime");
    if (hasActiveCall(state) && cachedConfig.liveCaptionOverlayEnabled !== false) {
      setCaptionPreviewForActiveCall(!SignalCaptionBridge.isFresh(4500), "call-health-heartbeat").catch(function () {});
    }
  }
  var hotloadLastExistingWebTabScanAt = 0;

  async function hotloadExistingWebTabs(trigger) {
    var snapshot = await readHotloadSafetySnapshot(trigger || "web-hotload");
    if (hotloadSnapshotBlocked(snapshot)) {
      record("HOTLOAD_EXISTING_WEB_TABS_DEFERRED", {
        trigger: trigger || "runtime-start",
        callId: snapshot ? protectedCallReference(snapshot.state) : null,
        callRoutePresent: !!(snapshot && snapshot.callRoutePresent),
        reasonCode: snapshot ? "protected-call-context" : "call-state-unverified"
      }, "warn", "runtime");
      return { ok: true, skipped: "protected-call-context" };
    }
    var now = Date.now();
    if (now - hotloadLastExistingWebTabScanAt < 5000) {
      record("HOTLOAD_EXISTING_WEB_TABS_SCAN_DEDUPED", { trigger: trigger || "runtime-start" }, "info", "runtime");
      return { ok: true, skipped: "recent-scan" };
    }
    hotloadLastExistingWebTabScanAt = now;
    var tabs;
    try {
      tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
    } catch (error) {
      record("HOTLOAD_EXISTING_WEB_TABS_QUERY_ERROR", { trigger: trigger || "runtime-start", error: String(error) }, "error", "runtime");
      return { ok: false, error: String(error) };
    }
    var result = { scanned: tabs.length, injected: 0, errors: 0 };
    for (var i = 0; i < tabs.length; i += 1) {
      var tab = tabs[i];
      var tabId = Number(tab && tab.id);
      if (!Number.isFinite(tabId)) continue;
      var freshSnapshot = await readHotloadSafetySnapshot("web-hotload-tab");
      if (hotloadSnapshotBlocked(freshSnapshot)) {
        record("HOTLOAD_EXISTING_WEB_TABS_DEFERRED", {
          trigger: trigger || "runtime-start", tabId: tabId,
          reasonCode: freshSnapshot ? "protected-call-context" : "call-state-unverified"
        }, "warn", "runtime");
        return { ok: true, skipped: "protected-call-context" };
      }
      var liveTab = await chrome.tabs.get(tabId).catch(function () { return null; });
      if (!liveTab || !/^https?:\/\//i.test(String(liveTab.url || "")) ||
          (isAuthorizedCloudUrl(liveTab.url) && isCloudCallUrl(liveTab.url))) continue;
      try {
        await runExtensionScript({
          target: { tabId: tabId, allFrames: true },
          world: "ISOLATED",
          files: ["global-mouse-gesture.js"],
          injectImmediately: true
        });
        result.injected += 1;
      } catch (error) {
        result.errors += 1;
        record("HOTLOAD_EXISTING_WEB_TAB_GESTURE_ERROR", {
          trigger: trigger || "runtime-start",
          tabId: tabId,
          url: liveTab.url ? safePlatformUrl(liveTab.url) : null,
          error: String(error)
        }, "warn", "microphone");
      }
    }
    record("HOTLOAD_EXISTING_WEB_TABS_SCAN_COMPLETED", Object.assign({ trigger: trigger || "runtime-start" }, result), result.errors ? "warn" : "info", "runtime");
    return { ok: result.errors === 0, result: result };
  }
  function isQuickWidgetProfileRouteUrl(raw) {
    try {
      var parsed = new URL(String(raw || ""));
      return parsed.origin === AUTHORIZED_ORIGIN &&
        /^\/profile(?:\/[^/]+)?(?:\/(?:appointments|statistics))?$/.test(parsed.pathname);
    } catch (_) { return false; }
  }
  async function hotloadExistingCloudTabs(trigger) {
    var snapshot = await readHotloadSafetySnapshot(trigger || "cloud-hotload");
    if (hotloadSnapshotBlocked(snapshot)) {
      record("HOTLOAD_EXISTING_CLOUD_TABS_DEFERRED", {
        trigger: trigger || "runtime-start",
        callId: snapshot ? protectedCallReference(snapshot.state) : null,
        callRoutePresent: !!(snapshot && snapshot.callRoutePresent),
        reasonCode: snapshot ? "protected-call-context" : "call-state-unverified",
        policy: "no-call-page-injection-no-microphone-command"
      }, "warn", "runtime");
      return { ok: true, skipped: "protected-call-context" };
    }
    var now = Date.now();
    if (now - hotloadLastExistingTabScanAt < HOTLOAD_EXISTING_TAB_SCAN_MIN_MS) {
      record("HOTLOAD_EXISTING_TABS_SCAN_DEDUPED", { trigger: trigger || "runtime-start", ageMs: now - hotloadLastExistingTabScanAt }, "info", "runtime");
      return { ok: true, skipped: "recent-scan" };
    }
    hotloadLastExistingTabScanAt = now;
    var tabs;
    try {
      tabs = await chrome.tabs.query({ url: [AUTHORIZED_ORIGIN + "/*"] });
    } catch (error) {
      record("HOTLOAD_EXISTING_TABS_QUERY_ERROR", { trigger: trigger || "runtime-start", error: String(error) }, "error", "runtime");
      return { ok: false, error: String(error) };
    }
    if (tabs.some(function (tab) { return !!(tab && isCloudCallUrl(tab.url)); })) {
      record("HOTLOAD_EXISTING_CLOUD_TABS_DEFERRED", {
        trigger: trigger || "runtime-start", reasonCode: "call-route-present",
        policy: "no-page-injection-while-any-cloud-call-route-is-open"
      }, "warn", "runtime");
      return { ok: true, skipped: "call-route-present" };
    }
    var result = { scanned: tabs.length, eligible: 0, injected: 0, errors: 0 };
    for (var i = 0; i < tabs.length; i += 1) {
      var tab = tabs[i];
      var tabId = Number(tab && tab.id);
      if (!Number.isFinite(tabId) || !isAuthorizedCloudUrl(tab.url) ||
          !isQuickWidgetProfileRouteUrl(tab.url)) continue;
      result.eligible += 1;
      var freshSnapshot = await readHotloadSafetySnapshot("profile-widget-hotload-tab");
      if (hotloadSnapshotBlocked(freshSnapshot)) {
        record("HOTLOAD_EXISTING_CLOUD_TABS_DEFERRED", {
          trigger: trigger || "runtime-start", tabId: tabId,
          reasonCode: freshSnapshot ? "protected-call-context" : "call-state-unverified"
        }, "warn", "runtime");
        return { ok: true, skipped: "protected-call-context" };
      }
      var liveTab = await chrome.tabs.get(tabId).catch(function () { return null; });
      if (!liveTab || !isAuthorizedCloudUrl(liveTab.url) ||
          !isQuickWidgetProfileRouteUrl(liveTab.url) || isCloudCallUrl(liveTab.url)) continue;
      try {
        await ensureMainMicrophoneGuards(tabId);
        await runExtensionScript({
          target: { tabId: tabId },
          world: "ISOLATED",
          files: ["quick-autoanswer-widget.js"],
          injectImmediately: true
        });
        result.injected += 1;
        if (isAuthorizedProfileUrl(liveTab.url)) prepareAutoAnswerRuntimeForTab(tabId,"profile-hotload").catch(function(){});
        record("HOTLOAD_PROFILE_AUTOANSWER_WIDGET_REHYDRATED", {
          trigger: trigger || "runtime-start", tabId: tabId,
          route: new URL(liveTab.url).pathname.replace(/^\/profile\/[^/]+/, "/profile/<ID>"),
          policy: "profile-only-no-call-page-no-microphone-command"
        }, "info", "runtime");
      } catch (error) {
        result.errors += 1;
        record("HOTLOAD_PROFILE_AUTOANSWER_WIDGET_ERROR", {
          trigger: trigger || "runtime-start", tabId: tabId, error: String(error)
        }, "error", "runtime");
      }
    }
    record("HOTLOAD_EXISTING_TABS_SCAN_COMPLETED", Object.assign({ trigger: trigger || "runtime-start" }, result), result.errors ? "warn" : "info", "runtime");
    return { ok: result.errors === 0, result: result };
  }
  // A widget is not the answering runtime. Verify and prepare only the exact profile.
  // This work never waits on the call-acceptance path and never arms or clicks.
  var autoAnswerPreparationFlights = new Map();
  var preparationMetaByTab=new Map();
  var autoAnswerPreparationScan = null;
  function preparedProfileTab(tab) {
    return !!(tab && Number.isInteger(tab.id) && isAuthorizedProfileUrl(tab.url) &&
      (!tab.pendingUrl || isAuthorizedProfileUrl(tab.pendingUrl)) &&
      tab.status !== "loading" && tab.discarded !== true && tab.frozen !== true);
  }
  function potentialCallRoute(raw) {
    try {
      var url = new URL(String(raw || ""));
      return url.origin === AUTHORIZED_ORIGIN && /^\/call(?:\/|$)/.test(url.pathname);
    } catch (_) { return false; }
  }
  async function autoAnswerPreparationSnapshot(tabId) {
    try {
      var values = await Promise.all([
        readHotloadSafetySnapshot("autoanswer-prepare"),
        chrome.storage.local.get(["effectifConfig", "signalLabLock"]),
        chrome.tabs.query({})
      ]);
      var safety = values[0], policy = values[1], tabs = values[2];
      if (hotloadSnapshotBlocked(safety) || !policy || policy.signalLabLock === true ||
          !policy.effectifConfig || policy.effectifConfig.autoAnswerEnabled !== true ||
          !Array.isArray(tabs) || tabs.some(function (t) {
            return t && (potentialCallRoute(t.url) || potentialCallRoute(t.pendingUrl));
          })) return null;
      var tab = tabs.find(function (t) { return t && t.id === tabId; });
      return preparedProfileTab(tab) ? tab : null;
    } catch (_) { return null; }
  }
  // Executed only in the extension's isolated world. The token pins a subsequent
  // file injection to this exact document, route, extension and short time window.
  function probePreparedProfile(origin, profilePath, extensionId, version, nonce) {
    var url;
    try { url = new URL(location.href); } catch (_) { return {status:"route-invalid"}; }
    if (url.origin !== origin || (url.pathname !== profilePath && url.pathname !== profilePath + "/") ||
        url.username || url.password) return {status:"route-invalid"};
    var marker = window.__SIGNAL_INTERPRETER_CLOUD_RUNTIME__;
    if (marker && marker.active === true) {
      if (marker.extensionId !== extensionId || marker.version !== version) return {status:"incompatible-active"};
      try {
        var health = typeof marker.prewarmProbe === "function" ? marker.prewarmProbe() : null;
        return {status:"present", observerActive:!!(health && health.observerActive), ready:!!(health && health.ready)};
      } catch (_) { return {status:"present", observerActive:false, ready:false}; }
    }
    window.__SIGNAL_INTERPRETER_PROFILE_PREWARM__ = {
      origin:origin, profilePath:profilePath, extensionId:extensionId, version:version,
      nonce:nonce, expiresAt:Date.now()+5000
    };
    return {status:"missing", nonce:nonce};
  }
  function reportPreparation(tabId, trigger, stage, result) {
    var status=result&&result.status||"unconfirmed";
    var runtimeState=status==="missing"?"ABSENT":status==="present"?(result.observerActive===true&&result.ready===true?"PREPARED":"ACTIVE_NOT_READY"):"UNVERIFIED";
    preparationMetaByTab.set(tabId,{runtimeState,at:Date.now()});if(preparationMetaByTab.size>20)preparationMetaByTab.delete(preparationMetaByTab.keys().next().value);
    record(stage==="probe"?"AUTO_ANSWER_PREPARATION_PROBE":"AUTO_ANSWER_PREPARATION_RESULT",{
      tabId:tabId,trigger:trigger||"unknown",preparationStage:stage,preparationOutcome:status,runtimeState:runtimeState,
      preparationObserverActive:status==="present"?result.observerActive===true:null,
      preparationReady:status==="present"?result.ready===true:null
    },runtimeState==="PREPARED"?"info":"warn","background");
  }
  function prepareAutoAnswerRuntimeForTab(tabId, trigger) {
    if (!Number.isInteger(tabId) || tabId < 0 || !cachedConfig.autoAnswerEnabled) return Promise.resolve({status:"not-eligible"});
    if (autoAnswerPreparationFlights.has(tabId)) return autoAnswerPreparationFlights.get(tabId);
    var flight = (async function () {
      if (!(await autoAnswerPreparationSnapshot(tabId))) return {status:"protected-or-ineligible"};
      var nonce = crypto.randomUUID(), version = chrome.runtime.getManifest().version;
      var args = [AUTHORIZED_ORIGIN, AUTHORIZED_PROFILE_PATH, chrome.runtime.id, version, nonce];
      var answers = await runExtensionScript({target:{tabId:tabId}, world:"ISOLATED",
        func:probePreparedProfile, args:args, injectImmediately:true});
      var probe = Array.isArray(answers) && answers.find(function (row) { return row && row.frameId === 0; });
      if (!probe || !probe.result) return {status:"probe-unavailable"};
      reportPreparation(tabId,trigger,"probe",probe.result);
      if (probe.result.status !== "missing") {
        if (probe.result.status !== "present" || !probe.result.observerActive) {
          record("AUTO_ANSWER_PREPARATION_INCOMPLETE",{trigger:trigger||"unknown",tabId:tabId,
            reasonCode:probe.result.status,observerActive:probe.result.observerActive===true},"warn","background");
        }
        return probe.result;
      }
      if (probe.result.nonce !== nonce || typeof probe.documentId !== "string" || !probe.documentId ||
          !(await autoAnswerPreparationSnapshot(tabId))) return {status:"document-or-safety-changed"};
      // The content entry checks route and token again before touching any DOM or
      // existing runtime. Chrome rejects injection if this document was replaced.
      await runExtensionScript({target:{tabId:tabId,documentIds:[probe.documentId]}, world:"ISOLATED",
        files:["content.js"], injectImmediately:true});
      // Read-only follow-up. A successful executeScript is not proof of readiness.
      var confirmations = await runExtensionScript({target:{tabId:tabId,documentIds:[probe.documentId]},world:"ISOLATED",
        func:function(origin, profilePath, extensionId, version) {
          try {
            var u=new URL(location.href),m=window.__SIGNAL_INTERPRETER_CLOUD_RUNTIME__;
            if(u.origin!==origin || (u.pathname!==profilePath && u.pathname!==profilePath+"/") ||
                u.username||u.password||!m||m.active!==true||m.extensionId!==extensionId||m.version!==version||
                typeof m.prewarmProbe!=="function")return {status:"unconfirmed"};
            var health=m.prewarmProbe();
            return {status:"present",observerActive:health.observerActive===true,ready:health.ready===true};
          }catch(_){return {status:"unconfirmed"};}
        },args:args.slice(0,4),injectImmediately:true});
      var after=Array.isArray(confirmations)&&confirmations.find(function(row){return row&&row.frameId===0&&row.documentId===probe.documentId;});
      var result=after&&after.result||{status:"unconfirmed"};
      return result;
    })().catch(function () {
      record("AUTO_ANSWER_PREPARATION_INCOMPLETE",{trigger:trigger||"unknown",tabId:tabId,
        reasonCode:"preparation-api-error"},"warn","background");
      return {status:"api-error"};
    }).then(function(result){reportPreparation(tabId,trigger,"result",result);return result;}).finally(function () { if(autoAnswerPreparationFlights.get(tabId)===flight)autoAnswerPreparationFlights.delete(tabId); });
    autoAnswerPreparationFlights.set(tabId,flight);
    return flight;
  }
  function scanAutoAnswerPreparation(trigger) {
    if (!cachedConfig.autoAnswerEnabled) return Promise.resolve();
    if (autoAnswerPreparationScan) return autoAnswerPreparationScan;
    var flight=chrome.tabs.query({url:[AUTHORIZED_ORIGIN+"/*"]}).then(function(tabs){
      if(!Array.isArray(tabs))return;
      return Promise.all(tabs.filter(preparedProfileTab).map(function(tab){
        return prepareAutoAnswerRuntimeForTab(tab.id,trigger);
      }));
    }).catch(function(){}).finally(function(){if(autoAnswerPreparationScan===flight)autoAnswerPreparationScan=null;});
    autoAnswerPreparationScan=flight;
    return flight;
  }
  async function recoverAfterRuntimeBoundary(trigger) {
    var snapshot = await readHotloadSafetySnapshot(trigger || "runtime-boundary");
    if (!snapshot || hotloadSnapshotBlocked(snapshot)) {
      record("HOTLOAD_RUNTIME_BOUNDARY_RECOVERY_DEFERRED", {
        trigger: trigger || "runtime-boundary",
        callId: snapshot ? protectedCallReference(snapshot.state) : null,
        callRoutePresent: !!(snapshot && snapshot.callRoutePresent),
        reasonCode: snapshot ? "protected-call-context" : "call-state-unverified",
        policy: "preserve-existing-call-page-without-reinjection"
      }, "warn", "runtime");
      return false;
    }
    return true;
  }
  function uid() { return crypto.randomUUID(); }
  function iso() { return new Date().toISOString(); }
  function redactString(value) {
    return String(value || "")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
      .replace(/\b(?:gsk|sk|pk)_[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_KEY]")
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
      .slice(0, 5000);
  }
  function scrub(value, depth) {
    if (depth > 8) return "[MAX_DEPTH]";
    if (typeof value === "string") return redactString(value);
    if (Array.isArray(value)) return value.slice(0, 500).map(function (item) { return scrub(item, depth + 1); });
    if (!value || typeof value !== "object") return value;
    var output = {};
    Object.keys(value).slice(0, 500).forEach(function (key) {
      if (/^(?:authorizationLatencyMs|authorizationVerificationMs)$/.test(key)&&typeof value[key]==="number"&&Number.isFinite(value[key])&&value[key]>=0) output[key]=value[key];
      else if (/api.?key|authorization|cookie|password|secret|token/i.test(key)) output[key] = "[REDACTED]";
      else output[key] = scrub(value[key], depth + 1);
    });
    return output;
  }
  function localDay(value) {
    var date = value ? new Date(value) : new Date();
    if (!Number.isFinite(date.getTime())) date = new Date();
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }
  async function fetchJson(url) {
    var response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status + " en " + new URL(url).hostname);
    var text = await response.text();
    var data;
    try { data = JSON.parse(text); } catch (_) { throw new Error("JSON inválido en " + new URL(url).hostname); }
    return data;
  }
  async function refreshExchangeRate(reason) {
    var sources = [
      { url: "https://api.exchangerate.fun/latest?base=USD", name: "ExchangeRate.fun / hourly snapshot", read: function (data) { return { rate: Number(data && data.rates && data.rates.MXN), date: data && data.timestamp ? new Date(Number(data.timestamp) * 1000).toISOString().slice(0, 10) : null, updatedAt: data && data.timestamp ? new Date(Number(data.timestamp) * 1000).toISOString() : null }; } },
      { url: "https://api.frankfurter.dev/v2/rate/usd/mxn", name: "Frankfurter / blended daily", read: function (data) { return { rate: Number(data && data.rate), date: data && data.date, updatedAt: data && data.date || null }; } },
      { url: "https://open.er-api.com/v6/latest/USD", name: "ExchangeRate-API / daily", read: function (data) { return { rate: Number(data && data.rates && data.rates.MXN), date: data && data.time_last_update_utc ? new Date(data.time_last_update_utc).toISOString().slice(0, 10) : null, updatedAt: data && data.time_last_update_utc || null }; } }
    ];
    var failures = [];
    for (var i = 0; i < sources.length; i += 1) {
      try {
        var data = await fetchJson(sources[i].url);
        var result = sources[i].read(data);
        if (!(result.rate > 0)) throw new Error("Respuesta sin tasa USD/MXN válida");
        if (result.date !== localDay()) throw new Error("La fuente no reporta una tasa USD/MXN de hoy.");
        var stored = await chrome.storage.local.get(["effectifConfig", "effectifState"]);
        var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {}, {
          usdMxnRate: result.rate, exchangeRateDate: result.date || localDay(),
          exchangeRateUpdatedAt: result.updatedAt || iso(), exchangeRateSource: sources[i].name
        });
        var state = Object.assign(baseState(), stored.effectifState || {}, { exchangeRateError: null });
        await SignalPresenceGuard.writePreferences({
          usdMxnRate: config.usdMxnRate, exchangeRateDate: config.exchangeRateDate,
          exchangeRateUpdatedAt: config.exchangeRateUpdatedAt, exchangeRateSource: config.exchangeRateSource
        }, { effectifState: state });
        record("EXCHANGE_RATE_UPDATED", { pair: "USD/MXN", rate: result.rate, rateDate: result.date || null, source: sources[i].name, reason: reason || "scheduled" }, "info", "background");
        return result.rate;
      } catch (error) { failures.push(String(error)); }
    }
    var saved = await chrome.storage.local.get(["effectifState"]);
    var message = failures.join(" | ") || "No hubo fuente disponible";
    var next = Object.assign(baseState(), saved.effectifState || {}, { exchangeRateError: message });
    await chrome.storage.local.set({ effectifState: next });
    record("EXCHANGE_RATE_ERROR", { pair: "USD/MXN", message: message, reason: reason || "scheduled" }, "warn", "background");
    throw new Error(message);
  }
  function baseState() {
    return {
      sessionStartedAt: null, sessionSegments: [], sessionSourceTabId: null, sessionLastObservedAt: null,
      pendingCall: null, pendingCallEnd: null,
      onlineStartedAt: null, onlineSegments: [], onlineSourceTabId: null, onlineLastObservedAt: null,
      callStartedAt: null, callId: null, callModality: null, callSourceTabId: null, callLastObservedAt: null, callMissingSinceAt: null,
      completedCalls: [], unfinishedCalls: [], totalCalls: 0, dailyCalls: {},
      missedCalls: 0, dailyMissedCalls: {}, missedCallRecords: [], dailyUnfinishedCalls: {},
      transcriptionActive: false, transcriptionTabId: null,
      hotLoadLease: {
        schema: HOTLOAD_SCHEMA, phase: "idle", leaseId: null, callId: null, callStartedAt: null,
        callSourceTabId: null, modality: null, transcriptionSessionId: null, captureExpected: false,
        captureStatus: "idle", runtimeVersion: null, acquiredAt: null, lastHeartbeatAt: null, closedAt: null
      },
      hotLoadUpdate: {
        schema: HOTLOAD_SCHEMA, phase: "steady", availableVersion: null, detectedAt: null,
        deferredForCallId: null, applyingAt: null, applyTrigger: null, currentVersion: null
      },
      autoAnswerTelemetry: {
        detections: 0, connectFound: 0, clicks: 0, confirmations: 0,
        skipped: 0, disabled: 0, timeouts: 0, errors: 0,
        lastDetectedAt: null, lastClickedAt: null, lastConfirmedAt: null,
        lastError: null
      },
      transcriptionStatus: { phase: "idle", connected: false, engine: null },
      transcriptionMetrics: {
        segments: 0, localSegments: 0, groqSegments: 0,
        queueDepth: 0, averageLatencyMs: 0, groqEstimatedUsd: 0
      },
      lastConnectAt: null,
      exchangeRateError: null,
      groqUsage: {
        requests: 0, successes: 0, errors: 0, audioSeconds: 0,
        bytesSent: 0, charactersReturned: 0, totalLatencyMs: 0, estimatedUsd: 0
      },
      microphoneMuted: true,
      microphoneMuteStatus: "unapplied",
      microphoneOutputMuted: true,
      microphoneOutputStatus: "unapplied",
      microphoneOutputTrackCount: 0,
      microphoneOutputSenderCount: 0,
      groqCapture:{status:"idle",tabAudio:false,microphone:false,microphoneMuted:true,startedAt:null,lastChunkAt:null,error:null},
      groqTranscript:{active:false,segments:0,lastTimestamp:null,model:GROQ_MODEL},
      eventSequence:0,
      telemetryHealth: { dbWrites: 0, dbErrors: 0, lastWriteAt: null, lastMaintenanceAt: null }
    };
  }
  function log(level, action, payload) {
    try {
      var target = console[level === "error" ? "error" : "log"];
      var printable = payload || {};
      if (printable && typeof printable === "object") {
        try { printable = JSON.stringify(printable); } catch (_) { printable = String(printable); }
      }
      target.call(console, "[SIGNAL-INTERPRETER]", iso(), action, printable);
    } catch (_) {}
  }
  function normalizeStateShape(state) {
    if (!state || typeof state !== "object") state = baseState();
    if (!Array.isArray(state.sessionSegments)) state.sessionSegments = [];
    if (!Array.isArray(state.onlineSegments)) state.onlineSegments = [];
    if (!Array.isArray(state.completedCalls)) state.completedCalls = [];
    if (!Array.isArray(state.unfinishedCalls)) state.unfinishedCalls = [];
    if (!Array.isArray(state.missedCallRecords)) state.missedCallRecords = [];
    if (!state.dailyCalls || typeof state.dailyCalls !== "object" || Array.isArray(state.dailyCalls)) state.dailyCalls = {};
    if (!state.dailyMissedCalls || typeof state.dailyMissedCalls !== "object" || Array.isArray(state.dailyMissedCalls)) state.dailyMissedCalls = {};
    if (!state.dailyUnfinishedCalls || typeof state.dailyUnfinishedCalls !== "object" || Array.isArray(state.dailyUnfinishedCalls)) state.dailyUnfinishedCalls = {};
    if (!state.transcriptionStatus || typeof state.transcriptionStatus !== "object" || Array.isArray(state.transcriptionStatus)) state.transcriptionStatus = {phase:"idle",connected:false,engine:null};
    if (!state.transcriptionMetrics || typeof state.transcriptionMetrics !== "object" || Array.isArray(state.transcriptionMetrics)) state.transcriptionMetrics = {segments:0,localSegments:0,groqSegments:0,queueDepth:0,averageLatencyMs:0,groqEstimatedUsd:0};
    if (!state.autoAnswerTelemetry || typeof state.autoAnswerTelemetry !== "object" || Array.isArray(state.autoAnswerTelemetry)) state.autoAnswerTelemetry = baseState().autoAnswerTelemetry;
    normalizeHotloadState(state);
    if (typeof state.microphoneMuted !== "boolean") state.microphoneMuted = true;
    if (typeof state.microphoneMuteStatus !== "string") state.microphoneMuteStatus = "unapplied";
    if (typeof state.microphoneOutputMuted !== "boolean") state.microphoneOutputMuted = !!state.microphoneMuted;
    if (typeof state.microphoneOutputStatus !== "string") state.microphoneOutputStatus = "unapplied";
    if (!Number.isFinite(Number(state.microphoneOutputTrackCount))) state.microphoneOutputTrackCount = 0;
    if (!Number.isFinite(Number(state.microphoneOutputSenderCount))) state.microphoneOutputSenderCount = 0;
    if (!state.groqCapture || typeof state.groqCapture !== "object" || Array.isArray(state.groqCapture)) state.groqCapture = baseState().groqCapture;
    if (typeof state.groqCapture.microphoneMuted !== "boolean") state.groqCapture.microphoneMuted = !!state.microphoneMuted;
    if (!hasActiveCall(state)) {
      state.microphoneMuted = true;
      state.microphoneOutputMuted = true;
      state.groqCapture.microphoneMuted = true;
    }
    if (!state.groqUsage || typeof state.groqUsage !== "object" || Array.isArray(state.groqUsage)) state.groqUsage = {requests:0,successes:0,errors:0,audioSeconds:0,bytesSent:0,charactersReturned:0,totalLatencyMs:0,estimatedUsd:0};
    return state;
  }
  function inferEventPhase(action){var a=String(action||"");if(/_REQUESTED$|_QUEUED$/.test(a))return"start";if(/_STARTED$|_CONNECTED$|_SENT$/.test(a))return"started";if(/_COMPLETED$|_UPDATED$|_PERSISTED$|_ACCEPTED$/.test(a))return"completed";if(/_ERROR$|_FAILED$/.test(a))return"error";if(/_REJECTED$|_BLOCKED$/.test(a))return"blocked";if(/_TIMEOUT$/.test(a))return"timeout";if(/_ABORTED$/.test(a))return"aborted";return"event"}
  function inferEventOutcome(action,level){var a=String(action||"");if(level==="error"||/_ERROR$|_FAILED$/.test(a))return"error";if(/_REJECTED$|_BLOCKED$/.test(a))return"blocked";if(/_TIMEOUT$/.test(a))return"timeout";if(/_ACCEPTED$|_COMPLETED$|_PERSISTED$|_UPDATED$|_STARTED$|_CONNECTED$/.test(a))return"success";return"observed"}
  function inferEventCategory(action){var a=String(action||"");if(/^SIGNAL_/.test(a)){if(/CAPTION/.test(a))return"LIVE_CAPTION";if(/UIA/.test(a))return"UIA";if(/BRIDGE/.test(a))return"BRIDGE";if(/SESSION/.test(a))return"SESSION";if(/DIALOGUE/.test(a))return"DIALOGUE";if(/AUDIO/.test(a))return"CAPTURE";if(/PERSIST|SEGMENT/.test(a))return"STORAGE";if(/CONSOLE|LIVE_/.test(a))return"UI";return"SIGNAL"}if(/NETWORK|PORTAL|PLATFORM_SURFACE|PLATFORM_URL|PLATFORM_OFFICIAL_SYNC|PLATFORM_MIRROR/.test(a))return"PORTAL";if(/EXCHANGE/.test(a))return"BILLING";if(/TRANSCRIPTION/.test(a))return"TRANSCRIPT";if(/CALL|MISSED/.test(a))return"SESSION";if(/SOUND/.test(a))return"SOUND";return"RUNTIME"}
  // Ring custody metadata uses the existing storage read/write. It classifies
  // only events written under this contract; legacy entries are never assumed durable.
  function readRingCustody(raw,ring){
    var seqs=ring.map(function(e){return e&&e.sequence}),last=seqs.length?seqs[seqs.length-1]:0,known=new Set(seqs);
    var ordered=seqs.every(function(n,i){return Number.isSafeInteger(n)&&n>0&&(!i||n>seqs[i-1])});
    var valid=ordered&&raw&&raw.schema===2&&raw.throughSequence===last&&
      (raw.trackedFromSequence===null||Number.isSafeInteger(raw.trackedFromSequence)&&raw.trackedFromSequence>0&&raw.trackedFromSequence<=last)&&
      Array.isArray(raw.ringOnly)&&raw.ringOnly.length<=500&&new Set(raw.ringOnly).size===raw.ringOnly.length&&
      raw.ringOnly.every(function(n){return Number.isSafeInteger(n)&&known.has(n)&&raw.trackedFromSequence!==null&&n>=raw.trackedFromSequence})&&
      Number.isSafeInteger(raw.blockedCount)&&raw.blockedCount>=0;
    return {schema:2,ordered:ordered,trackedFromSequence:valid?raw.trackedFromSequence:null,throughSequence:last,
      ringOnly:valid?raw.ringOnly.slice():[],blockedCount:valid?raw.blockedCount:0,
      lastBlockedSequence:valid&&Number.isSafeInteger(raw.lastBlockedSequence)?raw.lastBlockedSequence:null,
      lastBlockedAt:valid&&typeof raw.lastBlockedAt==="string"?raw.lastBlockedAt:null,
      legacyQuarantineCount:valid&&Number.isSafeInteger(raw.legacyQuarantineCount)&&raw.legacyQuarantineCount>=0&&raw.legacyQuarantineCount<=500?raw.legacyQuarantineCount:0};
  }
  function ringCustodyRecord(custody,state){
    return {schema:2,trackedFromSequence:custody.trackedFromSequence,throughSequence:custody.throughSequence,
      ringOnly:custody.ringOnly,blockedCount:custody.blockedCount,lastBlockedSequence:custody.lastBlockedSequence,
      lastBlockedAt:custody.lastBlockedAt,legacyQuarantineCount:custody.legacyQuarantineCount,state:state};
  }
  function rememberRingCustody(custody,state,durable){
    lastRingCustodyEvidence={at:Date.now(),state:state,durable:durable===true,ringOnlyCount:custody.ringOnly.length,blockedCount:custody.blockedCount,legacyQuarantineCount:custody.legacyQuarantineCount};
  }
  async function prepareRingEviction(custody,ring){
    if(ring.length<500&&custody.ordered)return;
    // Never overwrite the only known copy, and never infer remote membership from a cursor.
    // A legacy/uncertain oldest row must have an exact durable DB copy before eviction.
    var oldest=ring[0],seq=oldest&&oldest.sequence;
    try{
      if(!custody.ordered||ring.length>500||!Number.isSafeInteger(seq)||seq<=0)throw Error("ring-custody-invalid");
      if(custody.trackedFromSequence===null||seq<custody.trackedFromSequence||custody.ringOnly.includes(seq)){
        var ringOnly=custody.ringOnly.includes(seq),legacy=custody.trackedFromSequence===null||seq<custody.trackedFromSequence,repaired;
        try{repaired=await KhoraTelemetryDB.ensureEventCopy(oldest,{knownRingOnly:ringOnly});}
        catch(e){
          if(!legacy||ringOnly||!["ring-legacy-disposition-unverified","ring-event-identity-conflict"].includes(String(e?.message)))throw e;
          var cursor=(await chrome.storage.local.get(["signalObservationSyncState"])).signalObservationSyncState;
          repaired=await KhoraTelemetryDB.preserveLegacyRingCopy(oldest,cursor);
        }
        if(repaired?.status==="quarantined"){
          if(!legacy||ringOnly||repaired.sequence!==seq||!Number.isSafeInteger(repaired.count)||repaired.count<1||repaired.count>500)throw Error("legacy-quarantine-receipt-invalid");
          custody.legacyQuarantineCount=repaired.count;
        }else if(!repaired||!(repaired.status==="present"||repaired.status==="restored"))throw Error("ring-custody-repair-unverified");
      }
      custody.ringOnly=custody.ringOnly.filter(function(n){return n!==seq});
    }catch(error){
      custody.blockedCount=Math.min(Number.MAX_SAFE_INTEGER,custody.blockedCount+1);
      custody.lastBlockedSequence=Number.isSafeInteger(seq)&&seq>0?seq:null;custody.lastBlockedAt=iso();
      lastCommitTiming=Object.assign({},lastCommitTiming||{},{previousRingSucceeded:false});
      // On exceptional saturation, keep the old ring and reject the new observation before allocating a sequence.
      // Failure to persist the degradation record must not be reported as success.
      try{await chrome.storage.local.set({effectifRingCustodyV1:ringCustodyRecord(custody,"BLOCKED")});rememberRingCustody(custody,"BLOCKED",true);}catch(_){rememberRingCustody(custody,"BLOCKED_VOLATILE",false);}
      throw Error("ring-custody-eviction-blocked: "+String(error&&error.message||error));
    }
  }
  function appendEvent(input, callback) {
    var receivedEpochMs=Date.now(),receivedMonoMs=performance.now(),workerOriginMs=performance.timeOrigin;
    var capturedInput = JSON.parse(JSON.stringify(input || {}));
    if(eventQueueDepth++===0)eventQueueOldestMono=receivedMonoMs;
    if(!capturedInput.timestamp)capturedInput.timestamp=new Date(receivedEpochMs).toISOString();
    eventQueue = eventQueue.then(async function () {
      input = capturedInput;
      var queueStartedMonoMs=performance.now();eventQueueOldestMono=receivedMonoMs;
      var stored = await chrome.storage.local.get(["effectifEvents", "effectifEventSequence", "effectifTelemetryHealth", "effectifRingCustodyV1"]);
      var storageReadMs=performance.now()-queueStartedMonoMs;
      var localSequence=Number(stored.effectifEventSequence||0),sequenceRecoveryMs=null,sequenceRecoveredAboveLocal=null;
      if(!Number.isSafeInteger(localSequence)||localSequence<0)throw Error("event-sequence-invalid");
      if(eventSequenceHighWater===null){
        var recoveryStarted=performance.now();
        // Reconcile once per worker before allocating. If the durable cursor cannot
        // be read, fail closed rather than overwrite an event committed before a restart.
        var latest=await KhoraTelemetryDB.getLatest("events");
        var syncCursor=(await chrome.storage.local.get(["signalObservationSyncState"])).signalObservationSyncState||{};
        var floors=[localSequence,latest?.sequence??0,syncCursor.ackedSequence??0,syncCursor.pendingDriveBatch?.summary?.lastSequence??0];
        for(var cached of Array.isArray(stored.effectifEvents)?stored.effectifEvents:[])floors.push(cached?.sequence??0);
        if(floors.some(function(n){return !Number.isSafeInteger(n)||n<0}))throw Error("event-sequence-recovery-invalid");
        eventSequenceHighWater=Math.max(...floors);
        sequenceRecoveredAboveLocal=eventSequenceHighWater-localSequence;
        sequenceRecoveryMs=performance.now()-recoveryStarted;
      }
      var events=Array.isArray(stored.effectifEvents)?stored.effectifEvents:[];
      var ringCustody=readRingCustody(stored.effectifRingCustodyV1,events);
      await prepareRingEviction(ringCustody,events);
      var sequence=Math.max(localSequence,eventSequenceHighWater)+1;
      if(!Number.isSafeInteger(sequence))throw Error("event-sequence-overflow");
      eventSequenceHighWater=sequence;
      var event = Object.assign({
        schema: "khora-effectif-event/v4", id: uid(), sequence: sequence,
        timestamp: iso(), level: "info", source: "background",
        extensionVersion: chrome.runtime.getManifest().version, category: inferEventCategory(input && input.action), component: (input && input.source) || "background", phase: inferEventPhase(input && input.action), outcome: inferEventOutcome(input && input.action, input && input.level || "info"), traceId: (input && input.traceId) || uid(), operationId: (input && input.operationId) || null, parentEventId: (input && input.parentEventId) || null, attempt: Number(input && input.attempt) || 1, durationMs: input && input.durationMs != null ? Number(input.durationMs) : null, session: {}, environment: { extensionVersion: chrome.runtime.getManifest().version, userAgent: typeof navigator!=="undefined"?navigator.userAgent:"", platform: typeof navigator!=="undefined"?navigator.platform:"" }, expected: null, observed: null, reasonCode: null, metrics: {}, privacy: { rawTextStored: false, captionTextStored: false, credentialRedaction: "active" }
      }, input || {});
      event.sequence=sequence;
      delete event.apiKey; delete event.audio; delete event.text;
      if (event.payload) {
        delete event.payload.apiKey; delete event.payload.audio;
        delete event.payload.text; delete event.payload.dialogText;
      }
      event.context=Object.assign({},event.context||{},{ingestReceivedEpochMs:receivedEpochMs,ingestWorkerOriginMs:workerOriginMs,ingestQueueWaitMs:queueStartedMonoMs-receivedMonoMs,ingestReadMs:storageReadMs,ingestQueueFailures:eventQueueFailures,sequenceRecoveryMs,sequenceRecoveredAboveLocal,...(lastCommitTiming||{})});
      event.ingestedAt = iso();
      event.ingestDelayMs = Math.max(0, Date.parse(event.ingestedAt) - Date.parse(event.timestamp || event.ingestedAt));
      event.payload = scrub(event.payload || {}, 0);
      event.context = scrub(event.context || {}, 0);
      try{var pp=event.payload||{};event.reasonCode=event.reasonCode||pp.reasonCode||pp.reason||null;event.error=event.error||pp.error||pp.message||null;event.metrics=event.metrics&&Object.keys(event.metrics).length?event.metrics:((pp.metrics&&typeof pp.metrics==="object")?pp.metrics:{});event.expected=event.expected!=null?event.expected:(pp.expected!=null?pp.expected:null);event.observed=event.observed!=null?event.observed:(pp.observed!=null?pp.observed:null);}catch(_){}
      try{var ep=event.payload||{};event.session=Object.assign({},event.session||{},ep.sessionId?{sessionId:ep.sessionId}:{} ,ep.sourceOrigin?{sourceOrigin:ep.sourceOrigin}:{} ,ep.sourceTabId!=null?{sourceTabId:ep.sourceTabId}:{} ,ep.sourceWindowId!=null?{sourceWindowId:ep.sourceWindowId}:{});}catch(_){}
      event.url = redactString(event.url || "");
      var health = Object.assign({ dbWrites: 0, dbErrors: 0, lastWriteAt: null }, stored.effectifTelemetryHealth || {});
      var dbWriteStarted=performance.now(),dbSucceeded=false;
      try {
        await KhoraTelemetryDB.putEvent(event);
        dbSucceeded=true;
        health.dbWrites += 1;
        health.lastWriteAt = event.timestamp;
      } catch (dbError) {
        health.dbErrors += 1;
        health.lastError = String(dbError);
      }
      var dbWriteMs=performance.now()-dbWriteStarted;
      events.push(event);
      if (events.length > 500) events = events.slice(-500);
      if(ringCustody.trackedFromSequence===null)ringCustody.trackedFromSequence=sequence;
      ringCustody.throughSequence=sequence;
      if(!dbSucceeded)ringCustody.ringOnly.push(sequence);
      var custodyState=ringCustody.ringOnly.length?"RING_ONLY":ringCustody.legacyQuarantineCount>0?"LEGACY_QUARANTINED":events.some(function(e){return e.sequence<ringCustody.trackedFromSequence})?"LEGACY_UNVERIFIED":"TRACKED";
      var ringWriteStarted=performance.now();
      lastCommitTiming={previousPersistedSequence:sequence,previousDbWriteMs:dbWriteMs,previousDbSucceeded:dbSucceeded,previousRingSucceeded:false};
      await chrome.storage.local.set({
        effectifEvents: events, effectifLastEvent: event, effectifEventSequence: sequence,
        effectifTelemetryHealth: health, effectifRingCustodyV1:ringCustodyRecord(ringCustody,custodyState)
      });
      lastCommitTiming.previousRingWriteMs=performance.now()-ringWriteStarted;lastCommitTiming.previousRingSucceeded=true;
      rememberRingCustody(ringCustody,custodyState,true);
      log(event.level, event.action || "EVENT", event.payload);
      try{if(typeof SignalObservationSync!=="undefined"&&SignalObservationSync&&SignalObservationSync.noteEvent)SignalObservationSync.noteEvent(event)}catch(_){}
      if (callback) callback(event);
      try { if(missedCallMonitor)missedCallMonitor.observe(event).catch(function(){}); } catch(_) {}
    }).catch(function (error) {
      eventQueueFailures++;
      if(!lastRingCustodyEvidence||!["BLOCKED","BLOCKED_VOLATILE"].includes(lastRingCustodyEvidence.state))lastRingCustodyEvidence={at:Date.now(),state:"UNKNOWN",durable:false,ringOnlyCount:null,blockedCount:null};
      console.error("[SIGNAL-INTERPRETER] EVENT_LOG_ERROR", String(error));
      if (callback) callback(null);
    }).finally(function(){eventQueueDepth=Math.max(0,eventQueueDepth-1);if(eventQueueDepth===0)eventQueueOldestMono=null;});
  }
  async function mcRecoverySafe(tabs){
    if(!Array.isArray(tabs)||tabs.some(function(t){return t&&(potentialCallRoute(t.url)||potentialCallRoute(t.pendingUrl));}))return false;
    try{return !hotloadSnapshotBlocked(await readHotloadSafetySnapshot("mc-observer-recovery"));}catch(_){return false;}
  }
  async function recoverPassiveObserver(tabId){
    var tabs=await chrome.tabs.query({});
    if(!(await mcRecoverySafe(tabs)))return;
    var target=tabs.find(function(t){return t&&t.id===tabId;});
    if(!target||target.discarded===true||target.frozen===true||target.status==="loading")return;
    var probe=await runExtensionScript({target:{tabId:tabId},world:"ISOLATED",func:function(origin){
      try{var u=new URL(location.href);if(u.origin!==origin||/^\/call(?:\/|$)/.test(u.pathname)||window.__SI_MC_OBSERVER_V1__)return false;window.__SI_MC_RECOVERY_PERMIT__={origin:u.origin,path:u.pathname,expiresAt:Date.now()+5000};return true;}catch(_){return false;}
    },args:[AUTHORIZED_ORIGIN]});
    var row=Array.isArray(probe)&&probe.find(function(x){return x&&x.frameId===0&&x.result===true&&typeof x.documentId==="string"&&x.documentId;});
    if(!row||!(await mcRecoverySafe(await chrome.tabs.query({}))))return;
    return runExtensionScript({target:{tabId:tabId,documentIds:[row.documentId]},files:["missed-call-observation.js"],world:"ISOLATED"});
  }
  // Passive, bounded topology history. No tabs/windows queries or mutations here.
  function createCallTopology(chrome,enabled,clock=()=>Date.now(),mono=()=>performance.now(),workerOrigin=performance.timeOrigin){
    const LIMIT=32,ROW_LIMIT=20,MAP_LIMIT=64,known=new Map(),hints=new Map();let history=[],seq=0,lost=0,snapshotAt=null,rows=[],counts=null,epoch=0,raceCount=0,snapshotRace=false,snapshotThroughSeq=null;
    const number=x=>Number.isSafeInteger(x)&&x>=0?x:null;
    function reset(){known.clear();hints.clear();history=[];snapshotAt=null;rows=[];counts=null;snapshotRace=false;snapshotThroughSeq=null;epoch++;}
    function active(){if(enabled())return true;if(known.size||hints.size||history.length||snapshotAt!==null)reset();return false;}
    function classify(raw){
      try{const u=new URL(raw);if(u.origin!=="https://app.cloudinterpreter.com")return null;const p=u.pathname,m=/^\/call\/([^/?#]+)\/?$/i.exec(p);
      if(/^\/(?:auth|login|signin)(?:\/|$)/i.test(p))return null;
      return {screen:m?"CALL":/^\/call(?:\/|$)/i.test(p)?"CALL_UNIDENTIFIED":/^\/(?:rating|rate)(?:\/|$)/i.test(p)?"RATING":/\/(?:appointments?|scheduled)(?:\/|$)/i.test(p)?"APPOINTMENTS":/\/(?:statistics|logs)(?:\/|$)/i.test(p)?"STATISTICS":/^\/profile(?:\/|$)/i.test(p)?"PROFILE":"OTHER",callId:m&&m[1].length<=128&&/^[a-zA-Z0-9_-]+$/.test(m[1])?m[1]:null};}catch(_){return null;}
    }
    function row(tab,route){return {tabId:number(tab.id),windowId:number(tab.windowId),openerTabId:number(tab.openerTabId)??hints.get(tab.id)?.openerTabId??known.get(tab.id)?.openerTabId??null,screen:route.screen,callId:route.callId,active:tab.active===true,frozen:typeof tab.frozen==="boolean"?tab.frozen:null,discarded:typeof tab.discarded==="boolean"?tab.discarded:null};}
    function bounded(map,key,value){if(!map.has(key)&&map.size>=MAP_LIMIT){map.delete(map.keys().next().value);lost++;}map.set(key,value);}
    function push(kind,r,old){
      const e={topologyEventSeq:++seq,eventEpochMs:clock(),eventMonoMs:mono(),kind,...r,previousScreen:old?.screen??null};
      if(history.length===LIMIT){history.shift();lost++;}history.push(e);
    }
    function remember(tab,kind){
      if(!active()||number(tab?.id)===null)return;
      const old=known.get(tab.id),route=classify(tab.url)||(!tab.url?classify(tab.pendingUrl):null);
      if(!route){if(old&&typeof tab.url==="string"&&tab.url.length){push("LEFT_PORTAL",{...old,screen:"OUTSIDE",callId:null},old);known.delete(tab.id);}else if(old){lost++;seq++;}return;}
      const next=row(tab,route);
      if(!old||old.screen!==next.screen||old.callId!==next.callId||old.windowId!==next.windowId||old.openerTabId!==next.openerTabId||old.frozen!==next.frozen||old.discarded!==next.discarded||old.active!==next.active){
        push(kind==="CREATED"?"CREATED":!old?"FIRST_SEEN":"CHANGED",next,old);
      }
      bounded(known,tab.id,next);hints.delete(tab.id);
    }
    function created(tab){if(!active()||number(tab?.id)===null)return;
      if(classify(tab.url)||(!tab.url&&classify(tab.pendingUrl)))remember(tab,"CREATED");
      else if(known.has(tab.openerTabId)&&(!tab.url||tab.url==="about:blank"))bounded(hints,tab.id,{openerTabId:number(tab.openerTabId)});
    }
    function updated(id,change,tab){if(!active())return;if(!change||!["url","status","frozen","discarded","openerTabId"].some(k=>Object.prototype.hasOwnProperty.call(change,k)))return;remember({...tab,id,url:change.url??tab?.url},"CHANGED");}
    function removed(id){if(!active())return;const old=known.get(id);if(old){push("REMOVED",old,old);known.delete(id);}hints.delete(id);}
    function moved(id,info){if(!active())return;const old=known.get(id);if(old){const next={...old,windowId:number(info?.newWindowId)};push("MOVED",next,old);bounded(known,id,next);}}
    function replaced(added,removedId){if(!active())return;const old=known.get(removedId);if(old){push("REPLACED",old,old);known.delete(removedId);}hints.delete(removedId);/* new tab is unknown until native update/snapshot */}
    const register=(ev,fn)=>{if(ev&&typeof ev.addListener==="function")ev.addListener((...args)=>{try{fn(...args);}catch(_){lost++;seq++;}});};
    register(chrome.tabs.onCreated,created);register(chrome.tabs.onUpdated,updated);register(chrome.tabs.onRemoved,removed);register(chrome.tabs.onAttached,moved);register(chrome.tabs.onReplaced,replaced);
    register(chrome.storage?.onChanged,(changes,area)=>{if(area==="local"&&changes.effectifConfig&&changes.effectifConfig.oldValue?.observationEnabled!==changes.effectifConfig.newValue?.observationEnabled)reset();});
    function beginSnapshot(){return active()?{seq,epoch,startedAt:clock()}:null;}
    function snapshot(tabs,ticket=beginSnapshot()){
      if(!active()||!Array.isArray(tabs)||!ticket)return;
      // Native updates may arrive during an asynchronous tabs.query. Never replace
      // newer observations with its potentially older point sample.
      if(ticket.epoch!==epoch||ticket.seq!==seq){raceCount++;snapshotRace=true;snapshotAt=null;rows=[];counts=null;return;}
      snapshotRace=false;const next=[],seen=new Set(),routes=new Map(),windows=new Set();let callTabs=0,unidentified=0;
      for(const tab of tabs){const r=classify(tab?.url);if(!r||number(tab.id)===null||seen.has(tab.id))continue;seen.add(tab.id);remember(tab,"SNAPSHOT");const v=row(tab,r);if(v.screen==="CALL"||v.screen==="CALL_UNIDENTIFIED"){callTabs++;if(v.windowId!==null)windows.add(v.windowId);if(v.callId!==null)routes.set(v.callId,(routes.get(v.callId)||0)+1);else unidentified++;}
        if(next.length<ROW_LIMIT)next.push(v);}
      // The query is a point sample, not proof of the time or cause of disappearance.
      for(const [id,old] of known){if(!seen.has(id)){push("ABSENT_AT_SNAPSHOT",old,old);known.delete(id);}}
      rows=next;counts={topologyTabCount:seen.size,topologyCallTabs:callTabs,topologyCallWindows:windows.size,topologyDistinctRoutes:routes.size,topologyRepeatedRouteTabs:[...routes.values()].reduce((n,v)=>n+Math.max(0,v-1),0),topologyUnidentifiedCallTabs:unidentified,topologyRowOverflow:Math.max(0,seen.size-next.length)};snapshotAt=ticket.startedAt;snapshotThroughSeq=seq;
    }
    function sample(){
      if(!active())return null;const now=clock(),age=snapshotAt!==null&&now>=snapshotAt?now-snapshotAt:null;
      return {topologySchema:"call-topology-v1",topologyWorkerOriginMs:workerOrigin,topologyEpoch:epoch,topologySnapshotEpochMs:snapshotAt,topologySnapshotAgeMs:age,topologySnapshotState:snapshotRace?"INDETERMINATE_RACE":age===null?"UNKNOWN":seq!==snapshotThroughSeq?"CHANGED_SINCE_SAMPLE":age>35000?"STALE":"FRESH_POINT_SAMPLE",topologySnapshotThroughSeq:snapshotThroughSeq,topologyRaceCount:raceCount,topologyHistoryState:lost?"LOSS_RECORDED":"WORKER_LOCAL_ONLY",topologyEventsLost:lost,topologyThroughSeq:seq,...counts,topologyRows:rows.map(x=>({...x})),topologyEvents:history.map(x=>({...x}))};
    }
    function ack(through,atEpoch){if(atEpoch===epoch)history=history.filter(x=>x.topologyEventSeq>through);}
    return {beginSnapshot,snapshot,sample,ack};
  }
  var callTopology=createCallTopology(chrome,()=>cachedConfig.observationEnabled===true);
  var missedCallMonitor=SignalMissedCallObservation.createMonitor({chrome:chrome,topologyBegin:()=>callTopology.beginSnapshot(),topology:(tabs,ticket)=>callTopology.snapshot(tabs,ticket),append:appendEvent,mutate:mutateState,readWindow:function(start,end){return KhoraTelemetryDB.getIncidentWindow(start,end);},readEvent:function(sequence){return KhoraTelemetryDB.getEventBySequence(sequence);},archive:function(x){return SignalObservabilityRelay.uploadIncident(x);},readiness:function(tabId){return tabReadiness.get(tabId)||{};},callSafe:mcRecoverySafe,installObserver:recoverPassiveObserver});
  function evaluateCapacity(row, now, version){
    var rd=row.readiness||{},pf=row.preflight||{},mc=row.coverage||{},prep=row.preparation||{};
    var age=Number.isFinite(rd.sourceAt)&&now>=rd.sourceAt?now-rd.sourceAt:null;
    var runtimeFresh=age!==null&&age<=5000&&rd.runtimeVersion===version&&!!rd.documentRef;
    var coverageAge=Number.isFinite(mc.sourceAt)&&now>=mc.sourceAt?now-mc.sourceAt:null;
    var sameDocument=!!rd.documentRef&&rd.documentRef===mc.documentRef;
    var covered=mc.covered===true&&coverageAge!==null&&coverageAge<=8000&&sameDocument;
    var prepared=runtimeFresh&&rd.ready===true&&pf.preflightValid===true&&rd.presenceGeneration===pf.preflightGeneration;
    var state="UNKNOWN",why="RUNTIME_OR_CLOCK_UNKNOWN";
    if(pf.preflightArmed===false){state="UNAVAILABLE";why="INTENTIONALLY_DISARMED";}
    else if(runtimeFresh&&rd.ready===false){state="UNAVAILABLE";why="LOCAL_GUARD_BLOCKED";}
    else if(prepared){state="DEMONSTRATED_LOCAL";why="FRESH_LOCAL_PREDICATES";}
    else if(runtimeFresh&&rd.ready===true){state="DEGRADED";why="PREFLIGHT_NOT_FRESH_OR_GENERATION";}
    else if(prep.runtimeState==="ABSENT"&&Number.isFinite(prep.at)&&now>=prep.at&&now-prep.at<=5000){state="UNAVAILABLE";why="RUNTIME_ABSENT_AT_PROBE";}
    return {capabilityState:state,capabilityReason:why,runtimeFresh,readinessAgeMs:age,coverageAgeMs:coverageAge,sameDocument,notificationCoverage:covered?"FRESH_SAMPLE":mc.responsive===true?"INDETERMINATE":"UNKNOWN",transportState:"UNKNOWN",adjudicationState:"NO_OBSERVABLE",documentRef:rd.documentRef||null,probeRoundtripMs:mc.probeRoundtripMs??null,probeHandlerMs:mc.probeHandlerMs??null,probeOutsideHandlerMs:mc.probeOutsideHandlerMs??null,...(mc.probeTiming||{}),...pf};
  }
  function resolveMetaScope(probe,topology,readiness,preparation,now){
    const ids=new Set(), live=new Set((probe.tabs||[]).map(x=>x.tabId).filter(Number.isInteger));
    const point=new Set((topology?.topologyRows||[]).map(x=>x.tabId).filter(Number.isInteger));
    const samePoint=topology?.topologySnapshotState==="FRESH_POINT_SAMPLE"&&topology.topologyRowOverflow===0&&probe.eligible===point.size&&probe.eligible===live.size&&topology.topologyTabCount===point.size&&[...point].every(x=>live.has(x))&&Number.isFinite(probe.at)&&now>=probe.at&&now-probe.at<=35000&&Number.isFinite(topology.topologySnapshotEpochMs)&&probe.at>=topology.topologySnapshotEpochMs&&probe.at-topology.topologySnapshotEpochMs<=10000;
    for(const x of live)ids.add(x);
    let cachedOutside=0,overflow=false;
    const cached=new Set();
    // Bounded work even if a historical cache has grown unexpectedly.
    for(const source of [readiness,preparation]){let inspected=0;for(const x of source.keys()){if(++inspected>64){overflow=true;break;}if(!Number.isInteger(x)||live.has(x)||cached.has(x))continue;cached.add(x);cachedOutside++;if(!samePoint&&ids.size<20)ids.add(x);}}
    return {ids,state:samePoint?"COHERENT_POINT_SAMPLE":"INDETERMINATE",cachedOutside,cacheOverflow:overflow,tabOverflow:Math.max(0,Number.isSafeInteger(probe.eligible)?probe.eligible-live.size:0)+(samePoint?0:Math.max(0,live.size+cachedOutside-ids.size))};
  }
  var lastMetaSampleAt=0,metaSampleOutstanding=false,metaSuppressed=0;
  function sampleMeta(){
    var now=Date.now();if(!cachedConfig.observationEnabled)return;
    if(metaSampleOutstanding||now>=lastMetaSampleAt&&now-lastMetaSampleAt<15000){metaSuppressed++;return;}
    lastMetaSampleAt=now;
    try{
      var monitor=missedCallMonitor.metaSnapshot(),probe=monitor.probeLastResult||{},topology=callTopology.sample();
      var scope=resolveMetaScope(probe,topology,tabReadiness,preparationMetaByTab,now),tabIds=scope.ids;
      var version=chrome.runtime.getManifest().version,rows=[];
      for(var tabId of Array.from(tabIds).slice(0,20)){
        var rd=tabReadiness.get(tabId)||{},mc=(probe.tabs||[]).find(function(x){return x.tabId===tabId;})||{},pf=SignalPresenceGuard.preflightMeta(tabId);
        rows.push({tabId,...evaluateCapacity({readiness:rd,preflight:pf,coverage:mc,preparation:preparationMetaByTab.get(tabId)},now,version)});
      }
      var sync=SignalObservationSync.metaSnapshot(),commit=lastCommitTiming||{},pendingAge=eventQueueDepth&&eventQueueOldestMono!==null?Math.max(0,performance.now()-eventQueueOldestMono):null;
      var payload={metaSchema:"capacity-v1",metaWorkerOriginMs:performance.timeOrigin,metaSampleEpochMs:now,metaSuppressed,
        metaTabCount:tabIds.size,metaTabOverflow:Math.max(0,tabIds.size-rows.length,scope.tabOverflow),metaRows:rows,metaScopeState:scope.state,metaCachedOutside:scope.cachedOutside,metaCacheOverflow:scope.cacheOverflow,
        metaProbeBusy:monitor.probeBusy,metaProbeAgeMs:monitor.probeAgeMs,metaProbeCompletionAgeMs:monitor.probeLastCompletionAgeMs,metaProbeSkipped:monitor.probeSkipped,metaProbeFailures:monitor.probeFailures,
        metaProbeEligible:probe.eligible??null,metaProbeCovered:probe.covered??null,metaProbeResponsive:probe.responsive??null,metaProbeSchedulerLagMs:probe.lagMs??null,
        metaEventQueueDepth:eventQueueDepth,metaEventQueueOldestMs:pendingAge,metaEventQueueFailures:eventQueueFailures,metaSequenceHighWater:eventSequenceHighWater,
        metaLastDbWriteMs:commit.previousDbWriteMs??null,metaLastRingWriteMs:commit.previousRingWriteMs??null,metaLastDbSucceeded:commit.previousDbSucceeded??null,metaLastRingSucceeded:commit.previousRingSucceeded??null,
        ...sync};
      payload.metaSyncSequenceDistance=Number.isSafeInteger(eventSequenceHighWater)&&Number.isSafeInteger(sync.metaSyncAckSequence)&&eventSequenceHighWater>=sync.metaSyncAckSequence?eventSequenceHighWater-sync.metaSyncAckSequence:null;
      var ringEvidence=lastRingCustodyEvidence,ringAge=ringEvidence&&Date.now()>=ringEvidence.at?Date.now()-ringEvidence.at:null;
      payload.metaRingCustodyState=ringAge===null||ringAge>120000?"UNKNOWN":ringEvidence.state;
      payload.metaRingCustodySampleAgeMs=ringAge;
      payload.metaRingCustodyDurable=ringAge!==null&&ringAge<=120000&&ringEvidence.durable===true;
      payload.metaRingOnlyCount=ringAge!==null&&ringAge<=120000?ringEvidence.ringOnlyCount:null;
      payload.metaRingBlockedCount=ringAge!==null&&ringAge<=120000?ringEvidence.blockedCount:null;
      payload.metaRingLegacyQuarantineCount=ringAge===null||ringAge>120000?null:ringEvidence.legacyQuarantineCount??null;
      payload.metaEvidenceState=monitor.probeBusy&&monitor.probeAgeMs>8000||pendingAge>5000||sync.metaSyncQueueDepth>2||sync.metaSyncActiveAgeMs>120000||commit.previousDbSucceeded===false||commit.previousRingSucceeded===false||sync.metaSyncFailures>0||["BLOCKED","BLOCKED_VOLATILE","RING_ONLY","LEGACY_QUARANTINED"].includes(payload.metaRingCustodyState)||sync.metaRetentionProofState==="PARTIAL_IDENTITY"||sync.metaRetentionProofState==="DEGRADED"?"DEGRADED":["UNKNOWN","LEGACY_UNVERIFIED"].includes(payload.metaRingCustodyState)||sync.metaRetentionProofState==="UNKNOWN"||scope.state!=="COHERENT_POINT_SAMPLE"||!rows.length||!rows.every(r=>r.notificationCoverage==="FRESH_SAMPLE")||sync.metaSyncAckSequence===null||sync.metaSyncSampleAgeMs===null||sync.metaSyncSampleAgeMs>120000||sync.metaSyncBacklog===null||sync.metaSyncBacklog>200||(sync.metaSyncBacklog===0&&payload.metaSyncSequenceDistance>0)||payload.metaSyncSequenceDistance===null||payload.metaSyncSequenceDistance>200||sync.metaSyncAckAgeMs===null||sync.metaSyncAckAgeMs>120000||commit.previousDbSucceeded!==true||commit.previousRingSucceeded!==true?"UNKNOWN":"DEMONSTRATED_LOCAL";
      if(topology)Object.assign(payload,topology);
      metaSampleOutstanding=true;metaSuppressed=0;
      appendEvent({action:"OBSERVABILITY_CAPACITY_SAMPLE",payload,level:"info",source:"background"},function(event){metaSampleOutstanding=false;if(event&&topology)callTopology.ack(topology.topologyThroughSeq,topology.topologyEpoch);});
    }catch(_){metaSampleOutstanding=false;metaSuppressed++;}
  }
  function record(action, payload, level, source) {
    appendEvent({ action: action, payload: payload || {}, level: level || "info", source: source || "background" });
  }
  try { SignalPlatformScreenshot.configure({ record: record, relay: SignalObservabilityRelay }); } catch (error) { console.error("[SIGNAL-INTERPRETER] PLATFORM_SCREENSHOT_INIT_ERROR", String(error)); }
  function checkpointCallObservability(reason, callId, stateSnapshot) {
    var checkpoint = reason === "call-answered" ? "call-answered" : "call-ended";
    var candidates = (stateSnapshot && Array.isArray(stateSnapshot.completedCalls) ? stateSnapshot.completedCalls : [])
      .concat(stateSnapshot && Array.isArray(stateSnapshot.unfinishedCalls) ? stateSnapshot.unfinishedCalls : []);
    var finalCallRecord = null;
    if (checkpoint === "call-ended" && callId) {
      for (var ci = candidates.length - 1; ci >= 0; ci -= 1) {
        if (String(candidates[ci] && candidates[ci].callId || "") === String(callId)) {
          finalCallRecord = candidates[ci];
          break;
        }
      }
    }
    var finalCall = finalCallRecord ? {
      callId: finalCallRecord.callId || callId || null,
      startedAt: finalCallRecord.startedAt || null,
      endedAt: finalCallRecord.endedAt || null,
      modality: finalCallRecord.modality || null,
      status: finalCallRecord.status || null,
      sourceTabId: finalCallRecord.sourceTabId == null ? null : Number(finalCallRecord.sourceTabId),
      transcriptionSessionId: finalCallRecord.transcriptionSessionId || null,
      runtimeVersion: finalCallRecord.runtimeVersion || chrome.runtime.getManifest().version,
      observedSeconds: Number.isFinite(Number(finalCallRecord.observedSeconds)) ? Number(finalCallRecord.observedSeconds) : null,
      platformSeconds: Number.isFinite(Number(finalCallRecord.platformSeconds)) ? Number(finalCallRecord.platformSeconds) : null,
      billableSecondsAssumed: Number.isFinite(Number(finalCallRecord.billableSecondsAssumed)) ? Number(finalCallRecord.billableSecondsAssumed) : null,
      ratePerMinute: Number.isFinite(Number(finalCallRecord.ratePerMinute)) ? Number(finalCallRecord.ratePerMinute) : null,
      estimatedRevenue: Number.isFinite(Number(finalCallRecord.estimatedRevenue)) ? Number(finalCallRecord.estimatedRevenue) : null,
      countedInEarnings: finalCallRecord.countedInEarnings === true,
      currency: finalCallRecord.currency || null,
      billingRule: finalCallRecord.billingRule || null,
      endSource: finalCallRecord.endSource || null
    } : null;
    var payload = {
      schema: "signal-interpreter-call-checkpoint/v1",
      checkpoint: checkpoint,
      checkpointReason: reason || checkpoint,
      callId: callId || null,
      extensionVersion: chrome.runtime.getManifest().version,
      dailyCallsToday: stateSnapshot && stateSnapshot.dailyCalls ? Number(stateSnapshot.dailyCalls[localDay()] || 0) : null,
      completedToday: stateSnapshot && stateSnapshot.completedCalls ? stateSnapshot.completedCalls.filter(function (call) { return localDay(call.startedAt || call.endedAt) === localDay(); }).length : null,
      unfinishedToday: stateSnapshot && stateSnapshot.unfinishedCalls ? stateSnapshot.unfinishedCalls.filter(function (call) { return localDay(call.startedAt || call.endedAt) === localDay(); }).length : null,
      callState: checkpoint === "call-answered" ? "active" : "closed",
      finalCall: finalCall,
      callReportExpected: checkpoint === "call-ended",
      ratingStarsConfirmationExpected: checkpoint === "call-ended" && finalCall && finalCall.endSource === "rating-route"
    };
    return new Promise(function (resolve) {
    appendEvent({ action: "CALL_OBSERVABILITY_CHECKPOINT", payload: payload, level: "info", source: "background" }, function (checkpointEvent) {
      try {
        var sequence = Number(checkpointEvent && checkpointEvent.sequence) || 0;
        if (sequence <= 0) {
          resolve({ ok: false, reasonCode: "checkpoint-write-failed" });
          return;
        }
        var flush = sequence > 0 && SignalObservationSync.flushThrough
          ? SignalObservationSync.flushThrough(sequence, checkpoint)
          : SignalObservationSync.flush(checkpoint);
        flush.then(function (result) {
          record(result && result.ok ? "CALL_OBSERVABILITY_EXPORT_COMPLETED" : "CALL_OBSERVABILITY_EXPORT_PENDING", {
            callId: callId || null, checkpoint: checkpoint, targetSequence: sequence,
            ackedSequence: result && (result.ackedSequence || result.sequence) || 0,
            batches: result && result.batches || 0, automatic: true,
            reasonCode: result && result.ok ? "remote-accepted" : "pending-retry"
          }, result && result.ok ? "info" : "warn", "background");
          resolve(result || { ok: false });
        }).catch(function (error) {
          record("CALL_OBSERVABILITY_CHECKPOINT_FLUSH_ERROR", {
            checkpoint: checkpoint, callId: callId || null, targetSequence: sequence || null,
            error: String(error)
          }, "warn", "background");
          resolve({ ok: false, reasonCode: "export-error" });
        });
      } catch (error) {
        record("CALL_OBSERVABILITY_CHECKPOINT_FLUSH_ERROR", {
          checkpoint: checkpoint, callId: callId || null,
          targetSequence: Number(checkpointEvent && checkpointEvent.sequence) || null,
          error: String(error)
        }, "warn", "background");
        resolve({ ok: false, reasonCode: "export-error" });
      }
    });
    });
  }
  function requestCallOverlayRefresh(tabId, callId, reason) {
    if (!Number.isFinite(Number(tabId))) return;
    try {
      chrome.tabs.sendMessage(Number(tabId), { type: "EFFECTIF_REFRESH_OVERLAY", callId: callId || null, reason: reason || "call-answered" }, function () {
        if (chrome.runtime.lastError) {
          record("EARNINGS_OVERLAY_REFRESH_DELIVERY_ERROR", { callId: callId || null, tabId: Number(tabId), reason: reason || "call-answered", error: chrome.runtime.lastError.message }, "warn", "background");
        }
      });
    } catch (error) {
      record("EARNINGS_OVERLAY_REFRESH_DELIVERY_ERROR", { callId: callId || null, tabId: Number(tabId), reason: reason || "call-answered", error: String(error) }, "warn", "background");
    }
  }
  function cloneStateForStorage(state) {
    var normalized = normalizeStateShape(state);
    try { return JSON.parse(JSON.stringify(normalized)); } catch (_) {
      return normalizeStateShape(baseState());
    }
  }
  function mutateState(mutator, operation) {
    stateQueue = stateQueue.then(async function () {
      var before = cloneStateForStorage(baseState());
      try {
        var stored = await chrome.storage.local.get(["effectifState", "effectifConfig"]);
        before = cloneStateForStorage(Object.assign(baseState(), stored.effectifState || {}));
        var state = cloneStateForStorage(before);
        var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {});
        await mutator(state, config);
        state = cloneStateForStorage(state);
        await chrome.storage.local.set({ effectifState: state });
        return state;
      } catch (error) {
        record("STATE_MUTATION_ERROR", {
          operation: operation || mutator.name || "anonymous",
          message: String(error),
          name: error && error.name || null,
          stack: error && error.stack ? String(error.stack).slice(0, 2000) : null,
          recovered: true
        }, "warn", "background");
        try {
          await chrome.storage.local.set({ effectifState: before });
          return before;
        } catch (repairError) {
          record("STATE_REPAIR_ERROR", {
            operation: operation || mutator.name || "anonymous",
            message: String(repairError),
            name: repairError && repairError.name || null,
            stack: repairError && repairError.stack ? String(repairError.stack).slice(0, 2000) : null
          }, "error", "background");
          return before;
        }
      }
    });
    return stateQueue;
  }
  async function initialize() {
    var stored = await chrome.storage.local.get(["effectifConfig", "effectifState", "effectifEvents", "effectifTelemetryMigrated"]);
    var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {}, { transcriptionAvailable: false, transcriptionEnabled: false });
    cachedConfig = config;
    var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
    var cloudTabs = await chrome.tabs.query({ url: [AUTHORIZED_ORIGIN + "/*"] }).catch(function (error) {
      record("INITIALIZE_CALL_STATE_VERIFY_ERROR", { error: String(error) }, "warn", "runtime");
      return null;
    });
    var protectedContext = hasProtectedCallContext(state) || !Array.isArray(cloudTabs) ||
      cloudTabs.some(function (tab) { return !!(tab && isCloudCallUrl(tab.url)); });
    if (protectedContext) {
      await SignalPresenceGuard.writePreferences(function (fresh) {
        return Object.assign({}, DEFAULT_CONFIG, fresh, { transcriptionAvailable: false, transcriptionEnabled: false });
      });
      record("INITIALIZE_STATE_MUTATION_DEFERRED_PROTECTED_CALL", {
        callId: protectedCallReference(state),
        callRoutePresent: Array.isArray(cloudTabs) && cloudTabs.some(function (tab) { return !!(tab && isCloudCallUrl(tab.url)); }),
        policy: "preserve-effectifState-and-existing-call-runtime"
      }, "warn", "runtime");
      return;
    }
    state.groqCapture = Object.assign({}, state.groqCapture || {}, {
      status: "disabled", tabAudio: false, microphone: false,
      microphoneMuted: true, captureScope: "transcription-temporarily-disabled"
    });
    state.transcriptionActive = false;
    state.transcriptionTabId = null;
    state.transcriptionStatus = {
      phase: "disabled", connected: false, engine: null,
      reason: "transcription-temporarily-disabled"
    };
    if (state.hotLoadLease && state.hotLoadLease.phase === "active-call") {
      state.hotLoadLease.phase = "closed";
    }    if (state.hotLoadUpdate && state.hotLoadUpdate.availableVersion === chrome.runtime.getManifest().version) {
      state.hotLoadUpdate = Object.assign({}, state.hotLoadUpdate, { phase: "steady", availableVersion: null, deferredForCallId: null, applyingAt: null, applyTrigger: null, currentVersion: chrome.runtime.getManifest().version });
    }
    await SignalPresenceGuard.writePreferences(function (fresh) {
      return Object.assign({}, DEFAULT_CONFIG, fresh, { transcriptionAvailable: false, transcriptionEnabled: false });
    }, { effectifState: cloneStateForStorage(state) });
    try {
      if (!stored.effectifTelemetryMigrated && Array.isArray(stored.effectifEvents) && stored.effectifEvents.length) {
        var legacyCopies=await KhoraTelemetryDB.verifyLegacyRingCopies(stored.effectifEvents);
        if(legacyCopies.missing||legacyCopies.conflicts)throw Error("legacy-ring-disposition-unverified");
        await chrome.storage.local.set({ effectifTelemetryMigrated: true });
      }
      if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
      await KhoraTelemetryDB.putMetadata("schema", { version: 1, extensionVersion: chrome.runtime.getManifest().version });
    } catch (error) {
      state.telemetryHealth = Object.assign({}, state.telemetryHealth || {}, { lastError: String(error) });
      await chrome.storage.local.set({ effectifState: state });
    }
  }
  async function ensureOffscreen() {
    var target=chrome.runtime.getURL(extensionResource("offscreen.html"));
    if(chrome.runtime.getContexts){
      var contexts=await chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"],documentUrls:[target]});
      if(contexts.length)return;
      try{if(await chrome.offscreen.hasDocument())await chrome.offscreen.closeDocument()}catch(_){}
    }else{try{if(await chrome.offscreen.hasDocument())return}catch(_){}}
    if(!offscreenCreation){
      offscreenCreation=chrome.offscreen.createDocument({
        url:extensionResource("offscreen.html"),
        reasons:["AUDIO_PLAYBACK"],
        justification:"Reproducir tonos de control de mute y un aviso privado local validado; nunca audio de la conversación."
      }).finally(function(){offscreenCreation=null});
    }
    await offscreenCreation;
  }
  async function playSound(volume, cue){
    await ensureOffscreen();
    var response=await chrome.runtime.sendMessage({
      target:"offscreen",
      type:"EFFECTIF_PLAY_SOUND",
      volume:Math.max(0,Math.min(1,Number(volume)||0)),
      cue:String(cue||"")
    });
    if(!response||!response.ok)throw new Error(response&&response.error||"No se pudo reproducir la alerta sonora");
    return response;
  }
  async function probeCloudTabTelemetry(tab) {
    try {
      var execution = await runExtensionScript({
        target: { tabId: tab.id, frameIds: [0] },
        world: "ISOLATED",
        func: function () {
          function visible(element) {
            if (!element) return false;
            var style = getComputedStyle(element);
            var rect = element.getBoundingClientRect();
            return style.display !== "none" && style.visibility !== "hidden" && !element.hidden &&
              rect.width > 0 && rect.height > 0;
          }
          function textOf(element) {
            return String(
              element && (
                element.getAttribute("aria-label") ||
                element.textContent ||
                ""
              ) || ""
            ).replace(/\s+/g, " ").trim();
          }
          var path = location.pathname;
          var body = String(document.body && document.body.innerText || "").replace(/\s+/g, " ").trim();
          var controls = Array.from(document.querySelectorAll("button,[role='button'],[aria-label]")).filter(visible);
          var controlText = controls.map(textOf).join(" ");
          var loginVisible = /(?:sign in|log in|login|forgot password|reset password|authentication required)/i.test(body);
          var authenticated = !loginVisible && (
            /^\/(?:profile|call|appointments|finance|selfcheck)(?:\/|$)/i.test(path) ||
            /Waiting for a call|You are (?:Online|Offline)|Click to go (?:Offline|Online)|My Profile|Statistics|End call/i.test(body)
          );
          var availability = /Click to go Offline|You are Online/i.test(controlText) ? "online" :
            /Click to go Online|You are Offline/i.test(controlText) ? "offline" : "unknown";
          var callMatch = path.match(/^\/call\/([^/?#]+)\/?$/);
          var endButton = controls.find(function (element) { return /^End call$/i.test(textOf(element)); }) || null;
          var modality = /Video interpreting|Video interpreting call|\bVRI\b/i.test(body) ? "VRI" :
            /Audio interpreting|Audio interpreting call|\bOPI\b|Telephonic/i.test(body) ? "OPI" : null;
          var mediaElementCount = document.querySelectorAll("audio,video").length;
          var timers = Array.from(document.querySelectorAll("body *")).filter(function (element) {
            if (!visible(element) || element.children.length > 2) return false;
            return /^\d{1,2}:\d{2}(?::\d{2})?$/.test(textOf(element));
          }).map(function (element) {
            var rect = element.getBoundingClientRect();
            var score = endButton ? Math.hypot(
              rect.left + rect.width / 2 - (endButton.getBoundingClientRect().left + endButton.getBoundingClientRect().width / 2),
              rect.top + rect.height / 2 - (endButton.getBoundingClientRect().top + endButton.getBoundingClientRect().height / 2)
            ) : Math.abs(rect.left + rect.width / 2 - innerWidth / 2) + rect.top;
            return { text: textOf(element), score: score };
          }).sort(function (a, b) { return a.score - b.score; });
          var timerText = timers.length ? timers[0].text : null;
          var timerParts = timerText ? timerText.split(":").map(Number) : [];
          var platformTimerSeconds = timerParts.length === 3
            ? timerParts[0] * 3600 + timerParts[1] * 60 + timerParts[2]
            : timerParts.length === 2
              ? timerParts[0] * 60 + timerParts[1]
              : null;
          return {
            authenticated: authenticated,
            availability: availability,
            route: path,
            callId: callMatch ? callMatch[1] : null,
            endCallVisible: !!endButton,
            platformTimerSeconds: Number.isFinite(platformTimerSeconds) ? platformTimerSeconds : null,
            modality: modality,
            mediaElementCount: mediaElementCount,
            pageTimeOrigin: Number.isFinite(performance.timeOrigin) ? performance.timeOrigin : null,
            title: String(document.title || "").slice(0, 180)
          };
        }
      });
      var result = execution && execution[0] && execution[0].result || {};
      return Object.assign({ tabId: tab.id, windowId: tab.windowId, url: tab.url || "", probeError: null }, result);
    } catch (error) {
      return { tabId: tab.id, windowId: tab.windowId, url: tab.url || "", probeError: String(error), authenticated: false, availability: "unknown", route: "", callId: null };
    }
  }

  async function reconcilePlatformTelemetry(trigger) {
    var observedAt = iso();
    var tabs = await chrome.tabs.query({ url: AUTHORIZED_ORIGIN + "/*" });
    var probes = await Promise.all(tabs.map(function (tab) { return probeCloudTabTelemetry(tab); }));
    var readable = probes.filter(function (probe) { return !probe.probeError; });
    var authenticated = readable.filter(function (probe) { return !!probe.authenticated; });
    var onlineTabs = authenticated.filter(function (probe) { return probe.availability === "online"; });
    var callTabs = authenticated.filter(function (probe) { return !!probe.callId; });
    var selectedCall = callTabs.find(function (probe) {
      return tabs.some(function (tab) { return tab.id === probe.tabId && !!tab.active; });
    }) || callTabs[0] || null;
    var stateBefore = (await chrome.storage.local.get(["effectifState"])).effectifState || {};
    var shouldStartCall = false;
    var shouldCloseCall = false;
    await mutateState(async function (state) {
      var now = observedAt;
      if (authenticated.length) {
        if (!state.sessionStartedAt) {
          var sessionOriginCandidates = authenticated
            .map(function (probe) { return Number(probe.pageTimeOrigin); })
            .filter(function (value) { return Number.isFinite(value) && value > 0 && value <= Date.now(); })
            .sort(function (a, b) { return a - b; });
          var inferredSessionStart = sessionOriginCandidates.length
            ? new Date(sessionOriginCandidates[0]).toISOString()
            : now;
          state.sessionStartedAt = inferredSessionStart;
          state.sessionSourceTabId = authenticated[0].tabId;
          record("PLATFORM_SESSION_RECONCILED_STARTED", {
            trigger: trigger || "reconcile", tabId: authenticated[0].tabId,
            route: authenticated[0].route || "/<ROOT>",
            startMeasurement: inferredSessionStart === now ? "first-authenticated-observation" : "page-time-origin",
            inferredStartAt: inferredSessionStart
          }, "info", "background");
        }
        state.sessionLastObservedAt = now;
      } else if (state.sessionStartedAt && (tabs.length === 0 || readable.length > 0)) {
        state.sessionSegments = (state.sessionSegments || []).concat({
          startedAt: state.sessionStartedAt, endedAt: now,
          durationSeconds: Math.max(0, (Date.parse(now) - Date.parse(state.sessionStartedAt)) / 1000),
          reason: tabs.length === 0 ? "no-cloud-tabs" : "no-authenticated-cloud-tab",
          sourceTabId: state.sessionSourceTabId || null
        }).slice(-1000);
        record("PLATFORM_SESSION_RECONCILED_ENDED", {
          trigger: trigger || "reconcile",
          reason: tabs.length === 0 ? "no-cloud-tabs" : "no-authenticated-cloud-tab",
          durationSeconds: Math.max(0, (Date.parse(now) - Date.parse(state.sessionStartedAt)) / 1000)
        }, "info", "background");
        state.sessionStartedAt = null;
        state.sessionSourceTabId = null;
        state.sessionLastObservedAt = now;
      }

      if (onlineTabs.length) {
        if (!state.onlineStartedAt) {
          state.onlineStartedAt = now;
          state.onlineSourceTabId = onlineTabs[0].tabId;
          record("PLATFORM_ONLINE_RECONCILED_STARTED", {
            trigger: trigger || "reconcile", tabId: onlineTabs[0].tabId,
            route: onlineTabs[0].route || "/<ROOT>"
          }, "info", "background");
        }
        state.onlineLastObservedAt = now;
        state.onlineSourceTabId = onlineTabs[0].tabId;
      } else if (state.onlineStartedAt && tabs.length === 0) {
        state.onlineSegments = (state.onlineSegments || []).concat({
          startedAt: state.onlineStartedAt, endedAt: now,
          durationSeconds: Math.max(0, (Date.parse(now) - Date.parse(state.onlineStartedAt)) / 1000),
          reason: "no-cloud-tabs",
          sourceTabId: state.onlineSourceTabId || null
        }).slice(-1000);
        record("PLATFORM_ONLINE_RECONCILED_ENDED", {
          trigger: trigger || "reconcile",
          reason: "no-cloud-tabs",
          durationSeconds: Math.max(0, (Date.parse(now) - Date.parse(state.onlineStartedAt)) / 1000)
        }, "info", "background");
        state.onlineStartedAt = null;
        state.onlineSourceTabId = null;
        state.onlineLastObservedAt = now;
      } else if (state.onlineStartedAt && authenticated.length > 0 &&
                 onlineTabs.length === 0 && probes.some(function (probe) { return probe.availability === "offline"; })) {
        state.onlineSegments = (state.onlineSegments || []).concat({
          startedAt: state.onlineStartedAt, endedAt: now,
          durationSeconds: Math.max(0, (Date.parse(now) - Date.parse(state.onlineStartedAt)) / 1000),
          reason: "explicit-offline-observation",
          sourceTabId: state.onlineSourceTabId || null
        }).slice(-1000);
        record("PLATFORM_ONLINE_RECONCILED_ENDED", {
          trigger: trigger || "reconcile",
          reason: "explicit-offline-observation",
          durationSeconds: Math.max(0, (Date.parse(now) - Date.parse(state.onlineStartedAt)) / 1000)
        }, "info", "background");
        state.onlineStartedAt = null;
        state.onlineSourceTabId = null;
        state.onlineLastObservedAt = now;
      }

      if (selectedCall) {
        state.callLastObservedAt = now;
        state.callMissingSinceAt = null;
        state.callSourceTabId = selectedCall.tabId;
        if (!state.callId || state.callId !== selectedCall.callId) shouldStartCall = true;
      } else if (state.callId && (tabs.length === 0 || readable.length > 0)) {
        if (!state.callMissingSinceAt) {
          state.callMissingSinceAt = now;
        } else if (Date.now() - Date.parse(state.callMissingSinceAt) > 15000) {
          shouldCloseCall = true;
        }
      }
    }, "reconcile-platform-telemetry");

    if (shouldStartCall && selectedCall) {
      startCall({
        timestamp: observedAt,
        callId: selectedCall.callId,
        payload: {
          route: selectedCall.route || "/call/<ID>",
          evidence: {
            endCallButtonVisible: !!selectedCall.endCallVisible,
            platformTimerSeconds: selectedCall.platformTimerSeconds,
            mediaElementCount: Number(selectedCall.mediaElementCount || 0)
          },
          modality: selectedCall.modality || null,
          reconciliation: true,
          tabId: selectedCall.tabId
        }
      });
    } else if (shouldCloseCall) {
      closeCall("reconcile-no-call-route", NaN, null);
    }

    var signature = JSON.stringify({
      tabs: tabs.length,
      authenticated: authenticated.length,
      online: onlineTabs.length,
      calls: callTabs.map(function (probe) { return { tabId: probe.tabId, callId: probe.callId }; }),
      probeErrors: probes.filter(function (probe) { return !!probe.probeError; }).map(function (probe) { return { tabId: probe.tabId, error: probe.probeError }; })
    });
    var prior = await chrome.storage.local.get(["effectifPlatformTelemetryProbe"]);
    if (!prior.effectifPlatformTelemetryProbe || prior.effectifPlatformTelemetryProbe.signature !== signature || trigger === "popup-open") {
      await chrome.storage.local.set({ effectifPlatformTelemetryProbe: { observedAt: observedAt, trigger: trigger || "reconcile", signature: signature } });
      record("PLATFORM_TELEMETRY_RECONCILED", {
        trigger: trigger || "reconcile",
        tabCount: tabs.length, authenticatedCount: authenticated.length,
        onlineCount: onlineTabs.length, callCount: callTabs.length,
        probeErrors: probes.filter(function (probe) { return !!probe.probeError; }).length
      }, "info", "background");
    }
  }

  function handleSession(event) {
    reconcilePlatformTelemetry("event:" + String(event.action || "session")).catch(function (error) {
      record("PLATFORM_SESSION_RECONCILE_ERROR", { trigger: event.action, error: String(error) }, "warn", "background");
    });
  }
  function handleAvailability(event) {
    reconcilePlatformTelemetry("event:availability:" + String(event.payload && event.payload.state || "unknown")).catch(function (error) {
      record("PLATFORM_ONLINE_RECONCILE_ERROR", { trigger: event.payload && event.payload.state || null, error: String(error) }, "warn", "background");
    });
  }
  function markIncoming(event) {
    mutateState(async function (state) {
      if (state.callId) return;
      var payload = event.payload || {};
      var attemptId = String(payload.attemptId || "");
      var pendingAge = state.pendingCall && Date.parse(event.timestamp) - Date.parse(state.pendingCall.detectedAt);
      var sameAttempt = state.pendingCall && attemptId && state.pendingCall.attemptId === attemptId;
      var supersededAttempt = !sameAttempt && state.pendingCall && attemptId &&
        state.pendingCall.attemptId && state.pendingCall.attemptId !== attemptId;
      if (!sameAttempt && (!state.pendingCall || !Number.isFinite(pendingAge) || pendingAge > 60000 || supersededAttempt)) {
        if (supersededAttempt) record("INCOMING_ATTEMPT_SUPERSEDED", {
          attemptId: state.pendingCall.attemptId,
          nextAttemptId: attemptId,
          previousDetectedAt: state.pendingCall.detectedAt || null,
          previousClickedAt: state.pendingCall.clickedAt || null,
          previousClosedAt: state.pendingCall.closedAt || null,
          reason: "new-incoming-dialog-before-previous-attempt-terminal"
        }, "warn", "background");
        state.pendingCall = {
          id: uid(), attemptId: attemptId || null,
          detectedAt: event.timestamp, lastObservedAt: event.timestamp,
          tabId: event.tabId != null ? Number(event.tabId) : null,
          modality: payload.modality || event.modality || "OPI",
          connectFound: payload.connectFound === true,
          connectDisabled: payload.connectDisabled === true,
          clickedAt: null, closedAt: null
        };
      } else if (sameAttempt) {
        state.pendingCall.lastObservedAt = event.timestamp;
        state.pendingCall.connectFound = payload.connectFound === true;
        state.pendingCall.connectDisabled = payload.connectDisabled === true;
      }
      state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
      state.autoAnswerTelemetry.detections = Number(state.autoAnswerTelemetry.detections || 0) + (sameAttempt ? 0 : 1);
      state.autoAnswerTelemetry.connectFound = Number(state.autoAnswerTelemetry.connectFound || 0) + (payload.connectFound ? 1 : 0);
      state.autoAnswerTelemetry.disabled = Number(state.autoAnswerTelemetry.disabled || 0) + (payload.connectDisabled ? 1 : 0);
      state.autoAnswerTelemetry.lastDetectedAt = event.timestamp;
      if (!state.pendingCall || (attemptId && state.pendingCall.attemptId !== attemptId)) return;
      record("INCOMING_ATTEMPT_REGISTERED", {
        attemptId: state.pendingCall.attemptId || null, pendingId: state.pendingCall.id,
        tabId: state.pendingCall.tabId, modality: state.pendingCall.modality,
        connectFound: state.pendingCall.connectFound,
        connectDisabled: state.pendingCall.connectDisabled
      }, "info", "background");
      chrome.alarms.create("effectif-pending-call", { when: Date.now() + 15000 });
    });
  }
  function markIncomingDialogClosed(event) {
    mutateState(async function (state) {
      if (!state.pendingCall || state.callId) return;
      var payload = event && event.payload || {};
      var attemptId = String(payload.attemptId || "");
      if (attemptId && state.pendingCall.attemptId && attemptId !== state.pendingCall.attemptId) return;
      state.pendingCall.closedAt = event.timestamp || iso();
      record("INCOMING_DIALOG_CLOSED_OBSERVED", {
        attemptId: state.pendingCall.attemptId || attemptId || null,
        pendingId: state.pendingCall.id || null,
        detectedAt: state.pendingCall.detectedAt || null,
        closedAt: state.pendingCall.closedAt,
        clickedAt: state.pendingCall.clickedAt || null,
        reason: payload.reason || "dialog-removed"
      }, "info", "background");
      chrome.alarms.create("effectif-pending-call", { when: Date.now() + 2500 });
    }, "incoming-dialog-closed").then(function () {
      return applyPendingHotloadAfterCall("incoming-dialog-closed");
    }).catch(function (error) {
      record("HOTLOAD_PENDING_CALL_RELEASE_ERROR", { error: String(error) }, "warn", "runtime");
    });
  }
  async function applyPendingHotloadAfterCall(trigger) {
    var snapshot = await readHotloadSafetySnapshot(trigger || "call-ended");
    if (!snapshot || hotloadSnapshotBlocked(snapshot)) return false;
    var state = snapshot.state;
    if (!state.hotLoadUpdate || !state.hotLoadUpdate.availableVersion) {
      await hotloadExistingCloudTabs(trigger || "safe-boundary");
      await hotloadExistingWebTabs(trigger || "safe-boundary");
      return false;
    }
    var deferredCallId = state.hotLoadUpdate.deferredForCallId || null;
    state.hotLoadUpdate = Object.assign({}, state.hotLoadUpdate, {
      phase: "ready-safe", deferredForCallId: null
    });
    await chrome.storage.local.set({ effectifState: cloneStateForStorage(state) });
    record("HOTLOAD_UPDATE_RELEASED_AT_SAFE_BOUNDARY", {
      trigger: trigger || "call-ended", availableVersion: state.hotLoadUpdate.availableVersion,
      lastDeferredCallId: deferredCallId
    }, "info", "runtime");
    return scheduleSafeRuntimeReload(trigger || "call-ended");
  }
  function startCall(event) {
    var callId = event.callId || event.payload && event.payload.callId;
    mutateState(async function (state) {
      if (!callId || state.callId === callId ||
          (state.completedCalls || []).some(function (call) { return call.callId === callId; })) return;
      state.callId = callId;
      var pendingDetectedAt=state.pendingCall&&state.pendingCall.detectedAt||null;
      var incomingAttemptId = event.payload && event.payload.attemptId ||
        state.pendingCall && state.pendingCall.attemptId || null;
      var measuredPlatformSeconds = Number(event.payload && event.payload.evidence && event.payload.evidence.platformTimerSeconds);
      var routeTimestampMs = Date.parse(event.timestamp);
      var measuredStartAt = Number.isFinite(measuredPlatformSeconds) && measuredPlatformSeconds >= 0 &&
        measuredPlatformSeconds <= 86400 && Number.isFinite(routeTimestampMs)
        ? new Date(routeTimestampMs - measuredPlatformSeconds * 1000).toISOString()
        : event.timestamp;
      state.callStartedAt = measuredStartAt;
      state.callSourceTabId = event.payload && event.payload.tabId != null ? Number(event.payload.tabId) : (event.tabId != null ? Number(event.tabId) : null);
      state.callLastObservedAt = event.timestamp;
      state.callMissingSinceAt = null;
      state.callModality = event.payload && event.payload.modality ||
        state.pendingCall && state.pendingCall.modality || "OPI";
      // Every new call starts fail-closed, regardless of a pre-call prepared toggle.
      state.microphoneMuted = true;
      state.microphoneMuteRequested = true;
      state.microphoneMuteStatus = "pending";
      state.microphoneOutputMuted = true;
      state.microphoneOutputStatus = "pending";
      state.groqCapture = Object.assign({}, state.groqCapture || {}, { microphoneMuted: true });
      state.hotLoadLease = {
        schema: HOTLOAD_SCHEMA, phase: "active-call", leaseId: uid(), callId: callId,
        callStartedAt: measuredStartAt, callSourceTabId: state.callSourceTabId,
        modality: state.callModality, transcriptionSessionId: signalActiveSessionId || null,
        captureExpected: !!(state.groqCapture && state.groqCapture.status === "connected"),
        captureStatus: state.groqCapture && state.groqCapture.status || "idle",
        runtimeVersion: chrome.runtime.getManifest().version, acquiredAt: event.timestamp,
        lastHeartbeatAt: event.timestamp, closedAt: null
      };
      state.pendingCall = null;
      state.pendingCallEnd = null;
      chrome.alarms.clear("effectif-pending-call");
      state.totalCalls = Number(state.totalCalls || 0) + 1;
      var day = localDay(measuredStartAt);
      state.dailyCalls = Object.assign({}, state.dailyCalls || {});
      state.dailyCalls[day] = Number(state.dailyCalls[day] || 0) + 1;
      record("CALL_TIMER_STARTED", {
        callId: callId, attemptId: incomingAttemptId, modality: state.callModality,
        trigger: event.payload && event.payload.reconciliation ? "reconciliation" : "call-route-entered",
        route: event.payload && event.payload.route || "/call/<ID>",
        startMeasurement: Number.isFinite(measuredPlatformSeconds) ? "platform-timer-backdated" : "route-detection",
        startOffsetSeconds: Number.isFinite(measuredPlatformSeconds) ? measuredPlatformSeconds : null,
        evidence: event.payload && event.payload.evidence || null
      }, "info", "background");
      if (incomingAttemptId) record("INCOMING_ATTEMPT_ANSWERED", {
        attemptId: incomingAttemptId, callId: callId, detectedAt: pendingDetectedAt,
        answeredAt: event.timestamp, modality: state.callModality,
        routeConfirmation: event.action === "ANSWER_FLOW_ROUTE_CONFIRMED" ? "auto-answer-flow-confirmed" : "call-route-entered"
      }, "info", "background");
    }).then(async function (state) {
      if (!state || state.callId !== callId) return;
      var micResult=await setExtensionMicrophoneMuted(true, "call-start-safe");
      if (!micResult || micResult.verified !== true || micResult.muted !== true) {
        record("CALL_START_MICROPHONE_MUTE_NOT_VERIFIED",{callId:callId,tabId:state.callSourceTabId,error:micResult&&micResult.error||"verification-failed"},"error","microphone");
      } else {
        record("CALL_START_MICROPHONE_MUTED",{callId:callId,tabId:state.callSourceTabId,policy:"operator-must-unmute-explicitly"},"info","microphone");
      }
      if (cachedConfig.liveCaptionOverlayEnabled !== false && state.callSourceTabId != null) {
        var nativeCaptionStarted = false;
        try { nativeCaptionStarted = SignalCaptionBridge.start(state.callSourceTabId, callId); } catch (_) {}
        record("SIGNAL_CAPTION_NATIVE_START_REQUESTED", {
          callId: callId, tabId: state.callSourceTabId, requested: !!nativeCaptionStarted
        }, nativeCaptionStarted ? "info" : "warn", "caption");
      }
      setCaptionPreviewForActiveCall(!SignalCaptionBridge.isFresh(4500), "call-start").catch(function () {});
      return captureCallEarningsBaseline(callId, state.callStartedAt).catch(function (error) {
        record("CALL_EARNINGS_BASELINE_CAPTURE_ERROR", {
          callId: callId, startedAt: state.callStartedAt, error: String(error)
        }, "warn", "background");
      }).then(function () {
      checkpointCallObservability("call-answered", callId, state);
      requestCallOverlayRefresh(state.callSourceTabId, callId, "call-answered");
      record("CALL_ANSWERED_OVERLAY_REFRESH_REQUESTED", {
        callId: callId,
        tabId: state.callSourceTabId,
        dailyCallsToday: Number(state.dailyCalls && state.dailyCalls[localDay()] || 0)
      }, "info", "background");
      record("TRANSCRIPTION_MODULE_READY", { callId: callId, engine: "groq-whisper" }, "info", "background");

      refreshExchangeRate("call-start").catch(function(error){
        record("CALL_START_EXCHANGE_RATE_ERROR",{callId:callId,error:String(error)},"warn","background");
      });
      return syncOfficialPlatformData().then(function(result){
          var summary=result&&result.snapshot&&result.snapshot.summary||{};
          record("CALL_START_EARNINGS_SYNC_COMPLETED",{
            callId:callId,method:result&&result.method||null,earned:summary.earned||null
          },"info","background");
        }).catch(function(error){
          record("CALL_START_EARNINGS_SYNC_ERROR",{callId:callId,error:String(error)},"warn","background");
        }).then(function(){
          return captureCallEarningsBaseline(callId, state.callStartedAt).catch(function(error){
            record("CALL_EARNINGS_BASELINE_RECONCILE_ERROR",{callId:callId,error:String(error)},"warn","background");
          }).then(function(){
            return syncOfficialEarningsRange("currentMonth").then(function(result){
              record("CALL_START_MONTH_SYNC_COMPLETED",{
                callId:callId,method:result&&result.method||null,period:"currentMonth"
              },"info","background");
            }).catch(function(error){
              record("CALL_START_MONTH_SYNC_ERROR",{callId:callId,error:String(error)},"warn","background");
            });
          });
        });
      });
    });
  }
  function alertOnConnect(event) {
    mutateState(async function (state) {
      var payload = event.payload || {};
      var attemptId = String(payload.attemptId || "");
      state.lastConnectAt = event.timestamp;
      state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
      state.autoAnswerTelemetry.clicks = Number(state.autoAnswerTelemetry.clicks || 0) + 1;
      state.autoAnswerTelemetry.lastClickedAt = event.timestamp;
      if (state.pendingCall) {
        if (!attemptId || !state.pendingCall.attemptId || state.pendingCall.attemptId === attemptId) {
          state.pendingCall.clickedAt = event.timestamp;
          state.pendingCall.attemptId = state.pendingCall.attemptId || attemptId || null;
        }
      } else if (!state.callId) {
        state.pendingCall = {
          id: uid(), attemptId: attemptId || null,
          detectedAt: event.timestamp, clickedAt: event.timestamp,
          modality: payload.modality || "OPI",
          tabId: event.tabId != null ? Number(event.tabId) : null
        };
      }
      chrome.alarms.create("effectif-pending-call", { when: Date.now() + 15000 });
      record("CONNECT_ACCEPTED_PENDING", {
        attemptId: attemptId || null,
        modality: payload.modality || "OPI",
        flowId: payload.flowId || null,
        reason: "await-call-route"
      }, "info", "background");
    });
  }
  function rememberCallEnd(event) {
    mutateState(async function (state) {
      if (!state.callId) return;
      var payload = event.payload || {};
      if (payload.callId && payload.callId !== state.callId) return;
      var platformSeconds = Number(payload.platformSeconds);
      state.pendingCallEnd = {
        callId: state.callId,
        clickedAt: event.timestamp,
        platformSeconds: Number.isFinite(platformSeconds) && platformSeconds >= 0 ? platformSeconds : null,
        signal: "end-button"
      };
      record("CALL_END_SIGNAL_PREPARED", {
        callId: state.callId, platformSeconds: state.pendingCallEnd.platformSeconds,
        trigger: "end-button", confirmation: "await-rating-route"
      }, "info", "background");
    });
  }
  function reconcileOfficialEarningsAfterCall(callId) {
    return syncOfficialPlatformData().catch(function(error){
      record("CALL_END_EARNINGS_SYNC_ERROR",{callId:callId,period:"today",error:String(error)},"warn","background");
    }).then(function(){
      return syncOfficialEarningsRange("currentMonth").catch(function(error){
        record("CALL_END_EARNINGS_SYNC_ERROR",{callId:callId,period:"currentMonth",error:String(error)},"warn","background");
      });
    }).then(function(){
      return chrome.storage.local.remove(["effectifCallEarnings"]).catch(function(error){
        record("CALL_EARNINGS_BASELINE_CLEAR_ERROR",{callId:callId,error:String(error)},"warn","background");
      });
    });
  }
  function closeCall(source, platformSeconds, sendResponse) {
    var closedCallId = null;
    mutateState(async function (state, config) {
      if (!state.callStartedAt || !state.callId) {
        if (sendResponse) sendResponse({ ok: false, error: "No hay llamada activa" });
        return;
      }
      var endedAt = iso();
      var observedSeconds = Math.max(0, (Date.parse(endedAt) - Date.parse(state.callStartedAt)) / 1000);
      var pendingEnd = state.pendingCallEnd && state.pendingCallEnd.callId === state.callId ? state.pendingCallEnd : null;
      var pendingSeconds = pendingEnd ? Number(pendingEnd.platformSeconds) : NaN;
      if (!Number.isFinite(platformSeconds) && Number.isFinite(pendingSeconds) && pendingSeconds >= 0) platformSeconds = pendingSeconds;
      var hasPlatformSeconds = Number.isFinite(platformSeconds) && platformSeconds >= 0;
      var billableSeconds = hasPlatformSeconds ? platformSeconds : observedSeconds;
      var modality = state.callModality || "OPI";
      var rate = modality === "VRI" ? config.vriRatePerMinute : config.opiRatePerMinute;
      var successfulCompletion = source === "rating-route";
      var call = {
        callId: state.callId, startedAt: state.callStartedAt, endedAt: endedAt,
        modality: modality, status: successfulCompletion ? "completed" : "unfinished",
        sourceTabId: state.callSourceTabId == null ? null : Number(state.callSourceTabId),
        transcriptionSessionId: state.hotLoadLease && state.hotLoadLease.transcriptionSessionId || state.transcriptionTabId || null,
        runtimeVersion: chrome.runtime.getManifest().version,
        observedSeconds: Math.round(observedSeconds * 1000) / 1000,
        platformSeconds: hasPlatformSeconds ? platformSeconds : null,
        billableSecondsAssumed: Math.round(billableSeconds * 1000) / 1000,
        ratePerMinute: rate, estimatedRevenue: Math.round((billableSeconds / 60) * rate * 10000) / 10000,
        countedInEarnings: successfulCompletion, currency: config.currency, billingRule: config.billingRule, endSource: source
      };
      closedCallId = state.callId;
      if (successfulCompletion) {
        state.completedCalls = (state.completedCalls || []).concat(call).slice(-1000);
      } else {
        var unfinishedDay = localDay(call.startedAt || call.endedAt);
        state.unfinishedCalls = (state.unfinishedCalls || []).concat(call).slice(-1000);
        state.dailyUnfinishedCalls = Object.assign({}, state.dailyUnfinishedCalls || {});
        state.dailyUnfinishedCalls[unfinishedDay] = Number(state.dailyUnfinishedCalls[unfinishedDay] || 0) + 1;
      }
      state.hotLoadLease = Object.assign({}, state.hotLoadLease || {}, {
        schema: HOTLOAD_SCHEMA, phase: "closed", closedAt: endedAt, lastHeartbeatAt: endedAt
      });
      if (state.transcriptionActive) {
        stopGroqCapture("call-ended").catch(function () {});
        state.transcriptionActive = false;
        state.transcriptionTabId = null;
        state.transcriptionStatus = { phase: "stopped", connected: false, engine: "groq" };
      }
      var availabilityStored=await chrome.storage.local.get(["signalPlatformAvailability"]);
      var platformAvailability=String(availabilityStored.signalPlatformAvailability&&availabilityStored.signalPlatformAvailability.state||"unknown");
      var restoreMuted=availabilityMicrophoneMuted(platformAvailability);
      if(restoreMuted===null)restoreMuted=true;
      var endMuteResult=state.callSourceTabId!=null
        ? await setMainClientMicrophoneMuted(state.callSourceTabId,restoreMuted,"call-ended-"+platformAvailability,restoreMuted===false)
        : {verified:false,error:"missing-call-source-tab"};
      var finalMuted=endMuteResult.verified===true?restoreMuted:true;
      state.microphoneMuted=finalMuted; state.microphoneMuteRequested=restoreMuted;
      state.microphoneMuteStatus=endMuteResult.verified===true?"applied":"error";
      state.microphoneOutputMuted=finalMuted;
      state.microphoneOutputStatus=endMuteResult.verified===true?"applied":"error";
      state.microphoneOutputTrackCount=Number(endMuteResult.trackCount||0);
      state.microphoneOutputSenderCount=Number(endMuteResult.senderCount||0);
      state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:true});
      record("CALL_ENDED_MICROPHONE_POLICY_APPLIED",{callId:closedCallId,availability:platformAvailability,requestedMuted:restoreMuted,muted:finalMuted,verified:endMuteResult.verified===true},endMuteResult.verified===true?"info":"error","microphone");
      if(endMuteResult.verified!==true)record("CALL_ENDED_MICROPHONE_POLICY_NOT_VERIFIED",{callId:closedCallId,availability:platformAvailability,error:endMuteResult.error||"verification-failed"},"error","microphone");
      state.callStartedAt = null; state.callId = null; state.callModality = null; state.callSourceTabId = null; state.pendingCallEnd = null;
      record("CALL_TIMER_STOPPED", Object.assign({}, call, {
        confirmation: source === "rating-route" ? "rating-route" : "fallback-route",
        observedVsPlatformDeltaSeconds: hasPlatformSeconds ? Math.round((observedSeconds - billableSeconds) * 1000) / 1000 : null
      }), "info", source);
      if (sendResponse) sendResponse({ ok: true, call: call });
    }).then(function (finalState) {
      if (!closedCallId) return finalState;
      try { SignalCaptionBridge.stop(); } catch (_) {}
      // Publish the close checkpoint before slow/unavailable earnings requests.
      return checkpointCallObservability("call-ended", closedCallId, finalState).then(function () {
        return setCaptionPreviewForActiveCall(false, "call-ended").catch(function () { return null; });
      }).then(function () {
        return reconcileOfficialEarningsAfterCall(closedCallId).catch(function(error) {
          record("CALL_END_EARNINGS_RECONCILIATION_ERROR", { callId: closedCallId, error: String(error) }, "warn", "background");
        });
      });
    }).then(function () { applyPendingHotloadAfterCall("call-ended").catch(function () {}); });
  }
  function savePlatformSnapshot(message, sender, sendResponse) {
    var snapshot = message.snapshot || {};
    if (!sender.tab || !/^https:\/\/app\.cloudinterpreter\.com\//.test(sender.tab.url || "")) {
      sendResponse({ ok: false, error: "Origen no autorizado" });
      return;
    }
    var key = String(snapshot.key || "other").slice(0, 80);
    enqueueEarningsSync("platform-snapshot:" + key, function () {
      return chrome.storage.local.get(["effectifPlatformMirror"]).then(function (stored) {
        var mirror = Object.assign({}, stored.effectifPlatformMirror || {});
        mirror[key] = Object.assign({}, snapshot, {          tabId: sender.tab.id,
          capturedAt: snapshot.capturedAt || iso()
        });
        KhoraTelemetryDB.putSnapshot(Object.assign({}, snapshot, { tabId: sender.tab ? sender.tab.id : null }))
          .catch(function (error) { record("TELEMETRY_SNAPSHOT_DB_ERROR", { message: String(error) }, "error", "background"); });
        return chrome.storage.local.set({ effectifPlatformMirror: mirror }).then(function () {
          record("PLATFORM_MIRROR_UPDATED", {
            key: key,
            route: snapshot.route || "",
            summaryFields: Object.keys(snapshot.summary || {}).length,
            tableCount: Array.isArray(snapshot.tables) ? snapshot.tables.length : 0,
            visibleLines: Array.isArray(snapshot.lines) ? snapshot.lines.length : 0
          }, "info", "content");
          sendResponse({ ok: true });
        });
      });
    }).catch(function (error) {
      record("PLATFORM_MIRROR_UPDATE_ERROR", { key: key, error: String(error) }, "warn", "background");
      sendResponse({ ok: false, error: String(error) });
    });
  }
  function isAuthorizedProfileUrl(raw) {
    try {
      var url = new URL(String(raw || ""));
      return url.origin === AUTHORIZED_ORIGIN &&
        (url.pathname === AUTHORIZED_PROFILE_PATH || url.pathname === AUTHORIZED_PROFILE_PATH + "/");
    } catch (_) { return false; }
  }
  function iconImageData(color, size) {
    var key = color + ":" + size;
    if (actionIconCache.has(key)) return actionIconCache.get(key);
    var canvas = new OffscreenCanvas(size, size);
    var ctx = canvas.getContext("2d");
    var center = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath(); ctx.arc(center, center, size * 0.47, 0, Math.PI * 2); ctx.fillStyle = "#111827"; ctx.fill();
    ctx.beginPath(); ctx.arc(center, center, size * 0.36, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    if (color === "#22c55e") {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(1.5, size * 0.11);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(size * 0.27, size * 0.51);
      ctx.lineTo(size * 0.44, size * 0.68);
      ctx.lineTo(size * 0.75, size * 0.34);
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(center, center, size * 0.14, 0, Math.PI * 2); ctx.fillStyle = "#ffffff"; ctx.fill();
    }
    var data = ctx.getImageData(0, 0, size, size);
    actionIconCache.set(key, data);
    return data;
  }
  async function setActionIndicator(tabId, status) {
    if (!Number.isFinite(Number(tabId))) return;
    var colors = { active: "#22c55e", waiting: "#f59e0b", offline: "#6b7280", disabled: "#ef4444", blue: "#3b82f6" };
    var titles = {
      active: "Signal Interpreter · AUTO-ANSWER ACTIVO · Profile autorizado · You are Online",
      waiting: "Signal Interpreter · ESPERA · Profile autorizado, disponibilidad no confirmada",
      offline: "Signal Interpreter · BLOQUEADO · You are Offline",
      disabled: "Signal Interpreter · AUTO-ANSWER DESACTIVADO",
      blue: "Signal Interpreter · Cloud Interpreter activo · pestaña externa"
    };
    var statusKey = colors[status] ? status : "disabled";
    try {
      await chrome.action.setIcon({ tabId: Number(tabId), imageData: {
        16: iconImageData(colors[statusKey], 16),
        32: iconImageData(colors[statusKey], 32),
        48: iconImageData(colors[statusKey], 48)
      }});
      await chrome.action.setBadgeText({ tabId: Number(tabId), text: statusKey === "active" ? "ON" : "" });
      if (statusKey === "active") await chrome.action.setBadgeBackgroundColor({ tabId: Number(tabId), color: "#16a34a" });
      await chrome.action.setTitle({ tabId: Number(tabId), title: titles[statusKey] });
    } catch (error) {
      record("ACTION_INDICATOR_ERROR", { tabId: Number(tabId), status: statusKey, error: String(error) }, "warn", "action");
    }
  }
  function aggregateCloudActionStatus(statuses) {
    var values=Array.isArray(statuses)?statuses:[];
    if(values.indexOf("active")!==-1)return "active";
    if(values.indexOf("disabled")!==-1)return "disabled";
    if(values.indexOf("offline")!==-1)return "offline";
    return "waiting";
  }
  function resolveCloudActionStatus(tabId,targetUrl,enabled) {
    if(!isAuthorizedCloudUrl(targetUrl))return null;
    if(!isAuthorizedProfileUrl(targetUrl))return "waiting";
    var readiness=tabReadiness.get(Number(tabId));
    var availability=tabAvailability.get(Number(tabId))||"unknown";
    var fresh=readiness&&Number.isFinite(Number(readiness.at))&&Date.now()-Number(readiness.at)<=READINESS_MAX_AGE_MS;
    var exactReady=!!(readiness&&readiness.ready===true&&readiness.authorizedProfile===true&&
      readiness.exactUrl===AUTHORIZED_ORIGIN+AUTHORIZED_PROFILE_PATH&&
      readiness.runtimeVersion===chrome.runtime.getManifest().version&&fresh);
    if(!enabled)return "disabled";
    if(exactReady&&availability==="online")return "active";
    if(availability==="offline")return "offline";
    return "waiting";
  }
  async function getGlobalCloudActionStatus() {
    try {
      var tabs=await chrome.tabs.query({});
      var cloudTabs=(tabs||[]).filter(function(tab){return tab&&isAuthorizedCloudUrl(tab.url);});
      if(!cloudTabs.length)return "waiting";
      var stored=await chrome.storage.local.get(["effectifConfig"]);
      var enabled=Object.assign({},DEFAULT_CONFIG,stored.effectifConfig||{}).autoAnswerEnabled===true&&SignalPresenceGuard.snapshot().armed;
      return aggregateCloudActionStatus(cloudTabs.map(function(tab){return resolveCloudActionStatus(tab.id,tab.url,enabled);}));
    } catch(error) {
      record("ACTION_INDICATOR_GLOBAL_STATUS_ERROR",{error:String(error)},"warn","action");
      return "waiting";
    }
  }
  async function refreshActionIndicator(tabId, url) {
    if(!Number.isFinite(Number(tabId)))return;
    var tab;
    try{tab=await chrome.tabs.get(Number(tabId));}catch(_){return;}
    var targetUrl=url||tab.url||"",status;
    if(isAuthorizedCloudUrl(targetUrl)){
      var stored=await chrome.storage.local.get(["effectifConfig"]);
      var enabled=Object.assign({},DEFAULT_CONFIG,stored.effectifConfig||{}).autoAnswerEnabled===true&&SignalPresenceGuard.snapshot().armed;
      status=resolveCloudActionStatus(Number(tabId),targetUrl,enabled)||"waiting";
    }else{
      var globalStatus=await getGlobalCloudActionStatus();
      status=globalStatus==="active"?"blue":globalStatus;
    }
    await setActionIndicator(Number(tabId),status);
  }
  function isAuthorizedCloudUrl(raw){try{return new URL(String(raw||"")).origin===AUTHORIZED_ORIGIN}catch(_){return false;}}
  function readVisibleOfficialSummaryFromPage() {
    function normalize(value){return String(value||"").replace(/\s+/g," ").trim();}
    function parseMoney(value){
      var match=String(value||"").match(/(?:US\$|\$)\s*([0-9]+(?:[.,][0-9]+)?)/);
      return match?Number(String(match[1]).replace(/,/g,".")):null;
    }
    var text=normalize(document.body&&document.body.innerText);
    if(!text)return null;
    var result={};
    var earned=text.match(/(?:Totally earned|Total earned|Today's earnings|Earned today|Ganado hoy)[\s\S]{0,180}?(?:US\$|\$)\s*([0-9]+(?:[.,][0-9]+)?)/i);
    var length=text.match(/Total call length\s*[:\-]?\s*([0-9]{1,3}:[0-9]{2}(?::[0-9]{2})?)/i);
    var count=text.match(/Total number of calls\s*[:\-]?\s*([0-9]+)/i);
    if(earned){result.earned="$"+earned[1];result.earnedUsd=parseMoney(result.earned);}
    if(length)result.callLength=length[1];
    if(count)result.callCount=count[1];
    if(!result.earned){
      var nodes=Array.from(document.querySelectorAll("body *")).filter(function(el){return el.children.length<=2;});
      for(var i=0;i<nodes.length;i+=1){
        var label=normalize(nodes[i].textContent);
        if(!/^(Totally earned|Total earned|Today's earnings|Earned today|Ganado hoy)$/i.test(label))continue;
        var parent=nodes[i].parentElement;
        var values=parent?String(parent.innerText||"").split(/\n+/).map(normalize).filter(Boolean):[];
        for(var j=0;j<values.length;j+=1){
          var value=values[j].match(/(?:US\$|\$)\s*([0-9]+(?:[.,][0-9]+)?)/);
          if(value){result.earned="$"+value[1];result.earnedUsd=parseMoney(result.earned);break;}
        }
        if(result.earned)break;
      }
    }
    return result.earned?result:null;
  }
  async function readOfficialStatsInPage(tabId) {
    var results=await runExtensionScript({
      target:{tabId:tabId},
      world:"MAIN",
      func:readVisibleOfficialSummaryFromPage
    });
    var result=results&&results[0]&&results[0].result;
    if(!result)throw new Error("Statistics aún no mostró el resumen oficial.");
    return {ok:true,method:"page-dom",summary:result};
  }
  async function readOfficialStatsViaTrpc(tabId, startIso, endIso) {
    var results=await runExtensionScript({
      target:{tabId:tabId},
      world:"MAIN",
      func:async function(profileId,statsUrl,startIso,endIso) {
        function serializeDateInput(start,end,payload) {
          return {json:Object.assign({},payload,{dateSince:start.toISOString(),dateTill:end.toISOString()}),meta:{values:{dateSince:["Date"],dateTill:["Date"]}}};
        }
        function unwrap(body) {
          var data=body&&body.result&&body.result.data;
          return data&&data.json!=null?data.json:(data&&data.data!=null?data.data:null);
        }
        function normalizeSummary(data) {
          var summary=data&&data.summary||{};
          var earned=Number(summary.totalInterpreterPay);
          var callCount=Number(summary.totalNumberOfCalls);
          var callLength=summary.totalCallLengthInterpreter||null;
          return {earnedUsd:Number.isFinite(earned)?earned:null,earned:Number.isFinite(earned)?"$"+earned.toFixed(2):null,callCount:Number.isFinite(callCount)?String(callCount):null,callLength:callLength?String(callLength):null,source:"fetchInterpreterLogs"};
        }
        async function sleep(ms){return new Promise(function(resolve){setTimeout(resolve,ms);});}
        async function readOnce(url,payload){
          var res=await fetch(url,{method:"POST",credentials:"include",cache:"no-store",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload)});
          var text=await res.text(),body=null;
          try{body=JSON.parse(text);}catch(_){}
          if(!res.ok){
            var detail=String(text||"").replace(/\s+/g," ").slice(0,240);
            throw new Error("fetchInterpreterLogs HTTP "+res.status+(detail?" · "+detail:""));
          }
          var data=unwrap(body),summary=normalizeSummary(data);
          if(!summary.earned)throw new Error("La respuesta autenticada no contiene totalInterpreterPay.");
          return summary;
        }
        var start=new Date(startIso),end=new Date(endIso);
        if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<start)throw new Error("Rango de ingresos inválido.");
        var payload={isScheduled:false,interpreterUserProfileId:String(profileId),outputTimeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,filter:{fields:[],tags:[]},pagination:{pageSize:100,pageNumber:1}};
        var input=serializeDateInput(start,end,payload),lastError=null,url=statsUrl.replace(/\/profile\/[^/]+\/logs.*$/,"")+"/api/trpc/logFetcher.fetchInterpreterLogs";
        for(var attempt=1;attempt<=3;attempt+=1){
          try{return await readOnce(url,input);}catch(error){lastError=error;if(attempt<3)await sleep(350*attempt);}
        }
        throw lastError||new Error("Cloud Interpreter no devolvió el resumen tRPC.");
      },
      args:[(String(OFFICIAL_STATS_URL).match(/\/profile\/([^/]+)\/logs/)||[])[1]||"",OFFICIAL_STATS_URL,startIso,endIso]
    });
    var result=results&&results[0]&&results[0].result;
    if(!result||result.error)throw new Error(result&&result.error||"Cloud Interpreter no devolvió el resumen tRPC.");
    return {ok:true,method:"page-trpc",summary:result};
  }
  function earningsWindow(period) {
    var now = new Date();
    var year = now.getFullYear(), month = now.getMonth(), day = now.getDate();
    if (period === "previousMonth") {
      return {
        period: period,
        start: new Date(year, month - 1, 1, 0, 0, 0, 0),
        end: new Date(year, month, 0, 23, 59, 59, 999)
      };
    }
    if (period === "currentMonth") {
      return {
        period: period,
        start: new Date(year, month, 1, 0, 0, 0, 0),
        end: now
      };
    }
    return {
      period: "today",
      start: new Date(year, month, day, 0, 0, 0, 0),
      end: now
    };
  }
  function rangeForIso(period) {
    var range = earningsWindow(period);
    return {
      period: range.period,
      startIso: range.start.toISOString(),
      endIso: range.end.toISOString()
    };
  }
  function dailyRange(date) {
    var day = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
    return { start: day, end: new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999) };
  }
  function monthlyRange(year, month) {
    return {
      start: new Date(year, month, 1, 0, 0, 0, 0),
      end: new Date(year, month + 1, 0, 23, 59, 59, 999)
    };
  }
  function callLengthToMinutes(value) {
    if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
    var text = String(value || "").trim();
    var parts = text.split(":").map(function (part) { return Number(part); });
    if (parts.some(function (part) { return !Number.isFinite(part); })) return 0;
    if (parts.length === 3) return Math.max(0, parts[0] * 60 + parts[1] + parts[2] / 60);
    if (parts.length === 2) return Math.max(0, parts[0] + parts[1] / 60);
    var numeric = Number(text.replace(",", "."));
    return Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
  }
  function buildOfficialChartItem(key, label, range, summary) {
    return {
      key: key,
      label: label,
      startIso: range.start.toISOString(),
      endIso: range.end.toISOString(),
      earnedUsd: Number(summary.earnedUsd) >= 0 ? Number(summary.earnedUsd) : 0,
      callCount: Number(summary.callCount) >= 0 ? Number(summary.callCount) : 0,
      minutes: callLengthToMinutes(summary.callLength),
      callLength: summary.callLength || null
    };
  }
  async function syncEarningsChart(period) {
    period = period === "year" ? "year" : "currentMonth";
    return enqueueEarningsSync("chart:" + period, async function () {
      var now = new Date();
      var jobs = [];
      if (period === "currentMonth") {
        for (var day = 1; day <= now.getDate(); day += 1) {
          var date = new Date(now.getFullYear(), now.getMonth(), day, 12, 0, 0, 0);
          var range = dailyRange(date);
          if (day === now.getDate()) range.end = now;
          jobs.push({ key: localDay(date), label: String(day), range: range });
        }
      } else {
        for (var month = 0; month < 12; month += 1) {
          var monthly = monthlyRange(now.getFullYear(), month);
          if (month > now.getMonth()) {
            jobs.push({ key: String(now.getFullYear()) + "-" + String(month + 1).padStart(2, "0"), label: ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"][month], range: null });
          } else {
            if (month === now.getMonth()) monthly.end = now;
            jobs.push({ key: String(now.getFullYear()) + "-" + String(month + 1).padStart(2, "0"), label: ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"][month], range: monthly });
          }
        }
      }
      var items = [];
      for (var offset = 0; offset < jobs.length; offset += 4) {
        var batch = jobs.slice(offset, offset + 4);
        var loaded = await Promise.all(batch.map(async function (job) {
          if (!job.range) return { key: job.key, label: job.label, earnedUsd: 0, callCount: 0, minutes: 0, future: true };
          var trpc = await readOfficialStatsViaTrpc((String(OFFICIAL_STATS_URL).match(/\/profile\/([^/]+)\/logs/) || [])[1] || "", job.range.start.toISOString(), job.range.end.toISOString());
          return buildOfficialChartItem(job.key, job.label, job.range, trpc.summary || {});
        }));
        items = items.concat(loaded);
      }
      var stored = await chrome.storage.local.get(["effectifPlatformMirror"]);
      var mirror = Object.assign({}, stored.effectifPlatformMirror || {});
      var charts = Object.assign({}, mirror.earningsCharts || {});
      charts[period] = {
        schema: "signal-interpreter-earnings-chart/v1",
        period: period,
        year: now.getFullYear(),
        capturedAt: iso(),
        complete: true,
        source: "fetchInterpreterLogs",
        items: items
      };
      mirror.earningsCharts = charts;
      await chrome.storage.local.set({ effectifPlatformMirror: mirror });
      record("PLATFORM_EARNINGS_CHART_COMPLETED", { period: period, itemCount: items.length, source: "fetchInterpreterLogs" }, "info", "background");
      return { ok: true, period: period, chart: charts[period] };
    });
  }
  function mirrorEarningBaseline(mirror, period) {
    var item = period === "today"
      ? (mirror && mirror.earnings && mirror.earnings.today) || (mirror && mirror.statistics)
      : mirror && mirror.earnings && mirror.earnings[period];
    var summary = item && item.summary || {};
    if (summary.earnedUsd == null || summary.earnedUsd === "") return null;
    var earnedUsd = Number(summary.earnedUsd);
    if (!Number.isFinite(earnedUsd) || earnedUsd < 0) return null;
    return {
      earnedUsd: earnedUsd,
      earned: summary.earned || null,
      callCount: Number(summary.callCount) >= 0 ? Number(summary.callCount) : 0,
      minutes: callLengthToMinutes(summary.callLength),
      callLength: summary.callLength || null,
      capturedAt: item.capturedAt || null,
      source: item.source || "platform-page-context"
    };
  }
  async function captureCallEarningsBaseline(callId, startedAt) {
    var stored = await chrome.storage.local.get(["effectifState", "effectifPlatformMirror", "effectifCallEarnings", "effectifConfig"]);
    var state = Object.assign(baseState(), stored.effectifState || {});
    if (!callId || state.callId !== callId || !state.callStartedAt) return false;
    var existing = stored.effectifCallEarnings || {};
    var expectedStartMs = Date.parse(startedAt || state.callStartedAt);
    function isSafeExistingBaseline(value) {
      if (!value || value.earnedUsd == null || value.earnedUsd === "" ||
          !Number.isFinite(Number(value.earnedUsd)) || Number(value.earnedUsd) < 0) return false;
      if (value.source === "local-completed-calls" && value.earned == null) return true;
      var observedAt = Date.parse(value.capturedAt);
      return value.earned != null && Number.isFinite(expectedStartMs) &&
        Number.isFinite(observedAt) && observedAt <= expectedStartMs;
    }
    if (existing.callId === callId && existing.baselines &&
        isSafeExistingBaseline(existing.baselines.today) &&
        isSafeExistingBaseline(existing.baselines.currentMonth)) return true;
    var mirror = stored.effectifPlatformMirror || {};
    var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {});
    function localFallback(period) {
      var reference = new Date(startedAt || state.callStartedAt);
      if (!Number.isFinite(reference.getTime())) reference = new Date();
      function inTargetPeriod(call) {
        var date = new Date(call.startedAt || call.endedAt);
        if (!Number.isFinite(date.getTime())) return false;
        if (period === "today") return localDay(date) === localDay(reference);
        return date.getFullYear() === reference.getFullYear() && date.getMonth() === reference.getMonth();
      }
      var completed = (Array.isArray(state.completedCalls) ? state.completedCalls : []).filter(inTargetPeriod);
      var unfinished = (Array.isArray(state.unfinishedCalls) ? state.unfinishedCalls : []).filter(inTargetPeriod);
      function callSeconds(call) {
        var candidates = [call.platformSeconds, call.billableSecondsAssumed, call.observedSeconds];
        for (var i = 0; i < candidates.length; i += 1) {
          if (candidates[i] == null || candidates[i] === "") continue;
          var value = Number(candidates[i]);
          if (Number.isFinite(value) && value >= 0) return value;
        }
        return 0;
      }
      return {
        earnedUsd: completed.reduce(function (sum, call) { return sum + Number(call.estimatedRevenue || 0); }, 0),
        earned: null,
        callCount: completed.length + unfinished.length,
        minutes: completed.concat(unfinished).reduce(function (sum, call) { return sum + callSeconds(call); }, 0) / 60,
        callLength: null,
        capturedAt: null,
        source: "local-completed-calls"
      };
    }
    function baseline(period) {
      var found = mirrorEarningBaseline(mirror, period);
      var startedMs = Date.parse(startedAt || state.callStartedAt);
      var capturedMs = found && Date.parse(found.capturedAt);
      if (found && found.earned != null && Number.isFinite(startedMs) &&
          Number.isFinite(capturedMs) && capturedMs <= startedMs) {
        return Object.assign({ callId: callId }, found, { source: "pre-call-platform-mirror" });
      }
      return Object.assign({ callId: callId }, localFallback(period));
    }
    var payload = {
      schema: "signal-interpreter-active-call-earnings/v1",
      callId: callId,
      startedAt: startedAt || state.callStartedAt,
      capturedAt: iso(),
      modality: state.callModality || "OPI",
      ratePerMinute: (state.callModality || "OPI") === "VRI" ? Number(config.vriRatePerMinute || 0.25) : Number(config.opiRatePerMinute || 0.20),
      baselines: {
        today: baseline("today"),
        currentMonth: baseline("currentMonth")
      }
    };
    await chrome.storage.local.set({ effectifCallEarnings: payload });
    record("CALL_EARNINGS_BASELINE_CAPTURED", {
      callId: callId,
      startedAt: payload.startedAt,
      todayBaselineUsd: payload.baselines.today && payload.baselines.today.earnedUsd != null ? payload.baselines.today.earnedUsd : null,
      currentMonthBaselineUsd: payload.baselines.currentMonth && payload.baselines.currentMonth.earnedUsd != null ? payload.baselines.currentMonth.earnedUsd : null,
      todayBaselineSource: payload.baselines.today && payload.baselines.today.source || "unknown",
      currentMonthBaselineSource: payload.baselines.currentMonth && payload.baselines.currentMonth.source || "unknown"
    }, "info", "background");
    return true;
  }
  async function persistOfficialStats(tab,readResult,method){
    var parsed=readResult.summary||{};
    var earningsState=await chrome.storage.local.get(["effectifPlatformMirror","effectifState","effectifConfig","effectifCallEarnings"]);
    var currentState=Object.assign(baseState(),earningsState.effectifState||{});
    var currentConfig=Object.assign({},DEFAULT_CONFIG,earningsState.effectifConfig||{});
    var today=localDay(),calls=Array.isArray(currentState.completedCalls)?currentState.completedCalls.filter(function(call){return localDay(call.startedAt||call.endedAt)===today;}):[];
    var localCompletedUsd=calls.reduce(function(sum,call){return sum+Number(call.estimatedRevenue||0);},0);
    var liveSeconds=currentState.callStartedAt?Math.max(0,(Date.now()-Date.parse(currentState.callStartedAt))/1000):0;
    var localRate=currentState.callModality==="VRI"?Number(currentConfig.vriRatePerMinute||0.25):Number(currentConfig.opiRatePerMinute||0.20);
    var localEstimateUsd=localCompletedUsd+liveSeconds/60*localRate;
    var officialUsd=Number(parsed.earnedUsd);
    var deltaUsd=Number.isFinite(officialUsd)?Math.round((officialUsd-localEstimateUsd)*10000)/10000:null;
    var storedMirror=earningsState.effectifPlatformMirror;
    var mirror=Object.assign({},storedMirror||{});
    var callEarnings=earningsState.effectifCallEarnings||{};
    var previousStatistics=mirror.statistics||{};
    var callBaseline=previousStatistics.callBaseline||null;
    var persistCallEarnings=null;
    if(currentState.callId && currentState.callStartedAt){
      if(callEarnings.callId===currentState.callId && callEarnings.baselines && callEarnings.baselines.today){
        callBaseline=callEarnings.baselines.today;
      } else if(!callBaseline || callBaseline.callId!==currentState.callId){
        callBaseline={callId:currentState.callId,capturedAt:iso(),earnedUsd:Number(parsed.earnedUsd),earned:parsed.earned,source:"official-sync-fallback"};
        callEarnings={
          schema:"signal-interpreter-active-call-earnings/v1",callId:currentState.callId,
          startedAt:currentState.callStartedAt,capturedAt:iso(),modality:currentState.callModality||"OPI",
          baselines:{today:callBaseline,currentMonth:null}
        };
        persistCallEarnings=callEarnings;
      }
    }
    mirror.statistics=Object.assign({},previousStatistics,{
      schema:"signal-interpreter-official-stats/v1",key:"statistics",route:"/profile/<ID>/logs",
      url:OFFICIAL_STATS_URL,capturedAt:iso(),reason:"background-page-context",
      summary:{earned:parsed.earned,earnedUsd:parsed.earnedUsd,callLength:parsed.callLength,callCount:parsed.callCount,localEstimateUsd:Math.round(localEstimateUsd*10000)/10000,deltaUsd:deltaUsd},
      callBaseline:callBaseline,
      source:"platform-page-context",tabId:tab.id
    });
    var todayEarnings=Object.assign({},mirror.earnings||{},{
      today:{
        schema:"signal-interpreter-earnings-range/v1",period:"today",
        startIso:new Date(new Date().setHours(0,0,0,0)).toISOString(),endIso:iso(),
        capturedAt:iso(),source:"platform-page-context",tabId:tab.id,
        summary:{earned:parsed.earned,earnedUsd:parsed.earnedUsd,callLength:parsed.callLength,callCount:parsed.callCount},
        callBaseline:callBaseline
      }
    });
    mirror.earnings=todayEarnings;
    var mirrorPersist={effectifPlatformMirror:mirror};
    if(persistCallEarnings) mirrorPersist.effectifCallEarnings=persistCallEarnings;
    await chrome.storage.local.set(mirrorPersist);
    record("PLATFORM_OFFICIAL_SYNC_COMPLETED",{method:method,url:OFFICIAL_STATS_URL,earned:parsed.earned,callLength:parsed.callLength,callCount:parsed.callCount,localEstimateUsd:Math.round(localEstimateUsd*10000)/10000,deltaUsd:deltaUsd},"info","popup");
    return {ok:true,method:method,snapshot:mirror.statistics};
  }
  function isCloudCallUrl(raw) {
    return /^https:\/\/app\.cloudinterpreter\.com\/call\/[^/?#]+(?:[?#].*)?$/.test(String(raw || ""));
  }
  function isCloudStatisticsUrl(raw) {
    return /^https:\/\/app\.cloudinterpreter\.com\/profile\/[^/]+\/logs\/?(?:[?#].*)?$/.test(String(raw || ""));
  }
  async function getOfficialSyncContext(){
    var storedState=await chrome.storage.local.get(["effectifState"]);
    var activeCallState=!!(storedState.effectifState && storedState.effectifState.callStartedAt);
    var tabs=await chrome.tabs.query({url:AUTHORIZED_ORIGIN+"/*"});
    var cloudTabs=tabs.filter(function(tab){return isAuthorizedCloudUrl(tab.url);});
    var callTab=cloudTabs.find(function(tab){return isCloudCallUrl(tab.url);});
    var statsTab=cloudTabs.find(function(tab){return isCloudStatisticsUrl(tab.url);});
    var callSafe=activeCallState||!!callTab;
    var targetTab=callSafe ? callTab : (statsTab||cloudTabs.find(function(tab){return !!tab.active;})||cloudTabs[0]||null);
    if(callSafe && !callTab){
      record("PLATFORM_OFFICIAL_SYNC_CALL_SAFE_BLOCKED",{reason:"active-call-without-call-tab"},"warn","background");
      throw new Error("No se pudo sincronizar sin afectar la llamada: no se identificó la pestaña activa de la llamada.");
    }
    if(!targetTab) throw new Error("No se pudo sincronizar sin afectar la llamada: abre Cloud Interpreter primero.");
    return {targetTab:targetTab,callSafe:callSafe};
  }
  async function syncOfficialPlatformDataUnsafe(){
    var range=rangeForIso("today");
    var context=await getOfficialSyncContext();
    var targetTab=context.targetTab,callSafe=context.callSafe;
    record("PLATFORM_OFFICIAL_SYNC_REQUESTED",{
      targetTabId:targetTab.id,
      route:String(targetTab.url||"").replace(/\/call\/[^/]+/,"/call/<ID>").replace(/\/profile\/[^/]+/,"/profile/<ID>"),
      callSafe:callSafe,
      policy:"page-context-authenticated-no-tab-create-no-navigation-no-reload"
    },"info","popup");

    try{
      var trpc=await readOfficialStatsViaTrpc(targetTab.id,range.startIso,range.endIso);
      if(trpc&&trpc.summary&&trpc.summary.earned){
        return await persistOfficialStats(targetTab,trpc,callSafe?"page-trpc-call-safe":"page-trpc-silent");
      }
      throw new Error("La sesión autenticada no devolvió el resumen oficial.");
    }catch(error){
      record("PLATFORM_OFFICIAL_PAGE_TRPC_ERROR",{
        url:OFFICIAL_STATS_URL,tabId:targetTab.id,
        route:String(targetTab.url||"").replace(/\/call\/[^/]+/,"/call/<ID>").replace(/\/profile\/[^/]+/,"/profile/<ID>"),
        callSafe:callSafe,error:String(error)
      },"warn","popup");
      if(callSafe){
        throw new Error("No se pudo sincronizar sin tocar la llamada: "+String(error));
      }
      throw new Error("No se pudo sincronizar silenciosamente: "+String(error));
    }
  }
  async function syncOfficialEarningsRangeUnsafe(period){
    var range=rangeForIso(period);
    var context=await getOfficialSyncContext();
    var targetTab=context.targetTab,callSafe=context.callSafe;
    record("PLATFORM_EARNINGS_RANGE_REQUESTED",{
      period:range.period,startIso:range.startIso,endIso:range.endIso,
      targetTabId:targetTab.id,
      route:String(targetTab.url||"").replace(/\/call\/[^/]+/,"/call/<ID>").replace(/\/profile\/[^/]+/,"/profile/<ID>"),
      callSafe:callSafe,
      policy:"page-context-authenticated-no-tab-create-no-navigation-no-reload"
    },"info","background");
    try{
      var trpc=await readOfficialStatsViaTrpc(targetTab.id,range.startIso,range.endIso);
      var parsed=trpc&&trpc.summary||null;
      if(!parsed||!parsed.earned) throw new Error("La sesión autenticada no devolvió ingresos para el rango solicitado.");
      var stored=await chrome.storage.local.get(["effectifPlatformMirror","effectifState","effectifCallEarnings"]);
      var mirror=Object.assign({},stored.effectifPlatformMirror||{});
      var storedState=Object.assign(baseState(),stored.effectifState||{});
      var earnings=Object.assign({},mirror.earnings||{});
      var previousItem=earnings[range.period]||{};
      var callEarnings=stored.effectifCallEarnings||{};
      var callBaseline=previousItem.callBaseline||null;
      var persistCallEarnings=null;
      if(range.period!=="previousMonth" && storedState.callId && storedState.callStartedAt){
        if(callEarnings.callId===storedState.callId && callEarnings.baselines && callEarnings.baselines[range.period]){
          callBaseline=callEarnings.baselines[range.period];
        } else if(!callBaseline || callBaseline.callId!==storedState.callId){
          callBaseline={callId:storedState.callId,capturedAt:iso(),earnedUsd:Number(parsed.earnedUsd),earned:parsed.earned,source:"official-sync-fallback"};
          callEarnings=Object.assign({},callEarnings,{
            schema:"signal-interpreter-active-call-earnings/v1",callId:storedState.callId,
            startedAt:callEarnings.startedAt||storedState.callStartedAt,capturedAt:callEarnings.capturedAt||iso(),modality:callEarnings.modality||storedState.callModality||"OPI",
            baselines:Object.assign({today:null,currentMonth:null},callEarnings.baselines||{})
          });
          callEarnings.baselines[range.period]=callBaseline;
          persistCallEarnings=callEarnings;
        }
      }
      var item={
        schema:"signal-interpreter-earnings-range/v1",
        period:range.period,startIso:range.startIso,endIso:range.endIso,
        capturedAt:iso(),source:"platform-page-context",tabId:targetTab.id,
        summary:{earned:parsed.earned,earnedUsd:parsed.earnedUsd,callLength:parsed.callLength,callCount:parsed.callCount},
        callBaseline:callBaseline
      };
      earnings[range.period]=item;
      mirror.earnings=earnings;
      if(range.period==="today"){
        mirror.statistics=Object.assign({},mirror.statistics||{},{
          schema:"signal-interpreter-official-stats/v1",key:"statistics",route:"/profile/<ID>/logs",
          url:OFFICIAL_STATS_URL,capturedAt:item.capturedAt,reason:"background-page-context",
          summary:item.summary,callBaseline:item.callBaseline,source:"platform-page-context",tabId:targetTab.id
        });
      }
      var rangePersist={effectifPlatformMirror:mirror};
      if(persistCallEarnings) rangePersist.effectifCallEarnings=persistCallEarnings;
      await chrome.storage.local.set(rangePersist);
      record("PLATFORM_EARNINGS_RANGE_COMPLETED",{
        period:range.period,method:"page-trpc",earned:parsed.earned,
        callLength:parsed.callLength,callCount:parsed.callCount
      },"info","background");
      return {ok:true,method:"page-trpc",period:range.period,snapshot:item};
    }catch(error){
      record("PLATFORM_EARNINGS_RANGE_ERROR",{
        period:range.period,startIso:range.startIso,endIso:range.endIso,
        tabId:targetTab.id,callSafe:callSafe,error:String(error)
      },"warn","background");
      throw new Error((callSafe?"No se pudo sincronizar sin tocar la llamada: ":"No se pudo sincronizar silenciosamente: ")+String(error));
    }
  }
  function syncOfficialPlatformData(){
    return enqueueEarningsSync("official-today", syncOfficialPlatformDataUnsafe);
  }
  // Scheduled polling is opportunistic: a missing authenticated tab is a skip,
  // not a queue failure. Manual requests keep the explicit error.
  function syncOfficialPlatformDataScheduled(){
    return enqueueEarningsSync("official-today:scheduled", function(){
      return syncOfficialPlatformDataUnsafe().catch(function(error){
        var message=String(error && error.message || error);
        if(message.indexOf("abre Cloud Interpreter primero")!==-1){
          return {ok:true,skipped:"no-authenticated-cloud-tab",reasonCode:"CLOUD_TAB_UNAVAILABLE"};
        }
        throw error;
      });
    });
  }
  function syncOfficialEarningsRange(period){
    return enqueueEarningsSync("official-range:" + String(period || "today"), function () {
      return syncOfficialEarningsRangeUnsafe(period);
    });
  }
  function updateGroqUsage(message) {
    chrome.storage.local.get(["effectifState", "effectifConfig"], function (stored) {
      var state = Object.assign(baseState(), stored.effectifState || {});
      var config = Object.assign({}, DEFAULT_CONFIG, stored.effectifConfig || {});
      var usage = Object.assign({}, baseState().groqUsage, state.groqUsage || {});
      usage.requests += 1;
      usage.audioSeconds += Number(message.audioSeconds || 0);
      usage.bytesSent += Number(message.bytesSent || 0);
      usage.totalLatencyMs += Number(message.latencyMs || 0);
      if (message.ok) {
        usage.successes += 1;
        usage.charactersReturned += Number(message.characters || 0);
      } else usage.errors += 1;
      usage.estimatedUsd = Math.round(
        (usage.audioSeconds / 3600) * Number(config.groqEstimatedUsdPerAudioHour || 0) * 1000000
      ) / 1000000;
      state.groqUsage = usage;
      chrome.storage.local.set({ effectifState: state });
      record(message.ok ? "GROQ_TRANSCRIPTION_OK" : "GROQ_TRANSCRIPTION_ERROR", {
        speaker: message.speaker, audioSeconds: message.audioSeconds,
        bytesSent: message.bytesSent, latencyMs: message.latencyMs,
        characters: message.characters || 0, httpStatus: message.httpStatus || null,
        error: message.ok ? undefined : message.error, estimatedTotalUsd: usage.estimatedUsd
      }, message.ok ? "info" : "error", "offscreen");
    });
  }


  var signalActiveSessionId=null,signalLiveConsoleOpen=false,signalLivePort=null,signalRuntimeId=uid();
  var signalGroqSeen=new Map();
  function recordSignalDiagnostic(action,payload,level,source){record(action,Object.assign({sessionId:signalActiveSessionId},payload||{}),level||"info",source||"groq");}
  function normalizeSignalSourceUrl(rawUrl){try{var u=new URL(String(rawUrl||""));u.hash="";return u.toString()}catch(_){return String(rawUrl||"")}}
  function normalizeSignalSessionUrl(rawUrl){try{return new URL(String(rawUrl||"")).origin.toLowerCase()}catch(_){return String(rawUrl||"").split("/").slice(0,3).join("/").toLowerCase()}}
  function signalProfileForOrigin(origin){return{mode:"dialogue",profile:"groq-audio-2p",participantModel:"2p",expectedParticipants:2,roles:["CLIENTE","YO"]};}
  function normalizeSignalSession(s){
    s=Object.assign({id:uid(),sourceKey:"",sourceUrl:"",title:"Sesión",sourceTabId:null,sourceWindowId:null,traceId:uid(),lastOperationId:null,createdAt:iso(),lastActivatedAt:null,activationCount:0,segments:[],segmentCount:0,activeSpeaker:"CLIENTE",view:"timeline",fontSize:20,autoScroll:true,compactDensity:false,voiceMap:{A:"CLIENTE",B:"YO"},mode:"unknown",profile:"groq-audio-2p",participantModel:"2p",expectedParticipants:2,roles:["CLIENTE","YO"],detectedSpeakerIds:{}},s||{});
    s.sourceUrl=normalizeSignalSourceUrl(s.sourceUrl||s.sourceKey);s.sourceKey=normalizeSignalSessionUrl(s.sourceUrl||s.sourceKey);s.profile="groq-audio-2p";s.participantModel="2p";s.expectedParticipants=2;s.roles=["CLIENTE","YO"];
    s.segments=Array.isArray(s.segments)?s.segments.slice(-100):[];s.segmentCount=Math.max(Number(s.segmentCount)||0,s.segments.length);s.detectedSpeakerIds=s.detectedSpeakerIds&&typeof s.detectedSpeakerIds==="object"?s.detectedSpeakerIds:{};return s;
  }
  function signalSessionCopy(s,includeSegments){var copy=normalizeSignalSession(s);if(!includeSegments)copy.segments=[];return JSON.parse(JSON.stringify(copy));}
  async function loadSignalSessions(){var stored=await chrome.storage.local.get(["signalInterpreterSessions","signalInterpreterActiveSessionId"]);return{sessions:(Array.isArray(stored.signalInterpreterSessions)?stored.signalInterpreterSessions:[]).map(normalizeSignalSession),activeSessionId:stored.signalInterpreterActiveSessionId||null};}
  async function saveSignalSessions(sessions,activeSessionId){await chrome.storage.local.set({signalInterpreterSessions:sessions,signalInterpreterActiveSessionId:activeSessionId||null});signalActiveSessionId=activeSessionId||null;}
  async function ensureSignalSession(info){
    var sourceUrl=normalizeSignalSourceUrl(info&&info.sourceUrl||""),sourceKey=normalizeSignalSessionUrl(sourceUrl),sourceWindowId=null;
    try{if(info&&info.tabId!=null){var tab=await chrome.tabs.get(info.tabId);sourceWindowId=tab&&tab.windowId!=null?tab.windowId:null;}}catch(_){}
    var requestedTabId=info&&info.tabId!=null?Number(info.tabId):null,data=await loadSignalSessions(),session=data.sessions.find(function(x){return x.sourceKey===sourceKey&&Number(x.sourceTabId)===requestedTabId});
    if(!session){session=normalizeSignalSession({sourceKey:sourceKey,sourceUrl:sourceUrl,title:info&&info.title||"Sesión",sourceTabId:requestedTabId,sourceWindowId:sourceWindowId});data.sessions.push(session);if(data.sessions.length>50)data.sessions=data.sessions.slice(-50);}
    else{if(sourceUrl)session.sourceUrl=sourceUrl;if(requestedTabId!=null)session.sourceTabId=requestedTabId;if(sourceWindowId!=null)session.sourceWindowId=sourceWindowId;if(String(info&&info.title||"").trim())session.title=String(info.title).trim().slice(0,140);session.lastActivatedAt=iso();session=normalizeSignalSession(session);}
    await saveSignalSessions(data.sessions,session.id);return session;
  }
  async function persistSignalSegment(sessionId,segment){
    var data=await loadSignalSessions(),session=data.sessions.find(function(s){return s.id===sessionId});if(!session)return{ok:false,error:"Sesión no encontrada"};
    var dbOk=false,cacheOk=false,dbError=null,cacheError=null;
    try{await KhoraTelemetryDB.putSignalSegment(Object.assign({},segment,{sessionId:sessionId}));dbOk=true;}catch(error){dbError=String(error);}
    session.segments=(session.segments||[]).concat(segment).sort(function(a,b){return(Date.parse(a.timestamp)||0)-(Date.parse(b.timestamp)||0)}).slice(-100);session.segmentCount=Math.max(Number(session.segmentCount||0),session.segments.length);
    var ids=Object.assign({},session.detectedSpeakerIds||{});if(segment.speaker)ids[String(segment.speaker)]=true;session.detectedSpeakerIds=ids;if(Object.keys(ids).length>=2)session.mode="dialogue";else if(Object.keys(ids).length===1)session.mode="monologue";
    try{await saveSignalSessions(data.sessions,data.activeSessionId||sessionId);cacheOk=true;}catch(error){cacheError=String(error);}
    return{ok:dbOk||cacheOk,dbOk:dbOk,cacheOk:cacheOk,dbError:dbError,cacheError:cacheError,session:signalSessionCopy(session,true)};
  }
  async function updateGroqCaptureState(patch){
    var stored=await chrome.storage.local.get(["effectifState"]),state=normalizeHotloadState(normalizeStateShape(Object.assign(baseState(),stored.effectifState||{})));state.groqCapture=Object.assign({},state.groqCapture||{},patch||{});
    state.transcriptionStatus={phase:state.groqCapture.status||"idle",connected:state.groqCapture.status==="connected",engine:"groq"};state.transcriptionActive=state.groqCapture.status==="connected";state.transcriptionTabId=state.transcriptionActive?(signalActiveSessionId||null):null;
    if(state.hotLoadLease&&state.hotLoadLease.phase==="active-call") state.hotLoadLease=Object.assign({},state.hotLoadLease,{captureExpected:state.groqCapture.status!=="idle"&&state.groqCapture.status!=="stopped",captureStatus:state.groqCapture.status,transcriptionSessionId:signalActiveSessionId||state.hotLoadLease.transcriptionSessionId||null,lastHeartbeatAt:iso()});
    await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});
  }
  async function startGroqCapture(sessionId,audioStreamId,sendResponse) {
    var result = { ok: false, reasonCode: "transcription-temporarily-disabled", error: "Esta versión usa solo Live Caption de Chrome. No captura ni reproduce audio de la llamada." };
    if (sendResponse) sendResponse(result); return result;
  }
  function withMicrophoneTimeout(promise, timeoutMs, fallback) {
    var timer=null;
    return Promise.race([
      Promise.resolve(promise),
      new Promise(function(resolve){timer=setTimeout(function(){resolve(fallback);},timeoutMs);})
    ]).finally(function(){if(timer)clearTimeout(timer);});
  }
  async function setMainClientMicrophoneMuted(tabId, muted, source, allowEmpty) {
    var targetTabId = Number(tabId);
    if (!Number.isFinite(targetTabId)) {
      return { ok: false, muted: !!muted, verified: false, inactive: true, error: "No hay una pestaña de llamada controlable." };
    }
    var lastError = null;
    for (var attempt = 1; attempt <= 2; attempt += 1) {
      var result = await executeMainMicrophoneCommand(
        targetTabId, "set", !!muted, source || "background", allowEmpty === true
      ).catch(function (error) {
        return { ok: false, muted: !!muted, verified: false, error: String(error) };
      });
      if (result && result.verified === true && !!result.muted === !!muted) {
        record("EXTENSION_MICROPHONE_OUTPUT_VERIFIED", {
          tabId: targetTabId, muted: !!muted, source: source || "background",
          trackCount: Number(result.trackCount || 0), senderCount: Number(result.senderCount || 0),
          frameCount: Number(result.frameCount || 0), attempts: attempt, transport: "all-frames"
        }, "info", "microphone");
        return Object.assign({}, result, { ok: true, inactive: false, attempts: attempt, transport: "all-frames" });
      }
      lastError = result && result.error || "La salida del micrófono no pudo verificarse en todos los frames.";
      if (lastError === "emergency-release-active") break;
    }
    record("EXTENSION_MICROPHONE_OUTPUT_VERIFY_ERROR", {
      tabId: targetTabId, muted: !!muted, source: source || "background",
      error: lastError || "verification-failed", attempts: 2
    }, "error", "microphone");
    return {
      ok: false, muted: !!muted, verified: false, inactive: false,
      error: lastError || "verification-failed", attempts: 2
    };
  }


  function availabilityMicrophoneMuted(availability) {
    if (availability === "online") return true;
    if (availability === "offline") return false;
    return null;
  }
  async function applyPlatformAvailabilityMicrophonePolicy(availability, tab) {
    var desiredMuted = availabilityMicrophoneMuted(String(availability || ""));
    if (desiredMuted === null) return { ok: false, skipped: true, reason: "availability-unknown" };
    if (!tab || !Number.isFinite(Number(tab.id)) || !isAuthorizedProfileUrl(tab.url)) {
      return { ok: false, skipped: true, reason: "authorized-profile-tab-required" };
    }
    var stored = await chrome.storage.local.get(["effectifState"]);
    var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
    if (hasActiveCall(state)) {
      record("PLATFORM_AVAILABILITY_MICROPHONE_POLICY_DEFERRED", {
        availability: availability, desiredMuted: desiredMuted, callId: state.callId || null,
        tabId: Number(tab.id), policy: "active-call-always-starts-muted"
      }, "info", "microphone");
      return { ok: true, skipped: true, reason: "active-call-fail-closed", muted: !!state.microphoneOutputMuted };
    }
    var alreadyApplied = state.microphoneMuted === desiredMuted &&
      state.microphoneOutputMuted === desiredMuted &&
      state.microphoneMuteStatus === "applied" && state.microphoneOutputStatus === "applied";
    if (alreadyApplied) return { ok: true, verified: true, unchanged: true, muted: desiredMuted };
    var result = await setExtensionMicrophoneMuted(
      desiredMuted, "platform-availability-" + availability, Number(tab.id)
    );
    if (!result || result.verified !== true || !!result.muted !== desiredMuted) {
      record("PLATFORM_AVAILABILITY_MICROPHONE_POLICY_ERROR", {
        availability: availability, desiredMuted: desiredMuted, tabId: Number(tab.id),
        error: result && result.error || "verification-failed"
      }, "error", "microphone");
      return Object.assign({ ok: false, verified: false, muted: true }, result || {});
    }
    record("PLATFORM_AVAILABILITY_MICROPHONE_POLICY_APPLIED", {
      availability: availability, muted: desiredMuted, tabId: Number(tab.id),
      policy: availability === "online" ? "waiting-for-call-muted" : "offline-microphone-on"
    }, "info", "microphone");
    return result;
  }

  function nextMicrophoneToggleMuted(state) {
    return !state.microphoneMuted;
  }
  function applyPreCallMicrophoneIntent(state, desiredMuted) {
    return Object.assign({}, state || {}, {
      microphoneMuted: !!desiredMuted,
      microphoneMuteRequested: !!desiredMuted,
      microphoneMuteStatus: desiredMuted ? "applied" : "prepared",
      microphoneOutputMuted: true,
      microphoneOutputStatus: "idle-safe",
      microphoneOutputTrackCount: 0,
      microphoneOutputSenderCount: 0,
      groqCapture: Object.assign({}, state && state.groqCapture || {}, { microphoneMuted: true })
    });
  }
  async function setExtensionMicrophoneMutedInternal(muted, source, preferredTabId) {
    var desired=!!muted;
    var stored=await chrome.storage.local.get(["effectifState"]);
    var state=normalizeHotloadState(normalizeStateShape(Object.assign(baseState(),stored.effectifState||{})));

    var previousMuted=!!state.microphoneMuted;
    var previousOutputMuted=!!state.microphoneOutputMuted;
    var previousMuteStatus=String(state.microphoneMuteStatus||"unapplied");
    var previousOutputStatus=String(state.microphoneOutputStatus||"unapplied");
    var captureActive=!!(state.groqCapture&&state.groqCapture.status==="connected");
    var outputRequired=hasActiveCall(state);
    if (!outputRequired) {
      var controlTabs=[];
      try { controlTabs=await chrome.tabs.query({url:AUTHORIZED_ORIGIN+"/*"}); } catch (_) {}
      controlTabs=(controlTabs||[]).filter(function(tab){return tab&&tab.id!=null&&isAuthorizedCloudUrl(tab.url);});
      var controlTab=controlTabs.find(function(tab){return preferredTabId!=null&&Number(tab.id)===Number(preferredTabId);})||
        controlTabs.find(function(tab){return Number(tab.id)===Number(state.callSourceTabId);})||
        controlTabs.find(function(tab){return tab.active===true;})||controlTabs[0]||null;
      if(controlTab){
        var preCallOutput=await setMainClientMicrophoneMuted(controlTab.id,desired,source||"pre-call-toggle",true);
        if(!preCallOutput||preCallOutput.verified!==true||!!preCallOutput.muted!==desired){
          state.microphoneMuted=true;
          state.microphoneMuteRequested=desired;
          state.microphoneMuteStatus="error";
          state.microphoneOutputMuted=true;
          state.microphoneOutputStatus="error";
          state.microphoneOutputTrackCount=Number(preCallOutput&&preCallOutput.trackCount||0);
          state.microphoneOutputSenderCount=Number(preCallOutput&&preCallOutput.senderCount||0);
          state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:true});
          await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});
          record("EXTENSION_MICROPHONE_PRECALL_OUTPUT_VERIFY_ERROR",{
            desired:desired,source:source||"unknown",tabId:controlTab.id,error:preCallOutput&&preCallOutput.error||"verification-failed"
          },"error","microphone");
          return {ok:false,muted:true,requestedMuted:desired,verified:false,outputMuted:true,error:preCallOutput&&preCallOutput.error||"No se pudo verificar el micrÃ³fono en la pestaÃ±a activa."};
        }
        state.microphoneMuted=desired;
        state.microphoneMuteRequested=desired;
        state.microphoneMuteStatus="applied";
        state.microphoneOutputMuted=desired;
        state.microphoneOutputStatus="applied";
        state.microphoneOutputTrackCount=Number(preCallOutput.trackCount||0);
        state.microphoneOutputSenderCount=Number(preCallOutput.senderCount||0);
        state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:true});
        await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});
        record("EXTENSION_MICROPHONE_PRECALL_OUTPUT_APPLIED",{
          desired:desired,source:source||"unknown",tabId:controlTab.id,trackCount:Number(preCallOutput.trackCount||0),
          senderCount:Number(preCallOutput.senderCount||0),allowEmpty:true
        },"info","microphone");
        return {
          ok:true,muted:desired,requestedMuted:desired,verified:true,prepared:false,
          inactive:true,outputMuted:desired,outputVerified:true,
          trackCount:Number(preCallOutput.trackCount||0),senderCount:Number(preCallOutput.senderCount||0)
        };
      }
      state=applyPreCallMicrophoneIntent(state,desired);
      await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});
      record("EXTENSION_MICROPHONE_PRECALL_INTENT_SAVED",{
        desired:desired,source:source||"unknown",outputMuted:true,
        policy:"no-authorized-cloud-tab-no-output-to-control"
      },"info","microphone");
      return {
        ok:true,muted:desired,requestedMuted:desired,verified:true,prepared:!desired,
        inactive:true,outputMuted:true,outputVerified:true,trackCount:0,senderCount:0
      };
    }
    state.microphoneMuted=desired;
    state.microphoneMuteRequested=desired;
    state.microphoneMuteStatus="pending";
    state.microphoneOutputMuted=desired;
    state.microphoneOutputStatus=outputRequired?"pending":"unapplied";
    state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:desired});
    await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});

    if (outputRequired) {
      await chrome.runtime.sendMessage({ target: "offscreen", type: "SIGNAL_CALL_CAPTION_MIC_STOP" }).catch(function () {});
    }
    record("EXTENSION_MICROPHONE_MUTE_REQUESTED",{
      desired:desired,source:source||"unknown",activeCall:outputRequired,
      activeCapture:captureActive,
      callId:state.callId||null,policy:"preserve-user-intent-until-verified"
    },"info","microphone");
    var captureResult={ok:true,verified:!captureActive,muted:desired,inactive:!captureActive};
    if(captureActive){
      var captureError=null;
      for(var ca=1;ca<=3&&!captureResult.verified;ca+=1){
        try{
          await ensureOffscreen();
          var cr=await chrome.runtime.sendMessage({target:"offscreen",type:"SIGNAL_SET_MICROPHONE_MUTED",muted:desired});
          if(cr&&cr.verified===true&&!!cr.muted===desired)captureResult=Object.assign({},cr,{ok:true,inactive:false,attempts:ca});
          else captureError=cr&&cr.error||"No se verificó la captura del micrófono.";
        }catch(error){captureError=String(error);}
      }
      if(!captureResult.verified)captureResult.error=captureError||"verification-failed";
    }

    var outputResult=outputRequired
      ? await setMainClientMicrophoneMuted(state.callSourceTabId,desired,source||"background")
      : {ok:true,muted:desired,verified:true,inactive:true,trackCount:0,senderCount:0};
    var allVerified=captureResult.verified&&(!outputRequired||outputResult.verified===true);

    if(!allVerified){
      var recoveryMuted=true;
      var recoveryPolicy=desired ? "fail-closed-on-explicit-mute" : "fail-closed-on-unmute-verification-error";
      if(captureActive){
        try{
          await ensureOffscreen();
          await chrome.runtime.sendMessage({target:"offscreen",type:"SIGNAL_SET_MICROPHONE_MUTED",muted:recoveryMuted});
        }catch(_){}
      }
      if(outputRequired){
        try{
          await setMainClientMicrophoneMuted(
            state.callSourceTabId,
            recoveryMuted,
            desired ? "fail-closed-explicit-mute" : "fail-closed-after-unmute-error"
          );
        }catch(_){}
      }
      state.microphoneMuted=recoveryMuted;
      state.microphoneMuteRequested=desired;
      state.microphoneMuteStatus="error";
      state.microphoneOutputMuted=true;
      state.microphoneOutputStatus="error";
      state.microphoneOutputTrackCount=Number(outputResult.trackCount||0);
      state.microphoneOutputSenderCount=Number(outputResult.senderCount||0);
      state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:recoveryMuted});
      await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});
      if (hasActiveCall(state)) setCaptionPreviewForActiveCall(!SignalCaptionBridge.isFresh(4500), "microphone-state-error").catch(function () {});
      record("EXTENSION_MICROPHONE_MUTE_ERROR",{
        desired:desired,previousMuted:previousMuted,recoveryMuted:recoveryMuted,
        source:source||"unknown",callId:state.callId||null,
        captureVerified:captureResult.verified,outputVerified:!!outputResult.verified,outputRecoveredBaseline:!!outputResult.recoveredBaseline,outputTrackCount:Number(outputResult.trackCount||0),outputSenderCount:Number(outputResult.senderCount||0),outputAttempts:Number(outputResult.attempts||0),
        error:captureResult.error||outputResult.error||"verification-failed",
        policy:recoveryPolicy,
        previousMuteStatus:previousMuteStatus,
        previousOutputStatus:previousOutputStatus,
        invariant:"unmute-errors-revert-to-mute-and-verify-again"
      },"error","microphone");
      return{
        ok:false,muted:recoveryMuted,requestedMuted:desired,
        outputMuted:state.microphoneOutputMuted,verified:false,
        error:captureResult.error||outputResult.error||"verification-failed"
      };
    }

    state.microphoneMuted=desired;
    state.microphoneMuteStatus="applied";
    state.microphoneOutputMuted=desired;
    state.microphoneOutputStatus=outputRequired?"applied":"unapplied";
    state.microphoneOutputTrackCount=Number(outputResult.trackCount||0);
    state.microphoneOutputSenderCount=Number(outputResult.senderCount||0);
    state.groqCapture=Object.assign({},state.groqCapture||{},{microphoneMuted:desired});
    await chrome.storage.local.set({effectifState:cloneStateForStorage(state)});
    if (hasActiveCall(state)) setCaptionPreviewForActiveCall(!SignalCaptionBridge.isFresh(4500), "microphone-state-applied").catch(function () {});
    record("EXTENSION_MICROPHONE_MUTE_APPLIED",{desired:desired,source:source||"unknown",callId:state.callId||null,captureVerified:captureResult.verified,outputVerified:!!outputResult.verified,recoveredBaseline:!!outputResult.recoveredBaseline,trackCount:Number(outputResult.trackCount||0),senderCount:Number(outputResult.senderCount||0)},"info","microphone");
    if(!hasActiveCall(state)&&cachedConfig.soundEnabled!==false){
      try{
        Promise.resolve(playSound(Math.max(0.05,Number(cachedConfig.volume||0.8)),desired?"mute-on":"mute-off"))
          .then(function(){
            record("EXTENSION_MICROPHONE_SOUND_PLAYED",{desired:desired,source:source||"unknown",cue:desired?"mute-on":"mute-off",volume:Number(cachedConfig.volume||0.8)},"info","microphone");
          }).catch(function(soundError){
            record("EXTENSION_MICROPHONE_SOUND_ERROR",{desired:desired,source:source||"unknown",cue:desired?"mute-on":"mute-off",error:String(soundError)},"warn","microphone");
          });
      }catch(soundError){
        record("EXTENSION_MICROPHONE_SOUND_ERROR",{desired:desired,source:source||"unknown",cue:desired?"mute-on":"mute-off",error:String(soundError)},"warn","microphone");
      }
    }
    return{ok:true,muted:desired,verified:true,captureVerified:captureResult.verified,outputVerified:!!outputResult.verified,trackCount:Number(outputResult.trackCount||0),senderCount:Number(outputResult.senderCount||0)};
  }
  function setExtensionMicrophoneMuted(muted, source, preferredTabId) {
    var run = microphoneMuteQueue.then(function () {
      return setExtensionMicrophoneMutedInternal(muted, source, preferredTabId);
    }, function () {
      return setExtensionMicrophoneMutedInternal(muted, source, preferredTabId);
    });
    microphoneMuteQueue = run.catch(function (error) {
      record("EXTENSION_MICROPHONE_MUTE_QUEUE_ERROR", { error: String(error) }, "error", "microphone");
    });
    return run;
  }
  function toggleExtensionMicrophoneMuted(source) {
    var run = microphoneMuteQueue.then(async function () {
      var stored = await chrome.storage.local.get(["effectifState"]);
      var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
      var recovering = state.microphoneMuteStatus === "error" || state.microphoneOutputStatus === "error";
      var desired = nextMicrophoneToggleMuted(state);
      if (recovering) record("EXTENSION_MICROPHONE_TOGGLE_RECOVERY_RETRY", {
        source: source || "toggle", desired: desired, previousMuted: !!state.microphoneMuted,
        policy: "error-state-prioritizes-unmute-to-avoid-stuck-muted"
      }, "warn", "microphone");
      return setExtensionMicrophoneMutedInternal(desired, source || "toggle");
    }, async function () {
      var stored = await chrome.storage.local.get(["effectifState"]);
      var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
      var recovering = state.microphoneMuteStatus === "error" || state.microphoneOutputStatus === "error";
      var desired = nextMicrophoneToggleMuted(state);
      if (recovering) record("EXTENSION_MICROPHONE_TOGGLE_RECOVERY_RETRY", {
        source: source || "toggle", desired: desired, previousMuted: !!state.microphoneMuted,
        policy: "retry-last-request; legacy-error-defaults-to-unmute"
      }, "warn", "microphone");
      return setExtensionMicrophoneMutedInternal(desired, source || "toggle");
    });
    microphoneMuteQueue = run.catch(function (error) {
      record("EXTENSION_MICROPHONE_TOGGLE_QUEUE_ERROR", { error: String(error), source: source || "toggle" }, "error", "microphone");
    });
    return run;
  }
  async function stopGroqCapture(reason){
    var stopReason = String(reason || "manual");
    if (stopReason === "call-ended" || stopReason === "source-tab-closed" ||
        cachedConfig.liveCaptionOverlayEnabled === false) {
      try { SignalCaptionBridge.stop(); } catch (_) {}
    } else {
      chrome.storage.local.get(["effectifState"]).then(function (stored) {
        var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
        if (!hasActiveCall(state)) { try { SignalCaptionBridge.stop(); } catch (_) {} }
      }).catch(function () {});
    }
    try{await ensureOffscreen();await chrome.runtime.sendMessage({target:"offscreen",type:"SIGNAL_STOP_CALL_CAPTION_PREVIEW"});await chrome.runtime.sendMessage({target:"offscreen",type:"SIGNAL_STOP_GROQ_CAPTURE"});}catch(_){};
    await updateGroqCaptureState({status:"stopped",tabAudio:false,microphone:false,error:null}).catch(function(){});recordSignalDiagnostic("SIGNAL_GROQ_CAPTURE_STOPPED",{reason:reason||"manual"});broadcastSignalEvent({type:"signal.groq.status",sessionId:signalActiveSessionId,status:"stopped",reason:reason||"manual",timestamp:iso()});return{ok:true};
  }
  function broadcastSignalEvent(event){try{var p=chrome.runtime.sendMessage({type:"SIGNAL_INTERPRETER_EVENT",event:event});if(p&&p.catch)p.catch(function(){});}catch(_){}}
  function recordCaptionPreviewFailure(source, reasonCode, httpStatus) {
    var sourceKey = source === "yo" ? "yo" : "cliente";
    var key = sourceKey + "|" + String(reasonCode || "unknown");
    var now = Date.now();
    var previous = Number(captionPreviewLastErrorAt[key] || 0);
    if (now - previous < 15000) return;
    captionPreviewLastErrorAt[key] = now;
    chrome.storage.local.get(["effectifState"]).then(function (stored) {
      var state = stored.effectifState || {};
      record("SIGNAL_CAPTION_PREVIEW_ERROR", {
        callId: state.callId || null, tabId: state.callSourceTabId || null, source: sourceKey,
        reasonCode: String(reasonCode || "unknown").slice(0, 80),
        httpStatus: Number.isFinite(Number(httpStatus)) ? Number(httpStatus) : null
      }, "warn", "caption");
    }).catch(function () {});
  }

  async function processGroqCaptionPreviewChunk() {
    record("SIGNAL_CAPTION_NON_NATIVE_BLOCKED", { reasonCode: "transcription-temporarily-disabled", captureScope: "transcription-temporarily-disabled" }, "warn", "caption");
  }

  function handleGroqCaptionPreviewChunk(message) {
    if (!message || !message.base64) return Promise.resolve();
    if (!captionPreviewDispatcher) {
      captionPreviewDispatcher = SignalCaptionCore.createLatestOnlyDispatcher(
        processGroqCaptionPreviewChunk,
        function (source, replaced) {
          if (replaced % 10 === 1) {
            record("SIGNAL_CAPTION_PREVIEW_CHUNKS_COALESCED", {
              source: source,
              replacedPendingChunks: replaced
            }, "info", "caption");
          }
        }
      );
    }
    return captionPreviewDispatcher.enqueue(message).catch(function (error) {
      recordCaptionPreviewFailure(message.source, "preview-processing-error");
      return { ok: false, errorType: String(error && error.name || "Error").slice(0, 80) };
    });
  }
  function handleGroqAudioChunk() {
    recordSignalDiagnostic("SIGNAL_AUDIO_SOURCE_REJECTED", { reasonCode: "transcription-temporarily-disabled", captureScope: "transcription-temporarily-disabled" }, "warn");
  }
  async function activateSignalSession(sessionId,audioStreamId){
    var data=await loadSignalSessions(),session=data.sessions.find(function(s){return s.id===sessionId});if(!session)return{ok:false,error:"Sesión no encontrada"};
    session.lastActivatedAt=iso();session.activationCount=Number(session.activationCount||0)+1;await saveSignalSessions(data.sessions,session.id);recordSignalDiagnostic("SIGNAL_SESSION_ACTIVATED",{sessionId:session.id,sourceOrigin:session.sourceKey,segmentCount:Number(session.segmentCount||0),mode:session.mode,profile:session.profile});
    broadcastSignalEvent({type:"signal.session.active",sessionId:session.id,session:signalSessionCopy(session,true),timestamp:iso()});if(audioStreamId)return startGroqCapture(session.id,audioStreamId);return{ok:true,session:signalSessionCopy(session,true)};
  }
  function updateSignalSession(message,sendResponse){loadSignalSessions().then(function(data){var s=data.sessions.find(function(x){return x.id===message.sessionId});if(!s)throw new Error("Sesión no encontrada");var p=message.patch||{};if(["CLIENTE","YO"].indexOf(p.activeSpeaker)>=0)s.activeSpeaker=p.activeSpeaker;if(p.view==="timeline"||p.view==="triptych")s.view=p.view;if(p.fontSize!=null)s.fontSize=Math.max(14,Math.min(34,Number(p.fontSize)||20));if(typeof p.autoScroll==="boolean")s.autoScroll=p.autoScroll;if(typeof p.compactDensity==="boolean")s.compactDensity=p.compactDensity;return saveSignalSessions(data.sessions,data.activeSessionId).then(function(){return{ok:true,session:signalSessionCopy(s)}})}).then(function(r){broadcastSignalEvent({type:"signal.session.updated",sessionId:message.sessionId,session:r.session,timestamp:iso()});sendResponse(r)}).catch(function(e){sendResponse({ok:false,error:String(e)})});}
  async function deleteSignalSession(message,sendResponse){try{var data=await loadSignalSessions(),id=message.sessionId||data.activeSessionId,idx=data.sessions.findIndex(function(x){return x.id===id}),session=idx>=0?data.sessions[idx]:null;if(!session)throw new Error("Sesión no encontrada");if(data.activeSessionId===id)await stopGroqCapture("session-delete");await KhoraTelemetryDB.clearSignalSession(id);data.sessions.splice(idx,1);var nextId=data.sessions.length?data.sessions[Math.max(0,Math.min(idx-1,data.sessions.length-1))].id:null;await saveSignalSessions(data.sessions,nextId);recordSignalDiagnostic("SIGNAL_SESSION_DELETED",{deletedSessionId:id,remainingSessions:data.sessions.length,activeSessionId:nextId});broadcastSignalEvent({type:"signal.session.deleted",sessionId:id,activeSessionId:nextId,session:nextId?signalSessionCopy(data.sessions.find(function(x){return x.id===nextId}),true):null,timestamp:iso()});sendResponse({ok:true,deletedSessionId:id,activeSessionId:nextId});}catch(error){recordSignalDiagnostic("SIGNAL_SESSION_DELETE_ERROR",{sessionId:message.sessionId||signalActiveSessionId,error:String(error)},"error");sendResponse({ok:false,error:String(error)})}}
  function addSignalSessionSegment(message,sendResponse){loadSignalSessions().then(function(data){var id=message.sessionId||data.activeSessionId,s=data.sessions.find(function(x){return x.id===id});if(!s)throw new Error("Sesión no encontrada");var text=String(message.text||"").trim();if(!text)throw new Error("Texto vacío");var seg={id:"manual-"+uid(),text:text.slice(0,12000),timestamp:iso(),reason:"manual",source:"manual",speaker:message.speaker==="YO"?"YO":"CLIENTE"};return persistSignalSegment(id,seg).then(function(x){if(!x.ok)throw new Error(x.dbError||x.cacheError||"No se pudo persistir");return{ok:true,session:x.session,segment:seg}})}).then(function(r){broadcastSignalEvent({type:"signal.transcript.segment",sessionId:r.session.id,manual:true,segment:r.segment,timestamp:r.segment.timestamp});sendResponse(r)}).catch(function(e){sendResponse({ok:false,error:String(e)})});}
  async function openSignalLiveWindow(audioStreamId,tabId,sourceUrl,sourceTitle) {
    var targetUrl=chrome.runtime.getURL(extensionResource("ui/live.html"));
    try {
      var session=await ensureSignalSession({tabId:tabId,sourceUrl:sourceUrl,title:sourceTitle});
      var activation=await activateSignalSession(session.id,audioStreamId||null);
      var matches=await chrome.tabs.query({url:targetUrl});
      var existing=(matches||[]).find(function(tab){return Number.isFinite(Number(tab.id));})||null;
      var tab=null;
      if(existing){
        tab=await chrome.tabs.update(existing.id,{active:true});
        if(existing.windowId!=null) await chrome.windows.update(existing.windowId,{focused:true});
      }else{
        tab=await chrome.tabs.create({url:targetUrl,active:true});
      }
      return {ok:!!(tab&&tab.id!=null),tabId:tab&&tab.id!=null?tab.id:null,
        windowId:tab&&tab.windowId!=null?tab.windowId:null,reused:!!existing,
        session:activation.session||signalSessionCopy(session,true),audio:null,capture:activation};
    }catch(error){return{ok:false,error:String(error)}}
  }
  signalGroqQueue=Promise.resolve();
  chrome.tabs.onActivated.addListener(function (activeInfo) {
    refreshActionIndicator(activeInfo.tabId).catch(function () {});
    try { SignalPlatformScreenshot.request("tab-activated").catch(function () {}); } catch (_) {}
  });
  async function refreshAllActionIndicators() {
    try {
      var tabs = await chrome.tabs.query({});
      await Promise.all((tabs || []).map(function (tab) {
        return refreshActionIndicator(tab.id, tab.url).catch(function () {});
      }));
    } catch (error) {
      record("ACTION_INDICATOR_REFRESH_ALL_ERROR", { error: String(error) }, "warn", "action");
    }
  }
  chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
    if (changeInfo.url || changeInfo.status === "loading" || changeInfo.status === "complete") {
      if (changeInfo.url && !isAuthorizedProfileUrl(changeInfo.url)) {
        tabAvailability.delete(Number(tabId));
        tabReadiness.delete(Number(tabId));preparationMetaByTab.delete(Number(tabId));
      }
      if (changeInfo.url || (tab && isAuthorizedCloudUrl(tab.url))) refreshAllActionIndicators().catch(function () {});
      else refreshActionIndicator(tabId, tab && tab.url).catch(function () {});
      if (changeInfo.url || changeInfo.status === "complete") {
        try { SignalPlatformScreenshot.request(changeInfo.url ? "tab-url-changed" : "tab-loaded").catch(function () {}); } catch (_) {}
      }
    }
  });
  chrome.tabs.onRemoved.addListener(function (tabId) {
    tabAvailability.delete(Number(tabId));
    refreshAllActionIndicators().catch(function () {});
  });

  chrome.runtime.onConnect.addListener(function(port){if(!port||port.name!=="signal-live-console")return;signalLivePort=port;signalLiveConsoleOpen=true;port.onDisconnect.addListener(function(){if(signalLivePort===port){signalLivePort=null;signalLiveConsoleOpen=false;}});});





  chrome.tabs.onRemoved.addListener(function (tabId) {
    readYoutubeCaptionPreviewState().then(function (current) {
      if (current.active === true && Number(current.tabId) === Number(tabId)) {
        stopYoutubeCaptionPreview(tabId, "tab-closed").catch(function () {});
      }
    }).catch(function () {});
  });
  chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
    if (!changeInfo || !changeInfo.url) return;
    readYoutubeCaptionPreviewState().then(function (current) {
      if (current.active === true && Number(current.tabId) === Number(tabId) &&
          !isCaptionTestVideoUrl(tab && tab.url || changeInfo.url)) {
        stopYoutubeCaptionPreview(tabId, "video-navigation").catch(function () {});
      }
    }).catch(function () {});
  });

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if(message){
    if(message.type==="SIGNAL_OPI_PROVIDER_STATUS"||message.type==="SIGNAL_OPI_INSTALL_GRANT"){
      if(!opiLiveBroker||!trustedOpiGrantSender(sender)){sendResponse({ok:false,reasonCode:"capture-permission"});return false;}
      sendResponse(message.type==="SIGNAL_OPI_PROVIDER_STATUS"?opiLiveBroker.status(message.tabId):opiLiveBroker.installGrant(message.tabId,message.token));
      return false;
    }
    if (message.type === "SIGNAL_OPI_SOURCE_CONTEXT" || message.type === "SIGNAL_OPI_SOURCE_PROBE") {
      const work=message.type==="SIGNAL_OPI_SOURCE_CONTEXT"?readOpiSourceContext(sender):inspectOpiSourceTopology(sender);
      work.then(sendResponse).catch(function(){sendResponse({ok:false,reasonCode:"source-unavailable"});});
      return true;
    }
    }

    if (message && typeof message.type === "string" && /^(SIGNAL_CAPTION_|SIGNAL_YOUTUBE_CAPTION|SIGNAL_LAB_)/.test(message.type)) {
      sendResponse({ ok: false, reasonCode: "transcription-temporarily-disabled" });
      return false;
    }
    if (message && message.target === "offscreen" && /^SIGNAL_GROQ_(AUDIO_CHUNK|CAPTION_PREVIEW_CHUNK)$/.test(message.type || "")) {
      sendResponse({ ok: false, reasonCode: "transcription-temporarily-disabled" });
      return false;
    }
    if (message && /^SIGNAL_LAB_/.test(message.type)) {
      if (!SignalCaptionLab.isSender(sender)) { sendResponse({ok:false,reasonCode:"lab-sender-denied"}); return false; }
      SignalCaptionLab.handle(message).then(sendResponse).catch(function(){sendResponse({ok:false,reasonCode:"lab-operation-failed"});}); return true;
    }
    if (message && message.type === "EFFECTIF_EVENT" && SignalCaptionLab.isSender(sender)) { sendResponse({ok:true,environment:"lab",published:false}); return false; }
    if (!message) return false;
    if (message.type === "SIGNAL_CAPTION_OPEN_LOOKUP") {
      openCaptionLookup(message.kind, message.query).then(sendResponse).catch(function (error) {
        sendResponse({ ok: false, error: String(error && error.message || error).slice(0, 160) });
      });
      return true;
    }
    if (message.type === "SIGNAL_YOUTUBE_CAPTION_PREVIEW_STATUS_GET") {
      readYoutubeCaptionPreviewState().then(async function (current) {
        var id = validCaptionTabId(message.tabId);
        if (current.active === true && id != null && Number(current.tabId) !== id) {
          sendResponse({ ok: true, active: false });
          return;
        }
        var tab = id == null ? null : await chrome.tabs.get(id).catch(function () { return null; });
        sendResponse({
          ok: true, active: current.active === true && !!tab && isCaptionTestVideoUrl(tab.url),
          tabId: current.tabId || null
        });
      }).catch(function () { sendResponse({ ok: true, active: false }); });
      return true;
    }
    if (message.type === "SIGNAL_YOUTUBE_CAPTION_PREVIEW_START") {
      startYoutubeCaptionPreview(message.tabId, message.streamId).then(sendResponse).catch(function (error) {
        sendResponse({ ok: false, error: String(error && error.message || error).slice(0, 200) });
      });
      return true;
    }
    if (message.type === "SIGNAL_YOUTUBE_CAPTION_PREVIEW_STOP") {
      stopYoutubeCaptionPreview(message.tabId, message.reason || "user-stop").then(sendResponse).catch(function (error) {
        sendResponse({ ok: false, error: String(error && error.message || error).slice(0, 200) });
      });
      return true;
    }
    if (message.target === "offscreen" && message.type === "SIGNAL_YOUTUBE_CAPTION_PREVIEW_OFFSCREEN_STOPPED") {
      readYoutubeCaptionPreviewState().then(async function (current) {
        if (message.sessionId && current.sessionId && String(message.sessionId) !== String(current.sessionId)) return;
        if (current.active === true) {
          await setYoutubeCaptionPreviewState({
            active: false, tabId: current.tabId, sessionId: current.sessionId,
            startedAt: current.startedAt, stoppedAt: Date.now()
          });
        }
        await notifyYoutubeCaptionPreview(message.tabId != null ? message.tabId : current.tabId, false, "capture-stopped");
      }).catch(function () {});
      return false;
    }
    if (message.type === "SIGNAL_CAPTION_RETRY_ACTIVE_CALL") {
      captionCaptureBlock = null;
      setCaptionPreviewForActiveCall(!SignalCaptionBridge.isFresh(4500), "popup-user-activation").then(sendResponse);
      return true;
    }
    if (message.type === "SIGNAL_CAPTION_PREPARE_DURABLE_CAPTURE") {
      captionCaptureBlock = null;
      captionDurableReservationUntil = Date.now() + 30000;
      captionControlQueue = captionControlQueue.then(function () {
        return chrome.runtime.sendMessage({ target: "offscreen", type: "SIGNAL_STOP_CALL_CAPTION_PREVIEW" }).catch(function () { return { ok: true }; });
      });
      captionControlQueue.then(sendResponse); return true;
    }
    if (message.type === "SIGNAL_CALL_CAPTION_PREVIEW_ERROR" || message.type === "SIGNAL_CALL_CAPTION_PREVIEW_SOURCE_STARTED") {
      record(message.type, { callId: message.callId || null,
        tabId: message.tabId || null, source: message.source, reasonCode: message.reasonCode },
        message.type === "SIGNAL_CALL_CAPTION_PREVIEW_ERROR" ? "warn" : "info", "caption");
      return false;
    }
    if (message.type === "SIGNAL_CAPTION_OVERLAY_HELLO") {
      getCaptionOverlayContext(sender && sender.tab, sender && sender.url).then(sendResponse).catch(function () {
        sendResponse({ ok: false, enabled: false, scope: "source-only", pageAllowed: false, history: [] });
      });
      return true;
    }
    if(message.type==="SIGNAL_OBSERVATION_SYNC_NOW"){try{SignalObservationSync.flush("manual").then(function(r){sendResponse(r)}).catch(function(e){sendResponse({ok:false,error:String(e)})})}catch(e){sendResponse({ok:false,error:String(e)})}return true;}
    if (message.target === "offscreen" && message.type === "SIGNAL_GROQ_AUDIO_CHUNK") { handleGroqAudioChunk(message); return false; }
    if (message.target === "offscreen" && message.type === "SIGNAL_GROQ_CAPTION_PREVIEW_CHUNK") { handleGroqCaptionPreviewChunk(message); return false; }
    if (message.target === "offscreen" && message.type === "SIGNAL_GROQ_CAPTURE_STATUS") { record("SIGNAL_CAPTION_NON_NATIVE_BLOCKED", {reasonCode:"transcription-temporarily-disabled",captureScope:"transcription-temporarily-disabled"}, "warn", "caption"); return false; }
    if (message.type === "OPEN_SIGNAL_LIVE_WINDOW") {
      var liveTabId=message.tabId!=null?message.tabId:(sender&&sender.tab?sender.tab.id:null);
      var liveSourceUrl=message.sourceUrl||(sender&&sender.tab&&sender.tab.url)||"";
      var liveSourceTitle=message.sourceTitle||(sender&&sender.tab&&sender.tab.title)||"";
      recordSignalDiagnostic("SIGNAL_CONSOLE_OPEN_REQUESTED",{tabId:liveTabId,sourceUrl:liveSourceUrl,hasSuppliedStream:!!message.audioStreamId});
      openSignalLiveWindow(message.audioStreamId||null,liveTabId,liveSourceUrl,liveSourceTitle).then(function(response){
        if(response&&response.ok)recordSignalDiagnostic("SIGNAL_CONSOLE_OPENED",{tabId:response.tabId,windowId:response.windowId,sourceUrl:liveSourceUrl,reused:!!response.reused,sessionId:response.session&&response.session.id||null,audioOk:false});
        else recordSignalDiagnostic("SIGNAL_CONSOLE_OPEN_ERROR",{tabId:liveTabId,error:response&&response.error||"unknown"},"error");
        sendResponse(response);
      }).catch(function(error){recordSignalDiagnostic("SIGNAL_CONSOLE_OPEN_EXCEPTION",{tabId:liveTabId,error:String(error)},"error");sendResponse({ok:false,error:String(error)});});
      return true;
    }
    if (message.type === "ACTIVATE_SIGNAL_SESSION") { activateSignalSession(message.sessionId,null).then(sendResponse);return true; }
    if (message.type === "UPDATE_SIGNAL_SESSION") { updateSignalSession(message,sendResponse);return true; }
    if (message.type === "DELETE_SIGNAL_SESSION") { deleteSignalSession(message,sendResponse);return true; }
    if (message.type === "ADD_SIGNAL_SESSION_SEGMENT") { addSignalSessionSegment(message,sendResponse);return true; }
    if (message.type === "SI_MC_REPORT_V1") { missedCallMonitor.receive(message.report,sender).then(sendResponse,function(){sendResponse({ok:false,error:"missed-observation-report-rejected"});});return true; }
    if (message.type === "EFFECTIF_EVENT") {
      var event = Object.assign({
        timestamp: iso(), tabId: sender.tab ? sender.tab.id : null,
        source: "content", level: "info"
      }, message.event || {});
      if (sender.tab) {
        event.tabId = Number(sender.tab.id);
        event.windowId = Number(sender.tab.windowId);
        event.context = Object.assign({}, event.context || {}, {
          sourceTabId: Number(sender.tab.id),
          sourceWindowId: Number(sender.tab.windowId),
          browserDocumentRef:typeof sender.documentId==="string"&&/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/i.test(sender.documentId)?sender.documentId:null,
          observedTabStatus: sender.tab.status || null,
          observedTabActive: !!sender.tab.active,
          observedTabUrl: String(sender.tab.url || "").replace(/\?.*$/, "").slice(0, 500)
        });
      }
      appendEvent(event, function (persisted) { sendResponse(persisted?{ok:true}:{ok:false,reasonCode:"observation-write-failed"}); });
      if (event.action === "PLATFORM_SESSION_STARTED" || event.action === "PLATFORM_SESSION_ENDED") handleSession(event);
      if (event.action === "AVAILABILITY_STATE") {
        var eventTabId = sender.tab && sender.tab.id;
        var availabilityState = String(event.payload && event.payload.state || "unknown");
        if (Number.isFinite(Number(eventTabId))) tabAvailability.set(Number(eventTabId), availabilityState);
        if (sender.tab && isAuthorizedProfileUrl(sender.tab.url) &&
            (availabilityState === "online" || availabilityState === "offline")) {
          var availabilitySnapshot = {
            state: availabilityState, tabId: Number(sender.tab.id), checkedAt: event.timestamp || iso()
          };
          chrome.storage.local.set({ signalPlatformAvailability: availabilitySnapshot }).then(function () {
            return applyPlatformAvailabilityMicrophonePolicy(availabilityState, sender.tab);
          }).catch(function (error) {
            record("PLATFORM_AVAILABILITY_MICROPHONE_POLICY_ERROR", {
              availability: availabilityState, tabId: Number(sender.tab.id), error: String(error)
            }, "error", "microphone");
          });
        }
        handleAvailability(event);
        if (Number.isFinite(Number(eventTabId))) refreshAllActionIndicators().catch(function () {});
      }
      if (event.action === "AUTO_ANSWER_READINESS") {
        var readinessTabId = sender.tab && sender.tab.id;
        if (Number.isFinite(Number(readinessTabId))) {
          tabReadiness.set(Number(readinessTabId), {
            ready: event.payload && event.payload.ready === true,
            authorizedProfile: event.payload && event.payload.authorizedProfile === true,
            exactUrl: String(event.payload && event.payload.exactUrl || ""),
            runtimeVersion: String(event.payload && event.payload.runtimeVersion || ""),
            sourceAt:Date.parse(event.timestamp),documentRef:typeof sender.documentId==="string"&&/^(?:[a-f0-9]{32}|[a-f0-9-]{36})$/i.test(sender.documentId)?sender.documentId:null,presenceGeneration:Number.isSafeInteger(event.payload?.presenceGeneration)?event.payload.presenceGeneration:null,
            at: Date.now()
          });
          if (event.payload && event.payload.availability) {
            tabAvailability.set(Number(readinessTabId), String(event.payload.availability));
          }
          refreshAllActionIndicators().catch(function () {});
        }
      }
      if (event.action === "INCOMING_DIALOG_DETECTED") markIncoming(event);
      if (event.action === "INCOMING_DIALOG_CLOSED") markIncomingDialogClosed(event);
      if (event.action === "CONNECT_CLICKED") alertOnConnect(event);
      if (event.action === "AUTO_ANSWER_BLOCKED" || event.action === "AUTO_ANSWER_AUTHORIZATION_BLOCKED") {
        mutateState(async function (state) {
          state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
          state.autoAnswerTelemetry.blocked = Number(state.autoAnswerTelemetry.blocked || 0) + 1;
          state.autoAnswerTelemetry.lastBlockedAt = event.timestamp;
          state.autoAnswerTelemetry.lastBlockedReasons = Array.isArray(event.payload && event.payload.blockedReasons)
            ? event.payload.blockedReasons.slice(0, 8)
            : [String(event.payload && (event.payload.reasonCode || event.payload.reason) || event.action)];
        }, "auto-answer-blocked").catch(function () {});
      }
      if (event.action === "ANSWER_FLOW_ROUTE_CONFIRMED") {
        mutateState(async function (state) {
          state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
          state.autoAnswerTelemetry.confirmations = Number(state.autoAnswerTelemetry.confirmations || 0) + 1;
          state.autoAnswerTelemetry.lastConfirmedAt = event.timestamp;
        }, "answer-flow-confirmed").catch(function () {});

      }
      if (event.action === "CONNECT_ROUTE_TIMEOUT") {
        mutateState(async function (state) {
          state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
          state.autoAnswerTelemetry.timeouts = Number(state.autoAnswerTelemetry.timeouts || 0) + 1;
        }, "connect-route-timeout").catch(function () {});
      }
      if (event.action === "CONNECT_ERROR") {
        mutateState(async function (state) {
          state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
          state.autoAnswerTelemetry.errors = Number(state.autoAnswerTelemetry.errors || 0) + 1;
          state.autoAnswerTelemetry.lastError = event.payload && event.payload.message || "CONNECT_ERROR";
        }, "connect-error").catch(function () {});
      }
      if (event.action === "AUTO_ANSWER_SKIPPED_UNVERIFIED_MODALITY") {
        mutateState(async function (state) {
          state.autoAnswerTelemetry = Object.assign({}, state.autoAnswerTelemetry || {});
          state.autoAnswerTelemetry.skipped = Number(state.autoAnswerTelemetry.skipped || 0) + 1;
        }, "auto-answer-skipped").catch(function () {});
      }
      if (event.action === "CALL_ROUTE_ENTERED" || event.action === "ANSWER_FLOW_ROUTE_CONFIRMED") {
        startCall(event);
      }
      if (event.action === "ANSWER_FLOW_ROUTE_CONFIRMED") {
        hotloadHeartbeat("answer-route-confirmed").catch(function() {});
      }
      if (event.action === "CALL_END_CLICKED") rememberCallEnd(event);
      if (event.action === "CALL_ROUTE_ENDED") {
        var seconds = event.payload && event.payload.platformSeconds;
        var endSignal = event.payload && event.payload.endSignal;
        var source = endSignal === "rating-stars-route" || endSignal === "rating-stars-confirmed" ? "rating-route" :
          (endSignal === "pagehide-fallback" ? "pagehide" : "route");
        closeCall(source, typeof seconds === "number" ? seconds : NaN, null);
      }
      return true;
    }
    if(message.type==="INCOMING_DIALOG_CLOSED"){
      markIncomingDialogClosed({
        timestamp: message.timestamp || iso(),
        payload: { attemptId: message.attemptId || null, reason: message.reason || "dialog-removed" }
      });
      return false;
    }
    if(message.type==="RECONCILE_PLATFORM_TELEMETRY"){
      reconcilePlatformTelemetry(message.trigger||"manual").then(function(){
        chrome.storage.local.get(["effectifState"],function(stored){
          sendResponse({ok:true,state:stored.effectifState||{}});
        });
      }).catch(function(error){sendResponse({ok:false,error:String(error)});});
      return true;
    }
    if (message.type === "EFFECTIF_TELEMETRY_STATS") {
      KhoraTelemetryDB.stats().then(function (stats) { sendResponse({ ok: true, stats: stats }); })
        .catch(function (error) { sendResponse({ ok: false, error: String(error) }); });
      return true;
    }
    if (message.type === "EFFECTIF_REFRESH_EXCHANGE_RATE") {
      refreshExchangeRate(message.reason || "manual").then(function (rate) { sendResponse({ ok: true, rate: rate }); })
        .catch(function (error) { sendResponse({ ok: false, error: String(error) }); });
      return true;
    }
    if (message.type === "EFFECTIF_EARNINGS_RANGE") {
      syncOfficialEarningsRange(message.period || "today").then(sendResponse)
        .catch(function (error) {
          record("PLATFORM_EARNINGS_RANGE_MESSAGE_ERROR",{period:message.period||"today",error:String(error)},"warn","popup");
          sendResponse({ ok: false, error: String(error) });
        });
      return true;
    }
    if (message.type === "EFFECTIF_EARNINGS_CHART") {
      syncEarningsChart(message.period || "currentMonth").then(sendResponse)
        .catch(function (error) {
          record("PLATFORM_EARNINGS_CHART_MESSAGE_ERROR",{period:message.period||"currentMonth",error:String(error)},"warn","popup");
          sendResponse({ ok: false, error: String(error) });
        });
      return true;
    }
    if (message.type === "EFFECTIF_TEST_SOUND") {
      chrome.storage.local.get(["effectifState"], function (stored) {
        var currentState = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
        if (hasActiveCall(currentState)) {
          record("ALERT_SOUND_TEST_BLOCKED_ACTIVE_CALL", {}, "warn", "popup");
          sendResponse({ ok: false, error: "No se reproducen tonos durante una llamada activa." });
          return;
        }
        playSound(message.volume).then(function () {
          record("ALERT_SOUND_TESTED", {}, "info", "popup"); sendResponse({ ok: true });
        }).catch(function (error) { sendResponse({ ok: false, error: String(error) }); });
      });
      return true;
    }
    if (message.type === "EFFECTIF_PLATFORM_SNAPSHOT") {
      savePlatformSnapshot(message, sender, sendResponse); return true;
    }
    if (message.type === "SIGNAL_PLATFORM_SCREENSHOT_REQUEST") {
      if (!sender.tab || !isAuthorizedCloudUrl(sender.tab.url || "")) { sendResponse({ ok: false, error: "Origen no autorizado" }); return false; }
      try { SignalPlatformScreenshot.request(message.reason || "content-hint").then(sendResponse).catch(function (error) { sendResponse({ ok: false, error: String(error) }); }); } catch (error) { sendResponse({ ok: false, error: String(error) }); }
      return true;
    }
    if (message.type === "SYNC_OFFICIAL_PLATFORM_DATA") { syncOfficialPlatformData().then(sendResponse).catch(function(error){record("PLATFORM_OFFICIAL_SYNC_ERROR",{url:OFFICIAL_STATS_URL,error:String(error)},"error","popup");sendResponse({ok:false,error:String(error)});}); return true; }
    if (message.type === "SIGNAL_EXTENSION_MICROPHONE_SET") {
      setExtensionMicrophoneMuted(message.muted, message.source || "ui").then(sendResponse).catch(function (error) {
        sendResponse({ ok: false, error: String(error), muted: !!message.muted, verified: false });
      });
      return true;
    }
    if (message.type === "SIGNAL_EXTENSION_MICROPHONE_KEYBOARD_FALLBACK") {
      requestKeyboardMicrophoneToggle(message.source || "keyboard-content-fallback")
        .then(sendResponse)
        .catch(function (error) { sendResponse({ ok: false, error: String(error), verified: false }); });
      return true;
    }
    if (message.type === "SIGNAL_EXTENSION_MICROPHONE_TOGGLE") {
      if (message.gesture) record("EXTENSION_MICROPHONE_GESTURE_TRIGGERED", {
        source: message.source || "unknown", gesture: String(message.gesture),
        holdMs: Number(message.holdMs || 0), tabId: sender && sender.tab ? sender.tab.id : null
      }, "info", "microphone");
      toggleExtensionMicrophoneMuted(message.source || "ui").then(sendResponse).catch(function (error) {
        chrome.storage.local.get(["effectifState"]).then(function(stored){
          var current=stored.effectifState||{};
          sendResponse({
            ok:false, error:String(error), verified:false,
            muted:typeof current.microphoneMuted==="boolean"?current.microphoneMuted:false,
            requestedMuted:typeof current.microphoneMuteRequested==="boolean"?current.microphoneMuteRequested:false
          });
        }).catch(function(){sendResponse({ok:false,error:String(error),verified:false,muted:false,requestedMuted:false});});
      });
      return true;
    }
    if (message.type === "EFFECTIF_END_CALL") {
      closeCall("manual", NaN, sendResponse); return true;
    }
     if(message.type==="SIGNAL_LIVE_CONSOLE_OPEN"){signalLiveConsoleOpen=true;sendResponse({ok:true});return false;}
    if(message.type==="SIGNAL_LIVE_CONSOLE_CLOSE"){signalLiveConsoleOpen=false;sendResponse({ok:true});return false;}
    if(message.type==="GET_SIGNAL_INTERPRETER_STATE"){
      var liveConsoleUrl=chrome.runtime.getURL(extensionResource("ui/live.html"));
      if(!sender || sender.id!==chrome.runtime.id || sender.url!==liveConsoleUrl){
        sendResponse({ok:false,reasonCode:"live-console-sender-required"});return false;
      }
      Promise.all([chrome.storage.local.get(["effectifState"]),loadSignalSessions(),readCaptionSession()]).then(function(results){
        var state=Object.assign(baseState(),results[0].effectifState||{}),data=results[1],
          active=data.sessions.find(function(s){return s.id===data.activeSessionId})||null,
          captionSession=results[2]||{rows:[],sourceTabId:null,callId:null};
        var sameSource=!!(active && validCaptionTabId(active.sourceTabId)!=null &&
          validCaptionTabId(active.sourceTabId)===validCaptionTabId(captionSession.sourceTabId));
        var sameCall=!state.callId || !captionSession.callId || String(state.callId)===String(captionSession.callId);
        var captionHistory=sameSource&&sameCall?(captionSession.rows||[])
          .filter(function(row){return row&&row.text&&row.source==="chrome-live-caption"})
          .slice(-200).map(function(row){return{
            id:String(row.id||""),text:String(row.text||"").slice(0,1500),
            language:String(row.language||"unknown"),speaker:"CLIENTE",
            timestamp:new Date(Number(row.at)||Date.now()).toISOString(),
            source:"chrome-live-caption",reason:"native-live-caption"
          }}):[];
        sendResponse({
          ok:true,groq:state.groqCapture||null,transcription:state.groqTranscript||null,
          sessions:data.sessions.map(function(s){return signalSessionCopy(s,false)}),
          activeSessionId:data.activeSessionId,transcript:active?active.segments.slice(-100):[],
          captionHistory:captionHistory,captionHistoryCallId:captionSession.callId||null,
          diagnostics:{runtimeStartedAt:state.telemetryHealth&&state.telemetryHealth.lastWriteAt||null,signalLiveConsoleOpen:signalLiveConsoleOpen}
        });
      }).catch(function(error){sendResponse({ok:false,error:String(error)})});return true;
    }
    if(message.type==="CLEAR_SIGNAL_INTERPRETER_TRANSCRIPT"){loadSignalSessions().then(async function(data){var id=message.sessionId||data.activeSessionId,s=data.sessions.find(function(x){return x.id===id});if(!s)throw new Error("Sesión no encontrada");await KhoraTelemetryDB.clearSignalSession(id);s.segments=[];s.segmentCount=0;return saveSignalSessions(data.sessions,id).then(function(){broadcastSignalEvent({type:"signal.transcript.clear",sessionId:id,timestamp:iso()});return{ok:true,session:signalSessionCopy(s,true)}})}).then(sendResponse).catch(function(error){sendResponse({ok:false,error:String(error)})});return true;}
    if(message.type==="SIGNAL_GROQ_CAPTURE_START"){startGroqCapture(message.sessionId||signalActiveSessionId,message.audioStreamId).then(sendResponse);return true;}
    if(message.type==="SIGNAL_GROQ_CAPTURE_STOP"){stopGroqCapture("live-ui").then(sendResponse);return true;}
    if(message.type==="EFFECTIF_START_TRANSCRIPTION" || message.type==="EFFECTIF_WORKER_PROBE" || message.type==="EFFECTIF_TEST_TRANSCRIPTION") {
      sendResponse({ ok: false, engine: null, configured: false, captionFresh: false, reasonCode: "transcription-temporarily-disabled" });
      return false;
    }
    if(message.type==="EFFECTIF_STOP_TRANSCRIPTION") { stopGroqCapture("effectif-control").then(sendResponse); return true; }
    if (message.type === "EFFECTIF_OPEN_SIDE_PANEL") {
      sendResponse({ ok: false, error: "Módulo reservado: no disponible en esta versión" }); return false;
    }
    if(message.type==="GET_OBSERVABILITY_CHECKPOINT"){chrome.storage.local.get(["effectifObservabilityUpdate","effectifObservabilityExport"],function(s){sendResponse({ok:true,update:s.effectifObservabilityUpdate||null,lastExport:s.effectifObservabilityExport||null,currentSequence:Number(s.effectifEventSequence||0)});});return true;}
    if (message.type === "EFFECTIF_GROQ_USAGE") {
      updateGroqUsage(message); sendResponse({ ok: true }); return false;
    }
    return false;
  });
  var networkRequests = new Map();
  var causalNetworkTrace=SignalMissedCallObservation.createNetworkTrace();
  var networkWindow = new Map();
  function networkKey(item){return [item.method||"GET",item.type||"other",item.url||"",String(item.statusCode||0)].join("|");}
  function noteNetworkActivity(item){
    var key=networkKey(item),current=networkWindow.get(key)||{method:item.method||"GET",type:item.type||"other",url:item.url||"",statusCode:Number(item.statusCode||0),count:0,totalDurationMs:0,maxDurationMs:0};
    current.count+=1; current.totalDurationMs+=Number(item.durationMs||0); current.maxDurationMs=Math.max(current.maxDurationMs,Number(item.durationMs||0)); networkWindow.set(key,current);
  }
  function flushNetworkActivity(){
    if(!networkWindow.size&&!causalNetworkTrace.hasData()&&!cachedConfig.observationEnabled)return;
    var entries=Array.from(networkWindow.values()).map(function(x){return Object.assign({},x,{avgDurationMs:x.count?Math.round(x.totalDurationMs/x.count):0});}).sort(function(a,b){return b.count-a.count||b.maxDurationMs-a.maxDurationMs;}).slice(0,120);
    networkWindow.clear();
    record("NETWORK_ACTIVITY_WINDOW",{windowSeconds:15,endpointCount:entries.length,endpoints:entries,networkTraceEnabled:!!(cachedConfig.observationEnabled&&cachedConfig.networkTelemetryEnabled),...causalNetworkTrace.take()},"info","webRequest");
  }

  async function markObservabilityBuildCheckpoint(reason, previousVersion) {
    try {
      var files=["manifest.json","background.js","content.js","offscreen.js","ui/popup.js","ui/popup.html","ui/popup.css","ui/time-format.js"];
      var texts=await Promise.all(files.map(function(file){return fetch(chrome.runtime.getURL(extensionResource(file)),{cache:"no-store"}).then(function(response){if(!response.ok)throw new Error("No se pudo leer "+file);return response.text();});}));
      var bytes=new TextEncoder().encode(texts.join("\n/* SIGNAL OBSERVABILITY BUILD BOUNDARY */\n"));
      var digest=await crypto.subtle.digest("SHA-256",bytes);
      var fingerprint=Array.from(new Uint8Array(digest)).map(function(x){return x.toString(16).padStart(2,"0");}).join("");
      var stored=await chrome.storage.local.get(["effectifObservabilityUpdate","effectifEventSequence"]),current=stored.effectifObservabilityUpdate||null;
      if(!current||current.codeFingerprint!==fingerprint||(reason==="update"&&current.updatedAt)){
        await chrome.storage.local.set({effectifObservabilityUpdate:{
          version:chrome.runtime.getManifest().version,updatedAt:iso(),previousVersion:previousVersion||current&&current.version||null,
          reason:reason||"code-fingerprint-change",eventSequence:Number(stored.effectifEventSequence||0),codeFingerprint:fingerprint
        }});
      }
    }catch(error){record("OBSERVABILITY_CHECKPOINT_ERROR",{message:String(error)},"warn","runtime");}
  }
  chrome.runtime.onUpdateAvailable.addListener(function(details){
    coordinateUpdateAvailability(details).catch(function(error){
      record("HOTLOAD_UPDATE_COORDINATOR_ERROR", { availableVersion: details && details.version || null, error: String(error) }, "error", "runtime");
    });
  });
  chrome.runtime.onInstalled.addListener(function(details){
    chrome.storage.local.get(["effectifState"]).then(async function (stored) {
      var priorState = normalizeStateShape(Object.assign(baseState(), stored.effectifState || {}));
      var cloudTabs = await chrome.tabs.query({ url: [AUTHORIZED_ORIGIN + "/*"] }).catch(function (error) {
        record("HOTLOAD_INSTALL_CALL_ROUTE_VERIFY_ERROR", { error: String(error) }, "warn", "runtime");
        return null;
      });
      var callRoutePresent = !Array.isArray(cloudTabs) ||
        cloudTabs.some(function (tab) { return !!(tab && isCloudCallUrl(tab.url)); });
      var protectedCall = hasProtectedCallContext(priorState) || callRoutePresent;
      record("EXTENSION_VERSION_BOUNDARY", Object.assign({
        currentVersion: chrome.runtime.getManifest().version,
        previousVersion: details && details.previousVersion || null,
        reason: details && details.reason || "installed",
        contract: "version-changes-with-development",
        hotLoadTransaction: protectedCall ? "preserve-call-and-defer-page-hotload" : "safe-boundary"
      }, protectedCall ? {
        activeCallId: priorState.callId || null,
        activeCallSourceTabId: priorState.callSourceTabId || null,
        pendingIncoming: hasPendingCallContext(priorState),
        callRoutePresent: callRoutePresent
      } : {}), "info", "runtime");
      if (protectedCall) {
        if (stored && stored.effectifState) {
          priorState.hotLoadUpdate = Object.assign({}, priorState.hotLoadUpdate || {}, {
            schema: HOTLOAD_SCHEMA, phase: "deferred-protected-call",
            deferredForCallId: protectedCallReference(priorState),
            currentVersion: chrome.runtime.getManifest().version
          });
          await chrome.storage.local.set({ effectifState: cloneStateForStorage(priorState) });
        }
        record("HOTLOAD_INSTALL_BOUNDARY_PROTECTED_CALL_DEFERRED", {
          callId: protectedCallReference(priorState), callRoutePresent: callRoutePresent,
          currentVersion: chrome.runtime.getManifest().version,
          action: "no-offscreen-close-no-page-injection-no-microphone-command"
        }, "warn", "runtime");
        return null;
      }
      chrome.offscreen.closeDocument().catch(function(){});
      return initialize().then(function () { return hotloadExistingCloudTabs("onInstalled"); }).then(function () { return hotloadExistingWebTabs("onInstalled"); });
    }).then(function () {
      return refreshAllActionIndicators().catch(function(error){
        record("ACTION_INDICATOR_INSTALL_REFRESH_ERROR",{error:String(error)},"warn","action");
      }).then(function () {
      try { SignalObservationSync.start(); } catch (_) {}
      SignalObservationSync.flush("startup").catch(function(error){ record("OBSERVATION_SYNC_STARTUP_ERROR",{error:String(error)},"warn","background"); });
    });
    }).catch(function(error){console.error("[SIGNAL-INTERPRETER] INIT_ERROR",error);});
    checkMicrophoneCommandShortcut("onInstalled");
    markObservabilityBuildCheckpoint(details&&details.reason||"installed",details&&details.previousVersion).catch(function(){});
    chrome.alarms.create("effectif-exchange-rate",{delayInMinutes:0.1,periodInMinutes:60});
    chrome.alarms.create("effectif-official-sync",{delayInMinutes:5,periodInMinutes:60});
    chrome.alarms.create("effectif-telemetry-maintenance",{delayInMinutes:1,periodInMinutes:60});
    chrome.alarms.create("effectif-platform-reconcile",{delayInMinutes:0.1,periodInMinutes:0.5});
  try { SignalPlatformScreenshot.start(); } catch (error) { record("PLATFORM_SCREENSHOT_START_ERROR",{error:String(error)},"warn","platform-screenshot"); }
    chrome.alarms.create("signal-observation-sync",{delayInMinutes:1,periodInMinutes:1});
    chrome.alarms.create("signal-network-window",{delayInMinutes:0.25,periodInMinutes:0.25});
    refreshExchangeRate("installed").catch(function(){});
    if(details&&details.reason==="update"&&/^0\.4\./.test(String(details.previousVersion||"")))record("V050_TRANSCRIPTION_MIGRATION_ENABLED",{previousVersion:details.previousVersion,platformAudioAccess:true}, "info","background");
  });
  chrome.runtime.onStartup.addListener(function(){
    try { SignalPlatformScreenshot.start(); } catch (error) { record("PLATFORM_SCREENSHOT_START_ERROR",{error:String(error)},"warn","platform-screenshot"); }
    refreshAllActionIndicators().catch(function () {});
    record("EXTENSION_RUNTIME_STARTED",{manifestVersion:chrome.runtime.getManifest().version},"info","runtime");
    checkMicrophoneCommandShortcut("onStartup");
    hotloadExistingCloudTabs("onStartup").catch(function(error){ record("HOTLOAD_EXISTING_TABS_STARTUP_ERROR",{error:String(error)},"warn","runtime"); });
    markObservabilityBuildCheckpoint("startup").catch(function(){});
    reconcilePlatformTelemetry("runtime-startup").catch(function(error){
      record("PLATFORM_TELEMETRY_RECONCILE_ERROR",{trigger:"runtime-startup",error:String(error)},"warn","background");
    });
  });
  chrome.runtime.onSuspend.addListener(function(){log("info","EXTENSION_RUNTIME_SUSPENDING",{pendingNetworkRequests:networkRequests?networkRequests.size:0});});
  SignalCaptionLab.restore().catch(function(){});
  initialize().then(function(){
    return refreshAllActionIndicators().catch(function(error){
      record("ACTION_INDICATOR_STARTUP_REFRESH_ERROR",{error:String(error)},"warn","action");
    }).then(function(){
      try{SignalObservationSync.start()}catch(_){};
      missedCallMonitor.start().then(function(){return missedCallMonitor.probe();}).catch(function(){record("MC_WATCHDOG_ERROR",{observerState:"INDETERMINATE"},"warn","background");});
      SignalObservationSync.flush("startup").catch(function(error){ record("OBSERVATION_SYNC_STARTUP_ERROR",{error:String(error)},"warn","background"); });
      return setCaptionPreviewForActiveCall(false,"native-only-startup").then(function(){return recoverAfterRuntimeBoundary("runtime-start");}).catch(function(error){record("HOTLOAD_RUNTIME_RECOVERY_ERROR",{error:String(error)}, "warn","runtime");}).then(function(){ return hotloadExistingCloudTabs("runtime-start"); }).then(function(){ return hotloadExistingWebTabs("runtime-start"); }).catch(function(error){record("HOTLOAD_EXISTING_TABS_RUNTIME_ERROR",{error:String(error)},"warn","runtime");});
    });
  }).catch(function(error){console.error("[SIGNAL-INTERPRETER] INIT_ERROR",error);});
  checkMicrophoneCommandShortcut("runtime-start");
  markObservabilityBuildCheckpoint("runtime-start").catch(function(){});
  chrome.alarms.create("effectif-exchange-rate",{delayInMinutes:0.1,periodInMinutes:60});
  chrome.alarms.create("effectif-official-sync",{delayInMinutes:5,periodInMinutes:60});
  chrome.alarms.create("effectif-telemetry-maintenance",{delayInMinutes:1,periodInMinutes:60});
  chrome.alarms.create("effectif-platform-reconcile",{delayInMinutes:0.1,periodInMinutes:0.5});
  chrome.alarms.create("signal-network-window",{delayInMinutes:0.25,periodInMinutes:0.25});
  refreshExchangeRate("startup").catch(function(){});
  chrome.alarms.onAlarm.addListener(function(alarm){
    if(!alarm)return;
    if(alarm.name===missedCallMonitor.alarm){missedCallMonitor.probe().then(sampleMeta,sampleMeta);scanAutoAnswerPreparation("coverage-watchdog").catch(function(){});return;}
    if(alarm.name==="signal-network-window"){flushNetworkActivity();hotloadHeartbeat("alarm").catch(function(error){record("HOTLOAD_HEARTBEAT_ERROR",{error:String(error)}, "warn","runtime");});return;}
    if(alarm.name==="signal-observation-sync"||alarm.name==="signal-observation-sync-retry"){
      SignalObservationSync.flushAutomatic("alarm").then(function(result){
        if(result && result.ok===false) record("OBSERVATION_SYNC_RETRY_SCHEDULED",{retryMs:result.retryMs||null,error:result.error||null,sequence:result.sequence||null},"warn","background");
      }).catch(function(error){record("OBSERVATION_SYNC_ALARM_ERROR",{error:String(error)},"warn","background");});
      return;
    }
    if(alarm.name==="effectif-exchange-rate"){refreshExchangeRate("alarm").catch(function(){});return;}
    if(alarm.name==="effectif-official-sync"){
      record("PLATFORM_OFFICIAL_HOURLY_SYNC_STARTED",{trigger:"hourly"}, "info","background");
      syncOfficialPlatformDataScheduled().then(function(result){
        if(result && result.skipped==="no-authenticated-cloud-tab"){
          record("PLATFORM_OFFICIAL_HOURLY_SYNC_SKIPPED",{
            trigger:"hourly",reasonCode:"CLOUD_TAB_UNAVAILABLE",
            policy:"no-tab-create-no-navigation-no-reload; retry-next-hour"
          },"info","background");
          return;
        }
        var summary=result&&result.snapshot&&result.snapshot.summary||{};
        record("PLATFORM_OFFICIAL_HOURLY_SYNC_COMPLETED",{
          trigger:"hourly",method:result&&result.method||null,earned:summary.earned||null,callCount:summary.callCount||null,callLength:summary.callLength||null
        },"info","background");
      }).catch(function(error){
        record("PLATFORM_OFFICIAL_HOURLY_SYNC_ERROR",{trigger:"hourly",error:String(error)},"warn","background");
      });
      return;
    }
    if(alarm.name==="effectif-platform-reconcile"){
      reconcilePlatformTelemetry("alarm").catch(function(error){
        record("PLATFORM_TELEMETRY_RECONCILE_ERROR",{trigger:"alarm",error:String(error)},"warn","background");
      });
      return;
    }
    if(alarm.name==="effectif-telemetry-maintenance"){
      chrome.storage.local.get(["effectifConfig"],async function(stored){
        var config=Object.assign({},DEFAULT_CONFIG,stored.effectifConfig||{});
        try{var pruned=await KhoraTelemetryDB.prune({retentionDays:config.telemetryRetentionDays,maxEvents:config.telemetryMaxEvents}),stats=await KhoraTelemetryDB.stats(),health=Object.assign({},(await chrome.storage.local.get(["effectifTelemetryHealth"])).effectifTelemetryHealth||{},{lastMaintenanceAt:iso(),stats:stats});await chrome.storage.local.set({effectifTelemetryHealth:health});record("TELEMETRY_MAINTENANCE",{pruned:pruned,stats:stats},"info","background");}catch(error){record("TELEMETRY_MAINTENANCE_ERROR",{message:String(error)},"error","background");}
      });
      return;
    }
    if(alarm.name!=="effectif-pending-call")return;
    mutateState(async function(state){
      if(!state.pendingCall||state.callId)return;      var clickedAt=state.pendingCall.clickedAt||(state.lastConnectAt&&Math.abs(Date.parse(state.lastConnectAt)-Date.parse(state.pendingCall.detectedAt))<=2000?state.lastConnectAt:null);
      if (clickedAt) {
        var failedConnect = state.pendingCall;
        state.pendingCall = null;
        record("CONNECT_FLOW_FAILED_NO_CALL_ROUTE", {
          attemptId: failedConnect.attemptId || null,
          pendingId: failedConnect.id || null,
          tabId: failedConnect.tabId || null,
          detectedAt: failedConnect.detectedAt || null,
          clickedAt: failedConnect.clickedAt || clickedAt,
          dialogClosedAt: failedConnect.closedAt || null,
          classifiedAt: iso(),
          reason: "connect_clicked_no_call_route"
        }, "warn", "alarm");
        return;
      }
      if (!state.pendingCall.closedAt && Date.now() - Date.parse(state.pendingCall.detectedAt || iso()) < 60000) {
        chrome.alarms.create("effectif-pending-call", { when: Date.now() + 5000 });
        return;
      }
      var missed = {
        id: state.pendingCall.id || uid(),
        attemptId: state.pendingCall.attemptId || null,
        tabId: state.pendingCall.tabId || null,
        detectedAt: state.pendingCall.detectedAt,
        clickedAt: null,
        closedAt: state.pendingCall.closedAt || null,
        classifiedAt: iso(),
        modality: state.pendingCall.modality || "OPI",
        connectFound: state.pendingCall.connectFound === true,
        connectDisabled: state.pendingCall.connectDisabled === true,
        status: "missed",
        reason: state.pendingCall.closedAt ? "dialog_closed_without_connect" : "dialog_timeout"
      };
      // An unconfirmed attempt is diagnostic evidence, never an official missed call.
      missed.status="unconfirmed";
      state.pendingCall = null;
      record("INCOMING_ATTEMPT_UNCONFIRMED", missed, "warn", "alarm");
    }).then(function () {
      return applyPendingHotloadAfterCall("pending-call-resolved");
    }).catch(function (error) {
      record("HOTLOAD_PENDING_CALL_RELEASE_ERROR", { error: String(error) }, "warn", "runtime");
    });
  });
  function sanitizedRequestUrl(raw) {
    try {
      var url = new URL(raw);
      return url.origin + url.pathname
        .replace(/\/call\/[^/]+/g, "/call/<ID>")
        .replace(/\/profile\/[^/]+/g, "/profile/<ID>")
        .slice(0, 500);
    } catch (_) { return "[INVALID_URL]"; }
  }
  chrome.webRequest.onBeforeRequest.addListener(function (details) {
    if (!cachedConfig.observationEnabled || !cachedConfig.networkTelemetryEnabled) return;
    causalNetworkTrace.start(details);
    var initiator = "";
    try { initiator = new URL(details.initiator || "").origin; } catch (_) {}
    networkRequests.set(details.requestId, {
      at: Date.now(),
      method: details.method,
      type: details.type,
      url: sanitizedRequestUrl(details.url),
      tabId: details.tabId,
      frameId: Number(details.frameId),
      parentFrameId: Number(details.parentFrameId),
      initiator: initiator,
      requestBodyObserved: false,
      privacy: "request-body-and-headers-not-captured"
    });
    if (networkRequests.size > 5000) networkRequests.delete(networkRequests.keys().next().value);
  }, { urls: ["https://app.cloudinterpreter.com/*"] });
  var autoAnswerBootstrapAt = new Map();
  function bootstrapAutoAnswerForTab(tabId, trigger) {
    if (!cachedConfig.autoAnswerEnabled || !Number.isInteger(tabId) || tabId < 0) return;
    var now = Date.now();
    var previous = Number(autoAnswerBootstrapAt.get(tabId) || 0);
    if (now - previous < 3000) return;
    autoAnswerBootstrapAt.set(tabId, now);
    var bootstrapMonoMs=performance.now(),bootstrapRef=crypto.randomUUID();
    record("AUTO_ANSWER_BOOTSTRAP_REQUESTED", { tabId: tabId, trigger: trigger || "unknown", bootstrapRef,bootstrapMonoMs,bootstrapWorkerOriginMs:performance.timeOrigin }, "info", "background");
    runExtensionScript({ target: { tabId: tabId }, files: ["content.js"], world: "ISOLATED" }).then(function () {
      record("AUTO_ANSWER_BOOTSTRAP_INJECTED", { tabId: tabId, trigger: trigger || "unknown",bootstrapRef,bootstrapMonoMs,bootstrapWorkerOriginMs:performance.timeOrigin,bootstrapElapsedMs:performance.now()-bootstrapMonoMs }, "info", "background");
    }).catch(function (error) {
      record("AUTO_ANSWER_BOOTSTRAP_INJECTION_ERROR", { tabId: tabId, trigger: trigger || "unknown",bootstrapRef,bootstrapMonoMs,bootstrapWorkerOriginMs:performance.timeOrigin,bootstrapElapsedMs:performance.now()-bootstrapMonoMs, error: String(error) }, "warn", "background");
    });
  }
  chrome.webRequest.onBeforeRequest.addListener(function (details) {
    try {
      var ringPath = new URL(details.url).pathname;
      if (/\/ring\.mp3$/i.test(ringPath) && cachedConfig.autoAnswerEnabled) {
        bootstrapAutoAnswerForTab(Number(details.tabId), "ring.mp3-start");
      }
    } catch (_) {}
  }, { urls: ["https://app.cloudinterpreter.com/*"] });
  chrome.webRequest.onCompleted.addListener(function (details) {
    if(cachedConfig.observationEnabled&&cachedConfig.networkTelemetryEnabled)causalNetworkTrace.finish(details);
    var started = networkRequests.get(details.requestId); networkRequests.delete(details.requestId);
    if (!started) return;
    var durationMs = Math.max(0, Date.now() - started.at);
    noteNetworkActivity({
      method:started.method,type:started.type,url:started.url,statusCode:details.statusCode,durationMs:durationMs,
      frameId:started.frameId,parentFrameId:started.parentFrameId,initiator:started.initiator
    });
    try {
      var requestPath = new URL(details.url).pathname;
      if (/\/ring\.mp3$/i.test(requestPath) && (details.statusCode === 200 || details.statusCode === 206)) {
        record("INCOMING_RING_SIGNAL", { tabId: started.tabId, statusCode: details.statusCode, durationMs: durationMs, signal: "ring.mp3" }, "info", "webRequest");
        bootstrapAutoAnswerForTab(Number(started.tabId), "ring.mp3-completed");
      }
    } catch (error) {
      record("INCOMING_RING_SIGNAL_ERROR", { error: String(error) }, "warn", "background");
    }
    if(details.statusCode>=400)record("NETWORK_REQUEST_ERROR",{method:started.method,type:started.type,url:started.url,tabId:started.tabId,statusCode:details.statusCode,durationMs:Math.max(0,Date.now()-started.at)},"warn","webRequest");
  }, { urls: ["https://app.cloudinterpreter.com/*"] });
  chrome.webRequest.onErrorOccurred.addListener(function (details) {
    if(cachedConfig.observationEnabled&&cachedConfig.networkTelemetryEnabled)causalNetworkTrace.finish(details,true);
    var started = networkRequests.get(details.requestId); networkRequests.delete(details.requestId);
    if (!started) return;
    record("NETWORK_REQUEST_ERROR",{
      method:started.method,type:started.type,url:started.url,tabId:started.tabId,
      frameId:started.frameId,parentFrameId:started.parentFrameId,initiator:started.initiator,
      error:details.error,durationMs:Math.max(0,Date.now()-started.at),
      privacy:"request-body-and-headers-not-captured"
    },"warn","webRequest");
  }, { urls: ["https://app.cloudinterpreter.com/*"] });
  chrome.tabs.onUpdated.addListener(function(tabId,change,tab){
    if(change && (change.url || change.status==="complete") && preparedProfileTab(tab))
      prepareAutoAnswerRuntimeForTab(tabId,"profile-navigation").catch(function(){});
  });
  chrome.windows.onRemoved.addListener(function () {});
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === "local" && (changes.effectifConfig || changes.signalPresenceGuard)) refreshAllActionIndicators().catch(function () {});
    if (area === "local") {
      var policyChange=changes.effectifConfig, armChange=changes.signalPresenceGuard;
      var before=armChange&&armChange.oldValue||{},after=armChange&&armChange.newValue||{};
      if ((policyChange && policyChange.newValue && policyChange.newValue.autoAnswerEnabled===true &&
          (!policyChange.oldValue || policyChange.oldValue.autoAnswerEnabled!==true)) ||
          (armChange && after.armed===true && (before.armed!==true || before.generation!==after.generation))) {
        Promise.resolve().then(function(){return scanAutoAnswerPreparation("operator-arm");}).catch(function(){});
      }
    }
    if (area !== "local" || !changes.effectifConfig) return;
    var previousConfig = Object.assign({}, DEFAULT_CONFIG, changes.effectifConfig.oldValue || {});
    cachedConfig = Object.assign({}, DEFAULT_CONFIG, changes.effectifConfig.newValue || {});
    var wasEnabled = previousConfig.liveCaptionOverlayEnabled !== false;
    var isEnabled = cachedConfig.liveCaptionOverlayEnabled !== false;
    var wasInterpreterEnabled = previousConfig.liveCaptionInterpreterEnabled !== false;
    var isInterpreterEnabled = cachedConfig.liveCaptionInterpreterEnabled !== false;
    var wasBilingualTabEnabled = previousConfig.liveCaptionBilingualTabEnabled !== false;
    var isBilingualTabEnabled = cachedConfig.liveCaptionBilingualTabEnabled !== false;
    if (wasEnabled === isEnabled && wasInterpreterEnabled === isInterpreterEnabled &&
        wasBilingualTabEnabled === isBilingualTabEnabled) return;
    if (!isEnabled) {
      try { SignalCaptionBridge.stop(); } catch (_) {}
      setCaptionPreviewForActiveCall(false, "preference-disabled").catch(function () {});
      return;
    }
    chrome.storage.local.get(["effectifState"]).then(function (stored) {
      var state = normalizeHotloadState(normalizeStateShape(Object.assign(baseState(), stored.effectifState || {})));
      if (!hasActiveCall(state) || state.callSourceTabId == null) return;
      if (!wasEnabled && isEnabled) SignalCaptionBridge.start(state.callSourceTabId, state.callId);
      setCaptionPreviewForActiveCall(!SignalCaptionBridge.isFresh(4500),
        wasInterpreterEnabled !== isInterpreterEnabled ? "interpreter-preview-preference-changed" :
          (wasBilingualTabEnabled !== isBilingualTabEnabled ? "bilingual-tab-preview-preference-changed" : "preference-enabled"))
        .catch(function () {});
    }).catch(function (error) {
      record("SIGNAL_CAPTION_PREFERENCE_RECOVERY_ERROR", {
        errorType: String(error && error.name || "Error").slice(0, 80)
      }, "warn", "caption");
    });
  });

// SI_INCOMING_ROUTE_NOTICE_BEGIN
  function installIncomingRouteNotice(api, dependencies) {
    // Independent of presence, offer detection, authorization, click and call audio.
    if (!api.storage || !api.storage.session || !api.tabs || !api.tabs.onUpdated ||
        !api.runtime || !api.runtime.onMessage || !api.scripting) return null;
    const key = "signalIncomingRouteNoticeV1";
    const now = dependencies.now || Date.now;
    const uuid = dependencies.uuid || (() => crypto.randomUUID());
    const report = dependencies.report || (() => {});
    const origin = "https://app.cloudinterpreter.com";
    const session = api.storage.session;
    const maxAge = 10000;
    let writes = Promise.resolve();
    let notificationsBound = false; const nativeShown = new Set(), nativePending = new Set();
    function routeId(raw) {
      try {
        const u = new URL(raw);
        if (u.origin !== origin || u.username || u.password) return null;
        const m = /^\/call\/([^/?#]+)\/?$/.exec(u.pathname);
        return m && m[1].length <= 256 ? m[1] : null;
      } catch (_) { return null; }
    }
    function serialize(fn) {
      const next = writes.then(fn, fn);
      writes = next.catch(() => {});
      return next;
    }
    async function read() {
      const value = (await session.get(key))[key];
      return value && typeof value === "object" ? value : { recent: [], active: null };
    }
    async function liveTab(notice) {
      if (!notice || !Number.isInteger(notice.tabId) || now() >= notice.expiresAt) return null;
      try {
        const tab = await api.tabs.get(notice.tabId);
        if (!tab || tab.id !== notice.tabId || routeId(tab.url) !== notice.callId ||
            (tab.pendingUrl && routeId(tab.pendingUrl) !== notice.callId)) return null;
        return tab;
      } catch (_) { return null; }
    }
    function renderNotice(token, expiresAt) {
      // Runs only in the top-level isolated world. No page text, audio or call ID.
      if (Date.now() >= expiresAt || !document.documentElement) return false;
      const prev = globalThis.__siIncomingRouteNotice;
      if (prev && prev.token === token) return prev.host.isConnected && (typeof prev.refresh!=="function" || prev.refresh());
      if (prev && typeof prev.dismiss==="function") prev.dismiss();
      else if (prev && prev.host.isConnected) prev.host.remove();
      const parent = document.fullscreenElement || document.documentElement;
      if (!parent || /^(VIDEO|IFRAME|IMG|OBJECT|EMBED|CANVAS)$/.test(parent.tagName)) return false;
      const host = document.createElement("div");
      host.setAttribute("data-signal-incoming-notice", "");
      for (const [name, value] of Object.entries({
        all:"initial", position:"fixed", top:"18px", right:"18px", width:"min(310px, calc(100vw - 36px))",
        "z-index":"2147483647", "pointer-events":"none", display:"block", visibility:"visible", opacity:"0"
      })) host.style.setProperty(name, value, "important");
      const root = host.attachShadow({mode:"closed"});
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-label","Llamada entrante. Ir a la pestaña de la llamada");
      for (const [name, value] of Object.entries({
        all:"initial", display:"flex", "box-sizing":"border-box", width:"100%", padding:"15px 18px",
        "align-items":"center", gap:"12px", background:"#12392b", color:"#f1fff7", border:"1px solid #5bcf91",
        "border-radius":"14px", "box-shadow":"0 8px 28px rgba(0,0,0,.28)", cursor:"pointer",
        "pointer-events":"auto", font:"600 15px system-ui, sans-serif", "text-align":"left"
      })) button.style.setProperty(name,value);
      const icon = document.createElement("span");
      icon.textContent = "☎";
      icon.setAttribute("aria-hidden","true");
      icon.style.setProperty("font-size","26px");
      icon.style.setProperty("color","#83e7ac");
      const body = document.createElement("span");
      const heading = document.createElement("strong");
      heading.textContent = "LLAMADA ENTRANTE";
      heading.style.setProperty("display","block");
      heading.style.setProperty("letter-spacing",".3px");
      const detail = document.createElement("span");
      detail.textContent = "Ir a la llamada";
      detail.style.setProperty("display","block");
      detail.style.setProperty("font","400 12px system-ui, sans-serif");
      detail.style.setProperty("color","#b6e6ca");
      detail.style.setProperty("margin-top","4px");
      body.append(heading,detail); button.append(icon,body); root.append(button); parent.append(host);
      let stopped = false, frame = 0, expiry = 0, mutation = null, resize = null;
      let animations = [], previous = null, observed = new Set(), lastGeometry = null;
      const protectedIds = ["signal-interpreter-earnings-overlay", "signal-interpreter-call-mic-reminder",
        "signal-interpreter-quick-autoanswer-widget", "__SIGNAL_INTERPRETER_SCREENSHOT_PRIVACY_MASK__"];
      const portal = location.origin === "https://app.cloudinterpreter.com";
      const nativeSelector = "button,[role=button],input,select,textarea,a[href],[contenteditable=true],[role=dialog],[role=timer],time,[data-testid*=timer i]";
      const viewport = () => {
        const v = window.visualViewport;
        return v ? {left:v.offsetLeft,top:v.offsetTop,right:v.offsetLeft+v.width,bottom:v.offsetTop+v.height} :
          {left:0,top:0,right:document.documentElement.clientWidth,bottom:document.documentElement.clientHeight};
      };
      const box = e => {
        const r=e.getBoundingClientRect();
        return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};
      };
      const intersects = (a,b,gap=6) => a.left < b.right+gap && a.right > b.left-gap &&
        a.top < b.bottom+gap && a.bottom > b.top-gap;
      const fits = (r,v) => r.left >= v.left && r.top >= v.top && r.right <= v.right+.5 && r.bottom <= v.bottom+.5;
      function obstacles(v) {
        const nodes=protectedIds.map(id=>document.getElementById(id)).filter(Boolean);
        if(portal) {
          const controls=document.querySelectorAll(nativeSelector);
          // A dense/unfamiliar surface is not a reason to cover controls.
          if(controls.length>240) return null;
          nodes.push(...controls);
        }
        const unique=[...new Set(nodes)].filter(n=>n!==host && !host.contains(n));
        if(resize) {
          const next=new Set(unique);
          for(const n of observed) if(!next.has(n)) resize.unobserve(n);
          for(const n of next) if(!observed.has(n)) resize.observe(n);
          observed=next;
        }
        const result=[];
        for(const n of unique) {
          const style=getComputedStyle(n);
          if(style.display==="none"||style.visibility==="hidden"||style.visibility==="collapse") continue;
          const r=box(n);
          if(r.width>0&&r.height>0&&intersects(r,v,0)) result.push(r);
        }
        return result;
      }
      function stopAnimations() {
        for(const a of animations) if(a && typeof a.cancel==="function") a.cancel();
        animations=[];
      }
      function dismiss() {
        if(stopped) return;
        stopped=true; stopAnimations();
        if(frame) cancelAnimationFrame(frame);
        if(expiry) clearTimeout(expiry);
        if(mutation) mutation.disconnect();
        if(resize) resize.disconnect();
        window.removeEventListener("resize",schedule);
        window.removeEventListener("scroll",schedule,true);
        document.removeEventListener("fullscreenchange",schedule);
        document.removeEventListener("transitionend",schedule,true);
        if(window.visualViewport) {
          window.visualViewport.removeEventListener("resize",schedule);
          window.visualViewport.removeEventListener("scroll",schedule);
        }
        if(host.isConnected) host.remove();
      }
      function reposition(initial=false) {
        if(stopped||!host.isConnected||Date.now()>=expiresAt) { dismiss(); return false; }
        if((document.fullscreenElement||document.documentElement)!==parent) return false;
        const v=viewport(), protectedRects=obstacles(v), measured=box(host);
        if(!protectedRects||measured.width<=0||measured.height<=0) return false;
        const geometry=JSON.stringify([v,measured.width,measured.height,protectedRects]);
        if(lastGeometry!==null && geometry!==lastGeometry) stopAnimations();
        lastGeometry=geometry;
        const w=measured.width,h=measured.height,margin=18;
        const at=(x,y)=>({left:x,top:y,right:x+w,bottom:y+h,width:w,height:h});
        const safe=r=>fits(r,v)&&protectedRects.every(p=>!intersects(r,p));
        const options=[
          at(v.right-w-margin,v.top+margin),at(v.left+margin,v.top+margin),
          at(v.left+margin,v.bottom-h-margin),at(v.right-w-margin,v.bottom-h-margin),
          at(v.left+margin,(v.top+v.bottom-h)/2),at(v.right-w-margin,(v.top+v.bottom-h)/2)
        ];
        if(previous) options.unshift(at(previous.left,previous.top));
        for(const next of options) {
          if(!safe(next)) continue;
          if(!previous||previous.left!==next.left||previous.top!==next.top) stopAnimations();
          host.style.setProperty("left",next.left+"px","important");
          host.style.setProperty("top",next.top+"px","important");
          host.style.setProperty("right","auto","important");
          host.style.setProperty("bottom","auto","important");
          // Fixed descendants of transformed/fullscreen ancestors may not use viewport coordinates.
          const actual=box(host);
          if(!safe(actual)) continue;
          previous=actual;
          host.style.setProperty("opacity","1","important");
          if(initial && !(typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches) &&
              typeof button.animate==="function") {
            try {
              // Never sweep across a protected control. Preserve right-to-left motion where safe.
              const fullSweep={...actual,right:v.right};
              const smallSweep={...actual,right:actual.right+12};
              const shift=safe(fullSweep)?"calc(100% + 22px)":safe(smallSweep)?"12px":"0px";
              animations.push(button.animate([{transform:"translateX("+shift+")",opacity:.2},{transform:"translateX(0)",opacity:1}],
                {duration:300,easing:"cubic-bezier(.22,.61,.36,1)",fill:"none"}));
              animations.push(button.animate([{transform:"scale(1)"},{transform:"scale(.98)"},{transform:"scale(1)"}],
                {duration:1500,delay:350,iterations:3,easing:"ease-in-out"}));
            } catch(_) {}
          }
          return true;
        }
        return false;
      }
      function unavailable() {
        dismiss();
        try { chrome.runtime.sendMessage({type:"SIGNAL_INCOMING_ROUTE_NOTICE_VISUAL_UNAVAILABLE",token}).catch(()=>{}); } catch(_) {}
      }
      function schedule() {
        if(stopped||frame) return;
        frame=requestAnimationFrame(()=>{
          frame=0;
          // Reposition cancels an in-flight entrance only when geometry changes.
          if(!reposition()) unavailable();
        });
      }
      globalThis.__siIncomingRouteNotice = {token,host,dismiss,refresh:()=>{
        if(stopped||!host.isConnected) return false;
        if(reposition()) return true;
        dismiss(); return false;
      }};
      if(typeof ResizeObserver==="function") resize=new ResizeObserver(schedule);
      if(!reposition(true)) { dismiss(); return false; }
      if(resize) resize.observe(host);
      if(typeof MutationObserver==="function") {
        mutation=new MutationObserver(records=>{
          if(records.some(r=>r.target!==host&&!host.contains(r.target))) schedule();
        });
        mutation.observe(document.documentElement,{childList:true,subtree:true,attributes:true,
          attributeFilter:["style","class","hidden","aria-hidden"]});
      }
      window.addEventListener("resize",schedule);
      window.addEventListener("scroll",schedule,true);
      document.addEventListener("fullscreenchange",schedule);
      document.addEventListener("transitionend",schedule,true);
      if(window.visualViewport) {
        window.visualViewport.addEventListener("resize",schedule);
        window.visualViewport.addEventListener("scroll",schedule);
      }
      button.addEventListener("click", event => {
        if (!event.isTrusted || Date.now() >= expiresAt) return;
        event.preventDefault(); event.stopPropagation();
        dismiss();
        try { chrome.runtime.sendMessage({type:"SIGNAL_INCOMING_ROUTE_NOTICE_FOCUS",token}).catch(()=>{}); } catch (_) {}
      });
      expiry=setTimeout(dismiss,Math.max(0,expiresAt-Date.now()));
      return true;
    }
    function dismissNotice(token) {
      const entry=globalThis.__siIncomingRouteNotice;
      if(entry && entry.token===token) {
        if(typeof entry.dismiss==="function") entry.dismiss();
        else if(entry.host.isConnected) entry.host.remove();
      }
      return true;
    }
    async function currentNotice(notice) {
      if (!await liveTab(notice)) return false;
      const active=(await read()).active;
      return !!active && active.token===notice.token && now()<notice.expiresAt;
    }
    async function nativeFallback(notice) {
      if (!api.notifications || !api.notifications.create || !api.permissions ||
          !await api.permissions.contains({permissions:["notifications"]})) return false;
      if (!await currentNotice(notice)) return false;
      if(nativeShown.has(notice.token)) return true;
      if(nativePending.has(notice.token)) return false;
      nativePending.add(notice.token); bindNotifications();
      const expiry=setTimeout(() => {
        clearNative(notice);nativeShown.delete(notice.token);nativePending.delete(notice.token);
      },Math.max(0,notice.expiresAt-now()));
      try {
        await api.notifications.create("si-incoming-"+notice.token,{
          type:"basic",iconUrl:api.runtime.getURL(dependencies.iconPath),
          title:"Llamada entrante",message:"Ir a la pestaña de Signal Interpreter",
          priority:1,silent:true,requireInteraction:false
        });
        if(!await currentNotice(notice)) {clearTimeout(expiry);clearNative(notice);return false;}
        nativeShown.add(notice.token);
        return true;
      } catch(error) {clearTimeout(expiry);clearNative(notice);throw error;}
      finally {nativePending.delete(notice.token);}
    }
    function clearNative(notice) {
      try {
        if (api.notifications && api.notifications.clear) {
          Promise.resolve(api.notifications.clear("si-incoming-"+notice.token)).catch(()=>{});
        }
      } catch (_) {}
    }
    async function showTab(tabId, notice) {
      if (!Number.isInteger(tabId) || now() >= notice.expiresAt) return false;
      try {
        const result=await api.scripting.executeScript({
          target:{tabId,frameIds:[0]},world:"ISOLATED",func:renderNotice,args:[notice.token,notice.expiresAt]
        });
        return Array.isArray(result) && result.some(r=>r.result===true);
      } catch (_) { return false; }
    }
    async function showActive(notice) {
      if (!await liveTab(notice)) return;
      const tabs=await api.tabs.query({active:true});
      const outcomes=await Promise.all((tabs||[]).filter(t=>Number.isInteger(t.id)).map(t=>showTab(t.id,notice)));
      if (!outcomes.length || outcomes.some(x=>!x)) await nativeFallback(notice);
    }
    function focus(token) {
      return serialize(async () => {
        const state=await read();
        const notice=state.active;
        if (!notice || notice.token!==token) return false;
        const tab=await liveTab(notice);
        if (!tab) return false;
        // No navigation, new tabs or focus unless the user explicitly clicked.
        const activated=await api.tabs.update(tab.id,{active:true});
        if (!activated || activated.id!==tab.id || routeId(activated.url)!==notice.callId ||
            (activated.pendingUrl && routeId(activated.pendingUrl)!==notice.callId)) return false;
        if (Number.isInteger(activated.windowId) && api.windows && api.windows.update) {
          await api.windows.update(activated.windowId,{focused:true});
        }
        await session.set({[key]:{recent:state.recent,active:null}});
        clearNative(notice);
        try {
          const tabs=await api.tabs.query({active:true});
          await Promise.allSettled((tabs||[]).filter(t=>Number.isInteger(t.id)).map(t=>
            api.scripting.executeScript({target:{tabId:t.id,frameIds:[0]},world:"ISOLATED",func:dismissNotice,args:[token]})));
        } catch (_) {}
        return true;
      }).catch(()=>false);
    }
    function bindNotifications() {
      if (notificationsBound || !api.notifications || !api.notifications.onClicked) return;
      api.notifications.onClicked.addListener(id=>{
        if (typeof id==="string" && id.startsWith("si-incoming-")) void focus(id.slice(12));
      });
      notificationsBound=true;
    }
    bindNotifications();
    if (api.permissions && api.permissions.onAdded) api.permissions.onAdded.addListener(bindNotifications);
    api.runtime.onMessage.addListener((message,sender,respond)=>{
      if (!message || !["SIGNAL_INCOMING_ROUTE_NOTICE_FOCUS","SIGNAL_INCOMING_ROUTE_NOTICE_VISUAL_UNAVAILABLE"].includes(message.type)) return false;
      if (!sender || sender.id!==api.runtime.id || !sender.tab || !Number.isInteger(sender.tab.id) ||
          typeof message.token!=="string") return false;
      if(message.type==="SIGNAL_INCOMING_ROUTE_NOTICE_VISUAL_UNAVAILABLE") {
        // A slow OS notification must never hold the claim/focus serialization queue.
        Promise.resolve().then(async()=>{
          const state=await read(), notice=state.active;
          if(!notice||notice.token!==message.token) return false;
          return nativeFallback(notice);
        }).then(ok=>respond({ok})).catch(()=>respond({ok:false})); return true;
      }
      focus(message.token).then(ok=>respond({ok})); return true;
    });
    function activate(tabId, changeInfo) {
      const route=changeInfo && routeId(changeInfo.url);
      if (!route || !Number.isInteger(tabId)) return Promise.resolve(false);
      const detectedAt=now();
      return serialize(async ()=>{
        const state=await read();
        const recent=(Array.isArray(state.recent)?state.recent:[]).filter(x=>x && x.until>detectedAt);
        if (recent.some(x=>x.callId===route)) return null;
        const notice={token:uuid(),tabId,callId:route,detectedAt,expiresAt:detectedAt+maxAge};
        if (!await liveTab(notice)) return null;
        // Claim before side effects; session storage survives service-worker restarts.
        recent.push({callId:route,until:detectedAt+86400000});
        await session.set({[key]:{recent:recent.slice(-128),active:notice}});
        return notice;
      }).then(notice=>{
        if (!notice) return false;
        // Parallel, deferred and never awaited by the acceptance path.
        void Promise.resolve().then(()=>showActive(notice)).catch(()=>report("visual-unavailable"));
        void Promise.resolve().then(()=>dependencies.privateVoice(notice,liveTab)).catch(()=>report("private-audio-unavailable"));
        return true;
      }).catch(()=>{report("notice-state-unavailable");return false;});
    }
    api.tabs.onUpdated.addListener((tabId,changeInfo)=>{
      if (changeInfo && typeof changeInfo.url==="string") void activate(tabId,changeInfo);
      if (changeInfo && changeInfo.status==="complete") void refreshActive(tabId);
    });
    async function refreshActive(tabId) {
      try {
        const state=await read(), notice=state.active;
        if (!notice || now()>=notice.expiresAt || !await liveTab(notice)) return;
        const tab=await api.tabs.get(tabId);
        if (!tab || !tab.active) return;
        if (!await showTab(tabId,notice)) await nativeFallback(notice);
      } catch (_) {}
    }
    if(api.tabs.onActivated) api.tabs.onActivated.addListener(info=>{if(info)void refreshActive(info.tabId);});
    if(api.windows && api.windows.onFocusChanged) api.windows.onFocusChanged.addListener(windowId=>{
      if(windowId<0) return;
      api.tabs.query({active:true,windowId}).then(tabs=>(tabs||[]).forEach(t=>void refreshActive(t.id))).catch(()=>{});
    });
    return {activate,focus,routeId,read,refreshActive};
  }
  installIncomingRouteNotice(chrome,{
    iconPath:extensionResource("icons/icon128.png"),
    report:code=>{try{record("INCOMING_ROUTE_NOTICE_DIAGNOSTIC",{reason:code},"warn","background");}catch(_){}},
    privateVoice:async function(notice,liveTab) {
      const deadline=notice.detectedAt+1500;
      if(Date.now()>=deadline) return;
      const proof=(await chrome.storage.local.get("signalIncomingPrivateAudioProof")).signalIncomingPrivateAudioProof;
      if(!proof || proof.schema!=="si-private-audio-proof/v1" || proof.operatorAccepted!==true ||
         proof.privateEndpoint!==true || proof.digitalIsolationPassed!==true || proof.acousticIsolationPassed!==true ||
         proof.unplugIsolationPassed!==true || proof.captureScopeVerified!==true || proof.hardwareFailClosedPassed!==true ||
         typeof proof.sinkId!=="string" || !proof.sinkId || /^(default|communications)$/i.test(proof.sinkId) ||
         typeof proof.topologyFingerprint!=="string" || !proof.topologyFingerprint || !proof.evidenceRef ||
         !Number.isFinite(proof.validUntil) || Date.now()>=proof.validUntil) return;
      if(!await liveTab(notice) || Date.now()>=deadline) return;
      await ensureOffscreen();
      if(Date.now()>=deadline || !await liveTab(notice)) return;
      await chrome.runtime.sendMessage({target:"offscreen",type:"SI_PRIVATE_INCOMING_VOICE",deadline});
    }
  });
  // SI_INCOMING_ROUTE_NOTICE_END
  function checkMicrophoneCommandShortcut(trigger) {
    if (!chrome.commands || typeof chrome.commands.getAll !== "function") return;
    chrome.commands.getAll(function (commands) {
      var item = (commands || []).find(function (command) { return command.name === "toggle-extension-microphone"; });
      var shortcut = item && item.shortcut ? item.shortcut : "";
      chrome.storage.local.set({
        signalMicrophoneShortcutStatus: {
          expected: "Ctrl+Shift+Period",
          assigned: shortcut,
          available: !!shortcut,
          checkedAt: iso(),
          trigger: trigger || "runtime"
        }
      }).catch(function () {});
      record(shortcut ? "EXTENSION_MICROPHONE_SHORTCUT_AVAILABLE" : "EXTENSION_MICROPHONE_SHORTCUT_UNASSIGNED", {
        expected: "Ctrl+Shift+Period", assigned: shortcut || null, trigger: trigger || "runtime"
      }, shortcut ? "info" : "warn", "microphone");
    });
  }

  var lastKeyboardMicrophoneToggleAt = 0;
  function requestKeyboardMicrophoneToggle(source) {
    var now=Date.now();
    if(now-lastKeyboardMicrophoneToggleAt<450){
      record("EXTENSION_MICROPHONE_KEYBOARD_DUPLICATE_SUPPRESSED",{
        source:source||"keyboard",windowMs:450,policy:"one-toggle-per-physical-hotkey"
      },"info","microphone");
      return Promise.resolve({ok:true,verified:true,duplicateSuppressed:true,muted:null});
    }
    lastKeyboardMicrophoneToggleAt=now;
    return toggleExtensionMicrophoneMuted(source||"keyboard").then(function(result){
      record("EXTENSION_MICROPHONE_KEYBOARD_TOGGLE",{
        source:source||"keyboard",hotkey:"Ctrl+Shift+.",
        desired:result&&typeof result.muted==="boolean"?!!result.muted:null,
        verified:!!(result&&result.verified),ok:!!(result&&result.ok),
        error:result&&result.error||null
      },result&&result.ok&&result.verified?"info":"error","microphone");
      broadcastSignalEvent({type:"signal.extension.microphone",muted:!!(result&&result.muted),verified:!!(result&&result.verified),timestamp:iso()});
      return result;
    }).catch(function(error){
      record("EXTENSION_MICROPHONE_KEYBOARD_ERROR",{source:source||"keyboard",hotkey:"Ctrl+Shift+.",error:String(error)},"error","microphone");
      return{ok:false,verified:false,error:String(error),muted:false};
    });
  }

  chrome.commands.onCommand.addListener(function (command) {
    if (command === "toggle-extension-microphone") {
      requestKeyboardMicrophoneToggle("keyboard-command");
      return;
    }
    if (command === "toggle-global-overlays") {
      SignalPresenceGuard.writePreferences(function (fresh) {
        return { overlaysGlobalEnabled: fresh.overlaysGlobalEnabled === false };
      }).then(function (saved) {
        record(saved.overlaysGlobalEnabled ? "GLOBAL_OVERLAYS_ENABLED" : "GLOBAL_OVERLAYS_DISABLED",
          { source: "keyboard-command", hotkey: "Ctrl+Shift+8" }, "info", "keyboard");
      }).catch(function () {});
      return;
    }
    if (command !== "toggle-auto-answer") return;
    SignalPresenceGuard.toggleFromKeyboard().then(function (result) {
      record(result.ok && result.state && result.state.armed ? "AUTO_ANSWER_ENABLED" : "AUTO_ANSWER_PAUSED", { reason: result.error || result.state && result.state.reason || "manual" }, "info", "keyboard");
      refreshAllActionIndicators().catch(function () {});
    });
  });
  function routeShape(url) {
    try {
      return new URL(url).pathname
        .replace(/^\/call\/[^/]+/, "/call/<ID>")
        .replace(/^\/profile\/[^/]+/, "/profile/<ID>");
    } catch (_) { return ""; }
  }
  chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
    var url = changeInfo.url || tab.url || "";
    if (!/^https:\/\/app\.cloudinterpreter\.com\//.test(url)) return;
    if (changeInfo.url || changeInfo.status === "complete") {
      record("TAB_LIFECYCLE", {
        tabId: tabId, status: changeInfo.status || "url-change",
        route: routeShape(url), active: !!tab.active
      }, "info", "tabs");
      if (!isCloudCallUrl(url)) {
        applyPendingHotloadAfterCall("cloud-safe-route-observed").catch(function (error) {
          record("HOTLOAD_SAFE_ROUTE_RELEASE_ERROR", { tabId: tabId, error: String(error) }, "warn", "runtime");
        });
      }
      reconcilePlatformTelemetry(changeInfo.status === "complete" ? "tab-complete" : "tab-url-change")
        .catch(function (error) {
          record("PLATFORM_TELEMETRY_RECONCILE_ERROR", {
            trigger: "tab-update", tabId: tabId, error: String(error)
          }, "warn", "background");
        });
    }
  });
  chrome.tabs.onActivated.addListener(function(activeInfo){
    reconcilePlatformTelemetry("tab-activated").catch(function(error){
      record("PLATFORM_TELEMETRY_RECONCILE_ERROR",{trigger:"tab-activated",tabId:activeInfo&&activeInfo.tabId||null,error:String(error)},"warn","background");
    });
  });
  chrome.tabs.onRemoved.addListener(function(tabId){
    reconcilePlatformTelemetry("tab-removed").catch(function(error){
      record("PLATFORM_TELEMETRY_RECONCILE_ERROR",{trigger:"tab-removed",tabId:tabId,error:String(error)},"warn","background");
    });
    loadSignalSessions().then(function(data){var active=data.sessions.find(function(s){return s.id===data.activeSessionId});if(active&&Number(active.sourceTabId)===Number(tabId))stopGroqCapture("source-tab-closed").catch(function(){})}).catch(function(){});
  });
})();