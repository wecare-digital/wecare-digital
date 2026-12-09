# Route-level compliance inventory

Scope: every public route under `src/pages` (Workspace `/ws` and `/workspace` routes are covered by the Workspace section at the end). Status here is source-level only. Browser, device, authenticated and live checks are tracked in [../../audit/2026-12-public-page-compliance.md](../../audit/2026-12-public-page-compliance.md).

## Rules every public route follows

| Rule | Owner | How it is enforced |
| --- | --- | --- |
| Shell, skip-free landmarks, scroll padding | `PublicPageFoundation` (mounted in `_app.tsx` and `CustomerVaultChrome`) | `scripts/check_public_site_foundation.mjs` |
| Phone and coarse-pointer type roles: body 22px, form controls 18px, CTA 18px (desktop CTA 17px) | `src/styles/tokens.css` (Typography role contract) | `scripts/check_unify_hero.mjs`, `scripts/check_public_site_foundation.mjs`, `scripts/check_design_drift.py` |
| Actions (button and link), 54px / 13px | `ui/Button`, `ui/ActionLink`, `data-wc-action` | `scripts/check_action_ui_contracts.cjs` |
| Disclosures | `ui/ActionDisclosure` | `scripts/check_public_components_contract.cjs` |
| Checkbox, radio, switch, consent | `ui/Checkbox`, `ui/Radio`, `ui/Switch`, `ui/ConsentField` | `scripts/check_foundation_legacy_ratchet.cjs` |
| Policy details on commerce routes | `PublicPolicyDetails` tail or embedded `PolicyDetails` | `publicPolicyDetailsForRoute` in `src/content/publicPolicyDetails.ts` |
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
| `/elsewhere/arogya-yatra`, `/elsewhere/visa`, `/elsewhere/trip` | Embedded | Appointment form uses `ConsentField`; map and time widgets are third-party |
| `/elsewhere/activities`, `/elsewhere/air`, `/elsewhere/cruise`, `/elsewhere/rail` | Shared tail | None |
| `/atmos/mattercount`, `/atmos/mattercount/*` (four Green Ledger tools) | Shared tail | Green Ledger forms use `ActionDisclosure` for help |
| `/atmos/nano-climate` | Shared tail | Inputs follow the form role (18px phones); data-dense measure typography is local. Approved: the first two V6 actions are icon-only Swap buttons (`data-wc-action="icon"`) that inherit the 22px body size (20px at 1280px) but render no text, so the CTA role does not apply; the first text action (Policy details) measures 18px at 390px and 17px at 1280px |
| `/blog`, `/blog/page/[page]`, `/blog/topic/[topic]`, `/blog/topic/[topic]/page/[page]`, `/post/[slug]` | Shared tail (blog policy copy) | Search field uses public search skin |
| `/orders`, `/orders/request` | `/orders` embedded once; `/orders/request` uses the checkout copy | Authenticated surface: pending authenticated review |
| `/checkout`, `/checkout/status`, `/checkout/success` | `/checkout` shared tail | Payment widget and legal gate are not changed by the foundation |
| `/vault` | Shared tail inside `CustomerVaultChrome` | Authenticated file view: pending authenticated review |
| `/auth` | Shared tail | Auth form sizes use `--public-mobile-form-font-size`; Amplify controls keep their own markup |

## Measuring the CTA role

The CTA role applies to actions with visible text. When measuring the first action on a route, skip `[data-wc-action="icon"]`: an icon-only action has no text, and its computed font size is inherited and has no visual effect.

## Workspace

`/ws/*` and `/workspace/*` use `WorkspaceShell` and `workspace-shell.css`, which reads the same enlarged roles on phones. Each kept raw `<button>`, checkbox and toggle is recorded with its reason in [component-inventory.md](component-inventory.md).

## Container coverage and exceptions

- **Task measure:** `--public-task-measure: 720px`; the `public-auth-task-container` class applies to the existing semantic element, not a new wrapper. Terms and Privacy use the same reading measure. Auth/OTP/registration, customer profile/address (parent), Vault, checkout loading/review/recovery/status, original invoice, order service frame, invoice chooser, request and request loading, appointment and legal acceptance use this layout. No outer card tint, border, radius, padding or shadow.
- **Wide form:** `public-unboxed-surface` shares the same outer appearance; Elsewhere Travel Assistant retains its 940px specialist width and tabs/response panel, and all four Green Ledger tools retain their existing responsive content measure and report/table geometry. No new width or color was introduced.
- **Exceptions:** Orders history is a table, not a task form; keep its functional table boundary. Preserve Home ClosingBand, map frames, Nano Climate data panels, inner Vault payment choice, product/catalogue cards, contents rail, modals/popovers, floating widget and Workspace dashboard density. Review authenticated Workspace form shells individually rather than applying a blanket 720px reset.
- **Evidence:** source contracts check the known consumers, the appointment parent width and removal of obsolete Checkout status/Travel outer skin. The focused transaction browser suite must check actual available width, not merely a ceiling. No physical-device or authenticated production verification is implied.
