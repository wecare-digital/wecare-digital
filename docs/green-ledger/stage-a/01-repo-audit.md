# Green Ledger Stage A: repository audit

Scope: read-only audit of `wecare-digital` on branch `wecare.digital` at commit `245767e10`. No AWS access, no application edits. All citations are `path:line` against that commit. Labels: VERIFIED (read in code), CHANGED (differs from the brief), NOT FOUND, UNKNOWN (not determinable from the repository).

## 1. Repo facts

| # | Fact | Result | Evidence | Implication |
|---|---|---|---|---|
| 1 | Green Ledger page exists | VERIFIED | `src/pages/atmos/green-ledger.tsx:6-15` renders `ProductPage` from `productChildByPath('/atmos/green-ledger/')` | The route is a thin wrapper. A real product needs a new page body or `afterHero`, not a change to this wrapper's contract. |
| 2 | Green Ledger is PROPOSED copy only | VERIFIED | `src/content/productChildren.ts:29` ("A proposed space..."), `:31` ("detailed scope and availability are being defined"), `:46` (no carbon accounting, credits, certification or regulated reporting offered) | Any live claim on this page contradicts current copy and the disclaimer in fact 9. Copy and note must change together with any capability. |
| 3 | Child definition | VERIFIED | `src/content/productChildren.ts:18-51`; words `records, resources, impact, progress` at `:47`; CTA `/contact/` at `:48-49` | Hero words come from the `cycle()` helper (`src/content/products.ts:54`), which takes exactly four words. |
| 4 | `ProductPage` shell | VERIFIED | Props at `src/components/ProductPage.tsx:33-74`: `afterHero` (`:66`), `suppressProductDetails` (`:68`), `belowCta`, `mobileFoundation` (`:73`) | `afterHero` plus `suppressProductDetails` is the existing hook for a bespoke product surface. The nano-climate page does not use it (see fact 6), so there is no in-repo example of that pairing for this shell. |
| 5 | `RotatingHero` | VERIFIED | `CycleWord` `{word,tint,dot}` at `src/components/RotatingHero.tsx:52-58`; props `:60`; 2400 ms interval and easing documented at `:34` | Hero colours come from tint/dot pairs. New hues are not needed. |
| 6 | `nano-climate.tsx` is the precedent | VERIFIED | Own page (not `ProductPage`): `src/pages/atmos/nano-climate.tsx:133-134` mounts `<main className="vl-page">` then `RotatingHero`; word pairs at `:94-99`; `vl-` class prefix rule at `:33-35` | CHANGED vs an assumption that Nano Climate reuses `ProductPage`. It does not. Green Ledger can either keep `ProductPage` (current) or follow the bespoke pattern. Both exist. |
| 7 | Public route allowlist | VERIFIED | `src/pages/_app.tsx:572-575` (exact-match list), `:610-614` (allowlist derived from `PUBLIC_PAGE_META`); Green Ledger entry at `:406` | Already registered. No new route is needed for the existing path. Any new public sub-route must be added or it renders an empty body with HTTP 200. |
| 8 | Registration in other lists | VERIFIED | `config/public-pages.json:112-117`, `scripts/generate-public-pages.js:131`, `scripts/generate-sitemap.js:47`, `src/components/Header.tsx:98`, `src/content/breadcrumbTrails.ts:14` | Five more places list the path. A rename or sub-route touches all of them. |
| 9 | Policy copy | VERIFIED | `src/content/publicPolicyDetails.ts:68-73`; disclaimer at `:72`: "Environmental records alone do not establish regulatory compliance or independent certification." | Existing legal disclaimer already constrains claims. Stage B copy must stay consistent with it. |
| 10 | Design tokens | VERIFIED | `src/lib/design-tokens.ts:15-17` (`primary #1a3a2a`, `lime #d1f470`); `src/styles/tokens.css:101-105` (`--public-brand-green`, `--public-brand-lime`, `--public-lime-tint`), `:195` (`--public-cta-radius: 50px`) | Brand is already green and lime. No new palette. Prefer CSS variables on public pages. |
| 11 | Toast component | VERIFIED | `src/components/public/PublicToastProvider.tsx:1-38` (`usePublicToast`, typed kinds, raw provider text blocked) | Public forms should surface status through this, not custom toasts. |
| 12 | Public form component | NOT FOUND | `src/pages/contact.tsx` has no `<form>`, `fetch` or API call (grep returned nothing). A `<form>` appears in `src/components/public/AppointmentPlanner.tsx` and `src/components/BlogSearch.tsx` only | There is no generic public form primitive to reuse for a Green Ledger intake. The closest precedent is `AppointmentPlanner.tsx`. Not read in depth. UNKNOWN whether it is reusable. |
| 13 | AGENTS.md | NOT FOUND | `ls AGENTS.md CLAUDE.md .kiroignore` all return "No such file" | No repo-level agent instructions. Conventions live in code comments and `.kiro/`. |

