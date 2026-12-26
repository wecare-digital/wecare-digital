# Home: full mockup (final)

Page: `mockups/prs/home-full.html`. Source of "Today": live Home at origin/wecare.digital (d388c2656), rebuilt from the real DOM and CSS (`assets/home-full-live.css`, generated; width media queries became container queries). "Changed" applies the changes below. Nothing under `src/` is touched until the owner approves.

## Changes

- **HW1 hero words.** The pill rotates consumers, enterprises, governments, nonprofits, provided these are intended customer segments. Words stay lowercase (they sit mid-sentence, as in `CYCLE_WORDS`). The pill stays on one line at every width (the pill reserves the widest word; "governments" and "nonprofits" are not wider than "frontier tech"). `HOME_HERO_PALETTE` order is kept: amber, purple, green, blue. The earlier "H2 hero words" decline is superseded by the owner's list.
- **HH1 remove heading.** "Everything you need, in one place" is removed. "Care in everything we do." becomes an h2 (the section label), "Who we are" stays as the eyebrow, "We work in the background" becomes an h2. Outline: h1, h2 Care in everything we do, h3 Our services, h2 We work in the background, h2 What you notice, h2 Start with what you need today.
- **HS1 service cards.** Left: eyebrow, h2, the live lead, no button. Right: "Our services" and, on phones only, "Scroll to explore". Staggered two-column pastel cards (second column 48px lower), the live shop card look (14px padding, 13px radius, 1px edge, same fills), filled shape about 40% of the card width at top right, bold name bottom left at the shop card title size (20px on phones, 22px on desktop), no visible description (it is in `title` and `aria-label`). Desktop: the left column is sticky (top 132px, the live header height plus 24px) so there is no blank gap. Phones: a horizontal snap row, the next card peeks (card is 72% of the row), no inner vertical scroll, no round arrow. Six destinations kept: Elsewhere `/elsewhere/trip/`, Dastavez `/dastavez/registration/`, Aastha `/aastha/vidhi/`, Hunar `/hunar/kaushal/`, Niji Setu `/niji-setu/parichay/`, Bharat Search `/bharat-search/jan-suvidha/` (as in `HOME_SERVICES` in `src/pages/index.tsx`).
  - **Neutral card.** The card is data driven. Shape (ring, rounded square, four-point star, four circles, hexagon, magnifier) and colour (amber, purple, green, royal blue, lime, amber) come from the position, `index % 6`. A 7th service would get shape 1 and colour 1 automatically (the page has a button that shows it). Live today cycles five colours through `PUBLIC_SHELF_CARD_PALETTE`; the sixth card wraps to amber, so the first six look the same.
- **HC1 first line, three options.** (a) lime underline, no background (the owner's pick), (b) lime left bar and bold text, (c) lime pill chip "One message in · One confirmed order out" above the panel. Switch them in the bar on the page.
- **HC2 mobile panel height.** Live phone height is 72% of the screen height, 608px at 390x844 (clamped 480 to 620px). Changed: 726px on phones (under 768px). Desktop 650px, unchanged. T1 colours, the "whatsapp" text and the hidden times at 360px and below stay.
- **HN1 What you notice (approved change).** Lead "Fewer steps, less effort and better coordination." Points: "Less to repeat / What you share carries forward.", "Updates come to you / Stay informed as your request progresses.", "We handle follow-ups / We help keep your request moving." Sizes: point titles 26px on phones (24.18px today) and desktop (24px today); point body 24px on phones (22px today) and 22px on desktop (20px today), line-height 1.35; title to body 6px. Blank space: gap between points 24px on phones (28px today) and 18px on desktop (unchanged, not widened); card padding stays 14px block (rounded cards kept); at 1280 the column is vertically centred beside the 650px code panel (about 49px blank above and below instead of 98px below).
- **HCL1 closing card.** Lead "Whatever comes next, start in your own words." and "Clear status. See where your request stands." Everything else is unchanged.
- **HE1 eyebrow.** "Who we are" is 16px on desktop (14px today).
- **HX1 CLS fix.** A metric-matched fallback font (size-adjust, ascent and descent overrides) in the shared font face (`_document.tsx`). No visual change, so the mockup shows nothing. Expected phone CLS 0.075 to under 0.01.

## Suggestions and gaps (ranked)

1. **Deploy the speed fix #4182.** (Site-wide) Merged, deploy pending. The live HTML has no `data-home-critical-css`. Local lab phone LCP went 3303 to 2595 ms with it. Live is already 1.2 s, so this is a safety margin.
2. **Phones have no main action above the fold.** (Home) The first screen is the headline, the pill and one line. The first link to a service is about 700px down, and the closing button is at the bottom. Note only, no new functionality is proposed here.
3. **Service cards need real images later.** (Home) The six shapes are neutral placeholders that follow position. When real art exists, the card gets an image slot and keeps the same name, link and colour rules.
4. **"In your language" and "Your language." promise more than we show.** (Site-wide) The language chip says EN. Either list the languages that work today, or soften the copy until they do.
5. **WhatsApp button question.** (Home) Home copy avoids naming WhatsApp, yet the code panel says "whatsapp" and the floating button is WhatsApp. Decide whether Home should promote it, then make both match. (The button itself is site-wide.)
6. **Keyboard focus order through the card row.** (Home) On phones the row is a scroll area with six links. Check that Tab moves card to card and scrolls the next card into view, and that the row is not a dead stop for keyboard users.
7. **Reduced motion.** (Site-wide) Check that the pill, the code panel loop and the section reveals all stop for "reduce motion". The pill does here. The live stream and reveals need the same check at every public page.
8. **Footer "Stay connected" icons have no visible labels.** (Site-wide) Four icon-only buttons (Contribute, Subscribe, Review, Share). Add short visible labels or a clear tooltip so people know what they do.
9. **JS legacy polyfills, about 15 KB.** (Site-wide) Array.at, flat, flatMap, Object.fromEntries and similar ship in one chunk. A modern browserslist drops them.
10. **Shop and Contact get the same CSS fix.** (Site-wide) Locally both still have about 1.6 s of render-blocking CSS that Home no longer has after #4182. Same method, separate PRs.
11. **404 page is not on the foundation.** (Site-wide) It does not use the shared header, type scale or button, so it looks like another site.
12. **Repeated phrases.** (Home) "Everyday", "prices" and "what you need" repeat across heading, eyebrow, closing and footer. Minor, no change proposed.

## Approve

- HW1: hero words (confirm these are intended customer segments)
- HH1: remove the heading
- HS1: service cards
- HC1: first line, a / b / c
- HC2: mobile height 608px to 726px
- HN1: What you notice
- HCL1: closing card
- HE1: eyebrow 16px on desktop
- HX1: CLS fix

## How the page was checked

Playwright on a local `python3 -m http.server` in `mockups/`, at the ten views, both frames, both states (40 runs): no horizontal overflow, text 16px or more on phone views (page chrome and the mobile frame), tap targets 44px or more (inline text links such as "Privacy policy" are exempt, as on live), hero pill on one line for "governments" and "nonprofits", card row peek, sticky left column, terminal 726px (Changed) and 607.7px (Today) in the mobile frame, 650px in the desktop frame. Today matches live section offsets at 390 and 1280 (within 1px). Screenshots: `/projects/sandbox/shots/full/`. Type check against live (role by role, 390 and 1280): `mockups/proposals/home-full-typecheck.md`.
