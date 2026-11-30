# 09 Service catalogue (deliverable I)

Each service maps to a scenario S1 to S15 in [05-customer-jobs.md](05-customer-jobs.md). Services are proposals. Cost per assessment figures are parametric and refer to [14-cost-model.md](14-cost-model.md); no dollar figure is asserted where AWS prices were UNVERIFIED.

## Common service fields (apply to every service unless overridden)

| Field | Common value |
|---|---|
| customer | Indian MSME or mid-size operator, or consultant acting for one. Customer segment sizes UNKNOWN. |
| engine | Deterministic calculation engine (Python Lambda, pure functions) plus registry. |
| AI role | Optional natural-language intake and explanation only. AI never computes or decides (see 11). |
| free automated scope | Runs in the browser by default (no login, no upload). Download of result and structured record file. Backend used only for optional features (see 10). All validated automated services and essential exports are free, with no trial expiry, registration or paid upgrade (steering addendum section 4). |
| optional authenticated scope | Only persistent collaboration, sensitive records, evidence vault, authorised integrations. Never required for a standalone assessment. Not in first slice. |
| retention | Browser mode: nothing stored remotely by default. Opt-in server session: rationale-based window set at Gate 1 (not assumed 7 days; see 12). |
| evidence | State per figure: SELF_REPORTED, SOURCE_ATTACHED, SYSTEM_VALIDATED, HUMAN_REVIEWED, INDEPENDENTLY_VERIFIED. |
| cost estimate | Local calculators: zero backend cost target. Structured server assessment: proposed marginal target below INR 0.50 (unvalidated); see 14. |
| release gate | Gates 0 to 10 in 15-risk-register-gates.md. |
| statutory cost | NOT ESTABLISHED unless the row says otherwise. |

## Catalogue

| service_id | name | trigger | problem | input schema (required / optional) | source systems | formula / rules | factor / method deps | jurisdiction dep | output | next action | external professional | risk (see 15) | acceptance criteria | priority |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GL-S01 | Energy-efficiency project screen | bills rising, lender ask | Quantify saving and payback for a measure | req: carrier, period qty+unit, tariff, hours, equipment rating, measure, capex / opt: load profile, output | user bills, quotes | baseline minus post-measure; payback; NPV if user rate | emission factor only for emission delta | none for energy; India only for factor | saving, cost, payback, assumptions, unknowns | get metered baseline or audit | energy auditor | R-03, R-06, R-08 | REQ-S01-\* (hand-calculated reference matches; missing tariff yields UNKNOWN) | P1 (first slice candidate) |
| GL-S02 | CBAM data-pack preparation | EU buyer ask | Collect installation and goods data in the CBAM structure | req: CN code, goods, installation, quantity, emissions data+method, precursors, verification status / opt: monitoring plan | plant records, verifier docs | versioned CBAM rules from official text; NOT ESTABLISHED until fetched | CBAM method version, official defaults when registered | EU regime, Indian producer | data pack with gaps list | send to importer/verifier | accredited verifier | R-12, R-13, R-15 | no value without source; version change creates new revision | P3 (blocked on source fetch) |
| GL-S03 | Permit renewal tracker | consent expiry | Track dates and documents | req: permit id, issuer, validity dates, conditions text / opt: past reports | user docs | date arithmetic only | none | state authority rules NOT ESTABLISHED | timeline, checklist | prepare application | consultant | R-13, R-14 | no date not user-supplied or cited | P3 |
| GL-S04 | Permit limit monitor | measurement near limit | Compare to user-confirmed limit | req: parameter, limit+unit, value+unit, date, method / opt: lab, point | permit and lab reports | unit convert, compare, flag | unit registry | none beyond permit | PASS/EXCEEDANCE/UNKNOWN, corrective action | investigate, record | consultant, lab | R-07, R-13 | unit mismatch gives UNKNOWN; over-limit creates OPEN action | P2 |
| GL-S05 | Supplier questionnaire response | buyer questionnaire | Complete and evidence answers | req: question set, answers / opt: attachments | supplier | completeness, expiry, consistency | none | none | response package with evidence states | send to requester | verifier if required | R-17 | unevidenced answer stays SELF_REPORTED | P2 |
| GL-S06 | Corporate GHG inventory | investor/buyer ask | Scope 1, 2, optional 3 | req: boundary, period, fuel, electricity, refrigerant / opt: Scope 3 data | bills, registers | activity times factor with GWP basis recorded | registry factors, methods (GHG Protocol text UNVERIFIED) | India factors (publisher not yet fetched) | inventory, UNKNOWN for missing | fill gaps, seek review | verifier | R-02, R-03, R-06, R-07, R-09 | hand reproduction; expired factor blocks | P1 |
| GL-S07 | Product carbon footprint | tender ask | Per-unit footprint | req: product, functional unit, boundary, BOM, energy, transport / opt: supplier data | BOM, records | sum per functional unit under named method | registry factors, PCF method (NOT ESTABLISHED) | geography per factor | PCF with boundary statement, hotspots | refine data | LCA practitioner | R-09, R-10, R-11 | hand reproduction; missing line gives incomplete flag | P2 |
| GL-S08 | Packaging and EPR screen | EPR question | Inventory packaging, flag applicability | req: items, material, weight, qty, jurisdiction / opt: recycled share | product records | tonnage totals; applicability by registered rule only | EPR rule (NOT ESTABLISHED) | India rules unfetched | inventory, question list | confirm with adviser | EPR consultant | R-13, R-14 | no obligation text without rule source | P3 |
| GL-S09 | Water balance | audit/permit/cost | Balance and unaccounted flow | req: sources, uses, discharge volumes, units, period / opt: storage change | meters, bills | in minus out minus storage | unit registry | permit limits user-supplied | balance, unaccounted, flag | fix metering | engineer, lab | R-07 | known 5 percent gap reported | P2 |
| GL-S10 | Waste inventory | return/ask | Totals and recovery share | req: stream, category per authorisation, qty, unit, route / opt: manifest | registers | totals; recovery share where known | unit and density registry | classes NOT ESTABLISHED | inventory | reconcile manifests | consultant | R-13 | missing qty excluded and counted | P2 |
| GL-S11 | Renewable feasibility | solar consideration | Savings and payback | req: consumption, tariff, roof area, location, capex, O&M / opt: interval data | bills, quote, user yield with source | yield times tariff; payback; NPV | none registered (irradiance dataset not chosen) | net-metering rules NOT ESTABLISHED | savings, sensitivity | site survey | solar engineer | R-08, R-16 | missing yield gives UNKNOWN | P2 |
| GL-S12 | Carbon-project screen | credit idea | Check methodology conditions | req: type, location, start, baseline, scale / opt: docs | user, registered methodology | conditions copied from registered methodology | methodology records (none yet fetched) | registry-specific | conditions met/not/unknown | engage VVB | VVB, developer | R-14, R-15 | no methodology gives NOT_SUPPORTED; no credit number | P4 (blocked on sources) |
| GL-S13 | Evidence pack | verifier request | Link figures to evidence | req: figures, files, calc logs / opt: prior reports | user files, tool logs | completeness map, hashes | none | none | manifest | hand to verifier | verifier | R-17, R-20 | every number linked or MISSING | P2 |
| GL-S14 | BRSR/ESG data prep | disclosure need | Map indicators to data | req: entity, indicators, data / opt: prior year | internal | mapping only | disclosure requirement records (circulars unfetched) | SEBI NOT ESTABLISHED | mapped sheet | confirm applicability | auditor | R-13, R-14 | applicability UNKNOWN unless registered rule decides | P4 |
| GL-S15 | Carbon financial reconciliation | finance ask | Tie carbon to cost centres | req: records, allocation rule, cost centres, finance totals / opt: carbon price | tool, finance exports | allocation with balancing rule (10) | none | none | allocation and reconciliation report | review with finance | chartered accountant | R-05, R-08 | unbalanced run posts nothing | P3 |

