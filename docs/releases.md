# Releases, compatibility, and rollback

`@xenonbrowser/design` delivers a single framework-independent package published to the public `@xenonbrowser` npm
organization alongside immutable Git commit pins and GitHub Release archives. No separate Design website or long-lived
npm publish token is required.

## Compatibility contract

- **Public exports:** Consumers import only documented subpaths in `package.json` `"exports"` (`@xenonbrowser/design`,
  `@xenonbrowser/design/NOTICE.md`, `@xenonbrowser/design/TRADEMARKS.md`,
  `@xenonbrowser/design/styles`, `@xenonbrowser/design/styles/*.css`, `@xenonbrowser/design/assets/*`, `@xenonbrowser/design/package.json`).
  Internal layout outside `"exports"` is not part of the public contract.
- **CSS cascade layers:** `@xenonbrowser/design/styles/index.css` declares `@layer xenon.tokens, xenon.base, xenon.controls;`
  in that fixed order. Adding tokens or scoped selectors within a layer is non-breaking; removing or renaming an
  exported subpath, layer, or documented custom property requires a breaking version bump.
- **Zero runtime dependencies:** `@xenonbrowser/design` ships no `dependencies`, no lifecycle build scripts (`prepare`,
  `postinstall`), no remote font loaders, and no telemetry.
- **Source, archive, and npm equivalence:** A full Git commit pin (`github:xenonbrowser/design#<40-char-sha>`), the
  reproducible GitHub Release archive (`xenonbrowser-design-<version>.tgz`), and the published `@xenonbrowser/design`
  npm package expose the exact same CSS, JS, and asset `"exports"` targets. The release workflow publishes the exact
  verified `.tgz` archive directly to npm, so the npm tarball and GitHub Release archive are byte-for-byte identical.
  When a release is dispatched for a tag whose semver differs from the committed `package.json` `version`, the archive's
  `package/package.json` and `.manifest.json` carry the release tag's version while the Git pin retains the committed
  `version` field.

## Registry installs, immutable source pins, and consumer rollback

Install a published version from npm:

```json
{
  "dependencies": {
    "@xenonbrowser/design": "0.1.0"
  }
}
```

Or pin `@xenonbrowser/design` to a full 40-character commit SHA in the consumer's `package.json` and commit the updated
`pnpm-lock.yaml`:

```json
{
  "dependencies": {
    "@xenonbrowser/design": "github:xenonbrowser/design#<40-char-commit-sha>"
  }
}
```

To roll back a consumer independently:

1. Revert the `@xenonbrowser/design` version, commit SHA, or `.tgz` URL in the consumer's `package.json` to the previous
   known-good revision.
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
5. **Public npm publication with OIDC provenance:** The `publish-npm` job runs in the protected `npm` GitHub environment
   (restricted to `main`) with `id-token: write`, re-verifies the downloaded archive, and runs
   `scripts/publish-npm.mjs --commit "$COMMIT_SHA" --provenance` (adding `--prerelease` for prerelease tags so they
   publish under `next` instead of `latest`). Because npm's GitHub Actions provenance attests `GITHUB_SHA`, a fresh
   publication requires the selected commit to match the workflow run's `main` head (`COMMIT_SHA == GITHUB_SHA`) so the
   attested commit always matches the packaged archive. Re-running a release for the same version and commit checks npm
   first: if the version is already published with the exact same tarball SHA-512 integrity hash and a valid SLSA v1
   provenance attestation for `xenonbrowser/design`, `.github/workflows/release.yml`, and `COMMIT_SHA`, the step skips
   publishing idempotently (even if newer commits have merged to `main` since); otherwise it fails instead of tagging a
   mismatched or unattested release.
6. **Tag last:** Only after verification, packaging, and npm publication succeed does the `release` job run
   `release-tag` on `needs.preflight.outputs.sha` and create (or idempotently update on retry) the GitHub Release with
   `--verify-tag`.

Every action across `ci.yml`, `release.yml`, and `release-freeze.yml` is pinned to a full 40-character commit SHA.

## Local validation (without cutting a release)

Validate the release workflow contract, archive reproducibility, packaged contents, and offline npm publish dry-run
locally:

```sh
pnpm run pack:verify
pnpm run publish:dry-run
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
