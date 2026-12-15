import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build as viteBuild, type Plugin } from "vite";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = join(REPO_ROOT, "src");
const STYLES_DIR = join(SRC_DIR, "styles");
const FIXTURES_DIR = join(REPO_ROOT, "tests/fixtures");

const REQUIRED_CONTROL_SELECTORS = [
  "[data-xn-link]",
  "[data-xn-button]",
  '[data-xn-button="icon"]',
  '[data-xn-button="primary"]',
  '[data-xn-button="secondary"]',
  '[data-xn-button="ghost"]',
  '[data-xn-button="danger"]',
  "[data-xn-tooltip]",
  "[data-xn-field]",
  "[data-xn-field-row]",
  "[data-xn-label]",
  "[data-xn-hint]",
  "[data-xn-field-error]",
  "[data-xn-input]",
  "[data-xn-select]",
  "[data-xn-textarea]",
  "[data-xn-code-block]",
  "[data-xn-code-input]",
  "[data-xn-code-group]",
  "[data-xn-code-slot]",
  "[data-xn-check]",
  "[data-xn-switch]",
  "[data-xn-skip-link]",
  "[data-xn-header]",
  "[data-xn-brand]",
  "[data-xn-shell]",
  "[data-xn-sidebar]",
  "[data-xn-main]",
  "[data-xn-nav]",
  "[data-xn-tabs]",
  "[data-xn-tab]",
  "[data-xn-tabpanel]",
  "[data-xn-footer]",
  "[data-xn-section]",
  "[data-xn-list]",
  "[data-xn-row]",
  "[data-xn-table-wrap]",
  "[data-xn-table]",
  "[data-xn-filter-bar]",
  "[data-xn-filter-panel]",
  "[data-xn-chip]",
  "[data-xn-dialog]",
  "[data-xn-status]",
  '[data-xn-tone="success"]',
  '[data-xn-tone="warning"]',
  '[data-xn-tone="error"]',
  '[data-xn-tone="info"]',
  "[data-xn-loading]",
  "[data-xn-spinner]",
  "[data-xn-empty]",
  "[data-xn-sr-only]",
  '[data-xn-density="compact"]',
] as const;

const REQUIRED_CONTRACT_ATTRS = [
  "data-xn-surface",
  "data-xn-theme",
  "data-xn-density",
  "data-xn-skip-link",
  "data-xn-header",
  "data-xn-brand",
  "data-xn-nav",
  "data-xn-shell",
  "data-xn-sidebar",
  "data-xn-main",
  "data-xn-tabs",
  "data-xn-tab",
  "data-xn-tabpanel",
  "data-xn-link",
  "data-xn-button",
  "data-xn-tooltip",
  "data-xn-field",
  "data-xn-label",
  "data-xn-input",
  "data-xn-select",
  "data-xn-textarea",
  "data-xn-field-error",
  "data-xn-code-block",
  "data-xn-code-input",
  "data-xn-code-group",
  "data-xn-code-slot",
  "data-xn-check",
  "data-xn-switch",
  "data-xn-section",
  "data-xn-list",
  "data-xn-row",
  "data-xn-table-wrap",
  "data-xn-filter-bar",
  "data-xn-filter-panel",
  "data-xn-chip",
  "data-xn-dialog",
  "data-xn-status",
  "data-xn-tone",
  "data-xn-loading",
  "data-xn-spinner",
  "data-xn-empty",
  "data-xn-sr-only",
] as const;

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//gu, "");
}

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

interface HtmlTag {
  name: string;
  attrs: Record<string, string>;
  raw: string;
}

function parseStartTags(html: string): HtmlTag[] {
  const tags: HtmlTag[] = [];
  const tagPattern = /<([a-z][a-z0-9-]*)(\s[^<>]*)?\/?>/giu;
  for (const match of html.matchAll(tagPattern)) {
    const name = match[1].toLowerCase();
    const attrText = match[2] ?? "";
    const attrs: Record<string, string> = {};
    for (const attrMatch of attrText.matchAll(
      /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu,
    )) {
      const attrName = attrMatch[1].toLowerCase();
      attrs[attrName] = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
    }
    tags.push({ name, attrs, raw: match[0] });
  }
  return tags;
}

