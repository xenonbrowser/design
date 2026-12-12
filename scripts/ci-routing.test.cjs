const assert = require("node:assert/strict");
const { test } = require("node:test");
const { select } = require("@maudecode/ci/lib/suites.js");
const config = require("../.github/ci-suites.json");

const all = ["tooling", "dependencies"];
const suites = (...paths) => select(config, paths).selected;

test("documentation alone needs no dependency install or audit", () => {
  assert.deepEqual(suites("README.md", "AGENTS.md", "docs/testing.md"), []);
});

test("a tooling change still runs its tests alongside documentation", () => {
  assert.deepEqual(suites("README.md", "scripts/ci-routing.test.cjs"), ["tooling"]);
});

test("test policies and hooks only run the tooling suite", () => {
  for (const path of [".github/test-rules/tooling.json", ".github/test-durations.json", ".githooks/pre-push"]) {
    assert.deepEqual(suites(path), ["tooling"], path);
  }
});

test("shared workflow and toolchain changes check every suite", () => {
  for (const path of [".github/workflows/ci.yml", ".github/ci-suites.json", "package.json", "pnpm-lock.yaml", ".node-version"]) {
    assert.deepEqual(suites(path), all, path);
  }
});

test("an unclassified file runs every suite even in a docs change", () => {
  assert.deepEqual(suites("docs/testing.md", "new-component/index.css"), all);
});
