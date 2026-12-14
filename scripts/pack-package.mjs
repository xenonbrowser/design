#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempDisposableSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const SHA_PATTERN = /^[a-f0-9]{40}$/u;
const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "coverage"]);
const MANDATORY_FILES = ["package.json", "README.md", "NOTICE.md"];

/**
 * @param {string} dir
 * @param {string} prefix
 * @returns {string[]}
 */
function walkRepoFiles(dir, prefix = "") {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  /** @type {string[]} */
  const out = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      out.push(...walkRepoFiles(join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name));
    } else if (entry.isFile()) {
      out.push(prefix ? `${prefix}/${entry.name}` : entry.name);
    }
  }
  return out;
}

/**
 * @param {Buffer | string} content
 * @returns {string}
 */
function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * @param {string} fullPath
 * @param {number} size
 * @returns {Buffer}
 */
function createUstarHeader(fullPath, size) {
  const header = Buffer.alloc(512, 0);
  let name = fullPath;
  let prefix = "";

  if (Buffer.byteLength(name) > 100) {
    const slashIndex = fullPath.lastIndexOf("/");
    if (slashIndex <= 0) {
      throw new Error(`Archive entry path exceeds ustar name limit: ${fullPath}`);
    }
    prefix = fullPath.slice(0, slashIndex);
    name = fullPath.slice(slashIndex + 1);
    if (Buffer.byteLength(name) > 100 || Buffer.byteLength(prefix) > 155) {
      throw new Error(`Archive entry path exceeds ustar prefix/name limits: ${fullPath}`);
    }
  }

  header.write(name, 0, 100, "utf8");
  header.write("0000644\0", 100, 8, "ascii");
  header.write("0000000\0", 108, 8, "ascii");
  header.write("0000000\0", 116, 8, "ascii");
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, 12, "ascii");
  header.write("00000000000\0", 136, 12, "ascii");
  header.fill(0x20, 148, 156);
  header.write("0", 156, 1, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  if (prefix) {
    header.write(prefix, 345, 155, "utf8");
  }

  let checksum = 0;
  for (let i = 0; i < 512; i += 1) {
    checksum += header[i];
  }
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return header;
}

/**
 * @param {Array<{ path: string; data: Buffer }>} entries
 * @returns {Buffer}
 */
