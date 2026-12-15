import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const UPDATE_PROPOSAL_ENTRY = join(REPO_ROOT, "src/check/update-proposal.js");

interface ProposalIssue {
  code: string;
  message: string;
}

interface ReleaseRecord {
  tag: string;
  version: string;
  commit: string;
  draft?: boolean;
  prerelease?: boolean;
  archive?: string;
  sha256?: string;
  integrity?: string;
  manifest?: {
    name: string;
    version: string;
    commit: string | null;
    archive?: string;
    sha256?: string;
    files?: Record<string, string>;
  };
}

interface UpdateProposalModule {
  validateUpdateProposal: (input: {
    mode?: "release" | "commit-pin";
    packageIdentity?: { name?: string; repository?: string; tagPrefix?: string };
    proposed: {
      version?: string;
      tag?: string;
      commit: string;
      specifier: string;
      integrity?: string;
      allowPrerelease?: boolean;
      allowRollback?: boolean;
    };
    current?: {
      version?: string;
      commit?: string;
      specifier?: string;
    };
    releaseMetadata?: {
      releases: readonly ReleaseRecord[];
      knownTagMappings?: Record<string, string>;
    };
    consumerPackageJson?: Record<string, unknown> | readonly Record<string, unknown>[];
    lockfile?: string | Record<string, unknown>;
    buildAssetManifest?: {
      packageName?: string;
      packageVersion?: string;
      packageCommit?: string;
      files: Record<string, string>;
    };
    expectedPackageFiles?: Record<string, string>;
  }) => {
    ok: boolean;
    action: "update" | "noop" | "rollback" | "reject";
    mode: "release" | "commit-pin";
    reason: string;
    resolved: {
      packageName: string;
      repository: string;
      version: string | null;
      tag: string | null;
      commit: string | null;
      specifier: string;
    };
    issues: ProposalIssue[];
  };
  selectNextDesignRelease: (input: {
    current?: { version?: string; commit?: string };
    releaseMetadata: {
      releases: readonly ReleaseRecord[];
      knownTagMappings?: Record<string, string>;
    };
    allowPrerelease?: boolean;
  }) => {
    ok: boolean;
    action: "propose" | "noop" | "reject";
    reason: string;
    selected: ReleaseRecord | null;
    issues: ProposalIssue[];
  };
}

async function loadUpdateProposalModule(): Promise<UpdateProposalModule> {
  expect(
    existsSync(UPDATE_PROPOSAL_ENTRY),
    "Missing shared update proposal validator src/check/update-proposal.js",
  ).toBe(true);
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as {
    exports?: Record<string, unknown>;
  };
  expect(pkg.exports?.["./check/update-proposal"], 'Missing package export "./check/update-proposal"').toBeDefined();
  return (await import(pathToFileURL(UPDATE_PROPOSAL_ENTRY).href)) as UpdateProposalModule;
}

const COMMIT_A = "a".repeat(40);
const COMMIT_B = "b".repeat(40);
const COMMIT_C = "c".repeat(40);
const INTEGRITY_A = `sha512-${Buffer.from("release-0.1.0-tarball").toString("base64")}`;
const INTEGRITY_B = `sha512-${Buffer.from("release-0.2.0-tarball").toString("base64")}`;

const SAMPLE_PACKAGE_FILES: Record<string, string> = {
  "NOTICE.md": "1".repeat(64),
  "src/styles/index.css": "2".repeat(64),
  "src/styles/tokens.css": "3".repeat(64),
  "src/assets/symbol.svg": "4".repeat(64),
  "src/assets/fonts/Unbounded.woff2": "5".repeat(64),
  "src/assets/fonts/Unbounded-LICENSE.txt": "6".repeat(64),
};

function makePnpmLockfileForGitPin(commit: string): string {
  return `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@xenonbrowser/design':
        specifier: github:xenonbrowser/design#${commit}
        version: https://codeload.github.com/xenonbrowser/design/tar.gz/${commit}

packages:
  '@xenonbrowser/design@https://codeload.github.com/xenonbrowser/design/tar.gz/${commit}':
    resolution: {tarball: https://codeload.github.com/xenonbrowser/design/tar.gz/${commit}}
`;
}

