#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempDisposableSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, matchesGlob, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

const PACKAGE_NAME = "@xenonbrowser/design";
const FORBIDDEN_PREFIXES = [".git/", ".github/", "scripts/", "tests/", "docs/", "node_modules/"];
const FORBIDDEN_SCRIPTS = ["preinstall", "install", "postinstall", "prepare", "prepack", "postpack"];

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareByteOrder(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * @param {Buffer | string} content
 * @returns {string}
 */
function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

/**
 * @param {Buffer} buffer
 * @param {number} start
 * @param {number} end
 * @returns {string}
 */
function readTarString(buffer, start, end) {
  const slice = buffer.subarray(start, end);
  const nul = slice.indexOf(0);
  return slice.subarray(0, nul === -1 ? slice.length : nul).toString("utf8");
}

/**
 * Parse POSIX ustar tar headers directly so filenames containing spaces are preserved verbatim
 * and every entry type and path is validated before extraction.
 *
 * @param {Buffer} tgzBytes
 * @returns {string[]}
 */
function validateTarMembers(tgzBytes) {
  const tarBuffer = gunzipSync(tgzBytes);
  if (tarBuffer.length === 0 || tarBuffer.length % 512 !== 0) {
    throw new Error("Archive tar payload has invalid block alignment");
  }

  /** @type {string[]} */
  const members = [];
  let offset = 0;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      break;
    }

    const magic = header.subarray(257, 263).toString("ascii");
    const version = header.subarray(263, 265).toString("ascii");
    if (magic !== "ustar\0" || version !== "00") {
      throw new Error(
        `Archive contains non-POSIX-ustar entry (magic=${JSON.stringify(magic)}, version=${JSON.stringify(version)})`,
      );
    }

    const typeflag = String.fromCharCode(header[156]);
    if (typeflag !== "0" && typeflag !== "\0") {
      throw new Error(`Archive contains non-regular-file entry (typeflag=${JSON.stringify(typeflag)})`);
    }

    const name = readTarString(header, 0, 100);
    const prefix = readTarString(header, 345, 500);
    const entryPath = prefix ? `${prefix}/${name}` : name;
    const segments = entryPath.split("/");
    if (
      !entryPath.startsWith("package/") ||
      entryPath.startsWith("/") ||
      segments.includes("..") ||
      segments.includes("")
    ) {
      throw new Error(`Archive contains unsafe entry path: ${entryPath}`);
    }

    const sizeRaw = readTarString(header, 124, 136).trim();
    const size = Number.parseInt(sizeRaw, 8);
    if (!Number.isFinite(size) || size < 0) {
      throw new Error(`Archive entry has invalid size (${sizeRaw}): ${entryPath}`);
    }

    members.push(entryPath);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += 512 + paddedSize;
    if (offset > tarBuffer.length) {
      throw new Error(`Archive entry truncated: ${entryPath}`);
    }
  }

  if (members.length === 0) {
    throw new Error("Archive contains no file entries");
  }
  return members;
}

/**
 * @param {string} dir
 * @param {string} prefix
 * @returns {string[]}
 */
function listFiles(dir, prefix = "") {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareByteOrder(a.name, b.name));
  /** @type {string[]} */
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...listFiles(join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    manifest: { type: "string" },
    sha256: { type: "string" },
    version: { type: "string" },
    commit: { type: "string" },
  },
  strict: true,
});

if (positionals.length !== 1) {
  throw new Error(
    "Usage: node scripts/verify-package-archive.mjs <archive.tgz> [--manifest <file>] [--sha256 <file>] [--version <semver>] [--commit <sha>]",
  );
}

const archivePath = resolve(positionals[0]);
if (!existsSync(archivePath)) {
  throw new Error(`Archive not found: ${archivePath}`);
}

const archiveBytes = readFileSync(archivePath);
const actualArchiveSha = sha256(archiveBytes);

if (values.sha256) {
  const shaLine = readFileSync(resolve(values.sha256), "utf8").trim();
  const [expectedSha, expectedFile] = shaLine.split(/\s+/u);
  if (expectedSha !== actualArchiveSha) {
    throw new Error(`Archive SHA-256 mismatch: expected ${expectedSha}, got ${actualArchiveSha}`);
  }
  if (expectedFile !== basename(archivePath)) {
    throw new Error(`Checksum filename mismatch: expected ${basename(archivePath)}, got ${expectedFile}`);
  }
}

validateTarMembers(archiveBytes);

using extracted = mkdtempDisposableSync(join(tmpdir(), "xenon-design-verify-"));
const tarResult = spawnSync("tar", ["-xzf", archivePath, "-C", extracted.path], { encoding: "utf8" });
if (tarResult.status !== 0) {
  throw new Error(`Failed to extract ${archivePath}: ${tarResult.stderr}`);
}

