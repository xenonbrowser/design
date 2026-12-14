export const PACKAGE_NAME = "@xenon/design";

export const CSS_LAYERS = Object.freeze(["xenon.tokens", "xenon.base", "xenon.controls"]);

export const STYLE_EXPORTS = Object.freeze({
  default: "@xenon/design/styles",
  index: "@xenon/design/styles/index.css",
  tokens: "@xenon/design/styles/tokens.css",
  base: "@xenon/design/styles/base.css",
});

export const ASSET_EXPORTS = Object.freeze({
  surfaceGrid: "@xenon/design/assets/surface-grid.svg",
});

export const EXPORTS = Object.freeze({
  packageJson: "@xenon/design/package.json",
  styles: STYLE_EXPORTS,
  assets: ASSET_EXPORTS,
});
