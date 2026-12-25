# Home assessment 2, after #4162 to #4171

Source: local `next dev` build of `docs/home-assessment-2` (origin/wecare.digital at 7cfabbf4e), Playwright Chromium at the ten views (320x568, 360x800, 390x844, 430x932, 344x882, 673x841, 768x1024, 1024x768, 1280x800, 1440x900). Phones and foldables used touch, `isMobile` and an iOS agent (320, 390, 430) or an Android agent (360, 344, 673). Tablets used touch, desktop views a plain viewport. Each view was measured with the cookie banner open (top and bottom of the page) and closed (Reject clicked, top and bottom). Live check of https://wecare.digital/ at 390 and 1280 with cache-busting `?t=`.

Previous assessment: `home-assessment.md`.

## Live status of the merged changes

Checked on https://wecare.digital/ at 390 and 1280, buildId `aNZbkntiOlCLa-ZQJATxN`. All five changes that were "merged, deploy pending" are live. Live values equal the local values.

| Change | Evidence on live | 390 | 1280 |
| --- | --- | --- | --- |
| L2 #4167 | "What you notice" lead text is "Fewer steps for you, and nothing gets lost." | present | present |
| T2a #4168 | no visible text under 16px in the panel (text sizes 16px x140, 17px x62, 18px x5, 20px x14) | n/a (phones were already 16) | 16 |
| T2b #4169 | "Everyday Bharat" computed font-size | 16px | 16px |
| T2c #4170 | the four leads (hero sub, S2 lead, What you notice lead, closing lead) | 22px each | 20px each |
| A1 #4171 | "Privacy policy" link box | 117 x 45 | 102 x 44 |

P1, H1 sub, N1 and C2 are also live: P1 line is 18px, `rgb(26, 58, 42)` on `rgb(209, 244, 112)`; hero sub is "Transparent prices, guided steps and real support, in your language."; the "What you notice" and closing copy match the code. Live shows no console errors, no failed requests and no 4xx responses at either view.

## What works

- No horizontal overflow at any of the ten views (`scrollWidth - innerWidth` = 0, banner open or closed).
- No em dash in the visible page text at any view.
- No visible text under 16px at any view, banner open or closed (smallest values: 16px, and 16.2px at 360).
- Tap targets: every visible link, button and input is 44px or more in both directions at all ten views. Privacy policy is 117 x 45 (320 to 673) and 102 x 44 (768 to 1440). Reject and Accept are 54px high. The chat pill is 44px and the EN control 44px.
- P1 line contrast: 10.04:1 (`rgb(26, 58, 42)` on `rgb(209, 244, 112)`), 18px at every view.
- Hero pill stays on one line at every view (h1 height 83px at 320, 101px at 390, 135px at 1280).
- Cookie banner and chat pill do not overlap each other at any view. At 320 to 673 the pill sits above the banner; at 768 and up it sits bottom right, clear of the banner.
- Visible company names: WECARE.DIGITAL, and "whatsapp" (owner allowed it, noted only: lane name x5, plus the panel text).
- Story order reads in a straight line: promise (hero), "Everything you need, in one place", "We work in the background", the panel, "What you notice", the closing card.

## Type sizes per role (computed, banner closed)

| Role | Phone (390) | Desktop (1280) | Under 16? |
| --- | --- | --- | --- |
| h1 | 40.17 | 55.04 (60 at 1440) | no |
| h2 / h3 section headings | 32 (35.26 at 430, 36 at 673 to 1024) | 40 | no |
| Leads (hero sub, S2, notice, closing) | 22 | 20 | no |
| Panel P1 line | 18 | 18 | no |
| Panel lines | 16 to 17 | 16 to 17 | no |
| Body, notice points, closing points | 17 to 18 | 16 to 17 | no |
| Closing eyebrow | 16 | 16 | no |
| Cookie banner title and text (live) | 22 title, 16 text | 20 title, 16 text | no |
| Footer h2 "Contribute" | 25.5 | 25.5 | no |

## Section spacing

Measured top to bottom of neighbouring blocks. Target: 64 on phones (up to 673), 96 from 768.

| Gap | 320 | 390 | 673 | 768 | 1280 |
| --- | --- | --- | --- | --- | --- |
| Hero sub to S4 heading | 64 | 64 | 64 | 64 | 64 |
| S4 slot to S2 heading | 64 | 64 | 64 | 64 | 64 |
| S2 band to closing card | 64 | 64 | 64 | 96 | 96 |

## Findings

### P1

None. Nothing is broken, hidden or under the owner's size and tap rules, and all merged changes are live.

### P2

1. **The S4 slot is still a blank gap under a heading.** Heading "Everything you need, in one place" ends at y 464 (390) and the next heading "We work in the background" starts at y 672: 208px of blank space. At 1280 it is 479 to 727: 248px. At 320 the heading wraps to two lines (y 407 to 476) and the gap follows (476 to 684). Source: `.home-everything-slot` (`block-size:120px`, `160px` from 768, plus 24px above and 64px below). The owner declined S4a and S4b, so the slot has nothing planned. Two options are under "S4 slot options" below.
2. **At 320 the chat pill covers part of the "Stay connected" share icon.** Page at the bottom, banner open or closed: pill x 206 to 304, y 192 to 236; share icon x 184 to 232, y 154 to 202. Overlap 26 x 10px, so the lower right of the share circle is hidden and the circle is harder to tap. Not seen at 344 and wider. This is the same overlap as in assessment 1 (item 8) and it is still there.

### P3