## 2. Backend and infrastructure

| Item | Result | Evidence | Implication |
|---|---|---|---|
| Amplify Gen 2 is documentation only | VERIFIED (CHANGED vs brief: "Amplify Gen2") | `amplify/backend.ts:1-8` says it was never deployed, install root removed 2026-11-28; live tables, queues and Lambdas are managed by `scripts/` and `amplify/infra/` | Do not plan Green Ledger on `defineData`/`defineBackend`. The deployable path is `scripts/` plus `amplify/infra/*.json`. |
| Data model file | VERIFIED | `amplify/data/resource.ts:14` ("DynamoDB tables live 77"), `:25` (would not adopt live tables), `:52-53` TTL notes | The model file describes tables but is not the source of truth. Treat as reference. |
| DynamoDB TTL disabled | VERIFIED | `amplify/backend.ts:44-48` (disabled 2026-11-20 on physical tables) | Any retention or expiry for ledger data must be enforced in application code. Matters for erasure and retention design. |
| S3 layout | VERIFIED | `amplify/storage/resource.ts:6-30`: single bucket `wecare-digital-get`; `secure/` edge-gated except `secure/d/public/`; `o/` static; key constants in `lambda_utils/media_paths.py` | Evidence files for a ledger must go under gated `secure/`, never `secure/d/public/` (public, no auth). |
| Durable-state precedent | VERIFIED | `amplify/seo-resources.ts:14` (`RemovalPolicy.RETAIN`), `amplify/backend.ts:62-72` | Retained table plus Lambda is an existing CDK pattern, but see Amplify status above. |
| Rate limiting | VERIFIED | `amplify/functions/shared/lambda_utils/rate_limit.py:54-66`: `check_rate_limit(channel, resource_id, max_per_second)`, table keyed by `id` only (`:12`), **fails open** on error (`:64-65`) | Usable for per-second throttles. Fail-open is unsuitable as the only abuse control on an unauthenticated write endpoint. |
| Other throttles | VERIFIED | `lambda_utils/otp_throttle.py`, `ecommerce/website_drop_docs_api.py:52` (`UPLOAD_RATE_LIMIT`) | Upload-rate precedent exists. |
| Privacy helpers | VERIFIED | `lambda_utils/privacy.py:1-24` (`mask_phone`, `mask_email`, `redact_pii`); `lambda_utils/masking.py:1-9` (`mask_secrets`) | Reuse for logs. Neither is a consent store. |
| Erasure | VERIFIED (existence only) | `lambda_utils/erasure/inbox_delete.py`, `lambda_utils/fresh_start.py` listed | Not read. UNKNOWN whether they cover a new table. |
| Cost flags | VERIFIED | `lambda_utils/cost_flags.py:2,19-23,52-58`: all default FALSE; env first, then SystemConfig table | A new flag pattern fits, but `FLAGS` is a fixed list (`:19`), so a new flag means editing this file. |
| Origin check on public Lambda | VERIFIED | `amplify/functions/core/vayulok-environment/handler.py:146-178` (Origin allowlist, `Vary: Origin`) | Precedent for an unauthenticated public API. API Gateway limit 2 rps burst 4 per `docs/nano-climate-free-backend.md:11`. |
| Free-tier cost discipline | VERIFIED | `docs/nano-climate-free-backend.md:1-46`, `scripts/aws_cost_model.py:2` | The project treats cost as a release gate (commit `245767e10`). A Green Ledger plan must state cost per feature. |
| AWS account facts | UNKNOWN beyond comments | `amplify/backend.ts:21-22` names account and region in a comment only | No credentials. Live state is not checked. |

