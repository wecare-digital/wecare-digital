# Stage B evidence: implementation (parts C and D)

Scope approved: parts A to D only ("approve Stage B", recorded in 00-plan.md). Server (E) and AI (F) are not built. No deploy, no push, no AWS, IAM or billing change.

## Changed files (FEAT-003)

| Area | Files |
|---|---|
| Page | `src/pages/atmos/green-ledger/energy-calculator.tsx` |
| Components | `src/components/greenLedger/EnergyCalculator.tsx`, `FormFields.tsx`, `AssessmentReport.tsx` |
| Library | `src/lib/greenLedger/fields.ts`, `form.ts`, `report.ts`, `exports.ts` |
| Route registration | `src/pages/_app.tsx` (1 line), `scripts/generate-public-pages.js` (1), `scripts/generate-sitemap.js` (1), `src/content/breadcrumbTrails.ts` (1), `config/public-pages.json` (regenerated, 6 lines) |
| Link from product page | `src/content/productChildren.ts` (second CTA "Try the free energy saving calculator" on `/atmos/green-ledger/`) |
| Tests and checks | `tests/green-ledger/report.test.ts`, `exports.test.ts`, `registration.test.ts`, `scripts/check_green_ledger_ui.mjs` |
| CI | `.github/workflows/ci.yml` (new step "Green Ledger calculator UI checks (offline)"; the existing node test step already globs the new tests) |

Not changed: `amplify.yml`, `customHttp.yml`, Header menu, `Tools.tsx` (an admin SEO tool list, not a route registry), any other page.

## Architecture impact

- Route `/atmos/green-ledger/energy-calculator/` is a static page in the existing Next export. No API, Lambda, table, bucket or IAM change.
- All calculation, report text and exports are pure TypeScript in `src/lib/greenLedger`, shared by the page and the Node tests.
- The page adds one JS chunk of 84,055 bytes (25,616 gzip) and a 154,135 byte HTML file.
- Import reads a user chosen file in the browser and recomputes everything; stored results are never trusted.

## Commands and results

| Command | Result |
|---|---|
| `node --test "tests/green-ledger/*.test.ts"` | tests 114, pass 114, fail 0 |
| `node scripts/check_green_ledger_ui.mjs` | "Green Ledger UI checks passed (27 checks)." |
| `npm run typecheck` | exit 0, no output |
| `node scripts/check_lint_warning_ratchet.mjs` | 0 errors, 237 warnings, same as baseline; none from Green Ledger files |
| `PATH=/tmp/glvenv/bin:$PATH node scripts/check_nano_climate_refinement.mjs` | "Nano Climate: offline refinement regression tests passed." |
| `node scripts/generate-public-pages.js --check` | "29 pages, config/public-pages.json is current" |
| `npx next build` | succeeds; `out/atmos/green-ledger/energy-calculator/index.html` has 1 main, 1 h1 |
| `verify_public_button_theme.mjs`, `verify_public_reflow.mjs`, `audit_public_acceptance.mjs` | Not run: they need the Playwright npm package and a browser that this sandbox does not provide to Node (they fail on import). They run in `.github/workflows/public-acceptance.yml` |

## Reference calculation results (SYNTHETIC, from the report builder)

| Case | Net annual saving | Payback | NPV |
|---|---|---|---|
| SYN-E01 | 200,000.00 INR | 2.00 years | 97,370.40 INR |
| SYN-E02 | 190,000.00 INR | 2.11 years | 72,501.88 INR |
| SYN-E03 (tariff blank) | UNKNOWN: needs Line 1 Price paid per unit | UNKNOWN | UNKNOWN |
| SYN-E06a (no change in use) | 0.00 INR | NOT ACHIEVED | -400,000.00 INR |
| SYN-E07 (use increases) | -200,000.00 INR | NOT ACHIEVED | -897,370.40 INR |
| SYN-E09 (mode B) | 20,000.00 INR | 20.00 years | -350,262.96 INR |
| SYN-E10 (two carriers) | 42,000.00 INR | 2.00 years | 20,447.78 INR |
| SYN-E11 (partial) | UNKNOWN: needs Line 2 Price paid per unit | UNKNOWN | UNKNOWN |

E01 and E02 match the hand calculations in doc 20 section 5.8.

## Acceptance test mapping

| ID | Evidence |
|---|---|
| SYN-E12 emissions UNKNOWN | `report.test.ts`, `exports.test.ts`: no emission unit text in screen model, CSV or JSON for all 15 cases |
| SYN-E13 round trip | `exports.test.ts` byte-identical re-export; browser run: re-import gave the same inputs hash `cf1a0cf72f0d2abd...`; edited result is recomputed with a warning; edited inputs with the old hash are rejected |
| SYN-E14 synthetic | watermark in report, `synthetic: true` in JSON, production bundle test (FEAT-002) |
| SYN-E15 wording | `report.test.ts` banned words, verbatim section 10, no em or en dash |
| SYN-E16 no network, no storage | Browser run (below) |
| SYN-E17 keyboard | Browser run (below) |
| SYN-E18 | Not run: needs a server engine (part E, not approved) |

## Browser run (headless Chromium via Playwright, static export served from `out/`)

Run against `npx next build` output, with the site assets served from disk. Results:

- Keyboard only, SYN-E01 values: Tab order reached every field in DOM order (project name through basis, then what-if steps, then Calculate). Enter on Calculate moved focus to the report heading. Result: net 200,000.00 INR, payback 2.00 years, NPV 97,370.40 INR.
- Network requests triggered by filling the form and calculating: 0. Local and session storage keys and cookies identical before and after (site-wide keys `lastExternalReferrer`, `lastExternalReferrerTime` and cookie `_fbp` were already present from the shared site shell).
- Invalid entries (`abc`, `-5`): error summary received focus (role alert), listed 2 problems, each link moved focus to its field, fields had `aria-invalid` and `aria-describedby`, no report shown. After fixing, focus moved to the report.
- JSON and CSV downloads worked; re-import reproduced the hash; tampered results recomputed; tampered inputs rejected with an alert; invalid JSON rejected.
- Print media: form, intro, hero, header, footer and action buttons are `display: none`; report is `block`.
- Reflow: no sideways page scroll at 1280, 640 (200 percent zoom equivalent), 320 and 280 CSS px. No table scrolls at any of those widths after fixing global `white-space: nowrap` on cells.
- Controls under 44 px: none after raising `--control-h` (the site-wide select rule sets min-height with `!important` from that variable).

Not verified: real screen reader output, real browser zoom UI, real print preview or PDF pagination, Safari and Firefox.
