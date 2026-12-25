# Home redesign handoff

## Start here

1. Read `.kiro/steering/mockup-first.md` and `.agents/skills/design-mockup/SKILL.md`.
2. Check whether T1 (#4142) is live, and verify it with the checklist below.
3. Ask the owner which pending card is next (R5, S2, S1 or S3).

## State
- Live on wecare.digital:
  - cookie banner #4100/#4101/#4115
  - phone text >=16px #4102
  - footer Cookie settings removed #4105
  - code panel gap #4108
  - R3 #4131, R6 #4132, R7 #4133, R1 #4134, F1 #4138
- Merged, not yet live: T1 option C #4142. Verify on live: no gradient box on the running step; tick, underline and dot cycle amber, purple, green, royal blue, lime; only the active tile is outlined; "chat" not "whatsapp" in the panel.
- Pending owner approval, one PR each, mockups in `mockups/prs/`: R5 wording edits, S2 How it works strip, S1 real services on Home, S3 services catalogue.
- Open question: rename the floating "WhatsApp" support button?
- Not wanted: R4, `home-proposal.html`, design preview on the site (#4103 reverted in #4107).
- Reverted bundle: #4122 and #4124, reverted in #4125.
- Not started: other pages (shop, blog, ...). Stay on Home until the owner moves on.
- Gotchas:
  - Amplify deploy lags GitHub merges, sometimes by more than an hour. Verify with the live buildId and page content, using cache-busting `index.html?t=`.
  - CI's stale-revert guard needs the `Intentional-revert: 988c4e02` trailer when re-touching lines the revert restored. Merge such PRs with a merge commit, not squash, so the trailer is visible.
  - Local verification: run `node scripts/generate-vendor-css.js` then `npx next dev`, in one command with Playwright.
  - Python checks use `~/.cache/v/bin/python`.
  - The shop palette comes from `PUBLIC_SHELF_CARD_PALETTE` in src/lib/publicHeroRotation.ts.

## Rule
Each change has a board card in `mockups/prs/index.html` and a per-change page in `mockups/prs/`. One PR per change, only after owner approval.
