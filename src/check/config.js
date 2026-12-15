import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DESIGN_CHECK_CONTRACT_VERSION = 1;

export const PINNED_BROWSER = Object.freeze({
  name: "chromium",
  channel: "chromium-headless-shell",
  playwrightVersion: "1.64.1",
  chromiumRevision: "1248",
  browserVersion: "156.0.8078.4",
});

/**
 * Deterministic desktop, phone, and iPhone Duo viewport matrix.
 * Exercises container max width (70rem), marketing burst (62rem),
 * application sidebar collapse (48rem), narrow phone header/grid (34rem),
 * short landscape height (28rem), WCAG 320px reflow, and coarse pointer targets.
 */
export const VIEWPORT_MATRIX = Object.freeze([
  Object.freeze({
    id: "desktop",
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    hasTouch: false,
    isMobile: false,
    category: /** @type {const} */ ("desktop"),
  }),
  Object.freeze({
    id: "phone-compact-portrait",
    width: 320,
    height: 568,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("phone"),
  }),
  Object.freeze({
    id: "phone-portrait",
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("phone"),
  }),
  Object.freeze({
    id: "phone-landscape",
    width: 844,
    height: 390,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("phone"),
  }),
  Object.freeze({
    id: "duo-cover-portrait",
    width: 375,
    height: 620,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("duo"),
  }),
  Object.freeze({
    id: "duo-cover-landscape",
    width: 620,
    height: 375,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("duo"),
  }),
  Object.freeze({
    id: "duo-unfolded-portrait",
    width: 744,
    height: 960,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("duo"),
  }),
  Object.freeze({
    id: "duo-unfolded-landscape",
    width: 960,
    height: 744,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    category: /** @type {const} */ ("duo"),
  }),
]);

export const PROFILES = Object.freeze([/** @type {const} */ ("marketing"), /** @type {const} */ ("app")]);

export const CHECK_MODES = Object.freeze([
  /** @type {const} */ ("light"),
  /** @type {const} */ ("dark"),
  /** @type {const} */ ("reduced-motion"),
  /** @type {const} */ ("large-text"),
  /** @type {const} */ ("rtl"),
  /** @type {const} */ ("keyboard-focus"),
]);

export const MAX_ALLOWED_PIXEL_DIFF_RATIO = 0.005;
export const MAX_ALLOWED_CHANNEL_DELTA = 4;
export const DEFAULT_SYNTHETIC_CLOCK_ISO = "2026-01-15T12:00:00.000Z";

export const DEFAULT_PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** @type {Map<string, ViewportSpec>} */
const VIEWPORT_BY_ID = new Map(VIEWPORT_MATRIX.map((v) => [v.id, v]));
const PROFILE_SET = new Set(PROFILES);
const MODE_SET = new Set(CHECK_MODES);

/**
 * @typedef {{
 *   readonly id: string;
 *   readonly width: number;
 *   readonly height: number;
 *   readonly deviceScaleFactor: number;
 *   readonly hasTouch: boolean;
 *   readonly isMobile: boolean;
 *   readonly category: "desktop" | "phone" | "duo";
 * }} ViewportSpec
 * @typedef {"marketing" | "app"} DesignProfile
 * @typedef {"light" | "dark" | "reduced-motion" | "large-text" | "rtl" | "keyboard-focus"} CheckMode
 *
 * @typedef {{
 *   rule: string;
 *   pathGlob: string;
 *   reason: string;
 *   owner?: string;
 * }} AuditException
 *
 * @typedef {{
 *   id: string;
 *   viewport: string;
 *   mode: CheckMode;
 *   selector?: string;
 *   fullPage?: boolean;
 * }} SnapshotSpec
 *
 * @typedef {{
 *   id: string;
 *   kind: "static" | "react" | "vite";
 *   rootDir: string;
 *   entryPath: string;
 *   profiles: DesignProfile[];
 *   viewports: ViewportSpec[];
 *   modes: CheckMode[];
 *   selector: string;
 *   allowRootRelative: boolean;
 *   snapshots: SnapshotSpec[];
 * }} NormalizedTarget
 *
 * @typedef {{
 *   consumer: string;
 *   packageRoot: string;
 *   targets: NormalizedTarget[];
 *   sourceAudit: {
 *     roots: string[];
 *     allowedVendoredDirs: string[];
 *     exceptions: AuditException[];
 *     allowRootRelative: boolean;
 *   };
 *   visual: {
 *     baselineDir: string | null;
 *     artifactDir: string | null;
 *     updateBaselines: boolean;
 *     approvalReason: string | null;
 *     maxPixelDiffRatio: number;
 *     maxChannelDelta: number;
 *     syntheticClockIso: string;
 *     saveEvidence: boolean;
 *     requireBaseline: boolean;
 *   };
 * }} NormalizedDesignCheckConfig
 */

