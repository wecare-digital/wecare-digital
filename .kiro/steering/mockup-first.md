---
inclusion: always
---
# Mockup-first design workflow (owner decision)

Applies to every agent in every session. Follow it unless the owner says otherwise in the current conversation.

## Build in the mockup first
- Follow the skill `.agents/skills/design-mockup/SKILL.md`.
- Every design or UI change, on any page, is built first in the GitHub Pages mockup, published at https://wecare-digital.github.io/wecare-digital/.
- The mockup lives in the top-level `mockups/` folder: one HTML file per change set, with the page list in `PAGES` in `mockups/assets/viewer.js`.
- Shared styles are in `mockups/assets/mockup.css`, copied from `src/styles/tokens.css` and the shared Button.
- Asset URLs use `?v=__MOCKUP_VERSION__`. `.github/workflows/mockups-pages.yml` stamps it at deploy. If the user sees stale styles, check cache-busting first.
- Show real HTML previews, not text sketches.
- Standard mockup format: every mockup page shows Current on the left and Changed on the right, aligned row by row, with `<del>` (red strike) and `<ins>` (green highlight) marks, a yellow dashed outline for layout-only changes, and numbered pins (the same pin on both sides). One-line notes under each row, and a plain approval list ("Reply: <code> yes / no") at the bottom. No more than one visual per change. Reuse `mockups/assets/diff.css`. Model page: `mockups/prs/r8.html`.
- Mockups show ONLY the sections being changed or the page they sit in, as "Current" and "Changed" side by side (stacked on phones). Do not mock full pages. Leave out unchanged sections. See `mockups/home-changes.html`.
- Shown sections must match the live look: the real Inter font (`mockups/assets/fonts`, same file as `public/fonts`), the real logo mark (inlined from `src/components/BrandMark.tsx`), and the real colors and sizes from `src/styles/tokens.css`. Check the computed font-family and size against https://wecare.digital/ before sharing.

- System and browser default states (selection, focus ring, accent-color, placeholder, autofill, backdrop, pressed feedback) follow `docs/design/foundation/system-states.md`. Change them in the shared foundation only, never per page.

## Merging and deploying
- A mockup-only PR (only `mockups/` and `.kiro/steering/` changes) is merged and deployed directly once required CI passes. Do not ask first. Then verify in a browser and share the preview link.
- The real site (`src/`, wecare.digital, deployed by AWS Amplify) changes only after the owner approves in the mockup and names which changes to apply.
- Never add preview or mockup routes to the Next.js site. A `/design-preview` page was added and reverted in #4103 and #4107.

## One section at a time
- Change one section at a time.
- Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR.
- After the Amplify deploy, verify that change on live https://wecare.digital/ at all ten device views (see "Device views").
- Only then start the next section.
- Never bundle several sections in one site PR.

## One PR = one mockup page
- Each pending change gets its own PR-style mockup page in `mockups/prs/<code>.html` and a card on the board `mockups/prs/index.html` (first entry in `PAGES`, "Home: PR board").
- Update the card status when the change ships (Live, with its PR link) or is reverted (Reverted). Do it in the same PR.
- Page assets use `../assets/...?v=__MOCKUP_VERSION__`.

## Device views
Every mockup is checked, and every site change is verified (locally before merge, and on live after deploy), at all of these views (CSS px): 320×568 small phone, 360×800 Android phone, 390×844 iPhone, 430×932 large phone, 344×882 foldable folded, 673×841 foldable unfolded, 768×1024 tablet portrait, 1024×768 tablet landscape / small laptop, 1280×800 desktop, 1440×900 large desktop.
- Per view: no horizontal overflow, phone text 16px or more, tap targets 44px or more, nothing hidden by the fixed chat pill or cookie banner, hero pill on one line.
- Use Playwright device emulation where it helps (`devices['iPhone 13']`, `devices['Pixel 7']`, touch, iOS and Android user agents). There is no Galaxy Z Fold descriptor, so use custom viewports for the fold sizes.
- Show Proposed at every view with the device strip. Details: skill "Device views" and `mockups/README.md`.

