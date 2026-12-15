export interface ReleaseRecord {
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

export interface ReleaseMetadata {
  releases: readonly ReleaseRecord[];
  knownTagMappings?: Record<string, string>;
}

export interface ProposalIssue {
  code: string;
  message: string;
}

export interface UpdateProposalInput {
  mode?: "release" | "commit-pin";
  packageIdentity?: {
    name?: string;
    repository?: string;
    tagPrefix?: string;
  };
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
  releaseMetadata?: ReleaseMetadata;
  consumerPackageJson?: Record<string, unknown> | readonly Record<string, unknown>[];
  lockfile?: string | Record<string, unknown>;
  buildAssetManifest?: {
    packageName?: string;
    packageVersion?: string;
    packageCommit?: string;
    files: Record<string, string>;
  };
  expectedPackageFiles?: Record<string, string>;
}

export interface UpdateProposalResult {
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
}

export interface SelectNextReleaseInput {
  current?: { version?: string; commit?: string };
  releaseMetadata: ReleaseMetadata;
  allowPrerelease?: boolean;
  packageIdentity?: { name?: string; repository?: string; tagPrefix?: string };
}

export interface SelectNextReleaseResult {
  ok: boolean;
  action: "propose" | "noop" | "reject";
  reason: string;
  selected: ReleaseRecord | null;
  issues: ProposalIssue[];
}

export declare function validateUpdateProposal(input: UpdateProposalInput): UpdateProposalResult;
export declare function selectNextDesignRelease(input: SelectNextReleaseInput): SelectNextReleaseResult;
