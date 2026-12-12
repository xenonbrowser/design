# Agent instructions

Before editing, read and apply the [shared working agreement](https://github.com/MaudeCode/.github/blob/main/REPOSITORIES.md#agent-instructions).

Use Kanvil project `XDES`. Apply each affected scope as a native scope and a label.

- `design` covers the framework-independent package, tokens, themes, controls and bundled assets.
- `showcase` covers the reference website and its examples.
- `tooling` covers repository setup, CI, release workflows, checks and contributor documentation.

Keep shared styles and assets in the package. Examples and consumers import them.
Keep product behavior, account state and analytics out of the package.

Run `pnpm install --frozen-lockfile` and `pnpm check`. Enable the local hook with
`git config core.hooksPath .githooks`. See [validation](docs/testing.md).
