# Design checks

Use the Node version in `.node-version` and the pnpm version in `package.json`.
The repository uses a pinned pnpm workspace with TypeScript 7 (`tsc`), Vitest, `oxlint`, `oxfmt`, and `@maudecode/ci`.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright-core install chromium-headless-shell
git config core.hooksPath .githooks
pnpm check
```

Run `pnpm audit --audit-level high` to check the lockfile, including development dependencies.

## What runs

[Suite selection](../.github/ci-suites.json) drives CI and the pre-push hook. Preview a branch with
`pnpm exec maudecode-ci suites --base origin/main --merge-base --explain`.

| Changed paths | Suites |
| --- | --- |
| Root Markdown (`README.md`, `AGENTS.md`) and `docs/**/*.md` | Neither |
| `NOTICE.md`, `TRADEMARKS.md`, `src/**`, `tests/**` | `design` |
| Packaging, baseline, publish, and design test runner scripts (`scripts/pack-package.mjs`, `scripts/publish-npm.mjs`, `scripts/verify-package-archive.mjs`, `scripts/test-design.mjs`, `scripts/update-baselines.mjs`) | `design` and `tooling` |
| Other scripts, hooks, test rules, or duration limits | `tooling` |
| Workflows, suite selection, toolchain configs, Node or pnpm inputs, or an unknown path | `design`, `tooling`, and `dependencies` |

CI combines paths across the pull request or since the last successful push to `main`. It checks whitespace even on
documentation changes. A manual run or an unavailable comparison runs every suite and checks the tip commit.
`CI Gate` requires successful selection and every selected job. `release-freeze` blocks workflow-file pull requests
while a release runs. Version tags cannot be moved or deleted.

## Suite commands

- `pnpm run check:design` — runs `oxlint --deny-warnings`, `oxfmt --check`, `tsc --noEmit`, `pnpm run test:design`
  (shared test rules, Vitest unit/contract/visual/accessibility/drift/update-proposal suites with JUnit duration check),
  `pnpm run pack:verify` (deterministic archive build and verification), and `pnpm run publish:dry-run` (offline npm
  publish dry-run verifying tarball integrity parity). Actionable visual and drift artifacts are written to
  `dist/design-check-artifacts/` and uploaded in CI. See [docs/drift-checks.md](drift-checks.md) for baseline approval
  and rollback procedures.
- `pnpm run check:tooling` — runs `oxlint --deny-warnings`, `oxfmt --check`, `tsc --noEmit`, and `pnpm run test:tooling`
  (shared test rules, Node routing tests, and duration check).
- `pnpm check` — checks commit whitespace on `HEAD`, then runs lint, format, typecheck, both test suites,
  `pack:verify`, and `publish:dry-run`.

## Shared test rules and budgets

Both `pnpm run test:tooling` and `pnpm run test:design` scan tests against the
[shared rules](https://github.com/MaudeCode/.github/blob/main/CI.md#test-checks) before running tests once and checking
every case against `.github/test-durations.json` (30-second budget per test). Each runner creates its own disposable
temp directory (`mkdtempDisposableSync`) for its JUnit report so concurrent local runs and pre-push checks do not
collide. A missing or empty report fails the check.

- Keep fixtures local under `tests/fixtures/` and copy or extract them into `mkdtempDisposableSync` temp directories
  outside the checkout so consumer tests cannot resolve files from the parent repository.
- Use Node's mock timers (`vi.useFakeTimers()` or `node:test` mock timers) for clock-dependent logic. Avoid sleeps,
  elapsed-time assertions, and retries.
- Restore any modified globals or environment state in the test's teardown.
- Use the shared selector with synthetic paths in [scripts/ci-routing.test.cjs](../scripts/ci-routing.test.cjs).
- Keep baselines in `.github/test-rules/tooling-baseline.json` and `.github/test-rules/design-baseline.json` empty.
