import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// A push and a local test run can overlap in the same checkout.
using run = mkdtempDisposableSync(join(tmpdir(), "xenon-design-"));
const report = join(run.path, "tooling.xml");
execFileSync(
  process.execPath,
  [
    "--test",
    "--test-reporter=spec",
    "--test-reporter-destination=stdout",
    "--test-reporter=junit",
    `--test-reporter-destination=${report}`,
    "scripts/**/*.test.cjs",
  ],
  { stdio: "inherit" },
);

execFileSync(
  process.execPath,
  [
    fileURLToPath(import.meta.resolve("@maudecode/ci/bin/maudecode-ci.js")),
    "test-durations",
    "--config",
    ".github/test-durations.json",
    report,
  ],
  { stdio: "inherit" },
);
