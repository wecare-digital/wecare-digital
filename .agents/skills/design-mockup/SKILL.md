---
name: design-mockup
description: Show any design or UI change on any WECARE.DIGITAL page as a section-only mockup on GitHub Pages before touching src/. Use for every design, layout, copy-look or style change request. Covers where the mockup files live, how to present Current vs Proposed, how to deploy and verify the mockup, and how to apply approved changes to the real site.
---

# Design mockup

Owner rule: every design or UI change, on any page, is shown in the mockup first. The real site (`src/`) changes only after the owner approves and names the changes to apply.

## Where things live

- `mockups/`: one HTML file per change set. Published at https://wecare-digital.github.io/wecare-digital/.
- `mockups/assets/viewer.js`: the `PAGES` list (add one line per new page) and the device-view switcher (ten views, see "Device views").
- `mockups/assets/mockup.css`: tokens and component styles copied from `src/styles/tokens.css` and the shared Button.
- `mockups/assets/changes.css` and `changes.js`: layout and behaviour for section-only pages. Copy a block from `mockups/home-changes.html`.
- `mockups/assets/fonts/`: the real Inter variable font (same file as `public/fonts`), loaded by `@font-face` in `mockup.css`.
- Logo: inline the real mark from `src/components/BrandMark.tsx`. Do not redraw it.
- Cache busting: reference assets as `assets/x.css?v=__MOCKUP_VERSION__`. Keep the placeholder in every page.
- Workflow: `.github/workflows/mockups-pages.yml` stamps the version and deploys on changes under `mockups/`.
- `mockups/prs/`: the PR board (`index.html`) and one page per pending change. Styles: `assets/prs.css`.
- Proposals: `mockups/proposals/<page>.md`, one entry per change (R1, R2, ...).

## How to show a change

Standard format (owner decision): Current on the left, Changed on the right, aligned row by row, with `<del>`/`<ins>` marks, a yellow dashed outline for layout-only changes, numbered pins (same pin on both sides), one-line notes under each row, and a plain approval list at the bottom. No more than one visual per change. Reuse `mockups/assets/diff.css`. Model page: `mockups/prs/r8.html`. The steps below still apply for content and checks.

1. Build the page as live HTML, Current left and Changed right, aligned row by row (stacked on phones).
2. Use small labels ("Today", "Changed") and numbered pins.
3. Add one entry per change to `mockups/proposals/<page>.md` with its number and a one-line description.
4. Show the whole page the change sits in, twice (Current and Changed). Mark every difference. Do not split it into per-change blocks.
5. Match the live look: Inter, the real logo, token colors and sizes. Compare the computed font-family and size with https://wecare.digital/.
6. Keep `noindex`, no links from the site, no trackers, no external requests.
7. Add the page to `PAGES` in `viewer.js`.

## Device views

Every mockup is checked, and every site change is verified (locally before merge, and on live after deploy), at all of these views:

| View | Size (CSS px) |
| --- | --- |
| Small phone | 320×568 (iPhone SE 1st gen, small Android) |
| Android phone | 360×800 |
| iPhone | 390×844 |
| Large phone | 430×932 |
| Foldable, folded | 344×882 |
| Foldable, unfolded | 673×841 (Galaxy Z Fold inner) |
| Tablet portrait | 768×1024 |
| Tablet landscape / small laptop | 1024×768 |
| Desktop | 1280×800 |
| Large desktop | 1440×900 |

Check at every view:

- No horizontal overflow (`document.documentElement.scrollWidth <= innerWidth`).
- Phone text is at least 16px (every view under 768px wide, including both foldable views).
- Tap targets are at least 44px high and wide.
- Nothing is hidden by the fixed chat pill or the cookie banner. Scroll to the bottom and dismiss the banner to check both states.
- The hero pill stays on one line.
- Images load and the heading and lead stay inside their frame.

Playwright device emulation, where it helps:

