#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE_NAME = "@xenonbrowser/design";
const DEFAULT_REGISTRY = "https://registry.npmjs.org";
const DEFAULT_REPOSITORY_URL = "https://github.com/xenonbrowser/design";
const DEFAULT_WORKFLOW_PATH = ".github/workflows/release.yml";
const SLSA_V1_PREDICATE_TYPE = "https://slsa.dev/provenance/v1";
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const SHA_PATTERN = /^[a-f0-9]{40}$/u;

/**
 * @param {Buffer} bytes
 * @returns {{ integrity: string; sha512Hex: string; shasum: string }}
 */
function computeTarballDigests(bytes) {
  const sha512 = createHash("sha512").update(bytes).digest();
  const shasum = createHash("sha1").update(bytes).digest("hex");
  return {
    integrity: `sha512-${sha512.toString("base64")}`,
    sha512Hex: sha512.toString("hex"),
    shasum,
  };
}

/**
 * @param {string} archivePath
 * @returns {{ name?: string; version?: string; private?: boolean; publishConfig?: { access?: string }; dependencies?: Record<string, string> }}
 */
function readArchivedManifest(archivePath) {
  const result = spawnSync("tar", ["-xzOf", archivePath, "package/package.json"], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`Failed to read package/package.json from ${archivePath}: ${result.stderr || result.stdout}`);
  }
  return JSON.parse(result.stdout);
}

/**
 * @param {string} registry
 * @param {string} version
 * @returns {Promise<{ exists: false } | { exists: true; integrity: string | null; attestationsUrl: string | null; provenancePredicateType: string | null }>}
 */
async function fetchPublishedVersion(registry, version) {
  const baseUrl = registry.replace(/\/+$/u, "");
  const encodedName = encodeURIComponent(PACKAGE_NAME);
  const encodedVersion = encodeURIComponent(version);
  const url = `${baseUrl}/${encodedName}/${encodedVersion}`;

  const response = await fetch(url, {
    headers: { accept: "application/json" },
  });

  if (response.status === 404) {
    return { exists: false };
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Registry lookup failed (${response.status} ${response.statusText}) at ${url}: ${body}`);
  }

  /** @type {{ dist?: { integrity?: string; attestations?: { url?: string; provenance?: { predicateType?: string } } } }} */
  const data = await response.json();
  return {
    exists: true,
    integrity: typeof data.dist?.integrity === "string" ? data.dist.integrity : null,
    attestationsUrl: typeof data.dist?.attestations?.url === "string" ? data.dist.attestations.url : null,
    provenancePredicateType:
      typeof data.dist?.attestations?.provenance?.predicateType === "string"
        ? data.dist.attestations.provenance.predicateType
        : null,
  };
}

/**
 * Verify that an already-published version on the registry carries a SLSA v1 provenance attestation
 * matching the exact tarball SHA-512 digest, workflow repository/path, and selected commit SHA.
 *
 * @param {{ registry: string; attestationsUrl: string | null; provenancePredicateType: string | null; sha512Hex: string; commit: string | null; expectedRepositoryUrl: string; expectedWorkflowPath: string }} params
 */
async function verifyPublishedProvenance(params) {
  if (params.provenancePredicateType !== SLSA_V1_PREDICATE_TYPE || !params.attestationsUrl) {
    throw new Error(`Published package is missing required ${SLSA_V1_PREDICATE_TYPE} provenance attestation metadata`);
  }

  const registryOrigin = new URL(params.registry).origin;
  const parsedUrl = new URL(params.attestationsUrl, params.registry);
  if (parsedUrl.origin !== registryOrigin) {
    throw new Error(`Attestation URL origin mismatch: expected ${registryOrigin}, got ${parsedUrl.origin}`);
  }

  const response = await fetch(parsedUrl, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Attestation lookup failed (${response.status} ${response.statusText}) at ${parsedUrl}: ${body}`);
  }

  /** @type {{ attestations?: Array<{ predicateType?: string; bundle?: { dsseEnvelope?: { payload?: string } } }> }} */
  const body = await response.json();
  const entry = (body.attestations ?? []).find((item) => item.predicateType === SLSA_V1_PREDICATE_TYPE);
  const payloadB64 = entry?.bundle?.dsseEnvelope?.payload;
  if (!payloadB64) {
    throw new Error(`No ${SLSA_V1_PREDICATE_TYPE} DSSE provenance payload returned by ${parsedUrl}`);
  }

  /** @type {{ subject?: Array<{ digest?: { sha512?: string } }>; predicate?: { buildDefinition?: { externalParameters?: { workflow?: { repository?: string; path?: string } }; resolvedDependencies?: Array<{ digest?: { gitCommit?: string } }> } } }} */
  const statement = JSON.parse(Buffer.from(payloadB64, "base64").toString("utf8"));

  const hasSubjectDigest = (statement.subject ?? []).some((subj) => subj.digest?.sha512 === params.sha512Hex);
  if (!hasSubjectDigest) {
    throw new Error(`Published provenance subject SHA-512 does not match archive digest ${params.sha512Hex}`);
  }

  const workflow = statement.predicate?.buildDefinition?.externalParameters?.workflow;
  if (workflow?.repository !== params.expectedRepositoryUrl) {
    throw new Error(
      `Published provenance workflow repository mismatch: expected ${params.expectedRepositoryUrl}, got ${String(workflow?.repository)}`,
    );
  }
  if (workflow?.path !== params.expectedWorkflowPath) {
    throw new Error(
      `Published provenance workflow path mismatch: expected ${params.expectedWorkflowPath}, got ${String(workflow?.path)}`,
    );
  }

  if (params.commit) {
    const attestedCommits = (statement.predicate?.buildDefinition?.resolvedDependencies ?? [])
      .map((dep) => dep.digest?.gitCommit)
      .filter((sha) => typeof sha === "string");
    if (!attestedCommits.includes(params.commit)) {
      throw new Error(
        `Published provenance gitCommit mismatch: expected ${params.commit}, got ${attestedCommits.join(", ") || "none"}`,
      );
    }
  }
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
function runNpm(command, args, env) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env,
  });
  if (result.status !== 0) {
    throw new Error(
      `npm ${args.join(" ")} failed (${result.status ?? "unknown"}):\n${result.stderr || result.stdout}`.trim(),
    );
  }
  return result.stdout;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    version: { type: "string" },
    commit: { type: "string" },
    prerelease: { type: "boolean", default: false },
    provenance: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    offline: { type: "boolean", default: false },
    registry: { type: "string" },
  },
  strict: true,
});

