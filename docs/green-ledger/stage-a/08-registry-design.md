# 08 Source, factor and method registry design (deliverable H)

Design only. No factor, GWP value, threshold or limit is listed here. The registry starts empty. Every entry must be fetched from a publisher and reviewed before status ACTIVE. Evidence base: E-023 to E-032 show that most official sources were not readable in Stage A (CPCB E-028, CCTS E-029, GHG Protocol E-030, Verra E-031 failed), so the registry cannot be pre-populated from this work.

## Entry fields

| Field | Type | Notes |
|---|---|---|
| id | string | Stable, never reused. |
| name | string | |
| publisher | string | |
| jurisdiction | string | ISO country plus subdivision where relevant. |
| sector | string | |
| activity_type | string | |
| gas | enum | CO2, CH4, N2O, HFC etc., or CO2e aggregate; one entry per gas unless publisher gives CO2e only. |
| scope | enum | 1, 2, 3 or NA. |
| scope3_category | int 1-15 or null | |
| unit_in | string | Unit of activity data. |
| unit_out | string | Unit of the result. |
| factor_value | decimal string | Stored as decimal string, never binary float. |
| factor_unit | string | Compound unit, e.g. out per in. |
| gwp_basis | string | Assessment report and horizon named by publisher. |
| calculation_method | string | Method id and version. |
| boundary | string | |
| geography | string | |
| valid_from, valid_to | date | valid_to may be null only if publisher states open-ended. |
| publication_date | date | |
| version | string | |
| source_url | url | |
| source_document | string | |
| source_locator | string | Page, table, row. |
| licence | string | |
| redistribution_allowed | enum yes/no/unknown | |
| commercial_use_allowed | enum yes/no/unknown | |
| derivative_use_allowed | enum yes/no/unknown | |
| retrieval_date | date | |
| last_reviewed_at | date | |
| review_owner | string | |
| superseded_by | id or null | |
| uncertainty | object or null | Only as stated by publisher. Null means UNKNOWN. |
| data_quality | string | |
| notes | string | |
| status | enum | See below. |

## Status

| Status | Meaning | Usable in calculation |
|---|---|---|
| ACTIVE | Fetched, licence reviewed, within validity, reviewed by owner | Yes, when all use-time checks pass |
| DEPRECATED | Still valid, replacement exists | Yes with warning, only for the period it covers |
| SUPERSEDED | Replaced by `superseded_by` | Only for re-running a historical report pinned to it |
| RESTRICTED | Use limited by licence (for example no commercial use) | No unless the use matches the licence fields |
| UNVERIFIED | Entered but not confirmed against the publisher | No |
| BLOCKED_LICENSE | Licence forbids or is unknown for our use | No |

## Use-time check (no silent fallback)

A calculation call resolves each activity to a registry entry and refuses with a named error if any check fails. There is no fallback to a "nearest" factor.

1. Status is ACTIVE or an allowed DEPRECATED case.
2. Activity period lies inside valid_from to valid_to. Expired or not-yet-valid entry returns FACTOR_EXPIRED.
3. licence flags allow this use (commercial, derivative, redistribution of the output). unknown returns FACTOR_LICENCE_UNKNOWN. no returns FACTOR_LICENCE_RESTRICTED.
4. unit_in equals the activity unit after an explicit registered conversion. Otherwise UNIT_INCOMPATIBLE. No implicit conversion.
5. geography matches the site geography exactly or the entry declares a containing geography. Otherwise GEOGRAPHY_MISMATCH.
6. calculation_method id and version match the requested method version. Otherwise METHOD_MISMATCH.
7. gwp_basis equals the report's chosen basis. Otherwise GWP_MISMATCH.

Each result stores factor id, version and method id and version, so a report can be reproduced.

## Historical use (steering addendum section 6)

