import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Git contains historical files that are not in the portable distribution.
const checkout=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
let root=checkout;
if(fs.existsSync(path.join(checkout,".git"))){
  const declared=JSON.parse(fs.readFileSync(path.join(checkout,"payload-sha256.json"),"utf8"));
  root=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP||process.env.TEMP||process.env.TMP||checkout,"si-package-"));
  process.on("exit",()=>fs.rmSync(root,{recursive:true,force:true}));
  const seenPaths=new Set();
  for(const e of declared.files){
    assert.ok(typeof e.path==="string"&&!path.isAbsolute(e.path)&&!e.path.split(/[\\/]/).includes("..")&&!seenPaths.has(e.path.toLowerCase()));
    seenPaths.add(e.path.toLowerCase());
    const src=path.join(checkout,e.path),dest=path.join(root,e.path),data=fs.readFileSync(src);
    assert.equal(createHash("sha256").update(data).digest("hex").toUpperCase(),String(e.sha256).toUpperCase());
    fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,data);
  }
  fs.copyFileSync(path.join(checkout,"payload-sha256.json"),path.join(root,"payload-sha256.json"));
}
const read=(p)=>fs.readFileSync(path.join(root,p),"utf8");
const exists=(p)=>fs.existsSync(path.join(root,p));
const sha=(b)=>createHash("sha256").update(b).digest("hex").toUpperCase();
const manifest=JSON.parse(read("manifest.json"));
const inventory=JSON.parse(read("payload-sha256.json"));
const installer=read("INSTALAR.ps1");
const probar=read("PROBAR.ps1");
const popup=read("extension/ui/popup.html");
const popupJs=read("extension/ui/popup.js");
const nav=read("extension/ui/dashboard-navigation.js");
const background=read("extension/background.js");
const presence=read("extension/presence-guard.js");
const widget=read("extension/quick-autoanswer-widget.js");
const disabled=read("extension/transcription-disabled.js");
const content=read("extension/content.js");
const offscreen=read("extension/offscreen.js");
const micGuard=read("extension/mic-guard-main.js");

assert.equal(manifest.name,"Signal Interpreter");
assert.equal(manifest.version,"0.10.65");
assert.equal(manifest.permissions.includes("nativeMessaging"),false);
assert.equal(manifest.background.service_worker,"extension/action-router.js");
assert.equal(Object.hasOwn(manifest.action,"default_popup"),false);
assert.ok(manifest.permissions.includes("tabs"));
assert.ok(manifest.commands["toggle-global-overlays"]);
assert.equal(manifest.commands["toggle-global-overlays"].suggested_key.default,"Ctrl+Shift+8");

const digest=createHash("sha256").update(Buffer.from(manifest.key,"base64")).digest().subarray(0,16);
const extensionId=Array.from(digest,b=>String.fromCharCode(97+(b>>4),97+(b&15))).join("");
assert.equal(extensionId,"ldpbjhobnfgmhdoehehdmnbhhjckebmj");

assert.equal(inventory.schema,"signal-interpreter-payload-sha256/v1");
assert.ok(Array.isArray(inventory.files)&&inventory.files.length>=50);
const seen=new Set();
for(const entry of inventory.files){
  assert.ok(entry&&typeof entry.path==="string"&&typeof entry.sha256==="string");
  assert.match(entry.sha256,/^[A-Fa-f0-9]{64}$/);
  assert.ok(!path.isAbsolute(entry.path)&&!entry.path.split(/[\\/]/).includes(".."));
  assert.ok(!/\s/.test(entry.path),"inventory path must remain whitespace-free");
  assert.ok(!seen.has(entry.path.toLowerCase()),"duplicate inventory path "+entry.path);
  seen.add(entry.path.toLowerCase());
  const full=path.resolve(root,entry.path);
  assert.ok(full.startsWith(root+path.sep),"inventory path escaped root");
  assert.ok(exists(entry.path),"missing payload "+entry.path);
  assert.equal(sha(fs.readFileSync(full)),entry.sha256.toUpperCase(),"hash mismatch "+entry.path);
}
assert.ok(installer.includes("'0.10.65'"));
assert.ok(installer.includes("signal-interpreter-payload-sha256/v1"));
assert.ok(installer.includes("Get-FileHash"));
assert.ok(!/Invoke-WebRequest|Invoke-RestMethod|nativeMessaging|CaptionHost|Register-Native/i.test(installer));
assert.ok(probar.includes("'0.10.65'"));
assert.ok(probar.includes("Get-FileHash"));
assert.ok(exists("PREPARAR-Y-CARGAR.cmd"));

const widgetEntry=manifest.content_scripts.filter(x=>x.js?.includes("extension/quick-autoanswer-widget.js"));
assert.equal(widgetEntry.length,1);
assert.deepEqual(widgetEntry[0].matches,["https://app.cloudinterpreter.com/profile/*"]);
assert.equal(widgetEntry[0].all_frames,false);
assert.equal(widgetEntry[0].run_at,"document_idle");
assert.equal(manifest.content_scripts.some(x=>x.js?.some(p=>/live-caption|caption-lab|youtube-caption/i.test(p))),false);
assert.equal(manifest.content_scripts.some(x=>x.js?.some(p=>/live-caption/i.test(p))&&x.matches?.includes("http://*/*")),false);
assert.ok(presence.includes("function quickWidgetContext(sender)"));
assert.ok(presence.includes("active-call-or-safety-state-changed"));
assert.ok(widget.includes("appointments")&&widget.includes("statistics"));
assert.ok(widget.includes("SIGNAL_PROFILE_WIDGET_HIDE"));
assert.ok(widget.includes("activeCall === true"));
assert.ok(background.includes("broadcastQuickWidgetRemoval"));
assert.ok(background.includes("SIGNAL_PROFILE_WIDGET_FORCE_REMOVE"));

