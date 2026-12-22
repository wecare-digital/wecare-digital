# Route-level compliance inventory

Scope: every public route under `src/pages` (Workspace `/ws` routes are covered by the Workspace section at the end). Status here is source-level only. Browser, device, authenticated and live checks are tracked in [../../audit/2026-12-public-page-compliance.md](../../audit/2026-12-public-page-compliance.md).

## Rules every public route follows

| Rule | Owner | How it is enforced |
| --- | --- | --- |
| Shell, skip-free landmarks, scroll padding | `PublicPageFoundation` (mounted in `_app.tsx` and `CustomerVaultChrome`) | `scripts/check_public_site_foundation.mjs` |
| Phone and coarse-pointer type roles: body 22px, form controls 18px, CTA 18px (desktop CTA 17px) | `src/styles/tokens.css` (Typography role contract) | `scripts/check_unify_hero.mjs`, `scripts/check_public_site_foundation.mjs`, `scripts/check_design_drift.py` |
| Ordinary labelled actions (button and link), 54px / 13px | `ui/Button`, `ui/ActionLink`, `data-wc-action` | `scripts/check_action_ui_contracts.cjs` |
| Disclosures | `ui/ActionDisclosure` | `scripts/check_public_components_contract.cjs` |
| Checkbox, radio, switch, consent | `ui/Checkbox`, `ui/Radio`, `ui/Switch`, `ui/ConsentField` | `scripts/check_foundation_legacy_ratchet.cjs` |
| Policy details on commerce routes | `PublicPolicyDetails` tail or embedded `PolicyDetails` | `publicPolicyDetailsForRoute` in `src/content/publicPolicyDetails.ts` |
| Customer task layout | `--public-task-measure`, `public-auth-task-container`, `public-unboxed-layout` | `scripts/check_public_experience_contract.cjs`, `scripts/verify_public_task_containers.mjs` |
| No added wording | `docs/audit/2026-12-added-wording-audit.md` | `check_action_ui_contracts.cjs`, `check_legal_acceptance_contracts.cjs` |

## Routes

| Route(s) | Policy details | Approved exceptions |
| --- | --- | --- |
| `/` | None (Home is the reference page) | Own hero and closing band; reads the shared roles |
| `/404` | None (redirect only) | Not a content page |
| `/contact` | Shared tail | Map iframe is cross-origin; Get directions is `ActionLink` |
| `/privacy`, `/terms` | Shared tail (privacy uses its own fourth label) | Legal reading layout (`LegalDocument`). The Policy details action measures 18px at 390px and 17px at 1280px, which is the CTA role (measured 2026-12 in Chromium) |
| `/shop` | Shared tail | None |
| `/shop/[slug]`, `/hilos`, `/anew`, `/expo-week` | Embedded in the product block | Product CTAs are `ActionLink`; checkout slot owned by `ProductBuyBox` |
| `/aastha/panchang`, `/aastha/samagri`, `/aastha/vidhi` | Samagri and Vidhi embedded, Panchang shared tail | None |
| `/dastavez/legal/drafting`, `/dastavez/registration`, `/dastavez/legal/case-law` | Embedded | None |
| `/hunar/kaushal`, `/hunar/prastuti` | Embedded | None |
| `/niji-setu/khata`, `/niji-setu/parichay` | Shared tail | None |
| `/udyam-bids`, `/get-kosh` | Shared tail | None |
| `/elsewhere/arogya-yatra`, `/elsewhere/visa`, `/elsewhere/trip` | Embedded | Appointment form and policy column share the 720px measure, including the parent grid; existing knowledge rail remains. Travel conversation uses the wider shared unboxed surface. Map/time widgets retain their roles |
| `/elsewhere/activities`, `/elsewhere/flight`, `/elsewhere/cruise`, `/elsewhere/rail` | Shared tail | None |
| `/atmos/mattercount` (Green Ledger tools are on-page tabs) | Shared tail | Green Ledger forms use `ActionDisclosure` for help and the shared unboxed outer surface at their existing full-content measure |
| `/atmos/nano-climate` | Shared tail | Inputs follow the form role (18px phones); data-dense measure typography is local. Approved: the first two V6 actions are icon-only Swap buttons (`data-wc-action="icon"`) that inherit the 22px body size (20px at 1280px) but render no text, so the CTA role does not apply; the first text action (Policy details) measures 18px at 390px and 17px at 1280px |
| `/blog`, `/blog/topic/[topic]`, `/post/[slug]` | Shared tail (blog policy copy) | Search field uses public search skin |
| `/orders`, `/orders/request` | `/orders` embedded once; `/orders/request` uses the checkout copy | Authenticated surface: pending authenticated review |
| `/checkout`, `/checkout/status`, `/checkout/success` | `/checkout` shared tail | Status, recovery, invoice and ordinary checkout share the unboxed task measure. Payment widget and legal gate are retained |
| `/vault` | Shared tail inside `CustomerVaultChrome` | Authenticated file view: pending authenticated review |
| `/auth` | Shared tail | Auth form sizes use `--public-mobile-form-font-size`; Amplify controls keep their own markup |

