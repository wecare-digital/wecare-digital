# Design standard — Home is the reference

## 1. General palette

Use only existing Home values for general brand presentation. Reuse CSS roles and keep shared TypeScript tokens synchronized. On 7 December 2026 the requester asked to restore the earlier public font colour after reviewing mobile navigation. The generated public stylesheet restores the previous forest brand/label ink and active navigation ink through dedicated roles; Workspace and the shared neutral text/semantic roles retain their existing values. No new blue, navy, indigo, purple or grey general-interface palette.

| Role | Target existing value |
| --- | --- |
| Page and ordinary card background | #FFFFFF |
| Shared neutral text and Workspace ink | #1A1A1A |
| Public brand/label ink (public brand token, navigation, icons, linked controls) | #1A3A2A |
| Public selected navigation ink | #0F2A1D |
| Hero and section headings | rgba(0,0,0,0.95) |
| Narrative body | rgba(0,0,0,0.898) |
| Existing secondary text where needed | rgba(0,0,0,0.60), with verified contrast |
| Home action fill and selected-state accent | #D1F470 |
| Ordinary fields and non-Home labelled actions | rgba(209,244,112,0.22), visually #F5FDE0 on white |
| Existing hover surface | #F2F9DE |
| Existing bright-lime hover token | #C5E866, only for its existing appropriate role |
| Closing panel rule/border | #D1F470 |
| Existing subtle footer divider | #EEF0E6 |

Keep #1A3A2A and #0F2A1D limited to the two restored public ink roles in tokens.css and the public export override; do not reintroduce component-local hardcodes or change Workspace, narrative, severity or provider colours. Shared compatibility aliases remain neutral in the Workspace export. Do not treat the computed #F5FDE0 swatch as a new independent token. Keep the actual tint expression, compositing it only over appropriate surfaces.

Ordinary cards and secondary surfaces should be white; use the existing soft lime selectively for interactive fields/actions, not for every container. Keep purposeful existing dividers and component geometry. Do not introduce a replacement grey palette. Existing secondary text opacity, the Home frontier-tech hero pair, branded assets, editorial accents, meaningful message/delivery status hues, scientific scales, maps, illustrations and third-party payment controls are role-specific exceptions, not general brand colours. Ordinary errors and warnings remain visibly distinct using existing explicit wording and icons; never paint an error as lime success. Preserve native/forced-colour behavior. Do not blindly replace semantic colours.

## 2. Rotating heroes — exactly four

All actual rotating public headline pills use the same four-slot Home colour sequence. The four literal Home keywords are exclusive to Home; other pages keep their relevant truthful vocabulary.

| Slot | Home keyword | Fill | Dot |
| --- | --- | --- | --- |
| 1 | consumers | #FEF3C7 | #F0A818 |
| 2 | enterprises | #EDE9FE | #9849E8 |
| 3 | climate tech | #E0F7C8 | #3DA35A |
| 4 | frontier tech | #DBEAFE | #2563EB |

Owner-approved update, 7 December 2026: replace slot four's former charcoal pair with the existing Royal Blue public accent (#DBEAFE fill, #2563EB dot) in every rotating public hero. The sequence is amber → purple → green → royal blue. This is a deliberate exception for Home's four approved hero colours, not permission to use them on ordinary fields or introduce other colour pairs. Share one palette definition with Home; do not invent a second rotation palette. Map other pages' four existing keywords to the four positions. Preserve their order where possible and retain selected-mode-first behavior in Nano Climate. Require four distinct nonempty, relevant words or phrases; no duplicates, empty strings, generic filler, invented claims, or silent truncation of a functional capability. When a page lacks four supported terms, reconcile against existing page/catalogue content; record the proposed wording for review if not unambiguously supported. Retain genuinely static transactional and unavailable-product headings as static, not a fake rotating product promise. The ordinary Checkout review and its initial loading shell use the four-word frame “Your order, ready to”, four Home-colour words “review”, “confirm”, “pay”, “continue”, and one concise description “Clear pricing, secure payments.” Like Home, omit the eyebrow badge. Checkout recovery, not-launched states and mode selections must not change meaning.

