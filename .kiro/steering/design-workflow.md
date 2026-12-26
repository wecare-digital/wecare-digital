---
inclusion: always
---
# Design workflow (owner decision)
Applies to every agent in every session.
## Edit the real site by default
- Design and UI changes go straight into the real files in `src/`. Do not build a mockup first and do not edit mockup files instead of the real ones.
- Make a mockup only when the owner asks for one in the current conversation, and only for the thing asked. Do not publish it to GitHub Pages and do not add a `mockups/` folder, a Pages workflow or preview routes to the repo. Share it as a local file or a screenshot.
- Never add preview or mockup routes to the Next.js site (a `/design-preview` page was added and reverted in #4103 and #4107).
- The GitHub Pages mockup site (https://wecare-digital.github.io/wecare-digital/) and the `mockups/` folder were removed.
- Change one section at a time, one small PR each. After the Amplify deploy, verify the change on live https://wecare.digital/.
## Device views
Every site change is verified (locally before merge, and on live after deploy), at all of these views (CSS px): 320×568 small phone, 360×800 Android phone, 390×844 iPhone, 430×932 large phone, 344×882 foldable folded, 673×841 foldable unfolded, 768×1024 tablet portrait, 1024×768 tablet landscape / small laptop, 1280×800 desktop, 1440×900 large desktop.
- Per view: no horizontal overflow, phone text 16px or more, tap targets 44px or more, nothing hidden by the fixed chat pill or cookie banner, hero pill on one line.
- Use Playwright device emulation where it helps (`devices['iPhone 13']`, `devices['Pixel 7']`, touch, iOS and Android user agents). There is no Galaxy Z Fold descriptor, so use custom viewports for the fold sizes.

## Owner's design rules
- Shared foundation Button only: lime fill, no border, 13px radius, 54px default height, weight 600, 17px (18px on phones).
- No end icon or arrow on buttons (`glyph={false}`).
- Cookie banner: Reject and Accept look identical. Short copy with no third-party company names (no Meta, OpenAI, Google). No "Cookie settings" link in the footer.
- Phone text is at least 16px.
- Copy is short and crisp.
## Gotchas
- Amplify deploy lags GitHub merges, sometimes by more than an hour. Verify with the live buildId and page content, using cache-busting `index.html?t=`.
- CI's stale-revert guard needs the `Intentional-revert: 988c4e02` trailer when re-touching lines the revert restored. Merge such PRs with a merge commit, not squash.
- The shop palette comes from `PUBLIC_SHELF_CARD_PALETTE` in src/lib/publicHeroRotation.ts.
