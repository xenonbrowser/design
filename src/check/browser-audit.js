import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve, sep } from "node:path";
import { isCiEnvironment, PINNED_BROWSER } from "./config.js";
import { contrastRatioCss, loadPackageSpec } from "./package-spec.js";
import { diffPng } from "./png.js";

const MIME_TYPES = /** @type {Record<string, string>} */ ({
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
});

/**
 * Resolve playwright-core (or playwright) from the caller's workspace without declaring
 * any runtime dependency in @xenonbrowser/design.
 *
 * @param {string} [cwd]
 * @returns {Promise<any>}
 */
async function loadPlaywright(cwd = process.cwd()) {
  const searchBases = [resolve(cwd), process.cwd()];
  for (const base of searchBases) {
    const req = createRequire(join(base, "package.json"));
    for (const candidate of ["playwright-core", "playwright"]) {
      try {
        return req(candidate);
      } catch {
        // Try next candidate or base.
      }
    }
  }
  try {
    return await import("playwright-core");
  } catch {
    throw new Error(
      'Browser checks require "playwright-core" (or "playwright") installed in the consumer workspace devDependencies.',
    );
  }
}

/**
 * Verify that an acquired Chromium browser matches the pinned contract version.
 * Closes the browser on mismatch only when owned by the checker.
 *
 * @param {any} browser
 * @param {boolean} owned
 * @returns {Promise<string>}
 */
async function verifyPinnedBrowserVersion(browser, owned) {
  const version = String(browser.version());
  if (version !== PINNED_BROWSER.browserVersion) {
    if (owned) {
      await browser.close().catch(() => {});
    }
    throw new Error(
      `Chromium version mismatch: expected pinned ${PINNED_BROWSER.browserVersion}, got ${version}. Install playwright-core@${PINNED_BROWSER.playwrightVersion} (Chromium rev ${PINNED_BROWSER.chromiumRevision}).`,
    );
  }
  return version;
}

/**
 * Launch one pinned Chromium instance that callers can reuse across check runs.
 *
 * @param {{ cwd?: string; playwright?: any }} [options]
 * @returns {Promise<{
 *   browser: any;
 *   info: { name: string; version: string; platform: string; pinnedVersion: string };
 *   close: () => Promise<void>;
 * }>}
 */
export async function launchPinnedBrowser(options = {}) {
  const pw = options.playwright ?? (await loadPlaywright(options.cwd));
  const browser = await pw.chromium.launch({
    headless: true,
    args: ["--font-render-hinting=none", "--disable-lcd-text", "--force-color-profile=srgb"],
  });
  const version = await verifyPinnedBrowserVersion(browser, true);
  return {
    browser,
    info: {
      name: PINNED_BROWSER.name,
      version,
      platform: process.platform,
      pinnedVersion: PINNED_BROWSER.browserVersion,
    },
    async close() {
      await browser.close();
    },
  };
}

/**
 * Start a deterministic loopback static file server for one compiled fixture directory.
 *
 * @param {string} rootDir
 * @returns {Promise<{ baseUrl: string; port: number; close: () => Promise<void> }>}
 */
