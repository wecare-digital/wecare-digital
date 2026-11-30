# OQ-1 emission-factor source research (CEA CO2 Baseline Database)

Result: **no factor registered.** The production registry bundle stays empty, so emissions stay UNKNOWN (`NO_AUTHORISED_FACTOR`). Registry rules are in `docs/green-ledger/stage-a/08-registry-design.md`. An entry may be ACTIVE only when value, unit, version, validity, source locator and licence or reuse terms were all read. Licence or reuse terms were not found, and two more items are open (see Blockers).

## Evidence read

All fetches by `curl` on 2026-11-30, about 14:20 to 14:25 UTC. No archive snapshot was needed because the live CEA site answered.

| # | What | URL | Fetched | Result |
|---|---|---|---|---|
| 1 | CDM-CO2 Baseline Database page | https://cea.nic.in/cdm-co2-baseline-view?mappingId=234&lang=en | 2026-11-30 14:21:53 UTC | HTTP 200. Lists Version 22.0 and earlier versions with XLSX, PDF and ZIP links. The older guessed paths `/cdm-co2-baseline-database/` and `/co2-baseline-database/` return 404 live. |
| 2 | User Guide, Version 22.0 (35 pages, PDF) | https://cea.nic.in/api/cdm-report-version/view-pdf/en/82 | 2026-11-30 about 14:22 UTC | HTTP 200. SHA-256 `723331b2add30754b8794d57dc05126218b3489f9f87ce3e570d5659bdc9d3b0`. Cover says "Version 22.0, August 2026". |
| 3 | Database workbook, Version 22.0 (XLSX) | https://cea.nic.in/api/cdm-report-version/view-excel/en/83 | 2026-11-30 about 14:22 UTC | HTTP 200. SHA-256 `f2341efe03d2fce4177a4a7090b8a946a5ac5ae32b41d784882d0226f2eb4860`. Sheets: Data, Results, Transfer (1G), Units + Abbrev, Assumptions. |
| 4 | CEA Disclaimer page | https://cea.nic.in/disclaimer?lang=en | 2026-11-30 about 14:24 UTC | HTTP 200. Accuracy and "not a statement of law" text only. No reuse terms. |
| 5 | CEA Terms and Conditions page | https://cea.nic.in/termsAndConditions?lang=en | 2026-11-30 about 14:24 UTC | HTTP 200. Indian law and jurisdiction, third-party links. No reuse or licence terms. |
| 6 | Wayback availability and CDX index for cea.nic.in baseline URLs | https://web.archive.org/cdx/search/cdx (query on `cea.nic.in` prefix, filter `aseline`) | 2026-11-30 about 14:20 UTC | Used only to locate the live URL. Index lists the page as `cdm-co2-baseline-view?mappingId=234` (captures 20261016072854 and 20261026083424, status 200). Snapshot content was not read. |

## What was read

Source: Clean Energy & Energy Transition (CE&ET) Division, Central Electricity Authority, "CO2 Baseline Database for the Indian Power Sector", User Guide and workbook, Version 22.0, published August 2026 (workbook DATE cell 2026-08-01). Methodology stated in the workbook: ACM0002 Ver 22.0 and "Tool to Calculate the Emission Factor for an Electricity System", Version 7.0.

User Guide Table S (FY 2025-26, adjusted for cross-border transfers, including RES and captive power injection), tCO2/MWh, rounded to three decimals by the guide:

| Average | OM | BM | CM |
|---|---|---|---|
| 0.675 | 0.963 | 0.446 | 0.705 |

Workbook sheet `Results`, FY 2025-26 column, unrounded, tCO2/MWh. These are stored in the workbook as numbers with 15 to 16 significant digits (spreadsheet floating point), which are not decimal strings published as such:

- Weighted Average Grid Emission Rate (incl. RES, captive), incl. imports: 0.6750986831448641
- Simple Operating Margin, incl. imports: 0.9634183245360463
- Build Margin: 0.4459322025184715
- Combined Margin, incl. imports: 0.7046752635272588

The guide says the values are "rounded off at two decimals" in the guide and that the database file has additional decimals. Table S itself shows three.