/**
 * @param {string | ViewportSpec} viewportRef
 * @returns {ViewportSpec}
 */
export function resolveViewport(viewportRef) {
  if (typeof viewportRef === "string") {
    const found = VIEWPORT_BY_ID.get(viewportRef);
    if (!found) {
      throw new Error(`Unknown viewport "${viewportRef}". Expected one of: ${[...VIEWPORT_BY_ID.keys()].join(", ")}`);
    }
    return found;
  }
  if (
    !viewportRef ||
    typeof viewportRef.id !== "string" ||
    typeof viewportRef.width !== "number" ||
    typeof viewportRef.height !== "number" ||
    viewportRef.width <= 0 ||
    viewportRef.height <= 0
  ) {
    throw new Error("Invalid custom viewport descriptor");
  }
  return Object.freeze({
    id: viewportRef.id,
    width: viewportRef.width,
    height: viewportRef.height,
    deviceScaleFactor: viewportRef.deviceScaleFactor ?? 1,
    hasTouch: Boolean(viewportRef.hasTouch),
    isMobile: Boolean(viewportRef.isMobile),
    category: viewportRef.category ?? "desktop",
  });
}

/**
 * Check whether the current process is executing in a CI environment.
 *
 * @returns {boolean}
 */
export function isCiEnvironment() {
  return process.env.CI === "true" || process.env.CI === "1";
}

/**
 * Validate and normalize a consumer or package design-check configuration.
 *
 * @param {Record<string, any>} rawConfig
 * @returns {NormalizedDesignCheckConfig}
 */
