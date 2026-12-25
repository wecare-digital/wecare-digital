# Home v3: proposals

Mockup: `mockups/home-v3.html` (first entry "Home v3: footer + code panel" in the viewer). Current is a screenshot of the live page (`mockups/assets/shots/v3/`, WebP), Proposed is live HTML and CSS using the real Inter font, the real brand mark and live tokens. The page also links the still-pending blocks R5, S1, S2 and S3 from `home-v2.html`.

Ship one section per PR. F1 and T1 are independent.

## F1. Footer tagline on two lines on phones

- Current: "Trusted everyday services for Bharat" is 18px on phones and 16px from 768. Measured on the dev build (Inter, `max-width: min(340px, 100%)`): 320 = 2 lines (breaks only because the screen runs out), 360 = 1 line, 390 = 1 line, 768 = 1 line.
- Proposed: `text-wrap: balance` plus `max-inline-size: 16em` on the tagline. Measured in the mockup: 320, 360 and 390 = 2 lines ("Trusted everyday / services for Bharat"), 768 and 1280 = 1 line. Balance gives an even split, which reads better than the literal "Trusted everyday services / for Bharat" (25 + 8 characters). No `<br>`, so desktop and translated text are unaffected. Brand block spacing: logo to tagline 14px to 10px, tagline to lime rule 18px to 16px (`.ft-brand` gap 10px, `.ft-dash` margin-top 6px).
- Why: the owner wants the line to look deliberate on small phones, and the one-line text runs edge to edge at 390.
- Src files: `src/components/Footer.tsx` (the `.ft-tagline`, `.ft-brand` and `.ft-dash` rules, including the `max-width:767px` block).
- Risk: low. Check Hindi and other long translations still wrap cleanly (balance handles it), and the reveal animation on the tagline is unchanged.
- Verify on live at 390, 768, 1024 and 1280: tagline is 2 lines at 390 and 1 line at 768, 1024 and 1280; also at 320 and 360 in devtools; no horizontal overflow; lime rule still 56x3px under the text; the chat pill and consent banner do not cover it.

## T1. Code panel: running step

- Current: `WorkflowTerminal.tsx` gives the running step `background: linear-gradient(90deg, var(--sync-shade), transparent)` plus a 5px `box-shadow` in the shade colour. The shade is #153b29 (context), #142d52 (updates) or #351d4c (follow-up). The slab covers the whole step, tiles included, and the dot gets a coloured halo.
- Approved: option C with the shop card colours 1 to 5 (owner: "T1 yes Option C"). Options A and B stay in the mockup for reference. Same panel improvements in each, see below:
  - A, recommended: no fill. 2px accent line on the left in the benefit colour, brighter command (white, weight 600), pulsing dot.
  - B: white at 4% fill, 1px hairline `rgba(255,255,255,.14)`, 10px radius, no colour.
  - C (approved): 3px tick at the left and 2px underline on the command of the running step, and only the delivered tile ("chat") gets a 1px coloured border and coloured status dot. The panel stays black. Colours are accents only and follow the shop card order, read from live /shop/ (`--shop-card-fill` / `--shop-card-accent`) and `PUBLIC_SHELF_CARD_PALETTE` in `src/lib/publicHeroRotation.ts`:
    1. amber: fill #fef3c7, edge #f8d477, dot #f0a818
    2. purple: fill #ede9fe, edge #d8b8f7, dot #9849e8
    3. green: fill #e0f7c8, edge #acdf9e, dot #3da35a
    4. royal blue: fill #dbeafe, edge #93c5fd, dot #2563eb
    5. lime: fill var(--public-home-surface), accent var(--public-brand-lime) #d1f470
    - Running steps cycle 1 to 5 by step number (step 1 amber, 2 purple, 3 green, 4 blue, 5 lime, 6 amber, ...). The five tiles (chat, rcs, sms, email, voice) take colours 1 to 5. Tick, underline and status dot use the dot colour. Text and the tile border use the edge colour.
    - Contrast on #000 (#0b0b0b is about 0.4 lower for edges): edge text amber 13.75, purple 11.36, green 12.94, blue 10.91, lime 15.83. Dot colours (graphics, need 3:1) on #0b0b0b: amber 9.67, purple 4.17, green 6.17, blue 3.81, lime 15.83. Blue and purple dots are not used as text.
- Panel improvements, listed:
  1. Channel tiles: equal heights per row, two columns at 390 with the odd fifth tile spanning, lime dash bars removed, same 8px dot box for on and off (today the hollow dot is 9px against 7px).
  2. Tile label "whatsapp" becomes "chat" (owner rule: no company names). `WorkflowTerminal.tsx` still says WhatsApp in steps 1, 10 and 20 and in comments and notes; apply the same wording there.
  3. Line spacing 6px (was 5px), step spacing 24px on all widths (was 26px and 22px).
  4. Timestamps: tabular figures, right aligned on the call line at every width (today they drop to their own line on phones).
  5. Muted text floor: `rgba(255,255,255,.72)`.
- Why: the owner dislikes the blue/green/purple slab. It is the heaviest shape in a panel that is otherwise black and lime.
- Src files: `src/components/WorkflowTerminal.tsx` (the global `<style jsx global>` block around lines 849 to 860 for the slab, the `.wt-lane*`, `.wt-time`, `.wt-code` and `.wt-step` rules, the lane data around line 270). Option C touches the `--sync-glow` / `--sync-shade` slab rules (~lines 850 to 858), the `.wt-lane*` tiles (colour per tile, active tile only), the running step tick and underline, and every "whatsapp" string (lane data, steps 1, 10, 20, comments). The `--sync-glow` and `--sync-shade` variables stay: the home flow cards (R1) and the dot still use them.
- Risk: medium. The running step drives the matching flow item on Home, so test that the benefit colour on the dot and line still matches the highlighted item. Check that steps taller than the panel still page correctly and that the timestamp no longer wraps under long calls at 320.
- Contrast, measured in the mockup (WCAG ratio on the effective background): muted note text 8.55, comment glyph 8.55, prompt 8.55, timestamp 8.55, dimmed pending timestamp 7.15, tile detail 11.37, return text 12.21, option B card note 10.24, option B tile detail 10.85. Current slab for comparison: note text at the darkest-blue end 7.50, tile detail 8.20. Contrast was already above 4.5:1, so the slab is a weight problem, not a legibility one. Footer tagline #52635a on white 6.38.
- Verify on live at 390, 768, 1024 and 1280: running step has no fill, the benefit colour matches the highlighted flow item in all three benefits, tiles are 2 columns at 390 and 5 across from 768, no horizontal overflow, phone text at least 16px.
