# Baseline audit — 2026-12-06

## Source and provenance

Source inspected: [0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06](https://github.com/wecare-digital/wecare-digital/tree/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06). The source inspection is not a live browser measurement. Key owner-reference files (paths relative to repository root; links pin the inspected revision):

- [Home](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/pages/index.tsx): four keyword colours, H1/body, flow, closing section and mobile reflow.
- [tokens.css](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/styles/tokens.css) and [design-tokens.ts](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/lib/design-tokens.ts): shared CSS/TS role definitions.
- [RotatingPill](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/components/RotatingPill.tsx), [RotatingHero](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/components/RotatingHero.tsx), [clock](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/lib/publicHeroRotation.ts): rotation implementation.
- [Header](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/components/Header.tsx), [BrandLockup](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/components/BrandLockup.tsx), [ClosingBand](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/components/public/ClosingBand.tsx), [Footer](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/components/Footer.tsx).
- [Non-Home actions](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/styles/public-button-theme.css), [form foundation](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/styles/public-commerce-foundation.css), [app shell](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/pages/_app.tsx), [font load](https://github.com/wecare-digital/wecare-digital/blob/0582cc6a7f6ff2dfe81ec8a2e06308ba1280dc06/src/pages/_document.tsx).

## Exact static export census

[Public acceptance run 47593844696](https://github.com/wecare-digital/wecare-digital/actions/runs/47593844696), exact-public-export artifact 15963074731. The archive's then-used build marker declared synthetic merge e717ab063bbe142a9ddfab3ff71a5127d9fba80e; the Git tree is 76741b203248a48a5fe37300655f6d0630f15a34, matching draft PR #2863 head b75b35f5da76b5b14f60e7a040a45c8513469af1 based on b468be55fe82128ba977f2803e5fc07e6f1c9341. Verified SHA-256 of export.tar.gz against export.sha256: 05468e9cd3161da72e633187a159aaa18826e0bd62d5317c2c91023f7af4f554.

Read every generated HTML file in the archive; parsed .rp-mark and its .rp-cyc-word descendants. Counted 1,540 pages with one pill instance each. This is static markup evidence, including generated article pages and redirect exports; not 1,540 independent components, hydrated timing tests, or a count of live routes. Client-only modes must be tested separately.

| Keywords in markup | Count |
| --- | ---: |
| 4 | 1514 |
| 3 | 21 |
| 5 | 2 |
| 2 | 2 |
| 1 | 1 |
| Total | 1540 |

26 instances do not have four words; static and redirect cases require classification rather than forced animation. The four-word instances are not proof of the four-colour standard. Initial rendered fill/dot pairs: green #E0F7C8/#3DA35A (1452), blue #DBEAFE/#2563EB (87), amber #FEF3C7/#F0A818 (1, Home). The source has further per-word colours, so the initial-pair census cannot establish every runtime transition.

| Paths with non-four counts | Existing keywords in export | Count |
| --- | --- | ---: |
| /checkout/ | details (static) | 1 |
| /get-kosh/ | Prepaid cards, Not launched | 2 |
| /udyam-bids/ | Tender discovery, Not launched | 2 |
| /orders/ | orders, payments, invoices | 3 |
| /checkout/status/ and /checkout/success/ | status, confirmation, details (legacy/recovery paths) | 3 each |
| /auth/ | securely, simply, anywhere | 3 |
| /elsewhere/arogya-yatra/ | appointments, coordination, journeys | 3 |
| /shop/contribute/ | Contribution, Review, Receipt | 3 |
| /shop/elsewhere-trip/ | Planning, Itinerary, Travel | 3 |
| /shop/expo-week/ | Destinations, Discovery, Expo access | 3 |
| /shop/elsewhere-visa/ | Preparation, Documents, Tracking | 3 |
| /shop/hunar-prastuti/ | CV, Profile, Pitch deck | 3 |
| /shop/dastavez-legal-reference/ | Research, References, Context | 3 |
| /shop/paperwork/ | Documents, Preparation, Format | 3 |
| /shop/anew/ | Reflection, Perspective, Reading | 3 |
| /shop/guided-resolution/ | Preparation, Guidance, Coordination | 3 |
| /shop/case-submission/ | Case materials, Organisation, Submission | 3 |
| /shop/hunar-kaushal/ | Skills, Learning, Practice | 3 |
| /shop/dastavez-drafting/ | Drafts, Documents, Preparation | 3 |
| /shop/dastavez-registration/ | Paperwork, Filing, Requirements | 3 |
| /shop/merchandise/ | Merchandise, Fit, Delivery | 3 |
| /shop/kiosk/ | Kiosk, Specifications, Delivery | 3 |
| /shop/grahak-os/ | Channels, Workflow, Consultation | 3 |
| /contact/ | submit a request, amend a request, track a request, drop documents, leave a review | 5 |
| /atmos/nano-climate/ | Air, Forecast, Conditions, History, Daylight | 5 |

Nano Climate's source also includes a Weather mode which starts with Weather instead of Air; both lists have five words. Verify both mode paths, preserve selected mode and real capability content; do not make the hero control select modes automatically. Resolve actual four-keyword choices against existing content in implementation, without invented terms or dropping service functions. Shop lists are generated from src/content/shopHeroWords.ts. Other callers include product content, BlogIndexView, OrdersPage, UpcomingProductPage, legal and contact routes, and Relay OS's direct shared-pill consumer. Audit current production again after concurrent changes.

## Source deviations

- Shared CSS and TS still have old forest brand ink in the inspected production source, along with direct literals in local CSS, inline SVG and old UI surfaces. PR #2863 changes some shared roles, not all usages.
- Non-Home common labelled action scope already exists and explicitly excludes Home. The app shell independently enables it for focused checkout. Do not undo that distinction. Source matches do not certify all rendered controls.
- Ordinary field resting border is already zero in public-commerce-foundation.css; focus and invalid states still add a 2px dark outline, phone wrappers use focus-within, search has an extra dark focus stripe. Existing gallery tests assert the outline. Replace the focus behavior and its assertions together, not only the colour.
- RotatingPill and the shared clock are already common; independent word palettes and list lengths are the primary rotation gap. Preserve timer behavior, not another animation.
- Shared RotatingHero's ordinary shell matches Home header reservation and 80/48px hero top padding, but compact variants use 32px desktop bottom and 24px mobile bottom/48px section gap; normal shared mobile spacing is 40px bottom/64px gap. Narrow H1 rules differ from Home's 280–399px clamp. Relay OS uses bespoke 140px top/80px bottom desktop, 110/60px tablet, 115/50px mobile and further <=480px/narrow/landscape overrides. Measure actual header clearance (including inset and illustration position) before unifying. Do not infer actual pixels from one CSS declaration where ancestors, safe areas or overrides also participate.
- Home feature headings use max(public-card-size,24px), while the generic desktop card token is 22px. Home CTA overrides 17px to 18px. Desktop navigation 19px becomes 20px mobile. Field text is 20px desktop/16px mobile. Preserve these actual roles instead of treating all text or actions alike.
- Footer padding is 56/48/40px by breakpoint, not a flat number. Shared policy/share tail sits between main content and footer where present. Focused checkout intentionally omits the promotional tail. Existing ClosingBand borders and interior spacing are separate from input borders.

## Prior draft verification — not release approval

[Release verification 47593844669](https://github.com/wecare-digital/wecare-digital/actions/runs/47593844669): success for draft head b75b35f5da76b5b14f60e7a040a45c8513469af1.

[Acceptance 47593844696](https://github.com/wecare-digital/wecare-digital/actions/runs/47593844696): gallery, static SEO, immutable desktop/phone/fold public jobs succeeded; synthetic checkout failed at chromium prepared-amount-change (assertion expected 0, actual 4, job 145906923673); both live observation jobs failed, including final revision mismatch (expected b468be55fe82128ba977f2803e5fc07e6f1c9341, observed 77b49c1f7a17a34240a33aff10dd4b2fce06bad4). These are observations of that run; investigate the checkout failure from the exact trace, not a presumed cause. Live run cannot certify a changing deployment. Existing PR #2863 remains draft. No real provider transaction or current live visual equivalence is established.

All implementation and acceptance must use fresh exact-revision evidence. This audit does not certify the final palette, rendered contrast, all translations, focus, real device behavior or deployment.
