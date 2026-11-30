# 10 Data model, API design, ledger decision, error catalogue (deliverables L, M, O part)

Design only. Conventions come from [01-repo-audit.md](01-repo-audit.md): live backend is `scripts/` plus `amplify/infra/*.json` (not Amplify Gen 2, which is documentation only); DynamoDB TTL is disabled so retention is application code; evidence belongs under gated `secure/`, never `secure/d/public/`; `rate_limit.py` fails open so a second fail-closed control is needed on any public write; Origin allowlist precedent in `vayulok-environment/handler.py:146-178`.

## 1. Browser-first execution model (steering addendum section 5)

Every operation is evaluated for local execution first.

| Operation | Where | Reason |
|---|---|---|
| Input validation, unit conversion, energy economics, emission calculation, PCF sums, water and waste balances, permit comparison, allocation and balancing checks | Browser (deterministic engine compiled once, shared with server tests) | Pure functions over user data and a pinned registry bundle; zero backend cost; no confidential data leaves the device |
| Registry bundle (factors, methods, rules, sector profiles) | Static signed JSON served from the existing static path (`o/` prefix, CDN) | Public content, versioned, cacheable |
| Report generation (PDF, CSV, JSON record) | Browser | Free export without server |
| Structured record export and reimport | Browser file download and upload, JSON, includes factor and method versions and bundle hash | Privacy-preserving portability |
| Optional AI explanation | Server (Bedrock), opt-in, quota-bound | Needs a model; never required |
| Optional persistent workspace, collaboration, evidence vault, integrations | Server, authenticated | Only where persistence is the point |
| Evidence file upload for server vault | Server, authenticated, scanned | Never default |
| Official source fetch and registry publication | Admin workflow, offline | Not customer-facing |

Single engine rule: one calculation library (language choice open, OQ-5) executed in browser and in a server-side test harness with identical reference fixtures, so no divergent engines exist. A server calculation endpoint is retained only for a consistency check and for API clients, not for the standard journey.

Local-only default: no assessment data is stored remotely unless the user explicitly saves while signed in. Browser storage use (memory only vs IndexedDB) is an open privacy decision (OQ-4); the default proposed is memory plus explicit file save.

## 2. Entities (deliverable L)

Shared fields on every record: `id` (ULID), `schema_version`, `created_at`, `updated_at`, `revision`, `supersedes`.

| Entity | Purpose and key fields |
|---|---|
| Organisation, LegalEntity, Site, Facility | Hierarchy. Site has geography and sector profile id. |
| Process, Asset, Meter | Process steps, equipment with nameplate, meters with unit and calibration date. |
| Product, SKU, BOM, Material | Product structure with quantity per functional unit. |
| Supplier, SupplierRequest, SupplierResponse | Request, response, evidence state per answer, expiry date of attachments. |
| ActivityRecord | Base record. Minimum fields: `period_start`, `period_end`, `quantity`, `unit`, `measurement_method` (METERED, BILLED, ESTIMATED, DEFAULT), `factor_id`, `factor_version`, `method_id`, `method_version`, `validation_status`, `uncertainty` (object or null = not quantified), `supersedes`, `evidence_ids`, `evidence_state`. |
| EnergyRecord, FuelRecord, RefrigerantRecord, TransportRecord, WasteRecord, WaterRecord, DischargeRecord | Typed extensions of ActivityRecord. |
| EnvironmentalPermit, PermitCondition, Limit | Limit values are entered or confirmed by the user and carry the document locator; never tool-supplied. |
| Measurement | Parameter, value, unit, detection flag, lab, method. |
| CorrectiveAction | State OPEN, IN_PROGRESS, CLOSED, evidence ids. |
| Evidence | File hash, type, state SELF_REPORTED, SOURCE_ATTACHED, SYSTEM_VALIDATED, HUMAN_REVIEWED, INDEPENDENTLY_VERIFIED, reviewer, date. |
| EmissionFactor, Methodology, RegulatoryRule | Registry entries (08). |
| CarbonJournal, CarbonJournalEntry, CarbonJournalLine | Ledger (section 4). |
| AllocationRule, AllocationRun, Reconciliation | Allocation and tie-out. |
| ProductFootprint, CorporateFootprint | Result records with pinned bundle hash. |
| Target, AbatementMeasure, Scenario | Decarbonisation arithmetic. |
| RenewableInstrument, CarbonCreditRecord | Held separate from gross emissions (08 double counting). CarbonCreditRecord records only what the user holds; no issuance. |
| CarbonProject, ProjectMethodologyAssessment | Screening records. |
| DisclosureRequirement, DisclosureMetric | Mapping targets. |
| DataQualityIssue, AssuranceRecord | Findings and external assurance statements the user attaches. |
| ReportSnapshot, Revision | Immutable snapshot with bundle hash, inputs hash, engine version. |

