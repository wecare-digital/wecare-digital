# Green Ledger design (Stage A proposal, not approved)

Detail lives in `docs/green-ledger/stage-a/` files 08 to 12. This file is the architecture summary for Kiro. It makes no live-behaviour claim: nothing is deployed.

## Decisions

1. Browser-first. One deterministic engine runs in the browser; the same code and fixtures run in a server-side test harness. The server is optional.
2. Registry bundles are static signed JSON, pinned by reports.
3. Backend deployment follows the live pattern (`scripts/` and `amplify/infra/*.json`), not Amplify Gen 2 (`amplify/backend.ts:1-8`, documentation only).
4. Double-entry journal for allocation and reconciliation only (10 section 4). Inventories and economics use activity records.
5. AI is optional, explanatory, allowlisted and budgeted.
6. First public scope is decided separately from build order (17).

## Architecture

```mermaid
flowchart LR
  U[User browser] --> P[Public page: afterHero mount, design tokens]
  P --> E[Calculation engine - pure, decimal]
  E --> R[(Pinned registry bundle JSON)]
  E --> X[Export: report, CSV, JSON record]
  X --> U
  U -. optional, explicit .-> S[Server session API]
  S --> D[(DynamoDB: session items)]
  S --> F[(Private S3 secure/green-ledger/)]
  U -. optional .-> A[AI explain endpoint]
  A --> B[Bedrock]
  A --> Q[(Atomic quota counters, fail closed)]
  S --> Q
  ADM[Registry reviewers, offline] --> PUB[Signed bundle publish] --> R
```

## Data flow: standard assessment (browser mode)

```mermaid
sequenceDiagram
  participant U as User
  participant UI as Journey UI
  participant EN as Engine
  participant RG as Bundle
  U->>UI: enter inputs
  UI->>EN: validate(inputs)
  EN-->>UI: errors or UNKNOWN markers
  UI->>EN: calculate(inputs, bundle hash)
  EN->>RG: resolve factor and method by id and version
  RG-->>EN: entry or named error
  EN-->>UI: result with sources, assumptions, missing data
  UI-->>U: report and JSON record download
```

No network call except the static bundle fetch.

## Optional server session flow

```mermaid
sequenceDiagram
  participant UI
  participant API as Public Lambda behind API Gateway
  participant Q as Quota table
  participant DB as DynamoDB
  UI->>API: POST /green-ledger/session (explicit save)
  API->>Q: atomic conditional increment
  Q-->>API: allowed or reject (fail closed)
  API->>DB: put item keyed by token hash
  API-->>UI: token (once)
```

## Components and conventions

| Component | Convention source |
|---|---|
| Public page mount | `ProductPage` `afterHero` plus `suppressProductDetails` (`ProductPage.tsx:66-68`) or a bespoke page like `nano-climate.tsx`; decision at design approval. Route already registered (`_app.tsx:406`). |
| Styling | tokens `#1a3a2a`, `#d1f470`, CSS variables in `tokens.css`; `vl-` style prefix precedent in nano-climate |
| Forms | no reusable public form exists (01 fact 12); a new accessible form component is a task |
| Toasts | `usePublicToast` |
| Backend handler | Python Lambda, Origin allowlist and `Vary: Origin` as in `vayulok-environment/handler.py` |
| Flags | `cost_flags.py` pattern, default false; new flag requires editing its fixed list |
| Logs | `privacy.py` and `masking.py` helpers |
| Rate limit | new atomic fail-closed counter; do not rely on `rate_limit.py` (fails open) |
| Storage | `secure/green-ledger/<session-hash>/`, never `secure/d/public/` |
| Retention | application sweeper (TTL disabled) |
| Tests | pytest under `tests/python/`, named in `ci.yml`; offline `scripts/check_*.mjs` style for front end |

## Schemas and API

Entities, fields, error codes and endpoint table: `docs/green-ledger/stage-a/10-data-model-api.md`. Registry fields and checks: `08-registry-design.md`. AI tools: `11-journeys-calc-ai-contracts.md`.

## Report versioning

ReportSnapshot is immutable and stores inputs hash, bundle hash, engine version, rounding rule and evidence states. A change produces a new Revision with `supersedes`. Old revisions stay readable with a banner.

## Cost controls

Atomic quotas, request-size limits, token budgets, circuit breaker, budget alarm (AWS change, approval needed). See `14-cost-model.md`; AWS unit prices other than API Gateway are UNVERIFIED.

## Failure modes

Catalogue in 10 section 5. Rule: failures never remove computed deterministic results; AI, scanner, quota, server and source failures degrade to local mode.

## Sector profiles

Configuration records (questions, processes, factor tags, rule tags, report template) in the bundle. No per-sector engine.

## Open design items

OQ-3 retention, OQ-4 browser storage, OQ-5 language and decimal library, OQ-1 factor sources. Approval of these precedes tasks T-010 onward.