## First-slice evaluation

Recommended first slice: factory energy plus emissions assessment (GL-S01 plus the Scope 1 and 2 part of GL-S06). Reasoning:

- It needs only bills the user already holds and arithmetic that can be checked by hand (S1 acceptance test).
- It does not depend on unfetched regulator text (CBAM, CPCB, CCTS, SEBI), so it can ship without regulatory-rule claims.
- It does depend on emission factors. Because no factor publisher was fetched (E-030 fetch failed), the first slice must either (a) ship the energy economics part only, with emissions shown as UNKNOWN until a registered ACTIVE factor exists, or (b) wait for a human to register a licensed India factor set. Option (a) is the safe default. This is recorded as open question OQ-1 in 16.
- Alternatives evaluated: GL-S04 (permit monitor) needs no factors but depends on user-entered limits and has higher claim risk; GL-S09 (water) and GL-S10 (waste) are simple but have lower expected pull (frequency UNKNOWN for all). No usage data distinguishes them, so the choice rests on technical risk, not demand.

Update 2026-11-30 (research pass, see [20-first-feature-decision.md](20-first-feature-decision.md)): the India regulatory and small-supplier research (18, 19) found no demand evidence for GL-S01 or GL-S02, and did not read emission factor sources. 20 compares GL-S01 against GL-S02 on evidence and proposes GL-S01 as the first edge feature, energy economics only with emissions UNKNOWN, matching option (a) above. The Scope 1 and 2 part of GL-S06 is not in that feature. This is a proposal pending owner confirmation (OQ-10 in 16). The choice still rests on technical and claim risk, not demand.

## Commercial note (steering addendum section 4)

The priority column (P1 to P4) is engineering order only. It is not a pricing tier. No service in this catalogue has a paid calculator or report tier, a trial period, a usage-gated export or a mandatory sign-up. Paid work, if any, is limited to separate human professional services (for example consultant engagement through existing service-request workflows), never required to obtain an automated result or its export. The owner has not approved any pricing.

