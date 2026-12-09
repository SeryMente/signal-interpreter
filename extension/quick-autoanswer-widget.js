(function () {
  "use strict";

  if (globalThis.__siQuickWidgetLifecycle) return;
  globalThis.__siQuickWidgetLifecycle = true;
  var WIDGET_ID = "signal-interpreter-quick-autoanswer-widget";
  var STYLE_ID = "signal-interpreter-quick-autoanswer-widget-style";
  var ALLOWED_ROUTE = /^\/profile(?:\/[^/]+)?(?:\/(?:appointments|statistics))?$/;
  var POLL_MS = 1000;
  var ROUTE_POLL_MS = 200;
  var widget = null;
  var styleNode = null;
  var refreshBusy = false;
  var interactionBusy = false;
  var refreshTimer = null;
  var routeTimer = null;
  var disposed = false;
  var lastPath = location.pathname;
  var generation = 0, refreshPending = false, refreshSoon = null;
  var recovery = false, safeSince = null, statusVerified = false;
  var historyHooks = [];
  function setValue(node, key, value) { if (node[key] !== value) node[key] = value; }
  function hideWidget() {
    statusVerified = false;
    recovery = true; safeSince = null;
    if (!widget || !widget.isConnected) return;
    setValue(widget, "hidden", true);
    widget.querySelectorAll("input,select").forEach(function (control) { setValue(control, "disabled", true); });
  }
  function invalidate() { generation++; hideWidget(); }
  function scheduleRefresh() {
    if (disposed) return;
    if (refreshBusy || interactionBusy) { refreshPending = true; return; }
    if (refreshSoon !== null) return;
    refreshSoon = setTimeout(function () { refreshSoon = null; refresh(); }, 50);
  }
  function resumePending() { if (refreshPending) { refreshPending = false; scheduleRefresh(); } }
  function finishInteraction() { interactionBusy = false; resumePending(); scheduleRefresh(); }
  function hasActiveCall(s) {
    var lease = s && s.hotLoadLease || {};
    return !!(s && (String(s.callId || "").trim() || s.callStartedAt || s.pendingCall ||
      s.pendingCallEnd || lease.phase === "active-call" || String(lease.callId || "").trim()));
  }

  function routeAllowed() {
    return location.origin === "https://app.cloudinterpreter.com" && ALLOWED_ROUTE.test(location.pathname);
  }

  function removeWidget() {
    statusVerified = false;
    var current = widget || document.getElementById(WIDGET_ID);
    if (current && current.parentNode) current.parentNode.removeChild(current);
    widget = null;
    if (styleNode && styleNode.parentNode) styleNode.parentNode.removeChild(styleNode);
    styleNode = null;
  }

  function setStatus(message, isError) {
    var statusNode = widget && widget.querySelector("[data-role=status]");
    if (!statusNode) return;
    setValue(statusNode, "textContent", message || "");
    setValue(statusNode.dataset, "state", isError ? "error" : "info");
  }

  function ensureWidget() {
    if (widget && widget.isConnected) return widget;
    var existing = document.getElementById(WIDGET_ID);
    if (existing) existing.remove();
    var oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle) oldStyle.remove();

    styleNode = document.createElement("style");
    styleNode.id = STYLE_ID;
    styleNode.textContent =
      "#" + WIDGET_ID + "{position:fixed;right:18px;bottom:18px;z-index:2147483000;width:270px;max-width:calc(100vw - 28px);box-sizing:border-box;padding:12px;border:1px solid rgba(148,163,184,.38);border-radius:14px;background:#0f172a;color:#eef2ff;box-shadow:0 12px 32px rgba(2,6,23,.32);font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;}" +
      "#" + WIDGET_ID + "[hidden]{display:none!important;}" +
      "#" + WIDGET_ID + " *{box-sizing:border-box;}" +
      "#" + WIDGET_ID + " .siq-head{display:flex;align-items:center;justify-content:space-between;gap:12px;}" +
      "#" + WIDGET_ID + " .siq-title{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.01em;}" +
      "#" + WIDGET_ID + " .siq-dot{width:8px;height:8px;border-radius:50%;background:#64748b;flex:none;}" +
      "#" + WIDGET_ID + " .siq-dot[data-on=true]{background:#34d399;box-shadow:0 0 0 3px rgba(52,211,153,.15);}" +
      "#" + WIDGET_ID + " .siq-toggle{display:inline-flex;align-items:center;gap:8px;cursor:pointer;white-space:nowrap;font-weight:700;}" +
      "#" + WIDGET_ID + " .siq-toggle input{width:36px;height:20px;margin:0;accent-color:#10b981;cursor:pointer;}" +
      "#" + WIDGET_ID + " .siq-details{display:flex;align-items:center;gap:9px;margin-top:10px;padding-top:10px;border-top:1px solid rgba(148,163,184,.2);}" +
      "#" + WIDGET_ID + " .siq-details label{color:#cbd5e1;font-size:12px;}" +
      "#" + WIDGET_ID + " select{margin-left:auto;max-width:112px;min-height:32px;padding:4px 8px;border:1px solid rgba(148,163,184,.4);border-radius:8px;background:#1e293b;color:#f8fafc;font:inherit;}" +
      "#" + WIDGET_ID + " .siq-visibility{display:flex;align-items:center;justify-content:flex-end;gap:7px;margin-top:9px;color:#cbd5e1;font-size:11px;}" +
      "#" + WIDGET_ID + " .siq-visibility input{width:17px;height:17px;margin:0;accent-color:#38bdf8;}" +
      "#" + WIDGET_ID + " [data-role=status]{display:block;margin-top:8px;color:#a7b6c8;font-size:11px;min-height:32px;overflow-wrap:anywhere;}" +
      "#" + WIDGET_ID + " [data-role=status][data-state=error]{color:#fca5a5;}" +
      "#" + WIDGET_ID + " input:focus-visible,#" + WIDGET_ID + " select:focus-visible{outline:3px solid #7dd3fc;outline-offset:3px;}" +
      "@media(max-width:600px){#" + WIDGET_ID + "{right:10px;bottom:10px;width:245px;}}";

    (document.head || document.documentElement).appendChild(styleNode);
    widget = document.createElement("section");
    widget.id = WIDGET_ID;
    widget.hidden = true;
    widget.setAttribute("role", "region");
    widget.setAttribute("aria-label", "Control flotante de Auto-Answer");
    widget.innerHTML =
      '<div class="siq-head"><span class="siq-title"><i class="siq-dot" data-role="dot"></i>Auto-Answer</span>' +
      '<label class="siq-toggle"><span data-role="label">OFF</span><input data-role="toggle" type="checkbox" aria-label="Activar Auto-Answer"></label></div>' +
      '<div class="siq-details"><label for="siq-idle">Pausar tras inactividad</label>' +
      '<select id="siq-idle" data-role="idle" aria-label="Minutos de inactividad"><option value="60">1 min</option><option value="180">3 min</option><option value="300">5 min</option><option value="600">10 min</option></select></div>' +
      '<label class="siq-visibility"><input data-role="visibility" type="checkbox" checked aria-label="Mostrar este overlay"><span>Mostrar este overlay</span></label>' +
      '<small data-role="status" role="status" aria-live="polite">Comprobando presencia…</small>';

    (document.body || document.documentElement).appendChild(widget);
    widget.querySelector("[data-role=toggle]").addEventListener("change", onToggle);
    widget.querySelector("[data-role=idle]").addEventListener("change", onIdleChange);
    widget.querySelector("[data-role=visibility]").addEventListener("change", onVisibilityChange);
    return widget;
  }

  function render(state) {
    if (!routeAllowed() || !state || state.allowed !== true || state.visible !== true || state.activeCall === true) {
      hideWidget();
      return;
    }
    ensureWidget();
    var on = state.autoAnswerEnabled === true && state.armed === true;
    var toggle = widget.querySelector("[data-role=toggle]");
    var label = widget.querySelector("[data-role=label]");
    var dot = widget.querySelector("[data-role=dot]");
    var idle = widget.querySelector("[data-role=idle]");
    var visibility = widget.querySelector("[data-role=visibility]");
    setValue(toggle, "checked", on);
    setValue(toggle, "disabled", state.labLocked === true || interactionBusy);
    setValue(label, "textContent", on ? "ON" : "OFF");
    setValue(dot.dataset, "on", on ? "true" : "false");
    var seconds = Number(state.idleSeconds) || 300;
    setValue(idle, "value", String([60, 180, 300, 600].includes(seconds) ? seconds : 300));
    setValue(idle, "disabled", state.labLocked === true || interactionBusy);
    if (visibility) { setValue(visibility, "checked", true); setValue(visibility, "disabled", interactionBusy); }
    if (state.labLocked) setStatus("Bloqueado por el modo de laboratorio", true);
    else if (on) setStatus("Disponible · solo llamadas telefónicas", false);
    else if (state.presence && state.presence.reason && state.presence.reason !== "manual-pause") {
      setStatus("NO LISTO · " + String(state.presence.reason).replace(/-/g, " "), true);
    } else setStatus("Pausado · activa solo cuando estés disponible", false);
    statusVerified = true;
    setValue(widget, "hidden", false);
  }

  async function refresh() {
    if (disposed || refreshBusy || interactionBusy) return;
    if (!routeAllowed()) {
      removeWidget();
      return;
    }
    refreshBusy = true;
    var epoch = generation, requestedPath = location.pathname;
    function current() {
      return !disposed && !interactionBusy && epoch === generation &&
        requestedPath === location.pathname && routeAllowed();
    }
    try {
      var timeout;
      var result;
      try {
        result = await Promise.race([
          chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_STATUS" }),
          new Promise(function (_, reject) { timeout = setTimeout(function () { reject(new Error("status-timeout")); }, 3000); })
        ]);
      } finally { if (timeout !== undefined) clearTimeout(timeout); }
      if (!current()) return;
      if (!result || result.ok !== true || result.allowed !== true || result.activeCall !== false || result.visible !== true) {
        hideWidget();
        return;
      }
      // Fail closed while status is unknown. Restore only after two separated positive replies.
      if (recovery) {
        var now = performance.now();
        if (safeSince === null) { safeSince = now; return; }
        if (now - safeSince < 700) return;
        recovery = false; safeSince = null;
      }
      render(result);
    } catch (_) {
      if (current()) hideWidget();
    } finally {
      refreshBusy = false;
      resumePending();
    }
  }

  async function onToggle(event) {
    if (!routeAllowed() || !statusVerified || !widget || widget.hidden || interactionBusy) return;
    var control = event.currentTarget;
    var idle = Number(widget.querySelector("[data-role=idle]").value) || 300;
    var enabled = control.checked;
    interactionBusy = true;
    control.disabled = true;
    setStatus(enabled ? "Verificando presencia del equipo…" : "Pausando Auto-Answer…", false);
    try {
      var result = await chrome.runtime.sendMessage({
        type: enabled ? "SIGNAL_PROFILE_WIDGET_ARM" : "SIGNAL_PROFILE_WIDGET_PAUSE",
        idleSeconds: idle
      });
      if (!result || result.ok !== true) {
        control.checked = false;
        setStatus(result && result.error ? String(result.error).replace(/-/g, " ") : "No se pudo verificar presencia", true);
      } else {
        setStatus(enabled ? "Auto-Answer activado" : "Auto-Answer pausado", false);
      }
    } catch (_) {
      control.checked = false;
      setStatus("Servicio de presencia no disponible", true);
    } finally {
      finishInteraction();
    }
  }

  async function onIdleChange(event) {
    if (!routeAllowed() || !statusVerified || !widget || widget.hidden || interactionBusy) return;
    var control = event.currentTarget;
    var seconds = Number(control.value);
    interactionBusy = true;
    control.disabled = true;
    try {
      var result = await chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_IDLE_SET", idleSeconds: seconds });
      if (!result || result.ok !== true) {
        setStatus(result && result.error ? String(result.error).replace(/-/g, " ") : "No se pudo guardar el límite", true);
      } else {
        setStatus(result.confirmationRequired ? "Nuevo límite: confirma Auto-Answer antes de tomar llamadas" : "Límite sin cambios", result.confirmationRequired === true);
      }
    } catch (_) {
      setStatus("No se pudo guardar el límite", true);
    } finally {
      finishInteraction();
    }
  }

  async function onVisibilityChange(event) {
    var control = event.currentTarget;
    if (control.checked || !routeAllowed() || !statusVerified || !widget || widget.hidden || interactionBusy) return;
    control.disabled = true;
    interactionBusy = true;
    setStatus("Ocultando el overlay…", false);
    try {
      var result = await chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_HIDE" });
      if (!result || result.ok !== true) {
        control.checked = true;
        setStatus("No se pudo ocultar el overlay", true);
        return;
      }
      invalidate();
    } catch (_) {
      if (control && control.isConnected) control.checked = true;
      setStatus("No se pudo ocultar el overlay", true);
    } finally {
      finishInteraction();
    }
  }

  function routeCheck() {
    if (disposed) return;
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      invalidate();
      if (!routeAllowed()) removeWidget();
      else scheduleRefresh();
    } else if (!routeAllowed()) {
      removeWidget();
    }
  }

  function dispose() {
    disposed = true;
    generation++;
    if (refreshSoon !== null) clearTimeout(refreshSoon);
    if (refreshTimer) clearInterval(refreshTimer);
    if (routeTimer) clearInterval(routeTimer);
    removeWidget();
    window.removeEventListener("popstate", routeCheck);
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("pageshow", onPageShow);
    chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    chrome.storage.onChanged.removeListener(onStorageChange);
    historyHooks.forEach(function (h) { if (history[h.method] === h.wrapper) history[h.method] = h.original; });
    delete globalThis.__siQuickWidgetLifecycle;
  }

  function onRuntimeMessage(message) {
    if (message && message.type === "SIGNAL_PROFILE_WIDGET_FORCE_REMOVE") invalidate();
  }
  function onStorageChange(changes, area) {
    if (area !== "local" || disposed) return;
    var c = changes.effectifConfig, before = c && c.oldValue || {}, after = c && c.newValue || {};
    var visibilityChanged = c && ["overlaysGlobalEnabled","quickAutoAnswerWidgetEnabled"].some(function(k){return before[k] !== after[k];});
    var controlChanged = c && ["autoAnswerEnabled","presenceIdleSeconds"].some(function(k){return before[k] !== after[k];});
    var s = changes.effectifState;
    var activeBefore = s && hasActiveCall(s.oldValue), activeAfter = s && hasActiveCall(s.newValue);
    if (visibilityChanged || (s && activeBefore !== activeAfter) || (activeAfter && statusVerified)) {
      generation++;
      if (activeAfter || (visibilityChanged && (after.overlaysGlobalEnabled === false || after.quickAutoAnswerWidgetEnabled === false))) hideWidget();
      scheduleRefresh();
    } else if (controlChanged || changes.signalPresenceGuard || changes.signalLabLock) scheduleRefresh();
  }
  function onPageHide(event) { if (event.persisted) invalidate(); else dispose(); }
  function onPageShow(event) { if (event.persisted && !disposed) { invalidate(); routeCheck(); scheduleRefresh(); } }
  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  chrome.storage.onChanged.addListener(onStorageChange);

  ["pushState", "replaceState"].forEach(function (method) {
    var original = history[method];
    if (typeof original !== "function") return;
    var wrapper = function () {
      var result = original.apply(this, arguments);
      routeCheck();
      return result;
    };
    history[method] = wrapper;
    historyHooks.push({method:method,original:original,wrapper:wrapper});
  });

  window.addEventListener("popstate", routeCheck);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("pageshow", onPageShow);
  if (routeAllowed()) refresh();
  refreshTimer = setInterval(refresh, POLL_MS);
  routeTimer = setInterval(routeCheck, ROUTE_POLL_MS);
})();