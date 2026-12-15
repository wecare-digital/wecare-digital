# Rendered conformance audit, 2026-12 (Before and After)
Sections up to "Fixes made in FEAT-003" are the Before measurements. The final section "After re-render" holds the measured comparison, the refreshed tracker and the remaining items.
Base: `5f65d8872` on branch `fix/foundation-rendered-conformance` (`origin/wecare.digital`). Method: static export built locally (`node scripts/generate-public-pages.js && node scripts/generate-vendor-css.js && npx next build --webpack`, 1589 pages), served from `out/`, measured in headless Chromium with Playwright. No source was changed for this document. Raw JSON: `/projects/sandbox/audit2-tools/before/*.json` (outside the repository), script `audit.mjs` beside it.

## Scope and limits
| Item | State |
|---|---|
| Routes | 33 in `config/public-pages.json` plus 57 static shells (checkout, orders/request, auth, get-kosh, vault, udyam-bids, workspace and ws gates, 404, two sample posts, two Blog index pages, other exported pages). 90 routes in total, all returned 200 |
| Viewports | 280, 390, 768, 1024, 1280 and 390 with `dir=rtl` (set on `<html>` after load, locale `ar`) |
| Engine | Chromium only. WebKit cannot launch in this sandbox (missing `libgstreamer`, `libgtk-4`, `cairo-gobject`), so no Safari/WebKit measurement exists |
| Signed-in screens | `/workspace/*` and `/ws/*` render only the Amplify sign-in gate here. Signed-in Workspace, Vault, checkout payment and the master design gallery (`/workspace/platform`, tab Design reference) could not be rendered without an account |
| Console errors | Every logged error is environmental on a local static server: CORS and failed fetches to `https://wecare.digital/api/site-language/languages` and `/api/ecommerce/service-prices`, blocked GTM and Facebook pixels, `/blog/search-index.json` (generated at build time from the API, absent locally) and `/auth/state` (Amplify rewrite). No page threw an uncaught exception |
| axe-core | Run at 390 and 1280 (LTR) on every route |
| Focus probe | First 25 Tab stops per route. It reads outline, box-shadow, `::after`/`::before` and four ancestors. A border-colour or background change is not detected, so `focus?` is a lead, not a verdict, except where marked confirmed |
| Pixel comparison | Not done against the reference PNGs. Values below compare computed styles with the reference spec (54 px height, 13 px radius, 32 px circular glyph on pale `#e8f5bd`, 44 px target, lime `#d1f470` fill, pale `#f3f9e0` secondary/feedback) |
| Tools | `gh run list -R wecare-digital/wecare-digital -L 10` worked (output below) |

## Result summary
| Check | Result |
|---|---|
| Horizontal document overflow, all widths and RTL | Pass on 90 of 90 routes (`scrollWidth - clientWidth` is 0). Elements extending past the viewport exist on 11 routes inside scrollers (shop and post card rows, `eta-tab` row); they are contained, not verified as intentional |
| Home typography | Body Inter 17 px, `h1` 40.17 px at 390. Buttons and link actions render Inter 18 px / 600 on every shared `.btn`, `.shop-card-action`, `.pdp-cta`, `.cl-cta` |
| Shared public buttons (`.btn`, link-action) | Pass: 54 px height, 13 px radius, 32 px circular `::after` glyph, `#d1f470` primary, `#f3f9e0` secondary |
| Policy disclosure (`.wc-policy` summary) | Pass: 54 px, 13 px radius, `#f3f9e0`, 18 px / 600 on 61 routes. Help disclosure (`gl-help`) 44 px |
| Contextual feedback card (`wc-contextual-feedback`) | Pass where rendered: 13 px radius, `#f3f9e0`, 32 px circular glyph `#d1f470`, 14 px text |
| Checkbox (`wc-check`) | Pass: 44 px hit area, 8 px radius, lime tint when checked. No radio rendered on any static route |
| Switch | Public switch not rendered on static routes. Only the Amplify password-visibility toggle was found (Fail below) |
| Fails | 9 groups below |

