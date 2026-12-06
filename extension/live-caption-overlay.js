(function () {
  "use strict";

  var isLabPage = location.protocol === "chrome-extension:" && /\/extension\/ui\/lab\.html$/.test(location.pathname);
  var core = globalThis.SignalCaptionCore;
  if (!core || !globalThis.chrome || !chrome.runtime || !chrome.storage) {
    try {
      if (globalThis.chrome && chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
        chrome.runtime.sendMessage({ type: "EFFECTIF_EVENT", event: {
          timestamp: new Date().toISOString(), action: "LIVE_CAPTION_OVERLAY_BOOT_FAILED", level: "error",
          category: "CAPTION", component: "live-caption-overlay", phase: "boot", outcome: "failure",
          source: "content", payload: {
            reasonCode: !core ? "caption-core-unavailable" : (!chrome.runtime ? "runtime-api-unavailable" : "storage-api-unavailable"),
            hostname: typeof location !== "undefined" ? String(location.hostname || "") : null,
            runtimeAvailable: !!(globalThis.chrome && chrome.runtime),
            storageAvailable: !!(globalThis.chrome && chrome.storage)
          }
        }});
      }
    } catch (_) {}
    return;
  }

  var previousOverlayRuntime = globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__;
  if (previousOverlayRuntime && typeof previousOverlayRuntime.dispose === "function") previousOverlayRuntime.dispose("runtime-reinjected");
  var runtimeDisposed = false, runtimeStorageReady = false, runtimeEventBindings = [];
  var runtimeVersion = String(chrome.runtime.getManifest().version || "unknown");
  var runtimeApi = { version: runtimeVersion, dispose: disposeOverlay, snapshot: function(){ return {ready:runtimeStorageReady,hostMounted:!!(host && host.isConnected && root),rowCount:rows.length,active:active,contextReady:contextReady}; } };
  globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__ = runtimeApi;
  // Extension isolated-world entry points, not a page-world API or a capture grant.
  async function requestOpiSource(type){
    var callId=currentCloudCallId();
    if(runtimeDisposed||isLabPage||!callId)return {ok:false,reasonCode:"source-route"};
    try{
      var response=await chrome.runtime.sendMessage({type:type});
      if(runtimeDisposed||currentCloudCallId()!==callId)return {ok:false,reasonCode:"identity-lost"};
      if(!response||response.ok!==true)return {ok:false,reasonCode:response&&response.reasonCode||"source-unavailable"};
      var context=type==="SIGNAL_OPI_SOURCE_PROBE"?response.context:response;
      if(!context||context.callId!==callId||!context.documentId||!Number.isSafeInteger(context.tabId))return {ok:false,reasonCode:"identity-lost"};
      return response;
    }catch(_){return {ok:false,reasonCode:"source-unavailable"};}
  }
  if(!isLabPage&&isCloudInterpreterPage()){
    runtimeApi.readOpiSourceContext=function(){return requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");};
    runtimeApi.probeOpiSources=function(){return requestOpiSource("SIGNAL_OPI_SOURCE_PROBE");};
    runtimeApi.resolveOpiSources=async function(){
      var response=await requestOpiSource("SIGNAL_OPI_SOURCE_PROBE");
      if(!response.ok)return response;
      if(!globalThis.SignalOpiSource)return {ok:false,reasonCode:"source-adapter-unavailable"};
      var resolved=globalThis.SignalOpiSource.resolveDocumentTracks(document,response.topology);
      if(!resolved.ok)return resolved;
      var fresh=await requestOpiSource("SIGNAL_OPI_SOURCE_CONTEXT");
      if(!globalThis.SignalOpiSource.same(response.context,fresh))return {ok:false,reasonCode:"identity-lost"};
      var check=globalThis.SignalOpiSource.resolveDocumentTracks(document,response.topology);
      if(!check.ok||check.sources.some((s,i)=>s.track!==resolved.sources[i]?.track))return {ok:false,reasonCode:"source-track-changed"};
      return {ok:true,context:fresh,sources:check.sources,captureAuthorized:false,rolesVerified:false};
    };
  }
  if(isLabPage) runtimeApi.setOpiLab=function(snapshot,assign){
    if(runtimeDisposed)return false;
    if(snapshot)opiLab={snapshot:snapshot,assign:assign};
    else clearOpiLabProjection();
    render(true);return true;
  };
  // Removing the projection must erase its DOM even if render() will hide the
  // panel early because the laboratory is no longer active.
  function clearOpiLabProjection(){
    if(!isLabPage||!opiLab)return;
    opiLab=null;
    if(root){
      var transcript=root.querySelector(".transcript");
      if(transcript)transcript.replaceChildren();
    }
  }
  function opiReasonText(code){
    var messages={
      "provider-unconfigured":"Whisper no habilitado: falta el servicio autorizado de MSI.",
      "grant-missing":"Falta el permiso temporal de esta llamada.",
      "session-active":"Ya existe una sesión OPI para esta llamada.",
      "outgoing-track-reference-unavailable":"No se ha acreditado la referencia de la pista saliente.",
      "remote-track-reference-unavailable":"No se ha acreditado la referencia de audio remoto.",
      "source-topology-unresolved":"No se han identificado las fuentes de audio de esta llamada.",
      "identity-lost":"La identidad de llamada o sus fuentes cambió.",
      "provider-unavailable":"Whisper no disponible; la llamada continúa.",
      "timeout":"Whisper no respondió; la llamada continúa.",
      "capture-permission":"Permiso de captura o tratamiento no acreditado."
    };
    return messages[code]||"Whisper detenido; la llamada continúa.";
  }
  function updateOpiControl(){
    if(!root)return;
    var button=root.querySelector(".opi");
    if(!button)return;
    var visible=!isLabPage&&isCloudCallRoute()&&overlayPreferenceEnabled();
    button.style.display=visible?"":"none";
    var running=!!(opiLivePending||opiLiveController||opiLive);
    button.textContent=running?(opiLivePending?"Cancelar":"Detener OPI"):"Whisper";
    button.setAttribute("aria-pressed",running?"true":"false");
    button.title=running?"Detener únicamente la transcripción":"Iniciar transcripción OPI con permiso acreditado";
  }
  function stopOpiLive(reason,redraw){
    var had=!!(opiLivePending||opiLiveController||opiLive||opiLiveAbort);
    if(!had)return;
    opiLiveEpoch++;
    var abort=opiLiveAbort,controller=opiLiveController;
    opiLive=null;opiLivePending=false;opiLiveController=null;opiLiveAbort=null;
    try{abort?.abort();}catch{}try{controller?.stop(reason||"operator-stop");}catch{}
    if(root){var transcript=root.querySelector(".transcript");if(transcript)transcript.replaceChildren();}
    updateOpiControl();
    if(redraw!==false&&!runtimeDisposed)render(true);
  }
  function opiSourceStillCurrent(meta,sources){
    if(runtimeDisposed||isLabPage||!overlayPreferenceEnabled()||currentCloudCallId()!==meta.callId||!globalThis.SignalOpiSource)return false;
    var topology={ok:true,micGuardActive:true,outgoingTrackIds:[sources[0].track.id],renderedTrackIds:sources.slice(1).map(s=>s.track.id)};
    var check=globalThis.SignalOpiSource.resolveDocumentTracks(document,topology);
    return check.ok&&check.sources.length===sources.length&&check.sources.every((s,i)=>s.id===sources[i].id&&s.track===sources[i].track);
  }
  async function toggleOpiLive(event){
    if(!event?.isTrusted||isLabPage||runtimeDisposed||!isCloudCallRoute()||!overlayPreferenceEnabled())return;
    if(opiLivePending||opiLiveController||opiLive){stopOpiLive("operator-stop");return;}
    var epoch=++opiLiveEpoch,abort=new AbortController();
    opiLiveAbort=abort;opiLivePending=true;updateOpiControl();
    try{
      var module=await import(chrome.runtime.getURL("extension/tra-opi/live-controller.mjs"));
      var controller=await module.startDocumentOpiSession({explicitStart:true,
        openPort:()=>chrome.runtime.connect({name:module.PORT}),
        resolveSources:()=>runtimeApi.resolveOpiSources(),
        sourceStillCurrent:opiSourceStillCurrent,
        subscribeState:fn=>{chrome.storage.onChanged.addListener(fn);return()=>chrome.storage.onChanged.removeListener(fn);},
        workletUrl:chrome.runtime.getURL("extension/tra-opi/pcm-worklet.js"),signal:abort.signal,
        onSnapshot:(snapshot,assign)=>{
          if(epoch!==opiLiveEpoch||abort.signal.aborted||runtimeDisposed)return;
          if(snapshot)opiLive={snapshot,assign,callId:currentCloudCallId()};
          else if(opiLive){opiLive=null;if(root){var transcript=root.querySelector(".transcript");if(transcript)transcript.replaceChildren();}}
          render(true);
        },
        onStop:reason=>{
          if(epoch!==opiLiveEpoch||runtimeDisposed)return;
          stopOpiLive(reason);
          if(reason!=="operator-stop"&&reason!=="cancelled")showActionToast(opiReasonText(reason),true);
        }});
      if(epoch!==opiLiveEpoch||abort.signal.aborted){controller.stop("identity-lost");return;}
      opiLiveController=controller;opiLivePending=false;updateOpiControl();render(true);
    }catch(error){
      if(epoch!==opiLiveEpoch)return;
      stopOpiLive("capture-permission");
      showActionToast(opiReasonText(error?.code),true);
    }
  }
  function listen(target, type, listener, options) {
    target.addEventListener(type, listener, options);
    runtimeEventBindings.push([target, type, listener, options]);
  }
  function disposeOverlay(reason) {
    if (runtimeDisposed) return;
    stopOpiLive("identity-lost",false);
    try { reportLifecycle("LIVE_CAPTION_OVERLAY_RUNTIME_DISPOSED", { reasonCode: String(reason || "runtime-replaced"), runtimeVersion: runtimeVersion }, "info"); } catch (_) {}
    runtimeDisposed = true;
    stopRecoveryWatchdogs();
    if (saveLayoutTimer) clearTimeout(saveLayoutTimer);
    if (toastTimer) clearTimeout(toastTimer);
    if (positionRaf) cancelAnimationFrame(positionRaf);
    if (mutationObserver) mutationObserver.disconnect();
    try { chrome.storage.onChanged.removeListener(onOverlayStorageChanged); } catch (_) {}
    try { chrome.runtime.onMessage.removeListener(onOverlayRuntimeMessage); } catch (_) {}
    runtimeEventBindings.forEach(function (binding) { try { binding[0].removeEventListener(binding[1], binding[2], binding[3]); } catch (_) {} });
    runtimeEventBindings = [];
    if (host) host.remove(); host = null; root = null;
    if (globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__ === runtimeApi) delete globalThis.__SIGNAL_CAPTION_OVERLAY_RUNTIME__;
  }

  var MAX_HISTORY = 800;
  var rows = [];
  var opiLab = null;
  var opiLive=null,opiLivePending=false,opiLiveController=null,opiLiveAbort=null,opiLiveEpoch=0;
  var host = null;
  var root = null;
  var config = { liveCaptionOverlayEnabled: true, overlaysGlobalEnabled: true, liveCaptionOverlayScope: "source-only" };
  var layout = { left: null, top: null, width: 560, height: 400, manual: false };
  var sourceTabId = null;
  var isSourceTab = false;
  var callActive = false;
  var pageAllowed = false;
  var youtubeTarget = false;
  var active = false;
  var lastLanguageRoutingKey = "";
  var nativeStatus = { reasonCode: "native-bridge-connecting", connected: false, captionFresh: false };
  var sessionEnded = false;
  var collapsed = false;
  var unreadCount = 0;
  var dragging = null;
  var resizing = null;
  var positionRaf = null;
  var saveLayoutTimer = null;
  var toastTimer = null;
  var screenshotPreviousVisibility = null;
  var contextReady = false;
  var contextSyncInFlight = false;
  var contextSyncPendingHydrate = false;
  var contextRetryTimer = null;
  var contextRetryDelayMs = 500;
  var contextSyncAttempts = 0;
  var contextSyncFailures = 0;
  var routeWatchTimer = null;
  var healthWatchTimer = null;
  var lastRouteKey = location.pathname + location.search;
  var lastDiagnosticKey = "";
  var lastBlockedKey = "";
  var lastVisibleState = null;
  var lastCaptionAt = 0;
  var lastHealthAt = 0;

  function isCloudInterpreterPage() {
    return location.hostname === "app.cloudinterpreter.com";
  }

  function isYoutubeTargetPage() {
    if (location.hostname !== "www.youtube.com" || location.pathname !== "/watch") return false;
    try { return new URLSearchParams(location.search).get("v") === "TshOFzKQfG8"; }
    catch (_) { return false; }
  }

  function isCloudCallRoute() {
    return !!(core && typeof core.isCloudInterpreterCallRoute === "function" &&
      core.isCloudInterpreterCallRoute(location.hostname, location.pathname));
  }

  function currentCloudCallId() {
    if (!isCloudCallRoute()) return null;
    var match = String(location.pathname || "").match(/^\/call\/([^/?#]+)\/?$/);
    return match ? match[1] : null;
  }

  function safeRoutePath(pathname) {
    return String(pathname || location.pathname || "/")
      .replace(/^\/call\/[^/]+/, "/call/<ID>")
      .replace(/^\/profile\/[^/]+/, "/profile/<ID>")
      .slice(0, 160);
  }

  function reportLifecycle(action, payload, level, dedupeKey) {
    if (isLabPage) return;
    if (runtimeDisposed) return;
    var routePath = safeRoutePath(location.pathname);
    var details = Object.assign({
      callId: currentCloudCallId(),
      route: routePath,
      extensionVersion: chrome.runtime && chrome.runtime.getManifest
        ? chrome.runtime.getManifest().version : null
    }, payload || {});
    if (dedupeKey) {
      var key = String(action) + "|" + String(dedupeKey);
      if (key === lastDiagnosticKey) return;
      lastDiagnosticKey = key;
    }
    try {
      chrome.runtime.sendMessage({
        type: "EFFECTIF_EVENT",
        event: {
          timestamp: new Date().toISOString(),
          action: String(action || "LIVE_CAPTION_OVERLAY_DIAGNOSTIC"),
          level: level || "info",
          category: "CAPTION",
          component: "live-caption-overlay",
          phase: "lifecycle",
          outcome: level === "error" ? "failure" : (level === "warn" ? "degraded" : "observed"),
          source: "content",
          callId: details.callId,
          session: { callId: details.callId },
          context: {
            route: routePath,
            visibility: document.visibilityState || "unknown",
            online: navigator.onLine !== false
          },
          payload: details
        }
      }, function () {
        try { void chrome.runtime.lastError; } catch (_) {}
      });
    } catch (_) {}
  }

  function overlayPreferenceEnabled() { return config.liveCaptionOverlayEnabled !== false && config.overlaysGlobalEnabled !== false; }

  function currentBlockReason() {
    if (!overlayPreferenceEnabled()) return config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled";
    if (!contextReady) return "context-not-ready";
    if (!pageAllowed) return isCloudCallRoute() ? "call-route-not-authorized" : "page-not-allowed";
    if (!youtubeTarget && !isCloudCallRoute() && !scopeIsGlobal() && !isSourceTab) return "not-source-tab";
    if (!youtubeTarget && !isCloudCallRoute() && !callActive && rows.length === 0 && !sessionEnded) return "call-context-inactive";
    return null;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || min));
  }

  function scopeIsGlobal() {
    return config.liveCaptionOverlayScope === "all-tabs";
  }

  function canShowOnThisPage() {
    if (!overlayPreferenceEnabled()) return false;
    if(isLabPage && opiLab) return true;
    if (!contextReady || !pageAllowed) return false;
    if (youtubeTarget) return true;
    // La ruta activa es evidencia local suficiente para mostrar el panel mientras el
    // estado de llamada del service worker termina de reconciliarse.
    if (isCloudCallRoute()) return true;
    if (scopeIsGlobal()) return callActive || rows.length > 0 || sessionEnded;
    return isSourceTab && (callActive || rows.length > 0 || sessionEnded);
  }

  function ensureHost() {
    if (runtimeDisposed) return;
    if (!canShowOnThisPage()) {
      var blockReason = currentBlockReason();
      if (blockReason && (isCloudCallRoute() || host)) {
        reportLifecycle("LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED", {
          reasonCode: blockReason, contextReady: contextReady, pageAllowed: pageAllowed,
          callActive: callActive, sourceTabMatched: isSourceTab, historyRows: rows.length
        }, blockReason === "preference-disabled" ? "warn" : "info", blockReason);
      }
      return;
    }
    if (!document.documentElement) {
      reportLifecycle("LIVE_CAPTION_OVERLAY_MOUNT_DEFERRED", {
        reasonCode: "document-element-not-ready", documentReadyState: document.readyState || "unknown"
      }, "warn", "document-element-not-ready");
      return;
    }
    if (host && host.isConnected) return;

    try {
    var orphanHost = document.getElementById("signal-interpreter-live-caption-overlay");
    if (orphanHost) orphanHost.remove();
    host = document.createElement("div");
    host.id = "signal-interpreter-live-caption-overlay";
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "all:initial;position:fixed;z-index:2147483647;pointer-events:none;display:none;left:12px;top:12px;width:560px;height:400px;overflow:visible";

    root = host.attachShadow({ mode: "closed" });
    root.innerHTML =
      '<style>' +
      ':host{all:initial;pointer-events:none;color-scheme:dark}' +
      '.card{box-sizing:border-box;position:relative;display:flex;flex-direction:column;gap:0;width:100%;height:100%;min-width:300px;min-height:190px;max-width:calc(100vw - 12px);max-height:calc(100vh - 12px);overflow:hidden;border:1px solid rgba(125,211,252,.34);border-radius:14px;background:rgba(9,15,24,.97);box-shadow:0 12px 38px rgba(0,0,0,.42);backdrop-filter:blur(16px);color:#edf5fb;font:13px/1.45 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;pointer-events:auto}' +
      '.header{display:flex;align-items:center;gap:8px;min-height:45px;padding:6px 8px 6px 10px;border-bottom:1px solid #263748;background:linear-gradient(115deg,rgba(24,42,59,.98),rgba(13,22,33,.98));user-select:none}' +
      '.move{display:flex;flex:1;align-items:center;justify-content:space-between;gap:10px;min-width:0;padding:2px 0;border:0;background:transparent;color:inherit;text-align:left;cursor:grab;touch-action:none}' +
      '.move:active{cursor:grabbing}' +
      '.brand{display:flex;flex-direction:column;gap:2px;min-width:0}' +
      '.title{font-size:12px;line-height:1.25;font-weight:800;letter-spacing:.02em;color:#f0f7ff}' +
      '.subtitle{font-size:10px;font-weight:500;color:#8fa8bc;letter-spacing:0}' +
      '.state{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;color:#a7bfd2;font-size:10px;font-weight:700;letter-spacing:.04em}' +
      '.dot{width:7px;height:7px;flex:0 0 auto;border-radius:50%;background:#7fe0ad;box-shadow:0 0 0 3px rgba(127,224,173,.10)}' +
      '.dot.idle{background:#708396;box-shadow:none}' +
      '.toolbar{display:flex;align-items:center;gap:4px;flex:0 0 auto}' +
      '.tool{display:inline-flex;align-items:center;justify-content:center;min-width:30px;min-height:29px;padding:4px 7px;border:1px solid #354b5e;border-radius:7px;background:#132130;color:#d9e8f4;font:700 11px/1.1 Inter,system-ui,sans-serif;cursor:pointer}' +
      '.tool:hover{background:#20364a;border-color:#55738b}' +
      '.tool:focus-visible,.move:focus-visible,.unread:focus-visible,.resize:focus-visible{outline:2px solid #7dd3fc;outline-offset:2px}' +
      '.transcript{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#4a6377 #0c141f;padding:8px 12px 18px;display:flex;flex-direction:column;gap:7px;overflow-anchor:auto}' +
      '.row{display:grid;grid-template-columns:3px minmax(0,1fr);align-items:stretch;gap:9px;padding:6px 0 7px;border-bottom:1px solid rgba(83,111,135,.22)}' +
      '.row:last-child{border-bottom:0}' +
      '.accent{display:block;width:3px;min-height:100%;border-radius:4px;background:#76d5ff}' +
      '.row.es .accent{background:#7fe0ad}' +
      '.body{min-width:0}' +
      '.meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:7px;margin-bottom:3px}' +
      '.role{color:#79d5ff;font-size:10px;font-weight:800;letter-spacing:.07em}' +
      '.row.es .role{color:#84e8b0}' +
      '.lang{color:#8197aa;font-size:9px;font-weight:700;letter-spacing:.07em}' +
      '.time{margin-left:auto;color:#687d90;font-size:9px;font-variant-numeric:tabular-nums}' +
      '.text{color:#eaf2f8;font-size:13px;line-height:1.52;overflow-wrap:anywhere;white-space:pre-wrap;user-select:text}' +
      '.row.live .text{color:#fff}' +
      '.smart-token{display:inline;border:0;border-bottom:1px dotted #8fcfff;border-radius:2px;padding:0 1px;background:rgba(64,143,190,.10);color:inherit;font:inherit;cursor:pointer;user-select:text}' +
      '.smart-token[data-smart-type="phone"]{border-bottom-color:#8ae2b1;background:rgba(75,187,126,.10)}' +
      '.smart-token:hover,.smart-token:focus-visible{background:rgba(79,171,224,.24);outline:1px solid rgba(125,211,252,.55);outline-offset:1px}' +
      '.action-toast{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);z-index:4;max-width:calc(100% - 22px);padding:7px 10px;border:1px solid #49657a;border-radius:8px;background:#132232;color:#f2f8fc;font:600 11px/1.35 Inter,system-ui,sans-serif;box-shadow:0 5px 18px rgba(0,0,0,.3);pointer-events:none;text-align:center}' +
      '.empty{padding:18px 8px;color:#9badbc;font-size:12px;line-height:1.55;text-align:center}' +
      '.unread{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);z-index:2;max-width:calc(100% - 24px);min-height:30px;padding:6px 12px;border:1px solid #42627a;border-radius:999px;background:#183047;color:#eaf6ff;box-shadow:0 4px 14px rgba(0,0,0,.32);font:700 11px Inter,system-ui,sans-serif;cursor:pointer}' +
      '.resize{position:absolute;right:3px;bottom:3px;z-index:3;width:23px;height:23px;min-width:23px;min-height:23px;padding:0;border:0;border-radius:5px;background:linear-gradient(135deg,transparent 46%,#7192aa 47%,#7192aa 53%,transparent 54%);color:#c5dced;cursor:nwse-resize;touch-action:none;pointer-events:auto}' +
      '.resize::after{content:"";position:absolute;right:4px;bottom:4px;width:7px;height:7px;border-right:2px solid #b7cee0;border-bottom:2px solid #b7cee0}' +
      '.collapsed .transcript,.collapsed .unread,.collapsed .resize{display:none!important}' +
      '.collapsed .header{border-bottom:0;border-radius:13px}' +
      '@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important}}' +
      '.card{border-radius:12px;background:rgba(20,23,28,.98);border-color:#53667b;box-shadow:0 4px 16px rgba(0,0,0,.2);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}.header{padding:8px;gap:8px;flex-shrink:0;background:#1d2632}.move{flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;min-height:44px}.title{font-size:14px;line-height:1.4;letter-spacing:0}.subtitle{font-size:14px;line-height:1.4;color:#bac8d6}.state{font-size:14px;line-height:1.4;letter-spacing:0;max-width:100%;overflow-wrap:anywhere}.stateLabel{min-width:0}.toolbar{gap:4px}.tool{min-width:44px;min-height:44px;font-size:14px}.transcript{padding:12px 12px 48px;gap:8px}.row{padding:8px 0}.role,.lang,.time{font-size:14px;letter-spacing:0}.lang,.time{color:#b3c1cf}.text{font-size:16px;line-height:1.55}.empty{font-size:14px;color:#bac8d6}.action-toast{font-size:14px}.unread{min-height:44px;font-size:14px;bottom:8px;border-radius:8px}.resize{width:44px;height:44px;min-width:44px;min-height:44px;background:transparent}.collapsed{min-height:0}.collapsed .subtitle,.collapsed .state{display:none}.collapsed .header{min-height:44px;padding:0 8px;border-radius:11px}' +
      '</style>' +
      '<section class="card" role="region" aria-label="Subtítulos en vivo de Signal Interpreter">' +
        '<header class="header">' +
          '<button class="move" type="button" aria-label="Mover panel: arrastra este encabezado o usa las flechas del teclado">' +
            '<span class="brand"><span class="title">Signal Interpreter</span><span class="subtitle" title="Clic: copiar teléfono/dirección · Ctrl+clic: verificar · Ctrl+Mayús+clic: Linguee">Copiar · Verificar · Linguee</span></span>' +
            '<span class="state"><i class="dot idle"></i><span class="stateLabel">EN ESPERA</span></span>' +
          '</button>' +
          '<div class="toolbar"><button class="tool opi" type="button" aria-pressed="false" style="display:none">Whisper</button><button class="tool auto" type="button" title="Restablecer posición y tamaño automáticos">Auto</button><button class="tool collapse" type="button" aria-expanded="true" title="Contraer o expandir el historial">−</button></div>' +
        '</header>' +
        '<div class="transcript" role="log" aria-label="Historial completo de subtítulos" aria-live="off" tabindex="0"><div class="empty">Esperando la primera intervención…</div></div>' +
        '<button class="unread" type="button" hidden>Nuevas intervenciones ↓</button>' +
        '<button class="resize" type="button" aria-label="Cambiar tamaño: arrastra la esquina o usa las flechas del teclado" title="Arrastra para redimensionar"></button>' +
        '<div class="action-toast" role="status" aria-live="polite" hidden></div>' +
      '</section>';

    (isLabPage ? document.getElementById("caption-stage") || document.documentElement : document.documentElement).appendChild(host);
    bindControls();
    bindCaptionTextActions();
    applyLayout();
    updateAriaVisibility();
    reportLifecycle("LIVE_CAPTION_OVERLAY_HOST_MOUNTED", {
      hostConnected: !!(host && host.isConnected), shadowRootReady: !!root,
      display: host.style.display || "default", rowCount: rows.length,
      width: host.getBoundingClientRect().width, height: host.getBoundingClientRect().height
    }, "info", "host-mounted:" + String(currentCloudCallId() || "non-call"));
    } catch (error) {
      try { if (host) host.remove(); } catch (_) {}
      host = null;
      root = null;
      reportLifecycle("LIVE_CAPTION_OVERLAY_HOST_MOUNT_FAILED", {
        reasonCode: "dom-mount-exception", errorType: String(error && error.name || "Error").slice(0, 80),
        documentElementPresent: !!document.documentElement
      }, "error", "mount-failed:" + String(currentCloudCallId() || "non-call"));
    }
  }

  function interactiveRects() {
    var selectors = [
      'button', '[role="button"]', 'a', 'input', 'select', 'textarea',
      '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]'
    ];
    var nodes = [];
    selectors.forEach(function (selector) {
      try { nodes = nodes.concat(Array.from(document.querySelectorAll(selector))); } catch (_) {}
    });
    var seen = new Set();
    return nodes.filter(function (el) {
      if (!el || seen.has(el) || el === host || (host && host.contains(el))) return false;
      seen.add(el);
      var style, rect;
      try { style = getComputedStyle(el); rect = el.getBoundingClientRect(); } catch (_) { return false; }
      if (!style || style.display === "none" || style.visibility === "hidden" || Number(style.opacity || 1) === 0) return false;
      if (!rect || rect.width < 3 || rect.height < 3) return false;
      return rect.bottom >= 0 && rect.right >= 0 && rect.left <= innerWidth && rect.top <= innerHeight;
    }).map(function (el) {
      var r = el.getBoundingClientRect();
      return { left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:r.width, height:r.height };
    });
  }

  function positionOverlay() {
    if (!host || !root || !canShowOnThisPage() || layout.manual || collapsed) return;
    var card = root.querySelector(".card");
    if (!card) return;
    if (isLabPage) return;
    var viewportWidth = Math.max(320, innerWidth || document.documentElement.clientWidth || 320);
    var viewportHeight = Math.max(200, innerHeight || document.documentElement.clientHeight || 200);
    var margin = 12;
    var width = clamp(layout.width, 300, Math.max(300, viewportWidth - margin * 2));
    var height = clamp(layout.height, 190, Math.max(190, viewportHeight - margin * 2));
    var edgeX = Math.max(margin, viewportWidth - width - margin);
    var edgeY = Math.max(margin, viewportHeight - height - margin);
    var centerX = Math.max(margin, (viewportWidth - width) / 2);
    var centerY = Math.max(margin, (viewportHeight - height) / 2);
    var candidates = [
      { name:"bottom-left", left:margin, top:edgeY },
      { name:"bottom-right", left:edgeX, top:edgeY },
      { name:"top-right", left:edgeX, top:margin },
      { name:"top-left", left:margin, top:margin },
      { name:"right-center", left:edgeX, top:centerY },
      { name:"left-center", left:margin, top:centerY },
      { name:"top-center", left:centerX, top:margin },
      { name:"bottom-center", left:centerX, top:edgeY }
    ];
    var rects = interactiveRects();
    var best = core.choosePositionCandidate(candidates, rects, width, height) || candidates[0];
    host.style.width = width + "px";
    host.style.height = height + "px";
    host.style.left = clamp(best.left, 6, Math.max(6, viewportWidth - width - 6)) + "px";
    host.style.top = clamp(best.top, 6, Math.max(6, viewportHeight - height - 6)) + "px";
    host.style.right = "auto";
    host.style.bottom = "auto";
  }

  function applyLayout() {
    if (!host || !root) return;
    if (isLabPage) {host.style.position="relative";host.style.left="0";host.style.top="0";host.style.width="100%";host.style.height=collapsed?"46px":"400px";return;}
    var viewportWidth = Math.max(320, innerWidth || document.documentElement.clientWidth || 320);
    var viewportHeight = Math.max(200, innerHeight || document.documentElement.clientHeight || 200);
    layout.width = clamp(layout.width, 300, Math.max(300, viewportWidth - 12));
    layout.height = clamp(layout.height, 190, Math.max(190, viewportHeight - 12));
    if (layout.manual && Number.isFinite(Number(layout.left)) && Number.isFinite(Number(layout.top))) {
      host.style.width = layout.width + "px";
      host.style.height = layout.height + "px";
      host.style.left = clamp(layout.left, 6, Math.max(6, viewportWidth - layout.width - 6)) + "px";
      host.style.top = clamp(layout.top, 6, Math.max(6, viewportHeight - layout.height - 6)) + "px";
      host.style.right = "auto";
      host.style.bottom = "auto";
    } else {
      positionOverlay();
    }
  }

  function persistLayoutSoon() {
    if (saveLayoutTimer) clearTimeout(saveLayoutTimer);
    saveLayoutTimer = setTimeout(function () {
      saveLayoutTimer = null;
      try { chrome.storage.local.set({ [isLabPage ? "signalLabOverlayLayout" : "signalCaptionOverlayLayout"]: layout }); } catch (_) {}
    }, 180);
  }

  function saveManualPosition() {
    if (!host) return;
    var rect = host.getBoundingClientRect();
    layout.left = clamp(rect.left, 6, Math.max(6, innerWidth - rect.width - 6));
    layout.top = clamp(rect.top, 6, Math.max(6, innerHeight - rect.height - 6));
    layout.width = rect.width;
    layout.height = rect.height;
    layout.manual = true;
    persistLayoutSoon();
  }

  function startDrag(event) {
    if (isLabPage || !host || event.button !== 0 || collapsed) return;
    var rect = host.getBoundingClientRect();
    dragging = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: rect.left,
      top: rect.top
    };
    event.preventDefault();
  }

  function startResize(event) {
    if (isLabPage || !host || event.button !== 0 || collapsed) return;
    var rect = host.getBoundingClientRect();
    resizing = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width,
      height: rect.height
    };
    event.preventDefault();
    event.stopPropagation();
  }

  function handlePointerMove(event) {
    if (dragging && (dragging.pointerId == null || dragging.pointerId === event.pointerId) && host) {
      var width = host.getBoundingClientRect().width;
      var height = host.getBoundingClientRect().height;
      host.style.left = clamp(dragging.left + event.clientX - dragging.startX, 6, Math.max(6, innerWidth - width - 6)) + "px";
      host.style.top = clamp(dragging.top + event.clientY - dragging.startY, 6, Math.max(6, innerHeight - height - 6)) + "px";
      layout.manual = true;
      event.preventDefault();
    } else if (resizing && (resizing.pointerId == null || resizing.pointerId === event.pointerId) && host) {
      var maxWidth = Math.max(300, innerWidth - 12);
      var maxHeight = Math.max(190, innerHeight - 12);
      layout.width = clamp(resizing.width + event.clientX - resizing.startX, 300, Math.min(900, maxWidth));
      layout.height = clamp(resizing.height + event.clientY - resizing.startY, 190, Math.min(820, maxHeight));
      host.style.width = layout.width + "px";
      host.style.height = layout.height + "px";
      layout.manual = true;
      event.preventDefault();
    }
  }

  function handlePointerUp(event) {
    if (!dragging && !resizing) return;
    if (dragging && (dragging.pointerId == null || dragging.pointerId === event.pointerId)) dragging = null;
    if (resizing && (resizing.pointerId == null || resizing.pointerId === event.pointerId)) resizing = null;
    saveManualPosition();
  }

  function bindControls() {
    if (!root) return;
    var move = root.querySelector(".move");
    var auto = root.querySelector(".auto");
    var collapseButton = root.querySelector(".collapse");
    var resize = root.querySelector(".resize");
    var unread = root.querySelector(".unread");
    var opiButton=root.querySelector(".opi");
    if(opiButton&&!isLabPage)listen(opiButton,"click",toggleOpiLive);
    updateOpiControl();
    if (isLabPage) {if (move){move.disabled=true;move.style.cursor="default";move.setAttribute("aria-label","Panel de prueba anclado");}if(resize)resize.hidden=true;}
    if (move && !isLabPage) {
      listen(move, "pointerdown", startDrag);
      listen(move, "keydown", function (event) {
        var delta = event.shiftKey ? 64 : 16;
        var left = Number.parseFloat(host.style.left) || 6;
        var top = Number.parseFloat(host.style.top) || 6;
        var changed = true;
        if (event.key === "ArrowLeft") left -= delta;
        else if (event.key === "ArrowRight") left += delta;
        else if (event.key === "ArrowUp") top -= delta;
        else if (event.key === "ArrowDown") top += delta;
        else changed = false;
        if (!changed) return;
        event.preventDefault();
        layout.manual = true;
        var rect = host.getBoundingClientRect();
        host.style.left = clamp(left, 6, Math.max(6, innerWidth - rect.width - 6)) + "px";
        host.style.top = clamp(top, 6, Math.max(6, innerHeight - rect.height - 6)) + "px";
        saveManualPosition();
      });
    }
    if (auto) listen(auto, "click", function () {
      layout = { left:null, top:null, width:560, height:400, manual:false };
      collapsed = false;
      applyCollapsedState();
      applyLayout();
      persistLayoutSoon();
      schedulePosition();
    });
    if (collapseButton) listen(collapseButton, "click", function () {
      collapsed = !collapsed;
      applyCollapsedState();
      if (!isLabPage) chrome.storage.local.set({ signalCaptionOverlayCollapsed: collapsed }).catch(function () {});
      if (!collapsed) schedulePosition();
      else if (host) host.style.height = "46px";
    });
    if (resize) {
      listen(resize, "pointerdown", startResize);
      listen(resize, "keydown", function (event) {
        var delta = event.shiftKey ? 64 : 24;
        var changed = true;
        if (event.key === "ArrowLeft") layout.width -= delta;
        else if (event.key === "ArrowRight") layout.width += delta;
        else if (event.key === "ArrowUp") layout.height -= delta;
        else if (event.key === "ArrowDown") layout.height += delta;
        else changed = false;
        if (!changed) return;
        event.preventDefault();
        layout.width = clamp(layout.width, 300, Math.max(300, Math.min(900, innerWidth - 12)));
        layout.height = clamp(layout.height, 190, Math.max(190, Math.min(820, innerHeight - 12)));
        layout.manual = true;
        applyLayout();
        saveManualPosition();
      });
    }
    if (unread) listen(unread, "click", scrollToBottom);
  }

  function applyCollapsedState() {
    if (!root || !host) return;
    var card = root.querySelector(".card");
    var button = root.querySelector(".collapse");
    if (card) card.classList.toggle("collapsed", collapsed);
    if (button) {
      button.textContent = collapsed ? "+" : "−";
      button.setAttribute("aria-expanded", collapsed ? "false" : "true");
      button.title = collapsed ? "Expandir el historial" : "Contraer el historial";
    }
    if (collapsed) {
      host.style.height = "46px";
      host.style.width = isLabPage ? "100%" : Math.max(300, Math.min(layout.width, innerWidth - 12)) + "px";
    } else {
      applyLayout();
    }
  }

  function updateAriaVisibility() {
    if (!host) return;
    host.setAttribute("aria-hidden", host.style.display === "none" ? "true" : "false");
  }

  function formatTime(timestamp) {
    var value = Number(timestamp);
    if (!Number.isFinite(value) || value <= 0) return "";
    try {
      return new Date(value).toLocaleTimeString(undefined, { hour:"2-digit", minute:"2-digit", second:"2-digit" });
    } catch (_) { return ""; }
  }

  function laneForSource(source) {
    return source === "yo" ? "yo" : "cliente";
  }

  function nearBottom(container) {
    return !container || container.scrollHeight - container.scrollTop - container.clientHeight < 52;
  }

  function scrollToBottom() {
    if (!root) return;
    var container = root.querySelector(".transcript");
    if (container) container.scrollTop = container.scrollHeight;
    unreadCount = 0;
    updateUnreadButton();
  }

  function updateUnreadButton() {
    if (!root) return;
    var button = root.querySelector(".unread");
    if (!button) return;
    button.hidden = unreadCount <= 0 || collapsed;
    button.textContent = unreadCount === 1 ? "1 nueva intervención ↓" : String(unreadCount) + " nuevas intervenciones ↓";
  }

  function renderSmartText(element, value) {
    if (!element) return;
    var text = String(value || "");
    var tokens = typeof core.findSmartTokens === "function" ? core.findSmartTokens(text) : [];
    element.textContent = "";
    if (!tokens.length) {
      element.textContent = text;
      return;
    }
    var cursor = 0;
    tokens.forEach(function (token) {
      if (token.start > cursor) element.appendChild(document.createTextNode(text.slice(cursor, token.start)));
      var node = document.createElement("span");
      node.className = "smart-token";
      node.dataset.smartType = token.type;
      node.dataset.smartValue = token.text;
      node.tabIndex = 0;
      node.setAttribute("role", "button");
      node.textContent = token.text;
      node.title = token.type === "address"
        ? "Clic: copiar dirección · Ctrl+clic: abrir Google Maps · Ctrl+Mayús+clic: Linguee"
        : "Clic: copiar teléfono · Ctrl+clic: buscar teléfono · Ctrl+Mayús+clic: Linguee";
      element.appendChild(node);
      cursor = token.end;
    });
    if (cursor < text.length) element.appendChild(document.createTextNode(text.slice(cursor)));
  }

  function showActionToast(message, isError) {
    if (!root) return;
    var toast = root.querySelector(".action-toast");
    if (!toast) return;
    if (toastTimer) clearTimeout(toastTimer);
    toast.textContent = String(message || "");
    toast.hidden = false;
    toast.style.borderColor = isError ? "#a85c63" : "#49657a";
    toastTimer = setTimeout(function () {
      if (toast) toast.hidden = true;
      toastTimer = null;
    }, 2600);
  }

  async function copySmartValue(value, label) {
    var copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(value);
        copied = true;
      }
    } catch (_) {}
    if (!copied && root) {
      var field = document.createElement("textarea");
      field.value = value;
      field.setAttribute("readonly", "");
      field.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0";
      root.appendChild(field);
      field.select();
      try { copied = !!document.execCommand("copy"); } catch (_) {}
      field.remove();
    }
    showActionToast(copied ? label + " copiado al portapapeles" : "No se pudo copiar automáticamente; selecciona el texto y usa Ctrl+C", !copied);
  }

  function termAtPoint(event, textElement) {
    var selected = "", selection = null;
    try {
      selection = window.getSelection ? window.getSelection() : null;
      selected = String(selection || "").trim();
      if (selected && selected.length <= 180 && selection.rangeCount > 0) {
        var selectedRange = selection.getRangeAt(0);
        if (textElement.contains(selectedRange.commonAncestorContainer)) return selected;
      }
    } catch (_) {}
    var range = null;
    try {
      if (document.caretPositionFromPoint) {
        var position = document.caretPositionFromPoint(event.clientX, event.clientY, { shadowRoots: [root] });
        if (position && position.offsetNode) {
          range = document.createRange();
          range.setStart(position.offsetNode, position.offset);
          range.collapse(true);
        }
      }
    } catch (_) {}
    if (!range) {
      try { if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(event.clientX, event.clientY); } catch (_) {}
    }
    if (!range || !textElement.contains(range.startContainer) || range.startContainer.nodeType !== 3) return "";
    var raw = String(range.startContainer.nodeValue || "");
    var offset = Math.max(0, Math.min(raw.length, Number(range.startOffset) || 0));
    var pattern = /[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu;
    var match;
    while ((match = pattern.exec(raw))) {
      if (offset >= match.index && offset <= match.index + match[0].length) return match[0].slice(0, 180);
    }
    return "";
  }

  function requestCaptionLookup(kind, query) {
    chrome.runtime.sendMessage({ type: "SIGNAL_CAPTION_OPEN_LOOKUP", kind: kind, query: query }, function (response) {
      if (chrome.runtime.lastError) {
        showActionToast("No se pudo abrir la búsqueda.", true);
        return;
      }
      if (!response || response.ok !== true) {
        showActionToast(String(response && response.error || "No se pudo abrir la búsqueda."), true);
        return;
      }
      showActionToast(kind === "address" ? "Abriendo Google Maps…" :
        kind === "phone" ? "Verificando teléfono en Google…" : "Abriendo Linguee…", false);
    });
  }

  function bindCaptionTextActions() {
    if (!root) return;
    var transcript = root.querySelector(".transcript");
    if (!transcript || transcript.dataset.lookupBound === "true") return;
    transcript.dataset.lookupBound = "true";
    listen(transcript, "click", function (event) {
      if(opiLive)return; // OPI text is not sent to external lookup or clipboard actions.
      var textElement = event.target && event.target.closest ? event.target.closest(".text") : null;
      if (!textElement) return;
      if (event.ctrlKey && event.shiftKey) {
        var term = termAtPoint(event, textElement);
        if (!term) {
          showActionToast("Selecciona un término o pulsa sobre una palabra para buscarla en Linguee.", true);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        requestCaptionLookup("term", term);
        return;
      }
      var token = event.target && event.target.closest ? event.target.closest(".smart-token") : null;
      if (token) {
        var kind = token.dataset.smartType;
        var value = token.dataset.smartValue || token.textContent || "";
        if (event.ctrlKey) {
          event.preventDefault();
          event.stopPropagation();
          requestCaptionLookup(kind === "address" ? "address" : "phone", value);
        } else {
          event.preventDefault();
          event.stopPropagation();
          copySmartValue(value, kind === "address" ? "Dirección" : "Teléfono");
        }
        return;
      }
    });
    listen(transcript, "keydown", function (event) {
      if(opiLive)return;
      var token = event.target && event.target.closest ? event.target.closest(".smart-token") : null;
      if (!token || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      copySmartValue(token.dataset.smartValue || token.textContent || "",
        token.dataset.smartType === "address" ? "Dirección" : "Teléfono");
    });
  }

  function createRowNode() {
    var row = document.createElement("article");
    row.className = "row";
    var accent = document.createElement("i");
    accent.className = "accent";
    var body = document.createElement("div");
    body.className = "body";
    var meta = document.createElement("div");
    meta.className = "meta";
    var role = document.createElement("span");
    role.className = "role";
    var lang = document.createElement("span");
    lang.className = "lang";
    var time = document.createElement("span");
    time.className = "time";
    var text = document.createElement("div");
    text.className = "text";
    meta.appendChild(role);
    meta.appendChild(lang);
    meta.appendChild(time);
    body.appendChild(meta);
    body.appendChild(text);
    row.appendChild(accent);
    row.appendChild(body);
    return row;
  }

  function reportVisibility(reason) {
    var visible = !!(host && host.isConnected && host.style.display !== "none" && host.getBoundingClientRect().width > 0);
    if (lastVisibleState === visible) return;
    lastVisibleState = visible;
    reportLifecycle("LIVE_CAPTION_OVERLAY_VISIBILITY_CHANGED", {
      visible: visible, reason: reason || "render", hostConnected: !!(host && host.isConnected),
      contextReady: contextReady, pageAllowed: pageAllowed, callActive: callActive,
      sourceTabMatched: isSourceTab, rowCount: rows.length, display: host ? host.style.display : "unmounted"
    }, visible ? "info" : "warn");
  }

  function nativeStatusMessage() {
    var reason = nativeStatus.reasonCode || nativeStatus.reason || "native-bridge-connecting";
    if (reason === "native-host-not-registered") return "Falta preparar el puente de Chrome";
    if (reason === "native-text-not-exposed") return "Chrome no expone texto; abre el recuadro nativo";
    if (reason === "native-window-without-text" || reason === "native-caption-stale") return "Esperando texto nativo de Chrome";
    if (reason === "native-heartbeat-timeout" || reason.indexOf("native-host-") === 0 && reason !== "native-host-ready-no-text") return "Puente desconectado; reconectando";
    return nativeStatus.connected ? "Chrome conectado · esperando texto" : "Conectando con Chrome";
  }

  // One existing panel, with separate ephemeral OPI projections. Never send
  // recognized OPI text to the native bridge, telemetry, lookup or storage.
  function renderOpiLab(container,dot,stateLabel,projection=opiLab,live=false){
    var sample=projection.snapshot,near=nearBottom(container);
    container.replaceChildren();
    var colors={"CLIENTE":"#79d5ff","LEP":"#84e8b0","INTÉRPRETE":"#e0b7ff","POR IDENTIFICAR":"#f7cc89"};
    (sample.rows||[]).forEach(function(item){
      var node=createRowNode(),role=node.querySelector(".role"),lang=node.querySelector(".lang"),time=node.querySelector(".time"),txt=node.querySelector(".text");
      var accent=node.querySelector(".accent"),label=Object.prototype.hasOwnProperty.call(colors,item.role)?item.role:"POR IDENTIFICAR";
      if(role){role.textContent=label;role.style.color=colors[label];}
      if(accent)accent.style.background=colors[label];
      if(lang)lang.textContent=core.languageLabel(item.language||"unknown");
      if(time){var sec=Math.floor(item.startMs/1000);time.textContent=String(Math.floor(sec/60)).padStart(2,"0")+":"+String(sec%60).padStart(2,"0");}
      if(txt)txt.textContent=String(item.text||"");
      if(label==="POR IDENTIFICAR"&&typeof projection.assign==="function"&&role){
        ["CLIENTE","LEP"].forEach(function(value){var button=document.createElement("button");button.type="button";button.className="tool";button.textContent=value;button.setAttribute("aria-label","Confirmar "+value);button.addEventListener("click",function(event){if(live?event.isTrusted&&opiLive===projection:opiLab===projection)projection.assign(item.id,value);});role.parentElement.appendChild(button);});
      }
      container.appendChild(node);
    });
    if(!(sample.rows||[]).length){var empty=document.createElement("div");empty.className="empty";empty.textContent=live?"Whisper · esperando la primera intervención":"Prueba OPI sintética · esperando ventanas PCM";container.appendChild(empty);}
    if(dot)dot.className="dot"+(sample.state==="active"?"":" idle");
    if(stateLabel)stateLabel.textContent=(live?"OPI · WHISPER":"OPI · SIMULACIÓN")+(sample.microphonePaused?" · MIC pausado":"")+((sample.gaps||[]).length?" · interrupción registrada":"");
    host.style.display="block";updateAriaVisibility();if(near&&!collapsed)container.scrollTop=container.scrollHeight;
    if(!layout.manual&&!collapsed)schedulePosition();if(collapsed)applyCollapsedState();
  }

  function render(skipUnreadTracking) {
    if (runtimeDisposed) return;
    if((opiLive||opiLivePending)&&(!isCloudCallRoute()||!overlayPreferenceEnabled()||opiLive&&opiLive.callId!==currentCloudCallId()))stopOpiLive("identity-lost",false);
    if (!canShowOnThisPage()) {
      stopOpiLive("identity-lost",false);
      if (host) host.style.display = "none";
      updateAriaVisibility();
      var blockReason = currentBlockReason();
      if (blockReason && (isCloudCallRoute() || host)) {
        reportLifecycle("LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED", {
          reasonCode: blockReason, contextReady: contextReady, pageAllowed: pageAllowed,
          callActive: callActive, sourceTabMatched: isSourceTab, rowCount: rows.length
        }, blockReason === "preference-disabled" ? "warn" : "info", blockReason);
      }
      reportVisibility(blockReason || "not-allowed");
      return;
    }
    ensureHost();
    if (!host || !root) return;
    var container = root.querySelector(".transcript");
    var dot = root.querySelector(".dot");
    var stateLabel = root.querySelector(".stateLabel");
    if (!container) return;

    updateOpiControl();
    if(isLabPage && opiLab){renderOpiLab(container,dot,stateLabel);return;}
    if(!isLabPage&&opiLive){renderOpiLab(container,dot,stateLabel,opiLive,true);return;}
    var wasNearBottom = nearBottom(container);
    var data = [];
    rows.slice(-MAX_HISTORY).forEach(function (item) {
      var spans = item.source === "chrome-live-caption" && typeof core.segmentCaptionText === "function"
        ? core.segmentCaptionText(item.text) : [{ text: item.text, language: item.language || "unknown" }];
      spans.forEach(function (span) { if (span.text.trim()) data.push(Object.assign({}, item, span)); });
    });
    data = data.slice(-MAX_HISTORY);
    var routingKey = rows.length + ":" + data.map(function (item) { return item.language + ":" + item.text.length; }).join("|");
    if (routingKey !== lastLanguageRoutingKey) {
      lastLanguageRoutingKey = routingKey;
      reportLifecycle("LIVE_CAPTION_LANGUAGE_ROUTING", {
        rawRows: rows.length, renderedLanguageSpans: data.length,
        englishSpans: data.filter(function (item) { return item.language === "en"; }).length,
        spanishSpans: data.filter(function (item) { return item.language === "es"; }).length,
        unassignedSpans: data.filter(function (item) { return item.language !== "en" && item.language !== "es"; }).length,
        speakerIdentityVerified: false, microphoneCaptured: false, captionTextStored: false
      });
    }
    var rendered = container.querySelectorAll(".row");
    while (rendered.length > data.length) {
      rendered[rendered.length - 1].remove();
      rendered = container.querySelectorAll(".row");
    }
    data.forEach(function (item, index) {
      var node = rendered[index];
      if (!node) {
        node = createRowNode();
        container.appendChild(node);
      }
      var language = item.language || "unknown";
      node.className = "row" + (language === "es" ? " es" : "") + (item.live ? " live" : "");
      var role = node.querySelector(".role");
      var lang = node.querySelector(".lang");
      var time = node.querySelector(".time");
      var text = node.querySelector(".text");
      var nextText = String(item.text || "");
      var speakerRole = typeof core.roleForSource === "function" ? core.roleForSource(item.source, language) : core.roleForLanguage(language);
      if (role && role.textContent !== speakerRole) role.textContent = speakerRole;
      if (lang && lang.textContent !== core.languageLabel(language)) lang.textContent = core.languageLabel(language);
      if (time) time.textContent = formatTime(item.at);
      if (text && text.textContent !== nextText) renderSmartText(text, nextText);
    });

    var empty = container.querySelector(".empty");
    if (empty) {
      empty.hidden = data.length > 0;
      empty.textContent = youtubeTarget
        ? "Esperando subtítulos del video. Activa CC y reproduce el video."
        : nativeStatusMessage();
    }
    if (dot) dot.className = "dot" + (active ? "" : " idle");
    if (stateLabel) { stateLabel.textContent = active ? "CHROME · EN VIVO" : (sessionEnded ? "HISTORIAL" : nativeStatusMessage()); stateLabel.title = nativeStatusMessage(); }
    host.style.display = "block";
    updateAriaVisibility();
    reportVisibility("render");
    lastBlockedKey = "";
    if (wasNearBottom && !collapsed) {
      container.scrollTop = container.scrollHeight;
      unreadCount = 0;
    } else if (data.length > 0 && skipUnreadTracking !== true) {
      unreadCount = Math.min(999, unreadCount + 1);
    }
    updateUnreadButton();
    if (!layout.manual && !collapsed) schedulePosition();
    if (collapsed) applyCollapsedState();
  }

  function addRow(text, language, source, isLive, timestamp) {
    if (source !== "chrome-live-caption") return;
    var clean = core.normalizeText(text).slice(0, 1500);
    if (!clean) return;
    lastCaptionAt = Date.now();
    source = source === "yo" || source === "chrome-live-caption" ? source : "cliente";
    language = core.resolveLanguage(language, clean);
    var now = Number(timestamp);
    if (!Number.isFinite(now) || now <= 0) now = Date.now();
    var lane = laneForSource(source);
    var candidate = null;

    for (var i = rows.length - 1; i >= 0; i -= 1) {
      if (laneForSource(rows[i].source) !== lane) continue;
      if (now - Number(rows[i].at || 0) > 12000) break;
      candidate = rows[i];
      break;
    }

    if (candidate) {
      var relation = core.captionRelation(candidate.text, clean);
      if (relation === "duplicate") {
        candidate.at = Math.max(Number(candidate.at || 0), now);
        if (language !== "unknown") candidate.language = language;
        if (source === "chrome-live-caption") { candidate.source = source; candidate.live = true; }
        else if (candidate.source !== "chrome-live-caption") { candidate.source = source; candidate.live = !!isLive; }
        render();
        return;
      }
      if (relation === "stale") return;
      if (relation !== "new") {
        var previousAt = Number(candidate.at || 0);
        var previousSource = candidate.source;
        candidate.text = core.mergeCaptionText(candidate.text, clean).slice(0, 4000);
        candidate.at = Math.max(previousAt, now);
        if (language !== "unknown" || candidate.language === "unknown") candidate.language = language;
        if (source === "chrome-live-caption") { candidate.source = source; candidate.live = true; }
        else if (previousSource !== "chrome-live-caption" || now - previousAt > 4500) {
          candidate.source = source;
          candidate.live = !!isLive;
        }
        render();
        return;
      }
    }

    rows.push({ text: clean, language: language, source: source, live: !!isLive, at: now });
    if (rows.length > MAX_HISTORY) rows.splice(0, rows.length - MAX_HISTORY);
    render();
  }

  function hydrateHistory(history) {
    if (!Array.isArray(history)) return;
    var previousScroll = root && root.querySelector(".transcript") ? root.querySelector(".transcript").scrollTop : 0;
    rows = history.filter(function (item) { return item && item.source === "chrome-live-caption"; }).slice(-MAX_HISTORY).map(function (item) {
      return {
        text: core.normalizeText(item && item.text).slice(0, 1500),
        language: core.resolveLanguage(item && item.language, item && item.text),
        source: item && item.source === "yo" ? "yo" : (item && item.source === "chrome-live-caption" ? "chrome-live-caption" : "cliente"),
        live: !!(item && item.live),
        at: Number(item && (item.timestamp || item.at)) || Date.now(),
        id: item && item.id || null
      };
    }).filter(function (item) { return !!item.text; });
    render(true);
    var container = root && root.querySelector(".transcript");
    if (container) {
      container.scrollTop = previousScroll > 0 ? previousScroll : container.scrollHeight;
    }
  }

  function applyContext(result, hydrate) {
    if (!result || result.ok !== true) {
      reportLifecycle("LIVE_CAPTION_OVERLAY_CONTEXT_INVALID", {
        reasonCode: "invalid-context-response", responsePresent: !!result,
        responseOk: !!(result && result.ok === true), contextSyncAttempts: contextSyncAttempts
      }, "warn");
      if (isCloudCallRoute() && overlayPreferenceEnabled()) {
        activateLocalCallFallback("invalid-context-response");
      }
      return false;
    }
    contextReady = true;
    if (result.nativeStatus) nativeStatus = result.nativeStatus;
    config.liveCaptionOverlayEnabled = result.enabled !== false;
    config.liveCaptionOverlayScope = result.scope === "all-tabs" ? "all-tabs" : "source-only";
    sourceTabId = result.sourceTabId != null && Number.isFinite(Number(result.sourceTabId))
      ? Number(result.sourceTabId) : null;
    youtubeTarget = isYoutubeTargetPage();
    var localCallRoute = isCloudCallRoute() && overlayPreferenceEnabled();
    isSourceTab = result.isSourceTab === true || localCallRoute;
    callActive = result.callActive === true || localCallRoute;
    sessionEnded = !callActive && result.sessionEnded === true;
    pageAllowed = result.pageAllowed === true || youtubeTarget || localCallRoute;
    if (hydrate && Array.isArray(result.history)) hydrateHistory(result.history);
    reportLifecycle("LIVE_CAPTION_OVERLAY_CONTEXT_APPLIED", {
      enabled: overlayPreferenceEnabled(), scope: config.liveCaptionOverlayScope,
      pageAllowed: pageAllowed, callActive: callActive, sourceTabMatched: isSourceTab,
      sourceTabKnown: sourceTabId != null, routeFallbackApplied: localCallRoute && result.pageAllowed !== true,
      historyRows: Array.isArray(result.history) ? result.history.length : rows.length,
      contextSyncAttempts: contextSyncAttempts, contextSyncFailures: contextSyncFailures
    }, "info", "context-applied:" + String(localCallRoute) + ":" + String(pageAllowed) + ":" + String(isSourceTab));
    if (canShowOnThisPage()) ensureHost();
    render();
    return true;
  }

  function scheduleContextRetry(reasonCode) {
    if (runtimeDisposed) return;
    if (contextRetryTimer || !overlayPreferenceEnabled()) return;
    if (!isCloudCallRoute() && !host && contextSyncAttempts >= 5) return;
    var delay = contextRetryDelayMs;
    contextRetryDelayMs = Math.min(15000, contextRetryDelayMs * 2);
    reportLifecycle("LIVE_CAPTION_OVERLAY_CONTEXT_RETRY_SCHEDULED", {
      reasonCode: reasonCode || "context-sync-failed", attempt: contextSyncAttempts,
      delayMs: delay, activeCallRoute: isCloudCallRoute()
    }, "warn", "retry:" + String(contextSyncAttempts) + ":" + String(delay));
    contextRetryTimer = setTimeout(function () {
      contextRetryTimer = null;
      syncContext(contextSyncPendingHydrate);
    }, delay);
  }

  function cancelContextRetry() {
    if (contextRetryTimer) clearTimeout(contextRetryTimer);
    contextRetryTimer = null;
    contextRetryDelayMs = 500;
  }

  function activateLocalCallFallback(reasonCode) {
    if (!isCloudCallRoute() || !overlayPreferenceEnabled()) return false;
    var wasReady = contextReady;
    contextReady = true;
    pageAllowed = true;
    isSourceTab = true;
    callActive = true;
    sessionEnded = false;
    reportLifecycle("LIVE_CAPTION_OVERLAY_LOCAL_ROUTE_FALLBACK", {
      reasonCode: String(reasonCode || "call-route-reconciliation-pending"),
      contextReadyFromServiceWorker: wasReady, sourceTabKnown: sourceTabId != null,
      preferenceEnabled: overlayPreferenceEnabled()
    }, "warn", "local-route-fallback:" + String(currentCloudCallId()) + ":" + String(reasonCode || "pending"));
    ensureHost();
    render(true);
    return true;
  }

  function syncContext(hydrate) {
    if (runtimeDisposed) return;
    if (contextSyncInFlight) {
      contextSyncPendingHydrate = contextSyncPendingHydrate || hydrate === true;
      return;
    }
    contextSyncInFlight = true;
    contextSyncAttempts += 1;
    var attempt = contextSyncAttempts;
    var requestStartedAt = Date.now();
    try {
      chrome.runtime.sendMessage({ type: "SIGNAL_CAPTION_OVERLAY_HELLO" }, function (result) {
        if (runtimeDisposed) return;
        var runtimeError = chrome.runtime.lastError;
        contextSyncInFlight = false;
        if (runtimeError || !result || result.ok !== true) {
          contextSyncFailures += 1;
          reportLifecycle("LIVE_CAPTION_OVERLAY_CONTEXT_SYNC_FAILED", {
            reasonCode: runtimeError ? "runtime-message-error" : (!result ? "empty-response" : "invalid-response"),
            errorType: runtimeError ? "RuntimeMessageError" : "NoValidContext",
            attempt: attempt, durationMs: Math.max(0, Date.now() - requestStartedAt),
            activeCallRoute: isCloudCallRoute(), failureCount: contextSyncFailures
          }, "warn");
          if (isCloudCallRoute() && overlayPreferenceEnabled()) {
            activateLocalCallFallback(runtimeError ? "runtime-message-error" : "context-response-invalid");
          }
          scheduleContextRetry(runtimeError ? "runtime-message-error" : "invalid-context-response");
        } else {
          cancelContextRetry();
          contextSyncFailures = 0;
          applyContext(result, hydrate === true);
          if (isCloudCallRoute() && overlayPreferenceEnabled() && !canShowOnThisPage()) {
            activateLocalCallFallback("call-route-context-gate-recovery");
          }
        }
        if (contextSyncPendingHydrate) {
          var pendingHydrate = contextSyncPendingHydrate;
          contextSyncPendingHydrate = false;
          setTimeout(function () { syncContext(pendingHydrate); }, 0);
        }
      });
    } catch (error) {
      contextSyncInFlight = false;
      contextSyncFailures += 1;
      reportLifecycle("LIVE_CAPTION_OVERLAY_CONTEXT_SYNC_FAILED", {
        reasonCode: "send-message-threw", errorType: String(error && error.name || "Error").slice(0, 80),
        attempt: attempt, durationMs: Math.max(0, Date.now() - requestStartedAt),
        activeCallRoute: isCloudCallRoute(), failureCount: contextSyncFailures
      }, "warn");
      if (isCloudCallRoute() && overlayPreferenceEnabled()) {
        activateLocalCallFallback("send-message-threw");
      }
      scheduleContextRetry("send-message-threw");
    }
  }

  function applyConfig(next) {
    config = Object.assign({}, config, next || {});
    if (isLabPage) {config.liveCaptionOverlayEnabled=true;config.liveCaptionOverlayScope="source-only";}
    youtubeTarget = isYoutubeTargetPage();
    if (!overlayPreferenceEnabled()) {
      var disabledReason = config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled";
      stopOpiLive("identity-lost",false);
      active = false;
      cancelContextRetry();
      if (host) host.style.display = "none";
      updateAriaVisibility();
      reportLifecycle("LIVE_CAPTION_OVERLAY_ACTIVATION_BLOCKED", {
        reasonCode: disabledReason, contextReady: contextReady,
        hostConnected: !!(host && host.isConnected)
      }, disabledReason === "preference-disabled" ? "warn" : "info", disabledReason);
      reportVisibility(disabledReason);
      return;
    }
    if (isCloudCallRoute() && !contextReady) activateLocalCallFallback("preference-enabled-on-call-route");
    if (canShowOnThisPage()) ensureHost();
    render(true);
  }

  function schedulePosition() {
    if (runtimeDisposed) return;
    if (positionRaf) return;
    positionRaf = requestAnimationFrame(function () {
      positionRaf = null;
      if (!layout.manual && !collapsed) positionOverlay();
    });
  }

  chrome.storage.local.get(["effectifConfig", "signalCaptionOverlayCollapsed", isLabPage ? "signalLabOverlayLayout" : "signalCaptionOverlayLayout"], function (stored) {
    if (runtimeDisposed) return;
    runtimeStorageReady = true;
    config = Object.assign({}, config, stored.effectifConfig || {});
    collapsed = !isLabPage && stored.signalCaptionOverlayCollapsed === true;
    if (isLabPage) {config.liveCaptionOverlayEnabled=true;config.liveCaptionOverlayScope="source-only";}
    var saved = isLabPage ? stored.signalLabOverlayLayout : stored.signalCaptionOverlayLayout;
    if (saved && typeof saved === "object") {
      layout = {
        left: Number.isFinite(Number(saved.left)) ? Number(saved.left) : null,
        top: Number.isFinite(Number(saved.top)) ? Number(saved.top) : null,
        width: clamp(saved.width, 300, 900),
        height: clamp(saved.height, 190, 820),
        manual: saved.manual === true
      };
    }
    if (isCloudCallRoute() && overlayPreferenceEnabled()) {
      activateLocalCallFallback("initial-storage-call-route");
    }
    startRecoveryWatchdogs();
    syncContext(true);
    if (canShowOnThisPage()) { ensureHost(); applyLayout(); applyCollapsedState(); render(); }
  });

  function startRecoveryWatchdogs() {
    if (runtimeDisposed) return;
    if (!routeWatchTimer) {
      routeWatchTimer = setInterval(function () {
        if (runtimeDisposed) return;
        try { if (!chrome.runtime.getManifest()) throw new Error("runtime-invalidated"); }
        catch (_) { disposeOverlay("runtime-invalidated"); return; }
        var routeKey = location.pathname + location.search;
        if (routeKey !== lastRouteKey) {
          stopOpiLive("identity-lost",false);
          var previousPath = safeRoutePath(lastRouteKey.split("?")[0]);
          lastRouteKey = routeKey;
          reportLifecycle("LIVE_CAPTION_OVERLAY_ROUTE_CHANGED", {
            previousRoute: previousPath, currentRoute: safeRoutePath(location.pathname),
            activeCallRoute: isCloudCallRoute()
          }, "info");
          if (isCloudCallRoute() && overlayPreferenceEnabled()) {
            activateLocalCallFallback("spa-call-route-observed");
          }
          syncContext(true);
        }
        if (isCloudCallRoute() && overlayPreferenceEnabled()) {
          if (!contextReady || !pageAllowed) activateLocalCallFallback("call-route-watchdog-context-recovery");
          if (!host || !host.isConnected || host.style.display === "none" || !root) {
            reportLifecycle("LIVE_CAPTION_OVERLAY_RECOVERY_ATTEMPTED", {
              reasonCode: !host || !host.isConnected ? "host-missing" : (!root ? "shadow-root-missing" : "host-hidden"),
              hostConnected: !!(host && host.isConnected), shadowRootReady: !!root,
              contextReady: contextReady, pageAllowed: pageAllowed, callActive: callActive,
              retryCount: contextSyncAttempts
            }, "warn");
            render(true);
            if (!host || !host.isConnected || !root) ensureHost();
          }
        }
      }, 1000);
    }
    if (!healthWatchTimer) {
      healthWatchTimer = setInterval(function () {
        if (!isCloudCallRoute() && !host) return;
        var rect = host && host.isConnected ? host.getBoundingClientRect() : null;
        reportLifecycle("LIVE_CAPTION_OVERLAY_HEALTH", {
          activeCallRoute: isCloudCallRoute(), contextReady: contextReady, pageAllowed: pageAllowed,
          callActive: callActive, sourceTabMatched: isSourceTab, sourceTabKnown: sourceTabId != null,
          hostConnected: !!(host && host.isConnected), shadowRootReady: !!root,
          visible: !!(host && host.isConnected && host.style.display !== "none" && rect && rect.width > 0),
          display: host && host.isConnected ? host.style.display : "unmounted",
          rowCount: rows.length, active: active, sessionEnded: sessionEnded,
          lastCaptionAgeMs: lastCaptionAt > 0 ? Math.max(0, Date.now() - lastCaptionAt) : null,
          contextSyncAttempts: contextSyncAttempts, contextSyncFailures: contextSyncFailures,
          documentReadyState: document.readyState || "unknown", online: navigator.onLine !== false
        }, "info");
        lastHealthAt = Date.now();
      }, 15000);
    }
  }

  function stopRecoveryWatchdogs() {
    if (routeWatchTimer) clearInterval(routeWatchTimer);
    if (healthWatchTimer) clearInterval(healthWatchTimer);
    if (contextRetryTimer) clearTimeout(contextRetryTimer);
    routeWatchTimer = null;
    healthWatchTimer = null;
    contextRetryTimer = null;
  }

  function onOverlayStorageChanged(changes, area) {
    if (runtimeDisposed) return;
    if (area !== "local") return;
    if (changes.signalCaptionOverlayCollapsed) { collapsed=!isLabPage && changes.signalCaptionOverlayCollapsed.newValue===true; applyCollapsedState(); updateUnreadButton(); }
    if (changes.effectifConfig) {
      config = Object.assign({}, config, changes.effectifConfig.newValue || {});
      syncContext(true);
      applyConfig(changes.effectifConfig.newValue || {});
    }
    if (!isLabPage && changes.signalCaptionOverlayLayout && changes.signalCaptionOverlayLayout.newValue) {
      var saved = changes.signalCaptionOverlayLayout.newValue;
      layout = {
        left: Number.isFinite(Number(saved.left)) ? Number(saved.left) : null,
        top: Number.isFinite(Number(saved.top)) ? Number(saved.top) : null,
        width: clamp(saved.width, 300, 900),
        height: clamp(saved.height, 190, 820),
        manual: saved.manual === true
      };
      applyLayout();
      if (collapsed) applyCollapsedState();
    }
  }
  chrome.storage.onChanged.addListener(onOverlayStorageChanged);

  function onOverlayRuntimeMessage(message, sender, sendResponse) {
    if (runtimeDisposed) return false;
    if (message && message.type === "SIGNAL_CAPTION_OVERLAY_PROBE") {
      if (typeof sendResponse === "function") sendResponse({ ok: true, ready: runtimeStorageReady, runtimeVersion: runtimeVersion,
        enabled: overlayPreferenceEnabled(), hostMounted: !!(host && host.isConnected && root),
        contextReady: contextReady, rowCount: rows.length, renderedDomRows: root ? root.querySelectorAll(".row").length : 0, callActive: callActive });
      return false;
    }
    if (!message) return;
    if (!!message.labOnly !== isLabPage && /^SIGNAL_CAPTION_/.test(message.type)) return false;
    if (message.type === "SIGNAL_YOUTUBE_CAPTION_PREVIEW_STATUS") {
      if (youtubeTarget) {
        active = message.active === true;
        if (host) render(true);
      }
    } else if (message.type === "SIGNAL_CAPTION_UPDATE") {
      if(isLabPage&&opiLab||opiLive)return false;
      var caption = message.caption || {};
      if (!caption.text || caption.source !== "chrome-live-caption" || caption.native !== true || !canShowOnThisPage()) return;
      active = true;
      sessionEnded = false;
      addRow(caption.text, caption.language, caption.source, caption.live, caption.timestamp);
    } else if (message.type === "SIGNAL_CAPTION_NATIVE_STATUS") {
      nativeStatus = message;
      active = message.captionFresh === false
        ? false
        : (message.active === true || (message.captionFresh == null && message.visible === true));
      if (host) render(true);
    } else if (message.type === "SIGNAL_CAPTION_SESSION_RESET") {
      if(isLabPage)clearOpiLabProjection();
      stopOpiLive("identity-lost",false);
      rows = [];
      active = false;
      sessionEnded = false;
      unreadCount = 0;
      if (root) {
        var container = root.querySelector(".transcript");
        if (container) container.scrollTop = 0;
      }
      render(true);
      syncContext(false);
    } else if (message.type === "SIGNAL_CAPTION_SESSION_END") {
      stopOpiLive("identity-lost",false);
      active = false;
      callActive = false;
      sessionEnded = rows.length > 0;
      render(true);
    } else if (message.type === "EFFECTIF_SCREENSHOT_PREPARE") {
      if (host && host.isConnected && screenshotPreviousVisibility === null) {
        screenshotPreviousVisibility = host.style.visibility;
        host.style.visibility = "hidden";
      }
    } else if (message.type === "EFFECTIF_SCREENSHOT_RESTORE") {
      if (host && host.isConnected) {
        host.style.visibility = screenshotPreviousVisibility === null ? "" : screenshotPreviousVisibility;
      }
      screenshotPreviousVisibility = null;
    } else if (message.type === "EFFECTIF_HOTLOAD_REPLACE") {
      disposeOverlay("hotload-replace");
    }
  }
  chrome.runtime.onMessage.addListener(onOverlayRuntimeMessage);


  if (window) {
    listen(window, "pointermove", handlePointerMove, true);
    listen(window, "pointerup", handlePointerUp, true);
    listen(window, "pointercancel", handlePointerUp, true);
    listen(window, "resize", function () {
      applyLayout();
      schedulePosition();
    });
    listen(window, "scroll", schedulePosition, true);
    if (window.visualViewport) {
      listen(window.visualViewport, "resize", schedulePosition);
      listen(window.visualViewport, "scroll", schedulePosition);
    }
    listen(window, "pagehide", function () {
      stopOpiLive("identity-lost",false);
      if (saveLayoutTimer) clearTimeout(saveLayoutTimer);
      stopRecoveryWatchdogs();
      if (host) host.remove();
      host = null;
      root = null;
      reportLifecycle("LIVE_CAPTION_OVERLAY_PAGEHIDE", { hostRemoved: true }, "info");
    });
  }

  if (document.body && typeof MutationObserver === "function") {
    var mutationObserver = new MutationObserver(function (mutations) {
      if (layout.manual || collapsed || !canShowOnThisPage()) return;
      var relevant = mutations.some(function (mutation) {
        return !(host && (mutation.target === host || host.contains(mutation.target)));
      });
      if (relevant) schedulePosition();
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "aria-hidden", "disabled"]
    });
  }

  youtubeTarget = isYoutubeTargetPage();
})();