import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildIsolatedReactViteConsumer,
  buildIsolatedStaticConsumer,
  createRepoDesignCheckConfig,
  packAndExtractIsolatedPackage,
} from "./baselines/snapshots.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK_ENTRY = join(REPO_ROOT, "src/check/index.js");
const FIXTURES_DIR = join(REPO_ROOT, "tests/fixtures");
const BASELINES_DIR = join(REPO_ROOT, "tests/baselines");

interface CheckFinding {
  rule: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
  target?: string;
}

interface VisualSnapshotResult {
  id: string;
  status: "matched" | "updated" | "missing-baseline" | "diff" | "captured";
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  actualBuffer?: Buffer;
  pngBuffer?: Buffer;
  expectedPath?: string;
  actualPath?: string;
  diffPath?: string;
}

interface DesignCheckReport {
  ok: boolean;
  contractVersion: number;
  browser?: { name: string; version: string; platform: string };
  sourceAudit: {
    ok: boolean;
    findings: CheckFinding[];
    appliedExceptions: Array<{ rule: string; file: string; reason: string }>;
  };
  browserAudit?: {
    ok: boolean;
    findings: CheckFinding[];
    matrixResults: Array<{
      targetId: string;
      profile: string;
      viewport: string;
      mode: string;
      ok: boolean;
      findings: CheckFinding[];
    }>;
    visualResults: VisualSnapshotResult[];
  };
  artifacts?: {
    reportJsonPath: string;
    reportHtmlPath: string;
    diffFiles: string[];
    captureFiles: string[];
  };
}

interface SharedBrowserHandle {
  browser: unknown;
  info: { name: string; version: string; platform: string };
  close: () => Promise<void>;
}

interface DesignCheckModule {
  DESIGN_CHECK_CONTRACT_VERSION: number;
  PINNED_BROWSER: {
    name: string;
    playwrightVersion: string;
    chromiumRevision: string;
    browserVersion: string;
  };
  VIEWPORT_MATRIX: ReadonlyArray<{
    id: string;
    width: number;
    height: number;
    deviceScaleFactor: number;
    hasTouch: boolean;
    isMobile: boolean;
    category: "desktop" | "phone" | "duo";
  }>;
  PROFILES: readonly ["marketing", "app"];
  CHECK_MODES: readonly ["light", "dark", "reduced-motion", "large-text", "rtl", "keyboard-focus"];
  validateDesignCheckConfig: (config: Record<string, unknown>) => Record<string, unknown>;
  launchPinnedBrowser: (options?: { cwd?: string }) => Promise<SharedBrowserHandle>;
  runDesignChecks: (
    config: object,
    options?: { sharedBrowser?: SharedBrowserHandle; cwd?: string; skipMatrix?: boolean },
  ) => Promise<DesignCheckReport>;
  diffPng: (
    expected: Buffer,
    actual: Buffer,
    options?: { maxChannelDelta?: number; maxPixelDiffRatio?: number },
  ) => {
    match: boolean;
    diffPixels: number;
    totalPixels: number;
    diffRatio: number;
    diffPngBuffer: Buffer | null;
  };
}

let cachedBrowser: SharedBrowserHandle | null = null;

let sharedFixtureTemp: ReturnType<typeof mkdtempDisposableSync> | null = null;
let sharedPkgDir = "";
let sharedStaticDir = "";
let sharedViteDistDir = "";

beforeAll(async () => {
  sharedFixtureTemp = mkdtempDisposableSync(join(tmpdir(), "xenon-design-shared-fixtures-"));
  sharedPkgDir = packAndExtractIsolatedPackage(REPO_ROOT, join(sharedFixtureTemp.path, "pkg"));
  sharedStaticDir = join(sharedFixtureTemp.path, "static-out");
  buildIsolatedStaticConsumer(FIXTURES_DIR, sharedPkgDir, sharedStaticDir);
  sharedViteDistDir = await buildIsolatedReactViteConsumer(
    FIXTURES_DIR,
    sharedPkgDir,
    join(sharedFixtureTemp.path, "vite-work"),
  );
});