| Animation property | Existing Home contract |
| --- | --- |
| Keyword interval | 2400 ms |
| Full four-word period | 9600 ms |
| Text opacity/vertical transform transition | 420 ms, cubic-bezier(.16,1,.3,1) |
| Pill background transition | 520 ms, cubic-bezier(.16,1,.3,1) |
| Entrance white shutter | 780 ms, 180 ms delay, same easing; one-shot |
| Dot entrance | 500 ms, 720 ms delay, existing spring easing |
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

Home layout uses 4px-based existing tokens with a two-column flow gap of 44px and 64px on phones, with existing tablet stacking. Keep product-specific visuals and grids but align their section boundaries and public gutters. Internal component spacing is not automatically a major-section gap. The ordinary Checkout review and initial shell retain content-fit height but use the exact Home hero top, description, next-section and bottom spacing. Paid Submit Request, Amendment and Pickup checkout use the same Home rhythm, palette and four action words, with the contextual four-word frame “Your request, ready to”. Other compact transactional modes keep their existing geometry. Do not introduce promotional sections or repeat headers. Workspace keeps its functional navigation layout and dense geometry while using the common visual roles. Do not place a second public header or hero inside private pages.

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

Use the existing Footer; white, 1px top divider #EEF0E6; top padding 56px above 1024px, 48px at 768–1024px, 40px at <=767px; bottom 40px plus safe bottom. Content cap and safe gutters match header. Public footer logo 50px/20px wordmark desktop and 46px/19px mobile; existing 800-weight stacked wordmark; footer tagline 16px desktop/18px mobile. Preserve existing links, content, translations, and compact checkout exceptions.

## 5. Buttons — Home and the approved Shop catalogue action are scoped exceptions

| Property | Home existing closing CTA | Ordinary labelled action on all other public pages |
| --- | --- | --- |
| Reference | Existing Home ClosingBand button | Existing Submit Request theme |
| Actual Home label | Tell us what you need | Preserve each existing action label |
| Surface | #D1F470 | rgba(209,244,112,.22) |
| Ink after reset | Existing neutral Home ink | Public brand ink #1A3A2A |
| Minimum height | 52px | 52px |
| Radius | 50px | 6px |
| Font | Inter 18px/600 | Inter 17px desktop,18px phone/700,1.35 |
| Border | Existing 2px perimeter, use existing black ink | 0 |
| Text decoration | none | underline 1.5px, offset 4px |
| Hover | existing Home hover surface and lift | #F2F9DE, underline becomes transparent, no lift/glow |
| Disabled/busy | existing behavior | existing dim/disabled/busy semantics |

Use public-button-theme.css and its explicit scope/opt-ins; Home is excluded. Maintain checkout's independent hidden theme marker even when it omits the promotional tail. Apply common labelled action roles to remaining equivalent components rather than a blanket button selector. Preserve functional icons, link semantics, radio/checkboxes, toggles, chips, pagination, native/provider controls, header buttons, and Workspace density; do not resize every icon into a 52px labelled button. Existing button focus stays visibly accessible, using the appropriate public brand, neutral or system indicator. No new button, button label or click behavior.

### Shop catalogue (owner-approved 7 December 2026)

Use the approved multi-colour reference: a single horizontal row of product cards with Home's canonical hero fills (amber #FEF3C7, purple #EDE9FE, green #E0F7C8, royal blue #DBEAFE) followed by the existing pale Home lime panel tint. Derive catalogue order from the same PUBLIC_NAV_COLUMNS tree as Header: Products and all child destinations first, Request actions in menu order, then Partner entries. Insert existing off-menu child tools next to their parent; retain all other authoritative catalogue rows (including Contribute) after menu destinations. Any new menu product automatically gets a browse-only card until the authoritative commerce projection supplies pricing/SKU. Assign the five fills before filtering. Use the restored public forest brand role for card text, titles, SKU and price, not local colour literals. Reuse Home's exact BrandLockup compact icon-only mark in a white tile, with a short lime title accent; no separate product artwork. Retain the brand-lime perimeter, 13px card radius and full-width bright brand-lime `Open` action (6px shared button radius, no underline). Preserve authoritative commerce names, SKUs, descriptions, live prices, availability, Open in Orders and Checkout eligibility. Public child pages and existing free tools absent from the commerce projection may be listed as browse-only destinations, with honest Pricing not listed / Not launched / Free tool status, no fabricated SKU, amount or Checkout action. The actual catalogue replaces a browse-only row on matching slug/path when published. The retired Niji Setu purchase row remains unavailable without navigation; its separately published child pages may be browsed. Keep full details and price gates authoritative; do not modify the generated commerce projection.

