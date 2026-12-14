import "@xenonbrowser/design/styles/index.css";
import { ASSET_EXPORTS, PACKAGE_NAME, STYLE_EXPORTS } from "@xenonbrowser/design";

const root = document.querySelector("#app");
if (root) {
  root.setAttribute("data-package", PACKAGE_NAME);
  root.setAttribute("data-style-entry", STYLE_EXPORTS.index);
  root.setAttribute("data-asset-entry", ASSET_EXPORTS.surfaceGrid);
  root.textContent = PACKAGE_NAME;
}
