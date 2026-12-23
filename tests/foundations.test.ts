import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(REPO_ROOT, "src");
const STYLES_DIR = join(SRC_DIR, "styles");
const ASSETS_DIR = join(SRC_DIR, "assets");

const REQUIRED_BRAND_ASSETS = [
  "surface-grid.svg",
  "symbol.svg",
  "sync-symbol.svg",
  "sync-icon.svg",
  "stars.svg",
  "warp.svg",
  "fonts/Unbounded.woff2",
  "fonts/Unbounded-LICENSE.txt",
] as const;

const REQUIRED_STYLE_FILES = [
  "index.css",
  "fonts.css",
  "tokens.css",
  "themes.css",
  "base.css",
  "controls.css",
] as const;

const FORBIDDEN_ARTWORK_EXTENSIONS = [".png", ".webp", ".jpg", ".jpeg", ".mp4", ".webm", ".ico", ".icns"] as const;

const REQUIRED_SEMANTIC_TOKENS = [
  "--xn-color-surface",
  "--xn-color-surface-subtle",
  "--xn-color-surface-raised",
  "--xn-color-surface-glass",
  "--xn-color-surface-overlay",
  "--xn-color-text",
  "--xn-color-text-secondary",
  "--xn-color-text-muted",
  "--xn-color-text-inverse",
  "--xn-color-border",
  "--xn-color-border-subtle",
  "--xn-color-border-strong",
  "--xn-color-accent",
  "--xn-color-accent-hover",
  "--xn-color-accent-subtle",
  "--xn-color-accent-text",
  "--xn-color-accent-secondary",
  "--xn-color-link",
  "--xn-color-link-hover",
  "--xn-color-link-underline",
  "--xn-color-code-bg",
  "--xn-color-code-text",
  "--xn-color-success",
  "--xn-color-success-bg",
  "--xn-color-success-border",
  "--xn-color-warning",
  "--xn-color-warning-bg",
  "--xn-color-warning-border",
  "--xn-color-danger",
  "--xn-color-danger-bg",
  "--xn-color-danger-border",
  "--xn-color-info",
  "--xn-color-info-bg",
  "--xn-color-info-border",
  "--xn-focus-color",
  "--xn-focus-offset-color",
  "--xn-focus-ring",
  "--xn-shadow-xs",
  "--xn-shadow-sm",
  "--xn-shadow-md",
  "--xn-shadow-lg",
  "--xn-shadow-glow",
  "--xn-shadow-inset-highlight",
] as const;