- Built-in descriptors set viewport, touch and user agent together: `devices['iPhone SE']` (320), `devices['iPhone 13']` (390, iOS Safari agent), `devices['iPhone 14 Pro Max']` (430), `devices['Pixel 7']` (412, Android Chrome agent), `devices['iPad Mini']` (768). Use them with `browser.newContext({ ...devices['iPhone 13'] })`.
- `devices['Galaxy Z Fold 5']` does not exist in the installed Playwright. Check with `Object.keys(devices)` first. For the fold views and any size without a descriptor, use a custom context: `{ viewport: { width: 344, height: 882 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, userAgent: <Pixel 7 userAgent> }` (673×841 for unfolded).
- Phones and foldables: `hasTouch: true`, `isMobile: true`, and the iOS or Android user agent. Tablets: touch on. Desktop views: plain viewport, no touch.
- Emulation does not replace the matrix. Run all ten sizes, even when a descriptor exists for only some of them.

Show Proposed at every view on the per-change page with the device strip (`mockups/assets/devices.css`, see `mockups/README.md`). The viewer (`mockups/index.html`) has one button per view.

## Deploy

1. Open a mockup-only PR (only `mockups/` and `.kiro/steering/` changes).
2. Merge once the required check "Public release regression checks" passes. No need to ask first.
3. Wait for the "Mockups Pages" workflow to finish.
4. Verify in a browser at all ten device views. Check fonts, logo and stacking.
5. Share links as markdown links: the viewer and the direct page, for example [Viewer](https://wecare-digital.github.io/wecare-digital/) and [Home changes](https://wecare-digital.github.io/wecare-digital/home-changes.html).

If styles look stale, check cache busting first.

## After approval

State: Home is back to the pre-#4122 design (revert merged in #4125). R1 to R7 are NOT applied. The owner will pick the first section to change. `home-refine.html` and `home-changes.html` stay as reference only. R4 and `home-proposal.html` are not wanted.

### One section at a time

1. Change one section at a time.
2. Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR.
3. After the Amplify deploy, verify that change on live https://wecare.digital/ at all ten device views. Check that the `buildId` has changed.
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

## Prompt: create a mockup

Copy, fill the angle brackets, and give it to a new session.

```text
Create a mockup for ONE change on WECARE.DIGITAL: <the change in one sentence>.
Page: <Home>. Card code: <S4>. Mockup and docs only, no src/ changes. Don't push.

Read first: .agents/skills/design-mockup/SKILL.md, .kiro/steering/mockup-first.md,
docs/handoff/home-redesign.md,
docs/design/foundation/system-states.md (browser and device default states, lime selected rule).

1. Standard format: Current on the left, Changed on the right, aligned row by row
   (mockups/assets/diff.css, model page mockups/prs/r8.html). Both sides are live HTML
   (no screenshots) with the real Inter font, the real logo, and the live section size,
   body size and spacing. Mark removed text with <del>, new text with <ins>, layout-only
   changes with a yellow dashed outline (.diff-moved). Put the same numbered pin on both
   sides at each change. Under each row, one-line notes. Stacked on phones (Today, then
   Changed). No more than one visual per change.
2. If the wording is open, put the recommended option on the page and list the other
   options as one short line each under the approval list.
3. End the page with a plain approval list: one line per change with
   "Reply: <code> yes / no".
4. Update the board card (mockups/prs/index.html) and the entry in
   mockups/proposals/<page>.md. Status: Proposed.
5. Validate with Playwright on `python3 -m http.server` in mockups/, at all ten views, with
   device emulation where it helps (touch, iOS and Android user agents): no horizontal
   overflow, images load, phone text 16px or more, tap targets 44px or more, nothing hidden
   by the chat pill or cookie banner, hero pill on one line, heading and lead inside the frame.
6. Run `node scripts/check-retired-public-pages.cjs` and
   `~/.cache/v/bin/python scripts/check_release_contracts.py`. Commit.

Report: the wording options, and a measurement table per view.
```