## Fail list with source cause
| ID | Component | Measured value | Reference | Routes | Source (file and selector) |
|---|---|---|---|---|---|
| F1 | Amplify sign-in primary button | 52 px high, 999px radius, bg `#d1f470`, no glyph | 54 px, 13 px radius, circular glyph | 25 (`/workspace*`, `/ws*`) | Amplify `Authenticator` markup, class `amplify-button--primary`; overrides in `src/pages/_app.tsx` and `src/styles/inner-ux.css` |
| F2 | Amplify "Forgot your password?" link-button | 35 px (33 px when focused tint) high, 14 px / 700, 13 px radius | 44 px minimum target, 18 px text | 25 | `.amplify-button--link` rules in `src/pages/_app.tsx` and `src/styles/inner-ux.css` |
| F3 | Amplify password-visibility switch | 50x42 px at 768, 1024, 1280 (45 px high elsewhere) | 44 px target | 19 | `.amplify-field__show-password` rules in the same files |
| F4 | Header navigation trigger (icon action) | 46x46 px, radius 10 px, bg `#f4f7ee`, glyph 24 px | circular icon action (`50%`), lime fill | 90 | `src/components/Header.tsx:458` (`variant="bare"`, class `nav-trigger`), `src/styles/Layout.css:367` `.sidebar .nav-trigger` and Header styled-jsx |
| F5 | Nano Climate copy-location-link icon | 44x44 px, radius 13 px, transparent | circular, lime | 1 (`/atmos/nano-climate`) | `src/components/VayuLokLocationActions.tsx:39` (`variant="bare"`, class `nc-location-share`) |
| F6 | Relay OS code tabs | `btn btn-primary btn-md pp-tab`, 54 px, no action glyph (Python, JavaScript) | V6 button with glyph, or a V8 tab control | 1 (`/relay-os`) | `pp-tab` buttons in `src/pages/relay-os/index.tsx` (and `src/components/WorkflowTerminal.tsx`) |
| F7 | Blog search input focus (confirmed) | Wrapper `.blog-search` background `#f3f9e0`, border `rgba(0,0,0,0)` 2 px, input outline 0: identical at rest and on Tab focus. Voice mic `.voice-search-mic` gains lime bg only, no ring | visible focus indicator (3px token ring or border change) | `/blog`, `/blog/page/*`, `/anew` and other pages using the same field | `src/components/BlogIndexView.tsx:213-216` (`.blog-search input`) and `src/components/BlogSearch.tsx:144` (`.bs-field`), which do not take `[data-public-search-field]:focus-within` from `src/styles/public-interactions.css:25` |
| F8 | Other text inputs and textareas with no detected outline, shadow or pseudo ring (to confirm) | 19 `input.` (search and form fields), 4 `input.gl-input`, 2 `textarea` and the contact iframe `cl-frame` at the first 25 Tab stops | visible focus | see `focus?` column | Per-form styled-jsx and `src/styles/form-controls.css`; needs border-colour check before classing as Fail |
| F9 | axe-core | `color-contrast` serious on `.ps-tip` (4 routes at 390: `/anew`, `/atmos/mattercount/scope-1-2-inventory`, `/elsewhere/arogya-yatra`, a post; `/anew` at 1280); `region` moderate for `.wc-pill` (Support widget pill outside a landmark, 83 routes); `landmark-one-main`, `page-has-heading-one` on the 19 `/workspace*` and 6 `/ws*` sign-in gates; `landmark-unique` on `/anew` (`.pbp-card`) | no violations | as listed | `.ps-tip` in `src/components/PublicShare.tsx` styled-jsx; `.wc-pill` in `src/components/SupportWidget.tsx:909` (rendered outside `<main>`/landmark); sign-in gate page shell in `src/pages/workspace/*` and `src/pages/ws/*` |

Not a failure: the Stay Connected dock (`.ps-action`, 48 px circles, forest 2 px border) shows its focus as a 3 px bar from `::after` (`src/styles/public-button-theme.css:311`) and no outline. This is the owner-approved dock exception, listed as unchanged. The `.ps-subscribe`/`.ps-contribute`/`.ps-share-trigger` probe hit is therefore a probe artifact until the pseudo-element was read.
`.rp-toggle` (RotatingPill, 98 px overlay on the headline) has no glyph by design; it is a transparent full-area toggle with a 3 px focus outline (`src/components/RotatingPill.tsx:125`).

## Per-route results (Chromium, 390 px column of record)
Columns: overflow is the worst document overflow across all six configs in px; contained means off-viewport elements inside a scroller; controls is the count of measured buttons, links-as-actions, icon actions, tabs, switches, checkboxes, feedback, search fields and disclosures; findings use the Fail IDs above (`touch` = F2/F3, `radius` = F4, `amplify` = F1-F3, `glyph` = F6, `focus?` = F7/F8); axe lists rule ids at 390; errors is the count of environmental console errors.