Identity: `id` unique; natural uniqueness check on (site, meter, period, type) to detect duplicates and overlaps (error catalogue).

## 3. API design (deliverable M)

The standard journey needs none of this API (section 1). The API serves optional features and API clients. Style follows repo precedent: unauthenticated public Lambda behind API Gateway with Origin allowlist and `Vary: Origin`; JSON bodies; `POST` for commands. Prefix proposed `/green-ledger`. Exact API Gateway shape (REST vs HTTP) is UNKNOWN until infra review; cost model covers both.

Common error schema: `{ "error": { "code": "<ERROR_CODE>", "message": "<safe text>", "field": "<path|null>", "request_id": "<id>" } }`. Common headers: `Idempotency-Key` on writes. Common privacy: no PII in logs (use `privacy.py` helpers), request body never logged.

| Method path | Purpose | Guest mode | Idempotency | Validation | Rate limit | Cost | Persistence | Privacy | Tests |
|---|---|---|---|---|---|---|---|---|---|
| POST /green-ledger/session | Create opt-in server session; returns opaque 256-bit token once | Yes, only on explicit "save online" | New token each call; quota counts | none | Per-IP and global atomic counter, fail closed | One DynamoDB write | Table with application-enforced expiry | Token hash stored, not token | guest security, abuse |
| GET/PUT /green-ledger/profile | Session profile (sector, site geography) | Yes with token | PUT idempotent by revision | schema | per token | 1 read/write | session item | session-scoped | cross-guest isolation |
| POST /green-ledger/activities | Store ActivityRecords | Yes with token | Idempotency-Key | schema, unit, period, duplicate, overlap | per token | writes | session item | session-scoped | validation, unknown-value |
| POST /green-ledger/calculate | Server-side calculation (consistency check, API clients) | Yes | Pure; hash of input is the key | engine validation, registry checks | atomic quota | Lambda ms | none unless saved | no input logged | reference, version |
| POST /green-ledger/product-footprint | PCF | Yes | Pure | BOM and boundary checks | quota | Lambda | optional | as above | PCF |
| POST /green-ledger/energy/assessment | Energy economics | Yes | Pure | | quota | Lambda | optional | | reference |
| POST /green-ledger/cbam/assessment | CBAM data pack check | Yes | Pure | CN code, method version | quota | Lambda | optional | | CBAM (blocked until sources) |
| POST /green-ledger/compliance/applicability | Rule applicability from registry only | Yes | Pure | | quota | Lambda | none | | jurisdiction |
| POST /green-ledger/compliance/monitor | Permit limit check | Yes | Pure | unit compat | quota | Lambda | optional | | unit, unknown |
| POST /green-ledger/project/screen | Methodology screen | Yes | Pure | | quota | Lambda | none | | project (blocked until sources) |
| POST /green-ledger/ledger/post, /allocate, /reconcile | Journal posting, allocation, reconciliation | Authenticated or session | Idempotency-Key mandatory | balancing rules (4) | token quota | writes | durable table | scoped | ledger |
| POST /green-ledger/report | Create ReportSnapshot (server copy) | Session | Idempotency-Key | | quota | S3 put | private `secure/` prefix, gated | scoped | reproducibility |
| GET /green-ledger/report/{id} | Fetch snapshot | Token must own | read | | per token | S3 get | | no cross-access | cross-guest |
| DELETE /green-ledger/session/{id} | Delete session and children | Token must own | Idempotent | | per token | deletes | hard delete, then audit entry without content | confirm in response which classes were removed | deletion tests |
| POST /green-ledger/ai/explain | Optional AI explanation of an existing result | Yes | none | max input size, token budget | atomic quota plus circuit breaker | Bedrock tokens | none | redacted input | AI failure |

Rate-limit design: atomic conditional-increment counters in DynamoDB (conditional update, no read-then-write), fail closed (reject with RATE_LIMIT_UNAVAILABLE) for any cost-bearing or write endpoint. Pure local calculation is never rate-limited because it is local. The repo's `check_rate_limit` fails open and is not used as the only control (01-repo-audit section 2).

## 4. Ledger decision: double-entry vs alternative (deliverable O part)

Decision: use a double-entry style carbon journal for allocation and reconciliation (S15) only, with formal balancing rules. Use plain activity records and result snapshots, not a journal, for inventories, PCF and energy economics.

Reason: carbon quantities are not money. A journal gives auditable, balanced movement between accounts (source account to allocated accounts) and detects allocation errors, which is the S15 problem. For simple inventories a journal adds no check beyond the sum and complicates the browser flow.

