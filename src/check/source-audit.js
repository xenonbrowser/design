import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, matchesGlob, relative, resolve, sep } from "node:path";
import {
  extractCustomProperties,
  extractMarkedBlock,
  extractScopedCustomProperties,
  loadPackageSpec,
  stripCssComments,
} from "./package-spec.js";

const IGNORED_DIRS = new Set([".git", "node_modules", "coverage"]);
const STYLE_EXTS = new Set([".css"]);
const MARKUP_EXTS = new Set([".html", ".htm"]);
const CODE_EXTS = new Set([".css", ".html", ".htm", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx"]);
const ASSET_EXTS = new Set([".woff2", ".woff", ".ttf", ".otf", ".svg", ".png", ".webp", ".jpg", ".jpeg", ".ico"]);
const FETCHING_LINK_RELS = new Set([
  "stylesheet",
  "preload",
  "prefetch",
  "modulepreload",
  "preconnect",
  "dns-prefetch",
  "icon",
  "shortcut",
  "apple-touch-icon",
  "mask-icon",
  "manifest",
]);

/**
 * Verify that an ARIA ID-reference list (`aria-labelledby`, `aria-describedby`) contains
 * at least one token and every referenced ID exists in the document.
 *
 * @param {string | undefined} rawAttr
 * @param {Set<string>} idSet
 * @returns {boolean}
 */
function hasValidIdRefs(rawAttr, idSet) {
  const tokens = (rawAttr ?? "").trim().split(/\s+/u).filter(Boolean);
  return tokens.length > 0 && tokens.every((id) => idSet.has(id));
}

// Build remote URL regex dynamically so package source stays free of literal protocol-relative slashes.
const REMOTE_URL_REGEX = new RegExp(`(?:https?:)?${"/".repeat(2)}[^\\s"')>]+`, "giu");

/**
 * @typedef {{
 *   rule: string;
 *   severity: "error" | "warning";
 *   message: string;
 *   file?: string;
 *   line?: number;
 *   snippet?: string;
 * }} SourceAuditFinding
 *
 * @typedef {{
 *   rule: string;
 *   file: string;
 *   reason: string;
 *   owner?: string;
 * }} AppliedException
 */

/**
 * @param {string} dir
 * @param {string} prefix
 * @param {Set<string>} [excludedDirs]
 * @returns {string[]}
 */
function walkFiles(dir, prefix = "", excludedDirs) {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  /** @type {string[]} */
  const out = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const childAbs = join(dir, entry.name);
      if (excludedDirs?.has(childAbs)) continue;
      out.push(...walkFiles(childAbs, rel, excludedDirs));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

/**
 * @param {string} text
 * @param {number} index
 * @returns {number}
 */
function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * @param {string} relPath
 * @param {string[]} allowedVendoredDirs
 * @returns {boolean}
 */
function isInsideVendoredDir(relPath, allowedVendoredDirs) {
  const normalized = relPath.replaceAll("\\", "/");
  return allowedVendoredDirs.some((dir) => normalized === dir || normalized.startsWith(`${dir}/`));
}

/**
 * @param {string} html
 * @returns {Array<{ name: string; attrs: Record<string, string>; raw: string; index: number; hasImplicitLabel: boolean }>}
 */
function parseStartTags(html) {
  /** @type {Array<{ name: string; attrs: Record<string, string>; raw: string; index: number; hasImplicitLabel: boolean; _labelFrame?: { hasAccessibleText: boolean } }>} */
  const tags = [];
  /** @type {Array<{ contentStart: number; attrs: Record<string, string>; forId: string | null; claimedControl: boolean; hasAccessibleText: boolean }>} */
  const labelStack = [];
  const tagPattern = /<(\/?)([a-z][a-z0-9-]*)(\s[^<>]*)?(\/?)>/giu;

  for (const match of html.matchAll(tagPattern)) {
    const isClosing = match[1] === "/";
    const name = match[2].toLowerCase();
    const attrText = match[3] ?? "";
    const isSelfClosing = match[4] === "/";
    const matchIndex = match.index ?? 0;

    if (isClosing) {
      if (name === "label" && labelStack.length > 0) {
        const frame = labelStack.pop();
        if (frame) {
          const innerText = html
            .slice(frame.contentStart, matchIndex)
            .replace(/<[^>]+>/gu, " ")
            .replace(/\s+/gu, " ")
            .trim();
          frame.hasAccessibleText = innerText.length > 0 || Boolean(frame.attrs["aria-label"]?.trim());
        }
      }
      continue;
    }

    /** @type {Record<string, string>} */
    const attrs = {};
    for (const attrMatch of attrText.matchAll(
      /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu,
    )) {
      const attrName = attrMatch[1].toLowerCase();
      attrs[attrName] = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
    }

    const enclosingLabel = labelStack.length > 0 ? labelStack[labelStack.length - 1] : undefined;
    const isLabelableControl =
      (name === "input" && attrs.type !== "hidden") ||
      name === "select" ||
      name === "textarea" ||
      name === "button" ||
      name === "meter" ||
      name === "output" ||
      name === "progress";

    let matchedLabelFrame;
    if (enclosingLabel && isLabelableControl && !enclosingLabel.forId && !enclosingLabel.claimedControl) {
      enclosingLabel.claimedControl = true;
      matchedLabelFrame = enclosingLabel;
    }

    tags.push({
      name,
      attrs,
      raw: match[0],
      index: matchIndex,
      hasImplicitLabel: false,
      _labelFrame: matchedLabelFrame,
    });

    if (name === "label" && !isSelfClosing) {
      labelStack.push({
        contentStart: matchIndex + match[0].length,
        attrs,
        forId: attrs.for?.trim() || null,
        claimedControl: false,
        hasAccessibleText: false,
      });
    }
  }

  for (const tag of tags) {
    if (tag._labelFrame?.hasAccessibleText) {
      tag.hasImplicitLabel = true;
    }
    delete tag._labelFrame;
  }

  return tags;
}

/**
 * @param {string} content
 * @returns {Array<{ css: string; offset: number }>}
 */
function extractInlineStyleBlocks(content) {
  /** @type {Array<{ css: string; offset: number }>} */
  const blocks = [];
  for (const match of content.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/giu)) {
    blocks.push({ css: match[1], offset: match.index ?? 0 });
  }
  return blocks;
}

/**
 * Run static source, stylesheet, HTML accessibility, and compiled asset drift checks.
 *
 * @param {import("./config.js").NormalizedDesignCheckConfig} config
 * @returns {{
 *   ok: boolean;
 *   scannedFiles: number;
 *   findings: SourceAuditFinding[];
 *   appliedExceptions: AppliedException[];
 * }}
 */
export function runSourceAudit(config) {
  const pkgSpec = loadPackageSpec(config.packageRoot);
  /** @type {SourceAuditFinding[]} */
  const findings = [];
  /** @type {AppliedException[]} */
  const appliedExceptions = [];

  /**
   * @param {string} relPath
   * @param {SourceAuditFinding} finding
   */
  function recordFinding(relPath, finding) {
    const normalized = relPath.replaceAll("\\", "/");
    const matched = config.sourceAudit.exceptions.find(
      (ex) => ex.rule === finding.rule && matchesGlob(normalized, ex.pathGlob),
    );
    if (matched) {
      appliedExceptions.push({
        rule: finding.rule,
        file: normalized,
        reason: matched.reason,
        owner: matched.owner,
      });
      return;
    }
    findings.push({ ...finding, file: normalized });
  }

  /** @type {Map<string, { root: string; allowRootRelative: boolean; isBundledOutput: boolean }>} */
  const scanRootMap = new Map();
  for (const r of config.sourceAudit.roots) {
    const abs = resolve(r);
    if (!scanRootMap.has(abs)) {
      scanRootMap.set(abs, {
        root: abs,
        allowRootRelative: config.sourceAudit.allowRootRelative,
        isBundledOutput: false,
      });
    }
  }
  for (const target of config.targets) {
    const abs = resolve(target.rootDir);
    const targetIsBundled = target.kind === "react" || target.kind === "vite";
    const existing = scanRootMap.get(abs);
    if (existing) {
      existing.allowRootRelative = existing.allowRootRelative || target.allowRootRelative;
      existing.isBundledOutput = existing.isBundledOutput || targetIsBundled;
    } else {
      scanRootMap.set(abs, {
        root: abs,
        allowRootRelative: target.allowRootRelative,
        isBundledOutput: targetIsBundled,
      });
    }
  }
  const scanRoots = [...scanRootMap.values()];

  let scannedFiles = 0;

  for (const { root, allowRootRelative, isBundledOutput } of scanRoots) {
    if (!existsSync(root) || !statSync(root).isDirectory()) {
      const relRoot = relative(config.packageRoot, root) || root;
      recordFinding(relRoot, {
        rule: "missing-audit-root",
        severity: "error",
        message: `Configured audit root directory does not exist: ${root}`,
      });
      continue;
    }
    const excludedChildRoots = new Set(
      scanRoots
        .map((other) => other.root)
        .filter((otherRoot) => otherRoot !== root && otherRoot.startsWith(`${root}${sep}`)),
    );
    const files = walkFiles(root, "", excludedChildRoots);
    let hasBundledUnbounded = false;
    let hasUnboundedLicense = false;
    let hasNoticeMd = false;

    for (const rel of files) {
      const fullPath = join(root, rel);
      const ext = extname(rel).toLowerCase();
      const base = basename(rel);
      const vendored = isInsideVendoredDir(rel, config.sourceAudit.allowedVendoredDirs);
      scannedFiles += 1;

      if (base === "Unbounded.woff2" || (ext === ".woff2" && base.toLowerCase().includes("unbounded"))) {
        hasBundledUnbounded = true;
        const fontBytes = readFileSync(fullPath);
        if (fontBytes.subarray(0, 4).toString("ascii") !== "wOF2") {
          recordFinding(rel, {
            rule: "broken-local-asset",
            severity: "error",
            message: `Corrupt WOFF2 font file (missing wOF2 magic header): ${rel}`,
          });
        }
      }
      if (base.includes("Unbounded-LICENSE") && ext === ".txt") {
        hasUnboundedLicense = true;
      }
      if (base.includes("NOTICE") && ext === ".md") {
        hasNoticeMd = true;
      }

      // 1. Duplicate font or brand artwork check outside allowed vendored package directories (source/static roots only).
      if (!vendored && !isBundledOutput && ASSET_EXTS.has(ext)) {
        const data = readFileSync(fullPath);
        const hash = createHash("sha256").update(data).digest("hex");
        const canonicalByHash = pkgSpec.assetHashToPath.get(hash);
        if (canonicalByHash) {
          recordFinding(rel, {
            rule: "duplicate-font-or-logo",
            severity: "error",
            message: `Duplicate package brand asset detected (${rel} matches ${canonicalByHash} by SHA-256). Consume from @xenonbrowser/design instead.`,
          });
        } else if (pkgSpec.assetNames.has(base)) {
          recordFinding(rel, {
            rule: "duplicate-font-or-logo",
            severity: "error",
            message: `Duplicate package font/logo filename "${base}" outside vendored @xenonbrowser/design directory.`,
          });
        }
      }

      if (!CODE_EXTS.has(ext)) {
        continue;
      }

      const content = readFileSync(fullPath, "utf8");

      // 2. CSS checks (standalone .css files and inline <style> blocks).
      const cssSegments = STYLE_EXTS.has(ext)
        ? [{ css: content, offset: 0 }]
        : MARKUP_EXTS.has(ext)
          ? extractInlineStyleBlocks(content)
          : [];

      for (const seg of cssSegments) {
        const stripped = stripCssComments(seg.css);

        // Remote URLs in CSS (@import or url(...)).
        for (const m of stripped.matchAll(REMOTE_URL_REGEX)) {
          recordFinding(rel, {
            rule: "remote-runtime-load",
            severity: "error",
            line: lineNumberAt(content, seg.offset + (m.index ?? 0)),
            message: `Unexpected remote URL in CSS: ${m[0]}`,
            snippet: m[0],
          });
        }

        // Local @import and url(...) resolution.
        for (const imp of stripped.matchAll(/@import\s+(?:url\()?["']([^"']+)["']\)?/gu)) {
          const ref = imp[1].trim();
          if (ref.startsWith("data:") || REMOTE_URL_REGEX.test(ref)) {
            REMOTE_URL_REGEX.lastIndex = 0;
            continue;
          }
          REMOTE_URL_REGEX.lastIndex = 0;
          if (ref.startsWith("/") && !allowRootRelative) {
            recordFinding(rel, {
              rule: "broken-local-asset",
              severity: "error",
              line: lineNumberAt(content, seg.offset + (imp.index ?? 0)),
              message: `Root-relative CSS @import "${ref}" breaks nested/offline builds`,
            });
            continue;
          }
          const target = ref.startsWith("/") ? join(root, ref.slice(1)) : resolve(dirname(fullPath), ref);
          if (!existsSync(target)) {
            recordFinding(rel, {
              rule: "broken-local-asset",
              severity: "error",
              line: lineNumberAt(content, seg.offset + (imp.index ?? 0)),
              message: `Broken local CSS @import "${ref}"`,
            });
          }
        }

        for (const urlMatch of stripped.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gu)) {
          const ref = urlMatch[1].trim();
          if (ref.startsWith("data:") || ref.startsWith("#")) continue;
          if (REMOTE_URL_REGEX.test(ref)) {
            REMOTE_URL_REGEX.lastIndex = 0;
            continue;
          }
          REMOTE_URL_REGEX.lastIndex = 0;
          const cleanRef = ref.split(/[?#]/u)[0];
          if (cleanRef.startsWith("/") && !allowRootRelative) {
            recordFinding(rel, {
              rule: "broken-local-asset",
              severity: "error",
              line: lineNumberAt(content, seg.offset + (urlMatch.index ?? 0)),
              message: `Root-relative CSS url("${ref}") breaks nested/offline builds`,
            });
            continue;
          }
          const target = cleanRef.startsWith("/")
            ? join(root, cleanRef.slice(1))
            : resolve(dirname(fullPath), cleanRef);
          if (!existsSync(target)) {
            recordFinding(rel, {
              rule: "broken-local-asset",
              severity: "error",
              line: lineNumberAt(content, seg.offset + (urlMatch.index ?? 0)),
              message: `Broken local CSS asset url("${ref}")`,
            });
          }
        }

        if (vendored) {
          // Verify vendored tokens.css / themes.css have not drifted from authoritative package tokens:
          // check every required theme block AND every shared/non-theme scope independently.
          if (base === "tokens.css" || base === "themes.css") {
            const canonicalFile = pkgSpec.tokens.files[base];
            for (const [marker, expected] of Object.entries(canonicalFile.markers)) {
              const blockCss = extractMarkedBlock(seg.css, marker);
              if (blockCss === null) {
                recordFinding(rel, {
                  rule: "token-drift",
                  severity: "error",
                  message: `Missing required theme block "${marker}" in vendored ${base}`,
                });
                continue;
              }
              const blockProps = extractCustomProperties(blockCss);
              for (const [tok, expVal] of Object.entries(expected)) {
                if (blockProps[tok] !== expVal) {
                  recordFinding(rel, {
                    rule: "token-drift",
                    severity: "error",
                    message: `Token drift in ${marker}: ${tok} expected "${expVal}", got "${String(blockProps[tok])}"`,
                  });
                }
              }
            }

            const actualScoped = extractScopedCustomProperties(seg.css);
            /** @type {Set<string>} */
            const canonicalTokenNames = new Set();
            for (const props of Object.values(canonicalFile.markers)) {
              for (const tok of Object.keys(props)) canonicalTokenNames.add(tok);
            }
            for (const props of Object.values(canonicalFile.scoped)) {
              for (const tok of Object.keys(props)) canonicalTokenNames.add(tok);
            }
            for (const [scopeKey, expectedProps] of Object.entries(canonicalFile.scoped)) {
              const actualProps = actualScoped[scopeKey];
              if (!actualProps) {
                recordFinding(rel, {
                  rule: "token-drift",
                  severity: "error",
                  message: `Missing required token scope "${scopeKey}" in vendored ${base}`,
                });
                continue;
              }
              for (const [tok, expVal] of Object.entries(expectedProps)) {
                if (actualProps[tok] !== expVal) {
                  recordFinding(rel, {
                    rule: "token-drift",
                    severity: "error",
                    message: `Token drift in ${scopeKey}: ${tok} expected "${expVal}", got "${String(actualProps[tok])}"`,
                  });
                }
              }
            }
            for (const [scopeKey, extraProps] of Object.entries(actualScoped)) {
              if (Object.hasOwn(canonicalFile.scoped, scopeKey)) continue;
              for (const tok of Object.keys(extraProps)) {
                if (canonicalTokenNames.has(tok)) {
                  recordFinding(rel, {
                    rule: "token-drift",
                    severity: "error",
                    message: `Unexpected canonical token override in added scope "${scopeKey}" of vendored ${base}: ${tok}`,
                  });
                }
              }
            }
          }
          continue;
        }

        if (isBundledOutput) {
          continue;
        }

        // Non-vendored consumer CSS drift checks:
        // a) Hardcoded brand hex colors outside @xenonbrowser/design.
        for (const hexMatch of stripped.matchAll(/#[0-9a-f]{6}\b/giu)) {
          const hex = hexMatch[0].toLowerCase();
          if (pkgSpec.brandHexColors.has(hex)) {
            recordFinding(rel, {
              rule: "hardcoded-brand-value",
              severity: "error",
              line: lineNumberAt(content, seg.offset + (hexMatch.index ?? 0)),
              message: `Hardcoded Xenon brand color ${hex} outside @xenonbrowser/design; use a semantic --xn-* token instead.`,
              snippet: hex,
            });
          }
        }

        // b) Duplicate @font-face for Unbounded outside the package.
        if (/@font-face\s*\{[^}]*font-family\s*:\s*["']?Unbounded["']?/iu.test(stripped)) {
          recordFinding(rel, {
            rule: "duplicate-font-or-logo",
            severity: "error",
            message: 'Duplicate @font-face declaration for "Unbounded" outside @xenonbrowser/design.',
          });
        }

        // c) Divergent control overrides: redeclaring @layer xenon.controls, !important on [data-xn-*], or outline: none.
        if (/@layer\s+xenon\.controls\s*\{/u.test(stripped)) {
          recordFinding(rel, {
            rule: "divergent-control",
            severity: "error",
            message:
              "Consumer stylesheet redefines @layer xenon.controls; extend via tokens or consumer layer instead.",
          });
        }
        const importantXnMatch = stripped.match(/\[data-xn-[a-z0-9-]+[^\]]*\][^{]*\{[^}]*!important/iu);
        if (importantXnMatch) {
          recordFinding(rel, {
            rule: "divergent-control",
            severity: "error",
            line: lineNumberAt(content, seg.offset + (importantXnMatch.index ?? 0)),
            message: "Divergent control override uses !important on a [data-xn-*] selector.",
          });
        }
        const outlineNoneMatch = stripped.match(/\[data-xn-[^{]*\{[^}]*outline\s*:\s*(?:none|0)\b/iu);
        if (outlineNoneMatch) {
          recordFinding(rel, {
            rule: "divergent-control",
            severity: "error",
            line: lineNumberAt(content, seg.offset + (outlineNoneMatch.index ?? 0)),
            message: "Divergent control rule removes focus outline (outline: none) on [data-xn-*].",
          });
        }
      }

      // 3. HTML checks: runtime remote loads, broken local references, and static accessibility markup.
      if (MARKUP_EXTS.has(ext)) {
        const tags = parseStartTags(content);
        const ids = new Set(tags.map((t) => t.attrs.id).filter(Boolean));
        const labelForIds = new Set(tags.filter((t) => t.name === "label" && t.attrs.for).map((t) => t.attrs.for));

        for (const tag of tags) {
          // Runtime resource attributes (fetching <link>, <script>, <img>, <source>, <iframe src>).
          const linkRels = tag.name === "link" ? (tag.attrs.rel ?? "").toLowerCase().split(/\s+/u).filter(Boolean) : [];
          const isFetchingLink = tag.name === "link" && linkRels.some((relToken) => FETCHING_LINK_RELS.has(relToken));
          const isRuntimeTag =
            isFetchingLink ||
            tag.name === "script" ||
            tag.name === "img" ||
            tag.name === "source" ||
            tag.name === "iframe";

          for (const attr of ["href", "src"]) {
            const ref = tag.attrs[attr];
            if (!ref || ref.startsWith("#") || ref.startsWith("data:") || ref.startsWith("mailto:")) continue;

            if (REMOTE_URL_REGEX.test(ref)) {
              REMOTE_URL_REGEX.lastIndex = 0;
              if (isRuntimeTag) {
                recordFinding(rel, {
                  rule: "remote-runtime-load",
                  severity: "error",
                  line: lineNumberAt(content, tag.index),
                  message: `Unexpected third-party runtime load <${tag.name} ${attr}="${ref}">`,
                  snippet: tag.raw,
                });
              }
              continue;
            }
            REMOTE_URL_REGEX.lastIndex = 0;

            const cleanRef = ref.split(/[?#]/u)[0];
            if (!cleanRef) continue;
            if (cleanRef.startsWith("/") && !allowRootRelative) {
              recordFinding(rel, {
                rule: "broken-local-asset",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `Root-relative URL "${ref}" in <${tag.name}> breaks nested/offline builds`,
              });
              continue;
            }
            const resolvedTarget = cleanRef.startsWith("/")
              ? join(root, cleanRef.slice(1))
              : resolve(dirname(fullPath), cleanRef);
            if (!existsSync(resolvedTarget)) {
              recordFinding(rel, {
                rule: "broken-local-asset",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `Broken local asset reference "${ref}" in <${tag.name}>`,
              });
            }
          }

          // Fragment links must resolve to an existing id.
          if (tag.name === "a" && tag.attrs.href?.startsWith("#")) {
            const targetId = tag.attrs.href.slice(1);
            if (targetId && !ids.has(targetId)) {
              recordFinding(rel, {
                rule: "inaccessible-control",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `In-page anchor href="#${targetId}" references missing id`,
              });
            }
          }

          // Native button contract and accessible icon buttons.
          if ("data-xn-button" in tag.attrs) {
            const isNative = tag.name === "button" || (tag.name === "a" && Boolean(tag.attrs.href));
            if (!isNative) {
              recordFinding(rel, {
                rule: "divergent-control",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `Non-native <${tag.name} data-xn-button> used instead of <button> or <a href>`,
                snippet: tag.raw,
              });
            }
            if (tag.attrs["data-xn-button"] === "icon") {
              const hasName =
                Boolean(tag.attrs["aria-label"]?.trim()) || hasValidIdRefs(tag.attrs["aria-labelledby"], ids);
              if (!hasName) {
                recordFinding(rel, {
                  rule: "inaccessible-control",
                  severity: "error",
                  line: lineNumberAt(content, tag.index),
                  message: `Icon button missing accessible name (aria-label/aria-labelledby): ${tag.raw}`,
                });
              }
              if (!tag.attrs["data-xn-tooltip"]?.trim()) {
                recordFinding(rel, {
                  rule: "inaccessible-control",
                  severity: "error",
                  line: lineNumberAt(content, tag.index),
                  message: `Icon button missing data-xn-tooltip: ${tag.raw}`,
                });
              }
            }
          }

          // Form control programmatic label & aria-invalid error association.
          if (
            (tag.name === "input" || tag.name === "select" || tag.name === "textarea") &&
            tag.attrs.type !== "hidden" &&
            tag.attrs.tabindex !== "-1"
          ) {
            const hasLabel =
              tag.hasImplicitLabel ||
              Boolean(tag.attrs.id && labelForIds.has(tag.attrs.id)) ||
              Boolean(tag.attrs["aria-label"]?.trim()) ||
              hasValidIdRefs(tag.attrs["aria-labelledby"], ids);
            if (!hasLabel) {
              recordFinding(rel, {
                rule: "inaccessible-control",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `Form control <${tag.name}> missing associated label: ${tag.raw}`,
              });
            }
            if (tag.attrs["aria-invalid"] === "true") {
              if (!hasValidIdRefs(tag.attrs["aria-describedby"], ids)) {
                recordFinding(rel, {
                  rule: "inaccessible-control",
                  severity: "error",
                  line: lineNumberAt(content, tag.index),
                  message: `Invalid form control missing valid aria-describedby reference: ${tag.raw}`,
                });
              }
            }
          }

          // Native dialog aria-labelledby.
          if (tag.name === "dialog" && "data-xn-dialog" in tag.attrs) {
            if (!hasValidIdRefs(tag.attrs["aria-labelledby"], ids)) {
              recordFinding(rel, {
                rule: "inaccessible-control",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `Dialog missing valid aria-labelledby target: ${tag.raw}`,
              });
            }
          }

          // Named <nav> landmark.
          if (tag.name === "nav") {
            const hasName =
              Boolean(tag.attrs["aria-label"]?.trim()) || hasValidIdRefs(tag.attrs["aria-labelledby"], ids);
            if (!hasName) {
              recordFinding(rel, {
                rule: "inaccessible-control",
                severity: "error",
                line: lineNumberAt(content, tag.index),
                message: `<nav> landmark missing accessible name (aria-label/aria-labelledby)`,
              });
            }
          }
        }
      }
    }

    if (hasBundledUnbounded && (!hasUnboundedLicense || !hasNoticeMd)) {
      const relRoot = relative(config.packageRoot, root) || basename(root);
      recordFinding(relRoot, {
        rule: "broken-local-asset",
        severity: "error",
        message: "Bundled Unbounded.woff2 must be accompanied by both Unbounded-LICENSE.txt and NOTICE.md",
      });
    }
  }

  return {
    ok: findings.filter((f) => f.severity === "error").length === 0,
    scannedFiles,
    findings,
    appliedExceptions,
  };
}
