# 20 First edge feature decision and design: energy calculator (GL-S01) over CBAM supplier pack (GL-S02)

Retrieval date for all evidence: 2026-11-30 (sandbox clock). Evidence rows are in [06-evidence-register.md](06-evidence-register.md). Inputs: [18-india-regulatory-research.md](18-india-regulatory-research.md), [19-small-supplier-needs.md](19-small-supplier-needs.md), [09-service-catalogue.md](09-service-catalogue.md), [10-data-model-api.md](10-data-model-api.md), [11-journeys-calc-ai-contracts.md](11-journeys-calc-ai-contracts.md), [13-test-strategy-fixtures.md](13-test-strategy-fixtures.md), [14-cost-model.md](14-cost-model.md), [15-risk-register-gates.md](15-risk-register-gates.md).

Rules for this document:

- Every factual claim cites an E-row or a numbered Stage A document, or carries the label INFERENCE (author reasoning, not evidence).
- No ratings are numeric scores. A cell says High, Medium, Low or UNKNOWN only with the evidence beside it. Where no evidence exists the cell says UNKNOWN.
- Numbers inside fixtures are SYNTHETIC. They are round numbers chosen for hand calculation and say nothing about real tariffs, equipment or fuels.
- UNKNOWN is not zero. Nothing here says a supplier or a result is compliant, certified, verified or audit-grade.
- This is a recommendation for the owner. It is not an approval. Status: CONFIRMED by the owner on 2026-11-30 for the energy calculator (GL-S01) as the first edge feature (OQ-10 in [16](16-open-questions-name-risk.md)). The reasoning below is unchanged and demand remains UNKNOWN.

## 1. Decision in one paragraph

Design the energy calculator (GL-S01) as the first edge feature. The decision rests on technical and claim risk. It does not rest on demand, because no demand evidence for either option was found: frequency is UNKNOWN for both (19 sections 1, 3 and 7; 05 S1 and S2). The calculator needs no regulator text, produces its result by arithmetic a person can check by hand, and creates the energy records that a later CBAM pack, CCTS or PAT check would need. Those regimes also need production quantity, which v1 does not collect (section 5.6; 18 section 7). The CBAM pack stays second, with a sharper definition than before (section 6).

## 2. What each option needs from evidence

