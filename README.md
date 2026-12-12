# Xenon Design

Xenon Design is the shared visual language for Xenon Browser and Xenon Sync.
The package and component reference are in development.

The static website and the React dashboard will use the same CSS variables,
control styles, typography and assets. Each site and extension will bundle its
own pinned copy so a self-hosted installation can run independently.

## Contributing

Use the Node version in `.node-version` and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
git config core.hooksPath .githooks
pnpm check
```

See [validation](docs/testing.md) and the [working agreement](AGENTS.md).
