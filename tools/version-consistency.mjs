#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { isAbsolute, resolve, relative, sep } from "node:path";

export const VERSIONED_FILES = [
  "INSTALAR.ps1",
  "PROBAR.ps1",
  "INSTRUCCIONES-ENTREGA.txt",
  "tools/verify-release-package.mjs",
];
export const INVENTORY_REQUIRED = ["manifest.json", ...VERSIONED_FILES];

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex").toUpperCase();

export function validateVersionConsistency({ manifestText, versionedFiles, inventory, readFileByPath }) {
  const errors = [];
  let manifest;
  try { manifest = JSON.parse(String(manifestText)); }
  catch (error) {
    return { ok: false, expectedVersion: null, errors: ["manifest.json is not valid JSON: " + error.message], inventoryCount: 0 };
  }

  const expectedVersion = manifest?.version;
  if (typeof expectedVersion !== "string" || !/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
    errors.push("manifest.json version must be an exact MAJOR.MINOR.PATCH string.");
  }

  for (const path of VERSIONED_FILES) {
    const content = versionedFiles?.[path];
    if (typeof content !== "string") {
      errors.push("Required version file is missing or unreadable: " + path);
      continue;
    }
    // Keep historical release references in the delivery guide without
    // treating them as active package declarations.
    const versions = path === "INSTRUCCIONES-ENTREGA.txt"
      ? [content.match(/^SIGNAL INTERPRETER\s+[—-]\s+CANDIDATA LOCAL\s+(\d+\.\d+\.\d+)\b/m)?.[1]].filter(Boolean)
      : [...new Set(content.match(/\b0\.\d+\.\d+\b/g) || [])];
    if (versions.length !== 1 || versions[0] !== expectedVersion) {
      errors.push(path + " version mismatch; expected current declaration " + expectedVersion + ", found " + (versions.join(", ") || "NONE"));
    }
  }

  if (!inventory || inventory.schema !== "signal-interpreter-payload-sha256/v1" || !Array.isArray(inventory.files)) {
    errors.push("payload-sha256.json schema/files array is invalid.");
    return { ok: false, expectedVersion, errors, inventoryCount: 0 };
  }

  const seen = new Set();
  const entries = inventory.files;
  if (entries.length < 50) errors.push("Payload inventory unexpectedly small: " + entries.length);
  for (const required of INVENTORY_REQUIRED) {
    if (!entries.some(entry => entry && entry.path === required)) {
      errors.push("Payload inventory does not cover required file: " + required);
    }
  }

  let verified = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.path !== "string" || typeof entry.sha256 !== "string") {
      errors.push("Malformed payload inventory entry.");
      continue;
    }
    const path = entry.path.replaceAll("\\", "/");
    const key = path.toLowerCase();
    if (isAbsolute(path) || path.split("/").includes("..") || path.startsWith("../")) {
      errors.push("Unsafe inventory path: " + path);
      continue;
    }
    if (seen.has(key)) {
      errors.push("Duplicate inventory path: " + path);
      continue;
    }
    seen.add(key);
    if (!/^[A-F0-9]{64}$/i.test(entry.sha256)) {
      errors.push("Invalid SHA-256 format: " + path);
      continue;
    }
    try {
      const bytes = readFileByPath(path);
      const actual = sha256(bytes);
      if (actual !== entry.sha256.toUpperCase()) {
        errors.push("SHA-256 mismatch: " + path + " expected=" + entry.sha256.toUpperCase() + " actual=" + actual);
      } else {
        verified += 1;
      }
    } catch (error) {
      errors.push("Inventory file missing/unreadable: " + path + " (" + error.message + ")");
    }
  }

  return { ok: errors.length === 0, expectedVersion, errors, inventoryCount: entries.length, inventoryVerified: verified };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith("--")) args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

function readFileFor(root, ref, path) {
  if (ref) {
    return execFileSync("git", ["show", `${ref}:${path}`], {
      cwd: root, encoding: "buffer", maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    });
  }
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (!rel || rel === ".." || rel.startsWith(".." + sep)) throw new Error("Path escapes repository root: " + path);
  return readFileSync(full);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = resolve(args["repo-root"] || process.cwd());
  const ref = args.ref || process.env.VERSION_CONSISTENCY_REF || "";
  const manifestText = readFileFor(root, ref, "manifest.json").toString("utf8").replace(/^\uFEFF/, "");
  const versionedFiles = {};
  for (const path of VERSIONED_FILES) {
    try { versionedFiles[path] = readFileFor(root, ref, path).toString("utf8").replace(/^\uFEFF/, ""); }
    catch (_) { versionedFiles[path] = null; }
  }
  const inventoryText = readFileFor(root, ref, "payload-sha256.json").toString("utf8").replace(/^\uFEFF/, "");
  const inventory = JSON.parse(inventoryText);
  const result = validateVersionConsistency({
    manifestText,
    versionedFiles,
    inventory,
    readFileByPath: (path) => readFileFor(root, ref, path),
  });
  console.log("VERSION_CONSISTENCY_REF=" + (ref || "WORKTREE"));
  if (!result.ok) {
    console.error("VERSION_CONSISTENCY=FAIL");
    for (const error of result.errors) console.error("VERSION_CONSISTENCY_ERROR=" + error);
    process.exitCode = 1;
    return;
  }
  console.log("VERSION_CONSISTENCY=PASS version=" + result.expectedVersion);
  console.log("VERSION_FILES=PASS manifest.json,INSTALAR.ps1,PROBAR.ps1,INSTRUCCIONES-ENTREGA.txt,tools/verify-release-package.mjs");
  console.log("INVENTORY_SHA256=PASS entries=" + result.inventoryCount + " verified=" + result.inventoryVerified);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replaceAll("\\\\", "/")}`).href) {
  main().catch(error => {
    console.error("VERSION_CONSISTENCY=FAIL");
    console.error(error?.stack || String(error));
    process.exitCode = 1;
  });
}