| Criterion | CBAM supplier pack (GL-S02) | Energy calculator (GL-S01) |
|---|---|---|
| **User need: evidence of an ask** | The form of the ask is read in full: the Commission template is a multi-sheet workbook (E-069 names about 15 sheets plus unnamed summary sheets; no total count is recorded) with field labels such as "Reporting period start / end", "Electricity consumption", "Production route", "Purchased precursors" (E-069). The Commission provides a data channel for non-EU operators, the O3CI module (E-070). How often an Indian small supplier is asked: UNKNOWN (19 A1) | A BEE programme for MSME energy efficiency exists (E-067) and BEE publishes equipment-level monitorable parameters for MSMEs (E-068). No evidence that suppliers ask for or would use this tool: UNKNOWN (19 section 7, GL-S01 row) |
| **User need: reach** | Only goods in six sectors, and only where the EU importer needs actual values; importers below the 50 tonne threshold are exempt (E-057, E-059). Number of Indian small suppliers in scope: NOT ESTABLISHED (18 section 7) | Any plant with energy bills (INFERENCE: bills are the likely input, 19 section 6 point 3). Number of plants that would use it: UNKNOWN |
| **User need: existing free option** | The Commission already gives a free template and a free Registry module (E-069, E-070, E-072). Whether a pack adds value over the template: UNKNOWN. INFERENCE: differentiation rests on guidance, language and gap listing, not on a new capability | No free no-login equipment saving tool was established, which is not proof none exists (17, S1 row; 04) |
| **Regulatory certainty** | The regime is legally in force from 1 January 2026 (E-057) and is changing: Regulation 2025/2083 text, new implementing acts and a 16 November 2026 regulation on carbon price deduction appeared during this research (E-059, E-061, E-072). Pending proposals could change scope (E-058). Template version is dated 18 December 2024 and a newer one may exist (E-069) | No regulation is needed for the arithmetic (09 GL-S01 row; 18 section 7). Regulatory text matters only for later thresholds (PAT, E-045) which v1 excludes |
| **Source and factor availability** | Method annexes were not transcribed and default values and benchmarks were not read (E-063, E-064). Verifier availability for India: UNKNOWN (E-062). Field labels exist (E-069) but no rule text, so every computed output would be blocked | Nothing needed for energy and cost saving. Emission change needs a registered ACTIVE factor and none exists (OQ-1; E-028 to E-031 failed). v1 therefore shows emissions as UNKNOWN |
| **Cost** | Browser delivery has the same zero-backend target as the calculator (14). Recurring cost to track a changing regime (staff, expert review): UNKNOWN (14 "Fixed and other"). Verifier cost for the supplier: NOT ESTABLISHED (19 P4, P8) | Zero-backend target by design, plausible, not measured (14). Static bundle delivery price UNVERIFIED (14). Maintenance is lower because no external rule changes (INFERENCE) |
| **Risk of a wrong or misleading claim** | High (INFERENCE from E-059 and E-062): an output in the Commission's structure can be read as a declaration or as a verified figure; actual values need an accredited verifier. R-11, R-13 (15). Blocked by Gate 8 until sources are registered | Low to Medium: the main risks are wrong units (R-06), wrong tariff structure assumed (05 S1 data quality risks), and over-reading "saving" as guaranteed. These are guarded by design, section 5 |
| **Build dependency on other open items** | Needs default values, annex methods, a post-2025 template check and buyer interviews (18 section 9; 19 section 8) | Needs only owner approval and a unit registry. Emissions part waits for OQ-1 |
| **Reuse** | Specific to CBAM | Its energy records (by carrier, period, unit) are inputs for CBAM indirect emissions, CCTS intensity and PAT comparison (E-061 Art 5, E-039, E-045; 18 section 7), but each also needs production quantity, which v1 does not collect (section 5.6). Reuse therefore needs a later optional production field |
| **Fit with Stage A rules** | A collect-only pack fits "UNKNOWN is not zero" but cannot compute anything without unfetched methods | Fits free, no login, browser first and UNKNOWN is not zero |

## 3. Honest assessment of what the comparison does and does not show

1. Demand is not distinguished. Both options have frequency UNKNOWN. This decision is not evidence that small suppliers want an energy calculator more than a CBAM pack.
2. The CBAM option has one real advantage: a concrete, checkable target form (E-069) and a clearly named external trigger (E-057, E-059). The calculator has no external form. Its acceptance test is a hand calculation (05 S1), which tests arithmetic, not usefulness.
3. A CBAM collect-only pack is buildable now from E-069 labels without default values. It was not chosen because it would duplicate a free official template and registry channel (E-069, E-070) with unproven added value (INFERENCE), and because its wording carries the higher claim risk (R-11, R-13).
4. The calculator's value to a user is only as good as the inputs. Small plants may lack metered data (19 P6, INFERENCE from E-067). The tool lists missing data rather than guessing, so it may produce many UNKNOWN cells on a first run.
5. Calculator v1 shows no emission numbers. That narrows its headline value for suppliers whose buyers ask for emissions (19 A1, A3). That is accepted as the cost of not inventing factors.

## 4. Decision and reversal conditions

Decision: proceed to design GL-S01 energy-efficiency project screen (energy economics only, emissions UNKNOWN) as the first edge feature. GL-S02 becomes the second, defined in section 6. GL-S01 first was confirmed by the owner on 2026-11-30 (OQ-10 in 16). The GL-S02 order is a plan, not a commitment.

This resolves, as a proposal, the Stage A recommendation in 09 (first slice: GL-S01 plus the Scope 1 and 2 part of GL-S06 with option (a) energy economics only). The Scope 1 and 2 emissions part of GL-S06 is not part of this feature.

Reverse the decision (switch to CBAM first) if any of these becomes true. Each is a fact to obtain, none is established:

| Trigger | How to establish | Prior evidence |
|---|---|---|
| Real Indian small exporters in the six CBAM sectors report that EU buyers are asking now for installation data | 5 to 10 buyer or supplier interviews (OQ-15) | UNKNOWN (19 A1) |
| A pilot partner or the owner states a specific CBAM customer commitment | Owner statement | none |
| Default values are read and shown to penalise small suppliers enough to justify actual-value effort | Read 2025/2621 and 2026/1740 from a browser (E-063) | not read |
| The calculator's inputs prove unavailable to target users (no bills or no tariff in a usable form) | Pilot walk-through with 3 to 5 plants | UNKNOWN |

Also reconsider if a free competing energy calculator with the same scope is found for Indian MSMEs (the "no free alternative" statement is NOT ESTABLISHED, 17).

## 5. Design: energy-efficiency project screen (GL-S01), version 1 scope

### 5.1 Scope

In scope:

- One site, one or more measures, one or more energy carrier lines per measure.
- Energy saving per carrier in the carrier's own unit, cost saving in INR, simple payback, optional NPV.
- Two ways to state baseline and post-measure energy: (A) metered or billed quantity, (B) equipment estimate from power, hours and load fraction.
- Assumptions list, missing-data list, UNKNOWN propagation, three free exports.

Out of scope in v1 (stay BLOCKED or EXCLUDED):

| Item | Reason | Where |
|---|---|---|
| Emission numbers or emission change | No ACTIVE factor; OQ-1 | 09, 16 |
| Any user-supplied emission factor path | Risk R-02 and R-03; deferred until registry exists | 08, 15 |
| PAT designated-consumer comparison, MTOE conversion | Needs conversion factors and thresholds not fully read (E-045, E-046) | 18 section 4 |
| Tariff structure (demand charge, kVA, time of day) | Not modelled; flat INR per unit only; stated in report | 05 S1 |
| Subsidy or loan eligibility, equipment sizing, audit compliance | Must not claim | 05 S1 |
| Conversion of fuel quantities to energy content | No calorific values fetched | none in registry |
| Currency other than INR | v1 simplification | none |
| Login, server storage, AI, uploads | Browser-first; not needed | 10 section 1, 11 section P |

### 5.2 Inputs

Every field has a stable id, label, unit and validation. "Required" means the result that needs it shows UNKNOWN if it is blank; it does not block other results. Structural bounds below are input hygiene only. Plausibility bounds (outlier rules) are NOT defined here and are set at Gate 4 (10 error catalogue, OUTLIER_DETECTED).

Project block:

| Field id | Label | Type and unit | Required | Validation |
|---|---|---|---|---|
| project_name | Project name | text, up to a UI-set length | no | plain text, no markup |
| site_label | Site label | text | no | plain text |
| sector_profile | Sector profile | choice from 09 profiles marked Wave 1 candidate (manufacturing general, textiles, cold storage) or "other" | no | none; used for guidance text only, never for numbers |
| capex_inr | Project cost (capex) | decimal, INR | for payback and NPV | >= 0; decimal; blank is UNKNOWN, 0 is a stated zero |
| other_annual_cost_change_inr | Change in other yearly costs (maintenance, labour) | decimal, INR per year, positive = cost increase | no (blank = UNKNOWN, reported as excluded) | decimal; may be negative |
| discount_rate_pct | Discount rate | decimal percent per year | for NPV | >= 0; blank gives NPV UNKNOWN |
| horizon_years | Evaluation horizon | integer years | for NPV | integer >= 1 |
| periods_per_year | Number of such periods in a year (for example 12 for monthly data) | decimal | for annual figures | > 0; user supplied, never defaulted |

Energy line (repeatable per measure, one per carrier):