## Extended capability coverage (steering addendum section 2)

Decision values: IMPLEMENT (build in Green Ledger), INTEGRATE (link to or reuse existing WECARE or third-party public source), EXTERNALISE (human professional or authority), EXCLUDE. All are proposals pending approval. Status column uses the coverage register vocabulary (see 17).

| ID | Capability | Decision | Reason | Browser-first? | Dependencies | Register status |
|---|---|---|---|---|---|---|
| X01 | Digital, software, cloud and AI emissions | IMPLEMENT (later wave), method-gated | Energy-based estimate from user-supplied kWh or usage; cloud-provider factor data is licensed and varies, so no figure until a source is registered | Yes | factor registry, grid factor | RESEARCHED (no source fetched) |
| X02 | Renewable generation and project economics | IMPLEMENT (GL-S11) | Arithmetic only; yield input supplied by user with source | Yes | none for economics; instruments need registry rules | SPECIFIED |
| X03 | Energy efficiency across equipment and processes | IMPLEMENT (GL-S01, extended by equipment templates) | Core first slice; equipment templates are configuration, not new engines | Yes | none | SPECIFIED |
| X04 | Double materiality and ESG data mapping | IMPLEMENT mapping only (GL-S14); EXTERNALISE the materiality judgement | The tool structures stakeholder and impact inputs and maps to indicators; the judgement belongs to the company and its adviser; framework texts are unfetched | Yes | disclosure records | RESEARCHED |
| X05 | Regulatory intelligence and change management | IMPLEMENT register and change log; INTEGRATE official sources via links | Only rules a human fetched and reviewed; no automated legal interpretation. Automated watching is a proposal needing approval | Mixed (register is published content) | registry governance | SPECIFIED |
| X06 | Occupational safety and chemical compliance | INTEGRATE (link to authority guidance) and EXCLUDE calculations in wave 1 | Outside carbon and environmental scope of the evidence base; SAP offers EHS (E-011, E-012, E-013) but this is not a differentiator we can support safely | n/a | none | RESEARCHED |
| X07 | Material traceability and chain of custody | IMPLEMENT a record structure (Material, Supplier, BOM, Evidence); EXTERNALISE certification and mass-balance claims | Competitor Green Token (E-014) is a tokenised mass-balance product; we claim no chain-of-custody certification | Yes for local records | data model | SPECIFIED |
| X08 | Green finance and project feasibility | IMPLEMENT economics (payback, NPV, sensitivity); EXTERNALISE eligibility and lender decisions | No lender criteria fetched | Yes | none | SPECIFIED |
| X09 | Targets, decarbonisation pathways, abatement-cost analysis | IMPLEMENT (Target, AbatementMeasure, Scenario entities) | Arithmetic over user measures. Any science-based target method is NOT ESTABLISHED and is not offered | Yes | inventory | SPECIFIED |
| X10 | Environmental benchmarking | IMPLEMENT only with a licensed comparable dataset; otherwise EXCLUDE | Benchmark data must be redistributable and comparable; none fetched. Peer data from guest users is never pooled | Yes if dataset bundled | licensed dataset | RESEARCHED (no dataset) |
| X11 | Public knowledge, methodologies, calculators, guidance | IMPLEMENT (static pages and guides citing sources) | Free category G; lowest risk; must cite sources and avoid advice | Yes | none | RESEARCHED |

## Sector profiles (steering addendum section 3)

One data model and one engine. A sector profile is configuration: question set, process list, relevant factor and rule tags, report template id, and default hotspots. Profiles are data in the registry, versioned like factors. No sector gets its own application or engine.

| Profile | Initial evaluation | Notes (no factors or limits asserted) |
|---|---|---|
| manufacturing (general) | Wave 1 candidate | processes: motors, compressed air, furnaces, HVAC |
| foundries | Wave 2 | furnace energy, process emissions need a registered method |
| steel | Wave 2 (CBAM, S2) | CBAM method NOT ESTABLISHED |
| textiles | Wave 1 candidate | S1 names textile; water and effluent link to S9 |
| chemicals | Wave 3 | process emissions and permit complexity; chemical compliance excluded in wave 1 |
| agriculture | Wave 3 | project screening S12 only where methodology registered |
| logistics | Wave 2 | transport records; distance-based factors need registration |
| construction | Wave 3 | material factors and embodied carbon sources unfetched |
| healthcare | Wave 3 | waste streams (S10), refrigerants |
| retail | Wave 2 | electricity, refrigerants, packaging |
| hospitality | Wave 2 | energy, water, waste |
| cold storage | Wave 1 candidate | named in S1; refrigerant record type |
| IT and data centres | Wave 2 | links to X01; electricity and cooling |

Wave numbers are engineering order proposals with no demand evidence (frequency UNKNOWN).
