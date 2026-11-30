(function () {
  "use strict";
  var WIDGET_ID = "signal-interpreter-quick-autoanswer-widget";
  var STYLE_ID = "signal-interpreter-quick-autoanswer-widget-style";
  var ALLOWED_ROUTE = /^\/profile\/[^/]+(?:\/(?:appointments|logs))?$/;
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
    var node = widget && widget.querySelector("[data-role=status]");
    if (!node) return;
    node.textContent = message || "";
    node.dataset.state = isError ? "error" : "info";
  }
  function ensureWidget() {
    if (widget && widget.isConnected) return widget;
    var existing = document.getElementById(WIDGET_ID);
    if (existing) existing.remove();
    styleNode = document.createElement("style");
    styleNode.id = STYLE_ID;
    styleNode.textContent =
      "#" + WIDGET_ID + "{position:fixed;right:18px;bottom:18px;z-index:2147483000;width:246px;max-width:calc(100vw - 28px);box-sizing:border-box;padding:11px 12px;border:1px solid rgba(148,163,184,.34);border-radius:13px;background:rgba(15,23,42,.94);color:#eef2ff;box-shadow:0 10px 28px rgba(2,6,23,.26);font:13px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;backdrop-filter:blur(12px);}" +
      "#" + WIDGET_ID + " *{box-sizing:border-box;}" +
      "#" + WIDGET_ID + " .siq-head{display:flex;align-items:center;justify-content:space-between;gap:10px;}" +
      "#" + WIDGET_ID + " .siq-title{display:flex;align-items:center;gap:7px;font-weight:650;letter-spacing:.01em;}" +
      "#" + WIDGET_ID + " .siq-dot{width:7px;height:7px;border-radius:50%;background:#64748b;flex:none;}" +
      "#" + WIDGET_ID + " .siq-dot[data-on=true]{background:#34d399;box-shadow:0 0 0 3px rgba(52,211,153,.14);}" +
      "#" + WIDGET_ID + " .siq-switch{display:inline-flex;align-items:center;gap:7px;cursor:pointer;white-space:nowrap;font-weight:600;}" +
      "#" + WIDGET_ID + " .siq-switch input{width:34px;height:18px;margin:0;accent-color:#10b981;cursor:pointer;}" +
      "#" + WIDGET_ID + " .siq-details{display:flex;align-items:center;gap:8px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,.18);}" +
      "#" + WIDGET_ID + " .siq-details label{color:#cbd5e1;font-size:11px;}" +
      "#" + WIDGET_ID + " select{margin-left:auto;max-width:106px;min-height:28px;padding:3px 7px;border:1px solid rgba(148,163,184,.35);border-radius:7px;background:#1e293b;color:#f8fafc;font:inherit;}" +
      "#" + WIDGET_ID + " [data-role=status]{display:block;margin-top:7px;color:#94a3b8;font-size:10px;min-height:13px;}" +
      "#" + WIDGET_ID + " [data-role=status][data-state=error]{color:#fca5a5;}" +
      "@media(max-width:600px){#" + WIDGET_ID + "{right:10px;bottom:10px;width:225px;}}" ;
    (document.head || document.documentElement).appendChild(styleNode);
    widget = document.createElement("section");
    widget.id = WIDGET_ID;
    widget.setAttribute("role", "region");
    widget.setAttribute("aria-label", "Control rápido de Auto-Answer");
    widget.innerHTML =
      '<div class="siq-head"><span class="siq-title"><i class="siq-dot" data-role="dot"></i>Auto-Answer</span>' +
      '<label class="siq-switch"><span data-role="label">OFF</span><input data-role="toggle" type="checkbox" aria-label="Activar Auto-Answer"></label></div>' +
      '<div class="siq-details"><label for="siq-idle">Pausar tras inactividad</label>' +
      '<select id="siq-idle" data-role="idle" aria-label="Minutos de inactividad"><option value="60">1 min</option><option value="180">3 min</option><option value="300">5 min</option><option value="600">10 min</option></select></div>' +
      '<small data-role="status" role="status" aria-live="polite">Comprobando presencia…</small>';
    (document.body || document.documentElement).appendChild(widget);
    widget.querySelector("[data-role=toggle]").addEventListener("change", onToggle);
    widget.querySelector("[data-role=idle]").addEventListener("change", onIdleChange);
    return widget;
  }
  function render(state) {
    if (!routeAllowed() || !state || state.allowed !== true || state.visible !== true || state.activeCall === true) { removeWidget(); return; }
    ensureWidget();
    var on = state.autoAnswerEnabled === true && state.armed === true;
    var toggle = widget.querySelector("[data-role=toggle]");
    var label = widget.querySelector("[data-role=label]");
    var dot = widget.querySelector("[data-role=dot]");
    var idle = widget.querySelector("[data-role=idle]");
    toggle.checked = on;
    toggle.disabled = state.labLocked === true;
    label.textContent = on ? "ON" : "OFF";
    dot.dataset.on = on ? "true" : "false";
    var seconds = Number(state.idleSeconds) || 300;
    idle.value = String([60,180,300,600].includes(seconds) ? seconds : 300);
    if (state.labLocked) setStatus("Bloqueado por el modo de laboratorio", true);
    else if (on) setStatus("Disponible · solo llamadas telefónicas", false);
    else if (state.presence && state.presence.reason && state.presence.reason !== "manual-pause") setStatus("Pausado · " + String(state.presence.reason).replace(/-/g," "), false);
    else setStatus("Pausado · activa solo cuando estés disponible", false);
  }
  async function refresh() {
    if (disposed || refreshBusy || interactionBusy) return;
    if (!routeAllowed()) { removeWidget(); return; }
    refreshBusy = true;
    try {
      var result = await chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_STATUS" });
      if (!result || result.ok !== true || result.allowed !== true || result.activeCall === true || result.visible !== true) { removeWidget(); return; }
      render(result);
    } catch (_) { removeWidget(); }
    finally { refreshBusy = false; }
  }
  async function onToggle(event) {
    if (!routeAllowed()) { removeWidget(); return; }
    var control = event.currentTarget;
    var idle = Number(widget.querySelector("[data-role=idle]").value) || 300;
    var enabled = control.checked;
    interactionBusy = true;
    control.disabled = true;
    setStatus(enabled ? "Verificando presencia del equipo…" : "Pausando Auto-Answer…", false);
    try {
      var result = await chrome.runtime.sendMessage({ type: enabled ? "SIGNAL_PROFILE_WIDGET_ARM" : "SIGNAL_PROFILE_WIDGET_PAUSE", idleSeconds: idle });
      if (!result || result.ok !== true) {
        control.checked = false;
        setStatus(result && result.error ? String(result.error).replace(/-/g," ") : "No se pudo verificar presencia", true);
      } else setStatus(enabled ? "Auto-Answer activado" : "Auto-Answer pausado", false);
    } catch (_) { control.checked = false; setStatus("Servicio de presencia no disponible", true); }
    finally { control.disabled = false; interactionBusy = false; refresh(); }
  }
  async function onIdleChange(event) {
    if (!routeAllowed()) { removeWidget(); return; }
    var control = event.currentTarget;
    var seconds = Number(control.value);
    interactionBusy = true;
    control.disabled = true;
    try {
      var result = await chrome.runtime.sendMessage({ type: "SIGNAL_PROFILE_WIDGET_IDLE_SET", idleSeconds: seconds });
      if (!result || result.ok !== true) setStatus(result && result.error ? String(result.error).replace(/-/g," ") : "No se pudo guardar el límite", true);
      else setStatus("Límite actualizado · confirma al activar Auto-Answer", false);
    } catch (_) { setStatus("No se pudo guardar el límite", true); }
    finally { control.disabled = false; interactionBusy = false; refresh(); }
  }
  function routeCheck() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      if (!routeAllowed()) removeWidget();
      else refresh();
    } else if (!routeAllowed()) removeWidget();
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
  ["pushState","replaceState"].forEach(function (method) {
    var original = history[method];
    if (typeof original !== "function") return;
    history[method] = function () { var result = original.apply(this, arguments); routeCheck(); return result; };
  });
  window.addEventListener("popstate", routeCheck);
  window.addEventListener("pagehide", dispose, { once: true });
  if (routeAllowed()) refresh();
  refreshTimer = setInterval(refresh, POLL_MS);
  routeTimer = setInterval(routeCheck, ROUTE_POLL_MS);
})();
