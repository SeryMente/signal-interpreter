import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const expectedVersion = "0.10.56";
const readText = (p) => readFileSync(resolve(root, p), "utf8");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex").toUpperCase();
const manifest = JSON.parse(readText("manifest.json"));
const installer = readText("INSTALAR.ps1");
const probar = readText("PROBAR.ps1");
const inventory = JSON.parse(readText("payload-sha256.json"));
const entries = Array.isArray(inventory) ? inventory : inventory.files;

assert.equal(manifest.name, "Signal Interpreter");
assert.equal(manifest.version, expectedVersion, "manifest version is not the package version");
assert.ok(!manifest.permissions.includes("contentSettings"), "notification gate must not request contentSettings");
assert.ok(probar.includes("$manifest.version -ne '0.10.56'"), "PROBAR.ps1 and manifest versions differ");
assert.ok(Array.isArray(entries) && entries.length >= 50, "payload inventory is empty or unexpectedly small");
assert.ok(installer.includes("'"+expectedVersion+"'"), "installer and manifest versions differ");

const keyDigest = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest().subarray(0, 16);
const extensionId = Array.from(keyDigest, (byte) =>
  String.fromCharCode(97 + (byte >> 4), 97 + (byte & 15))).join("");
assert.equal(extensionId, "ldpbjhobnfgmhdoehehdmnbhhjckebmj", "Chrome extension identity changed");

const seen = new Set();
const digestMismatches = [];
for (const entry of entries) {
  assert.ok(entry && typeof entry.path === "string" && typeof entry.sha256 === "string", "malformed inventory entry");
  assert.match(entry.sha256, /^[A-F0-9]{64}$/i, "malformed SHA-256: " + entry.path);
  assert.ok(!isAbsolute(entry.path) && !entry.path.split(/[\\/]/).includes(".."), "unsafe path: " + entry.path);
  const full = resolve(root, entry.path);
  const rel = relative(root, full);
  assert.ok(rel && rel !== ".." && !rel.startsWith(".." + sep), "path escapes package root: " + entry.path);
  assert.ok(!seen.has(entry.path.toLowerCase()), "duplicate inventory path: " + entry.path);
  seen.add(entry.path.toLowerCase());
  assert.ok(existsSync(full), "missing payload file: " + entry.path);
  const actualDigest = sha256(readFileSync(full));
  console.log("PAYLOAD_SHA256 " + entry.path + " actual=" + actualDigest + " expected=" + entry.sha256.toUpperCase());
  if (actualDigest !== entry.sha256.toUpperCase()) {
    digestMismatches.push({ path: entry.path, actual: actualDigest, expected: entry.sha256.toUpperCase() });
  }
}
assert.deepEqual(digestMismatches, [], "payload SHA-256 mismatches: " + JSON.stringify(digestMismatches));

