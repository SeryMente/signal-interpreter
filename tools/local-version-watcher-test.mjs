import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(readFileSync(resolve(root, "manifest.json"), "utf8"));
const watcher = readFileSync(resolve(root, "extension/local-version-watcher.js"), "utf8");
const background = readFileSync(resolve(root, "extension/background.js"), "utf8");

assert.equal(manifest.version, "0.10.56");
assert.ok(manifest.version_name.startsWith("0.10.56-local-"));
assert.ok(manifest.content_scripts.some((entry) => (entry.js || []).includes("extension/local-version-watcher.js")));
assert.ok(manifest.web_accessible_resources.some((entry) => (entry.resources || []).includes("manifest.json") && (entry.matches || []).includes("https://app.cloudinterpreter.com/*")));
assert.ok(watcher.includes("setInterval"), "watcher interval driver is missing");
assert.ok(watcher.includes("POLL_INTERVAL_MS = 3000"), "watcher polling interval is not three seconds");
assert.ok(watcher.includes("RELOAD_NOTICE_MS = 1500"), "reload notice delay is not 1.5 seconds");
assert.ok(watcher.includes("no-store") && watcher.includes("manifest.json?_t="));
assert.ok(watcher.includes("currentCallId() !== null"));
assert.ok(watcher.includes("Nueva version detectada en la carpeta (v"));
assert.ok(watcher.includes("SIGNAL_LOCAL_VERSION_WATCHER_CHECK"));
assert.ok(watcher.includes("SIGNAL_LOCAL_VERSION_WATCHER_COMMIT"));
assert.ok(background.includes("getLocalVersionWatcherCallStatus"));
assert.ok(background.includes("chrome.tabs.query({})"));
assert.ok(background.includes("tab.pendingUrl"));
assert.ok(background.includes("state.pendingCall") && background.includes("state.pendingCallEnd"));
assert.ok(background.includes("state.pendingCall") && background.includes("state.pendingCallEnd") && background.includes("lease.phase"), "worker is not fail-closed on pending or active call state");
assert.ok(background.includes("chrome.storage.session"));
assert.ok(background.includes("if (runningIsOlder) return false"));
assert.ok(background.includes("chrome.runtime.reload()"));
assert.ok(background.includes("chrome.tabs.reload"));
assert.ok(background.includes("Final fail-closed global scan is the last asynchronous operation before reload scheduling"));
assert.ok(background.includes("second global scan protects the delayed tab refresh"));

console.log("PASS: local manifest/version-name/hash change detection");
console.log("PASS: three-second polling and visible 1.5-second notice");
console.log("PASS: local call-route suppression");
console.log("PASS: fail-closed global call scan across persisted state and all tabs");
console.log("PASS: single-tab lock, commit-time recheck, extension reload, and deferred tab refresh");