A valid historical factor is never rejected because a newer version exists. Check 2 tests the activity period against the entry's own validity window, not against today's date. A report pins (factor id, version, registry bundle hash) at creation. SUPERSEDED entries stay usable for activity periods inside their own validity window and for re-running pinned reports. Only the default for new calculations selects the entry whose window contains the period and whose status is ACTIVE. Rollback means re-pointing the "current bundle" to an earlier signed bundle. Published bundles are immutable.

## Governance and publication workflow

1. Proposal: fetched source, locator, licence check, submitted as a reviewable change.
2. Independent review by a second person, not the proposer. Reviewer records: value matches source, unit, geography, GWP basis, validity dates, licence flags.
3. Publication creates a new signed bundle with release notes and effective dates.
4. Regulatory-rule changes follow the same path and add a change-impact list of affected report types.
5. Rollback re-points the current bundle. Reports pinned to a withdrawn bundle are flagged, never silently changed.
6. Review cadence (interval NOT ESTABLISHED, owner decides) and a publisher watch list. Automated watching is a proposal needing approval.

## Numerical rules (steering addendum section 6)

| Topic | Rule |
|---|---|
| Representation | Decimal arithmetic (decimal strings, no binary floats) in engine and browser. Library choice is an open design decision (OQ-5). |
| Precision | Full precision internally. Round only for display and stated export columns. |
| Rounding | Proposed default round half to even for display; rule recorded in each report. Needs expert review (Gate 9). |
| Tolerance | Each reference test fixes its tolerance before the test is written. No global tolerance asserted. |
| Uncertainty | Only publisher-stated uncertainty is carried. Propagation method (analytic for sums and products; Monte Carlo only on request) is a Gate 9 decision. Without stated uncertainty the result says "uncertainty not quantified", never zero. |
| Unknown | UNKNOWN is a distinct value. A sum containing UNKNOWN is reported as "at least X, incomplete", never as total X. |
| Double counting | Gross emissions, removals, avoided emissions, offsets and renewable instruments are separate classes. Gross totals never net removals, offsets or avoided emissions. A renewable instrument applies to consumption only once (unique instrument id with quantity-used tracking). Market-based vs location-based rules come from a registered method and are NOT ESTABLISHED until fetched. |

## Lifecycle

1. Intake: a human adds an entry from a fetched publisher document with source_locator.
2. Licence review by the review_owner. Unknown flags stay unknown.
3. A second reviewer approves ACTIVE. Entries are append-only. Corrections create a new version and set superseded_by.
4. Scheduled review: entries past valid_to flip to expired in checks automatically. last_reviewed_at older than a policy interval (value to be set by the owner, NOT ESTABLISHED) raises a review task.

## Storage

Separate DynamoDB table `green-ledger-registry` (proposed), partition key `entry_id`, sort key `version`, GSI on (activity_type, geography, valid_from). Source documents stored in the gated `secure/` prefix, never in `secure/d/public/` (fact from 01-repo-audit section 2). Registry contents are versioned as a signed bundle (hash) pinned by each report.

## Methodology and regulatory-rule records

Same pattern with separate record types: Methodology (id, publisher, version, applicability text, source locator, licence) and RegulatoryRule (id, jurisdiction, instrument, effective dates, text locator, source, status). A rule is usable only with a fetched source and a reviewer. Rules from unreadable sources (CPCB, CCTS) remain UNVERIFIED and produce APPLICABILITY_UNKNOWN.

## Seeding policy

Stage B may seed the registry only with entries a human fetched and licence-checked. SYNTHETIC test entries carry id prefix `SYN-` and status UNVERIFIED so they can never satisfy a use-time check in production (see 13-test-strategy-fixtures.md).

## Grid factor note (2026-11-30)

For Indian grid electricity, the grid weighted average figure is the one for Scope 2 location-based and for corporate or product footprints. Operating, build and combined margin figures (OM, BM, CM) are project baseline figures. They may be used only for avoided-emission or project screening, are reported separately, and are never netted against Scope 2. No CEA entry is ACTIVE: licence terms are unverified, so the production bundle stays empty. See `docs/green-ledger/stage-b/06-factor-source.md`.
