# Design standard — Home is the reference

## 1. General palette

Use one canonical forest text and icon role (#1A3A2A) and brand-lime action and committed selection role (#D1F470) throughout the public site and shared Workspace controls. The shared `--text` token and TypeScript design tokens agree in both exports; no public-only override. Retain existing secondary forest tone #52635A, white and pale-lime surfaces, approved Home hero and Shop card fills, and the connected public search design.

| Role | Value |
| --- | --- |
| Ordinary text, headings, icons and wordmark | #1A3A2A |
| Secondary forest text | #52635A |
| Actions and committed selection | #D1F470 |
| Ordinary action hover/pressed | #C5E866 |
| Passive hover | #F2F9DE |
| Page and ordinary card background | #FFFFFF |
| Public task outer surface | Transparent / unboxed |

Keep role ownership in tokens.css and design-tokens.ts. Preserve existing contrast-bearing foreground/background pairs, semantic status and provider colours, scientific scales, forced colours, responsive geometry and ordinary Material 3 outlined form fields. No changes to permissions, prices, routes or payment logic.

## 2. Rotating heroes — exactly four

All actual rotating public headline pills use the same four-slot Home colour sequence. The four literal Home keywords are exclusive to Home; other pages keep their relevant truthful vocabulary.

| Slot | Home keyword | Fill | Dot |
| --- | --- | --- | --- |
| 1 | consumers | #FEF3C7 | #F0A818 |
| 2 | enterprises | #EDE9FE | #9849E8 |
| 3 | climate tech | #E0F7C8 | #3DA35A |
| 4 | frontier tech | #DBEAFE | #2563EB |

Owner-approved update, 7 December 2026: replace slot four's former charcoal pair with the existing Royal Blue public accent (#DBEAFE fill, #2563EB dot) in every rotating public hero. The sequence is amber → purple → green → royal blue. This is a deliberate exception for Home's four approved hero colours, not permission to use them on ordinary fields or introduce other colour pairs. Share one palette definition with Home; do not invent a second rotation palette. Map other pages' four existing keywords to the four positions. Preserve their order where possible and retain selected-mode-first behavior in Nano Climate. Require four distinct nonempty, relevant words or phrases; no duplicates, empty strings, generic filler, invented claims, or silent truncation of a functional capability. When a page lacks four supported terms, reconcile against existing page/catalogue content; record the proposed wording for review if not unambiguously supported. Owner update, 7 December 2026: every customer-facing rendered page, including Auth, Shop, Orders, Checkout status/recovery, original invoice and not-launched holding pages, uses four rotating supporting words. Keep actual authentication, payment and product availability headings fixed and truthful; rotating labels must never imply a verified payment or an available product. The 404 redirect is the only public page without a rotating hero; bare Vault and retired-path redirects are not content pages. The ordinary Checkout review and its initial loading shell use the four-word frame “Your order, ready to”, four Home-colour words “review”, “confirm”, “pay”, “continue”, and one concise description “Clear pricing, secure payments.” Like Home, omit the eyebrow badge. Checkout recovery, not-launched states and mode selections must not change meaning.

| Animation property | Existing Home contract |
| --- | --- |
| Keyword interval | 2400 ms |
| Full four-word period | 9600 ms |
| Text opacity/vertical transform transition | 420 ms, cubic-bezier(.16,1,.3,1) |
| Pill background transition | 520 ms, cubic-bezier(.16,1,.3,1) |
| Entrance white shutter | 780 ms, 180 ms delay, cubic-bezier(.16,1,.3,1); finite CSS entrance |
| Dot entrance | 500 ms, 720 ms delay, cubic-bezier(.34,1.56,.64,1) |
| Pill radius | 9999px / fully rounded |
| Pill padding | .02em .3em .02em .22em |
| Pill top margin | .08em |
| Dot diameter / dot-to-word gap | .33em / .18em |
| Pill text | Inherit heading font, weight and ink; internal line-height 1.1 |
| Word cell | Reserve longest intrinsic word/height, allow wrapping and font/translation changes |
| Hit target | Existing interactive pill, minimum 44px; no additional visible button |

Reuse RotatingPill and publicHeroRotation; use RotatingHero for appropriate shells. Keep continuous rotation (1→2→3→4→1), no duplicate clocks, no catching up hidden-tab ticks. Existing native pill interaction pauses and resumes on pointer/keyboard, with correct accessible name and pressed state. Under reduced motion the first/current settled word stays readable without animation; suspend in hidden tabs, remove timers on unmount, preserve semantic screen-reader copy. No layout jump when word, colour, loaded font, locale or mode changes. Default to Home's separate frame line and pill line for comparable headlines; maintain semantic heading structure and wrapping for real content. Existing illustrations and non-hero animations are not subject to the four-keyword rule.

## 3. Typography

Keep Inter and its existing fallback chain, light-only product styling, weights and system text scaling. The document serves the unmodified Inter v4.1 variable WOFF2 locally with swap and the original SIL OFL licence, using the existing Inter family and weights. This hosting change addresses inconsistent external font delivery on phones, not a typography redesign. Preserve the fallback chain for unsupported glyphs and older WebViews. Do not add another typeface. Code/terminal monospace, tabular scientific readings, dense tables and native widgets retain their functional roles.

| Public role | Home value | Weight | Line-height | Tracking |
| --- | --- | --- | --- | --- |
| Hero H1 | clamp(36px,4.3vw,60px) | 600 | 1.04 desktop; 1.1 mobile | -.04em |
| Major section H2 | clamp(28px,3.2vw,40px) | 700 | 1.08 | -1.2px |
| Home feature heading | 24px desktop; shared mobile card scale | 700 | 1.27 | -.25px |
| Narrative body | 20px | 400 | 1.4 | -.125px |
| Supporting UI | 16px | Existing role | Existing role | Existing role |
| Compact data | 17px | Existing role | Existing role | Existing role |
| Metadata | 14px | Existing role | Existing role | Existing role |
| Home CTA | 18px | 600 | Existing component | Existing component |
| Other labelled action | 17px desktop / 18px mobile | 700 | 1.35 | normal |
| Ordinary public field | 20px desktop / 16px mobile | 400 | 1.4 | Existing role |
| Navigation row | 19px desktop / 22px mobile / 20px at 280–340px / 18px below 280px | 600 | 1.25 label | Existing role |
| Navigation group | 15px desktop / 17px mobile (280px and above) | 700 | 1.25 | .025em |
| Header search | 16px desktop / 18px mobile (280px and above) | 400 | 1.3 | Existing role |
| Public brand wordmark | 24px desktop / 22px phone / 21px narrow | 800 | 1.08 | -.5px |

The generic public card token currently equals 22px, whereas Home explicitly uses max(22px,24px) for feature headings. Unify equivalent editorial/feature headings to the Home role; preserve deliberate compact data-card density instead of raising every table or measurement label to 24px. Record any non-equivalent roles. No arbitrary independent desktop or mobile font ladder.

Home's exact responsive rules (CSS pixels):
- At <=767px: hero = clamp(min(34px,calc((100vw - 2 * 16px)/6.75)),9.75vw,40px); section = clamp(28px,7.75vw,32px); card = clamp(22px,5.8vw,24px).
- At 280–399px: Home hero = clamp(27px,9.4vw,32px); Home flow/closing section headings = 28px. At <=279px: Home flow/closing section headings = 26px, with existing extreme reflow rules.
- Preserve a 900px maximum headline measure, 560px hero description measure and 700px existing reading role. Never clip translated text or reduce tap targets to force a screenshot match. Shared hero defaults should match Home; content-dependent narrow wrapping must be tested, not removed indiscriminately.
- Existing normal prose, section/card and mobile rules remain coherent. Use semantic H1/H2 hierarchy, not heading levels chosen for visual size.

## 4. Shared shell and geometry

| Role | Desktop (>=768px) | Phone (<=767px) |
| --- | --- | --- |
| Fixed header height (before safe top) | 108px | 96px |
| Header internal block padding | 18px | 14px |
| Header horizontal padding / page gutter | 24px | 16px |
| Public header logo | 64px | 58px |
| Brand/nav cluster gap | 10px | 8px |
| Space from reserved header to ordinary hero content | 80px | 48px |
| Header reservation + hero start padding (before safe top) | 188px | 144px |
| Headline → existing description | 24px | 24px |
| Major sections / ordinary closing-band clearance | 96px | 64px |
| Main content bottom padding | 48px | 40px |
| Shared content width cap | 1300px | available width |
| Header navigation row target | 46px | 52px |

At <=340px the existing header-only fallback uses 10px inline gutter, 6px brand/nav gap, 54px logo and 21px wordmark. Preserve extreme zoom and safe-area/fold behavior. Header and page shell each account for their actual safe area exactly once; verify bounding rectangles rather than adding duplicate top inset. The logo is centered in the fixed row (nominal logo-edge gap 22px desktop, 19px phone; not the same as CSS padding). Keep the existing logo asset, stacked wordmark and its image fallback, not a new logo.

Home layout uses 4px-based existing tokens with a two-column flow gap of 44px and 64px on phones, with existing tablet stacking. Keep product-specific visuals and grids but align their section boundaries and public gutters. Internal component spacing is not automatically a major-section gap. The ordinary Checkout review and initial shell retain content-fit height but use the exact Home hero top, description, next-section and bottom spacing. Paid Submit Request, Amendment and Pickup checkout use the same Home rhythm, palette and four action words, with the contextual four-word frame “Your request, ready to”. Every content-fit transactional hero uses the same Home top, section and bottom spacing by default; keep content-fit height, not artificial full-screen height. Embedded Nano Climate retains host-owned spacing and its safe pane containment. Do not introduce promotional sections or repeat headers. Workspace keeps its functional navigation layout and dense geometry while using the common visual roles. Do not place a second public header or hero inside private pages.

### Existing bordered closing section

Use ClosingBand for an already-present closing section. Never append one to a route merely for uniformity.

| Role | Existing measurement |
| --- | --- |
| External gap above | 96px desktop / 64px phone (Home section rhythm) |
| Panel fill | existing 22% lime tint |
| Panel border | 2px solid #D1F470 |
| Panel radius | 14px |
| Panel inner padding | clamp(28px,4vw,56px); <=279px clamp(10px,5vw,28px) |
| Eyebrow to title | 14px |
| Title to existing lead | 16px |
| Internal rule | 3px lime |
| Space above / below internal rule | 30px / 30px |
| Existing points | 12px gap; 26px start indent |
| Existing action top margin | 32px |

Home's existing panel title wrapping and responsive heading sizing apply to equivalent sections. Preserve existing copy/links and one-shot scroll reveal, including reduced motion. The panel border is an intentional design element, not a field border. Do not add a new CTA or remove the existing one. Following sections and footer use their existing flow: 48/40px main bottom padding, existing policy/share content where appropriate, not an invented fixed closing-panel-to-footer measurement.

### Shared footer

Use the existing Footer; white, 1px top divider #EEF0E6; top padding 56px above 1024px, 48px at 768–1024px, 40px at <=767px; bottom 40px plus safe bottom. Content cap and safe gutters match header. Public footer logo 50px/20px wordmark desktop and 46px/19px mobile; existing 800-weight stacked wordmark; footer tagline 16px desktop/18px mobile. Preserve existing links, content, translations, and content-fit checkout height.

## 5. Buttons — common lime actions and forest ink

| Property | Home existing closing CTA | Ordinary labelled action on all other public pages |
| --- | --- | --- |
| Reference | Existing Home ClosingBand button | Existing Submit Request theme |
| Actual Home label | Tell us what you need | Preserve each existing action label |
| Surface | #D1F470 | #D1F470 |
| Ink | Forest #1A3A2A | Forest #1A3A2A |
| Minimum height | 52px | 52px |
| Radius | 50px | 6px |
| Font | Inter 18px/600 | Inter 17px desktop,18px phone/700,1.35 |
| Border | Existing 2px perimeter, use forest ink | 0 |
| Text decoration | none | underline 1.5px, offset 4px |
| Hover | existing Home hover surface and lift | #C5E866, underline becomes transparent, no lift/glow |
| Disabled/busy | existing behavior | existing dim/disabled/busy semantics |

Use public-button-theme.css and its explicit scope/opt-ins; Home is excluded. Maintain checkout's independent hidden theme marker even when it omits the promotional tail. Apply common labelled action roles to remaining equivalent components rather than a blanket button selector. Preserve functional icons, link semantics, radio/checkboxes, toggles, chips, pagination, native/provider controls, header buttons, and Workspace density; do not resize every icon into a 52px labelled button. Existing button focus stays visibly accessible, using the appropriate public brand, neutral or system indicator. No new button or click behavior; the Shop catalogue has an explicit colour exception and uses the visible label Open. Owner-approved 10 December 2026 (Option B): all existing Policy Details disclosures (embedded and shared tail) use the same borderless V6 labelled-action geometry as Checkout and reverse its resting colour pair exactly: Checkout uses brand lime (#D1F470) with a soft-lime glyph circle (#E8F5BD); Policy Details uses the same soft lime (#E8F5BD) with a brand-lime chevron circle (#D1F470). Both retain forest ink (#1A3A2A). Policy Details remains a native secondary ActionDisclosure and inherits its existing V6 hover (#EBF5D2), pressed and focus behaviour; open state rotates the chevron without changing the resting pair. Ordinary secondary actions retain #F3F9E0 and their existing glyph colour. Keep forest ink, shared action radius, height, typography and keyboard focus. No field outline or open-state border. Preserve native disclosure behavior, forest ink, focus indicators, forced colours, paragraph accents and sizing; no other action or page background changes.

### Shop catalogue (owner-approved 7 December 2026)

Owner-approved 10 December 2026 refinement: restore compact Shop cards in one horizontally scrollable row with 224px preferred width, 274px minimum height (natural growth for wrapping), 13px card radius, 14px inset (10px at extreme widths), 8px internal gaps, a 36px brand mark, compact 20px title and shared supporting body type, and 16px rail gap. Each card uses the exact Header BrandLockup compact icon-only asset directly on its coloured base (transparent wrapper and image background; no white tile, no wordmark). Show the authoritative product name, short matching colour title accent, concise truthful description and one bottom-aligned full-width Open link using the shared V6 13px radius, 54px minimum and matching pale glyph circle (soft lime for the fifth slot). Show only real eight-character registered product SKUs, including the eight verified draft variant SKUs (display/search only, no change to publication or payment). Preserve existing canonical purchase identity and registered display alias. Non-product navigation actions have no real SKU and display no synthetic reference. Reserved Z codes may remain internal discovery keys, never ProductsTable variants or payable IDs. New commerce variants receive validated eight-character non-Z SKUs automatically. No category filler, price placeholders, price status, direct Checkout or redundant purchase actions on the discovery shelf. Detail pages and guarded Orders destinations retain authoritative price, availability and eligibility; preserve catalogue identity and SKU search. 12 December 2026 refinement: Shop card descriptions must be at most 50 characters. Only real menu destinations appear as cards; the retired Niji Setu master has no public card or link.

Use the Home hero fills and approved stronger corresponding accents, followed by the existing pale-lime Home panel:

| Card fill | Matching border, title accent and Open button |
| --- | --- |
| #FEF3C7 | #F8D477 |
| #EDE9FE | #D8B8F7 |
| #E0F7C8 | #ACDF9E |
| #DBEAFE | #93C5FD |
| Existing pale Home lime tint | #D1F470 |

All normal ink remains forest #1A3A2A. Assign colour pairs before filtering from the shared menu-ordered shelf, preserve touch/keyboard focus and real progress; do not change generated catalogue data or other public/Workspace actions.

The public menu graph determines Shop membership and order for Products, Request and Refer & Earn. Additions, moves and removals follow that graph automatically; catalogue metadata alone cannot resurrect a removed menu destination. MatterCount is one parent card; all four free tools live on its detail page and search terms find the parent. Do not expand tools into separate cards. Keep Niji Setu as a non-navigable family with Parichay and Khata as its actual destinations. Preserve the retired master identity and historical SKU in authoritative catalogue records only, not on the public shelf. Recompute the five-colour sequence from the final full shelf after every insertion, removal or reordering; filtering retains the assigned colour. Eligible new backend publication records need no manual snapshot ordering entry. Air follows Trip in the Elsewhere menu and uses the Trip product layout; it remains an enquiry-only page until its own price, approved artwork and payment registration exist. Backend native-catalog admin checks identity uniqueness, publication route, registered Express, integer-paise price and the complete existing quote calculation before writes and on staff list reads. Archive clears publication flags but never removes historical identities. The staff price preview is not a payment quote. Menu changes still require the normal static release and catalogue projection refresh. Contribute is the single final card, including when it matches a search. Preserve authoritative metadata and direct routes even when a product leaves the discovery shelf.

Use a single shared PublicProgressSlider below the shelf, with 6px track height local to Shop and its existing 44px native control target. Read actual horizontal scroll travel, support pointer/touch/keyboard and RTL, reset to the first match on search, and hide the slider when all matching cards fit or there are no results. Native scrolling remains available before hydration; no autoplay, page overflow or extra arrows. Maintain readable cards at extreme widths and visible forced-colour focus. This is a Shop-only palette and card geometry exception; site-wide search shell and results are separate. Public search uses the approved shared 10px pale-lime field (#F3F9DF), white active surface with a full 2px lime perimeter, forest ink, visible caret and contrasting keyboard focus ring, as described in docs/public-control-foundation.md. The surrounding picker panels retain their geometry. The circular lime microphone preserves its actual Stop glyph and announced recognition state. Forced colours use system colours.

### Orders history and action menu (owner-approved 6 December 2026)

Owner-approved 7 December 2026: every Orders action opens one private, noindex `/orders/request/` page with the chosen action and exact order/invoice selection in a validated browser fragment. Reuse the existing Request hero, shared form panels and authenticated form components. Orders remains a history table only; never place forms above or below it. Paid service and due forms use the existing verified payment rails directly on Request; account forms are not bound to an unrelated order. Invoice children open the exact owned selection and require an explicit download action. Previously issued Orders and Checkout service fragments resolve to the same Request page; do not initiate payment, upload or messaging on navigation. Preserve secure exact-file Vault access and ordinary contribution Checkout after review; retain the existing original-invoice and late-capture protections.

Use the existing brand accent `--public-brand-lime` (#D1F470) as the **default** background for all four static Orders table headers (Order #, Amount, Status, Actions), including touch and narrow viewports. Keep it on hover, without implying sorting or tinting data rows.

One continuous row-action menu, with the existing shared navigation glyphs and search: Submit Request, Request Amendment, Drop Docs, Vault, Shipments (Track, Pickup Request), Leave Review, Subscribe, Referral, View Response, Review & Pay, Contribute, Invoice. No separate Request/Actions section labels. Review & Pay appears only for verified genuine outstanding account invoices, with explicit selection if multiple exist; it must not associate another invoice with the selected order. Invoice children use the existing subnavigation glyph and represent the actual owned original/service invoices, including repeated service invoices distinguished by date and reference, and the existing complete ZIP download chooser. Ineligible invoice actions remain absent. The original history table stays before any attached form; no changes to payment initiation or owner checks.

## 6. Public task forms and ordinary fields

New website checkout requires every displayed customer detail except WhatsApp username, including the complete address for digital products and contributions. An explicit customer-entered “Not applicable” is allowed for organisation, job title, apartment/unit and landmark where none exists; never invent a name or address. Do not display a general required-fields instruction above the form. The name examples John and Doe (John Doe for a full-name field) are placeholders only, never defaults or saved values. Recheck the owned saved details in quote and prepare. On website OTP verification, Auth must retrieve and show the authenticated customer's existing details (or an empty editor only for a definitive PROFILE_REQUIRED response) in the same outlined CheckoutProfile form. Complete and save the owned details before the validated destination opens. Owner-approved restoration, 7 December 2026: all original allowlisted first-party primary menu activations (including Home, Shop and product pages) enter the existing session/profile gate. Complete existing sessions continue after verification; incomplete profiles review first. Exact legacy Auth menu bookmarks retain that gate; no anonymous pre-hydration redirect. Auth renders its editable phone field immediately, but Sign in cannot submit before receiving a server challenge. Terms, Privacy, external and direct public navigation remain available; server authorization is unchanged. Only exact menu-graph destinations may be carried beyond the existing backend return allowlist. Preserve OAuth, request fragments and existing payment-recovery routes. Returning ordinary Checkout customers start with the same editable prefilled fields; saving in Auth never prepares a payment. Preserve F001 Subscribe, original invoice payments and recovery semantics. Owner-approved Material 3 revision: use transparent outlined fields and persistent floating labels across ordinary public forms. The checkout required-field policy does not change the validation of other forms. Dropdowns retain the circular lime arrow. Preserve visible keyboard focus and forced-colour indicators. All controls remain responsive to the available pane width.

Auth, Checkout, Request and Vault task containers use the unboxed Terms/Privacy reading-column layout, with no added outer tint, layout border or shadow. The later owner-approved whole-task decorative perimeter uses the Auth/Vault standard (1px pale lime at rest, 2px lime and two bounded 2.4-second travelling highlights only during actual work). Reserve shared internal spacing (24px desktop, 16px mobile/coarse-pointer/fold, 12px below 360px) within the existing maximum measure. The perimeter is inside the bounds; nested tasks do not add another shared padding layer. Home's own ClosingBand border remains unchanged. Keep quiet internal section and total separators; checkout and paid request item rows show name and catalogue SKU, with monetary values only in the authoritative invoice-aligned price breakdown. Submit Request, Amendment, Pickup and Drop Docs show one Checkout payment action below the total. Preserve distinct upload, recovery, close and nonpayment actions, and keep Orders history separate from the dedicated Request page.

Apply the same transparent task surface and approved decorative perimeter to every attached Orders action (`OrderServiceFrame`), paid Submit Request / Amendment / Pickup including loading and unavailable states, and the invoice chooser. Use the shared 720px Terms/Privacy reading-column measure, page-owned responsive/fold-pane gutters and shared outlined floating-label fields; preserve native control semantics. Subscribe uses the existing adaptive profile/address grid. Keep the Orders page table-only with its continuous action menu, original invoice eligibility, ZIP downloads, prices, provider and payment verification. Do not introduce additional fields or a second panel. Only the shared outermost task frame draws a perimeter; never animate individual fields or nest visual frames. Owner correction: reserve this perimeter for actionable forms, Auth, Vault actions and checkout/payment tasks. Articles, search and navigation, directories, read-only data and reference panels use ordinary shared rows, cards, typography and accessible loading feedback without a task perimeter. The exact-file Vault route retains its separate ownership and access boundaries while sharing the same outer layout.

Checkout's approved Material 3 outlined editor is the shared ordinary public form reference. Use the current shared outlined-field contract (54px ordinary minimum, 13px corners, two-pixel outline, tonal resting and active surfaces, 116px multiline minimum and responsive field typography). Empty short text labels sit inside where the field is wide enough; filled or focused labels float over the top outline. Native date/select, compound phone and explicit placeholder fields retain floated labels. Use the shared 54px labelled-action minimum and 13px action radius. Keep ordinary task containers transparent and unboxed as specified above; field surfaces retain their own approved treatment. Auth phone wrappers, Submit Request, attached Orders actions, Subscribe, Referral, appointment and other public form opt-ins use the same skin. Preserve the distinct existing selection and action roles. Maintain caret, selectable text, labels, existing icon/clear/voice functionality, native date/time/file/select affordances and password/OTP semantics.

Normal pointer and keyboard focus: retain transparent fill, use a 2px forest (#1A3A2A) outline and a brand-lime (#D1F470) floating-label background. Compensate stroke width in padding; no red, glow or decorative shadow. Preserve native and shared circular-arrow affordances. Valid fields return to the secondary forest outline on blur. Use existing explicit validation messages, accessible invalid states and a forest dashed outline where supported. Retain keyboard label emphasis. Policy Details is a native disclosure styled as the lighter borderless Checkout action, never as an outlined text field. Retain system Highlight in forced colours. Search, checkbox/radio, file, range, provider and specialized controls keep their distinct contracts. Test keyboard visibility, contrast and fold-pane reflow; do not change validation, pricing, permissions or payment semantics for any other form.

Keep validation messages, aria-invalid and announced feedback, input types, autocomplete, disable/busy semantics and focus recovery. Error/pending/success cannot be conflated. Do not remove native control boundaries needed for meaningful affordances (checkbox/radio, provider controls, file picker etc.). Forced-colours/high-contrast mode must retain a visible system focus treatment even if the normal theme has no perimeter. Measure actual contrast of indicator against surroundings, normal text >=4.5:1, large text >=3:1, required control state indicators >=3:1 where applicable. Keep 44px existing tap-target role. No blanket outline:none or !important reset.

## 7. Nonvisual invariants

Do not change content, route URLs, link destinations, product availability, pricing, auth, permissions, API requests, cookies, payment or invoice behavior, translations, semantic status labels, scientific values/units/severity, provider attribution, SEO, support functions, or existing mobile/webview behavior. Do not add features, providers or decorative elements. Preserve keyboard operation, screen-reader names, focus return, reduced motion, forced colours and genuine loading/empty/error states. Design unification is complete only after verified release acceptance, not when tokens happen to match.

## Home mobile/fold typography and menu pilot (7 December 2026)

Owner direction: keep larger page-content typography on Home first until approved on devices. Following the explicit request on 7 December 2026 to unify the still-small mobile menu and deploy, promote only the shared public navigation typography, compact spacing and fold-safe menu geometry to Header on all public routes. Do not migrate other page-content typography or Workspace. The original shared values above remain the baseline elsewhere, including Checkout and the three request flows. Transaction visual tests compare the full rendered pre-pilot Home reference in a fresh, script-free copy of the exact exported Home document with the one compiled pilot stylesheet excluded, then reload the unmodified Home immediately after sampling. The Home language picker audit uses a read-only synthetic catalogue in immutable exports and real catalogue reads in live observations. The route-lifetime HomeMobilePilotStyles component is mounted only by Home. It does not alter Inter, colours, copy, route targets, native behavior, or shared root tokens. The public Capacitor app consumes the same export; installed bundles still require native release and device checks.

- Phones (280–767 CSS px), touch tablets/landscape up to 1024 CSS px, and horizontal fold panes: hero 30–44px (34px in hinge mode), section 30–36px (32px hinge), feature 24–26px, narrative 22px, CTA 18px, closing eyebrow 16px, runtime calls 18px and supporting code 16–17px, footer 20px, Stay connected 19px, language controls 18px.
- Navigation rows 22px (20px through 340px), group headings 17px, search 18px, minimum existing mobile row/tap sizes, natural wrapping. Collapse hidden Products continuation row instead of reserving its 44–46px height and margin; consistent 4px inter-group gap. Keep the active scroll cue and its 44px target; no removal of products or requests. Preserve the extreme reflow type baseline below 280px, with gap collapse still active.
- Use actual fold-pane coordinates for the common public menu, intersected with the visual viewport and selected by the trigger; fall back to existing geometry when segment data is unavailable. No user-agent detection. The shared Header owns all navigation type and spacing; HomeMobilePilotStyles no longer sets menu rules. Preserve desktop and extreme zoom behavior.
- Full candidate browser acceptance must record the computed type, menu gap after scrolling to the last product, reappearance of the cue, safe containment in a real emulated hinge, mobile portrait/landscape and desktop, plus exact shared menu typography comparison on Home and non-Home routes. Physical Android/iOS, translated/RTL and increased system text-size are separate acceptance evidence; do not claim native rollout from the website build alone.

## Shared interactive menu and Orders typography (7 December 2026)

Owner requested Contact, Legal Stuff, every menu/submenu entry and the Orders page's Actions menu and history to match the approved public scale. Use one `--public-menu-*` role family for Header and OrderActionsMenu, including portaled menus. All interactive rows (including Contact and Legal Stuff disclosures) use normal case, 600 weight (active destination retains its existing stronger state), 19px desktop, 22px mobile/touch tablet, 20px narrow 280–340px, and 18px extreme reflow. True category labels alone use the existing 15px/17px uppercase style. Secondary descriptions are 14px/16px, search 16px/18px, rows at least 46px/52px. Preserve submenu indentation, focus, existing links, icons and eligibility. Use the same fold-pane intersection for the two popups, retaining existing geometry elsewhere.

Orders explicitly opts into Home's larger mobile title (30–44px; 34px in hinge mode). In Orders history only, mobile data/status 18px, amount 20px, metadata/table headings 16px; narrative 22px. The four-column semantic table remains locally scrollable with 44px copy/action controls. Attached Checkout/request forms retain their shared design and transaction contracts. No Workspace, authentication, payment, provider, app signing or backend changes. Full immutable browser checks and physical native WebView checks remain release evidence, not assumptions from a static build.


## Unified public and Workspace mobile roles (7 December 2026)

The latest owner direction supersedes the Home-only rollout restriction above: extend equivalent typography roles to all public and customer transaction routes, and both Workspace shells. Use the shared enlarged mobile tokens on 280–767px phones, touch viewports through 1024px, and reported horizontal fold panes. Keep desktop and extreme zoom fallbacks. Shared hero 30–44px (34px hinge), section 30–36px (32px hinge), feature 24–26px, body 22px, ordinary form controls 18px, primary CTA 18px (the value Home renders). Compare actual unmodified rendered Home and transaction documents rather than removing a pilot stylesheet. Keep semantic structure, existing spacing/width contracts, local scrolling, approved colours, and functional control distinctions.

Workspace equivalent titles, narrative, navigation, tabs, forms, opted-in tables and dialog typography consume the same roles where suitable. Table header 16px and data 18px on mobile; labels 16px. The compact six-destination bottom bar uses an intentional 11–12px wrapped label exception, at least 44px targets, 76px reserved height and a local horizontal rail for extreme zoom. Do not enlarge scientific readings, fixed-format codes, specialized native controls or dense metadata indiscriminately. No provider, authentication, payment, permission, data access or backend changes. Actual production and installed Android/iOS WebView verification must be recorded separately from immutable export and synthetic component tests. Do not bypass release gates.

### Live product prices and release acceptance

Paid ordinary product pages read the current server catalogue row and require its canonical SKU to match before enabling Checkout. No stale static display amount is used; missing, invalid or unpublished prices show unavailable. Contribute retains its server-confirmed gross amount. The server reprices the basket before payment. New draft products remain nonpayable. Per-order paid request forms retain their selected order, server quote, validation and payment recovery; avoid repeated explanatory copy. The static export checks default language and metadata, and the synthetic browser suite checks live-price changes, missing SKU refusal and language-picker keyboard behavior without contacting payment or translation providers. Full editorial and translated-language quality still requires reviewed content; automated checks do not certify grammar or translation accuracy.

Owner-approved restoration, 7 December 2026: restore all ten removed effects and menu-routing behaviours. Home and every existing shared hero use the original one-shot 780ms shutter (180ms delay) and 500ms dot pop (720ms delay), with the existing eyebrow only where already present (motion superseded by variation 04 below). Implement finite CSS animations at first paint, without a hydration reset or added full-page loader. Keep all existing words, colours, layouts, typography, native pause and 2400ms rotation. Reduced-motion users see the settled design. Auth retries preserve entered data and its 15-second challenge-read deadline; retries do not replay the entrance. Real OTP, profile, quote and payment busy/error states remain truthful. The original allowlisted primary menu login and verified post-login destinations are restored; legal, external and direct URL exceptions are unchanged. Remove the anonymous legacy pre-hydration bypass. ClosingBand restores the original scroll reveal, 620ms divider, 340/430/520ms point stagger and 620ms CTA delay; focus, reduced motion and restored visible scroll cannot leave content hidden. Do not add eyebrow badges or closing panels to routes that lacked them. Mobile, tablet, fold and desktop retain the same visual roles; only measured speed changes are proposed separately.

## 7 December — site-wide foundation follow-up

The normal public shell and owner-verified Vault mount the same PublicPageFoundation for route-lifetime mobile typography, reflow and action-tail geometry. Vault keeps its safe Orders-only share URL, no notice provider, and existing owner-checked redirect boundary. The common native shelf controller is used by the current Shop, Blog and product editorial shelves, and is available to any future applicable public card shelf; it preserves each content source, original colour assignment, legacy archive anchors, and native scrolling. Equivalent editorial/feature headings use the Home feature role. MatterCount's four tools use public content-bottom spacing and the existing common ordinary-field focus and validation contract rather than local conflicting outlines. The appointment form uses the common responsive field and feature type roles; Relay OS secondary sections use shared section spacing. Vault payment option surfaces and headings use shared tokens. Functional dense tables, print reports, scientific/provider graphics, authorization and payment flows remain independent. Do not force a carousel or promotional footer onto unrelated transactional or legal content. 404 remains unchanged. Existing Auth and search follow-ups are owned by their separate PRs. Source contract tests are not proof of all generated URLs or device layouts; run the full release/export and responsive acceptance gates before delivery.
The common shelf also owns track, card dimensions, extreme-reflow padding and progressive native-scroll fallback. Product reading width and tool section spacing, legal subsection headings, travel result headings and panel padding, appointment knowledge headings, public policy-tail padding and receipt supporting/metadata roles consume the common tokens. Receipt amounts, report printing, scientific data, clinical copy and provider behavior are unchanged. The shared hero already owns the four-keyword rotation across the 47 content templates; the 404 redirect is exempt.

The shared shelf uses Home narrative and feature typography without a second local scroll handler. Shop detail narrative and Orders supporting text use common roles; map overlay labels and transactional data retain compact, readable roles. The Contact phone geometry audit checks the existing 360–400px map height (92vw), not the retired 300–380px formula. MatterCount screen presentation uses the shared forest roles; print report exceptions and calculations remain unchanged. No change to map attribution, payment amounts, or authorization.

Owner follow-up: use the shared round 44px lime RSS action on Blog, Anew and every post. The article reading tail uses the five editorial colour pairs in fixed slots: newer amber, older lavender, then green, blue and lime for up to three related articles. Unavailable directions remain neutral and noninteractive. Cards have 13px corners, forest ink, complete wrapping titles and stable fills on hover. Reading-tail navigation is visible at first paint with no entrance observer. Preserve existing category neighbours, relatedness scoring, RSS URL and accessibility.

Owner follow-up — common editorial masthead: every Blog index, topic, paginated archive and individual post uses BlogHero with the same Blog badge, Notes on frame, clarity/practice/meaning/change rotation and fixed description. The article title is its unique h1 inside a 700px maximum reading column centered in the safe content pane; body paragraphs retain logical-start alignment and Home typography. Titles, excerpts, authors and tag labels use the shared forest ink; unavailable adjacent directions remain muted and neutral. Keep category navigation and round RSS available, including an empty archive or an article without related posts. Search continues using its existing common controls and destinations. Preserve canonical metadata, category links, native shelf progress and accessibility.

Owner-approved editorial follow-up: common Blog masthead has no supporting description; per-post SEO descriptions remain metadata/preview copy only. Article title, existing category and actual author form the header. Keep complete narrative in vertically stacked, naturally expanding 13px cards grouped by existing headings, repeating the five shared palette pairs. No article pagination, clipping or invented headings; long articles may have native section anchors. Normalize known migration space/line-break artifacts and exact duplicate title/byline at the edges only, preserving stored content, rich marks, lists and original links. Quote blocks remain readable inside their section. Shared tags use the same stable five color pairs and forest ink. Keep Newer/Older and circular RSS, and use a native Continue reading shelf with up to six real category recommendations and the shared draggable progress control only when overflow exists.

Reading refinement: remove empty migrated Markdown markers and empty rich structural wrappers, preserve formatting and links across split runs, preserve authored heading levels through h6 and paragraphs in real list items, and keep loose numbered lists as one sequence. Do not manufacture subtitles from SEO metadata. Continue reading uses a compact title-only native shelf variant (up to 300px card width, no imposed Shop card minimum height) with shared colors and scroll progress; other shelves retain their original dimensions.

### Approved menu refinement — 7 December 2026

Use the same shared search skin and stationary header without the separator on Home and every desktop/mobile public menu. The menu's native body scrolls independently, with outer scrolling available at extreme reflow. Keep all existing navigation artwork, 24px icon footprint, typography, logo, active lime rows, hierarchy, cart, login gate and legal/external exceptions. The "More products" continuation uses the shared pale-lime surface with its original lime circle and downward double-chevron, full width, minimum 44px target and no empty row when hidden. No new hero, colour or animation changes. Search result/clear/voice semantics and localized labels remain intact. Verify the actual exported responsive menu, not just the source contract.

Editorial palette follow-up: stable article slug determines the initial shared color pair; every subsequent article section, adjacent navigation slot and Continue reading card advances the same five-color cycle. Even single-card posts vary across the archive. Shared forest ink (#1a3a2a) applies to all active editorial card text. All pastel fills must pass AAA normal text contrast; accent-backed labels must pass AA, including lime tint composited on the public background. Tags retain stable per-tag identity. Keep compact recommendation dimensions and the existing shared progress control unchanged. Unavailable adjacent links remain the established neutral disabled state.

### Search refinement — 7 December 2026

Use the pale-lime #F3F9E0 default and #EBF5D2 active tonal surface with a stable lime accent and 10px field corners. Use existing homepage Inter body typography tokens and preserve compact density. Replace the dark outer search keyboard outline with an accessible inner focus line, retain forced-colours outlines. The #3032 stationary menu header (separator removed on 20 December 2026), original icons and full-width continuation remain intact. Rank genuine lexical matches before typo fallback; group by actual menu hierarchy and highlight literal matched text. See docs/public-control-foundation.md.

### Owner-approved eyebrow and contribution-label refinement — 7 December 2026

Historical 7 December motion (superseded for BrandBadge by variation 04 below): existing non-Home RotatingHero eyebrow wrappers used a 480ms one-shot fade/rise. No new badges, no change to Home, no new closing/Stay connected effects. Reduced motion remains settled. Preserve all hero text, artwork, typography, dimensions, rotation, shutter, dot, closing effects, header, search and login behaviour. In PublicShare, the Contribute trigger's accessible label and dropdown title omit the ₹300 amount. Retain the rupee icon, dropdown, Give back, Checkout link, appreciation note, payment configuration and server-priced review; this is not direct checkout or a pricing change. Require the focused read-only desktop/mobile browser regression on the exact static export before release.

Migrated single-paragraph fallback: if the complete article has one unformatted plain-text paragraph of at least 140 words and enough genuine sentence boundaries, add readable paragraph breaks at sentence boundaries only. Keep the existing reading card and original words, punctuation and sequence; no invented subtitles, database writes, SEO changes, progress-control changes or reshaping authored rich content. The reported stimulating-risk article is an acceptance sample when present in the sitemap.


### Compact search results — 7 December 2026

Retain intelligent ranking and grouping, but distinguish search results from the full navigation catalogue. Use 18px/500 Inter titles, 14px/400 contextual metadata, a white resting result surface, shared pale-lime hover and brand-lime current selection. Remove decorative result SVGs, permanent best-match fills, and decorative row sweeps. For four or fewer results, show the real family inline with the description and hide the group heading visually while preserving its accessible label. Retain 44px minimum interaction targets and literal match emphasis using weight rather than an additional fill. Keep the shared input colors and controls; replace the curved keyboard shadow in the menu only with a short straight contrasting focus indicator, and retain forced-colors system outlines.

### Owner-approved Home motion and measured performance refinement — 7 December 2026

Keep Home free of a main eyebrow and preserve all current content, SVG artwork, typography, responsive layout, original white shutter/dot/word loop, continuous WorkflowTerminal and closing divider/points/CTA. Home fixed text rises 8px from .75 opacity over 480ms; description uses 450ms after 120ms; the three explanation points use 480ms with 0/120/240ms starts on first viewport entry. Everyday Bharat alone adds the 480ms eyebrow effect to the existing closing reveal. PublicShare's Stay connected eyebrow uses the same 480ms .3 opacity/8px/.97 scale effect; the original Contribute, Subscribe and Share icons animate 450ms from .35 opacity/8px/.9 scale at 200/320/440ms. Fine desktop pointers gain a 2px lift, touch and reduced-motion do not. Never hide static content; skip new scroll entrance if already visible at hydration, settle on focus or motion preference changes, disconnect observers. Retain the amount-free Contribute dropdown, actual server price, checkout destination, login gate, OTP and authorization. Keep continuous terminal motion (no new viewport gate).

Technical scope: share only in-progress same-token non-cancellable profile reads, bound their read to 15 seconds and discard immediately on settlement; independently abortable requests remain independent. Existing server-owned refresh is coalesced for the same CSRF/session revision; eliminate its duplicate hint read. Coalesce open-menu geometry to one frame and avoid unchanged translated-alias state copies. Inline the exact pinned Inter face from the existing stylesheet, retain the original preload/fallback, prioritize the original public header logo, and use immutable cache rules only for the pinned WOFF2 filename and hashed public CSS. Do not cache private/API responses or change other cache rules. No speculative font metric overrides, new scripts, or artwork changes.

Predeployment evidence: revision-pinned baseline and candidate static exports on the same runner, three cold samples per route/device with fixed CPU/network settings, actual FCP/LCP/CLS and menu interaction duration (lab, not field INP); warm browser asset transfer under the exact revision's public cache rules; synthetic read-only Auth/profile counts; desktop/mobile/reduced-motion animation starts, settled geometry, menu search/gate, no-JS content, and contribution dropdown. No provider calls or customer mutations. Report measurements and block material regressions; CDN behaviour and field p75 metrics are separate from loopback lab measurements.

### Shared eyebrow and public form layout — 9 December 2026

Owner-approved variation 04 supersedes the former whole-eyebrow fade/rise and 1.2-second colour arrival. Every existing BrandBadge reveals only its existing SVG mark once over 480ms (opacity .35 to 1, scale .7 to 1, cubic-bezier(.16,1,.3,1)); the lime surface, forest ink, label and layout remain static. Reduced-motion and forced-colours modes skip the reveal. The four Home colours remain exclusive to the rotating hero headline; its shutter, dot, words, timing and pause are unchanged. Do not add a new badge or mark. Text-only Everyday Bharat and Stay connected retain their separately approved viewport motion. Terms/Privacy's 720px reading column defines `--public-task-measure` for Auth, customer details, checkout and payment recovery, request forms and loading states, invoice selection, appointment planning, legal acceptance and owner-verified Vault. Keep actual form fields, buttons, menus, notices required for the task, data tables, policy contents rails and access gates intact.

### Public layout roles and acceptance

Ordinary customer tasks share `public-auth-task-container` and the Terms/Privacy 720px measure. The available width must be used, not merely fall below 720px; parent grids, including Arogya Yatra, use that same measure. Specialist input layouts may use `public-unboxed-layout` with their existing widths (940px travel conversation, full content for Green Ledger). These roles share one transparent skin without adding a wrapper; the approved opt-in frame reserves internal spacing without altering the maximum measure. Keep travel tabs and result cards, Orders' owner-approved table outline, Vault payment options, policy contents, maps, catalogue and Workspace data panels, and overlays intact. Remove conflicting local outer-card CSS. The 54px contract applies to ordinary labelled actions; compact actions and native pickers retain their own approved roles. Do not introduce copy or change provider logic.
