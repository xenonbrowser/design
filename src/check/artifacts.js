import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/**
 * Write actionable review artifacts: machine-readable report.json, offline report.html,
 * expected/actual/diff PNGs for every visual regression, and optional captured evidence PNGs.
 *
 * @param {{
 *   ok: boolean;
 *   contractVersion: number;
 *   consumer: string;
 *   browser?: { name: string; version: string; platform: string };
 *   sourceAudit: {
 *     ok: boolean;
 *     scannedFiles: number;
 *     findings: Array<{ rule: string; severity: string; message: string; file?: string; line?: number }>;
 *     appliedExceptions: Array<{ rule: string; file: string; reason: string; owner?: string }>;
 *   };
 *   browserAudit?: {
 *     ok: boolean;
 *     findings: Array<{ rule: string; severity: string; message: string; target?: string; viewport?: string; mode?: string }>;
 *     matrixResults: Array<{ targetId: string; profile: string; viewport: string; mode: string; ok: boolean }>;
 *     visualResults: Array<{
 *       id: string;
 *       targetId: string;
 *       viewport: string;
 *       mode: string;
 *       status: string;
 *       diffPixels: number;
 *       totalPixels: number;
 *       diffRatio: number;
 *       maxObservedDelta: number;
 *       dimensionMismatch: boolean;
 *       sha256: string;
 *       expectedBuffer?: Buffer;
 *       actualBuffer: Buffer;
 *       diffBuffer?: Buffer | null;
 *     }>;
 *   };
 * }} report
 * @param {string} artifactDir
 * @param {{ saveEvidence?: boolean }} [options]
 * @returns {{
 *   reportJsonPath: string;
 *   reportHtmlPath: string;
 *   diffFiles: string[];
 *   captureFiles: string[];
 * }}
 */