async function startStaticServer(rootDir) {
  const rootAbs = resolve(rootDir);
  const server = createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0];
    let relPath = decodeURIComponent(urlPath).replace(/^\/+/u, "");
    if (!relPath || relPath.endsWith("/")) {
      relPath = `${relPath}index.html`;
    }
    const candidate = resolve(rootAbs, relPath);
    const insideRoot = candidate === rootAbs || candidate.startsWith(`${rootAbs}${sep}`);
    if (!insideRoot || !existsSync(candidate) || !statSync(candidate).isFile()) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const mime = MIME_TYPES[extname(candidate).toLowerCase()] ?? "application/octet-stream";
    res.writeHead(200, { "content-type": mime, "cache-control": "no-store" });
    res.end(readFileSync(candidate));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen(undefined));
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind local loopback server");
  }
  const baseUrl = `http:${"/".repeat(2)}127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    port: addr.port,
    close: () =>
      new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose(undefined)));
      }),
  };
}

/**
 * Build a deterministic pre-mount init script that freezes Date and applies
 * mode direction / large-text / motion-freeze before application code executes.
 *
 * @param {{ isoString: string; mode: string; freezeMotion?: boolean }} opts
 * @returns {string}
 */
function buildModeInitScript({ isoString, mode, freezeMotion = false }) {
  const fixedMs = Date.parse(isoString);
  const nextDir = mode === "rtl" ? "rtl" : "ltr";
  const isLargeText = mode === "large-text";
  const cssText =
    (isLargeText ? "html { font-size: 200% !important; }\n" : "") +
    (freezeMotion ? "*, *::before, *::after { animation: none !important; transition: none !important; }" : "");
  return `(() => {
    const FIXED = ${Number.isFinite(fixedMs) ? fixedMs : 1768478400000};
    const RealDate = Date;
    const FrozenDate = new Proxy(RealDate, {
      apply() {
        return new RealDate(FIXED).toString();
      },
      construct(target, args, newTarget) {
        return args.length === 0
          ? Reflect.construct(target, [FIXED], newTarget)
          : Reflect.construct(target, args, newTarget);
      },
      get(target, prop, receiver) {
        if (prop === "now") return () => FIXED;
        return Reflect.get(target, prop, receiver);
      },
    });
    globalThis.Date = FrozenDate;
    const desiredDir = ${JSON.stringify(nextDir)};
    const modeCss = ${JSON.stringify(cssText)};
    const applyPreMount = () => {
      const root = document.documentElement;
      if (root && root.dir !== desiredDir) {
        root.dir = desiredDir;
      }
      if (modeCss && !document.getElementById("__xn_check_mode_style__")) {
        const host = document.head || root;
        if (host) {
          const style = document.createElement("style");
          style.id = "__xn_check_mode_style__";
          style.textContent = modeCss;
          host.appendChild(style);
        }
      }
    };
    applyPreMount();
    const observer = new MutationObserver(() => {
      applyPreMount();
      if (document.documentElement && (!modeCss || document.getElementById("__xn_check_mode_style__"))) {
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", () => {
      applyPreMount();
      observer.disconnect();
    }, { once: true });
  })();`;
}

/**
 * Enforce context-level offline loopback-only egress and report blocked requests.
 *
 * @param {any} context
 * @param {number} serverPort
 * @param {(reqUrl: string) => void} onThirdPartyBlock
 */
async function attachOfflineContextGuard(context, serverPort, onThirdPartyBlock) {
  const isLoopbackAllowed = (/** @type {string} */ rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      return (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") && Number(parsed.port) === serverPort;
    } catch {
      return false;
    }
  };

  /** @type {Promise<unknown>[]} */
  const setupTasks = [
    context.route("**/*", async (/** @type {any} */ route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:") || isLoopbackAllowed(reqUrl)) {
        await route.continue();
        return;
      }
      onThirdPartyBlock(reqUrl);
      await route.abort("blockedbyclient");
    }),
  ];

  if (typeof context.routeWebSocket === "function") {
    setupTasks.push(
      context.routeWebSocket("**/*", (/** @type {any} */ ws) => {
        const wsUrl = String(ws.url());
        if (isLoopbackAllowed(wsUrl)) {
          ws.connectToServer();
          return;
        }
        onThirdPartyBlock(wsUrl);
        ws.close({ code: 1008, reason: "Blocked unexpected third-party WebSocket" });
      }),
    );
  }

  await Promise.all(setupTasks);
}

/**
 * Run async tasks with bounded concurrency and settle all started tasks before returning.
 *
 * @template T, R
 * @param {readonly T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => Promise<R>} worker
 * @returns {Promise<PromiseSettledResult<R>[]>}
 */
async function mapSettledWithConcurrency(items, limit, worker) {
  /** @type {PromiseSettledResult<R>[]} */
  const results = Array.from({ length: items.length });
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = nextIndex;
        nextIndex += 1;
        if (idx >= items.length) return;
        try {
          const value = await worker(items[idx], idx);
          results[idx] = { status: "fulfilled", value };
        } catch (reason) {
          results[idx] = { status: "rejected", reason };
        }
      }
    }),
  );

  return results;
}

/**
 * Atomically write a buffer or UTF-8 string via a sibling temp file + rename.
 *
 * @param {string} targetPath
 * @param {Buffer | string} content
 */
function writeFileAtomic(targetPath, content) {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmpPath, content);
    renameSync(tmpPath, targetPath);
  } catch (err) {
    rmSync(tmpPath, { force: true });
    throw err;
  }
}

/**
 * Enforce baseline-update preconditions (non-CI + documented approval reason) at write time.
 *
 * @param {import("./config.js").NormalizedDesignCheckConfig} config
 */
function assertBaselineUpdateAllowed(config) {
  if (isCiEnvironment()) {
    throw new Error(
      "visual.updateBaselines is forbidden when CI is set; baseline changes must be reviewed and committed explicitly",
    );
  }
  if (!config.visual.approvalReason || config.visual.approvalReason.trim().length < 5) {
    throw new Error(
      "visual.updateBaselines requires a documented visual.approvalReason (at least 5 characters) explaining the change",
    );
  }
}

/**
 * Atomically publish staged visual baselines and update manifest.json.
 * Only called after all source and browser checks pass.
 *
 * @param {import("./config.js").NormalizedDesignCheckConfig} config
 * @param {{ name: string; version: string; platform: string }} browserInfo
 * @param {Array<{ id: string; targetId: string; viewport: string; mode: string; sha256: string; baselinePath: string; actualBuffer: Buffer }>} stagedBaselines
 * @param {import("./package-spec.js").PackageSpec} [pkgSpec]
 */
export function commitBaselineUpdates(config, browserInfo, stagedBaselines, pkgSpec) {
  if (!config.visual.baselineDir || !config.visual.updateBaselines || stagedBaselines.length === 0) {
    return;
  }
  assertBaselineUpdateAllowed(config);
  const spec = pkgSpec ?? loadPackageSpec(config.packageRoot);

  // Prepare and validate the full manifest BEFORE replacing any files on disk.
  const manifestPath = join(config.visual.baselineDir, "manifest.json");
  const existingManifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf8"))
    : {
        contractVersion: 1,
        packageName: spec.name,
        packageVersion: spec.version,
        platforms: {},
      };
  existingManifest.packageVersion = spec.version;
  existingManifest.platforms = existingManifest.platforms ?? {};
  const existingPlatform = existingManifest.platforms[process.platform] ?? { snapshots: {} };
  const nextSnapshots = Object.create(null);
  if (existingPlatform.snapshots && typeof existingPlatform.snapshots === "object") {
    for (const [k, v] of Object.entries(existingPlatform.snapshots)) {
      Object.defineProperty(nextSnapshots, k, { value: v, enumerable: true, configurable: true, writable: true });
    }
  }
  for (const snap of stagedBaselines) {
    Object.defineProperty(nextSnapshots, snap.id, {
      value: {
        file: `png/${process.platform}/${snap.id}.png`,
        sha256: snap.sha256,
        targetId: snap.targetId,
        viewport: snap.viewport,
        mode: snap.mode,
      },
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  const sortedSnapshots = Object.create(null);
  for (const k of Object.keys(nextSnapshots).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    Object.defineProperty(sortedSnapshots, k, {
      value: nextSnapshots[k],
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  existingManifest.platforms[process.platform] = {
    browserName: browserInfo.name,
    browserVersion: browserInfo.version,
    pinnedPlaywrightVersion: PINNED_BROWSER.playwrightVersion,
    pinnedChromiumRevision: PINNED_BROWSER.chromiumRevision,
    approvalReason: config.visual.approvalReason,
    snapshots: sortedSnapshots,
  };
  const manifestJson = `${JSON.stringify(existingManifest, null, 2)}\n`;

  /** @type {Array<{ targetPath: string; tmpPath: string; previousBytes: Buffer | null; content: Buffer | string }>} */
  const planned = [
    ...stagedBaselines.map((s) => ({
      targetPath: s.baselinePath,
      content: /** @type {Buffer | string} */ (s.actualBuffer),
    })),
    { targetPath: manifestPath, content: manifestJson },
  ].map((item) => ({
    targetPath: item.targetPath,
    tmpPath: `${item.targetPath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
    previousBytes: existsSync(item.targetPath) ? readFileSync(item.targetPath) : null,
    content: item.content,
  }));

  /** @type {Array<{ targetPath: string; previousBytes: Buffer | null }>} */
  const committed = [];
  try {
    // Stage every file next to its target before swapping any path into place.
    for (const entry of planned) {
      mkdirSync(dirname(entry.targetPath), { recursive: true });
      writeFileSync(entry.tmpPath, entry.content);
    }
    for (const entry of planned) {
      renameSync(entry.tmpPath, entry.targetPath);
      committed.push({ targetPath: entry.targetPath, previousBytes: entry.previousBytes });
    }
  } catch (err) {
    // Roll back already-swapped files to preserve the previous coherent baseline set.
    for (const entry of planned) {
      rmSync(entry.tmpPath, { force: true });
    }
    for (const done of committed.reverse()) {
      try {
        if (done.previousBytes !== null) {
          writeFileAtomic(done.targetPath, done.previousBytes);
        } else {
          rmSync(done.targetPath, { force: true });
        }
      } catch {
        // Best-effort rollback of remaining files.
      }
    }
    throw err;
  }
}

/**
 * @param {string} val
 * @returns {string}
 */
function normalizeCssValue(val) {
  return val.trim().toLowerCase().replace(/\s+/gu, " ");
}

