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

// Standing, bounded operator authorization; policy comes exclusively from trusted main.
// The immutable floor is the installed 0.10.64 cut, not a candidate-declared baseline.
export const ROUTINE_RELEASE_POLICY = Object.freeze({
  id: "SI-ROUTINE-20261209-R01",
  floor: "6b7d9f50b149dd92cd0b5b73eab538ddaf79ff4d",
  authority: "Interprete, 2026-12-09, OBS conversation 6b199eec-3008-83e8-8358-055f6022a985: replace repetitive approval friction while preserving prior work."
});
const routineRuntime = new Set([
  "extension/background.js", "extension/content.js", "extension/presence-guard.js",
  "extension/quick-autoanswer-widget.js", "extension/telemetry-db.js",
  "extension/observability-relay.js", "extension/observation-sync.js",
  "extension/missed-call-observation.js", "extension/ui/dashboard-navigation.js",
  "extension/ui/popup.js", "extension/ui/popup.html", "extension/ui/popup.css"
]);
const releaseMetadata = new Set([
  "INSTALAR.ps1", "PROBAR.ps1", "INSTRUCCIONES-ENTREGA.txt",
  "README.md", "extension/README.md", ".github/workflows/extension-package.yml"
]);
const isVersion = v => typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v);
const higherPatch = (oldV, newV) => {
  if (!isVersion(oldV) || !isVersion(newV)) return false;
  const a = oldV.split(".").map(Number), b = newV.split(".").map(Number);
  return a.every(Number.isSafeInteger) && b.every(Number.isSafeInteger)
    && a[0] === b[0] && a[1] === b[1] && b[2] > a[2];
};
export function evaluateRoutineAuthorization(e) {
  const reasons = [];
  if (e.mode !== "AUTOMATIC_TRUSTED") reasons.push("automatic trusted provenance required");
  if (!e.sameRepo) reasons.push("same repository required");
  if (!e.auditPassed) reasons.push("successful exact audit required");
  if (!e.baselineAncestor || !e.trustedBaseAncestor) reasons.push("certified ancestry required");
  if (!e.reference || !e.reference.includes(ROUTINE_RELEASE_POLICY.id)) reasons.push("standing authority reference missing");
  if (!higherPatch(e.baselineVersion, e.candidateVersion)) reasons.push("strict patch version increase required");
  if (!e.manifestVersionOnly) reasons.push("manifest capability or configuration change");
  if (!e.inventorySamePaths) reasons.push("inventory path set changed");
  if (!e.trustedPolicyIntact) reasons.push("trusted enforcement change");
  for (const c of e.changes || []) {
    if (c.path === SCOPE_MANIFEST) {
      if (c.status !== "M") reasons.push("scope declaration not a modification");
      continue;
    }
    if (c.trustedPolicyInherited === true && c.status !== "D") continue;
    if (c.status !== "M") {
      if (c.status === "A" && isPolicyExempt(c.path)) continue;
      reasons.push("non-modification path: " + c.path);
      continue;
    }
    if (c.sameMode === false) { reasons.push("file mode changed: " + c.path); continue; }
    if (isPolicyExempt(c.path) || c.path === "payload-sha256.json" || c.path === "manifest.json") continue;
    if (routineRuntime.has(c.path)) continue;
    if ((releaseMetadata.has(c.path) || c.path.startsWith("tools/")) && c.versionOnly === true) continue;
    reasons.push("outside routine standing scope: " + c.path);
  }
  return { ok: reasons.length === 0, reasons };
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
function inventoryPaths(value) {
  if (!Array.isArray(value?.files)) throw Error("invalid inventory");
  const paths = value.files.map(e => e.path);
  if (paths.some(p => typeof p !== "string" || !p || p.startsWith("/") || p.includes("\\") || p.split("/").includes("..")) || new Set(paths).size !== paths.length) throw Error("invalid inventory paths");
  return paths.sort();
}
export function inspectRoutineRelease({root = process.cwd(), base, head, mode, sameRepo, auditPassed}) {
  const ancestor = (a,b) => {
    try { git(root, ["merge-base", "--is-ancestor", a, b]); return true; }
    catch { return false; }
  };
  const floor = ROUTINE_RELEASE_POLICY.floor;
  const baselineAncestor = ancestor(floor, head);
  const trustedBaseAncestor = ancestor(base, head);
  const baseline = ancestor(floor, base) ? base : floor;
  const show = (sha, p) => git(root, ["show", sha + ":" + p]);
  const entry = (sha,p) => git(root, ["ls-tree", sha, "--", p]).split("\t")[0].trim().split(/\s+/);
  const statusList = (a,b) => {
    const raw = git(root, ["diff","--name-status","-z","--no-renames",a,b,"--"]).split("\0").filter(Boolean);
    if (raw.length % 2) throw Error("unexpected git change records");
    const out=[]; for(let i=0;i<raw.length;i+=2) out.push({status:raw[i],path:raw[i+1]}); return out;
  };
  try {
    const oldM = JSON.parse(show(baseline,"manifest.json")), newM = JSON.parse(show(head,"manifest.json"));
    const oldV=oldM.version,newV=newM.version;
    delete oldM.version; delete newM.version;
    const scope=JSON.parse(show(head,SCOPE_MANIFEST));
    const baseChanges=statusList(base,head);
    const trustedPolicyIntact = !baseChanges.some(c => c.path !== SCOPE_MANIFEST && isPolicyCriticalPath(c.path));
    const changes=statusList(baseline,head).map(c=>{
      const p=c.path;
      if (p!==SCOPE_MANIFEST && isPolicyCriticalPath(p) && !baseChanges.some(x=>x.path===p))
        return {...c,trustedPolicyInherited:true};
      if (c.status!=="M") return c;
      const oldEntry=entry(baseline,p),newEntry=entry(head,p);
      const sameMode=oldEntry[0]===newEntry[0] && oldEntry[1]==="blob" && newEntry[1]==="blob" && /^100(644|755)$/.test(newEntry[0]);
      if (releaseMetadata.has(p) || p.startsWith("tools/")) {
        const before=show(baseline,p),after=show(head,p);
        return {...c,sameMode,versionOnly:isVersion(oldV)&&isVersion(newV)&&before.includes(oldV)&&before.split(oldV).join(newV)===after};
      }
      return {...c,sameMode};
    });
    const e={mode,sameRepo,auditPassed,baselineAncestor,trustedBaseAncestor,reference:scope.criticalPathAuthorization?.approvalReference,
      baselineVersion:oldV,candidateVersion:newV,manifestVersionOnly:JSON.stringify(canonical(oldM))===JSON.stringify(canonical(newM)),
      inventorySamePaths:JSON.stringify(inventoryPaths(JSON.parse(show(baseline,"payload-sha256.json"))))===JSON.stringify(inventoryPaths(JSON.parse(show(head,"payload-sha256.json")))),
      trustedPolicyIntact,changes};
    return {...evaluateRoutineAuthorization(e),baseline,policy:ROUTINE_RELEASE_POLICY.id};
  } catch(error) {
    return {ok:false,reasons:["unable to verify trusted routine evidence: "+String(error.message||error)],baseline,policy:ROUTINE_RELEASE_POLICY.id};
  }
}
