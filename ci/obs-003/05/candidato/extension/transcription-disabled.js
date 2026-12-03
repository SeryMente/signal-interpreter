(function (root) {
  "use strict";

  var disabledStatus = {
    active: false,
    visible: false,
    connected: false,
    captionFresh: false,
    lastCaptionAgeMs: null,
    reason: "transcription-temporarily-disabled",
    reasonCode: "transcription-temporarily-disabled",
    captureScope: "disabled"
  };

  root.SignalCaptionCore = {
    normalizeText: function (value) { return String(value == null ? "" : value).replace(/\s+/g, " ").trim(); },
    resolveLanguage: function () { return "unknown"; },
    captionRelation: function () { return "different"; },
    mergeCaptionText: function (_previous, next) { return String(next == null ? "" : next); },
    createLatestOnlyDispatcher: function () {
      return {
        enqueue: function () { return Promise.resolve({ ok: false, reasonCode: "transcription-temporarily-disabled" }); },
        clear: function () {}
      };
    }
  };

  root.SignalCaptionBridge = {
    start: function () { return false; },
    stop: function () { return false; },
    isFresh: function () { return false; },
    getStatus: function () { return Object.assign({}, disabledStatus); },
    getContext: function () { return { tabId: null, callId: null }; },
    onCaption: null,
    onSessionEvent: null,
    onStatus: null,
    onError: null
  };

  root.SignalCaptionLab = {
    active: function () { return false; },
    isLabUrl: function () { return false; },
    isSender: function () { return false; },
    context: function () { return { ok: false, enabled: false, captionMode: "disabled", reasonCode: "transcription-temporarily-disabled" }; },
    caption: function () {},
    status: function () {},
    error: function () {},
    handle: function () { return Promise.resolve({ ok: false, reasonCode: "transcription-temporarily-disabled" }); },
    restore: function () { return Promise.resolve(); }
  };
})(typeof self !== "undefined" ? self : globalThis);
