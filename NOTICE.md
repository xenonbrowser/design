# Notices

Xenon Design (`@xenonbrowser/design`) provides shared CSS tokens, scoped stylesheets, and static assets for Xenon Browser and Xenon Sync.

## Provenance and redistribution

- All foundation stylesheets (`src/styles/*.css`), package metadata (`src/index.js`, `src/index.d.ts`), and the geometric surface grid (`src/assets/surface-grid.svg`) are original works of the Xenon Design project.
- Consumer repositories (`xenonbrowser/browser`, `xenonbrowser/sync`) maintain their own repository licenses; do not assume licenses apply interchangeably across repositories.
- Any third-party fonts, icons, or artwork added to `@xenonbrowser/design` in future changes must document their upstream provenance, license text, and redistribution terms in this file before shipping.
- `@xenonbrowser/design` ships no remote font loaders, third-party CDN references, or telemetry scripts. Every shipped asset resolves locally from the pinned source tree or package archive.
