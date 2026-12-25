# Home assessment, after #4162 to #4165

Source: local `next dev` build of branch `ui/mockup-home-next` (origin/wecare.digital at ff85f951d), Playwright Chromium at the ten views (320, 344, 360, 390, 430, 673, 768, 1024, 1280, 1440). The cookie banner was left open for the measurements, then checked at the bottom of the page. Live Amplify may not have deployed #4162 to #4165 yet. Proposals for the open items are on `mockups/prs/home-next.html`.

## What works

- No horizontal overflow at any of the ten views (`scrollWidth - innerWidth` = 0).
- No em dash in the visible page text at any view.
- Phone views (320, 344, 360, 390, 430, 673): no visible text under 16px.
- P1 line "One message in. One confirmed order out.": 18px, forest `rgb(26, 58, 42)` on lime `rgb(209, 244, 112)`, contrast about 10:1. Same size at all ten views. At 390 it wraps to two lines and the lime box follows each line.
- Hero sub "Transparent prices, guided steps and real support, in your language." is live. Hero pill is one line at every width (h1 height 83px at 320, 101px at 390, 135px at 1280, as in the code comment).
- Visible company names: WECARE.DIGITAL only, plus "WhatsApp" (see P1-3). No Meta, OpenAI or Google.
- Story order reads well: promise (hero), "Everything you need, in one place", "We work in the background", the panel, "What you notice", the closing card.

## P1

1. **"In your language" is said three times.** Hero sub ("..., in your language."), closing lead ("tell us in your own words") and closing point 2 ("Your language. Use the one you're comfortable in."). Seen at every view; at 390 the hero is at y 144 to 331 and the closing card starts at y 2124. Proposed: L1 (change point 2).
2. **S4 slot is a blank gap under a heading.** The heading "Everything you need, in one place" has 120px of empty space under it on phones (320: y 500 to 620; 390: y 488 to 608) and 160px from 768px (768: y 511 to 671; 1280: y 503 to 663), then the S2 heading. At 390 the heading wraps to two lines and the gap makes the page look broken. Proposed: S4a and S4b fill it.
3. **"WhatsApp" is visible in the panel.** Strings in `src/components/WorkflowTerminal.tsx`: line 162 "whatsapp is the surface · website is checkout", line 282 lane name "whatsapp", line 316 "opened=whatsapp  ctr=logged". Visible at all ten views as the panel streams; the lane name shows 5 times at 1280. The code says Home does not promote WhatsApp, and T1 was checked for "no whatsapp in the panel". Proposed: W1.

## P2

4. **Desktop panel text under 16px** (1280 and 1440; phones are fine): bar title 15, line text 15 (36 spans), AI text 15 (9), AI tag 14 (9), lane name 15.5 (5), lane detail 14.5 (5), roll-up 14.5 (13). Proposed: T2a.
5. **Closing eyebrow "Everyday Bharat" is 14px on desktop** (1280, 1440). Phones 16. Proposed: T2b.
6. **Lead sizes differ.** At 1280: hero sub 20, S2 lead 22, What you notice lead 20, closing lead 18. At 390: 22, 22, 22, 20. Proposed: T2c (22 on phones, 20 on desktop, every lead).
7. **Tap target under 44px.** "Privacy policy" in the cookie banner: 117 by 21px at 320 to 673, 102 by 20px at 768 to 1440. Reject and Accept are 54px. Everything else on Home is 44px or more. Proposed: A1.
8. **Chat pill over content with the banner open (320).** With the cookie banner open and the page at the bottom, the pill (x 206 to 304, y 192 to 236) sits on the share icon of "Stay connected" (x about 184 to 232, y 154 to 202). Site-wide, not on this page's list (see Later). At 768 to 1440 the pill is 117 by 54px, bottom right, and clear of content.
9. **Foundation items** (system states P1 list, /404, the "WhatsApp" button name) are open and site-wide. Listed under "Later" on the page.

## P3

10. **Section rhythm.** Hero to S4 is 64px at every view (390: 331 to 395; 1280: 371 to 435). S2 band to closing card is 64px at 390 (2060 to 2124) and 96px at 1280 (1529 to 1625). Not mocked; the 96px comes from `--public-hero-section-gap`.
11. **Empty right column at 1280.** The "What you notice" column ends at y 1330 and the panel at y 1529, so about 200px is blank beside the panel's lower half. No change proposed.
12. **Panel line wrap at 390.** "inbound.receive(message" with ")" alone on the next line. Cosmetic, inside the panel.
13. **Heading outline.** h1, h2 (S4), h3 (S2, inside S4's section), h2 (What you notice), h2 (closing), then footer h2 "Contribute" (25.5px, against 32 to 40px for the other h2). Order is valid. The footer h2 is smaller than the section h2s. Not mocked.
14. **Screen-reader panel description** is about 2,000 characters and names WhatsApp. Not visible, so not changed here.
15. **Hero pill words** are still the audiences. This is H2 on the page (open since home-final).

## Codes on `home-next.html`

H2 hero words, S4a search, S4b cards, L1 closing point, L2 What you notice lead, W1 panel names, T2a, T2b, T2c, A1 privacy link tap area.
