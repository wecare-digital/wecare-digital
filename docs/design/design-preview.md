# Design preview

One page, `/design-preview/`, shows design proposals on the real site. It embeds the actual routes in same-origin iframes, so fonts, tokens, media queries, header, footer and consent banner are the live ones. The page is `noindex, nofollow`, is not linked from any menu, and is absent from the sitemap, search index and manifests.

## Open it

Run `npm run dev` and open `http://localhost:3000/design-preview/`. On a deployed build, open `/design-preview/` directly.

Controls: Page, Section (scrolls the frame), Proposal, width (Phone 390, Tablet 768, Desktop 1280), Before, After, Side by side, and Fit to screen. The state is kept in the URL, for example:

`/design-preview/?page=home&w=390&mode=side&proposal=mobile-type-scale&section=.cb.home-close`

"Before" is the untouched route. "After" injects the proposal CSS into the frame.

## Add a page, section or proposal

Everything lives in `src/design-preview/registry.ts`.

1. Page: add an entry to `PREVIEW_PAGES` with `id`, `label` and the real route `path` (with trailing slash).
2. Section: add `{ label, selector }` to that page's `sections`, using a real id or class from the page source.
3. Proposal: add an entry to `PREVIEW_PROPOSALS` with the PR link, a note, and `css` keyed by page path (`'*'` applies to every page). Wrap phone-only rules in `@media (max-width:767px)`.

## Notes

- Consent state is per browser. Clear site data to see the cookie banner in a frame.
- Proposal CSS uses `html body` and `!important` to beat scoped styled-jsx rules without editing components.
- The first proposal, `mobile-type-scale`, reproduces PR #4102 for the home page and the shared footer and cookie banner. The Home closing card rules apply under 900px, as in the PR. Out of scope: `--public-enlarged-section-size` (30px to 32px), the `--h1` to `--h4` mapping at 480px, button font size at 768px, the closing band eyebrow floor, and the `LegalDocument`, `ContactLocation` and `Header` changes. Contact, Privacy and Terms therefore differ from the PR branch in headings. Check those on the PR branch.
- Rendering still needs a real browser check: iframe load and the section jump after hydration.
- Framing works because deployed headers send `X-Frame-Options: SAMEORIGIN`. `next.config.js` uses the same value for `next dev`.
