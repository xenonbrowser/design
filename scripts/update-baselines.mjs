#!/usr/bin/env node
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runDesignChecks } from "../src/check/index.js";
import {
  buildIsolatedReactViteConsumer,
  buildIsolatedStaticConsumer,
  createRepoDesignCheckConfig,
  packAndExtractIsolatedPackage,
} from "../tests/baselines/snapshots.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURES_DIR = join(REPO_ROOT, "tests/fixtures");
const BASELINES_DIR = join(REPO_ROOT, "tests/baselines");

const { values } = parseArgs({
  options: {
    reason: { type: "string" },
  },
  strict: true,
});

if (!values.reason || values.reason.trim().length < 5) {
  throw new Error('Explicit baseline approval requires --reason "<why visual baselines changed>"');
}

using temp = mkdtempDisposableSync(join(tmpdir(), "xenon-design-baselines-"));
const pkgDir = packAndExtractIsolatedPackage(REPO_ROOT, join(temp.path, "pkg"));
const staticDir = join(temp.path, "static-out");
buildIsolatedStaticConsumer(FIXTURES_DIR, pkgDir, staticDir);
const viteDistDir = await buildIsolatedReactViteConsumer(FIXTURES_DIR, pkgDir, join(temp.path, "vite-work"));

const report = await runDesignChecks(
  createRepoDesignCheckConfig({
    pkgDir,
    staticDir,
    viteDistDir,
    baselineDir: BASELINES_DIR,
    artifactDir: join(REPO_ROOT, "dist/design-check-artifacts"),
    updateBaselines: true,
    approvalReason: values.reason.trim(),
    saveEvidence: true,
  }),
  { cwd: REPO_ROOT },
);

if (!report.ok) {
  console.error(
    JSON.stringify(
      {
        sourceFindings: report.sourceAudit.findings,
        browserFindings: report.browserAudit?.findings ?? [],
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      updatedPlatform: process.platform,
      browser: report.browser,
      snapshots: report.browserAudit?.visualResults.length ?? 0,
      baselineDir: BASELINES_DIR,
    },
    null,
    2,
  ),
);
