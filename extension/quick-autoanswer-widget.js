(function () {
  "use strict";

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

  function routeAllowed() {
    return location.origin === "https://app.cloudinterpreter.com" && ALLOWED_ROUTE.test(location.pathname);
  }

  function removeWidget() {
    var current = widget || document.getElementById(WIDGET_ID);
    if (current && current.parentNode) current.parentNode.removeChild(current);
    widget = null;
    if (styleNode && styleNode.parentNode) styleNode.parentNode.removeChild(styleNode);
    styleNode = null;
  }

  function setStatus(message, isError) {
    var statusNode = widget && widget.querySelector("[data-role=status]");
    if (!statusNode) return;
    statusNode.textContent = message || "";
    statusNode.dataset.state = isError ? "error" : "info";
  }

  function ensureWidget() {
    if (widget && widget.isConnected) return widget;
    var existing = document.getElementById(WIDGET_ID);
    if (existing) existing.remove();

    styleNode = document.createElement("style");
    styleNode.id = STYLE_ID;
    styleNode.textContent =
      "#" + WIDGET_ID + "{position:fixed;right:18px;bottom:18px;z-index:2147483000;width:270px;max-width:calc(100vw - 28px);box-sizing:border-box;padding:12px;border:1px solid rgba(148,163,184,.38);border-radius:14px;background:rgba(15,23,42,.96);color:#eef2ff;box-shadow:0 12px 32px rgba(2,6,23,.32);font:13px/1.4 system-ui,-apple-system,Segoe UI,sans-serif;backdrop-filter:blur(12px);}" +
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
      "#" + WIDGET_ID + " [data-role=status]{display:block;margin-top:8px;color:#a7b6c8;font-size:11px;min-height:16px;}" +
      "#" + WIDGET_ID + " [data-role=status][data-state=error]{color:#fca5a5;}" +
      "#" + WIDGET_ID + " input:focus-visible,#" + WIDGET_ID + " select:focus-visible{outline:3px solid #7dd3fc;outline-offset:3px;}" +
      "@media(max-width:600px){#" + WIDGET_ID + "{right:10px;bottom:10px;width:245px;}}";

    (document.head || document.documentElement).appendChild(styleNode);
    widget = document.createElement("section");
    widget.id = WIDGET_ID;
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
      removeWidget();
      return;
    }
    ensureWidget();
    var on = state.autoAnswerEnabled === true && state.armed === true;
    var toggle = widget.querySelector("[data-role=toggle]");
    var label = widget.querySelector("[data-role=label]");
    var dot = widget.querySelector("[data-role=dot]");
    var idle = widget.querySelector("[data-role=idle]");
    var visibility = widget.querySelector("[data-role=visibility]");
    toggle.checked = on;
    toggle.disabled = state.labLocked === true || interactionBusy;
    label.textContent = on ? "ON" : "OFF";
    dot.dataset.on = on ? "true" : "false";
    var seconds = Number(state.idleSeconds) || 300;
    idle.value = String([60, 180, 300, 600].includes(seconds) ? seconds : 300);
    idle.disabled = state.labLocked === true || interactionBusy;
    if (visibility) visibility.checked = true;
    if (state.labLocked) setStatus("Bloqueado por el modo de laboratorio", true);
    else if (on) setStatus("Disponible · solo llamadas telefónicas", false);
    else if (state.presence && state.presence.reason && state.presence.reason !== "manual-pause") {
      setStatus("NO LISTO · " + String(state.presence.reason).replace(/-/g, " "), true);
    } else setStatus("Pausado · activa solo cuando estés disponible", false);
  }

  async function refresh() {
    if (disposed || refreshBusy || interactionBusy) return;
    if (!routeAllowed()) {
      removeWidget();
      return;
    }
    refreshBusy = true;
    try {
      var result = await chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_STATUS" });
      if (!result || result.ok !== true || result.allowed !== true || result.activeCall === true || result.visible !== true) {
        removeWidget();
        return;
      }
      render(result);
    } catch (_) {
      removeWidget();
    } finally {
      refreshBusy = false;
    }
  }

  async function onToggle(event) {
    if (!routeAllowed()) {
      removeWidget();
      return;
    }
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
      interactionBusy = false;
      refresh();
    }
  }

  async function onIdleChange(event) {
    if (!routeAllowed()) {
      removeWidget();
      return;
    }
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
      interactionBusy = false;
      refresh();
    }
  }

  async function onVisibilityChange(event) {
    var control = event.currentTarget;
    if (control.checked) return;
    control.disabled = true;
    interactionBusy = true;
    setStatus("Ocultando el overlay…", false);
    try {
      var result = await chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_HIDE" });
      if (!result || result.ok !== true) {
        control.checked = true;
        setStatus("No se pudo ocultar el overlay", true);
        interactionBusy = false;
        refresh();
        return;
      }
      removeWidget();
    } catch (_) {
      if (control && control.isConnected) control.checked = true;
      interactionBusy = false;
      refresh();
    }
  }

  function routeCheck() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      if (!routeAllowed()) removeWidget();
      else refresh();
    } else if (!routeAllowed()) {
      removeWidget();
    }
  }

  function dispose() {
    disposed = true;
    if (refreshTimer) clearInterval(refreshTimer);
    if (routeTimer) clearInterval(routeTimer);
    removeWidget();
    window.removeEventListener("pagehide", dispose);
  }

  chrome.runtime.onMessage.addListener(function (message) {
    if (message && message.type === "SIGNAL_PROFILE_WIDGET_FORCE_REMOVE") removeWidget();
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === "local" && (changes.effectifConfig || changes.signalPresenceGuard || changes.effectifState)) refresh();
  });

  ["pushState", "replaceState"].forEach(function (method) {
    var original = history[method];
    if (typeof original !== "function") return;
    history[method] = function () {
      var result = original.apply(this, arguments);
      routeCheck();
      return result;
    };
  });

  window.addEventListener("popstate", routeCheck);
  window.addEventListener("pagehide", dispose, { once: true });
  if (routeAllowed()) refresh();
  refreshTimer = setInterval(refresh, POLL_MS);
  routeTimer = setInterval(routeCheck, ROUTE_POLL_MS);
})();