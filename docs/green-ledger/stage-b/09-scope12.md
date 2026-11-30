# 09 Scope 1 and 2 inventory (GL-S06, Scope 1 and 2 part)

Page: `/atmos/green-ledger/scope-1-2-inventory`. Free, no login, browser only, no server, no AI, no email. Method rules: `docs/green-ledger/stage-a/11-journeys-calc-ai-contracts.md` (Scope 1, Scope 2 rows) and the CEA decision in `docs/green-ledger/stage-b/06-factor-source.md`.

## What it does

- Collects activity lines: site, activity period, category (stationary combustion, mobile combustion, process, fugitive and refrigerants, purchased electricity, steam, heat, cooling), fuel, gas or energy type, quantity, unit, data source and supporting record state. For Scope 2 it also takes optional instrument details for market-based: type, identifier, volume, vintage, period and an ownership note.
- Takes one inventory-level context: organisation, reporting period, site geography, calculation method id and version, and a GWP basis the user names. A blank GWP basis is UNSPECIFIED. The software ships no GWP table and no GWP value.
- Completeness: per line, lists which of site, category, fuel type (Scope 1), period, quantity, unit, data source and supporting record are missing, and counts lines with every detail.
- Period coverage: for each site and category group the user entered, lists calendar days inside the reporting period that no line covers, notes overlapping lines for the same energy type (possible double counting) and notes lines that reach outside the reporting period. It does not know which activities a site has, so it says nothing about groups that were not entered.
- Exports: JSON (`gl-scope12-inventory/1`), CSV of lines (one row per line and emission basis), CSV of period gaps, and a print view. UNKNOWN is written as text, never blank or 0. Typed text is guarded against spreadsheet formulas.
- Import: JSON only, size limited, unknown fields refused, values re-validated, inputs hash checked. Results in the file are ignored and rebuilt. The hash is unkeyed and catches accidental damage only.
- Storage: none. State lives in memory.

## Emission lines

Emission figures come only from `resolveFactor()` in the registry (`src/lib/greenLedger/registry/loader.ts`), through every use-time check (status, validity window, licence, unit, geography, method, GWP basis). The production bundle has zero factors, so every emission line and every total is UNKNOWN with a code. Nothing is estimated and nothing falls back to a nearby factor.

A factor is matched by exact `activity_type` text:

| Basis | Registry `activity_type` | Required `scope` |
|---|---|---|
| Scope 1 | `scope1/<category>/<fuel name in lower case>`, for example `scope1/stationary_combustion/diesel` | `1` |
| Scope 2 location-based | `scope2_location/<category>`, for example `scope2_location/purchased_electricity` | `2` |
| Scope 2 market-based | `scope2_market/<category>` | `2` |

Rules held in code:

- Scope 2 location-based and market-based are separate results and separate totals. They are never added or netted. Scope 1 and Scope 2 are never added into one figure.
- Operating, build and combined margin entries (OM, BM, CM) are never selectable for Scope 2. An entry whose id, name, activity type, method, boundary or factor unit names one is dropped before resolution. If only such entries exist the line is UNKNOWN with `MARGIN_FACTOR_NOT_ALLOWED`. The code cannot tell a grid average from another average by data, so a grid-average factor must be registered under the location activity type after review. This follows the CEA decision: grid weighted average for location-based only.
- Market-based needs all seven instrument details, the instrument period covering the activity period, and an instrument volume of at least the quantity. Otherwise the line is UNKNOWN with `MARKET_BASED_NO_INSTRUMENT`, `INSTRUMENT_PERIOD_MISMATCH` or `INSTRUMENT_VOLUME_SHORT`. The tool cannot check that an instrument is genuine or retired, and has no rule for a partly covered quantity.
- A total is UNKNOWN when any line it depends on is UNKNOWN (`DEPENDS_ON_UNKNOWN`), when there are no lines (`NO_LINES`) or when output units differ (`UNIT_MISMATCH`). It is never 0.
- Units convert only through `units.ts` (kWh and MWh). A blank quantity is UNKNOWN, a typed 0 is a stated zero.

Reason codes seen on a line: `NO_AUTHORISED_FACTOR`, `EMISSIONS_CONTEXT_MISSING` (names the blank items, including the GWP basis), `MARKET_BASED_NO_INSTRUMENT`, `INSTRUMENT_PERIOD_MISMATCH`, `INSTRUMENT_VOLUME_SHORT`, `MARGIN_FACTOR_NOT_ALLOWED`, `SCOPE_MISMATCH`, `CATEGORY_MISSING`, `UNIT_INCOMPATIBLE`, and the registry codes `FACTOR_EXPIRED`, `GEOGRAPHY_MISMATCH`, `METHOD_MISMATCH`, `GWP_MISMATCH`, `FACTOR_LICENCE_UNKNOWN`, `NOT_ACTIVE`, `FACTOR_AMBIGUOUS`, `SYNTHETIC_NOT_ALLOWED`.

## What it does not claim

- No emission factor, GWP value or method is supplied. The page says no factor is registered and every emission figure is UNKNOWN.
- No claim of reporting readiness, offsetting, or any net result. Banned words (including those in `findCbamBannedWords`) are checked in the tests and in `scripts/check_green_ledger_ui.mjs`.
- Completeness and coverage count only what the user entered.

## Files

- `src/lib/greenLedger/scope12.ts`, `scope12Fields.ts`: logic and field text.
- `src/components/greenLedger/Scope12Inventory.tsx`, `Scope12Report.tsx`: form and inventory view.
- `src/pages/atmos/green-ledger/scope-1-2-inventory.tsx`: page shell.
- Route entries: `src/pages/_app.tsx`, `config/public-pages.json` (generated), `src/content/breadcrumbTrails.ts`, `scripts/generate-public-pages.js`, `scripts/generate-sitemap.js`.
- Tests: `tests/green-ledger/scope12.test.ts` uses synthetic registry entries only (SYN- ids, synthetic flag, `allowSynthetic` test option). The existing glob in `.github/workflows/ci.yml` runs it, and the page checks run inside `scripts/check_green_ledger_ui.mjs`. No workflow change was needed.