3. **Desktop section rhythm is 64 where the rest is 96.** Hero sub to S4 heading (371 to 435 at 1280) and S4 slot to S2 heading (64px) stay at 64 from 768 up, while the S2 band to closing card gap uses 96 (1524 to 1620 at 1280, "S2 band" is the section that holds the panel and the notice points). Phones are consistent at 64.
4. **Header menu text is 15px on desktop (live, 1280).** "Products", "Request", "Refer & Earn", "Extras" and the search field are 15px (`Header.tsx`, comment "15px at weight 560"). They sit in the closed menu, so they are not visible on first load, and they are 16px or more on phones. Site-wide, not a Home change. I did not open the menu in this run.
5. **Repeated ideas that remain.** "Everyday" appears in the h1 ("Everyday AI"), the eyebrow ("Everyday Bharat") and the footer ("Trusted everyday services"). Price clarity appears twice (hero sub "Transparent prices", closing point 1 "Prices up front. Know the cost before you commit."). "What you need" appears in the S4 heading, the closing heading ("Start with what you need today.") and the button ("Tell us what you need"). "In your language" is said in the hero sub and in closing point 2; the owner declined L1, so this stays. No change proposed.
6. **Heading outline.** h1, h2 (S4), h3 ("We work in the background", inside the S4 section), h2 (What you notice), h2 (closing), h2 "Contribute" in the footer (25.5px, smaller than the 32 to 40px section h2s). The order is valid. When the banner is open there is also an h2 "Cookies" (22px on 390, 20px on 1280). Not mocked.
7. **Empty right column at 1280.** "What you notice" ends at y 1310 and the panel at about y 1524, so about 200px beside the lower half of the panel is blank. Unchanged since assessment 1.
8. **Dev-only console noise.** Local `next dev` logs a refused script (`_clientMiddlewareManifest.js` MIME type), a refused GTM script (`/xnsn/?id=GTM-...`, MIME type), one 404 per view, and one failed request to `wecare.digital/get/o/stream/media/m/wecaredigital-192-v1.svg` at 320. None appear on live at 390 and 1280 (zero console errors, zero 4xx). No page errors at any view.

## S4 slot options

Neither option reuses search, topic cards, hero words, closing point 2 or the panel name change.

- **Option A, remove the heading and the slot.** Home goes hero, S2 ("We work in the background"), panel, notice, closing. Saves 208px on phones and 248px on desktop. The S2 heading becomes the first section heading and the h3 becomes an h2, so the outline stays valid. Loses the "Everything you need, in one place" line the owner approved in S4.
- **Option B, keep the heading and replace the blank slot with one plain sentence.** One lead-size line (22 phone, 20 desktop) under the heading, for example "Shop, ask for a service, track it and get help, all in one message." No cards, no search, no new component. The gap shrinks from 208px to about 24 + 1 to 2 lines + 64, and the heading finally has content under it. Recommended: smallest change, keeps the approved heading. The sentence wording is open for the owner.

## Fixed since last assessment

- L2 #4167: "What you notice" lead is "Fewer steps for you, and nothing gets lost." Live.
- T2a #4168: desktop panel text is 16px or more (was 14 to 15.5). Live. Assessment 1 item 4.
- T2b #4169: closing eyebrow is 16px on desktop (was 14). Live. Item 5.
- T2c #4170: one lead size, 22 on phones and 20 on desktop. Live. Item 6.
- A1 #4171: Privacy policy tap area is 117 x 45 on phones and 102 x 44 on desktop (was 117 x 21 and 102 x 20). Live. Item 7.
- P1 #4162, H1 sub #4163, N1 #4164, C2 #4165: live, checked above.

Still open from assessment 1: item 2 (S4 slot, now P2 item 1), item 8 (320 pill overlap, now P2 item 2), item 10 (rhythm, now P3 item 3), items 11 to 13 (now P3 items 6 and 7; panel line wrap at 390 is unchanged and cosmetic).

## Declined, not re-proposed

- H2 hero words
- S4a search
- S4b topic cards
- L1 closing point 2
- W1 ("whatsapp" stays in the panel)

## Next suggestions

Each becomes a mockup card later.

1. **S5, fill or remove the S4 slot.** Pick option A (remove) or option B (one sentence). Page: Home. Files: `src/pages/index.tsx`.
2. **F2, give the "Stay connected" share icon room at 320.** Add space below the share row or move the pill, so the 26 x 10px overlap goes away at 320 only. Files: `src/components/Footer.tsx` or the chat pill styles. Risk: shared footer, reaches every public page.
3. **R9, 96px section rhythm on desktop.** Raise hero sub to S4 heading and S4 slot to S2 heading from 64 to 96 from 768 up, so all section gaps match. Do this after S5, because S5 changes the S4 gaps. Files: `src/pages/index.tsx`.

## Mockup

S5, F2 and R9 are mocked up on `mockups/prs/home-s5.html` (Proposed). Measured on the local build: blank space 208 (phones) and 248 (desktop). S5 option B saves 58.4px on phones and 132px on desktop; option A saves 277px and 291px. F2: the pill also overlaps at 344 (1.7 x 9.9px), so the 24px room applies up to 359px and leaves 14px clearance. R9: all gaps 96px from 768px; with option A only hero to S2 changes.

## S6 (replaces S5)

The owner declined the search box and topic cards and shared a design for the empty slot: "Who we are" block plus a grid of service cards. Mocked up on `mockups/prs/home-s6.html` (Proposed). F2 and R9 shipped in #4174 and #4175. Files: `src/pages/index.tsx`.
