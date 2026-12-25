# Home v4: proposals

Pages: `mockups/prs/c1.html`, `mockups/prs/s4.html`, `mockups/prs/t2.html` and `mockups/prs/r8.html`, with cards on the PR board (`mockups/prs/index.html`). Current is a real screenshot from a local build of origin/wecare.digital, which includes S2 (`mockups/assets/shots/c1/`, `mockups/assets/shots/s4/`, WebP). Proposed is live HTML at all ten device views.

Board order: Home final mockup, T2. R8, R5, S1 and S3 are replaced by the final mockup. C1 (#4153), S2 (#4149) and S4 (#4155) are Live. Ship one per PR.

## Home final mockup

- Status: Proposed. Page: `mockups/prs/home-final.html` (styles `mockups/assets/final.css`). Replaces S1 and S3 (by S4a and S4b) and R5 and R8.
- H1 hero: pill words travel, documents, rituals, skills; line "Clear prices, guided steps and real support."
- S4a search box in the empty S4 slot (picture, not wired up). Real box reuses the Header search field (`.nav-search-field`, `PublicSearchLabel`, `PublicSearchAccessories`) and `rankMenuNavigation` in `src/lib/navigationSearch.ts`: same site search, no new engine.
- S4b six topic cards (Plan a journey, Sort out documents, Prepare a ritual, Build your skills, Find public information, Check on a request) in shop palette 1 to 5, the sixth amber, with a decorative shape each. 2 columns on phones, 3 from 768px. The slot grows from 120/160px to about 650 to 700px on phones and 510 to 555px from 768px.
- P1 panel first line "One message in. One confirmed order out." and millisecond times hidden at 360px and below.
- N1 "What you notice" (check the first point against the privacy page). C2 closing lead and points (confirm the supported languages).
- Header, Stay connected and footer: no change.

## C1. Cookie banner text without the word "ads"

- Status: Live (#4153, option A). Page: `mockups/prs/c1.html`.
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

## S4. A heading above "We work in the background"

- Status: Merged, deploy pending (#4155, heading A, reserved space). Page: `mockups/prs/s4.html`.
- Owner decision: options A and B (trust strip, needs chips) and C (tighter gap) are rejected. The trust strip and the chips repeated the closing card above the footer ("Know the price", "Tell us once", "See where everything stands"). New ask: a heading above "We work in the background", with the space under it left empty (reserved) until we find the right content.
- Current: the hero sub line, a 64px gap (measured at 390 and 1280), then the S2 heading and lead, then the code panel.
- Heading (A is recommended). Short, no company names, no wording from the closing card:
  - A: "Everything you need, in one place"
  - B: "Built for everyday Bharat"
  - C: "One place for everyday services"
- Layout: hero, 64px, new heading (section title size, 32px phone up to 40px desktop), 24px, reserved slot, 64px, S2 heading and lead, code panel. The slot is 120px high on phones and 160px from 768px. On the live site it is blank, with no outline. In the mockup only it has a dashed outline and the label "reserved".
- Variant for comparison: heading only, no reserved gap (heading directly above S2 with the usual 64px).
- Accessibility: a heading with nothing under it is still announced by screen readers. Recommended: wrap the new heading, the empty slot and the S2 block in one `<section aria-labelledby>` and render the S2 heading as an h3 with the same look, so the new heading always has content under it. Fallback: `aria-hidden="true"` on the empty spacer, which does not fix a heading followed by a heading on its own.
- Files: `src/pages/index.tsx` (heading and slot before `.home-flow-intro`).
- Risk: low.

## T2. Type sizes on desktop and mobile

- Status: Proposed. Page: `mockups/prs/t2.html`.
- Measured on live Home (before S2 deploys). Phone 390 and desktop 1280 tables are on the page. Phone has nothing under 16. Desktop is under 16 in the code panel labels (14 to 15.5) and the closing eyebrow (14).
- Findings: desktop leads differ (flow lead 20, closing lead 18, S2 lead 22); five near-equal panel sizes (14, 14.5, 15, 15.5, 16); phone hero sub 22 is bigger than desktop 20 (kept, it is the shared phone rule).
- Proposed scale, existing tokens: display (`--public-hero-size`), section title 32/40 (`--public-section-size`), card title 24 (`--public-feature-heading-size`), lead 22 phone / 20 desktop for every lead (`--public-body-size`), body 18 (`--public-enlarged-form-size`), small 16 minimum (`--public-supporting-size`). Code panel: 16 for text and labels on every device. Measured with labels at 15 and 16 at 768 to 1440: no extra line wraps, panel 2 to 4px taller at 16. Alternative: labels 15 on desktop (second step).
- Changes vs live: S2 lead 22 to 20 on desktop; closing lead 18 to 20 (desktop) and 20 to 22 (phone); closing point title 20 to 22 on phone; closing eyebrow 14 to 16 on desktop; panel command 18 to 16 and foot 18 to 16 on phone; panel desktop sizes all 16; phone card title 24.18 to 24.
- Files: `src/styles/tokens.css`, `src/pages/index.tsx`, `src/components/WorkflowTerminal.tsx`, `src/components/public/ClosingBand.tsx`; `Footer.tsx` and `ConsentBanner.tsx` checked, no change expected.
- Shared foundation: tokens reach other public pages. The only token changed is the phone card title (`--public-enlarged-feature-size`, at most 2px). Readers include Contact, Hilos, Blog and posts, Shop product pages, Orders, Get, Bharat Search, Elsewhere, Atmos, Terms and Privacy, Auth. Option: apply it in the Home flow list only.
- Risk: medium.

## R8. Story fit: seven places where Home's sections do not fit together

- Status: Proposed. Page: `mockups/prs/r8.html`. One full Home page shown twice, Current left and Changed right, aligned row by row, with del/ins marks and pins 1 to 7 (live HTML, no screenshots). Approval list at the bottom. Approve each item on its own, for example "R8.1 yes, R8.3 yes, R8.6 yes".
- R8.1 "One foundation" said three times (hero sub, S2 lead, section 5 lead). Keep it once, in S2. A (recommended): hero "Transparent prices, guided steps and real support, in your language." and section 5 lead "You don't repeat yourself, and nothing gets lost." B: "Clear prices, simple steps and help when you need it." and "Less chasing, fewer forms, no lost requests."
- R8.2 Back-to-back headings with one meaning. A (recommended): rename section 5 "What you notice". B: drop the section 5 heading, points sit under S2 (its lead goes too).
- R8.3 S4 names no service. Fill the reserved slot (120px phone, 160px from 768px) with one scrolling row of eight linked service areas from `config/public-pages.json` (Elsewhere, Dastavez, Aastha, Hunar, Niji Setu, Bharat Search, Atmos, Anew). A (recommended): cards with one line each. B: names only. Replaces S1 if approved.
- R8.4 Hero pill words are audiences. A (recommended): travel, documents, rituals, skills. B: you, your family, your business, Bharat. Palette unchanged. One line at all ten views, measured.
- R8.5 "Superintelligence" is hype. A (recommended): "One message in. One confirmed order out." B: "One request, followed through end to end."
- R8.6 Section 5 points overlap the closing points. Section 5 becomes "Nothing to repeat" / "Updates come to you" / "We chase follow-ups". Closing becomes "Prices up front" / "Your language" / "One tap to begin". Yes or no. With R8.7, "in your language" appears twice in the closing card.
- R8.7 Em dashes in the hero sub and closing lead. Closing lead A (recommended): "Bring us what's next. Say it in your language, your way, and it starts moving." B: "Tell us what you need, in your language. It starts the moment you send it." The hero sub comma version is only a fallback if R8.1 is not approved. Partly covers R5.
- Overlaps to watch: R8.1 A lead and the first R8.6 point say nearly the same thing.
- Files: `src/pages/index.tsx`, `src/components/WorkflowTerminal.tsx` (line 723).
- Risk: low.

## Home: next changes (after #4162 to #4165)

- Status: Proposed. Page: `mockups/prs/home-next.html`. Findings: `mockups/proposals/home-assessment.md`.
- Merged, deploy pending: P1 #4162, H1 sub #4163, N1 #4164, C2 #4165. `home-final.html` is partly approved; the rest moved here.
- Open: H2 hero words (B you / your family / your business / Bharat recommended, A travel / documents / rituals / skills, C keep), S4a search box, S4b six cards, L1 closing point 2 ("Any device." recommended, or "Help when you need it."), L2 notice lead ("Fewer steps for you, and nothing gets lost."), W1 "chat" instead of "whatsapp" in three panel strings, T2a panel text 16px, T2b closing eyebrow 16px, T2c one lead size, A1 44px tap area on the cookie banner Privacy link.
- Later (site-wide): foundation P1 list, /404, the "WhatsApp" button name, pill over the share icon at 320 with the banner open.