## 3. Tests and CI

| Item | Result | Evidence |
|---|---|---|
| Python tests | VERIFIED | `pytest.ini` (`testpaths = tests/python`); files under `tests/python/{ecommerce,notifications}` and `tests/python/test_core_short_links_cors.py` |
| JS/TS tests | NOT FOUND as a runner | `package.json` scripts block (`grep -n "\"test" package.json` returns nothing) has no `test` script. Offline checks are scripts, e.g. `scripts/check_nano_climate_refinement.mjs` |
| CI | VERIFIED | `.github/workflows/ci.yml`: typecheck, lint ratchet, Nano Climate regression, `check_release_contracts.py`, pytest subsets, staging of artifacts offline |
| Public acceptance | VERIFIED | `.github/workflows/public-acceptance.yml:1-6` evidence job for customer-facing changes |
| Test caveat | VERIFIED | `rate_limit.py:28-30`: mocked DynamoDB hid a wrong key shape | Ledger tests must pin real key schemas, not mock wholesale. |
| Tests run in this audit | None run | Stage A is read-only and no dependencies were installed. |

CI runs only named pytest files (`ci.yml`, "Customer alert regression tests" and "Customer dues ownership" steps), so a new test file must be added to the workflow to run in CI.

## 4. Docs, specs, steering

| Item | Result | Evidence |
|---|---|---|
| `.kiro/steering` | VERIFIED: one file | `.kiro/steering/aws-agent-toolkit.md:1-57` (AWS guidance, secret safety: do not call `get-secret-value`, `:51-56`; "labels unverified" rule `:26-28`) |
| `.kiro/specs` | VERIFIED at the time of the audit: two specs (`sinch-service-alerts` has since been removed as a superseded stub), each `requirements.md`, `design.md`, `tasks.md` | `.kiro/specs/customer-alerts-sinch/`; style example `customer-alerts-sinch/requirements.md` (numbered acceptance requirements, "Do not deploy without explicit owner approval") |
| `.kiro/hooks`, `.kiroignore` | NOT FOUND | `ls .kiro` shows `specs`, `steering` only |
| Nano Climate docs | VERIFIED | `docs/nano-climate-{atlas,diagnosis,environment-data,free-backend}.md` (22, 32, 147, 46 lines) |
| Execution docs | VERIFIED | `docs/execution/*.md` (23 files), including `public-page-compatibility-standard.md` |
| Green Ledger specific docs | NOT FOUND | `grep -ril "green ledger"` finds only registration files, copy files, `src/components/workspace/seo/Tools.tsx` and `tools/audit/htmlcheck.js`, plus this task's files |

## 5. Constraints that shape Stage B

1. No generic public form exists (fact 12). Intake needs a new component or a reuse decision.
2. Amplify Gen 2 is not deployed (section 2). Backend work follows `scripts/` and `amplify/infra/`.
3. DynamoDB TTL is off. Retention must be coded.
4. `rate_limit.py` fails open. Add a second control on any public write.
5. Existing disclaimer (`publicPolicyDetails.ts:72`) and note (`productChildren.ts:46`) forbid claiming certification or regulated reporting.
6. New public routes need registration in the six places listed in facts 7 and 8.

## 6. Not done

No tests, build or typecheck were run. Files read only in part: `src/pages/_app.tsx`, `amplify/data/resource.ts`, `ci.yml` (first 120 lines). Live AWS state: UNKNOWN.