| Field id | Label | Type and unit | Required | Validation |
|---|---|---|---|---|
| carrier | Energy carrier | choice: electricity, diesel, furnace oil, LPG, natural gas, coal, biomass, other (free label) | yes | label only; no conversion or factor attached |
| unit | Unit | choice: kWh, MWh, litre, kg, tonne, cubic metre, GJ | yes | must be in unit registry; see conversion rule below |
| mode | Input mode | A quantity, or B equipment estimate | yes | |
| baseline_qty | Baseline quantity per period | decimal in unit | mode A | >= 0 |
| post_qty | Quantity per period after the measure | decimal in unit | mode A | >= 0 |
| power_kw_before, power_kw_after | Electrical input power before and after | decimal kW | mode B | >= 0; electricity carrier only |
| hours_per_period | Operating hours per period | decimal hours | mode B | >= 0 |
| load_fraction | Average load as a fraction of rated input power | decimal | mode B | between 0 and 1 inclusive (structural; a fraction cannot exceed 1); user supplied, never defaulted |
| tariff_inr_per_unit | Price paid per unit | decimal INR per carrier unit | for cost | >= 0; blank gives cost UNKNOWN |
| tariff_source_note | Where the price comes from (bill number, quote) | text | no | free text; shown in the report |
| baseline_basis | Basis of baseline | choice: METERED, BILLED, ESTIMATED (as in 10 ActivityRecord measurement_method) | yes | |

Mode B computes energy per period as power in kW times hours times load fraction, giving kWh. Mode B is pure arithmetic over user inputs and is labelled ESTIMATED. The report states that nameplate or rated values may differ from actual load (05 S1 data quality risks).

Unit rules:

- Within a line, baseline and post quantities use one unit. Mixed kWh and MWh in one line are converted using the SI prefix relation (1 MWh equals 1000 kWh). This is a definitional prefix relation, not a sourced factor, and must still be recorded as a unit-registry entry before release (Gate 4, 08).
- No conversion between different carriers or between physical and energy units (litre to kWh and so on). If the user needs a total across carriers, the tool shows separate lines and one INR total. It never adds litres to kWh.
- Unknown unit gives UNSUPPORTED_UNIT. No implicit conversion (R-06).

Blank, zero and UNKNOWN:

- A blank field is UNKNOWN. A typed 0 is a stated zero. The input form must distinguish them (no default 0 in any numeric field).
- A line with a UNKNOWN baseline or post quantity has UNKNOWN saving. It never counts as zero saving.

### 5.3 Rules and formulas (arithmetic only)

No rule here comes from regulator text. Nothing from a fetched official document is applied in v1. All arithmetic uses decimal numbers, not binary floating point (08, 10).

Per energy line, per period:

- Mode A: energy_before = baseline_qty; energy_after = post_qty.
- Mode B: energy_before = power_kw_before x hours_per_period x load_fraction; energy_after = power_kw_after x hours_per_period x load_fraction.
- saving_qty_period = energy_before minus energy_after, in the line's unit. A negative result means the measure increases use. It is shown as an increase, with a warning, not clipped to zero.
- annual_saving_qty = saving_qty_period x periods_per_year. UNKNOWN if periods_per_year is blank.
- annual_cost_saving_inr = annual_saving_qty x tariff_inr_per_unit. UNKNOWN if either is UNKNOWN.

Project level:

- net_annual_saving_inr = sum of annual_cost_saving_inr over lines minus other_annual_cost_change_inr. UNKNOWN if any line is UNKNOWN, or if other_annual_cost_change_inr is blank and the user has not ticked "no other cost change". The report lists which input caused the UNKNOWN. A partial sum is shown separately and labelled "known lines only, incomplete", never as the total.
- simple_payback_years = capex_inr / net_annual_saving_inr, when net_annual_saving_inr is greater than 0. When it is 0 or negative the result is NOT_ACHIEVED (a computed state, distinct from UNKNOWN). UNKNOWN if capex or net saving is UNKNOWN.
- NPV = minus capex_inr plus the sum over years t = 1 to horizon_years of net_annual_saving_inr / (1 + r)^t, where r is discount_rate_pct / 100. This assumes a constant yearly saving, end-of-year timing and no tariff escalation. These assumptions are printed in the report. UNKNOWN if any input is UNKNOWN. The formulas are standard arithmetic stated in 09 and 11 ("baseline minus post-measure; payback; NPV if user rate"). An expert review of the method wording is required at Gate 9.
- Rounding: calculation at full decimal precision, display to a stated number of decimal places, display rounding never feeds a later calculation (10 section 4 rule 2 principle). The display places and the rounding mode are chosen at design review and recorded in the report; this document sets none (R-36).
- Emissions: always rendered as UNKNOWN with code NO_AUTHORISED_FACTOR and the sentence "No registered, reviewed emission factor is available in this version" (10 error catalogue). The energy numbers are still shown.

