export declare const PACKAGE_NAME = "@xenonbrowser/design";

export declare const CSS_LAYERS: readonly ["xenon.tokens", "xenon.base", "xenon.controls"];

export declare const STYLE_EXPORTS: Readonly<{
  readonly default: "@xenonbrowser/design/styles";
  readonly index: "@xenonbrowser/design/styles/index.css";
  readonly tokens: "@xenonbrowser/design/styles/tokens.css";
  readonly base: "@xenonbrowser/design/styles/base.css";
}>;

export declare const ASSET_EXPORTS: Readonly<{
  readonly surfaceGrid: "@xenonbrowser/design/assets/surface-grid.svg";
}>;

export declare const EXPORTS: Readonly<{
  readonly packageJson: "@xenonbrowser/design/package.json";
  readonly styles: typeof STYLE_EXPORTS;
  readonly assets: typeof ASSET_EXPORTS;
}>;
