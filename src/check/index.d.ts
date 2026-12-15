import type { ProposalIssue, ReleaseMetadata, ReleaseRecord } from "./update-proposal.js";
export { selectNextDesignRelease, validateUpdateProposal } from "./update-proposal.js";
export type {
  ProposalIssue,
  ReleaseMetadata,
  ReleaseRecord,
  SelectNextReleaseInput,
  SelectNextReleaseResult,
  UpdateProposalInput,
  UpdateProposalResult,
} from "./update-proposal.js";

export declare const DESIGN_CHECK_CONTRACT_VERSION = 1;

export declare const PINNED_BROWSER: Readonly<{
  readonly name: "chromium";
  readonly channel: "chromium-headless-shell";
  readonly playwrightVersion: string;
  readonly chromiumRevision: string;
  readonly browserVersion: string;
}>;

export interface ViewportSpec {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly deviceScaleFactor: number;
  readonly hasTouch: boolean;
  readonly isMobile: boolean;
  readonly category: "desktop" | "phone" | "duo";
}

export declare const VIEWPORT_MATRIX: readonly ViewportSpec[];
export declare const PROFILES: readonly ["marketing", "app"];
export declare const CHECK_MODES: readonly ["light", "dark", "reduced-motion", "large-text", "rtl", "keyboard-focus"];
export declare const MAX_ALLOWED_PIXEL_DIFF_RATIO: number;
export declare const MAX_ALLOWED_CHANNEL_DELTA: number;
export declare const DEFAULT_SYNTHETIC_CLOCK_ISO: string;
export declare const DEFAULT_PACKAGE_ROOT: string;

export type DesignProfile = "marketing" | "app";
export type CheckMode = "light" | "dark" | "reduced-motion" | "large-text" | "rtl" | "keyboard-focus";

export interface AuditException {
  rule: string;
  pathGlob: string;
  reason: string;
  owner?: string;
}

export interface SnapshotSpec {
  id: string;
  viewport: string;
  mode: CheckMode;
  selector?: string;
  fullPage?: boolean;
}

export interface DesignCheckTargetInput {
  id: string;
  kind?: "static" | "react" | "vite";
  rootDir: string;
  entryPath?: string;
  profiles?: readonly DesignProfile[];
  viewports?: readonly (string | ViewportSpec)[];
  modes?: readonly CheckMode[];
  selector?: string;
  allowRootRelative?: boolean;
  snapshots?: readonly SnapshotSpec[];
}

export interface DesignCheckConfigInput {
  consumer: string;
  packageRoot?: string;
  targets?: readonly DesignCheckTargetInput[];
  sourceAudit?: {
    roots?: readonly string[];
    allowedVendoredDirs?: readonly string[];
    exceptions?: readonly AuditException[];
    allowRootRelative?: boolean;
  };
  visual?: {
    baselineDir?: string | null;
    artifactDir?: string | null;
    updateBaselines?: boolean;
    approvalReason?: string | null;
    maxPixelDiffRatio?: number;
    maxChannelDelta?: number;
    syntheticClockIso?: string;
    saveEvidence?: boolean;
    requireBaseline?: boolean;
  };
}

export interface SharedBrowserHandle {
  browser: unknown;
  info: { name: string; version: string; platform: string; pinnedVersion: string };
  close: () => Promise<void>;
}

export interface CheckFinding {
  rule: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
  line?: number;
  snippet?: string;
  target?: string;
  viewport?: string;
  mode?: string;
}

export interface VisualSnapshotOutcome {
  id: string;
  targetId: string;
  viewport: string;
  mode: string;
  status: "matched" | "updated" | "missing-baseline" | "diff" | "captured";
  diffPixels: number;
  totalPixels: number;
  diffRatio: number;
  maxObservedDelta: number;
  dimensionMismatch: boolean;
  sha256: string;
  expectedBuffer?: Buffer;
  actualBuffer: Buffer;
  diffBuffer?: Buffer | null;
  baselinePath?: string;
}

export interface DesignCheckReport {
  ok: boolean;
  contractVersion: number;
  consumer: string;
  browser?: { name: string; version: string; platform: string; pinnedVersion?: string };
  sourceAudit: {
    ok: boolean;
    scannedFiles: number;
    findings: CheckFinding[];
    appliedExceptions: Array<{ rule: string; file: string; reason: string; owner?: string }>;
  };
  browserAudit?: {
    ok: boolean;
    browser: { name: string; version: string; platform: string; pinnedVersion?: string };
    findings: CheckFinding[];
    matrixResults: Array<{
      targetId: string;
      profile: string;
      viewport: string;
      mode: string;
      ok: boolean;
      findings: CheckFinding[];
    }>;
    visualResults: VisualSnapshotOutcome[];
  };
  artifacts?: {
    reportJsonPath: string;
    reportHtmlPath: string;
    diffFiles: string[];
    captureFiles: string[];
  };
}

export declare function resolveViewport(viewportRef: string | ViewportSpec): ViewportSpec;
export declare function validateDesignCheckConfig(rawConfig: DesignCheckConfigInput): Record<string, unknown>;
export declare function defineDesignCheckConfig(config: DesignCheckConfigInput): Record<string, unknown>;
export declare function decodePng(buffer: Buffer): { width: number; height: number; rgba: Uint8Array };
export declare function encodePng(image: { width: number; height: number; rgba: Uint8Array }): Buffer;
export declare function diffPng(
  expectedBuffer: Buffer,
  actualBuffer: Buffer,
  options?: { maxChannelDelta?: number; maxPixelDiffRatio?: number },
): {
  match: boolean;
  width: number;
  height: number;
  dimensionMismatch: boolean;
  totalPixels: number;
  diffPixels: number;
  diffRatio: number;
  maxObservedDelta: number;
  boundingBox: { x: number; y: number; width: number; height: number } | null;
  diffPngBuffer: Buffer | null;
};
export declare function contrastRatioCss(fgColor: string, bgColor: string): number | null;
export declare function loadPackageSpec(packageRoot: string): Record<string, unknown>;
export declare function runSourceAudit(config: Record<string, unknown>): DesignCheckReport["sourceAudit"];
export declare function launchPinnedBrowser(options?: {
  cwd?: string;
  playwright?: unknown;
}): Promise<SharedBrowserHandle>;
export declare function runBrowserAudit(
  config: Record<string, unknown>,
  options?: { sharedBrowser?: SharedBrowserHandle; cwd?: string; playwright?: unknown; skipMatrix?: boolean },
): Promise<NonNullable<DesignCheckReport["browserAudit"]>>;
export declare function writeReviewArtifacts(
  report: Omit<DesignCheckReport, "artifacts">,
  artifactDir: string,
  options?: { saveEvidence?: boolean },
): NonNullable<DesignCheckReport["artifacts"]>;
export declare function runDesignChecks(
  rawConfig: DesignCheckConfigInput,
  options?: {
    sharedBrowser?: SharedBrowserHandle;
    cwd?: string;
    playwright?: unknown;
    skipBrowser?: boolean;
    skipMatrix?: boolean;
  },
): Promise<DesignCheckReport>;
