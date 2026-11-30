# Green Ledger requirements (Stage A proposal, not approved)

Status: DRAFT for owner approval. No implementation exists. Evidence base: `docs/green-ledger/stage-a/` (01 to 17). Do not implement, deploy or advertise anything here without explicit owner approval.

## Scope

A free, browser-first environmental assessment and records platform for Indian businesses under the WECARE Atmos family. Master catalogue: `docs/green-ledger/stage-a/09-service-catalogue.md`. The repository's other specs use numbered acceptance requirements; this spec uses EARS with ids so tests can reference them.

Terms: UNKNOWN means a value that is not available; it is never zero. Bundle means a signed, versioned registry snapshot of factors, methods, rules and sector profiles.

## Functional

- **REQ-F-001** When a user opens an assessment journey, the system shall run it without sign-in, email, company details, card or salesperson contact.
- **REQ-F-002** The system shall execute validation and deterministic calculation in the user's browser by default.
- **REQ-F-003** When a calculation completes, the system shall allow export of the result as a human-readable report and as a structured JSON record containing inputs, results, factor ids and versions, method ids and versions, engine version and bundle hash.
- **REQ-F-004** When a user reimports a structured record, the system shall validate its schema and bundle hash, and shall warn before using any bundle other than the pinned one.
- **REQ-F-005** The system shall offer the services in the master catalogue only after each reaches the capability state PUBLICLY AVAILABLE in the coverage register.
- **REQ-F-006** The system shall use one shared data model and one calculation engine for all sector profiles, with sector differences expressed as configuration.
- **REQ-F-007** For every journey the system shall provide structured inputs, contextual field guidance, validation, assumptions, source references, a missing-data list and practical next actions.
- **REQ-F-008** While a required input is missing, the system shall display the dependent result as UNKNOWN or incomplete and shall list what to collect.

## Free service guarantee

- **REQ-FREE-001** The system shall make every validated automated service and its essential exports available without charge.
- **REQ-FREE-002** The system shall not impose trial expiry, mandatory registration, artificial feature limits or paid-upgrade requirements on standalone automated assessments.
- **REQ-FREE-003** Where authentication is used, the system shall limit it to persistent collaboration, sensitive stored records and authorised integrations.
- **REQ-FREE-004** The system shall not route a free assessment through checkout. Optional links to human professional services shall be opt-in and separate from results.

## Scientific and regulatory integrity

- **REQ-SCI-001** When the system uses an emission factor, it shall resolve it from the registry by id and version and shall record both in the result.
- **REQ-SCI-002** If a registry entry is not ACTIVE, or its licence flags do not allow the use, or its unit, geography, GWP basis or method version is incompatible, then the system shall refuse that line with a named error and shall not fall back to another factor.
- **REQ-SCI-003** When a report covers a historical period, the system shall use the factor version whose validity window contains the period, and shall not reject it because a newer version exists.
- **REQ-SCI-004** The system shall treat UNKNOWN as distinct from zero in all inputs, sums and exports.
- **REQ-SCI-005** The system shall keep gross emissions, removals, avoided emissions, offsets and renewable instruments in separate classes and shall not net them in a gross total.
- **REQ-SCI-006** The system shall apply a renewable instrument to consumption only once, tracking remaining quantity by unique id.
- **REQ-SCI-007** The system shall use decimal arithmetic, record the rounding rule in each report, and round only at display or export.
- **REQ-SCI-008** The system shall carry uncertainty only when a source states it, and otherwise shall state "uncertainty not quantified".
- **REQ-SCI-009** Every material calculated result shall identify its source and method; the system shall reject a result record that lacks them.
- **REQ-SCI-010** The system shall not display any factor, threshold, limit, fee or rule that is not backed by a registry or regulatory-rule record with a fetched source.
- **REQ-SCI-011** If no registered rule decides applicability, then the system shall return APPLICABILITY_UNKNOWN.
- **REQ-SCI-012** The system shall maintain a change workflow for factors, methods and rules with independent review, effective dates, supersession, version pinning and rollback.
- **REQ-SCI-013** The system shall not describe any output as audit-grade, certified, verified, filed, compliant or approved unless the corresponding evidence state is INDEPENDENTLY_VERIFIED or HUMAN_REVIEWED with a named reviewer, and even then shall not claim legal compliance.

## Provenance and evidence

- **REQ-PROV-001** The system shall record an evidence state for each figure from SELF_REPORTED, SOURCE_ATTACHED, SYSTEM_VALIDATED, HUMAN_REVIEWED, INDEPENDENTLY_VERIFIED.
- **REQ-PROV-002** Reports shall pin inputs hash, bundle hash and engine version so that a report can be reproduced.
- **REQ-PROV-003** When a newer bundle exists, the system shall show a banner on an older report and shall not alter it.
- **REQ-PROV-004** Test and demonstration data shall carry a SYNTHETIC flag, shall be watermarked, and shall never be present in a production bundle.

