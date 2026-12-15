# Shared accessible controls and navigation

`@xenonbrowser/design/styles/controls.css` (included automatically by `@xenonbrowser/design/styles/index.css`) provides
scoped CSS, native HTML state contracts, and accessible interaction patterns shared across Xenon Browser's marketing
surfaces and Xenon Sync's application layouts.

All rules live inside `@layer xenon.controls`, bind exclusively to semantic `--xn-*` tokens (never raw brand hex
colors or a second style table), and use CSS logical properties so right-to-left (RTL) locales work without overrides.
Framework bindings, routing, account behavior, and translated strings stay in the consuming applications — `@xenonbrowser/design`
ships zero React or browser runtime dependencies.

## Design principles

- **Native HTML first:** Style real `<a href>`, `<button>`, `<input>`, `<select>`, `<textarea>`, `<fieldset>`, `<nav>`,
  `<dialog>`, `<output>`, and semantic ARIA attributes (`aria-current`, `aria-invalid`, `aria-describedby`, `aria-busy`,
  `aria-disabled`, `aria-expanded`, `aria-pressed`, `aria-selected`) rather than custom clickable `<div>` widgets.
- **Open sections and rows:** Prefer open `[data-xn-section]` bands and hairline-divided `[data-xn-row]` lists over
  nested card wrappers. Reserve raised surfaces for dialogs, filter popovers, inputs, and status banners.
- **Icon-first actions with accessible names and tooltips:** Use `[data-xn-button="icon"]` with a non-empty `aria-label`
  (or `aria-labelledby`) and `[data-xn-tooltip]` for actions. Reserve text buttons (`primary`, `secondary`, `ghost`,
  `danger`) for cases where words carry information an icon cannot, such as a dialog submit or marketing CTA.
- **One style table across treatments and density:** Marketing expressiveness (`[data-xn-surface="marketing"]`) and
  application density (`[data-xn-density="compact"]` / `comfortable`) adjust `--xn-control-*` geometry tokens instead
  of duplicating control definitions.

## Control families and state contracts

### Links (`[data-xn-link]`)

- `[data-xn-link]` — inline prose link using `--xn-color-link` and `--xn-color-link-underline`.
- `[data-xn-link="muted"]` — secondary footer/metadata link.
- `[data-xn-link="ghost"]` — inline flex link with no underline until hover.
- `[data-xn-link="nav"]` — navigation link supporting `aria-current="page"` (horizontal underline accent in top bars;
  inline-start bar and subtle tint inside `[data-xn-nav="vertical"]`).
- `[aria-disabled="true"]` — visually muted and suppresses pointer targeting (`pointer-events: none`); consumers must
  omit `href` or prevent keyboard activation while a link is disabled.

### Buttons, icon buttons, and tooltips (`[data-xn-button]`, `[data-xn-tooltip]`)

- Variants: `data-xn-button="icon"`, `"primary"`, `"secondary"`, `"ghost"`, `"danger"`.
- Icon tones: `data-xn-tone="primary" | "danger" | "ghost"` on `[data-xn-button="icon"]`; compact size via
  `data-xn-size="sm"` (touch hit target automatically expands to `--xn-control-min-target` / `2.75rem` via `::before` on
  `@media (pointer: coarse)` while leaving `::after` free for tooltips).
- States: `:disabled`, `[aria-disabled="true"]`, `[aria-busy="true"]`, `[aria-pressed="true"]`, `[aria-expanded="true"]`.
- Tooltips: add `data-xn-tooltip="Label"` (optional `data-xn-tooltip-placement="bottom"`, `data-xn-tooltip-align="start" | "end"`).
  Tooltips appear on `:hover` and `:focus-visible`, stay hidden when disabled or expanded, adapt to `:dir(rtl)`, and
  complement — never replace — `aria-label` / `aria-labelledby`.

```html
<button
  data-xn-button="icon"
  data-xn-tooltip="Refresh vault"
  type="button"
  aria-label="Refresh vault"
>
  <svg viewBox="0 0 24 24" aria-hidden="true">...</svg>
</button>
```

### Form fields and inputs (`[data-xn-field]`, `[data-xn-input]`, `[data-xn-select]`, `[data-xn-textarea]`)

- Layout: `[data-xn-form]`, responsive two-column `[data-xn-field-row]` (collapses to one column at `max-width: 34rem`),
  `[data-xn-field]`, `[data-xn-form-actions]`.
