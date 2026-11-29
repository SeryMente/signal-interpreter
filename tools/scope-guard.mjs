#!/usr/bin/env node
import { execFileSync } from "node:child_process";

export const SCOPE_MANIFEST = ".github/sprint-scope.json";

const CRITICAL_EXACT = new Set([
  "manifest.json",
  "extension/content.js",
  "extension/presence-guard.js",
  "extension/mic-guard-main.js",
  "extension/background.js",
  "INSTALAR.ps1",
  "PROBAR.ps1",
  "PREPARAR-Y-CARGAR.cmd",
]);

// The enforcement mechanism is itself a protected asset: a PR must not be
// able to widen its own scope declaration or weaken the trusted CI policy.
const POLICY_CRITICAL_EXACT = new Set([
  ".github/sprint-scope.json",
  ".github/workflows/package-integrity.yml",
  ".github/workflows/scope-guard.yml",
  ".github/workflows/version-consistency.yml",
  "tools/scope-guard.mjs",
  "tools/version-consistency.mjs",
  "tools/tests/scope-guard-test.mjs",
  "tools/tests/version-consistency-test.mjs",
]);

export function isPolicyCriticalPath(path) {
  const p = String(path).replaceAll("\\", "/").replace(/^\.\//, "");
  return POLICY_CRITICAL_EXACT.has(p);
}

export function isCriticalPath(path) {
  const p = String(path).replaceAll("\\", "/").replace(/^\.\//, "");
  return CRITICAL_EXACT.has(p)
    || isPolicyCriticalPath(p)
    || p.startsWith("extension/live-caption-")
    || p === "bridge/windows-uia"
    || p.startsWith("bridge/windows-uia/");
}

export function isPolicyExempt(path) {
  const p = String(path).replaceAll("\\", "/").replace(/^\.\//, "");
  return p === "docs" || p.startsWith("docs/")
    || p === "observations" || p.startsWith("observations/");
}

export function matchesAllowedPath(path, pattern) {
  const p = String(path).replaceAll("\\", "/");
  const glob = String(pattern).replaceAll("\\", "/");
  if (!p || p.startsWith("/") || p.split("/").includes("..")) return false;
  if (!glob || glob.startsWith("/") || glob.split("/").includes("..")) return false;
  let regex = "^";
  for (let i = 0; i < glob.length; i += 1) {
    const ch = glob[i];
    if (ch === "*" && glob[i + 1] === "*") {
      regex += ".*";
      i += 1;
    } else if (ch === "*") {
      regex += "[^/]*";
    } else {
      regex += ch.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    }
  }
  regex += "$";
  return new RegExp(regex).test(p);
}

export function evaluateScope({ changedPaths, scopeManifestChanged, scopeManifest }) {
  const errors = [];
  const normalized = [...new Set((changedPaths || []).map(p => String(p).replaceAll("\\", "/").replace(/^\.\//, "")))].sort();
  const codePaths = normalized.filter(p => !isPolicyExempt(p) && p !== SCOPE_MANIFEST);
  const criticalPaths = [...new Set([
    ...codePaths.filter(isCriticalPath),
    ...normalized.filter(isPolicyCriticalPath),
  ])].sort();

  if (codePaths.length === 0 && criticalPaths.length === 0) {
    return { ok: true, errors, codePaths, criticalPaths, exemptOnly: true };
  }

  if (!scopeManifestChanged) {
    errors.push(`Code paths changed without ${SCOPE_MANIFEST} being included in this PR.`);
    return { ok: false, errors, codePaths, criticalPaths, exemptOnly: false };
  }

  if (!scopeManifest || typeof scopeManifest !== "object" || Array.isArray(scopeManifest)) {
    errors.push(`${SCOPE_MANIFEST} is missing or is not a JSON object at the PR head.`);
    return { ok: false, errors, codePaths, criticalPaths, exemptOnly: false };
  }

  if (scopeManifest.schemaVersion !== 1) errors.push("schemaVersion must equal 1.");
  if (typeof scopeManifest.purpose !== "string" || scopeManifest.purpose.trim().length < 12) {
    errors.push("purpose must describe the PR scope (at least 12 characters).");
  }
  if (!Array.isArray(scopeManifest.allowedPaths) || scopeManifest.allowedPaths.length === 0) {
    errors.push("allowedPaths must be a non-empty array of explicit paths or globs.");
  }

  const patterns = Array.isArray(scopeManifest.allowedPaths)
    ? scopeManifest.allowedPaths.filter(x => typeof x === "string" && x.trim().length > 0)
    : [];

  for (const path of codePaths) {
    if (!patterns.some(pattern => matchesAllowedPath(path, pattern))) {
      errors.push(`Out-of-scope path: ${path}`);
    }
  }

  const authorization = scopeManifest.criticalPathAuthorization;
  if (criticalPaths.length > 0) {
    if (!authorization || authorization.approved !== true) {
      errors.push("Critical call-path files changed without explicit criticalPathAuthorization.approved=true.");
    } else {
      const authorized = Array.isArray(authorization.paths) ? authorization.paths : [];
      const missing = criticalPaths.filter(p => !authorized.includes(p));
      const extras = authorized.filter(p => !criticalPaths.includes(p));
      if (missing.length) errors.push("Critical paths absent from authorization.paths: " + missing.join(", "));
      if (extras.length) errors.push("Authorization lists critical paths not changed by this PR: " + extras.join(", "));
      if (typeof authorization.approver !== "string" || !authorization.approver.trim()) {
        errors.push("criticalPathAuthorization.approver is required.");
      }
      if (typeof authorization.approvedAt !== "string" || !Number.isFinite(Date.parse(authorization.approvedAt))) {
        errors.push("criticalPathAuthorization.approvedAt must be a valid ISO date/time.");
      }
      if (typeof authorization.approvalReference !== "string" || !authorization.approvalReference.trim()) {
        errors.push("criticalPathAuthorization.approvalReference is required.");
      }
      if (typeof authorization.reason !== "string" || authorization.reason.trim().length < 20) {
        errors.push("criticalPathAuthorization.reason must explain the authorization (at least 20 characters).");
      }
    }
  } else if (authorization?.approved === true && (!Array.isArray(authorization.paths) || authorization.paths.length === 0)) {
    errors.push("No critical path changed; do not carry an empty critical-path authorization.");
  }

  return { ok: errors.length === 0, errors, codePaths, criticalPaths, exemptOnly: false };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith("--")) args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

function git(root, args, encoding = "utf8") {
  return execFileSync("git", args, { cwd: root, encoding, maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = args["repo-root"] || process.cwd();
  const base = args.base || process.env.SCOPE_GUARD_BASE_SHA || process.env.GITHUB_BASE_SHA;
  const head = args.head || process.env.SCOPE_GUARD_HEAD_SHA || process.env.GITHUB_HEAD_SHA || process.env.GITHUB_SHA;
  if (!base || !head) throw new Error("Base and head SHAs are required (--base/--head or SCOPE_GUARD_BASE_SHA/SCOPE_GUARD_HEAD_SHA).");

  const raw = git(root, ["diff", "--name-only", "-z", "--no-renames", `${base}...${head}`, "--"]);
  const changedPaths = raw.split("\0").filter(Boolean);
  const scopeManifestChanged = changedPaths.includes(SCOPE_MANIFEST);
  let scopeManifest = null;
  if (scopeManifestChanged) {
    const manifestRaw = git(root, ["show", `${head}:${SCOPE_MANIFEST}`]);
    scopeManifest = JSON.parse(manifestRaw);
  }

  const result = evaluateScope({ changedPaths, scopeManifestChanged, scopeManifest });
  console.log("SCOPE_LOCK_BASE=" + base);
  console.log("SCOPE_LOCK_HEAD=" + head);
  console.log("SCOPE_LOCK_CHANGED_FILES=" + changedPaths.length);
  console.log("SCOPE_LOCK_CRITICAL_FILES=" + (result.criticalPaths.join(",") || "NONE"));
  if (!result.ok) {
    console.error("SCOPE_LOCK=FAIL");
    for (const error of result.errors) console.error("SCOPE_LOCK_ERROR=" + error);
    process.exitCode = 1;
    return;
  }
  console.log("SCOPE_LOCK=PASS");
  console.log("SCOPE_LOCK_DECLARATION=" + (result.exemptOnly ? "NOT_REQUIRED_DOCS_OBSERVATIONS_ONLY" : SCOPE_MANIFEST));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replaceAll("\\\\", "/")}`).href) {
  main().catch(error => {
    console.error("SCOPE_LOCK=FAIL");
    console.error(error?.stack || String(error));
    process.exitCode = 1;
  });
}
