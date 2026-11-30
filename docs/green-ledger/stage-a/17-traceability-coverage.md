# 17 Traceability matrix and capability coverage register

Required by steering addendum sections 1 and 10. Reuses existing verified research (03, 04, 06); no new research was added for this file. "Free alternative" means a genuinely free option that was verified. None was verified for any scenario (04: no category A tool established), so the column reads NOT ESTABLISHED, which is not proof none exists. "Scientific source" is a registered, fetched source; where none exists the cell says so, and the scenario's numeric scope is limited accordingly.

## Traceability matrix

Chain: customer problem, competitor capability, free alternative, WECARE gap, proposed solution, scientific source, acceptance test.

| Scenario | Customer problem | Competitor capability (evidence) | Free alternative | WECARE gap | Proposed solution | Scientific source | Acceptance test |
|---|---|---|---|---|---|---|---|
| S1 | Quantify saving and payback of an efficiency project | None of the three fetched pages describes an equipment energy-saving calculator (E-003, E-008, E-019) | NOT ESTABLISHED | No tool in repo (01) | GL-S01 browser calculator | None needed for arithmetic; factors for emissions delta: none registered | Hand-calculated SYNTHETIC reference; missing tariff gives UNKNOWN |
| S2 | CBAM data for EU buyer | Newtral lists CBAM (E-002); SAP CBAM page, calculator not established (E-018) | NOT ESTABLISHED (EC page is information, E-023) | No CBAM data structure | GL-S02 data pack | E-023 (dates only); method text NOT ESTABLISHED | Every figure sourced or MISSING; method version change gives revision |
| S3 | Permit renewal tracking | Newtral Permit Compliance on Enterprise (E-006) | NOT ESTABLISHED | None | GL-S03 tracker | None fetched (E-028 failed) | No date not user-supplied |
| S4 | Permit limit monitoring | Newtral Permit Compliance (E-006); SAP EHS environment (E-011) | NOT ESTABLISHED | None | GL-S04 monitor with user-confirmed limits | None (limits come from user's permit) | Unit mismatch gives UNKNOWN; exceedance opens action |
| S5 | Supplier questionnaire | Newtral Value Chain Assessment (E-006); Salesforce supplier data (E-019) | NOT ESTABLISHED | None | GL-S05 | None | Unevidenced answer stays SELF_REPORTED |
| S6 | Corporate GHG inventory | SAP Footprint Management (E-008); Salesforce carbon accounting (E-019) | NOT ESTABLISHED | None | GL-S06 | GHG Protocol UNVERIFIED (E-030) | Hand reproduction; blocked without ACTIVE factor |
| S7 | Product carbon footprint | Newtral PCF (E-006); SAP product footprint (E-008) | NOT ESTABLISHED | None | GL-S07 | Standard NOT ESTABLISHED | Hand reproduction; missing BOM flagged |
| S8 | Packaging and EPR | SAP Responsible Design and Production (E-010) | NOT ESTABLISHED | None | GL-S08 inventory | EPR rules NOT ESTABLISHED | No obligation text without rule source |
| S9 | Water balance | SAP EHS water (E-011) | NOT ESTABLISHED | None | GL-S09 | None needed | 5 percent gap reported |
| S10 | Waste inventory | SAP EHS waste (E-011) | NOT ESTABLISHED | None | GL-S10 | Classes NOT ESTABLISHED | Missing quantity excluded and counted |
| S11 | Renewable feasibility | Not seen on fetched competitor pages | NOT ESTABLISHED | None | GL-S11 | None registered (yield by user) | Missing yield gives UNKNOWN payback |
| S12 | Carbon-project screening | Salesforce Carbon Credit Management (E-021) | NOT ESTABLISHED | None | GL-S12 | Verra UNVERIFIED (E-031); Gold Standard rules not read (E-032) | NOT_SUPPORTED when no methodology |
| S13 | Evidence pack | Newtral Audit Vault (E-003), Noa "audit-ready" claim (E-001, marketing); SAP "auditable" (E-009) | NOT ESTABLISHED | None | GL-S13 | None | Every number linked or MISSING |
| S14 | BRSR/ESG preparation | Newtral IFRS S2 (E-002); Salesforce disclosure authoring (E-021) | NOT ESTABLISHED (IFRS page is a resource, E-024) | None | GL-S14 | IFRS S2 date only (E-024); SEBI text not read (E-027) | Applicability UNKNOWN unless a registered rule decides |
| S15 | Financial carbon reconciliation | SAP Green Ledger (E-015, secondary, UNVERIFIED) | NOT ESTABLISHED | None | GL-S15 double-entry journal | None needed for balancing | Unbalanced run posts nothing |

Extended capabilities X01 to X11 (09) trace the same way: competitor evidence exists only for X06 (SAP EHS, E-011 to E-013), X07 (SAP Green Token, E-014) and X05 (Newtral regulation tracking, E-002). The remainder have no fetched competitor evidence.

Observed gap, stated as testable only: none of the fetched pages establishes a no-login, own-data, exportable tool for these jobs for Indian businesses. This is not a claim that none exists.

## Traceability for the India research and first-feature decision (18, 19, 20)

Added 2026-11-30. Chain per row: topic, evidence, document, effect on scenario or service.

| Topic | Evidence | Document | Effect |
|---|---|---|---|
| BRSR and BRSR Core value-chain reach | E-033, E-034, E-035 | 18 section 2 | S14 and GL-S14 stay BLOCKED (annexes unread) |
| EPR (battery, e-waste; plastic, used oil, tyres unverified) | E-053 to E-056 | 18 section 3 | S8 and GL-S08 stay BLOCKED |
| CCTS and PAT | E-036 to E-047 | 18 section 4 | No threshold or obligation logic in v1 of GL-S01 |
| CPCB and SPCB consent | E-050 to E-052 | 18 section 5 | S3 and S4: user-entered dates and limits only |
| EU CBAM supplier side | E-057 to E-064, E-069 to E-072 | 18 section 6; 19 | S2 and GL-S02 stay BLOCKED for numbers; second feature (20 section 6) |
| Small supplier definition, asks, data held, pain points | E-065 to E-072 | 19 | Frequency UNKNOWN for all S1 to S15; no demand-based priority |
| First edge feature decision | E-057, E-059, E-062, E-063, E-067 to E-070 | 20 | GL-S01 first (PROPOSED, OQ-10); acceptance tests SYN-E01 to SYN-E18 trace to S1 acceptance test above |

Coverage register effect: no state changes. GL-S01 stays SPECIFIED (design now in 20 section 5, awaiting approval). GL-S02 stays BLOCKED. Nothing is IMPLEMENTED.

## Capability coverage register

State vocabulary: RESEARCHED, SPECIFIED, IMPLEMENTED, TESTED, APPROVED, PUBLICLY AVAILABLE, BLOCKED. The state shown is the highest reached. Nothing is IMPLEMENTED at end of Stage A.

| Capability | State | Blocking reason or note |
|---|---|---|
| GL-S01 Energy-efficiency project screen | SPECIFIED | none known; awaiting approval |
| GL-S02 CBAM data pack | BLOCKED | CBAM method and defaults not fetched |
| GL-S03 Permit renewal tracker | SPECIFIED | rules unfetched; date arithmetic only |
| GL-S04 Permit limit monitor | SPECIFIED | |
| GL-S05 Supplier questionnaire | SPECIFIED | |
| GL-S06 Corporate GHG inventory | BLOCKED | no ACTIVE factor source (OQ-1) |
| GL-S07 Product carbon footprint | BLOCKED | method and factor source |
| GL-S08 Packaging and EPR | BLOCKED | rules unfetched |
| GL-S09 Water balance | SPECIFIED | |
| GL-S10 Waste inventory | SPECIFIED | |
| GL-S11 Renewable feasibility | SPECIFIED | |
| GL-S12 Carbon-project screen | BLOCKED | methodology sources unfetched |
| GL-S13 Evidence pack | SPECIFIED | |
| GL-S14 BRSR/ESG data prep | BLOCKED | circulars unfetched |
| GL-S15 Carbon reconciliation | SPECIFIED | |
| X01 Digital, cloud and AI emissions | RESEARCHED | no source |
| X02 Renewable economics | SPECIFIED | |
| X03 Equipment energy efficiency | SPECIFIED | |
| X04 Double materiality mapping | RESEARCHED | |
| X05 Regulatory register | SPECIFIED | |
| X06 Safety and chemical compliance | RESEARCHED | excluded wave 1 |
| X07 Traceability records | SPECIFIED | |
| X08 Green finance economics | SPECIFIED | |
| X09 Targets and abatement | SPECIFIED | |
| X10 Benchmarking | BLOCKED | no licensed dataset |
| X11 Public knowledge | RESEARCHED | |
| Registry and governance | SPECIFIED | |
| Optional AI layer | SPECIFIED | |
| Optional server session | SPECIFIED | retention and scanner open |

## Release scope separation

Internal development milestones are in tasks.md (`.kiro/specs/green-ledger/`). The first public release scope is a separate decision, proposed as: only capabilities that reach PUBLICLY AVAILABLE after Gates 0 to 10, and likely a subset of GL-S01, S04, S09, S10, S11, S13, S15 without emissions numbers. This is a proposal pending approval. Unimplemented functionality is never advertised; the current copy ("PROPOSED", `productChildren.ts:29-46`) stays until then. Completing the first slice does not make the product complete.