function assertAccessibleControlsHtml(html: string, label: string): void {
  const tags = parseStartTags(html);
  const ids = new Set(tags.map((tag) => tag.attrs.id).filter((id): id is string => Boolean(id)));
  const labelForIds = new Set(
    tags
      .filter((tag) => tag.name === "label" && tag.attrs.for)
      .map((tag) => tag.attrs.for)
      .filter((id): id is string => Boolean(id)),
  );

  // Every required contract attribute must be exercised.
  for (const attr of REQUIRED_CONTRACT_ATTRS) {
    expect(
      tags.some((tag) => attr in tag.attrs),
      `${label}: missing attribute ${attr}`,
    ).toBe(true);
  }

  // Exercise light, dark, marketing, app, and RTL contexts.
  expect(
    tags.some((tag) => tag.attrs["data-xn-theme"] === "light"),
    `${label}: missing light theme`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs["data-xn-theme"] === "dark"),
    `${label}: missing dark theme`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs["data-xn-surface"] === "marketing"),
    `${label}: missing marketing surface`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs["data-xn-surface"] === "app"),
    `${label}: missing app surface`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs.dir === "rtl"),
    `${label}: missing RTL section`,
  ).toBe(true);

  // Zero inaccessible icon-only actions: every [data-xn-button="icon"] must have an accessible name and tooltip.
  const allButtons = tags.filter((tag) => "data-xn-button" in tag.attrs);
  for (const btn of allButtons) {
    expect(
      btn.name === "button" || (btn.name === "a" && Boolean(btn.attrs.href)),
      `${label}: [data-xn-button] must use native <button> or <a href>: ${btn.raw}`,
    ).toBe(true);
  }
  const iconButtons = tags.filter((tag) => tag.attrs["data-xn-button"] === "icon");
  expect(iconButtons.length, `${label}: expected icon buttons`).toBeGreaterThanOrEqual(4);
  for (const btn of iconButtons) {
    const hasAccessibleName =
      Boolean(btn.attrs["aria-label"]?.trim()) ||
      Boolean(btn.attrs["aria-labelledby"]?.trim() && ids.has(btn.attrs["aria-labelledby"]));
    expect(hasAccessibleName, `${label}: icon button missing accessible name: ${btn.raw}`).toBe(true);
    expect(Boolean(btn.attrs["data-xn-tooltip"]?.trim()), `${label}: icon button missing tooltip: ${btn.raw}`).toBe(
      true,
    );
  }

  // Radio and checkbox toggles must both be exercised with native inputs.
  expect(
    tags.some((tag) => tag.name === "input" && tag.attrs.type === "checkbox"),
    `${label}: missing checkbox`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.name === "input" && tag.attrs.type === "radio"),
    `${label}: missing radio`,
  ).toBe(true);

  // Every interactive form field must have a programmatic label.
  const formControls = tags.filter(
    (tag) =>
      (tag.name === "input" || tag.name === "select" || tag.name === "textarea") &&
      tag.attrs.type !== "hidden" &&
      tag.attrs.tabindex !== "-1",
  );
  expect(formControls.length, `${label}: expected form controls`).toBeGreaterThanOrEqual(6);
  for (const control of formControls) {
    const hasLabel =
      Boolean(control.attrs.id && labelForIds.has(control.attrs.id)) ||
      Boolean(control.attrs["aria-label"]?.trim()) ||
      Boolean(control.attrs["aria-labelledby"]?.trim() && ids.has(control.attrs["aria-labelledby"]));
    expect(hasLabel, `${label}: form control missing associated label: ${control.raw}`).toBe(true);
  }

  // Invalid fields must associate an error element via aria-describedby.
  const invalidControls = formControls.filter((tag) => tag.attrs["aria-invalid"] === "true");
  expect(invalidControls.length, `${label}: expected at least one aria-invalid="true" control`).toBeGreaterThanOrEqual(
    1,
  );
  for (const invalid of invalidControls) {
    const describedBy = (invalid.attrs["aria-describedby"] ?? "").split(/\s+/u).filter(Boolean);
    expect(describedBy.length, `${label}: invalid control missing aria-describedby: ${invalid.raw}`).toBeGreaterThan(0);
    for (const refId of describedBy) {
      expect(ids.has(refId), `${label}: aria-describedby references missing id "${refId}"`).toBe(true);
    }
  }

  // Dialogs must use native <dialog> with aria-labelledby pointing to a heading id.
  const dialogs = tags.filter((tag) => tag.name === "dialog" && "data-xn-dialog" in tag.attrs);
  expect(dialogs.length, `${label}: expected native <dialog data-xn-dialog>`).toBeGreaterThanOrEqual(1);
  for (const dialog of dialogs) {
    const labelledBy = dialog.attrs["aria-labelledby"];
    expect(Boolean(labelledBy && ids.has(labelledBy)), `${label}: dialog missing valid aria-labelledby`).toBe(true);
  }

  // Navigation landmarks, current page, tabs, switch, busy, and live status regions.
  const navs = tags.filter((tag) => tag.name === "nav");
  expect(navs.length, `${label}: expected <nav> landmarks`).toBeGreaterThanOrEqual(2);
  for (const nav of navs) {
    const hasName = Boolean(nav.attrs["aria-label"]?.trim()) || Boolean(nav.attrs["aria-labelledby"]?.trim());
    expect(hasName, `${label}: <nav> missing accessible name: ${nav.raw}`).toBe(true);
  }
  expect(
    tags.some((tag) => tag.attrs["aria-current"] === "page"),
    `${label}: missing aria-current="page"`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs.role === "switch"),
    `${label}: missing role="switch" toggle`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs.role === "tablist"),
    `${label}: missing role="tablist"`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs.role === "tab" && tag.attrs["aria-selected"] === "true"),
    `${label}: missing active tab`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs["aria-busy"] === "true"),
    `${label}: missing aria-busy="true" state`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs.role === "status" || tag.name === "output"),
    `${label}: missing status live region`,
  ).toBe(true);
  expect(
    tags.some((tag) => tag.attrs.role === "alert"),
    `${label}: missing alert live region`,
  ).toBe(true);

  // Every in-page fragment anchor (including skip-links) must resolve to an existing id.
  for (const tag of tags) {
    if (tag.name === "a" && tag.attrs.href?.startsWith("#")) {
      const targetId = tag.attrs.href.slice(1);
      expect(ids.has(targetId), `${label}: anchor href="#${targetId}" references missing id`).toBe(true);
    }
  }

  // All 4 status tones must be exercised.
  for (const tone of ["success", "warning", "error", "info"] as const) {
    expect(
      tags.some((tag) => tag.attrs["data-xn-tone"] === tone),
      `${label}: missing inline status tone "${tone}"`,
    ).toBe(true);
  }
}

