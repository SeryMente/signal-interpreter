"use strict";

importScripts("background.js");

(function registerDashboardAction() {
  var DASHBOARD_URL = chrome.runtime.getURL("extension/ui/popup.html");
  var openingPromise = null;

  function isDashboardTab(tab) {
    if (!tab) return false;
    var candidates = [tab.url, tab.pendingUrl];
    for (var i = 0; i < candidates.length; i += 1) {
      var value = candidates[i];
      if (typeof value !== "string") continue;
      if (value === DASHBOARD_URL || value.split("#")[0] === DASHBOARD_URL) return true;
    }
    return false;
  }

  async function openOrFocusDashboard(sourceTab) {
    if (openingPromise) return openingPromise;

    openingPromise = (async function () {
      var tabs = [];
      try { tabs = await chrome.tabs.query({}); } catch (_) {}

      var matches = (tabs || []).filter(isDashboardTab);
      var target = null;
      var sourceWindowId = sourceTab && Number.isInteger(sourceTab.windowId) ? sourceTab.windowId : null;

      if (sourceWindowId !== null) {
        target = matches.find(function (tab) { return tab.windowId === sourceWindowId; }) || null;
      }
      if (!target) target = matches.find(function (tab) { return tab.active === true; }) || matches[0] || null;

      if (target && Number.isInteger(target.id)) {
        if (Number.isInteger(target.windowId) && chrome.windows && typeof chrome.windows.update === "function") {
          try { await chrome.windows.update(target.windowId, { focused: true }); } catch (_) {}
        }
        return chrome.tabs.update(target.id, { active: true });
      }

      return chrome.tabs.create({ url: DASHBOARD_URL, active: true });
    })();

    try {
      return await openingPromise;
    } finally {
      openingPromise = null;
    }
  }

  chrome.action.onClicked.addListener(function (sourceTab) {
    return openOrFocusDashboard(sourceTab).catch(function (error) {
      console.error("[Signal Interpreter] No se pudo abrir el centro de control.", error);
      return null;
    });
  });
})();