### 5.4 Report layout

One printable page set, in this order. Every section appears even when empty, so a reader sees what is missing.

| # | Section | Content |
|---|---|---|
| 1 | Header | Project name, date generated, engine version, registry bundle hash (none used in v1, stated as "no external factors or rules"), inputs hash. A SYNTHETIC watermark when the record carries `synthetic: true` (13) |
| 2 | Status line | One of: COMPLETE (all required inputs present), INCOMPLETE (n inputs missing). Label ESTIMATED. Text: "Estimate from the figures you entered. Not a guarantee." |
| 3 | Result summary | Per carrier: annual saving in its unit; INR annual cost saving; net annual saving INR; payback or NOT_ACHIEVED or UNKNOWN; NPV or UNKNOWN. Each cell shows its value or "UNKNOWN: needs <field label>" |
| 4 | Line detail | A table per measure with baseline, post, period saving, periods per year, annual saving, tariff, annual cost saving, baseline basis (METERED, BILLED, ESTIMATED) and tariff source note |
| 5 | Calculation trace | Each formula with substituted values, so the reader can redo it by hand |
| 6 | Emissions | The UNKNOWN statement above and why |
| 7 | Assumptions | Constant yearly saving; no tariff escalation; flat price per unit; demand charges and time of day tariffs not modelled; load fraction and hours as entered; no interaction between measures; rounding policy |
| 8 | Missing data list | Each missing field, which result it blocks, and "what to collect" (for example "a metered baseline for a representative period, a recent bill, a vendor quote") |
| 9 | Next actions | Obtain metered baseline; get vendor quotes; consider an energy auditor or engineer (certification requirement NOT ESTABLISHED, 05 S1). Optional link to the existing service-request workflow, never required (11 section N) |
| 10 | Limits of this report | Fixed wording below |

Fixed wording for section 10 (to be reviewed at Gates 9 and 10):

- "This is a calculation from the numbers you entered. It was not checked by any person or authority."
- "It does not state savings will be achieved, and is not an energy audit, equipment sizing, a subsidy or loan assessment, or a statement about any law."

Words and claims the tool must never produce (checked by a wording test, 15 R-13): compliant, certified, verified, audit-grade, guaranteed, approved, eligible, "meets" any regulation, and any statement that a plant is or is not a designated consumer, obligated entity or covered by CBAM, BRSR, EPR or consent rules.

### 5.5 Free, no-login, browser-first behaviour

- The whole journey runs in the browser with the deterministic engine and no network call after the page and static assets load (10 section 1, 14). No account, email, checkout or trial (09 common fields; 11 journey A).
- No input value is sent to any server, log or analytics event. Page-level analytics already on the public site must be reviewed so no field value or file content is captured (OQ-4 and Gate 5; analytics inventory is not part of this document).
- Browser storage: memory only, with explicit file save, matching the OQ-4 default.
- Exports, all free and generated locally:
  - Print view or PDF via the browser print function (section 5.4 layout).
  - CSV of line detail and results (UNKNOWN written as the word UNKNOWN, never empty or 0).
  - JSON record with schema version, inputs, results, input hash, engine version and the `synthetic` flag, re-importable (13 round trip test).
- Language: English in v1. Whether Hindi or another Indian language is needed is a hypothesis (INFERENCE, 19 language section). Any translation must be reviewed by someone who knows the terms.
- Accessibility: keyboard-complete form, labelled fields, error summary with focus, no colour-only status, status words readable by screen readers (11 section N; 13 category 12).
- Visual layer reuses WECARE public design tokens and the `afterHero` mount point hypothesis from 11, subject to design approval.

### 5.6 Mapping to shared model (10)

Each energy line creates an EnergyRecord (ActivityRecord extension) with period, quantity, unit, measurement_method (METERED, BILLED, ESTIMATED), validation_status, and evidence_state SELF_REPORTED. Production quantity per period is not required in v1 but the record type has room for it so that a later CBAM or CCTS feature can reuse the file. No server entity is created in v1.

