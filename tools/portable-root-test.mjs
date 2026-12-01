import fs from "node:fs";import assert from "node:assert/strict";import crypto from "node:crypto";
const m=JSON.parse(fs.readFileSync("manifest.json","utf8"));assert.equal(m.version,"0.10.56");assert.equal(fs.existsSync("extension/manifest.json"),false);
assert.equal(Object.hasOwn(m.action,"default_popup"),false,"extension action must open a tab, not a popup");
assert.ok(["extension/action-router.js","extension/background.js"].includes(m.background.service_worker),"unexpected MV3 service worker entrypoint");
if(m.background.service_worker==="extension/action-router.js"){const router=fs.readFileSync(m.background.service_worker,"utf8");assert.ok(router.includes('importScripts("background.js")'),"tab router must preserve/import the original background worker");}
assert.ok(fs.existsSync("extension/background.js"),"original background worker must remain in the package");
const paths=[m.background.service_worker,m.action.default_popup,...Object.values(m.icons),...Object.values(m.action.default_icon),...m.content_scripts.flatMap(x=>x.js),"extension/background.js"].filter(Boolean);for(const p of paths){assert.ok(fs.existsSync(p),p);assert.equal(p.includes(".."),false);}
const d=crypto.createHash("sha256").update(Buffer.from(m.key,"base64")).digest().subarray(0,16);let id="";for(const b of d)id+=String.fromCharCode(97+(b>>4),97+(b&15));assert.equal(id,"ldpbjhobnfgmhdoehehdmnbhhjckebmj");
for(const p of ["INSTALAR.cmd","INSTALAR.ps1","PROBAR.cmd","PROBAR.ps1","extension/ui/lab.html"])assert.ok(fs.existsSync(p));
const bg=fs.readFileSync("extension/background.js","utf8");assert.ok(bg.includes("spec.files.map(extensionResource)"));assert.ok(bg.includes('chrome.runtime.getURL(extensionResource("offscreen.html"))'));
const installer=fs.readFileSync("INSTALAR.ps1","utf8");for(const bad of ["Invoke-WebRequest","npm ","Start-Service","RunAs","Stop-Process","chrome --load-extension"])assert.equal(installer.includes(bad),false);
const inventory=JSON.parse(fs.readFileSync("payload-sha256.json","utf8"));const entries=Array.isArray(inventory)?inventory:inventory.files;assert.ok(Array.isArray(entries)&&entries.length>0,"payload inventory must be a non-empty list");for(const e of entries)assert.equal(crypto.createHash("sha256").update(fs.readFileSync(e.path)).digest("hex").toUpperCase(),e.sha256,e.path);
console.log("PORTABLE_ROOT_LAYOUT_AND_PAYLOAD=PASS");

assert.ok(fs.readFileSync(".gitattributes","utf8").split(/\r?\n/).includes("* -text"),"Windows archives must preserve hashed bytes");
