# Green Ledger tasks (Stage A proposal, not approved)

Nothing below has been started. Order is engineering order only, not commercial tiers (all validated services stay free). Marks: [APPROVAL] needs explicit owner approval before it starts; [AWS] changes AWS and is also approval-required; rollback is stated per task. Stop before any deployment and request separate approval.

## Domain specs and dependencies

Proposed split into bounded specs under `.kiro/specs/`, each requirements-first: `green-ledger-core` (engine, units, registry, UNKNOWN, export), `green-ledger-energy` (S1, S11, X02, X03, X08, X09), `green-ledger-compliance-records` (S3, S4, S9, S10, S13), `green-ledger-ledger` (S15), `green-ledger-footprint` (S6, S7, X01; blocked on OQ-1), `green-ledger-regulatory` (S2, S8, S14, X05; blocked on sources), `green-ledger-ai`, `green-ledger-server` (session, evidence vault). Dependency: core, then others; server and AI depend on core only and ship last. This single spec holds the shared architecture and master catalogue until approved.

## First slice evaluation

Recommended: factory energy plus emissions. Evaluation result: split into a safe part and a blocked part. Energy economics (T-020 to T-024) has no source dependency and can ship first. Emissions (T-030 and later) depends on OQ-1 (no factor source fetched; GHG Protocol, CPCB, CCTS fetches failed). So the first slice is "factory energy economics plus an inventory shell where emissions show UNKNOWN until a registered factor exists". If the owner prefers an emissions release, OQ-1 must be resolved first.

## Tasks

- [ ] **T-001 Approve requirements and open questions** [APPROVAL]. Owner answers OQ-1 to OQ-9. Test: approval recorded. Rollback: n/a.
- [ ] **T-002 Approve design and decide engine language and decimal library** [APPROVAL], depends T-001. Test: design review notes. Rollback: n/a.
- [ ] **T-003 Create approved isolated workspace for specs (OQ-6)**, depends T-001. Test: repo status shows only intended files. Rollback: delete the new directory.
- [ ] **T-004 Propose steering and hook files** (proposal text only, in docs): claim-labelling rule, wording check hook idea. Needs approval to create. Test: none. Rollback: n/a.
- [ ] **T-010 Decimal and UNKNOWN core types**, depends T-002. Tests: property tests for decimal ops, UNKNOWN propagation (requirements REQ-SCI-004, 007). Rollback: revert commit.
- [ ] **T-011 Unit registry and conversion**, depends T-010. Tests: round trip properties, unsupported unit error. Rollback: revert.
- [ ] **T-012 Registry schema, validator and use-time checks**, depends T-010. Tests: version, jurisdiction, licence, expiry, historical use (REQ-SCI-001 to 003). Rollback: revert.
- [ ] **T-013 Bundle builder, hash and SYN- guard**, depends T-012. Tests: build fails if SYN- in production bundle. Rollback: revert.
- [ ] **T-014 Result record schema (source and method mandatory)**, depends T-010. Tests: reject without source (REQ-SCI-009). Rollback: revert.
- [ ] **T-015 Export and reimport (JSON, CSV) with bundle hash check**, depends T-013, T-014. Tests: round trip, tamper warning (REQ-F-003, 004). Rollback: revert.
- [ ] **T-016 Accessible form primitive and error summary**, depends T-002. Tests: keyboard, labels, focus (REQ-NFR-001). Rollback: revert.
- [ ] **T-020 Energy economics engine (baseline, saving, payback, NPV)**, depends T-010, T-011. Tests: SYNTHETIC hand-calculated reference; missing tariff gives UNKNOWN. Rollback: revert.
- [ ] **T-021 Equipment and sector profile configuration (manufacturing, textiles, cold storage first)**, depends T-012. Tests: profile schema; no per-sector code path. Rollback: revert.
- [ ] **T-022 Energy journey UI (journey A)**, depends T-016, T-020, T-021. Tests: accessibility, regression, zero backend calls. Rollback: feature stays unlinked; revert.
- [ ] **T-023 Cost test for local mode**, depends T-022. Test: network log shows only static bundle fetch. Rollback: n/a.
- [ ] **T-024 Copy and register update (only after gates)** [APPROVAL]. Test: wording audit (Gate 10). Rollback: restore previous copy.
- [ ] **T-030 Source intake for factors** [APPROVAL], depends OQ-1: human fetches and licence-reviews first factor sets. Test: review log. Rollback: unpublish bundle.
- [ ] **T-031 Emissions engine (Scope 1 and 2)**, depends T-012, T-030. Tests: reference, unknown-value, GWP mismatch, double counting. Rollback: revert.
- [ ] **T-032 Inventory journey (corporate GHG, S6)**, depends T-031, T-016. Rollback: unlink.
- [ ] **T-040 Permit monitor and corrective action (S4)**, depends T-011, T-016. Tests: unit mismatch UNKNOWN, exceedance opens action. Rollback: revert.
- [ ] **T-041 Water balance and waste inventory (S9, S10)**, depends T-011. Tests: gap reported; missing excluded and counted. Rollback: revert.
- [ ] **T-042 Evidence manifest (S13)**, depends T-014. Tests: hash changes with file. Rollback: revert.
- [ ] **T-050 Journal engine and balancing rules (S15)**, depends T-010. Tests: ledger invariants as properties. Rollback: revert.
- [ ] **T-051 Allocation and reconciliation**, depends T-050. Tests: parts sum, no post on mismatch. Rollback: revert.
- [ ] **T-060 Renewable economics (S11), abatement and targets (X09)**, depends T-020. Rollback: revert.
- [ ] **T-070 Regulatory register (X05) and change log**, depends T-012, T-030. Rollback: unpublish.
- [ ] **T-071 CBAM method module (S2)**, depends official sources fetched [APPROVAL]. Tests: version revision. Rollback: unpublish module.
- [ ] **T-072 BRSR, EPR, project screening modules**, depends sources fetched [APPROVAL]. Rollback: unpublish.
- [ ] **T-080 Quota library (atomic, fail closed)**, depends T-002. Tests: concurrency, store error rejects. Rollback: revert.
- [ ] **T-081 Server session API and table** [AWS][APPROVAL], depends T-080, OQ-3. Tests: isolation, expiry, deletion, log redaction. Rollback: disable flag, delete new table only after owner confirmation of export, remove Lambda and route.
- [ ] **T-082 Retention sweeper** [AWS][APPROVAL], depends T-081. Tests: expiry and deletion. Rollback: disable schedule.
- [ ] **T-083 Evidence upload and scanning** [AWS][APPROVAL], depends scanner selection. Tests: quarantine, malware sample (EICAR-style harmless test file), type allowlist. Rollback: disable upload flag.
- [ ] **T-090 AI explain endpoint and tool boundary** [AWS][APPROVAL], depends T-080, T-014. Tests: AI failure set, injection, budgets, circuit breaker, deterministic results unchanged. Rollback: disable flag.
- [ ] **T-091 Budget alarm** [AWS][APPROVAL]. Rollback: delete alarm.
- [ ] **T-100 Gate 3 to 10 evidence compilation** depends on all shipped capabilities. Output: coverage register update and approval request. Deployment is a separate approval.
- [ ] **T-101 CI additions**: add every new pytest file and check script to `.github/workflows/ci.yml`. Rollback: revert.
- [ ] **T-102 Route and list registration** only for any new public sub-route (`_app.tsx`, `config/public-pages.json`, `generate-public-pages.js`, `generate-sitemap.js`, `Header.tsx`, `breadcrumbTrails.ts`). Rollback: revert.