export function writeReviewArtifacts(report, artifactDir, options = {}) {
  mkdirSync(artifactDir, { recursive: true });
  const diffsDir = join(artifactDir, "diffs");
  const capturesDir = join(artifactDir, "captures");
  /** @type {string[]} */
  const diffFiles = [];
  /** @type {string[]} */
  const captureFiles = [];

  const visualEntries = (report.browserAudit?.visualResults ?? []).map((snap) => {
    /** @type {Record<string, unknown>} */
    const summary = {
      id: snap.id,
      targetId: snap.targetId,
      viewport: snap.viewport,
      mode: snap.mode,
      status: snap.status,
      diffPixels: snap.diffPixels,
      totalPixels: snap.totalPixels,
      diffRatio: snap.diffRatio,
      maxObservedDelta: snap.maxObservedDelta,
      dimensionMismatch: snap.dimensionMismatch,
      sha256: snap.sha256,
    };

    if (snap.status === "diff" || snap.status === "missing-baseline") {
      mkdirSync(diffsDir, { recursive: true });
      const actualPath = join(diffsDir, `${snap.id}.actual.png`);
      writeFileSync(actualPath, snap.actualBuffer);
      diffFiles.push(actualPath);
      summary.actualPath = relative(artifactDir, actualPath);

      if (snap.expectedBuffer) {
        const expectedPath = join(diffsDir, `${snap.id}.expected.png`);
        writeFileSync(expectedPath, snap.expectedBuffer);
        diffFiles.push(expectedPath);
        summary.expectedPath = relative(artifactDir, expectedPath);
      }
      if (snap.diffBuffer) {
        const diffPath = join(diffsDir, `${snap.id}.diff.png`);
        writeFileSync(diffPath, snap.diffBuffer);
        diffFiles.push(diffPath);
        summary.diffPath = relative(artifactDir, diffPath);
      }
    }

    if (options.saveEvidence) {
      mkdirSync(capturesDir, { recursive: true });
      const capPath = join(capturesDir, `${snap.id}.png`);
      writeFileSync(capPath, snap.actualBuffer);
      captureFiles.push(capPath);
      summary.capturePath = relative(artifactDir, capPath);
    }

    return summary;
  });

  const serializable = {
    ok: report.ok,
    contractVersion: report.contractVersion,
    consumer: report.consumer,
    browser: report.browser ?? null,
    summary: {
      sourceFindings: report.sourceAudit.findings.length,
      appliedExceptions: report.sourceAudit.appliedExceptions.length,
      browserFindings: report.browserAudit?.findings.length ?? 0,
      matrixCells: report.browserAudit?.matrixResults.length ?? 0,
      visualSnapshots: visualEntries.length,
      visualDiffs: visualEntries.filter((v) => v.status === "diff" || v.status === "missing-baseline").length,
    },
    sourceAudit: report.sourceAudit,
    browserAudit: report.browserAudit
      ? {
          ok: report.browserAudit.ok,
          findings: report.browserAudit.findings,
          matrixResults: report.browserAudit.matrixResults,
          visualResults: visualEntries,
        }
      : null,
  };

  const reportJsonPath = join(artifactDir, "report.json");
  writeFileSync(reportJsonPath, `${JSON.stringify(serializable, null, 2)}\n`, "utf8");

  const allFindings = [
    ...report.sourceAudit.findings.map((f) => ({
      scope: "source",
      rule: f.rule,
      location: f.file ? `${f.file}${f.line ? `:${f.line}` : ""}` : "-",
      message: f.message,
    })),
    ...(report.browserAudit?.findings ?? []).map((f) => ({
      scope: "browser",
      rule: f.rule,
      location: [f.target, f.viewport, f.mode].filter(Boolean).join(" / ") || "-",
      message: f.message,
    })),
  ];

  const findingsHtml =
    allFindings.length === 0
      ? "<p>No design drift findings detected.</p>"
      : `<table><thead><tr><th>Scope</th><th>Rule</th><th>Location</th><th>Message</th></tr></thead><tbody>${allFindings
          .map(
            (f) =>
              `<tr><td>${escapeHtml(f.scope)}</td><td><code>${escapeHtml(f.rule)}</code></td><td><code>${escapeHtml(f.location)}</code></td><td>${escapeHtml(f.message)}</td></tr>`,
          )
          .join("")}</tbody></table>`;

  const diffsHtml = visualEntries
    .filter((v) => v.status === "diff" || v.status === "missing-baseline")
    .map(
      (v) => `<section class="diff-card">
      <h3>${escapeHtml(String(v.id))} (${escapeHtml(String(v.status))}: ${v.diffPixels}/${v.totalPixels} px)</h3>
      <div class="diff-grid">
        ${v.expectedPath ? `<figure><figcaption>Expected</figcaption><img src="./${escapeHtml(String(v.expectedPath))}" alt="Expected ${escapeHtml(String(v.id))}" /></figure>` : ""}
        ${v.actualPath ? `<figure><figcaption>Actual</figcaption><img src="./${escapeHtml(String(v.actualPath))}" alt="Actual ${escapeHtml(String(v.id))}" /></figure>` : ""}
        ${v.diffPath ? `<figure><figcaption>Diff</figcaption><img src="./${escapeHtml(String(v.diffPath))}" alt="Diff ${escapeHtml(String(v.id))}" /></figure>` : ""}
      </div>
    </section>`,
    )
    .join("\n");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Xenon Design Check Report — ${escapeHtml(report.consumer)}</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; color: #0f172a; background: #f8fafd; }
  h1, h2, h3 { margin-top: 1.5rem; }
  .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-weight: 600; font-size: 13px; }
  .pass { background: #ecfdf3; color: #0f6a3b; border: 1px solid #86d9ab; }
  .fail { background: #fef2f2; color: #b42318; border: 1px solid #f2a29b; }
  table { border-collapse: collapse; width: 100%; background: #fff; margin-top: 12px; }
  th, td { border: 1px solid #d4dce8; padding: 8px 10px; text-align: left; font-size: 14px; }
  th { background: #eef3fa; }
  .diff-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
  figure { margin: 0; background: #fff; border: 1px solid #d4dce8; padding: 8px; }
  figure img { max-width: 100%; height: auto; display: block; }
</style>
</head>
<body>
  <h1>Xenon Design Check Report</h1>
  <p>
    <span class="badge ${report.ok ? "pass" : "fail"}">${report.ok ? "PASS" : "FAIL"}</span>
    Consumer: <strong>${escapeHtml(report.consumer)}</strong> ·
    Browser: <code>${escapeHtml(report.browser ? `${report.browser.name} ${report.browser.version} (${report.browser.platform})` : "static-only")}</code> ·
    Matrix cells: ${serializable.summary.matrixCells} ·
    Snapshots: ${serializable.summary.visualSnapshots}
  </p>
  <h2>Findings (${allFindings.length})</h2>
  ${findingsHtml}
  ${diffsHtml ? `<h2>Visual Diffs</h2>${diffsHtml}` : ""}
</body>
</html>
`;

  const reportHtmlPath = join(artifactDir, "report.html");
  writeFileSync(reportHtmlPath, html, "utf8");

  return {
    reportJsonPath,
    reportHtmlPath,
    diffFiles,
    captureFiles,
  };
}
