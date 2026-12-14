export const PACKAGE_NAME = "@xenonbrowser/design";

export const CSS_LAYERS = Object.freeze(["xenon.tokens", "xenon.base", "xenon.controls"]);

export const STYLE_EXPORTS = Object.freeze({
  default: "@xenonbrowser/design/styles",
  index: "@xenonbrowser/design/styles/index.css",
  tokens: "@xenonbrowser/design/styles/tokens.css",
  base: "@xenonbrowser/design/styles/base.css",
});

export const ASSET_EXPORTS = Object.freeze({
  surfaceGrid: "@xenonbrowser/design/assets/surface-grid.svg",
});

export const EXPORTS = Object.freeze({
  packageJson: "@xenonbrowser/design/package.json",
  styles: STYLE_EXPORTS,
  assets: ASSET_EXPORTS,
});
