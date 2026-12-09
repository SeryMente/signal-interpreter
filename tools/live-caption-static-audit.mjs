import fs from "node:fs";
import assert from "node:assert/strict";
import crypto from "node:crypto";
const read=p=>fs.readFileSync(p,"utf8"),exists=p=>fs.existsSync(p);
const manifest=JSON.parse(read("manifest.json")),background=read("extension/background.js"),offscreen=read("extension/offscreen.js"),popup=read("extension/ui/popup.js");
const inventory=JSON.parse(read("payload-sha256.json")),relay=read("extension/observability-relay.js"),obsSync=read("extension/observation-sync.js"),installer=read("INSTALAR.ps1");
const core=read("extension/tra-opi/engine.mjs"),capture=read("extension/tra-opi/capture.mjs"),doc=read("extension/tra-opi/call-document.js"),protocol=read("extension/tra-opi/protocol.js"),controller=read("extension/tra-opi/live-controller.mjs"),reader=read("extension/ui/live.js"),transport=read("tools/tra-opi/groq-transport.mjs");
// Prior native-host, overlay drag/layout/lookups and YouTube/lab activation
// assertions concern explicitly removed architecture, not an OPI feature.
// Retain independent privacy, MIC, origin, payload and no-interference guards.
// Source and behavior coverage: old core/bridge/reader/hotload regression entry
// points now exercise the actual successor modules, not a restored native host.
assert.equal(manifest.version,"0.10.63");
assert.ok(manifest.key&&manifest.key.length>300);
const extensionId=[...crypto.createHash("sha256").update(Buffer.from(manifest.key,"base64")).digest().subarray(0,16)].map(n=>String.fromCharCode(97+(n>>4),97+(n&15))).join("");
assert.equal(extensionId,"ldpbjhobnfgmhdoehehdmnbhhjckebmj");
assert.equal(manifest.permissions.includes("nativeMessaging"),false);
assert.equal(manifest.commands["toggle-extension-microphone"].suggested_key.default,"Ctrl+Shift+Period");
assert.ok(manifest.permissions.includes("clipboardWrite"));
for(const p of ["extension/live-caption-core.js","extension/live-caption-bridge.js","extension/live-caption-overlay.js","extension/native/SignalInterpreter.CaptionHost.cs",".github/workflows/native-caption-host.yml","extension/native/main.go","extension/native/SignalInterpreter.CaptionHost.ps1"])assert.equal(exists(p),false,p);
assert(!inventory.files.some(e=>/^extension\/(?:native\/|live-caption-|caption-lab\.js|ui\/(?:lab\.|sample\.))/.test(e.path)));
assert(!manifest.content_scripts.some(e=>e.js?.some(p=>/live-caption|caption-lab|youtube-caption/.test(p))));
assert(manifest.content_scripts.some(e=>e.matches?.includes("https://app.cloudinterpreter.com/*")&&e.world==="ISOLATED"&&e.js.includes("extension/content.js")&&e.js.includes("extension/tra-opi/call-document.js")&&e.js.includes("extension/tra-opi/source-context.js")));
assert(manifest.web_accessible_resources.every(e=>e.resources.filter(p=>p.includes("tra-opi/")).length===0||JSON.stringify(e.matches)===JSON.stringify(["https://app.cloudinterpreter.com/*"])));
assert(background.includes('importScripts("presence-guard.js","transcription-disabled.js"'));
assert(background.includes('const MSI_OPI_RELAY_ENDPOINT = null;'));
assert(background.includes('SIGNAL_OPI_INSTALL_GRANT'));assert(background.includes('live-console-sender-required'));
assert(!/connectNative\(|sendNativeMessage\(/.test(background));assert.doesNotMatch(installer,/NativeMessagingHosts|register-caption-host|materialize-lab-sample/i);
assert(!background.includes('if (language === "es") source = "yo"'));
assert(core.includes("speakerVerified===true"));assert(core.includes("ROLE.unknown"));assert(core.includes("speakerCompatible"));
assert(core.includes("lane.pending>=PROFILE.maxPending"));assert(core.includes("new Uint8Array(packet.wav).fill(0)"));assert(core.includes("rows.clear()"));assert(core.includes("assignments.clear()"));
assert(protocol.includes('MAX_GRANT_LIFETIME_MS=900000'));assert(protocol.includes('redirect:"error"'));assert(protocol.includes('credentials:"omit"'));assert(protocol.includes('value.fill(0)'));
assert(doc.includes('sender.url===chrome.runtime.getURL("extension/ui/live.html")'));assert(doc.includes('message.explicitStart!==true'));assert(doc.includes('queued=null'));assert(doc.includes('clearTimeout(ackTimer)'));assert(doc.includes('controller?.stop(reason)'));
assert(controller.includes('cap?.clear()'));assert(capture.includes('sinkId:{type:"none"}'));assert(capture.includes('lane.source.disconnect()'));
assert(reader.includes('body.textContent=String(row.text||"")'));assert(reader.includes('opi.snapshot=null'));assert(reader.includes('opi.nodes.clear()'));assert(reader.includes('if(opi.port||!activeSessionId)return'));
assert(reader.includes('rawTranscriptIncluded:false,rawAudioIncluded:false'));
assert(transport.includes("https://api.groq.com/openai/v1/audio/transcriptions"));assert.doesNotMatch(transport,/form\.append\(["'](?:language|prompt)["']/);assert(transport.includes('bytes?.fill(0)'));
const previewStart=background.indexOf("async function processGroqCaptionPreviewChunk()"),previewEnd=background.indexOf("function handleGroqAudioChunk()",previewStart);assert(previewStart>=0&&previewEnd>previewStart);assert.doesNotMatch(background.slice(previewStart,previewEnd),/persistSignalSegment|broadcastSignalEvent|KhoraTelemetryDB/);
for(const value of [obsSync,relay]){assert.equal(value.includes("connectNative("),false);assert.equal(value.includes("sendNativeMessage"),false);}
assert.equal(/127\.0\.0\.1:\d+/.test(obsSync),false);assert.equal(/localhost:\d+/.test(obsSync),false);
assert.equal(/(?:Ã[\u0080-\u00ffƒ]|Â[\u0080-\u00ff]|â€[\u0080-\u00ff]|ï¿½|ðŸ|Ãƒ)/u.test(popup),false);
assert(popup.includes("Configuración guardada"));
assert.equal(/getUserMedia\(\{\s*audio:\s*true/.test(offscreen),false,"offscreen must never request a microphone");

assert.equal(manifest.permissions.includes("tabCapture"),true,"only the isolated pre-call tab-output diagnostic requires tabCapture");
const tabAudioPreflight=read("extension/ui/tab-audio-preflight.js");
assert.ok(tabAudioPreflight.includes('api.tabCapture.capture({ audio: true, video: false }'),"tab preflight must capture audio only");
assert.ok(tabAudioPreflight.includes("gain.connect(context.destination)"),"tab preflight must return captured output to headphones");
const callGuardStart = tabAudioPreflight.indexOf("function activeCall()");
const callGuardEnd = tabAudioPreflight.indexOf("function validateTab(", callGuardStart);
const callGuard = tabAudioPreflight.slice(callGuardStart, callGuardEnd);
assert.ok(callGuardStart >= 0 && callGuardEnd > callGuardStart &&
  callGuard.includes("callState.callStartedAt") &&
  callGuard.includes("^\\/call\\/") &&
  callGuard.includes("test(path)"),
  "tab preflight must fail closed during calls");
assert.equal(/getUserMedia|MediaRecorder|fetch\(|chrome\.storage\.local\.set/.test(tabAudioPreflight),false,"tab preflight must not access the microphone, record or transmit audio");
assert.equal(manifest.host_permissions.includes("https://api.groq.com/*"),false);
assert.equal(manifest.content_scripts.some(e=>e.js?.includes("extension/youtube-caption-adapter.js")),false);
for(const code of [background,offscreen,popup]){
 assert.equal(/getUserMedia|MediaRecorder|createMediaStreamSource|tabCapture\.getMediaStreamId/.test(code),false,"no conversational media acquisition or replay");
}

console.log('LIVE_CAPTION_STATIC_AUDIT=PASS');
