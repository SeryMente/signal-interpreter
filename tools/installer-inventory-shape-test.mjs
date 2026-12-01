import assert from "node:assert/strict";
import fs from "node:fs";

const manifest=JSON.parse(fs.readFileSync("manifest.json","utf8"));
const installer=fs.readFileSync("INSTALAR.ps1","utf8");
const probar=fs.readFileSync("PROBAR.ps1","utf8");
const inventory=JSON.parse(fs.readFileSync("payload-sha256.json","utf8"));

assert.equal(manifest.version,"0.10.55");
assert.equal(inventory.schema,"signal-interpreter-payload-sha256/v1");
assert.ok(Array.isArray(inventory.files)&&inventory.files.length>=50);
assert.equal(new Set(inventory.files.map(x=>x.path.toLowerCase())).size,inventory.files.length);
for(const e of inventory.files){
 assert.ok(typeof e.path==="string"&&e.path.length>0);
 assert.equal(/\s/.test(e.path),false,"inventory paths must be portable and whitespace-free");
 assert.equal(e.path.split(/[\\/]/).includes(".."),false,"inventory paths cannot traverse parents");
 assert.match(e.sha256,/^[A-Fa-f0-9]{64}$/);
}
for(const p of [
 "extension/presence-guard.js",
 "extension/quick-autoanswer-widget.js",
 "extension/transcription-disabled.js",
 "extension/ui/dashboard-navigation.js",
 "extension/ui/popup.js",
 "extension/ui/live.js",
 "manifest.json",
 "INSTALAR.ps1",
 "PROBAR.ps1",
 "PREPARAR-Y-CARGAR.cmd"
])assert.ok(inventory.files.some(x=>x.path===p),"missing inventory entry: "+p);

assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(installer,/\$manifest\.version -ne '0\.10\.55'/);
assert.doesNotMatch(installer,/nativeMessaging|CaptionHost|Register-Native|New-ItemProperty|Remove-ItemProperty/);
assert.match(probar,/\$manifest\.version -ne '0\.10\.55'/);
assert.match(probar,/\$manifest\.version -ne '0\.10\.55'/);
console.log("INSTALLER_PAYLOAD_INVENTORY_SHAPE=PASS");
console.log("0.10.55 schema/files[], unique portable paths, SHA-256, no caption host installation=PASS");
