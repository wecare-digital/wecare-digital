# Home assessment 3, after #4174 to #4182

Source: live https://wecare.digital/ (cache-busting `?t=`), buildId `_ET-UpNw6SfPi0KcgqrZL`, measured 26 Dec 2026 about 02:00 to 03:30 UTC. Playwright Chromium at the ten views (320x568, 360x800, 390x844, 430x932, 344x882, 673x841, 768x1024, 1024x768, 1280x800, 1440x900), banner open (top and bottom of page) and closed (Reject clicked). Phones and foldables used touch, `isMobile` and an iOS (320, 390, 430) or Android (360, 344, 673) agent. Lighthouse 13.9.1, median of 3. axe-core at 320, 390 and 1280.

Previous assessment: `home-assessment-2.md`.

## Deploy check

I polled `index.html?t=` every 30 seconds from 01:46 to 02:26 UTC (about 40 minutes). The live buildId stayed `_ET-UpNw6SfPi0KcgqrZL` for the whole time.

| Item | Status | Evidence on live |
| --- | --- | --- |
| F2 #4174 | Live | Share row (Contribute, Subscribe, Review, Share) vs chat pill at 320, 344, 360 and 390, banner open and closed: overlap 0px. Clearance above the pill 12px (320) and 13px (344). At 360 and 390 the pill sits right of the share row (horizontal gap 14px at 360). |
| R9 #4175 | Live | Gaps hero to S4 heading, S4 block to "We work in the background", panel section to closing card: 96px at 768, 1024, 1280 and 1440, 64px at 320 to 673 (including 390). |
| S6 #4178 | Live | "Who we are", "Care in everything we do.", "Our services" and six shop cards render at all views. Phone: one swipe row, 224px cards, the second card peeks (row scroll width 1432 in a 358 box). 768 and up: grid. |
| Speed #4182 | Not live | Live HTML has no `data-home-critical-css` (0 matches, 225,978 bytes). The local build of origin/wecare.digital (7f6ab6288) has it. The local build was used for the "after" speed numbers. |

Note: S6 shipped with real shop cards and no contact button, so it differs from `prs/home-s6.html`.

## Speed, before and after

Live and local numbers are not comparable. The earlier baseline came from a local static server (no compression, dev-like CSS: 339 KB unused CSS). Live goes through the CDN (about 41 KB unused CSS). Compare local with local and live with live.