| Route | Kind | Status | Overflow | Off-viewport | Controls | Findings | axe | Errors |
|---|---|---|---|---|---|---|---|---|
| `/` | public | 200 | 0 | - | 9 | radius | region | 3 |
| `/contact` | public | 200 | 0 | - | 10 | focus?,radius | region | 3 |
| `/blog` | public | 200 | 0 | contained | 16 | focus?,radius | region | 4 |
| `/shop` | public | 200 | 0 | contained | 53 | focus?,radius | region | 3 |
| `/orders` | public | 200 | 0 | - | 12 | focus?,radius | region | 4 |
| `/relay-os` | public | 200 | 0 | - | 14 | glyph,radius | region | 5 |
| `/atmos/nano-climate` | public | 200 | 0 | - | 36 | focus?,radius | region | 3 |
| `/atmos/mattercount` | public | 200 | 0 | - | 10 | radius | region | 3 |
| `/atmos/mattercount/energy-calculator` | public | 200 | 0 | - | 63 | focus?,radius | region | 3 |
| `/atmos/mattercount/cbam-supplier-pack` | public | 200 | 0 | - | 68 | focus?,radius | region | 3 |
| `/atmos/mattercount/permit-tracker` | public | 200 | 0 | - | 24 | focus?,radius | region | 3 |
| `/atmos/mattercount/scope-1-2-inventory` | public | 200 | 0 | - | 27 | focus?,radius | region | 3 |
| `/elsewhere/visa` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/elsewhere/trip` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/elsewhere/air` | public | 200 | 0 | - | 10 | radius | region | 3 |
| `/elsewhere/activities` | public | 200 | 0 | contained | 20 | focus?,radius | region | 3 |
| `/elsewhere/rail` | public | 200 | 0 | - | 10 | radius | region | 3 |
| `/elsewhere/cruise` | public | 200 | 0 | - | 10 | radius | region | 3 |
| `/elsewhere/arogya-yatra` | public | 200 | 0 | - | 15 | focus?,radius | color-contrast,region | 3 |
| `/dastavez/drafting` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/dastavez/registration` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/dastavez/legal-reference` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/aastha/panchang` | public | 200 | 0 | - | 10 | radius | region | 3 |
| `/aastha/vidhi` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/aastha/samagri` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/hunar/kaushal` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/hunar/prastuti` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/niji-setu/parichay` | public | 200 | 0 | - | 10 | radius | region | 3 |
| `/niji-setu/khata` | public | 200 | 0 | - | 10 | radius | region | 4 |
| `/expo-week` | public | 200 | 0 | - | 11 | radius | region | 5 |
| `/anew` | public | 200 | 0 | contained | 17 | focus?,radius | color-contrast,landmark-unique,region | 6 |
| `/privacy` | public | 200 | 0 | - | 20 | focus?,radius | region | 3 |
| `/terms` | public | 200 | 0 | - | 26 | focus?,radius | region | 3 |
| `/404` | shell | 200 | 0 | - | 9 | radius | region | 3 |
| `/auth` | shell | 200 | 0 | - | 12 | focus?,radius | region | 4 |
| `/checkout/status` | shell | 200 | 0 | - | 12 | focus?,radius | region | 6 |
| `/checkout/success` | shell | 200 | 0 | - | 12 | focus?,radius | region | 6 |
| `/checkout` | shell | 200 | 0 | - | 5 | radius | none | 0 |
| `/get-kosh` | shell | 200 | 0 | - | 9 | radius | region | 3 |
| `/orders/request` | shell | 200 | 0 | - | 12 | focus?,radius | region | 4 |
| `/shop/anew` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/contribute` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/dastavez-drafting` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/dastavez-legal-reference` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/dastavez-registration` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/elsewhere-trip` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/elsewhere-visa` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/expo-week` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/file-assist` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/grahak-os` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/guided-resolution` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/hunar-kaushal` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/hunar-prastuti` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/kiosk` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/merchandise` | shell | 200 | 0 | - | 11 | radius | region | 5 |
| `/shop/page/2` | shell | 200 | 0 | contained | 53 | focus?,radius | region | 3 |
| `/shop/page/3` | shell | 200 | 0 | contained | 53 | focus?,radius | region | 3 |
| `/shop/page/4` | shell | 200 | 0 | contained | 53 | focus?,radius | region | 3 |
| `/shop/paperwork` | shell | 200 | 0 | - | 11 | radius | region | 6 |
| `/udyam-bids` | shell | 200 | 0 | - | 9 | radius | region | 3 |
| `/vault` | shell | 200 | 0 | - | 9 | radius | region | 3 |
| `/workspace/access` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/automation` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/collect` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/commerce` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/communications` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/content` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/customers` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/engage/broadcast` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/engage/channels` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/engage/inbox` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/engage/logs` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/engage/settings` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/engage/whatsapp/my-account` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/payments` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/platform` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/service` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/task` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace/vault` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/workspace` | shell | 200 | 0 | - | 9 | amplify,radius,touch | landmark-one-main,page-has-heading-one,region | 3 |
| `/ws/collect` | shell | 200 | 0 | - | 8 | amplify,radius,touch | page-has-heading-one | 0 |
| `/ws/commerce` | shell | 200 | 0 | - | 8 | amplify,radius,touch | page-has-heading-one | 0 |
| `/ws/customers` | shell | 200 | 0 | - | 8 | amplify,radius,touch | page-has-heading-one | 0 |
| `/ws/inbox` | shell | 200 | 0 | - | 8 | amplify,radius,touch | page-has-heading-one | 0 |
| `/ws/settings` | shell | 200 | 0 | - | 8 | amplify,radius,touch | page-has-heading-one | 0 |
| `/ws` | shell | 200 | 0 | - | 8 | amplify,radius,touch | page-has-heading-one | 0 |
| `/post/a-bad-event-and-a-catastrophic-forecast-are-not-the-same` | shell | 200 | 0 | contained | 13 | focus?,radius | region | 4 |
| `/post/a-body-can-hurt-without-becoming-the-whole-body` | shell | 200 | 0 | contained | 13 | focus?,radius | color-contrast,region | 4 |
| `/blog/page/10` | shell | 200 | 0 | contained | 16 | focus?,radius | region | 4 |
| `/blog/page/11` | shell | 200 | 0 | contained | 16 | focus?,radius | region | 4 |

## Component class results
| Class | Measured (390) | Verdict |
|---|---|---|
| Primary / secondary public button | 54 px, 13 px, 18 px/600, lime `#d1f470` / pale `#f3f9e0`, 32 px glyph | Pass (except F1, F6) |
| Link action (`shop-card-action`, `pdp-cta`, `cb-cta`, `cl-cta`, `cart-auth-action`) | 54 px, 13 px, 32 px `::after` glyph `#e8f5bd` | Pass |
| Icon action (shared `icon-btn`) | 44 px circle (`50%`), glyph 22 to 24 px | Pass |
| Icon action (bare) | `nav-trigger` 46 px/10 px, `nc-location-share` 44 px/13 px | Fail (F4, F5) |
| Dock icons (`ps-action`) | 48 px circles, 25 px glyph | Pass (owner exception) |
| Tab / segmented | `eta-tab` 44 px/13 px, air-weather toggle 48 px/999px | Pass for size. Radius differs by component (13 px vs pill), see owner decisions |
| Switch | Not rendered on static routes except Amplify | Not measurable (F3) |
| Checkbox | `wc-check` 44 px hit, 8 px radius | Pass |
| Radio | Not rendered | Not measurable |
| Feedback card | `wc-contextual-feedback` 13 px, `#f3f9e0`, 32 px glyph; inline notice `c-public-notice` 56 px, 8 px radius, white bg | Card Pass. Inline notice differs from the V7 card (8 px radius, white): Fail, source `src/components/public/PublicNotice.tsx` |
| Search field | `s-field`, `log-search`, `st-search`, `gd-search-field` 13 px radius `#f3f9e0`; bare inputs 10 px radius 46 to 52 px | Mixed. Bare 10 px fields differ from 13 px (Workspace radius family is an owner decision) |
| Policy disclosure | 54 px/13 px/`#f3f9e0` | Pass |