/**
 * @typedef {{
 *   rule: string;
 *   severity: "error" | "warning";
 *   message: string;
 *   target?: string;
 *   viewport?: string;
 *   mode?: string;
 * }} BrowserAuditFinding
 *
 * @typedef {{
 *   id: string;
 *   targetId: string;
 *   viewport: string;
 *   mode: string;
 *   status: "matched" | "updated" | "missing-baseline" | "diff" | "captured";
 *   diffPixels: number;
 *   totalPixels: number;
 *   diffRatio: number;
 *   maxObservedDelta: number;
 *   dimensionMismatch: boolean;
 *   sha256: string;
 *   expectedBuffer?: Buffer;
 *   actualBuffer: Buffer;
 *   diffBuffer?: Buffer | null;
 *   baselinePath?: string;
 * }} VisualSnapshotOutcome
 */

/**
 * Run deterministic browser-rendered visual, accessibility, keyboard focus, reduced motion,
 * large text, light/dark, RTL, and runtime asset/network checks.
 *
 * @param {import("./config.js").NormalizedDesignCheckConfig} config
 * @param {{
 *   sharedBrowser?: { browser: any; info: { name: string; version: string; platform: string; pinnedVersion?: string } };
 *   cwd?: string;
 *   playwright?: any;
 *   deferBaselineCommit?: boolean;
 *   skipMatrix?: boolean;
 * }} [options]
 */