Use a single shared PublicProgressSlider below the shelf, with 6px track height local to Shop and its existing 44px native control target. Read actual horizontal scroll travel, support pointer/touch/keyboard and RTL, reset to the first match on search, and hide the slider when all matching cards fit or there are no results. Native scrolling remains available before hydration; no autoplay, page overflow or extra arrows. Maintain readable cards at extreme widths and visible forced-colour focus. This is a Shop-only palette/mark exception; site-wide search shell and results are separate. Public search uses the connected white frame, lime top edge, recessed pale-lime typing area, 13px outer and 9px inner corners, forest brand ink and accessible focus described in docs/public-control-foundation.md. An enabled microphone retains the same surface and forest ink in idle and listening; its actual Stop glyph and announced recognition state change. Forced colours use system colours.

### Orders history and action menu (owner-approved 6 December 2026)

Owner-approved 7 December 2026: every Orders action opens one private, noindex `/orders/request/` page with the chosen action and exact order/invoice selection in a validated browser fragment. Reuse the existing Request hero, shared form panels and authenticated form components. Orders remains a history table only; never place forms above or below it. Paid service and due forms use the existing verified payment rails directly on Request; account forms are not bound to an unrelated order. Invoice children open the exact owned selection and require an explicit download action. Previously issued Orders and Checkout service fragments resolve to the same Request page; do not initiate payment, upload or messaging on navigation. Preserve secure exact-file Vault access and ordinary contribution Checkout after review; retain the existing original-invoice and late-capture protections.

