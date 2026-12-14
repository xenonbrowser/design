import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOWS_DIR = join(REPO_ROOT, ".github/workflows");
const SUITES_CONFIG_PATH = join(REPO_ROOT, ".github/ci-suites.json");

const SHA_PIN_PATTERN = /^[a-f0-9]{40}$/u;

interface WorkflowStep {
  id?: string;
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  run?: string;
  env?: Record<string, unknown>;
}

interface WorkflowJob {
  name?: string;
  needs?: string | string[];
  if?: string;
  environment?: string | { name?: string };
  uses?: string;
  with?: Record<string, unknown>;
  permissions?: Record<string, string>;
  steps?: WorkflowStep[];
}

interface WorkflowDocument {
  name?: string;
  "run-name"?: string;
  on?: Record<string, unknown>;
  permissions?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
}

function readWorkflow(filename: string): WorkflowDocument {
  const fullPath = join(WORKFLOWS_DIR, filename);
  expect(existsSync(fullPath), `Missing workflow ${filename}`).toBe(true);
  return parse(readFileSync(fullPath, "utf8")) as WorkflowDocument;
}

function normalizeNeeds(needs: string | string[] | undefined): string[] {
  if (!needs) return [];
  return Array.isArray(needs) ? needs : [needs];
}

function collectActionRefs(workflow: WorkflowDocument): string[] {
  const refs: string[] = [];
  for (const job of Object.values(workflow.jobs ?? {})) {
    if (job.uses && !job.uses.startsWith("./")) {
      refs.push(job.uses);
    }
    for (const step of job.steps ?? []) {
      if (step.uses && !step.uses.startsWith("./")) {
        refs.push(step.uses);
      }
    }
  }
  return refs;
}

