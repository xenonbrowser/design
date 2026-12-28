export declare const PACKAGE_NAME = "@xenonbrowser/design";

export declare const PACKAGE_REPOSITORY = "xenonbrowser/design";

export declare const CSS_LAYERS: readonly ["xenon.tokens", "xenon.base", "xenon.controls"];

export declare const THEMES: readonly ["light", "dark"];

export declare const TREATMENTS: readonly ["app", "marketing"];

export declare const DENSITIES: readonly ["comfortable", "compact"];

export declare const STATUS_TONES: readonly ["info", "success", "warning", "error"];

export declare const BUTTON_VARIANTS: readonly ["icon", "primary", "secondary", "ghost", "danger"];

export declare const STYLE_EXPORTS: Readonly<{
  readonly default: "@xenonbrowser/design/styles";
  readonly index: "@xenonbrowser/design/styles/index.css";
  readonly fonts: "@xenonbrowser/design/styles/fonts.css";
  readonly tokens: "@xenonbrowser/design/styles/tokens.css";
  readonly themes: "@xenonbrowser/design/styles/themes.css";
  readonly base: "@xenonbrowser/design/styles/base.css";
  readonly controls: "@xenonbrowser/design/styles/controls.css";
}>;

export declare const ASSET_EXPORTS: Readonly<{
  readonly surfaceGrid: "@xenonbrowser/design/assets/surface-grid.svg";
  readonly symbol: "@xenonbrowser/design/assets/symbol.svg";
  readonly syncSymbol: "@xenonbrowser/design/assets/sync-symbol.svg";
  readonly syncIcon: "@xenonbrowser/design/assets/sync-icon.svg";
  readonly stars: "@xenonbrowser/design/assets/stars.svg";
  readonly warp: "@xenonbrowser/design/assets/warp.svg";
  readonly unboundedFont: "@xenonbrowser/design/assets/fonts/Unbounded.woff2";
  readonly unboundedLicense: "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt";
}>;

export declare const CHECK_EXPORTS: Readonly<{
  readonly default: "@xenonbrowser/design/check";
  readonly updateProposal: "@xenonbrowser/design/check/update-proposal";
  readonly cli: "@xenonbrowser/design/check/cli";
}>;

export declare const EXPORTS: Readonly<{
  readonly packageJson: "@xenonbrowser/design/package.json";
  readonly notice: "@xenonbrowser/design/NOTICE.md";
  readonly trademarks: "@xenonbrowser/design/TRADEMARKS.md";
  readonly styles: typeof STYLE_EXPORTS;
  readonly assets: typeof ASSET_EXPORTS;
  readonly check: typeof CHECK_EXPORTS;
}>;
