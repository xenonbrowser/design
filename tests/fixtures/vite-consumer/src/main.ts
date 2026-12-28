import "./consumer-compat.css";
import "@xenonbrowser/design/styles/index.css";
import symbolUrl from "@xenonbrowser/design/assets/symbol.svg";
import unboundedLicenseUrl from "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt?url";
import noticeUrl from "@xenonbrowser/design/NOTICE.md?url";
import trademarksUrl from "@xenonbrowser/design/TRADEMARKS.md?url";
import {
  ASSET_EXPORTS,
  BUTTON_VARIANTS,
  DENSITIES,
  PACKAGE_NAME,
  STATUS_TONES,
  STYLE_EXPORTS,
  THEMES,
  TREATMENTS,
} from "@xenonbrowser/design";
import { renderControlsShowcase } from "./ControlsShowcase.js";

const root = document.querySelector("#app");
if (root) {
  root.setAttribute("data-package", PACKAGE_NAME);
  root.setAttribute("data-style-entry", STYLE_EXPORTS.index);
  root.setAttribute("data-controls-entry", STYLE_EXPORTS.controls);
  root.setAttribute("data-asset-entry", ASSET_EXPORTS.symbol);
  root.setAttribute("data-themes", THEMES.join(","));
  root.setAttribute("data-treatments", TREATMENTS.join(","));
  root.setAttribute("data-densities", DENSITIES.join(","));
  root.setAttribute("data-status-tones", STATUS_TONES.join(","));
  root.setAttribute("data-button-variants", BUTTON_VARIANTS.join(","));
  root.setAttribute("data-symbol-url", symbolUrl);
  root.setAttribute("data-license-url", unboundedLicenseUrl);
  root.setAttribute("data-notice-url", noticeUrl);
  root.setAttribute("data-trademarks-url", trademarksUrl);
  root.innerHTML = renderControlsShowcase();
}