function listFilesRecursive(dir: string, prefix = ""): string[] {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...listFilesRecursive(join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

function readStyleOrEmpty(filename: string): string {
  const path = join(STYLES_DIR, filename);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

function extractCustomProperties(cssBlock: string): Record<string, string> {
  const props: Record<string, string> = {};
  for (const match of cssBlock.matchAll(/(--xn-[a-z0-9-]+)\s*:\s*([^;]+);/giu)) {
    props[match[1]] = match[2].trim();
  }
  return props;
}

function extractMarkedBlock(css: string, marker: string): string {
  const pattern = new RegExp(
    `/\\*\\s*theme-block:${marker}:start\\s*\\*/([\\s\\S]*?)/\\*\\s*theme-block:${marker}:end\\s*\\*/`,
    "u",
  );
  const match = css.match(pattern);
  return match ? match[1] : "";
}

function relativeLuminance(hex: string): number {
  const clean = hex.trim();
  if (!/^#[0-9a-f]{6}$/iu.test(clean)) {
    throw new Error(`Expected 6-digit hex color, got ${JSON.stringify(hex)}`);
  }
  const [r, g, b] = [1, 3, 5]
    .map((index) => Number.parseInt(clean.slice(index, index + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const [l1, l2] = [relativeLuminance(hexA), relativeLuminance(hexB)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

describe("@xenonbrowser/design foundations, assets, themes, and tokens", () => {
  it("ships brand assets, Unbounded WOFF2 font, verbatim SIL OFL license, and full provenance notices without product artwork", () => {
    for (const rel of REQUIRED_BRAND_ASSETS) {
      expect(existsSync(join(ASSETS_DIR, rel)), `Missing brand asset src/assets/${rel}`).toBe(true);
    }

    const woff2 = readFileSync(join(ASSETS_DIR, "fonts/Unbounded.woff2"));
    expect(woff2.subarray(0, 4).toString("ascii")).toBe("wOF2");
    expect(woff2.byteLength).toBeGreaterThan(10_000);

    const license = readFileSync(join(ASSETS_DIR, "fonts/Unbounded-LICENSE.txt"), "utf8");
    expect(license).toContain("Copyright 2022 The Unbounded Project Authors");
    expect(license).toContain("SIL OPEN FONT LICENSE Version 1.1");

    const allSrcFiles = listFilesRecursive(SRC_DIR);
    for (const rel of allSrcFiles) {
      for (const forbiddenExt of FORBIDDEN_ARTWORK_EXTENSIONS) {
        expect(rel.endsWith(forbiddenExt), `Product artwork or native icon leaked into src/: ${rel}`).toBe(false);
      }
    }

    const notice = readFileSync(join(REPO_ROOT, "NOTICE.md"), "utf8");
    for (const rel of REQUIRED_BRAND_ASSETS) {
      expect(notice, `NOTICE.md must document src/assets/${rel}`).toContain(`src/assets/${rel}`);
    }
    for (const styleFile of REQUIRED_STYLE_FILES) {
      expect(notice, `NOTICE.md must document src/styles/${styleFile}`).toContain(`src/styles/${styleFile}`);
    }
    expect(notice).toContain("SIL Open Font License");
    expect(notice).toMatch(/do not assume.*licenses apply interchangeably/iu);
  });

  it("defines one authoritative token set across colors, type, spacing, radii, shadows, focus, layering, motion, and marketing atmosphere", () => {
    for (const styleFile of REQUIRED_STYLE_FILES) {
      expect(existsSync(join(STYLES_DIR, styleFile)), `Missing stylesheet src/styles/${styleFile}`).toBe(true);
    }

    const fontsCss = readStyleOrEmpty("fonts.css");
    expect(fontsCss).toContain("@font-face");
    expect(fontsCss).toContain("Unbounded");
    expect(fontsCss).toContain('url("../assets/fonts/Unbounded.woff2") format("woff2")');
    expect(fontsCss).toContain("font-weight: 200 900");
    expect(fontsCss).toContain("font-display: swap");

    const tokensCss = readStyleOrEmpty("tokens.css");
    const tokenProps = extractCustomProperties(stripCssComments(tokensCss));

    expect(tokenProps["--xn-brand-indigo-900"]).toBe("#0f1d52");
    expect(tokenProps["--xn-brand-ice"]).toBe("#f0f6ff");
    expect(tokenProps["--xn-brand-haze"]).toBe("#b5c4e4");
    expect(tokenProps["--xn-brand-glint"]).toBe("#99d4ff");
    expect(tokenProps["--xn-brand-glint-bright"]).toBe("#ccebff");
    expect(tokenProps["--xn-brand-violet"]).toBe("#8b6bff");

    expect(tokenProps["--xn-font-display"]).toContain("Unbounded");
    expect(tokenProps["--xn-font-sans"]).toContain("system-ui");
    expect(tokenProps["--xn-font-mono"]).toContain("ui-monospace");

    // Typography sizes must scale with root font-size (rem / clamp with rem), never fixed px.
    const textSizeKeys = Object.keys(tokenProps).filter((key) => key.startsWith("--xn-text-"));
    expect(textSizeKeys.length).toBeGreaterThanOrEqual(8);
    for (const key of textSizeKeys) {
      expect(tokenProps[key], `${key} must use rem for browser text scaling`).toContain("rem");
      expect(tokenProps[key], `${key} must not hardcode px`).not.toMatch(/\dpx\b/u);
    }

    for (const requiredToken of [
      "--xn-weight-regular",
      "--xn-weight-semibold",
      "--xn-leading-tight",
      "--xn-leading-relaxed",
      "--xn-tracking-tight",
      "--xn-measure-prose",
      "--xn-space-1",
      "--xn-space-2",
      "--xn-space-4",
      "--xn-space-8",
      "--xn-space-16",
      "--xn-container-max",
      "--xn-radius-xs",
      "--xn-radius-sm",
      "--xn-radius-md",
      "--xn-radius-lg",
      "--xn-radius-pill",
      "--xn-focus-width",
      "--xn-focus-offset",
      "--xn-z-base",
      "--xn-z-sticky",
      "--xn-z-overlay",
      "--xn-z-modal",
      "--xn-z-toast",
      "--xn-duration-instant",
      "--xn-duration-fast",
      "--xn-duration-normal",
      "--xn-duration-slow",
      "--xn-ease-standard",
      "--xn-ease-decelerate",
      "--xn-marketing-top-cap",
      "--xn-marketing-field",
      "--xn-marketing-burst-focus",
      "--xn-marketing-burst-reach",
    ]) {
      expect(tokenProps[requiredToken], `Missing authoritative token ${requiredToken}`).toBeDefined();
    }

    expect(tokensCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/u);
    expect(tokensCss).toContain("--xn-duration-fast: 0ms");
    expect(tokensCss).toContain("--xn-duration-normal: 0ms");
    expect(tokensCss).toContain("--xn-duration-slow: 0ms");
  });

  it("maintains full semantic role parity and WCAG AA contrast across light/dark app and marketing themes", () => {
    const tokensCss = readStyleOrEmpty("tokens.css");
    const themesCss = readStyleOrEmpty("themes.css");
    const combined = `${tokensCss}\n${themesCss}`;

    const blocks = {
      appLight: extractMarkedBlock(combined, "app-light"),
      appDarkAuto: extractMarkedBlock(combined, "app-dark-auto"),
      appDark: extractMarkedBlock(combined, "app-dark"),
      marketingDark: extractMarkedBlock(combined, "marketing-dark"),
      marketingLight: extractMarkedBlock(combined, "marketing-light"),
    };

    expect(blocks.appLight).toContain(":root");
    expect(blocks.appDarkAuto).toContain("prefers-color-scheme: dark");
    expect(blocks.appDarkAuto).toContain('@scope (:root) to ([data-xn-theme="light"])');
    expect(blocks.appDarkAuto).toContain('[data-xn-surface="marketing"]');
    expect(blocks.appDarkAuto).toContain('[data-xn-treatment="marketing"]');
    expect(blocks.appDark).toContain('@scope ([data-xn-theme="dark"]) to ([data-xn-theme="light"])');
    expect(blocks.marketingDark).toContain('[data-xn-surface="marketing"]');
    expect(blocks.marketingLight).toContain('@scope ([data-xn-theme="light"]) to ([data-xn-theme="dark"])');
    expect(blocks.marketingLight).toContain(':scope[data-xn-surface="marketing"]');

    // Native color-scheme changes stay scoped to opted-in surfaces/treatments/themes, never :root.
    const rootBlock = stripCssComments(tokensCss).match(/:root\s*\{([^}]+)\}/u)?.[1] ?? "";
    expect(rootBlock).not.toContain("color-scheme:");
    expect(themesCss).toContain("[data-xn-surface],\n  [data-xn-treatment] {\n    color-scheme: light dark;");

    const parsedBlocks = {
      appLight: extractCustomProperties(blocks.appLight),
      appDarkAuto: extractCustomProperties(blocks.appDarkAuto),
      appDark: extractCustomProperties(blocks.appDark),
      marketingDark: extractCustomProperties(blocks.marketingDark),
      marketingLight: extractCustomProperties(blocks.marketingLight),
    };

    for (const [name, props] of Object.entries(parsedBlocks)) {
      for (const token of REQUIRED_SEMANTIC_TOKENS) {
        expect(props[token], `Theme block "${name}" is missing semantic token ${token}`).toBeDefined();
      }
    }

    // Auto dark media query and explicit dark theme must stay identical.
    expect(parsedBlocks.appDarkAuto).toEqual(parsedBlocks.appDark);

    // Verify WCAG 2.1 AA contrast across all 4 theme x treatment palettes.
    for (const [name, props] of Object.entries({
      appLight: parsedBlocks.appLight,
      appDark: parsedBlocks.appDark,
      marketingDark: parsedBlocks.marketingDark,
      marketingLight: parsedBlocks.marketingLight,
    })) {
      const surfaces = [
        props["--xn-color-surface"],
        props["--xn-color-surface-subtle"],
        props["--xn-color-surface-raised"],
      ];
      for (const surface of surfaces) {
        for (const fgKey of [
          "--xn-color-text",
          "--xn-color-text-secondary",
          "--xn-color-text-muted",
          "--xn-color-link",
          "--xn-color-link-hover",
        ] as const) {
          const ratio = contrastRatio(props[fgKey], surface);
          expect(
            ratio,
            `${name}: ${fgKey} (${props[fgKey]}) on ${surface} = ${ratio.toFixed(2)}:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }

        const focusRatio = contrastRatio(props["--xn-focus-color"], surface);
        expect(
          focusRatio,
          `${name}: --xn-focus-color (${props["--xn-focus-color"]}) on ${surface} = ${focusRatio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(3.0);

        const borderRatio = contrastRatio(props["--xn-color-border-strong"], surface);
        expect(
          borderRatio,
          `${name}: --xn-color-border-strong (${props["--xn-color-border-strong"]}) on ${surface} = ${borderRatio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(3.0);
      }

      expect(
        contrastRatio(props["--xn-color-accent-text"], props["--xn-color-accent"]),
        `${name}: accent text on accent`,
      ).toBeGreaterThanOrEqual(4.5);

      for (const status of ["success", "warning", "danger", "info"] as const) {
        const fg = props[`--xn-color-${status}`];
        const bg = props[`--xn-color-${status}-bg`];
        expect(contrastRatio(fg, bg), `${name}: ${status} status contrast`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("scopes base styles without global resets and resolves all CSS asset URLs relatively for nested and offline builds", () => {
    const baseCss = readStyleOrEmpty("base.css");
    const strippedBase = stripCssComments(baseCss);

    // No global element/universal resets outside scoped [data-xn-*] containers.
    expect(strippedBase).not.toMatch(/(?:^|\n)[ \t]*(?:html|body|\*)[ \t]*\{/u);
    expect(strippedBase).toContain('[data-xn-surface="marketing"]');
    expect(strippedBase).toContain('[data-xn-surface="app"]');
    expect(strippedBase).toContain('[data-xn-surface="patterned"]');
    expect(strippedBase).toContain("prefers-reduced-motion: reduce");
    expect(strippedBase).toContain("[data-xn-warp-ring],\n    [data-xn-warp-glow]");
    expect(strippedBase).toContain("animation: none");
    expect(strippedBase).toContain("transition: none");

    // Marketing surfaces must use the background shorthand so expanded multi-layer
    // --xn-marketing-field gradients never inherit cycled size/position lists from stars or warp.
    const marketingBlock = strippedBase.match(/\[data-xn-surface="marketing"\]\s*\{([^}]+)\}/u)?.[1] ?? "";
    expect(marketingBlock).toContain("background:");
    expect(marketingBlock).not.toContain("background-size:");
    const subpageBlock =
      strippedBase.match(/\[data-xn-surface="marketing"\]\[data-xn-burst="subpage"\]\s*\{([^}]+)\}/u)?.[1] ?? "";
    expect(subpageBlock).toContain("background:");
    expect(subpageBlock).not.toContain("background-size:");

    // Every url(...) across all shipped stylesheets must be a relative ../assets/... path that resolves on disk.
    for (const styleFile of REQUIRED_STYLE_FILES) {
      const content = stripCssComments(readStyleOrEmpty(styleFile));
      const urls = [...content.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gu)].map((match) => match[1].trim());
      for (const relUrl of urls) {
        expect(relUrl.startsWith("/"), `${styleFile} uses root-relative URL ${relUrl} that breaks nested routes`).toBe(
          false,
        );
        expect(relUrl.startsWith("../assets/"), `${styleFile} URL ${relUrl} must point to ../assets/`).toBe(true);
        const resolved = resolve(STYLES_DIR, relUrl);
        expect(existsSync(resolved), `${styleFile} references missing asset ${relUrl}`).toBe(true);
      }
    }
  });

  it("documents semantic roles, overrides, and visual comparison with the Browser marketing page", () => {
    const foundationsDoc = join(REPO_ROOT, "docs/foundations.md");
    expect(existsSync(foundationsDoc), "Missing docs/foundations.md").toBe(true);
    const doc = readFileSync(foundationsDoc, "utf8");
    expect(doc).toContain("data-xn-surface");
    expect(doc).toContain("data-xn-theme");
    expect(doc).toContain("Visual comparison");
    expect(doc).toContain("global reset");
    expect(doc).toContain("migration");
  });
});
