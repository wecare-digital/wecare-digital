# Home and Shop · unified cards

Status: Proposed. Review only; production src/ is untouched.

- WS1: approved neutral Who we are paragraph and four guiding principles; matching multicolour eyebrow dashes; one real catalogue card at a time with continuous four-direction transitions, no paging UI, single pause/play, swipe and reduced-motion support.
- WS2: share five geometry and palette slots across Home and Shop. Omit displayed prices from both cards, and omit identifiers from Home. Shop shows registered SKU only. Preserve the price, availability, identifiers and checkout data on linked detail paths.
- Snapshot: 59 real shop listings from the public catalogue. The production implementation must share the canonical Shop shelf composition and palette rather than duplicate the snapshot. Current and proposed shop rail are included for comparison; filtering retains the canonical geometry slot.
- Source after approval: src/pages/index.tsx, src/components/ShopListingView.tsx and shared shop catalogue composition; use shared typography and palette tokens. Separate implementation PRs per section; no real-site changes here.
- Next review: typography/device matrix, motion controls, complete shop list and SKU parity, then workflow and closing section proposals separately.

Deployment record: PR #4230 intentionally replaced the earlier six-item design at 14d0b34d with the approved no-pagination mockup. GitHub Pages deployment for f32aab7 succeeded. The first PR regression check reported a stale-revert warning because that intentional replacement was not recorded in the commit message. Published HTML verified 59 Home cards, 59 Shop cards and 42 Shop-only SKU labels. Browser/device checks remain outstanding.