## Measuring the CTA role

The CTA role applies to actions with visible text. When measuring the first action on a route, skip `[data-wc-action="icon"]`: an icon-only action has no text, and its computed font size is inherited and has no visual effect.

## Workspace

`/ws` and `/ws/*` use `WsAuthShell` and `WsShell`; the former `/workspace` URL namespace is retired. Shared operational components under `src/panels/workspace` and `src/components/workspace` are not page routes. Each kept raw `<button>`, checkbox and toggle is recorded with its reason in [component-inventory.md](component-inventory.md).

## Container coverage

| Role | Existing consumers | Measure and skin |
| --- | --- | --- |
| Reading reference | Terms, Privacy | 720px document column; independent contents rail |
| Customer identity | Auth phone and OTP; registration, customer details, address | Phone/OTP: 400px single-field task with connected tonal label and checking glyph; profile/address review: 720px; shared decorative task perimeter, no checking-specific field perimeter |
| Vault | Owner-verified exact-file access, error/retry, download and checkout selection | 560px compact task, shared decorative task perimeter; functional payment option and silent initial ownership restoration retained |
| Checkout | Cart, pending route, recovery, status, invoice, request | 720px, unboxed measure with shared decorative perimeter |
| Requests | OrderServiceFrame, invoice chooser, Submit Request/Amendment/Pickup, Drop Docs, applications, request loading, nonpayment forms | 720px, shared perimeter; nested pending states share the outer line |
| Appointment | Planner, parent grid, policy content | 720px where available; planner perimeter only, knowledge rail stays separate |
| Legal acceptance | Existing checkout/request acceptance step | 720px available; perimeter suppressed inside a framed task |
| Specialist | Elsewhere Travel Assistant; four Green Ledger input tools | Shared perimeter; existing 940px travel and full-content tool measures; synchronous tools do not animate |
| Staff tasks | Customer editors, Vault workbench and WS Vault, inbox composer | Shared perimeter for actual task/input surfaces; preserve authorization |
| Search and read-only data | Workspace search, public results, service data states, payment framework reference, customer directory | Ordinary shared typography, rows, cards and status feedback; no animated task perimeter |
| Functional exceptions | Orders history, Vault payment options, maps, policy contents, product/result cards, native/provider controls, menus, unreviewed Workspace dashboards | Preserve approved role-specific surfaces and widths |

| Additional staff tasks and discovery | Request response and lookup forms, Drop Docs review, Subscribe settings; Blog/Shop and V14 search | Perimeter on actionable forms only; unframed discovery and record lists |

Approved spacing: 24px desktop, 16px mobile/coarse-pointer/fold, 12px below 360px, within the established maximum task measure. No duplicate nested padding or animated input outlines. The current structural source census is available through `node scripts/check_foundation_section_inventory.cjs --json`.

Current source coverage is not a substitute for a rendered consumer census. The loopback export test checks the public task surface, width, reflow and no standalone privacy text; authenticated states and device acceptance still require their own tests.

## All-project closure matrix — source inventory, not acceptance

Mapped from `docs/continuity/PRODUCT-STATUS.json` (as of 2026-12-14). The prior registry status is retained. Every row requires evidence against the exact release; this matrix is an acceptance checklist, not a claim of individual runtime review.

