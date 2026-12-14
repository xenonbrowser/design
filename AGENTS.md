# Agent instructions

Before editing anything, read and apply the
[working agreement](https://github.com/MaudeCode/.github/blob/main/REPOSITORIES.md#working-agreement). This file adds
only what is local to this repository. A change to a shared rule goes to that page, not here.

**Tracker.** Kanvil project `XDES`. Apply each affected scope as a native scope and a label:
- `design`: the framework-independent `@xenonbrowser/design` package (`src/`), tokens, themes, controls, bundled assets,
  notices, consumer fixtures, and package tests.
- `tooling`: repository setup, CI, release workflows, packaging scripts, test rules, and contributor documentation.

**Package rules.** Keep shared styles and static assets in `@xenonbrowser/design` (`src/`) with source-ready exports and zero
browser runtime dependencies, postinstall builds, remote font services, or telemetry. Keep product behavior, framework
bindings, account state, and analytics out of the package. Keep usage examples in package documentation and local test
fixtures (`tests/fixtures/`).

**Validation.** Run `pnpm install --frozen-lockfile`, enable the shared pre-push hook with
`git config core.hooksPath .githooks`, and run `pnpm check`. See [docs/testing.md](docs/testing.md) and
[docs/releases.md](docs/releases.md).
