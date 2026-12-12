# Design checks

Use the Node version in `.node-version` and the pnpm version in `package.json`.
Run `pnpm install --frozen-lockfile` and enable the shared pre-push hook with
`git config core.hooksPath .githooks`. Run `pnpm check` for the current commit's
whitespace and tooling tests. Run `pnpm audit --audit-level high` to check
the lockfile, including development dependencies.

## What runs

[Suite selection](../.github/ci-suites.json) drives both CI and the fast local
checks. Preview a branch with `pnpm exec maudecode-ci suites --base origin/main --merge-base --explain`.

| Changed paths | Suites |
| --- | --- |
| Root Markdown and Markdown under `docs/` | Neither |
| Scripts, hooks, test rules or duration limits | Tooling |
| Workflows, suite selection, Node or pnpm inputs, or an unknown path | Tooling and dependency audit |

CI combines paths across the pull request or since the last successful push
to main. It checks whitespace even on documentation changes. A manual run or
an unavailable comparison runs both suites and checks the tip commit.
CI Gate requires successful selection and every selected job. Review Gate
and resolved conversations are also required. Version tags cannot be moved
or deleted. Enable the shared release freeze with the first release workflow.

## Tooling tests

`pnpm test` scans the tests against the [shared rules](https://github.com/MaudeCode/.github/blob/main/CI.md#test-checks),
runs the Node tests in `scripts/**/*.test.cjs` once, then checks each case
against the 30-second budget. Each run writes its own temporary JUnit report
and removes it after validation. A missing or empty report fails the check.
The pre-push hook runs `pnpm check` for tooling changes.

Use the shared selector with synthetic paths in [routing tests](../scripts/ci-routing.test.cjs).
Assert its selection directly. Keep fixtures local, restore modified globals
with the test context, and use Node's mock timers for clock-dependent work.
Avoid sleeps, elapsed-time assertions and retries. Split a slow case by the
behavior it proves. The baseline starts empty.