## Reference comparison and gallery
The five references (`docs/design/foundation/samples/originals/reference-1..5.png`) were read. Measured shared components match their spec for height, radius, glyph circle, fill and 44 px target. The master design gallery was not rendered because it lives behind the Workspace sign-in (`/workspace/platform`), so pixel-region comparison against the gallery is Pending.

## Bare button classification
`grep -rn 'variant="bare"' src` returns 67 lines; the ratchet (`scripts/check_foundation_legacy_ratchet.cjs`) counts 68 uses (one line holds two). Current ratchet: `rawButtonTags` 15, `bareButtonUses` 68, `rawCheckboxInputs` 2, `localToggleClasses` 8.

| Class | Files (line) | Action |
|---|---|---|
| List row / selectable record (structural) | `ManageData.tsx:308,370`, `CollectLog.tsx:45`, `CollectLogPanel.tsx:217`, `PaymentCustomerPicker.tsx:29`, `ContributeStaffControls.tsx:45`, `PriceCatalogPanel.tsx:111`, `Catalog.tsx:323`, `Orders.tsx:598`, `CustomerList.tsx:613`, `InboxView.tsx:274`, `communications/index.tsx:244,354`, `engage/inbox/index.tsx:1194,1481`, `PagesManager.tsx:422`, `LambdaFunctions.tsx:188`, `SystemArchitecture.tsx:865,1313`, `VaultJourneyPreview.tsx:337`, `CustomerActionsSheet.tsx:224`, `TemplateSender.tsx:1153` place option | Keep bare |
| Menu item / option / listbox row | `Header.tsx:569,645,698`, `PublicSearchDropdown.tsx:63,80`, `SettingsGear.tsx:178,184`, `OrderActionsMenu.tsx:344,351,387`, `auth.tsx:376,416`, `SupportWidget.tsx:1216`, `customers/index.tsx:1835`, `engage/inbox/index.tsx:1546` quick item, `:1535` emoji | Keep bare |
| Choice pill / segment / tab / card filter (selection, V8) | `PublicSelectionControls.tsx:11`, `ElsewhereTravelAssistant.tsx:342,474`, `VayuLokLive.tsx:2814,2815,2998,3011`, `RcsTemplates.tsx:150`, `LambdaFunctions.tsx:158`, `workspace/task/index.tsx:176`, `VayuLokPollutantInfo.tsx:21` (disclosure trigger) | Keep bare; migrate to shared segmented control only with the owner decision on pill simplification |
| Overlay / scrim / full-area toggle (structural) | `WorkspaceShell.tsx:123` scrim, `RotatingPill.tsx:100`, `PublicShare.tsx:162,182,256,272` (dock owner exception and menu items), `SupportWidget.tsx:1135` chip trigger | Keep bare |
| Ordinary actions (candidates for shared `Button` / `IconButton`) | `Header.tsx:458` nav trigger (F4), `VayuLokLocationActions.tsx:39` share (F5), `VayuLokSessionAlerts.tsx:60` toggle notifications, `VayuLokCompare.tsx:154` compare action, `Sms.tsx:447` and `Voice.tsx:249` remove-contact icon, `engage/inbox/index.tsx:1513` remove media icon, `CustomerList.tsx:502` stat action, `DesignReference.tsx:942,1013` specimen icon circles | Migrate |

