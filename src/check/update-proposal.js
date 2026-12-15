import { PACKAGE_NAME, PACKAGE_REPOSITORY } from "../index.js";

const SHA40_PATTERN = /^[a-f0-9]{40}$/u;
const EXACT_SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u;
const HTTPS_PREFIX = `https:${"/".repeat(2)}`;

/**
 * @typedef {{
 *   tag: string;
 *   version: string;
 *   commit: string;
 *   draft?: boolean;
 *   prerelease?: boolean;
 *   archive?: string;
 *   sha256?: string;
 *   integrity?: string;
 *   manifest?: {
 *     name: string;
 *     version: string;
 *     commit: string | null;
 *     archive?: string;
 *     sha256?: string;
 *     files?: Record<string, string>;
 *   };
 * }} ReleaseRecord
 *
 * @typedef {{
 *   releases: readonly ReleaseRecord[];
 *   knownTagMappings?: Record<string, string>;
 * }} ReleaseMetadata
 *
 * @typedef {{ code: string; message: string }} ProposalIssue
 */

/**
 * Parse a strict semver string (no leading v, no range operators).
 *
 * @param {string} version
 * @returns {{ major: number; minor: number; patch: number; prerelease: string | null } | null}
 */
function parseStrictSemver(version) {
  const m = version.match(EXACT_SEMVER_PATTERN);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ?? null,
  };
}

/**
 * Compare two strict semver strings: returns -1, 0, or 1.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareSemver(a, b) {
  const pa = parseStrictSemver(a);
  const pb = parseStrictSemver(b);
  if (!pa || !pb) return a < b ? -1 : a > b ? 1 : 0;
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.prerelease === pb.prerelease) return 0;
  if (pa.prerelease === null) return 1;
  if (pb.prerelease === null) return -1;
  const partsA = pa.prerelease.split(".");
  const partsB = pb.prerelease.split(".");
  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (i >= partsA.length) return -1;
    if (i >= partsB.length) return 1;
    const aPart = partsA[i];
    const bPart = partsB[i];
    if (aPart === bPart) continue;
    const aNum = /^\d+$/u.test(aPart) ? Number(aPart) : null;
    const bNum = /^\d+$/u.test(bPart) ? Number(bPart) : null;
    if (aNum !== null && bNum !== null) return aNum < bNum ? -1 : 1;
    if (aNum !== null) return -1;
    if (bNum !== null) return 1;
    return aPart < bPart ? -1 : 1;
  }
  return 0;
}

/**
 * Parse a dependency specifier for @xenonbrowser/design and classify whether it is strictly pinned.
 *
 * @param {string} specifier
 * @param {string} expectedRepo
 * @returns {{
 *   kind: "npm-exact" | "github-commit" | "release-tarball" | "unpinned" | "wrong-identity";
 *   version?: string;
 *   commit?: string;
 *   repo?: string;
 * }}
 */
