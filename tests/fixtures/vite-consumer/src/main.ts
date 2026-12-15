import "@xenonbrowser/design/styles/index.css";
import symbolUrl from "@xenonbrowser/design/assets/symbol.svg";
import unboundedLicenseUrl from "@xenonbrowser/design/assets/fonts/Unbounded-LICENSE.txt?url";
import noticeUrl from "@xenonbrowser/design/NOTICE.md?url";
import { ASSET_EXPORTS, PACKAGE_NAME, STYLE_EXPORTS, THEMES, TREATMENTS } from "@xenonbrowser/design";

const root = document.querySelector("#app");
if (root) {
  root.setAttribute("data-package", PACKAGE_NAME);
  root.setAttribute("data-style-entry", STYLE_EXPORTS.index);
  root.setAttribute("data-asset-entry", ASSET_EXPORTS.symbol);
  root.setAttribute("data-themes", THEMES.join(","));
  root.setAttribute("data-treatments", TREATMENTS.join(","));
  root.setAttribute("data-symbol-url", symbolUrl);
  root.setAttribute("data-license-url", unboundedLicenseUrl);
  root.setAttribute("data-notice-url", noticeUrl);
  root.textContent = PACKAGE_NAME;
}