Use the existing brand accent `--public-brand-lime` (#D1F470) as the **default** background for all four static Orders table headers (Order #, Amount, Status, Actions), including touch and narrow viewports. Keep it on hover, without implying sorting or tinting data rows.

One continuous row-action menu, with the existing shared navigation glyphs and search: Submit Request, Request Amendment, Drop Docs, Vault, Shipments (Track, Pickup Request), Leave Review, Subscribe, Referral, View Response, Review & Pay, Contribute, Invoice. No separate Request/Actions section labels. Review & Pay appears only for verified genuine outstanding account invoices, with explicit selection if multiple exist; it must not associate another invoice with the selected order. Invoice children use the existing subnavigation glyph and represent the actual owned original/service invoices, including repeated service invoices distinguished by date and reference, and the existing complete ZIP download chooser. Ineligible invoice actions remain absent. The original history table stays before any attached form; no changes to payment initiation or owner checks.

## 6. Public task forms and ordinary fields

New website checkout requires every displayed customer detail except WhatsApp username, including the complete address for digital products and contributions. An explicit customer-entered “Not applicable” is allowed for organisation, job title, apartment/unit and landmark where none exists; never invent a name or address. Recheck the owned saved details in quote and prepare. Preserve F001 Subscribe, original invoice payments and recovery semantics. For the shared ordinary public form foundation, use transparent fields, no box border, a light resting underline and the existing brand-lime focus underline. The checkout required-field policy does not change the validation of other forms. Dropdowns use the existing circular lime arrow and lime bottom border. Supplement keyboard focus with visible label emphasis and preserve forced-colour indicators. All controls remain responsive to the available pane width.

Auth, Checkout and Request task containers reuse Home's pale panel tint and 14px radius but have no perimeter border. Home's own ClosingBand border remains unchanged. Keep quiet internal section and total separators; checkout and paid request item rows show name and catalogue SKU, with monetary values only in the authoritative invoice-aligned price breakdown. Submit Request, Amendment, Pickup and Drop Docs show one Checkout payment action below the total. Preserve distinct upload, recovery, close and nonpayment actions, and keep Orders history separate from the dedicated Request page.

Apply the same borderless task surface to every attached Orders action (`OrderServiceFrame`), paid Submit Request / Amendment / Pickup including loading and unavailable states, and the invoice chooser. Use the shared maximum 680px form measure, responsive/fold-pane padding, transparent ordinary fields and the brand-lime focus underline; preserve native control semantics. Subscribe uses the existing adaptive profile/address grid. Keep the Orders page table-only with its continuous action menu, original invoice eligibility, ZIP downloads, prices, provider and payment verification. Do not introduce additional fields, a perimeter outline or a second panel. The exact-file Vault route remains separate.

Checkout's continuous underline editor is the shared ordinary public form reference. Use a square transparent field, 2px resting light underline, 52px ordinary field height, 116px multiline minimum, 10px block and 2px inline padding where native affordances permit, and responsive field font. Preserve existing task panel tint and 14px radius. Auth phone wrappers, Submit Request, attached Orders actions, Subscribe, Referral, appointment and other public form opt-ins use the same skin. Preserve the distinct existing selection and action roles. Maintain caret, selectable text, labels, existing icon/clear/voice functionality, native date/time/file/select affordances and password/OTP semantics.

Normal pointer and keyboard focus: keep the transparent fill and change only the existing 2px bottom underline to brand lime (#D1F470). No rectangular field border, red, dark border, glow or geometry shift. Native and shared circular-arrow form dropdowns keep their affordances; shared dropdown triggers retain their lime bottom line. Valid fields return to the light divider on blur. Distinguish validation through existing explicit messages and accessible invalid-state semantics rather than dark or red field borders. Underline the existing associated label on keyboard focus; the lime line alone is insufficient evidence of contrast compliance. Retain system Highlight in forced colours. Search, checkbox/radio, file, range, provider and specialized controls keep their distinct contracts. Test keyboard visibility, contrast and fold-pane reflow; do not change validation, pricing, permissions or payment semantics for any other form.

Keep validation messages, aria-invalid and announced feedback, input types, autocomplete, disable/busy semantics and focus recovery. Error/pending/success cannot be conflated. Do not remove native control boundaries needed for meaningful affordances (checkbox/radio, provider controls, file picker etc.). Forced-colours/high-contrast mode must retain a visible system focus treatment even if the normal theme has no perimeter. Measure actual contrast of indicator against surroundings, normal text >=4.5:1, large text >=3:1, required control state indicators >=3:1 where applicable. Keep 44px existing tap-target role. No blanket outline:none or !important reset.

## 7. Nonvisual invariants

Do not change content, route URLs, link destinations, product availability, pricing, auth, permissions, API requests, cookies, payment or invoice behavior, translations, semantic status labels, scientific values/units/severity, provider attribution, SEO, support functions, or existing mobile/webview behavior. Do not add features, providers or decorative elements. Preserve keyboard operation, screen-reader names, focus return, reduced motion, forced colours and genuine loading/empty/error states. Design unification is complete only after verified release acceptance, not when tokens happen to match.

## Home mobile/fold typography and menu pilot (7 December 2026)

Owner direction: keep larger page-content typography on Home first until approved on devices. Following the explicit request on 7 December 2026 to unify the still-small mobile menu and deploy, promote only the shared public navigation typography, compact spacing and fold-safe menu geometry to Header on all public routes. Do not migrate other page-content typography or Workspace. The original shared values above remain the baseline elsewhere, including Checkout and the three request flows. Transaction visual tests compare the full rendered pre-pilot Home reference in a fresh, script-free copy of the exact exported Home document with the one compiled pilot stylesheet excluded, then reload the unmodified Home immediately after sampling. The Home language picker audit uses a read-only synthetic catalogue in immutable exports and real catalogue reads in live observations. The route-lifetime HomeMobilePilotStyles component is mounted only by Home. It does not alter Inter, colours, copy, route targets, native behavior, or shared root tokens. The public Capacitor app consumes the same export; installed bundles still require native release and device checks.

- Phones (280–767 CSS px), touch tablets/landscape up to 1024 CSS px, and horizontal fold panes: hero 30–44px (34px in hinge mode), section 30–36px (32px hinge), feature 24–26px, narrative 22px, CTA 20px, closing eyebrow 16px, runtime calls 18px and supporting code 16–17px, footer 20px, Stay connected 19px, language controls 18px.
- Navigation rows 22px (20px through 340px), group headings 17px, search 18px, minimum existing mobile row/tap sizes, natural wrapping. Collapse hidden Products continuation row instead of reserving its 44–46px height and margin; consistent 4px inter-group gap. Keep the active scroll cue and its 44px target; no removal of products or requests. Preserve the extreme reflow type baseline below 280px, with gap collapse still active.
- Use actual fold-pane coordinates for the common public menu, intersected with the visual viewport and selected by the trigger; fall back to existing geometry when segment data is unavailable. No user-agent detection. The shared Header owns all navigation type and spacing; HomeMobilePilotStyles no longer sets menu rules. Preserve desktop and extreme zoom behavior.
- Full candidate browser acceptance must record the computed type, menu gap after scrolling to the last product, reappearance of the cue, safe containment in a real emulated hinge, mobile portrait/landscape and desktop, plus exact shared menu typography comparison on Home and non-Home routes. Physical Android/iOS, translated/RTL and increased system text-size are separate acceptance evidence; do not claim native rollout from the website build alone.

## Shared interactive menu and Orders typography (7 December 2026)

Owner requested Contact, Legal Stuff, every menu/submenu entry and the Orders page's Actions menu and history to match the approved public scale. Use one `--public-menu-*` role family for Header and OrderActionsMenu, including portaled menus. All interactive rows (including Contact and Legal Stuff disclosures) use normal case, 600 weight (active destination retains its existing stronger state), 19px desktop, 22px mobile/touch tablet, 20px narrow 280–340px, and 18px extreme reflow. True category labels alone use the existing 15px/17px uppercase style. Secondary descriptions are 14px/16px, search 16px/18px, rows at least 46px/52px. Preserve submenu indentation, focus, existing links, icons and eligibility. Use the same fold-pane intersection for the two popups, retaining existing geometry elsewhere.

Orders explicitly opts into Home's larger mobile title (30–44px; 34px in hinge mode). In Orders history only, mobile data/status 18px, amount 20px, metadata/table headings 16px; narrative 22px. The four-column semantic table remains locally scrollable with 44px copy/action controls. Attached Checkout/request forms retain their shared design and transaction contracts. No Workspace, authentication, payment, provider, app signing or backend changes. Full immutable browser checks and physical native WebView checks remain release evidence, not assumptions from a static build.


## Unified public and Workspace mobile roles (7 December 2026)

The latest owner direction supersedes the Home-only rollout restriction above: extend equivalent typography roles to all public and customer transaction routes, and both Workspace shells. Use the shared enlarged mobile tokens on 280–767px phones, touch viewports through 1024px, and reported horizontal fold panes. Keep desktop and extreme zoom fallbacks. Shared hero 30–44px (34px hinge), section 30–36px (32px hinge), feature 24–26px, body 22px, ordinary form controls 18px, primary CTA 20px. Compare actual unmodified rendered Home and transaction documents rather than removing a pilot stylesheet. Keep semantic structure, existing spacing/width contracts, local scrolling, approved colours, and functional control distinctions.

Workspace equivalent titles, narrative, navigation, tabs, forms, opted-in tables and dialog typography consume the same roles where suitable. Table header 16px and data 18px on mobile; labels 16px. The compact six-destination bottom bar uses an intentional 11–12px wrapped label exception, at least 44px targets, 76px reserved height and a local horizontal rail for extreme zoom. Do not enlarge scientific readings, fixed-format codes, specialized native controls or dense metadata indiscriminately. No provider, authentication, payment, permission, data access or backend changes. Actual production and installed Android/iOS WebView verification must be recorded separately from immutable export and synthetic component tests. Do not bypass release gates.
