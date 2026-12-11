(function () {
  "use strict";
  var RUNTIME_VERSION = chrome.runtime.getManifest().version;
  var SIGNAL_RUNTIME_MARKER = "__SIGNAL_INTERPRETER_CLOUD_RUNTIME__";
  var ANSWER_LEASE_MARKER = "__SIGNAL_INTERPRETER_ANSWER_LEASE__";

  // Programmatic prewarming is profile-only and document-pinned. Do not let
  // a same-document SPA navigation turn preparation into a call-page hotload.
  var prewarm = window.__SIGNAL_INTERPRETER_PROFILE_PREWARM__;
  if (prewarm) {
    try { delete window.__SIGNAL_INTERPRETER_PROFILE_PREWARM__; } catch (_) { return; }
    try {
      var prewarmUrl=new URL(location.href);
      if (prewarm.extensionId!==chrome.runtime.id || prewarm.version!==RUNTIME_VERSION ||
          prewarm.origin!=="https://app.cloudinterpreter.com" ||
          prewarm.profilePath!=="/profile/cmu2wuz1v0uwr07adbzb9djfz" ||
          !Number.isFinite(prewarm.expiresAt) || Date.now()>=prewarm.expiresAt ||
          prewarmUrl.origin!==prewarm.origin || prewarmUrl.username || prewarmUrl.password ||
          (prewarmUrl.pathname!==prewarm.profilePath && prewarmUrl.pathname!==prewarm.profilePath+"/")) return;
    } catch (_) { return; }
  }
  var existingRuntimeMarker = window[SIGNAL_RUNTIME_MARKER];
  if (existingRuntimeMarker && existingRuntimeMarker.active) {
    if (existingRuntimeMarker.extensionId === chrome.runtime.id && existingRuntimeMarker.version === RUNTIME_VERSION) {
      existingRuntimeMarker.duplicateInjectionCount = Number(existingRuntimeMarker.duplicateInjectionCount || 0) + 1;
      existingRuntimeMarker.lastDuplicateInjectionAt = new Date().toISOString();
      return;
    }
    try { if (typeof existingRuntimeMarker.dispose === "function") existingRuntimeMarker.dispose("runtime-upgrade-replaced"); } catch (_) {}
  }
  try { Array.from(document.querySelectorAll("#signal-interpreter-earnings-overlay,#signal-interpreter-call-mic-reminder")).forEach(function (node) { node.remove(); }); }
  catch (_) {
    var staleEarningsOverlay = document.getElementById("signal-interpreter-earnings-overlay"); if (staleEarningsOverlay) staleEarningsOverlay.remove();
    var staleMicReminder = document.getElementById("signal-interpreter-call-mic-reminder"); if (staleMicReminder) staleMicReminder.remove();
  }
  var runtimeMarker = { extensionId: chrome.runtime.id, version: RUNTIME_VERSION, active: true, startedAt: new Date().toISOString(), startedMonoMs:typeof performance!=="undefined"&&typeof performance.now==="function"?performance.now():null, dispose: deactivateForHotload };
  window[SIGNAL_RUNTIME_MARKER] = runtimeMarker;
  try { delete window.__SIGNAL_INTERPRETER_CLOUD_V0913__; } catch (_) {}

  var DIALOG = '[role="dialog"]';
  var labSafetyLock = true;
  var CONNECT = 'button[aria-label="Connect"]';
  var AUTHORIZED_PROFILE_PATH = "/profile/cmu2wuz1v0uwr07adbzb9djfz";
  var AUTHORIZED_PROFILE_ORIGIN = "https://app.cloudinterpreter.com";
  var PAGE_FAVICON_MARKER = "data-signal-interpreter-favicon";
  var config = {
    targetHost: "app.cloudinterpreter.com",
    autoAnswerEnabled: false,
    soundEnabled: true,
    volume: 0.8,
    observationEnabled: true,
    networkTelemetryEnabled: true,
    performanceTelemetryEnabled: true,
    interactionTelemetryEnabled: true,
    telemetryHeartbeatSeconds: 30,
    transcriptionEnabled: true,
    overlayEnabled: true,
    overlaysGlobalEnabled: true,
    overlayCompact: true,
    overlayMinimized: false,
    opiRatePerMinute: 0.20,
    vriRatePerMinute: 0.25,
    usdMxnRate: null,
    exchangeRateDate: null,
    exchangeRateUpdatedAt: null,
    earningsDisplayCurrency: "MXN"
  };
  function earningsOverlayEnabled() { return config.overlayEnabled !== false && config.overlaysGlobalEnabled !== false; }
  var state = {};
  var platformMirror = {};
  var activeCallEarnings = {};
  var overlayHost = null;
  var overlayRoot = null;
  var microphoneReminderHost = null;
  var microphoneReminderRoot = null;
  var microphoneReminderTimer = null;
  var microphoneReminderBusy = false;
  var microphoneReminderError = "";
  var screenshotOverlayPreviousVisibility=null;
  var screenshotOverlayInProgress=false;
  var overlayChartRenderKey=null, overlayChartRenderAt=0;
  var overlayTimer = null;
  var overlayLifecycleActive = false;
  var overlayLifecycleCallId = null;
  var overlayRatingStopEmitted = false;
  var overlayPeriod = "today";
  var overlayCurrency = "MXN";
  var overlaySyncPending = {};
  var overlayLastLocalDay = null;
  var overlayLastLocalMonth = null;
  var overlayFxRefreshRequestedDate = null;
  var overlayActivationWatchdog = null;
  var overlayDiagnosticKeys = new Set();
  var overlayLastVisibility = null;
  var overlayLastRoute = location.pathname;
  var overlayRecoveryAttempts = 0;
  var callDisplayStartedAt = null;
  var observer = null;
  var telemetryStarted = false;
  var telemetryTimer = null;
  var sessionId = crypto.randomUUID();
  var pageLifecycleId = crypto.randomUUID();
  var resourceCursor = 0;
  var mutationAggregate = { batches: 0, addedNodes: 0, removedNodes: 0, attributes: 0, textChanges: 0 };
  var performanceAggregate = { longTasks: 0, longTaskTotalMs: 0, longestTaskMs: 0, layoutShifts: 0, layoutShiftScore: 0 };
  var clickedAttempts = new Set();
  var pendingAttempts = new Set();
  var pendingConnect = new WeakSet();
  var authorizationRetryCounts = new Map();
  var authorizationRetryTimers = new Map();
  var authorizationRetryExhausted = new Set();
  var presenceState = { armed: false };
  var presenceStateRevision=0;
  var revokedAuthorizationRequestId = null;
  chrome.storage.local.get(["signalPresenceGuard"]).then(function (stored) {
    if(presenceStateRevision!==0)return;
    presenceState = stored.signalPresenceGuard || { armed: false };
    if (runtimeMarker.active) { autoAnswer("presence-load"); try { syncPageFavicon(); } catch (_) {} }
  }).catch(function () { if(presenceStateRevision===0)presenceState = { armed: false }; });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local" || !changes.signalPresenceGuard) return;
    presenceStateRevision++;
    var nextPresence=changes.signalPresenceGuard.newValue||{armed:false};
    presenceState=nextPresence;
    if (runtimeMarker.active) { autoAnswer("presence-change"); try { syncPageFavicon(); } catch (_) {} }
  });
  var route = location.pathname;
  var callRouteId = null;
  var lastIncomingSignature = "";
  var incomingAttemptId = null;
  var lastIncomingDialogElement = null;
  var lastIncomingBlockedSignature = "";
  var lastAvailability = "";
  var readinessTimer = null;

  var lastMediaSignature = "";
  var lastMediaAt = 0;
  var lastScreenSignature = "";
  var lastMirrorSignature = "";
  var lastPortalStructureSignature = "";
  var lastPlatformSurfaceHash = "";
  var lastObservedHref = location.href;
  var platformSurfaceTimer = null;
  var navigationProbeTimer = null;
  var navigationListenersInstalled = false;
  var lastCallEndMeasurement = null;
  var ratingConfirmationTimer = null;
  var lastRatingConfirmedCallId = null;
  var answerWatchdog = null;
  var existingAnswerLease = window[ANSWER_LEASE_MARKER];
  var answerFlow = existingAnswerLease && existingAnswerLease.flowId && existingAnswerLease.clickAt && (Date.now() - Date.parse(existingAnswerLease.clickAt) < 30000)
    ? Object.assign({ flowId: null, clickAt: null, modality: null, fingerprint: null, routeConfirmed: false }, existingAnswerLease)
    : { flowId: null, clickAt: null, modality: null, fingerprint: null, routeConfirmed: false };
  if (answerFlow.flowId) emitHotloadLeaseNote();
  var mirrorTimer = null;
  var mediaTimer = null;
  var integrityTimer = null;
  var micMainCommandEvent = "__SIGNAL_INTERPRETER_MIC_COMMAND_V1__";
  var micMainAckEvent = "__SIGNAL_INTERPRETER_MIC_ACK_V1__";
  var integrity = {
    extensionDomWrites: 0,
    extensionMediaApiCalls: 0,
    extensionTrackMutations: 0,
    permittedConnectClicks: 0,
    forbiddenPlatformActions: 0
  };


  function iso() { return new Date().toISOString(); }
  function emitHotloadLeaseNote() {
    try { emit("HOTLOAD_ANSWER_LEASE_REHYDRATED", { flowId: answerFlow.flowId, modality: answerFlow.modality, routeConfirmed: !!answerFlow.routeConfirmed, runtimeVersion: RUNTIME_VERSION }); } catch (_) {}
  }
  function normalized(value) { return String(value || "").replace(/\s+/g, " ").trim(); }
  function safe(value) {
    return normalized(value)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
      .replace(/\b\d{7,}\b/g, "[NUMBER]")
      .slice(0, 1000);
  }
  function mirrorText(value, limit) { return safe(normalized(value)).slice(0, limit || 500); }
  function normalizePlatformPath(pathname) {
    var path = String(pathname || "")
      .replace(/\/call\/[^/]+/g, "/call/<ID>")
      .replace(/\/profile\/[^/]+/g, "/profile/<ID>");
    return path.split("/").map(function (segment) {
      return /^(?:[0-9]{6,}|[a-f0-9]{16,}|[A-Za-z0-9_-]{20,})$/i.test(segment) ? "<ID>" : segment;
    }).join("/");
  }
  function safePlatformUrl(raw) {
    if (!raw) return "";
    try {
      var url = new URL(String(raw || ""), location.href);
      if (url.origin === AUTHORIZED_PROFILE_ORIGIN) {
        var path = normalizePlatformPath(url.pathname);
        var keys = Array.from(url.searchParams.keys()).sort().slice(0, 30);
        return url.origin + path + (keys.length ? "?" + keys.map(function (key) { return encodeURIComponent(key) + "=<VALUE>"; }).join("&") : "");
      }
      return url.origin;
    } catch (_) { return "[INVALID_URL]"; }
  }
  function stableSurfaceToken(value) {
    var text = String(value == null ? "" : value);
    var hash = 2166136261;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return ("00000000" + (hash >>> 0).toString(16)).slice(-8);
  }
  function structuralText(value) {
    var text = normalized(value).replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]");
    text = text.replace(/\b(?:\+?\d[\d\s().-]{7,}\d)\b/g, "[PHONE]");
    text = text.replace(/\b\d{7,}\b/g, "[NUMBER]");
    return text.slice(0, 120);
  }
  function structuralToken(value) {
    var text = structuralText(value);
    if (!text) return "";
    return text.length > 80 ? "[TEXT:" + text.length + ":" + stableSurfaceToken(text) + "]" : text;
  }
  function selectorPath(element) {
    if (!element || !element.tagName) return "";
    var parts = [], current = element, depth = 0;
    while (current && current.nodeType === 1 && depth < 5) {
      var tag = String(current.tagName || "").toLowerCase();
      var id = current.getAttribute && current.getAttribute("id");
      if (id) {
        parts.unshift(tag + "#" + structuralToken(id).replace(/[^a-z0-9_-]/gi, "_").slice(0, 80));
        break;
      }
      var parent = current.parentElement, index = parent ? Array.prototype.indexOf.call(parent.children, current) + 1 : 1;
      parts.unshift(tag + ":nth-child(" + index + ")");
      current = parent;
      depth += 1;
    }
    return parts.join(">");
  }
  function attributeInventory(element) {
    if (!element || !element.attributes) return {};
    var allowed = ["id","role","aria-label","aria-labelledby","aria-describedby","data-testid","data-test","data-state","data-slot","data-component","data-cy","type","name","rel","target","href"];
    var result = {};
    allowed.forEach(function (name) {
      var value = element.getAttribute(name);
      if (value == null) return;
      if (name === "href") result[name] = safePlatformUrl(value);
      else if (name === "aria-label" || name === "aria-labelledby" || name === "aria-describedby" || name === "name" || name === "id" || name === "data-testid" || name === "data-test" || name === "data-component" || name === "data-cy") result[name] = structuralToken(value);
      else result[name] = structuralToken(value);
    });
    return result;
  }
  function computedStyleSurface(style) {
    if (!style) return null;
    var keys = ["display","position","boxSizing","flexDirection","justifyContent","alignItems","gridTemplateColumns","overflow","width","height","padding","margin","color","backgroundColor","fontFamily","fontSize","fontWeight","lineHeight","letterSpacing","textTransform","border","borderRadius","boxShadow","opacity","zIndex","accentColor"];
    var output = {};
    keys.forEach(function (key) {
      var value = style.getPropertyValue(key);
      if (value) output[key] = structuralToken(value);
    });
    return output;
  }
  function elementSurface(element) {
    var style = element && getComputedStyle(element);
    var rect = element && element.getBoundingClientRect ? element.getBoundingClientRect() : null;
    var classes = element && typeof element.className === "string"
      ? element.className.split(/\s+/).filter(Boolean).map(structuralToken).filter(Boolean).slice(0, 20)
      : [];
    var text = structuralToken(element && (element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent) || "");
    return {
      selector: selectorPath(element),
      tag: String(element && element.tagName || "").toLowerCase(),
      attributes: attributeInventory(element),
      classes: classes,
      text: text ? "[TEXT:" + text.length + ":" + stableSurfaceToken(text) + "]" : "",
      visible: !!(style && style.display !== "none" && style.visibility !== "hidden" && !element.hidden && rect && rect.width > 0 && rect.height > 0),
      disabled: !!(element && element.disabled),
      childCount: element && element.children ? element.children.length : 0,
      textLength: text.length,
      textFingerprint: stableSurfaceToken(text),
      computedStyle: computedStyleSurface(style),
      bbox: rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null
    };
  }
  function inlineStyleSurface() {
    return Array.from(document.querySelectorAll("style")).slice(0, 80).map(function (style, index) {
      var text = String(style.textContent || "");
      return {
        index: index,
        type: structuralToken(style.getAttribute("type") || ""),
        media: structuralToken(style.getAttribute("media") || ""),
        noncePresent: !!style.getAttribute("nonce"),
        disabled: !!style.disabled,
        length: text.length,
        inlineFingerprint: stableSurfaceToken(text)
      };
    });
  }
  function stylesheetSurface() {
    var sheets = [];
    Array.from(document.styleSheets || []).slice(0, 100).forEach(function (sheet) {
      var href = safePlatformUrl(sheet.href || "");
      var ruleCount = null, readable = false, selectorCount = 0, atRuleCount = 0, selectors = [];
      try {
        var rules = sheet.cssRules ? Array.from(sheet.cssRules) : [];
        ruleCount = rules.length; readable = true;
        rules.slice(0, 120).forEach(function (rule) {
          var cssType = Number(rule && rule.type || 0);
          if (cssType === 1 && rule.selectorText) {
            selectorCount += 1;
            if (selectors.length < 40) selectors.push(structuralToken(rule.selectorText));
          } else if (cssType !== 1) atRuleCount += 1;
        });
      } catch (_) {}
      var owner = sheet.ownerNode;
      sheets.push({
        href: href,
        disabled: !!sheet.disabled,
        media: sheet.media ? structuralToken(String(sheet.media.mediaText || "")) : "",
        ownerTag: String(owner && owner.tagName || "").toLowerCase(),
        ruleCount: ruleCount,
        selectorCount: selectorCount,
        atRuleCount: atRuleCount,
        selectors: selectors,
        sameOriginReadable: readable
      });
    });
    return sheets;
  }
  function scriptSurface() {
    return Array.from(document.scripts || []).slice(0, 120).map(function (script) {
      var src = safePlatformUrl(script.src || "");
      return {
        src: src,
        type: structuralToken(script.type || (script.src && /\.m?js(?:$|[?#])/i.test(script.src) ? "module-or-js" : "")),
        async: !!script.async,
        defer: !!script.defer,
        noModule: !!script.noModule,
        integrityPresent: !!script.integrity,
        inlineLength: script.src ? 0 : String(script.textContent || "").length,
        inlineFingerprint: script.src ? "" : stableSurfaceToken(String(script.textContent || ""))
      };
    });
  }
  function resourceSurface() {
    var entries = performance.getEntriesByType("resource") || [];
    var seen = {};
    var recent = entries.slice(-100).map(function (entry) {
      var name = safePlatformUrl(entry.name);
      var key = [name, entry.initiatorType || "other"].join("|");
      seen[key] = true;
      return {
        url: name,
        initiatorType: entry.initiatorType || "other",
        durationMs: Math.round(Number(entry.duration || 0)),
        transferBytes: Number(entry.transferSize || 0),
        encodedBytes: Number(entry.encodedBodySize || 0),
        decodedBytes: Number(entry.decodedBodySize || 0),
        protocol: structuralToken(entry.nextHopProtocol || "")
      };
    });
    return { totalObserved: entries.length, recent: recent.slice(-80), uniqueRecent: Object.keys(seen).length };
  }
  function frameworkHints(scripts, elements) {
    var signals = [];
    var ids = elements.map(function (x) { return x.attributes && x.attributes.id || ""; }).join(" ");
    var srcs = scripts.map(function (x) { return x.src || ""; }).join(" ");
    if (document.querySelector("#__next")) signals.push("nextjs");
    if (document.querySelector("#root")) signals.push("react-root-candidate");
    if (document.querySelector("[data-reactroot]")) signals.push("react");
    if (/_next\//i.test(srcs)) signals.push("nextjs-assets");
    if (/\bwebpack\b/i.test(srcs)) signals.push("webpack-assets");
    if (/\bvite\b/i.test(srcs)) signals.push("vite-assets");
    if (/\bvue\b/i.test(srcs)) signals.push("vue-assets");
    if (/\bangular\b/i.test(srcs)) signals.push("angular-assets");
    if (/\bsvelte\b/i.test(srcs)) signals.push("svelte-assets");
    if (/\bnuxt\b/i.test(srcs)) signals.push("nuxt-assets");
    if (ids) signals.push("structural-id-surface");
    return Array.from(new Set(signals));
  }
  function extractPortalStructure() {
    function labelOf(element) {
      return structuralToken(element.getAttribute && (element.getAttribute("aria-label") || element.getAttribute("title") || "") || "");
    }
    var controls = Array.from(document.querySelectorAll("button,[role='button']")).filter(visibleElement).slice(0, 180);
    var buttons = controls.map(function (element) {
      return {tag: String(element.tagName || "").toLowerCase(), role: structuralToken(element.getAttribute && element.getAttribute("role") || ""), label: labelOf(element), disabled: !!element.disabled};
    }).filter(function (x) { return x.label || x.role; });
    var links = Array.from(document.querySelectorAll("a[href]")).filter(visibleElement).slice(0, 140).map(function (element) {
      var href = "";
      try { href = safePlatformUrl(element.getAttribute("href")); } catch (_) {}
      return {label: labelOf(element), path: href};
    }).filter(function (x) { return x.label || x.path; });
    var fields = Array.from(document.querySelectorAll("input,select,textarea")).filter(visibleElement).slice(0, 100).map(function (element) {
      return {tag: String(element.tagName || "").toLowerCase(), type: structuralToken(element.getAttribute("type") || ""), name: structuralToken(element.getAttribute("name") || ""), aria: structuralToken(element.getAttribute("aria-label") || element.getAttribute("placeholder") || "")};
    });
    var headings = Array.from(document.querySelectorAll("h1,h2,h3,h4,[role='heading']")).filter(visibleElement).slice(0, 100).map(function (element) {
      return structuralToken(element.textContent);
    }).filter(Boolean);
    var surfaceCandidates = Array.from(document.querySelectorAll("html,head,body,main,nav,header,footer,aside,section,form,dialog,button,a,input,select,textarea,[role]")).slice(0, 500);
    var elements = surfaceCandidates.map(elementSurface);
    var tagCounts = {};
    Array.from(document.querySelectorAll("body *")).slice(0, 6000).forEach(function (element) {
      var tag = String(element.tagName || "").toLowerCase();
      if (tag) tagCounts[tag] = Number(tagCounts[tag] || 0) + 1;
    });
    var metadata = Array.from(document.querySelectorAll("meta")).slice(0, 100).map(function (meta) {
      return {
        name: structuralToken(meta.getAttribute("name") || meta.getAttribute("property") || ""),
        contentLength: String(meta.getAttribute("content") || "").length
      };
    }).filter(function (x) { return x.name; });
    var scripts = scriptSurface();
    var stylesheets = stylesheetSurface();
    var page = {
      origin: location.origin,
      url: safePlatformUrl(location.href),
      path: safePlatformUrl(location.origin + location.pathname),
      route: routeTemplate(),
      title: structuralToken(document.title),
      language: structuralToken(document.documentElement && document.documentElement.lang || ""),
      charset: document.characterSet || "",
      readyState: document.readyState,
      visibility: document.visibilityState,
      nodeCount: document.getElementsByTagName("*").length,
      viewport: { width: innerWidth, height: innerHeight, devicePixelRatio: devicePixelRatio },
      searchKeys: Array.from(new URL(location.href).searchParams.keys()).sort().slice(0, 40),
      hashPresent: !!location.hash
    };
    var surface = {
      schema: "signal-interpreter-platform-surface/v1",
      page: page,
      controls: { buttons: buttons, links: links, fields: fields, headings: headings },
      dom: { tagCounts: tagCounts, elements: elements },
      css: { stylesheets: stylesheets, inlineStyles: inlineStyleSurface(), inlineStyleCount: document.querySelectorAll("[style]").length, styleElementCount: document.querySelectorAll("style").length },
      javascript: { scripts: scripts, scriptCount: scripts.length },
      resources: resourceSurface(),
      metadata: metadata,
      frameworkHints: frameworkHints(scripts, elements),
      privacy: {
        rawTextStored: false,
        rawHtmlStored: false,
        rawCssStored: false,
        rawJavascriptStored: false,
        rawAudioStored: false
      }
    };
    function approxBytes(value) {
      try { return new TextEncoder().encode(JSON.stringify(value)).length; } catch (_) { return JSON.stringify(value).length * 2; }
    }
    var originalCounts = {
      elements: surface.dom.elements.length,
      buttons: surface.controls.buttons.length,
      links: surface.controls.links.length,
      fields: surface.controls.fields.length,
      headings: surface.controls.headings.length,
      resources: surface.resources.recent.length,
      stylesheets: surface.css.stylesheets.length,
      scripts: surface.javascript.scripts.length,
      metadata: surface.metadata.length
    };
    surface.dom.elements = surface.dom.elements.slice(0, 360);
    surface.controls.buttons = surface.controls.buttons.slice(0, 120);
    surface.controls.links = surface.controls.links.slice(0, 100);
    surface.controls.fields = surface.controls.fields.slice(0, 80);
    surface.controls.headings = surface.controls.headings.slice(0, 70);
    surface.resources.recent = surface.resources.recent.slice(-60);
    surface.css.stylesheets = surface.css.stylesheets.slice(0, 80);
    surface.css.inlineStyles = surface.css.inlineStyles.slice(0, 60);
    surface.javascript.scripts = surface.javascript.scripts.slice(0, 100);
    surface.metadata = surface.metadata.slice(0, 80);
    var maxBytes = 48000;
    while (approxBytes(surface) > maxBytes && surface.dom.elements.length > 120) surface.dom.elements = surface.dom.elements.slice(0, Math.max(120, Math.floor(surface.dom.elements.length * 0.8)));
    while (approxBytes(surface) > maxBytes && surface.resources.recent.length > 20) surface.resources.recent = surface.resources.recent.slice(-Math.max(20, Math.floor(surface.resources.recent.length * 0.8)));
    surface.bounds = {
      maxApproxBytes: maxBytes,
      actualApproxBytes: approxBytes(surface),
      originalCounts: originalCounts,
      retainedCounts: {
        elements: surface.dom.elements.length, buttons: surface.controls.buttons.length, links: surface.controls.links.length,
        fields: surface.controls.fields.length, headings: surface.controls.headings.length, resources: surface.resources.recent.length,
        stylesheets: surface.css.stylesheets.length, inlineStyles: surface.css.inlineStyles.length, scripts: surface.javascript.scripts.length, metadata: surface.metadata.length
      }
    };
    return surface;
  }
  function isTarget() { return location.hostname === config.targetHost; }
  function isAuthorizedProfilePage() {
    return location.origin === AUTHORIZED_PROFILE_ORIGIN &&
      (location.pathname === AUTHORIZED_PROFILE_PATH || location.pathname === AUTHORIZED_PROFILE_PATH + "/");
  }
  function readAvailabilityState() {
    var candidates = document.querySelectorAll("button,[role='button'],[aria-label],[title],[data-testid]");
    var onlinePattern = /(?:click to go offline|you are online|go offline|status[:\s]+online|online status)/i;
    var visibleCount = 0;
    var signals = [];
    // Preserve the original first 320 visible controls and online precedence.
    // A complete positive match cannot be changed by appending other signals.
    // Ambiguous/offline and phrases spanning controls still use the full snapshot.
    for (var i = 0; i < candidates.length && visibleCount < 320; i += 1) {
      var element = candidates[i];
      if (!visibleElement(element)) continue;
      visibleCount += 1;
      var signal = normalized([
        element.getAttribute("aria-label") || "",
        element.getAttribute("title") || "",
        element.getAttribute("data-testid") || "",
        element.textContent || ""
      ].join(" "));
      if (onlinePattern.test(signal)) return "online";
      if (signal) signals.push(signal);
    }
    var text = signals.join(" ");
    if (onlinePattern.test(text)) return "online";
    if (/(?:click to go online|you are offline|go online|status[:\s]+offline|offline status)/i.test(text)) return "offline";
    return "unknown";
  }
  function syncPageFavicon(availability) {
    var existing = document.querySelector("link[" + PAGE_FAVICON_MARKER + "]");
    if (!isAuthorizedProfilePage()) {
      if (existing) existing.remove();
      return;
    }
    if (availability === undefined) availability = readAvailabilityState();
    var status = !config.autoAnswerEnabled || !presenceState.armed || !presenceState.armIdentity ? "disabled" : availability === "online" ? "active" : availability === "offline" ? "offline" : "waiting";
    var colors = { active: "#22c55e", waiting: "#f59e0b", offline: "#6b7280", disabled: "#ef4444" };
    var color = colors[status];
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#111827"/><circle cx="32" cy="32" r="22" fill="' + color + '"/><circle cx="32" cy="32" r="9" fill="#fff"/></svg>';
    var href = "data:image/svg+xml," + encodeURIComponent(svg);
    if (!existing) {
      existing = document.createElement("link");
      existing.rel = "icon";
      existing.setAttribute(PAGE_FAVICON_MARKER, "1");
      (document.head || document.documentElement).appendChild(existing);
    }
    // Avoid self-induced mutations when the favicon already represents this state.
    if (existing.getAttribute("href") !== href) existing.href = href;
  }
  function autoAnswerReadiness() {
    // Always fresh for the pre- and post-authorization checks.
    return readinessFromAvailability(readAvailabilityState());
  }
  function readinessFromAvailability(availability) {
    var authorizedProfile = isAuthorizedProfilePage();
    var presenceArmed = presenceState.armed === true && typeof presenceState.armIdentity==="string" && presenceState.armIdentity.length>=16;
    var configEnabled = config.autoAnswerEnabled === true;
    var blockedReasons = [];
    if (labSafetyLock) blockedReasons.push("LAB_SAFETY_LOCK");
    if (!presenceArmed) blockedReasons.push(String(presenceState.reason || "PRESENCE_CONFIRMATION_REQUIRED").toUpperCase().replace(/[^A-Z0-9_]+/g, "_"));
    if (presenceState.handoffPending === true && presenceArmed) blockedReasons.push("CALL_HANDOFF_PENDING");
    if (!authorizedProfile) blockedReasons.push("PROFILE_NOT_AUTHORIZED");
    if (!configEnabled) blockedReasons.push("AUTO_ANSWER_DISABLED");
    if (availability !== "online") blockedReasons.push("AVAILABILITY_" + String(availability || "unknown").toUpperCase());
    return {
      ready: blockedReasons.length === 0,
      availability: availability,
      authorizedProfile: authorizedProfile,
      configEnabled: configEnabled,
      labSafetyLock: labSafetyLock === true,
      presenceArmed: presenceArmed,
      presenceReason: String(presenceState.reason || "unknown").slice(0, 80),
      presenceGeneration: Number(presenceState.generation || 0),
      blockedReasons: blockedReasons
    };
  }
  function isAutoAnswerReady() {
    return autoAnswerReadiness().ready;
  }
  function postAuthorizationRevalidationFailureCodes(state) {
    var failures = [];
    if (!state.grant) failures.push("GRANT_MISSING");
    else if (state.grant.ok !== true) failures.push("GRANT_NOT_GRANTED");
    else {
      if (state.now > Number(state.grant.expiresAt || 0)) failures.push("GRANT_EXPIRED");
      if (state.grant.generation !== state.presenceGeneration) failures.push("PRESENCE_GENERATION_MISMATCH");
    }
    if (!state.runtimeActive) failures.push("RUNTIME_INACTIVE");
    if (!state.incomingAttemptMatches) failures.push("INCOMING_ATTEMPT_REPLACED");
    if (!state.presenceArmed) failures.push("PRESENCE_DISARMED");
    if (!state.readinessReady) failures.push("AUTO_ANSWER_NOT_READY");
    if (state.hasActiveCall) failures.push("CALL_ALREADY_ACTIVE");
    if (state.attemptAlreadyClicked) failures.push("ATTEMPT_ALREADY_CLICKED");
    if (!state.buttonPresent) failures.push("CONNECT_BUTTON_MISSING");
    else {
      if (!state.buttonConnected) failures.push("CONNECT_BUTTON_DISCONNECTED");
      if (state.buttonDisabled) failures.push("CONNECT_BUTTON_DISABLED");
      if (!state.buttonInDialog) failures.push("CONNECT_BUTTON_DETACHED_FROM_DIALOG");
      if (!state.buttonVisible) failures.push("CONNECT_BUTTON_NOT_VISIBLE");
    }
    return failures;
  }
  function currentCallId() {
    var match = location.pathname.match(/^\/call\/([^/?#]+)\/?$/);
    return match ? match[1] : null;
  }
  function routeTemplate() {
    return location.pathname
      .replace(/^\/call\/[^/]+/, "/call/<ID>")
      .replace(/^\/profile\/[^/]+/, "/profile/<ID>");
  }
  function emit(action, payload, level) {
    var callId = payload && payload.callId || currentCallId();
    var eventPayload = payload && typeof payload === "object" ? Object.assign({}, payload) : {};
    var event = {
      timestamp: iso(), action: action, level: level || "info",
      source: "content", host: location.hostname, url: location.origin + routeTemplate(),
      sessionId: sessionId, pageLifecycleId: pageLifecycleId,
      session: { sessionId: sessionId, pageLifecycleId: pageLifecycleId, callId: callId || null },
      context: {
        route: routeTemplate(), visibility: document.visibilityState, focused: document.hasFocus(),
        online: navigator.onLine, monotonicMs: Math.round(performance.now()*1000)/1000, documentTimeOriginMs: performance.timeOrigin,
        callId: callId || null, pageLifecycleId: pageLifecycleId
      },
      payload: eventPayload
    };
    try {
      console[event.level === "error" ? "error" : "log"](
        "[SIGNAL-INTERPRETER]", event.timestamp, action, event.payload
      );
      try {
        var messagePromise = chrome.runtime.sendMessage({ type: "EFFECTIF_EVENT", event: event });
        if (messagePromise && typeof messagePromise.catch === "function") messagePromise.catch(function () {});
      } catch (_) {}
    } catch (_) {}
  }

  // Fallback en la pestaña de Cloud Interpreter: sigue funcionando aunque
  // Chrome deje el comando de extensión sin atajo asignado.
  document.addEventListener("keydown", function (event) {
    if (!event || event.repeat || event.isComposing) return;
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return;
    if (!(event.code === "Period" || event.key === "." || event.key === ">")) return;
    event.preventDefault();
    event.stopPropagation();
    emit("EXTENSION_MICROPHONE_KEYBOARD_FALLBACK_TRIGGERED", {
      hotkey: "Ctrl+Shift+.", code: event.code || null, key: event.key || null,
      path: "content-keydown-fallback"
    });
    try {
      chrome.runtime.sendMessage({
        type: "SIGNAL_EXTENSION_MICROPHONE_KEYBOARD_FALLBACK",
        source: "keyboard-content-fallback"
      }, function (response) {
        var runtimeError = chrome.runtime && chrome.runtime.lastError;
        if (runtimeError) {
          emit("EXTENSION_MICROPHONE_KEYBOARD_FALLBACK_ERROR", {
            hotkey: "Ctrl+Shift+.", error: String(runtimeError.message || runtimeError)
          }, "error");
          return;
        }
        emit(response && response.ok && response.verified
          ? "EXTENSION_MICROPHONE_KEYBOARD_FALLBACK_COMPLETED"
          : "EXTENSION_MICROPHONE_KEYBOARD_FALLBACK_ERROR", {
          hotkey: "Ctrl+Shift+.", ok: !!(response && response.ok),
          verified: !!(response && response.verified),
          muted: response && typeof response.muted === "boolean" ? response.muted : null,
          duplicateSuppressed: !!(response && response.duplicateSuppressed),
          error: response && response.error || null
        }, response && response.ok && response.verified ? "info" : "error");
      });
    } catch (error) {
      emit("EXTENSION_MICROPHONE_KEYBOARD_FALLBACK_ERROR", {
        hotkey: "Ctrl+Shift+.", error: String(error)
      }, "error");
    }
  }, true);
  function parsePlatformSeconds() {
    var endButton = Array.from(document.querySelectorAll("button,[role='button']")).filter(visibleElement).find(function (element) {
      return /^End call$/i.test(normalized(element.getAttribute("aria-label") || element.textContent || ""));
    });
    var buttonRect = endButton ? endButton.getBoundingClientRect() : null;
    var candidates = Array.from(document.querySelectorAll("body *")).filter(function (element) {
      if (element.children.length > 2) return false;
      var text = normalized(element.textContent);
      if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) return false;
      var rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }).map(function (element) {
      var rect = element.getBoundingClientRect();
      var centerX = rect.left + rect.width / 2, centerY = rect.top + rect.height / 2;
      var score = buttonRect
        ? Math.hypot(centerX - (buttonRect.left + buttonRect.width / 2), centerY - (buttonRect.top + buttonRect.height / 2))
        : Math.abs(centerX - innerWidth / 2) + rect.top;
      return { text: normalized(element.textContent), score: score };
    }).sort(function (a, b) { return a.score - b.score; });
    if (!candidates.length) return null;
    var parts = candidates[0].text.split(":").map(Number);
    return parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts[0] * 60 + parts[1];
  }
  function callActivationEvidence() {
    var endButtons = Array.from(document.querySelectorAll("button,[role='button']")).filter(visibleElement).filter(function (element) {
      return /^End call$/i.test(normalized(element.getAttribute("aria-label") || element.textContent || ""));
    });
    var mediaCount = document.querySelectorAll("audio,video").length;
    var timerSeconds = parsePlatformSeconds();
    return {
      endCallButtonVisible: endButtons.length > 0,
      endCallButtonCount: endButtons.length,
      mediaElements: mediaCount,
      platformTimerSeconds: Number.isFinite(timerSeconds) ? timerSeconds : null,
      urlPattern: /^\/call\/[^/?#]+\/?$/.test(location.pathname)
    };
  }
  function emitRatingConfirmed(callId, previousCallId, endMeasurement) {
    if (!callId || !isRatingRoute()) return false;
    var evidence = readRatingStarsEvidence();
    if (!evidence.starsVisible) return false;
    if (String(lastRatingConfirmedCallId || "") === String(callId)) return true;
    lastRatingConfirmedCallId = String(callId);
    var confirmedAt = iso();
    var platformSeconds = Number.isFinite(endMeasurement) ? endMeasurement : null;
    emit("CALL_RATING_STARS_CONFIRMED", {
      schema: "signal-interpreter-call-rating-confirmation/v1",
      callId: callId,
      previousCallId: previousCallId || null,
      confirmedAt: confirmedAt,
      platformSeconds: platformSeconds,
      confirmation: "rating-stars-visible",
      ratingPromptVisible: true,
      ratingValueObserved: false,
      ratingSubmissionObserved: false,
      route: platformUrlDescriptor(location.href),
      evidence: evidence,
      telemetry: {
        observationEnabled: config.observationEnabled !== false,
        performanceTelemetryEnabled: config.performanceTelemetryEnabled !== false,
        interactionTelemetryEnabled: config.interactionTelemetryEnabled === true
      }
    });
    performanceSnapshot("call-rating-stars-confirmed", callId);
    portalStructureSnapshot("call-rating-stars-confirmed", true, callId);
    emit("CALL_ROUTE_ENDED", {
      callId: callId,
      platformSeconds: platformSeconds,
      reason: "rating-stars-confirmed",
      endSignal: "rating-stars-confirmed",
      ratingStarsVisible: true,
      ratingConfirmationAt: confirmedAt
    });
    emit("RATING_ROUTE_ENTERED", {
      callId: callId,
      previousCallId: previousCallId || null,
      platformSeconds: platformSeconds,
      confirmation: "rating-stars-visible",
      ratingStarsVisible: true,
      ratingConfirmationAt: confirmedAt,
      ratingEvidence: evidence
    });
    return true;
  }
  function scheduleRatingCompletionConfirmation(callId, previousCallId, endMeasurement) {
    if (ratingConfirmationTimer) clearTimeout(ratingConfirmationTimer);
    var startedAt = Date.now();
    function check() {
      if (!isRatingRoute() || currentCallId()) {
        var routeLeftEvidence = readRatingStarsEvidence();
        emit("CALL_ROUTE_ENDED", {
          callId: callId,
          platformSeconds: Number.isFinite(endMeasurement) ? endMeasurement : null,
          reason: "rating-route-left-before-confirmation",
          endSignal: "route-fallback-no-rating",
          ratingStarsVisible: false,
          confirmationElapsedMs: Date.now() - startedAt,
          ratingEvidence: routeLeftEvidence
        });
        emit("RATING_ROUTE_FAILED", {
          callId: callId,
          previousCallId: previousCallId || null,
          confirmation: "rating-route-left-before-stars",
          elapsedMs: Date.now() - startedAt,
          ratingEvidence: routeLeftEvidence
        }, "warn");
        ratingConfirmationTimer = null;
        return;
      }
      if (emitRatingConfirmed(callId, previousCallId, endMeasurement)) {
        ratingConfirmationTimer = null;
        return;
      }
      if (Date.now() - startedAt >= 3000) {
        var timeoutEvidence = readRatingStarsEvidence();
        emit("CALL_ROUTE_ENDED", {
          callId: callId,
          platformSeconds: Number.isFinite(endMeasurement) ? endMeasurement : null,
          reason: "rating-stars-timeout",
          endSignal: "route-fallback-no-rating",
          ratingStarsVisible: false,
          confirmationElapsedMs: Date.now() - startedAt,
          ratingEvidence: timeoutEvidence
        });
        emit("RATING_ROUTE_FAILED", {
          callId: callId,
          previousCallId: previousCallId || null,
          confirmation: "rating-stars-not-observed",
          elapsedMs: Date.now() - startedAt,
          ratingEvidence: timeoutEvidence
        }, "warn");
        ratingConfirmationTimer = null;
        return;
      }
      ratingConfirmationTimer = setTimeout(check, 150);
    }
    check();
  }
  function trackRoute(reason) {
    var next = location.pathname;
    if (next === route && reason !== "start") return;
    var previousRoute = route;
    var previousCallId = callRouteId;
    var ratingMatch = next.match(/^\/call\/([^/?#]+)\/rate\/?$/);
    var nextCallId = currentCallId();
    var leavingCall = previousCallId && previousCallId !== nextCallId;
    var endMeasurement = lastCallEndMeasurement && lastCallEndMeasurement.callId === previousCallId
      ? lastCallEndMeasurement.platformSeconds : null;
    route = next;
    if (previousRoute !== next && isAuthorizedProfilePage()) lastAvailability = "";
    callRouteId = nextCallId;
    emitAutoAnswerReadiness("route:" + reason);
    if (leavingCall) {
      if (!Number.isFinite(endMeasurement)) endMeasurement = ratingMatch ? null : parsePlatformSeconds();
      if (ratingMatch) scheduleRatingCompletionConfirmation(previousCallId, previousCallId, endMeasurement);
      else emit("CALL_ROUTE_ENDED", {
        callId: previousCallId,
        platformSeconds: Number.isFinite(endMeasurement) ? endMeasurement : null,
        reason: reason,
        endSignal: "route-fallback"
      });
    }
    if (ratingMatch && (!previousCallId || previousCallId === ratingMatch[1])) {
      if (!previousCallId) {
        emit("RATING_ROUTE_ENTERED", {
          callId: ratingMatch[1],
          previousCallId: null,
          platformSeconds: Number.isFinite(endMeasurement) ? endMeasurement : null,
          confirmation: "rating-route-direct"
        });
      }
    }
    if (callRouteId && callRouteId !== previousCallId) {
      callDisplayStartedAt = Date.now();
      var routeFromAuthorizedProfile = location.origin === AUTHORIZED_PROFILE_ORIGIN &&
        (previousRoute === AUTHORIZED_PROFILE_PATH || previousRoute === AUTHORIZED_PROFILE_PATH + "/");
      var answerFlowConfirmed = !!(
        routeFromAuthorizedProfile &&
        answerFlow.flowId &&
        answerFlow.clickAt &&
        !answerFlow.routeConfirmed &&
        Date.now() - Date.parse(answerFlow.clickAt) >= 0 &&
        Date.now() - Date.parse(answerFlow.clickAt) <= 30000
      );
      var evidence = callActivationEvidence();
      if (answerFlowConfirmed) {
        answerFlow.routeConfirmed = true;
        window[ANSWER_LEASE_MARKER] = Object.assign({}, window[ANSWER_LEASE_MARKER] || {}, answerFlow, {
          callId: callRouteId, routeConfirmed: true, confirmedAt: iso()
        });


        emit("ANSWER_FLOW_ROUTE_CONFIRMED", {
          flowId: answerFlow.flowId,
          callId: callRouteId,
          modality: answerFlow.modality,
          attemptId: answerFlow.attemptId || incomingAttemptId || null,
          latencyMs: Math.max(0, Date.parse(iso()) - Date.parse(answerFlow.clickAt)),
          evidence: evidence,
          lateAfterTimeout:!!answerFlow.timedOutAt,
          confirmation: "authorized-profile-to-call-route"
        });
        releasePresenceAuthorization(answerFlow.authorizationRequestId, "call-route-confirmed", answerFlow.attemptId);
      } else {
        emit("CALL_ROUTE_ENTERED", {
          callId: callRouteId,
          attemptId: incomingAttemptId || null,
          reason: reason,
          evidence: evidence,
          autoAnswerConfirmation: "not-claimed"
        });
      }
      activateOverlayForCall(callRouteId, "call-route-entered");
      if (answerWatchdog) { clearTimeout(answerWatchdog); answerWatchdog = null; }
      emitIntegrity("call-entered");
    }
    if (!callRouteId && !isRatingRoute()) {
      callDisplayStartedAt = null;
      lastCallEndMeasurement = null;
    }
    if (isRatingRoute() && overlayLifecycleActive) renderOverlay();
    schedulePlatformMirror("route:" + reason);
    portalStructureSnapshot("route:" + reason, true);
    updateDiagnosticTimers();
    renderOverlay();
  }
  function clearAuthorizationRetry(attemptId) {
    if (!attemptId) return;
    var timer = authorizationRetryTimers.get(attemptId);
    if (timer) clearTimeout(timer);
    authorizationRetryTimers.delete(attemptId);
    if (runtimeMarker.leaseRetryAttempt === attemptId) runtimeMarker.leaseRetryAttempt = null;
    authorizationRetryCounts.delete(attemptId);
    authorizationRetryExhausted.delete(attemptId);
  }
  function scheduleAuthorizationRetry(attemptId, reasonCode) {
    if (!attemptId || !runtimeMarker.active || incomingAttemptId !== attemptId ||
        currentCallId() || !presenceState.armed || !isAutoAnswerReady() ||
        !["authorization-busy", "authorization-lease-active", "authorization-message-failed", "authorization-ipc-timeout"].includes(reasonCode)) return false;
    if (authorizationRetryExhausted.has(attemptId)) return false;
    if (authorizationRetryTimers.has(attemptId)) return true;
    var delays = [250, 500, 1000, 2000, 4000, 4000, 4000];
    var count = Number(authorizationRetryCounts.get(attemptId) || 0) + 1;
    if (count > delays.length) {
      authorizationRetryTimers.delete(attemptId);
      authorizationRetryExhausted.add(attemptId);
      emit("AUTO_ANSWER_RETRY_EXHAUSTED", {
        attemptId: attemptId, reasonCode: reasonCode, attempts: delays.length
      }, "warn");
      return false;
    }
    var delayMs = delays[count - 1];
    authorizationRetryCounts.set(attemptId, count);
    var timer = setTimeout(function () {
      authorizationRetryTimers.delete(attemptId);
      if (runtimeMarker.leaseRetryAttempt === attemptId) runtimeMarker.leaseRetryAttempt = null;
      if (!runtimeMarker.active || currentCallId() || incomingAttemptId !== attemptId ||
          !presenceState.armed || !isAutoAnswerReady()) {
        clearAuthorizationRetry(attemptId);
        return;
      }
      autoAnswer("authorization-retry");
    }, delayMs);
    authorizationRetryTimers.set(attemptId, timer);
    runtimeMarker.leaseRetryAttempt = reasonCode === "authorization-lease-active" ? attemptId : null;
    emit("AUTO_ANSWER_RETRY_SCHEDULED", {
      attemptId: attemptId, reasonCode: reasonCode, retry: count, delayMs: delayMs
    });
    return true;
  }
  function releasePresenceAuthorization(requestId, reason, attemptId, cancelGeneration, cancelArmIdentity) {
    if (!requestId) return Promise.resolve({ ok: false, error: "missing-request-id" });
    var releaseAttemptId = attemptId || incomingAttemptId || null;
    var releaseGeneration = presenceState.generation, releaseArmIdentity = presenceState.armIdentity;
    var reportFailure = function () {
      emit("AUTO_ANSWER_AUTHORIZATION_RELEASE_ERROR", {
        attemptId: releaseAttemptId,
        reason: reason || "answer-flow-terminal",
        reasonCode: "release-message-failed"
      }, "warn");
      return { ok: false, error: "release-message-failed" };
    };
    var request;
    try {
      request = chrome.runtime.sendMessage({
        type: "SIGNAL_PRESENCE_RELEASE",
        requestId: requestId, attemptId:releaseAttemptId,
        ...(reason === "call-route-confirmed" ? {routeConfirmed:true} : {}),
        ...(Number.isInteger(cancelGeneration) ? {cancelBeforeClick:true,generation:cancelGeneration,armIdentity:cancelArmIdentity} : {})
      });
    } catch (_) { return Promise.resolve(reportFailure()); }
    return Promise.resolve(request).then(function (result) {
      emit("AUTO_ANSWER_AUTHORIZATION_RELEASED", {
        attemptId: releaseAttemptId,
        reason: reason || "answer-flow-terminal",
        released: !!(result && result.released),
        releaseResult: result && result.error || null
      });
      if (result && result.ok === true && result.released === true && reason === "connect-route-timeout" &&
          runtimeMarker.active && !currentCallId()) {
        Promise.resolve().then(function () {
          if (!runtimeMarker.active || currentCallId()) return;
          var nextAttempt = incomingAttemptId;
          // Reuse the already-confirmed exact release. Do not cancel a different
          // backoff, reset the retry budget, or shorten the prior call watchdog.
          if (nextAttempt && nextAttempt !== releaseAttemptId &&
              presenceState.armed === true && Number.isInteger(releaseGeneration) &&
              result.generation === releaseGeneration && presenceState.generation === releaseGeneration &&
              typeof releaseArmIdentity === "string" && presenceState.armIdentity === releaseArmIdentity &&
              runtimeMarker.leaseRetryAttempt === nextAttempt &&
              authorizationRetryTimers.has(nextAttempt) && !authorizationRetryExhausted.has(nextAttempt) &&
              !clickedAttempts.has(nextAttempt)) {
            clearTimeout(authorizationRetryTimers.get(nextAttempt));
            authorizationRetryTimers.delete(nextAttempt);
            runtimeMarker.leaseRetryAttempt = null;
            emit("AUTO_ANSWER_LEASE_RELEASE_WAKE", {attemptId:nextAttempt,priorAttemptId:releaseAttemptId,
              reason:"exact-lease-release",retryCount:Number(authorizationRetryCounts.get(nextAttempt)||0)});
          }
          autoAnswer("release-retry");
        });
      }
      return result;
    }).catch(reportFailure);
  }
  // Bound each message wait, not the duration of an offer or server adjudication.
  // A late reply cannot continue the click path. Raw messages are not cancellable.
  function boundedAnswerRpc(message, attemptId, generationAtSend, timing) {
    var limit=400, count=Number(runtimeMarker.answerRpcPending||0);
    var started=performance.now(), authorizing=message.type==="SIGNAL_PRESENCE_AUTHORIZE";
    var trace=timing||{};trace.startedMonoMs=started;trace.budgetMs=limit;trace.deadlineMonoMs=started+limit;trace.pendingAtStart=count;
    if(count>=2){trace.outcome="authorization-ipc-quarantined";trace.finishedMonoMs=performance.now();return Promise.resolve({ok:false,error:"authorization-ipc-quarantined"});}
    runtimeMarker.answerRpcPending=count+1;
    return new Promise(function(resolve){
      var finished=false,timer=null,raw;
      function finish(value){if(finished)return;finished=true;trace.finishedMonoMs=performance.now();trace.outcome=value&&value.ok===true?"OK":value&&value.error||"NO_RESULT";if(timer!==null)clearTimeout(timer);resolve(value);}
      function expire(){
        if(finished)return;trace.expiredMonoMs=performance.now();
        finish({ok:false,error:"authorization-ipc-timeout"});
        // Cancel only this exact never-clicked request. If the reply arrives late,
        // also release any orphan grant; neither callback can click.
        if(authorizing)releasePresenceAuthorization(message.requestId,"authorization-ipc-timeout",attemptId,generationAtSend,message.armIdentity);
      }
      function decrement(){runtimeMarker.answerRpcPending=Math.max(0,Number(runtimeMarker.answerRpcPending||0)-1);}
      try{raw=chrome.runtime.sendMessage(message);}catch(_){
        decrement();finish({ok:false,error:"authorization-message-failed"});return;
      }
      trace.sendReturnedMonoMs=performance.now();
      var remaining=limit-(trace.sendReturnedMonoMs-started);
      if(remaining<=0)expire();else timer=setTimeout(function(){trace.timerFiredMonoMs=performance.now();expire();},remaining);
      Promise.resolve(raw).then(function(result){
        decrement();trace.callbackMonoMs=performance.now();
        if(!finished&&performance.now()-started>=limit)expire();
        if(finished){
          var journal=runtimeMarker.acLateRpcTrace||(runtimeMarker.acLateRpcTrace=[]);
          if(journal.length>=16){journal.shift();runtimeMarker.acLateRpcDropped=(runtimeMarker.acLateRpcDropped||0)+1;}
          journal.push({hop:authorizing?"AUTHORIZE":"VALIDATE",attemptId:typeof attemptId==="string"&&/^[a-f0-9-]{16,64}$/i.test(attemptId)?attemptId:null,requestId:typeof message.requestId==="string"&&/^[a-f0-9-]{16,64}$/i.test(message.requestId)?message.requestId:null,clientOriginMs:Number.isFinite(performance.timeOrigin)?performance.timeOrigin:null,startedMonoMs:started,deadlineMonoMs:trace.deadlineMonoMs,callbackMonoMs:trace.callbackMonoMs,terminal:result&&result.ok===true?"OK":"DENIED"});
          if(authorizing&&result&&result.ok===true)releasePresenceAuthorization(message.requestId,"authorization-ipc-late-grant",attemptId);return;
        }
        finish(result);
      },function(){
        decrement();
        if(!finished){
          finish({ok:false,error:"authorization-message-failed"});
          if(authorizing)releasePresenceAuthorization(message.requestId,"authorization-message-failed",attemptId,generationAtSend,message.armIdentity);
        }
      });
    });
  }
  async function autoAnswer() {
    var trigger=typeof arguments[0]==="string"?arguments[0]:"unknown";
    // No cosmetic availability scan before looking for the incoming offer.
    if (currentCallId() || (!config.observationEnabled && !config.autoAnswerEnabled)) {
      clearAuthorizationRetry(incomingAttemptId);
      return;
    }
    var dialogs = Array.from(document.querySelectorAll(DIALOG));
    var incomingDialog = null;
    var incomingText = "";
    for (var i = 0; i < dialogs.length; i += 1) {
      var candidateText = normalized(dialogs[i].innerText || dialogs[i].textContent);
      if (/(?:is\s+requesting\s+interpretation|requesting\s+interpretation)/i.test(candidateText)) {
        incomingDialog = dialogs[i];
        incomingText = candidateText;
        break;
      }
    }
    if (!incomingDialog) {
      if (incomingAttemptId) {
        clearAuthorizationRetry(incomingAttemptId);
        emit("INCOMING_DIALOG_CLOSED", {
          attemptId: incomingAttemptId,
          signature: lastIncomingSignature,
          reason: "dialog-removed",
          callRouteId: currentCallId() || null
        });
      }
      incomingAttemptId = null;
      lastIncomingDialogElement = null;
      lastIncomingSignature = "";
      lastIncomingBlockedSignature = "";
      return;
    }
    var modality = /Audio interpreting/i.test(incomingText) ? "OPI" :
      /Video interpreting/i.test(incomingText) ? "VRI" : "UNKNOWN";
    // Read labels first; perform layout reads only for possible Connect controls.
    // find() preserves the first visible match and stops at that match.
    var button = Array.from(incomingDialog.querySelectorAll("button,[role='button']")).find(function (element) {
      var label = normalized(element.getAttribute("aria-label") || element.textContent || "");
      return /^Connect$/i.test(label) && visibleElement(element);
    }) || null;
    var signature = modality + "|" + !!button + "|" + (button ? !!button.disabled : "none");
    var newIncoming = !incomingAttemptId || incomingDialog !== lastIncomingDialogElement;
    var stateChanged = newIncoming || signature !== lastIncomingSignature;
    if (newIncoming) {
      if (incomingAttemptId) {
        clearAuthorizationRetry(incomingAttemptId);
        emit("INCOMING_DIALOG_CLOSED", {
        attemptId: incomingAttemptId,
        signature: lastIncomingSignature,
        reason: "dialog-replaced",
        callRouteId: currentCallId() || null
        });
      }
      incomingAttemptId = crypto.randomUUID();
      runtimeMarker.obsAttemptTiming={id:incomingAttemptId,detectedMonoMs:performance.now(),blockedObservations:0,authorizationRequests:0,firstReadyMonoMs:null,lastBlockedMonoMs:null};
    }
    lastIncomingDialogElement = incomingDialog;
    if (newIncoming) {
      emit("INCOMING_DIALOG_DETECTED", {
        attemptId: incomingAttemptId,
        modality: modality, connectFound: !!button,
        runtimeAgeMs:Number.isFinite(runtimeMarker.startedMonoMs)?performance.now()-runtimeMarker.startedMonoMs:null, runtimeVersion:RUNTIME_VERSION, attemptTrigger:trigger,
        connectDisabled: button ? !!button.disabled : null,
        requestTextLength: incomingText.length,
        dialog: {
          buttons: incomingDialog.querySelectorAll("button,[role='button']").length,
          inputs: incomingDialog.querySelectorAll("input,select,textarea").length,
          textLength: incomingText.length
        },
        validation: {
          requestPhrase: true,
          audioPhrase: /Audio interpreting/i.test(incomingText),
          videoPhrase: /Video interpreting/i.test(incomingText)
        }
      });
    }
    if (stateChanged) {
      if (button) emit("CONNECT_BUTTON_FOUND", {
        attemptId: incomingAttemptId,
        modality: modality, disabled: !!button.disabled,
        label: safe(button.getAttribute("aria-label") || button.textContent).slice(0, 120)
      });
      else emit("CONNECT_BUTTON_NOT_FOUND", {
        attemptId: incomingAttemptId,
        modality: modality,
        dialogButtons: incomingDialog.querySelectorAll("button,[role='button']").length
      }, "warn");
      if (button && button.disabled) emit("CONNECT_BUTTON_DISABLED", {
        attemptId: incomingAttemptId, modality: modality
      }, "warn");
      lastIncomingSignature = signature;
    }

    var readinessStartMonoMs=performance.now();
    var readiness = autoAnswerReadiness();
    var readinessEndMonoMs=performance.now(),obsTiming=runtimeMarker.obsAttemptTiming;
    if(!obsTiming||obsTiming.id!==incomingAttemptId)obsTiming=null;
    var blockReasons = readiness.blockedReasons.slice();
    if (!button) blockReasons.push("CONNECT_BUTTON_NOT_FOUND");
    else if (button.disabled) blockReasons.push("CONNECT_BUTTON_DISABLED");
    if (modality !== "OPI") blockReasons.push("MODALITY_NOT_VERIFIED_OPI");
    var blockedSignature = [incomingAttemptId, blockReasons.join(","), signature].join("|");
    if (blockReasons.length) {
      if(obsTiming){obsTiming.blockedObservations++;obsTiming.lastBlockedMonoMs=readinessEndMonoMs;}
      clearAuthorizationRetry(incomingAttemptId);
      if (blockedSignature !== lastIncomingBlockedSignature) {
        emit("AUTO_ANSWER_BLOCKED", {
          attemptId: incomingAttemptId,
          modality: modality,
          blockedReasons: blockReasons,
          attemptTrigger:trigger,readinessCheckMs:readinessEndMonoMs-readinessStartMonoMs,detectedToReadinessMs:obsTiming?readinessEndMonoMs-obsTiming.detectedMonoMs:null,
          readiness: readiness,
          buttonFound: !!button,
          buttonDisabled: button ? !!button.disabled : null
        }, "warn");
        if (modality !== "OPI" && blockReasons.includes("MODALITY_NOT_VERIFIED_OPI")) {
          emit("AUTO_ANSWER_SKIPPED_UNVERIFIED_MODALITY", {
            attemptId: incomingAttemptId,
            modality: modality, decision: "blocked", reason: "only-verified-OPI"
          }, "warn");
        }
        lastIncomingBlockedSignature = blockedSignature;
      }
      return;
    }
    if(obsTiming&&obsTiming.firstReadyMonoMs===null)obsTiming.firstReadyMonoMs=readinessEndMonoMs;
    lastIncomingBlockedSignature = "";
    if (authorizationRetryExhausted.has(incomingAttemptId)) return;
    if (authorizationRetryTimers.has(incomingAttemptId)) return;
    var attemptIdForAuthorization = incomingAttemptId;
    if (!runtimeMarker.active || clickedAttempts.has(attemptIdForAuthorization) ||
        pendingAttempts.has(attemptIdForAuthorization) || pendingConnect.has(button)) return;
    if (Number(runtimeMarker.answerRpcPending||0)>=2) {
      if(runtimeMarker.answerRpcQuarantineAttempt!==attemptIdForAuthorization){runtimeMarker.answerRpcQuarantineAttempt=attemptIdForAuthorization;emit("AUTO_ANSWER_AUTHORIZATION_BLOCKED",{attemptId:attemptIdForAuthorization,modality:modality,reasonCode:"authorization-ipc-quarantined"},"warn");}
      return;
    }
    var fingerprint = safe(incomingText) + "|" + modality;
    pendingAttempts.add(attemptIdForAuthorization);
    pendingConnect.add(button);
    var authorizationRequestId = crypto.randomUUID();
    var authorizationStartedAt = performance.now();
    emit("AUTO_ANSWER_AUTHORIZATION_REQUESTED", {
      attemptId: attemptIdForAuthorization,
      modality: modality,
      verification: "prepared-or-live-read-only-checks", attemptTrigger:trigger,
      readinessCheckMs:readinessEndMonoMs-readinessStartMonoMs,readyToRequestMs:authorizationStartedAt-readinessEndMonoMs,
      detectedToRequestMs:obsTiming?authorizationStartedAt-obsTiming.detectedMonoMs:null,
      detectedToFirstReadyMs:obsTiming&&obsTiming.firstReadyMonoMs!==null?obsTiming.firstReadyMonoMs-obsTiming.detectedMonoMs:null,
      lastBlockedOffsetMs:obsTiming&&obsTiming.lastBlockedMonoMs!==null?obsTiming.lastBlockedMonoMs-obsTiming.detectedMonoMs:null,
      blockedObservations:obsTiming?obsTiming.blockedObservations:null,previousAuthorizationAttempts:obsTiming?obsTiming.authorizationRequests++:null
    });
    var grant, rpc={}, rpcSendAt=performance.now();
    var authTrace={},validateTrace={};
    rpc.rpcBeforeSendMs=rpcSendAt-authorizationStartedAt;
    try {
      grant = await boundedAnswerRpc({
        type: "SIGNAL_PRESENCE_AUTHORIZE",
        modality: modality,
        requestId: authorizationRequestId, attemptId:attemptIdForAuthorization, generation:readiness.presenceGeneration, armIdentity:presenceState.armIdentity
      }, attemptIdForAuthorization, readiness.presenceGeneration, authTrace);
    } catch (error) {
      grant = { ok: false, error: "authorization-message-failed" };
    }
    var rpcAuthReturned=performance.now();rpc.rpcAuthorizeRttMs=rpcAuthReturned-rpcSendAt;
    if(grant&&grant.obsRpc){for(var k of ["handlerMs","startupMs","workerOriginMs"]){var v=grant.obsRpc[k];if(typeof v==="number"&&Number.isFinite(v)&&v>=0)rpc["rpcAuthorize"+k[0].toUpperCase()+k.slice(1)]=v;}}
    if(grant&&grant.obsRpc)rpc.rpcAuthorizeWorkerTiming=grant.obsRpc;
    if(grant&&["prepared","live"].includes(grant.verificationSource))rpc.rpcVerificationSource=grant.verificationSource;
    if(grant&&typeof grant.preparedAgeMs==="number"&&Number.isFinite(grant.preparedAgeMs)&&grant.preparedAgeMs>=0)rpc.rpcPreparedAgeMs=grant.preparedAgeMs;
    var leaseGranted = !!(grant && grant.ok === true), retryTabRemoval=false,retryProofTimeout=false;
    if (leaseGranted) {
      var rpcValidateSent=performance.now();rpc.rpcBetweenMs=rpcValidateSent-rpcAuthReturned;
      try {
        var validated = await boundedAnswerRpc({
          type: "SIGNAL_PRESENCE_VALIDATE", requestId: authorizationRequestId, attemptId:attemptIdForAuthorization, generation: grant.generation, armIdentity:grant.armIdentity
        }, attemptIdForAuthorization, grant.generation, validateTrace);
        rpc.rpcValidateRttMs=performance.now()-rpcValidateSent;
        if(validated&&validated.obsRpc){for(var k of ["handlerMs","startupMs","workerOriginMs"]){var v=validated.obsRpc[k];if(typeof v==="number"&&Number.isFinite(v)&&v>=0)rpc["rpcValidate"+k[0].toUpperCase()+k.slice(1)]=v;}}
        retryProofTimeout=!!(validated&&validated.ok===false&&(validated.error==="authorization-ipc-timeout"||(validated.error==="authorization-document-revalidation-failed"&&validated.proofTiming&&validated.proofTiming.outcome==="DEADLINE_EXCEEDED")));
        if(validated&&validated.obsRpc)rpc.rpcValidateWorkerTiming=validated.obsRpc;
        if(validated&&validated.proofTiming)rpc.rpcValidateProofTiming=validated.proofTiming;
        retryTabRemoval=!!(validated&&validated.ok===false&&validated.error==="authorization-revoked-or-expired"&&validated.retryBeforeClick==="TAB_REMOVED"&&validated.retryRequestId===authorizationRequestId);
        if (!validated || validated.ok !== true || validated.generation !== grant.generation ||
            validated.armIdentity !== grant.armIdentity || validated.expiresAt !== grant.expiresAt) {
          grant = Object.assign({}, grant, { ok: false, authorizationDiagnostic:validated&&validated.authorizationDiagnostic||null, error: validated && ["authorization-ipc-timeout","authorization-ipc-quarantined","authorization-message-failed","authorization-document-revalidation-failed"].includes(validated.error) ? validated.error : "authorization-revoked-before-click" });
        }
      } catch (_) {
        rpc.rpcValidateRttMs=performance.now()-rpcValidateSent;
        grant = Object.assign({}, grant, { ok: false, error: "authorization-validation-unavailable" });
      }
    }
    rpc.rpcAuthorizeTrace=Object.assign({},authTrace);rpc.rpcValidateTrace=leaseGranted?Object.assign({},validateTrace):null;
    var rpcEnd=performance.now();
    var authorizationLatencyMs = Math.max(0, Math.round((rpcEnd - authorizationStartedAt) * 1000) / 1000);
    rpc.rpcMeasurementComplete=Number.isFinite(rpc.rpcAuthorizeHandlerMs)&&Number.isFinite(rpc.rpcAuthorizeStartupMs)&&(!leaseGranted||(Number.isFinite(rpc.rpcValidateHandlerMs)&&Number.isFinite(rpc.rpcValidateStartupMs)));
    for(var hop of ["Authorize","Validate"]){var rtt=rpc["rpc"+hop+"RttMs"],handler=rpc["rpc"+hop+"HandlerMs"];if(Number.isFinite(rtt)&&Number.isFinite(handler)&&rtt>=handler)rpc["rpc"+hop+"OutsideHandlerMs"]=rtt-handler;}
    if(Number.isFinite(rpc.rpcAuthorizeWorkerOriginMs)&&Number.isFinite(rpc.rpcValidateWorkerOriginMs))rpc.rpcWorkerRestarted=rpc.rpcAuthorizeWorkerOriginMs!==rpc.rpcValidateWorkerOriginMs;
    pendingConnect.delete(button);
    pendingAttempts.delete(attemptIdForAuthorization);
    var postAuthorizationReadiness = autoAnswerReadiness();
    var revalidationFailureCodes = postAuthorizationRevalidationFailureCodes({
      grant: grant, now: Date.now(), runtimeActive: !!runtimeMarker.active,
      incomingAttemptMatches: incomingAttemptId === attemptIdForAuthorization,
      presenceArmed: !!presenceState.armed, presenceGeneration: presenceState.generation,
      readinessReady: postAuthorizationReadiness.ready === true, hasActiveCall: !!currentCallId(),
      attemptAlreadyClicked: clickedAttempts.has(attemptIdForAuthorization),
      buttonPresent: !!button, buttonConnected: !!(button && button.isConnected),
      buttonDisabled: !!(button && button.disabled),
      buttonInDialog: !!(incomingDialog && button && incomingDialog.contains(button)),
      buttonVisible: !!(button && visibleElement(button))
    });
    if(grant&&grant.ok===true&&(!grant.armIdentity||grant.armIdentity!==presenceState.armIdentity))revalidationFailureCodes.push("PRESENCE_ARM_IDENTITY_MISMATCH");
    if (revokedAuthorizationRequestId === authorizationRequestId) revalidationFailureCodes.push("AUTHORIZATION_REVOKED_IN_TRANSIT");
    if (revalidationFailureCodes.length > 0) {
      var attemptReplaced = incomingAttemptId !== attemptIdForAuthorization;
      var retryHere=leaseGranted&&(retryTabRemoval||retryProofTimeout)&&runtimeMarker.tabRemovalRetryAttempt!==attemptIdForAuthorization&&!attemptReplaced&&!clickedAttempts.has(attemptIdForAuthorization)&&grant.generation===presenceState.generation&&grant.armIdentity===presenceState.armIdentity&&(retryProofTimeout||Date.now()<grant.expiresAt)&&revalidationFailureCodes.every(function(code){return code==="GRANT_NOT_GRANTED"||code==="AUTHORIZATION_REVOKED_IN_TRANSIT";});
      if(retryHere){runtimeMarker.tabRemovalRetryAttempt=attemptIdForAuthorization;pendingAttempts.add(attemptIdForAuthorization);pendingConnect.add(button);}
      var releaseStart=retryHere?performance.now():null;
      var releasedPromise=leaseGranted?releasePresenceAuthorization(authorizationRequestId,
        attemptReplaced ? "incoming-attempt-replaced-before-click" : "post-authorization-revalidation-failed",
        attemptIdForAuthorization,retryProofTimeout?grant.generation:undefined,retryProofTimeout?grant.armIdentity:undefined):null;
      var authorizationError = grant && grant.error || "post-authorization-revalidation-failed";
      emit("AUTO_ANSWER_AUTHORIZATION_BLOCKED", {
        attemptId: attemptIdForAuthorization,
        modality: modality,
        reasonCode: authorizationError,
        grantOk: !!(grant && grant.ok),
        authorizationDiagnostic:grant&&grant.authorizationDiagnostic||null,
        grantGeneration: grant && grant.generation != null ? Number(grant.generation) : null,
        currentPresenceGeneration: Number(presenceState.generation || 0),
        readiness: postAuthorizationReadiness,
        ...rpc,
        revalidationSchemaVersion: 1,
        revalidationFailureCodes: revalidationFailureCodes,
        authorizationLatencyMs: authorizationLatencyMs,
        authorizationVerificationMs: grant && Number.isFinite(Number(grant.verificationMs)) ? Number(grant.verificationMs) : null,
        authorizationVerificationSource: grant && grant.verificationSource || null,
        preparedAgeMs: grant && grant.preparedAgeMs != null ? Number(grant.preparedAgeMs) : null
      }, "warn");
      if(retryHere){
        var releaseTimer=null,released=null;
        try{released=await Promise.race([releasedPromise,new Promise(function(resolve){releaseTimer=setTimeout(function(){resolve(null);},Math.max(0,120-(performance.now()-releaseStart)));})]);}catch(_){}finally{if(releaseTimer!==null)clearTimeout(releaseTimer);pendingAttempts.delete(attemptIdForAuthorization);pendingConnect.delete(button);}
        if(released&&released.ok===true&&released.released===true&&released.generation===grant.generation&&performance.now()-releaseStart<120&&(retryProofTimeout||Date.now()<grant.expiresAt)&&runtimeMarker.active&&!currentCallId()&&!labSafetyLock&&incomingAttemptId===attemptIdForAuthorization&&!clickedAttempts.has(attemptIdForAuthorization)&&presenceState.armed&&presenceState.generation===grant.generation&&presenceState.armIdentity===grant.armIdentity&&isAutoAnswerReady()&&incomingDialog===lastIncomingDialogElement&&Array.from(document.querySelectorAll(DIALOG)).includes(incomingDialog)&&button.isConnected&&!button.disabled&&incomingDialog.contains(button)&&visibleElement(button)&&safe(normalized(incomingDialog.innerText||incomingDialog.textContent))+"|OPI"===fingerprint){
          emit("AUTO_ANSWER_RETRY_SCHEDULED",{attemptId:attemptIdForAuthorization,reasonCode:retryProofTimeout?"validation-timeout-before-click":"tab-removal-before-validation",retry:1,delayMs:0});
          await autoAnswer(retryProofTimeout?"validation-timeout-retry":"tab-removal-retry");
        }
        return;
      }
      if (attemptReplaced && runtimeMarker.active && !currentCallId()) {
        Promise.resolve().then(function () { if (runtimeMarker.active && !currentCallId()) autoAnswer("attempt-replaced"); });
      } else if (!grant || grant.ok !== true) {
        scheduleAuthorizationRetry(attemptIdForAuthorization, authorizationError);
      }
      return;
    }
    var currentText = normalized(incomingDialog.innerText || incomingDialog.textContent);
    if (!/Audio interpreting/i.test(currentText) || /Video interpreting/i.test(currentText)) {
      releasePresenceAuthorization(authorizationRequestId, "dialog-modality-changed-after-authorization", attemptIdForAuthorization);
      emit("AUTO_ANSWER_AUTHORIZATION_BLOCKED", {
        attemptId: attemptIdForAuthorization, modality: modality,
        reasonCode: "dialog-modality-changed-after-authorization"
      }, "warn");
      return;
    }
    if (labSafetyLock) {
      releasePresenceAuthorization(authorizationRequestId, "lab-safety-lock-before-click", attemptIdForAuthorization);
      emit("AUTO_ANSWER_BLOCKED", {
        attemptId: attemptIdForAuthorization, modality: modality,
        blockedReasons: ["LAB_SAFETY_LOCK_CHANGED_BEFORE_CLICK"]
      }, "warn");
      return;
    }
    clearAuthorizationRetry(attemptIdForAuthorization);
    emit("AUTO_ANSWER_ELIGIBLE", {
      attemptId: attemptIdForAuthorization,
      ...rpc, rpcPostValidateMs:performance.now()-rpcEnd,
      modality: modality, decision: "click-connect",
      buttonLabel: safe(button.getAttribute("aria-label") || button.textContent).slice(0, 120),
      authorizationLatencyMs: authorizationLatencyMs,
      authorizationVerificationMs: Number(grant.verificationMs || 0)
    });
    try {
      var started = performance.now();
      var flowId = crypto.randomUUID();
      answerFlow = {
        flowId: flowId,
        attemptId: attemptIdForAuthorization,
        authorizationRequestId: authorizationRequestId,
        clickAt: iso(),
        modality: modality,
        fingerprint: fingerprint,
        routeConfirmed: false
      };
      window[ANSWER_LEASE_MARKER] = {
        flowId: flowId, attemptId: attemptIdForAuthorization, clickAt: answerFlow.clickAt,
        authorizationRequestId: authorizationRequestId,
        modality: modality, fingerprint: fingerprint, routeConfirmed: false,
        runtimeVersion: RUNTIME_VERSION
      };
      clickedAttempts.add(attemptIdForAuthorization);
      if (clickedAttempts.size > 512) clickedAttempts.delete(clickedAttempts.values().next().value);
      var clickInvokeMonoMs=performance.now();
      button.click();
      answerFlow.clickReturned = true;
      var clickReturnMonoMs=performance.now(),dispatchProof=window[ANSWER_LEASE_MARKER]&&window[ANSWER_LEASE_MARKER].obsDispatch;
      integrity.permittedConnectClicks += 1;
      emit("CONNECT_CLICKED", {
        attemptId: attemptIdForAuthorization,
        modality: modality,
        flowId: flowId,
        expectedRoute: "/call/<ID>",
        ...rpc, clickInvokeMonoMs,clickReturnMonoMs,clickReturned:true,dispatchCaptureSeen:!!(dispatchProof&&dispatchProof.flowId===flowId&&dispatchProof.attemptId===attemptIdForAuthorization),
        clickLatencyMs: Math.round((performance.now() - started) * 1000) / 1000,
        buttonLabel: safe(button.getAttribute("aria-label") || button.textContent).slice(0, 120),
        buttonDisabledAtClick: !!button.disabled,
        authorizationLatencyMs: authorizationLatencyMs,
        authorizationVerificationMs: Number(grant.verificationMs || 0),
        platformInteraction: "permitted-connect-only"
      });
      emitIntegrity("after-connect");
      if (answerWatchdog) clearTimeout(answerWatchdog);
      answerWatchdog = setTimeout(function () {
        answerWatchdog = null;
        if (answerFlow.flowId !== flowId || answerFlow.routeConfirmed || currentCallId()) return;
        answerFlow.timedOutAt=iso();
        if(window[ANSWER_LEASE_MARKER]&&window[ANSWER_LEASE_MARKER].flowId===flowId)window[ANSWER_LEASE_MARKER].timedOutAt=answerFlow.timedOutAt;
        emit("CONNECT_ROUTE_TIMEOUT", {
          attemptId: attemptIdForAuthorization,
          flowId: flowId,
          modality: modality,
          elapsedMs: Date.now() - Date.parse(answerFlow.clickAt),
          expectedRoute: "/call/<ID>",
          action: "no-second-click", routeConfirmed:false
        }, "error");
        releasePresenceAuthorization(authorizationRequestId, "connect-route-timeout", attemptIdForAuthorization);
      }, 7000);
    } catch (error) {
      if (answerWatchdog) { clearTimeout(answerWatchdog); answerWatchdog = null; }
      releasePresenceAuthorization(authorizationRequestId, "connect-click-error", attemptIdForAuthorization);
      emit("CONNECT_ERROR", {
        attemptId: attemptIdForAuthorization,
        message: String(error),
        flowId: answerFlow.flowId || null
      }, "error");
    }
  }
  function emitAutoAnswerReadiness(reason, availability) {
    var snapshot = availability === undefined ? autoAnswerReadiness() : readinessFromAvailability(availability);
    emit("AUTO_ANSWER_READINESS", {
      ready: snapshot.ready,
      attemptId: incomingAttemptId || null,
      availability: snapshot.availability,
      authorizedProfile: snapshot.authorizedProfile,
      configEnabled: snapshot.configEnabled,
      labSafetyLock: snapshot.labSafetyLock,
      presenceArmed: snapshot.presenceArmed,
      presenceReason: snapshot.presenceReason,
      presenceGeneration: snapshot.presenceGeneration,
      blockedReasons: snapshot.blockedReasons,
      route: routeTemplate(),
      exactUrl: location.origin + location.pathname,
      runtimeVersion: RUNTIME_VERSION,
      reason: reason || "state-check"
    });
    return snapshot.ready;
  }
  function scheduleReadinessHeartbeat() {
    if (readinessTimer) clearInterval(readinessTimer);
    readinessTimer = setInterval(function () {
      emitAutoAnswerReadiness("heartbeat");
    }, 2000);
    emitAutoAnswerReadiness("startup");
  }
  function detectAvailability() {
    var next = readAvailabilityState();
    // Share only this synchronous observation; never reuse it for the grant or click.
    try { syncPageFavicon(next); } catch (_) {}
    emitAutoAnswerReadiness("availability", next);
    if (next !== "unknown" && next !== lastAvailability) {
      var priorAvailability=lastAvailability||"unknown";
      lastAvailability = next;
      if (next === "offline" && isAuthorizedProfilePage() && (presenceState.armed || presenceState.handoffPending === true) && Number.isInteger(presenceState.generation)) {
        // Offline during an actual authorized Connect is not proof of logout.
        // The worker must independently prove the same call before preserving the arm.
        var age = Date.now() - Date.parse(answerFlow.clickAt);
        var handoff = priorAvailability === "online" && answerFlow.clickReturned === true &&
          answerFlow.modality === "OPI" && !answerFlow.routeConfirmed && !answerFlow.timedOutAt &&
          Number.isFinite(age) && age >= 0 && age < 7000 && clickedAttempts.has(answerFlow.attemptId);
        chrome.runtime.sendMessage({ type: "SIGNAL_PRESENCE_END", generation:presenceState.generation, armIdentity:presenceState.armIdentity, availability:next, priorAvailability:priorAvailability,
          ...(handoff ? {transitionRequestId:answerFlow.authorizationRequestId, attemptId:answerFlow.attemptId} : {}) }).catch(function () {});
      }
      emit("AVAILABILITY_STATE", { state: next });
    }
    return next;
  }
  function mediaSnapshot(reason) {
    if (!currentCallId()) return;
    var media = Array.from(document.querySelectorAll("audio,video")).map(function (element, index) {
      var stream = element.srcObject;
      var tracks = stream && typeof stream.getTracks === "function" ? stream.getTracks().map(function (track) {
        var settings = typeof track.getSettings === "function" ? track.getSettings() : {};
        return {
          kind: track.kind, enabled: track.enabled, muted: track.muted,
          readyState: track.readyState,
          sampleRate: settings.sampleRate || null,
          channelCount: settings.channelCount || null,
          echoCancellation: settings.echoCancellation == null ? null : settings.echoCancellation,
          noiseSuppression: settings.noiseSuppression == null ? null : settings.noiseSuppression,
          autoGainControl: settings.autoGainControl == null ? null : settings.autoGainControl
        };
      }) : [];
      return {
        index: index, tag: element.tagName.toLowerCase(), readyState: element.readyState,
        paused: element.paused, ended: element.ended, muted: element.muted,
        volume: element.volume, currentTime: Math.round(element.currentTime || 0),
        hasSrcObject: !!stream, tracks: tracks
      };
    });
    var signature = JSON.stringify(media);
    var now = Date.now();
    if (signature === lastMediaSignature && now - lastMediaAt < 15000) return;
    lastMediaSignature = signature;
    lastMediaAt = now;
    emit("MEDIA_HEALTH", { reason: reason, callId: currentCallId(), media: media, mediaElementsFound: media.length, interpretation: media.length ? "media-elements-present" : "no-media-elements-observed-in-dom" }, "info");
  }
  function emitIntegrity(reason) {
    emit("PLATFORM_INTEGRITY_CHECK", {
      reason: reason,
      callId: currentCallId(),
      policy: "read-only-except-validated-connect",
      counters: Object.assign({}, integrity),
      guarantees: {
        tabCaptureUsed: false,
        microphoneOpenedByExtension: false,
        originalTracksStopped: false,
        originalTracksReplaced: false,
        originalTrackConstraintsChanged: false,
        platformMediaElementsModified: false,
        privatePlatformApiCalled: false
      }
    }, integrity.forbiddenPlatformActions ? "error" : "info");
  }
  function updateDiagnosticTimers() {
    if (currentCallId() && !mediaTimer) {
      mediaSnapshot("call-start");
      mediaTimer = setInterval(function () { mediaSnapshot("heartbeat"); }, 5000);
    } else if (!currentCallId() && mediaTimer) {
      clearInterval(mediaTimer);
      mediaTimer = null;
    }
    if (currentCallId() && !integrityTimer) {
      integrityTimer = setInterval(function () { emitIntegrity("heartbeat"); }, 15000);
    } else if (!currentCallId() && integrityTimer) {
      clearInterval(integrityTimer);
      integrityTimer = null;
    }
  }
  function visibleElement(element) {
    if (!element) return false;
    var style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
  }
  function mirrorKey() {
    var path = location.pathname;
    if (/^\/profile\/[^/]+\/logs\/scheduled\/?$/.test(path)) return "pre-scheduled";
    if (/^\/profile\/[^/]+\/logs\/?$/.test(path)) return "statistics";
    if (/^\/profile\/[^/]+\/appointments\/?$/.test(path)) return "appointments";
    if (/^\/profile\/[^/]+\/finance\/?$/.test(path)) return "finance";
    if (/^\/profile\/[^/]+\/?$/.test(path)) return "profile";
    return "";
  }
  function parseOfficialUsd(value) {
    var match = String(value || "").match(/(?:US\$|\$)\s*([0-9]+(?:[.,][0-9]+)?)/);
    return match ? Number(String(match[1]).replace(",", ".")) : null;
  }
  function extractSummary() {
    var definitions = [
      ["earned", /^(Totally earned|Total earned)$/i],
      ["callLength", /^Total call length$/i],
      ["callCount", /^Total number of calls$/i]
    ];
    var result = {};
    var elements = Array.from(document.querySelectorAll("main *,body *")).filter(function (element) {
      return element.children.length <= 2 && visibleElement(element);
    });
    definitions.forEach(function (definition) {
      for (var i = 0; i < elements.length; i += 1) {
        if (!definition[1].test(normalized(elements[i].textContent))) continue;
        var parent = elements[i].parentElement;
        var values = parent ? String(parent.innerText || "").split(/\n+/).map(normalized).filter(Boolean) : [];
        var value = values.filter(function (item) { return !definition[1].test(item); })[0] || "";
        if (value) { result[definition[0]] = mirrorText(value, 120); if (definition[0] === "earned") result.earnedUsd = parseOfficialUsd(value); }
        break;
      }
    });
    return result;
  }
  function extractTables() {
    return Array.from(document.querySelectorAll("table,[role='table']")).filter(visibleElement).slice(0, 8)
      .map(function (table) {
        var rows = Array.from(table.querySelectorAll("tr,[role='row']")).filter(visibleElement).slice(0, 100)
          .map(function (row) {
            return Array.from(row.querySelectorAll("th,td,[role='columnheader'],[role='cell']"))
              .filter(visibleElement).map(function (cell) {
                return mirrorText(cell.innerText || cell.textContent, 300);
              });
          }).filter(function (row) { return row.length; });
        return { rows: rows };
      }).filter(function (table) { return table.rows.length; });
  }
  function emitPlatformSurfaceSnapshot(reason, associatedCallId) {
    if (!isTarget() || !config.observationEnabled) return;
    var platformSurface = extractPortalStructure();
    var signature = JSON.stringify(platformSurface);
    if (signature === lastPlatformSurfaceHash) return;
    lastPortalStructureSignature = signature;
    lastPlatformSurfaceHash = signature;
    emit("PLATFORM_SURFACE_SNAPSHOT", {
      schema: "signal-interpreter-platform-surface-event/v1",
      callId: associatedCallId || currentCallId() || null,
      snapshotReason: reason || "heartbeat",
      snapshotHash: stableSurfaceToken(signature),
      platformSurface: platformSurface
    }, "info");
    try { chrome.runtime.sendMessage({ type: "SIGNAL_PLATFORM_SCREENSHOT_REQUEST", reason: "platform-surface-change" }).catch(function () {}); } catch (_) {}
  }
  function portalStructureSnapshot(reason, force, associatedCallId) {
    if (!isTarget() || !config.observationEnabled) return;
    if (platformSurfaceTimer) {
      clearTimeout(platformSurfaceTimer);
      platformSurfaceTimer = null;
    }
    if (force) {
      emitPlatformSurfaceSnapshot(reason, associatedCallId);
      return;
    }
    platformSurfaceTimer = setTimeout(function () {
      platformSurfaceTimer = null;
      emitPlatformSurfaceSnapshot(reason, associatedCallId);
    }, 500);
  }
  function platformRouteFromPath(pathname) {
    return String(pathname || "")
      .replace(/^\/call\/[^/?#]+/, "/call/<ID>")
      .replace(/^\/profile\/[^/?#]+/, "/profile/<ID>");
  }
  function platformUrlDescriptor(raw) {
    try {
      var url = new URL(String(raw || ""), location.href);
      var keys = Array.from(url.searchParams.keys()).sort().slice(0, 40);
      return {
        origin: url.origin,
        path: platformRouteFromPath(url.pathname),
        route: platformRouteFromPath(url.pathname),
        searchKeys: keys,
        hashPresent: !!url.hash
      };
    } catch (_) { return {origin: "", path: "", route: "", searchKeys: [], hashPresent: false}; }
  }
  function observePlatformUrl(reason) {
    if (!isTarget() || !config.observationEnabled) return false;
    var href = location.href;
    if (href === lastObservedHref) return false;
    var previous = lastObservedHref;
    lastObservedHref = href;
    emit("PLATFORM_URL_CHANGED", {
      reason: reason || "poll",
      previous: platformUrlDescriptor(previous),
      current: platformUrlDescriptor(href),
      navigationType: (performance.getEntriesByType("navigation")[0] || {}).type || "unknown"
    }, "info");
    portalStructureSnapshot("url-change:" + (reason || "poll"), true);
    try { chrome.runtime.sendMessage({ type: "SIGNAL_PLATFORM_SCREENSHOT_REQUEST", reason: "platform-url-change" }).catch(function () {}); } catch (_) {}
    return true;
  }

  function capturePlatformMirror(reason, force) {
    var key = mirrorKey();
    if (!key || !config.observationEnabled || location.hostname !== config.targetHost) return;
    var root = document.querySelector("main") || document.body;
    var seen = new Set();
    var lines = String(root && root.innerText || "").split(/\n+/).map(normalized).filter(function (line) {
      if (!line || seen.has(line)) return false;
      seen.add(line);
      return true;
    }).slice(0, 600).map(function (line) { return mirrorText(line, 500); });
    var snapshot = {
      schema: "signal-interpreter-visible-page/v1", key: key,
      route: routeTemplate(), title: safe(document.title), capturedAt: iso(),
      reason: reason, summary: extractSummary(), tables: extractTables(), lines: lines, portal: extractPortalStructure()
    };
    var signature = JSON.stringify({
      key: key, summary: snapshot.summary, tables: snapshot.tables, lines: lines
    });
    if (signature === lastMirrorSignature && !force) return;
    lastMirrorSignature = signature;
    try {
      var snapshotPromise = chrome.runtime.sendMessage({ type: "EFFECTIF_PLATFORM_SNAPSHOT", snapshot: snapshot });
      if (snapshotPromise && typeof snapshotPromise.catch === "function") snapshotPromise.catch(function () {});
    } catch (_) {}
  }
  function schedulePlatformMirror(reason) {
    if (mirrorTimer) clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(function () {
      mirrorTimer = null;
      capturePlatformMirror(reason);
    }, 500);
  }
  function mapScreen(reason) {
    if (!config.observationEnabled) return;
    var payload = {
      reason: reason, route: routeTemplate(), title: safe(document.title),
      controls: {
        buttons: document.querySelectorAll("button").length,
        dialogs: document.querySelectorAll('[role="dialog"]').length,
        audio: document.querySelectorAll("audio").length,
        video: document.querySelectorAll("video").length,
        iframes: document.querySelectorAll("iframe").length
      }
    };
    var signature = JSON.stringify(payload);
    if (signature === lastScreenSignature) return;
    lastScreenSignature = signature;
    emit("SCREEN_MAP", payload);
  }
  function elementDescriptor(element) {
    if (!element || element === overlayHost || (overlayHost && overlayHost.contains && overlayHost.contains(element))) return null;
    var text = safe(element.getAttribute && (element.getAttribute("aria-label") || element.getAttribute("title")) || element.textContent || "").slice(0, 120);
    return {
      tag: String(element.tagName || "").toLowerCase(),
      role: safe(element.getAttribute && element.getAttribute("role") || "").slice(0, 60),
      type: safe(element.getAttribute && element.getAttribute("type") || "").slice(0, 40),
      label: text, disabled: !!element.disabled
    };
  }
  function resourceTelemetry() {
    var entries = performance.getEntriesByType("resource");
    var fresh = entries.slice(resourceCursor); resourceCursor = entries.length;
    var byType = {}; var totalDuration = 0; var transferBytes = 0; var slowest = [];
    fresh.forEach(function (entry) {
      var type = entry.initiatorType || "other"; byType[type] = Number(byType[type] || 0) + 1;
      totalDuration += Number(entry.duration || 0); transferBytes += Number(entry.transferSize || 0);
      var name;
      try { var u = new URL(entry.name); name = u.origin + u.pathname.replace(/\/call\/[^/]+/, "/call/<ID>").replace(/\/profile\/[^/]+/, "/profile/<ID>"); }
      catch (_) { name = "[INVALID_URL]"; }
      slowest.push({ name: name.slice(0, 400), type: type, durationMs: Math.round(Number(entry.duration || 0)), transferBytes: Number(entry.transferSize || 0) });
    });
    slowest.sort(function (a, b) { return b.durationMs - a.durationMs; });
    return { newResources: fresh.length, byType: byType, totalDurationMs: Math.round(totalDuration), transferBytes: transferBytes, slowest: slowest.slice(0, 12) };
  }
  // Passive, bounded point sample on the existing performance heartbeat.
  // No layout measurement, events, polling, writes, capture or media access.
  function observationSurfacePoint() {
    var sample = { schema:"si-surface-point/v1", scope:"UNKNOWN", surfaces:[] };
    var start = null;
    try {
      if (window.top !== window) { sample.scope="OUTSIDE_TOP_FRAME"; return sample; }
      if (!document.documentElement) { sample.scope="DOCUMENT_NOT_READY"; return sample; }
      start = performance.now();
      sample.scope="TOP_DOCUMENT_POINT";
      if (["visible","hidden","prerender"].indexOf(document.visibilityState)>=0) sample.documentVisibility=document.visibilityState;
      if (["loading","interactive","complete"].indexOf(document.readyState)>=0) sample.documentReadyState=document.readyState;
      [["EARNINGS","signal-interpreter-earnings-overlay"],["MIC_REMINDER","signal-interpreter-call-mic-reminder"],["QUICK_WIDGET","signal-interpreter-quick-autoanswer-widget"]].forEach(function (entry) {
        var row={surface:entry[0],presence:"UNKNOWN"};
        try {
          var host=document.getElementById(entry[1]);
          if (!host) row.presence="ABSENT_AT_SAMPLE";
          else {
            row.presence=host.isConnected===true?"CONNECTED_AT_SAMPLE":host.isConnected===false?"DISCONNECTED_AT_SAMPLE":"UNKNOWN";
            if(typeof host.hidden==="boolean")row.hiddenAttribute=host.hidden;
            var display=host.style&&host.style.display,visibility=host.style&&host.style.visibility;
            if(["","none","block","flex","inline","inline-block","grid","inline-flex","contents"].indexOf(display)>=0)row.inlineDisplay=display===""?"UNSPECIFIED":display;
            if(["","hidden","visible","collapse"].indexOf(visibility)>=0)row.inlineVisibility=visibility===""?"UNSPECIFIED":visibility;
          }
        } catch (_) { row={surface:entry[0],presence:"UNKNOWN"}; }
        sample.surfaces.push(row);
      });
    } catch (_) { sample={schema:"si-surface-point/v1",scope:"UNKNOWN",surfaces:[]}; }
    if(start!==null){try{var elapsed=performance.now()-start;if(Number.isFinite(elapsed)&&elapsed>=0)sample.sampleElapsedMs=Math.round(elapsed*1000)/1000;}catch(_){}}
    return sample;
  }
  function performanceSnapshot(reason, associatedCallId) {
    if (!config.observationEnabled || !config.performanceTelemetryEnabled) return;
    var navigation = performance.getEntriesByType("navigation")[0];
    var connection = navigator.connection || {};
    var memory = performance.memory || {};
    var payload = {
      reason: reason, route: routeTemplate(), uptimeMs: Math.round(performance.now()),
      callId: associatedCallId || currentCallId() || null,
      document: { readyState: document.readyState, visibility: document.visibilityState, focused: document.hasFocus(), online: navigator.onLine, title: safe(document.title), nodes: document.getElementsByTagName("*").length },
      viewport: { width: innerWidth, height: innerHeight, devicePixelRatio: devicePixelRatio },
      navigation: navigation ? { type: navigation.type, durationMs: Math.round(navigation.duration), domInteractiveMs: Math.round(navigation.domInteractive), domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd), loadMs: Math.round(navigation.loadEventEnd), transferBytes: navigation.transferSize || 0 } : null,
      connection: { effectiveType: connection.effectiveType || null, downlinkMbps: connection.downlink || null, rttMs: connection.rtt || null, saveData: !!connection.saveData },
      memory: memory.usedJSHeapSize ? { usedBytes: memory.usedJSHeapSize, totalBytes: memory.totalJSHeapSize, limitBytes: memory.jsHeapSizeLimit } : null,
      performance: Object.assign({}, performanceAggregate),
      mutations: Object.assign({}, mutationAggregate),
      resources: resourceTelemetry(),
      controls: { buttons: document.querySelectorAll("button").length, inputs: document.querySelectorAll("input").length, selects: document.querySelectorAll("select").length, dialogs: document.querySelectorAll('[role="dialog"]').length, media: document.querySelectorAll("audio,video").length, iframes: document.querySelectorAll("iframe").length }
    };
    mutationAggregate = { batches: 0, addedNodes: 0, removedNodes: 0, attributes: 0, textChanges: 0 };
    portalStructureSnapshot("heartbeat", false);
    payload.surfacePoint=observationSurfacePoint();
    emit("PERFORMANCE_HEARTBEAT", payload);
  }
  function startRichTelemetry() {
    if (!telemetryStarted) {
      telemetryStarted = true;
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          performanceAggregate.longTasks += 1; performanceAggregate.longTaskTotalMs += Math.round(entry.duration);
          performanceAggregate.longestTaskMs = Math.max(performanceAggregate.longestTaskMs, Math.round(entry.duration));
        });
      }).observe({ type: "longtask", buffered: true });
    } catch (_) {}
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          if (entry.hadRecentInput) return; performanceAggregate.layoutShifts += 1; performanceAggregate.layoutShiftScore += Number(entry.value || 0);
        });
      }).observe({ type: "layout-shift", buffered: true });
    } catch (_) {}
    window.addEventListener("error", function (event) {
      var message = safe(event.message);
      if (/Extension context invalidated/i.test(message)) {
        try { event.preventDefault(); } catch (_) {}
        return;
      }
      emit("PAGE_RUNTIME_ERROR", { message: message, filename: safe(event.filename).replace(/\?.*$/, ""), line: event.lineno || null, column: event.colno || null }, "error");
    }, true);
    window.addEventListener("unhandledrejection", function (event) {
      var reason = safe(event.reason && (event.reason.stack || event.reason.message) || event.reason).slice(0, 1000);
      if (/Extension context invalidated/i.test(reason)) {
        try { event.preventDefault(); } catch (_) {}
        return;
      }
      emit("PAGE_UNHANDLED_REJECTION", { reason: reason }, "error");
    });
    ["focus", "blur", "online", "offline", "pageshow", "pagehide", "freeze", "resume"].forEach(function (name) {
      window.addEventListener(name, function (event) { emit("PAGE_LIFECYCLE", { event: name, persisted: !!event.persisted }); });
    });
    document.addEventListener("visibilitychange", function () { emit("PAGE_VISIBILITY_CHANGED", { visibility: document.visibilityState }); });
    document.addEventListener("submit", function (event) {
      if (!config.interactionTelemetryEnabled) return;
      emit("FORM_SUBMITTED", { form: elementDescriptor(event.target), controls: event.target && event.target.elements ? event.target.elements.length : null });
    }, true);
    document.addEventListener("click", function (event) {
      if (!config.interactionTelemetryEnabled) return;
      var target = event.target && event.target.closest ? event.target.closest("button,a,[role='button'],input,select") : null;
      var descriptor = elementDescriptor(target); if (!descriptor) return;
      var label = normalized(descriptor.label || "");
      if (/^(?:end call|hang up|end)$/i.test(label)) {
        emit("CALL_END_CONTROL_INTERACTION", {
          kind: "click",
          target: descriptor,
          callId: currentCallId(),
          route: routeTemplate(),
          source: "user-interaction-observer"
        }, "info");
      }
      emit("USER_INTERACTION", { kind: "click", target: descriptor });
    }, true);
      performanceSnapshot("telemetry-start");
    }
    if (!telemetryTimer) telemetryTimer = setInterval(function () { performanceSnapshot("heartbeat"); }, Math.max(10, Number(config.telemetryHeartbeatSeconds || 30)) * 1000);
  }
  function localDay(value) {
    var date = value ? new Date(value) : new Date();
    if (!Number.isFinite(date.getTime())) date = new Date();
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  }
  function money(value, currency, digits) {
    return new Intl.NumberFormat("es-MX", {
      style: "currency", currency: currency, minimumFractionDigits: digits, maximumFractionDigits: digits
    }).format(Number(value) || 0);
  }
  function overlayCallInPeriod(call, period) {
    var date = new Date(call.startedAt || call.endedAt);
    var now = new Date();
    if (!Number.isFinite(date.getTime())) return false;
    if (period === "today") return localDay(date) === localDay(now);
    if (period === "currentMonth") return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
    if (period === "year") return date.getFullYear() === now.getFullYear();
    var previous = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return date.getFullYear() === previous.getFullYear() && date.getMonth() === previous.getMonth();
  }
  function liveSecondsForPeriod(period) {
    if (period === "previousMonth") return 0;
    var startValue = state.callStartedAt ||
      (currentCallId() && Number.isFinite(callDisplayStartedAt) ? new Date(callDisplayStartedAt).toISOString() : null);
    var startedMs = Date.parse(startValue);
    if (!Number.isFinite(startedMs)) return 0;
    var now = new Date();
    var periodStartMs = period === "today"
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      : period === "currentMonth"
        ? new Date(now.getFullYear(), now.getMonth(), 1).getTime()
        : new Date(now.getFullYear(), 0, 1).getTime();
    return Math.max(0, (Date.now() - Math.max(startedMs, periodStartMs)) / 1000);
  }
  function activeCallStartedInPeriod(period) {
    var startValue = state.callStartedAt ||
      (currentCallId() && Number.isFinite(callDisplayStartedAt) ? new Date(callDisplayStartedAt).toISOString() : null);
    return !!(startValue && overlayCallInPeriod({ startedAt: startValue }, period));
  }
  function earningsNow(period) {
    period = /^(today|currentMonth|previousMonth|year)$/.test(String(period || "")) ? period : "today";
    var calls = Array.isArray(state.completedCalls) ? state.completedCalls.filter(function (call) {
      return overlayCallInPeriod(call, period);
    }) : [];
    var completedUsd = calls.reduce(function (sum, call) { return sum + Number(call.estimatedRevenue || 0); }, 0);
    var activePeriod = period !== "previousMonth";
    var liveSeconds = activePeriod ? liveSecondsForPeriod(period) : 0;
    var modality = state.callModality || "OPI";
    var capturedRate = state.callId && activeCallEarnings && activeCallEarnings.callId === state.callId
      ? Number(activeCallEarnings.ratePerMinute) : NaN;
    var rate = Number.isFinite(capturedRate) && capturedRate >= 0
      ? capturedRate
      : (modality === "VRI" ? Number(config.vriRatePerMinute || 0.25) : Number(config.opiRatePerMinute || 0.20));
    var liveUsd = liveSeconds / 60 * rate;
    if (period === "year") {
      var yearChart = platformMirror.earningsCharts && platformMirror.earningsCharts.year;
      var yearItems = Array.isArray(yearChart && yearChart.items) ? yearChart.items : [];
      var now = new Date(), currentMonthKey = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
      var yearUsd = yearItems.reduce(function (sum, item) {
        var value = Number(item.earnedUsd) || 0;
        if (item.key === currentMonthKey && state.callId && activeCallStartedInPeriod("currentMonth") &&
            activeCallEarnings && activeCallEarnings.callId === state.callId &&
            activeCallEarnings.baselines && activeCallEarnings.baselines.currentMonth) {
          value = Number(activeCallEarnings.baselines.currentMonth.earnedUsd) || 0;
          value += liveUsd;
        }
        return sum + value;
      }, 0);
      var yearCalls = yearItems.reduce(function (sum, item) { return sum + Number(item.callCount || 0); }, 0);
      return {
        period: period, calls: yearCalls || calls.length, modality: modality, liveSeconds: liveSeconds, liveUsd: liveUsd,
        totalUsd: yearChart && yearChart.complete ? yearUsd : completedUsd + liveUsd,
        officialUsd: yearChart && yearChart.complete ? yearUsd : null,
        fx: Number(config.usdMxnRate || 0), fxDate: config.exchangeRateDate || null, hasOfficial: !!(yearChart && yearChart.complete)
      };
    }
    var entry = period === "today"
      ? (platformMirror.earnings && platformMirror.earnings.today) || platformMirror.statistics
      : platformMirror.earnings && platformMirror.earnings[period];
    var official = entry && entry.summary || {};
    var officialUsd = Number(official.earnedUsd);
    if (!(officialUsd >= 0)) officialUsd = parseOfficialUsd(official.earned);
    var callBaseline = entry && entry.callBaseline;
    var baselineApplies = activePeriod && state.callId && activeCallStartedInPeriod(period);
    if (baselineApplies && activeCallEarnings && activeCallEarnings.callId === state.callId &&
        activeCallEarnings.baselines && activeCallEarnings.baselines[period]) {
      callBaseline = activeCallEarnings.baselines[period];
    }
    var callBaselineMatches = !!(baselineApplies && callBaseline && callBaseline.callId === state.callId);
    var callBaselineUsd = callBaselineMatches ? Number(callBaseline.earnedUsd) : NaN;
    var hasCallBaselineValue = Number.isFinite(callBaselineUsd) && callBaselineUsd >= 0;
    if (hasCallBaselineValue) officialUsd = callBaselineUsd;
    var hasOfficial = Number.isFinite(officialUsd) && officialUsd >= 0 &&
      (callBaselineMatches ? callBaseline.earned != null : official.earned != null);
    var baseUsd = hasCallBaselineValue ? callBaselineUsd : (hasOfficial ? officialUsd : completedUsd);
    var totalUsd = baseUsd + (activePeriod ? liveUsd : 0);
    var officialCalls = Number(official.callCount);
    return {
      period: period, calls: Number.isFinite(officialCalls) && officialCalls >= 0 ? officialCalls : calls.length,
      modality: modality, liveSeconds: liveSeconds, liveUsd: liveUsd,
      totalUsd: totalUsd, officialUsd: hasOfficial ? officialUsd : null, fx: Number(config.usdMxnRate || 0),
      fxDate: config.exchangeRateDate || null, hasOfficial: hasOfficial
    };
  }
  function requestOverlayEarnings(period) {
    period = /^(today|currentMonth|previousMonth)$/.test(String(period || "")) ? period : "today";
    if (overlaySyncPending[period]) return;
    overlaySyncPending[period] = true;
    try {
      chrome.runtime.sendMessage({ type: "EFFECTIF_EARNINGS_RANGE", period: period }, function (response) {
        overlaySyncPending[period] = false;
        if (!response || !response.ok) {
          emit("EARNINGS_OVERLAY_SYNC_ERROR", { period: period, error: String(response && response.error || "sin respuesta") }, "warn");
        }
        renderOverlay();
      });
    } catch (error) {
      overlaySyncPending[period] = false;
      emit("EARNINGS_OVERLAY_SYNC_ERROR", { period: period, error: String(error) }, "warn");
    }
  }
  function requestOverlayChart(period) {
    period = period === "year" ? "year" : "currentMonth";
    var key = "chart:" + period;
    if (overlaySyncPending[key]) return;
    overlaySyncPending[key] = true;
    try {
      chrome.runtime.sendMessage({ type: "EFFECTIF_EARNINGS_CHART", period: period }, function (response) {
        overlaySyncPending[key] = false;
        if (!response || !response.ok) {
          emit("EARNINGS_OVERLAY_CHART_SYNC_ERROR", { period: period, error: String(response && response.error || "sin respuesta") }, "warn");
        }
        renderOverlay();
      });
    } catch (error) {
      overlaySyncPending[key] = false;
      emit("EARNINGS_OVERLAY_CHART_SYNC_ERROR", { period: period, error: String(error) }, "warn");
    }
  }
  function callStatsForPeriod(period) {
    function inPeriod(value) {
      return overlayCallInPeriod({ startedAt: value }, period);
    }
    var completed = Array.isArray(state.completedCalls) ? state.completedCalls.filter(function (call) { return inPeriod(call.startedAt || call.endedAt); }).length : 0;
    var unfinished = Array.isArray(state.unfinishedCalls) ? state.unfinishedCalls.filter(function (call) { return inPeriod(call.startedAt || call.endedAt); }).length : 0;
    var missed = Array.isArray(state.missedCallRecords) ? state.missedCallRecords.filter(function (call) { return call.official===true&&typeof call.platformDay==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(call.platformDay)&&inPeriod(call.platformDay+"T12:00:00"); }).length : 0;
    var active = state.callId && state.callStartedAt && inPeriod(state.callStartedAt) ? 1 : 0;
    return { completed: completed, unfinished: unfinished, missed: missed, active: active, total: completed + unfinished + missed + active };
  }
  function escapeXml(value) {
    return String(value == null ? "" : value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
  }
  function renderCurrentMonthChart(container) {
    var chart = platformMirror.earningsCharts && platformMirror.earningsCharts.currentMonth;
    var items = Array.isArray(chart && chart.items) ? chart.items.slice() : [];
    if (!chart || !chart.complete || !items.length) {
      container.innerHTML = '<div class="chart-empty">Histórico diario oficial: cargando…</div>';
      return;
    }
    var today = localDay();
    var todayInfo = earningsNow("today");
    var liveMinutes = todayInfo.liveSeconds / 60;
    var baselineToday = activeCallStartedInPeriod("today") && activeCallEarnings &&
      activeCallEarnings.callId === state.callId && activeCallEarnings.baselines && activeCallEarnings.baselines.today;
    items = items.map(function (item) {
      if (item.key !== today) return item;
      var todayItem = Object.assign({}, item, { earnedUsd: todayInfo.totalUsd });
      if (state.callId && state.callStartedAt) todayItem.minutes = (baselineToday ? Number(baselineToday.minutes || 0) : Number(item.minutes || 0)) + liveMinutes;
      return todayItem;
    });
    var chartCurrency = overlayCurrency === "MXN" && config.usdMxnRate > 0 && config.exchangeRateDate === localDay() ? "MXN" : "USD";
    var chartFx = chartCurrency === "MXN" ? Number(config.usdMxnRate) : 1;
    var max = Math.max(0.0001, items.reduce(function (m, item) { return Math.max(m, (Number(item.earnedUsd) || 0) * chartFx); }, 0));
    var width = 250, height = 92, left = 8, top = 7, bottom = 18, plotH = height - top - bottom;
    var gap = 2, barWidth = Math.max(3, (width - left * 2 - gap * (items.length - 1)) / items.length);
    var bars = items.map(function (item, index) {
      var rawValue = Math.max(0, Number(item.earnedUsd) || 0), value = rawValue * chartFx, barH = value / max * plotH;
      var x = left + index * (barWidth + gap), y = top + plotH - barH;
      var title = item.key + " · " + money(value, chartCurrency, 4) + " · " + Number(item.minutes || 0).toFixed(1) + " min";
      return '<rect class="day-bar" x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + Math.max(1, barWidth).toFixed(2) + '" height="' + Math.max(0.5, barH).toFixed(2) + '" rx="1"><title>' + escapeXml(title) + '</title></rect>';
    }).join("");
    var points = items.map(function (item, index) {
      var value = Math.max(0, Number(item.earnedUsd) || 0) * chartFx, x = left + index * (barWidth + gap) + barWidth / 2, y = top + plotH - value / max * plotH;
      return x.toFixed(2) + "," + y.toFixed(2);
    }).join(" ");
    var labels = items.map(function (item, index) {
      var day = Number(item.label), show = day === 1 || day % 5 === 0 || index === items.length - 1;
      if (!show) return "";
      var x = left + index * (barWidth + gap) + barWidth / 2;
      return '<text x="' + x.toFixed(2) + '" y="88" text-anchor="middle">' + escapeXml(item.label) + '</text>';
    }).join("");
    container.innerHTML = '<div class="chart-title">Este mes · ingreso por día</div>' +
      '<svg class="chart-svg current-chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Ingreso por día del mes actual">' +      '<line class="axis" x1="8" y1="78" x2="242" y2="78"></line>' + bars + '<polyline class="trend" points="' + points + '"></polyline>' + labels + '</svg>' +
      '<div class="chart-note">Barras = ingreso diario · línea = tendencia · Hoy incluye la llamada viva</div>';
  }
  function renderYearChart(container) {
    var chart = platformMirror.earningsCharts && platformMirror.earningsCharts.year;
    var items = Array.isArray(chart && chart.items) ? chart.items.slice() : [];
    if (!chart || !chart.complete || items.length !== 12) {
      container.innerHTML = '<div class="chart-empty">Histórico anual oficial: cargando…</div>';
      return;
    }
    var now = new Date(), currentMonthKey = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
    var baselineMonth = activeCallStartedInPeriod("currentMonth") && activeCallEarnings &&
      activeCallEarnings.callId === state.callId && activeCallEarnings.baselines && activeCallEarnings.baselines.currentMonth;
    items = items.map(function (item) {
      var next = Object.assign({}, item);
      if (item.key === currentMonthKey && state.callId && state.callStartedAt) {
        next.earnedUsd = Number(baselineMonth && baselineMonth.earnedUsd || 0) + earningsNow("currentMonth").liveUsd;
        next.minutes = Number(baselineMonth && baselineMonth.minutes || item.minutes || 0) + earningsNow("currentMonth").liveSeconds / 60;
      }
      return next;
    });
    var currency = overlayCurrency === "MXN" && config.usdMxnRate > 0 && config.exchangeRateDate === localDay() ? "MXN" : "USD";
    var fx = currency === "MXN" ? Number(config.usdMxnRate) : 1;
    var maxMoney = Math.max(0.0001, items.reduce(function (m, item) { return Math.max(m, (Number(item.earnedUsd) || 0) * fx); }, 0));
    var maxMinutes = Math.max(0.0001, items.reduce(function (m, item) { return Math.max(m, Number(item.minutes) || 0); }, 0));
    var width = 250, height = 112, left = 16, right = 6, incomeTop = 8, rowH = 40, minuteTop = 62;
    var groupW = (width - left - right) / 12, barW = Math.max(4, groupW * 0.3);
    var incomeBars = items.map(function (item, index) {
      var moneyValue = (Number(item.earnedUsd) || 0) * fx, h = moneyValue / maxMoney * rowH, x = left + index * groupW + groupW * 0.17, y = incomeTop + rowH - h;
      return '<rect class="income-bar" x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + barW.toFixed(2) + '" height="' + Math.max(0.5, h).toFixed(2) + '" rx="1"><title>' + escapeXml(item.label + " · " + money(moneyValue, currency, 2)) + '</title></rect>';
    }).join("");
    var minuteBars = items.map(function (item, index) {
      var minutes = Number(item.minutes) || 0, h = minutes / maxMinutes * rowH, x = left + index * groupW + groupW * 0.53, y = minuteTop + rowH - h;
      return '<rect class="minute-bar" x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + barW.toFixed(2) + '" height="' + Math.max(0.5, h).toFixed(2) + '" rx="1"><title>' + escapeXml(item.label + " · " + minutes.toFixed(1) + " min") + '</title></rect>';
    }).join("");
    var labels = items.map(function (item, index) { var x = left + index * groupW + groupW / 2; return '<text x="' + x.toFixed(2) + '" y="109" text-anchor="middle">' + escapeXml(item.label) + '</text>'; }).join("");
    container.innerHTML = '<div class="chart-title">' + now.getFullYear() + ' · ingreso y minutos</div>' +
      '<div class="chart-legend"><span><i class="income-key"></i>' + escapeXml(currency) + '</span><span><i class="minute-key"></i>minutos</span></div>' +
      '<svg class="chart-svg year-chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Ingresos y minutos trabajados por mes">' +
      '<line class="axis" x1="16" y1="48" x2="244" y2="48"></line><line class="axis" x1="16" y1="102" x2="244" y2="102"></line>' + incomeBars + minuteBars + labels + '</svg>' +
      '<div class="chart-note">Barras dobles por mes · escalas independientes para dinero y minutos</div>';
  }
  function renderOverlayChart(container) {
    if (overlayPeriod === "currentMonth") renderCurrentMonthChart(container);
    else if (overlayPeriod === "year") renderYearChart(container);
    else container.innerHTML = overlayPeriod === "previousMonth" ? '<div class="chart-empty">Mes pasado: total oficial del rango cerrado · 1.º al último día del mes.</div>' : '';
  }
  function requestOverlayExchangeRate(reason) {
    var today = localDay();
    if (overlayFxRefreshRequestedDate === today || overlaySyncPending.fx) return;
    overlayFxRefreshRequestedDate = today;
    overlaySyncPending.fx = true;
    try {
      chrome.runtime.sendMessage({ type: "EFFECTIF_REFRESH_EXCHANGE_RATE", reason: reason || "overlay" }, function (response) {
        overlaySyncPending.fx = false;
        if (!response || !response.ok) {
          emit("EARNINGS_OVERLAY_FX_SYNC_ERROR", { error: String(response && response.error || "sin respuesta"), reason: reason || "overlay" }, "warn");
        }
        renderOverlay();
      });
    } catch (error) {
      overlaySyncPending.fx = false;
      emit("EARNINGS_OVERLAY_FX_SYNC_ERROR", { error: String(error), reason: reason || "overlay" }, "warn");
    }
  }
  function reconcileOverlayDateRollover() {
    var today = localDay();
    var month = today.slice(0, 7);
    if (overlayLastLocalDay === null) {
      overlayLastLocalDay = today;
      overlayLastLocalMonth = month;
      if (config.exchangeRateDate !== today) requestOverlayExchangeRate("overlay-start-stale-fx");
      return;
    }
    if (today === overlayLastLocalDay) {
      if (config.exchangeRateDate !== today) requestOverlayExchangeRate("overlay-stale-fx");
      return;
    }
    var monthChanged = overlayLastLocalMonth !== month;
    overlayLastLocalDay = today;
    overlayLastLocalMonth = month;
    overlayFxRefreshRequestedDate = null;
    requestOverlayExchangeRate("local-date-rollover");
    requestOverlayEarnings("today");
    if (overlayPeriod === "currentMonth") requestOverlayEarnings("currentMonth");
    else if (overlayPeriod === "previousMonth") requestOverlayEarnings("previousMonth");
    else if (overlayPeriod === "year") requestOverlayChart("year");
    if (monthChanged && overlayPeriod === "currentMonth") requestOverlayChart("currentMonth");
    emit("EARNINGS_OVERLAY_DATE_ROLLOVER", { localDay: today, monthChanged: monthChanged, callId: overlayLifecycleCallId });
  }

  // SI-CALL-OVERLAY-PLACEMENT BEGIN: presentation only; never touch native controls.
  var callPlacementFrame = null, callPlacementObserver = null, callPlacementTimer = null;
  var callPlacementKey = null, callPlacementMotionUntil = 0, callPlacementNativeNodes = null;
  var callPlacementGap = 8, callPlacementMaxNodes = 240;
  var callPlacementPanelSelector = 'dialog[open],[role="dialog"],[aria-modal="true"],[role="menu"],[role="listbox"],[data-testid*="dialpad" i],[data-testid*="dial-pad" i],[data-testid*="keypad" i],[data-testid*="dtmf" i],[aria-label*="dial pad" i],[aria-label*="dialpad" i],[aria-label*="keypad" i],[aria-label*="teclado num" i],[aria-label*="marcador" i],[class*="dialpad" i],[class*="dial-pad" i],[class*="keypad" i],[class*="dtmf" i]';
  var callPlacementSelector = 'button,a[href],area[href],input:not([type="hidden"]),select,textarea,summary,label[for],video[controls],audio[controls],iframe,object,embed,[role="button"],[role="link"],[role="tab"],[role="radio"],[role="checkbox"],[role="switch"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],[role="combobox"],[role="slider"],[contenteditable]:not([contenteditable="false"]),[tabindex]:not([tabindex="-1"]),[onclick],[aria-haspopup],[data-signal-incoming-notice],#signal-interpreter-quick-autoanswer-widget,' + callPlacementPanelSelector;
  function overlayValue(node, key, value) { if (node && node[key] !== value) node[key] = value; }
  function overlayAttribute(node, key, value) { if (node && node.getAttribute(key) !== value) node.setAttribute(key, value); }
  function overlayStyle(host, key, value) { if (host.style[key] !== value) host.style[key] = value; }
  function ownCallOverlayNode(node) {
    return !!(node && (node === overlayHost || node === microphoneReminderHost ||
      overlayHost && overlayHost.contains(node) || microphoneReminderHost && microphoneReminderHost.contains(node)));
  }
  function placementViewport() {
    var v = window.visualViewport;
    var x = v ? v.offsetLeft : 0, y = v ? v.offsetTop : 0;
    var w = v ? Math.min(v.width,window.innerWidth-x) : window.innerWidth;
    var h = v ? Math.min(v.height,window.innerHeight-y) : window.innerHeight;
    return {left:x,top:y,right:x+w,bottom:y+h};
  }
  function placementRect(left,top,width,height) { return {left:left,top:top,right:left+width,bottom:top+height}; }
  function placementOverlap(a,b,gap) {
    return a.left < b.right+gap && a.right > b.left-gap && a.top < b.bottom+gap && a.bottom > b.top-gap;
  }
  function placementFits(r,v,obstacles) {
    var g=callPlacementGap;
    return Number.isFinite(r.left+r.top+r.right+r.bottom) && r.right>r.left && r.bottom>r.top &&
      r.left>=v.left+g && r.top>=v.top+g && r.right<=v.right-g && r.bottom<=v.bottom-g &&
      !obstacles.some(function(o){return placementOverlap(r,o,g);});
  }
  function placementVisibleRect(el, v) {
    if (!el || !el.isConnected || el === document.body || el === document.documentElement) return null;
    var r=el.getBoundingClientRect();
    if (!(r.width>0 && r.height>0) || r.right<=v.left || r.bottom<=v.top || r.left>=v.right || r.top>=v.bottom) return null;
    var style=window.getComputedStyle(el);
    if(style.display==="none"||style.visibility==="hidden"||style.visibility==="collapse")return null;
    return {left:Math.max(r.left,v.left),top:Math.max(r.top,v.top),right:Math.min(r.right,v.right),bottom:Math.min(r.bottom,v.bottom)};
  }
  function collectCallPlacementObstacles(v) {
    // Closed/foreign frames are opaque obstacles, not inspected. No values, numbers dialed, or DOM content are retained.
    if (!callPlacementNativeNodes) callPlacementNativeNodes=Array.from(document.querySelectorAll(callPlacementSelector)).filter(function(el){return !ownCallOverlayNode(el);});
    if (callPlacementNativeNodes.length>callPlacementMaxNodes) return null;
    var rects=[], keys=[], nodes=callPlacementNativeNodes;
    for(var i=0;i<nodes.length;i++){
      var el=nodes[i],r=placementVisibleRect(el,v);
      if(!r)continue;
      rects.push(r);
      // Numeric keys are detected only as a boolean. Protect the entire keypad bounding rectangle, including gaps.
      if(el.matches('button,[role="button"],[tabindex],[onclick]')){
        var label=(el.getAttribute("aria-label")||el.getAttribute("title")||el.textContent||"").trim();
        if(/^(?:[0-9*#]|[0-9]\s+[A-Z]{3,4})$/i.test(label))keys.push(r);
      }
    }
    if(keys.length>=6)rects.push({left:Math.min.apply(null,keys.map(function(r){return r.left;})),top:Math.min.apply(null,keys.map(function(r){return r.top;})),right:Math.max.apply(null,keys.map(function(r){return r.right;})),bottom:Math.max.apply(null,keys.map(function(r){return r.bottom;}))});
    return rects;
  }
  function chooseCallPlacement(width,height,v,obstacles,preferred,previous) {
    var g=callPlacementGap,x0=v.left+g,x1=v.right-g-width,y0=v.top+g,y1=v.bottom-g-height;
    if(!Number.isFinite(width+height+x0+x1+y0+y1)||!(width>0&&height>0)||x1<x0||y1<y0)return null;
    function at(x,y){return placementRect(x,y,width,height);}
    if(previous&&placementFits(at(previous.left,previous.top),v,obstacles))return at(previous.left,previous.top);
    var midX=(x0+x1)/2,midY=(y0+y1)/2,preferredX=preferred==="center"?midX:x0;
    // Common positions first, without constructing the obstacle-edge search.
    var common=[[preferredX,y0],[x1,y0],[x0,y0],[x0,y1],[x1,y1],[midX,y0],[midX,y1],[x0,midY],[x1,midY],[midX,midY]];
    for(var i=0;i<common.length;i++){var p=at(common[i][0],common[i][1]);if(placementFits(p,v,obstacles))return p;}
    // Each obstacle excludes an open rectangle of possible overlay origins.
    // A feasible origin can be moved to an edge in each dimension, so examining
    // all obstacle boundaries is complete; sweep them in O(n^2) time / O(n) space.
    var xs=[x0,x1,preferredX],ys=[y0,y1,midY],blocked=[];
    for(var j=0;j<obstacles.length;j++){
      var o=obstacles[j],l=o.left-g-width,r=o.right+g,t=o.top-g-height,b=o.bottom+g;
      if(!Number.isFinite(l+r+t+b))return null;
      if(r<=x0||l>=x1||b<=y0||t>=y1)continue;
      blocked.push([l,r,t,b]);
      if(l>=x0&&l<=x1)xs.push(l);if(r>=x0&&r<=x1)xs.push(r);
      if(t>=y0&&t<=y1)ys.push(t);if(b>=y0&&b<=y1)ys.push(b);
    }
    xs=Array.from(new Set(xs)).sort(function(a,b){return a-b;});
    ys=Array.from(new Set(ys)).sort(function(a,b){return a-b;});
    function lower(a,x){var lo=0,hi=a.length;while(lo<hi){var m=(lo+hi)>>>1;if(a[m]<x)lo=m+1;else hi=m;}return lo;}
    function upper(a,x){var lo=0,hi=a.length;while(lo<hi){var m=(lo+hi)>>>1;if(a[m]<=x)lo=m+1;else hi=m;}return lo;}
    var events=Array.from({length:xs.length+1},function(){return [];});
    for(var k=0;k<blocked.length;k++){
      var q=blocked[k],a=upper(xs,q[0]),z=lower(xs,q[1]),u=upper(ys,q[2]),w=lower(ys,q[3]);
      if(a<z&&u<w){events[a].push([u,w,1]);events[z].push([u,w,-1]);}
    }
    var diff=new Int32Array(ys.length+1),best=null,score=Infinity;
    for(var x=0;x<xs.length;x++){
      var ev=events[x];
      for(var k2=0;k2<ev.length;k2++){var t2=ev[k2];diff[t2[0]]+=t2[2];diff[t2[1]]-=t2[2];}
      var covered=0;
      for(var y=0;y<ys.length;y++){
        covered+=diff[y];
        if(covered!==0)continue;
        var cost=Math.abs(xs[x]-preferredX)+Math.abs(ys[y]-y0);
        if(cost>=score)continue;
        var candidate=at(xs[x],ys[y]);
        // Last check includes original coordinates and the actual guard margin.
        if(placementFits(candidate,v,obstacles)){score=cost;best=candidate;}
      }
    }
    return best;
  }
  function setCallOverlayPlacement(host,rect,mode){
    if(!host)return;
    if(rect){
      overlayStyle(host,"left",rect.left+"px");overlayStyle(host,"top",rect.top+"px");
      overlayStyle(host,"right","auto");overlayStyle(host,"bottom","auto");overlayStyle(host,"transform","none");
    }
    var hidden=!rect;
    overlayAttribute(host,"data-si-placement",mode);
    overlayStyle(host,"visibility",hidden?"hidden":"visible");
    overlayStyle(host,"pointerEvents",hidden?"none":"auto");
    overlayValue(host,"inert",hidden);
    if(hidden)overlayAttribute(host,"aria-hidden","true");
    else if(host.hasAttribute("aria-hidden"))host.removeAttribute("aria-hidden");
  }
  function placeCallSurface(host,root,v,obstacles,preferred,canCompact){
    if(!host||!host.isConnected||!root)return null;
    var card=root.querySelector(".card"), previous=host.getBoundingClientRect();
    if(card&&canCompact)card.classList.remove("si-space-saving");
    var measured=host.getBoundingClientRect();
    var rect=chooseCallPlacement(measured.width,measured.height,v,obstacles,preferred,previous);
    var mode="normal";
    if(!rect&&card&&canCompact&&config.overlayMinimized!==true){
      card.classList.add("si-space-saving");measured=host.getBoundingClientRect();
      rect=chooseCallPlacement(measured.width,measured.height,v,obstacles,preferred,previous);
      mode="compact";
    }
    if(!rect)mode="suppressed";
    setCallOverlayPlacement(host,rect,mode);
    return rect;
  }
  function callOverlayGeometryKey(v,rects){
    function size(host){if(!host||!host.isConnected)return "-";var r=host.getBoundingClientRect();return [r.left,r.top,r.width,r.height,host.style.visibility,host.style.pointerEvents,host.inert,host.getAttribute("data-si-placement")].join(",");}
    return [v.left,v.top,v.right,v.bottom,config.overlayCompact,config.overlayMinimized,overlayPeriod,screenshotOverlayInProgress,size(overlayHost),size(microphoneReminderHost),rects===null?"unknown":rects.map(function(r){return [r.left,r.top,r.right,r.bottom].map(function(x){return Math.round(x*2)/2;}).join(",");}).join(";")].join("|");
  }
  function layoutCallOverlays(){
    if(!runtimeMarker.active||!currentCallId()||isRatingRoute()||document.fullscreenElement||document.visibilityState==="hidden"){
      setCallOverlayPlacement(overlayHost,null,"suppressed");setCallOverlayPlacement(microphoneReminderHost,null,"suppressed");callPlacementKey=null;return;
    }
    var v=placementViewport(),obstacles=collectCallPlacementObstacles(v);
    var key=callOverlayGeometryKey(v,obstacles);
    if(key===callPlacementKey)return;
    if(obstacles===null){setCallOverlayPlacement(overlayHost,null,"suppressed");setCallOverlayPlacement(microphoneReminderHost,null,"suppressed");}
    else {
      // Safety reminder receives first choice of free space; native controls always have priority.
      var r=placeCallSurface(microphoneReminderHost,microphoneReminderRoot,v,obstacles,"center",false);
      var protectedRects=r?obstacles.concat([r]):obstacles;
      if(screenshotOverlayInProgress)setCallOverlayPlacement(overlayHost,null,"privacy");
      else placeCallSurface(overlayHost,overlayRoot,v,protectedRects,"left",true);
    }
    callPlacementKey=callOverlayGeometryKey(v,obstacles);
  }
  function requestCallOverlayPlacement(){
    if(callPlacementFrame!==null||(!overlayHost&&!microphoneReminderHost))return;
    callPlacementFrame=requestAnimationFrame(function(){
      callPlacementFrame=null;
      try{layoutCallOverlays();}catch(_){setCallOverlayPlacement(overlayHost,null,"suppressed");setCallOverlayPlacement(microphoneReminderHost,null,"suppressed");callPlacementKey=null;}
      if(performance.now()<callPlacementMotionUntil)requestCallOverlayPlacement();
    });
  }
  function placementStructureChanged(records){
    var changed=records.some(function(r){
      if(ownCallOverlayNode(r.target))return false;
      if(r.type==="attributes")return true;
      return Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).some(function(n){return n.nodeType===1&&!ownCallOverlayNode(n);});
    });
    if(changed){callPlacementNativeNodes=null;requestCallOverlayPlacement();}
  }
  function placementViewportChanged(){callPlacementKey=null;requestCallOverlayPlacement();}
  function placementMotion(e){
    if(ownCallOverlayNode(e.target))return;
    // Recheck each rendered frame for a bounded native panel transition.
    var el=e.target;
    if(el&&el.closest&&(el.closest(callPlacementSelector)||el.querySelector(callPlacementSelector))){
      callPlacementMotionUntil=performance.now()+850;callPlacementNativeNodes=null;requestCallOverlayPlacement();
    }
  }
  function startCallOverlayPlacement(){
    callPlacementKey=null;callPlacementNativeNodes=null;
    if(!callPlacementObserver){
      callPlacementObserver=new MutationObserver(placementStructureChanged);
      callPlacementObserver.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["class","style","hidden","aria-hidden","aria-modal","aria-expanded","aria-label","aria-haspopup","role","tabindex","open","disabled","data-testid","title","href","onclick","contenteditable","type","controls","for"]});
      window.addEventListener("resize",placementViewportChanged);
      window.addEventListener("scroll",placementViewportChanged,true);
      document.addEventListener("visibilitychange",placementViewportChanged);
      document.addEventListener("fullscreenchange",placementViewportChanged);
      document.addEventListener("transitionrun",placementMotion,true);
      document.addEventListener("transitionend",placementMotion,true);
      document.addEventListener("transitioncancel",placementMotion,true);
      document.addEventListener("animationstart",placementMotion,true);
      document.addEventListener("animationend",placementMotion,true);
      document.addEventListener("animationcancel",placementMotion,true);
      if(window.visualViewport){window.visualViewport.addEventListener("resize",placementViewportChanged);window.visualViewport.addEventListener("scroll",placementViewportChanged);}
      callPlacementTimer=setInterval(requestCallOverlayPlacement,200);
    }
    requestCallOverlayPlacement();
  }
  function stopCallOverlayPlacementIfUnused(){
    if(overlayHost||microphoneReminderHost){callPlacementKey=null;requestCallOverlayPlacement();return;}
    if(callPlacementFrame!==null)cancelAnimationFrame(callPlacementFrame);
    if(callPlacementObserver)callPlacementObserver.disconnect();
    if(callPlacementTimer!==null)clearInterval(callPlacementTimer);
    callPlacementFrame=null;callPlacementObserver=null;callPlacementTimer=null;callPlacementNativeNodes=null;callPlacementKey=null;callPlacementMotionUntil=0;
    window.removeEventListener("resize",placementViewportChanged);
    window.removeEventListener("scroll",placementViewportChanged,true);
    document.removeEventListener("visibilitychange",placementViewportChanged);
    document.removeEventListener("fullscreenchange",placementViewportChanged);
    document.removeEventListener("transitionrun",placementMotion,true);
    document.removeEventListener("transitionend",placementMotion,true);
    document.removeEventListener("transitioncancel",placementMotion,true);
    document.removeEventListener("animationstart",placementMotion,true);
    document.removeEventListener("animationend",placementMotion,true);
    document.removeEventListener("animationcancel",placementMotion,true);
    if(window.visualViewport){window.visualViewport.removeEventListener("resize",placementViewportChanged);window.visualViewport.removeEventListener("scroll",placementViewportChanged);}
  }
  // SI-CALL-OVERLAY-PLACEMENT END

  function stopOverlay(reason) {
    if (overlayTimer) clearInterval(overlayTimer);
    overlayTimer = null;
    if (overlayHost) overlayHost.remove();
    overlayHost = null;
    overlayRoot = null;
    overlayChartRenderKey=null;overlayChartRenderAt=0;
    stopCallOverlayPlacementIfUnused();
    if (reason === "rating-stars" && overlayLifecycleCallId && !overlayRatingStopEmitted) {
      overlayRatingStopEmitted = true;
      emit("EARNINGS_OVERLAY_STOPPED", { callId: overlayLifecycleCallId, reason: "rating-stars-visible" });
    }
    overlayLifecycleActive = false;
    overlayLifecycleCallId = null;
    overlayRatingStopEmitted = false;
  }
  function isRatingRoute() {
    return /^\/call\/[^/?#]+\/rate\/?$/.test(location.pathname);
  }
  function readRatingStarsEvidence() {
    var routeMatched = isRatingRoute();
    if (!routeMatched) return {
      schema: "signal-interpreter-rating-star-evidence/v1",
      routeMatched: false, starsVisible: false, method: "not-rating-route",
      candidateCount: 0, namedStarCandidateCount: 0, starLikeCandidateCount: 0,
      visibleButtonCount: 0, visibleRadioCount: 0
    };
    var selector = "button,[role='button'],[role='radio'],[aria-label],[title],[data-testid*='star' i],[data-testid*='rating' i],[class*='star' i],[class*='rating' i]";
    var nodes = Array.from(document.querySelectorAll(selector)).filter(function (element) {
      if (!visibleElement(element)) return false;
      return !(overlayHost && (element === overlayHost || overlayHost.contains(element)));
    }).slice(0, 800);
    var namedStars = nodes.filter(function (element) {
      var label = normalized(
        (element.getAttribute && element.getAttribute("aria-label") || "") + " " +
        (element.getAttribute && element.getAttribute("title") || "") + " " +
        (element.getAttribute && element.getAttribute("data-testid") || "") + " " +
        (element.getAttribute && element.getAttribute("class") || "")
      );
      var text = normalized(element.textContent || "");
      return /(?:^|\s)(?:[1-5]\s*stars?|stars?\s*[1-5])(?:\s|$)/i.test(label) ||
        /rating|star/i.test(label) && /[1-5]|rate/i.test(label + " " + text) ||
        /(?:rate|rating).*(?:1|2|3|4|5)/i.test(text);
    });
    var starLike = nodes.filter(function (element) {
      var label = normalized(
        (element.getAttribute && element.getAttribute("aria-label") || "") + " " +
        (element.getAttribute && element.getAttribute("title") || "") + " " +
        (element.getAttribute && element.getAttribute("data-testid") || "") + " " +
        (element.getAttribute && element.getAttribute("class") || "")
      );
      return /star|rating/i.test(label);
    });
    var visible = namedStars.length >= 2 || starLike.length >= 3;
    return {
      schema: "signal-interpreter-rating-star-evidence/v1",
      routeMatched: true,
      starsVisible: visible,
      method: visible ? (namedStars.length >= 2 ? "accessible-label-or-test-id" : "star-class-or-title-heuristic") : "not-observed",
      candidateCount: nodes.length,
      namedStarCandidateCount: namedStars.length,
      starLikeCandidateCount: starLike.length,
      visibleButtonCount: Array.from(document.querySelectorAll("button")).filter(visibleElement).length,
      visibleRadioCount: Array.from(document.querySelectorAll("[role='radio']")).filter(visibleElement).length
    };
  }
  function ratingStarsVisible() {
    return readRatingStarsEvidence().starsVisible === true;
  }

  function requestMainMicrophoneProbe(reason) {
    return new Promise(function(resolve){
      var requestId=crypto.randomUUID(),settled=false,timeout=null;
      function cleanup(){if(timeout)clearTimeout(timeout);window.removeEventListener(micMainAckEvent,onAck,true);}
      function finish(result){if(settled)return;settled=true;cleanup();resolve(result);}
      function onAck(event){var ack=null;try{ack=JSON.parse(String(event&&event.detail||""));}catch(_){}if(!ack||ack.requestId!==requestId)return;finish(ack);}
      window.addEventListener(micMainAckEvent,onAck,true);
      try{document.dispatchEvent(new CustomEvent(micMainCommandEvent,{detail:JSON.stringify({schema:"signal-main-mic-command/v1",op:"probe",requestId:requestId,reason:reason||"background-probe"})}));}
      catch(error){finish({ok:false,muted:false,verified:false,error:String(error)});return;}
      timeout=setTimeout(function(){finish({ok:false,muted:false,verified:false,error:"MAIN microphone guard probe timed out."});},1200);
    });
  }
  function requestMainMicrophoneMute(muted, reason, allowEmpty) {
    return new Promise(function(resolve){
      var requestId=crypto.randomUUID(),settled=false,timeout=null;
      function cleanup(){if(timeout)clearTimeout(timeout);window.removeEventListener(micMainAckEvent,onAck,true);}
      function finish(result){if(settled)return;settled=true;cleanup();resolve(result);}
      function onAck(event){var ack=null;try{ack=JSON.parse(String(event&&event.detail||""));}catch(_){}if(!ack||ack.requestId!==requestId)return;finish(ack);}
      window.addEventListener(micMainAckEvent,onAck,true);
      try{document.dispatchEvent(new CustomEvent(micMainCommandEvent,{detail:JSON.stringify({schema:"signal-main-mic-command/v1",op:"set",requestId:requestId,muted:!!muted,allowEmpty:allowEmpty===true,reason:reason||"background"})}));}
      catch(error){finish({ok:false,muted:!!muted,verified:false,error:String(error)});return;}
      timeout=setTimeout(function(){finish({ok:false,muted:!!muted,verified:false,error:"MAIN microphone guard did not acknowledge the request."});},900);
    });
  }

  function removeCallMicrophoneReminder(reason) {
    if (microphoneReminderHost) microphoneReminderHost.remove();
    microphoneReminderHost = null;
    microphoneReminderRoot = null;
    microphoneReminderBusy = false;
    microphoneReminderError = "";
    stopCallOverlayPlacementIfUnused();
    if (reason) emit("CALL_MICROPHONE_REMINDER_HIDDEN", { reason: reason, callId: currentCallId() || null });
  }
  function syncCallMicrophoneReminder() {
    if (!runtimeMarker.active) return;
    var callId = currentCallId();
    if (!callId || isRatingRoute() || config.overlaysGlobalEnabled === false) {
      if (microphoneReminderHost) removeCallMicrophoneReminder(!callId ? "call-route-ended" : isRatingRoute() ? "rating-route" : "global-overlays-hidden");
      return;
    }
    var microphoneReady = state && state.microphoneMuted === false &&
      state.microphoneOutputMuted === false &&
      state.microphoneMuteStatus === "applied" &&
      state.microphoneOutputStatus === "applied";
    if (microphoneReady) {
      if (microphoneReminderHost) removeCallMicrophoneReminder("microphone-output-verified-on");
      return;
    }
    if (!document.documentElement) return;
    if (!microphoneReminderHost || !microphoneReminderHost.isConnected || !microphoneReminderRoot) {
      try {
        microphoneReminderHost = document.createElement("div");
        microphoneReminderHost.id = "signal-interpreter-call-mic-reminder";
        microphoneReminderHost.style.cssText = "all:initial;position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);pointer-events:none;visibility:hidden";
        microphoneReminderHost.inert=true;
        microphoneReminderRoot = microphoneReminderHost.attachShadow({ mode: "closed" });
        microphoneReminderRoot.innerHTML = '<style>:host{all:initial}.notice{display:flex;align-items:center;gap:10px;box-sizing:border-box;max-width:calc(100vw - 28px);padding:7px 9px 7px 8px;border:1px solid rgba(255,255,255,.12);border-radius:999px;background:rgba(24,29,37,.94);box-shadow:0 5px 22px rgba(0,0,0,.2),inset 0 1px 0 rgba(255,255,255,.04);color:#edf2f7;font:500 12px/1 system-ui,Segoe UI,sans-serif;white-space:nowrap}.mic-icon{width:26px;height:26px;display:grid;place-items:center;flex:0 0 26px;border-radius:50%;background:rgba(242,181,91,.13);color:#f0bd72}.mic-icon svg{width:14px;height:14px;display:block}.label{font-size:12px;letter-spacing:.005em}.error{display:none;color:#f0b2a9;font-size:11px;font-weight:500}.notice.has-error .error{display:block}.notice.has-error .label{display:none}button{border:0;border-radius:999px;padding:7px 12px;background:#e9c18b;color:#29231c;font:650 11px/1 system-ui,Segoe UI,sans-serif;cursor:pointer;transition:background .15s ease,transform .15s ease}button:hover{background:#f3d5aa;transform:translateY(-1px)}button:focus-visible{outline:2px solid #f3d5aa;outline-offset:2px}button:disabled{opacity:.65;cursor:wait;transform:none}@media(max-width:480px){.notice{gap:8px;padding:6px 7px 6px 6px}.mic-icon{width:24px;height:24px;flex-basis:24px}.label{font-size:11px}button{padding:7px 10px}}</style><div class="notice" role="status" aria-live="polite"><span class="mic-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21m-4 0h8M4 4l16 16"></path></svg></span><span class="label">Micrófono apagado</span><span class="error">No se pudo activar</span><button type="button">Activar</button></div>';
        document.documentElement.appendChild(microphoneReminderHost);
        startCallOverlayPlacement();
        var button = microphoneReminderRoot.querySelector("button");
        button.addEventListener("click", function () {
          if (microphoneReminderBusy || !runtimeMarker.active) return;
          microphoneReminderBusy = true;
          button.disabled = true;
          button.textContent = "Activando…";
          microphoneReminderError = "";
          chrome.runtime.sendMessage({
            type: "SIGNAL_EXTENSION_MICROPHONE_SET", muted: false, source: "call-start-mic-reminder"
          }, function (response) {
            var runtimeError = chrome.runtime && chrome.runtime.lastError;
            if (runtimeError || !response || response.ok !== true || response.verified !== true || response.muted !== false) {
              microphoneReminderBusy = false;
              microphoneReminderError = String(runtimeError && runtimeError.message || response && response.error || "No se pudo verificar el micrófono.");
              if (microphoneReminderRoot) {
                var notice = microphoneReminderRoot.querySelector(".notice");
                var error = microphoneReminderRoot.querySelector(".error");
                var action = microphoneReminderRoot.querySelector("button");
                notice.classList.add("has-error");
                error.textContent = "No se pudo activar";
                action.disabled = false;
                action.textContent = "Reintentar";
              }
              emit("CALL_MICROPHONE_REMINDER_ACTIVATION_FAILED", { callId: callId, error: microphoneReminderError }, "error");
              return;
            }
            chrome.storage.local.get(["effectifState"], function (stored) {
              if (stored && stored.effectifState) state = stored.effectifState;
              microphoneReminderBusy = false;
              syncCallMicrophoneReminder();
              if (microphoneReminderHost) {
                var action = microphoneReminderRoot.querySelector("button");
                if (action) { action.disabled = false; action.textContent = "Activar"; }
              }
              emit("CALL_MICROPHONE_REMINDER_ACTIVATION_VERIFIED", { callId: callId, muted: false }, "info");
            });
          });
        });
      } catch (error) {
        removeCallMicrophoneReminder("mount-failed");
        emit("CALL_MICROPHONE_REMINDER_MOUNT_FAILED", { callId: callId, error: String(error) }, "error");
        return;
      }
    }
    var notice = microphoneReminderRoot && microphoneReminderRoot.querySelector(".notice");
    var errorNode = microphoneReminderRoot && microphoneReminderRoot.querySelector(".error");
    var action = microphoneReminderRoot && microphoneReminderRoot.querySelector("button");
    if (notice) notice.classList.toggle("has-error", !!microphoneReminderError);
    if (errorNode) overlayValue(errorNode,"textContent",microphoneReminderError);
    if (action && !microphoneReminderBusy) {
      overlayValue(action,"disabled",false);
      overlayValue(action,"textContent",microphoneReminderError ? "Reintentar" : "Activar");
    }
  }

  function reportOverlayLifecycle(action, payload, level, dedupeKey) {
    var callId = payload && payload.callId || currentCallId() || overlayLifecycleCallId || null;
    var key = dedupeKey ? String(action) + "|" + String(callId || "no-call") + "|" + String(dedupeKey) : null;
    if (key && overlayDiagnosticKeys.has(key)) return;
    if (key) {
      overlayDiagnosticKeys.add(key);
      if (overlayDiagnosticKeys.size > 160) {
        var keep = Array.from(overlayDiagnosticKeys).slice(-80);
        overlayDiagnosticKeys = new Set(keep);
      }
    }
    var rect = overlayHost && overlayHost.isConnected ? overlayHost.getBoundingClientRect() : null;
    emit(action, Object.assign({
      callId: callId,
      runtimeVersion: RUNTIME_VERSION,
      activeRoute: routeTemplate(),
      documentReadyState: document.readyState || "unknown",
      documentVisible: document.visibilityState === "visible",
      overlayEnabled: earningsOverlayEnabled(),
      lifecycleActive: overlayLifecycleActive,
      hostConnected: !!(overlayHost && overlayHost.isConnected),
      shadowRootReady: !!overlayRoot,
      hostDisplay: overlayHost ? overlayHost.style.display || "default" : "unmounted",
      hostWidth: rect ? Math.round(rect.width) : 0,
      hostHeight: rect ? Math.round(rect.height) : 0
    }, payload || {}), level || "info");
  }

  function stopOverlayActivationWatchdog(reason) {
    if (overlayActivationWatchdog) clearInterval(overlayActivationWatchdog);
    overlayActivationWatchdog = null;
    if (reason) reportOverlayLifecycle("EARNINGS_OVERLAY_WATCHDOG_STOPPED", {
      reasonCode: String(reason).slice(0, 80)
    }, "info", "watchdog-stopped:" + String(reason));
  }

  function removeDuplicateEarningsOverlayHosts() {
    try { Array.from(document.querySelectorAll("#signal-interpreter-earnings-overlay")).forEach(function (node) { if (node !== overlayHost) node.remove(); }); } catch (_) {}
  }

  function startOverlayActivationWatchdog(reason) {
    if (!isTarget() || !earningsOverlayEnabled()) {
      stopOverlayActivationWatchdog(!earningsOverlayEnabled() ? (config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled") : "host-mismatch");
      return;
    }
    if (overlayActivationWatchdog) return;
    reportOverlayLifecycle("EARNINGS_OVERLAY_WATCHDOG_STARTED", {
      reasonCode: String(reason || "extension-config-ready").slice(0, 80),
      intervalMs: 1000, independentOfObserver: true,
      autoAnswerEnabled: config.autoAnswerEnabled === true,
      observationEnabled: config.observationEnabled !== false
    }, "info", "watchdog-started:" + String(reason || "extension-config-ready"));
    overlayActivationWatchdog = setInterval(function () {
      removeDuplicateEarningsOverlayHosts();
      if (!isTarget() || !earningsOverlayEnabled()) return;
      var pathname = location.pathname;
      if (pathname !== overlayLastRoute || pathname !== route) {
        var previousPath = String(overlayLastRoute || route || "/")
          .replace(/^\/call\/[^/]+/, "/call/<ID>")
          .replace(/^\/profile\/[^/]+/, "/profile/<ID>");
        overlayLastRoute = pathname;
        reportOverlayLifecycle("EARNINGS_OVERLAY_ROUTE_WATCHDOG_DETECTED", {
          reasonCode: "spa-route-change", previousRoute: previousPath,
          currentRoute: routeTemplate(), observerActive: !!observer
        }, "info");
        trackRoute("overlay-route-watchdog");
        observePlatformUrl("overlay-route-watchdog");
      }
      var callId = currentCallId();
      if (!callId || ratingStarsVisible()) return;
      var hostHealthy = !!(overlayHost && overlayHost.isConnected && overlayRoot &&
        overlayRoot.getElementById && overlayRoot.getElementById("amount"));
      var lifecycleHealthy = overlayLifecycleActive && overlayLifecycleCallId === callId;
      var isDisplayed = hostHealthy && overlayHost.style.display !== "none" &&
        (!overlayHost.getBoundingClientRect || overlayHost.getBoundingClientRect().width > 0);
      // Deliberate collision/privacy suppression is not a broken mount.
      if(hostHealthy && (overlayHost.dataset.siPlacement==="suppressed"||overlayHost.dataset.siPlacement==="privacy"))isDisplayed=true;
      if (lifecycleHealthy && hostHealthy && isDisplayed) return;
      overlayRecoveryAttempts += 1;
      reportOverlayLifecycle("EARNINGS_OVERLAY_RECOVERY_ATTEMPTED", {
        reasonCode: !lifecycleHealthy ? "call-lifecycle-not-active" :
          (!hostHealthy ? "overlay-host-missing-or-detached" : "overlay-not-visible"),
        attempt: overlayRecoveryAttempts,
        lifecycleCallMatchesRoute: overlayLifecycleCallId === callId,
        observerActive: !!observer, autoAnswerEnabled: config.autoAnswerEnabled === true,
        observationEnabled: config.observationEnabled !== false
      }, "warn", "recovery:" + String(callId) + ":" + String(!lifecycleHealthy) + ":" + String(!hostHealthy) + ":" + String(!isDisplayed));
      renderOverlay();
      var nowHealthy = !!(overlayHost && overlayHost.isConnected && overlayRoot &&
        overlayHost.style.display !== "none" && overlayRoot.getElementById("amount"));
      if (nowHealthy) {
        reportOverlayLifecycle("EARNINGS_OVERLAY_RECOVERED", {
          reasonCode: "watchdog-remount", attempt: overlayRecoveryAttempts
        }, "info", "recovered:" + String(callId));
      }
    }, 1000);
  }

  function activateOverlayForCall(callId, reason) {
    if (!callId) return;
    overlayLifecycleActive = true;
    overlayLifecycleCallId = callId;
    overlayRatingStopEmitted = false;
    overlayLastVisibility = null;
    overlayRecoveryAttempts = 0;
    overlayPeriod = "today";
    overlayCurrency = /^(MXN|USD)$/.test(String(config.earningsDisplayCurrency || "")) ? config.earningsDisplayCurrency : "MXN";
    emit("EARNINGS_OVERLAY_STARTED", { callId: callId, reason: reason || "call-start" });
    reportOverlayLifecycle("EARNINGS_OVERLAY_ACTIVATION_REQUESTED", {
      activationReason: reason || "call-start",
      autoAnswerEnabled: config.autoAnswerEnabled === true,
      observationEnabled: config.observationEnabled !== false,
      documentElementPresent: !!document.documentElement
    }, "info", "activation-requested:" + String(callId));
    renderOverlay();
  }
  function ensureOverlay() {
    if (!earningsOverlayEnabled() && overlayHost) overlayHost.style.display = "none";
    if (!earningsOverlayEnabled() || !document.documentElement || !overlayLifecycleActive) {
      var reasonCode = !earningsOverlayEnabled() ? (config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled") :
        (!document.documentElement ? "document-element-not-ready" : "call-lifecycle-inactive");
      reportOverlayLifecycle("EARNINGS_OVERLAY_ACTIVATION_BLOCKED", {
        reasonCode: reasonCode,
        documentElementPresent: !!document.documentElement
      }, reasonCode === "preference-disabled" ? "warn" : "info",
      "activation-blocked:" + String(currentCallId() || "none") + ":" + reasonCode);
      if (!earningsOverlayEnabled()) return;
      if (!overlayLifecycleActive) stopOverlay();
      return;
    }
    if (overlayHost && overlayHost.isConnected && overlayRoot) {
      overlayStyle(overlayHost,"display","");
      return;
    }
    try {
    overlayHost = document.createElement("div");
    overlayHost.id = "signal-interpreter-earnings-overlay";
    overlayHost.style.cssText = "all:initial;position:fixed;z-index:2147483647;top:12px;right:12px;pointer-events:none;visibility:hidden";
    overlayHost.inert=true;
    overlayRoot = overlayHost.attachShadow({ mode: "closed" });
    overlayRoot.innerHTML = '<style>:host{all:initial}.card{width:296px;max-width:calc(100vw - 24px);box-sizing:border-box;padding:10px 12px;border:1px solid rgba(111,211,255,.28);border-radius:13px;background:rgba(5,18,34,.92);box-shadow:0 8px 30px rgba(0,0,0,.24);color:#dff7ff;font:12px/1.25 Arial,sans-serif;user-select:none}.top{display:flex;align-items:center;justify-content:space-between;gap:8px}.brand{color:#75d9ff;font-size:9px;font-weight:700;letter-spacing:.14em}.actions,.periods,.currencies{display:flex;gap:4px}.toolbar{display:flex;gap:4px;margin-top:8px}.toolbar button{flex:1}.currencies{margin-top:4px}.currencies button{flex:1}button{border:0;border-radius:6px;background:rgba(255,255,255,.08);color:#9db2c6;min-width:0;height:23px;padding:0 7px;font:700 9px/1 Arial,sans-serif;cursor:pointer}.mic-toggle{min-width:54px}.mic-toggle.muted{background:rgba(225,87,115,.18);color:#ffd8df}.mic-toggle.live{background:rgba(121,228,166,.14);color:#bff5d5}button:hover{background:rgba(255,255,255,.16);color:white}button.active{background:rgba(111,211,255,.2);color:#dff7ff;box-shadow:inset 0 0 0 1px rgba(111,211,255,.35)}.top .actions button{width:22px;padding:0}.top .actions .mic-toggle{width:54px;min-width:54px}.amount{margin-top:7px;color:white;font-size:22px;font-weight:750;font-variant-numeric:tabular-nums}.detail{display:flex;justify-content:space-between;gap:8px;margin-top:5px;color:#8fa6bb;font-size:10px}.live{color:#79e4a6;font-variant-numeric:tabular-nums}.fx{margin-top:6px;color:#647f98;font-size:9px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-top:8px}.stat{min-width:0;padding:5px 4px;border-radius:7px;background:rgba(255,255,255,.045);text-align:center}.stat b{display:block;color:#fff;font-size:13px;font-variant-numeric:tabular-nums}.stat span{display:block;margin-top:2px;color:#6f879e;font-size:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.chart-block{margin-top:8px;padding-top:7px;border-top:1px solid rgba(111,211,255,.12)}.chart-title{color:#a9c2d6;font-size:9px;font-weight:700;margin-bottom:3px}.chart-svg{width:100%;height:auto;display:block}.chart-svg text{fill:#6f879e;font-size:7px;font-family:Arial,sans-serif}.axis{stroke:rgba(159,190,214,.18);stroke-width:1}.day-bar{fill:#4db6df;opacity:.42}.trend{fill:none;stroke:#8de8ff;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.income-bar{fill:#7fd7ff;opacity:.72}.minute-bar{fill:#79e4a6;opacity:.68}.chart-empty{padding:10px 4px;color:#718ba3;font-size:9px}.chart-note{margin-top:3px;color:#5c7389;font-size:8px}.chart-legend{display:flex;gap:10px;margin:2px 0 4px;color:#7892a8;font-size:8px}.chart-legend i{display:inline-block;width:7px;height:7px;border-radius:2px;margin-right:3px;vertical-align:-1px}.income-key{background:#7fd7ff}.minute-key{background:#79e4a6}.compact .detail,.compact .fx,.compact .stats,.compact .chart-block{display:none}.compact{width:236px;padding:8px 10px}.compact .amount{font-size:18px;margin-top:5px}.card{font:14px/1.5 system-ui,Segoe UI,sans-serif;padding:12px;background:rgba(20,23,28,.98);border-color:#53667b;border-radius:12px;max-height:calc(100vh - 24px);overflow:auto}.top{flex-wrap:wrap}.brand{font-size:14px;letter-spacing:0;color:#dce8f4}.actions{margin-left:auto}button{min-height:44px;height:auto;padding:8px 6px;font:600 14px/1.25 system-ui,Segoe UI,sans-serif;color:#dce8f4}.top .actions button{width:44px;min-width:44px}.top .actions .mic-toggle{width:auto;min-width:76px}.detail{flex-wrap:wrap;font-size:14px;color:#b8c9d8}.fx{font-size:14px;color:#b8c9d8}.stats{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.stat{padding:8px}.stat b{font-size:16px}.stat span{font-size:14px;white-space:normal;color:#b8c9d8}.compact{width:296px}.compact .amount{font-size:22px}button:focus-visible{outline:3px solid #9bc7ff;outline-offset:2px}.card.minimized{width:214px;padding:7px 9px;overflow:hidden}.card.minimized .toolbar,.card.minimized .currencies,.card.minimized .amount,.card.minimized .detail,.card.minimized .stats,.card.minimized .chart-block,.card.minimized .fx{display:none!important}.card.minimized .top{margin:0}.card.minimized .top .actions button{min-height:32px;height:32px;width:32px;min-width:32px}.card.minimized .top .actions .mic-toggle{width:auto;min-width:76px}.card.si-space-saving{width:208px;max-width:calc(100vw - 24px);padding:8px;overflow:hidden}.si-space-saving .toolbar,.si-space-saving .currencies,.si-space-saving .stats,.si-space-saving .chart-block,.si-space-saving .fx,.si-space-saving #summary{display:none!important}.si-space-saving .brand{font-size:10px}.si-space-saving .top .actions{gap:3px}.si-space-saving .top .actions button{width:32px;min-width:32px;min-height:36px;padding:4px;font-size:12px}.si-space-saving .top .actions .mic-toggle{width:auto;min-width:66px}.si-space-saving .amount{font-size:18px;margin-top:4px}.card.si-space-saving .detail{display:block;margin-top:2px;font-size:11px}.si-space-saving .live{white-space:normal}.card.minimized.si-space-saving .detail{display:none!important}</style><section class="card" aria-live="polite"><div class="top"><span class="brand">SIGNAL INTERPRETER · INGRESO</span><span class="actions"><button id="mic" class="mic-toggle" type="button" title="Micrófono de Signal Interpreter">MIC ON</button><button id="compact" title="Compactar o ampliar">↕</button><button id="minimize" type="button" title="Minimizar o restaurar el overlay" aria-expanded="true">−</button></span></div><div class="toolbar periods"><button data-period="today">Hoy</button><button data-period="currentMonth">Este mes</button><button data-period="previousMonth">Mes pasado</button><button data-period="year">Año</button></div><div class="currencies"><button data-currency="MXN">MXN</button><button data-currency="USD">USD</button></div><div class="amount" id="amount">MX$—</div><div class="detail"><span id="summary">Hoy · Sin llamada</span><span class="live" id="live">+MX$0.0000</span></div><div class="stats"><div class="stat"><b id="completed">0</b><span>Completadas</span></div><div class="stat"><b id="unfinished">0</b><span>No terminadas</span></div><div class="stat"><b id="missed">0</b><span>Perdidas</span></div><div class="stat"><b id="totalCalls">0</b><span>Total</span></div></div><div class="chart-block" id="chart"></div><div class="fx" id="fx">Actualizando tasa de hoy…</div></section>';
    document.documentElement.appendChild(overlayHost);
    integrity.extensionDomWrites += 1;
    overlayRoot.getElementById("mic").addEventListener("click", function () {
      chrome.runtime.sendMessage({ type: "SIGNAL_EXTENSION_MICROPHONE_TOGGLE", source: "overlay-button" }, function (response) {
        if (!response || !response.ok || response.verified !== true) {
          emit("EXTENSION_MICROPHONE_UI_ERROR", { source: "overlay-button", error: String(response && response.error || "No se pudo verificar el micrófono.") }, "error");
          return;
        }
        renderOverlay();
      });
    });
    overlayRoot.getElementById("minimize").addEventListener("click", function () {
      chrome.storage.local.get(["effectifConfig"], function (stored) {
        var current=Object.assign({},config,stored.effectifConfig||{});
        current.overlayMinimized=current.overlayMinimized!==true;
        chrome.runtime.sendMessage({ type: "SIGNAL_PRESENCE_CONFIG_PATCH", patch: { overlayMinimized: current.overlayMinimized } }).catch(function () {});
      });
    });
    overlayRoot.getElementById("compact").addEventListener("click", function () {
      chrome.storage.local.get(["effectifConfig"], function (stored) {
        var current = Object.assign({}, config, stored.effectifConfig || {});
        current.overlayCompact = !current.overlayCompact;
        chrome.runtime.sendMessage({ type: "SIGNAL_PRESENCE_CONFIG_PATCH", patch: { overlayCompact: current.overlayCompact } }).catch(function () {});
      });
    });
    overlayRoot.querySelectorAll("[data-period]").forEach(function (button) {
      button.addEventListener("click", function () {
        overlayPeriod = button.getAttribute("data-period") || "today";
        emit("EARNINGS_OVERLAY_PERIOD_SELECTED", { period: overlayPeriod, callId: overlayLifecycleCallId });
        renderOverlay();
        if (overlayPeriod === "currentMonth") {
          requestOverlayEarnings("currentMonth");
          requestOverlayChart("currentMonth");
        } else if (overlayPeriod === "year") {
          requestOverlayChart("year");
        } else {
          requestOverlayEarnings(overlayPeriod);
        }
      });
    });
    overlayRoot.querySelectorAll("[data-currency]").forEach(function (button) {
      button.addEventListener("click", function () {
        overlayCurrency = /^(MXN|USD)$/.test(button.getAttribute("data-currency") || "") ? button.getAttribute("data-currency") : "MXN";
        config.earningsDisplayCurrency = overlayCurrency;
        chrome.runtime.sendMessage({ type: "SIGNAL_PRESENCE_CONFIG_PATCH", patch: { earningsDisplayCurrency: overlayCurrency } }).catch(function () {});
        emit("EARNINGS_OVERLAY_CURRENCY_SELECTED", { currency: overlayCurrency, callId: overlayLifecycleCallId });
        renderOverlay();
      });
    });
    startCallOverlayPlacement();
    overlayChartRenderKey=null;overlayChartRenderAt=0;
    overlayTimer = setInterval(renderOverlay, 100);
    reportOverlayLifecycle("EARNINGS_OVERLAY_MOUNTED", {
      requestedCallId: overlayLifecycleCallId, mountReason: "ensure-overlay",
      controlsReady: !!(overlayRoot.getElementById("amount") && overlayRoot.getElementById("mic")),
      timerActive: !!overlayTimer
    }, "info", "mounted:" + String(overlayLifecycleCallId || "none"));
    } catch (error) {
      try { if (overlayTimer) clearInterval(overlayTimer); } catch (_) {}
      try { if (overlayHost) overlayHost.remove(); } catch (_) {}
      overlayTimer = null;
      overlayHost = null;
      overlayRoot = null;
      stopCallOverlayPlacementIfUnused();
      reportOverlayLifecycle("EARNINGS_OVERLAY_MOUNT_FAILED", {
        reasonCode: "dom-mount-exception",
        errorType: String(error && error.name || "Error").slice(0, 80),
        documentElementPresent: !!document.documentElement
      }, "error", "mount-failed:" + String(overlayLifecycleCallId || "none"));
    }
  }
  function renderOverlay() {
    // A disposed runtime must never remount an overlay after an extension reload.
    if (!runtimeMarker.active) return;
    if (!earningsOverlayEnabled()) {
      stopOverlay(config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled");
      return;
    }
    var routeCallId = currentCallId();
    if (!routeCallId) {
      if (overlayLifecycleActive) stopOverlay(isRatingRoute() ? "rating-route" : "route-not-call");
      return;
    }
    if (!overlayLifecycleActive || overlayLifecycleCallId !== routeCallId) {
      activateOverlayForCall(routeCallId, "call-detected");
    }
    reconcileOverlayDateRollover();
    if (ratingStarsVisible()) {
      stopOverlay("rating-stars");
      return;
    }
    ensureOverlay();
    if (!overlayRoot) {
      reportOverlayLifecycle("EARNINGS_OVERLAY_RENDER_BLOCKED", {
        reasonCode: "shadow-root-unavailable",
        lifecycleActive: overlayLifecycleActive
      }, "warn", "render-blocked:" + String(routeCallId));
      return;
    }
    var info = earningsNow(overlayPeriod);
    var fxFresh = info.fx > 0 && info.fxDate === localDay();
    var currency = overlayCurrency === "USD" ? "USD" : "MXN";
    var convertedTotal = currency === "MXN" ? (fxFresh ? info.totalUsd * info.fx : null) : info.totalUsd;
    var convertedLive = currency === "MXN" ? (fxFresh ? info.liveUsd * info.fx : null) : info.liveUsd;
    var totalText = convertedTotal == null ? "MX$—" : money(convertedTotal, "MXN", 4);
    var liveText = convertedLive == null ? "+MX$—" : "+" + money(convertedLive, currency, 4);
    if (currency === "USD") totalText = money(info.totalUsd, "USD", 4);
    if (overlayPeriod === "previousMonth") liveText = "Sin llamada";
    var periodLabel = overlayPeriod === "today" ? "Hoy" : overlayPeriod === "currentMonth" ? "Este mes" : overlayPeriod === "previousMonth" ? "Mes pasado" : "Año";
    var callStats = callStatsForPeriod(overlayPeriod);
    var expandedHistorical = overlayPeriod !== "today";
    var incomeCard=overlayRoot.querySelector(".card");
    incomeCard.classList.toggle("compact",!!config.overlayCompact&&!expandedHistorical);
    incomeCard.classList.toggle("minimized",config.overlayMinimized===true);
    var minimizeButton=overlayRoot.getElementById("minimize");
    if(minimizeButton){
      overlayValue(minimizeButton,"textContent",config.overlayMinimized===true?"+":"−");
      overlayAttribute(minimizeButton,"aria-expanded",config.overlayMinimized===true?"false":"true");
      overlayValue(minimizeButton,"title",config.overlayMinimized===true?"Restaurar el overlay":"Minimizar el overlay");
    }
    overlayRoot.querySelectorAll("[data-period]").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-period") === overlayPeriod);
    });
    overlayRoot.querySelectorAll("[data-currency]").forEach(function (button) {
      button.classList.toggle("active", button.getAttribute("data-currency") === currency);
    });
    var micButton = overlayRoot.getElementById("mic");
    if (micButton) {
      var activeCapture = !!(state.groqCapture && state.groqCapture.status === "connected");
      var actualMuted = !!state.microphoneMuted || !!state.microphoneOutputMuted || (activeCapture && !!state.groqCapture.microphoneMuted);
      var muteStatus = String(state.microphoneMuteStatus || "");
      var outputStatus = String(state.microphoneOutputStatus || "");
      var muteError = outputStatus === "error" || (activeCapture && muteStatus === "error");
      overlayValue(micButton,"textContent",muteError ? "MIC ERR" : (actualMuted ? "MIC OFF" : "MIC ON"));
      micButton.classList.toggle("muted", actualMuted && !muteError);
      micButton.classList.toggle("live", !actualMuted && !muteError && muteStatus === "applied");
      overlayAttribute(micButton,"aria-pressed", actualMuted ? "true" : "false");
      overlayValue(micButton,"title",muteError
        ? "Error: no se pudo verificar el mute del micrófono de Signal Interpreter · pulsa Ctrl+Shift+. para reintentar"
        : actualMuted
          ? "Micrófono de Signal Interpreter desactivado · Ctrl+Shift+. para activar"
          : "Micrófono de Signal Interpreter activo · Ctrl+Shift+. para silenciar");
    }
    overlayValue(overlayRoot.getElementById("amount"),"textContent",totalText);
    overlayValue(overlayRoot.getElementById("live"),"textContent",state.callStartedAt && overlayPeriod !== "previousMonth" ? "En llamada " + liveText : liveText);
    overlayValue(overlayRoot.getElementById("summary"),"textContent",state.callStartedAt && overlayPeriod !== "previousMonth"
      ? periodLabel + " · " + callStats.total + " llamadas · " + info.modality + " · " + (info.liveSeconds / 60).toFixed(2) + " min · " + (callStats.active ? "1 en curso" : "")
      : periodLabel + " · " + callStats.total + " llamadas");
    overlayValue(overlayRoot.getElementById("completed"),"textContent",String(callStats.completed));
    overlayValue(overlayRoot.getElementById("unfinished"),"textContent",String(callStats.unfinished));
    overlayValue(overlayRoot.getElementById("missed"),"textContent",String(callStats.missed));
    overlayValue(overlayRoot.getElementById("totalCalls"),"textContent",String(callStats.total));
    var chartKey=overlayPeriod+"|"+currency+"|"+String(config.overlayCompact)+"|"+String(config.overlayMinimized);
    if(chartKey!==overlayChartRenderKey || (overlayPeriod==="currentMonth"||overlayPeriod==="year")&&Date.now()-overlayChartRenderAt>=1000){
      renderOverlayChart(overlayRoot.getElementById("chart"));overlayChartRenderKey=chartKey;overlayChartRenderAt=Date.now();
    }
    overlayValue(overlayRoot.getElementById("fx"),"textContent",fxFresh ? "USD/MXN " + info.fx.toFixed(4) + " · tasa de hoy " + info.fxDate : "Tasa USD/MXN de hoy no confirmada todavía");
    // Initial placement is synchronous so the first rendered frame is both safe and useful.
    if (overlayHost && !overlayHost.hasAttribute("data-si-placement")) {
      try { layoutCallOverlays(); }
      catch (_) { setCallOverlayPlacement(overlayHost,null,"suppressed");callPlacementKey=null; }
    }
    requestCallOverlayPlacement();
    var visible = !!(overlayHost && overlayHost.isConnected &&
      overlayHost.style.display !== "none" && overlayHost.style.visibility !== "hidden" && overlayHost.getBoundingClientRect().width > 0 &&
      overlayRoot.getElementById("amount"));
    if (overlayLastVisibility !== visible) {
      overlayLastVisibility = visible;
      reportOverlayLifecycle(visible ? "EARNINGS_OVERLAY_VISIBLE" : "EARNINGS_OVERLAY_NOT_VISIBLE", {
        reasonCode: visible ? "render-confirmed" : (overlayHost && overlayHost.dataset.siPlacement || "host-not-visible"),
        requestedCallId: routeCallId, controlsReady: !!overlayRoot.getElementById("amount"),
        visibilityState: document.visibilityState || "unknown"
      }, visible ? "info" : "warn", "visibility:" + String(routeCallId) + ":" + String(visible));
    }
  }
  function installNavigationObservers() {
    if (navigationListenersInstalled) return;
    navigationListenersInstalled = true;
    window.addEventListener("popstate", function () {
      trackRoute("popstate");
      observePlatformUrl("popstate");
      emitAutoAnswerReadiness("popstate");
    });
    window.addEventListener("hashchange", function () {
      trackRoute("hashchange");
      observePlatformUrl("hashchange");
      emitAutoAnswerReadiness("hashchange");
    });
    window.addEventListener("pageshow", function () {
      if (isTarget() && (config.autoAnswerEnabled || config.observationEnabled) && !observer) start();
      if (isTarget() && earningsOverlayEnabled()) startOverlayActivationWatchdog("pageshow");
      observePlatformUrl("pageshow");
      emitAutoAnswerReadiness("pageshow");
      renderOverlay();
    });
    if (window.navigation && window.navigation.addEventListener) {
      window.navigation.addEventListener("navigate", function () {
        setTimeout(function () {
          trackRoute("navigation");
          observePlatformUrl("navigation");
        }, 0);
      });
    }
  }

  function start() {
    if (observer || !isTarget() || (!config.autoAnswerEnabled && !config.observationEnabled)) return;
    if (!document.documentElement) {
      document.addEventListener("DOMContentLoaded", start, { once: true });
      return;
    }
    observer = new MutationObserver(function (records) {
      mutationAggregate.batches += 1;
      records.forEach(function (record) {
        if (record.type === "childList") { mutationAggregate.addedNodes += record.addedNodes.length; mutationAggregate.removedNodes += record.removedNodes.length; }
        else if (record.type === "attributes") mutationAggregate.attributes += 1;
        else if (record.type === "characterData") mutationAggregate.textChanges += 1;
      });
      trackRoute("mutation");
      autoAnswer("mutation");
      detectAvailability();
      mediaSnapshot("mutation");
      mapScreen("mutation");
      schedulePlatformMirror("mutation");
      if (currentCallId()) renderOverlay();
    });
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["class", "style", "hidden", "aria-hidden", "aria-modal", "aria-label", "disabled"]
    });
    startRichTelemetry();
    lastObservedHref = location.href;
    observePlatformUrl("start");
    installNavigationObservers();
    if (navigationProbeTimer) clearInterval(navigationProbeTimer);
    navigationProbeTimer = setInterval(function () { observePlatformUrl("interval"); }, 1000);
    if (microphoneReminderTimer) clearInterval(microphoneReminderTimer);
    microphoneReminderTimer = setInterval(syncCallMicrophoneReminder, 200);
    syncCallMicrophoneReminder();
    emit("PLATFORM_SESSION_STARTED", { title: safe(document.title), userAgent: navigator.userAgent, language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    emit("OBSERVER_STARTED", { autoAnswerEnabled: config.autoAnswerEnabled });
    emitIntegrity("startup");
    trackRoute("start");
    autoAnswer("observer-start");
    detectAvailability();
    mapScreen("start");
    schedulePlatformMirror("start");
    renderOverlay();
  }
  function deactivateForHotload(reason) {
    var stopReason = reason || "hotload-replace";
    stopOverlayActivationWatchdog("hotload:" + stopReason);
    try { if (window[SIGNAL_RUNTIME_MARKER] === runtimeMarker) { runtimeMarker.active = false; runtimeMarker.stoppedAt = iso(); runtimeMarker.reason = stopReason; } } catch (_) {}
    if (answerWatchdog) { clearTimeout(answerWatchdog); answerWatchdog = null; }
    if (readinessTimer) { clearInterval(readinessTimer); readinessTimer = null; }
    if (ratingConfirmationTimer) { clearTimeout(ratingConfirmationTimer); ratingConfirmationTimer = null; }
    if (mirrorTimer) { clearTimeout(mirrorTimer); mirrorTimer = null; }
    if (mediaTimer) { clearInterval(mediaTimer); mediaTimer = null; }
    if (integrityTimer) { clearInterval(integrityTimer); integrityTimer = null; }
    stopOverlay(stopReason);
    stop(stopReason);
  }

  function stop(reason) {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (platformSurfaceTimer) { clearTimeout(platformSurfaceTimer); platformSurfaceTimer = null; }
    if (navigationProbeTimer) { clearInterval(navigationProbeTimer); navigationProbeTimer = null; }
    if (microphoneReminderTimer) { clearInterval(microphoneReminderTimer); microphoneReminderTimer = null; }
    removeCallMicrophoneReminder("runtime-stopped");
    if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
    emit("OBSERVER_STOPPED", { reason: reason || "config" });
  }
  function apply(next) {
    config = Object.assign({}, config, next || {});
    if (isTarget() && earningsOverlayEnabled()) startOverlayActivationWatchdog("config-applied");
    else stopOverlayActivationWatchdog(!earningsOverlayEnabled() ? (config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled") : "host-mismatch");
    if (isTarget() && (config.autoAnswerEnabled || config.observationEnabled)) start();
    else stop("disabled-or-host-mismatch");
    autoAnswer("config-apply");
    detectAvailability();
    renderOverlay();
    syncCallMicrophoneReminder();
    if (!isTarget() || !config.autoAnswerEnabled || currentCallId()) { if (answerWatchdog) { clearTimeout(answerWatchdog); answerWatchdog = null; } }
    syncPageFavicon();
    emitAutoAnswerReadiness("config");
    if (telemetryStarted && telemetryTimer) {
      clearInterval(telemetryTimer);
      telemetryTimer = setInterval(function () { performanceSnapshot("heartbeat"); }, Math.max(10, Number(config.telemetryHeartbeatSeconds || 30)) * 1000);
    }
  }


  chrome.storage.local.get(["effectifConfig", "effectifState", "effectifPlatformMirror", "effectifCallEarnings", "signalLabLock"], function (stored) {
    labSafetyLock = stored.signalLabLock === true;
    state = stored.effectifState || {}; platformMirror = stored.effectifPlatformMirror || {};
    activeCallEarnings = stored.effectifCallEarnings || {};
    apply(stored.effectifConfig);
  });
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== "local") return;
    if (changes.signalLabLock) { labSafetyLock = changes.signalLabLock.newValue === true; if (labSafetyLock && answerWatchdog) {clearTimeout(answerWatchdog);answerWatchdog=null;} }
    if (changes.effectifState) { state = changes.effectifState.newValue || {}; renderOverlay(); syncCallMicrophoneReminder(); }
    if (changes.effectifPlatformMirror) { platformMirror = changes.effectifPlatformMirror.newValue || {}; renderOverlay(); }
    if (changes.effectifCallEarnings) { activeCallEarnings = changes.effectifCallEarnings.newValue || {}; renderOverlay(); }
    if (changes.effectifConfig) {
      var oldConfig = changes.effectifConfig.oldValue || {};
      var newConfig = changes.effectifConfig.newValue || {};
      var configKeys = Object.keys(Object.assign({}, oldConfig, newConfig));
      var globalOverlayOnly = configKeys.indexOf("overlaysGlobalEnabled") >= 0 && configKeys.every(function (key) {
        return key === "overlaysGlobalEnabled" || JSON.stringify(oldConfig[key]) === JSON.stringify(newConfig[key]);
      });
      if (globalOverlayOnly) {
        config = Object.assign({}, config, newConfig);
        if (isTarget() && earningsOverlayEnabled()) startOverlayActivationWatchdog("global-overlays-enabled");
        else stopOverlayActivationWatchdog(!earningsOverlayEnabled() ? (config.overlaysGlobalEnabled === false ? "global-overlays-hidden" : "preference-disabled") : "host-mismatch");
        renderOverlay();
        syncCallMicrophoneReminder();
      } else { apply(newConfig); }
    }
  });
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (message && message.type === "SIGNAL_PRESENCE_REVOKED" && sender && sender.id === chrome.runtime.id) {
      revokedAuthorizationRequestId = String(message.requestId || "");
      if (message.disarmed !== false && (message.armIdentity ? message.armIdentity===presenceState.armIdentity : Number(message.generation) >= Number(presenceState.generation || 0))) {
        if(typeof presenceStateRevision==="number")presenceStateRevision++;
        presenceState = Object.assign({}, presenceState, { armed: false, armIdentity:null, generation: Number(message.generation), reason: message.reason });
      }
      return false;
    }
     if (message && message.type === "EFFECTIF_SCREENSHOT_PREPARE") {
       screenshotOverlayInProgress=true;
       if (overlayHost && overlayHost.isConnected) {
         screenshotOverlayPreviousVisibility=overlayHost.style.visibility;
         setCallOverlayPlacement(overlayHost,null,"privacy");
       }
       if (sendResponse) sendResponse({ok:true,hidden:!!(overlayHost&&overlayHost.isConnected)});
       return true;
     }
     if (message && message.type === "EFFECTIF_SCREENSHOT_RESTORE") {
       screenshotOverlayPreviousVisibility=null;
       screenshotOverlayInProgress=false;callPlacementKey=null;
       requestCallOverlayPlacement();
       if (sendResponse) sendResponse({ok:true});
       return true;
     }
    if (message && message.type === "EFFECTIF_HOTLOAD_REPLACE") {
      deactivateForHotload(message.reason || "hotload-replace");
      if (sendResponse) sendResponse({ ok: true, reason: "deactivated-for-hotload" });
      return true;
    }
    if (message && message.type === "SIGNAL_MAIN_MICROPHONE_SET") {
      requestMainMicrophoneMute(!!message.muted,message.source||message.reason||"background",message.allowEmpty===true).then(function(result){if(sendResponse)sendResponse(result);}).catch(function(error){if(sendResponse)sendResponse({ok:false,muted:!!message.muted,verified:false,error:String(error)});});
      return true;
    }
    if (message && message.type === "SIGNAL_MAIN_MICROPHONE_PROBE") {
      requestMainMicrophoneProbe(message.source||message.reason||"background-probe").then(function(result){if(sendResponse)sendResponse(result);}).catch(function(error){if(sendResponse)sendResponse({ok:false,muted:false,verified:false,error:String(error)});});
      return true;
    }
    if (message && message.type === "EFFECTIF_REQUEST_PLATFORM_SNAPSHOT") {
      capturePlatformMirror("popup-sync", true);
      portalStructureSnapshot("popup-sync", true);
      return false;
    }
    if (message && message.type === "EFFECTIF_PLATFORM_SCREENSHOT_PRIVACY_MASK") {
      var maskId = "__SIGNAL_INTERPRETER_SCREENSHOT_PRIVACY_MASK__";
      var mask = document.getElementById(maskId);
      var enabled = !!message.enabled;
      if (enabled) {
        if (mask) mask.remove();
        mask = document.createElement("div");
        mask.id = maskId;
        mask.setAttribute("aria-hidden", "true");
        mask.style.cssText = "position:fixed;z-index:2147483646;left:0;right:0;top:92px;bottom:124px;background:#111;pointer-events:none;";
        (document.documentElement || document.body).appendChild(mask);
      } else if (mask) {
        mask.remove();
      }
      var applied = !!document.getElementById(maskId);
      if (sendResponse) sendResponse({ ok: true, enabled: applied, requested: enabled });
      return true;
    }
    if (message && message.type === "EFFECTIF_REFRESH_OVERLAY") {
      if (message.callId && currentCallId() === message.callId) {
        emit("EARNINGS_OVERLAY_REFRESHED", { callId: message.callId, reason: message.reason || "background-request" });
        requestOverlayExchangeRate("call-answered");
        requestOverlayEarnings("today");
        requestOverlayEarnings("currentMonth");
        requestOverlayChart("currentMonth");
        if (overlayPeriod === "previousMonth") requestOverlayEarnings("previousMonth");
        if (overlayPeriod === "year") requestOverlayChart("year");
        reconcileOverlayDateRollover();
        renderOverlay();
        if (sendResponse) sendResponse({ ok: true, callId: message.callId });
        return true;
      }
      if (sendResponse) sendResponse({ ok: false, error: "La pestaña ya no está en la llamada indicada" });
      return true;
    }
    return false;
  });
  document.addEventListener("click", function (event) {
    var button = event.target && event.target.closest ? event.target.closest("button") : null;
    if (button && /^End call$/i.test(normalized(button.getAttribute("aria-label") || button.textContent))) {
      var callId = currentCallId();
      var platformSeconds = parsePlatformSeconds();
      lastCallEndMeasurement = {
        callId: callId,
        clickedAt: iso(),
        platformSeconds: Number.isFinite(platformSeconds) ? platformSeconds : null
      };
      emit("CALL_END_CLICKED", {
        callId: callId,
        platformSeconds: Number.isFinite(platformSeconds) ? platformSeconds : null,
        signal: "platform-end-call"
      });
    }
  }, true);
  runtimeMarker.prewarmProbe = function () {
    return { observerActive: !!observer && runtimeMarker.active === true, ready: autoAnswerReadiness().ready === true };
  };
  scheduleReadinessHeartbeat();
  emitAutoAnswerReadiness("initial-route");
  installNavigationObservers();
  window.addEventListener("pagehide", function () {
    stopOverlayActivationWatchdog("pagehide");
    if (readinessTimer) { clearInterval(readinessTimer); readinessTimer = null; }
    var activeCallId = currentCallId();
    if (activeCallId) {
      emit("CALL_ROUTE_ENDED", {
        callId: activeCallId, platformSeconds: null, reason: "pagehide", endSignal: "pagehide-fallback"
      });
    }
    emitIntegrity("pagehide");
    emit("PLATFORM_SESSION_ENDED", { reason: "pagehide" });
    if (mediaTimer) clearInterval(mediaTimer);
    if (integrityTimer) clearInterval(integrityTimer);
    stopOverlay();
    if (telemetryTimer) clearInterval(telemetryTimer);
    performanceSnapshot("pagehide");
    stop("pagehide");
  });
})();