Rows are grouped by reading the first lines of each call site. A few Workspace call sites carry inline style objects and were classified from the element label only; they need a second look when migrated.

## Owner decisions (listed, unchanged)
| Item | State |
|---|---|
| Blog/pill simplification | Unchanged |
| 2px vs 3px focus ring (dock and `[data-public-icon-action]` use 2 px, shared tokens 3 px) | Unchanged |
| Control radius 8/10/13 in Workspace (seen here: `wc-check` 8 px, bare inputs 10 px, `nav-trigger` 10 px, notice 8 px) | Unchanged |
| Restoring CI browser and pytest gates | Unchanged; CI stays minimal per `.kiro/steering/ci-minimal.md` |
| Pre-V6 strings `Done.` and `Couldn't complete. Try again.` in `lib/publicActionNotices.ts` and `api/domains/platform.ts` | Unchanged, must stay |

## V4-V14 tracker
V1 to V3 are not defined in any repository doc, so they are not tracked here.

| Item | Rendered state after this Before audit |
|---|---|
| V4 Forms | Public form fields measured; focus indicator lead F8 |
| V5 Search | Pass for standard fields; Blog search lacks focus indicator (F7); bare 10 px fields differ |
| V6 Buttons | Pending: F1, F2, F4, F5, F6 |
| V7 Contextual feedback | Card Pass; inline notice 8 px/white differs |
| V8 Selection | Checkbox Pass; switch and radio not rendered statically; Amplify switch Fail (F3) |
| V9 Dialogs | Pending: not opened in this audit |
| V10 Tables | Pending: not measured |
| V11 Loading | Pending: not measured |
| V12 Accessibility | axe findings F9; keyboard probe partial; screen readers Pending |
| V13 Legal acceptance | Pending: needs live payment test |
| V14 Public typography | Pass: Inter 17 px body, 18 px actions |

## Acceptance items needing accounts or devices
Signed-in Workspace and WS, Vault, checkout payment and status with a real order, legal acceptance live, physical iOS and Android devices and foldables, WebKit/Safari, screen readers (VoiceOver, TalkBack, NVDA), Google Search Console, Core Web Vitals field data, and the master design gallery render.