function createDeterministicTgz(entries) {
  /** @type {Buffer[]} */
  const chunks = [];
  for (const entry of entries) {
    chunks.push(createUstarHeader(`package/${entry.path}`, entry.data.length));
    chunks.push(entry.data);
    const remainder = entry.data.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  chunks.push(Buffer.alloc(1024, 0));

  const tarBuffer = Buffer.concat(chunks);
  const gzBuffer = gzipSync(tarBuffer, { level: 9 });
  // Normalize gzip header mtime (bytes 4-7) and OS byte (byte 9 = Unix) for cross-platform determinism.
  gzBuffer[4] = 0;
  gzBuffer[5] = 0;
  gzBuffer[6] = 0;
  gzBuffer[7] = 0;
  gzBuffer[9] = 3;
  return gzBuffer;
}

/**
 * @param {Record<string, unknown>} exportsField
 * @param {Set<string>} packagedPaths
 */
function validateExportsCoverage(exportsField, packagedPaths) {
  /** @type {string[]} */
  const targets = [];
  for (const value of Object.values(exportsField)) {
    if (typeof value === "string") {
      targets.push(value);
    } else if (value && typeof value === "object") {
      for (const nested of Object.values(value)) {
        if (typeof nested === "string") {
          targets.push(nested);
        }
      }
    }
  }

  for (const target of targets) {
    const normalized = target.replace(/^\.\//u, "");
    if (normalized.includes("*")) {
      const matched = [...packagedPaths].some((file) => matchesGlob(file, normalized));
      if (!matched) {
        throw new Error(`Export pattern ${target} matched no packaged files`);
      }
    } else if (!packagedPaths.has(normalized)) {
      throw new Error(`Export target ${target} is missing from packaged files`);
    }
  }
}

const { values } = parseArgs({
  options: {
    root: { type: "string" },
    version: { type: "string" },
    commit: { type: "string" },
    "out-dir": { type: "string", default: "dist/release" },
    verify: { type: "boolean", default: false },
  },
  strict: true,
});

const packageRoot = values.root ? resolve(values.root) : REPO_ROOT;
const rawPackageJson = readFileSync(join(packageRoot, "package.json"), "utf8");
/** @type {{ name?: string; version?: string; files?: string[]; exports?: Record<string, unknown> }} */
const pkg = JSON.parse(rawPackageJson);

if (pkg.name !== "@xenonbrowser/design") {
  throw new Error(`Expected root package name @xenonbrowser/design, found ${String(pkg.name)}`);
}

const version = values.version ?? pkg.version;
if (!version || !SEMVER_PATTERN.test(version)) {
  throw new Error(`Invalid package version: ${String(version)}`);
}

const commit = values.commit ?? null;
if (commit !== null && !SHA_PATTERN.test(commit)) {
  throw new Error(`Expected 40-character lowercase hex commit SHA, received: ${commit}`);
}

const filePatterns = Array.isArray(pkg.files) ? pkg.files : [];
if (filePatterns.length === 0) {
  throw new Error("package.json must declare a non-empty files allowlist");
}

const allFiles = walkRepoFiles(packageRoot);
const selectedSet = new Set(MANDATORY_FILES.filter((file) => allFiles.includes(file)));
for (const file of allFiles) {
  if (filePatterns.some((pattern) => matchesGlob(file, pattern))) {
    selectedSet.add(file);
  }
}

if (!pkg.exports || typeof pkg.exports !== "object") {
  throw new Error("package.json must declare an exports map");
}
validateExportsCoverage(pkg.exports, selectedSet);

const sortedFiles = [...selectedSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
/** @type {Array<{ path: string; data: Buffer }>} */
const entries = [];
/** @type {Record<string, string>} */
const fileChecksums = {};

for (const relPath of sortedFiles) {
  let data;
  if (relPath === "package.json" && values.version && values.version !== pkg.version) {
    const stamped = { ...pkg, version };
    data = Buffer.from(`${JSON.stringify(stamped, null, 2)}\n`, "utf8");
  } else {
    data = readFileSync(join(packageRoot, relPath));
  }
  entries.push({ path: relPath, data });
  fileChecksums[relPath] = sha256(data);
}

const archiveName = `xenonbrowser-design-${version}.tgz`;
const checksumName = `${archiveName}.sha256`;
const manifestName = `xenonbrowser-design-${version}.manifest.json`;

/**
 * @param {string} targetDir
 */
function writeBundle(targetDir) {
  mkdirSync(targetDir, { recursive: true });
  const tgzData = createDeterministicTgz(entries);
  const tgzSha256 = sha256(tgzData);

  writeFileSync(join(targetDir, archiveName), tgzData);
  writeFileSync(join(targetDir, checksumName), `${tgzSha256}  ${archiveName}\n`, "utf8");

  const manifest = {
    name: pkg.name,
    version,
    commit,
    archive: archiveName,
    sha256: tgzSha256,
    exports: pkg.exports,
    files: fileChecksums,
  };
  writeFileSync(join(targetDir, manifestName), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return {
    tgzPath: join(targetDir, archiveName),
    checksumPath: join(targetDir, checksumName),
    manifestPath: join(targetDir, manifestName),
    tgzSha256,
  };
}

if (values.verify) {
  using first = mkdtempDisposableSync(join(tmpdir(), "xenon-design-pack-verify-1-"));
  using second = mkdtempDisposableSync(join(tmpdir(), "xenon-design-pack-verify-2-"));
  const run1 = writeBundle(first.path);
  const run2 = writeBundle(second.path);
  if (run1.tgzSha256 !== run2.tgzSha256) {
    throw new Error(`Archive build is not reproducible: ${run1.tgzSha256} !== ${run2.tgzSha256}`);
  }
  const verifyArgs = [
    join(REPO_ROOT, "scripts/verify-package-archive.mjs"),
    run1.tgzPath,
    "--manifest",
    run1.manifestPath,
    "--sha256",
    run1.checksumPath,
    "--version",
    version,
  ];
  if (commit) {
    verifyArgs.push("--commit", commit);
  }
  execFileSync(process.execPath, verifyArgs, { stdio: "inherit" });
} else {
  const outDir = resolve(REPO_ROOT, values["out-dir"]);
  const result = writeBundle(outDir);
  console.log(JSON.stringify({ archive: result.tgzPath, sha256: result.tgzSha256, files: sortedFiles.length }));
}
