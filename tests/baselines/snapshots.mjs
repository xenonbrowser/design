import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { build as viteBuild } from "vite";

const notices = ["NOTICE.md", "TRADEMARKS.md"];

/** @param {string} repoRoot @param {string} destDir */
export function copySourcePackage(repoRoot, destDir) {
  mkdirSync(destDir, { recursive: true });
  for (const rel of ["package.json", "README.md", ...notices, "src"]) {
    cpSync(join(repoRoot, rel), join(destDir, rel), { recursive: true });
  }
  return destDir;
}

/** @type {import("vite").BuildOptions} */
export const consumerBuild = {
  outDir: "dist",
  emptyOutDir: true,
  assetsInlineLimit: 0,
  rolldownOptions: {
    output: {
      // The notice and brand policy link to each other by filename.
      assetFileNames: ({ names }) =>
        names.some((name) => notices.includes(name)) ? "assets/[name][extname]" : "assets/[name]-[hash][extname]",
    },
  },
};

export const REPO_SNAPSHOTS = Object.freeze({
  staticMarketing: Object.freeze([
    Object.freeze({ id: "static-marketing-desktop-dark", viewport: "desktop", mode: /** @type {const} */ ("dark") }),
    Object.freeze({
      id: "static-marketing-phone-portrait",
      viewport: "phone-portrait",
      mode: /** @type {const} */ ("dark"),
    }),
    Object.freeze({
      id: "static-marketing-duo-cover-portrait",
      viewport: "duo-cover-portrait",
      mode: /** @type {const} */ ("dark"),
    }),
    Object.freeze({
      id: "static-marketing-duo-unfolded-landscape",
      viewport: "duo-unfolded-landscape",
      mode: /** @type {const} */ ("dark"),
    }),
  ]),
  staticControls: Object.freeze([
    Object.freeze({ id: "static-controls-desktop-light", viewport: "desktop", mode: /** @type {const} */ ("light") }),
    Object.freeze({ id: "static-controls-desktop-rtl", viewport: "desktop", mode: /** @type {const} */ ("rtl") }),
    Object.freeze({
      id: "static-controls-phone-landscape",
      viewport: "phone-landscape",
      mode: /** @type {const} */ ("dark"),
    }),
    Object.freeze({
      id: "static-controls-duo-cover-landscape",
      viewport: "duo-cover-landscape",
      mode: /** @type {const} */ ("light"),
    }),
    Object.freeze({
      id: "static-controls-duo-unfolded-portrait",
      viewport: "duo-unfolded-portrait",
      mode: /** @type {const} */ ("dark"),
    }),
  ]),
  reactControls: Object.freeze([
    Object.freeze({ id: "react-controls-desktop-light", viewport: "desktop", mode: /** @type {const} */ ("light") }),
    Object.freeze({
      id: "react-controls-phone-compact",
      viewport: "phone-compact-portrait",
      mode: /** @type {const} */ ("large-text"),
    }),
    Object.freeze({
      id: "react-controls-duo-unfolded-portrait",
      viewport: "duo-unfolded-portrait",
      mode: /** @type {const} */ ("rtl"),
    }),
  ]),
});

/**
 * Pack @xenonbrowser/design and extract it into an isolated temp directory outside the checkout.
 *
 * @param {string} repoRoot
 * @param {string} tempDir
 * @returns {string}
 */