if (positionals.length > 1) {
  throw new Error(
    "Usage: node scripts/publish-npm.mjs [archive.tgz] [--version <semver>] [--commit <sha>] [--prerelease] [--provenance] [--dry-run] [--offline] [--registry <url>]",
  );
}

const dryRun = values["dry-run"];
if (positionals.length === 0 && !dryRun) {
  throw new Error("An archive path is required unless --dry-run is specified");
}

const commit = values.commit ?? null;
if (commit !== null && !SHA_PATTERN.test(commit)) {
  throw new Error(`Expected 40-character lowercase hex commit SHA, received: ${commit}`);
}

const registry = values.registry ?? DEFAULT_REGISTRY;
const useOffline = values.offline || (dryRun && !values.registry);

/** @type {DisposableStack} */
using cleanup = new DisposableStack();

let archivePath;
if (positionals.length === 1) {
  archivePath = resolve(positionals[0]);
} else {
  const staged = cleanup.use(mkdtempDisposableSync(join(tmpdir(), "xenon-design-publish-dry-run-")));
  const packArgs = [join(REPO_ROOT, "scripts/pack-package.mjs"), "--out-dir", staged.path];
  if (values.version) {
    packArgs.push("--version", values.version);
  }
  const packOutput = execFileSync(process.execPath, packArgs, { cwd: REPO_ROOT, encoding: "utf8" });
  /** @type {{ archive: string }} */
  const packed = JSON.parse(packOutput.trim());
  archivePath = packed.archive;
}

if (!existsSync(archivePath)) {
  throw new Error(`Archive not found: ${archivePath}`);
}

const pkg = readArchivedManifest(archivePath);
if (pkg.name !== PACKAGE_NAME) {
  throw new Error(`Expected package name ${PACKAGE_NAME}, found ${String(pkg.name)}`);
}
if (!pkg.version || !SEMVER_PATTERN.test(pkg.version)) {
  throw new Error(`Invalid archived package version: ${String(pkg.version)}`);
}
if (values.version && pkg.version !== values.version) {
  throw new Error(`Archive version mismatch: expected ${values.version}, found ${pkg.version}`);
}
if (pkg.private === true) {
  throw new Error("Cannot publish a private package");
}
if (pkg.publishConfig?.access !== "public") {
  throw new Error(`Expected publishConfig.access="public", found ${String(pkg.publishConfig?.access)}`);
}
if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
  throw new Error(`Cannot publish package with runtime dependencies: ${Object.keys(pkg.dependencies).join(", ")}`);
}

