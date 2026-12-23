# Reusable visual, accessibility, asset drift, and update-proposal checks

`@xenonbrowser/design/check` exports one framework-independent verification harness and configuration contract shared by
`xenonbrowser/design`, `xenonbrowser/browser`, and `xenonbrowser/sync`. It runs locally and in CI against compiled
static HTML and React/Vite outputs over a loopback HTTP server with zero deployed sites, zero live accounts, and zero
runtime dependencies in `@xenonbrowser/design`.

## Exports

| Export | Target | Purpose |
| --- | --- | --- |
| `@xenonbrowser/design/check` | `src/check/index.js` | `runDesignChecks`, `defineDesignCheckConfig`, `validateDesignCheckConfig`, `launchPinnedBrowser`, `runSourceAudit`, `runBrowserAudit`, `writeReviewArtifacts`, `diffPng`, `VIEWPORT_MATRIX`, `PINNED_BROWSER`, `PROFILES`, `CHECK_MODES`, and update-proposal helpers. |
| `@xenonbrowser/design/check/update-proposal` | `src/check/update-proposal.js` | `validateUpdateProposal` and `selectNextDesignRelease` for consumer-owned update proposals using offline release metadata. |
| `@xenonbrowser/design/check/cli` | `src/check/cli.js` | CLI entry (`check`, `update-baselines --reason "..."`, `validate-proposal --input <file.json>`). |

## Configuration contract

Consumers author one config via `defineDesignCheckConfig(...)`:

```js
import { defineDesignCheckConfig, VIEWPORT_MATRIX } from "@xenonbrowser/design/check";

export default defineDesignCheckConfig({
  consumer: "xenonbrowser/browser",
  targets: [
    {
      id: "site-marketing",
      kind: "static",
      rootDir: "./site/dist",
      entryPath: "index.html",
      profiles: ["marketing", "app"],
      viewports: VIEWPORT_MATRIX.map((v) => v.id),
      modes: ["light", "dark", "reduced-motion", "large-text", "rtl", "keyboard-focus"],
      snapshots: [{ id: "site-desktop-dark", viewport: "desktop", mode: "dark" }],
    },
  ],
  sourceAudit: {
    roots: ["./site/src"],
    allowedVendoredDirs: ["vendor/xenon-design"],
    exceptions: [
      {
        rule: "hardcoded-brand-value",
        pathGlob: "product-art/**",
        reason: "Product-specific illustration backdrop outside shared UI tokens",
        owner: "xenonbrowser/browser",
      },
    ],
  },
  visual: {
    baselineDir: "./tests/visual-baselines",
    artifactDir: "./dist/design-check-artifacts",
    maxPixelDiffRatio: 0,
    maxChannelDelta: 0,
  },
});
```

Contract guards enforced by `validateDesignCheckConfig`:

- **No broad screenshot thresholds:** `visual.maxPixelDiffRatio` defaults to `0` and rejects any value above `0.005`
  (`0.5%`); `visual.maxChannelDelta` defaults to `0` and rejects any value above `4`.
- **Documented exceptions only:** Every entry in `sourceAudit.exceptions` must name a specific `rule`, `pathGlob`, and
  non-empty `reason` (at least 5 characters). Applied exceptions are logged in `report.json` rather than silently
  suppressed.
- **No auto-approval in CI:** `visual.updateBaselines: true` throws immediately whenever `CI=true` or `CI=1`.

## Pinned deterministic matrix

### Browser and determinism pins

- **Browser:** `playwright-core@1.64.1` pinned to Chromium Headless Shell revision `1248` (`156.0.8078.4`), launched
  with `--font-render-hinting=none --disable-lcd-text --force-color-profile=srgb`.
- **Fonts:** Waits for `document.fonts.ready` and verifies the bundled `Unbounded` face loaded when display typography
  is present.
- **Motion and synthetic data:** Injects a frozen synthetic clock (`DEFAULT_SYNTHETIC_CLOCK_ISO`), disables animations
  and text carets during screenshot capture, and runs entirely against local synthetic fixtures on `127.0.0.1`.
- **Network isolation:** Every non-loopback request is aborted and recorded as `unexpected-third-party-request`.

