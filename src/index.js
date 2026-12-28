export const PACKAGE_NAME = "@xenonbrowser/design";

export const PACKAGE_REPOSITORY = "xenonbrowser/design";

export const CSS_LAYERS = Object.freeze(["xenon.tokens", "xenon.base", "xenon.controls"]);

export const THEMES = Object.freeze(["light", "dark"]);

export const TREATMENTS = Object.freeze(["app", "marketing"]);

export const DENSITIES = Object.freeze(["comfortable", "compact"]);

export const STATUS_TONES = Object.freeze(["info", "success", "warning", "error"]);

export const BUTTON_VARIANTS = Object.freeze(["icon", "primary", "secondary", "ghost", "danger"]);

export const STYLE_EXPORTS = Object.freeze({
  default: "@xenonbrowser/design/styles",
  index: "@xenonbrowser/design/styles/index.css",
  fonts: "@xenonbrowser/design/styles/fonts.css",
  tokens: "@xenonbrowser/design/styles/tokens.css",
  themes: "@xenonbrowser/design/styles/themes.css",
  base: "@xenonbrowser/design/styles/base.css",
  controls: "@xenonbrowser/design/styles/controls.css",
});

export const ASSET_EXPORTS = Object.freeze({
  surfaceGrid: "@xenonbrowser/design/assets/surface-grid.svg",
  symbol: "@xenonbrowser/design/assets/symbol.svg",
  syncSymbol: "@xenonbrowser/design/assets/sync-symbol.svg",
  syncIcon: "@xenonbrowser/design/assets/sync-icon.svg",
  stars: "@xenonbrowser/design/assets/stars.svg",
  warp: "@xenonbrowser/design/assets/warp.svg",
  unboundedFont: "@xenonbrowser/design/assets/fonts/Unbounded.woff2",
  unboundedLicense: "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt",
});

export const CHECK_EXPORTS = Object.freeze({
  default: "@xenonbrowser/design/check",
  updateProposal: "@xenonbrowser/design/check/update-proposal",
  cli: "@xenonbrowser/design/check/cli",
});

export const EXPORTS = Object.freeze({
  packageJson: "@xenonbrowser/design/package.json",
  notice: "@xenonbrowser/design/NOTICE.md",
  trademarks: "@xenonbrowser/design/TRADEMARKS.md",
  styles: STYLE_EXPORTS,
  assets: ASSET_EXPORTS,
  check: CHECK_EXPORTS,
});