const commands = manifest.commands || {};
assert.ok(commands["toggle-global-overlays"], "global overlays keyboard command is absent");
assert.equal(commands["toggle-global-overlays"].suggested_key.default, "Ctrl+Shift+8");
const popup = readText("extension/ui/popup.html");
const popupJs = readText("extension/ui/popup.js");
const background = readText("extension/background.js");
const earnings = readText("extension/content.js");
const captions = readText("extension/live-caption-overlay.js");
const micPreflight = readText("extension/ui/microphone-preflight.js");
assert.ok(popup.includes('id="micPreflightStart"') && popup.includes('id="micPreflightStop"'), "local microphone preflight controls are absent");
assert.ok(popup.includes('src="microphone-preflight.js"'), "local microphone preflight script is not loaded");
assert.ok(micPreflight.includes("MAX_TEST_DURATION_MS = 15000") && micPreflight.includes("track.stop()"), "local preflight does not auto-release the mic");
assert.ok(popup.includes('id="overlaysGlobalEnabled"'), "global overlay switch is absent from popup");
assert.ok(popup.includes('id="overlayShortcutStatus"'), "global shortcut status is absent from popup");
assert.ok(popupJs.includes('save({ overlaysGlobalEnabled: this.checked })'), "global toggle is not persisted");
assert.ok(popupJs.includes('renderOverlayShortcut'), "global shortcut assignment is not surfaced");
assert.ok(background.includes('command === "toggle-global-overlays"'), "background does not handle overlay shortcut");
assert.ok(background.includes("config.overlaysGlobalEnabled = config.overlaysGlobalEnabled === false"), "shortcut does not invert global state");
assert.ok(earnings.includes("existingRuntimeMarker.dispose") && earnings.includes("if (!runtimeMarker.active) return;"), "earnings overlay hotload disposal guard is absent");
assert.ok(earnings.includes('document.querySelectorAll("#signal-interpreter-earnings-overlay")'), "stale earnings overlays are not removed");
assert.ok(captions.includes("previousOverlayRuntime.dispose") && captions.includes("function disposeOverlay"), "caption overlay hotload disposal is absent");
assert.ok(captions.includes("config.overlaysGlobalEnabled !== false"), "caption overlay does not honor the global visibility switch");
assert.ok(installer.includes("ConvertFrom-Json -InputObject $inventoryText"), "installer is not parsing inventory explicitly");
assert.ok(installer.includes("$inventory -is [System.Array]"), "installer does not support legacy array inventories");
assert.ok(installer.includes("signal-interpreter-payload-sha256/v1"), "installer does not validate the current inventory schema");
assert.ok(existsSync(resolve(root, "PREPARAR-Y-CARGAR.cmd")), "one-step preparation command is missing");
assert.ok(existsSync(resolve(root, "tools/probe-caption-host.ps1")), "native host protocol probe is missing");

