# Green Ledger Stage A: index and executive audit

Branch `wecare.digital`, base commit `245767e10`. Research and specification only. No application code, infrastructure or AWS resource was changed. Nothing was committed or pushed. All files below are new, untracked markdown.

## A. Executive audit

1. Green Ledger today is a PROPOSED copy-only page (`productChildren.ts:29-46`) with a registered route. No calculation, storage or API exists for it (01).
2. The live backend is `scripts/` and `amplify/infra/`; Amplify Gen 2 files are documentation only (01 section 2).
3. Competitors (Newtral, SAP, Salesforce) are paid or contact-sales led for the main product (03, E-003, E-007, E-021). Their free or trial terms were not tested, so no genuine free offer is verified (04). No fetched page establishes a no-login, own-data, exportable tool for the 15 scenarios. This is a testable observation, not proof none exists.
4. Most primary sources (CPCB, CCTS portal, GHG Protocol, Verra) could not be read (E-028 to E-031). Consequently no emission factor, threshold, fee or regulatory rule appears anywhere in this specification, and every emissions or regulatory capability is BLOCKED until a human registers fetched sources (17).
5. The specification is browser-first and free by design: deterministic calculations run locally, export is free, nothing is stored remotely by default, AI is optional, and server features are opt-in and quota-bound (10, 12, 14).
6. Cost targets (zero backend for local calculators, below INR 0.50 per structured assessment, INR 5,000 per month) are unvalidated. Only API Gateway prices were verifiable; other AWS unit prices and the exchange rate are UNVERIFIED (14).
7. Recommended first slice: factory energy economics with an emissions shell (UNKNOWN until factors are registered). Emissions release needs OQ-1 resolved (09, tasks.md). The India research pass (18, 19) kept this recommendation: [20](20-first-feature-decision.md) proposes the energy calculator (GL-S01) as the first edge feature and the CBAM supplier pack (GL-S02) second. No demand evidence exists for either (frequency UNKNOWN), so the choice rests on technical and claim risk. Owner confirmation is OQ-10 in 16.
8. A name collision exists with SAP Green Ledger. No legal clearance was performed (16).

## F. Gap analysis (current versus target)

| Area | Current (evidence) | Target | Gap |
|---|---|---|---|
| Public product surface | Copy-only `ProductPage` (01 facts 1-4) | Working free journeys mounted via `afterHero` or bespoke page | Entire journey UI, accessible form component (01 fact 12) |
| Calculation | None | One deterministic engine, browser and test harness | Build from scratch |
| Registry | None | Governed factor, method, rule registry | No sources fetched; process and tooling needed |
| Data model | None for ledger | Shared model (10) | Design only |
| Backend | `scripts/` and `amplify/infra/` pattern; unauthenticated Lambda precedent | Optional session, quotas, evidence vault | New tables and Lambda, all approval-required |
| Rate limiting | `rate_limit.py` fails open | Atomic fail-closed quota | New library |
| Retention | TTL disabled | Application-enforced | Sweeper |
| Evidence storage | `secure/` gated, `secure/d/public/` public | Private prefix | New prefix and scan |
| Tests and CI | pytest named files; no JS runner | 14 categories plus property tests | New tests, CI additions |
| Kiro project setup | Two specs, one steering file; no AGENTS.md, hooks or `.kiroignore` (02) | Spec set, steering and hook proposals | Proposals below |
| Claims | Disclaimer exists (`publicPolicyDetails.ts:72`) | Wording matches coverage register | Gate 10 audit |

## Deliverable map A to Y