Also read: guide disclaimer ("intended solely for general information, planning and policy analysis purposes and do not constitute legal, regulatory, investment or any other professional advice"; plant data are the utilities' responsibility), citation line ("Clean Energy & Energy Transition (CE&ET) Division, Central Electricity Authority (2026)"), and the workbook note on a sheet area marked "Not to publish: For User Examples Ex-Ante Calculation of CM" (a worked example, not a factor).

## Blockers

1. **Licence and reuse terms not found.** The guide, the workbook, the database page and the CEA disclaimer and terms pages contain no licence, no permission to redistribute or to make derivative or commercial use, and no mention of the Government Open Data Licence (keyword search of the guide for licen, copyright, reuse, redistribut, permission, open data, creative commons; keyword search of the database page and both policy pages for open data licence, GODL, creative commons; the two policy pages were also read in full for their main text). Under the registry rules, `redistribution_allowed`, `commercial_use_allowed` and `derivative_use_allowed` would all be `unknown`, which maps to BLOCKED_LICENSE (`FACTOR_LICENCE_UNKNOWN` at use time). Shipping the number inside this repository's bundle is redistribution. Nobody has asked CEA, and no one has assessed whether the data.gov.in catalogue publishes it under GODL-India. Both are the routes to resolve this.
2. **Validity period is derived, not stated.** The publisher gives a fiscal year (FY 2025-26) and the document date, not a "valid from, valid to" window. Using 2025-04-01 to 2026-03-31 is an interpretation that a reviewer must confirm. Open-ended validity must not be assumed.
3. **Which figure applies is a method decision.** Average, OM, BM and CM answer different questions. The guide describes OM, BM and CM as CDM project baseline tools and Average as the grid average. Which one suits a "savings from an efficiency measure" estimate, and the matching `calculation_method`, geography and GWP basis fields, need an owner decision. The guide reports CO2 only, in tCO2/MWh, so the registry `gwp_basis` field would have to say so and not claim CO2e.
4. **Two-person review not done.** Registry lifecycle requires an independent second reviewer before ACTIVE. None has reviewed this evidence.

Version 22.0 values also revise earlier years (guide revision history: retroactive changes for FY 2024-25 from actual captive data). An entry must pin version 22.0.

## Scope 1 fuel factors

No Scope 1 fuel factor was registered. The CEA guide uses IPCC 2006 Guidelines default fuel emission factors for its own coal and fuel calculations, but it cites them and does not republish them as a table this project may reuse. The IPCC 2006 Guidelines and the IPCC Emission Factor Database were not fetched and their licence or reuse terms were not read in this stage. Without that, no fuel factor value, unit, locator or licence can be recorded, so none is entered. The calculator does not take fuel inputs through the registry today, and fuel emission lines stay UNKNOWN.

## What is needed to register the CEA grid factor later

- Written reuse terms from CEA, or a GODL-India listing for this dataset, quoted with URL and date.
- Owner decision on which of Average, OM, BM or CM applies, plus the method id and version (`ACM0002` and Grid Tool 7.0 as named by CEA).
- Confirmed validity window for FY 2025-26 and a decision on how later versions supersede it.
- A second reviewer's sign-off against the workbook cell (sheet `Results`, FY 2025-26 column) and the guide table (Table S, Table 4).
- Then add the entry to `src/lib/greenLedger/registry/bundle.json`, regenerate the bundle hash, and add a test for the first real entry. The no-`SYN-` build check stays in force.

## Calculator change in this stage

`src/components/greenLedger/EnergyCalculator.tsx` now passes `BLANK_EMISSIONS_CONTEXT` (all four fields empty, defined in `src/lib/greenLedger/emissions.ts`). With the production bundle, the result is unchanged: UNKNOWN with `NO_AUTHORISED_FACTOR`. When a factor exists for an energy type, the page shows UNKNOWN with `EMISSIONS_CONTEXT_MISSING` and a message that names each missing item (`emissions_context.geography`, `emissions_context.method_id`, `emissions_context.method_version`, `emissions_context.gwp_basis`, and `project.activity_period` when absent). The page has no input fields for these yet. Adding them is a follow-up that needs the method and geography decisions above.

## Decision (2026-11-30)

Owner decision on blocker 3 only (which figure applies):

- The grid weighted average (Average, 0.675 tCO2/MWh rounded in guide Table S, FY 2025-26, Version 22.0) is the figure for Scope 2 location-based calculations and for corporate and product footprints.
- OM, BM and CM are CDM project baseline figures. They are allowed only for avoided-emission or project screening. They are reported separately and are never netted against Scope 2 or any gross total.
- The guide reports CO2 only, so any future entry must say so in `gwp_basis` and not claim CO2e.

This resolves blocker 3 only. The other blockers stay open:

1. **Licence unverified.** On 2026-11-30 data.gov.in returned EHOSTUNREACH, archive.org returned 403, and the CEA copyright pages returned 404. The owner is to ask CEA in writing for reuse terms.
2. **Validity window is derived**, not stated by the publisher.
4. **No second reviewer** has checked the evidence.

This decision does not say the factor may be reused or shipped. No CEA entry is registered, none is ACTIVE, and `bundle.json` stays empty. A non-ACTIVE candidate entry was not added either, because putting the number in the bundle would be redistribution, which blocker 1 leaves unresolved. Emissions stay UNKNOWN (`NO_AUTHORISED_FACTOR`).