### Desktop, phone, and iPhone Duo viewport matrix (`VIEWPORT_MATRIX`)

| Viewport ID | Size (CSS px) | Scale | Touch / Mobile | Category | Breakpoints exercised |
| --- | --- | --- | --- | --- | --- |
| `desktop` | `1440×900` | `1` | `false` | `desktop` | Full container (`70rem`), desktop app sidebar |
| `phone-compact-portrait` | `320×568` | `2` | `true` | `phone` | WCAG 320px reflow floor, `<= 34rem`, `pointer: coarse` |
| `phone-portrait` | `390×844` | `2` | `true` | `phone` | Standard iPhone portrait, `<= 34rem`, `pointer: coarse` |
| `phone-landscape` | `844×390` | `2` | `true` | `phone` | Short landscape height (`<= 28rem`), `pointer: coarse` |
| `duo-cover-portrait` | `375×620` | `2` | `true` | `duo` | Folded Duo cover portrait (`<= 34rem`) |
| `duo-cover-landscape` | `620×375` | `2` | `true` | `duo` | Folded Duo cover landscape (`<= 48rem` and `<= 28rem`) |
| `duo-unfolded-portrait` | `744×960` | `2` | `true` | `duo` | Unfolded Duo inner portrait (`<= 48rem` sidebar collapse) |
| `duo-unfolded-landscape` | `960×744` | `2` | `true` | `duo` | Unfolded Duo inner landscape (`<= 62rem` burst, desktop sidebar) |

### Profiles and modes

- **Profiles:** `marketing` (`[data-xn-surface="marketing"]`) and `app` (`[data-xn-surface="app"]`,
  `[data-xn-surface="patterned"]`).
- **Modes (`CHECK_MODES`):** `light`, `dark`, `reduced-motion`, `large-text` (200% root font scaling), `rtl` (with LTR
  isolation verified on `[data-xn-code-block]`, `[data-xn-code-input]`, and `[data-xn-code-group]`), and
  `keyboard-focus` (live `Tab` traversal verifying visible `:focus-visible` indicators).

## Drift rules and intentional exceptions

- `hardcoded-brand-value`: Xenon brand hex values in consumer CSS outside `@xenonbrowser/design` and
  `allowedVendoredDirs`.
- `duplicate-font-or-logo`: Duplicate copies of packaged fonts/artwork matched by filename or SHA-256 hash, or duplicate
  `@font-face` declarations for `Unbounded`.
- `divergent-control`: Redefining `@layer xenon.controls`, using `!important` or `outline: none` on `[data-xn-*]`, or
  using non-native `<div data-xn-button>` / `<span data-xn-button>`.
- `token-drift`: Compiled or computed semantic `--xn-*` tokens diverging from the installed `@xenonbrowser/design`
  definitions.
- `broken-local-asset` / `broken-runtime-asset`: Missing local files, corrupt WOFF2 headers, missing `NOTICE.md` /
  `Unbounded-LICENSE.txt` alongside bundled `Unbounded.woff2`, failed HTTP loads, broken `<img>`, or unloaded
  `Unbounded`.
- `remote-runtime-load` / `unexpected-third-party-request`: Remote CSS/HTML resource loads or live non-loopback network
  requests.
- `inaccessible-control` / `layout-overflow` / `reduced-motion-violation` / `large-text-violation` / `rtl-violation`:
  Missing accessible names or tooltips on icon buttons, unlabeled inputs, broken `aria-describedby` / `aria-labelledby`,
  sub-44px touch targets on coarse-pointer viewports, WCAG AA contrast < 4.5:1, missing focus indicators, or horizontal
  overflow / mobile layout viewport expansion.
- `visual-regression` / `missing-visual-baseline`: Pixel shift against committed platform PNG baselines.

Scope checks to Xenon-owned UI source roots. Document intentional exceptions (such as product-specific illustrations,
native app icons, or third-party legal notice links) via `sourceAudit.exceptions` with explicit `rule`, `pathGlob`,
`reason`, and `owner`.

## Actionable review artifacts, baseline approval, and rollback

Every run with `visual.artifactDir` writes:

- `report.json` — machine-readable summary, browser pin metadata, matrix results, findings, and applied exceptions.
- `report.html` — self-contained offline HTML diff viewer with findings and side-by-side Expected / Actual / Diff PNGs.
- `diffs/<id>.expected.png`, `diffs/<id>.actual.png`, `diffs/<id>.diff.png` — exported for every visual regression.
- `captures/<id>.png` — exported when `saveEvidence: true`.

In CI (`.github/workflows/ci.yml`), the `design` job uploads `dist/design-check-artifacts` as the
`xenon-design-check-artifacts` workflow artifact on `if: always()`. The test suite writes one report per target, in
`dist/design-check-artifacts/<target-id>/`.

### Approving a visual baseline change

1. Never update baselines automatically in CI (`updateBaselines: true` is rejected when `CI=true`).
2. Run the local baseline approval script with a concrete explanation:

   ```sh
   pnpm run baselines:update --reason "Explain the intentional visual change"
   ```

3. Refresh Linux (`ubuntu-24.04`) baselines when updating shared styles or fixtures so CI verifies exact pixel parity:

   ```sh
   docker run --rm --platform linux/amd64 -v "$PWD:/host" ubuntu:24.04 bash -lc '
     apt-get update && apt-get install -y curl ca-certificates libatomic1 tar xz-utils &&
     curl -fsSL https://nodejs.org/dist/v26.14.0/node-v26.14.0-linux-x64.tar.xz | tar -xJ -C /usr/local --strip-components=1 &&
     npm install -g pnpm@12.16.1 &&
     mkdir -p /work && tar -C /host --exclude=node_modules --exclude=dist --exclude=.git -cf - . | tar -C /work -xf - &&
     cd /work && pnpm install --frozen-lockfile &&
     pnpm exec playwright-core install --with-deps chromium-headless-shell &&
     pnpm run baselines:update --reason "Explain the intentional visual change" &&
     mkdir -p /host/tests/baselines/png/linux &&
     cp -r /work/tests/baselines/png/linux/. /host/tests/baselines/png/linux/ &&
     cp /work/tests/baselines/manifest.json /host/tests/baselines/manifest.json
   '
   ```

4. Inspect every changed PNG in `tests/baselines/png/<platform>/` and its SHA-256 entry in `tests/baselines/manifest.json`.
5. Commit the updated PNGs and `tests/baselines/manifest.json` in a pull request for review.

### Rolling back a baseline change

Revert the commit touching `tests/baselines/` (or restore the prior revision with
`git checkout <known-good-sha> -- tests/baselines`) and rerun `pnpm run check:design`. Consumer repositories roll back
independently by reverting their pinned `@xenonbrowser/design` version/commit SHA and lockfile entry.

## Shared update-proposal validator (`@xenonbrowser/design/check/update-proposal`)

Consumer repositories (`xenonbrowser/browser` and `xenonbrowser/sync`) own their own update scheduling and PR creation,
and call the shared offline validator to verify every proposed `@xenonbrowser/design` update before opening or merging a
dependency PR:

- `selectNextDesignRelease({ current, releaseMetadata, allowPrerelease })`: selects the highest eligible stable release,
  returns `action: "noop"` for current/duplicate/draft/prerelease-only states, and rejects conflicting or moved release
  mappings.
- `validateUpdateProposal({ mode, proposed, current, releaseMetadata, consumerPackageJson, lockfile, buildAssetManifest, expectedPackageFiles })`:
  - Validates `@xenonbrowser/design` package name and `xenonbrowser/design` repository identity.
  - Accepts a matching published release (`mode: "release"`) or an initial explicit 40-character commit pin before the
    first public release (`mode: "commit-pin"` with `github:xenonbrowser/design#<40-char-sha>` and `releases: []`).
  - Rejects conflicting release entries, moved historical tag mappings (`knownTagMappings`), tag/version/commit
    mismatches, drafts, unapproved prereleases, floating specifiers (`^`, `~`, `main`), divergent workspace pins,
    mismatched `pnpm-lock.yaml` entries, tampered or missing built design assets, and unapproved downgrades (allowing
    explicit `allowRollback: true`).