const quickWidget = readText("extension/quick-autoanswer-widget.js");
assert.ok(manifest.version_name && manifest.version_name.startsWith("0.10.56-local-"), "local build timestamp is missing");
assert.ok(manifest.content_scripts.some((entry) => (entry.js || []).includes("extension/quick-autoanswer-widget.js") && (entry.matches || []).includes("https://app.cloudinterpreter.com/*")), "quick Auto-Answer widget content script is missing");
assert.equal(manifest.content_scripts.filter((entry) => (entry.js || []).includes("extension/quick-autoanswer-widget.js")).length, 1, "quick widget must be registered exactly once");
assert.ok(popup.includes("showQuickAutoAnswerWidget") && popupJs.includes("quickAutoAnswerWidgetEnabled"), "popup widget visibility preference is missing");
assert.ok(quickWidget.includes("ALLOWED_ROUTE") && quickWidget.includes("SIGNAL_PROFILE_WIDGET_STATUS"), "quick widget route gate or status bridge is missing");
assert.ok(quickWidget.includes("SIGNAL_PROFILE_WIDGET_FORCE_REMOVE") && background.includes("broadcastQuickWidgetRemoval"), "call-route removal broadcast is missing");
assert.ok(quickWidget.includes("ROUTE_POLL_MS = 200") && quickWidget.includes("POLL_MS = 1000"), "quick widget safety poll cadence is missing");
assert.ok(existsSync(resolve(root, "tools/quick-autoanswer-widget-test.mjs")), "quick widget regression test is missing");
const localVersionWatcher = readText("extension/local-version-watcher.js");
assert.ok(manifest.version_name && manifest.version_name.startsWith("0.10.56-local-"), "local build timestamp is missing");
assert.ok(manifest.content_scripts.some((entry) => (entry.js || []).includes("extension/local-version-watcher.js")), "local version watcher is not registered");
assert.ok(manifest.web_accessible_resources.some((entry) => (entry.resources || []).includes("manifest.json") && (entry.matches || []).includes("https://app.cloudinterpreter.com/*")), "manifest.json is not narrowly exposed to Cloud Interpreter for content-script fetch");
assert.ok(localVersionWatcher.includes("setInterval(checkDiskVersion, POLL_INTERVAL_MS)") && localVersionWatcher.includes("var POLL_INTERVAL_MS = 3000"), "watcher is not polling every three seconds");
assert.ok(localVersionWatcher.includes("var RELOAD_NOTICE_MS = 1500"), "reload notice delay is not 1.5 seconds");
assert.ok(localVersionWatcher.includes("no-store") && localVersionWatcher.includes("manifest.json?_t="), "watcher is not fetching the uncached local manifest");
assert.ok(localVersionWatcher.includes("currentCallId() !== null") && localVersionWatcher.includes("SIGNAL_LOCAL_VERSION_WATCHER_COMMIT"), "watcher does not defer on a local call route");
assert.ok(background.includes("runningIsOlder"), "old service worker must preserve the pending reload intent");
assert.ok(background.includes("getLocalVersionWatcherCallStatus") && background.includes("chrome.tabs.query({})") && background.includes("tab.pendingUrl"), "worker is not checking every tab for active calls");
assert.ok(background.includes("state.pendingCall") && background.includes("state.pendingCallEnd") && background.includes("lease.phase"), "worker is not fail-closed on pending or active call state");
assert.ok(background.includes("chrome.storage.session") && background.includes("LOCAL_VERSION_WATCHER_LOCK_KEY"), "single-tab reload lock is missing");
assert.ok(background.includes("chrome.runtime.reload()") && background.includes("chrome.tabs.reload"), "extension and originating tab reload path is incomplete");
assert.ok(existsSync(resolve(root, "tools/local-version-watcher-test.mjs")), "local version watcher regression test is missing");
const presenceGuard = readText("extension/presence-guard.js");
const contentRuntime = readText("extension/content.js");
const micGuard = readText("extension/mic-guard-main.js");
const liveReader = readText("extension/ui/live.js");
const liveHtml = readText("extension/ui/live.html");
const liveCss = readText("extension/ui/live.css");
assert.ok(background.includes('blue: "#3b82f6"'), "contextual blue indicator is absent");
assert.ok(background.includes("function aggregateCloudActionStatus"), "global Cloud status aggregator is absent");
assert.ok(background.includes('globalStatus==="active"?"blue":globalStatus'), "external blue icon is not gated by Cloud active status");
assert.ok(background.includes("fail-closed-on-unmute-verification-error"), "microphone unmute error is not fail-closed");
assert.ok(background.includes("function nextMicrophoneToggleMuted(state)"), "pre-call manual toggle intent is missing");
assert.equal((background.match(/var desired = nextMicrophoneToggleMuted\(state\);/g) || []).length, 2, "both toggle queue paths must share the same state transition");
assert.ok(background.includes("EXTENSION_MICROPHONE_PRECALL_INTENT_SAVED"), "pre-call intent persistence is missing");
assert.ok(background.includes("outputMuted:true"), "pre-call output must remain muted");
assert.ok(background.includes('setExtensionMicrophoneMuted(true, "call-start-safe")'), "new calls must begin with an explicit mute");
assert.ok(!background.includes('setExtensionMicrophoneMuted(false, "call-accepted")'), "call acceptance must not auto-unmute");
assert.ok(existsSync(resolve(root, "tools/microphone-global-toggle-test.mjs")), "global microphone toggle regression test is missing");
assert.ok(background.includes("CALL_START_MICROPHONE_MUTED"), "call-start mute verification is missing");
assert.ok(background.includes("function withMicrophoneTimeout(promise, timeoutMs, fallback)"), "microphone message deadline is missing");
assert.ok(background.includes("1000,"), "content message must have a finite response timeout");
assert.ok(popupJs.includes("},12000);"), "popup toggle watchdog is missing");
assert.ok(background.includes("signalPlatformAvailability"), "last verified platform availability must drive post-call microphone state");
assert.ok(background.includes("availabilityMicrophoneMuted(platformAvailability)"), "ONLINE/OFFLINE post-call microphone policy is missing");
assert.ok(background.includes("restoreMuted===false"), "OFFLINE must explicitly restore the microphone ON after a call");
assert.ok(micGuard.includes("var state = old || {"), "main-world shared guard state is missing");
assert.ok(micGuard.includes("function isMuted() { return state.muted === true; }"), "main-world wrappers do not read shared mute state");
assert.ok(micGuard.includes("function emergencyRelease(reason)"), "independent emergency microphone release is missing");
assert.ok(micGuard.includes("restorePatches()"), "emergency release does not restore WebRTC prototype patches");
assert.ok(micGuard.includes('event.code !== EMERGENCY_KEY'), "emergency keyboard release chord is missing");
assert.ok(background.includes("async function ensureMainMicrophoneGuards(tabId)"), "all-frame guard discovery is missing");
assert.ok(background.includes("target: { tabId: targetTabId, allFrames: true }"), "microphone commands do not target all frames");
assert.ok(background.includes("No se encontró ninguna pista WebRTC saliente"), "active-call unmute does not require an outgoing track");
assert.ok(existsSync(resolve(root, "tools/microphone-guard-test.mjs")), "main microphone guard regression test is missing");
assert.ok(existsSync(resolve(root, "tools/microphone-frame-routing-test.mjs")), "all-frame microphone regression test is missing");
assert.ok(existsSync(resolve(root, "tools/microphone-legacy-hotload-test.mjs")), "legacy microphone hotload regression test is missing");
assert.ok(presenceGuard.includes("signalPresenceGuardSession") && presenceGuard.includes("Promise.all(["), "presence continuity/parallel authorization is missing");
assert.ok(contentRuntime.includes("postAuthorizationRevalidationFailureCodes") && contentRuntime.includes("revalidationFailureCodes.length > 0"), "pre-click authorization revalidation is missing");
assert.ok(contentRuntime.includes("takeHotGrantForAttempt") && contentRuntime.includes("SIGNAL_PRESENCE_HOT_GRANT_CONSUME"), "synchronous hot-grant path is missing");
assert.ok(contentRuntime.includes("NotificationApi.requestPermission") && contentRuntime.includes("Activar notificaciones"), "mandatory notification gate is missing");
assert.ok(presenceGuard.includes("SIGNAL_PRESENCE_PREPARE_HOT_GRANT") && presenceGuard.includes("SIGNAL_PRESENCE_HOT_GRANT_CONSUME"), "worker-owned hot-grant lifecycle is missing");
assert.ok(contentRuntime.includes("AUTO-ANSWER DESARMADO"), "visible disarm warning is missing");
assert.ok(background.includes("live-console-sender-required") && background.includes("captionHistory:captionHistory"), "protected native caption history hydration is missing");
assert.ok(background.includes('chrome.tabs.create({url:targetUrl,active:true})'), "live reader is not opened in a normal reusable tab");
assert.ok(liveReader.includes("reader-fullwidth") && liveReader.includes("captionHistory"), "full-width caption reader hydration is missing");
assert.ok(liveHtml.includes('id="toggleTools"') && liveCss.includes("body.reader-fullwidth main"), "full-width tools toggle is missing");

