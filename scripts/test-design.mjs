import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const maudecodeCi = fileURLToPath(import.meta.resolve("@maudecode/ci/bin/maudecode-ci.js"));
const vitestPkgPath = fileURLToPath(import.meta.resolve("vitest/package.json"));
const vitestPkg = JSON.parse(readFileSync(vitestPkgPath, "utf8"));
const vitestBin = resolve(
  dirname(vitestPkgPath),
  typeof vitestPkg.bin === "string" ? vitestPkg.bin : vitestPkg.bin.vitest,
);

execFileSync(process.execPath, [maudecodeCi, "rules", "--config", ".github/test-rules/design.json"], {
  stdio: "inherit",
});

// A push and a local test run can overlap in the same checkout.
using run = mkdtempDisposableSync(join(tmpdir(), "xenon-design-vitest-"));
const report = join(run.path, "design.xml");

execFileSync(
  process.execPath,
  [vitestBin, "run", "--reporter=default", "--reporter=junit", `--outputFile.junit=${report}`],
  { stdio: "inherit" },
);

execFileSync(process.execPath, [maudecodeCi, "test-durations", "--config", ".github/test-durations.json", report], {
  stdio: "inherit",
});
