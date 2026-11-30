# Stage B test report: NPV freeze fix and browser checks

Branch `fix/green-ledger-npv-freeze`, base `33c1ec358`. Run in a Linux sandbox (Amazon Linux 2023, Node v22.23.4), Playwright 1.65.1, axe-core/playwright 4.14.1.

## Fix

- `engine.ts`: NPV uses a running discount factor (one division per year at 40 decimal places) instead of an exact `(1 + r)^t` per year. The exact power grew to thousands of digits on long horizons.
- `MAX_HORIZON_YEARS` stays 1000. Measured time is low enough that no lower cap was needed.
- `exports.ts`: an imported number with more than 15 digits before the decimal point is rejected with `IMPORT_INVALID_FIELD` naming the field. Nothing is clamped. Values typed into the form are not subject to this limit, so a form value above 15 whole digits can be exported but not imported back.
- Existing 40-character limits on numeric text are unchanged.

## Automated checks run (all passed)

| Check | Result |
| --- | --- |
| `node --test "tests/green-ledger/*.test.ts"` | 120 pass, 0 fail (114 before, 6 new in `npv-bounds.test.ts`) |
| `npm run typecheck` | pass |
| `node scripts/check_green_ledger_ui.mjs` | pass, 27 checks |
| `node scripts/check_lint_warning_ratchet.mjs` | exit 0 |

New tests: results match the old exact-power formula within 1e-9 and identical at 2 decimal places for horizons 1, 3, 10, 25, 100, 250 and four rates; horizon cap 1000 kept and 1001 rejected; 49-cell grid at 1000 years with a 37-digit rate under 2 s; crafted import rejected; 15-digit limit named in the error.

## Browser checks run (Chromium only)

Exact static export built with `npm run build` from the branch head, served by `scripts/serve_public_qa.mjs` over a self-signed TLS certificate on 127.0.0.1.

| Check | Result |
| --- | --- |
| `verify_public_button_theme.mjs` (chromium) | PASS at 1440, 768, 390, 280, 160 |
| `audit_public_acceptance.mjs` chromium desktop | 38 fail, 1 gated. Failures seen were "Clipped hero word" on public pages |
| `audit_public_acceptance.mjs` chromium phone | 37 automated-pass, 1 gated, 1 fail (`/atmos/nano-climate/`, clipped hero words) |
| `verify_public_reflow.mjs` | Not valid: every navigation failed with a certificate error because the script does not ignore the self-signed certificate. This script is not in the CI workflow. |
| Energy calculator page, axe | 1 moderate violation: `region` on `.wc-pill` (content outside a landmark) |
| Energy calculator page, ARIA snapshot | Captured, 147 lines. This is a Playwright accessibility tree, not a screen reader. |
| Energy calculator page, horizon 1000 with 37-digit rate | Page stayed responsive, no long tasks recorded by PerformanceObserver |
| Print (`emulateMedia print`, `page.pdf` A4, chromium) | PDF produced (19,454 bytes), no horizontal overflow. PDF content was not visually reviewed. |

The clipped hero word failures are on public pages outside Green Ledger. They were not compared against the base commit, so whether they predate this branch is not established. A likely contributor is that the sandbox has different fonts from the CI runner. Not confirmed.

## Not tested

- **Firefox and WebKit:** browsers downloaded, but both fail to launch because host libraries are missing and the sandbox filesystem is read-only, so they could not be installed. The CI matrix for firefox and webkit was not run, and neither was the 4-profile matrix beyond chromium desktop and phone (tablet, fold, landscape, stress, wide not run).
- **Safari:** not tested. WebKit via Playwright would only be a WebKit engine, not Safari, and it did not run anyway.
- **Screen reader:** not tested. No screen reader is available. Only an automated axe scan and an ARIA snapshot were run.
- **Real printer or browser print dialog:** not tested.
- `verify_public_language_dropdown.mjs`, `verify_public_navigation_menu.mjs`, `verify_checkout_fixture.mjs`, `verify_static_seo.mjs`: not run.
- Live production was not observed.
