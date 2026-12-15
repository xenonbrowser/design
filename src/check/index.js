import { mkdirSync } from "node:fs";
import { writeReviewArtifacts } from "./artifacts.js";
import { commitBaselineUpdates, launchPinnedBrowser, runBrowserAudit } from "./browser-audit.js";
import {
  CHECK_MODES,
  DEFAULT_PACKAGE_ROOT,
  DEFAULT_SYNTHETIC_CLOCK_ISO,
  defineDesignCheckConfig,
  DESIGN_CHECK_CONTRACT_VERSION,
  MAX_ALLOWED_CHANNEL_DELTA,
  MAX_ALLOWED_PIXEL_DIFF_RATIO,
  PINNED_BROWSER,
  PROFILES,
  resolveViewport,
  validateDesignCheckConfig,
  VIEWPORT_MATRIX,
} from "./config.js";
import { contrastRatioCss, loadPackageSpec } from "./package-spec.js";
import { decodePng, diffPng, encodePng } from "./png.js";
import { runSourceAudit } from "./source-audit.js";
import { selectNextDesignRelease, validateUpdateProposal } from "./update-proposal.js";

export {
  CHECK_MODES,
  contrastRatioCss,
  decodePng,
  DEFAULT_PACKAGE_ROOT,
  DEFAULT_SYNTHETIC_CLOCK_ISO,
  defineDesignCheckConfig,
  DESIGN_CHECK_CONTRACT_VERSION,
  diffPng,
  encodePng,
  launchPinnedBrowser,
  loadPackageSpec,
  MAX_ALLOWED_CHANNEL_DELTA,
  MAX_ALLOWED_PIXEL_DIFF_RATIO,
  PINNED_BROWSER,
  PROFILES,
  resolveViewport,
  runBrowserAudit,
  runSourceAudit,
  selectNextDesignRelease,
  validateDesignCheckConfig,
  validateUpdateProposal,
  VIEWPORT_MATRIX,
  writeReviewArtifacts,
};

/**
 * Run the complete reusable Xenon Design drift, accessibility, asset, and visual verification harness.
 *
 * @param {Record<string, any>} rawConfig
 * @param {{
 *   sharedBrowser?: { browser: any; info: { name: string; version: string; platform: string; pinnedVersion?: string } };
 *   cwd?: string;
 *   playwright?: any;
 *   skipBrowser?: boolean;
 *   skipMatrix?: boolean;
 * }} [options]
 */
export async function runDesignChecks(rawConfig, options = {}) {
  const config = validateDesignCheckConfig(rawConfig);
  const sourceAudit = runSourceAudit(config);
  const shouldRunBrowser = !options.skipBrowser && config.targets.length > 0;
  const browserAudit = shouldRunBrowser
    ? await runBrowserAudit(config, { ...options, deferBaselineCommit: true })
    : undefined;

  const ok = sourceAudit.ok && (browserAudit ? browserAudit.ok : true);
  if (config.visual.artifactDir) {
    // Validate artifactDir is writable/creatable before publishing baseline updates on disk.
    mkdirSync(config.visual.artifactDir, { recursive: true });
  }
  let baselinesCommitted = false;
  if (
    ok &&
    browserAudit &&
    config.visual.baselineDir &&
    config.visual.updateBaselines &&
    browserAudit.stagedBaselines.length > 0
  ) {
    commitBaselineUpdates(config, browserAudit.browser, browserAudit.stagedBaselines);
    baselinesCommitted = true;
    for (const vr of browserAudit.visualResults) {
      if (vr.status === "captured" && vr.baselinePath) {
        vr.status = "updated";
      }
    }
  }

  const report = {
    ok,
    contractVersion: DESIGN_CHECK_CONTRACT_VERSION,
    consumer: config.consumer,
    browser: browserAudit?.browser,
    sourceAudit,
    browserAudit,
    baselinesCommitted,
  };

  let artifacts;
  let artifactError;
  if (config.visual.artifactDir) {
    try {
      artifacts = writeReviewArtifacts(report, config.visual.artifactDir, {
        saveEvidence: config.visual.saveEvidence,
      });
    } catch (err) {
      if (!baselinesCommitted) {
        throw err;
      }
      artifactError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ...report,
    artifacts,
    ...(artifactError ? { artifactError } : {}),
  };
}
