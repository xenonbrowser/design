# Xenon Design (`@xenonbrowser/design`)

`@xenonbrowser/design` is the versioned, framework-independent CSS and static asset package shared by Xenon Browser and Xenon Sync.

Each consumer bundles its own pinned copy so public sites, self-hosted dashboards, and extensions run offline with zero remote font hosts, CDN loaders, telemetry, or browser runtime dependencies.

See [Xenon marks and design assets](TRADEMARKS.md) for artwork permissions, product branding and merchandise, and [Notices](NOTICE.md) for asset origins and third-party licenses.

## Public interface

| Export | Target | Purpose |
| --- | --- | --- |
| `@xenonbrowser/design` | `src/index.js` / `src/index.d.ts` | Pure-ESM metadata constants (`PACKAGE_NAME`, `PACKAGE_REPOSITORY`, `CSS_LAYERS`, `THEMES`, `TREATMENTS`, `DENSITIES`, `STATUS_TONES`, `BUTTON_VARIANTS`, `STYLE_EXPORTS`, `ASSET_EXPORTS`, `CHECK_EXPORTS`, `EXPORTS`). |
| `@xenonbrowser/design/check` | `src/check/index.js` / `src/check/index.d.ts` | Reusable visual, accessibility, asset-drift, and update-proposal check harness with zero runtime dependencies. |
| `@xenonbrowser/design/check/update-proposal` | `src/check/update-proposal.js` / `.d.ts` | Offline update-proposal validator (`validateUpdateProposal`, `selectNextDesignRelease`) shared by Browser and Sync. |
| `@xenonbrowser/design/check/cli` | `src/check/cli.js` / `.d.ts` | Reusable CLI for `check`, `update-baselines --reason`, and `validate-proposal`. |
| `@xenonbrowser/design/styles` | `src/styles/index.css` | Default CSS entry point declaring cascade layers and importing fonts, tokens, themes, base, and control styles. |
| `@xenonbrowser/design/styles/index.css` | `src/styles/index.css` | Explicit `.css` path for bundlers and static build pipelines. |
| `@xenonbrowser/design/styles/fonts.css` | `src/styles/fonts.css` | Local `@font-face` declaration for the bundled `Unbounded` display font. |
| `@xenonbrowser/design/styles/tokens.css` | `src/styles/tokens.css` | Authoritative scale tokens and default light/dark semantic tokens inside `@layer xenon.tokens`. |
| `@xenonbrowser/design/styles/themes.css` | `src/styles/themes.css` | Explicit light/dark themes and restrained app vs atmospheric marketing treatments inside `@layer xenon.tokens`. |
| `@xenonbrowser/design/styles/base.css` | `src/styles/base.css` | Scoped `[data-xn-surface]` foundation rules inside `@layer xenon.base`. |
| `@xenonbrowser/design/styles/controls.css` | `src/styles/controls.css` | Scoped accessible controls, navigation, rows, filters, dialogs, and inline states inside `@layer xenon.controls`. |
| `@xenonbrowser/design/assets/*` | `src/assets/*` | Packaged static assets (`symbol.svg`, `stars.svg`, `warp.svg`, `surface-grid.svg`, `fonts/Unbounded.woff2`, `fonts/Unbounded-LICENSE.txt`). |
| `@xenonbrowser/design/NOTICE.md` | `NOTICE.md` | Provenance, SIL OFL 1.1 notice, and redistribution terms for downstream bundles. |
| `@xenonbrowser/design/TRADEMARKS.md` | `TRADEMARKS.md` | Brand artwork permissions and trademark policy. |
| `@xenonbrowser/design/package.json` | `package.json` | Package identity, version, and export map for tooling checks. |

Stylesheets declare `@layer xenon.tokens, xenon.base, xenon.controls;` so consumers can override tokens or layer local styles predictably without a global reset.

## Pinning and installing

Both `xenonbrowser/browser` and `xenonbrowser/sync` can install `@xenonbrowser/design` from the public npm registry (`@xenonbrowser` organization):

```json
{
  "dependencies": {
    "@xenonbrowser/design": "0.1.0"
  }
}
```

Consumers can also depend directly on a full, immutable 40-character Git commit SHA with no registry credentials, postinstall build scripts, or published npm release:

```json
{
  "dependencies": {
    "@xenonbrowser/design": "github:xenonbrowser/design#<40-char-commit-sha>"
  }
}
```

Alternatively, a consumer can install the reproducible release archive (`xenonbrowser-design-<version>.tgz`) attached to a GitHub Release and verify it against the accompanying `.tgz.sha256` and `.manifest.json`. Source pins, GitHub Release archives, and published npm tarballs expose the exact same `exports` map and files.

## Usage examples

### Vite or bundler consumer

Import the stylesheet in your entry point. Use all three URLs in your credits or notice links so the bundler retains the font license, package notice and brand terms.

```ts
import "@xenonbrowser/design/styles/index.css";
import unboundedLicenseUrl from "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt?url";
import noticeUrl from "@xenonbrowser/design/NOTICE.md?url";
import trademarksUrl from "@xenonbrowser/design/TRADEMARKS.md?url";

export const DESIGN_NOTICES = { unboundedLicenseUrl, noticeUrl, trademarksUrl } as const;
```

The two Markdown files link to each other by filename. In Vite, keep them together as separate files with stable names. Merge these options into your Vite config, preserving any existing naming rules for other assets.

```ts
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        assetFileNames: ({ names }) =>
          names.some((name) => ["NOTICE.md", "TRADEMARKS.md"].includes(name))
            ? "assets/[name][extname]"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
```

```html
<main data-xn-surface="patterned">...</main>
```

### Static HTML consumer

From `node_modules/@xenonbrowser/design`, copy `src/styles/` and `src/assets/` to `vendor/xenon-design/styles/` and `vendor/xenon-design/assets/`. Copy both `NOTICE.md` and `TRADEMARKS.md` into `vendor/xenon-design/` unchanged. This preserves the local stylesheet paths, the bundled font license and the links between notices.

```html
<link rel="stylesheet" href="./vendor/xenon-design/styles/index.css" />
```

Local consumer fixtures in `tests/fixtures/` exercise both static and Vite builds in isolated directories without access to the parent repository checkout.

## Compatibility, rollback, and notices

- **Foundations, roles, and overrides:** See [docs/foundations.md](docs/foundations.md) for theme/treatment usage, semantic token roles, override patterns, and visual comparison notes.
- **Controls and state contracts:** See [docs/controls.md](docs/controls.md) for accessible controls, navigation, filters, dialogs, RTL, Tailwind/print compatibility, and extension points.
- **Drift, visual, accessibility, and update checks:** See [docs/drift-checks.md](docs/drift-checks.md) for the reusable checker config contract, desktop/phone/iPhone Duo viewport matrix, documented exceptions, review artifacts, baseline approval/rollback, and shared update-proposal validation helper.
- **Compatibility and releases:** See [docs/releases.md](docs/releases.md) for the versioning contract, archive verification, and owner-dispatched tag-last release workflow.
- **Rollback:** Consumers update and roll back independently by reverting the `@xenonbrowser/design` version, 40-character commit SHA, or archive URL in `package.json`, regenerating `pnpm-lock.yaml`, and re-running consumer checks.
- **Notices:** See [NOTICE.md](NOTICE.md) for asset provenance and redistribution terms. Every packaged archive ships `NOTICE.md` and `TRADEMARKS.md` together.

## Contributing

Use the Node version in `.node-version` and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
git config core.hooksPath .githooks
pnpm check
```

See [docs/testing.md](docs/testing.md) and [AGENTS.md](AGENTS.md).