- Labels & errors: pair `<label data-xn-label for="id">` with `[data-xn-hint]` and `[data-xn-field-error]`. When a field
  is invalid, set `aria-invalid="true"` and reference the error element's `id` in `aria-describedby`.
- Inputs use `font-size: var(--xn-text-base)` (`1rem`) to prevent iOS Safari focus zoom, and `min-block-size` in `rem`
  so 200% browser text zoom never clips input text.
- Language selectors use native `<select data-xn-select="compact" aria-label="...">`.
- Use `[data-xn-sr-only]` for screen-reader-only labels, table action headers, or form honeypot fields.

### Verification and recovery codes (`[data-xn-code-block]`, `[data-xn-code-input]`, `[data-xn-code-group]`)

- `[data-xn-code-block]` — displays recovery codes and device fingerprints in `--xn-font-mono` with `tabular-nums`,
  `user-select: all`, `overflow-wrap: anywhere`, and `direction: ltr; unicode-bidi: isolate` so codes remain readable
  inside RTL layouts.
- `[data-xn-code-input]` — monospace single-field entry supporting `[data-xn-state="valid"]` and `[aria-invalid="true"]`.
- `[data-xn-code-group]` + `[data-xn-code-slot]` — segmented verification code `<fieldset>` with LTR isolation and
  responsive slots that fit narrow phone viewports without horizontal overflow.

### Toggles (`[data-xn-check]`, `[data-xn-switch]`)

- `[data-xn-check]` — wraps native `<input type="checkbox">` or `<input type="radio">` with label text, supporting
  `:checked`, `:indeterminate`, `:disabled`, `[aria-invalid="true"]`, and native `appearance: auto` in Forced Colors.
- `[data-xn-switch]` — works identically on `<input type="checkbox" role="switch" data-xn-switch>` and
  `<button type="button" role="switch" aria-checked="true|false" data-xn-switch>`, paired with `[data-xn-switch-row]`.
  Thumb travel mirrors automatically under `:dir(rtl)`.

### Navigation and layout shells (`[data-xn-header]`, `[data-xn-shell]`, `[data-xn-nav]`, `[data-xn-tabs]`, `[data-xn-footer]`)

- `[data-xn-skip-link]` — visually hidden until `:focus-visible`, pinned to top-start.
- `[data-xn-container]` + `[data-xn-header]` + `[data-xn-brand]` + `[data-xn-nav]` + `[data-xn-actions]` — marketing
  header modeled on Xenon Browser's navigation bar, adapting at narrow (`34rem`) and short-landscape (`28rem` height)
  viewports.
- `[data-xn-shell]` + `[data-xn-sidebar]` + `[data-xn-sidebar-footer]` + `[data-xn-main]` — application shell modeled on
  Xenon Sync's sidebar layout, collapsing smoothly at `max-width: 48rem` with `min-inline-size: 0` on main content.
- `[data-xn-tabs]` (`role="tablist"`), `[data-xn-tab]` (`role="tab"`, `aria-selected`), and `[data-xn-tabpanel]`
  (`role="tabpanel"`).
- `[data-xn-footer]` + `[data-xn-footer-grid]` + `[data-xn-footer-cols]` + `[data-xn-footer-col]` + `[data-xn-footer-meta]`.

### Open sections, rows, and tables (`[data-xn-section]`, `[data-xn-row]`, `[data-xn-table]`)

- `[data-xn-section]` + `[data-xn-section-header]` separate page groups with subtle hairlines rather than boxed cards.
- `[data-xn-list]` + `[data-xn-row]` (`[data-xn-row="interactive"]`, `[data-xn-row-main]`, `[data-xn-row-title]`,
  `[data-xn-row-meta]`, `[data-xn-row-meta="ltr"]` for URLs in RTL, `[data-xn-row-actions]`).
- `[data-xn-row-toggle]` + `[data-xn-chevron]` for expandable tree folders (`aria-expanded="true|false"`), mirroring in
  RTL.
- `[data-xn-table-wrap]` + `[data-xn-table]` for accessible horizontally scrollable tables, plus `[data-xn-badge]` for
  status labels.

### Filters (`[data-xn-filter-bar]`, `[data-xn-filter-panel]`, `[data-xn-chip]`)

