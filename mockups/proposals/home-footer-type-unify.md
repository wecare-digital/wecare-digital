# Home: footer, cards, type and dashes

Status: Proposed. Page: `mockups/prs/home-footer-type-unify.html`. No `src/` change. Codes continue after WS1 and WS2 in `home-who-shop.md`.

## Why the live site looks unchanged
Mockup PRs only publish to GitHub Pages (https://wecare-digital.github.io/wecare-digital/). They never touch wecare.digital. The site changes only after approval, a site PR and an Amplify deploy (which can lag a merge by more than an hour). Live font sizes are therefore still the `src/styles/tokens.css` values below.

## Findings
1. Footer animation. It is not deleted. `src/components/Footer.tsx` (colour sweep `ft-run`, 14px rise, dash `scaleX`) is in the live CSS (checked in the served page). On Home, `_app.tsx` passes `managedMotion`, so Footer's own observer is off and `src/hooks/useHomeMotionReplay.ts` drives it. Causes of "missing", from the code (not reproduced in a browser here, none was available):
   - The sweep runs between `rgba(0,0,0,.54)` (#757575) and `#1a3a2a`. Both read as near black on white, so the band is faint (added in 0b4cb7be1 / #83, tuned in 14a513ab4 / #92). The resting colour afterwards is `--public-muted` #52635a, not #757575, so there is a small colour jump at the end.
   - The Home hook plays the tagline only at threshold 1 (whole line visible), once per downward pass (`played` set; 92ff1978d / #3079). The tagline is at the very end of the page, so it is reached while still scrolling.
   - F1 (82031f890) made the line two lines on phones and R6 (50109a6ac) raised the bottom padding to 140px, so the line sits higher and the 14px rise is a smaller part of the motion.
   - Only Footer on non-Home pages replays on re-entry (2501a04b6 / #2806); Home does not.
2. Footer space. `.ft-footer` padding is 56px top (40px under 768px) and 96px bottom (140px under 561px), plus a 44px lockup, 10px gap and 6px dash margin. Most of the empty area is the bottom padding reserved for the fixed chat pill. No screenshot was attached, so this is from the CSS.
3. Cards. Home "Who we are" cards (`.home-who-card`, `src/pages/index.tsx`) and the Shop card use different art size, name size and edge.
4. View all and Pause (WS5). WCAG 2.2.2: moving content that starts automatically and lasts over 5s needs a pause, stop or hide control. Removing only Pause would fail it.
5. Type, measured from `tokens.css`. Desktop 1280: hero 55, section 40, body 20, card 22, supporting 16, meta 14, eyebrow 16. Phone 390: hero 40, section 32, body 22, card 24, floor 16. Desktop body (20) is below phone body (22). Lime #d1f470 on white is 1.24:1, #99c534 is 2.02:1; #1a3a2a on lime is 10.04:1, on white 12.48:1.
6. Dashes. `.home-who-eyebrow::before` is one 25px #99c534 bar used for both "Who we are" and "Our services". Eyebrows elsewhere: 14px without a dash (page heroes), 14 to 16px (closing band).

## Final copy and decisions
- WS3 Footer: tagline "Trusted everyday services for Bharat" (unchanged). Sweep colour #2f9e44 band over the muted line, full text colour at rest, trigger at 60% visible, replays on re-entry. Padding 32/72px (phones 28/112px).
- WS4 Card: art 92px, 2px edge, name 20px, 3px accent rule, one line of copy, SKU only on Shop. Slot geometry: ring, rounded square, four-point star, four dots, hexagon.
- WS5: remove View all and Pause. Recommended: swipe row, no auto-motion. Alternative: keep auto-swipe and Pause, drop only View all.
- WS6: desktop hero 61, section 49, body 24 (22 under 1280), card 24, supporting 18, meta 16, eyebrow 18; phone hero 42, section 37, body 22, card 26, supporting 18, meta 18, eyebrow 17. Text on lime: #1a3a2a, 600.
- WS7: "Who we are" solid green 28px dash drawing left to right; "Our services" 40px five-colour dash in five steps. Static with reduced motion.
- WS8: one shared eyebrow with dash on all public pages (not /ws).
- WS9: Who we are lead "Everyday products and services, built with curiosity and care."; add "Five services, one account." under Our services; Everyday Bharat lead "Tell us in your own words." Everything else kept.

## Implementation plan (after approval, one site PR per item, no bundling)
- WS3: `src/components/Footer.tsx` (padding, sweep colours, threshold), `src/hooks/useHomeMotionReplay.ts` (threshold .6, replay on re-entry). Tests: footer probe in `tools/browser`, `StyledJsxBackticks.test.tsx`.
- WS4: shared card styles; `src/pages/index.tsx` (`.home-who-card*`), Shop catalogue card component, `PUBLIC_SHELF_CARD_PALETTE` in `src/lib/publicHeroRotation.ts`.
- WS5: `src/pages/index.tsx` spotlight markup and its rotation script; check tests that reference View all or pause.
- WS6: `src/styles/tokens.css` (`--public-*-size`, `--public-enlarged-*`, `--public-meta-size`), `src/styles/button.css` only if the CTA size changes. Verify at all ten views and for overflow.
- WS7 and WS8: shared eyebrow in `src/components/PageShell.tsx`, `src/components/BrandBadge.tsx`, `ClosingBand.tsx`, `src/pages/index.tsx`.
- WS9: copy in `src/pages/index.tsx`; check translation keys and tests.
Each: `Intentional-revert: <sha>` in the commit message if lines added by another commit are removed (CI `scripts/check_stale_revert.py`); verify on live after Amplify deploy at ten views.

## Validation note
The page was checked for well-formed HTML and the JS parses. It was not rendered: no browser could reach the local server in this environment, so the ten-view measurements are still to do.
