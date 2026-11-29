import test from "node:test";
import assert from "node:assert/strict";
import { evaluateScope, isCriticalPath, isPolicyCriticalPath, matchesAllowedPath } from "../scope-guard.mjs";

const baseScope = (overrides = {}) => ({
  schemaVersion: 1,
  purpose: "Add CI-only scope and version integrity controls.",
  allowedPaths: ["tools/**", ".github/workflows/**", ".github/sprint-scope.json"],
  criticalPathAuthorization: { approved: false, paths: [] },
  ...overrides,
});

test("documentation and observations changes do not require a scope declaration", () => {
  const result = evaluateScope({
    changedPaths: ["docs/readme.md", "observations/inbox/batch.json"],
    scopeManifestChanged: false,
    scopeManifest: null,
  });
  assert.equal(result.ok, true);
  assert.equal(result.exemptOnly, true);
});

test("code changes fail when the PR does not modify the scope manifest", () => {
  const result = evaluateScope({
    changedPaths: ["tools/new-check.mjs"],
    scopeManifestChanged: false,
    scopeManifest: null,
  });
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /without .* being included/);
});

test("declared, in-scope code changes pass", () => {
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json", "tools/new-check.mjs", "docs/change.md"],
    scopeManifestChanged: true,
    scopeManifest: baseScope({
      criticalPathAuthorization: {
        approved: true,
        paths: [".github/sprint-scope.json"],
        approver: "1interprete1",
        approvedAt: "2026-11-29T15:18:00-06:00",
        approvalReference: "Unit test authorization for the changed scope manifest",
        reason: "Explicitly authorize this policy declaration fixture so the positive path verifies exact-path accounting.",
      },
    }),
  });
  assert.equal(result.ok, true, result.errors.join("; "));
});

test("out-of-scope paths fail", () => {
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json", "tools/new-check.mjs", "extension/unlisted.js"],
    scopeManifestChanged: true,
    scopeManifest: baseScope(),
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("Out-of-scope path: extension/unlisted.js")));
});

test("critical call-path changes fail without explicit authorization", () => {
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json", "extension/background.js"],
    scopeManifestChanged: true,
    scopeManifest: baseScope({ allowedPaths: ["extension/background.js"] }),
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("explicit criticalPathAuthorization")));
});

test("critical authorization must list every exact changed critical path", () => {
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json", "extension/background.js", "extension/mic-guard-main.js"],
    scopeManifestChanged: true,
    scopeManifest: baseScope({
      allowedPaths: ["extension/**"],
      criticalPathAuthorization: {
        approved: true,
        paths: ["extension/background.js"],
        approver: "1interprete1",
        approvedAt: "2026-11-29T12:00:00-06:00",
        approvalReference: "Operator authorization recorded for this PR",
        reason: "Explicitly authorized critical path change with matching controlled-call validation plan.",
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("extension/mic-guard-main.js")));
});

test("critical path can pass only with complete explicit authorization", () => {
  const paths = ["extension/background.js"];
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json", ...paths],
    scopeManifestChanged: true,
    scopeManifest: baseScope({
      allowedPaths: ["extension/background.js"],
      criticalPathAuthorization: {
        approved: true,
        paths: [".github/sprint-scope.json", ...paths],
        approver: "1interprete1",
        approvedAt: "2026-11-29T12:00:00-06:00",
        approvalReference: "Operator authorization record OPR-2026-11-29-01",
        reason: "Operator explicitly authorized this critical path modification and defined a controlled validation plan.",
      },
    }),
  });
  assert.equal(result.ok, true, result.errors.join("; "));
});

test("critical path classification covers live captions and Windows UIA bridge", () => {
  assert.equal(isCriticalPath("extension/live-caption-core.js"), true);
  assert.equal(isCriticalPath("extension/live-caption-overlay.js"), true);
  assert.equal(isCriticalPath("bridge/windows-uia/Host.cs"), true);
  assert.equal(isCriticalPath("extension/other.js"), false);
});

test("allowed glob patterns are path-segment aware", () => {
  assert.equal(matchesAllowedPath("tools/scope-guard.mjs", "tools/**"), true);
  assert.equal(matchesAllowedPath("tools/a/b.mjs", "tools/*.mjs"), false);
  assert.equal(matchesAllowedPath("extension/background.js", "extension/**"), true);
  assert.equal(matchesAllowedPath("../manifest.json", "**"), false);
});

test("scope policy, workflow and manifest files are themselves critical", () => {
  for (const path of [
    ".github/sprint-scope.json",
    ".github/workflows/scope-guard.yml",
    ".github/workflows/version-consistency.yml",
    ".github/workflows/package-integrity.yml",
    "tools/scope-guard.mjs",
    "tools/version-consistency.mjs",
    "tools/tests/scope-guard-test.mjs",
    "tools/tests/version-consistency-test.mjs",
  ]) {
    assert.equal(isPolicyCriticalPath(path), true, path);
    assert.equal(isCriticalPath(path), true, path);
  }
});

test("scope-manifest-only change cannot bypass policy authorization", () => {
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json"],
    scopeManifestChanged: true,
    scopeManifest: baseScope(),
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("explicit criticalPathAuthorization")));
});

test("policy engine change requires explicit manifest authorization", () => {
  const result = evaluateScope({
    changedPaths: [".github/sprint-scope.json", "tools/scope-guard.mjs"],
    scopeManifestChanged: true,
    scopeManifest: baseScope({
      allowedPaths: [".github/sprint-scope.json", "tools/scope-guard.mjs"],
      criticalPathAuthorization: {
        approved: false,
        paths: [],
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => error.includes("explicit criticalPathAuthorization")));
});
