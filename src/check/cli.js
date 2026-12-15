import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { runDesignChecks } from "./index.js";
import { validateUpdateProposal } from "./update-proposal.js";

/**
 * Reusable CLI entry point for @xenonbrowser/design consumers.
 * Subcommands:
 *   check --config <file> [--skip-browser] [--artifact-dir <dir>]
 *   update-baselines --config <file> --reason "<approval reason>"
 *   validate-proposal --input <file.json>
 *
 * @param {string[]} argv
 * @returns {Promise<number>}
 */
export async function runCli(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    console.log(
      "Usage: xenon-design-check <check|update-baselines|validate-proposal> [--config <path>] [--reason <text>] [--input <json>]",
    );
    return 0;
  }

  if (command === "validate-proposal") {
    const { values } = parseArgs({
      args: rest,
      options: {
        input: { type: "string" },
      },
      strict: true,
    });
    if (!values.input) {
      console.error("validate-proposal requires --input <proposal.json>");
      return 1;
    }
    const payload = JSON.parse(readFileSync(resolve(values.input), "utf8"));
    const result = validateUpdateProposal(payload);
    console.log(JSON.stringify(result, null, 2));
    return result.ok ? 0 : 1;
  }

  if (command === "check" || command === "update-baselines") {
    const { values } = parseArgs({
      args: rest,
      options: {
        config: { type: "string" },
        reason: { type: "string" },
        "artifact-dir": { type: "string" },
        "skip-browser": { type: "boolean", default: false },
      },
      strict: true,
    });
    if (!values.config) {
      console.error(`${command} requires --config <config.mjs|config.json>`);
      return 1;
    }
    if (command === "update-baselines" && (!values.reason || values.reason.trim().length < 5)) {
      console.error('update-baselines requires a documented --reason "<why baseline changed>"');
      return 1;
    }

    const configPath = resolve(values.config);
    const loaded = configPath.endsWith(".json")
      ? JSON.parse(readFileSync(configPath, "utf8"))
      : (await import(pathToFileURL(configPath).href)).default;
    const rawConfig = typeof loaded === "function" ? await loaded() : loaded;

    const mergedConfig = {
      ...rawConfig,
      visual: {
        ...rawConfig.visual,
        ...(values["artifact-dir"] ? { artifactDir: values["artifact-dir"] } : {}),
        ...(command === "update-baselines"
          ? { updateBaselines: true, approvalReason: values.reason?.trim() }
          : { updateBaselines: false }),
      },
    };

    const report = await runDesignChecks(mergedConfig, { skipBrowser: values["skip-browser"] });
    console.log(
      JSON.stringify(
        {
          ok: report.ok,
          consumer: report.consumer,
          browser: report.browser ?? null,
          sourceFindings: report.sourceAudit.findings.length,
          browserFindings: report.browserAudit?.findings.length ?? 0,
          visualSnapshots: report.browserAudit?.visualResults.length ?? 0,
          artifacts: report.artifacts ?? null,
        },
        null,
        2,
      ),
    );
    return report.ok ? 0 : 1;
  }

  console.error(`Unknown command: ${command}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const code = await runCli(process.argv.slice(2));
  process.exitCode = code;
}
