export declare const PACKAGE_NAME = "@xenon/design";

export declare const CSS_LAYERS: readonly ["xenon.tokens", "xenon.base", "xenon.controls"];

export declare const STYLE_EXPORTS: Readonly<{
  readonly default: "@xenon/design/styles";
  readonly index: "@xenon/design/styles/index.css";
  readonly tokens: "@xenon/design/styles/tokens.css";
  readonly base: "@xenon/design/styles/base.css";
}>;

export declare const ASSET_EXPORTS: Readonly<{
  readonly surfaceGrid: "@xenon/design/assets/surface-grid.svg";
}>;

export declare const EXPORTS: Readonly<{
  readonly packageJson: "@xenon/design/package.json";
  readonly styles: typeof STYLE_EXPORTS;
  readonly assets: typeof ASSET_EXPORTS;
}>;