const registration = readText("extension/native/register-caption-host.ps1");
const match = registration.match(/ExpectedSha256\s*=\s*"([a-f0-9]{64})"/i);
assert.ok(match, "native host expected SHA-256 is missing");
const embeddedExe = Buffer.from(readText("extension/native/SignalInterpreter.CaptionHost.exe.b64").trim(), "base64");
assert.equal(sha256(embeddedExe), match[1].toUpperCase(), "embedded native host executable hash mismatch");

console.log("PASS: package inventory and SHA-256 (" + entries.length + " files)");
console.log("PASS: manifest identity/version and native host binary hash");
console.log("PASS: global overlay switch/shortcut and hotload-disposal guards");
console.log("PASS: installer inventory schema compatibility (static contract)");
console.log("NOTE: this test does not exercise Chrome or a live call.");


const tabAudioPreflight = readText("extension/ui/tab-audio-preflight.js");
assert.ok(popup.includes('id="tabAudioPreflightStart"') && popup.includes('id="tabAudioPreflightHeard"'), "tab audio preflight controls are absent");
assert.ok(popup.includes('src="tab-audio-preflight.js"'), "tab audio preflight script is not loaded");
assert.ok(manifest.permissions.includes("tabCapture"), "tabCapture permission is absent");
assert.ok(tabAudioPreflight.includes("gain.connect(context.destination)"), "captured tab audio is not returned to the output");
assert.ok(!tabAudioPreflight.includes("getUserMedia"), "tab audio preflight must not request microphone access");
assert.ok(!tabAudioPreflight.includes("fetch("), "tab audio preflight must not transmit audio");
assert.ok(existsSync(resolve(root, "tools/tab-audio-preflight-test.mjs")), "tab audio preflight regression test is missing");
console.log("PASS: pre-call tab audio capture, local tone reinjection and user audibility confirmation (static contract)");


