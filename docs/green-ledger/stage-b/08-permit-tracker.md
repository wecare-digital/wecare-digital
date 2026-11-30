# 08 Permit and renewal tracker (GL-S03, GL-S04)

Page: `/atmos/green-ledger/permit-tracker`. Journey C in `docs/green-ledger/stage-a/11-journeys-calc-ai-contracts.md`. Free, no login, browser only, no server, no AI, no email.

## What it does

- Keeps a register of permits, conditions, limits (parameters), measurements, corrective actions and renewal steps. Every date, limit and condition is typed by the user from their own documents.
- Counts calendar days from today (or from a date the user types) to the end date the user entered. No time zone shift: dates are YYYY-MM-DD and are counted in UTC days.
- Renewal state per permit, from the user's own dates only: `NOT_OPEN` (before end date minus the lead time the user entered), `DUE` (from that day to the end date), `OVERDUE` (after the target date the user entered, not after the end date), `EXPIRED` (after the end date), `UNKNOWN` (end date missing, or lead time missing when no other rule applies).
- Compares a measurement with the user's limit using exact decimal arithmetic (`decimal.ts`). A maximum is exceeded when value is greater than the limit, a minimum when value is less. Equal is not exceeded. The result is `UNKNOWN` when the limit, the kind of limit, the value or either unit is blank, or when the two units are not written exactly alike after trimming (so `mg/L` and `mg/l` are not compared).
- Overdue monitoring from the interval in days the user entered. Open corrective actions, actions past their due date, and exceedances with no action recorded.
- Local reminders: a list in the page and an `.ics` file with one all-day event per upcoming date (renewal window start, planned renewal date, end date, open action due date, next measurement date). The file holds no links, alarms or attendees. An optional browser notification counts items needing attention. It needs the browser's own permission prompt and nothing is sent anywhere.
- Exports: JSON (`gl-permit-register/1`), one CSV per table (permits, conditions, parameters, measurements, actions, renewal steps, reminders) with UNKNOWN written as text and a spreadsheet formula guard on typed text, `.ics`, and a print view.
- Import: JSON only, size limited, unknown fields refused, values re-validated, inputs hash checked. The hash is unkeyed and catches accidental damage only.
- Storage: none. State lives in memory (doc 12 allows no storage by default). The user saves a file to keep the register.

## What it does not claim

- It supplies no limit, no fee, no validity period, no permit category and no renewal rule. It does not say a permit is valid, needed or renewed, and does not say a site is within a permit.
- "Not over your entered limit" means only that two numbers the user typed compare that way.
- The starter renewal steps are plain reminders with no number of days and no legal duty. The user can edit or remove each one.
- No statement of acceptance by any authority. Banned words (including those in `findCbamBannedWords`) are checked in the tests and in `scripts/check_green_ledger_ui.mjs`.
- State-level consent rules (validity years, forms, fees) stay NOT ESTABLISHED, as in doc 18 section 5.

## Files

- `src/lib/greenLedger/permits.ts`, `permitFields.ts`: logic and field text.
- `src/components/greenLedger/PermitTracker.tsx`, `PermitReport.tsx`: form and register view.
- `src/pages/atmos/green-ledger/permit-tracker.tsx`: page shell.
- Route entries: `src/pages/_app.tsx`, `config/public-pages.json` (generated), `src/content/breadcrumbTrails.ts`, `scripts/generate-public-pages.js`, `scripts/generate-sitemap.js`.
- CI: `tests/green-ledger/permits.test.ts` is picked up by the existing glob in `.github/workflows/ci.yml`, and the page checks run inside `scripts/check_green_ledger_ui.mjs`, which CI already runs. No workflow change was needed.

## Test counts (2026-11-30, local)

- `node --test "tests/green-ledger/*.test.ts"`: 175 tests, 175 pass (baseline 144, 31 new in `permits.test.ts`).
- `scripts/check_green_ledger_ui.mjs`: 45 checks pass, including the permit page checks.
- `npm run typecheck` and `scripts/check_lint_warning_ratchet.mjs`: pass.
- Not covered offline: real browser focus order, screen reader output, print preview, notification prompt behaviour, `.ics` import into a calendar app.
