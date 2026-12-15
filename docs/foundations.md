# Design foundations, roles, and overrides

`@xenonbrowser/design` establishes one authoritative set of brand assets, typography, themes, and semantic CSS custom
properties shared by Xenon Browser and Xenon Sync. Consumers consume these tokens directly instead of copying a palette,
introducing a remote font host, or applying a global CSS reset.

The original Xenon Browser website (`xenon-browser/site/`) remains intact until its dedicated migration ticket.

## Cascade layers and scoping

`@xenonbrowser/design/styles/index.css` declares three cascade layers in fixed order:

```css
@layer xenon.tokens, xenon.base, xenon.controls;
```

- **`xenon.tokens`** (`tokens.css`, `themes.css`): authoritative scale tokens, semantic theme palettes, and reduced-motion
  duration resets.
- **`xenon.base`** (`base.css`): scoped surface, typography, link, inline code, focus visibility, atmospheric layer, and
  reduced-motion foundations.
- **`xenon.controls`** (`controls.css`): scoped accessible control, navigation, row, filter, dialog, and inline state
  rules. See [docs/controls.md](controls.md).

`@xenonbrowser/design` ships **no global reset** on `html`, `body`, or `*`. Every base rule is scoped to
`[data-xn-surface]` so consumer layouts, print styles, and framework stylesheets remain undisturbed. Unlayered consumer
CSS (or a layer declared after `xenon.controls`) overrides package tokens and rules cleanly without `!important`.

## Treatments and themes

Two visual treatments share the exact same 42 semantic tokens with full role parity in light and dark themes:

| Attribute | Treatment | Default theme behavior | Intended surfaces |
| --- | --- | --- | --- |
| `data-xn-surface="app"` | Restrained application | Follows `prefers-color-scheme`; override with `data-xn-theme="light"` or `data-xn-theme="dark"` | Dashboards, settings, authentication, extensions, portals |
| `data-xn-surface="patterned"` | Restrained application with subtle dot grid | Follows `prefers-color-scheme`; override with `data-xn-theme` | Utility canvases, empty states, preview surfaces |
| `data-xn-surface="marketing"` | Atmospheric marketing | Defaults to deep-indigo dark (`#0f1d52`) with starfield; supports `data-xn-theme="light"` with full semantic parity | Public marketing pages, subpages, launch stories |

Optional marketing modifiers:

- `data-xn-burst="subpage"` on `[data-xn-surface="marketing"]` adds the radial `warp.svg` streak burst aligned to
  `--xn-marketing-burst-focus` and `--xn-marketing-burst-reach`.
- `[data-xn-warp-stage]`, `[data-xn-warp-ring]`, and `[data-xn-warp-glow]` provide a scoped ambient warp stage that
  switches automatically to a static single ring under `@media (prefers-reduced-motion: reduce)`.
- `data-xn-heading="hero"` on a marketing heading applies the pale-ice display gradient (with a `forced-colors: active`
  fallback to `CanvasText`).
- `data-xn-font="display"` opts an element on any surface (such as an application brand lockup) into `Unbounded`.

Set `data-xn-theme="light"` or `data-xn-theme="dark"` on `<html>` for a page-wide theme, or directly on a
`[data-xn-surface]` element to scope a nested surface to a different theme.

## Semantic roles

Always bind components and layouts to semantic `--xn-*` tokens rather than raw brand hex values:

- **Surfaces:** `--xn-color-surface` (page canvas), `--xn-color-surface-subtle` (secondary bands/sidebars),
  `--xn-color-surface-raised` (elevated containers/inputs), `--xn-color-surface-glass` (translucent chrome),
  `--xn-color-surface-overlay` (modal scrims).
- **Text:** `--xn-color-text` (primary ink), `--xn-color-text-secondary` (body paragraphs/subheadings),
  `--xn-color-text-muted` (metadata/captions), `--xn-color-text-inverse` (ink on dark/inverted surfaces).
- **Borders:** `--xn-color-border` (default), `--xn-color-border-subtle` (hairline dividers),
  `--xn-color-border-strong` (high-contrast control edges, >= 3:1 against all surface tiers).
- **Accents & links:** `--xn-color-accent`, `--xn-color-accent-hover`, `--xn-color-accent-subtle`,
  `--xn-color-accent-text`, `--xn-color-accent-secondary` (violet aura), `--xn-color-link`, `--xn-color-link-hover`,
  `--xn-color-link-underline`, `--xn-color-code-bg`, `--xn-color-code-text`.
- **Statuses:** `--xn-color-success`, `--xn-color-warning`, `--xn-color-danger`, `--xn-color-info`, each paired with
  `*-bg` and `*-border` tokens meeting WCAG 2.1 AA contrast (>= 4.5:1) in every theme and treatment.
- **Typography:** `--xn-font-display` (`Unbounded` bundled locally), `--xn-font-sans` (system UI body face),
  `--xn-font-mono`, `rem`-based `--xn-text-*` scale (proportional browser text scaling), `--xn-weight-*`,
  `--xn-leading-*`, `--xn-tracking-*`, `--xn-measure-*`.