## Keep mockups hidden
- `noindex` meta on every page, never linked from the site, no trackers, no external requests.

## Owner's design rules
- Shared foundation Button only: lime fill, no border, 13px radius, 54px default height, weight 600, 17px (18px on phones).
- No end icon or arrow on buttons (`glyph={false}`).
- Cookie banner: Reject and Accept look identical. Short copy with no third-party company names (no Meta, OpenAI, Google). No "Cookie settings" link in the footer.
- Phone text is at least 16px.
- Copy is short and crisp.

## State of work
- Live on wecare.digital:
  - cookie banner #4100/#4101/#4115
  - phone text >=16px #4102
  - footer Cookie settings removed #4105
  - code panel gap #4108
  - R3 #4131, R6 #4132, R7 #4133, R1 #4134, F1 #4138
  - C1 option A #4153 (cookie banner text without "ads") and S2 option A #4149 ("We work in the background" heading above the code panel)
  - T1 option C #4142 (verified in a browser: no gradient; dots amber, purple, green, blue, lime; only the active tile outlined; no "whatsapp" in the panel)
- Live: S4 #4155 ("Everything you need, in one place" heading with a blank reserved slot; the heading is on live wecare.digital, the slot is still empty; S4a and S4b were declined).
- Live (verified on wecare.digital at 390 and 1280, buildId aNZbkntiOlCLa-ZQJATxN): P1 #4162, H1 sub #4163, N1 #4164, C2 #4165, L2 #4167, T2a #4168, T2b #4169, T2c #4170, A1 #4171.
- Decided on Home: next changes (`mockups/prs/home-next.html`): L2, T2a, T2b, T2c and A1 shipped; H2 hero words, S4a search, S4b topic cards, L1 closing point 2 and W1 ("whatsapp" stays in the panel) declined, do not re-propose. F2 and R9 are merged (#4174, #4175, deploy pending) and S5 is replaced by S6. Pending owner approval: `mockups/prs/home-s6.html` (S6 heading A / B, lead A / B, button About us / Get in touch, cards on phones scroll row / stacked, heading pair keep S4 / replace S4, overall yes / no), and the full T2 card (`mockups/prs/t2.html`, shared tokens and other public pages). `home-final.html` is partly approved (the rest was decided on home-next). R8, R5, S1 and S3 are replaced (their pages stay as reference). Notes: `mockups/proposals/home-v4.md`. Fresh findings: `mockups/proposals/home-assessment-2.md` (open: the blank S4 slot, the 320 chat pill over the share icon, 96px desktop rhythm; suggestions S5, F2, R9).
- Next workstream: the foundation system states (`docs/design/foundation/system-states.md`, P1 list), mockup first. Pages not yet linked to the foundation: /404, plus the inner-shell note.
- Open question: rename the floating "WhatsApp" support button?
- Not wanted: R4, `home-proposal.html`, design preview on the site (#4103 reverted in #4107).
- Reverted bundle: #4122 and #4124, reverted in #4125.
- Not started: other pages (shop, blog, ...). Stay on Home until the owner moves on.
- Agent skill with the full procedure: `.agents/skills/design-mockup/SKILL.md`.
- Gotchas:
  - Amplify deploy lags GitHub merges, sometimes by more than an hour. Verify with the live buildId and page content, using cache-busting `index.html?t=`.
  - CI's stale-revert guard needs the `Intentional-revert: 988c4e02` trailer when re-touching lines the revert restored. Merge such PRs with a merge commit, not squash, so the trailer is visible.
  - Local verification: run `node scripts/generate-vendor-css.js` then `npx next dev`, in one command with Playwright.
  - Python checks use `~/.cache/v/bin/python`.
  - The shop palette comes from `PUBLIC_SHELF_CARD_PALETTE` in src/lib/publicHeroRotation.ts.
