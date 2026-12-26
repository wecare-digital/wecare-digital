# Mockups

Static HTML mockups of WECARE.DIGITAL pages, published to GitHub Pages by
`.github/workflows/mockups-pages.yml`. This folder is not part of the deployed site:
it is not under `public/` or `src/pages/`, and nothing in the Next.js build reads it.

Open `index.html` for the page picker and the device-view switcher (one button per view in the
table below, including both foldable views). Each page renders inside an iframe of that width, so the real media
queries (phone type sizes, 64px mobile and 96px desktop section spacing) apply.

## Workflow for agents

Read [`.kiro/steering/mockup-first.md`](../.kiro/steering/mockup-first.md) before any design or UI change. The step-by-step procedure is in the skill [`.agents/skills/design-mockup/SKILL.md`](../.agents/skills/design-mockup/SKILL.md). In short: build in this mockup first, merge mockup-only PRs once CI passes, and change the real site only after the owner approves.

`robots.txt` only takes effect at a domain root. Pages serves this site under the `/wecare-digital/` subpath, so the `noindex` meta tag on each page is the main guard.

## State

Two pages are kept, both awaiting owner approval: `prs/home-who-shop.html` (WECARE-Home-Shop-Unified, Proposed; shows Current vs Proposed for the footer padding (F1, reveal unchanged), one shared shop card (S1), the card slot without autoplay (H1), type (T1), motion and colour (D1), copy (C1) and a written rules spec (U1)) and `prs/home-footer-type-unify.html` (WS3 to WS9: footer, cards, type, dashes; notes in `proposals/home-footer-type-unify.md`). The live site is unchanged: only `mockups/` was touched. Older mockup pages were removed to avoid confusion. Git history keeps them.

What shipped on Home: P1, H1 sub, N1 and C2 (#4162 to #4165), F2 and R9 (#4174, #4175) and S6, the Who we are block with real shop cards (#4178). R1 to R7 are NOT applied. R4 is not wanted.

Workflow: change one section at a time. Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR. After the Amplify deploy, verify that change on live wecare.digital at all ten device views. Only then start the next section. Never bundle several sections in one site PR.

## Files

- `index.html`: viewer with the page picker and device-view switcher.
- `prs/home-who-shop.html` ("WECARE-Home-Shop-Unified", Proposed): F1 footer padding, S1 shared shop card, H1 card slot without autoplay, T1 type, D1 motion and colour, C1 copy, U1 unified rules. Standard format, Current left and Proposed right. Styles: `assets/home-who-shop.css`; behaviour: `assets/home-who-shop.js`. Notes: `proposals/home-who-shop.md`.
- `assets/mockup.css`: design tokens, button styles and page styles copied from
  `src/styles/tokens.css`, `src/styles/button.css` and the components. Holds the Inter `@font-face`.
- `assets/changes.css`, `assets/prs.css`, `assets/diff.css`: shared page, per-change page and Today/Suggested diff styles.
- `assets/fonts/`: Inter v4.1 variable font, the same file the site serves. No external request.
- `assets/viewer.js`: the `PAGES` list and the device-view switcher.
- `robots.txt`: disallow all (only effective at a domain root).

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

The list lives in `WIDTHS` in `assets/viewer.js`. `?w=390`, `?w=768` and `?w=1280` in the viewer URL still work.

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

## Prompt: create a mockup

Copy, fill the angle brackets, and give it to a new session.

```text
Create a mockup for ONE change on WECARE.DIGITAL: <the change in one sentence>.
Page: <Home>. Card code: <S4>. Mockup and docs only, no src/ changes. Don't push.

Read first: .agents/skills/design-mockup/SKILL.md, .kiro/steering/mockup-first.md,
docs/handoff/home-redesign.md.

1. Standard format: Current on the left, Changed on the right, aligned row by row
   (mockups/assets/diff.css, model page mockups/prs/home-who-shop.html). Both sides are live HTML
   (no screenshots) with the real Inter font, the real logo, and the live section size,
   body size and spacing. Mark removed text with <del>, new text with <ins>, layout-only
   changes with a yellow dashed outline (.diff-moved). Put the same numbered pin on both
   sides at each change. Under each row, one-line notes. Stacked on phones (Today, then
   Changed). No more than one visual per change.
2. If the wording is open, put the recommended option on the page and list the other
   options as one short line each under the approval list.
3. End the page with a plain approval list: one line per change with
   "Reply: <code> yes / no".
4. Add the page to PAGES in mockups/assets/viewer.js and write the entry in
   mockups/proposals/<page>.md. Status: Proposed.
5. Validate with Playwright on `python3 -m http.server` in mockups/, at all ten views, with
   device emulation where it helps (touch, iOS and Android user agents): no horizontal
   overflow, images load, phone text 16px or more, tap targets 44px or more, nothing hidden
   by the chat pill or cookie banner, hero pill on one line, heading and lead inside the frame.
6. Run `node scripts/check-retired-public-pages.cjs` and
   `~/.cache/v/bin/python scripts/check_release_contracts.py`. Commit.

Report: the wording options, and a measurement table per view.
```

## Show only what changes

Standard mockup format: every page shows Current on the left and Changed on the right, aligned row by row, with `<del>`/`<ins>` marks and numbered pins (the same pin on both sides), one-line notes under each row, and a plain approval list at the bottom. No more than one visual per change. Styles: `assets/diff.css` (legend, `.diff-row`, `.diff-cell`, pins, `del`/`ins`, `.diff-moved`, `.diff-empty`, width switch). Model page: `prs/home-who-shop.html`. Sections must match the live look (Inter, the real logo mark, token colors). Keep text at 16px or more on phones.

## One PR = one mockup page

Each pending change gets its own page in `prs/` and an entry in `PAGES`. When a change ships or is reverted, update its status in `proposals/<page>.md` and remove the page once it is no longer needed (git history keeps it). Pages in `prs/` load assets as `../assets/x?v=__MOCKUP_VERSION__`.

## Add a page

1. Copy `prs/home-who-shop.html` to `mockups/prs/<name>.html`. Keep the `noindex` meta tag and the
   `../assets/mockup.css` link.
2. Replace the markup inside `<main>` with the new page. Reuse the classes in
   `assets/mockup.css`. Add page specific styles to that file under a comment naming
   the source component.
3. Add one line to `PAGES` in `assets/viewer.js`:
   `{ file: 'prs/<name>.html', label: '<Label>' },`

Rules for every page:

- No analytics, pixels, fonts or images loaded from other hosts. Pages must work offline.
- Copy text and tokens from the real source files. Do not invent values.
- Do not add a Cookie settings button to the footer (removed in #4105).

## Publish

Pushing a change under `mockups/` to `wecare.digital` runs the workflow, which uploads
this folder as the Pages artifact. The workflow can also be started by hand
(`workflow_dispatch`). GitHub Pages must be set to "GitHub Actions" as its source in the
repository settings before the first deploy succeeds.

### Cache busting

Pages reference assets as `assets/mockup.css?v=__MOCKUP_VERSION__` (also `viewer.js`). The workflow replaces `__MOCKUP_VERSION__` in `mockups/*.html` and `mockups/prs/*.html` with the short
commit SHA before upload, so every deploy uses new asset URLs. `viewer.js` reads the same
version from its own script URL and appends it to the iframe page URLs. Keep the placeholder
in new pages. Opened locally, the placeholder is just an unused query string.