## CI state
`gh run list -R wecare-digital/wecare-digital -L 10` (REST, authenticated) returned, newest first: Auto-merge success (2026-12-10T01:26:59Z); CI success for "Policy details: apply owner-approved reversed Checkout V6 colours" (`fix/policy-details-v6-reversed-colours-20261210`, 55 s); Auto-merge success; Auto-merge skipped; CI success for "Foundation cleanup: Workspace/WS legacy button border and radius follow-up" (`qa/foundation-cleanup-20261211`, 1m5s); CI cancelled for the same title (10 s); Auto-merge success; CI success for "ci: guard minimal CI and add agent steering rules" (`chore/ci-guard-steering`, 41 s); Auto-merge success; CI success for "fix(ui): review follow-up for #3150" (`fix/review-followup-3150`, 52 s).

## Gallery (master design reference, rendered locally)
Method: the gallery sits behind Workspace sign-in, so it was rendered with `next dev --webpack` and a throwaway page `src/pages/workspace/zz-gallery-tmp.tsx` plus a temporary pass-through of the sign-in shell in `_app.tsx`. Both were removed before the commit (nothing from the harness is tracked). Chromium 1280 px, full page 28,288 px tall. Screenshots and `measure.json` (161 measured controls) are in `/projects/sandbox/audit2-tools/gallery/`; reference images are `docs/design/foundation/samples/originals/reference-1..5.png`.

| Reference | Gallery block | Measured | Result |
|---|---|---|---|
| 1 and 3 action buttons | Reference specimens, 4.1 Variants | 54 px, 13 px radius, 32 px circular glyph. Fills: primary `#d1f470` with `#e8f5bd` glyph, secondary `#f3f9e0` with lime glyph, destructive grey, disabled and processing as specified. 44 px and 58 px sizes match | Pass |
| 2 contextual feedback | Reference specimens, 10 Action feedback | 54 to 56 px (60 px for the two-line card), 13 px, `#f3f9e0`, 32 px lime glyph at the end. The reference shows a two-line card for every state; the gallery shows the second line only where the caller supplies one, so no new wording was added | Pass (shape), wording unchanged by decision |
| 4 icon actions | Reference specimens, 4.3 Icon Buttons | 44 px circles, 22 to 24 px glyphs, lime fill; the reference draws them at about 88 px, so scale differs and the 44 px target is the rule | Pass |
| 5 selection controls | Reference specimens, 8.1 and 8.2 tabs | Before: shared `Tabs` rendered white, 2 px `#e5e7eb` bordered buttons with a dark underline and no lime selected state. Cause: legacy `.layout .main-content button:not(...)` and `.tabs button:not([data-wc-action])` in `src/styles/inner-pages.css` out-specified the V8 rules in `public-button-theme.css`. After: pale `#f3f9e0` track, lime selected, transparent unselected | Fail, fixed |
| 5 switch, checkbox, radio | Selections and switches | Switch 56 x 32 style with dark thumb on lime, grey off thumb; checkbox 24 px, 8 px radius, lime when selected; radio 24 px lime with dot | Pass |
| none (legacy catalog) | 4.4 Button States | Hand-drawn white outlined 13 px boxes with inline styles, and a literal glyph in "Sending..." | Fail, fixed: now the shared `Button` (secondary, disabled, loading) |
| none | 4 Specimen icon circles (`DesignReference.tsx` 942, 1013) | 36 and 40 px inline-styled circles with a text arrow | Fail, fixed: `IconButton icon="send"` |

Left unchanged in the gallery: the selected tab keeps the inset 3 px bottom bar from `public-button-theme.css` (a non-colour selected indicator, not in the reference image) and Hover, Active/Pressed and Focus in 4.4 now show the same shared component, because a static page cannot hold those states.

