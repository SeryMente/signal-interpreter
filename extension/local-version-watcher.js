(function () {
  "use strict";

  var RUNNING_VERSION = String(chrome.runtime.getManifest().version || "");
  var RUNNING_BUILD_STAMP = String(chrome.runtime.getManifest().version_name || "");
  var RUNNING_MANIFEST_SHA256 = "EA459A421E2C64BF0045D99532841CFF5AB1D103065237DC53AEDC201F1C8086";
  var WATCHER_MARKER = "__SIGNAL_INTERPRETER_LOCAL_VERSION_WATCHER__";
  var POLL_INTERVAL_MS = 3000;
  var RELOAD_NOTICE_MS = 1500;

  if (window[WATCHER_MARKER] && window[WATCHER_MARKER].active) return;
  var watcher = { active: true, startedAt: Date.now() };
  window[WATCHER_MARKER] = watcher;

  var timer = null;
  var reloadTimer = null;
  var checking = false;
  var reloadPending = false;
  var banner = null;
  var baselineEtag = null;
  var baselineLastModified = null;
  var disposed = false;

  function currentCallId() {
    var match = location.pathname.match(/^\/call\/([^/?#]+)\/?$/);
    return match ? match[1] : null;
  }

  function sha256Hex(buffer) {
    return crypto.subtle.digest("SHA-256", buffer).then(function (digest) {
      return Array.from(new Uint8Array(digest)).map(function (byte) {
        return byte.toString(16).padStart(2, "0");
      }).join("").toUpperCase();
    });
  }

  function showBanner(version) {
    if (banner && banner.isConnected) return;
    banner = document.createElement("div");
    banner.id = "signal-interpreter-local-version-banner";
    banner.setAttribute("role", "alert");
    banner.setAttribute("aria-live", "assertive");
    banner.textContent = "Nueva version detectada en la carpeta (v" + version + "). Recargando extension...";
    banner.style.cssText = [
      "position:fixed", "top:12px", "left:50%", "transform:translateX(-50%)",
      "z-index:2147483647", "max-width:calc(100vw - 24px)", "padding:12px 18px",
      "border:1px solid #d7b65b", "border-radius:8px", "background:#151515",
      "color:#f5e6b7", "font:600 14px/1.45 system-ui,sans-serif",
      "box-shadow:0 6px 28px rgba(0,0,0,.55)", "pointer-events:none",
      "text-align:center"
    ].join(";");
    (document.documentElement || document.body).appendChild(banner);
  }

  function removeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function dispose() {
    disposed = true;
    watcher.active = false;
    if (timer !== null) clearInterval(timer);
    if (reloadTimer !== null) clearTimeout(reloadTimer);
    removeBanner();
    window.removeEventListener("pagehide", dispose);
  }

  function send(message) {
    return chrome.runtime.sendMessage(message).catch(function () { return null; });
  }

  async function checkDiskVersion() {
    if (disposed || checking || reloadPending || currentCallId() !== null) return;
    checking = true;
    try {
      var response = await fetch(chrome.runtime.getURL('manifest.json?_t=' + Date.now()), { cache: 'no-store' });
      if (!response || !response.ok) return;
      var etag = String(response.headers.get("etag") || "");
      var lastModified = String(response.headers.get("last-modified") || "");
      var raw = await response.arrayBuffer();
      var diskHash = await sha256Hex(raw);
      var manifestText = new TextDecoder("utf-8").decode(raw);
      var diskManifest = JSON.parse(manifestText);
      if (baselineEtag === null) baselineEtag = etag;
      if (baselineLastModified === null) baselineLastModified = lastModified;

      var diskVersion = String(diskManifest.version || "");
      var diskBuildStamp = String(diskManifest.version_name || "");
      var changed = diskVersion !== RUNNING_VERSION ||
        diskBuildStamp !== RUNNING_BUILD_STAMP ||
        diskHash !== RUNNING_MANIFEST_SHA256 ||
        (baselineEtag && etag && etag !== baselineEtag) ||
        (baselineLastModified && lastModified && lastModified !== baselineLastModified);
      if (!changed) return;

      var approval = await send({
        type: "SIGNAL_LOCAL_VERSION_WATCHER_CHECK",
        diskVersion: diskVersion,
        diskBuildStamp: diskBuildStamp,
        diskManifestSha256: diskHash
      });
      if (disposed || !approval || approval.ok !== true || approval.accepted !== true || !approval.token) return;

      reloadPending = true;
      showBanner(diskVersion);
      reloadTimer = setTimeout(async function () {
        reloadTimer = null;
        if (disposed) return;
        var committed = await send({
          type: "SIGNAL_LOCAL_VERSION_WATCHER_COMMIT",
          diskVersion: diskVersion,
          token: approval.token
        });
        if (committed && committed.ok === true && committed.reloadScheduled === true) return;
        reloadPending = false;
        removeBanner();
      }, RELOAD_NOTICE_MS);
    } catch (_) {
      // Fail closed: an invalid or unavailable disk manifest never triggers reload.
    } finally {
      checking = false;
    }
  }

  window.addEventListener("pagehide", dispose, { once: true });
  timer = setInterval(checkDiskVersion, POLL_INTERVAL_MS);
  checkDiskVersion();
})();