function copyPackageToDir(destDir: string): string {
  mkdirSync(destDir, { recursive: true });
  for (const rel of ["package.json", "README.md", "NOTICE.md"]) {
    cpSync(join(REPO_ROOT, rel), join(destDir, rel));
  }
  cpSync(SRC_DIR, join(destDir, "src"), { recursive: true });
  return destDir;
}

async function buildViteControlsConsumer(packageRoot: string): Promise<{
  cssContent: string;
  jsContent: string;
}> {
  using tempRun = mkdtempDisposableSync(join(tmpdir(), "xenon-design-controls-vite-"));
  const tempRoot = realpathSync(tempRun.path);
  const repoReal = realpathSync(REPO_ROOT);

  cpSync(join(FIXTURES_DIR, "vite-consumer"), tempRoot, { recursive: true });
  const installedPkgDir = join(tempRoot, "node_modules/@xenonbrowser/design");
  mkdirSync(dirname(installedPkgDir), { recursive: true });
  cpSync(packageRoot, installedPkgDir, { recursive: true });

  const isolationGuard: Plugin = {
    name: "xenon-controls-isolation-guard",
    enforce: "pre",
    buildEnd() {
      for (const rawId of this.getModuleIds()) {
        if (!rawId || rawId.startsWith("\0")) continue;
        const cleanId = rawId.split("?")[0];
        if (!existsSync(cleanId)) continue;
        const realId = realpathSync(cleanId);
        if (realId.startsWith(`${repoReal}${sep}`) || realId === repoReal) {
          throw new Error(`Vite loaded module from parent checkout (${realId}) instead of ${tempRoot}`);
        }
      }
    },
  };

  await viteBuild({
    root: tempRoot,
    mode: "production",
    oxc: { jsx: { development: false } },
    base: "./",
    configFile: false,
    logLevel: "silent",
    plugins: [isolationGuard],
    build: {
      outDir: "dist",
      emptyOutDir: true,
      assetsInlineLimit: 0,
    },
  });

  const distDir = join(tempRoot, "dist");
  const distFiles = listFilesRecursive(distDir);
  const cssContent = distFiles
    .filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(join(distDir, file), "utf8"))
    .join("\n");
  const jsContent = distFiles
    .filter((file) => file.endsWith(".js"))
    .map((file) => readFileSync(join(distDir, file), "utf8"))
    .join("\n");

  return { cssContent, jsContent };
}

