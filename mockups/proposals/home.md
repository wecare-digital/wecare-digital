# Home page proposals

Preview: open `index.html`, pick "Home: proposal", and press "Compare with current" to see the
live Home mockup and the proposal side by side. Each change carries a numbered tag in the
proposal page. Nothing here is on the live site. Tell us which numbers to keep.

Source of "current" text: `src/pages/index.tsx`, `src/components/RotatingHero` (headline),
`src/components/WorkflowTerminal.tsx`, `src/components/public/ClosingBand.tsx`.

## M1. Taller code panel on phones

- Current: `.wt-window{height:clamp(480px,72vh,620px);height:clamp(480px,72svh,620px);min-height:480px}` (phone block, `src/components/WorkflowTerminal.tsx` about line 1210).
- Proposed: `.wt-window{height:clamp(560px,82vh,720px);height:clamp(560px,82svh,720px);min-height:560px}`.
- Why: shows about 2 more trace steps without shrinking type. Desktop and the `max-height:480px` escape hatch (`height:auto;min-height:340px`) stay unchanged.
- Files: `src/components/WorkflowTerminal.tsx` (phone media block only).

## Content

- **C1. Hero sub-line.** Current: "Transparent pricing, guided journeys, and dependable support, on one shared foundation." Proposed: "Know the price. Say what you need. We handle the rest." Why: shorter, says what the customer gets. Files: `src/pages/index.tsx`.
- **C2. Caption above the code panel.** Current: none. Proposed: eyebrow "How it works", title "See one request, start to finish.", line "Every step below runs in milliseconds after you send a message." Why: the panel is unexplained today. Files: `src/pages/index.tsx` (or the flow section component).
- **C3. Flow section copy.** Current lead: "Every service runs on the same foundation. Nothing falls between them." Proposed: "You ask once. We keep track of the rest." Bullets: "What you shared stays with us. No starting over." / "Updates reach you where you already are." / "If something stalls, we chase it. You don't." Why: shorter and about the customer. Files: `src/pages/index.tsx`.
- **C4. Closing lead.** Current: "Bring us what's next. Think it, say it, send it, in your language, your way. It starts moving the moment you send it." Proposed: "Say it in your language, your way. It starts moving the moment you send it." Files: `src/components/public/ClosingBand.tsx` or its home props.
- **C5. Code panel wording.** Request line "One request. Superintelligence behind every decision." becomes "One message in. One confirmed order out." and the note "whatsapp is the surface" becomes "chat is the surface". Why: no hype, no third-party company name. Files: `src/components/WorkflowTerminal.tsx` (trace data).

## UI and UX

- **U1. One clear primary button above the fold.** Current: the only button is at the bottom. Proposed: "Tell us what you need" under the headline plus a text link "See how it works". Files: `src/pages/index.tsx`, reuse `.cb-cta` styles.
- **U3. Trust row.** Three short promises under the button: price shown before you commit, in your language, updates where you already are. No numbers or logos invented. Files: `src/pages/index.tsx`, `src/styles`.
- **U4. Clearer section hierarchy.** Eyebrow label plus one section title per band, feature title one step smaller than the section title. Files: `src/pages/index.tsx`.
- **U5. Consistent spacing.** 64px between sections on phones, 96px on desktop. Files: `src/pages/index.tsx` layout styles.
- **U6. 44px tap targets.** Every button and link at least 44px tall (shared button: 54px, small 44px). Files: shared button and footer link styles.
- **U7. Floating chat pill clears content.** Extra bottom space (96px) so the fixed pill never hides the footer or the last section, and the cookie banner sits above it. Files: the pill component and `Footer.tsx`/page bottom padding.
- **U8. Subtle reveal.** Sections rise 16px and fade in once over 0.6s, only when `prefers-reduced-motion: no-preference`. Files: `src/pages/index.tsx` styles.
- **U9. Cookie banner: shared buttons.** Current: the mockup drew Reject and Accept with approximated CSS. Proposed (and what the live `ConsentBanner.tsx` already does): both use the shared default-size `Button` with `variant="primary" glyph={false}`, so they are identical and equally prominent. Rendered in the mockup with a dedicated `class="cb-btn"` (no `.btn`, `.btn-primary`, `.btn-sm` or `data-wc-action`, so no legacy rule applies), identical for both, `flex: 1 1 0` in the actions row. Look: default-size foundation Button, same as the Home CTA "Tell us what you need" without the glyph: lime fill (`--public-brand-lime`), forest ink, no border, 13px radius (`--public-cta-radius`), 54px minimum height (`--public-cta-height`), 600 weight, 17px type (18px at 1024px and below), 9px 16px padding, hover fill `--public-button-hover` (hover and fine pointer only), pressed `scale(.98)`, 3px `--public-control-focus` focus outline with 3px offset. Banner: `--public-bg` surface, 2px lime border, 14px radius, lift shadow, 16px padding, title at body size, text 16px (18px under 768px), 0.25s fade and 8px slide-up (off for reduced motion), full width with 8px insets under 561px, raised above the chat pill (U7). The hero and closing "Tell us what you need" and "See how it works" use the same shared button classes. Files: none for the banner (already shared); `src/pages/index.tsx` and `ClosingBand.tsx` only if the shared button is adopted for the two page buttons.
- **U10. Button icons: shared circle glyph.** Current: the live "Tell us what you need" closing button (`ClosingBand.tsx`) draws a bare arrow with its own `.cb-cta::after` mask rule (line 84), with no circle. The hero button has no icon source of its own on the live page. Proposed: A) main forward buttons ("Tell us what you need", hero and closing card) use the foundation circular action glyph with the arrow at the logical end (`Button`/`ActionGlyph`, 32px circle, 18px icon, `public-button-theme.css`). B) "See how it works" (quiet button) uses the same circle with a chevron-right in the quiet tone. C) Cookie Reject and Accept have no icon and stay identical (`.cb-btn`). Every other forward button uses the same glyph. Files that would change: `src/components/public/ClosingBand.tsx` (remove the bare `::after` arrow so the foundation glyph shows, or drop its local mask rule), `src/pages/index.tsx` (hero actions, quiet "See how it works" with a chevron glyph), `src/components/ui/ActionLink.tsx` only if the chevron needs a prop. `ConsentBanner.tsx` unchanged.