export async function runBrowserAudit(config, options = {}) {
  if (config.visual.updateBaselines) {
    assertBaselineUpdateAllowed(config);
  }

  const pkgSpec = loadPackageSpec(config.packageRoot);
  /** @type {BrowserAuditFinding[]} */
  const findings = [];
  /** @type {Array<{ targetId: string; profile: string; viewport: string; mode: string; ok: boolean; findings: BrowserAuditFinding[] }>} */
  const matrixResults = [];
  /** @type {VisualSnapshotOutcome[]} */
  const visualResults = [];
  /** @type {Array<{ id: string; targetId: string; viewport: string; mode: string; sha256: string; baselinePath: string; actualBuffer: Buffer }>} */
  const stagedBaselines = [];

  if (config.targets.length === 0) {
    return {
      ok: true,
      browser: options.sharedBrowser?.info ?? {
        name: PINNED_BROWSER.name,
        version: PINNED_BROWSER.browserVersion,
        platform: process.platform,
      },
      findings,
      matrixResults,
      visualResults,
      stagedBaselines,
    };
  }

  /** @type {string} */
  let verifiedVersion = PINNED_BROWSER.browserVersion;
  if (options.sharedBrowser) {
    verifiedVersion = await verifyPinnedBrowserVersion(options.sharedBrowser.browser, false);
  }
  const ownedBrowser = options.sharedBrowser ? null : await launchPinnedBrowser(options);
  const browserHandle = options.sharedBrowser ?? ownedBrowser;
  if (!browserHandle) {
    throw new Error("Failed to acquire browser instance");
  }
  const verifiedBrowserInfo = {
    name: PINNED_BROWSER.name,
    version: ownedBrowser ? ownedBrowser.info.version : verifiedVersion,
    platform: process.platform,
    pinnedVersion: PINNED_BROWSER.browserVersion,
  };

  const expectedTokenTables = {
    "app-light": pkgSpec.tokens.appLight,
    "app-dark": pkgSpec.tokens.appDark,
    "marketing-dark": pkgSpec.tokens.marketingDark,
    "marketing-light": pkgSpec.tokens.marketingLight,
  };

  /** @type {Array<{ close: () => Promise<void> }>} */
  const servers = [];

  try {
    const settledTargets = await Promise.allSettled(
      config.targets.map(async (target) => {
        /** @type {BrowserAuditFinding[]} */
        const targetFindings = [];
        /** @type {Array<{ targetId: string; profile: string; viewport: string; mode: string; ok: boolean; findings: BrowserAuditFinding[] }>} */
        const targetMatrixResults = [];
        /** @type {VisualSnapshotOutcome[]} */
        const targetVisualResults = [];
        /** @type {Array<{ id: string; targetId: string; viewport: string; mode: string; sha256: string; baselinePath: string; actualBuffer: Buffer }>} */
        const targetStagedBaselines = [];

        const server = await startStaticServer(target.rootDir);
        servers.push(server);
        const entryUrl = `${server.baseUrl}/${target.entryPath.replace(/^\/+/u, "")}`;

        const settledViewports = options.skipMatrix
          ? []
          : await mapSettledWithConcurrency(target.viewports, 4, async (viewport) => {
              /** @type {BrowserAuditFinding[]} */
              const viewportFindings = [];
              /** @type {Array<{ targetId: string; profile: string; viewport: string; mode: string; ok: boolean; findings: BrowserAuditFinding[] }>} */
              const viewportMatrixResults = [];

              const combineKeyboardIntoLight =
                target.modes.includes("light") && target.modes.includes("keyboard-focus");

              // Run each configured mode in its own pre-configured context so mount-time media,
              // direction, large-text, and runtime errors are faithfully isolated and attributed.
              for (const mode of target.modes) {
                if (combineKeyboardIntoLight && mode === "keyboard-focus") {
                  continue;
                }
                const colorScheme = mode === "dark" || mode === "reduced-motion" ? "dark" : "light";
                const reducedMotion = mode === "reduced-motion" ? "reduce" : "no-preference";
                const context = await browserHandle.browser.newContext({
                  viewport: { width: viewport.width, height: viewport.height },
                  deviceScaleFactor: viewport.deviceScaleFactor,
                  hasTouch: viewport.hasTouch,
                  isMobile: viewport.isMobile,
                  colorScheme,
                  reducedMotion,
                  serviceWorkers: "block",
                });

                try {
                  /** @type {BrowserAuditFinding[]} */
                  const modeFindings = [];
                  /** @type {BrowserAuditFinding[]} */
                  const keyboardFocusFindings = [];
                  let activePhase = mode;
                  /** @type {Set<string>} */
                  const blockedThirdPartyUrls = new Set();

                  /** @param {BrowserAuditFinding} finding */
                  function recordModeFinding(finding) {
                    const attributed = activePhase === mode ? finding : { ...finding, mode: activePhase };
                    if (activePhase === "keyboard-focus" && mode === "light") {
                      keyboardFocusFindings.push(attributed);
                    } else {
                      modeFindings.push(attributed);
                    }
                    viewportFindings.push(attributed);
                  }

                  const [, , page] = await Promise.all([
                    context.addInitScript(
                      buildModeInitScript({ isoString: config.visual.syntheticClockIso, mode, freezeMotion: false }),
                    ),
                    attachOfflineContextGuard(context, server.port, (reqUrl) => {
                      blockedThirdPartyUrls.add(reqUrl);
                      recordModeFinding({
                        rule: "unexpected-third-party-request",
                        severity: "error",
                        target: target.id,
                        viewport: viewport.id,
                        mode,
                        message: `Blocked unexpected third-party runtime request: ${reqUrl}`,
                      });
                    }),
                    context.newPage(),
                  ]);
                  page.on("response", (/** @type {any} */ res) => {
                    if (res.status() >= 400) {
                      recordModeFinding({
                        rule: "broken-runtime-asset",
                        severity: "error",
                        target: target.id,
                        viewport: viewport.id,
                        mode,
                        message: `HTTP ${res.status()} loading local resource ${res.url()}`,
                      });
                    }
                  });
                  page.on("requestfailed", (/** @type {any} */ req) => {
                    const url = req.url();
                    if (blockedThirdPartyUrls.has(url)) return;
                    recordModeFinding({
                      rule: "broken-runtime-asset",
                      severity: "error",
                      target: target.id,
                      viewport: viewport.id,
                      mode,
                      message: `Failed loading resource ${url}: ${req.failure()?.errorText ?? "unknown error"}`,
                    });
                  });
                  page.on("pageerror", (/** @type {Error} */ err) => {
                    recordModeFinding({
                      rule: "runtime-page-error",
                      severity: "error",
                      target: target.id,
                      viewport: viewport.id,
                      mode,
                      message: `Uncaught page error: ${err.message}`,
                    });
                  });

                  await page.goto(entryUrl, { waitUntil: "load" });

                  // Settle fonts/layout and evaluate DOM tokens, contrast, assets, accessibility, overflow, RTL, reduced motion, and large text in one IPC round-trip.
                  const evalResult = await page.evaluate(
                    async (
                      /** @type {{ currentMode: string; isTouch: boolean; expectedProfiles: string[]; colorSchemeNow: string; expectedViewportWidth: number }} */ {
                        currentMode,
                        isTouch,
                        expectedProfiles,
                        colorSchemeNow,
                        expectedViewportWidth,
                      },
                    ) => {
                      document.documentElement.dir = currentMode === "rtl" ? "rtl" : "ltr";
                      if (currentMode === "large-text" && !document.getElementById("__xn_check_mode_style__")) {
                        const style = document.createElement("style");
                        style.id = "__xn_check_mode_style__";
                        style.textContent = "html { font-size: 200% !important; }";
                        (document.head || document.documentElement).appendChild(style);
                      }
                      await document.fonts.ready;
                      await new Promise((resolveRaf) => {
                        requestAnimationFrame(() => requestAnimationFrame(resolveRaf));
                      });
                      if (document.activeElement instanceof HTMLElement) {
                        document.activeElement.blur();
                      }
                      window.scrollTo(0, 0);

                      /** @type {Array<{ rule: string; message: string; profile?: string }>} */
                      const issues = [];
                      /** @type {Array<{ surfaceType: string; resolvedThemeKey: string; tokens: Record<string, string> }>} */
                      const surfaceSnapshots = [];

                      // 1. Horizontal overflow & mobile layout-viewport shrink check (desktop, phone, Duo, RTL, 200% large text).
                      const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
                      if (docOverflow > 1) {
                        issues.push({
                          rule: "layout-overflow",
                          message: `Horizontal overflow of ${docOverflow}px (scrollWidth=${document.documentElement.scrollWidth}, innerWidth=${window.innerWidth})`,
                        });
                      }
                      if (
                        window.innerWidth > expectedViewportWidth + 1 ||
                        document.documentElement.scrollWidth > expectedViewportWidth + 1
                      ) {
                        issues.push({
                          rule: "layout-overflow",
                          message: `Layout viewport expanded beyond ${expectedViewportWidth}px (innerWidth=${window.innerWidth}, scrollWidth=${document.documentElement.scrollWidth})`,
                        });
                      }
                      const vvScale = window.visualViewport?.scale ?? 1;
                      if (Math.abs(vvScale - 1) > 0.05) {
                        issues.push({
                          rule: "layout-overflow",
                          message: `Unexpected mobile visual viewport scale ${vvScale.toFixed(2)} (expected 1.00)`,
                        });
                      }

                      // 2. Broken <img> elements (eagerly load deferred lazy images first) & loaded Unbounded font.
                      const visibleImgs = [...document.querySelectorAll("img")].filter((img) => {
                        const style = getComputedStyle(img);
                        return style.display !== "none" && style.visibility !== "hidden";
                      });
                      await Promise.all(
                        visibleImgs.map(async (img) => {
                          if (img.complete) return;
                          if (!img.currentSrc && !img.getAttribute("src") && !img.getAttribute("srcset")) return;
                          if (img.loading === "lazy") {
                            img.loading = "eager";
                          }
                          await new Promise((resolveImg) => {
                            if (img.complete) {
                              resolveImg(undefined);
                              return;
                            }
                            const done = () => resolveImg(undefined);
                            img.addEventListener("load", done, { once: true });
                            img.addEventListener("error", done, { once: true });
                          });
                        }),
                      );
                      for (const img of visibleImgs) {
                        if (!img.complete || img.naturalWidth === 0) {
                          issues.push({
                            rule: "broken-runtime-asset",
                            message: `Broken image element src="${img.getAttribute("src") ?? ""}"`,
                          });
                        }
                      }

                      const usesDisplayFont = Boolean(
                        document.querySelector('[data-xn-font="display"], [data-xn-surface="marketing"] h1'),
                      );
                      if (usesDisplayFont) {
                        let unboundedLoaded = false;
                        for (const face of document.fonts) {
                          if (
                            face.family.replaceAll('"', "").toLowerCase() === "unbounded" &&
                            face.status === "loaded"
                          ) {
                            unboundedLoaded = true;
                            break;
                          }
                        }
                        if (!unboundedLoaded) {
                          issues.push({
                            rule: "broken-runtime-asset",
                            message: 'Bundled display font "Unbounded" did not load cleanly in document.fonts',
                          });
                        }
                      }

                      // 3. Surface token & contrast inspection per profile.
                      const surfaces = [...document.querySelectorAll("[data-xn-surface]")];
                      const seenProfiles = new Set();
                      for (const el of surfaces) {
                        const surfaceAttr = el.getAttribute("data-xn-surface") ?? "app";
                        const profile = surfaceAttr === "marketing" ? "marketing" : "app";
                        seenProfiles.add(profile);

                        const closestThemeEl = el.closest("[data-xn-theme]");
                        const explicitTheme = closestThemeEl?.getAttribute("data-xn-theme");
                        let resolvedThemeKey;
                        if (profile === "marketing") {
                          resolvedThemeKey = explicitTheme === "light" ? "marketing-light" : "marketing-dark";
                        } else {
                          const isDark = explicitTheme === "dark" || (!explicitTheme && colorSchemeNow === "dark");
                          resolvedThemeKey = isDark ? "app-dark" : "app-light";
                        }

                        const cs = getComputedStyle(el);
                        /** @type {Record<string, string>} */
                        const tokenValues = {};
                        for (const tok of [
                          "--xn-color-surface",
                          "--xn-color-text",
                          "--xn-color-text-secondary",
                          "--xn-color-text-muted",
                          "--xn-color-accent",
                          "--xn-color-link",
                          "--xn-focus-color",
                          "--xn-duration-fast",
                          "--xn-duration-normal",
                        ]) {
                          tokenValues[tok] = cs.getPropertyValue(tok).trim();
                        }
                        surfaceSnapshots.push({ surfaceType: profile, resolvedThemeKey, tokens: tokenValues });
                      }

                      for (const expectedProfile of expectedProfiles) {
                        if (!seenProfiles.has(expectedProfile)) {
                          issues.push({
                            rule: "missing-profile-surface",
                            profile: expectedProfile,
                            message: `Expected [data-xn-surface] for profile "${expectedProfile}" was not rendered`,
                          });
                        }
                      }

                      // 4. Live accessible controls, form labels & coarse touch-target checks.
                      const hasValidRenderedIdRefs = (/** @type {Element} */ el, /** @type {string} */ attr) => {
                        const tokens = (el.getAttribute(attr) ?? "").trim().split(/\s+/u).filter(Boolean);
                        return tokens.length > 0 && tokens.every((id) => Boolean(document.getElementById(id)));
                      };

                      for (const btn of document.querySelectorAll("[data-xn-button]")) {
                        const tag = btn.tagName.toLowerCase();
                        if (tag !== "button" && !(tag === "a" && btn.hasAttribute("href"))) {
                          issues.push({
                            rule: "divergent-control",
                            message: `Non-native <${tag} data-xn-button> in rendered DOM`,
                          });
                        }
                        if (btn.getAttribute("data-xn-button") === "icon") {
                          const ariaLabel = btn.getAttribute("aria-label")?.trim() ?? "";
                          const hasName = Boolean(ariaLabel) || hasValidRenderedIdRefs(btn, "aria-labelledby");
                          if (!hasName) {
                            issues.push({
                              rule: "inaccessible-control",
                              message: "Rendered icon button lacks accessible name (aria-label / aria-labelledby)",
                            });
                          }
                          if (!btn.getAttribute("data-xn-tooltip")?.trim()) {
                            issues.push({
                              rule: "inaccessible-control",
                              message: "Rendered icon button lacks data-xn-tooltip",
                            });
                          }
                        }
                        if (isTouch) {
                          const rect = btn.getBoundingClientRect();
                          if (rect.width > 0 && rect.height > 0) {
                            const beforeCs = getComputedStyle(btn, "::before");
                            const hitW = Math.max(rect.width, Number.parseFloat(beforeCs.width) || 0);
                            const hitH = Math.max(rect.height, Number.parseFloat(beforeCs.height) || 0);
                            if (hitW < 43.5 || hitH < 43.5) {
                              issues.push({
                                rule: "inaccessible-control",
                                message: `Touch target below 44px on coarse-pointer viewport (${Math.round(hitW)}x${Math.round(hitH)}px)`,
                              });
                            }
                          }
                        }
                      }

                      for (const ctrl of document.querySelectorAll("input, select, textarea")) {
                        if (
                          (ctrl instanceof HTMLInputElement && ctrl.type === "hidden") ||
                          ctrl.getAttribute("tabindex") === "-1"
                        ) {
                          continue;
                        }
                        const ctrlStyle = getComputedStyle(ctrl);
                        if (ctrlStyle.display === "none" || ctrlStyle.visibility === "hidden") continue;
                        const rawLabels =
                          "labels" in ctrl ? /** @type {NodeListOf<HTMLLabelElement> | null} */ (ctrl.labels) : null;
                        const labels = rawLabels ? [...rawLabels] : [];
                        const hasAssociatedLabel = labels.some(
                          (lbl) => Boolean(lbl.textContent?.trim()) || Boolean(lbl.getAttribute("aria-label")?.trim()),
                        );
                        const hasName =
                          hasAssociatedLabel ||
                          Boolean(ctrl.getAttribute("aria-label")?.trim()) ||
                          hasValidRenderedIdRefs(ctrl, "aria-labelledby");
                        if (!hasName) {
                          issues.push({
                            rule: "inaccessible-control",
                            message: `Rendered form control <${ctrl.tagName.toLowerCase()}> missing associated label`,
                          });
                        }
                        if (
                          ctrl.getAttribute("aria-invalid") === "true" &&
                          !hasValidRenderedIdRefs(ctrl, "aria-describedby")
                        ) {
                          issues.push({
                            rule: "inaccessible-control",
                            message: `Rendered invalid form control <${ctrl.tagName.toLowerCase()}> missing valid aria-describedby reference`,
                          });
                        }
                      }

                      for (const dlg of document.querySelectorAll("dialog[data-xn-dialog]")) {
                        if (!hasValidRenderedIdRefs(dlg, "aria-labelledby")) {
                          issues.push({
                            rule: "inaccessible-control",
                            message: "Rendered dialog missing valid aria-labelledby target",
                          });
                        }
                      }

                      for (const nav of document.querySelectorAll("nav")) {
                        const hasNavName =
                          Boolean(nav.getAttribute("aria-label")?.trim()) ||
                          hasValidRenderedIdRefs(nav, "aria-labelledby");
                        if (!hasNavName) {
                          issues.push({
                            rule: "inaccessible-control",
                            message: "Rendered <nav> landmark missing accessible name (aria-label / aria-labelledby)",
                          });
                        }
                      }

                      // 5. Mode-specific live runtime assertions.
                      if (currentMode === "reduced-motion") {
                        const rootCs = getComputedStyle(document.documentElement);
                        const fastDur = rootCs.getPropertyValue("--xn-duration-fast").trim();
                        if (!/^0(?:m?s)?$/u.test(fastDur)) {
                          issues.push({
                            rule: "reduced-motion-violation",
                            message: `Expected --xn-duration-fast: 0ms/0s under prefers-reduced-motion, got "${fastDur}"`,
                          });
                        }
                        for (const animEl of document.querySelectorAll(
                          "[data-xn-spinner], [data-xn-warp-ring], [data-xn-skeleton]",
                        )) {
                          const acs = getComputedStyle(animEl);
                          if (acs.animationName !== "none") {
                            issues.push({
                              rule: "reduced-motion-violation",
                              message: `Element retained active animation "${acs.animationName}" under prefers-reduced-motion`,
                            });
                          }
                        }
                      }

                      if (currentMode === "large-text") {
                        const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
                        if (!Number.isFinite(rootFontSize) || rootFontSize < 30) {
                          issues.push({
                            rule: "large-text-violation",
                            message: `Expected 200% root font-size (>=30px), got ${rootFontSize}px`,
                          });
                        }
                        for (const input of document.querySelectorAll("input[data-xn-input]")) {
                          if (input instanceof HTMLInputElement && input.clientHeight > 0) {
                            const fontSize = Number.parseFloat(getComputedStyle(input).fontSize);
                            if (fontSize < 30) {
                              issues.push({
                                rule: "large-text-violation",
                                message: `Input font-size did not scale proportionally at 200% zoom (${fontSize}px)`,
                              });
                            }
                          }
                        }
                      }

                      if (currentMode === "rtl") {
                        if (getComputedStyle(document.documentElement).direction !== "rtl") {
                          issues.push({
                            rule: "rtl-violation",
                            message: "Document failed to resolve direction: rtl",
                          });
                        }
                        for (const codeEl of document.querySelectorAll(
                          "[data-xn-code-block], [data-xn-code-input], [data-xn-code-group]",
                        )) {
                          if (getComputedStyle(codeEl).direction !== "ltr") {
                            issues.push({
                              rule: "rtl-violation",
                              message:
                                "Verification/recovery code control failed to stay LTR-isolated inside RTL layout",
                            });
                          }
                        }
                      }

                      return { issues, surfaceSnapshots };
                    },
                    {
                      currentMode: mode,
                      isTouch: viewport.hasTouch,
                      expectedProfiles: target.profiles,
                      colorSchemeNow: colorScheme,
                      expectedViewportWidth: viewport.width,
                    },
                  );

                  for (const issue of evalResult.issues) {
                    recordModeFinding({
                      rule: issue.rule,
                      severity: /** @type {const} */ ("error"),
                      target: target.id,
                      viewport: viewport.id,
                      mode,
                      message: issue.message,
                    });
                  }

                  // Verify computed surface semantic tokens & WCAG AA contrast against authoritative package-spec.
                  for (const surf of evalResult.surfaceSnapshots) {
                    const expected =
                      expectedTokenTables[/** @type {keyof typeof expectedTokenTables} */ (surf.resolvedThemeKey)];
                    if (expected) {
                      for (const tok of [
                        "--xn-color-surface",
                        "--xn-color-text",
                        "--xn-color-accent",
                        "--xn-color-link",
                        "--xn-focus-color",
                      ]) {
                        const actualVal = normalizeCssValue(surf.tokens[tok] ?? "");
                        const expVal = normalizeCssValue(expected[tok] ?? "");
                        if (expVal && actualVal !== expVal) {
                          recordModeFinding({
                            rule: "token-drift",
                            severity: /** @type {const} */ ("error"),
                            target: target.id,
                            viewport: viewport.id,
                            mode,
                            message: `Computed token drift on ${surf.resolvedThemeKey}: ${tok} expected "${expVal}", got "${actualVal}"`,
                          });
                        }
                      }
                    }
                    const surfaceBg = surf.tokens["--xn-color-surface"];
                    for (const fgTok of ["--xn-color-text", "--xn-color-text-secondary"]) {
                      const ratio = contrastRatioCss(surf.tokens[fgTok] ?? "", surfaceBg ?? "");
                      if (ratio !== null && ratio < 4.5) {
                        recordModeFinding({
                          rule: "inaccessible-control",
                          severity: /** @type {const} */ ("error"),
                          target: target.id,
                          viewport: viewport.id,
                          mode,
                          message: `WCAG AA contrast failure on ${surf.resolvedThemeKey}: ${fgTok} on --xn-color-surface = ${ratio.toFixed(2)}:1 (< 4.5:1)`,
                        });
                      }
                    }
                  }

                  const runKeyboardFocusPass =
                    mode === "keyboard-focus" || (combineKeyboardIntoLight && mode === "light");

                  if (combineKeyboardIntoLight && mode === "light") {
                    for (const profile of target.profiles) {
                      viewportMatrixResults.push({
                        targetId: target.id,
                        profile,
                        viewport: viewport.id,
                        mode: "light",
                        ok: modeFindings.length === 0,
                        findings: [...modeFindings],
                      });
                    }
                    activePhase = "keyboard-focus";
                  }

                  // Real keyboard Tab traversal & visible :focus-visible delta check for keyboard-focus mode.
                  // Captures unfocused styles first so a permanent decorative box-shadow never passes as focus.
                  if (runKeyboardFocusPass) {
                    await page.evaluate(() => {
                      if (document.activeElement instanceof HTMLElement) {
                        document.activeElement.blur();
                      }
                      const baselines = new Map();
                      for (const el of document.querySelectorAll(
                        "a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]",
                      )) {
                        const cs = getComputedStyle(el);
                        baselines.set(el, {
                          outlineStyle: cs.outlineStyle,
                          outlineWidth: cs.outlineWidth,
                          outlineColor: cs.outlineColor,
                          boxShadow: cs.boxShadow,
                        });
                      }
                      /** @type {any} */ (window).__xnUnfocusedStyles__ = baselines;
                    });

                    let focusedSteps = 0;
                    let visibleRingCount = 0;
                    let invisibleFocusCount = 0;

                    for (let step = 0; step < 6; step += 1) {
                      await page.keyboard.press("Tab");
                      const focusInfo = await page.evaluate(() => {
                        const el = document.activeElement;
                        if (!el || el === document.body || el === document.documentElement) {
                          return { active: false, visibleIndicator: false, tag: "body" };
                        }
                        if (typeof el.getAnimations === "function") {
                          for (const anim of el.getAnimations()) {
                            anim.finish();
                          }
                        }
                        const cs = getComputedStyle(el);
                        const before = /** @type {any} */ (window).__xnUnfocusedStyles__?.get(el);
                        const outlineWidth = Number.parseFloat(cs.outlineWidth) || 0;
                        const hasVisibleOutline =
                          cs.outlineStyle !== "none" &&
                          outlineWidth > 0 &&
                          cs.outlineColor !== "rgba(0, 0, 0, 0)" &&
                          cs.outlineColor !== "transparent";
                        const outlineChanged =
                          hasVisibleOutline &&
                          (!before ||
                            cs.outlineStyle !== before.outlineStyle ||
                            cs.outlineWidth !== before.outlineWidth ||
                            cs.outlineColor !== before.outlineColor);
                        const hasVisibleShadow = (/** @type {string} */ shadowVal) => {
                          const trimmed = shadowVal.trim();
                          if (!trimmed || trimmed === "none") return false;
                          // Split shadow layers on top-level commas and require at least one non-transparent layer.
                          const layers = [];
                          let depth = 0;
                          let start = 0;
                          for (let i = 0; i < trimmed.length; i += 1) {
                            const c = trimmed[i];
                            if (c === "(") depth += 1;
                            else if (c === ")") depth = Math.max(0, depth - 1);
                            else if (c === "," && depth === 0) {
                              layers.push(trimmed.slice(start, i).trim());
                              start = i + 1;
                            }
                          }
                          layers.push(trimmed.slice(start).trim());
                          return layers.some((layer) => {
                            if (!layer || layer === "none" || /\btransparent\b/iu.test(layer)) return false;
                            const rgba = layer.match(
                              /rgba?\(\s*[\d.]+\s*[,\s]\s*[\d.]+\s*[,\s]\s*[\d.]+(?:\s*[,/]\s*([\d.]+%?))?\s*\)/iu,
                            );
                            if (rgba && rgba[1] !== undefined) {
                              const alpha = rgba[1].endsWith("%")
                                ? Number.parseFloat(rgba[1]) / 100
                                : Number.parseFloat(rgba[1]);
                              if (!(alpha > 0)) return false;
                            }
                            return true;
                          });
                        };
                        const shadowChanged = Boolean(
                          before && hasVisibleShadow(cs.boxShadow) && cs.boxShadow !== before.boxShadow,
                        );
                        return {
                          active: true,
                          visibleIndicator: outlineChanged || shadowChanged,
                          tag: el.tagName.toLowerCase(),
                        };
                      });
                      if (focusInfo.active) {
                        focusedSteps += 1;
                        if (focusInfo.visibleIndicator) {
                          visibleRingCount += 1;
                        } else {
                          invisibleFocusCount += 1;
                        }
                      }
                    }

                    if (focusedSteps === 0) {
                      recordModeFinding({
                        rule: "inaccessible-control",
                        severity: /** @type {const} */ ("error"),
                        target: target.id,
                        viewport: viewport.id,
                        mode: "keyboard-focus",
                        message: "Keyboard Tab traversal reached zero focusable controls",
                      });
                    } else if (invisibleFocusCount > 0 || visibleRingCount === 0) {
                      recordModeFinding({
                        rule: "inaccessible-control",
                        severity: /** @type {const} */ ("error"),
                        target: target.id,
                        viewport: viewport.id,
                        mode: "keyboard-focus",
                        message: `Keyboard focus indicator missing on ${invisibleFocusCount}/${focusedSteps} focused controls`,
                      });
                    }
                  }

                  // Bounded settle turn after keyboard interactions so triggered failures attribute cleanly.
                  if (runKeyboardFocusPass) {
                    await page.evaluate(
                      () =>
                        new Promise((resolveRaf) => {
                          requestAnimationFrame(() => resolveRaf(undefined));
                        }),
                    );
                  }

                  if (combineKeyboardIntoLight && mode === "light") {
                    const combinedKbFindings = [...modeFindings, ...keyboardFocusFindings];
                    for (const profile of target.profiles) {
                      viewportMatrixResults.push({
                        targetId: target.id,
                        profile,
                        viewport: viewport.id,
                        mode: "keyboard-focus",
                        ok: combinedKbFindings.length === 0,
                        findings: combinedKbFindings,
                      });
                    }
                  } else {
                    for (const profile of target.profiles) {
                      viewportMatrixResults.push({
                        targetId: target.id,
                        profile,
                        viewport: viewport.id,
                        mode,
                        ok: modeFindings.length === 0,
                        findings: [...modeFindings],
                      });
                    }
                  }
                } finally {
                  await context.close().catch(() => {});
                }
              }

              return { viewportFindings, viewportMatrixResults };
            });

        for (const settled of settledViewports) {
          if (settled.status === "rejected") {
            throw settled.reason;
          }
          targetFindings.push(...settled.value.viewportFindings);
          targetMatrixResults.push(...settled.value.viewportMatrixResults);
        }

        // Capture & compare each configured visual snapshot in its own clean, order-independent context.
        const settledSnaps = await mapSettledWithConcurrency(target.snapshots, 4, async (snap) => {
          const snapViewport = target.viewports.find((v) => v.id === snap.viewport);
          if (!snapViewport) {
            throw new Error(
              `Snapshot "${snap.id}" references viewport "${snap.viewport}" missing from target "${target.id}"`,
            );
          }
          const colorScheme = snap.mode === "dark" || snap.mode === "reduced-motion" ? "dark" : "light";
          const reducedMotion = snap.mode === "reduced-motion" ? "reduce" : "no-preference";

          const snapContext = await browserHandle.browser.newContext({
            viewport: { width: snapViewport.width, height: snapViewport.height },
            deviceScaleFactor: snapViewport.deviceScaleFactor,
            hasTouch: snapViewport.hasTouch,
            isMobile: snapViewport.isMobile,
            colorScheme,
            reducedMotion,
            serviceWorkers: "block",
          });

          try {
            /** @type {BrowserAuditFinding[]} */
            const snapFindings = [];
            /** @type {Set<string>} */
            const snapBlockedUrls = new Set();

            const [, , snapPage] = await Promise.all([
              snapContext.addInitScript(
                buildModeInitScript({
                  isoString: config.visual.syntheticClockIso,
                  mode: snap.mode,
                  freezeMotion: false,
                }),
              ),
              attachOfflineContextGuard(snapContext, server.port, (reqUrl) => {
                snapBlockedUrls.add(reqUrl);
                snapFindings.push({
                  rule: "unexpected-third-party-request",
                  severity: "error",
                  target: target.id,
                  viewport: snapViewport.id,
                  mode: snap.mode,
                  message: `Blocked unexpected third-party runtime request during snapshot "${snap.id}": ${reqUrl}`,
                });
              }),
              snapContext.newPage(),
            ]);
            snapPage.on("response", (/** @type {any} */ res) => {
              if (res.status() >= 400) {
                snapFindings.push({
                  rule: "broken-runtime-asset",
                  severity: "error",
                  target: target.id,
                  viewport: snapViewport.id,
                  mode: snap.mode,
                  message: `HTTP ${res.status()} loading local resource during snapshot "${snap.id}": ${res.url()}`,
                });
              }
            });
            snapPage.on("requestfailed", (/** @type {any} */ req) => {
              const url = req.url();
              if (snapBlockedUrls.has(url)) return;
              snapFindings.push({
                rule: "broken-runtime-asset",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Failed loading resource during snapshot "${snap.id}" (${url}): ${req.failure()?.errorText ?? "unknown error"}`,
              });
            });
            snapPage.on("pageerror", (/** @type {Error} */ err) => {
              snapFindings.push({
                rule: "runtime-page-error",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Uncaught page error during snapshot "${snap.id}": ${err.message}`,
              });
            });

            await snapPage.goto(entryUrl, { waitUntil: "load" });
            await snapPage.evaluate(
              async (/** @type {{ nextDir: string; isLargeText: boolean }} */ { nextDir, isLargeText }) => {
                document.documentElement.dir = nextDir;
                const style = document.createElement("style");
                style.id = "__xn_check_snapshot_freeze__";
                style.textContent =
                  (isLargeText ? "html { font-size: 200% !important; }\n" : "") +
                  "*, *::before, *::after { animation: none !important; transition: none !important; }";
                document.head.appendChild(style);
                await document.fonts.ready;
                await new Promise((resolveRaf) => {
                  requestAnimationFrame(() => requestAnimationFrame(resolveRaf));
                });
              },
              { nextDir: snap.mode === "rtl" ? "rtl" : "ltr", isLargeText: snap.mode === "large-text" },
            );

            if (snap.mode === "keyboard-focus") {
              await snapPage.keyboard.press("Tab");
            }

            const actualBuffer = snap.selector
              ? await snapPage.locator(snap.selector).first().screenshot({ animations: "disabled", caret: "hide" })
              : await snapPage.screenshot({ animations: "disabled", caret: "hide", fullPage: snap.fullPage });

            return { snap, snapViewport, actualBuffer, snapFindings };
          } finally {
            await snapContext.close().catch(() => {});
          }
        });

        for (const settled of settledSnaps) {
          if (settled.status === "rejected") {
            throw settled.reason;
          }
          const { snap, snapViewport, actualBuffer, snapFindings } = settled.value;
          targetFindings.push(...snapFindings);
          const actualSha = createHash("sha256").update(actualBuffer).digest("hex");

          if (!config.visual.baselineDir) {
            targetVisualResults.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              status: "captured",
              diffPixels: 0,
              totalPixels: 0,
              diffRatio: 0,
              maxObservedDelta: 0,
              dimensionMismatch: false,
              sha256: actualSha,
              actualBuffer,
            });
            continue;
          }

          const platformDir = join(config.visual.baselineDir, "png", process.platform);
          const baselinePath = join(platformDir, `${snap.id}.png`);

          if (config.visual.updateBaselines) {
            targetStagedBaselines.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              sha256: actualSha,
              baselinePath,
              actualBuffer,
            });
            targetVisualResults.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              status: "captured",
              diffPixels: 0,
              totalPixels: 0,
              diffRatio: 0,
              maxObservedDelta: 0,
              dimensionMismatch: false,
              sha256: actualSha,
              actualBuffer,
              baselinePath,
            });
            continue;
          }

          if (!existsSync(baselinePath)) {
            targetVisualResults.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              status: /** @type {const} */ ("missing-baseline"),
              diffPixels: 0,
              totalPixels: 0,
              diffRatio: 1,
              maxObservedDelta: 255,
              dimensionMismatch: false,
              sha256: actualSha,
              actualBuffer,
              baselinePath,
            });
            if (config.visual.requireBaseline) {
              targetFindings.push({
                rule: "missing-visual-baseline",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Missing committed visual baseline "${snap.id}" for platform "${process.platform}" (${baselinePath}). Run local baseline approval and commit for review.`,
              });
            }
            continue;
          }

          const expectedBuffer = readFileSync(baselinePath);
          const manifestPath = join(config.visual.baselineDir, "manifest.json");
          if (existsSync(manifestPath)) {
            const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
            const platformSnaps = manifest?.platforms?.[process.platform]?.snapshots;
            const manifestRecord =
              platformSnaps && typeof platformSnaps === "object" && Object.hasOwn(platformSnaps, snap.id)
                ? platformSnaps[snap.id]
                : undefined;
            const diskBaselineSha = createHash("sha256").update(expectedBuffer).digest("hex");
            if (!manifestRecord) {
              targetFindings.push({
                rule: "baseline-manifest-mismatch",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Committed baseline "${snap.id}" has no record in manifest.json for platform "${process.platform}"; regenerate via explicit baseline approval.`,
              });
            } else if (manifestRecord.targetId && manifestRecord.targetId !== target.id) {
              targetFindings.push({
                rule: "baseline-manifest-mismatch",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Committed baseline "${snap.id}" belongs to target "${manifestRecord.targetId}", not "${target.id}".`,
              });
            } else if (manifestRecord.viewport && manifestRecord.viewport !== snapViewport.id) {
              targetFindings.push({
                rule: "baseline-manifest-mismatch",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Committed baseline "${snap.id}" viewport "${manifestRecord.viewport}" disagrees with configured viewport "${snapViewport.id}".`,
              });
            } else if (manifestRecord.mode && manifestRecord.mode !== snap.mode) {
              targetFindings.push({
                rule: "baseline-manifest-mismatch",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Committed baseline "${snap.id}" mode "${manifestRecord.mode}" disagrees with configured mode "${snap.mode}".`,
              });
            } else if (manifestRecord.sha256 !== diskBaselineSha) {
              targetFindings.push({
                rule: "baseline-manifest-mismatch",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Committed baseline "${snap.id}" SHA-256 (${diskBaselineSha}) disagrees with manifest.json (${String(manifestRecord.sha256)}); regenerate via explicit baseline approval.`,
              });
            }
          }
          const diff = diffPng(expectedBuffer, actualBuffer, {
            maxChannelDelta: config.visual.maxChannelDelta,
            maxPixelDiffRatio: config.visual.maxPixelDiffRatio,
          });

          if (diff.match) {
            targetVisualResults.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              status: "matched",
              diffPixels: diff.diffPixels,
              totalPixels: diff.totalPixels,
              diffRatio: diff.diffRatio,
              maxObservedDelta: diff.maxObservedDelta,
              dimensionMismatch: false,
              sha256: actualSha,
              actualBuffer,
              baselinePath,
            });
          } else {
            targetVisualResults.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              status: "diff",
              diffPixels: diff.diffPixels,
              totalPixels: diff.totalPixels,
              diffRatio: diff.diffRatio,
              maxObservedDelta: diff.maxObservedDelta,
              dimensionMismatch: diff.dimensionMismatch,
              sha256: actualSha,
              expectedBuffer,
              actualBuffer,
              diffBuffer: diff.diffPngBuffer,
              baselinePath,
            });
            targetFindings.push({
              rule: "visual-regression",
              severity: "error",
              target: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              message: `Unexpected visual shift in "${snap.id}": ${diff.diffPixels}/${diff.totalPixels} pixels changed (${(diff.diffRatio * 100).toFixed(4)}%, maxChannelDelta=${diff.maxObservedDelta}, dimensionMismatch=${diff.dimensionMismatch})`,
            });
          }
        }

        return { targetFindings, targetMatrixResults, targetVisualResults, targetStagedBaselines };
      }),
    );

    const firstRejection = settledTargets.find((r) => r.status === "rejected");
    if (firstRejection) {
      throw firstRejection.reason;
    }

    for (const settled of settledTargets) {
      if (settled.status !== "fulfilled") continue;
      const tr = settled.value;
      findings.push(...tr.targetFindings);
      matrixResults.push(...tr.targetMatrixResults);
      visualResults.push(...tr.targetVisualResults);
      stagedBaselines.push(...tr.targetStagedBaselines);
    }
  } finally {
    try {
      await Promise.allSettled(servers.map((s) => s.close()));
    } finally {
      if (ownedBrowser) {
        await ownedBrowser.close().catch(() => {});
      }
    }
  }

  const ok = findings.filter((f) => f.severity === "error").length === 0;
  if (
    !options.deferBaselineCommit &&
    ok &&
    config.visual.baselineDir &&
    config.visual.updateBaselines &&
    stagedBaselines.length > 0
  ) {
    commitBaselineUpdates(config, verifiedBrowserInfo, stagedBaselines, pkgSpec);
    for (const vr of visualResults) {
      if (vr.status === "captured" && vr.baselinePath) {
        vr.status = "updated";
      }
    }
  }

  return {
    ok,
    browser: verifiedBrowserInfo,
    findings,
    matrixResults,
    visualResults,
    stagedBaselines,
  };
}