- Lists filter through one compact `[data-xn-button="icon"]` trigger (`aria-haspopup="dialog"`, `aria-expanded`,
  `aria-controls`) that opens `[data-xn-filter-panel]` (compatible with both the native HTML `popover` attribute and
  React-controlled `hidden` / `data-xn-open="true|false"`).
- Active filters render as removable `[data-xn-chip]` items inside `[data-xn-filter-chips]`, each with a labeled
  `[data-xn-chip-remove]` icon button.

### Dialogs (`[data-xn-dialog]`)

- Use native `<dialog data-xn-dialog aria-labelledby="...">` with `[data-xn-dialog-header]`, `[data-xn-dialog-title]`,
  `[data-xn-dialog-body]` (scrollable under 200% zoom or short viewports), and `[data-xn-dialog-actions]`.
- `::backdrop` uses `--xn-color-surface-overlay`; provide a labeled `[data-xn-button="icon"]` close button in the header.

### Inline status, loading, and empty states (`[data-xn-status]`, `[data-xn-loading]`, `[data-xn-empty]`)

- `[data-xn-status]` (or borderless `[data-xn-status="inline"]`) with `data-xn-tone="success" | "warning" | "error" | "info"`
  on `role="status"` (`aria-live="polite"`), `role="alert"`, or `<output>`. Always pair tone styling with clear text —
  never rely on color alone.
- `[data-xn-loading]` with `aria-busy="true"`, `[data-xn-spinner]` (switches to a static dotted indicator under
  `prefers-reduced-motion: reduce`), and `[data-xn-skeleton]`.
- `[data-xn-empty]` provides an open empty state with concise copy and an optional icon action button.

## Using the same contract in static HTML and React

Because the entire state contract is pure HTML attributes and ARIA properties, static HTML templates and React TSX
components render identical markup without bringing React into `@xenonbrowser/design`:

```tsx
<div data-xn-field>
  <label data-xn-label htmlFor="email">
    {t("login.email")}
  </label>
  <input
    data-xn-input
    id="email"
    type="email"
    aria-invalid={Boolean(error)}
    aria-describedby={error ? "email-error" : undefined}
  />
  {error && (
    <p data-xn-field-error id="email-error" role="alert">
      {error}
    </p>
  )}
</div>
```

See `tests/fixtures/static-consumer/controls/index.html` and `tests/fixtures/vite-consumer/src/ControlsShowcase.tsx` for
complete runnable examples in both environments.

## Compatibility with consumer resets, Tailwind CSS, and print styles

- **Tailwind CSS v4 / consumer resets:** Declare layer precedence before importing stylesheets so consumer Preflight
  resets never override `xenon.controls`, while consumer utilities still override package controls without `!important`:

  ```css
  @layer theme, base, xenon.tokens, xenon.base, xenon.controls, components, utilities;
  @import "tailwindcss";
  @import "@xenonbrowser/design/styles/index.css";
  ```

- **Application print styles:** `controls.css` never uses `!important` or forced `visibility` rules. Inside `@media print`,
  transient overlays (`[data-xn-tooltip]::after`, `[data-xn-filter-panel]`, `[data-xn-skip-link]`,
  `[data-xn-dialog]::backdrop`) hide cleanly so consumer print views such as Xenon Sync's `.recovery-kit-print` continue
  to print alone without interference.
- **Accessibility & motion:** Every interactive control preserves a visible double-ring `:focus-visible` indicator (never
  `outline: none`), respects `@media (forced-colors: active)`, suppresses transitions/animations under
  `@media (prefers-reduced-motion: reduce)`, enforces `2.75rem` touch targets under `@media (pointer: coarse)`, and uses
  logical properties for RTL.

## Permitted variation and extension points

- **Permitted variation:** Consumers may switch themes (`data-xn-theme="light" | "dark"`), treatments
  (`data-xn-surface="app" | "patterned" | "marketing"`), and density (`data-xn-density="comfortable" | "compact"`), and
  override individual `--xn-*` tokens (such as `--xn-container-max`, `--xn-control-radius`, or `--xn-color-accent`) on a
  scoped container.
- **Extension points:** Add product-specific layout classes or consumer rules in unlayered CSS or a layer declared after
  `xenon.controls`. Keep shared controls, tokens, focus geometry, and status palettes in `@xenonbrowser/design` so one
  package update propagates to both Xenon Browser and Xenon Sync without duplicating visual definitions.