function parseDesignSpecifier(specifier, expectedRepo) {
  const trimmed = specifier.trim();
  if (EXACT_SEMVER_PATTERN.test(trimmed)) {
    return { kind: "npm-exact", version: trimmed };
  }

  const ghMatch = trimmed.match(/^github:([^#]+)#(.+)$/u);
  if (ghMatch) {
    const repo = ghMatch[1];
    const ref = ghMatch[2];
    if (repo !== expectedRepo) {
      return { kind: "wrong-identity", repo };
    }
    if (!SHA40_PATTERN.test(ref)) {
      return { kind: "unpinned", repo };
    }
    return { kind: "github-commit", repo, commit: ref };
  }

  const releaseUrlPrefix = `${HTTPS_PREFIX}github.com/`;
  if (trimmed.startsWith(releaseUrlPrefix)) {
    const rest = trimmed.slice(releaseUrlPrefix.length);
    const urlMatch = rest.match(/^([^/]+\/[^/]+)\/releases\/download\/v([^/]+)\/xenonbrowser-design-([^/]+)\.tgz$/u);
    if (urlMatch) {
      if (urlMatch[1] !== expectedRepo) {
        return { kind: "wrong-identity", repo: urlMatch[1] };
      }
      if (urlMatch[2] === urlMatch[3] && EXACT_SEMVER_PATTERN.test(urlMatch[2])) {
        return { kind: "release-tarball", repo: urlMatch[1], version: urlMatch[2] };
      }
    }
  }

  return { kind: "unpinned" };
}

/**
 * Validate release catalog consistency: detect duplicate/conflicting mappings,
 * tag/version mismatches, invalid commit SHAs, and moved historical tag mappings.
 *
 * @param {ReleaseMetadata | undefined} releaseMetadata
 * @param {string} expectedPackageName
 * @param {string} tagPrefix
 * @returns {ProposalIssue[]}
 */
/**
 * Verify that a lockfile resolved Git URL or reference points strictly to the trusted
 * GitHub repository and exact 40-character commit SHA (rejecting spoofed origins or query tricks).
 *
 * @param {string} rawRef
 * @param {string} expectedRepo
 * @param {string} expectedCommit
 * @returns {boolean}
 */
function isExactTrustedGitResolution(rawRef, expectedRepo, expectedCommit) {
  const trimmed = rawRef.trim();
  if (!trimmed) return false;
  if (trimmed === `github:${expectedRepo}#${expectedCommit}`) {
    return true;
  }
  const normalized = trimmed.startsWith("git+") ? trimmed.slice(4) : trimmed;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port || parsed.search) {
      return false;
    }
    if (parsed.hostname === "codeload.github.com") {
      return !parsed.hash && parsed.pathname === `/${expectedRepo}/tar.gz/${expectedCommit}`;
    }
    if (parsed.hostname === "github.com") {
      if (!parsed.hash && parsed.pathname === `/${expectedRepo}/archive/${expectedCommit}.tar.gz`) {
        return true;
      }
      if (parsed.hash === `#${expectedCommit}` && parsed.pathname === `/${expectedRepo}.git`) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Verify that an optional tarball URL on an exact npm lockfile entry points strictly
 * to the canonical npm registry archive for `@xenonbrowser/design` at `expectedVersion`.
 *
 * @param {string} rawTarball
 * @param {string} expectedName
 * @param {string} expectedVersion
 * @returns {boolean}
 */
function isExactTrustedNpmTarball(rawTarball, expectedName, expectedVersion) {
  const trimmed = rawTarball.trim();
  if (!trimmed) return false;
  const unscoped = expectedName.includes("/") ? expectedName.split("/")[1] : expectedName;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      parsed.search ||
      parsed.hash
    ) {
      return false;
    }
    return (
      parsed.hostname === "registry.npmjs.org" &&
      parsed.pathname === `/${expectedName}/-/${unscoped}-${expectedVersion}.tgz`
    );
  } catch {
    return false;
  }
}

function auditReleaseCatalog(releaseMetadata, expectedPackageName, tagPrefix) {
  /** @type {ProposalIssue[]} */
  const issues = [];
  if (!releaseMetadata) return issues;

  const releases = Array.isArray(releaseMetadata.releases) ? releaseMetadata.releases : [];
  /** @type {Map<string, string>} */
  const commitByTag = new Map();
  /** @type {Map<string, string>} */
  const commitByVersion = new Map();

  for (const rel of releases) {
    if (!SHA40_PATTERN.test(rel.commit ?? "")) {
      issues.push({
        code: "invalid-commit-sha",
        message: `Release ${rel.tag} has invalid immutable commit SHA "${String(rel.commit)}"`,
      });
    }
    const expectedTag = `${tagPrefix}${rel.version}`;
    if (rel.tag !== expectedTag) {
      issues.push({
        code: "tag-version-mismatch",
        message: `Release tag "${rel.tag}" does not match expected "${expectedTag}" for version "${rel.version}"`,
      });
    }
    if (commitByTag.has(rel.tag)) {
      const prevCommit = commitByTag.get(rel.tag);
      issues.push({
        code: prevCommit !== rel.commit ? "conflicting-release-mapping" : "duplicate-release-mapping",
        message:
          prevCommit !== rel.commit
            ? `Conflicting release entries for tag "${rel.tag}": ${prevCommit} vs ${rel.commit}`
            : `Duplicate release entries for tag "${rel.tag}" (${rel.commit})`,
      });
    }
    commitByTag.set(rel.tag, rel.commit);

    if (commitByVersion.has(rel.version)) {
      const prevCommit = commitByVersion.get(rel.version);
      if (prevCommit !== rel.commit || !issues.some((i) => i.code === "duplicate-release-mapping")) {
        issues.push({
          code: prevCommit !== rel.commit ? "conflicting-release-mapping" : "duplicate-release-mapping",
          message:
            prevCommit !== rel.commit
              ? `Conflicting release entries for version "${rel.version}": ${prevCommit} vs ${rel.commit}`
              : `Duplicate release entries for version "${rel.version}" (${rel.commit})`,
        });
      }
    }
    commitByVersion.set(rel.version, rel.commit);

    if (rel.manifest) {
      if (rel.manifest.name !== expectedPackageName) {
        issues.push({
          code: "package-identity-mismatch",
          message: `Release manifest name "${rel.manifest.name}" does not match "${expectedPackageName}"`,
        });
      }
      if (rel.manifest.version !== rel.version) {
        issues.push({
          code: "manifest-version-mismatch",
          message: `Release manifest version "${rel.manifest.version}" disagrees with release version "${rel.version}"`,
        });
      }
      if (rel.manifest.commit && rel.manifest.commit !== rel.commit) {
        issues.push({
          code: "release-commit-mismatch",
          message: `Release manifest commit "${rel.manifest.commit}" disagrees with release commit "${rel.commit}"`,
        });
      }
      if (rel.sha256 && rel.manifest.sha256 && rel.manifest.sha256 !== rel.sha256) {
        issues.push({
          code: "manifest-checksum-mismatch",
          message: `Release manifest sha256 disagrees with release archive sha256 for ${rel.tag}`,
        });
      }
    }
  }

  if (releaseMetadata.knownTagMappings) {
    for (const [knownTag, knownCommit] of Object.entries(releaseMetadata.knownTagMappings)) {
      const currentCommit = commitByTag.get(knownTag);
      if (currentCommit && currentCommit !== knownCommit) {
        issues.push({
          code: "moved-release-mapping",
          message: `Tag "${knownTag}" moved from immutable commit ${knownCommit} to ${currentCommit}`,
        });
      }
    }
  }

  return issues;
}

/**
 * Extract @xenonbrowser/design resolution entries from a pnpm-lock.yaml string or parsed object.
 *
 * @param {string | Record<string, any>} lockfile
 * @param {string} packageName
 * @returns {Array<{ source: "importer" | "package"; specifier?: string; version?: string; tarball?: string; integrity?: string }>}
 */
function extractLockfileDesignEntries(lockfile, packageName) {
  /** @type {Array<{ source: "importer" | "package"; specifier?: string; version?: string; tarball?: string; integrity?: string }>} */
  const entries = [];

  if (typeof lockfile === "object" && lockfile !== null) {
    const importers = lockfile.importers && typeof lockfile.importers === "object" ? lockfile.importers : {};
    for (const imp of Object.values(importers)) {
      if (!imp || typeof imp !== "object") continue;
      for (const group of ["dependencies", "devDependencies", "optionalDependencies"]) {
        const dep = imp[group]?.[packageName];
        if (dep && typeof dep === "object") {
          entries.push({ source: "importer", specifier: dep.specifier, version: dep.version });
        }
      }
    }
    const packages = lockfile.packages && typeof lockfile.packages === "object" ? lockfile.packages : {};
    for (const [key, pkgEntry] of Object.entries(packages)) {
      if (key.startsWith(`${packageName}@`) && pkgEntry && typeof pkgEntry === "object") {
        const res = pkgEntry.resolution ?? {};
        entries.push({
          source: "package",
          version: key.slice(packageName.length + 1),
          tarball: res.tarball,
          integrity: res.integrity,
        });
      }
    }
    return entries;
  }

  // Minimal deterministic parser for pnpm-lock.yaml text (zero external YAML runtime dependency).
  const lines = String(lockfile).split(/\r?\n/u);
  const escapedName = packageName.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const depHeaderRe = new RegExp(`^\\s*['"]?${escapedName}['"]?:\\s*$`, "u");
  const pkgHeaderRe = new RegExp(
    `^\\s*(?:'${escapedName}@([^']+)'|"${escapedName}@([^"]+)"|${escapedName}@([^\\s:]+)):\\s*$`,
    "u",
  );

  let currentSection = "";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 0 && !/^\s/u.test(line)) {
      const topMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(?:#.*)?$/u);
      if (topMatch) {
        currentSection = topMatch[1];
        continue;
      }
    }
    if ((currentSection === "importers" || currentSection === "") && depHeaderRe.test(line)) {
      const indent = line.search(/\S/u);
      /** @type {{ source: "importer"; specifier?: string; version?: string }} */
      const entry = { source: "importer" };
      for (let j = i + 1; j < lines.length; j += 1) {
        const next = lines[j];
        if (!next.trim()) continue;
        const nextIndent = next.search(/\S/u);
        if (nextIndent <= indent) break;
        const specMatch = next.match(/^\s*specifier:\s*['"]?([^'"]+?)['"]?\s*$/u);
        const verMatch = next.match(/^\s*version:\s*['"]?([^'"]+?)['"]?\s*$/u);
        if (specMatch) entry.specifier = specMatch[1];
        if (verMatch) entry.version = verMatch[1];
      }
      if (entry.specifier || entry.version) {
        entries.push(entry);
      }
      continue;
    }

    const pkgMatch = currentSection === "packages" ? line.match(pkgHeaderRe) : null;
    if (pkgMatch) {
      const indent = line.search(/\S/u);
      const pkgVersionKey = pkgMatch[1] ?? pkgMatch[2] ?? pkgMatch[3];
      /** @type {{ source: "package"; version: string; tarball?: string; integrity?: string }} */
      const entry = { source: "package", version: pkgVersionKey };
      for (let j = i + 1; j < lines.length; j += 1) {
        const next = lines[j];
        if (!next.trim()) continue;
        const nextIndent = next.search(/\S/u);
        if (nextIndent <= indent) break;
        const tarballMatch = next.match(/tarball:\s*['"]?([^'",}\s]+)['"]?/u);
        const integrityMatch = next.match(/integrity:\s*['"]?([^'",}\s]+)['"]?/u);
        if (tarballMatch) entry.tarball = tarballMatch[1];
        if (integrityMatch) entry.integrity = integrityMatch[1];
      }
      entries.push(entry);
    }
  }

  return entries;
}

/**
 * Select the newest eligible stable @xenonbrowser/design release from offline metadata.
 * Rejects ambiguous, conflicting, or moved release mappings.
 *
 * @param {{
 *   current?: { version?: string; commit?: string };
 *   releaseMetadata: ReleaseMetadata;
 *   allowPrerelease?: boolean;
 *   packageIdentity?: { name?: string; repository?: string; tagPrefix?: string };
 * }} input
 */
/**
 * Verify optional claimed packageIdentity fields against the trusted @xenonbrowser/design root.
 *
 * @param {{ name?: string; repository?: string; tagPrefix?: string } | undefined} claimed
 * @returns {ProposalIssue[]}
 */
function validatePackageIdentityClaim(claimed) {
  /** @type {ProposalIssue[]} */
  const issues = [];
  if (claimed?.name && claimed.name !== PACKAGE_NAME) {
    issues.push({
      code: "package-identity-mismatch",
      message: `Claimed packageIdentity.name "${claimed.name}" does not match trusted "${PACKAGE_NAME}"`,
    });
  }
  if (claimed?.repository && claimed.repository !== PACKAGE_REPOSITORY) {
    issues.push({
      code: "package-identity-mismatch",
      message: `Claimed packageIdentity.repository "${claimed.repository}" does not match trusted "${PACKAGE_REPOSITORY}"`,
    });
  }
  if (claimed?.tagPrefix && claimed.tagPrefix !== "v") {
    issues.push({
      code: "package-identity-mismatch",
      message: `Claimed packageIdentity.tagPrefix "${claimed.tagPrefix}" does not match trusted "v"`,
    });
  }
  return issues;
}

export function selectNextDesignRelease(input) {
  const expectedName = PACKAGE_NAME;
  const tagPrefix = "v";
  const allowPrerelease = Boolean(input.allowPrerelease);

  const identityIssues = validatePackageIdentityClaim(input.packageIdentity);
  if (identityIssues.length > 0) {
    return {
      ok: false,
      action: /** @type {const} */ ("reject"),
      reason: "Package identity disagrees with trusted @xenonbrowser/design foundation",
      selected: null,
      issues: identityIssues,
    };
  }

  const catalogIssues = auditReleaseCatalog(input.releaseMetadata, expectedName, tagPrefix);
  if (catalogIssues.length > 0) {
    return {
      ok: false,
      action: /** @type {const} */ ("reject"),
      reason: "Release metadata contains conflicting or moved mappings",
      selected: null,
      issues: catalogIssues,
    };
  }

  const eligible = (input.releaseMetadata.releases ?? []).filter((rel) => {
    if (rel.draft) return false;
    const parsed = parseStrictSemver(rel.version);
    if (!parsed) return false;
    const isPre = Boolean(rel.prerelease) || parsed.prerelease !== null;
    if (isPre && !allowPrerelease) return false;
    return true;
  });

  if (eligible.length === 0) {
    return {
      ok: true,
      action: /** @type {const} */ ("noop"),
      reason: "No eligible published release found",
      selected: null,
      issues: [],
    };
  }

  const sorted = [...eligible].sort((a, b) => compareSemver(b.version, a.version));
  const best = sorted[0];

  if (input.current?.version) {
    const cmp = compareSemver(best.version, input.current.version);
    if (cmp < 0) {
      return {
        ok: true,
        action: /** @type {const} */ ("noop"),
        reason: `Current version ${input.current.version} is already ahead of latest eligible ${best.version}`,
        selected: null,
        issues: [],
      };
    }
    if (cmp === 0) {
      if (input.current.commit && input.current.commit !== best.commit) {
        return {
          ok: false,
          action: /** @type {const} */ ("reject"),
          reason: `Current commit ${input.current.commit} conflicts with release ${best.tag} commit ${best.commit}`,
          selected: null,
          issues: [
            {
              code: "moved-release-mapping",
              message: `Current pin for ${best.version} (${input.current.commit}) disagrees with release commit ${best.commit}`,
            },
          ],
        };
      }
      return {
        ok: true,
        action: /** @type {const} */ ("noop"),
        reason: `Already pinned at latest eligible release ${best.version}`,
        selected: null,
        issues: [],
      };
    }
  }

  return {
    ok: true,
    action: /** @type {const} */ ("propose"),
    reason: `Selected latest eligible release ${best.tag} (${best.commit})`,
    selected: best,
    issues: [],
  };
}

/**
 * Shared offline validator for Xenon Browser and Xenon Sync @xenonbrowser/design update proposals.
 * Validates package identity, release-to-commit consistency, initial pre-release explicit commit pins,
 * consumer package.json workspace pins, pnpm-lock.yaml resolution, and built asset manifest checksums.
 *
 * @param {{
 *   mode?: "release" | "commit-pin";
 *   packageIdentity?: { name?: string; repository?: string; tagPrefix?: string };
 *   proposed: {
 *     version?: string;
 *     tag?: string;
 *     commit: string;
 *     specifier: string;
 *     integrity?: string;
 *     allowPrerelease?: boolean;
 *     allowRollback?: boolean;
 *   };
 *   current?: { version?: string; commit?: string; specifier?: string };
 *   releaseMetadata?: ReleaseMetadata;
 *   consumerPackageJson?: Record<string, any> | readonly Record<string, any>[];
 *   lockfile?: string | Record<string, any>;
 *   buildAssetManifest?: {
 *     packageName?: string;
 *     packageVersion?: string;
 *     packageCommit?: string;
 *     files: Record<string, string>;
 *   };
 *   expectedPackageFiles?: Record<string, string>;
 * }} input
 */
export function validateUpdateProposal(input) {
  const expectedName = PACKAGE_NAME;
  const expectedRepo = PACKAGE_REPOSITORY;
  const tagPrefix = "v";
  const proposed = input.proposed;
  const mode = input.mode ?? (proposed.version || proposed.tag ? "release" : "commit-pin");

  /** @type {ProposalIssue[]} */
  const issues = validatePackageIdentityClaim(input.packageIdentity);

  // 1. Validate immutable 40-char commit SHA.
  if (!SHA40_PATTERN.test(proposed.commit ?? "")) {
    issues.push({
      code: "invalid-commit-sha",
      message: `Proposed commit must be a full 40-character lowercase hex SHA, got "${String(proposed.commit)}"`,
    });
  }

  // 2. Validate dependency specifier is strictly pinned and matches package identity.
  const parsedSpec = parseDesignSpecifier(proposed.specifier ?? "", expectedRepo);
  if (parsedSpec.kind === "wrong-identity") {
    issues.push({
      code: "package-identity-mismatch",
      message: `Specifier "${proposed.specifier}" references repository "${parsedSpec.repo}" instead of "${expectedRepo}"`,
    });
  } else if (parsedSpec.kind === "unpinned") {
    issues.push({
      code: "unpinned-specifier",
      message: `Specifier "${proposed.specifier}" is not strictly pinned (use exact semver or github:${expectedRepo}#<40-char-sha>)`,
    });
  } else if (parsedSpec.kind === "github-commit" && parsedSpec.commit !== proposed.commit) {
    issues.push({
      code: "specifier-commit-mismatch",
      message: `Specifier commit ${parsedSpec.commit} does not match proposed commit ${proposed.commit}`,
    });
  } else if (
    (parsedSpec.kind === "npm-exact" || parsedSpec.kind === "release-tarball") &&
    proposed.version &&
    parsedSpec.version !== proposed.version
  ) {
    issues.push({
      code: "specifier-version-mismatch",
      message: `Specifier version ${parsedSpec.version} does not match proposed version ${proposed.version}`,
    });
  }

  // 3. Audit offline release catalog consistency.
  const catalogIssues = auditReleaseCatalog(input.releaseMetadata, expectedName, tagPrefix);
  issues.push(...catalogIssues);

  /** @type {ReleaseRecord | null} */
  let matchedRelease = null;
  let resolvedVersion = proposed.version ?? null;
  let resolvedTag = proposed.tag ?? (resolvedVersion ? `${tagPrefix}${resolvedVersion}` : null);

  if (mode === "release") {
    if (!resolvedVersion || !parseStrictSemver(resolvedVersion)) {
      issues.push({
        code: "invalid-version",
        message: `Release mode requires a valid exact semver version, got "${String(resolvedVersion)}"`,
      });
    } else {
      const expectedTag = `${tagPrefix}${resolvedVersion}`;
      if (resolvedTag && resolvedTag !== expectedTag) {
        issues.push({
          code: "tag-version-mismatch",
          message: `Proposed tag "${resolvedTag}" does not match "${expectedTag}"`,
        });
      }
      resolvedTag = expectedTag;
    }

    const releases = input.releaseMetadata?.releases ?? [];
    const matches = releases.filter((r) => r.version === resolvedVersion || r.tag === resolvedTag);
    if (matches.length === 0) {
      issues.push({
        code: "release-not-found",
        message: `Proposed release ${String(resolvedTag ?? resolvedVersion)} not found in offline release metadata`,
      });
    } else if (matches.length > 1) {
      if (!issues.some((i) => i.code === "conflicting-release-mapping" || i.code === "duplicate-release-mapping")) {
        issues.push({
          code: "duplicate-release-mapping",
          message: `Multiple release entries matched ${String(resolvedTag ?? resolvedVersion)}`,
        });
      }
    } else {
      matchedRelease = matches[0];
      if (matchedRelease.draft) {
        issues.push({
          code: "draft-release",
          message: `Release ${matchedRelease.tag} is a draft and cannot be proposed`,
        });
      }
      const parsedVer = parseStrictSemver(matchedRelease.version);
      const isPrerelease = Boolean(matchedRelease.prerelease) || parsedVer?.prerelease !== null;
      if (isPrerelease && !proposed.allowPrerelease) {
        issues.push({
          code: "prerelease-not-allowed",
          message: `Prerelease ${matchedRelease.tag} is rejected unless allowPrerelease is enabled`,
        });
      }
      if (matchedRelease.commit !== proposed.commit) {
        issues.push({
          code: "release-commit-mismatch",
          message: `Proposed commit ${proposed.commit} disagrees with release ${matchedRelease.tag} commit ${matchedRelease.commit}`,
        });
      }
      if (proposed.integrity && matchedRelease.integrity && proposed.integrity !== matchedRelease.integrity) {
        issues.push({
          code: "release-integrity-mismatch",
          message: `Proposed tarball integrity disagrees with release ${matchedRelease.tag} integrity`,
        });
      }
    }

    // Check knownTagMappings directly against the proposed tag/commit as well.
    const knownCommit = resolvedTag ? input.releaseMetadata?.knownTagMappings?.[resolvedTag] : undefined;
    if (knownCommit && knownCommit !== proposed.commit) {
      if (!issues.some((i) => i.code === "moved-release-mapping")) {
        issues.push({
          code: "moved-release-mapping",
          message: `Tag "${resolvedTag}" previously mapped to ${knownCommit}, rejecting moved mapping to ${proposed.commit}`,
        });
      }
    }
  } else {
    // Initial explicit commit-pin mode before first public release.
    if (parsedSpec.kind !== "github-commit") {
      issues.push({
        code: "commit-pin-requires-github-sha",
        message: `Pre-release commit-pin mode requires specifier "github:${expectedRepo}#<40-char-sha>"`,
      });
    }
    const hasPublicRelease = (input.releaseMetadata?.releases ?? []).some((r) => {
      if (r.draft || r.prerelease) return false;
      const sv = parseStrictSemver(r.version);
      return Boolean(sv && sv.prerelease === null);
    });
    if (hasPublicRelease || Boolean(input.current?.version)) {
      issues.push({
        code: "commit-pin-after-public-release",
        message:
          "Pre-release commit-pin mode is only allowed before the first public release; use release mode once public releases exist",
      });
    }
  }

  // 4. Validate consumer package.json (single package or multi-package workspace).
  if (input.consumerPackageJson) {
    const pkgList = Array.isArray(input.consumerPackageJson) ? input.consumerPackageJson : [input.consumerPackageJson];
    /** @type {Set<string>} */
    const seenSpecifiers = new Set();

    for (const pkg of pkgList) {
      const spec = pkg?.dependencies?.[expectedName] ?? pkg?.devDependencies?.[expectedName];
      if (typeof spec !== "string") {
        issues.push({
          code: "consumer-missing-dependency",
          message: `Consumer package "${String(pkg?.name ?? "unknown")}" is missing dependency "${expectedName}"`,
        });
        continue;
      }
      seenSpecifiers.add(spec);
      if (spec !== proposed.specifier) {
        issues.push({
          code: "consumer-specifier-mismatch",
          message: `Consumer package "${String(pkg?.name ?? "unknown")}" specifies "${spec}", expected "${proposed.specifier}"`,
        });
      }
    }
    if (seenSpecifiers.size > 1) {
      issues.push({
        code: "workspace-divergent-specifier",
        message: `Workspace packages declare divergent ${expectedName} specifiers: ${[...seenSpecifiers].join(", ")}`,
      });
    }
  }

  // 5. Validate pnpm-lock.yaml resolution matches exact proposed commit/version/integrity.
  if (input.lockfile !== undefined) {
    const lockEntries = extractLockfileDesignEntries(input.lockfile, expectedName);
    if (lockEntries.length === 0) {
      issues.push({
        code: "lockfile-missing-package",
        message: `Lockfile contains no entry for "${expectedName}"`,
      });
    } else {
      const resolvedVersions = new Set(lockEntries.map((e) => e.version).filter(Boolean));
      if (resolvedVersions.size > 1) {
        issues.push({
          code: "lockfile-divergent-versions",
          message: `Lockfile resolves multiple versions of "${expectedName}": ${[...resolvedVersions].join(", ")}`,
        });
      }
      const expectedIntegrity = proposed.integrity ?? matchedRelease?.integrity;
      const resolvedEntries = lockEntries.filter((e) => Boolean(e.version || e.tarball));
      const packageEntries = lockEntries.filter((e) => e.source === "package");
      const matchesProposed =
        resolvedEntries.length > 0 &&
        resolvedEntries.every((e) => {
          if (parsedSpec.kind === "github-commit") {
            const versionOk = !e.version || isExactTrustedGitResolution(e.version, expectedRepo, proposed.commit);
            const tarballOk = !e.tarball || isExactTrustedGitResolution(e.tarball, expectedRepo, proposed.commit);
            return Boolean(e.version || e.tarball) && versionOk && tarballOk;
          }
          if (parsedSpec.kind === "npm-exact" && resolvedVersion) {
            const versionOk = e.version === resolvedVersion;
            const tarballOk = !e.tarball || isExactTrustedNpmTarball(e.tarball, expectedName, resolvedVersion);
            const integrityOk =
              !expectedIntegrity ||
              (e.source === "package"
                ? e.integrity === expectedIntegrity
                : !e.integrity || e.integrity === expectedIntegrity);
            return versionOk && tarballOk && integrityOk;
          }
          if (parsedSpec.kind === "release-tarball") {
            const expectedUrl = proposed.specifier.trim();
            const versionOk = !e.version || e.version === expectedUrl;
            const tarballOk = !e.tarball || e.tarball === expectedUrl;
            const resolvedOk = Boolean(e.version || e.tarball) && versionOk && tarballOk;
            const integrityOk =
              !expectedIntegrity ||
              (e.source === "package"
                ? e.integrity === expectedIntegrity
                : !e.integrity || e.integrity === expectedIntegrity);
            return resolvedOk && integrityOk;
          }
          return false;
        });

      if (!matchesProposed) {
        issues.push({
          code: "lockfile-mismatch",
          message: `Lockfile entry for "${expectedName}" does not match proposed ${parsedSpec.kind === "github-commit" ? `commit ${proposed.commit}` : `version ${String(resolvedVersion)}`}`,
        });
      }
      if (
        expectedIntegrity &&
        (lockEntries.some((e) => e.integrity && e.integrity !== expectedIntegrity) ||
          (parsedSpec.kind !== "github-commit" &&
            (packageEntries.length === 0 || packageEntries.some((e) => e.integrity !== expectedIntegrity))))
      ) {
        issues.push({
          code: "lockfile-integrity-mismatch",
          message: `Lockfile integrity for "${expectedName}" disagrees with or is missing expected ${expectedIntegrity}`,
        });
      }
    }
  }

  // 6. Validate built asset manifest against release manifest or expected package file checksums.
  if (input.buildAssetManifest) {
    const manifest = input.buildAssetManifest;
    if (manifest.packageName && manifest.packageName !== expectedName) {
      issues.push({
        code: "package-identity-mismatch",
        message: `Build asset manifest packageName "${manifest.packageName}" does not match "${expectedName}"`,
      });
    }
    if (resolvedVersion && manifest.packageVersion && manifest.packageVersion !== resolvedVersion) {
      issues.push({
        code: "asset-manifest-version-mismatch",
        message: `Build asset manifest version "${manifest.packageVersion}" disagrees with "${resolvedVersion}"`,
      });
    }
    if (manifest.packageCommit && manifest.packageCommit !== proposed.commit) {
      issues.push({
        code: "asset-manifest-commit-mismatch",
        message: `Build asset manifest commit "${manifest.packageCommit}" disagrees with "${proposed.commit}"`,
      });
    }

    const expectedFiles = matchedRelease?.manifest?.files ?? input.expectedPackageFiles;
    if (expectedFiles) {
      for (const [relPath, expectedHash] of Object.entries(expectedFiles)) {
        const actualHash = manifest.files?.[relPath];
        if (!actualHash) {
          issues.push({
            code: "asset-manifest-missing-file",
            message: `Build asset manifest missing required design file "${relPath}"`,
          });
        } else if (actualHash !== expectedHash) {
          issues.push({
            code: "asset-manifest-mismatch",
            message: `Build asset manifest checksum mismatch for "${relPath}": expected ${expectedHash}, got ${actualHash}`,
          });
        }
      }
    }
  }

  // 7. Determine action (noop, rollback, update, reject) relative to current pin.
  /** @type {"update" | "noop" | "rollback" | "reject"} */
  let action = "update";
  let reason = `Validated ${mode} proposal for ${expectedName}@${resolvedVersion ?? proposed.commit.slice(0, 12)}`;

  if (input.current) {
    const sameCommit = Boolean(input.current.commit && input.current.commit === proposed.commit);
    const sameVersion = Boolean(input.current.version && resolvedVersion && input.current.version === resolvedVersion);
    if (sameCommit && (mode === "commit-pin" || sameVersion || !resolvedVersion)) {
      action = "noop";
      reason = "Proposed revision matches current consumer pin";
    } else if (mode === "release" && input.current.version && resolvedVersion) {
      const cmp = compareSemver(resolvedVersion, input.current.version);
      if (cmp === 0 && input.current.commit && input.current.commit !== proposed.commit) {
        if (!issues.some((i) => i.code === "moved-release-mapping")) {
          issues.push({
            code: "moved-release-mapping",
            message: `Current pin for ${resolvedVersion} (${input.current.commit}) disagrees with proposed release commit ${proposed.commit}`,
          });
        }
      } else if (cmp < 0) {
        if (proposed.allowRollback) {
          action = "rollback";
          reason = `Validated explicit rollback from ${input.current.version} to ${resolvedVersion}`;
        } else {
          issues.push({
            code: "downgrade-not-allowed",
            message: `Proposed version ${resolvedVersion} is older than current ${input.current.version}; set allowRollback: true for intentional rollback`,
          });
        }
      }
    }
  }

  const ok = issues.length === 0;
  if (!ok) {
    action = "reject";
    reason = issues.map((i) => `${i.code}: ${i.message}`).join("; ");
  }

  return {
    ok,
    action,
    mode,
    reason,
    resolved: {
      packageName: expectedName,
      repository: expectedRepo,
      version: resolvedVersion,
      tag: resolvedTag,
      commit: SHA40_PATTERN.test(proposed.commit ?? "") ? proposed.commit : null,
      specifier: proposed.specifier,
    },
    issues,
  };
}