### 5.7 Dependencies and gates

| Item | State |
|---|---|
| Owner approval of OQ-10 | done 2026-11-30 (GL-S01 first) |
| Owner approval of OQ-2 | open |
| Unit registry with the SI prefix relation | to build (Gate 4) |
| Engine language and decimal library (OQ-5) | open |
| Emission factor registry (OQ-1) | blocks emissions only |
| Gates 0 to 10 | Applicable. Gate 9 expert review of method wording; Gate 10 wording audit |
| Risks | R-06, R-13, R-28, R-33, R-36 apply; new risks R-37 to R-40 in 15 (R-37 estimate over-read, R-38 simplified tariff and annualisation, R-39 unproven demand, R-40 archived or partial source treated as current) |

### 5.8 Acceptance tests

All values are SYNTHETIC (flag `synthetic: true`, id prefix `SYN-`, reports watermarked, never in a production bundle, as in 13). The tariff, quantities, prices and rates carry no resemblance claim to any real figure. Each test lists the hand calculation. These tests extend 13 categories 1, 2, 5, 13 and 14 and are the proposed REQ-S01 acceptance set (09).

| ID | Case | Inputs (SYNTHETIC) | Expected result and hand calculation |
|---|---|---|---|
| SYN-E01 | Reference, mode A, electricity | Line: electricity, kWh, baseline 25,000 per period, post 20,000 per period, periods_per_year 4, tariff 10 INR per kWh. capex 400,000. other cost change 0 stated. r 0.10, horizon 3 years | Period saving 25,000 minus 20,000 = 5,000 kWh. Annual 5,000 x 4 = 20,000 kWh. Annual cost saving 20,000 x 10 = 200,000 INR. Payback 400,000 / 200,000 = 2 years. NPV: annuity factor 1/1.1 + 1/1.21 + 1/1.331 = 2.4868519909842...; 2.4868519909842 x 200,000 = 497,370.398...; minus 400,000 = 97,370.398... which displays as 97,370.40 at two places |
| SYN-E02 | Reference with other cost change | SYN-E01 with other_annual_cost_change_inr = 10,000 (cost increase) | Net annual saving 200,000 minus 10,000 = 190,000. Payback 400,000 / 190,000 = 2.105263... NPV 2.4868519909842 x 190,000 - 400,000 = 72,501.878... displays 72,501.88 |
| SYN-E03 | Missing tariff | SYN-E01 with tariff blank | Energy saving 20,000 kWh annual is shown. Annual cost saving, net saving, payback, NPV are UNKNOWN. Missing list names tariff. No result equals 0. Known-lines-only partial total absent because the only line is UNKNOWN |
| SYN-E04 | Missing periods_per_year | SYN-E01 with periods_per_year blank | Period saving 5,000 kWh shown. Annual saving, cost, payback, NPV UNKNOWN |
| SYN-E05 | Missing discount rate | SYN-E01 with r blank | Payback 2 years shown. NPV UNKNOWN |
| SYN-E06 | Stated zero versus blank | SYN-E01 with post quantity 25,000 | Saving 0 kWh, cost saving 0 INR (known zeros). Payback NOT_ACHIEVED, which is not UNKNOWN. With post quantity blank: saving UNKNOWN, not 0 |
| SYN-E07 | Measure increases use | SYN-E01 with post quantity 30,000 | Period saving -5,000 kWh shown as increase with warning. Annual saving -20,000 kWh; annual cost saving -200,000 INR; net annual saving -200,000 INR; payback NOT_ACHIEVED. Not clipped to 0 |
| SYN-E08 | Unit conversion | Baseline 100 MWh, post 90,000 kWh, same line | Post converted by 1 MWh = 1000 kWh gives 90 MWh. Saving 10 MWh. A line with baseline in litre and post in kWh returns UNSUPPORTED_UNIT with the other lines still computed |
| SYN-E09 | Mode B equipment estimate | Electricity kWh, power before 10 kW, after 8 kW, hours per period 2,000, load fraction 0.5, periods_per_year 1, tariff 10 INR per kWh | Before 10 x 2,000 x 0.5 = 10,000 kWh. After 8 x 2,000 x 0.5 = 8,000 kWh. Saving 2,000 kWh, cost 20,000 INR. Labelled ESTIMATED. Load fraction 1.5 returns a validation error. Blank load fraction gives UNKNOWN, never a default |
| SYN-E10 | Two carriers, no cross-unit sum | Line 1 diesel litre: baseline 1,000, post 500 per period, periods 1, price 100 INR per litre. Line 2 electricity kWh: baseline 0, post 1,000, periods_per_year 1, price 8 INR per kWh | Line 1 saving 500 litre, 50,000 INR. Line 2 saving -1,000 kWh, -8,000 INR. Net 42,000 INR. Report shows litres and kWh separately and never an energy total |
| SYN-E11 | Partial sum labelling | SYN-E10 with line 2 price blank | Line 1 cost saving 50,000 INR shown as "known lines only, incomplete". Net annual saving UNKNOWN. Payback UNKNOWN |
| SYN-E12 | Emissions stay UNKNOWN | Any complete case | Emissions section shows UNKNOWN with NO_AUTHORISED_FACTOR. No kg or tCO2e number appears in screen, print, CSV or JSON. A test searches outputs for any emission unit text |
| SYN-E13 | Determinism and round trip | SYN-E01 exported and re-imported, then recalculated | Identical inputs hash, identical results, identical text. Edited result field in the JSON is rejected or recomputed |
| SYN-E14 | Synthetic marking | Any SYN case | JSON has `synthetic: true`; print view shows watermark; a bundle check fails if any SYN- record exists in a production bundle |
| SYN-E15 | Wording | All report text | None of the banned words from 5.4 appears. Section 10 text is present verbatim. No em dash in generated text |
| SYN-E16 | No network, no storage | Complete SYN-E01 in a browser test | Zero network requests after load other than static assets; nothing written to storage except by explicit file save |
| SYN-E17 | Accessibility | Keyboard-only completion of SYN-E01 and SYN-E03 | All fields reachable and labelled; error summary receives focus; UNKNOWN cells are text, not colour only |
| SYN-E18 | Browser and server harness agree | Run SYN-E01 to E11 in both engines | Byte-identical JSON results (13 principle; R-33) |

