import fs from "node:fs";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const m=JSON.parse(fs.readFileSync("manifest.json","utf8"));
assert.equal(m.version,"0.10.60");
assert.equal(fs.existsSync("extension/manifest.json"),false);
assert.equal(m.background.service_worker,"extension/action-router.js");
assert.equal(Object.hasOwn(m.action,"default_popup"),false);
assert.ok(m.permissions.includes("tabs"));
assert.equal(m.permissions.includes("nativeMessaging"),false);
assert.ok(m.content_scripts.some(x=>x.matches?.includes("https://app.cloudinterpreter.com/profile/*")&&x.js?.includes("extension/quick-autoanswer-widget.js")));
assert.equal(m.content_scripts.some(x=>x.js?.some(p=>/live-caption|caption-lab|youtube-caption/i.test(p))),false);
assert.equal(m.content_scripts.some(x=>x.matches?.includes("http://*/*")&&x.js?.some(p=>/live-caption/i.test(p))),false);

const router=fs.readFileSync("extension/action-router.js","utf8");
assert.ok(router.includes('importScripts("background.js")'));
const paths=[m.background.service_worker,"extension/background.js",...Object.values(m.icons),...Object.values(m.action.default_icon),...m.content_scripts.flatMap(x=>x.js)].filter(Boolean);
for(const p of paths){assert.ok(fs.existsSync(p),p);assert.equal(p.includes(".."),false);}

const digest=crypto.createHash("sha256").update(Buffer.from(m.key,"base64")).digest().subarray(0,16);
let id="";for(const b of digest)id+=String.fromCharCode(97+(b>>4),97+(b&15));
assert.equal(id,"ldpbjhobnfgmhdoehehdmnbhhjckebmj");

for(const p of ["INSTALAR.cmd","INSTALAR.ps1","PROBAR.cmd","PROBAR.ps1","PREPARAR-Y-CARGAR.cmd","extension/quick-autoanswer-widget.js","extension/transcription-disabled.js"])assert.ok(fs.existsSync(p),p);
assert.equal(fs.existsSync("extension/native/SignalInterpreter.CaptionHost.cs"),false);
assert.equal(fs.existsSync(".github/workflows/native-caption-host.yml"),false);

const bg=fs.readFileSync("extension/background.js","utf8");
assert.ok(bg.includes("spec.files.map(extensionResource)"));
assert.ok(bg.includes('chrome.runtime.getURL(extensionResource("offscreen.html"))'));
assert.ok(bg.includes("broadcastQuickWidgetRemoval"));
assert.ok(bg.includes("SIGNAL_PROFILE_WIDGET_FORCE_REMOVE"));
const guard=fs.readFileSync("extension/presence-guard.js","utf8");
assert.ok(guard.includes("SIGNAL_PROFILE_WIDGET_ARM"));
assert.ok(guard.includes("quickWidgetContext"));
const widget=fs.readFileSync("extension/quick-autoanswer-widget.js","utf8");
assert.ok(widget.includes("appointments")&&widget.includes("statistics"));
assert.ok(widget.includes("SIGNAL_PROFILE_WIDGET_HIDE"));
assert.ok(widget.includes("activeCall === true"));
assert.ok(widget.includes("Mostrar este overlay"));
const disabled=fs.readFileSync("extension/transcription-disabled.js","utf8");
assert.ok(disabled.includes("transcription-temporarily-disabled"));
assert.ok(disabled.includes("start: function () { return false; }"));

const installer=fs.readFileSync("INSTALAR.ps1","utf8");
for(const bad of ["Invoke-WebRequest","npm ","Start-Service","RunAs","Stop-Process","nativeMessaging","CaptionHost"])assert.equal(installer.includes(bad),false);
assert.ok(installer.includes("Get-FileHash"));
const inventory=JSON.parse(fs.readFileSync("payload-sha256.json","utf8"));
assert.equal(inventory.schema,"signal-interpreter-payload-sha256/v1");
assert.ok(Array.isArray(inventory.files)&&inventory.files.length>0);
for(const e of inventory.files)assert.equal(crypto.createHash("sha256").update(fs.readFileSync(e.path)).digest("hex").toUpperCase(),e.sha256.toUpperCase(),e.path);
console.log("PORTABLE_ROOT_LAYOUT_AND_PAYLOAD=PASS");
