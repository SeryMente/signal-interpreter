import assert from "node:assert/strict";
import fs from "node:fs";

const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const installer = fs.readFileSync("INSTALAR.ps1", "utf8");
const inventory = JSON.parse(fs.readFileSync("payload-sha256.json", "utf8"));
assert.equal(manifest.version, "0.10.65");
assert.equal(inventory.schema, "signal-interpreter-payload-sha256/v1");
assert.ok(Array.isArray(inventory.files) && inventory.files.length >= 50,
  "payload inventory must expose the full files[] list");
assert.equal(new Set(inventory.files.map((item) => item.path)).size, inventory.files.length,
  "payload paths must be unique");
for (const entry of inventory.files) {
  assert.ok(typeof entry.path === "string" && entry.path.length > 0, "every entry needs one path");
  assert.ok(/^[A-Fa-f0-9]{64}$/.test(entry.sha256), "every entry needs one SHA-256");
}
assert.ok(inventory.files.some((entry) => entry.path === "extension/presence-guard.js"),
  "the newly imported presence guard must be included in the integrity inventory");
assert.match(installer, /signal-interpreter-payload-sha256\/v1/);
assert.match(installer, /\$inventory\.files\s+-is\s+\[System\.Array\]/);
assert.match(installer, /\$inventory\.files\.Count\s+-lt\s+50/);
assert.match(installer, /foreach\s*\(\$entry\s+in\s+\$inventory\.files\)/);
assert.match(installer, /IsPathRooted\(\$relative\)/);
assert.match(installer, /Unsafe payload path/);
assert.match(installer, /\$seen\.ContainsKey\(\$key\)/);
assert.match(installer, /Duplicate payload path/);
assert.match(installer, /Test-Path\s+-LiteralPath\s+\$file\s+-PathType\s+Leaf/);
assert.match(installer, /Get-FileHash\s+-LiteralPath\s+\$file\s+-Algorithm\s+SHA256/);
assert.match(installer, /\$actual\s+-ine\s+\$expected/);
assert.match(installer, /NativeCaptionBridge = 'REMOVED_FROM_PACKAGE'/);
assert.doesNotMatch(installer, /Register-Native|NativeMessagingHosts|New-ItemProperty|Set-ItemProperty|register-caption-host|materialize-lab-sample/i);
assert.equal(manifest.permissions.includes("nativeMessaging"),false);
assert.match(installer, /Payload SHA-256 mismatch/);
console.log("INSTALLER_PAYLOAD_INVENTORY_SHAPE=PASS");