afterAll(async () => {
  if (cachedBrowser) {
    await cachedBrowser.close();
    cachedBrowser = null;
  }
  sharedFixtureTemp?.[Symbol.dispose]();
  sharedFixtureTemp = null;
});

async function loadCheckerFromDir(pkgDir: string): Promise<DesignCheckModule> {
  const entry = join(pkgDir, "src/check/index.js");
  expect(existsSync(entry), `Missing packaged checker entry ${entry}`).toBe(true);
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as {
    exports?: Record<string, unknown>;
  };
  expect(pkg.exports?.["./check"], 'Missing package export "./check"').toBeDefined();
  return (await import(pathToFileURL(entry).href)) as DesignCheckModule;
}

async function getSharedBrowser(mod: DesignCheckModule): Promise<SharedBrowserHandle> {
  if (!cachedBrowser) {
    cachedBrowser = await mod.launchPinnedBrowser({ cwd: REPO_ROOT });
  }
  return cachedBrowser;
}

describe("@xenonbrowser/design reusable visual, accessibility, and asset drift checker", () => {
  it("exports the configuration contract, rejects broad screenshot thresholds and undocumented exceptions, and blocks baseline updates in CI", async () => {
    expect(existsSync(CHECK_ENTRY), "Missing reusable checker entry src/check/index.js").toBe(true);
    const mod = await loadCheckerFromDir(REPO_ROOT);

    expect(mod.DESIGN_CHECK_CONTRACT_VERSION).toBe(1);
    expect(mod.PROFILES).toEqual(["marketing", "app"]);
    expect(mod.CHECK_MODES).toEqual(["light", "dark", "reduced-motion", "large-text", "rtl", "keyboard-focus"]);

    const categories = new Set(mod.VIEWPORT_MATRIX.map((v) => v.category));
    expect(categories).toEqual(new Set(["desktop", "phone", "duo"]));
    expect(mod.VIEWPORT_MATRIX.filter((v) => v.category === "phone").length).toBeGreaterThanOrEqual(3);
    expect(mod.VIEWPORT_MATRIX.filter((v) => v.category === "duo").length).toBeGreaterThanOrEqual(4);

    // Broad screenshot thresholds must be rejected.
    expect(() =>
      mod.validateDesignCheckConfig({
        consumer: "test-consumer",
        targets: [],
        visual: { maxPixelDiffRatio: 0.05 },
      }),
    ).toThrow(/threshold|maxPixelDiffRatio/iu);

    // Undocumented exception (missing reason) must be rejected.
    expect(() =>
      mod.validateDesignCheckConfig({
        consumer: "test-consumer",
        targets: [],
        sourceAudit: {
          roots: [],
          exceptions: [{ rule: "hardcoded-brand-value", pathGlob: "src/**", reason: "" }],
        },
      }),
    ).toThrow(/reason/iu);

    // Snapshot viewports must exist on their target; custom target viewports and duplicate snapshot IDs are validated.
    expect(() =>
      mod.validateDesignCheckConfig({
        consumer: "test-consumer",
        targets: [
          {
            id: "only-desktop",
            kind: "static",
            rootDir: REPO_ROOT,
            viewports: ["desktop"],
            snapshots: [{ id: "snap-missing-vp", viewport: "phone-portrait", mode: "light" }],
          },
        ],
      }),
    ).toThrow(/viewport/iu);

    const customVpConfig = mod.validateDesignCheckConfig({
      consumer: "test-consumer",
      targets: [
        {
          id: "custom-vp-target",
          kind: "static",
          rootDir: REPO_ROOT,
          viewports: [{ id: "tablet-custom", width: 834, height: 1112, deviceScaleFactor: 2 }],
          snapshots: [{ id: "snap-custom", viewport: "tablet-custom", mode: "light" }],
        },
      ],
    });
    expect(customVpConfig.targets).toHaveLength(1);

    expect(() =>
      mod.validateDesignCheckConfig({
        consumer: "test-consumer",
        targets: [
          {
            id: "t1",
            kind: "static",
            rootDir: REPO_ROOT,
            viewports: ["desktop"],
            snapshots: [{ id: "dup-snap", viewport: "desktop", mode: "light" }],
          },
          {
            id: "t2",
            kind: "static",
            rootDir: REPO_ROOT,
            viewports: ["desktop"],
            snapshots: [{ id: "dup-snap", viewport: "desktop", mode: "dark" }],
          },
        ],
      }),
    ).toThrow(/Duplicate snapshot id/iu);

    expect(() =>
      mod.validateDesignCheckConfig({
        consumer: "test-consumer",
        targets: [
          {
            id: "reserved-snap",
            kind: "static",
            rootDir: REPO_ROOT,
            viewports: ["desktop"],
            snapshots: [{ id: "__proto__", viewport: "desktop", mode: "light" }],
          },
        ],
      }),
    ).toThrow(/invalid or reserved/iu);

    // Updating baselines while CI=true or without a documented approvalReason must be blocked.
    const prevCi = process.env.CI;
    process.env.CI = "true";
    try {
      expect(() =>
        mod.validateDesignCheckConfig({
          consumer: "test-consumer",
          targets: [],
          visual: { updateBaselines: true, approvalReason: "CI guard verification" },
        }),
      ).toThrow(/CI/u);
    } finally {
      if (prevCi === undefined) {
        delete process.env.CI;
      } else {
        process.env.CI = prevCi;
      }
    }

    const prevCiForReason = process.env.CI;
    delete process.env.CI;
    try {
      expect(() =>
        mod.validateDesignCheckConfig({
          consumer: "test-consumer",
          targets: [],
          visual: { updateBaselines: true },
        }),
      ).toThrow(/approvalReason/iu);
    } finally {
      if (prevCiForReason !== undefined) {
        process.env.CI = prevCiForReason;
      }
    }
  });

  it("demonstrates passing and failing fixtures for changed token, broken asset, inaccessible control, hardcoded/duplicate/divergent drift, third-party loads, and unexpected visual shift", async () => {
    expect(existsSync(CHECK_ENTRY), "Missing reusable checker entry src/check/index.js").toBe(true);

    using temp = mkdtempDisposableSync(join(tmpdir(), "xenon-design-drift-fixtures-"));
    const pkgDir = packAndExtractIsolatedPackage(REPO_ROOT, join(temp.path, "pkg"));
    const mod = await loadCheckerFromDir(pkgDir);
    const sharedBrowser = await getSharedBrowser(mod);

    const staticClean = join(temp.path, "static-clean");
    buildIsolatedStaticConsumer(FIXTURES_DIR, pkgDir, staticClean);
    const baselineDir = join(temp.path, "baselines");
    const artifactDir = join(temp.path, "artifacts-clean");

    // 1. Clean baseline capture & exact passing check.
    const baseConfig = {
      consumer: "isolated-static-fixture",
      packageRoot: pkgDir,
      targets: [
        {
          id: "static-controls",
          kind: "static",
          rootDir: staticClean,
          entryPath: "controls/index.html",
          profiles: ["marketing", "app"],
          viewports: ["desktop"],
          modes: ["light", "dark", "keyboard-focus"],
          snapshots: [{ id: "controls-desktop-light", viewport: "desktop", mode: "light" }],
        },
      ],
      sourceAudit: {
        roots: [staticClean],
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
        baselineDir,
        artifactDir,
        maxPixelDiffRatio: 0,
        maxChannelDelta: 0,
      },
    };

    const seed = await mod.runDesignChecks(
      { ...baseConfig, visual: { ...baseConfig.visual, baselineDir: null } },
      { sharedBrowser, cwd: REPO_ROOT },
    );
    expect(seed.ok, JSON.stringify(seed.sourceAudit.findings.concat(seed.browserAudit?.findings ?? []))).toBe(true);
    const seedPng = seed.browserAudit?.visualResults[0]?.actualBuffer;
    expect(Buffer.isBuffer(seedPng)).toBe(true);
    const seedBaselineDir = join(baselineDir, "png", process.platform);
    mkdirSync(seedBaselineDir, { recursive: true });
    writeFileSync(join(seedBaselineDir, "controls-desktop-light.png"), seedPng as Buffer);

    const cleanPass = await mod.runDesignChecks(baseConfig, { sharedBrowser, cwd: REPO_ROOT });
    expect(cleanPass.ok).toBe(true);
    expect(cleanPass.browserAudit?.visualResults[0]?.status).toBe("matched");
    expect(cleanPass.browserAudit?.visualResults[0]?.diffPixels).toBe(0);

    // 2-5. Run failing fixtures concurrently: changed token, broken asset + third-party load,
    // inaccessible control, and unexpected visual shift.
    const changedTokenDir = join(temp.path, "fail-changed-token");
    cpSync(staticClean, changedTokenDir, { recursive: true });
    const tokensCssPath = join(changedTokenDir, "vendor/xenon-design/styles/tokens.css");
    writeFileSync(
      tokensCssPath,
      readFileSync(tokensCssPath, "utf8").replace("--xn-color-surface: #f8fafd;", "--xn-color-surface: #123456;"),
      "utf8",
    );

    const brokenAssetDir = join(temp.path, "fail-broken-asset");
    cpSync(staticClean, brokenAssetDir, { recursive: true });
    rmSync(join(brokenAssetDir, "vendor/xenon-design/assets/symbol.svg"));
    const brokenHtmlPath = join(brokenAssetDir, "controls/index.html");
    writeFileSync(
      brokenHtmlPath,
      readFileSync(brokenHtmlPath, "utf8").replace(
        "</head>",
        '<link rel="stylesheet" href="https://cdn.example.invalid/drift.css" /></head>',
      ),
      "utf8",
    );

    const inaccessibleDir = join(temp.path, "fail-inaccessible");
    cpSync(staticClean, inaccessibleDir, { recursive: true });
    const a11yHtmlPath = join(inaccessibleDir, "controls/index.html");
    writeFileSync(
      a11yHtmlPath,
      readFileSync(a11yHtmlPath, "utf8")
        .replace(
          "</head>",
          "<style>[data-xn-surface] :focus-visible { outline: none; box-shadow: none; }</style></head>",
        )
        .replace(
          "</body>",
          '<section data-xn-surface="app"><button data-xn-button="icon" type="button"><svg viewBox="0 0 24 24"></svg></button></section></body>',
        ),
      "utf8",
    );

    const visualShiftDir = join(temp.path, "fail-visual-shift");
    cpSync(staticClean, visualShiftDir, { recursive: true });
    const shiftHtmlPath = join(visualShiftDir, "controls/index.html");
    writeFileSync(
      shiftHtmlPath,
      readFileSync(shiftHtmlPath, "utf8").replace(
        "</style>",
        "\n      [data-xn-header] { padding-block-start: 48px; }\n    </style>",
      ),
      "utf8",
    );
    const shiftArtifacts = join(temp.path, "artifacts-shift");

    const [tokenFail, assetFail, a11yFail, shiftFail] = await Promise.all([
      mod.runDesignChecks(
        {
          ...baseConfig,
          targets: [{ ...baseConfig.targets[0], rootDir: changedTokenDir }],
          sourceAudit: { ...baseConfig.sourceAudit, roots: [changedTokenDir] },
          visual: { ...baseConfig.visual, artifactDir: join(temp.path, "artifacts-token") },
        },
        { sharedBrowser, cwd: REPO_ROOT },
      ),
      mod.runDesignChecks(
        {
          ...baseConfig,
          targets: [{ ...baseConfig.targets[0], rootDir: brokenAssetDir }],
          sourceAudit: { ...baseConfig.sourceAudit, roots: [brokenAssetDir] },
          visual: { ...baseConfig.visual, artifactDir: join(temp.path, "artifacts-asset") },
        },
        { sharedBrowser, cwd: REPO_ROOT },
      ),
      mod.runDesignChecks(
        {
          ...baseConfig,
          targets: [{ ...baseConfig.targets[0], rootDir: inaccessibleDir }],
          sourceAudit: { ...baseConfig.sourceAudit, roots: [inaccessibleDir] },
          visual: { ...baseConfig.visual, artifactDir: join(temp.path, "artifacts-a11y") },
        },
        { sharedBrowser, cwd: REPO_ROOT },
      ),
      mod.runDesignChecks(
        {
          ...baseConfig,
          targets: [{ ...baseConfig.targets[0], rootDir: visualShiftDir }],
          sourceAudit: { ...baseConfig.sourceAudit, roots: [visualShiftDir] },
          visual: { ...baseConfig.visual, artifactDir: shiftArtifacts },
        },
        { sharedBrowser, cwd: REPO_ROOT },
      ),
    ]);

    expect(tokenFail.ok).toBe(false);
    const tokenRules = [...tokenFail.sourceAudit.findings, ...(tokenFail.browserAudit?.findings ?? [])].map(
      (f) => f.rule,
    );
    expect(tokenRules).toContain("token-drift");

    expect(assetFail.ok).toBe(false);
    const assetRules = [...assetFail.sourceAudit.findings, ...(assetFail.browserAudit?.findings ?? [])].map(
      (f) => f.rule,
    );
    expect(assetRules).toContain("broken-local-asset");
    expect(assetRules).toContain("broken-runtime-asset");
    expect(assetRules).toContain("remote-runtime-load");
    expect(assetRules).toContain("unexpected-third-party-request");

    expect(a11yFail.ok).toBe(false);
    const a11yRules = [...a11yFail.sourceAudit.findings, ...(a11yFail.browserAudit?.findings ?? [])].map((f) => f.rule);
    expect(a11yRules).toContain("inaccessible-control");
    expect(a11yRules).toContain("divergent-control");

    expect(shiftFail.ok).toBe(false);
    const snap = shiftFail.browserAudit?.visualResults[0];
    expect(snap?.status).toBe("diff");
    expect(snap?.diffPixels).toBeGreaterThan(0);
    expect(shiftFail.artifacts?.diffFiles.length).toBeGreaterThanOrEqual(3);
    expect(existsSync(shiftFail.artifacts?.reportJsonPath ?? "")).toBe(true);
    expect(existsSync(shiftFail.artifacts?.reportHtmlPath ?? "")).toBe(true);

    // 6. Source drift: hardcoded brand color, duplicate font/logo copy, divergent control, documented exception,
    // missing audit root, shared token drift, missing theme block, and implicit nested <label> acceptance.
    const sourceDriftDir = join(temp.path, "fail-source-drift");
    mkdirSync(join(sourceDriftDir, "src/product"), { recursive: true });
    mkdirSync(join(sourceDriftDir, "vendor/xenon-design/styles"), { recursive: true });
    writeFileSync(
      join(sourceDriftDir, "src/app.css"),
      ".hero { background: #0f1d52; }\n[data-xn-button] { color: #f0f6ff !important; }\n",
      "utf8",
    );
    writeFileSync(
      join(sourceDriftDir, "src/product/marketing-hero.css"),
      ".product-banner { background: #0f1d52; }\n",
      "utf8",
    );
    writeFileSync(
      join(sourceDriftDir, "src/form.html"),
      '<!doctype html><html><head><link rel="canonical" href="https://example.invalid/page" /><link rel="alternate" hreflang="de" href="https://example.invalid/de/page" /></head><body><span id="act">Delete</span><span id="obj">item</span><button data-xn-button="icon" data-xn-tooltip="Delete item" aria-labelledby="act obj" type="button"><svg viewBox="0 0 24 24"></svg></button><label>Email <input type="email" /></label></body></html>',
      "utf8",
    );
    // Change a shared root token (--xn-control-min-target) while leaving marked theme blocks intact.
    writeFileSync(
      join(sourceDriftDir, "vendor/xenon-design/styles/tokens.css"),
      readFileSync(join(pkgDir, "src/styles/tokens.css"), "utf8").replace(
        "--xn-control-min-target: 2.75rem;",
        "--xn-control-min-target: 2rem;",
      ),
      "utf8",
    );
    cpSync(join(pkgDir, "src/assets/symbol.svg"), join(sourceDriftDir, "src/copied-brand-mark.svg"));

    const driftResult = await mod.runDesignChecks(
      {
        consumer: "source-drift-fixture",
        packageRoot: pkgDir,
        targets: [],
        sourceAudit: {
          roots: [sourceDriftDir, join(temp.path, "nonexistent-root-dir")],
          exceptions: [
            {
              rule: "hardcoded-brand-value",
              pathGlob: "src/product/**",
              reason: "Product-specific illustration backdrop outside shared UI tokens",
              owner: "xenonbrowser/browser",
            },
          ],
        },
      },
      { cwd: REPO_ROOT },
    );
    expect(driftResult.ok).toBe(false);
    const driftRules = driftResult.sourceAudit.findings.map((f) => f.rule);
    expect(driftRules).toContain("hardcoded-brand-value");
    expect(driftRules).toContain("duplicate-font-or-logo");
    expect(driftRules).toContain("divergent-control");
    expect(driftRules).toContain("missing-audit-root");
    expect(driftRules).toContain("token-drift");
    // Implicit <label>Email <input></label>, multi-ID aria-labelledby, and non-fetching
    // canonical/alternate <link> tags must NOT trigger false findings.
    expect(driftRules).not.toContain("inaccessible-control");
    expect(driftRules).not.toContain("remote-runtime-load");
    expect(
      driftResult.sourceAudit.appliedExceptions.some((e) => e.file.endsWith("src/product/marketing-hero.css")),
    ).toBe(true);

    // 7. Decorative box-shadow without focus delta must fail keyboard-focus mode, and
    // failed baseline approval must NOT overwrite existing baseline PNGs on disk.
    const decorativeFocusDir = join(temp.path, "fail-decorative-shadow");
    cpSync(staticClean, decorativeFocusDir, { recursive: true });
    writeFileSync(
      join(decorativeFocusDir, "controls/index.html"),
      readFileSync(join(decorativeFocusDir, "controls/index.html"), "utf8").replace(
        "</head>",
        "<script>window.__callableDate = Date();</script><style>[data-xn-surface] a, [data-xn-surface] button, [data-xn-surface] input { box-shadow: 0 1px 2px rgba(0,0,0,0.2); } [data-xn-surface] :focus-visible { outline: none !important; box-shadow: 0 1px 2px rgba(0,0,0,0.2) !important; }</style></head>",
      ),
      "utf8",
    );
    const originalBaselineBytes = readFileSync(join(seedBaselineDir, "controls-desktop-light.png"));
    const prevCiUnset = process.env.CI;
    delete process.env.CI;
    try {
      const failedUpdate = await mod.runDesignChecks(
        {
          ...baseConfig,
          targets: [{ ...baseConfig.targets[0], rootDir: decorativeFocusDir, modes: ["light", "keyboard-focus"] }],
          sourceAudit: { ...baseConfig.sourceAudit, roots: [decorativeFocusDir] },
          visual: {
            ...baseConfig.visual,
            updateBaselines: true,
            approvalReason: "Should not commit when audit fails",
            artifactDir: join(temp.path, "artifacts-failed-update"),
          },
        },
        { sharedBrowser, cwd: REPO_ROOT },
      );
      expect(failedUpdate.ok).toBe(false);
      expect(failedUpdate.browserAudit?.findings.map((f) => f.rule)).toContain("inaccessible-control");
      // Callable Date() without `new` must not throw runtime-page-error under the frozen clock.
      expect(failedUpdate.browserAudit?.findings.map((f) => f.rule)).not.toContain("runtime-page-error");
      // Existing committed baseline PNG must remain byte-for-byte untouched after failed approval.
      expect(readFileSync(join(seedBaselineDir, "controls-desktop-light.png")).equals(originalBaselineBytes)).toBe(
        true,
      );
    } finally {
      if (prevCiUnset !== undefined) {
        process.env.CI = prevCiUnset;
      }
    }

    // 8. Chromium version mismatch on sharedBrowser must be rejected without closing caller's browser.
    let closedFake = false;
    await expect(
      mod.runDesignChecks(baseConfig, {
        sharedBrowser: {
          browser: {
            version: () => "100.0.0.0",
            close: async () => {
              closedFake = true;
            },
          },
          info: { name: "chromium", version: "100.0.0.0", platform: process.platform },
          close: async () => {
            closedFake = true;
          },
        },
        cwd: REPO_ROOT,
      }),
    ).rejects.toThrow(/Chromium version mismatch/u);
    expect(closedFake).toBe(false);
  });

  // One case per target: each audits every viewport and mode in software-rendered Chromium on CI, so a loop over
  // all targets in one case adds their costs up against a single deadline.
  it.each([
    { targetId: "static-marketing", modes: ["light", "dark", "reduced-motion", "large-text", "rtl"], captures: 4 },
    {
      targetId: "static-controls",
      modes: ["light", "dark", "reduced-motion", "large-text", "rtl", "keyboard-focus"],
      captures: 5,
    },
    {
      targetId: "react-vite-controls",
      modes: ["light", "dark", "reduced-motion", "large-text", "rtl", "keyboard-focus"],
      captures: 3,
    },
  ])(
    "audits the isolated $targetId fixture with the packaged checker across profiles, the full viewport matrix, every mode, and committed baselines",
    async ({ targetId, modes, captures }) => {
      const mod = await loadCheckerFromDir(sharedPkgDir);
      const sharedBrowser = await getSharedBrowser(mod);

      const allViewportIds = mod.VIEWPORT_MATRIX.map((v) => v.id);
      const repoConfig = createRepoDesignCheckConfig({
        pkgDir: sharedPkgDir,
        staticDir: sharedStaticDir,
        viteDistDir: sharedViteDistDir,
        baselineDir: BASELINES_DIR,
        artifactDir: join(REPO_ROOT, "dist/design-check-artifacts", targetId),
        saveEvidence: true,
      });
      const config = {
        ...repoConfig,
        targets: (repoConfig.targets ?? [])
          .filter((target) => target.id === targetId)
          .map((target) => ({ ...target, viewports: allViewportIds, modes })),
      };

      const report = await mod.runDesignChecks(config, { sharedBrowser, cwd: REPO_ROOT });
      expect(
        report.ok,
        JSON.stringify({
          source: report.sourceAudit.findings,
          browser: report.browserAudit?.findings,
          visual: report.browserAudit?.visualResults.filter((v) => v.status !== "matched"),
        }),
      ).toBe(true);

      // Every profile, viewport, and mode combination ran.
      const cells = (report.browserAudit?.matrixResults ?? []).map((m) => `${m.profile}/${m.viewport}/${m.mode}`);
      const expectedCells = ["marketing", "app"].flatMap((profile) =>
        allViewportIds.flatMap((viewport) => modes.map((mode) => `${profile}/${viewport}/${mode}`)),
      );
      expect(cells.toSorted()).toEqual(expectedCells.toSorted());

      // Artifacts were generated for inspection.
      expect(existsSync(report.artifacts?.reportJsonPath ?? "")).toBe(true);
      expect(existsSync(report.artifacts?.reportHtmlPath ?? "")).toBe(true);
      expect(report.artifacts?.captureFiles).toHaveLength(captures);
    },
  );

  it("verifies repeated-run deterministic visual stability against committed baselines with zero changed pixels", async () => {
    expect(existsSync(CHECK_ENTRY), "Missing reusable checker entry src/check/index.js").toBe(true);

    using temp = mkdtempDisposableSync(join(tmpdir(), "xenon-design-repeat-run-"));
    const mod = await loadCheckerFromDir(sharedPkgDir);
    const sharedBrowser = await getSharedBrowser(mod);

    const config = createRepoDesignCheckConfig({
      pkgDir: sharedPkgDir,
      staticDir: sharedStaticDir,
      viteDistDir: sharedViteDistDir,
      baselineDir: BASELINES_DIR,
      artifactDir: join(temp.path, "artifacts-run2"),
      saveEvidence: false,
    });

    const run2 = await mod.runDesignChecks(config, { sharedBrowser, cwd: REPO_ROOT, skipMatrix: true });
    expect(run2.ok).toBe(true);
    expect(run2.browserAudit?.visualResults.length).toBe(12);
    for (const snap of run2.browserAudit?.visualResults ?? []) {
      expect(snap.status, `Snapshot ${snap.id} was unstable across repeated runs`).toBe("matched");
      expect(snap.diffPixels, `Snapshot ${snap.id} drifted by ${snap.diffPixels}px`).toBe(0);
    }
  });
});