const actionRouter = readText("extension/action-router.js");
const dashboardNavigation = readText("extension/ui/dashboard-navigation.js");
const popupHtml = readText("extension/ui/popup.html");
assert.equal(manifest.background.service_worker, "extension/action-router.js", "tab action router is not the active MV3 service worker");
assert.equal(Object.hasOwn(manifest.action, "default_popup"), false, "extension icon still opens a popup instead of a tab");
assert.ok(manifest.permissions.includes("tabs"), "tabs permission is required to focus/reuse the dashboard");
assert.ok(actionRouter.includes('importScripts("background.js")'), "existing background worker is not preserved/imported");
assert.ok(actionRouter.includes("chrome.action.onClicked.addListener"), "extension action click handler is missing");
assert.ok(actionRouter.includes("chrome.tabs.query({})") && actionRouter.includes("chrome.tabs.create("), "dashboard create/reuse flow is incomplete");
assert.ok(dashboardNavigation.includes('key: "home"') && dashboardNavigation.includes('key: "audio"') &&
  dashboardNavigation.includes('key: "availability"') && dashboardNavigation.includes('key: "subtitles"') &&
  dashboardNavigation.includes('key: "activity"') && dashboardNavigation.includes('key: "settings"'),
  "the six dashboard views are incomplete");
assert.ok(popupHtml.indexOf('src="dashboard-navigation.js"') >= 0 &&
  popupHtml.indexOf('src="dashboard-navigation.js"') < popupHtml.indexOf('src="popup.js"'),
  "dashboard navigation must run before the existing UI controller");
assert.ok(existsSync(resolve(root, "tools/action-router-test.mjs")), "action router regression test is missing");
assert.ok(existsSync(resolve(root, "tools/dashboard-navigation-test.mjs")), "dashboard navigation regression test is missing");
console.log("PASS: extension icon opens/reuses a full tabbed dashboard through an isolated MV3 action router");
console.log("PASS: six-tab navigation and the original popup.js controller contract are retained (static contract)");


const protectedBaselineSha256 = {
  "extension/background.js": "F19B6A9721A9C93D38C28CF847FD98D5118A62777F6AD0A75BCB0E0DE813C942",
  "extension/presence-guard.js": "98655284B98B904BE5E0877E1E9E2C0C2580B8C70BE69353D79AC45B9B76D143",
  "extension/quick-autoanswer-widget.js": "FF34219F91CFBEABC8F8C7D25D44E0CC4C4B79178765F85F23B6157041DA8FBE",
  "extension/ui/popup.js": "7EA88557CBB45B478265DEC94B301DBC18D6374DDFDE447070C8B13C3234080E"
};
for (const [path, expectedHash] of Object.entries(protectedBaselineSha256)) {
  assert.equal(sha256(readFileSync(resolve(root, path))), expectedHash,
    "protected operational baseline changed: " + path);
}
console.log("PASS: protected operational baseline unchanged (background, presence guard, quick Auto-Answer widget, popup controller)");
