import assert from "node:assert/strict";
import fs from "node:fs";

const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const background = fs.readFileSync("extension/background.js", "utf8");
const offscreen = fs.readFileSync("extension/offscreen.js", "utf8");

assert.equal(manifest.version, "0.10.54");

const scheduler = background.slice(
  background.indexOf("async function scheduleSafeRuntimeReload"),
  background.indexOf("async function ensureMainMicrophoneGuards")
);
assert.ok(scheduler.includes("readHotloadSafetySnapshot"));
assert.ok(scheduler.includes("hotloadSnapshotBlocked"));
assert.ok(scheduler.includes("HOTLOAD_RELOAD_BLOCKED_PROTECTED_CALL_CONTEXT"));
assert.doesNotMatch(scheduler, /allowActiveCall|SignalCaptionBridge|chrome\.tabs\.get/);
assert.doesNotMatch(scheduler, /applying-active-call/);

const coordinator = background.slice(
  background.indexOf("async function coordinateUpdateAvailability"),
  background.indexOf("async function ensureMainMicrophoneGuards")
);
assert.ok(coordinator.includes("HOTLOAD_UPDATE_DEFERRED_PROTECTED_CALL_CONTEXT"));
assert.ok(coordinator.includes("preserve-current-call-and-wait-for-safe-boundary"));
assert.doesNotMatch(coordinator, /reconcilePlatformTelemetry|update-available-active-call/);

const webHotload = background.slice(
  background.indexOf("async function hotloadExistingWebTabs"),
  background.indexOf("async function hotloadExistingCloudTabs")
);
assert.ok(webHotload.includes("readHotloadSafetySnapshot"));
assert.ok(webHotload.includes("hotloadSnapshotBlocked"));
assert.ok(webHotload.includes("isCloudCallUrl"));

const cloudHotload = background.slice(
  background.indexOf("async function hotloadExistingCloudTabs"),
  background.indexOf("async function recoverAfterRuntimeBoundary")
);
assert.ok(cloudHotload.includes("isQuickWidgetProfileRouteUrl"));
assert.ok(cloudHotload.includes('files: ["quick-autoanswer-widget.js"]'));
assert.ok(cloudHotload.includes("call-route-present"));
assert.ok(cloudHotload.includes("no-microphone-command"));
assert.ok(cloudHotload.includes("await ensureMainMicrophoneGuards(tabId)"), "safe pre-call profile hotload must preserve the MAIN microphone guard");
assert.doesNotMatch(cloudHotload, /SIGNAL_MAIN_MICROPHONE_SET|files: \["content\.js"\]/);
assert.ok(background.includes('applyPendingHotloadAfterCall("cloud-safe-route-observed")'), "deferred updates must release only after the platform leaves /call");

const recovery = background.slice(
  background.indexOf("async function recoverAfterRuntimeBoundary"),
  background.indexOf("function uid()")
);
assert.ok(recovery.includes("HOTLOAD_RUNTIME_BOUNDARY_RECOVERY_DEFERRED"));
assert.doesNotMatch(recovery, /runExtensionScript|SignalCaptionBridge\.start|SIGNAL_MAIN_MICROPHONE_SET/);

const installed = background.slice(
  background.indexOf("chrome.runtime.onInstalled.addListener"),
  background.indexOf("chrome.runtime.onStartup.addListener")
);
assert.ok(installed.includes("HOTLOAD_INSTALL_BOUNDARY_PROTECTED_CALL_DEFERRED"));
assert.doesNotMatch(installed, /recoverAfterRuntimeBoundary\("onInstalled-active-call"\)|hotloadExistingCloudTabs\("onInstalled-active-call"\)/);

assert.ok(background.includes("function hasPendingCallContext(state)"));
assert.ok(background.includes("function hasProtectedCallContext(state)"));
assert.ok(background.includes("transcriptionAvailable: false"));
assert.ok(background.includes("transcriptionEnabled: false"));
assert.ok(background.includes('reason: "transcription-temporarily-disabled"'));
assert.ok(offscreen.includes("running:false"));
assert.equal(/getUserMedia|MediaRecorder|createMediaStreamSource/.test(offscreen), false);

console.log("HOTLOAD_DURING_ACTIVE_OR_PENDING_CALL_TEST=PASS");
console.log("Update deferral, no /call page reinjection, no mic commands, and profile-only safe hotload verified.");
