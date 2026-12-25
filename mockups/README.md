# Mockups

Static HTML mockups of WECARE.DIGITAL pages, published to GitHub Pages by
`.github/workflows/mockups-pages.yml`. This folder is not part of the deployed site:
it is not under `public/` or `src/pages/`, and nothing in the Next.js build reads it.

Open `index.html` for the page picker and the width switcher (Phone 390, Tablet 768,
Desktop 1280). Each page renders inside an iframe of that width, so the real media
queries (phone type sizes, 64px mobile and 96px desktop section spacing) apply.

## Workflow for agents

Read [`.kiro/steering/mockup-first.md`](../.kiro/steering/mockup-first.md) before any design or UI change. The step-by-step procedure is in the skill [`.agents/skills/design-mockup/SKILL.md`](../.agents/skills/design-mockup/SKILL.md). In short: build in this mockup first, merge mockup-only PRs once CI passes, and change the real site only after the owner approves.

`robots.txt` only takes effect at a domain root. Pages serves this site under the `/wecare-digital/` subpath, so the `noindex` meta tag on each page is the main guard.

## State

Home is back to the pre-#4122 design (revert merged in #4125). R1 to R7 are NOT applied. The owner will pick the first section to change. `home-refine.html` and `home-changes.html` stay as reference only. R4 and `home-proposal.html` are not wanted.

Workflow: change one section at a time. Each change gets its own mockup (Current vs Proposed, that section only), owner approval, and its own small site PR. After the Amplify deploy, verify that change on live wecare.digital at 390, 768, 1024 and 1280. Only then start the next section. Never bundle several sections in one site PR.

## Files

- `prs/index.html`: the PR board, the default viewer page ("Home: PR board"). One card per pending change in the recommended order, plus Done and Reverted lists.
- `prs/<code>.html` (`f1`, `t1`, `r5`, `s2`, `s1`, `s3`): one PR-style page per change. Styles: `assets/prs.css`, on top of `changes.css`, `home-v2.css` and, for F1 and T1, `home-v3.css`.
- `index.html`: viewer with the page picker and width switcher.
- `home-changes.html`: section-only comparison for the Home refinements (R1 to R7). Each block shows only the changed section, Current and Proposed side by side (stacked on phones). This is the default page in the viewer. Styles: `assets/changes.css`; behaviour: `assets/changes.js`.
- `assets/fonts/`: Inter v4.1 variable font, the same file the site serves. Pages use it through an `@font-face` in `mockup.css`, so no external request.
- `home.html`: the full Home page (kept for reference).
- `home-proposal.html`: proposed Home with numbered tags; see `proposals/home.md`. The viewer has a "Compare with current" button for it.
- `home-refine.html`: refined Home (R1 onward); see `proposals/home-refine.md`. The viewer has a "Compare with current" button for it.
- `assets/refine.js`: behaviour for `home-refine.html` only (active highlight cycle, scroll reveal, headline pill width glide).
- `assets/mockup.css`: design tokens, button styles and page styles copied from
  `src/styles/tokens.css`, `src/styles/button.css` and the components.
- `assets/page.js`: headline pill rotation, consent banner dismissal and re-open (from the viewer button "Show cookie banner again").
- `assets/viewer.js`: the `PAGES` list and the width switcher.

## Show only what changes

New mockups show only the sections being changed, as Current and Proposed side by side, not full pages. Copy a block from `home-changes.html`. Sections must match the live look (Inter, the real logo mark, token colors). Keep text at 16px or more on phones.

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
