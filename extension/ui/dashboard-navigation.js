(function initializeDashboardNavigation() {
  "use strict";

  var shell = document.querySelector(".shell");
  if (!shell || shell.dataset.dashboardReady === "true") return;

  function by(selector, root) {
    return (root || shell).querySelector(selector);
  }

  function node(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  var appbar = by(":scope > .appbar");
  var micCard = by(":scope > .mic-card");
  var tabAudioCard = by(":scope > .tab-audio-preflight-card");
  var micPreflightCard = by(":scope > .mic-preflight-card");
  var availabilityCard = by(":scope > .quick-controls");
  var transcriptionCard = by(":scope > .transcription-card");
  var todayCard = by(":scope > .today-card");
  var publishCard = by(":scope > .publish-card");
  var activityActions = by(":scope > .action-grid");
  var more = by(":scope > details.more");
  var status = by(":scope > #status");
  var moreBody = more && by(".more-body", more);
  var extras = moreBody ? Array.prototype.slice.call(moreBody.children) : [];
  var accountCard = extras.find(function (el) { return !!by("#cloudInterpreterUsername", el); });
  var soundCard = extras.find(function (el) { return !!by("#sound", el); });
  var sessionCard = extras.find(function (el) { return !!by("#sessionTimer", el); });
  var officialCard = extras.find(function (el) { return !!by("#syncOfficial", el); });
  var telemetryCard = extras.find(function (el) { return !!by("#telemetryMeta", el); });
  var syncCard = extras.find(function (el) { return !!by("#export", el); });
  var lastEvent = by("#last", moreBody);
  var telemetryCount = by("#telemetryCount", more);

  var required = [
    appbar, micCard, tabAudioCard, micPreflightCard, availabilityCard,
    transcriptionCard, todayCard, publishCard, activityActions, more, status,
    moreBody, accountCard, soundCard, sessionCard, officialCard,
    telemetryCard, syncCard, lastEvent, telemetryCount
  ];
  if (required.some(function (el) { return !el; }) || extras.length !== 7) {
    shell.dataset.dashboardState = "fallback";
    console.error("[Signal Interpreter] Panel migration stopped: baseline DOM contract mismatch.");
    return;
  }

  function overlayRow(id) { var input = by(id, availabilityCard); return input && input.closest(".control-row"); }
  var globalOverlayRow = overlayRow("#overlaysGlobalEnabled");
  var earningsOverlayRow = overlayRow("#overlayEnabled");
  var quickAutoAnswerOverlayRow = overlayRow("#quickAutoAnswerWidgetEnabled");
  if (!globalOverlayRow || !earningsOverlayRow || !quickAutoAnswerOverlayRow) {
    shell.dataset.dashboardState = "fallback";
    console.error("[Signal Interpreter] Panel migration stopped: overlay controls are incomplete.");
    return;
  }

  var specs = [
    { key: "home", label: "Inicio", meta: "Resumen", title: "Resumen", description: "Lectura rápida de la jornada y los tiempos de sesión.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5.5 9v11h13V9M9.5 20v-6h5v6"/></svg>' },
    { key: "audio", label: "Audio", meta: "Micrófono y salida", title: "Audio y micrófono", description: "Controles de mute y pruebas locales de entrada y salida.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8"/></svg>' },
    { key: "availability", label: "Disponibilidad", meta: "Presencia", title: "Disponibilidad", description: "Estado, inactividad y observación de plataforma.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16.5 9"/></svg>' },
    { key: "transcription", label: "Transcripción", meta: "Estado del servicio", title: "Transcripción", description: "La función está desactivada temporalmente. No se captura ni se transmite audio para transcripción.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>' },
    { key: "overlays", label: "Overlays", meta: "Visibilidad", title: "Overlays", description: "Configura los overlays de inicio y llamada; consulta los avisos automáticos de seguridad.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="12" height="10" rx="2"/><rect x="9" y="10" width="12" height="10" rx="2"/></svg>' },
    { key: "activity", label: "Actividad", meta: "Datos e historial", title: "Actividad y registros", description: "Historial, datos oficiales, sincronización y observabilidad.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5m0 14h16M7 15l4-4 3 2 5-6"/></svg>' },
    { key: "settings", label: "Ajustes", meta: "Preferencias y sistema", title: "Ajustes", description: "Cuenta, sesión, retención, telemetría y sincronización remota.", icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.1 1.9-1.8 1.8-1.9-1.1-.1-.1a8 8 0 0 1-1.4.6l-.5 2.1h-2.5l-.5-2.1a8 8 0 0 1-1.4-.6l-.1.1-1.9 1.1-1.8-1.8 1.1-1.9.1-.1a8 8 0 0 1-.6-1.4L5 13v-2.5l2.1-.5a8 8 0 0 1 .6-1.4l-.1-.1-1.1-1.9 1.8-1.8 1.9 1.1.1.1a8 8 0 0 1 1.4-.6L13 3h2.5l.5 2.1a8 8 0 0 1 1.4.6l.1-.1 1.9-1.1 1.8 1.8-1.1 1.9.1.1a8 8 0 0 1 .6 1.4l2.1.5v2.5l-2.1.5a8 8 0 0 1-.6 1.4Z"/></svg>' }
  ];

  var layout = node("div", "dashboard-layout");
  var sidebar = node("aside", "dashboard-sidebar");
  sidebar.setAttribute("aria-label", "Navegación del centro de control");
  var brand = node("div", "dashboard-brand");
  brand.innerHTML = '<span class="brand-mark">SI</span><span class="brand-copy"><strong>Signal Interpreter</strong><small>CONTROL CENTER</small></span>';
  var navCaption = node("div", "sidebar-label", "ESPACIOS DE TRABAJO");
  var nav = node("nav", "dashboard-nav");
  nav.id = "dashboard-tablist";
  nav.setAttribute("role", "tablist");
  nav.setAttribute("aria-label", "Secciones del centro de control");
  nav.setAttribute("aria-orientation", "vertical");

  var main = node("div", "dashboard-main");
  var content = node("div", "dashboard-content");
  var topbar = node("div", "dashboard-topbar");
  topbar.appendChild(appbar);

  var panels = {};
  var tabs = [];
  specs.forEach(function (spec, index) {
    var tab = node("button", "nav-item");
    tab.type = "button";
    tab.id = "dashboard-tab-" + spec.key;
    tab.dataset.view = spec.key;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", "dashboard-panel-" + spec.key);
    tab.setAttribute("aria-selected", index === 0 ? "true" : "false");
    tab.tabIndex = index === 0 ? 0 : -1;
    tab.innerHTML = spec.icon + '<span class="nav-copy"><strong></strong><small></small></span><span class="nav-chevron" aria-hidden="true">›</span>';
    by("strong", tab).textContent = spec.label;
    by("small", tab).textContent = spec.meta;
    nav.appendChild(tab);
    tabs.push(tab);

    var panel = node("section", "dashboard-panel");
    panel.id = "dashboard-panel-" + spec.key;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    panel.setAttribute("tabindex", "-1");
    if (index !== 0) panel.hidden = true;

    var heading = node("header", "panel-heading");
    var headingCopy = node("div", "panel-heading-copy");
    headingCopy.appendChild(node("span", "eyebrow", "SIGNAL INTERPRETER"));
    headingCopy.appendChild(node("h2", "", spec.title));
    headingCopy.appendChild(node("p", "", spec.description));
    heading.appendChild(headingCopy);
    if (spec.key === "settings") {
      var count = node("div", "panel-heading-meta");
      count.appendChild(node("span", "eyebrow", "EVENTOS LOCALES"));
      count.appendChild(telemetryCount);
      heading.appendChild(count);
    }
    panel.appendChild(heading);
    content.appendChild(panel);
    panels[spec.key] = panel;
  });

  var sidebarFooter = node("div", "sidebar-footer");
  sidebarFooter.innerHTML = '<span class="footer-indicator"></span><span><strong>Protección activa</strong><small>Los controles sensibles conservan sus compuertas.</small></span>';
  sidebar.appendChild(brand);
  sidebar.appendChild(navCaption);
  sidebar.appendChild(nav);
  sidebar.appendChild(sidebarFooter);

  var homeIntro = node("section", "home-hero");
  homeIntro.innerHTML = '<div class="home-hero-copy"><span class="eyebrow">PANEL DE OPERACIÓN</span><h3>Todo en su lugar.</h3><p>Un espacio por función. El icono de la extensión abre este centro en una pestaña independiente y reutiliza la existente.</p></div><div class="home-hero-mark" aria-hidden="true"><span>SI</span><i></i><i></i><i></i></div>';
  var homeActions = node("div", "home-shortcuts");
  [
    { key: "audio", title: "Audio", detail: "Micrófono y pruebas locales", icon: "01" },
    { key: "availability", title: "Disponibilidad", detail: "Presencia y observación de plataforma", icon: "02" },
    { key: "transcription", title: "Transcripción", detail: "Servicio desactivado temporalmente", icon: "03" },
    { key: "overlays", title: "Overlays", detail: "Panel flotante y resumen de ingresos", icon: "04" }
  ].forEach(function (item) {
    var shortcut = node("button", "home-shortcut");
    shortcut.type = "button";
    shortcut.dataset.viewTarget = item.key;
    shortcut.innerHTML = '<span class="shortcut-number"></span><span class="shortcut-copy"><strong></strong><small></small></span><span class="shortcut-arrow" aria-hidden="true">↗</span>';
    by(".shortcut-number", shortcut).textContent = item.icon;
    by("strong", shortcut).textContent = item.title;
    by("small", shortcut).textContent = item.detail;
    homeActions.appendChild(shortcut);
  });
  homeIntro.appendChild(homeActions);

  var globalOverlayCard = node("section", "sub-card overlay-controls");
  globalOverlayCard.setAttribute("aria-label", "Control global de overlays");
  globalOverlayCard.appendChild(node("div", "sub-head overlay-heading"));
  by(".overlay-heading", globalOverlayCard).innerHTML = '<div><strong>Control global de overlays</strong><small>Restaura ambos overlays configurables o pausa su visibilidad sin detener la llamada.</small></div>';
  globalOverlayCard.appendChild(globalOverlayRow);

  var earningsOverlayCard = node("section", "sub-card activity-preferences");
  earningsOverlayCard.setAttribute("aria-label", "Preferencia del resumen de ganancias");
  earningsOverlayCard.appendChild(node("div", "sub-head activity-preferences-heading"));
  by(".activity-preferences-heading", earningsOverlayCard).innerHTML = '<div><strong>Resumen de ganancias</strong><small>Se adapta al espacio libre y nunca tiene prioridad sobre los controles nativos de llamada.</small></div>';
  earningsOverlayCard.appendChild(earningsOverlayRow);

  var quickAutoAnswerOverlayCard = node("section", "sub-card overlay-preferences");
  quickAutoAnswerOverlayCard.setAttribute("aria-label", "Control flotante de Auto-Answer");
  quickAutoAnswerOverlayCard.appendChild(node("div", "sub-head overlay-preferences-heading"));
  by(".overlay-preferences-heading", quickAutoAnswerOverlayCard).innerHTML = '<div><strong>Overlay de inicio</strong><small>Control flotante de Auto-Answer: My Profile, Appointments y Statistics; solo fuera de llamada.</small></div>';
  quickAutoAnswerOverlayCard.appendChild(quickAutoAnswerOverlayRow);

  availabilityCard.setAttribute("aria-label", "Disponibilidad y observación");
  var soundTitle = by(".sub-head strong", soundCard);
  if (soundTitle) soundTitle.textContent = "Audio de interfaz";
  var soundHint = by(".sub-head small", soundCard);
  if (soundHint) soundHint.textContent = "Volumen y prueba del sonido de estado";

  panels.home.appendChild(homeIntro);
  panels.home.appendChild(todayCard);
  panels.home.appendChild(sessionCard);

  panels.audio.appendChild(micCard);
  panels.audio.appendChild(tabAudioCard);
  panels.audio.appendChild(micPreflightCard);
  panels.audio.appendChild(soundCard);

  panels.availability.appendChild(availabilityCard);

  panels.transcription.appendChild(transcriptionCard);

  panels.overlays.appendChild(globalOverlayCard);
  panels.overlays.appendChild(quickAutoAnswerOverlayCard);
  panels.overlays.appendChild(earningsOverlayCard);
  var safetyOverlayCard = node("section", "sub-card overlay-preferences");
  safetyOverlayCard.id = "automaticOverlaysCard";
  safetyOverlayCard.setAttribute("aria-label", "Overlays automáticos");
  safetyOverlayCard.innerHTML = '<div class="sub-head"><div><strong>Overlays automáticos</strong><small>Visibilidad contextual, sin controles nuevos de seguridad.</small></div></div>' +
    '<div class="control-row"><span><strong>Recordatorio MIC</strong><small>Durante la llamada, según el estado del micrófono y la visibilidad global. Busca espacio libre; no modifica el mute.</small></span></div>' +
    '<div class="control-row"><span><strong>Aviso de llamada entrante</strong><small>Gestionado por Autocontestador; aparece cuando corresponde y no se activa desde aquí.</small></span></div>' +
    '<div class="control-row"><span><strong>Máscara de privacidad</strong><small>Elemento técnico de protección; sin ajuste de usuario.</small></span></div>';
  panels.overlays.appendChild(safetyOverlayCard);

  panels.activity.appendChild(activityActions);
  panels.activity.appendChild(officialCard);
  panels.activity.appendChild(publishCard);
  panels.activity.appendChild(lastEvent);

  panels.settings.appendChild(accountCard);
  panels.settings.appendChild(telemetryCard);
  panels.settings.appendChild(syncCard);

  main.appendChild(topbar);
  main.appendChild(content);
  main.appendChild(status);
  layout.appendChild(sidebar);
  layout.appendChild(main);
  shell.replaceChildren(layout);
  shell.dataset.dashboardReady = "true";
  document.body.classList.add("dashboard-page");
  document.title = "Signal Interpreter — Centro de control";

  function activateView(key, moveFocus) {
    if (!panels[key]) return;
    specs.forEach(function (spec) {
      var active = spec.key === key;
      var tab = tabs.find(function (item) { return item.dataset.view === spec.key; });
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
      panels[spec.key].hidden = !active;
    });
    if (moveFocus) {
      var activeTab = tabs.find(function (item) { return item.dataset.view === key; });
      if (activeTab) activeTab.focus();
    }
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () { activateView(tab.dataset.view, false); });
    tab.addEventListener("keydown", function (event) {
      var current = tabs.indexOf(tab);
      var next = current;
      if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (current + 1) % tabs.length;
      else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (current + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      activateView(tabs[next].dataset.view, true);
    });
  });

  document.addEventListener("click", function (event) {
    var shortcut = event.target.closest("[data-view-target]");
    if (shortcut) activateView(shortcut.dataset.viewTarget, false);
  });

  shell.dataset.dashboardState = "ready";
})();
