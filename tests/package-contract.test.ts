import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { build as viteBuild, type Plugin } from "vite";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACK_SCRIPT = join(REPO_ROOT, "scripts/pack-package.mjs");
const PUBLISH_SCRIPT = join(REPO_ROOT, "scripts/publish-npm.mjs");
const VERIFY_SCRIPT = join(REPO_ROOT, "scripts/verify-package-archive.mjs");
const FIXTURES_DIR = join(REPO_ROOT, "tests/fixtures");

const REQUIRED_STYLE_EXPORTS = [
  "./styles",
  "./styles/index.css",
  "./styles/fonts.css",
  "./styles/tokens.css",
  "./styles/themes.css",
  "./styles/base.css",
  "./styles/controls.css",
] as const;

const FORBIDDEN_LIFECYCLE_SCRIPTS = ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"] as const;

const REMOTE_URL_PATTERN = /(?:https?:)?\/\/[^\s"')>]+/giu;

interface PackageManifest {
  name: string;
  version?: string;
  type?: string;
  private?: boolean;
  publishConfig?: { access?: string };
  repository?: { type?: string; url?: string } | string;
  sideEffects?: string[] | boolean;
  files?: string[];
  exports?: Record<string, string | Record<string, string>>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

function readPackageJson(dir: string): PackageManifest {
  return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageManifest;
}

function sha256(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

const execFileAsync = promisify(execFile);

function runNodeScript(scriptPath: string, args: string[]): string {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      `Command failed (${result.status}): node ${relative(REPO_ROOT, scriptPath)} ${args.join(" ")}\n${result.stderr || result.stdout}`,
    );
  }
  return result.stdout.trim();
}

function listFilesRecursive(dir: string, prefix = ""): string[] {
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

function extractTarball(tarballPath: string, destinationDir: string): string {
  mkdirSync(destinationDir, { recursive: true });
  const result = spawnSync("tar", ["-xzf", tarballPath, "-C", destinationDir], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Failed to extract ${tarballPath}: ${result.stderr}`);
  }
  return join(destinationDir, "package");
}

function copySourceOnlyPackage(destinationDir: string): string {
  mkdirSync(destinationDir, { recursive: true });
  const manifest = readPackageJson(REPO_ROOT);
  for (const rel of ["package.json", "README.md", "NOTICE.md"]) {
    const src = join(REPO_ROOT, rel);
    if (existsSync(src)) {
      cpSync(src, join(destinationDir, rel));
    }
  }
  const srcDir = join(REPO_ROOT, "src");
  if (existsSync(srcDir)) {
    cpSync(srcDir, join(destinationDir, "src"), { recursive: true });
  }
  expect(manifest.name).toBe("@xenonbrowser/design");
  return destinationDir;
}

function resolveExportTarget(pkgDir: string, specifier: string): string {
  const manifest = readPackageJson(pkgDir);
  const exportsMap = manifest.exports ?? {};
  if (specifier === "@xenonbrowser/design") {
    const root = exportsMap["."];
    if (typeof root === "string") return join(pkgDir, root);
    if (root && typeof root === "object" && typeof root.import === "string") {
      return join(pkgDir, root.import);
    }
    throw new Error(`Missing "." import export in ${pkgDir}`);
  }
  const subpath = `./${specifier.slice("@xenonbrowser/design/".length)}`;
  const direct = exportsMap[subpath];
  if (typeof direct === "string") {
    return join(pkgDir, direct);
  }
  if (subpath.startsWith("./assets/") && typeof exportsMap["./assets/*"] === "string") {
    const patternTarget = exportsMap["./assets/*"];
    return join(pkgDir, patternTarget.replace("*", subpath.slice("./assets/".length)));
  }
  throw new Error(`Export ${specifier} is not declared in ${pkgDir}/package.json`);
}

function collectCssUrlsAndImports(cssText: string): { imports: string[]; urls: string[] } {
  const imports = [...cssText.matchAll(/@import\s+(?:url\()?["']([^"']+)["']\)?/gu)].map((m) => m[1]);
  const urls = [...cssText.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gu)]
    .map((m) => m[1].trim())
    .filter((u) => !u.startsWith("data:"));
  return { imports, urls };
}

function resolveExportsViaNode(packageRoot: string): {
  resolvedRelative: Record<string, string>;
  resolvedHashes: Record<string, string>;
  metadata: Record<string, unknown>;
} {
  using isolated = mkdtempDisposableSync(join(tmpdir(), "xenon-design-node-resolve-"));
  const isolatedRoot = realpathSync(isolated.path);
  const repoReal = realpathSync(REPO_ROOT);
  const installedDir = join(isolatedRoot, "node_modules/@xenonbrowser/design");
  mkdirSync(dirname(installedDir), { recursive: true });
  cpSync(packageRoot, installedDir, { recursive: true });

  const probeScript = `
    import { readFileSync, realpathSync } from "node:fs";
    import { createHash } from "node:crypto";
    import { fileURLToPath } from "node:url";
    import * as design from "@xenonbrowser/design";
    const specifiers = [
      "@xenonbrowser/design",
      "@xenonbrowser/design/check",
      "@xenonbrowser/design/check/update-proposal",
      "@xenonbrowser/design/check/cli",
      "@xenonbrowser/design/styles",
      "@xenonbrowser/design/styles/index.css",
      "@xenonbrowser/design/styles/fonts.css",
      "@xenonbrowser/design/styles/tokens.css",
      "@xenonbrowser/design/styles/themes.css",
      "@xenonbrowser/design/styles/base.css",
      "@xenonbrowser/design/styles/controls.css",
      "@xenonbrowser/design/assets/surface-grid.svg",
      "@xenonbrowser/design/assets/symbol.svg",
      "@xenonbrowser/design/assets/sync-symbol.svg",
      "@xenonbrowser/design/assets/sync-icon.svg",
      "@xenonbrowser/design/assets/stars.svg",
      "@xenonbrowser/design/assets/warp.svg",
      "@xenonbrowser/design/assets/fonts/Unbounded.woff2",
      "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt",
      "@xenonbrowser/design/NOTICE.md",
      "@xenonbrowser/design/package.json",
    ];
    const resolved = {};
    const hashes = {};
    for (const spec of specifiers) {
      const abs = realpathSync(fileURLToPath(import.meta.resolve(spec)));
      resolved[spec] = abs;
      hashes[spec] = createHash("sha256").update(readFileSync(abs)).digest("hex");
    }
    console.log(JSON.stringify({ resolved, hashes, metadata: { ...design } }));
  `;

  const result = spawnSync(process.execPath, ["--input-type=module", "-e", probeScript], {
    cwd: isolatedRoot,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`Node export resolution failed in ${isolatedRoot}:\n${result.stderr || result.stdout}`);
  }

  const parsed = JSON.parse(result.stdout.trim()) as {
    resolved: Record<string, string>;
    hashes: Record<string, string>;
    metadata: Record<string, unknown>;
  };

  const resolvedRelative: Record<string, string> = {};
  for (const [spec, absPath] of Object.entries(parsed.resolved)) {
    expect(absPath.startsWith(`${repoReal}${sep}`), `Node resolved ${spec} from parent checkout`).toBe(false);
    expect(absPath.startsWith(`${installedDir}${sep}`), `Node resolved ${spec} outside isolated install`).toBe(true);
    resolvedRelative[spec] = relative(installedDir, absPath);
  }

  return {
    resolvedRelative,
    resolvedHashes: parsed.hashes,
    metadata: parsed.metadata,
  };
}

function buildStaticConsumerFixture(
  packageRoot: string,
  outDir: string,
): {
  resolvedExports: Record<string, string>;
  outputFiles: string[];
  combinedCss: string;
} {
  const fixtureSrc = join(FIXTURES_DIR, "static-consumer");
  cpSync(fixtureSrc, outDir, { recursive: true });

  const vendorRoot = join(outDir, "vendor/xenon-design");
  cpSync(join(packageRoot, "src/styles"), join(vendorRoot, "styles"), { recursive: true });
  cpSync(join(packageRoot, "src/assets"), join(vendorRoot, "assets"), { recursive: true });
  cpSync(join(packageRoot, "NOTICE.md"), join(vendorRoot, "NOTICE.md"));

  const resolvedExports: Record<string, string> = {};
  for (const specifier of [
    "@xenonbrowser/design",
    "@xenonbrowser/design/styles",
    "@xenonbrowser/design/styles/index.css",
    "@xenonbrowser/design/styles/fonts.css",
    "@xenonbrowser/design/styles/tokens.css",
    "@xenonbrowser/design/styles/themes.css",
    "@xenonbrowser/design/styles/base.css",
    "@xenonbrowser/design/styles/controls.css",
    "@xenonbrowser/design/assets/surface-grid.svg",
    "@xenonbrowser/design/assets/symbol.svg",
    "@xenonbrowser/design/assets/sync-symbol.svg",
    "@xenonbrowser/design/assets/sync-icon.svg",
    "@xenonbrowser/design/assets/stars.svg",
    "@xenonbrowser/design/assets/warp.svg",
    "@xenonbrowser/design/assets/fonts/Unbounded.woff2",
    "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt",
    "@xenonbrowser/design/NOTICE.md",
    "@xenonbrowser/design/package.json",
  ]) {
    const absPath = resolveExportTarget(packageRoot, specifier);
    expect(existsSync(absPath), `Resolved file missing for ${specifier}`).toBe(true);
    resolvedExports[specifier] = sha256(absPath);
  }

  const indexCssPath = join(vendorRoot, "styles/index.css");
  const visited = new Set<string>();
  const cssChunks: string[] = [];

  function walkCss(cssFile: string): void {
    const normalized = resolve(cssFile);
    if (visited.has(normalized)) return;
    visited.add(normalized);
    const content = readFileSync(normalized, "utf8");
    expect(content.match(REMOTE_URL_PATTERN)).toBeNull();
    cssChunks.push(content);
    const { imports, urls } = collectCssUrlsAndImports(content);
    for (const relImport of imports) {
      const target = resolve(dirname(normalized), relImport);
      expect(existsSync(target), `Missing CSS @import ${relImport} from ${normalized}`).toBe(true);
      walkCss(target);
    }
    for (const relUrl of urls) {
      const target = resolve(dirname(normalized), relUrl);
      expect(existsSync(target), `Missing CSS asset url(${relUrl}) from ${normalized}`).toBe(true);
    }
  }

  walkCss(indexCssPath);

  const expectedStylesheets: Record<string, string> = {
    "index.html": "./vendor/xenon-design/styles/index.css",
    "controls/index.html": "../vendor/xenon-design/styles/index.css",
    "nested/page/index.html": "../../vendor/xenon-design/styles/index.css",
  };
  const htmlPages = listFilesRecursive(outDir).filter((file) => file.endsWith(".html"));
  expect(htmlPages).toContain("index.html");
  expect(htmlPages).toContain("controls/index.html");
  expect(htmlPages).toContain("nested/page/index.html");

  for (const htmlRel of htmlPages) {
    const htmlPath = join(outDir, htmlRel);
    const html = readFileSync(htmlPath, "utf8");
    const expectedCssHref = expectedStylesheets[htmlRel];
    if (expectedCssHref) {
      expect(html, `${htmlRel} must link the packaged stylesheet at ${expectedCssHref}`).toContain(
        `<link rel="stylesheet" href="${expectedCssHref}" />`,
      );
    }
    expect(html.match(REMOTE_URL_PATTERN), `Remote URL in ${htmlRel}`).toBeNull();
    for (const match of html.matchAll(/(?:href|src)="([^"]+)"/gu)) {
      const ref = match[1];
      if (ref.startsWith("#")) continue;
      expect(ref.startsWith("/"), `Root-relative URL ${ref} in ${htmlRel} breaks nested/offline builds`).toBe(false);
      const target = resolve(dirname(htmlPath), ref);
      expect(existsSync(target), `Unresolved local reference ${ref} in ${htmlRel}`).toBe(true);
    }
  }

  return {
    resolvedExports,
    outputFiles: listFilesRecursive(outDir),
    combinedCss: cssChunks.join("\n"),
  };
}

async function buildViteConsumerFixture(packageRoot: string): Promise<{
  resolvedFromTempOnly: string[];
  cssContent: string;
  assetFiles: string[];
  outputManifest: Record<string, string>;
}> {
  using tempRun = mkdtempDisposableSync(join(tmpdir(), "xenon-design-vite-"));
  const tempRoot = realpathSync(tempRun.path);
  const repoReal = realpathSync(REPO_ROOT);

  cpSync(join(FIXTURES_DIR, "vite-consumer"), tempRoot, { recursive: true });
  const installedPkgDir = join(tempRoot, "node_modules/@xenonbrowser/design");
  mkdirSync(dirname(installedPkgDir), { recursive: true });
  cpSync(packageRoot, installedPkgDir, { recursive: true });

  const resolvedFromTempOnly = new Set<string>();
  const isolationGuard: Plugin = {
    name: "xenon-isolation-guard",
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
        if (realId.startsWith(`${join(tempRoot, "node_modules/@xenonbrowser/design")}${sep}`)) {
          resolvedFromTempOnly.add(relative(tempRoot, realId));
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
  const cssFiles = distFiles.filter((file) => file.endsWith(".css"));
  expect(cssFiles.length).toBeGreaterThan(0);

  const cssContent = cssFiles.map((file) => readFileSync(join(distDir, file), "utf8")).join("\n");
  expect(cssContent.match(REMOTE_URL_PATTERN)).toBeNull();

  const assetFiles = distFiles.filter(
    (file) => file.endsWith(".svg") || file.endsWith(".woff2") || file.endsWith(".txt") || file.endsWith(".md"),
  );
  expect(
    assetFiles.some((file) => file.endsWith(".woff2")),
    "Vite bundle missing Unbounded.woff2",
  ).toBe(true);
  expect(
    assetFiles.some((file) => file.endsWith(".txt")),
    "Vite bundle missing Unbounded-LICENSE.txt",
  ).toBe(true);
  expect(
    assetFiles.some((file) => file.endsWith(".md")),
    "Vite bundle missing NOTICE.md",
  ).toBe(true);
  expect(assetFiles.filter((file) => file.endsWith(".svg")).length).toBeGreaterThanOrEqual(4);

  const outputManifest: Record<string, string> = {};
  for (const file of distFiles) {
    outputManifest[file] = sha256(join(distDir, file));
  }

  return {
    resolvedFromTempOnly: [...resolvedFromTempOnly].sort(),
    cssContent,
    assetFiles: assetFiles.sort(),
    outputManifest,
  };
}

describe("@xenonbrowser/design package contract", () => {
  it("declares a consumable, zero-runtime-dependency package with stable CSS and asset exports", () => {
    const pkg = readPackageJson(REPO_ROOT);

    expect(pkg.name).toBe("@xenonbrowser/design");
    expect(pkg.private).not.toBe(true);
    expect(pkg.publishConfig).toEqual({ access: "public" });
    expect(pkg.repository).toEqual({
      type: "git",
      url: "git+https://github.com/xenonbrowser/design.git",
    });
    expect(pkg.type).toBe("module");
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.peerDependencies ?? {}).toEqual({});
    expect(pkg.optionalDependencies ?? {}).toEqual({});
    expect(pkg.sideEffects).toEqual(["**/*.css"]);

    for (const lifecycle of FORBIDDEN_LIFECYCLE_SCRIPTS) {
      expect(pkg.scripts?.[lifecycle], `Unexpected lifecycle script ${lifecycle}`).toBeUndefined();
    }

    expect(pkg.exports).toBeDefined();
    expect(pkg.exports?.["."]).toEqual({
      types: "./src/index.d.ts",
      import: "./src/index.js",
    });
    expect(pkg.exports?.["./check"]).toEqual({
      types: "./src/check/index.d.ts",
      import: "./src/check/index.js",
    });
    expect(pkg.exports?.["./check/update-proposal"]).toEqual({
      types: "./src/check/update-proposal.d.ts",
      import: "./src/check/update-proposal.js",
    });
    expect(pkg.exports?.["./check/cli"]).toEqual({
      types: "./src/check/cli.d.ts",
      import: "./src/check/cli.js",
    });
    for (const styleExport of REQUIRED_STYLE_EXPORTS) {
      expect(typeof pkg.exports?.[styleExport]).toBe("string");
      const target = join(REPO_ROOT, pkg.exports?.[styleExport] as string);
      expect(existsSync(target), `Export target missing: ${styleExport}`).toBe(true);
    }
    expect(pkg.exports?.["./assets/*"]).toBe("./src/assets/*");
    expect(pkg.exports?.["./package.json"]).toBe("./package.json");
  });

  it("ships source files free of remote URLs, telemetry, or browser runtime dependencies", () => {
    const srcRoot = join(REPO_ROOT, "src");
    expect(existsSync(srcRoot)).toBe(true);
    const files = listFilesRecursive(srcRoot);
    expect(files.length).toBeGreaterThan(0);

    for (const rel of files) {
      const fullPath = join(srcRoot, rel);
      if (rel.endsWith(".woff2")) {
        const fontBytes = readFileSync(fullPath);
        expect(fontBytes.subarray(0, 4).toString("ascii"), `Invalid WOFF2 header in ${rel}`).toBe("wOF2");
        continue;
      }
      const content = readFileSync(fullPath, "utf8");
      if (rel === "assets/fonts/Unbounded-LICENSE.txt") {
        // Verbatim SIL OFL 1.1 notice carries upstream copyright/FAQ reference links as legal text.
        expect(content).toContain("SIL OPEN FONT LICENSE Version 1.1");
        continue;
      }
      if (rel.endsWith(".svg")) {
        // XML namespace declaration is not a remote asset load.
        const stripped = content.replaceAll('xmlns="http://www.w3.org/2000/svg"', "");
        expect(stripped.match(REMOTE_URL_PATTERN), `Unexpected remote URL in ${rel}`).toBeNull();
      } else {
        expect(content.match(REMOTE_URL_PATTERN), `Unexpected remote URL in ${rel}`).toBeNull();
      }
    }

    const baseCss = readFileSync(join(srcRoot, "styles/base.css"), "utf8");
    expect(baseCss).not.toMatch(/outline:\s*none/u);
    expect(baseCss).toMatch(/outline:\s*2px\s+solid\s+transparent/u);
  });

  it("builds a reproducible package archive and verifies contents and version stamping", () => {
    using runA = mkdtempDisposableSync(join(tmpdir(), "xenon-design-pack-a-"));
    using runB = mkdtempDisposableSync(join(tmpdir(), "xenon-design-pack-b-"));

    const commitSha = "a".repeat(40);
    runNodeScript(PACK_SCRIPT, ["--version", "1.2.3", "--commit", commitSha, "--out-dir", runA.path]);
    runNodeScript(PACK_SCRIPT, ["--version", "1.2.3", "--commit", commitSha, "--out-dir", runB.path]);

    const tgzA = join(runA.path, "xenonbrowser-design-1.2.3.tgz");
    const tgzB = join(runB.path, "xenonbrowser-design-1.2.3.tgz");
    const manifestA = join(runA.path, "xenonbrowser-design-1.2.3.manifest.json");
    const checksumA = join(runA.path, "xenonbrowser-design-1.2.3.tgz.sha256");

    expect(existsSync(tgzA)).toBe(true);
    expect(existsSync(manifestA)).toBe(true);
    expect(existsSync(checksumA)).toBe(true);
    expect(sha256(tgzA)).toBe(sha256(tgzB));
    expect(readFileSync(tgzA).equals(readFileSync(tgzB))).toBe(true);

    runNodeScript(VERIFY_SCRIPT, [
      tgzA,
      "--manifest",
      manifestA,
      "--sha256",
      checksumA,
      "--version",
      "1.2.3",
      "--commit",
      commitSha,
    ]);

    using extracted = mkdtempDisposableSync(join(tmpdir(), "xenon-design-extract-"));
    const pkgDir = extractTarball(tgzA, extracted.path);
    const archivedFiles = listFilesRecursive(pkgDir);

    expect(archivedFiles).toContain("package.json");
    expect(archivedFiles).toContain("README.md");
    expect(archivedFiles).toContain("NOTICE.md");
    expect(archivedFiles).toContain("TRADEMARKS.md");
    expect(archivedFiles).toContain("src/index.js");
    expect(archivedFiles).toContain("src/index.d.ts");
    expect(archivedFiles).toContain("src/check/index.js");
    expect(archivedFiles).toContain("src/check/index.d.ts");
    expect(archivedFiles).toContain("src/check/update-proposal.js");
    expect(archivedFiles).toContain("src/check/update-proposal.d.ts");
    expect(archivedFiles).toContain("src/check/cli.js");
    expect(archivedFiles).toContain("src/check/cli.d.ts");
    expect(archivedFiles).toContain("src/styles/index.css");
    expect(archivedFiles).toContain("src/styles/fonts.css");
    expect(archivedFiles).toContain("src/styles/tokens.css");
    expect(archivedFiles).toContain("src/styles/themes.css");
    expect(archivedFiles).toContain("src/styles/base.css");
    expect(archivedFiles).toContain("src/styles/controls.css");
    expect(archivedFiles).toContain("src/assets/surface-grid.svg");
    expect(archivedFiles).toContain("src/assets/symbol.svg");
    expect(archivedFiles).toContain("src/assets/sync-symbol.svg");
    expect(archivedFiles).toContain("src/assets/sync-icon.svg");
    expect(archivedFiles).toContain("src/assets/stars.svg");
    expect(archivedFiles).toContain("src/assets/warp.svg");
    expect(archivedFiles).toContain("src/assets/fonts/Unbounded.woff2");
    expect(archivedFiles).toContain("src/assets/fonts/Unbounded-LICENSE.txt");

    for (const forbiddenPrefix of [".github/", "scripts/", "tests/", "docs/", "node_modules/"]) {
      expect(
        archivedFiles.some((f) => f.startsWith(forbiddenPrefix)),
        `Archive leaked ${forbiddenPrefix}`,
      ).toBe(false);
    }

    const archivedManifest = readPackageJson(pkgDir);
    expect(archivedManifest.version).toBe("1.2.3");
  });

  it("verifies archives containing spaces in asset names and sibling file/directory prefixes", () => {
    using staged = mkdtempDisposableSync(join(tmpdir(), "xenon-design-edge-pkg-"));
    using out = mkdtempDisposableSync(join(tmpdir(), "xenon-design-edge-out-"));

    const pkgCopy = copySourceOnlyPackage(join(staged.path, "pkg"));
    const sampleSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"></svg>\n';
    writeFileSync(join(pkgCopy, "src/assets/my icon.svg"), sampleSvg, "utf8");
    writeFileSync(join(pkgCopy, "src/assets/icons.svg"), sampleSvg, "utf8");
    mkdirSync(join(pkgCopy, "src/assets/icons"), { recursive: true });
    writeFileSync(join(pkgCopy, "src/assets/icons/add.svg"), sampleSvg, "utf8");

    runNodeScript(PACK_SCRIPT, ["--root", pkgCopy, "--version", "0.2.0", "--out-dir", out.path]);
    runNodeScript(VERIFY_SCRIPT, [
      join(out.path, "xenonbrowser-design-0.2.0.tgz"),
      "--manifest",
      join(out.path, "xenonbrowser-design-0.2.0.manifest.json"),
      "--sha256",
      join(out.path, "xenonbrowser-design-0.2.0.tgz.sha256"),
      "--version",
      "0.2.0",
    ]);

    // Reject a spoofed non-POSIX-ustar (GNU magic) header where prefix would be ignored by GNU tar.
    const gnuHeader = Buffer.alloc(512, 0);
    gnuHeader.write("outside.txt", 0, 100, "utf8");
    gnuHeader.write("0000644\0", 100, 8, "ascii");
    gnuHeader.write("0000000\0", 108, 8, "ascii");
    gnuHeader.write("0000000\0", 116, 8, "ascii");
    gnuHeader.write("00000000000\0", 124, 12, "ascii");
    gnuHeader.write("00000000000\0", 136, 12, "ascii");
    gnuHeader.fill(0x20, 148, 156);
    gnuHeader.write("0", 156, 1, "ascii");
    gnuHeader.write("ustar ", 257, 6, "ascii");
    gnuHeader.write(" \0", 263, 2, "ascii");
    gnuHeader.write("package", 345, 155, "utf8");
    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += gnuHeader[i];
    gnuHeader.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
    const spoofedPath = join(out.path, "spoofed-gnu.tgz");
    writeFileSync(spoofedPath, gzipSync(Buffer.concat([gnuHeader, Buffer.alloc(1024, 0)])));

    const rejected = spawnSync(process.execPath, [VERIFY_SCRIPT, spoofedPath], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(rejected.status).not.toBe(0);
    expect(rejected.stderr).toContain("non-POSIX-ustar");
  });

  it("resolves source and archive exports identically in isolated static and Vite consumer fixtures", async () => {
    using packRun = mkdtempDisposableSync(join(tmpdir(), "xenon-design-consumer-pack-"));
    using sourceRun = mkdtempDisposableSync(join(tmpdir(), "xenon-design-consumer-source-"));
    using archiveRun = mkdtempDisposableSync(join(tmpdir(), "xenon-design-consumer-archive-"));
    using staticSourceOut = mkdtempDisposableSync(join(tmpdir(), "xenon-design-static-src-"));
    using staticArchiveOut = mkdtempDisposableSync(join(tmpdir(), "xenon-design-static-tgz-"));

    runNodeScript(PACK_SCRIPT, ["--out-dir", packRun.path]);
    const pkgVersion = readPackageJson(REPO_ROOT).version;
    const tgzPath = join(packRun.path, `xenonbrowser-design-${pkgVersion}.tgz`);

    const sourcePkg = copySourceOnlyPackage(join(sourceRun.path, "pkg"));
    const archivePkg = extractTarball(tgzPath, archiveRun.path);

    const nodeFromSource = resolveExportsViaNode(sourcePkg);
    const nodeFromArchive = resolveExportsViaNode(archivePkg);
    expect(nodeFromSource.resolvedRelative).toEqual(nodeFromArchive.resolvedRelative);
    expect(nodeFromSource.resolvedHashes).toEqual(nodeFromArchive.resolvedHashes);
    expect(nodeFromSource.metadata).toEqual(nodeFromArchive.metadata);
    expect(nodeFromSource.metadata.PACKAGE_NAME).toBe("@xenonbrowser/design");

    const staticFromSource = buildStaticConsumerFixture(sourcePkg, staticSourceOut.path);
    const staticFromArchive = buildStaticConsumerFixture(archivePkg, staticArchiveOut.path);

    expect(staticFromSource.resolvedExports).toEqual(staticFromArchive.resolvedExports);
    expect(staticFromSource.outputFiles).toEqual(staticFromArchive.outputFiles);
    expect(staticFromSource.combinedCss).toBe(staticFromArchive.combinedCss);
    expect(staticFromSource.combinedCss).toContain("--xn-color-surface");
    expect(staticFromSource.combinedCss).toContain("[data-xn-surface]");

    const viteFromSource = await buildViteConsumerFixture(sourcePkg);
    const viteFromArchive = await buildViteConsumerFixture(archivePkg);

    expect(viteFromSource.resolvedFromTempOnly).toEqual(viteFromArchive.resolvedFromTempOnly);
    expect(viteFromSource.resolvedFromTempOnly.length).toBeGreaterThan(0);
    expect(viteFromSource.assetFiles).toEqual(viteFromArchive.assetFiles);
    expect(viteFromSource.outputManifest).toEqual(viteFromArchive.outputManifest);
    expect(viteFromSource.cssContent).toBe(viteFromArchive.cssContent);
    expect(viteFromSource.cssContent).toContain("--xn-color-surface");
    expect(viteFromSource.cssContent).toContain("[data-xn-surface]");
  });

  it("validates npm publish dry-run parity, provenance commit alignment, and idempotent registry checks", async () => {
    using packRun = mkdtempDisposableSync(join(tmpdir(), "xenon-design-publish-test-"));
    runNodeScript(PACK_SCRIPT, ["--version", "1.2.3", "--out-dir", packRun.path]);
    runNodeScript(PACK_SCRIPT, ["--version", "1.2.3-rc.1", "--out-dir", packRun.path]);

    const stableTgz = join(packRun.path, "xenonbrowser-design-1.2.3.tgz");
    const preTgz = join(packRun.path, "xenonbrowser-design-1.2.3-rc.1.tgz");
    const stableBytes = readFileSync(stableTgz);
    const sha512 = createHash("sha512").update(stableBytes).digest();
    const expectedIntegrity = `sha512-${sha512.toString("base64")}`;
    const expectedSha512Hex = sha512.toString("hex");
    const commitA = "a".repeat(40);
    const commitB = "b".repeat(40);

    const stableDryRun = JSON.parse(
      runNodeScript(PUBLISH_SCRIPT, [stableTgz, "--version", "1.2.3", "--commit", commitA, "--dry-run"]),
    ) as {
      action: string;
      name: string;
      version: string;
      tag: string;
      integrity: string;
    };
    expect(stableDryRun).toMatchObject({
      action: "dry-run",
      name: "@xenonbrowser/design",
      version: "1.2.3",
      tag: "latest",
      integrity: expectedIntegrity,
    });

    const preDryRun = JSON.parse(
      runNodeScript(PUBLISH_SCRIPT, [preTgz, "--version", "1.2.3-rc.1", "--prerelease", "--dry-run"]),
    ) as { action: string; version: string; tag: string };
    expect(preDryRun).toMatchObject({
      action: "dry-run",
      version: "1.2.3-rc.1",
      tag: "next",
    });

    let serveExisting = true;
    let servedIntegrity: string | undefined = expectedIntegrity;
    let serveAttestations = true;
    let attestedCommit = commitA;

    const server = createServer((req, res) => {
      if (req.url === "/%40xenonbrowser%2Fdesign/1.2.3" || req.url === "/@xenonbrowser%2fdesign/1.2.3") {
        if (!serveExisting) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "Not found" }));
          return;
        }
        const { port } = server.address() as AddressInfo;
        const dist: Record<string, unknown> = {};
        if (servedIntegrity !== undefined) {
          dist.integrity = servedIntegrity;
        }
        if (serveAttestations) {
          dist.attestations = {
            url: `http://127.0.0.1:${port}/-/npm/v1/attestations/@xenonbrowser%2fdesign@1.2.3`,
            provenance: { predicateType: "https://slsa.dev/provenance/v1" },
          };
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ name: "@xenonbrowser/design", version: "1.2.3", dist }));
        return;
      }
      if (req.url === "/-/npm/v1/attestations/@xenonbrowser%2fdesign@1.2.3") {
        const statement = {
          subject: [{ name: "pkg:npm/%40xenonbrowser/design@1.2.3", digest: { sha512: expectedSha512Hex } }],
          predicate: {
            buildDefinition: {
              externalParameters: {
                workflow: {
                  repository: "https://github.com/xenonbrowser/design",
                  path: ".github/workflows/release.yml",
                },
              },
              resolvedDependencies: [{ digest: { gitCommit: attestedCommit } }],
            },
          },
        };
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            attestations: [
              {
                predicateType: "https://slsa.dev/provenance/v1",
                bundle: {
                  dsseEnvelope: {
                    payload: Buffer.from(JSON.stringify(statement), "utf8").toString("base64"),
                  },
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });

    await new Promise<void>((resolveListen) => {
      server.listen(0, "127.0.0.1", resolveListen);
    });

    async function runPublishExpectFailure(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<string> {
      try {
        await execFileAsync(process.execPath, [PUBLISH_SCRIPT, ...args], { cwd: REPO_ROOT, encoding: "utf8", env });
      } catch (error) {
        return error instanceof Error && "stderr" in error ? String(error.stderr) : String(error);
      }
      throw new Error(`Expected publish-npm.mjs to fail for args: ${args.join(" ")}`);
    }

    try {
      const { port } = server.address() as AddressInfo;
      const registryUrl = `http://127.0.0.1:${port}`;

      // Matching integrity + valid provenance for commitA succeeds on retry even if main moved to commitB.
      const { stdout: skippedStdout } = await execFileAsync(
        process.execPath,
        [
          PUBLISH_SCRIPT,
          stableTgz,
          "--version",
          "1.2.3",
          "--commit",
          commitA,
          "--provenance",
          "--registry",
          registryUrl,
        ],
        {
          cwd: REPO_ROOT,
          encoding: "utf8",
          env: { ...process.env, GITHUB_SHA: commitB },
        },
      );
      expect(JSON.parse(skippedStdout.trim())).toMatchObject({
        action: "skipped",
        reason: "already-published",
        provenanceVerified: true,
        integrity: expectedIntegrity,
      });

      // Retry with matching integrity but wrong attested commit must fail.
      attestedCommit = commitB;
      const wrongCommitStderr = await runPublishExpectFailure([
        stableTgz,
        "--version",
        "1.2.3",
        "--commit",
        commitA,
        "--provenance",
        "--registry",
        registryUrl,
      ]);
      expect(wrongCommitStderr).toContain("gitCommit mismatch");

      // Retry with matching integrity but missing provenance attestation must fail.
      attestedCommit = commitA;
      serveAttestations = false;
      const missingProvStderr = await runPublishExpectFailure([
        stableTgz,
        "--version",
        "1.2.3",
        "--commit",
        commitA,
        "--provenance",
        "--registry",
        registryUrl,
      ]);
      expect(missingProvStderr).toContain("missing required https://slsa.dev/provenance/v1");

      // Missing or mismatched SHA-512 integrity must fail (no SHA-1 fallback).
      serveAttestations = true;
      servedIntegrity = undefined;
      const missingIntegrityStderr = await runPublishExpectFailure([
        stableTgz,
        "--version",
        "1.2.3",
        "--commit",
        commitA,
        "--registry",
        registryUrl,
      ]);
      expect(missingIntegrityStderr).toContain("different SHA-512 integrity");

      servedIntegrity = "sha512-mismatched";
      const mismatchStderr = await runPublishExpectFailure([
        stableTgz,
        "--version",
        "1.2.3",
        "--commit",
        commitA,
        "--registry",
        registryUrl,
      ]);
      expect(mismatchStderr).toContain("different SHA-512 integrity");

      // Fresh publish with --provenance must reject dispatching ancestor commitA from main head commitB.
      serveExisting = false;
      const ancestorMismatchStderr = await runPublishExpectFailure(
        [stableTgz, "--version", "1.2.3", "--commit", commitA, "--provenance", "--registry", registryUrl],
        { ...process.env, GITHUB_SHA: commitB },
      );
      expect(ancestorMismatchStderr).toContain("Provenance source commit mismatch");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    }
  });
});
