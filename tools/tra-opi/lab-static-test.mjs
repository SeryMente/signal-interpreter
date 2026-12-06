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
const opiScripts=manifest.content_scripts.flatMap(entry=>entry.js.filter(p=>p.includes("/tra-opi/")).map(p=>({p,entry})));
assert.equal(opiScripts.length,1,"only the read-only identity module may be a content script");
assert.equal(opiScripts[0].p,"extension/tra-opi/source-context.js");
assert.deepEqual(opiScripts[0].entry.matches,["https://app.cloudinterpreter.com/*"]);
assert.equal(opiScripts[0].entry.world,"ISOLATED");
assert.ok(opiScripts[0].entry.all_frames!==true);
assert.ok(!/\b(getUserMedia|captureStream|tabCapture|fetch|replaceTrack)\s*\(/.test(read(opiScripts[0].p)));
assert.ok(!manifest.content_security_policy.extension_pages.includes("api.groq.com"));
console.log("TRA_LAB_WIRING=PASS; mock-only, live capture gate unchanged");

// A hidden panel is not a cleared transcript; never rely on the visibility branch.
assert.ok(overlay.includes("else clearOpiLabProjection()"));
assert.ok(overlay.includes("if(transcript)transcript.replaceChildren()"));
assert.ok(lab.includes("publishProjection=false")&&lab.includes("if(publishProjection)rt()?.setOpiLab"));

const war=manifest.web_accessible_resources||[];
assert.equal(war.length,1);
assert.deepEqual(war[0].matches,["https://app.cloudinterpreter.com/*"]);
assert.ok(war[0].resources.includes("extension/tra-opi/live-controller.mjs")&&war[0].resources.includes("extension/tra-opi/pcm-worklet.js"));
assert.ok(war[0].resources.every(p=>/^extension\/tra-opi\/(live-controller\.mjs|capture\.mjs|engine\.mjs|relay-client\.mjs|protocol\.js|pcm-worklet\.js)$/.test(p)));
const controller=read("extension/tra-opi/live-controller.mjs");
assert.ok(controller.includes('client.request("availability"')&&controller.includes('client.request("start"'));
assert.ok(!/\b(getUserMedia|captureStream|tabCapture|fetch|replaceTrack)\s*\(/.test(controller));
assert.ok(overlay.includes("event?.isTrusted")&&overlay.includes("stopOpiLive")&&overlay.includes("if(opiLive)return"));
