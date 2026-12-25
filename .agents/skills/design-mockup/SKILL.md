---
name: design-mockup
description: Show any design or UI change on any WECARE.DIGITAL page as a section-only mockup on GitHub Pages before touching src/. Use for every design, layout, copy-look or style change request. Covers where the mockup files live, how to present Current vs Proposed, how to deploy and verify the mockup, and how to apply approved changes to the real site.
---

# Design mockup

Owner rule: every design or UI change, on any page, is shown in the mockup first. The real site (`src/`) changes only after the owner approves and names the changes to apply.

## Where things live

- `mockups/`: one HTML file per change set. Published at https://wecare-digital.github.io/wecare-digital/.
- `mockups/assets/viewer.js`: the `PAGES` list (add one line per new page) and the width switcher (Phone 390, Tablet 768, Desktop 1280).
- `mockups/assets/mockup.css`: tokens and component styles copied from `src/styles/tokens.css` and the shared Button.
- `mockups/assets/changes.css` and `changes.js`: layout and behaviour for section-only pages. Copy a block from `mockups/home-changes.html`.
- `mockups/assets/fonts/`: the real Inter variable font (same file as `public/fonts`), loaded by `@font-face` in `mockup.css`.
- Logo: inline the real mark from `src/components/BrandMark.tsx`. Do not redraw it.
- Cache busting: reference assets as `assets/x.css?v=__MOCKUP_VERSION__`. Keep the placeholder in every page.
- Workflow: `.github/workflows/mockups-pages.yml` stamps the version and deploys on changes under `mockups/`.
- `mockups/prs/`: the PR board (`index.html`) and one page per pending change. Styles: `assets/prs.css`.
- Proposals: `mockups/proposals/<page>.md`, one entry per change (R1, R2, ...).

## How to show a change

1. Build a section-only page: only the sections that change, each as Current and Proposed side by side (stacked on phones).
2. Use small labels ("Current", "Proposed") and a short title per change.
3. Add one entry per change to `mockups/proposals/<page>.md` with its number and a one-line description.
4. Show nothing unchanged. No full pages.
5. Match the live look: Inter, the real logo, token colors and sizes. Compare the computed font-family and size with https://wecare.digital/.
6. Keep `noindex`, no links from the site, no trackers, no external requests.
7. Add the page to `PAGES` in `viewer.js`.

## Deploy

1. Open a mockup-only PR (only `mockups/` and `.kiro/steering/` changes).
2. Merge once the required check "Public release regression checks" passes. No need to ask first.
3. Wait for the "Mockups Pages" workflow to finish.
4. Verify in a browser at 390 and 1280 widths. Check fonts, logo and stacking.
5. Share links as markdown links: the viewer and the direct page, for example [Viewer](https://wecare-digital.github.io/wecare-digital/) and [Home changes](https://wecare-digital.github.io/wecare-digital/home-changes.html).

If styles look stale, check cache busting first.

## After approval

State: Home is back to the pre-#4122 design (revert merged in #4125). R1 to R7 are NOT applied. The owner will pick the first section to change. `home-refine.html` and `home-changes.html` stay as reference only. R4 and `home-proposal.html` are not wanted.

### One section at a time

1. Change one section at a time.
2. Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR.
3. After the Amplify deploy, verify that change on live https://wecare.digital/ at 390, 768, 1024 and 1280. Check that the `buildId` has changed.
4. Only then start the next section.
5. Never bundle several sections in one site PR.

For local checks before merging, use `next dev` (run `node scripts/generate-vendor-css.js` first) and headless Chromium.

### One PR = one mockup page

1. Each pending change gets its own PR-style mockup page in `mockups/prs/<code>.html` (title, What changes, Before vs After, Files that will change, How we'll verify on live, "Approve by replying: <code> yes") and one card on the PR board `mockups/prs/index.html` ("Home: PR board", the first entry in `PAGES`).
2. Cards are in the recommended shipping order. Each card has a PR-style title, a status badge (Proposed, Approved, Live, Reverted), one plain sentence, the src files, the risk and a "View mockup" link.
3. Update the card status when the change ships (move it to Done with its PR link) or is reverted (move it to Reverted). Do this in the same PR that ships or reverts the change.
4. Pages in `mockups/prs/` use `../assets/...?v=__MOCKUP_VERSION__` and the workflow stamps `mockups/prs/*.html`.

### Applying a change

1. Apply only the approved section to `src/`. Skip anything the owner did not approve.
2. Never add preview or mockup routes to the Next.js site.

## Owner's design rules

- Shared foundation Button only: lime fill, no border, 13px radius, 54px default height, weight 600, 17px (18px on phones).
- No end icon or arrow on buttons (`glyph={false}`).
- Cookie banner: Reject and Accept look identical. Short copy with no third-party company names (no Meta, OpenAI, Google). No "Cookie settings" link in the footer.
- Phone text is at least 16px.
- Copy is short and crisp.

## Rules and gotchas

- Each change has a card on the board (`mockups/prs/index.html`) and its own per-change page in `mockups/prs/`.
- Amplify deploy lags GitHub merges, sometimes by more than an hour. Verify with the live buildId and page content, using cache-busting `index.html?t=`.
- CI's stale-revert guard needs the `Intentional-revert: 988c4e02` trailer when re-touching lines the revert restored. Merge such PRs with a merge commit, not squash, so the trailer is visible.
- Local verification: run `node scripts/generate-vendor-css.js` then `npx next dev`, in one command with Playwright.
- Python checks use `~/.cache/v/bin/python`.
- The shop palette comes from `PUBLIC_SHELF_CARD_PALETTE` in src/lib/publicHeroRotation.ts.