export function validateDesignCheckConfig(rawConfig) {
  if (!rawConfig || typeof rawConfig !== "object") {
    throw new Error("Design check config must be an object");
  }
  if (typeof rawConfig.consumer !== "string" || rawConfig.consumer.trim().length === 0) {
    throw new Error("Design check config requires a non-empty consumer name");
  }

  const packageRoot = typeof rawConfig.packageRoot === "string" ? resolve(rawConfig.packageRoot) : DEFAULT_PACKAGE_ROOT;

  const rawTargets = Array.isArray(rawConfig.targets) ? rawConfig.targets : [];
  /** @type {NormalizedTarget[]} */
  const targets = [];
  const seenTargetIds = new Set();
  const seenSnapshotIds = new Set();

  for (const rawTarget of rawTargets) {
    if (!rawTarget || typeof rawTarget !== "object") {
      throw new Error("Each target must be an object");
    }
    if (typeof rawTarget.id !== "string" || rawTarget.id.trim().length === 0) {
      throw new Error("Each target requires a non-empty id");
    }
    if (seenTargetIds.has(rawTarget.id)) {
      throw new Error(`Duplicate target id: ${rawTarget.id}`);
    }
    seenTargetIds.add(rawTarget.id);

    const kind = rawTarget.kind ?? "static";
    if (kind !== "static" && kind !== "react" && kind !== "vite") {
      throw new Error(`Target "${rawTarget.id}" has unsupported kind "${String(kind)}"`);
    }
    if (typeof rawTarget.rootDir !== "string" || rawTarget.rootDir.trim().length === 0) {
      throw new Error(`Target "${rawTarget.id}" requires rootDir`);
    }
    const entryPath = typeof rawTarget.entryPath === "string" ? rawTarget.entryPath : "index.html";

    const rawProfiles =
      Array.isArray(rawTarget.profiles) && rawTarget.profiles.length > 0 ? rawTarget.profiles : [...PROFILES];
    /** @type {DesignProfile[]} */
    const profiles = [];
    for (const p of rawProfiles) {
      if (!PROFILE_SET.has(p)) {
        throw new Error(`Target "${rawTarget.id}" has unknown profile "${String(p)}"`);
      }
      profiles.push(p);
    }

    const rawViewports =
      Array.isArray(rawTarget.viewports) && rawTarget.viewports.length > 0 ? rawTarget.viewports : [...VIEWPORT_MATRIX];
    const viewports = rawViewports.map(resolveViewport);
    const targetViewportIds = new Set();
    for (const vp of viewports) {
      if (targetViewportIds.has(vp.id)) {
        throw new Error(`Target "${rawTarget.id}" declares duplicate viewport id "${vp.id}"`);
      }
      targetViewportIds.add(vp.id);
    }

    const rawModes = Array.isArray(rawTarget.modes) && rawTarget.modes.length > 0 ? rawTarget.modes : [...CHECK_MODES];
    /** @type {CheckMode[]} */
    const modes = [];
    for (const m of rawModes) {
      if (!MODE_SET.has(m)) {
        throw new Error(`Target "${rawTarget.id}" has unknown mode "${String(m)}"`);
      }
      modes.push(m);
    }

    const rawSnapshots = Array.isArray(rawTarget.snapshots) ? rawTarget.snapshots : [];
    /** @type {SnapshotSpec[]} */
    const snapshots = [];
    for (const snap of rawSnapshots) {
      if (!snap || typeof snap.id !== "string" || snap.id.trim().length === 0) {
        throw new Error(`Target "${rawTarget.id}" has snapshot missing id`);
      }
      const snapId = snap.id.trim();
      if (
        snapId === "__proto__" ||
        snapId === "constructor" ||
        snapId === "prototype" ||
        snapId.includes("/") ||
        snapId.includes("\\") ||
        snapId.includes("..")
      ) {
        throw new Error(`Snapshot id "${snapId}" is invalid or reserved`);
      }
      if (seenSnapshotIds.has(snapId)) {
        throw new Error(`Duplicate snapshot id "${snapId}" across configured targets`);
      }
      seenSnapshotIds.add(snapId);
      if (typeof snap.viewport !== "string" || !targetViewportIds.has(snap.viewport)) {
        throw new Error(
          `Snapshot "${snapId}" references viewport "${String(snap.viewport)}" which is not configured on target "${rawTarget.id}"`,
        );
      }
      if (!MODE_SET.has(snap.mode)) {
        throw new Error(`Snapshot "${snapId}" has unknown mode "${String(snap.mode)}"`);
      }
      snapshots.push({
        id: snapId,
        viewport: snap.viewport,
        mode: snap.mode,
        selector: typeof snap.selector === "string" ? snap.selector : undefined,
        fullPage: Boolean(snap.fullPage),
      });
    }

    targets.push({
      id: rawTarget.id,
      kind,
      rootDir: resolve(rawTarget.rootDir),
      entryPath,
      profiles,
      viewports,
      modes,
      selector: typeof rawTarget.selector === "string" ? rawTarget.selector : "[data-xn-surface]",
      allowRootRelative: Boolean(rawTarget.allowRootRelative),
      snapshots,
    });
  }

  const rawSourceAudit = rawConfig.sourceAudit ?? {};
  const rawExceptions = Array.isArray(rawSourceAudit.exceptions) ? rawSourceAudit.exceptions : [];
  /** @type {AuditException[]} */
  const exceptions = [];
  for (const ex of rawExceptions) {
    if (!ex || typeof ex !== "object") {
      throw new Error("Each sourceAudit exception must be an object");
    }
    if (typeof ex.rule !== "string" || ex.rule.trim().length === 0) {
      throw new Error("Every sourceAudit exception must name a specific rule");
    }
    if (typeof ex.pathGlob !== "string" || ex.pathGlob.trim().length === 0) {
      throw new Error(`Exception for rule "${ex.rule}" must specify a pathGlob`);
    }
    if (typeof ex.reason !== "string" || ex.reason.trim().length < 5) {
      throw new Error(`Exception for rule "${ex.rule}" (${ex.pathGlob}) must include a documented reason`);
    }
    exceptions.push({
      rule: ex.rule.trim(),
      pathGlob: ex.pathGlob.trim(),
      reason: ex.reason.trim(),
      owner: typeof ex.owner === "string" && ex.owner.trim() ? ex.owner.trim() : undefined,
    });
  }

  const rawVisual = rawConfig.visual ?? {};
  const maxPixelDiffRatio = rawVisual.maxPixelDiffRatio ?? 0;
  if (typeof maxPixelDiffRatio !== "number" || !Number.isFinite(maxPixelDiffRatio) || maxPixelDiffRatio < 0) {
    throw new Error("visual.maxPixelDiffRatio must be a non-negative finite number");
  }
  if (maxPixelDiffRatio > MAX_ALLOWED_PIXEL_DIFF_RATIO) {
    throw new Error(
      `Broad screenshot threshold rejected: visual.maxPixelDiffRatio (${maxPixelDiffRatio}) exceeds maximum allowed ${MAX_ALLOWED_PIXEL_DIFF_RATIO}`,
    );
  }

  const maxChannelDelta = rawVisual.maxChannelDelta ?? 0;
  if (typeof maxChannelDelta !== "number" || !Number.isFinite(maxChannelDelta) || maxChannelDelta < 0) {
    throw new Error("visual.maxChannelDelta must be a non-negative finite number");
  }
  if (maxChannelDelta > MAX_ALLOWED_CHANNEL_DELTA) {
    throw new Error(
      `Broad screenshot threshold rejected: visual.maxChannelDelta (${maxChannelDelta}) exceeds maximum allowed ${MAX_ALLOWED_CHANNEL_DELTA}`,
    );
  }

  const updateBaselines = Boolean(rawVisual.updateBaselines);
  const approvalReason = typeof rawVisual.approvalReason === "string" ? rawVisual.approvalReason.trim() : null;
  if (updateBaselines && isCiEnvironment()) {
    throw new Error(
      "visual.updateBaselines is forbidden when CI is set; baseline changes must be reviewed and committed explicitly",
    );
  }
  if (updateBaselines && (!approvalReason || approvalReason.length < 5)) {
    throw new Error(
      "visual.updateBaselines requires a documented visual.approvalReason (at least 5 characters) explaining the change",
    );
  }

  return {
    consumer: rawConfig.consumer.trim(),
    packageRoot,
    targets,
    sourceAudit: {
      roots: Array.isArray(rawSourceAudit.roots)
        ? rawSourceAudit.roots.map((/** @type {string} */ r) => resolve(r))
        : [],
      allowedVendoredDirs: Array.isArray(rawSourceAudit.allowedVendoredDirs)
        ? rawSourceAudit.allowedVendoredDirs.map((/** @type {string} */ d) => d.replace(/^\/+|\/+$/gu, ""))
        : ["vendor/xenon-design", "node_modules/@xenonbrowser/design"],
      exceptions,
      allowRootRelative: Boolean(rawSourceAudit.allowRootRelative),
    },
    visual: {
      baselineDir: typeof rawVisual.baselineDir === "string" ? resolve(rawVisual.baselineDir) : null,
      artifactDir: typeof rawVisual.artifactDir === "string" ? resolve(rawVisual.artifactDir) : null,
      updateBaselines,
      approvalReason,
      maxPixelDiffRatio,
      maxChannelDelta,
      syntheticClockIso:
        typeof rawVisual.syntheticClockIso === "string" ? rawVisual.syntheticClockIso : DEFAULT_SYNTHETIC_CLOCK_ISO,
      saveEvidence: Boolean(rawVisual.saveEvidence),
      requireBaseline: rawVisual.requireBaseline !== false,
    },
  };
}

/**
 * Identity helper with strict runtime validation for consumer config files.
 *
 * @param {Record<string, any>} config
 * @returns {NormalizedDesignCheckConfig}
 */
export function defineDesignCheckConfig(config) {
  return validateDesignCheckConfig(config);
}