| ID | Deliverable | File |
|---|---|---|
| A | Executive audit | this file, section A |
| B | Repo evidence | [01-repo-audit.md](01-repo-audit.md); Kiro: [02-kiro-capabilities.md](02-kiro-capabilities.md) |
| C | Competitor research | [03-competitor-research.md](03-competitor-research.md); evidence [06-evidence-register.md](06-evidence-register.md) |
| D | Free-offer matrix | [04-free-offer-matrix.md](04-free-offer-matrix.md) |
| E | Customer-job catalogue (15 scenarios) | [05-customer-jobs.md](05-customer-jobs.md) |
| F | Gap analysis | this file |
| G | Adapt, ignore, externalise | [07-adapt-ignore-externalise.md](07-adapt-ignore-externalise.md); extended capability decisions in 09 |
| H | Source, factor and method registry design | [08-registry-design.md](08-registry-design.md) |
| I | Service catalogue (plus extended capabilities and sector profiles) | [09-service-catalogue.md](09-service-catalogue.md) |
| J | Requirements (EARS, NFRs) | `.kiro/specs/green-ledger/requirements.md` |
| K | Technical design | `.kiro/specs/green-ledger/design.md`, [10-data-model-api.md](10-data-model-api.md) |
| L | Data model | [10-data-model-api.md](10-data-model-api.md) section 2 |
| M | API design and error catalogue | [10-data-model-api.md](10-data-model-api.md) sections 3 and 5 |
| N | Journeys A to E | [11-journeys-calc-ai-contracts.md](11-journeys-calc-ai-contracts.md) |
| O | Calculation engine (ledger decision in 10 section 4) | [11-journeys-calc-ai-contracts.md](11-journeys-calc-ai-contracts.md) |
| P | AI tool contract | [11-journeys-calc-ai-contracts.md](11-journeys-calc-ai-contracts.md) |
| Q | Security and privacy | [12-security-privacy.md](12-security-privacy.md) |
| R | Test strategy | [13-test-strategy-fixtures.md](13-test-strategy-fixtures.md) |
| S | Fixtures (published vs SYNTHETIC) | [13-test-strategy-fixtures.md](13-test-strategy-fixtures.md) |
| T | Cost model | [14-cost-model.md](14-cost-model.md) |
| U | Risk register | [15-risk-register-gates.md](15-risk-register-gates.md) |
| V | Implementation tasks | `.kiro/specs/green-ledger/tasks.md` |
| W | Release gates 0 to 10 | [15-risk-register-gates.md](15-risk-register-gates.md) |
| X | Open questions | [16-open-questions-name-risk.md](16-open-questions-name-risk.md) |
| Y | Name and trademark risk | [16-open-questions-name-risk.md](16-open-questions-name-risk.md) |
| Addendum | Traceability matrix and coverage register | [17-traceability-coverage.md](17-traceability-coverage.md) |
| Research pass | India regulatory research; small-supplier needs; first edge feature decision | [18](18-india-regulatory-research.md), [19](19-small-supplier-needs.md), [20](20-first-feature-decision.md) |

## Steering addendum handling

Reused existing research without repeating it (traceability in 17). Free-service guarantee, browser-first execution, sector profiles, extended capability decisions, governance with historical factor use, numeric rules, proposed cost targets, coverage register and separate public-release scope are incorporated in 08, 09, 10, 11, 14, 17 and the spec files. Kiro permissions cannot be shipped through git (02), so Stage A isolation rests on instruction and on the fact that only new untracked markdown was written; `git status` evidence is below.

## Proposals only (not created)

- Steering file (for example `.kiro/steering/green-ledger-claims.md`): label rules (UNKNOWN is not zero; SYNTHETIC marking; no certification, compliance or audit-grade wording; no invented factors). Needs owner approval.
- `AGENTS.md` carrying the same rules for non-IDE surfaces (02 notes AGENTS.md support).
- Hook idea: a `PreToolUse` or file-save hook that flags public copy edits containing banned wording. Hook trigger list was not fetched (02), so details are UNVERIFIED.
- `.kiroignore` is not available on Kiro Web (02), so it is not proposed for this environment.
- A Kiro permissions rule denying writes outside the approved workspace (set in user-level files, not in the repo).

## Created files

Documents in `docs/green-ledger/stage-a/`: 00-README-stage-a.md, 01-repo-audit.md, 02-kiro-capabilities.md, 03-competitor-research.md, 04-free-offer-matrix.md (reconciled), 05-customer-jobs.md (reconciled), 06-evidence-register.md, 07-adapt-ignore-externalise.md, 08-registry-design.md, 09-service-catalogue.md, 10-data-model-api.md, 11-journeys-calc-ai-contracts.md, 12-security-privacy.md, 13-test-strategy-fixtures.md, 14-cost-model.md, 15-risk-register-gates.md, 16-open-questions-name-risk.md, 17-traceability-coverage.md.

Added 2026-11-30 (India research pass): 18-india-regulatory-research.md (BRSR, EPR, CCTS, PAT, CPCB consent, EU CBAM; evidence E-033 to E-064), 19-small-supplier-needs.md (what small suppliers are asked and hold; evidence E-065 to E-072), 20-first-feature-decision.md (comparison of CBAM supplier pack and energy calculator, decision, design and acceptance tests).

Spec files: `.kiro/specs/green-ledger/requirements.md`, `design.md`, `tasks.md`.

## UNVERIFIED items

- CPCB site fetch failed (E-028). CCTS portal fetch failed (E-029). GHG Protocol returned 403 (E-030). Verra returned 403 (E-031).
- SAP Green Ledger page returned 403; only a secondary FAQ mention was read (E-015). SAP Data Exchange not located (E-016).
- Free or trial terms for SAP "Try now", tours, trials, and Salesforce "Try for free" were not opened (E-017, E-022).
- BEE notification text, MoEFCC, SEBI, Gold Standard rules were not read (E-025 to E-027, E-032).
- AWS unit prices for standard Lambda, DynamoDB, S3, Bedrock, logs, scanning, and the INR per USD rate (14).
- Installed Kiro version is unknown; Kiro docs pages were fetched truncated (02).
- Legal position on the product name and on privacy law (16, 12).
- No tests, builds or deployments were run.

STAGE A COMPLETE — NO IMPLEMENTATION OR PRODUCTION DEPLOYMENT HAS BEEN PERFORMED.

Please confirm whether you approve beginning Stage B, and answer the blocking open questions in 16 (especially OQ-1, OQ-2 and OQ-6) so that Stage B scope can be fixed.