Account classes (separate, never netted together): GROSS_EMISSIONS, REMOVALS, AVOIDED, OFFSETS_HELD, RENEWABLE_INSTRUMENTS, UNALLOCATED, ALLOCATED_<dimension>.

Formal balancing rules (each is a machine-checked invariant):

1. Every CarbonJournalEntry has at least two lines; each line has account, quantity (decimal, non-negative), unit, direction DEBIT or CREDIT, factor id and version where converted.
2. Per entry and per unit and per class, sum of DEBIT equals sum of CREDIT exactly (decimal equality at full precision). Tolerance is zero for posting; display rounding never feeds posting.
3. Lines of different classes cannot be netted in one entry (for example GROSS_EMISSIONS with OFFSETS_HELD) except by an explicit, separately reported "retirement" entry that cites a unique credit record and never reduces gross.
4. Allocation: the allocated parts must sum to the source total at full precision. Where a rule produces remainders (for example a percentage split), the remainder is posted to a named rounding line with an explicit policy and amount; the unrounded total is retained. If the parts do not reconcile, the run fails with ALLOCATION_NOT_RECONCILING and posts nothing.
5. Posted entries are immutable. Corrections are reversing entries plus a new entry referencing `supersedes`.
6. Periods: an entry belongs to exactly one period; overlap with a closed period is rejected.
7. Reconciliation compares journal totals to the activity-record totals and finance totals the user supplied; unexplained difference must be zero or stated.
8. A renewable instrument line references a unique instrument id and cannot exceed its remaining quantity.

Alternative rejected for S15: single-entry totals with a check sum. It cannot localise a mis-allocation. Alternative for simple records: kept (activity records plus validation).

## 5. Error-state catalogue

Each error returns a deterministic code. Deterministic results already computed are preserved in the response (`partial_results`), marked incomplete; failures never zero out values.

| Code | Condition | Deterministic results preserved | User message class |
|---|---|---|---|
| MISSING_FIELD | required input absent | other lines still computed; total marked incomplete | fixable |
| UNSUPPORTED_UNIT | unit not in registry | other lines | fixable |
| UNSUPPORTED_GEOGRAPHY | no rule or factor for geography | other lines | informational |
| NO_AUTHORISED_FACTOR | no ACTIVE entry for the activity | line is UNKNOWN | informational |
| FACTOR_EXPIRED | period outside validity | line is UNKNOWN | informational |
| FACTOR_LICENCE_RESTRICTED / FACTOR_LICENCE_UNKNOWN | licence blocks use | line is UNKNOWN | informational |
| APPLICABILITY_UNKNOWN | no registered rule decides | no determination | informational |
| UNSUPPORTED_JURISDICTION | | none | informational |
| METHOD_MISMATCH, GWP_MISMATCH | version or basis differs | | fixable |
| INVALID_PERIOD | end before start, future-dated beyond policy | | fixable |
| NEGATIVE_QUANTITY | negative where not allowed (credits and returns have their own typed field) | | fixable |
| DUPLICATE_RECORD | same natural key | first kept | fixable |
| OVERLAPPING_PERIOD | same meter and type | | fixable |
| ALLOCATION_NOT_RECONCILING | parts differ from total | totals retained, nothing posted | blocking |
| JOURNAL_IMBALANCE | rule 2 violated | nothing posted | blocking |
| SUPPLIER_DATA_EXPIRED | attachment past its date | answer stays SELF_REPORTED | fixable |
| EVIDENCE_MISSING | figure lacks evidence | state SELF_REPORTED | informational |
| OUTLIER_DETECTED | value outside user-visible plausibility rule (rule defined per field at Gate 4, not invented here) | kept, flagged | informational |
| AI_UNAVAILABLE, AI_TIMEOUT, AI_SCHEMA_FAIL | AI call failed | all calculations unaffected; explanation omitted | informational |
| BEDROCK_QUOTA | provider throttle | same | informational |
| GUEST_CAP_REACHED | optional server quota | local work continues | informational |
| SESSION_EXPIRED | server session expired | local data intact; re-save requires new session | fixable |
| FILE_REJECTED, SCAN_PENDING | upload policy | not used in any result until scan clean | blocking for that file |
| ENGINE_UNAVAILABLE | server engine down | local engine still works | informational |
| SOURCE_UNAVAILABLE | registry bundle fetch fails | cached pinned bundle used if present; otherwise blocked | blocking |
| REPORT_SUPERSEDED | newer revision exists | old report stays readable with banner | informational |
| RATE_LIMIT_UNAVAILABLE | counter store error (fail closed) | local work continues | informational |
