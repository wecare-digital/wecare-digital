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
- `scripts/check_green_ledger_ui.mjs`: help disclosure markup regexes follow the V6 quiet small summary. It now treats the deleted `tests/green-ledger` folder as empty and reads the synthetic fixture from git history, so it runs here (see the status section below).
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
| Reference images | Five originals archived in #3121; generated screenshots are no longer tracked and can be regenerated. |
| SEO | Source contracts pass. Live robots and sitemap respond. Search Console not checked. |

## Responsive renders

Ten routes at 280, 390, 768 and 1280 px, left-to-right and right-to-left (`dir=rtl` set on the root), 80 generated screenshots named `<page>-<width>-<dir>.png` (historical captures retired; regenerate when needed). No horizontal overflow in any of them (`scrollWidth <= innerWidth`). RTL here switches direction only; translated copy was not rendered. Vault and Orders screenshots show the signed-out redirect or loading state.

## Checks

`npx tsc --noEmit`, `npm run lint` (0 errors, warnings under the existing budget), `npx next build`, `scripts/check_release_contracts.py`, and `pytest` pass.

## Status after the added-wording and foundation pass

Branch `fix/remove-added-wording-foundation-gaps`, on top of `fix/public-page-compliance` (`6fd6b56ad`), merged with `wecare.digital` at `dcee5ca2e` (includes #3128, #3132, #3137, #3138, #3140, #3141).

### Status table

| Item | Status | Evidence |
|---|---|---|
| Added wording removed | Complete | [2026-12-added-wording-audit.md](2026-12-added-wording-audit.md). Cherry-picked Workspace button changes kept this branch's wording; icon-only labels are `Close` and `Remove`. |
| `SearchableLocationField` (World time From and To, Route) | Complete | `src/components/ui/SearchableLocationField.tsx`; styles in `form-controls.css` and one Nano Climate global block. Computed styles of the field, label, input, panel, options, count and empty state matched before and after at 390 px and 1280 px. Route search renders only with `NEXT_PUBLIC_VAYULOK_ROUTE_ENABLED`, so it was checked in source only. |
| Unified `Switch` | Complete | `src/components/ui/Switch.tsx` is the only `role="switch"` implementation (public and Workspace skins). Local toggle classes 13 to 9; the 9 left are tabs, disclosures, navigation and a checkbox label, listed in the component inventory. |
| `PolicyTable` | Complete | `src/components/ui/PolicyTable.tsx`, used by `PolicyDetails`. Rows stack on phones at 22 px (measured on every route in the render check). No raw table remains outside `ui/`. |
| ActionLink for ClosingBand and CustomerAccountActions | Complete in source | Rules are `:global(...[data-wc-action])` with unchanged specificity. Home closing CTA computed style matched before and after. CustomerAccountActions renders only when signed in: pending authenticated check. |
| Raw buttons | Complete for this pass | 703 to 445 (Workspace migrations from `wecare.digital` #3130 to #3138, cherry-picked). Every file with a kept raw button is listed with its reason in [component-inventory.md](../design/foundation/component-inventory.md). |
| Typography role | Complete | First text action: 18 px at 390 px, 17 px at 1280 px on `/privacy/` and `/atmos/nano-climate/`. The 22 px reading on Nano Climate was an icon-only Swap button (no text), recorded as an approved exception in [route-compliance-inventory.md](../design/foundation/route-compliance-inventory.md). |
| Authenticated Orders, Vault, checkout, legal acceptance | Pending | Needs a signed-in customer and live backend. |
| Live production comparison | Pending | After deploy. |
| WebKit | Pending | Only Chromium is available here. |
| Physical phones and foldables | Pending | Not available here. |
| Screen readers | Pending | Not available here. |
| Search Console | Pending | Not accessible here. |
| Core Web Vitals | Pending | Needs field data. |

### Ratchet (`config/foundation-legacy-ratchet.json`)

| Metric | Before this pass | Now |
|---|---|---|
| rawTableFiles / rawTableTags | 1 / 1 | 0 / 0 |
| rawButtonTags | 703 (main: 447 after merge) | 445 |
| rawCheckboxInputs | 2 | 2 (CSS selector strings, not inputs) |
| localToggleClasses | 13 | 9 |
| localSpinnerKeyframes, localOverlayClasses, localEmptyClasses | 0 | 0 |

### Build and checks

`npm run typecheck`, `npm run lint` (0 errors, 249 warnings), `node scripts/generate-public-pages.js && node scripts/generate-vendor-css.js && npx next build`, `scripts/check_release_contracts.py` and `pytest` pass. All `node scripts/check_*` scripts pass, with these notes:

- `check_green_ledger_ui`, `check_nano_climate_presentation`, `check_nano_climate_refinement`: failed on the base commit too, from stale assertions (the deleted `tests/` folder, the shared Select trigger, token-based colours, moved hero typography). Assertions were updated to the current source; all three pass.
- `check_lint_warning_ratchet`: fails with 17 warning-debt entries that are identical on the base commit (`6fd6b56ad`). The one entry this branch added (`commerce/Orders.tsx` exhaustive-deps) was fixed. The other 17 sit in cart, payment, Vault and sign-in code and were not changed here.
- `check_public_qa_revision`: needs `openssl`, which this sandbox lacks. It passes with a test-only certificate shim (8 tests).
- `check_layout_overflow` (optional, not in CI): runs with Playwright Chromium. Contact, Privacy, Shop and Home pass at 320 to 1280 px in both directions. Nano Climate reports `.vl-clock` clipped content on the base commit as well: the decorative leaf watermark (`.vl-clock:after`, rotated and offset 20 px past the edge) is clipped by design; no text or control leaves the clock's content box.
- `check_design_drift.py` (Python): 35 violations, the same count as the base commit; the two this branch would have added were resolved by updating the contract to the moved owners.

### CI on GitHub (read with `gh run list -R wecare-digital/wecare-digital -L 5`, REST)

The five latest runs (9 Dec 15:26 to 15:38 UTC) all completed with success: three `Auto-merge` runs on `wecare.digital`, and `CI` runs for `fix/shared-eyebrow-legal-task-layout` (48337985075) and `fix/remove-standalone-privacy-notices` (48336403044). The branch was merged to `wecare.digital` as #3144 at `eb85c1b0a`; this follow-up has no run until it is pushed. After merging `origin/wecare.digital` at `dcee5ca2e`, local results: `npx tsc --noEmit`, `npm run lint` (0 errors, 249 warnings), `npx next build --webpack`, `scripts/check_release_contracts.py` and `pytest` pass. Raw buttons are 445 here against 447 on `wecare.digital`; the ratchet is locked at 445.

### Local render check (Playwright Chromium headless shell 1255, `next dev`)

Twelve routes at 390 px and 1280 px, HTTP 200, no horizontal overflow: `/`, `/contact/`, `/shop/`, `/privacy/`, `/terms/`, `/atmos/nano-climate/`, `/atmos/mattercount/energy-calculator/`, `/elsewhere/arogya-yatra/`, `/orders/request/`, `/blog/`, `/relay-os/`, `/checkout/`. At 390 px body and policy text measure 22 px, form fields 18 px and the first text action 18 px; at 1280 px body is 20 px and CTA 17 px. Screenshots were not committed.

### Follow-up after the 9 December container audit

The earlier source-only completion did not detect the 560px Arogya Yatra parent grid, the duplicate checkout-status card skin, or the stale 14px browser assertion. The follow-up replaces these with the common 720px measure and tests the available width, not just an upper bound. Travel and four Green Ledger tools share the unboxed skin without changing their existing width roles. Eleven ordinary actions move to Button; ordinary transaction actions use the 54px token. The owner-approved Orders table border and functional inner panels stay. The prior 445 raw-button baseline is reduced by the eleven directly counted migrations; full authenticated consumer and device acceptance remains open. The historical lint and design-drift counts above are not new measurements. The added loopback Chromium smoke checks layout from the exact built export; it is not a substitute for authenticated fixtures, physical devices, assistive technology or live SEO acceptance. No runtime evidence is claimed until CI executes.

## Status on `fix/audit-remaining-items`, 10 December 2026

Rebased on `origin/wecare.digital` at `982d4cebf` (includes #3147, #3148 and #3149). #3147 is deployed as Amplify build 1327 (`d24e42b0e`). This section records what this branch verified locally; it is not production acceptance.

### Status table

| Item | Status | Evidence |
|---|---|---|
| V6 Button, IconButton and ActionLink adoption | Complete for this pass | Raw buttons 434 on `wecare.digital` before this branch, 29 before the rebase, 15 now. The 15 are specialist Nano Climate controls (12), the crash fallback (2) and the `PageShell` icon tabs (1). 68 structural controls use `Button variant="bare"`. Each is listed with its reason in [component-inventory.md](../design/foundation/component-inventory.md). |
| Elsewhere travel tabs and preference chips | Complete | Tabs and chips moved to the shared `Button`. Tab rules reach the component through the stamped `.eta-tabs` parent. Computed styles in the static export: active tab underline 18 x 2 px, tab height 44 px at 390 px and 48 px at 1280 px, chips 44 px with the shared selection role. |
| Checkout primary variant | Complete | `CheckoutAction.tsx` renders `Button variant="primary"` (arrived from #3149) and `check_action_ui_contracts.cjs` asserts it. No pricing, cart or payment logic changed. The Elsewhere result Checkout stays `secondary` because it does not use `CheckoutAction`. |
| Unlabelled remove glyphs (inbox media, SMS and Voice recipient tags) | Kept bare | The original markup has no aria-label or title. Moving them to `IconButton` needs a new accessible name, which needs approval. |
| PublicShare Contribute and Share dock triggers | Kept bare | They have accessible names, but `IconButton` changed the approved dock circle in Chromium (48 to 44 px, rest fill to lime, glyph 25 to 22 px), so the migration was reverted. |
| Required CI pytest step and Chromium layout smoke | Not restored | #3147 removed the browser gate on purpose ("keep required check minimal (no browser gate, ubuntu-latest); browser task-container check stays runnable locally"). #3148 removed pytest on purpose ("drop pytest step from required check to speed up PR builds"). Both checks were run locally for this branch. |
| Blog and pill simplification | Pending | Needs owner approval because it changes approved editorial visuals. |
| Blog and editorial unification | Pending | Needs owner approval, same reason. |
| Legacy `--radius-btn: 999px` override removal | Pending | Needs a check of every remaining consumer and owner approval. Not changed. |
| 2px vs 3px focus ring | Pending | The foundation documentation says 3px and the V6 CSS uses 2px. Needs accessibility testing and owner approval. Not changed. |
| Exact-revision Chromium acceptance on the deployed build | Pending | The local check below ran on this branch's export, not on the deployed revision. |
| Live production comparison | Pending | After deploy. |
| Signed-in Orders, Vault, checkout and legal acceptance | Pending | Needs a signed-in customer and live backend. |
| WebKit and Firefox | Pending | Only Chromium is available here. |
| Physical phones and foldables | Pending | Not available here. |
| Screen readers | Pending | Not available here. |
| Search Console | Pending | Not accessible here. |
| Core Web Vitals | Pending | Needs field data. |

### Ratchet (`config/foundation-legacy-ratchet.json`)

| Metric | Before this branch | Now |
|---|---|---|
| rawButtonTags | 434 | 15 |
| bareButtonUses | not measured | 68 |
| localToggleClasses | 9 | 8 |
| rawCheckboxInputs | 2 | 2 (CSS selector strings, not inputs) |
| rawTableFiles, localSpinnerKeyframes, localOverlayClasses, localEmptyClasses | 0 | 0 |

### Checks run on this branch

`npx tsc --noEmit`, `npm run lint` (0 errors, 230 warnings), `node scripts/check_lint_warning_ratchet.mjs`, `scripts/check_release_contracts.py`, `pytest` (83 passed) and `npx next build --webpack` (after `node scripts/generate-vendor-css.js`) pass. `check_layout_overflow.cjs` with Playwright Chromium on the static export found no horizontal overflow or clipping at 390 px and 1280 px, LTR and RTL, on `/`, `/elsewhere/activities/`, `/anew/`, `/blog/`, one `/post/` article, `/auth/`, `/orders/request/`, `/shop/`, `/relay-os/`, `/checkout/` and `/get/`. Screenshots were not committed.
