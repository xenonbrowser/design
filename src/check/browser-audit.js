import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve, sep } from "node:path";
import { PINNED_BROWSER } from "./config.js";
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
  const version = String(browser.version());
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
 * @param {string} isoString
 * @returns {string}
 */
function buildSyntheticClockScript(isoString) {
  const fixedMs = Date.parse(isoString);
  return `(() => {
    const FIXED = ${Number.isFinite(fixedMs) ? fixedMs : 1768478400000};
    const RealDate = Date;
    class FrozenDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(FIXED);
        else super(...args);
      }
      static now() { return FIXED; }
    }
    globalThis.Date = FrozenDate;
  })();`;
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
 * }} [options]
 */
export async function runBrowserAudit(config, options = {}) {
  const pkgSpec = loadPackageSpec(config.packageRoot);
  /** @type {BrowserAuditFinding[]} */
  const findings = [];
  /** @type {Array<{ targetId: string; profile: string; viewport: string; mode: string; ok: boolean; findings: BrowserAuditFinding[] }>} */
  const matrixResults = [];
  /** @type {VisualSnapshotOutcome[]} */
  const visualResults = [];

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
    };
  }

  const ownedBrowser = options.sharedBrowser ? null : await launchPinnedBrowser(options);
  const browserHandle = options.sharedBrowser ?? ownedBrowser;
  if (!browserHandle) {
    throw new Error("Failed to acquire browser instance");
  }

  const expectedTokenTables = {
    "app-light": pkgSpec.tokens.appLight,
    "app-dark": pkgSpec.tokens.appDark,
    "marketing-dark": pkgSpec.tokens.marketingDark,
    "marketing-light": pkgSpec.tokens.marketingLight,
  };

  /** @type {Array<{ close: () => Promise<void> }>} */
  const servers = [];

  try {
    const targetRuns = await Promise.all(
      config.targets.map(async (target) => {
        /** @type {BrowserAuditFinding[]} */
        const targetFindings = [];
        /** @type {Array<{ targetId: string; profile: string; viewport: string; mode: string; ok: boolean; findings: BrowserAuditFinding[] }>} */
        const targetMatrixResults = [];
        /** @type {VisualSnapshotOutcome[]} */
        const targetVisualResults = [];

        const server = await startStaticServer(target.rootDir);
        servers.push(server);
        const entryUrl = `${server.baseUrl}/${target.entryPath.replace(/^\/+/u, "")}`;

        for (const viewport of target.viewports) {
          const context = await browserHandle.browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
            deviceScaleFactor: viewport.deviceScaleFactor,
            hasTouch: viewport.hasTouch,
            isMobile: viewport.isMobile,
            colorScheme: "light",
            reducedMotion: "no-preference",
          });
          await context.addInitScript(buildSyntheticClockScript(config.visual.syntheticClockIso));
          const page = await context.newPage();

          /** @type {BrowserAuditFinding[]} */
          const networkFindings = [];
          /** @type {Set<string>} */
          const blockedThirdPartyUrls = new Set();

          await page.route("**/*", async (/** @type {any} */ route) => {
            const reqUrl = route.request().url();
            if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
              await route.continue();
              return;
            }
            try {
              const parsed = new URL(reqUrl);
              const isLocal =
                (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
                Number(parsed.port) === server.port;
              if (isLocal) {
                await route.continue();
                return;
              }
            } catch {
              // Fall through to block.
            }
            blockedThirdPartyUrls.add(reqUrl);
            networkFindings.push({
              rule: "unexpected-third-party-request",
              severity: "error",
              target: target.id,
              viewport: viewport.id,
              message: `Blocked unexpected third-party runtime request: ${reqUrl}`,
            });
            await route.abort("blockedbyclient");
          });

          page.on("response", (/** @type {any} */ res) => {
            if (res.status() >= 400) {
              networkFindings.push({
                rule: "broken-runtime-asset",
                severity: "error",
                target: target.id,
                viewport: viewport.id,
                message: `HTTP ${res.status()} loading local resource ${res.url()}`,
              });
            }
          });
          page.on("requestfailed", (/** @type {any} */ req) => {
            const url = req.url();
            if (blockedThirdPartyUrls.has(url)) return;
            networkFindings.push({
              rule: "broken-runtime-asset",
              severity: "error",
              target: target.id,
              viewport: viewport.id,
              message: `Failed loading resource ${url}: ${req.failure()?.errorText ?? "unknown error"}`,
            });
          });
          page.on("pageerror", (/** @type {Error} */ err) => {
            networkFindings.push({
              rule: "runtime-page-error",
              severity: "error",
              target: target.id,
              viewport: viewport.id,
              message: `Uncaught page error: ${err.message}`,
            });
          });

          await page.goto(entryUrl, { waitUntil: "load" });
          await page.evaluate(async () => {
            await document.fonts.ready;
          });

          for (const nf of networkFindings) {
            targetFindings.push(nf);
          }

          let wasLargeText = false;

          // Run each configured mode in-place on the loaded viewport page (fast + deterministic).
          for (const mode of target.modes) {
            if (wasLargeText && mode !== "large-text") {
              await page.goto(entryUrl, { waitUntil: "load" });
              await page.evaluate(async () => {
                await document.fonts.ready;
              });
              wasLargeText = false;
            }
            if (mode === "large-text") {
              wasLargeText = true;
            }
            const colorScheme = mode === "dark" || mode === "reduced-motion" ? "dark" : "light";
            const reducedMotion = mode === "reduced-motion" ? "reduce" : "no-preference";
            await page.emulateMedia({ colorScheme, reducedMotion });

            await page.evaluate(
              (/** @type {{ nextDir: string; isLargeText: boolean }} */ { nextDir, isLargeText }) => {
                document.documentElement.dir = nextDir;
                const existing = document.getElementById("__xn_check_large_text__");
                if (isLargeText) {
                  if (!existing) {
                    const style = document.createElement("style");
                    style.id = "__xn_check_large_text__";
                    style.textContent = "html { font-size: 200% !important; }";
                    document.head.appendChild(style);
                  }
                } else if (existing) {
                  existing.remove();
                }
                if (document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                window.scrollTo(0, 0);
              },
              { nextDir: mode === "rtl" ? "rtl" : "ltr", isLargeText: mode === "large-text" },
            );

            // Evaluate DOM tokens, contrast, assets, accessibility, overflow, RTL, reduced motion, and large text.
            const evalResult = await page.evaluate(
              (
                /** @type {{ currentMode: string; isTouch: boolean; expectedProfiles: string[]; colorSchemeNow: string; expectedViewportWidth: number }} */ {
                  currentMode,
                  isTouch,
                  expectedProfiles,
                  colorSchemeNow,
                  expectedViewportWidth,
                },
              ) => {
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

                // 2. Broken <img> elements & loaded Unbounded font.
                for (const img of document.querySelectorAll("img")) {
                  const style = getComputedStyle(img);
                  if (style.display === "none" || style.visibility === "hidden") continue;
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
                    if (face.family.replaceAll('"', "").toLowerCase() === "unbounded" && face.status === "loaded") {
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

                // 4. Live accessible controls & coarse touch-target checks.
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
                    const labelledBy = btn.getAttribute("aria-labelledby")?.trim() ?? "";
                    const hasName = Boolean(ariaLabel) || Boolean(labelledBy && document.getElementById(labelledBy));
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
                        message: "Verification/recovery code control failed to stay LTR-isolated inside RTL layout",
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

            /** @type {BrowserAuditFinding[]} */
            const modeFindings = [...networkFindings];

            for (const issue of evalResult.issues) {
              const f = {
                rule: issue.rule,
                severity: /** @type {const} */ ("error"),
                target: target.id,
                viewport: viewport.id,
                mode,
                message: issue.message,
              };
              modeFindings.push(f);
              targetFindings.push(f);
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
                    const f = {
                      rule: "token-drift",
                      severity: /** @type {const} */ ("error"),
                      target: target.id,
                      viewport: viewport.id,
                      mode,
                      message: `Computed token drift on ${surf.resolvedThemeKey}: ${tok} expected "${expVal}", got "${actualVal}"`,
                    };
                    modeFindings.push(f);
                    targetFindings.push(f);
                  }
                }
              }
              const surfaceBg = surf.tokens["--xn-color-surface"];
              for (const fgTok of ["--xn-color-text", "--xn-color-text-secondary"]) {
                const ratio = contrastRatioCss(surf.tokens[fgTok] ?? "", surfaceBg ?? "");
                if (ratio !== null && ratio < 4.5) {
                  const f = {
                    rule: "inaccessible-control",
                    severity: /** @type {const} */ ("error"),
                    target: target.id,
                    viewport: viewport.id,
                    mode,
                    message: `WCAG AA contrast failure on ${surf.resolvedThemeKey}: ${fgTok} on --xn-color-surface = ${ratio.toFixed(2)}:1 (< 4.5:1)`,
                  };
                  modeFindings.push(f);
                  targetFindings.push(f);
                }
              }
            }

            // Real keyboard Tab traversal & visible :focus-visible check for keyboard-focus mode.
            if (mode === "keyboard-focus") {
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
                  const cs = getComputedStyle(el);
                  const hasShadow = cs.boxShadow !== "none" && cs.boxShadow.trim().length > 0;
                  const outlineWidth = Number.parseFloat(cs.outlineWidth) || 0;
                  const hasVisibleOutline =
                    cs.outlineStyle !== "none" &&
                    outlineWidth > 0 &&
                    cs.outlineColor !== "rgba(0, 0, 0, 0)" &&
                    cs.outlineColor !== "transparent";
                  return {
                    active: true,
                    visibleIndicator: hasShadow || hasVisibleOutline,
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
                const f = {
                  rule: "inaccessible-control",
                  severity: /** @type {const} */ ("error"),
                  target: target.id,
                  viewport: viewport.id,
                  mode,
                  message: "Keyboard Tab traversal reached zero focusable controls",
                };
                modeFindings.push(f);
                targetFindings.push(f);
              } else if (invisibleFocusCount > 0 || visibleRingCount === 0) {
                const f = {
                  rule: "inaccessible-control",
                  severity: /** @type {const} */ ("error"),
                  target: target.id,
                  viewport: viewport.id,
                  mode,
                  message: `Keyboard focus indicator missing on ${invisibleFocusCount}/${focusedSteps} focused controls`,
                };
                modeFindings.push(f);
                targetFindings.push(f);
              }
            }

            for (const profile of target.profiles) {
              targetMatrixResults.push({
                targetId: target.id,
                profile,
                viewport: viewport.id,
                mode,
                ok: modeFindings.length === 0,
                findings: modeFindings,
              });
            }
          }

          await context.close();
        }

        // Capture & compare each configured visual snapshot in its own clean, order-independent context.
        const snapEntries = await Promise.all(
          target.snapshots.map(async (snap) => {
            const snapViewport = target.viewports.find((v) => v.id === snap.viewport);
            if (!snapViewport) return null;
            const colorScheme = snap.mode === "dark" || snap.mode === "reduced-motion" ? "dark" : "light";
            const reducedMotion = snap.mode === "reduced-motion" ? "reduce" : "no-preference";

            const snapContext = await browserHandle.browser.newContext({
              viewport: { width: snapViewport.width, height: snapViewport.height },
              deviceScaleFactor: snapViewport.deviceScaleFactor,
              hasTouch: snapViewport.hasTouch,
              isMobile: snapViewport.isMobile,
              colorScheme,
              reducedMotion,
            });
            await snapContext.addInitScript(buildSyntheticClockScript(config.visual.syntheticClockIso));
            const snapPage = await snapContext.newPage();

            await snapPage.route("**/*", async (/** @type {any} */ route) => {
              const reqUrl = route.request().url();
              if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
                await route.continue();
                return;
              }
              try {
                const parsed = new URL(reqUrl);
                const isLocal =
                  (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
                  Number(parsed.port) === server.port;
                if (isLocal) {
                  await route.continue();
                  return;
                }
              } catch {
                // Fall through to block.
              }
              await route.abort("blockedbyclient");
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

            await snapContext.close();
            return { snap, snapViewport, actualBuffer };
          }),
        );

        for (const entry of snapEntries) {
          if (!entry) continue;
          const { snap, snapViewport, actualBuffer } = entry;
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
            mkdirSync(platformDir, { recursive: true });
            writeFileSync(baselinePath, actualBuffer);
            targetVisualResults.push({
              id: snap.id,
              targetId: target.id,
              viewport: snapViewport.id,
              mode: snap.mode,
              status: "updated",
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
            const expectedManifestSha = manifest?.platforms?.[process.platform]?.snapshots?.[snap.id]?.sha256;
            const diskBaselineSha = createHash("sha256").update(expectedBuffer).digest("hex");
            if (expectedManifestSha && expectedManifestSha !== diskBaselineSha) {
              targetFindings.push({
                rule: "baseline-manifest-mismatch",
                severity: "error",
                target: target.id,
                viewport: snapViewport.id,
                mode: snap.mode,
                message: `Committed baseline "${snap.id}" SHA-256 (${diskBaselineSha}) disagrees with manifest.json (${expectedManifestSha}); regenerate via explicit baseline approval.`,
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

        return { targetFindings, targetMatrixResults, targetVisualResults };
      }),
    );

    for (const tr of targetRuns) {
      findings.push(...tr.targetFindings);
      matrixResults.push(...tr.targetMatrixResults);
      visualResults.push(...tr.targetVisualResults);
    }

    // Update committed baseline manifest when explicitly updating baselines locally.
    if (config.visual.baselineDir && config.visual.updateBaselines && visualResults.length > 0) {
      const manifestPath = join(config.visual.baselineDir, "manifest.json");
      const existingManifest = existsSync(manifestPath)
        ? JSON.parse(readFileSync(manifestPath, "utf8"))
        : {
            contractVersion: 1,
            packageName: pkgSpec.name,
            packageVersion: pkgSpec.version,
            platforms: {},
          };
      existingManifest.packageVersion = pkgSpec.version;
      existingManifest.platforms = existingManifest.platforms ?? {};
      const existingPlatform = existingManifest.platforms[process.platform] ?? { snapshots: {} };
      const nextSnapshots = { ...existingPlatform.snapshots };
      for (const snap of visualResults) {
        nextSnapshots[snap.id] = {
          file: `png/${process.platform}/${snap.id}.png`,
          sha256: snap.sha256,
          targetId: snap.targetId,
          viewport: snap.viewport,
          mode: snap.mode,
        };
      }
      const sortedSnapshots = Object.fromEntries(
        Object.keys(nextSnapshots)
          .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
          .map((k) => [k, nextSnapshots[k]]),
      );
      existingManifest.platforms[process.platform] = {
        browserName: browserHandle.info.name,
        browserVersion: browserHandle.info.version,
        pinnedPlaywrightVersion: PINNED_BROWSER.playwrightVersion,
        pinnedChromiumRevision: PINNED_BROWSER.chromiumRevision,
        approvalReason: config.visual.approvalReason ?? "Explicit local baseline approval",
        snapshots: sortedSnapshots,
      };
      mkdirSync(dirname(manifestPath), { recursive: true });
      writeFileSync(manifestPath, `${JSON.stringify(existingManifest, null, 2)}\n`, "utf8");
    }
  } finally {
    await Promise.all(servers.map((s) => s.close()));
    if (ownedBrowser) {
      await ownedBrowser.close();
    }
  }

  return {
    ok: findings.filter((f) => f.severity === "error").length === 0,
    browser: browserHandle.info,
    findings,
    matrixResults,
    visualResults,
  };
}
