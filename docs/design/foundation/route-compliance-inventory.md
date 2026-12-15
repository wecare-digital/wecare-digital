# Route-level compliance inventory

Scope: every public route under `src/pages` (Workspace `/ws` and `/workspace` routes are covered by the Workspace section at the end). Status here is source-level only. Browser, device, authenticated and live checks are tracked in [../../audit/2026-12-public-page-compliance.md](../../audit/2026-12-public-page-compliance.md).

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
| `/shop`, `/shop/page/[page]` | Shared tail | None |
| `/shop/[slug]`, `/relay-os`, `/anew`, `/expo-week` | Embedded in the product block | Product CTAs are `ActionLink`; checkout slot owned by `ProductBuyBox` |
| `/aastha/panchang`, `/aastha/samagri`, `/aastha/vidhi` | Samagri and Vidhi embedded, Panchang shared tail | None |
| `/dastavez/drafting`, `/dastavez/registration`, `/dastavez/legal-reference` | Embedded | None |
| `/hunar/kaushal`, `/hunar/prastuti` | Embedded | None |
| `/niji-setu/khata`, `/niji-setu/parichay` | Shared tail | None |
| `/udyam-bids`, `/get-kosh` | Shared tail | None |
| `/elsewhere/arogya-yatra`, `/elsewhere/visa`, `/elsewhere/trip` | Embedded | Appointment form and policy column share the 720px measure, including the parent grid; existing knowledge rail remains. Travel conversation uses the wider shared unboxed surface. Map/time widgets retain their roles |
| `/elsewhere/activities`, `/elsewhere/air`, `/elsewhere/cruise`, `/elsewhere/rail` | Shared tail | None |
| `/atmos/mattercount`, `/atmos/mattercount/*` (four Green Ledger tools) | Shared tail | Green Ledger forms use `ActionDisclosure` for help and the shared unboxed outer surface at their existing full-content measure |
| `/atmos/nano-climate` | Shared tail | Inputs follow the form role (18px phones); data-dense measure typography is local. Approved: the first two V6 actions are icon-only Swap buttons (`data-wc-action="icon"`) that inherit the 22px body size (20px at 1280px) but render no text, so the CTA role does not apply; the first text action (Policy details) measures 18px at 390px and 17px at 1280px |
| `/blog`, `/blog/page/[page]`, `/blog/topic/[topic]`, `/blog/topic/[topic]/page/[page]`, `/post/[slug]` | Shared tail (blog policy copy) | Search field uses public search skin |
| `/orders`, `/orders/request` | `/orders` embedded once; `/orders/request` uses the checkout copy | Authenticated surface: pending authenticated review |
| `/checkout`, `/checkout/status`, `/checkout/success` | `/checkout` shared tail | Status, recovery, invoice and ordinary checkout share the unboxed task measure. Payment widget and legal gate are retained |
| `/vault` | Shared tail inside `CustomerVaultChrome` | Authenticated file view: pending authenticated review |
| `/auth` | Shared tail | Auth form sizes use `--public-mobile-form-font-size`; Amplify controls keep their own markup |

## Measuring the CTA role

The CTA role applies to actions with visible text. When measuring the first action on a route, skip `[data-wc-action="icon"]`: an icon-only action has no text, and its computed font size is inherited and has no visual effect.

## Workspace

`/ws/*` and `/workspace/*` use `WorkspaceShell` and `workspace-shell.css`, which reads the same enlarged roles on phones. Each kept raw `<button>`, checkbox and toggle is recorded with its reason in [component-inventory.md](component-inventory.md).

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