## Fixes made in FEAT-003 (source)
| ID | Result | Change |
|---|---|---|
| F1 | Fixed | `.amplify-button--primary` in `src/styles/inner-ux.css`: 54 px, 13 px radius, no border, 18 px / 600, trailing 32 px circular `::after` glyph (same arrow artwork as `[data-wc-action-arrow]`), RTL mirrored |
| F2 | Fixed | `.amplify-button--link`: 44 px minimum, 13 px radius, 17 px / 600 |
| F3 | Fixed | `.amplify-field__show-password`: 44 x 44 px minimum |
| F4 | Unchanged, owner decision | `nav-trigger` and `hdr-cart` 10 px radius are asserted by `scripts/verify_public_navigation_menu.mjs` and sit in the Workspace/control radius 8/10/13 decision |
| F5 | Fixed | `VayuLokLocationActions.tsx`: `IconButton` (public, 44 px, circular lime), local radius, fill and colour CSS removed. Source assertions in `check_nano_climate_presentation.mjs` and `check_nano_climate_refinement.mjs` now quote `ariaLabel=` and `tooltip=` with the same label text |
| F6 | Reclassified and cleaned | The Relay OS code tabs are the shared `Button` with `glyph={false}` (chips and segmented choices carry no disc by design), so the missing glyph is not a defect. The page-local padding, radius, font-size overrides on `.pp-tab` were removed so the shared sizing applies |
| F7 | Not reproduced | Re-probed on `/blog` with Tab focus: wrapper `.blog-search` changes from `#f3f9e0` to `#ebf5d2` and gains a 2 px lime border (`:focus-within`). The earlier probe read the hidden header search field. No change needed |
| F8 | Re-verified | New probe `focus_probe.mjs` compares background, border colour and width, box-shadow, outline, `::before` and `::after` of the focused element and four ancestors with the blurred state, at 390 px, 45 Tab stops on 12 routes. Every visible control changes. Only the cross-origin contact form iframe (`cl-frame`) shows no host-side change, which is the embedded form's own focus handling |
| F9 | Partly fixed | `.wc-langbar` is now `role="complementary"` (removes the `region` finding on 83 routes). Sign-in gates: `AuthGate` content is a `<main>`, and the brand badge in `AuthBrand.tsx` and `WsAuthShell.tsx` is an `<h1>` with no new wording. `ps-tip` contrast is a measurement artefact: it reads 1.68:1 only while the 180 ms fade-in animation is at low opacity and passes once settled. `landmark-unique` on `/anew` is not changed here |
| Notice | Aligned | `PublicNotice` inline: 13 px radius, `#f3f9e0` fill and trailing 32 px glyph through the shared tokens; the 4 px severity edge stays because `check_neutral_status_contract.cjs` asserts it. No markup or wording change |
| Tabs | Fixed | `ui/Tabs.tsx` buttons carry `data-public-ui` so the legacy workspace button rules no longer apply; legacy `.tabs button` rules exclude `[data-wc-tabs]`; dead duplicate `.tabs`/`.tab` blocks removed from `Layout.css` and `Pages.css` |
| Bare buttons | 68 to 63 | Migrated: `VayuLokLocationActions` share (IconButton), `VayuLokSessionAlerts` toggle (secondary Button), `VayuLokCompare` retry (primary sm Button), two `DesignReference` specimen circles (IconButton). Kept: `Header` menu trigger (owner radius decision), `ErrorBoundary` raw buttons (crash fallback must not depend on shared components), `CustomerList` stat card (composite card), Sms/Voice/Inbox remove glyphs (would need a new accessible name) |
| Ratchet | rawButtonTags 15, bareButtonUses 63, rawCheckboxInputs 2, localToggleClasses 8 | `bareButtonUses` lowered from 68 |

Not changed because they are owner decisions: the Workspace `.layout .main-content button` 999 px rules in `inner-pages.css` and `inner-ux.css` (control radius family), Blog/pill simplification, 2 px vs 3 px focus ring, restoring CI gates. The AFTER re-render is in the last section.

## After re-render
Method: clean rebuild (`node scripts/generate-public-pages.js && node scripts/generate-vendor-css.js && npx next build --webpack`), same 90 routes, same six configurations (280, 390, 768, 1024, 1280, 390 RTL), same harness `audit.mjs` and axe-core at 390 and 1280. Raw JSON: `/projects/sandbox/audit2-tools/after/*.json` (outside the repository), Before in `before/`. Chromium only; WebKit still cannot launch here.

Unchanged and passing: all 90 routes return 200 and document overflow is 0 in all six configurations. No new failure group appears in After that was absent in Before (group comparison by rule, component and route count).