| ID | Project | Registry status | Remaining acceptance focus |
| --- | --- | --- | --- |
| WEC-00 | Architecture and permanent continuity | partial | Canonical architecture, revision and continuity evidence |
| WEC-01 | Home and shared public design | pending | Home roles, search rows and keyboard/reflow |
| WEC-02 | Authentication and session recovery | pending | Approved test identities, OTP/MFA and recovery |
| WEC-03 | Redirects, domains and SEO | partial | Redirect matrix, canonical links and SEO |
| WEC-04 | Workspace shell and navigation | deferred | Shell navigation, focus and responsive overlays |
| WEC-05 | Backend and API security | partial | Scoped roles, route/owner denial and signed callbacks |
| WEC-06 | Shop and catalogue | partial | Search/filter coverage, product cards and catalogue provenance |
| WEC-07 | Checkout, orders and payments | pending | Authoritative amounts, idempotency, sandbox payment and recovery |
| WEC-08 | Request and service management | pending | Request validation, state transitions and authorized record search |
| WEC-09 | Vault and Drop Docs | pending | Owner/cross-owner denial, file status and upload/download |
| WEC-10 | Aastha | partial | Shared forms, reading surfaces, locale and source coverage |
| WEC-11 | Atmos — MatterCount | pending | Tool state, scientific units, provenance and narrow/RTL |
| WEC-12 | Atmos — Nano Climate | pending | Scientific inputs, charts, data freshness and units |
| WEC-13 | Bharat Search | pending | Authorized published data, partial states, sources and export rights |
| WEC-14 | Dastavez | pending | Document forms, reference content and service recovery |
| WEC-15 | Elsewhere | pending | Travel results, real availability and request recovery |
| WEC-16 | Arogya Yatra | pending | Appointment inputs, availability and approved test booking |
| WEC-17 | Hunar | pending | Service forms, catalogue and responsive layout |
| WEC-18 | Niji Setu | pending | Identity/ledger authorization, formatting and privacy |
| WEC-19 | Anew | pending | Source and journey inventory; no certification |
| WEC-20 | Udyam Bids | pending | Authorized bid search and coverage; preserve unlaunched state |
| WEC-21 | Get Kosh | pending | Authorized records and payment/service acceptance; preserve launch state |
| WEC-22 | Relay OS (historical project) | pending | Public route retired; no current page-design target. Preserve historical evidence. |
| WEC-23 | Expo Week | pending | Content and event-data freshness/coverage |
| WEC-24 | CRM customers and commerce | deferred | Customer records, metrics, pagination and owner/role denial |
| WEC-25 | WhatsApp, RCS and communications | partial | Message states, attachments, provider callbacks and no unintended sends |
| WEC-26 | Automation and task management | deferred | Async lifecycle, duplicate protection and scheduling permissions |
| WEC-27 | Workspace access and platform | deferred | Role-based access, settings and overlay focus |
| WEC-28 | Blog and content | partial | Search, article typography and unframed content |
| WEC-29 | Public mobile app | pending | Physical iOS/Android, WebView, screen reader and offline behavior |
| WEC-30 | Internal CRM mobile app | deferred | Native staff authorization, privacy and device acceptance |
| WEC-31 | WebMCP and agent integrations | unverified | Tool permissions, data isolation, citations and cancellation |
| WEC-32 | Final QA and release verification | pending | Exact revision, build/QA match and all unresolved gate evidence |

### Exact release and individual project acceptance — 2026-12-15

Amplify build #1533 deployed revision `e2f1fc93c428ee0181975b7512225914c5c59904`. Cloud QA #45 verified that exact job and revision: 12/12 checks, 39/39 public HTTP routes, 38/38 anonymous browser routes, and 209 isolated authentication/business regression fixtures. These checks do not certify individual projects, physical devices, authorized production sessions, live provider operations, or financial recovery. See [project acceptance ledger](../../continuity/PROJECT-ACCEPTANCE-20261215.json) for required evidence by project. Individual certifications remain false until their gates have evidence. The new operation/data primitives are staged separately and require regression and live acceptance.

Latest verified common-release evidence: #1538 (`913d3d42f8ef5cd3850c2061b038f315e2f4df82`), release automation #472, Cloud QA #46 12/12, 39/39 public HTTP, 38/38 anonymous public browser, 209 isolated fixtures. The acceptance ledger records actual scoped PASS/PARTIAL gates without inferring device, authenticated or individual certification. Candidate source and subsequent production must receive separate evidence.
