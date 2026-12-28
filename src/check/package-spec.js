import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const CSS_COMMENT_RE = new RegExp(`/\\*[\\s\\S]*?\\*${"/"}`, "gu");

/**
 * @param {string} css
 * @returns {string}
 */
export function stripCssComments(css) {
  return css.replace(CSS_COMMENT_RE, "");
}

/**
 * @param {string} css
 * @param {string} marker
 * @returns {string | null}
 */
export function extractMarkedBlock(css, marker) {
  const pattern = new RegExp(
    `/\\*\\s*theme-block:${marker}:start\\s*\\*/([\\s\\S]*?)/\\*\\s*theme-block:${marker}:end\\s*\\*/`,
    "u",
  );
  const match = css.match(pattern);
  return match ? match[1] : null;
}

const MARKED_THEME_BLOCK_RE = new RegExp(
  `/\\*\\s*theme-block:[a-z0-9-]+:start\\s*\\*${"/"}[\\s\\S]*?/\\*\\s*theme-block:[a-z0-9-]+:end\\s*\\*${"/"}`,
  "gu",
);

/**
 * Strip all marked theme blocks so shared/non-theme CSS blocks can be audited independently.
 *
 * @param {string} css
 * @returns {string}
 */
export function stripMarkedThemeBlocks(css) {
  return css.replace(MARKED_THEME_BLOCK_RE, "");
}

/**
 * Extract `--xn-*` custom properties grouped by normalized selector / at-rule scope path
 * (excluding marked theme blocks and ignoring `@layer` wrapper names).
 *
 * @param {string} css
 * @returns {Record<string, Record<string, string>>}
 */
export function extractScopedCustomProperties(css) {
  const cleaned = stripCssComments(stripMarkedThemeBlocks(css));
  /** @type {Record<string, Record<string, string>>} */
  const scoped = {};
  /** @type {Array<{ header: string; declarations: string }>} */
  const stack = [];
  let tokenStart = 0;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === "{") {
      const segment = cleaned.slice(tokenStart, i);
      const lastSemi = segment.lastIndexOf(";");
      let headerSegment = segment;
      if (lastSemi !== -1 && stack.length > 0) {
        stack[stack.length - 1].declarations += segment.slice(0, lastSemi + 1);
        headerSegment = segment.slice(lastSemi + 1);
      }
      const header = headerSegment.trim().replace(/\s+/gu, " ");
      stack.push({ header, declarations: "" });
      tokenStart = i + 1;
    } else if (ch === "}") {
      const tail = cleaned.slice(tokenStart, i);
      const frame = stack.pop();
      if (frame) {
        frame.declarations += tail;
        const props = extractCustomProperties(frame.declarations);
        if (Object.keys(props).length > 0) {
          const pathParts = [...stack.map((s) => s.header), frame.header].filter(
            (part) => part.length > 0 && !part.startsWith("@layer "),
          );
          const scopeKey = pathParts.join(" > ") || ":root";
          scoped[scopeKey] = { ...scoped[scopeKey], ...props };
        }
      }
      tokenStart = i + 1;
    }
  }

  return scoped;
}

/**
 * @param {string} cssBlock
 * @returns {Record<string, string>}
 */
export function extractCustomProperties(cssBlock) {
  /** @type {Record<string, string>} */
  const props = {};
  for (const match of stripCssComments(cssBlock).matchAll(/(--xn-[a-z0-9-]+)\s*:\s*([^;{}]+?)\s*(?:;|$)/giu)) {
    props[match[1]] = match[2].trim().replace(/\s+/gu, " ");
  }
  return props;
}

/**
 * Parse a 6-digit hex color or rgb()/rgba() string into [r, g, b, a].
 *
 * @param {string} colorStr
 * @returns {[number, number, number, number] | null}
 */
