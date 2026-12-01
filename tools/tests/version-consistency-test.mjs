import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validateVersionConsistency, VERSIONED_FILES } from "../version-consistency.mjs";

const version = "0.10.56";
const fileTexts = Object.freeze({
  "INSTALAR.ps1": "if ($manifest.version -ne '0.10.56') { throw 'version' }",
  "PROBAR.ps1": "if ($manifest.version -ne '0.10.56') { throw 'version' }",
  "INSTRUCCIONES-ENTREGA.txt": "SIGNAL INTERPRETER — CANDIDATA LOCAL 0.10.56",
  "tools/verify-release-package.mjs": 'const expectedVersion = "0.10.56";',
});
const digest = bytes => createHash("sha256").update(bytes).digest("hex").toUpperCase();

const createInput = (overrides = {}) => {
  const baseFiles = {
    "manifest.json": Buffer.from(JSON.stringify({ name: "Signal Interpreter", version })),
    ...Object.fromEntries(Object.entries(fileTexts).map(([path, text]) => [path, Buffer.from(text)])),
  };
  const entries = Object.entries(baseFiles).map(([path, bytes]) => ({ path, sha256: digest(bytes) }));
  for (let i = entries.length; i < 50; i += 1) {
    const path = "tools/test-inventory-" + i + ".txt";
    const bytes = Buffer.from("sample " + i);
    baseFiles[path] = bytes;
    entries.push({ path, sha256: digest(bytes) });
  }
  return {
    manifestText: baseFiles["manifest.json"].toString("utf8"),
    versionedFiles: { ...fileTexts },
    inventory: { schema: "signal-interpreter-payload-sha256/v1", files: entries },
    readFileByPath: path => {
      if (!baseFiles[path]) throw new Error("missing " + path);
      return baseFiles[path];
    },
    ...overrides,
  };
};

test("matching version files and inventory pass", () => {
  const result = validateVersionConsistency(createInput());
  assert.equal(result.ok, true, result.errors.join("; "));
  assert.equal(result.expectedVersion, version);
  assert.equal(result.inventoryCount, 50);
  assert.equal(result.inventoryVerified, 50);
});

test("old current delivery-instruction declaration fails", () => {
  const input = createInput();
  input.versionedFiles["INSTRUCCIONES-ENTREGA.txt"] = "SIGNAL INTERPRETER — CANDIDATA LOCAL 0.10.38";
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("INSTRUCCIONES-ENTREGA.txt version mismatch")));
});

test("historical delivery-instruction versions do not override current declaration", () => {
  const input = createInput();
  input.versionedFiles["INSTRUCCIONES-ENTREGA.txt"] =
    "SIGNAL INTERPRETER — CANDIDATA LOCAL 0.10.56\n" +
    "Historial: la versión 0.10.54 funcionó en Chrome.\n" +
    "Instalación estable previa: 0.10.53.\n";
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, true, result.errors.join("; "));
});

test("missing current delivery-instruction declaration fails closed", () => {
  const input = createInput();
  input.versionedFiles["INSTRUCCIONES-ENTREGA.txt"] =
    "Paquete 0.10.56\nHistorial de versiones 0.10.54 y 0.10.53.";
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("INSTRUCCIONES-ENTREGA.txt version mismatch")));
});

test("installer and tester versions cannot drift", () => {
  const input = createInput();
  input.versionedFiles["INSTALAR.ps1"] = "EXPECTED='0.10.52'";
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("INSTALAR.ps1 version mismatch")));
});

test("inventory must cover the instructions and every required version file", () => {
  const input = createInput();
  input.inventory.files = input.inventory.files.filter(entry => entry.path !== "INSTRUCCIONES-ENTREGA.txt");
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("does not cover required file: INSTRUCCIONES-ENTREGA.txt")));
});

test("inventory detects a SHA-256 mismatch", () => {
  const input = createInput();
  input.inventory.files[0].sha256 = "0".repeat(64);
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("SHA-256 mismatch")));
});

test("stale release-verifier version is rejected", () => {
  const input = createInput();
  input.versionedFiles["tools/verify-release-package.mjs"] = 'const expectedVersion = "0.10.52";';
  const result = validateVersionConsistency(input);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("verify-release-package.mjs version mismatch")));
});

test("versioned file contract lists all user-required sources", () => {
  assert.deepEqual(VERSIONED_FILES.slice(0, 3), [
    "INSTALAR.ps1",
    "PROBAR.ps1",
    "INSTRUCCIONES-ENTREGA.txt",
  ]);
});
