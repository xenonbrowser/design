/** @jsxRuntime classic */
/** @jsx h */
/** @jsxFrag Fragment */
import { Fragment, h } from "./jsx-runtime.js";

/**
 * React-compatible TSX consumer fixture exercising the exact same @xenonbrowser/design
 * HTML & ARIA state contract as the static HTML fixture without importing React.
 */
export function ControlsShowcase(): string {
  return (
    <Fragment>
      <a data-xn-skip-link href="#tsx-app-main">
        Skip to main content
      </a>

      <section id="tsx-top" data-xn-surface="marketing" data-xn-burst="subpage">
        <div data-xn-container>
          <header data-xn-header>
            <a data-xn-brand href="#tsx-top" aria-label="Xenon">
              <span>Xenon</span>
            </a>
            <nav data-xn-nav aria-label="Marketing site">
              <a data-xn-link="nav" href="#tsx-top">
                Overview
              </a>
              <a data-xn-link="nav" href="#tsx-support" aria-current="page">
                Support
              </a>
            </nav>
            <div data-xn-actions>
              <button
                data-xn-button="icon"
                data-xn-tooltip="Join TestFlight"
                data-xn-tooltip-align="end"
                type="button"
                aria-label="Join Xenon Browser on TestFlight"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              </button>
            </div>
          </header>

          <form id="tsx-support" data-xn-form noValidate>
            <div data-xn-field-row>
              <div data-xn-field>
                <label data-xn-label htmlFor="tsx-kind">
                  Type
                </label>
                <select data-xn-select id="tsx-kind" name="kind">
                  <option value="bug">Bug</option>
                  <option value="feature">Feature request</option>
                </select>
              </div>
              <div data-xn-field>
                <label data-xn-label htmlFor="tsx-title">
                  Title
                </label>
                <input
                  data-xn-input
                  id="tsx-title"
                  name="title"
                  type="text"
                  required
                  aria-invalid="true"
                  aria-describedby="tsx-title-error"
                />
                <p data-xn-field-error id="tsx-title-error" role="alert">
                  Title is required.
                </p>
              </div>
            </div>

            <div data-xn-field>
              <label data-xn-label htmlFor="tsx-details">
                Details
              </label>
              <textarea data-xn-textarea id="tsx-details" name="details" rows="3" />
            </div>

            <div data-xn-form-actions>
              <button data-xn-button="primary" type="submit">
                Send report
              </button>
              <p data-xn-status="inline" data-xn-tone="success" role="status" aria-live="polite">
                Report sent.
              </p>
            </div>
          </form>
        </div>
      </section>

      <div data-xn-surface="app" data-xn-theme="light" data-xn-shell>
        <aside data-xn-sidebar>
          <a data-xn-brand href="#tsx-vault">
            <span>Xenon Sync</span>
          </a>
          <nav data-xn-nav="vertical" aria-label="Application navigation">
            <a data-xn-link="nav" href="#tsx-vault" aria-current="page">
              Vault
            </a>
            <a data-xn-link="nav" href="#tsx-devices">
              Devices
            </a>
          </nav>
          <div data-xn-sidebar-footer>
            <select data-xn-select="compact" aria-label="Interface language">
              <option value="en" selected>
                English
              </option>
              <option value="ar">العربية</option>
            </select>
            <button
              data-xn-button="icon"
              data-xn-tone="ghost"
              data-xn-tooltip="Sign out"
              type="button"
              aria-label="Sign out"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M15 12H3" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </button>
          </div>
        </aside>

        <main id="tsx-app-main" data-xn-main>
          <section data-xn-section>
            <div data-xn-status data-xn-tone="warning" role="alert">
              Confirm your recovery code.
            </div>
            <output data-xn-status data-xn-tone="info">
              Registration is closed.
            </output>
            <div data-xn-status data-xn-tone="error" role="alert">
              Wrong password.
            </div>
            <div data-xn-loading aria-busy="true" role="status">
              <span data-xn-spinner aria-hidden="true" />
              <span>Loading vault</span>
            </div>
          </section>

          <section id="tsx-vault" data-xn-section>
            <div data-xn-filter-bar>
              <button
                data-xn-button="icon"
                data-xn-size="sm"
                data-xn-tooltip="Filter items"
                type="button"
                aria-label="Filter items"
                aria-haspopup="dialog"
                aria-expanded="false"
                aria-controls="tsx-filter-panel"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 6h16M7 12h10" fill="none" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              </button>
              <ul data-xn-filter-chips aria-label="Active filters">
                <li data-xn-chip>
                  <span>Status: Active</span>
                  <button data-xn-chip-remove type="button" aria-label="Remove Status: Active filter">
                    ×
                  </button>
                </li>
              </ul>
              <div id="tsx-filter-panel" data-xn-filter-panel data-xn-open="false" hidden>
                <div data-xn-field>
                  <label data-xn-label htmlFor="tsx-search">
                    Search
                  </label>
                  <input data-xn-input id="tsx-search" type="search" />
                </div>
              </div>
            </div>

            <div data-xn-tabs role="tablist" aria-label="Vault collections">
              <button
                data-xn-tab
                id="tsx-tab-bookmarks"
                role="tab"
                type="button"
                aria-selected="true"
                aria-controls="tsx-panel-bookmarks"
              >
                Bookmarks
              </button>
            </div>
            <div data-xn-tabpanel id="tsx-panel-bookmarks" role="tabpanel" aria-labelledby="tsx-tab-bookmarks">
              <ul data-xn-list>
                <li data-xn-row="interactive">
                  <div data-xn-row-main>
                    <a data-xn-link href="#tsx-top" data-xn-row-title>
                      Xenon Browser
                    </a>
                    <span data-xn-row-meta="ltr">xenonbrowser.com</span>
                  </div>
                </li>
              </ul>
            </div>

            <div id="tsx-devices" data-xn-table-wrap>
              <table data-xn-table>
                <thead>
                  <tr>
                    <th scope="col">Device</th>
                    <th scope="col">
                      <span data-xn-sr-only>Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>MacBook Pro</td>
                    <td>
                      <button
                        data-xn-button="icon"
                        data-xn-size="sm"
                        data-xn-tone="danger"
                        data-xn-tooltip="Revoke device"
                        type="button"
                        aria-label="Revoke MacBook Pro"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M6 6l12 12" fill="none" stroke="currentColor" strokeWidth="1.8" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div data-xn-empty>
              <p>No items found.</p>
            </div>

            <code data-xn-code-block>ABCD-EFGH-JKLM-NPQR</code>
            <div data-xn-field>
              <label data-xn-label htmlFor="tsx-code-input">
                Recovery code
              </label>
              <input data-xn-code-input id="tsx-code-input" type="text" autoComplete="off" spellCheck="false" />
            </div>
            <fieldset data-xn-code-group>
              <legend data-xn-label>Verification code</legend>
              <input data-xn-code-slot type="text" inputMode="numeric" maxLength="1" aria-label="Digit 1 of 2" />
              <input data-xn-code-slot type="text" inputMode="numeric" maxLength="1" aria-label="Digit 2 of 2" />
            </fieldset>

            <label data-xn-check htmlFor="tsx-confirm">
              <input type="checkbox" id="tsx-confirm" checked />
              <span>Understood</span>
            </label>
            <fieldset data-xn-field>
              <legend data-xn-label>Sync cadence</legend>
              <label data-xn-check htmlFor="tsx-cadence-auto">
                <input type="radio" id="tsx-cadence-auto" name="tsx-cadence" value="auto" checked />
                <span>Automatic</span>
              </label>
            </fieldset>
            <label data-xn-switch-row htmlFor="tsx-switch">
              <span>Auto-lock</span>
              <input data-xn-switch type="checkbox" role="switch" id="tsx-switch" checked />
            </label>

            <dialog data-xn-dialog id="tsx-dialog" aria-labelledby="tsx-dialog-title">
              <div data-xn-dialog-header>
                <h3 data-xn-dialog-title id="tsx-dialog-title">
                  Confirm revoke
                </h3>
                <button
                  data-xn-button="icon"
                  data-xn-size="sm"
                  data-xn-tooltip="Close dialog"
                  type="button"
                  aria-label="Close dialog"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6l12 12" fill="none" stroke="currentColor" strokeWidth="1.8" />
                  </svg>
                </button>
              </div>
              <div data-xn-dialog-body>
                <p>Revoke this device session?</p>
              </div>
              <div data-xn-dialog-actions>
                <button data-xn-button="secondary" type="button">
                  Cancel
                </button>
                <button data-xn-button="danger" type="button">
                  Revoke
                </button>
              </div>
            </dialog>

            <section className="recovery-kit-print" hidden aria-hidden="true">
              <h1>Recovery Kit</h1>
            </section>
          </section>
        </main>
      </div>

      <section data-xn-surface="app" data-xn-theme="dark" data-xn-density="compact" dir="rtl" lang="ar">
        <code data-xn-code-block>ABCD-EFGH</code>
      </section>
    </Fragment>
  );
}

export function renderControlsShowcase(): string {
  return ControlsShowcase();
}
