import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const html = readFileSync("extension/ui/popup.html", "utf8");
const css = readFileSync("extension/ui/popup.css", "utf8");
const navigation = readFileSync("extension/ui/dashboard-navigation.js", "utf8");
const popup = readFileSync("extension/ui/popup.js", "utf8");

assert.equal(manifest.background.service_worker, "extension/action-router.js");
assert.equal(Object.hasOwn(manifest.action, "default_popup"), false);
assert.equal(manifest.version, "0.10.65");
assert.ok(manifest.permissions.includes("tabs"));
assert.equal(manifest.permissions.includes("nativeMessaging"), false);
assert.equal(html.includes('id="openLab"'), false, "Live Caption lab entry must be removed");
assert.equal(html.includes('id="captionOverlayEnabled"'), false, "old subtitles control must be removed");
assert.equal(html.includes('id="captionOverlayScope"'), false, "old subtitles scope control must be removed");
assert.equal(html.includes('id="groqModel"'), false, "no transcription engine selector is active");
assert.ok(html.includes("transcription-card"));
assert.ok(html.includes('id="transcriptionStatus"'));
assert.ok(html.includes('id="quickAutoAnswerWidgetEnabled"'));
assert.ok(html.includes("Mostrar ambos overlays"));
assert.ok(html.includes("Control flotante de Auto-Answer"));
assert.ok(popup.includes("quickAutoAnswerWidgetEnabled: true"));
assert.ok(popup.includes("overlayEnabled: true"), "global restore must restore both individual overlays");
assert.ok(popup.includes("Desactivada temporalmente"), "transcription must be explicitly disabled");

const requiredIds = [
  "micToggle", "micToggleLabel", "micToggleMeta", "micStatus",
  "micShortcutStatus", "overlayShortcutStatus", "tabAudioPreflightBadge",
  "tabAudioPreflightStatus", "tabAudioPreflightMeter", "tabAudioPreflightLevel",
  "tabAudioPreflightStart", "tabAudioPreflightStop", "tabAudioPreflightHeard",
  "tabAudioPreflightNotHeard", "micPreflightBadge", "micPreflightStatus",
  "micPreflightMeter", "micPreflightLevel", "micPreflightStart", "micPreflightStop",
  "enabled", "presenceIdleSeconds", "presenceStatus", "observation",
  "overlaysGlobalEnabled", "overlayEnabled", "quickAutoAnswerWidgetEnabled",
  "transcriptionStatus", "earningLabel", "earningSummary", "callsToday",
  "missedToday", "minutesToday", "exchangeRate", "exchangeMeta",
  "githubSyncStatus", "lastAutomaticPublish", "lastManualPublish",
  "lastModelContextAccess", "openTranscript", "endCall", "telemetryCount",
  "cloudInterpreterUsername", "sound", "volume", "volumeValue",
  "sessionTimer", "onlineTimer", "callTimer", "syncOfficial",
  "officialSummary", "officialData", "refresh", "telemetryMeta",
  "networkTelemetryEnabled", "performanceTelemetryEnabled",
  "interactionTelemetryEnabled", "telemetryRetentionDays",
  "telemetryMaxEvents", "telemetryHeartbeatSeconds", "githubAuthInfo",
  "export", "last", "status"
];
for (const id of requiredIds) {
  assert.match(html, new RegExp("\\bid=\"" + id + "\""), "missing control id: " + id);
}

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(ids.length, new Set(ids).size, "baseline HTML contains duplicate IDs");
assert.ok(html.indexOf('src="dashboard-navigation.js"') < html.indexOf('src="popup.js"'),
  "navigation must build the tab DOM before the existing controller binds events");

for (const key of ["home", "audio", "availability", "transcription", "overlays", "activity", "settings"]) {
  assert.ok(navigation.includes('key: "' + key + '"'), "missing dashboard section: " + key);
}
for (const token of ['role", "tablist"', 'role", "tab"', 'role", "tabpanel"',
  "aria-selected", "ArrowDown", "ArrowUp", "Home", "End", "data-view-target"]) {
  assert.ok(navigation.includes(token), "missing accessible navigation behavior: " + token);
}
assert.match(css, /@media\s*\(max-width:\s*980px\)/);
assert.match(css, /@media\s*\(max-width:\s*600px\)/);
assert.match(css, /prefers-reduced-motion/);
assert.match(css, /:focus-visible/);
assert.match(css, /minmax\(0,\s*1fr\)/);
assert.doesNotMatch(css, /body\s*\{[^}]*width:\s*3(?:80|90)px/s);

console.log("DASHBOARD_NAVIGATION_TEST=PASS");
console.log("Seven tabs, preserved functional controls, overlays separated, transcription disabled, keyboard/ARIA, responsive and reduced-motion=PASS");