- **Layout, geometry & elevation:** `--xn-space-0`..`--xn-space-24`, `--xn-container-max` (`70rem`),
  `--xn-container-gutter`, `--xn-radius-xs`..`--xn-radius-pill`, `--xn-shadow-xs`..`--xn-shadow-lg`,
  `--xn-shadow-glow`, `--xn-shadow-inset-highlight`.
- **Focus:** `--xn-focus-color`, `--xn-focus-offset-color`, `--xn-focus-width`, `--xn-focus-offset`, `--xn-focus-ring`
  (double-ring shadow plus `outline: 2px solid transparent` for Windows Forced Colors).
- **Layering:** `--xn-z-behind` (`-1`), `--xn-z-base` (`0`), `--xn-z-raised` (`10`), `--xn-z-sticky` (`20`),
  `--xn-z-overlay` (`40`), `--xn-z-modal` (`60`), `--xn-z-popover` (`80`), `--xn-z-toast` (`100`).
- **Motion:** `--xn-duration-instant`..`--xn-duration-ambient`, `--xn-ease-standard`, `--xn-ease-decelerate`,
  `--xn-ease-spring`. `@media (prefers-reduced-motion: reduce)` zeros all motion durations and disables animations and
  transitions inside `[data-xn-surface]`.

## Consumer override patterns

Override individual tokens in your own stylesheet without copying the palette or adding `!important`:

```css
/* Narrow the reading column or tune a section's accent without duplicating the theme */
[data-xn-surface="app"].settings-pane {
  --xn-container-max: 56rem;
  --xn-color-accent: var(--xn-color-accent-secondary);
}
```

### Offline, nested-route, and bundler asset resolution

All stylesheet `url(...)` declarations inside `src/styles/` use relative `../assets/...` paths (`../assets/fonts/Unbounded.woff2`,
`../assets/stars.svg`, `../assets/warp.svg`, `../assets/surface-grid.svg`):

- **Static HTML and nested routes:** Copy `src/styles/`, `src/assets/`, and `NOTICE.md` side by side into your output
  directory (for example `vendor/xenon-design/styles/`, `vendor/xenon-design/assets/`, and `vendor/xenon-design/NOTICE.md`).
  Because CSS resolves `url(...)` relative to the stylesheet, pages at `/`, `/nested/page/`, or `file://` resolve every
  font and SVG locally with no root-relative `/` assumptions.
- **Bundled apps (Vite/Rollup/extensions):** Import `@xenonbrowser/design/styles/index.css` and any needed asset export
  such as `@xenonbrowser/design/assets/symbol.svg`, plus `@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt?url`
  and `@xenonbrowser/design/NOTICE.md?url` so redistributed bundles carry the required notices. Bundlers rewrite relative
  URLs automatically, including with `base: "./"` for offline extension bundles.
- **Redistribution notices:** Keep both `NOTICE.md` and `src/assets/fonts/Unbounded-LICENSE.txt` in the final build
  output whenever redistributing the bundled `Unbounded.woff2` font.

## Visual comparison with the existing Browser marketing page

Comparing the local static marketing fixture (`tests/fixtures/static-consumer/index.html`) against
`xenon-browser/site/src/style.css`:

- **Matched verbatim:** Deep-indigo atmospheric field (`#0f1d52`..`#15286a`..`#0b143b`), top fade cap, primary ice text
  (`#f0f6ff`), secondary haze text (`#b5c4e4`), cyan glint links (`#99d4ff` / `#ccebff`), violet aura (`#8b6bff`),
  Unbounded variable display font (`200 900`), system body copy face, pale-ice hero heading gradient, `symbol.svg`,
  `stars.svg` (`60rem` tiling), and `warp.svg` burst geometry.
- **Intentional differences:**
  1. **Muted ink contrast lift:** The original site used `--muted: #8495ba` (5.30:1 on `#0f1d52`, 4.53:1 on `#15286a`,
     dropping below 4.5:1 on elevated panels). `--xn-brand-muted` preserves `#8495ba` as a reference primitive while
     `--xn-color-text-muted` on dark marketing surfaces is lifted slightly to `#98a9cc` so muted copy stays >= 5.4:1
     even on `--xn-color-surface-raised` (`#1a2d6e`).
  2. **Scoped foundations instead of global resets:** Unlike `site/src/style.css`, `@xenonbrowser/design` never resets
     `html`, `body`, or `*`, allowing coexistence with Sync's dashboard, print rules, and browser extensions.
  3. **Relative asset URLs:** Replaced `/fonts/Unbounded.woff2`, `/stars.svg`, and `/warp.svg` with `../assets/...` so
     static nested routes and offline builds resolve every resource locally.
  4. **Double-ring accessible focus:** `[data-xn-surface] :focus-visible` uses a surface-offset double ring plus
     `outline: 2px solid transparent` so keyboard focus stays visible over bright controls and in Forced Colors mode.
  5. **Excluded product artwork and page controls:** Native app icons (`icon.png`), Open Graph images, screenshots,
     device frames, and site-specific interactive widgets stay in `xenon-browser/site/` and are not packaged here.