describe("release and CI workflow contracts", () => {
  it("enforces owner-dispatched tag-last release contract with selected-revision checks and no tag before packaging", () => {
    const release = readWorkflow("release.yml");
    const suitesConfig = JSON.parse(readFileSync(SUITES_CONFIG_PATH, "utf8")) as {
      suites: Record<string, unknown>;
    };

    expect(release["run-name"]).toBe("Release ${{ inputs.tag }}");
    expect(Object.keys(release.on ?? {})).toEqual(["workflow_dispatch"]);

    const dispatch = release.on?.workflow_dispatch as {
      inputs?: Record<string, { required?: boolean; type?: string }>;
    };
    expect(dispatch?.inputs?.tag?.required).toBe(true);
    expect(dispatch?.inputs?.tag?.type).toBe("string");
    expect(dispatch?.inputs?.sha?.required).toBe(false);
    expect(dispatch?.inputs?.sha?.type).toBe("string");

    const jobs = release.jobs ?? {};
    expect(Object.keys(jobs)).toEqual(
      expect.arrayContaining(["preflight", "freeze", "verify", "package", "publish-npm", "release", "thaw"]),
    );

    const preflightStep = jobs.preflight?.steps?.find((s) =>
      s.uses?.startsWith("MaudeCode/.github/actions/release-preflight@"),
    );
    expect(preflightStep).toBeDefined();
    const checksText = String(preflightStep?.with?.checks ?? "");
    for (const suiteName of Object.keys(suitesConfig.suites)) {
      expect(checksText).toContain(`ci.yml: ${suiteName} / *`);
    }

    expect(normalizeNeeds(jobs.freeze?.needs)).toContain("preflight");
    const freezeStart = jobs.freeze?.steps?.find((s) =>
      s.uses?.startsWith("MaudeCode/.github/actions/release-freeze@"),
    );
    expect(freezeStart?.with?.mode).toBe("start");

    expect(normalizeNeeds(jobs.verify?.needs)).toContain("preflight");
    expect(jobs.verify?.uses).toBe("./.github/workflows/ci.yml");
    expect(jobs.verify?.with?.sha).toBe("${{ needs.preflight.outputs.sha }}");
    expect(jobs.verify?.with?.suites).toBe("${{ needs.preflight.outputs.missing }}");

    expect(normalizeNeeds(jobs.package?.needs)).toEqual(expect.arrayContaining(["preflight", "freeze", "verify"]));
    const packageCheckout = jobs.package?.steps?.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(packageCheckout?.with?.ref).toBe("${{ needs.preflight.outputs.sha }}");
    expect(
      jobs.package?.steps?.some((s) => s.uses?.startsWith("MaudeCode/.github/actions/release-tag@")),
      "release-tag must never run before packaging completes",
    ).toBe(false);

    expect(normalizeNeeds(jobs["publish-npm"]?.needs)).toEqual(
      expect.arrayContaining(["preflight", "freeze", "package"]),
    );
    expect(jobs["publish-npm"]?.environment).toBe("npm");
    expect(jobs["publish-npm"]?.permissions?.contents).toBe("read");
    expect(jobs["publish-npm"]?.permissions?.["id-token"]).toBe("write");
    const publishCheckout = jobs["publish-npm"]?.steps?.find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(publishCheckout?.with?.ref).toBe("${{ needs.preflight.outputs.sha }}");
    const publishSetupNode = jobs["publish-npm"]?.steps?.find((s) => s.uses?.startsWith("actions/setup-node@"));
    expect(publishSetupNode?.with?.["registry-url"]).toBeUndefined();
    const publishStep = jobs["publish-npm"]?.steps?.find((s) => s.run?.includes("scripts/publish-npm.mjs"));
    expect(publishStep?.run).toContain("scripts/verify-package-archive.mjs");
    expect(publishStep?.run).toContain('--commit "$COMMIT_SHA"');
    expect(publishStep?.run).toContain("--provenance");
    expect(
      jobs["publish-npm"]?.steps?.some((s) => s.uses?.startsWith("MaudeCode/.github/actions/release-tag@")),
      "release-tag must never run before npm publication completes",
    ).toBe(false);

    expect(normalizeNeeds(jobs.release?.needs)).toEqual(
      expect.arrayContaining(["preflight", "freeze", "package", "publish-npm"]),
    );
    expect(jobs.release?.if).toContain("!failure() && !cancelled()");
    expect(jobs.release?.if).toContain("needs.package.result == 'success'");
    expect(jobs.release?.if).toContain("needs.publish-npm.result == 'success'");
    expect(jobs.release?.permissions?.contents).toBe("write");
    const tagStepIndex = (jobs.release?.steps ?? []).findIndex((s) =>
      s.uses?.startsWith("MaudeCode/.github/actions/release-tag@"),
    );
    const ghReleaseStepIndex = (jobs.release?.steps ?? []).findIndex((s) => s.run?.includes("gh release create"));
    expect(tagStepIndex).toBeGreaterThanOrEqual(0);
    expect(ghReleaseStepIndex).toBeGreaterThan(tagStepIndex);
    expect(jobs.release?.steps?.[tagStepIndex]?.with?.sha).toBe("${{ needs.preflight.outputs.sha }}");
    expect(jobs.release?.steps?.[ghReleaseStepIndex]?.run).toContain("--verify-tag");
    expect(jobs.release?.steps?.[ghReleaseStepIndex]?.run).toContain("--draft=false");

    expect(normalizeNeeds(jobs.thaw?.needs)).toEqual(expect.arrayContaining(["freeze", "publish-npm", "release"]));
    expect(jobs.thaw?.if).toBe("always()");
    const thawStep = jobs.thaw?.steps?.find((s) => s.uses?.startsWith("MaudeCode/.github/actions/release-freeze@"));
    expect(thawStep?.with?.mode).toBe("end");
  });

  it("keeps release-freeze active on pull_request_target without checking out untrusted code", () => {
    const freezeWorkflow = readWorkflow("release-freeze.yml");
    expect(Object.keys(freezeWorkflow.on ?? {})).toEqual(["pull_request_target"]);

    const statusJob = freezeWorkflow.jobs?.status;
    expect(statusJob).toBeDefined();
    expect(statusJob?.name).not.toBe("release-freeze");
    expect(statusJob?.steps?.some((s) => s.uses?.startsWith("actions/checkout@"))).toBe(false);
    const freezeStep = statusJob?.steps?.find((s) => s.uses?.startsWith("MaudeCode/.github/actions/release-freeze@"));
    expect(freezeStep?.with?.mode).toBe("pull-request");
  });

  it("pins every workflow action to a full 40-character commit SHA and keeps CI Gate aligned with ci-suites.json", () => {
    const ci = readWorkflow("ci.yml");
    const release = readWorkflow("release.yml");
    const freeze = readWorkflow("release-freeze.yml");

    for (const [name, doc] of [
      ["ci.yml", ci],
      ["release.yml", release],
      ["release-freeze.yml", freeze],
    ] as const) {
      const refs = collectActionRefs(doc);
      expect(refs.length, `Expected pinned actions in ${name}`).toBeGreaterThan(0);
      for (const ref of refs) {
        const [, sha] = ref.split("@");
        expect(sha, `Action ${ref} in ${name} must be pinned to a 40-char commit SHA`).toMatch(SHA_PIN_PATTERN);
      }
    }

    const suitesConfig = JSON.parse(readFileSync(SUITES_CONFIG_PATH, "utf8")) as {
      suites: Record<string, unknown>;
    };
    const gateStep = ci.jobs?.gate?.steps?.find((s) => s.uses?.startsWith("MaudeCode/.github/actions/ci-gate@"));
    expect(gateStep).toBeDefined();
    const gateJobs = JSON.parse(String(gateStep?.with?.jobs ?? "{}")) as Record<string, string[]>;
    expect(Object.keys(gateJobs).sort()).toEqual(Object.keys(suitesConfig.suites).sort());
    expect(ci.on?.workflow_call).toBeDefined();
  });
});