const pkgDir = join(extracted.path, "package");
if (!existsSync(join(pkgDir, "package.json"))) {
  throw new Error("Archive is missing package/package.json");
}

/** @type {{ name?: string; version?: string; private?: boolean; publishConfig?: { access?: string }; dependencies?: Record<string, string>; scripts?: Record<string, string>; exports?: Record<string, unknown> }} */
const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
if (pkg.name !== PACKAGE_NAME) {
  throw new Error(`Unexpected archived package name: ${String(pkg.name)}`);
}
if (pkg.private === true) {
  throw new Error("Archived package.json must not be private");
}
if (pkg.publishConfig?.access !== "public") {
  throw new Error(
    `Archived package.json must set publishConfig.access to "public", got ${String(pkg.publishConfig?.access)}`,
  );
}
if (values.version && pkg.version !== values.version) {
  throw new Error(`Archived package version mismatch: expected ${values.version}, got ${String(pkg.version)}`);
}
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  throw new Error(`Package must have zero runtime dependencies, found: ${Object.keys(pkg.dependencies).join(", ")}`);
}
for (const scriptName of FORBIDDEN_SCRIPTS) {
  if (pkg.scripts && scriptName in pkg.scripts) {
    throw new Error(`Archived package.json must not define lifecycle script ${scriptName}`);
  }
}

const extractedFiles = listFiles(pkgDir);
for (const rel of extractedFiles) {
  for (const prefix of FORBIDDEN_PREFIXES) {
    if (rel.startsWith(prefix)) {
      throw new Error(`Archive leaked forbidden path: ${rel}`);
    }
  }
}

const extractedSet = new Set(extractedFiles);
for (const required of ["package.json", "README.md", "NOTICE.md"]) {
  if (!extractedSet.has(required)) {
    throw new Error(`Archive missing required file: ${required}`);
  }
}

if (!pkg.exports || typeof pkg.exports !== "object") {
  throw new Error("Archived package.json missing exports map");
}

for (const value of Object.values(pkg.exports)) {
  const targets = typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value) : [];
  for (const target of targets) {
    if (typeof target !== "string") continue;
    const normalized = target.replace(/^\.\//u, "");
    if (normalized.includes("*")) {
      if (!extractedFiles.some((file) => matchesGlob(file, normalized))) {
        throw new Error(`Archived export pattern ${target} matched no files`);
      }
    } else if (!extractedSet.has(normalized)) {
      throw new Error(`Archived export target ${target} missing from archive`);
    }
  }
}

if (values.manifest) {
  /** @type {{ name?: string; version?: string; commit?: string | null; archive?: string; sha256?: string; files?: Record<string, string> }} */
  const manifest = JSON.parse(readFileSync(resolve(values.manifest), "utf8"));
  if (manifest.name !== PACKAGE_NAME) {
    throw new Error(`Manifest name mismatch: ${String(manifest.name)}`);
  }
  if (values.version && manifest.version !== values.version) {
    throw new Error(`Manifest version mismatch: expected ${values.version}, got ${String(manifest.version)}`);
  }
  if (values.commit && manifest.commit !== values.commit) {
    throw new Error(`Manifest commit mismatch: expected ${values.commit}, got ${String(manifest.commit)}`);
  }
  if (manifest.archive !== basename(archivePath)) {
    throw new Error(
      `Manifest archive name mismatch: expected ${basename(archivePath)}, got ${String(manifest.archive)}`,
    );
  }
  if (manifest.sha256 !== actualArchiveSha) {
    throw new Error(`Manifest SHA-256 mismatch: expected ${actualArchiveSha}, got ${String(manifest.sha256)}`);
  }
  const manifestFiles = Object.keys(manifest.files ?? {}).sort(compareByteOrder);
  const sortedExtractedFiles = [...extractedFiles].sort(compareByteOrder);
  if (JSON.stringify(manifestFiles) !== JSON.stringify(sortedExtractedFiles)) {
    throw new Error("Manifest file list does not match archive contents");
  }
  for (const rel of sortedExtractedFiles) {
    const actualFileSha = sha256(readFileSync(join(pkgDir, rel)));
    if (manifest.files?.[rel] !== actualFileSha) {
      throw new Error(`Checksum mismatch for archived file ${rel}`);
    }
  }
}

console.log(
  JSON.stringify({
    verified: basename(archivePath),
    version: pkg.version,
    files: extractedFiles.length,
    sha256: actualArchiveSha,
  }),
);