## Ledger

- **REQ-LED-001** The system shall post journal entries only if per entry, unit and class the sum of debits equals the sum of credits at full precision.
- **REQ-LED-002** If an allocation's parts do not sum to the source total, then the system shall post nothing and return ALLOCATION_NOT_RECONCILING.
- **REQ-LED-003** The system shall treat posted entries as immutable and correct them only by reversing entries.

## Guest mode and security

- **REQ-SEC-001** The system shall not store confidential customer data remotely unless the user explicitly saves it.
- **REQ-SEC-002** Where server sessions exist, the system shall issue an opaque token of at least 256 bits of entropy and shall store only its hash.
- **REQ-SEC-003** The system shall deny any access to records not owned by the presenting token, indistinguishably from not found.
- **REQ-SEC-004** The system shall store evidence only in gated private storage, never in a public prefix.
- **REQ-SEC-005** The system shall enforce retention in application code and shall document its rationale; it shall not assume a fixed period without approval.
- **REQ-SEC-006** The system shall not parse or serve an uploaded file before it passes the selected scan and type checks; until a scanner is selected, uploads shall be disabled.
- **REQ-SEC-007** Cost-bearing and write endpoints shall use atomic quotas that fail closed.
- **REQ-SEC-008** The system shall not write request bodies, personal data or field values to logs.
- **REQ-SEC-009** The system shall delete a session and its data on user request and report which data classes were removed.

## AI

- **REQ-AI-001** The system shall not require an AI call for any deterministic calculation or export.
- **REQ-AI-002** The system shall expose to the model only allowlisted tools with typed arguments, and shall display numeric results only from tool outputs.
- **REQ-AI-003** If the AI service is unavailable, times out, returns invalid structure or exhausts quota, then the system shall keep all deterministic results and exports unchanged.
- **REQ-AI-004** The system shall bound AI input size, output tokens, tool calls and daily usage, and shall open a circuit breaker on repeated failure or cost threshold.
- **REQ-AI-005** The system shall treat uploaded and fetched text as data and shall not follow instructions inside it.

## Failure behaviour

- **REQ-ERR-001** On each failure in the error catalogue (`docs/green-ledger/stage-a/10-data-model-api.md` section 5), the system shall return the named code and shall preserve already computed deterministic results marked incomplete.
- **REQ-ERR-002** If the registry bundle cannot be fetched, then the system shall use a cached pinned bundle if present, otherwise it shall block with SOURCE_UNAVAILABLE.

## Non-functional

- **REQ-NFR-001 Accessibility.** Journeys shall be completable by keyboard alone, with labelled fields, an error summary that receives focus, non-colour-only status and respect for reduced motion.
- **REQ-NFR-002 Design.** Public pages shall use the existing WECARE design tokens, language infrastructure and toast provider, and shall register any new public route in all lists identified in the repo audit.
- **REQ-NFR-003 Cost.** The system shall not add always-on or fixed-cost infrastructure without owner approval.
- **REQ-NFR-004 Cost targets (proposed, unvalidated).** Local calculators shall incur zero backend processing cost; a standard structured server assessment shall target marginal cloud cost below INR 0.50; incremental infrastructure shall target INR 5,000 per month; each shall be validated by a cost test before Gate 7.
- **REQ-NFR-005 Performance.** Numeric budgets for load time and calculation time are NOT ESTABLISHED and shall be set before design approval.
- **REQ-NFR-006 Reproducibility.** Running the same inputs, bundle and engine version shall yield an identical result.
- **REQ-NFR-007 Honest wording.** Public copy shall describe only capabilities in state PUBLICLY AVAILABLE and shall keep the existing disclaimer that environmental records alone do not establish regulatory compliance or independent certification.
- **REQ-NFR-008 Testing.** The system shall include unit, reference, version, jurisdiction, unknown-value, ledger, PCF, CBAM, guest security, abuse, AI failure, accessibility, regression and cost tests, and property-based tests where appropriate; new test files shall be added to the CI workflow.

## Process

- **REQ-PROC-001** No implementation shall start before the owner approves requirements and design.
- **REQ-PROC-002** Every task that changes AWS shall be marked approval-required, shall state a rollback, and shall stop before deployment.
- **REQ-PROC-003** The capability coverage register shall be kept current with states RESEARCHED, SPECIFIED, IMPLEMENTED, TESTED, APPROVED, PUBLICLY AVAILABLE, BLOCKED.
