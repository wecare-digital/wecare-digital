# Home v2: proposals

Mockup: `mockups/home-v2.html` (first entry "Home v2: changes" in the viewer). Current is a screenshot of the live page (`mockups/assets/shots/`), Proposed is live HTML and CSS using the real Inter font, the real brand mark, live tokens and the shared Button without an icon. Scan behind this: `proposals/site-scan.md`.

Ship one section per PR. Order: R7 pill fix, R5, R3, R6, R1, then S1, S3, S2. Verify every PR, locally and on live, at all ten standard device views in `mockups/README.md` (no horizontal overflow, phone text at least 16px, tap targets at least 44px, pill on one line).

## Pill root cause and corrected approach (R7)

Cause: `src/components/RotatingPill.tsx` set a pixel width on `.rp-cycle` after the first rotation (`range.getBoundingClientRect().width`, rounded up) and eased it over .45s. Mid-transition the box was narrower than the incoming word, so "climate tech" wrapped to three lines inside a 9999px radius pill, which then looked like a circle.

Corrected approach: never set or animate the width. All words sit in one grid cell, so the pill is as wide as the longest word. Words use `white-space: nowrap`, and rotation only changes opacity, position and colour. Measured in the mockup: pill 245x54 at 390 for all four words, 220x48 at 768, 340x74 at 1280, one text line each.

## R1. Flow highlight cards
- Current: tinted fill with a square 3px edge bar.
- Proposed: 12px rounded card, inset rounded accent bar, green, blue and purple kept. The active item follows the terminal benefit (context, updates, follow-up).
- Why: clearer active state, matches the rounded cards elsewhere.
- Files: `src/pages/index.tsx` (home-flow-list styles, data-active), `src/components/WorkflowTerminal.tsx` (benefit already exposed as `data-benefit`).
- Risk: low. Check contrast of the tints and that the active item changes with the terminal.

## R3. Closing card on phones
- Current: 44px icons, inline button with an arrow.
- Proposed: 20px side padding, 48px icons on one left edge, shared Button full width, no arrow.
- Files: `src/components/ClosingBand.tsx`.
- Risk: low. The Button is the shared one, so no new variant.

## R5. Text edits
- Hero sub: "Transparent pricing, guided journeys, and dependable support, on one shared foundation." (comma instead of the dash).
- First flow item: "What you've shared stays connected. The next thing is never a fresh start."
- Closing lead: "Think it, say it, send it, in your language. It starts moving the moment you send it."
- Terminal note: "chat is the surface · website is checkout" (was a channel name).
- Files: `src/pages/index.tsx`, `src/components/ClosingBand.tsx`, `src/components/WorkflowTerminal.tsx` (line 150).
- Risk: low. The terminal alt text (`wt-sr`) and any test that checks the old strings need the same edit.

## R6. Chat pill, footer room, consent banner
- Current: at 390 the banner covers the footer next to the chat pill, which is partly hidden.
- Proposed: pill 44px tall with 14px padding on phones, 140px room under the footer on small phones, banner 60px above the bottom edge so it sits above the pill.
- Files: `src/components/SupportWidget.tsx`, `src/components/Footer.tsx`, `src/components/ConsentBanner.tsx`.
- Risk: medium. Fixed elements overlap differently on short screens; check with the banner open and closed at 390 and 768.

## R7. Animations
- Hero pill word swap with the fixed-width fix above, section reveal once on scroll, flow highlight movement (R1), closing icons pop with 80ms steps. All off for `prefers-reduced-motion`; content stays visible without JavaScript.
- Files: `src/components/RotatingPill.tsx`, `src/components/RotatingHero.tsx`, `src/pages/index.tsx`.
- Risk: medium for the pill (see root cause), low for the rest.

## S1. Services on the first screen
- Current: the hero never names a service and Home text has 11 CRM, campaign or channel hits.
- Proposed: sub line "Travel, paperwork, learning, guidance and more, with transparent pricing and dependable support, on one shared foundation." (replaces the R5 sub line if accepted) and a grouped list of real services: Elsewhere, Dastavez, Clear Closure, Aastha, Hunar, Niji Setu, Bharat Search, Atmos, more, and Hilos for businesses. Names and links come from `src/lib/publicNavigation.ts`, descriptions from `src/lib/navigationSearch.ts` (NAV_DISCOVERY) and `config/public-pages.json`; icons from `src/lib/publicNavigationIcons.ts`. Links are 44px tall.
- Files: `src/pages/index.tsx` plus a new Home section component.
- Risk: medium. Keep the list generated from the navigation data so it cannot drift.

## S3. What we offer: scrollable catalogue
- Current: nothing between the hero and the code panel.
- Proposed: Shop-style cards (tinted fill, brand mark, name, line, price, Open) in a scroll-snap strip with Previous and Next. Real names, prices and links from `/shop`. The only image the repo has for these cards is the brand mark (`/get/o/stream/media/m/wecaredigital-192-v1.svg`, copied to `mockups/assets/wecaredigital-mark.svg`); real product photos would need to be supplied.
- Files: `src/pages/shop/index.tsx` (card data and colours), `src/pages/index.tsx`.
- Risk: medium. Prices must come from the catalogue at render time. Keep the track keyboard focusable.

## S2. We work in the background: heading above the code panel
- Status: Proposed. Page: `mockups/prs/s2.html`.
- Current: the hero line, then the code panel directly below. Nothing explains what the panel is.
- Proposed: a section heading and a one or two line lead directly above the code panel, saying how our backend works. No numbered steps and no space reserved for services (S1 and S3 come later). The code panel stays as it is after T1.
- Wording (pick one; A is recommended):
  - A: "We work in the background". Lead: "One backend runs every service. Here's a request moving through it, start to finish."
  - B: "The work you don't see". Lead: "Behind every service is one shared backend. Watch one request go through it."
  - C: "Quietly working in the background". Lead: "Every service runs on one backend. Follow a single request from start to finish."
- Type and spacing match Home: heading 32px on phones, up to 40px on desktop; body 20px (22px from 1024px); 64px spacing on phones and 96px from 768px up.
- Shown at all ten standard device views (see `mockups/README.md`).
- Files: `src/pages/index.tsx`.
- Risk: low. Adds height above the terminal; check the terminal still starts when it scrolls into view.

## Gaps found in the scan (not in the mockup)
Stale chunk errors during deploys, 390 overflow on `/blog`, `/shop`, `/hilos` and 15 pages by 2px, text under 16px on several product pages, tap targets under 44px on `/shop` and `/contact`, no skip link, button variants. See `site-scan.md`.