describe("@xenonbrowser/design shared accessible controls and navigation", () => {
  it("ships scoped @layer xenon.controls CSS using semantic tokens, logical properties, focus, motion, RTL, and print safety", () => {
    const controlsPath = join(STYLES_DIR, "controls.css");
    expect(existsSync(controlsPath), "Missing stylesheet src/styles/controls.css").toBe(true);

    const rawControlsCss = readFileSync(controlsPath, "utf8");
    const controlsCss = stripCssComments(rawControlsCss);
    const indexCss = readFileSync(join(STYLES_DIR, "index.css"), "utf8");
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      exports?: Record<string, unknown>;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };

    expect(indexCss).toContain('@import "./controls.css";');
    expect(pkg.exports?.["./styles/controls.css"]).toBe("./src/styles/controls.css");
    expect(controlsCss).toContain("@layer xenon.controls");

    // Must never leak global resets or !important into consumer stylesheets.
    expect(controlsCss).not.toMatch(/(?:^|\n)[ \t]*(?:html|body|\*)[ \t]*\{/u);
    expect(controlsCss).not.toContain("!important");

    // Must never hardcode raw hex or rgb() palette colors — semantic tokens only (no second style table).
    expect(controlsCss).not.toMatch(/#[0-9a-f]{3,8}\b/iu);
    expect(controlsCss).not.toMatch(/\brgba?\(/iu);

    // Must never remove focus outlines.
    expect(controlsCss).not.toMatch(/outline:\s*none/u);

    // Must use CSS logical properties exclusively for horizontal directionality (RTL support).
    expect(controlsCss).not.toMatch(
      /\b(?:margin-left|margin-right|padding-left|padding-right|border-left|border-right)\s*:/u,
    );
    expect(controlsCss).not.toMatch(/\btext-align\s*:\s*(?:left|right)\b/u);
    expect(controlsCss).toContain(":dir(rtl)");
    expect(controlsCss).toContain("direction: ltr");
    expect(controlsCss).toContain("unicode-bidi: isolate");

    // Required control families and states.
    for (const selector of REQUIRED_CONTROL_SELECTORS) {
      expect(controlsCss, `controls.css missing selector ${selector}`).toContain(selector);
    }

    // Accessibility, reduced motion, coarse pointer touch targets, forced colors, and print safety.
    expect(controlsCss).toContain(":focus-visible");
    expect(controlsCss).toContain('[aria-invalid="true"]');
    expect(controlsCss).toContain('[aria-busy="true"]');
    expect(controlsCss).toContain('[aria-disabled="true"]');
    expect(controlsCss).toContain('[aria-current="page"]');
    expect(controlsCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(controlsCss).toContain("@media (forced-colors: active)");
    expect(controlsCss).toContain("@media (pointer: coarse)");
    expect(controlsCss).toContain("@media print");

    // Primary button hover must not erase the keyboard focus ring when both hovered and focused.
    expect(controlsCss).toContain(
      '[data-xn-button="primary"]:hover:not(:disabled, [aria-disabled="true"], [aria-busy="true"], :focus-visible)',
    );
    // Coarse-pointer minimum must cover comfortable density and appear after base [data-xn-select="compact"].
    expect(controlsCss).toMatch(
      /@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\[data-xn-density="comfortable"\][\s\S]*--xn-control-height:\s*var\(--xn-control-min-target\)/u,
    );
    const compactSelectBaseIndex = controlsCss.indexOf('[data-xn-select="compact"] {\n    inline-size: auto;');
    const compactSelectCoarseIndex = controlsCss.indexOf(
      '@media (pointer: coarse) {\n    [data-xn-select="compact"] {\n      min-block-size: var(--xn-control-min-target);',
    );
    expect(compactSelectBaseIndex).toBeGreaterThan(-1);
    expect(compactSelectCoarseIndex).toBeGreaterThan(compactSelectBaseIndex);

    // Control tokens live in tokens.css and use rem sizing so large text scales without clipping.
    const tokensCss = stripCssComments(readFileSync(join(STYLES_DIR, "tokens.css"), "utf8"));
    for (const token of [
      "--xn-control-height",
      "--xn-control-min-target",
      "--xn-control-pad-inline",
      "--xn-control-pad-block",
      "--xn-control-radius",
    ]) {
      expect(tokensCss, `tokens.css missing control token ${token}`).toContain(token);
    }

    // NOTICE.md documents controls.css provenance.
    const notice = readFileSync(join(REPO_ROOT, "NOTICE.md"), "utf8");
    expect(notice).toContain("src/styles/controls.css");
  });

  it("exercises all control families with native semantics, labels, errors, RTL, and zero inaccessible icon-only actions in static HTML", () => {
    const controlsFixturePath = join(FIXTURES_DIR, "static-consumer/controls/index.html");
    expect(
      existsSync(controlsFixturePath),
      "Missing static controls fixture tests/fixtures/static-consumer/controls/index.html",
    ).toBe(true);

    const html = readFileSync(controlsFixturePath, "utf8");
    assertAccessibleControlsHtml(html, "static-consumer/controls/index.html");
    expect(html).toContain('href="../vendor/xenon-design/styles/index.css"');
  });

  it("proves the exact same state contract works in React-compatible TSX without bringing React into the package", async () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    for (const field of ["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"] as const) {
      const deps = pkg[field] ?? {};
      expect("react" in deps, `package.json ${field} must not depend on react`).toBe(false);
      expect("react-dom" in deps, `package.json ${field} must not depend on react-dom`).toBe(false);
    }

    // Copy fixture and package into an isolated temp directory outside the checkout before rendering.
    using isolatedPkg = mkdtempDisposableSync(join(tmpdir(), "xenon-design-controls-pkg-"));
    using isolatedRender = mkdtempDisposableSync(join(tmpdir(), "xenon-design-controls-render-"));
    const pkgCopy = copyPackageToDir(join(isolatedPkg.path, "pkg"));
    const renderRoot = realpathSync(isolatedRender.path);
    cpSync(join(FIXTURES_DIR, "vite-consumer"), renderRoot, { recursive: true });
    const installedRenderPkg = join(renderRoot, "node_modules/@xenonbrowser/design");
    mkdirSync(dirname(installedRenderPkg), { recursive: true });
    cpSync(pkgCopy, installedRenderPkg, { recursive: true });

    const reactFixturePath = join(renderRoot, "src/ControlsShowcase.tsx");
    expect(existsSync(reactFixturePath), "Missing React-compatible TSX fixture ControlsShowcase.tsx").toBe(true);

    const { renderControlsShowcase } = (await import(pathToFileURL(reactFixturePath).href)) as {
      renderControlsShowcase: () => string;
    };
    const renderedHtml = renderControlsShowcase();
    const hostHtml = readFileSync(join(renderRoot, "index.html"), "utf8");
    const composedHtml = hostHtml.replace(
      '<div data-xn-surface="app" data-xn-theme="light" id="app"></div>',
      `<div data-xn-surface="app" data-xn-theme="light" id="app">${renderedHtml}</div>`,
    );
    expect(composedHtml, "Vite fixture host #app must not wrap the showcase in a duplicate <main>").toContain(
      '<div data-xn-surface="app" data-xn-theme="light" id="app">',
    );
    expect(composedHtml.match(/<main\b/giu)?.length).toBe(1);
    assertAccessibleControlsHtml(composedHtml, "vite-consumer composed document");

    // Verify Vite bundles the TSX consumer + consumer reset + print rules cleanly against the isolated package.
    const built = await buildViteControlsConsumer(pkgCopy);
    expect(built.cssContent).toContain("[data-xn-button]");
    expect(built.cssContent).toContain("[data-xn-dialog]");
    expect(built.cssContent).toContain(".recovery-kit-print");
    expect(built.jsContent).toContain("data-xn-filter-bar");
  });

  it("propagates a single shared controls change to both static HTML and Vite/TSX environments without duplicating visual definitions", async () => {
    using pkgRunA = mkdtempDisposableSync(join(tmpdir(), "xenon-design-prop-a-"));
    using pkgRunB = mkdtempDisposableSync(join(tmpdir(), "xenon-design-prop-b-"));
    using staticOutA = mkdtempDisposableSync(join(tmpdir(), "xenon-design-prop-static-a-"));
    using staticOutB = mkdtempDisposableSync(join(tmpdir(), "xenon-design-prop-static-b-"));

    const pkgA = copyPackageToDir(join(pkgRunA.path, "pkg"));
    const pkgB = copyPackageToDir(join(pkgRunB.path, "pkg"));

    const controlsBPath = join(pkgB, "src/styles/controls.css");
    expect(existsSync(controlsBPath), "Missing src/styles/controls.css for propagation check").toBe(true);

    const sentinel = "--xn-propagation-check: 777px;";
    const originalControls = readFileSync(controlsBPath, "utf8");
    const mutatedControls = originalControls.replace("[data-xn-button] {", `[data-xn-button] {\n    ${sentinel}`);
    expect(mutatedControls, "Failed to inject propagation sentinel into [data-xn-button]").toContain(sentinel);
    writeFileSync(controlsBPath, mutatedControls, "utf8");

    // Static consumer copies packaged styles without duplicating control definitions.
    cpSync(join(FIXTURES_DIR, "static-consumer"), staticOutA.path, { recursive: true });
    cpSync(join(pkgA, "src/styles"), join(staticOutA.path, "vendor/xenon-design/styles"), { recursive: true });
    cpSync(join(FIXTURES_DIR, "static-consumer"), staticOutB.path, { recursive: true });
    cpSync(join(pkgB, "src/styles"), join(staticOutB.path, "vendor/xenon-design/styles"), { recursive: true });

    const staticCssA = readFileSync(join(staticOutA.path, "vendor/xenon-design/styles/controls.css"), "utf8");
    const staticCssB = readFileSync(join(staticOutB.path, "vendor/xenon-design/styles/controls.css"), "utf8");
    expect(staticCssA).not.toContain(sentinel);
    expect(staticCssB).toContain(sentinel);

    // Vite/TSX consumer compiles from the same mutated package and picks up the single change.
    const viteA = await buildViteControlsConsumer(pkgA);
    const viteB = await buildViteControlsConsumer(pkgB);
    expect(viteA.cssContent).not.toContain("--xn-propagation-check");
    expect(viteB.cssContent).toContain("--xn-propagation-check");

    // Consumer fixtures must not duplicate package control visual definitions.
    const staticHtml = readFileSync(join(FIXTURES_DIR, "static-consumer/controls/index.html"), "utf8");
    expect(staticHtml).not.toContain("@layer xenon.controls");
    expect(staticHtml).not.toContain("[data-xn-button]");
  });

  it("documents controls, state contracts, permitted variation, compatibility, and extension points", () => {
    const controlsDocPath = join(REPO_ROOT, "docs/controls.md");
    expect(existsSync(controlsDocPath), "Missing docs/controls.md").toBe(true);

    const doc = readFileSync(controlsDocPath, "utf8");
    for (const topic of [
      "data-xn-button",
      "data-xn-tooltip",
      "data-xn-field",
      "data-xn-code-block",
      "data-xn-switch",
      "data-xn-nav",
      "data-xn-row",
      "data-xn-filter-bar",
      "data-xn-dialog",
      "data-xn-status",
      "data-xn-density",
      "RTL",
      "prefers-reduced-motion",
      "print",
      "Tailwind",
      "React",
    ]) {
      expect(doc, `docs/controls.md missing required section/topic "${topic}"`).toContain(topic);
    }

    const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
    expect(readme).toContain("docs/controls.md");
    expect(readme).toContain("@xenonbrowser/design/styles/controls.css");
  });
});
