import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const content = read("extension/content.js");
const background = read("extension/background.js");
const liveHtml = read("extension/ui/live.html");
const liveJs = read("extension/ui/live.js");
const manifest = JSON.parse(read("manifest.json"));

assert.equal(manifest.version, "0.10.55");

assert.ok(content.includes('overlayControlsHost.id = "signal-interpreter-overlay-controls"'));
assert.ok(content.includes('transcriptOverlayHost.id = "signal-interpreter-transcription-overlay"'));
assert.ok(content.includes('getElementById("toggleEarnings")'));
assert.ok(content.includes('getElementById("toggleTranscript")'));
assert.ok(content.includes("earningsPanelVisible = !earningsPanelVisible"));
assert.ok(content.includes("transcriptPanelVisible = !transcriptPanelVisible"));

const render = content.slice(
  content.indexOf("function renderOverlay()"),
  content.indexOf("function installNavigationObservers()")
);
assert.ok(render.includes("var routeCallId = currentCallId()"));
assert.ok(render.includes("if (!routeCallId)"));
assert.ok(render.includes("activateOverlayForCall(routeCallId"));
assert.ok(render.includes("ensureOverlayControls()"));
assert.ok(render.includes("ensureTranscriptOverlay()"));
assert.ok(render.includes("if (!earningsPanelVisible) return"));
assert.ok(render.indexOf("if (!routeCallId)") < render.indexOf("ensureOverlayControls()"),
  "in-call dock must be gated behind active call route detection");

assert.ok(content.includes("resize:both"));for (const edge of ["n", "s", "e", "w", "nw", "ne", "sw", "se"]) {
  assert.ok(content.includes('data-resize="' + edge + '"'), "missing resize handle " + edge);
}
assert.ok(content.includes("getBoundingClientRect()"));
assert.ok(content.includes("pointermove"));
assert.ok(content.includes("addEventListener(\"pointerdown\""));
assert.ok(content.includes("addEventListener(\"pointermove\""));
assert.ok(content.includes("Arrastra el encabezado para mover"));
assert.ok(content.includes("Mover a TAB"));
assert.ok(content.includes("La captura automatica esta desactivada"));
assert.ok(content.includes("No se adquiere ni se graba audio"));

const transcriptEnsure = content.slice(
  content.indexOf("function ensureTranscriptOverlay()"),
  content.indexOf("function ensureOverlay()")
);
assert.ok(transcriptEnsure.includes("presentationOutsideCall"));
assert.ok(transcriptEnsure.includes('transcriptPresentation.mode !== "in-call-overlay"'),
  "transcript in-call overlay must be absent outside the exclusive overlay mode");

const openTab = background.slice(
  background.indexOf("async function openSignalLiveWindow"),
  background.indexOf("signalGroqQueue=Promise.resolve()")
);
assert.ok(openTab.includes("chrome.tabs.query({url:targetUrl})"));
assert.ok(openTab.includes("chrome.tabs.update(existing.id,{active:true})"));
assert.ok(openTab.includes("chrome.tabs.create({url:targetUrl,active:true})"),
  "dedicated tab is opened only when no existing tab exists");

const association = background.slice(
  background.indexOf("async function associateTranscriptTabWithCall"),
  background.indexOf("async function getTranscriptPresentationForSender")
);
assert.ok(association.includes("isAuthorizedCloudUrl(sourceTab.url)"));
assert.ok(association.includes("isCloudCallUrl(sourceTab.url)"));
assert.ok(association.includes('mode: "dedicated-tab"'));
assert.ok(association.includes("requestedCallId"));
assert.ok(association.includes("effectifTranscriptPresentation"));
const openTabHandler = background.slice(
  background.indexOf('if (message.type === "OPEN_SIGNAL_LIVE_WINDOW")'),
  background.indexOf('if (message.type === "GET_SIGNAL_TRANSCRIPT_PRESENTATION")')
);
assert.ok(openTabHandler.includes('mode: "switching-to-tab"'));
assert.ok(openTabHandler.includes('mode:"in-call-overlay"'));
assert.ok(openTabHandler.includes("activeCallForSwitch.callStartedAt"));
assert.ok(openTabHandler.indexOf('mode: "switching-to-tab"') < openTabHandler.indexOf("openSignalLiveWindow("),
  "in-call transcript panel must be hidden before creating or focusing the dedicated TAB");
assert.ok(openTabHandler.includes("dedicated-tab-open-failed"));
assert.ok(openTabHandler.includes("dedicated-tab-association-failed"));
assert.ok(openTabHandler.includes("dedicated-tab-open-exception"));


const presentationSenderIndex = background.indexOf("async function getTranscriptPresentationForSender");
const closeStart = background.indexOf('chrome.tabs.onRemoved.addListener(function (tabId) {', presentationSenderIndex);
const closeListener = background.slice(closeStart, background.indexOf("signalGroqQueue=Promise.resolve()", closeStart));
assert.ok(closeListener.includes('mode !== "dedicated-tab"') ||
  closeListener.includes('mode==="dedicated-tab"'));
assert.ok(closeListener.includes('mode: "in-call-overlay"'));
assert.ok(closeListener.includes("dedicated-tab-closed"));

const focus = background.slice(
  background.indexOf('if (message.type === "FOCUS_SIGNAL_TRANSCRIPT_TAB")'),
  background.indexOf('if (message.type === "SIGNAL_TRANSCRIPT_RETURN_TO_OVERLAY")')
);
assert.ok(focus.includes("chrome.tabs.update(tab.id,{active:true})"));
assert.ok(focus.includes("chrome.windows.update(tab.windowId,{focused:true})"));

const returnToCall = background.slice(
  background.indexOf('if (message.type === "SIGNAL_TRANSCRIPT_RETURN_TO_OVERLAY")'),
  background.indexOf('if (message.type === "ACTIVATE_SIGNAL_SESSION")')
);
assert.ok(returnToCall.includes('mode:"switching-to-call"'));
assert.ok(returnToCall.includes('mode:"in-call-overlay"'));
assert.ok(returnToCall.includes('isCloudCallUrl(sourceTab.url)'));
assert.ok(returnToCall.includes('state.callId!==presentation.callId'));
assert.ok(returnToCall.includes("chrome.tabs.remove(senderTabId)"));
assert.ok(returnToCall.includes('chrome.tabs.update(Number(presentation.sourceTabId),{active:true})'));
assert.doesNotMatch(returnToCall, /tabs\.(reload|create)\(|chrome\.runtime\.reload/);
assert.doesNotMatch(returnToCall, /SIGNAL_MAIN_MICROPHONE_SET|SIGNAL_EXTENSION_MICROPHONE/);

assert.ok(liveHtml.includes('id="returnToCallOverlay"'));
assert.ok(liveHtml.includes("MOVER A LLAMADA"));
assert.ok(liveJs.includes('type:"SIGNAL_TRANSCRIPT_RETURN_TO_OVERLAY"'));
assert.ok(liveJs.includes("refreshReturnToCallAvailability"));
assert.ok(liveJs.includes('type:"GET_SIGNAL_TRANSCRIPT_PRESENTATION"'));

assert.ok(content.includes("EFFECTIF_SCREENSHOT_PREPARE"));
assert.ok(content.includes("transcriptOverlayHost.style.visibility = \"hidden\""));
assert.ok(content.includes("transcriptOverlayHost.style.visibility ="));

console.log("IN_CALL_OVERLAYS_AND_TRANSCRIPT_EXCLUSIVE_MODE=PASS");
console.log("In-call visibility controls, resizable draggable transcript panel, one dedicated TAB, safe return, and no call navigation verified.");
