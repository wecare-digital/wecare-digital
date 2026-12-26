# WECARE-Home-Shop-Unified (Home and Shop · unified cards)

Status: Proposed. Awaiting owner approval before any rollout.

The live site is unchanged on purpose. PRs #4230 and #4231 touched only `mockups/` (no `src/`), and this revision does the same. Page: `mockups/prs/home-who-shop.html`. Styles: `assets/home-who-shop.css`. Behaviour: `assets/home-who-shop.js`.

## Codes

- F1: footer. Only the bottom padding changes. The reveal is the behaviour already in `src/components/Footer.tsx` (armed by script, plays at full visibility of the tagline, plays again after it leaves the screen) and runs on both Current and Proposed. The demo frames sit mid-page, so they do not reproduce the live end-of-document case. Bottom padding goes from 96px (140px under 561px) to 72px (60px under 561px), the fixed chat pill's reach (16px + 48px, or 8px + 44px) plus 8px. Measured footer height, Current to Proposed: 390px wide 310px to 230px, 1280px wide 258px to 234px. No layout shift when the reveal runs (height, offsets and page height equal before and after). Cookie banner (geometry from `ConsentBanner.tsx`: 16px left, 80px up, 60px up and full width under 561px), footer scrolled to the end, first visit: the banner (178px tall at 1280 and 768, 212px at 390 and 320) hides the whole brand block at both paddings, except 5px of the home link at 390 and 320 with the old 140px padding. So the padding cut does not add a hidden element. The pill stays clear (64px up at 1280, 52px at 390, footer padding 72px and 60px).
- S1: one shared shop card (`.shop-card`) for the Home card slot and the Shop rail. Same width (340px), height (448px), padding (20px, 16px under 481px), radius (12px), 120px art slot, name clamped to 2 lines, description to 3 lines, SKU row (Shop only), shared Button. Five palette slots from PUBLIC_SHELF_CARD_PALETTE. The old `.is-original` and `.unified-card` split is removed. Content changes on the Shop card: the "Base price" line is removed and the accent-filled Open button becomes the shared Button (also in the approval line, with an S1 decision to keep the price).
- H1: no autoplay, no pause button, no "View all" in the Home card area. Previous and Next buttons (shared Button, 54px), swipe, and Left and Right arrow keys. Reason: WCAG 2.2.2 (moving content that starts by itself and lasts over 5 seconds needs pause, stop or hide). Alternative: autoplay only while pointer and focus are away, with pause on hover and focus. Owner decisions: keep a link to the full Shop list? Arrow icons instead of the words Previous and Next? Keyboard: Left or Right from the Open link moves focus to the slide view before the swap, quick clicks and key repeats queue (up to 8) instead of being dropped, slides are `role=group`, `aria-roledescription=slide`, labelled "n of 59". Not checked with a real screen reader, only the accessibility tree.
- T1: type from existing tokens only. Body 20px (22px on phones), section title 40px (32px at 390), card heading 24px (24 to 26px), eyebrow 16px. Service card label live 17px, proposed 24px (1280) and 24.2px (390). Forest green #1a3a2a for headings, labels and body (contrast 12.48 on white, 10.23 to 11.21 on the card fills). Muted #52635a for meta (6.38 on white). Owner decision: body in forest green (today) or muted.
- D1: Who we are cards: white, amber and lime top rule, rise in once on scroll (opacity and 16px lift, 520ms, 90ms stagger). Services (shop) cards: tinted fill, all five palette slots, art draws in once on scroll (scale and fade, 560ms) and pops on hover. Once only, no loops, reduced motion shows the final state.
- C1: copy. Shorter Who we are lead, principle 2 shortened, one term (listing) for shop items, no semicolons, no em dashes. Footer tagline "Trusted everyday services for Bharat" is live and unchanged. The Shop filter reports the count or "No matching listings." in a `role=status` region.
- U1: written rules below. No code.

One page, seven codes: this is the unified revision that was asked for. Dependencies: S1, H1 and D1 share `.shop-card` and the slot markup, T1 sets the sizes the cards use, C1 edits strings in all of them. F1, T1 and U1 can be answered alone. The Services part of D1 and the Shop strings in C1 need S1 yes. The Type, Gaps and U1 rows are reference rows, not Current/Changed pairs.

## Gaps found

Content
- 42 of 59 card names use the "·" form and run up to 42 characters. They clamp at 2 lines on phones. Owner decision: shorter display names.
- 2 descriptions use a semicolon. Descriptions vary in form (up to 49 characters).
- The published lead was two sentences. Items were called services, products and listings.

Design
- Home card (354px, 24px padding) and Shop card (220px, 14px padding) had different geometry and art.
- The Open button was filled with the card accent instead of the shared Button. S1 changes it, disclosed in the approval line.
- The Shop card showed a price. S1 removes it (owner decision, listed in the approval line and as an S1 decision). Live service labels are 17px, below the card heading token.
- The page had no footer, so footer padding next to the chat pill was not shown.

Animation
- The card slot moved by itself every 6.5s in four directions while swipe moved sideways only.
- Footer: no motion gap found. `Footer.tsx` already arms, plays at full visibility and replays. An earlier draft of this page showed a forced broken state as Current and a play-once reveal as Proposed. Both were wrong and are removed.
- No scroll reveals for Who we are or the card art. No hover feedback on the art.

## Unified rules (proposal, Home and Shop only, no rollout)

Awaiting owner approval before any rollout. Derived from Home and Shop only. No other page was scanned or changed.

- Type scale: hero `--public-hero-size` (36 to 60px, phones 30 to 44px). Section `--public-section-size` (28 to 40px, phones 32 to 36px). Card heading `--public-feature-heading-size` (24px, phones 24 to 26px). Body `--public-body-size` (20px, phones 22px). Supporting `--public-supporting-size` 16px. Meta `--public-meta-size` 14px. Phone floor 16px.
- Card geometry: one card class, 340px by 448px, 12px radius, 20px padding (16px under 481px), 120px art slot, name 2 lines, description 3 lines, optional SKU row, one shared Button. Palette order: amber, purple, green, blue, lime tint.
- Animation: once on scroll, never a loop, 420 to 560ms, ease `cubic-bezier(.16, 1, .3, 1)` (footer `cubic-bezier(.22, .61, .36, 1)`), transform and opacity only, 90ms stagger, reduced motion final state, no autoplay.
- Colour: forest green #1a3a2a, lime #d1f470, the five palette slots, muted #52635a for meta.
- Buttons: shared Button, lime fill, no border, 13px radius, 54px, weight 600, no arrow or icon.

## Verification (Playwright, headless Chrome)

All ten views (320, 344, 360, 390, 430, 673, 768, 1024, 1280, 1440): no horizontal overflow, no external requests, phone text 16px or more, tap targets 44px or more in Proposed, Home and Shop card geometry equal, no clipped card text. No cookie banner appears on this page. `scripts/check_release_contracts.py` could not run in the sandbox (boto3 and yaml missing).
