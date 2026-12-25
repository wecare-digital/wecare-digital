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
- Mockups show ONLY the sections being changed, as "Current" and "Proposed" side by side (stacked on phones). Do not mock full pages. Leave out unchanged sections. See `mockups/home-changes.html`.
- Shown sections must match the live look: the real Inter font (`mockups/assets/fonts`, same file as `public/fonts`), the real logo mark (inlined from `src/components/BrandMark.tsx`), and the real colors and sizes from `src/styles/tokens.css`. Check the computed font-family and size against https://wecare.digital/ before sharing.

## Merging and deploying
- A mockup-only PR (only `mockups/` and `.kiro/steering/` changes) is merged and deployed directly once required CI passes. Do not ask first. Then verify in a browser and share the preview link.
- The real site (`src/`, wecare.digital, deployed by AWS Amplify) changes only after the owner approves in the mockup and names which changes to apply.
- Never add preview or mockup routes to the Next.js site. A `/design-preview` page was added and reverted in #4103 and #4107.

## One section at a time
- Change one section at a time.
- Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR.
- After the Amplify deploy, verify that change on live https://wecare.digital/ at 390, 768, 1024 and 1280.
- Only then start the next section.
- Never bundle several sections in one site PR.

## One PR = one mockup page
- Each pending change gets its own PR-style mockup page in `mockups/prs/<code>.html` and a card on the board `mockups/prs/index.html` (first entry in `PAGES`, "Home: PR board").
- Update the card status when the change ships (Live, with its PR link) or is reverted (Reverted). Do it in the same PR.
- Page assets use `../assets/...?v=__MOCKUP_VERSION__`.

## Keep mockups hidden
- `noindex` meta on every page, never linked from the site, no trackers, no external requests.

## Owner's design rules
- Shared foundation Button only: lime fill, no border, 13px radius, 54px default height, weight 600, 17px (18px on phones).
- No end icon or arrow on buttons (`glyph={false}`).
- Cookie banner: Reject and Accept look identical. Short copy with no third-party company names (no Meta, OpenAI, Google). No "Cookie settings" link in the footer.
- Phone text is at least 16px.
- Copy is short and crisp.

## State of work
- Agent skill with the full procedure: `.agents/skills/design-mockup/SKILL.md`.
- Home is back to the pre-#4122 design (revert merged in #4125). R1 to R7 are NOT applied. The owner will pick the first section to change.
- `mockups/home-refine.html` and `mockups/home-changes.html` stay as reference only.
- Not wanted: R4, and `mockups/home-proposal.html`. Do not apply them.
- Local checks before merging: `next dev` (run `node scripts/generate-vendor-css.js` first) and headless Chromium.
