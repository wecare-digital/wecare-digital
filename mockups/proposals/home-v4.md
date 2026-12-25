# Home v4: proposals

Pages: `mockups/prs/c1.html` and `mockups/prs/s4.html`, with cards on the PR board (`mockups/prs/index.html`). Current is a real screenshot from a local build of origin/wecare.digital, which includes S2 (`mockups/assets/shots/c1/`, `mockups/assets/shots/s4/`, WebP). Proposed is live HTML at all ten device views.

Board order after this change: C1, R5, S4, S1, S3. Ship one per PR.

## C1. Cookie banner text without the word "ads"

- Status: Proposed. Page: `mockups/prs/c1.html`.
- Current: title "Cookies", text "We use cookies to measure ads. Nothing loads unless you accept." (11 words) and a "Privacy policy" link. Equal Reject and Accept buttons.
- Constraint: consent must stay informed, so the banner still names what the optional cookies are for. `src/content/legal/privacy.ts` (3.7) says they "help us understand usage, measure advertising or personalise your experience". No company names. None of the options contains "ads" or "advert".
- Wording (pick one; A is recommended). The second sentence stays "Nothing loads unless you accept.":
  - A: "Cookies show how you reach us." 11 words in total. Purpose: how people reach us.
  - B: "Cookies measure our marketing." 9 words. Purpose: marketing. Closest to the policy wording, the safest on informed consent.
  - C: "Cookies help us measure visits." 10 words. Purpose: visits (usage).
- First drafts ("We use optional cookies to see how people find us.", "Optional cookies help us measure visits and marketing.", "We'd like to use cookies to understand how you reach us.") made the real banner one line taller on desktop (178.2px to 200.6px) and at 320 (211.5px to 236.7px), so they were shortened.
- Banner height, measured on the real `ConsentBanner` in `next dev` (CSS px, today / A / B / C): 320 211.5 / 211.5 / 211.5 / 211.5; 360 211.5 for all; 390 211.5 / 211.5 / 211.5 / 186.3; 430 186.3 for all; 344 211.5 for all; 673 186.3 for all; 768 180.7 for all; 1024, 1280 and 1440 178.2 for all. No option makes it taller.
- Files: `src/components/ConsentBanner.tsx` (the `.cb-text` sentence, line 70).
- Checks: `scripts/check_consent_gated_pixels.mjs` does not assert the wording. It reads `ConsentBanner.tsx` only for identical Accept and Reject Button props, `aria-labelledby` with no `aria-modal`, and the mount in `_app.tsx`. No file in `src/`, `scripts/` or `tests/` holds the old sentence, so the site PR needs no check changes.
- Risk: low.

## S4. A light section above "We work in the background"

- Status: Proposed. Page: `mockups/prs/s4.html`.
- Current: the hero sub line, a 64px gap (measured at 390 and 1280), then the S2 heading and lead, then the code panel.
- Options (A is recommended). Home only, no buttons, no links, no third-party names, phone text 16px or more:
  - A: trust strip. Three one-line promises: "Prices before you commit", "In your language", "Updates where you already are". Closing-card icons (receipt, chat check, circle check) in green, blue and purple tints. 64px above and below. The block is about 194px tall at 390 and 82px at 1280, plus one 64px gap.
  - B: everyday needs band. "Help with everyday needs:" and text chips with shop palette dots: Travel, Documents, Rituals, Skills, Search, Invoices (Elsewhere, Dastavez, Aastha, Hunar, Bharat Search, Niji Setu Khata in `config/public-pages.json`). The block is about 187px tall at 390 and 83px at 1280, plus one 64px gap.
  - C: nothing. Hero to heading gap goes from 64px to 40px.
- Files: `src/pages/index.tsx` (a block before `.home-flow-intro`, or the gap for C).
- Risk: low. Check that the terminal still starts when it scrolls into view.
