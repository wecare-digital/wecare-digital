# Home: refined (R1 to R7)

Preview: `home-refine.html` (viewer: "Home: refined", with "Compare with current").
`src/` is unchanged until the owner approves and names which changes to apply.
The hero line, code panel, headings and layout are kept as they are today.

## R1. Highlight corners and design
- **Current:** the active flow item has a tinted fill, but its left edge is a square 3px bar, so the left corners look cut.
- **Proposed:** each item is a 12px rounded card. The accent is a 4px rounded bar inset 10px from the top and bottom. The active item gets the tint and a full-height bar. The other items stay transparent with a shorter, softer bar. Padding is the same in every state, so nothing shifts. The tint and bar change in .35s.
- **Why:** the fill and the accent now share one rounded shape.
- **Site files:** `src/pages/index.tsx` styled block lines 489-491 (the `border-inline-start` rules); the active fill in `src/components/WorkflowTerminal.tsx` lines 862-865 (`--sync-fill`).

## R2. Spacing and text wrapping
- **Current:** section gaps differ by block. "Follow-ups happen automatically." can break after one word.
- **Proposed:** 64px between sections on phones, 96px on desktop, same bottom padding. Headings use `text-wrap: balance`, body text uses `text-wrap: pretty`.
- **Why:** an even rhythm and no stranded words.
- **Site files:** `src/pages/index.tsx` styled block (`.home-layout`, `.home-flow-list strong` and `span`); tokens in `src/styles/tokens.css`.

## R3. Closing card
- **Current:** padding and icon sizes are tuned for desktop. The button is content width on phones.
- **Proposed:** 20px side padding, 48px icons aligned on one left edge, and the shared Button full width on phones (54px, 18px text, no icon).
- **Why:** easier to read and tap on a phone.
- **Site files:** `src/components/public/ClosingBand.tsx` and its styles.

## R4. Stay connected row
- **Current:** small icon actions.
- **Proposed:** left aligned with the footer, 16px kicker, 48px square buttons (44px minimum), 8 to 12px gaps.
- **Why:** reliable tap targets.
- **Site files:** `src/components/PublicShare.tsx` (`ps-kicker`, `ps-row`, `ps-action`).

## R5. Copy (current vs proposed)
- Sub line: "Transparent pricing, guided journeys, and dependable support, on one shared foundation." The em dash becomes a comma.
- First flow item: "What you've already shared stays connected, so the next thing you need isn't a fresh start." becomes "What you've shared stays connected. The next thing is never a fresh start."
- Closing lead: "Bring us what's next. Think it, say it, send it, with a dash, in your language, your way. It starts moving the moment you send it." becomes "Think it, say it, send it, in your language. It starts moving the moment you send it."
- **Site files:** `src/pages/index.tsx`, `src/components/public/ClosingBand.tsx` (or its copy source).

## R6. Footer and chat pill
- **Current:** the fixed chat and EN pill covers the end of the page, and the consent banner can too.
- **Proposed:** extra bottom space in the footer (96px plus the safe area, 140px on small phones). A smaller pill on phones. The consent banner sits above the pill. Tagline 18px, brand link 44px high.
- **Why:** the last line is always readable.
- **Site files:** `src/components/Footer.tsx` (the comments near line 294 describe the pill), `src/components/SupportWidget.tsx`, `src/components/ConsentBanner.tsx`.

## R7. Motion
All motion is off when the visitor prefers reduced motion, and the page is fully visible without JavaScript.
- Sections fade in with a 14px rise, once, on scroll.
- The headline pill glides to the width of each new word (.45s).
- The flow highlight moves between items every 3 seconds, and pauses when the tab is hidden.
- The closing card icons pop in (scale .85 to 1) with an 80ms stagger.
- **Site files:** `src/components/RotatingPill.tsx`, `src/pages/index.tsx`, a shared reveal helper (see `unify-design.md`).

## Check on a phone
No headless browser was available here, so overflow at 390px was checked by reading the CSS (`min-width: 0`, `overflow-x: clip`, wrapping text, wrapping icon row). Please check it in the viewer at Phone 390.

## Desktop layout fix
- Flow grid at 1025px and up is now `minmax(0,1.45fr) minmax(400px,1fr)` with a 48px gap (was a fixed 380px copy column, which wrapped the title to 3 lines). It stacks to one column at 1024px and below.
- R tags are `nowrap`, and the title tag is raised so it adds no line.
- Flow cards are centered against the code panel height.
- Footer: Stay connected sits in the same row as the brand block from 768px up.
- Code panel note changed from "whatsapp is the surface" to "chat is the surface" (no company names). Home-refine only.
