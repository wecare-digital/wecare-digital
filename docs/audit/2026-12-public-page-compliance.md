# Public page compliance audit, December 2026

Base: branch `fix/public-page-compliance`, from PR #3125 (`575066d64`). Method: source scan, Playwright Chromium (headless shell 1255) against `next dev` at 390 px and 1280 px for 45 routes, and a read-only fetch of the live site. No authenticated flows were run.

"Before" values come from the #3125 head. "After" values come from this branch.

## Summary

Complete after this branch:

- Contact (live production already shows V6 Get directions and the circular glyph).
- Nano Climate: World time From and To integrated labels with the selected city visible (#3124), swap time zones and swap currencies as shared IconButton, map retry, "View readings here" and map Cancel as shared Button.
- Policy details: V6 secondary summary with chevron glyph, rows stack at 22 px on phones (same size as Home body text).
- Checkout actions (CheckoutAction, status page, cart, checkout due or active), Green Ledger actions and help disclosures, travel composer, Blog archive loading and retry, Legal contents shortcut and close.
- Orders: exactly one policy disclosure is now rendered by the page (see limits below).
- Vault: shared spinner during owner lookup, and failed download or checkout shows on the button's own label.

Pending, not verifiable here:

- Authenticated Orders, Vault, checkout and legal-acceptance journeys (needs a signed-in customer and live backend).
- Orders policy disclosure visibility (the page renders it only after sign-in; signed-out dev visits redirect to Auth).
- WebKit, physical foldable devices, screen readers.
- Search Console, Core Web Vitals.
- Live production still lags this branch for the changes listed under "Live site".

## Mobile typography against Home

| Role | Home at 390 px | Shared contract | Result |
|---|---|---|---|
| Body and policy text | 22 px | `--public-body-size` 22 px | Policy rows measure 22 px on every route that renders them. |
| Form text | 18 px | `--public-mobile-form-font-size` 18 px | Measured 18 px in all form routes. |
| CTA | 18 px | V6 `[data-wc-action]` 18 px at 1024 px and below | Home renders 18 px. The public token `--public-enlarged-cta-size` said 20 px but was always overridden by the V6 `!important` font. It is now 18 px so both agree. Docs updated (`docs/design/foundation/tokens/README.md`, `docs/unify/DESIGN-STANDARD.md`). |

The first-paragraph column below reads 14 px on some routes. That paragraph is a small note or breadcrumb helper, not body copy. It is reported as measured.

## Per-page table

Measured at 390 px (and overflow also at 1280 px). "Without trailing glyph" counts visible V6 actions that have neither a glyph child nor `data-wc-action-arrow`, before and after this branch.

| Route | HTTP (dev) | First paragraph px at 390 | Form px | CTA px | V6 actions without trailing glyph, before / after | Policy details | Horizontal overflow 390 and 1280 |
|---|---|---|---|---|---|---|---|
| `/` | 200 | 22 | None | 18 | 0 / 0 | none rendered | no |
| `/contact/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/blog/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/shop/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/orders/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/relay-os/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/atmos/nano-climate/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/atmos/mattercount/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/atmos/mattercount/energy-calculator/` | 200 | 22 | 18 | 18 | 3 / 0 | V6 secondary, rows 22px | no |
| `/atmos/mattercount/cbam-supplier-pack/` | 200 | 22 | 18 | 18 | 7 / 0 | V6 secondary, rows 22px | no |
| `/atmos/mattercount/permit-tracker/` | 200 | 22 | 18 | 18 | 8 / 0 | V6 secondary, rows 22px | no |
| `/atmos/mattercount/scope-1-2-inventory/` | 200 | 22 | 18 | 18 | 3 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/visa/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/trip/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/air/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/activities/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/rail/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/cruise/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/elsewhere/arogya-yatra/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/dastavez/drafting/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/dastavez/registration/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/dastavez/legal-reference/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/aastha/panchang/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/aastha/vidhi/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/aastha/samagri/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/hunar/kaushal/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/hunar/prastuti/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/niji-setu/parichay/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/niji-setu/khata/` | 200 | 22 | None | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/expo-week/` | 200 | 22 | None | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/anew/` | 200 | 22 | 18 | 18 | 1 / 0 | V6 secondary, rows 22px | no |
| `/privacy/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/terms/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/auth/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/orders/request/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/checkout/` | 200 | 22 | None | 18 | 2 / 1 | none rendered | no |
| `/checkout/status/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/checkout/success/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/vault/?file=test` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/blog/page/2/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/shop/page/2/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/shop/vayulok/` | 404 | 22 | None | 18 | 0 / 0 | none rendered | no |
| `/post/a-body-can-hurt-without-becoming-the-whole-body/` | 200 | 22 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/blog/topic/gastronomy/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |
| `/blog/topic/gastronomy/page/2/` | 200 | 14 | 18 | 18 | 0 / 0 | V6 secondary, rows 22px | no |

Not measured as separate rows: `/shop/vayulok/` returns 404 in dev (the slug is `grahak-os` or `vayulok` only in some snapshots); the shop detail page shares CheckoutAction and PolicyDetails, covered by the Elsewhere and Dastavez rows.

## Per-page Complete and Pending

| Page or group | Status | Evidence |
|---|---|---|
| Home | Complete (reference) | 22 / 18 / 18 px; no policy by design. |
| Contact | Complete | Get directions is `data-wc-action="primary"` with arrow glyph (also live). Contact map retry is the shared Button (`ContactLocation.tsx`). |
| Nano Climate | Complete in source | From and To labels with city visible. Swap IconButtons are circular (screenshots `nano-climate-*`). Map retry, View readings here and Cancel are shared Buttons (they render only when the map fails or a point is picked, so not seen in the dev screenshots). The "SKU:" line is unchanged. |
| MatterCount calculators (4) | Complete | All V6 actions now carry the trailing glyph (3, 7, 8, 3 before; 0 after). Help disclosures are quiet V6 small actions. |
| Elsewhere Visa, Trip | Complete | CheckoutAction now has the trailing glyph. |
| Elsewhere Air, Rail, Cruise, Activities | Complete | Activities composer uses IconButton for clear and send; Checkout result action has the trailing glyph. |
| Arogya Yatra | Complete | AppointmentPlanner submit, retry, history and sign-in actions are already V6 with glyphs in #3125. |
| Dastavez (3), Aastha Vidhi and Samagri, Hunar (2), Expo Week, Anew, Relay OS | Complete | One checkout action each, glyph now present. Relay OS code tabs are specialist tabs and were left as they are. |
| Aastha Panchang, Niji Setu (2) | Complete | Product CTA already V6 with glyph. |
| Shop and shop pagination | Complete | 41 V6 actions, all with glyphs. |
| Blog index, topic and pagination | Complete | Archive loading uses DataLoading, retry uses Button. |
| Blog article (`/post/...`) | Complete | Policy 22 px, no overflow. |
| Orders | Pending verification | One PolicyDetails is rendered inside the page after sign-in (`OrdersPage.tsx`). Not visible signed out. |
| Terms, Privacy | Complete | Contents shortcut is a V6 icon action, close is IconButton, policy 22 px. |
| Auth | Complete in source, pending live | Not changed. |
| Orders request | Pending verification | Needs signed-in session. |
| Checkout | Partly complete | Cart actions now have glyphs. One "Payment status" frame string was flagged by the scan; it is a hero frame, not an action. |
| Checkout status and success | Complete in source | Local spinner replaced by shared Spinner; recovery actions carry the trailing glyph. Paid, failed and in-flight views need real payments to see. |
| Vault (`/vault/?file=`) | Complete in source, pending live | Loading shows a shared spinner with no shell and no notice region. Failures show on the button (Download failed, try again; Checkout failed, try again; Cart has other items, review cart; others). The accessible name starts with the visible label and the long message also sits in the button `title`. The cart-conflict button goes to `/checkout/`; other failures retry. Orders renders its policy disclosure after the signed-in shell block for every signed-in state (loading, error, empty, rows); signed-out visitors are redirected before render. Auth, ownership, cart binding and download-host checks are unchanged. |

## What #2294 forbids on Vault

`scripts/check_action_ui_contracts.cjs` forbids toast calls, `PublicNotice`, `role="status"` or `"alert"`, `aria-live`, and the retired selectors `sf-state-note`, `sf-confirming-note`, `sf-payment-note`, `sf-file-status-row`, `sf-status-chip`, `sf-file-error`. None of these were added. The contract's old "return null while loading" assertion was replaced by assertions for the spinner-only return and for the new button labels; the other assertions are untouched.

## Contract scripts changed deliberately

- `scripts/check_action_ui_contracts.cjs`: Vault loading and failure-label assertions (above).
- `scripts/check_public_controls_contract.cjs`: the Legal contents control is asserted as a V6 icon action and the close as the shared IconButton, replacing the old lime-background regex.
- `scripts/check_green_ledger_ui.mjs`: help disclosure markup regexes follow the V6 quiet small summary. This script needs a `tests/green-ledger` folder that is not in this checkout, so it cannot run here (same on the base commit).
- `check_public_components_contract.cjs` already matched the V6 Policy details look in #3125 and passes unchanged.

## Live site (read only, https://wecare.digital)

- Contact: Get directions already has `data-wc-action="primary"` with arrow; policy rendered. Two `cl-cta` class names remain in the HTML as extra class names.
- Nano Climate: swap buttons are already `data-wc-action="icon"`; From and To labels are present. The live HTML also has two "Search city or PIN code" labels, which I did not trace to a visible control. Check them after the next deploy.
- Vault bare route returns the Home shell (by design). Exact-file Vault needs sign-in.
- Privacy and Terms: policy rendered, V6 attributes present.
- `robots.txt` is served, `sitemap.xml` returns 200. Content of both was not audited line by line.

## Master tracker

| Item | Status |
|---|---|
| V4 Forms and specialist fields | Public form routes measured at 18 px. Workspace forms partial. |
| V5 Search | World time From and To integrated. Remaining Nano Climate compare and route searches keep their labels. |
| V6 Buttons | Public and transactional routes above have glyphs on every V6 action. Raw buttons remain in specialist controls (tabs, selects, voice mic, language pills, Relay OS code tabs); they were counted at 1 to 8 per route and not all need replacing. |
| V7 Contextual feedback | Vault uses on-button state by contract. Other action feedback unchanged. |
| V8 Selection | Unchanged. |
| V9 Dialogs | Legal contents close migrated. |
| V10 Tables | Unchanged. |
| V11 Loading | Vault, checkout status, Blog archive moved to shared progress. |
| V12 Accessibility | Not verified with screen readers or devices. |
| V13 Legal acceptance | Not verified live. |
| V14 Public typography | CTA token reconciled to 18 px; policy 22 px. |
| Reference images | Five originals archived in #3121; screenshots in `docs/design/foundation/screenshots/public/`. |
| SEO | Source contracts pass. Live robots and sitemap respond. Search Console not checked. |

## Responsive renders

Ten routes at 280, 390, 768 and 1280 px, left-to-right and right-to-left (`dir=rtl` set on the root), 80 screenshots in `docs/design/foundation/screenshots/public/` named `<page>-<width>-<dir>.png`. No horizontal overflow in any of them (`scrollWidth <= innerWidth`). RTL here switches direction only; translated copy was not rendered. Vault and Orders screenshots show the signed-out redirect or loading state.

## Checks

`npx tsc --noEmit`, `npm run lint` (0 errors, warnings under the existing budget), `npx next build`, `scripts/check_release_contracts.py`, and `pytest` pass.

## Status after the added-wording and foundation pass

Branch `fix/remove-added-wording-foundation-gaps`, on top of `fix/public-page-compliance` (`6fd6b56ad`).

### Complete (source and local render)

- Added wording removed and audited: [2026-12-added-wording-audit.md](2026-12-added-wording-audit.md). Contact map messages, Green Ledger help, EmptyState and Modal descriptions and contextual status lines were re-checked against `0ef924902`; no added wording remains in `src/` or `content/`.
- Shared foundation additions (no visible copy of their own): `ActionLink`, `ActionDisclosure`, `Radio`, `ConsentField`, `useAsyncAction`, and `Switch` exported beside them from `src/components/ui/index.ts`.
- Typography roles (body 22 px, form 18 px, CTA 18 px on phones) are owned by `tokens.css`; page-local copies were removed.
- Foundation ratchet lowered: raw `<button` 724 to 703, raw checkbox inputs 39 to 2, local spinner keyframes 1 to 0. The other metrics were already at their floor or unchanged (tables 1/1, toggles 13).
- Route inventory: [../design/foundation/route-compliance-inventory.md](../design/foundation/route-compliance-inventory.md).

### Build and checks

`npm run typecheck`, `npm run lint` (0 errors), `npx next build`, `scripts/check_release_contracts.py` and `pytest` pass. `node scripts/check_*` passes except six scripts that also fail on the base commit: `check_layout_overflow`, `check_green_ledger_ui`, `check_lint_warning_ratchet`, `check_nano_climate_presentation`, `check_nano_climate_refinement`, `check_public_qa_revision`.

### CI on GitHub (read with `gh run list`, REST)

The latest `CI` run for `fix/public-page-compliance` (run 48322383252, 14:19 UTC 9 Dec) completed with success. This branch has not been pushed, so it has no run yet. Other open branches show the foundation ratchet moving to 470 raw buttons (`chore/lock-foundation-ratchet`); this branch's baseline of 703 will need to be merged down to that number when the branches combine.

### Local render check (Playwright Chromium headless shell 1255, `next dev`)

Ten routes, 390 px and 1280 px, HTTP 200, no horizontal overflow, no page errors: `/`, `/contact/`, `/shop/`, `/privacy/`, `/atmos/nano-climate/`, `/atmos/mattercount/energy-calculator/`, `/elsewhere/arogya-yatra/`, `/orders/request/`, `/blog/`, `/relay-os/`. At 390 px body text measures 22 px and form fields 18 px on every route with a form; the first V6 action measures 18 px except `/privacy/` (17 px, a small-size action) and `/atmos/nano-climate/` (22 px, a local Nano Climate action that is outside the CTA role and still to be reviewed). At 1280 px body is 20 px and CTA 17 px. Screenshots were not committed.

### Pending (not verifiable here)

- Authenticated Orders, Vault, checkout and legal-acceptance journeys.
- Live production comparison after deploy.
- WebKit, physical foldable and phone devices.
- Screen readers.
- Search Console and Core Web Vitals.
- Extraction of the World time city search into a shared field (judged unsafe, see component-inventory.md).
- Remaining 703 raw `<button>` tags in Workspace; each needs a visual check before migration.