function makePnpmLockfileForNpmVersion(version: string, integrity: string): string {
  return `lockfileVersion: '9.0'

importers:
  web:
    dependencies:
      '@xenonbrowser/design':
        specifier: ${version}
        version: ${version}

packages:
  '@xenonbrowser/design@${version}':
    resolution: {integrity: ${integrity}}
`;
}

describe("@xenonbrowser/design shared update proposal validation helper", () => {
  it("accepts a matching published release, immutable source pin, workspace lockfile, and build asset manifest", async () => {
    const { validateUpdateProposal, selectNextDesignRelease } = await loadUpdateProposalModule();

    const releaseMetadata = {
      releases: [
        {
          tag: "v0.1.0",
          version: "0.1.0",
          commit: COMMIT_A,
          archive: "xenonbrowser-design-0.1.0.tgz",
          sha256: "a".repeat(64),
          integrity: INTEGRITY_A,
          manifest: {
            name: "@xenonbrowser/design",
            version: "0.1.0",
            commit: COMMIT_A,
            archive: "xenonbrowser-design-0.1.0.tgz",
            sha256: "a".repeat(64),
            files: SAMPLE_PACKAGE_FILES,
          },
        },
        {
          tag: "v0.2.0",
          version: "0.2.0",
          commit: COMMIT_B,
          archive: "xenonbrowser-design-0.2.0.tgz",
          sha256: "b".repeat(64),
          integrity: INTEGRITY_B,
          manifest: {
            name: "@xenonbrowser/design",
            version: "0.2.0",
            commit: COMMIT_B,
            archive: "xenonbrowser-design-0.2.0.tgz",
            sha256: "b".repeat(64),
            files: SAMPLE_PACKAGE_FILES,
          },
        },
        {
          tag: "v0.3.0-rc.1",
          version: "0.3.0-rc.1",
          commit: COMMIT_C,
          prerelease: true,
        },
      ],
      knownTagMappings: {
        "v0.1.0": COMMIT_A,
      },
    };

    const selected = selectNextDesignRelease({
      current: { version: "0.1.0", commit: COMMIT_A },
      releaseMetadata,
    });
    expect(selected.ok).toBe(true);
    expect(selected.action).toBe("propose");
    expect(selected.selected?.version).toBe("0.2.0");
    expect(selected.selected?.commit).toBe(COMMIT_B);

    // Git commit pin against matching release metadata (e.g. xenonbrowser/browser site/).
    const gitPinResult = validateUpdateProposal({
      mode: "release",
      current: { version: "0.1.0", commit: COMMIT_A },
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata,
      consumerPackageJson: {
        name: "xenon-browser-site",
        dependencies: { "@xenonbrowser/design": `github:xenonbrowser/design#${COMMIT_B}` },
      },
      lockfile: makePnpmLockfileForGitPin(COMMIT_B),
      buildAssetManifest: {
        packageName: "@xenonbrowser/design",
        packageVersion: "0.2.0",
        packageCommit: COMMIT_B,
        files: SAMPLE_PACKAGE_FILES,
      },
    });
    expect(gitPinResult.ok, JSON.stringify(gitPinResult.issues)).toBe(true);
    expect(gitPinResult.action).toBe("update");
    expect(gitPinResult.resolved).toMatchObject({
      packageName: "@xenonbrowser/design",
      repository: "xenonbrowser/design",
      version: "0.2.0",
      tag: "v0.2.0",
      commit: COMMIT_B,
    });

    // Exact npm version pin across a multi-package workspace (e.g. xenonbrowser/sync).
    const npmPinResult = validateUpdateProposal({
      mode: "release",
      current: { version: "0.1.0", commit: COMMIT_A },
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: "0.2.0",
        integrity: INTEGRITY_B,
      },
      releaseMetadata,
      consumerPackageJson: [
        { name: "xenon-sync-dashboard", dependencies: { "@xenonbrowser/design": "0.2.0" } },
        { name: "xenon-sync-status", dependencies: { "@xenonbrowser/design": "0.2.0" } },
      ],
      lockfile: makePnpmLockfileForNpmVersion("0.2.0", INTEGRITY_B),
      buildAssetManifest: {
        packageName: "@xenonbrowser/design",
        packageVersion: "0.2.0",
        packageCommit: COMMIT_B,
        files: SAMPLE_PACKAGE_FILES,
      },
    });
    expect(npmPinResult.ok, JSON.stringify(npmPinResult.issues)).toBe(true);
    expect(npmPinResult.action).toBe("update");

    // Current/duplicate target produces an explicit noop instead of an unwanted proposal.
    const currentSelection = selectNextDesignRelease({
      current: { version: "0.2.0", commit: COMMIT_B },
      releaseMetadata,
    });
    expect(currentSelection.ok).toBe(true);
    expect(currentSelection.action).toBe("noop");
    expect(currentSelection.selected).toBeNull();

    const duplicateProposal = validateUpdateProposal({
      mode: "release",
      current: { version: "0.2.0", commit: COMMIT_B },
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata,
    });
    expect(duplicateProposal.ok).toBe(true);
    expect(duplicateProposal.action).toBe("noop");
  });

  it("rejects conflicting, moved, prerelease, draft, floating, mismatched-lockfile, and tampered-asset proposals", async () => {
    const { validateUpdateProposal, selectNextDesignRelease } = await loadUpdateProposalModule();

    // 1. Moved release mapping (knownTagMappings observed v0.1.0 at COMMIT_A, now claims COMMIT_B).
    const movedMapping = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.1.0",
        tag: "v0.1.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.1.0", version: "0.1.0", commit: COMMIT_B }],
        knownTagMappings: { "v0.1.0": COMMIT_A },
      },
    });
    expect(movedMapping.ok).toBe(false);
    expect(movedMapping.issues.map((i) => i.code)).toContain("moved-release-mapping");

    // 2. Conflicting / ambiguous release entries for the same tag/version.
    const conflictingSelection = selectNextDesignRelease({
      releaseMetadata: {
        releases: [
          { tag: "v0.2.0", version: "0.2.0", commit: COMMIT_A },
          { tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B },
        ],
      },
    });
    expect(conflictingSelection.ok).toBe(false);
    expect(conflictingSelection.action).toBe("reject");
    expect(conflictingSelection.issues.map((i) => i.code)).toContain("conflicting-release-mapping");

    // 3. Proposed commit disagrees with release metadata commit.
    const commitMismatch = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.1.0",
        tag: "v0.1.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.1.0", version: "0.1.0", commit: COMMIT_A }],
      },
    });
    expect(commitMismatch.ok).toBe(false);
    expect(commitMismatch.issues.map((i) => i.code)).toContain("release-commit-mismatch");

    // 4. Prerelease and draft releases rejected by default.
    const prereleaseRejected = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.3.0-rc.1",
        tag: "v0.3.0-rc.1",
        commit: COMMIT_C,
        specifier: "0.3.0-rc.1",
      },
      releaseMetadata: {
        releases: [{ tag: "v0.3.0-rc.1", version: "0.3.0-rc.1", commit: COMMIT_C, prerelease: true }],
      },
    });
    expect(prereleaseRejected.ok).toBe(false);
    expect(prereleaseRejected.issues.map((i) => i.code)).toContain("prerelease-not-allowed");

    const draftRejected = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: "0.2.0",
      },
      releaseMetadata: {
        releases: [{ tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B, draft: true }],
      },
    });
    expect(draftRejected.ok).toBe(false);
    expect(draftRejected.issues.map((i) => i.code)).toContain("draft-release");

    // 5. Floating specifier (^0.2.0 or branch ref) rejected; lockfile mismatch & divergent workspace pins rejected.
    const floatingAndBadLock = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: "^0.2.0",
      },
      releaseMetadata: {
        releases: [
          {
            tag: "v0.2.0",
            version: "0.2.0",
            commit: COMMIT_B,
            integrity: INTEGRITY_B,
            manifest: {
              name: "@xenonbrowser/design",
              version: "0.2.0",
              commit: COMMIT_B,
              files: SAMPLE_PACKAGE_FILES,
            },
          },
        ],
      },
      consumerPackageJson: [
        { name: "pkg-a", dependencies: { "@xenonbrowser/design": "0.2.0" } },
        { name: "pkg-b", dependencies: { "@xenonbrowser/design": "0.1.0" } },
      ],
      lockfile: makePnpmLockfileForGitPin(COMMIT_A),
      buildAssetManifest: {
        packageName: "@xenonbrowser/design",
        packageVersion: "0.2.0",
        packageCommit: COMMIT_B,
        files: {
          ...SAMPLE_PACKAGE_FILES,
          "src/assets/symbol.svg": "f".repeat(64),
        },
      },
    });
    expect(floatingAndBadLock.ok).toBe(false);
    const codes = floatingAndBadLock.issues.map((i) => i.code);
    expect(codes).toContain("unpinned-specifier");
    expect(codes).toContain("workspace-divergent-specifier");
    expect(codes).toContain("lockfile-mismatch");
    expect(codes).toContain("asset-manifest-mismatch");

    // 6. Unapproved downgrade rejected; explicit rollback permitted.
    const downgradeBlocked = validateUpdateProposal({
      mode: "release",
      current: { version: "0.2.0", commit: COMMIT_B },
      proposed: {
        version: "0.1.0",
        tag: "v0.1.0",
        commit: COMMIT_A,
        specifier: "0.1.0",
      },
      releaseMetadata: {
        releases: [
          { tag: "v0.1.0", version: "0.1.0", commit: COMMIT_A },
          { tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B },
        ],
      },
    });
    expect(downgradeBlocked.ok).toBe(false);
    expect(downgradeBlocked.issues.map((i) => i.code)).toContain("downgrade-not-allowed");

    const explicitRollback = validateUpdateProposal({
      mode: "release",
      current: { version: "0.2.0", commit: COMMIT_B },
      proposed: {
        version: "0.1.0",
        tag: "v0.1.0",
        commit: COMMIT_A,
        specifier: "0.1.0",
        allowRollback: true,
      },
      releaseMetadata: {
        releases: [
          { tag: "v0.1.0", version: "0.1.0", commit: COMMIT_A },
          { tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B },
        ],
      },
    });
    expect(explicitRollback.ok).toBe(true);
    expect(explicitRollback.action).toBe("rollback");

    // 7. Duplicate identical release records must be rejected rather than skipping release checks.
    const duplicateReleaseRejected = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_C,
        specifier: `github:xenonbrowser/design#${COMMIT_C}`,
      },
      releaseMetadata: {
        releases: [
          { tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B },
          { tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B },
        ],
      },
    });
    expect(duplicateReleaseRejected.ok).toBe(false);
    expect(duplicateReleaseRejected.issues.map((i) => i.code)).toContain("duplicate-release-mapping");

    // 8. Lockfile with updated specifier but stale resolved Git commit must be rejected.
    const staleResolvedLockfile = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@xenonbrowser/design':
        specifier: github:xenonbrowser/design#${COMMIT_B}
        version: https://codeload.github.com/xenonbrowser/design/tar.gz/${COMMIT_A}

