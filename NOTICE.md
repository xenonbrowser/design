# Notices

Xenon Design (`@xenonbrowser/design`) provides shared CSS tokens, themes, scoped foundation stylesheets, and static brand assets for Xenon Browser and Xenon Sync.

Xenon reserves its trademark rights, including under GPLv3 §7(e) where applicable. Independent Xenon brand artwork is licensed separately. See [Xenon marks and design assets](TRADEMARKS.md) for current and historical designs, redistribution and merchandise.

## File provenance and redistribution

Every shipped file in `@xenonbrowser/design` resolves locally from the pinned source tree, GitHub Release archive, or npm package with zero remote font loaders, third-party CDN references, or telemetry scripts.

| Shipped file | Origin / provenance | License & redistribution terms |
| --- | --- | --- |
| `src/index.js`, `src/index.d.ts` | Original work of the Xenon Design project (`xenonbrowser/design`). | Distributed with `@xenonbrowser/design`. |
| `src/check/**/*.js`, `src/check/**/*.d.ts` | Original reusable visual, accessibility, asset drift, and update-proposal checker of `@xenonbrowser/design` (zero runtime dependencies). | Distributed with `@xenonbrowser/design`. |
| `src/styles/index.css` | Original cascade-layer entry point of `@xenonbrowser/design`. | Distributed with `@xenonbrowser/design`. |
| `src/styles/fonts.css` | Local `@font-face` declaration referencing `src/assets/fonts/Unbounded.woff2`. | Distributed with `@xenonbrowser/design`. |
| `src/styles/tokens.css` | Authoritative CSS custom property scale derived from `xenonbrowser/browser` `site/src/style.css` visual foundations. | Distributed with `@xenonbrowser/design`. |
| `src/styles/themes.css` | Light and dark restrained application themes and atmospheric marketing themes derived from `xenonbrowser/browser` `site/src/style.css`. | Distributed with `@xenonbrowser/design`. |
| `src/styles/base.css` | Scoped `[data-xn-surface]` foundation styles for `@xenonbrowser/design`. | Distributed with `@xenonbrowser/design`. |
| `src/styles/controls.css` | Scoped `@layer xenon.controls` accessible control, navigation, row, filter, dialog, and status styles for `@xenonbrowser/design`. | Distributed with `@xenonbrowser/design`. |
| `src/assets/surface-grid.svg` | Original geometric dot pattern of the Xenon Design project. | Distributed with `@xenonbrowser/design`. |
| `src/assets/symbol.svg` | Faceted Xenon X symbol extracted verbatim from `xenonbrowser/browser` `site/src/symbol.svg` (originally the Symbol layer of the Xenon Browser app icon). | For public identification, preserve the X geometry and gradients. Native app icons (`icon.png`), Open Graph images, and product screenshots remain outside this package. |
| `src/assets/sync-symbol.svg` | Original Xenon Sync Warp Orbit brand mark of the Xenon Design project, combining `src/assets/symbol.svg` with a faceted 3D orbital sync ring. | Distributed with `@xenonbrowser/design`. |
| `src/assets/sync-icon.svg` | Original Xenon Sync rounded-square SVG app icon of the Xenon Design project, placing `src/assets/sync-symbol.svg` over the cosmic indigo warp field. | Distributed with `@xenonbrowser/design`. |
| `src/assets/stars.svg` | Repeating starfield background extracted verbatim from `xenonbrowser/browser` `site/src/stars.svg`. | Distributed with `@xenonbrowser/design`. |
| `src/assets/warp.svg` | Radial blue and violet streak burst extracted verbatim from `xenonbrowser/browser` `site/src/warp.svg`. | Distributed with `@xenonbrowser/design`. |
| `src/assets/fonts/Unbounded.woff2` | Unbounded variable display font (Latin subset, weights 200–900) extracted verbatim from `xenonbrowser/browser` `site/src/fonts/Unbounded.woff2`. Upstream: Copyright 2022 The Unbounded Project Authors (`https://github.com/googlefonts/unbounded`). | Licensed under the **SIL Open Font License, Version 1.1 (OFL-1.1)**. See terms below and `src/assets/fonts/Unbounded-LICENSE.txt`. |
| `src/assets/fonts/Unbounded-LICENSE.txt` | Verbatim copyright notice and full SIL Open Font License, Version 1.1 text from `xenonbrowser/browser` `site/src/fonts/Unbounded-LICENSE.txt`. | Required notice accompanying every redistribution or bundle of `src/assets/fonts/Unbounded.woff2`. |

## Third-party font redistribution terms (SIL OFL 1.1)

`src/assets/fonts/Unbounded.woff2` is Font Software copyright 2022 The Unbounded Project Authors and licensed exclusively under the SIL Open Font License, Version 1.1 (`src/assets/fonts/Unbounded-LICENSE.txt`):

1. Neither the Font Software nor any of its individual components may be sold by itself.
2. Every copy or consumer bundle that redistributes `Unbounded.woff2` must retain the copyright notice and full SIL OFL 1.1 license text (`src/assets/fonts/Unbounded-LICENSE.txt` and this `NOTICE.md`).
3. Modified versions of the Font Software may not use any Reserved Font Names without explicit written permission from the Copyright Holders.
4. The Font Software, modified or unmodified, must remain distributed solely under the SIL Open Font License, Version 1.1.

## Repository license boundaries

- Consumer repositories (`xenonbrowser/browser`, `xenonbrowser/sync`) and `@xenonbrowser/design` maintain independent licensing and redistribution terms; do not assume the Browser and Sync repository licenses apply interchangeably.
- Product artwork, screenshots, native iOS/iPadOS app icons (`icon.png`), and marketing videos stay owned by their respective product repositories and are intentionally excluded from `@xenonbrowser/design`.
- Any future third-party fonts, icons, or artwork added to `@xenonbrowser/design` must document their upstream provenance, verbatim license text, and redistribution terms here before shipping.
