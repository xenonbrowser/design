# Releases, compatibility, and rollback

`@xenonbrowser/design` delivers a single framework-independent package. No npm registry account, publish token, or separate
Design website is required.

## Compatibility contract

- **Public exports:** Consumers import only documented subpaths in `package.json` `"exports"` (`@xenonbrowser/design`,
  `@xenonbrowser/design/styles`, `@xenonbrowser/design/styles/*.css`, `@xenonbrowser/design/assets/*`, `@xenonbrowser/design/package.json`).
  Internal layout outside `"exports"` is not part of the public contract.
- **CSS cascade layers:** `@xenonbrowser/design/styles/index.css` declares `@layer xenon.tokens, xenon.base, xenon.controls;`
  in that fixed order. Adding tokens or scoped selectors within a layer is non-breaking; removing or renaming an
  exported subpath, layer, or documented custom property requires a breaking version bump.
- **Zero runtime dependencies:** `@xenonbrowser/design` ships no `dependencies`, no lifecycle build scripts (`prepare`,
  `postinstall`), no remote font loaders, and no telemetry.
- **Source and archive equivalence:** A full Git commit pin (`github:xenonbrowser/design#<40-char-sha>`) and the
  reproducible package archive (`xenonbrowser-design-<version>.tgz`) built from that commit expose the exact same CSS,
  JS, and asset `"exports"` targets. When a release is dispatched for a tag whose semver differs from the committed
  `package.json` `version`, the archive's `package/package.json` and `.manifest.json` carry the release tag's version
  while the Git pin retains the committed `version` field.

## Immutable source pin and consumer rollback

Pin `@xenonbrowser/design` to a full 40-character commit SHA in the consumer's `package.json` and commit the updated
`pnpm-lock.yaml`:

```json
{
  "dependencies": {
    "@xenonbrowser/design": "github:xenonbrowser/design#<40-char-commit-sha>"
  }
}
```

To roll back a consumer independently:

1. Revert the `@xenonbrowser/design` commit SHA (or `.tgz` URL) in the consumer's `package.json` to the previous known-good
   revision.
2. Run `pnpm install` to restore the previous lockfile entry.
3. Run the consumer's build and verification suite and merge the rollback commit.

Because each consumer bundles its own pinned copy of `@xenonbrowser/design`, rolling back one consumer never affects another
repository or any already-shipped release artifact.

## Owner-dispatched tag-last releases

Releases follow the [MaudeCode release contract](https://github.com/MaudeCode/.github/blob/main/RELEASES.md):

1. **Dispatch only:** An owner dispatches `.github/workflows/release.yml` on `main` with `tag` (`vX.Y.Z` or prerelease)
   and optional `sha` (defaults to `main` head). There is no `push: tags` trigger.
2. **Preflight and freeze:** `release-preflight` validates the tag, target commit on `main`, and prior CI runs for all
   suites in `.github/ci-suites.json`. `release-freeze` (`mode: start`) blocks open pull requests that edit workflow
   files until the `thaw` job runs with `if: always()`. `.github/workflows/release-freeze.yml` applies the same
   `release-freeze` commit status to pull requests via `pull_request_target` without checking out untrusted code.
3. **Verify selected revision:** Any CI suite that did not already pass on `needs.preflight.outputs.sha` runs through
   the reusable `.github/workflows/ci.yml` on that exact commit before packaging.
4. **Reproducible archive:** The `package` job checks out `needs.preflight.outputs.sha`, builds
   `xenonbrowser-design-<version>.tgz`, `xenonbrowser-design-<version>.tgz.sha256`, and `xenonbrowser-design-<version>.manifest.json` via
   `scripts/pack-package.mjs`, and verifies the archive with `scripts/verify-package-archive.mjs`.
5. **Tag last:** Only after verification and packaging succeed does the `release` job run `release-tag` on
   `needs.preflight.outputs.sha` and create (or idempotently update on retry) the GitHub Release with `--verify-tag`.

Every action across `ci.yml`, `release.yml`, and `release-freeze.yml` is pinned to a full 40-character commit SHA.

## Local validation (without cutting a release)

Validate the release workflow contract, archive reproducibility, and packaged contents locally:

```sh
pnpm run pack:verify
pnpm test
```

To test stamping a candidate version and commit locally into `dist/release` (ignored by Git):

```sh
node scripts/pack-package.mjs --version 0.1.0 --commit "$(git rev-parse HEAD)" --out-dir dist/release
node scripts/verify-package-archive.mjs \
  dist/release/xenonbrowser-design-0.1.0.tgz \
  --manifest dist/release/xenonbrowser-design-0.1.0.manifest.json \
  --sha256 dist/release/xenonbrowser-design-0.1.0.tgz.sha256 \
  --version 0.1.0 \
  --commit "$(git rev-parse HEAD)"
```