export function parseCssColor(colorStr) {
  const clean = colorStr.trim().toLowerCase();
  const hex6 = clean.match(/^#([0-9a-f]{6})$/u);
  if (hex6) {
    const h = hex6[1];
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
      1,
    ];
  }
  const hex3 = clean.match(/^#([0-9a-f]{3})$/u);
  if (hex3) {
    const h = hex3[1];
    return [Number.parseInt(h[0] + h[0], 16), Number.parseInt(h[1] + h[1], 16), Number.parseInt(h[2] + h[2], 16), 1];
  }
  const rgbMatch = clean.match(
    /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/u,
  );
  if (rgbMatch) {
    let alpha = 1;
    if (rgbMatch[4] !== undefined) {
      alpha = rgbMatch[4].endsWith("%") ? Number.parseFloat(rgbMatch[4]) / 100 : Number.parseFloat(rgbMatch[4]);
    }
    return [
      Math.round(Number.parseFloat(rgbMatch[1])),
      Math.round(Number.parseFloat(rgbMatch[2])),
      Math.round(Number.parseFloat(rgbMatch[3])),
      Math.max(0, Math.min(1, alpha)),
    ];
  }
  return null;
}

/**
 * Composite foreground RGBA over an opaque background RGB.
 *
 * @param {[number, number, number, number]} fg
 * @param {[number, number, number, number]} bg
 * @returns {[number, number, number]}
 */
export function compositeRgb(fg, bg) {
  const a = fg[3];
  return [
    Math.round(fg[0] * a + bg[0] * (1 - a)),
    Math.round(fg[1] * a + bg[1] * (1 - a)),
    Math.round(fg[2] * a + bg[2] * (1 - a)),
  ];
}

/**
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number}
 */
export function relativeLuminanceRgb(r, g, b) {
  const toLinear = (/** @type {number} */ v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Compute WCAG 2.1 contrast ratio between two CSS colors (supports hex and rgb/rgba).
 *
 * @param {string} fgColor
 * @param {string} bgColor
 * @returns {number | null}
 */
export function contrastRatioCss(fgColor, bgColor) {
  const fg = parseCssColor(fgColor);
  const bg = parseCssColor(bgColor);
  if (!fg || !bg) return null;
  const effectiveFg = fg[3] < 1 ? compositeRgb(fg, bg) : [fg[0], fg[1], fg[2]];
  const l1 = relativeLuminanceRgb(effectiveFg[0], effectiveFg[1], effectiveFg[2]);
  const l2 = relativeLuminanceRgb(bg[0], bg[1], bg[2]);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * @param {string} dir
 * @param {string} prefix
 * @returns {string[]}
 */
function walkFiles(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  /** @type {string[]} */
  const out = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...walkFiles(join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

/**
 * @typedef {{
 *   name: string;
 *   version: string;
 *   packageRoot: string;
 *   tokens: {
 *     root: Record<string, string>;
 *     appLight: Record<string, string>;
 *     appDark: Record<string, string>;
 *     marketingDark: Record<string, string>;
 *     marketingLight: Record<string, string>;
 *     files: Record<
 *       "tokens.css" | "themes.css",
 *       {
 *         markers: Record<string, Record<string, string>>;
 *         scoped: Record<string, Record<string, string>>;
 *       }
 *     >;
 *   };
 *   brandHexColors: Set<string>;
 *   assets: Array<{ relPath: string; name: string; sha256: string; bytes: number }>;
 *   assetHashToPath: Map<string, string>;
 *   assetNames: Set<string>;
 *   fileChecksums: Record<string, string>;
 * }} PackageSpec
 */

/**
 * Load authoritative tokens, brand color literals, and asset fingerprints directly
 * from the installed @xenonbrowser/design package root.
 *
 * @param {string} packageRoot
 * @returns {PackageSpec}
 */
export function loadPackageSpec(packageRoot) {
  const pkgPath = join(packageRoot, "package.json");
  if (!existsSync(pkgPath)) {
    throw new Error(`Invalid @xenonbrowser/design packageRoot (missing package.json): ${packageRoot}`);
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const stylesDir = join(packageRoot, "src/styles");
  const assetsDir = join(packageRoot, "src/assets");

  const tokensCss = existsSync(join(stylesDir, "tokens.css"))
    ? readFileSync(join(stylesDir, "tokens.css"), "utf8")
    : "";
  const themesCss = existsSync(join(stylesDir, "themes.css"))
    ? readFileSync(join(stylesDir, "themes.css"), "utf8")
    : "";
  const combined = `${tokensCss}\n${themesCss}`;

  const rootProps = extractCustomProperties(tokensCss);
  const appLight = extractCustomProperties(extractMarkedBlock(combined, "app-light") ?? "");
  const appDarkAuto = extractCustomProperties(extractMarkedBlock(tokensCss, "app-dark-auto") ?? "");
  const appDark = extractCustomProperties(extractMarkedBlock(combined, "app-dark") ?? "");
  const marketingDark = extractCustomProperties(extractMarkedBlock(combined, "marketing-dark") ?? "");
  const marketingLight = extractCustomProperties(extractMarkedBlock(combined, "marketing-light") ?? "");
  const tokenFiles = {
    "tokens.css": {
      markers: {
        "app-light": appLight,
        "app-dark-auto": appDarkAuto,
      },
      scoped: extractScopedCustomProperties(tokensCss),
    },
    "themes.css": {
      markers: {
        "app-dark": appDark,
        "marketing-dark": marketingDark,
        "marketing-light": marketingLight,
      },
      scoped: extractScopedCustomProperties(themesCss),
    },
  };

  // Collect distinctive Xenon brand hex literals (excluding generic #ffffff / #000000).
  const GENERIC_HEX = new Set(["#ffffff", "#000000", "#fff", "#000"]);
  /** @type {Set<string>} */
  const brandHexColors = new Set();
  for (const propSet of [rootProps, appLight, appDark, marketingDark, marketingLight]) {
    for (const [key, value] of Object.entries(propSet)) {
      if (!key.startsWith("--xn-brand-") && !key.startsWith("--xn-color-") && !key.startsWith("--xn-focus-")) {
        continue;
      }
      for (const hexMatch of value.matchAll(/#[0-9a-f]{6}\b/giu)) {
        const lower = hexMatch[0].toLowerCase();
        if (!GENERIC_HEX.has(lower)) {
          brandHexColors.add(lower);
        }
      }
    }
  }

  /** @type {Array<{ relPath: string; name: string; sha256: string; bytes: number }>} */
  const assets = [];
  /** @type {Map<string, string>} */
  const assetHashToPath = new Map();
  /** @type {Set<string>} */
  const assetNames = new Set();
  /** @type {Record<string, string>} */
  const fileChecksums = {};

  for (const rel of walkFiles(assetsDir)) {
    const full = join(assetsDir, rel);
    const data = readFileSync(full);
    const hash = createHash("sha256").update(data).digest("hex");
    const relFromPkg = `src/assets/${rel}`;
    assets.push({ relPath: relFromPkg, name: basename(rel), sha256: hash, bytes: data.byteLength });
    if (!rel.endsWith(".txt")) {
      assetHashToPath.set(hash, relFromPkg);
      assetNames.add(basename(rel));
    }
    fileChecksums[relFromPkg] = hash;
  }

  for (const rel of walkFiles(stylesDir)) {
    const full = join(stylesDir, rel);
    fileChecksums[`src/styles/${rel}`] = createHash("sha256").update(readFileSync(full)).digest("hex");
  }
  for (const file of ["NOTICE.md", "TRADEMARKS.md"]) {
    const path = join(packageRoot, file);
    if (existsSync(path)) fileChecksums[file] = createHash("sha256").update(readFileSync(path)).digest("hex");
  }

  return {
    name: String(pkg.name ?? "@xenonbrowser/design"),
    version: String(pkg.version ?? "0.0.0"),
    packageRoot,
    tokens: {
      root: rootProps,
      appLight,
      appDark,
      marketingDark,
      marketingLight,
      files: tokenFiles,
    },
    brandHexColors,
    assets,
    assetHashToPath,
    assetNames,
    fileChecksums,
  };
}
