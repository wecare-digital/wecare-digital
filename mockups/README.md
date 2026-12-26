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

Home is back to the pre-#4122 design (revert merged in #4125). R1 to R7 are NOT applied. The owner will pick the first section to change. `home-refine.html` and `home-changes.html` stay as reference only. R4 and `home-proposal.html` are not wanted.

Workflow: change one section at a time. Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR. After the Amplify deploy, verify that change on live wecare.digital at all ten device views. Only then start the next section. Never bundle several sections in one site PR.

## Files

- `prs/index.html`: the PR board, the default viewer page ("Home: PR board"). One card per pending change in the recommended order, plus Replaced, Done and Reverted lists.
- `prs/home-fresh.html` ("Home: fresh design mockup", Proposed): five Home changes, Today left and Suggested right (HF1 to HF5): Who we are with offset ecosystem cards, phone code panel 726px, lime underline, Tell us what you need and What you notice wording. Standard format. Styles: `assets/home-fresh.css`. Notes: `proposals/home-fresh.md`.
- `prs/home-full.html` ("Home: full mockup (final)", Proposed): the whole Home page, header to footer, in a Desktop 1280 and a Mobile 390 frame (container queries, `assets/devices.css`), with a Today and Changed switch, the neutral service card, the three first-line options (a, b, c), ranked suggestions and the approval list (HW1 to HX1). Styles: `assets/home-full-live.css` (generated from live Home at origin/wecare.digital, media queries turned into container queries; regenerate, do not edit) and `assets/home-full.css`; behaviour: `assets/home-full.js`. Notes: `proposals/home-full.md`.
- `prs/home-final-2.html` ("Home: final changes", Superseded by the full mockup): the nine rows from the fresh audit of live (`proposals/home-assessment-3.md`). Standard format, styles in `assets/home-final-2.css`.
- `prs/home-s6.html` ("Home: who we are and our services", Decided: shipped as #4178 with real shop cards, no contact button): S6, the owner's "Who we are" block and a grid of real service cards in the empty space under "Everything you need, in one place" (replaces S5). Standard format, styles in `assets/s6.css`.
- `prs/home-s5.html` ("Home: empty space, share icon, spacing", Decided: F2 and R9 shipped in #4174 and #4175, S5 replaced by S6): S5 (blank space under "Everything you need, in one place": option A remove, or option B one sentence B1 to B3), F2 (24px room under the Stay connected row at 359px and narrower, so the chat pill clears the share icon) and R9 (96px section spacing from 768px). Standard format, styles in `assets/s5.css`, real 320px screenshots in `assets/shots/s5/`.
- `prs/home-next.html` ("Home: next changes"): what is still open on Home after P1, H1 sub, N1 and C2 shipped (#4162 to #4165): hero words, search box and topic cards, wording repeats, type sizes, tap area. Findings: `proposals/home-assessment.md`.
- `prs/home-final.html` ("Home: final mockup", partly approved: P1, H1 sub, N1 and C2 shipped, the rest moved to home-next): the owner's final review of the whole Home page, row by row. Replaces R8, R5, S1 and S3. Extra styles: `assets/final.css` (search box and topic cards).
- `prs/<code>.html` (`f1`, `t1`, `r5`, `s2`, `s1`, `s3`, `c1`, `s4`, `t2`): one PR-style page per change. Styles: `assets/prs.css`, on top of `changes.css`, `home-v2.css` and, for F1 and T1, `home-v3.css`.
- `index.html`: viewer with the page picker and device-view switcher.
- `home-changes.html`: section-only comparison for the Home refinements (R1 to R7). Each block shows only the changed section, Current and Proposed side by side (stacked on phones). This is the default page in the viewer. Styles: `assets/changes.css`; behaviour: `assets/changes.js`.
- `assets/fonts/`: Inter v4.1 variable font, the same file the site serves. Pages use it through an `@font-face` in `mockup.css`, so no external request.
- `home.html`: the full Home page (kept for reference).
- `home-proposal.html`: proposed Home with numbered tags; see `proposals/home.md`. The viewer has a "Compare with current" button for it.
- `home-refine.html`: refined Home (R1 onward); see `proposals/home-refine.md`. The viewer has a "Compare with current" button for it.
- `assets/refine.js`: behaviour for `home-refine.html` only (active highlight cycle, scroll reveal, headline pill width glide).
- `assets/mockup.css`: design tokens, button styles and page styles copied from
  `src/styles/tokens.css`, `src/styles/button.css` and the components.
- `assets/page.js`: headline pill rotation, consent banner dismissal and re-open (from the viewer button "Show cookie banner again").
- `assets/viewer.js`: the `PAGES` list and the device-view switcher.
- `assets/devices.css`: the device strip (see "Device strip").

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

### Device strip

`assets/devices.css` shows one change at several widths on a per-change page. Load it after `home-v2.css`. Each `<li class="ds-item">` has a caption and a fixed-width frame. The frame is a size container, so container queries inside it follow the frame width, not the browser window, like `.ft-frame` in `home-v3.css`.

```html
<ul class="ds-strip">
  <li class="ds-item">
    <p class="ds-cap">Small phone 320&times;568 <span>iPhone SE 1st gen</span></p>
    <div class="ds-scroll"><div class="ds-frame" style="--fw:320px"> ...the section... </div></div>
  </li>
</ul>
```

Write the section's responsive rules as `@container (min-width: 768px)`, not `@media`. A frame wider than the page scrolls inside its `.ds-scroll` box. See `prs/s2.html` for a full example with all ten views.

## Prompt: create a mockup

Copy, fill the angle brackets, and give it to a new session.

```text
Create a mockup for ONE change on WECARE.DIGITAL: <the change in one sentence>.
Page: <Home>. Card code: <S4>. Mockup and docs only, no src/ changes. Don't push.

Read first: .agents/skills/design-mockup/SKILL.md, .kiro/steering/mockup-first.md,
docs/handoff/home-redesign.md.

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

## Show only what changes

Standard mockup format: every page shows Current on the left and Changed on the right, aligned row by row, with `<del>`/`<ins>` marks and numbered pins (the same pin on both sides), one-line notes under each row, and a plain approval list at the bottom. No more than one visual per change. Styles: `assets/diff.css` (legend, `.diff-row`, `.diff-cell`, pins, `del`/`ins`, `.diff-moved`, `.diff-empty`, width switch). Model page: `prs/r8.html`. Older section-only pages (`home-changes.html`) stay as reference. Sections must match the live look (Inter, the real logo mark, token colors). Keep text at 16px or more on phones.

## One PR = one mockup page

Each pending change gets its own page in `prs/` and a card on `prs/index.html`. Update the card status (Proposed, Approved, Live, Reverted) when the change ships or is reverted. Pages in `prs/` load assets as `../assets/x?v=__MOCKUP_VERSION__`.

## Add a page

1. Copy `home.html` to `mockups/<name>.html`. Keep the `noindex` meta tag and the
   `assets/mockup.css` link.
2. Replace the markup inside `<main>` with the new page. Reuse the classes in
   `assets/mockup.css`. Add page specific styles to that file under a comment naming
   the source component.
3. Add one line to `PAGES` in `assets/viewer.js`:
   `{ file: '<name>.html', label: '<Label>' },`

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

Pages reference assets as `assets/mockup.css?v=__MOCKUP_VERSION__` (also `page.js` and
`viewer.js`). The workflow replaces `__MOCKUP_VERSION__` in `mockups/*.html` and `mockups/prs/*.html` with the short
commit SHA before upload, so every deploy uses new asset URLs. `viewer.js` reads the same
version from its own script URL and appends it to the iframe page URLs. Keep the placeholder
in new pages. Opened locally, the placeholder is just an unused query string.
