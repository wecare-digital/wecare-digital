# 11 Journeys, calculation engine, AI tool contract (deliverables N, O, P)

No factor, rate, limit or threshold appears here. Method sources are NOT ESTABLISHED where noted. See [08-registry-design.md](08-registry-design.md) and [10-data-model-api.md](10-data-model-api.md).

## N. Customer journeys (steering addendum section 8)

Every journey provides: structured inputs, contextual field guidance, validation, reproducible calculation, assumptions and source references, missing-data list, practical next actions, free exports (PDF or print view, CSV, structured JSON record). None requires sign-in, checkout or an email. Visual layer reuses the WECARE public design system (tokens `#1a3a2a`, `#d1f470`, `--public-cta-radius`), `PublicToastProvider`, and the language infrastructure; the `afterHero` plus `suppressProductDetails` hook of `ProductPage` (01 fact 4) is the proposed mount point, subject to design approval. Accessibility: keyboard-complete forms, labelled fields, error summary with focus, no colour-only status.

| Journey | Steps | Missing-data handling | Next actions | Exit |
|---|---|---|---|---|
| A Factory energy saving (GL-S01) | 1 pick sector profile; 2 enter carrier, period, quantity, unit, tariff; 3 equipment and measure; 4 capex; 5 result; 6 export | Missing tariff gives UNKNOWN cost saving; missing hours gives UNKNOWN saving; each listed with "what to collect" | metered baseline, vendor quotes, audit | JSON record plus PDF; optional link to professional service request (never mandatory) |
| B Steel and CBAM (GL-S02) | CN code, installation, production, emissions with method, precursors, verification status | Blocked from numeric outputs until the CBAM source is registered (E-023 gives only regime dates); journey can still collect and structure fields, labelled "data collection only" | send to importer or verifier | data pack JSON and CSV |
| C Permit monitor (GL-S04, S03) | upload or type permit conditions (user confirms each limit), enter measurements | Unit mismatch gives UNKNOWN | corrective action | action log export |
| D Supplier questionnaire (GL-S05) | answer, attach, evidence state per answer | Unevidenced stays SELF_REPORTED | send | package export |
| E Carbon project screen (GL-S12) | project type, location, baseline | No registered methodology gives NOT_SUPPORTED | approach VVB | notes export; no volumes |

Free-offer classification target: category A (public no-login tool) as defined in [04-free-offer-matrix.md](04-free-offer-matrix.md). Integration options to evaluate (not decided): link from Nano Climate page to Green Ledger; Workspace for authenticated persistence; existing service-request workflows for human professional help, opt-in only. No journey passes through checkout.

## O. Calculation engine design

Pure functions, versioned, decimal arithmetic, input hash plus bundle hash plus engine version recorded in every result. UNKNOWN propagation as in 08.

| Area | Method (source status) |
|---|---|
| Scope 1 | Fuel and process activity times registered factor; refrigerant top-up times GWP basis. GHG Protocol text UNVERIFIED (E-030); method id must point to a fetched, reviewed document before use. |
| Scope 2 | Location-based and market-based both supported as separate results; market-based requires a registered instrument and supplier-specific data (double counting rule 8 in 10). Rules NOT ESTABLISHED until fetched. |
| Scope 3, categories 1 to 15 | Each category has a method record: spend-based, activity-based or supplier-specific, with data-quality tier. A category without activity data is UNKNOWN and shown as "not assessed", never zero. Category definitions NOT ESTABLISHED until the standard is fetched; the 15-category list is a structural placeholder, not a definition. |
| Energy economics | Baseline, saving, payback = capex / annual saving, NPV with user rate. UNKNOWN if any input unknown. Pure arithmetic, no external source. |
| PCF | Boundary declared; per functional unit sums of materials, energy, transport, waste; allocation rule explicit. Standard NOT ESTABLISHED. |
| CBAM | Versioned method module keyed by regulation version; module absent until sources fetched. Output always "data pack, not declaration". |
| Ledger | Double entry for S15 only; balancing rules in 10 section 4. |
| Water | Balance with unaccounted shown. |
| Waste | Totals and recovery share with unknowns excluded and counted. |
| EPR | Tonnage inventory; obligations only from registered rules (NOT ESTABLISHED). |
| Economics for renewables, abatement and targets | Arithmetic over user measures; marginal abatement cost = net cost over emission reduction, UNKNOWN if either unknown. |
| Uncertainty | Carried only when sources state it. |

Property-based tests (steering addendum section 9) apply to: unit conversion round trips, sum associativity under decimal arithmetic, UNKNOWN propagation (never zero), allocation parts sum to total, journal balance, idempotence of re-run with same inputs and bundle.

## P. AI tool contract

Principle: AI is never the calculation authority. Calculation is deterministic code. No journey requires an AI call (steering addendum section 7). If AI is unavailable the journey is unchanged.

Boundaries:

1. The model proposes; code validates. Model output must pass a JSON schema; failure returns AI_SCHEMA_FAIL and the UI shows the structured form.
2. Tools are allowlisted by name. The model cannot call anything else, cannot write registry data, cannot post journal entries without a user confirm step, and cannot see raw files or identifiers beyond the minimum.
3. Every numeric answer shown to the user comes from a tool result, rendered by code; the model may only reference it by result id. Free-text model numbers are not displayed as results.
4. Bounded budgets: max input size, max output tokens, max tool calls per turn, per-request and per-day atomic quota, circuit breaker that disables AI on repeated failures or cost threshold. Values are set at Gate 7 (NOT ESTABLISHED).
5. Prompt-injection stance: uploaded text, permit documents and supplier files are data, never instructions; tools take typed arguments, not free text commands.
6. `search_approved_knowledge` reads only registry and published guidance content, with citations to locators.
7. No PII or file contents in logs.

| Tool | Deterministic? | Reads | Writes | Notes |
|---|---|---|---|---|
| discover_business_context | schema form | user input | none | proposes sector profile |
| determine_possible_services | rules over profile | catalogue | none | |
| check_jurisdiction | registry | rules | none | unsupported gives UNSUPPORTED_JURISDICTION |
| check_requirement_applicability | registry | rules | none | APPLICABILITY_UNKNOWN allowed |
| get_required_inputs | catalogue | schema | none | |
| validate_activity | engine | record | none | |
| convert_units | engine | unit registry | none | |
| lookup_factor | registry | entry | none | returns status and licence |
| calculate_emissions | engine | records, factors | none | |
| calculate_product_footprint | engine | BOM | none | |
| calculate_energy_economics | engine | | none | |
| calculate_water_balance | engine | | none | |
| calculate_waste_metrics | engine | | none | |
| check_permit_condition | engine | limit, measurement | none | |
| calculate_epr | engine | rule | none | NOT ESTABLISHED rule gives unknown |
| prepare_cbam_data | engine | | none | data pack only |
| assess_project_methodology | engine | methodology | none | |
| calculate_project_economics | engine | | none | |
| create_carbon_journal | engine | | journal draft | confirm step |
| run_allocation, run_reconciliation | engine | | draft | confirm step |
| check_data_quality | engine | | none | |
| prepare_disclosure_mapping | engine | requirement records | none | |
| generate_evidence_manifest | engine | evidence | manifest | hashes |
| compare_scenarios | engine | | none | |
| explain_result | model | result id | none | cites result id, no new numbers |
| search_approved_knowledge | retrieval | approved content | none | |

AI failure test cases: timeout, malformed JSON, tool name outside allowlist, injection text in an uploaded document, quota exhausted, circuit open. Each must leave the deterministic result and exports unchanged.