const archiveBytes = readFileSync(archivePath);
const { integrity, sha512Hex, shasum } = computeTarballDigests(archiveBytes);
const isPrerelease = values.prerelease || pkg.version.includes("-");
const distTag = isPrerelease ? "next" : "latest";
const expectedRepositoryUrl =
  process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
    : DEFAULT_REPOSITORY_URL;

if (!dryRun) {
  const existing = await fetchPublishedVersion(registry, pkg.version);
  if (existing.exists) {
    if (existing.integrity !== integrity) {
      throw new Error(
        `${PACKAGE_NAME}@${pkg.version} is already published on ${registry} with different SHA-512 integrity ` +
          `(remote=${existing.integrity ?? "missing"}, local=${integrity})`,
      );
    }
    if (values.provenance) {
      await verifyPublishedProvenance({
        registry,
        attestationsUrl: existing.attestationsUrl,
        provenancePredicateType: existing.provenancePredicateType,
        sha512Hex,
        commit,
        expectedRepositoryUrl,
        expectedWorkflowPath: DEFAULT_WORKFLOW_PATH,
      });
    }
    console.log(
      JSON.stringify({
        action: "skipped",
        reason: "already-published",
        name: pkg.name,
        version: pkg.version,
        requestedTag: distTag,
        registry,
        provenanceVerified: values.provenance,
        integrity,
        shasum,
      }),
    );
    process.exit(0);
  }

  if (values.provenance && commit) {
    const workflowSha = process.env.GITHUB_SHA;
    if (!workflowSha) {
      throw new Error("Cannot verify npm provenance source commit because GITHUB_SHA is not set");
    }
    if (workflowSha !== commit) {
      throw new Error(
        `Provenance source commit mismatch: archive commit is ${commit}, but workflow GITHUB_SHA is ${workflowSha}. ` +
          "npm provenance attests GITHUB_SHA, so dispatch a fresh release from the selected commit.",
      );
    }
  }
}

const npmArgs = ["publish", archivePath, "--access", "public", "--tag", distTag, "--registry", registry];
if (values.provenance) {
  npmArgs.push("--provenance");
}
if (dryRun) {
  npmArgs.push("--dry-run", "--json");
}
if (useOffline) {
  npmArgs.push("--offline");
}

/** @type {NodeJS.ProcessEnv} */
const npmEnv = { ...process.env };
if (dryRun) {
  const npmConfigDir = cleanup.use(mkdtempDisposableSync(join(tmpdir(), "xenon-design-npm-dry-run-")));
  const userConfig = join(npmConfigDir.path, ".npmrc");
  writeFileSync(userConfig, "", "utf8");
  npmEnv.NPM_CONFIG_USERCONFIG = userConfig;
  npmEnv.NPM_CONFIG_CACHE = join(npmConfigDir.path, "cache");
}

const stdout = runNpm("npm", npmArgs, npmEnv);

if (dryRun) {
  /** @typedef {{ name?: string; version?: string; integrity?: string; shasum?: string; entryCount?: number; files?: unknown[] }} NpmPublishJson */
  /** @type {NpmPublishJson & Record<string, NpmPublishJson | undefined>} */
  const raw = JSON.parse(stdout);
  const parsed = raw[PACKAGE_NAME] ?? raw;
  if (parsed.name !== PACKAGE_NAME) {
    throw new Error(`Dry-run package name mismatch: ${String(parsed.name)}`);
  }
  if (parsed.version !== pkg.version) {
    throw new Error(`Dry-run version mismatch: expected ${pkg.version}, got ${String(parsed.version)}`);
  }
  if (parsed.integrity !== integrity) {
    throw new Error(`Dry-run tarball integrity mismatch: expected ${integrity}, got ${String(parsed.integrity)}`);
  }
  if (parsed.shasum !== shasum) {
    throw new Error(`Dry-run tarball shasum mismatch: expected ${shasum}, got ${String(parsed.shasum)}`);
  }
  if (!Array.isArray(parsed.files) || parsed.files.length === 0) {
    throw new Error("Dry-run reported no packaged files");
  }
  console.log(
    JSON.stringify({
      action: "dry-run",
      name: parsed.name,
      version: parsed.version,
      tag: distTag,
      registry,
      integrity: parsed.integrity,
      shasum: parsed.shasum,
      entryCount: parsed.entryCount ?? parsed.files.length,
    }),
  );
} else {
  console.log(
    JSON.stringify({
      action: "published",
      name: pkg.name,
      version: pkg.version,
      tag: distTag,
      registry,
      provenance: values.provenance,
      integrity,
      shasum,
    }),
  );
}
