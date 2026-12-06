import assert from "node:assert/strict";
import fs from "node:fs";
const read=p=>fs.readFileSync(p,"utf8");
const lab=read("extension/ui/opi-lab.mjs"),html=read("extension/ui/lab.html"),overlay=read("extension/live-caption-overlay.js"),manifest=JSON.parse(read("manifest.json"));
assert.ok(html.includes('src="opi-lab.mjs"'));
assert.ok(lab.includes("startOpiCapture")&&lab.includes("createMediaStreamDestination")&&lab.includes("validateWav"));
assert.ok(!/\b(getUserMedia|tabCapture|fetch|XMLHttpRequest)\s*\(/.test(lab));
assert.ok(lab.includes("effectifState?.callId")&&lab.includes("native.active!==true"));
assert.ok(overlay.includes("if(isLabPage) runtimeApi.setOpiLab"));
assert.ok(overlay.includes('caption.source !== "chrome-live-caption"'));
assert.ok(!JSON.stringify(manifest.content_scripts).includes("tra-opi"));
assert.ok(!manifest.content_security_policy.extension_pages.includes("api.groq.com"));
console.log("TRA_LAB_WIRING=PASS; mock-only, live capture gate unchanged");

// A hidden panel is not a cleared transcript; never rely on the visibility branch.
assert.ok(overlay.includes("else clearOpiLabProjection()"));
assert.ok(overlay.includes("if(transcript)transcript.replaceChildren()"));
assert.ok(lab.includes("publishProjection=false")&&lab.includes("if(publishProjection)rt()?.setOpiLab"));