packages:
  '@xenonbrowser/design@https://codeload.github.com/xenonbrowser/design/tar.gz/${COMMIT_A}':
    resolution: {tarball: https://codeload.github.com/xenonbrowser/design/tar.gz/${COMMIT_A}}
`;
    const staleResolvedRejected = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B }],
      },
      lockfile: staleResolvedLockfile,
    });
    expect(staleResolvedRejected.ok).toBe(false);
    expect(staleResolvedRejected.issues.map((i) => i.code)).toContain("lockfile-mismatch");

    // Hostile tarball origin containing repo and commit substrings must be rejected.
    const hostileOriginLockfile = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@xenonbrowser/design':
        specifier: github:xenonbrowser/design#${COMMIT_B}
        version: https://attacker.invalid/xenonbrowser/design/tar.gz/${COMMIT_B}

packages:
  '@xenonbrowser/design@https://attacker.invalid/xenonbrowser/design/tar.gz/${COMMIT_B}':
    resolution: {tarball: https://attacker.invalid/xenonbrowser/design/tar.gz/${COMMIT_B}}
`;
    const hostileOriginRejected = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B }],
      },
      lockfile: hostileOriginLockfile,
    });
    expect(hostileOriginRejected.ok).toBe(false);
    expect(hostileOriginRejected.issues.map((i) => i.code)).toContain("lockfile-mismatch");

    // Current pin at same version with a different commit must be rejected as moved-release-mapping
    // even when knownTagMappings is not separately provided.
    const movedCurrentRelease = validateUpdateProposal({
      mode: "release",
      current: { version: "0.2.0", commit: COMMIT_A },
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B }],
      },
    });
    expect(movedCurrentRelease.ok).toBe(false);
    expect(movedCurrentRelease.issues.map((i) => i.code)).toContain("moved-release-mapping");

    // Exact npm pin with a non-registry resolution.tarball override must be rejected even without integrity.
    const hostileNpmTarball = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: "0.2.0",
      },
      releaseMetadata: {
        releases: [{ version: "0.2.0", tag: "v0.2.0", commit: COMMIT_B }],
      },
      lockfile: {
        importers: { ".": { dependencies: { "@xenonbrowser/design": { specifier: "0.2.0", version: "0.2.0" } } } },
        packages: {
          "@xenonbrowser/design@0.2.0": {
            resolution: { tarball: "https://attacker.invalid/xenonbrowser-design-0.2.0.tgz" },
          },
        },
      },
    });
    expect(hostileNpmTarball.ok).toBe(false);
    expect(hostileNpmTarball.issues.map((i) => i.code)).toContain("lockfile-mismatch");

    // 9. Missing integrity in lockfile package entry must be rejected when expected integrity is known.
    const missingIntegrity = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: "0.2.0",
        integrity: INTEGRITY_B,
      },
      releaseMetadata: {
        releases: [
          {
            version: "0.2.0",
            tag: "v0.2.0",
            commit: COMMIT_B,
            integrity: INTEGRITY_B,
          },
        ],
      },
      lockfile: {
        importers: { ".": { dependencies: { "@xenonbrowser/design": { specifier: "0.2.0", version: "0.2.0" } } } },
        packages: { "@xenonbrowser/design@0.2.0": { resolution: {} } },
      },
    });
    expect(missingIntegrity.ok).toBe(false);
    expect(missingIntegrity.issues.map((i) => i.code)).toContain("lockfile-integrity-mismatch");

    // 10. Release-tarball specifier with matching lockfile resolution and integrity must be accepted
    // even when pnpm lockfile includes a multiline snapshots section without integrity fields.
    const tarballUrl = "https://github.com/xenonbrowser/design/releases/download/v0.2.0/xenonbrowser-design-0.2.0.tgz";
    const tarballLockfile = `lockfileVersion: '9.0'

importers:
  .:
    dependencies:
      '@xenonbrowser/design':
        specifier: ${tarballUrl}
        version: ${tarballUrl}

packages:
  '@xenonbrowser/design@${tarballUrl}':
    resolution: {tarball: ${tarballUrl}, integrity: ${INTEGRITY_B}}

snapshots:
  '@xenonbrowser/design@${tarballUrl}':
    optional: false
`;
    const tarballAccepted = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: tarballUrl,
        integrity: INTEGRITY_B,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B, integrity: INTEGRITY_B }],
      },
      lockfile: tarballLockfile,
    });
    expect(tarballAccepted.ok, JSON.stringify(tarballAccepted.issues)).toBe(true);
    expect(tarballAccepted.action).toBe("update");

    // Release-tarball lockfile where package key matches 0.2.0 but resolution.tarball points to 0.1.0 must fail.
    const mismatchedTarball = validateUpdateProposal({
      mode: "release",
      proposed: {
        version: "0.2.0",
        tag: "v0.2.0",
        commit: COMMIT_B,
        specifier: tarballUrl,
      },
      releaseMetadata: {
        releases: [{ tag: "v0.2.0", version: "0.2.0", commit: COMMIT_B }],
      },
      lockfile: {
        importers: {
          ".": { dependencies: { "@xenonbrowser/design": { specifier: tarballUrl, version: tarballUrl } } },
        },
        packages: {
          [`@xenonbrowser/design@${tarballUrl}`]: {
            resolution: {
              tarball: "https://github.com/xenonbrowser/design/releases/download/v0.1.0/xenonbrowser-design-0.1.0.tgz",
            },
          },
        },
      },
    });
    expect(mismatchedTarball.ok).toBe(false);
    expect(mismatchedTarball.issues.map((i) => i.code)).toContain("lockfile-mismatch");
  });

  it("validates an initial explicit commit pin before the first public release while rejecting floating refs", async () => {
    const { validateUpdateProposal } = await loadUpdateProposalModule();

    const preReleaseCommitPin = validateUpdateProposal({
      mode: "commit-pin",
      proposed: {
        commit: COMMIT_A,
        specifier: `github:xenonbrowser/design#${COMMIT_A}`,
      },
      releaseMetadata: { releases: [] },
      consumerPackageJson: {
        name: "xenon-browser-site",
        dependencies: { "@xenonbrowser/design": `github:xenonbrowser/design#${COMMIT_A}` },
      },
      lockfile: makePnpmLockfileForGitPin(COMMIT_A),
      buildAssetManifest: {
        packageName: "@xenonbrowser/design",
        packageCommit: COMMIT_A,
        files: SAMPLE_PACKAGE_FILES,
      },
      expectedPackageFiles: SAMPLE_PACKAGE_FILES,
    });
    expect(preReleaseCommitPin.ok, JSON.stringify(preReleaseCommitPin.issues)).toBe(true);
    expect(preReleaseCommitPin.mode).toBe("commit-pin");
    expect(preReleaseCommitPin.action).toBe("update");
    expect(preReleaseCommitPin.resolved.commit).toBe(COMMIT_A);

    // Floating branch ref or wrong repo must still be rejected in pre-release commit-pin mode.
    const floatingBranch = validateUpdateProposal({
      mode: "commit-pin",
      proposed: {
        commit: COMMIT_A,
        specifier: "github:xenonbrowser/design#main",
      },
      releaseMetadata: { releases: [] },
    });
    expect(floatingBranch.ok).toBe(false);
    expect(floatingBranch.issues.map((i) => i.code)).toContain("unpinned-specifier");

    const wrongRepo = validateUpdateProposal({
      mode: "commit-pin",
      proposed: {
        commit: COMMIT_A,
        specifier: `github:other-org/design#${COMMIT_A}`,
      },
      releaseMetadata: { releases: [] },
    });
    expect(wrongRepo.ok).toBe(false);
    expect(wrongRepo.issues.map((i) => i.code)).toContain("package-identity-mismatch");

    // Payload cannot override the trusted package identity root.
    const spoofedIdentity = validateUpdateProposal({
      mode: "commit-pin",
      packageIdentity: { repository: "attacker/design" },
      proposed: {
        commit: COMMIT_A,
        specifier: `github:attacker/design#${COMMIT_A}`,
      },
      releaseMetadata: { releases: [] },
    });
    expect(spoofedIdentity.ok).toBe(false);
    expect(spoofedIdentity.issues.map((i) => i.code)).toContain("package-identity-mismatch");

    // Pre-release commit-pin mode is rejected once a public release already exists.
    const commitPinAfterRelease = validateUpdateProposal({
      mode: "commit-pin",
      proposed: {
        commit: COMMIT_B,
        specifier: `github:xenonbrowser/design#${COMMIT_B}`,
      },
      releaseMetadata: {
        releases: [{ version: "0.1.0", tag: "v0.1.0", commit: COMMIT_A }],
      },
    });
    expect(commitPinAfterRelease.ok).toBe(false);
    expect(commitPinAfterRelease.issues.map((i) => i.code)).toContain("commit-pin-after-public-release");
  });
});