Property tests (13 principle): unit conversion round trip (kWh to MWh to kWh); blank never becomes 0 for any field; saving of identical baseline and post is 0 only when both are present; re-run with the same inputs gives the same hash.

### 5.9 What stays blocked

- Any emission figure (OQ-1, Gate 8).
- Any threshold comparison (PAT, CCTS) because the principal PAT threshold table was an unreadable scan (E-046) and CCTS target schedules cover named plants only (E-039, E-040).
- Subsidy, loan, audit or sizing outputs.
- CBAM, BRSR, EPR or consent determinations (18 "must not" lists).

## 6. Second feature: CBAM supplier pack (GL-S02), definition for later

Proposed minimum for the second feature, subject to the reversal triggers in section 4 and to fetching the missing sources:

1. Collect-only data pack in the structure of the Commission template, using only the field labels that were read (E-069), with a note that the template may have a newer version (E-069).
2. Reuse the energy records from the calculator (period, carrier, unit, electricity) and add production route and quantity, purchased precursors and verifier information fields named in E-069.
3. No embedded-emissions arithmetic until default values, annex methods and the consolidated regulation text are read and registered (E-063, E-064; 18 section 6).
4. Output is a draft data list "for your buyer or verifier". It must not say the data is verified, accepted or CBAM compliant (18 section 6 "must not").
5. A link and plain-language guide to the free official O3CI registration path, noting it needs an EU Login with two-factor authentication that Green Ledger cannot remove (E-070; 19 section 6 point 4).

## 7. Open points this decision depends on

Recorded in [16](16-open-questions-name-risk.md): OQ-10 (owner confirms energy calculator first), OQ-11 to OQ-15 (source reading and interview tasks proposed from 18 section 9). OQ-1 and OQ-2 are updated there. New risks R-37 to R-40 are in [15](15-risk-register-gates.md).