Local build, median of 3 (baseline from `_perf/baseline/summary.md`; "after" is the build with #4182):

| Page | Form | Score before | Score after | LCP before | LCP after | Render-blocking before | after | TBT before | after | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| / | mobile | 84 | 91 | 3303 ms | 2595 ms | 1645 ms | 0 | 34 ms | 117 ms | 0.075 |
| / | desktop | 100 | 100 | 643 ms | 521 ms | 251 ms | 0 | 0 | 0 | 0 |
| /shop/ | mobile | 81 | 82 | 3602 ms | 3603 ms | 1647 ms | 1647 ms (not changed) | 114 ms | 102 ms | 0.001 |
| /contact/ | mobile | 87 | 87 | 3152 ms | 3152 ms | 1646 ms | 1646 ms (not changed) | 15 ms | 17 ms | 0.009 |

Live today (no #4182), median of 3:

| Page | Form | Score | FCP and LCP | TBT | CLS | Render-blocking | Unused CSS | Unused JS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| / | mobile | 99 | 1212 ms | 33 ms | 0.075 | 0 | 41 KB | 30 KB |
| / | desktop | 100 | 294 ms | 0 | 0 | 0 | 42 KB | 30 KB |
| /shop/ | mobile | 99 | 1212 ms | 116 ms | 0.001 | 0 | 40 KB | 30 KB |
| /shop/ | desktop | 100 | 292 ms | 0 | 0 | 0 | 40 KB | 30 KB |
| /contact/ | mobile | 100 | 1209 ms | 16 ms | 0.009 | 0 | 41 KB | 30 KB |
| /contact/ | desktop | 100 | 290 ms | 0 | 0 | 0 | 42 KB | 30 KB |

Reading: on live, LCP is already 1.2s (target 2.5s) with no render blocking. #4182 helps the slow local lab (3.3s to 2.6s). The LCP element on live is the "Who we are" lead paragraph. TBT on local rose 34 to 117 ms (one run set; within lab noise on the 4x throttled CPU, to re-check after #4182 deploys). The TBT of 117 is under 200 ms (good).

## What works

- No horizontal overflow at any of the ten views, banner open or closed (`scrollWidth - innerWidth` = 0).
- No em dash in the visible text at any view.
- axe: 0 violations at 320, 390 and 1280.
- Tap targets: every visible link, button and input is 44px or more at all ten views.
- Chat pill and cookie banner: no overlap at any view (pill and banner rectangles).
- No console errors, page errors or 4xx/5xx responses at any view.
- No text under 16px at any phone or tablet view. Smallest value on desktop: see P2 item 1.
- Spacing rhythm: 64px on phones, 96px from 768, all section gaps equal.
- S6 card colours match /shop/ (amber `#fef3c7`, purple `#ede9fe`, green `#e0f7c8`, blue `#dbeafe`, lime tint `rgba(209,244,112,.22)`, same border colours), in the same order. Card text `#1a3a2a` on these fills: 10.23 to 12.48:1.
- Contrast, header: "WECARE.DIGITAL" `#1a3a2a` on white 12.48:1 (17px); active "Home" on lime `#d1f470` 10.04:1; "Shop" and "Atmos" on `#fcfdfb` 12.23:1 (19px).
- Contrast, code panel (colours as computed, alpha text not blended, so real values are a little lower; white at 72% on black is still about 10:1): title bar text white 88% on `#3b271a` 14.08:1; "One message in. One confirmed order out." `#1a3a2a` on lime 10.04:1; arrow colours on black 11.65 to 14.68:1; body lines white 82 to 86% on black.
- The hero pill stays on one line (h1 40.2px at 390, 55px at 1280).

## Findings

### P1

None. Nothing broken, hidden or under the owner's size and tap rules.

### P2

1. **"Who we are" label is 14px on desktop.** `p.home-who-eyebrow` is 14px at 1280 and 1440 (16px on phones and tablets). It is the only visible text under 16px on Home. Same cause as T2a and T2b. Mocked as row 5 of `prs/home-final-2.html`.
2. **Home CLS 0.075 (phone).** Lighthouse layout-shift element: `section.home-everything` (358 x 2107px at 390), cause "Web font loaded" (`InterVariable-4.1.woff2`). Seen in 2 of 3 runs (0.0753, 0.0755; the third run 0). Phones deliberately skip the font preload (the face is `font-display: swap`, comment in `_document.tsx`), so the whole section reflows when Inter arrives. Row 7. Proposed fix: a fallback face with Inter's metrics (size-adjust, ascent and descent overrides), so the swap moves nothing. Expected CLS under 0.01. Alternative: reserve `min-height` on the section (2107px at 390), which breaks when copy or width changes.
3. **Code section heading is an h3.** "We work in the background" is an h3 under the h2 "Everything you need, in one place", between "Our services" (h3) and "What you notice" (h2). Same visual size as an h2 (32 and 40px). Owner note, row 1. Cards under "Our services" are h4, which is valid.
4. **First command in the code panel is underlined, the other highlight is lime.** The "inbound.receive(message)" line uses an amber underline, while "One message in. One confirmed order out." uses a lime background. Owner note, row 2.
5. **Code section height on phones.** The panel is 608px at 390 (480 at 320, 606 at 673). Owner asked for it taller on mobile. Row 4 proposes 720px up to 673px.
6. **Sub text under "What you notice".** Measured 22px (phones, tablets) and 20px (desktop), titles 24 to 26px, contrast 10:1. It is not under 16px. Owner finds it very small, so row 3 proposes titles 28 and sub text 24 at weight 500 on phones (26 and 22 on desktop). The wording is open: I could not tell from the note whether "very small" means size or weight.

### P3

7. **Desktop left column is short.** At 1280 the "Who we are" column is 173px tall and the card grid 551px (1024: 250 vs 655), so about 340px under the left text is blank. Sticky left column proposed (row 6). Phones and tablets stack, unaffected.
8. **Card heights differ by row on desktop.** At 1280 cards are 237px (rows 1 and 2) and 258px (row 3), 220px wide. On phones all are 274px. Not mocked (consistent within a row, cosmetic).
9. **Remaining phone speed.** Live: unused JS 30 KB (one 65 KB chunk, 29.7 KB unused), legacy JS 15 KB (`Array.prototype.at`, `flat`, `flatMap`, `Object.fromEntries`, `Object.hasOwn`, `trimStart`, `trimEnd`). Small, site-wide. Row 8.
10. **Repeated phrases** (unchanged from assessment 2): "Everyday" in the h1, eyebrow and footer; "Prices" twice; "what you need" in the S4 heading, closing heading and button. "In your language" twice (L1 declined). No change proposed. New on this page: "Care in everything we do." and "We look after every request" say the same thing in the lead (S6 lead: "...and we look after every request"), minor.
11. **Heading section pair.** "Everything you need, in one place" (h2) followed by "Who we are" (eyebrow) and "Care in everything we do." (h3) reads as a block, but the first heading promises a service list and the first thing under it is a company statement. The cards (under "Our services") answer the heading. It reads acceptably. Option: swap the order (cards first). Not proposed.

### CLS source

Single shift, `section.home-everything`, cause Web font loaded, score 0.075. No image or banner shifts. The cookie banner and the pill do not move content.

## Fixed since last assessment

- F2 #4174: share row clears the chat pill at 320 to 359px. Live.
- R9 #4175: 96px gaps from 768. Live.
- S6 #4178: "Who we are" block and shop cards. Live, with real shop cards and no contact button.
- S4 slot (assessment 2 P2 item 1) is gone: the slot holds S6.
- Assessment 2 P3 item 3 (desktop rhythm) is fixed by R9.
- Assessment 2 P3 item 4 (header menu text 15px on desktop): live header links now 17 to 19px.

## Declined, not re-proposed

- H2 hero words
- S4a search
- S4b topic cards
- L1 closing point 2
- W1 ("whatsapp" stays in the panel)
- The contact button under "Who we are" (S6 shipped without it; there is no About page)
- R4 and `home-proposal.html`; a design preview route on the site (#4103, reverted in #4107)
- R8, R5, S1, S3 (replaced)

## Not Home, later (site-wide)

- The same critical-CSS fix for /shop/ and /contact/ (their local render-blocking is still 1647 and 1646 ms).
- Foundation P1 list: `docs/design/foundation/system-states.md`.
- /404 is not linked to the foundation.
- Rename the floating "WhatsApp" support button?

## Mockup

All open items are on `mockups/prs/home-final-2.html` ("Home: final changes", Proposed): HF1 heading level, HF2 lime first command, HF3 sub text, HF4 taller panel on phones, HF5 desktop label 16px, HF6 sticky left column, HF7 CLS fix, HF8 speed items, HF9 T2 card.