| ID | Before | After | Result |
|---|---|---|---|
| F1 Amplify sign-in primary | 52 px, 999px radius, no glyph | 54 px, 13 px radius, 32 px circular glyph (`/workspace`, `/ws` gates, 25 routes) | Fixed |
| F2 Amplify "Forgot your password?" | 33 to 35 px high (touch<44 on 25 routes) | 44 px minimum, no touch<44 finding | Fixed |
| F3 Amplify password toggle | 50x42 px (touch<44 on 19 routes) | 44 px minimum, no touch<44 finding | Fixed |
| F4 `nav-trigger` | 46x46 px, 10 px radius, 90 routes | Same, 90 routes | Unchanged, owner decision (radius 8/10/13, asserted by `verify_public_navigation_menu.mjs`) |
| F5 `nc-location-share` | 44x44 px, 13 px radius, not circular | Circular shared `IconButton`, no finding | Fixed |
| F6 Relay OS tabs | Flagged "no action glyph" | Still listed by the harness (`glyph={false}` by design for segmented choices, local overrides removed) | Reclassified, not a defect |
| F7 Blog search focus | Reported as no change | Wrapper changes `#f3f9e0` to `#ebf5d2` with 2 px lime border on focus | Not reproduced (earlier probe read the hidden header field) |
| F8 other inputs without ring | 19 `input.`, 4 `input.gl-input`, 2 `textarea`, 1 iframe | Same set flagged by the outline probe. The border and background probe found a visible change on all but the cross-origin `cl-frame` iframe | Re-verified, no source change |
| F9 axe at 390 / 1280 | 131 / 129 violations | 3 / 2 violations | Mostly fixed |
| F9 `region` on `.wc-pill` | 64 routes | 0 (`.wc-langbar` is `role="complementary"`) | Fixed |
| F9 `region` on `.brand-badge-label` | 19 routes | 0 | Fixed |
| F9 `landmark-one-main` | 19 routes | 0 (`AuthGate` is a `<main>`) | Fixed |
| F9 `page-has-heading-one` | 25 routes | 0 (brand badge is an `<h1>`, no new wording) | Fixed |
| F9 `color-contrast` `.ps-tip` | 3 routes | 2 routes (`/anew`, a post) | Remaining, fade-in transition sampled mid-animation, not a steady-state colour |
| F9 `landmark-unique` on `/anew` | 1 | 1 | Remaining, owner copy and shelf card structure, not changed |
| Inline notice `c-public-notice` | 8 px radius, white | 13 px radius, `#f3f9e0`, trailing 32 px glyph | Fixed |
| Shared Tabs (gallery) | White, 2 px grey border, no lime selected state | V8 segmented lime selected state | Fixed |
| Bare button ratchet `bareButtonUses` | 68 | 63 | Lowered by 5. rawButtonTags 15, rawCheckboxInputs 2, localToggleClasses 8 unchanged |
| Focus probe, `ps-action` dock | `::after` bar | Same | Owner exception, unchanged |

Remaining harness lines in After (14 groups, all pre-existing and explained above): `.ps-tip` contrast (2 routes), `landmark-unique` (1), Relay OS tab glyph (2 tabs, by design), `.rp-toggle` no glyph (by design), `nav-trigger` radius (owner), and eight focus-probe groups (dock exceptions, inputs whose focus is a border or background change, one cross-origin iframe).

## V4-V14 tracker (after)
| Item | State |
|---|---|
| V4 Forms | Complete for public forms rendered statically. Signed-in forms Pending (account) |
| V5 Search | Complete: Blog search focus verified. Bare 10 px fields stay under the radius owner decision |
| V6 Buttons | Complete for shared components, Amplify gate and migrated bare buttons. Pending owner decisions: `nav-trigger` radius, Workspace 999 px legacy rules |
| V7 Contextual feedback | Complete: card and inline notice aligned |
| V8 Selection | Complete for Tabs, checkbox and switch in the gallery. Public radio and switch are not rendered on static routes |
| V9 Dialogs | Pending: not opened in this audit (earlier fixture captures exist) |
| V10 Tables | Pending: not measured |
| V11 Loading | Pending: not measured |
| V12 Accessibility | Partly complete: axe shows 3 and 2 violations. Screen readers Pending |
| V13 Legal acceptance | Pending: needs live payment test |
| V14 Public typography | Complete: Inter 17 px body, 18 px actions |

## CI status (after)
`gh run list -R wecare-digital/wecare-digital -L 5` (REST) worked again. Newest: Auto-merge success and skipped (2026-12-10T02:22Z); CI failure for "Shop: restore compact five-colour cards and show registered SKUs" (`fix/shop-registered-skus-compact-five-colour-cards-20261210`, 44 s, another branch, not investigated here); CI success for "contracts: stop false failures from harmless refactors" (`chore/contracts-tolerant-matching`, 52 s); Auto-merge success. CI on this branch has not run because nothing is pushed.

## Remaining items
- Needs accounts: signed-in Workspace and WS screens, Vault, checkout payment with a real order, legal acceptance live.
- Needs devices or engines: WebKit/Safari (cannot launch here: missing `libgstreamer`, `libgtk-4`, `cairo-gobject`), physical iOS and Android, foldables, VoiceOver, TalkBack, NVDA.
- Owner decisions, unchanged: `nav-trigger` and `hdr-cart` 10 px radius, Workspace 999 px button rules, Blog/pill simplification, 2 px vs 3 px focus ring, restoring CI gates, dock focus bar exception.
- Earlier run: 13 generated screenshots (704 KB); images are no longer tracked. See [regeneration instructions](../design/foundation/screenshots/README.md).