for(const id of ["micPreflightStart","micPreflightStop","tabAudioPreflightStart","tabAudioPreflightStop","overlaysGlobalEnabled","overlayEnabled","quickAutoAnswerWidgetEnabled","transcriptionStatus","openTranscript"])
  assert.ok(popup.includes('id="'+id+'"'),"missing popup control "+id);
assert.ok(popup.includes("Mostrar ambos overlays"));
assert.ok(popup.includes("Transcrip") && popup.includes("transcriptionStatus"));
assert.ok(popup.includes("Desactivada temporalmente"));
assert.equal(popup.includes('id="openLab"'),false);
assert.equal(popup.includes('id="captionOverlayEnabled"'),false);
assert.equal(popup.includes('id="groqModel"'),false);
assert.ok(popupJs.includes("quickAutoAnswerWidgetEnabled !== false && config.overlayEnabled !== false"));
assert.ok(popupJs.includes("quickAutoAnswerWidgetEnabled: true, overlayEnabled: true"));
for(const tab of ["home","audio","availability","transcription","overlays","activity","settings"])assert.ok(nav.includes('key: "'+tab+'"'));

assert.ok(background.includes('importScripts("presence-guard.js","transcription-disabled.js"'));
assert.equal(background.includes('files: ["live-caption-core.js", "live-caption-overlay.js"]'),false);
assert.ok(background.includes("transcription-temporarily-disabled"));
assert.ok(disabled.includes("start: function () { return false; }"));
assert.ok(disabled.includes("transcription-temporarily-disabled"));
assert.equal(offscreen.includes("getUserMedia({audio:true"),false);
assert.ok(offscreen.includes("transcription-temporarily-disabled"));
for(const p of [
  "extension/live-caption-core.js","extension/live-caption-bridge.js","extension/live-caption-overlay.js",
  "extension/caption-lab.js","extension/youtube-caption-adapter.js",
  "extension/native/SignalInterpreter.CaptionHost.cs",
  ".github/workflows/native-caption-host.yml"
])assert.equal(exists(p),false,"retired Live Caption asset still present: "+p);
assert.ok(exists("extension/ui/live.html")&&exists("extension/ui/live.js"),"manual transcript history viewer must remain");

assert.ok(content.includes("function earningsOverlayEnabled()"));
assert.ok(content.includes("function activateOverlayForCall"));
assert.ok(content.includes("existingRuntimeMarker.dispose"));
assert.ok(content.includes("function deactivateForHotload"));
assert.ok(content.includes("removeDuplicateEarningsOverlayHosts"));
assert.ok(background.includes("CALL_START_MICROPHONE_MUTED"));
assert.ok(background.includes("setExtensionMicrophoneMuted(true, \"call-start-safe\")"));
assert.ok(!background.includes('setExtensionMicrophoneMuted(false, "call-accepted")'));
assert.ok(background.includes("function nextMicrophoneToggleMuted(state)"));
assert.ok(background.includes("EXTENSION_MICROPHONE_PRECALL_INTENT_SAVED"));
assert.ok(micGuard.includes("function emergencyRelease(reason)"));
assert.ok(micGuard.includes("restorePatches()"));
assert.ok(exists("tools/microphone-global-toggle-test.mjs"));
assert.ok(exists("tools/microphone-guard-test.mjs"));
assert.ok(exists("tools/tab-audio-preflight-test.mjs"));
assert.ok(exists("tools/autoanswer-profile-overlay-regression-test.mjs"));
assert.ok(exists("tools/transcription-disabled-regression-test.mjs"));
console.log("PACKAGE_IDENTITY_AND_INVENTORY=PASS ("+inventory.files.length+" files)");
console.log("PROFILE_AUTOANSWER_OVERLAY_AND_GLOBAL_RESTORE=PASS");
console.log("TRANSCRIPTION_DISABLED_AND_NATIVE_LIVECAPTION_REMOVED=PASS");
console.log("CALL_EARNINGS_AND_MICROPHONE_SAFETY_CONTRACTS=PASS");
console.log("NOTE: static package test; Chrome/live call acceptance remains separate.");

// Consolidation: exact package must contain independent TRA modules but no provider activation.
assert.ok(background.includes('const MSI_OPI_RELAY_ENDPOINT = null;'));
assert.ok(background.includes('documentIds:[before.documentId]'));
assert.ok(manifest.content_scripts.some(x=>x.matches?.length===1&&x.matches[0]==='https://app.cloudinterpreter.com/*'&&x.js?.includes('extension/tra-opi/call-document.js')));
for(const p of ['capture.mjs','engine.mjs','live-broker.js','live-controller.mjs','pcm-worklet.js','protocol.js','relay-client.mjs','source-context.js','call-document.js'])assert.ok(exists('extension/tra-opi/'+p),'missing TRA module '+p);
console.log('TRA_PACKAGED_PROVIDER_UNCONFIGURED=PASS');