export function packAndExtractIsolatedPackage(repoRoot, tempDir) {
  const packOut = join(tempDir, "pack");
  const extractDir = join(tempDir, "extracted");
  mkdirSync(packOut, { recursive: true });
  mkdirSync(extractDir, { recursive: true });

  const packRes = spawnSync(process.execPath, [join(repoRoot, "scripts/pack-package.mjs"), "--out-dir", packOut], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (packRes.status !== 0) {
    throw new Error(`Failed to pack @xenonbrowser/design:\n${packRes.stderr}`);
  }

  const pkgJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
  const tgz = join(packOut, `xenonbrowser-design-${pkgJson.version}.tgz`);
  const tarRes = spawnSync("tar", ["-xzf", tgz, "-C", extractDir], { encoding: "utf8" });
  if (tarRes.status !== 0) {
    throw new Error(`Failed to extract archive:\n${tarRes.stderr}`);
  }
  return join(extractDir, "package");
}

/**
 * Copy the static HTML consumer fixture and vendor the isolated package into outDir.
 *
 * @param {string} fixturesDir
 * @param {string} pkgDir
 * @param {string} outDir
 */
export function buildIsolatedStaticConsumer(fixturesDir, pkgDir, outDir) {
  cpSync(join(fixturesDir, "static-consumer"), outDir, { recursive: true });
  const vendor = join(outDir, "vendor/xenon-design");
  cpSync(join(pkgDir, "src/styles"), join(vendor, "styles"), { recursive: true });
  cpSync(join(pkgDir, "src/assets"), join(vendor, "assets"), { recursive: true });
  for (const file of notices) cpSync(join(pkgDir, file), join(vendor, file));
}

/**
 * Build the React/Vite consumer fixture in an isolated temp workspace against the extracted package.
 *
 * @param {string} fixturesDir
 * @param {string} pkgDir
 * @param {string} outDir
 * @returns {Promise<string>}
 */
export async function buildIsolatedReactViteConsumer(fixturesDir, pkgDir, outDir) {
  mkdirSync(outDir, { recursive: true });
  const workspace = realpathSync(outDir);
  cpSync(join(fixturesDir, "vite-consumer"), workspace, { recursive: true });
  const installed = join(workspace, "node_modules/@xenonbrowser/design");
  mkdirSync(dirname(installed), { recursive: true });
  cpSync(pkgDir, installed, { recursive: true });

  await viteBuild({
    root: workspace,
    mode: "production",
    oxc: { jsx: { development: false } },
    base: "./",
    configFile: false,
    logLevel: "silent",
    build: consumerBuild,
  });

  return join(workspace, "dist");
}

/**
 * Build the canonical 3-target matrix config shared between baseline updates and verification tests.
 *
 * @param {{
 *   pkgDir: string;
 *   staticDir: string;
 *   viteDistDir: string;
 *   baselineDir: string;
 *   artifactDir: string;
 *   updateBaselines?: boolean;
 *   approvalReason?: string;
 *   saveEvidence?: boolean;
 * }} opts
 * @returns {import("../../src/check/index.js").DesignCheckConfigInput}
 */
export function createRepoDesignCheckConfig(opts) {
  return {
    consumer: "xenonbrowser/design",
    packageRoot: opts.pkgDir,
    targets: [
      {
        id: "static-marketing",
        kind: /** @type {const} */ ("static"),
        rootDir: opts.staticDir,
        entryPath: "index.html",
        profiles: [/** @type {const} */ ("marketing"), /** @type {const} */ ("app")],
        viewports: [...new Set(REPO_SNAPSHOTS.staticMarketing.map((s) => s.viewport))],
        modes: [...new Set(REPO_SNAPSHOTS.staticMarketing.map((s) => s.mode))],
        snapshots: REPO_SNAPSHOTS.staticMarketing,
      },
      {
        id: "static-controls",
        kind: /** @type {const} */ ("static"),
        rootDir: opts.staticDir,
        entryPath: "controls/index.html",
        profiles: [/** @type {const} */ ("marketing"), /** @type {const} */ ("app")],
        viewports: [...new Set(REPO_SNAPSHOTS.staticControls.map((s) => s.viewport))],
        modes: [...new Set(REPO_SNAPSHOTS.staticControls.map((s) => s.mode))],
        snapshots: REPO_SNAPSHOTS.staticControls,
      },
      {
        id: "react-vite-controls",
        kind: /** @type {const} */ ("react"),
        rootDir: opts.viteDistDir,
        entryPath: "index.html",
        profiles: [/** @type {const} */ ("marketing"), /** @type {const} */ ("app")],
        viewports: [...new Set(REPO_SNAPSHOTS.reactControls.map((s) => s.viewport))],
        modes: [...new Set(REPO_SNAPSHOTS.reactControls.map((s) => s.mode))],
        snapshots: REPO_SNAPSHOTS.reactControls,
      },
    ],
    sourceAudit: {
      roots: [opts.staticDir],
      allowedVendoredDirs: ["vendor/xenon-design"],
      exceptions: [
        {
          rule: "remote-runtime-load",
          pathGlob: "vendor/xenon-design/assets/fonts/Unbounded-LICENSE.txt",
          reason: "Third-party SIL OFL 1.1 legal text reference",
          owner: "xenonbrowser/design",
        },
      ],
    },
    visual: {
      baselineDir: opts.baselineDir,
      artifactDir: opts.artifactDir,
      maxPixelDiffRatio: 0,
      maxChannelDelta: 0,
      updateBaselines: Boolean(opts.updateBaselines),
      approvalReason: opts.approvalReason,
      saveEvidence: opts.saveEvidence ?? true,
    },
  };
}
