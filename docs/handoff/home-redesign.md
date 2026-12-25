# Home redesign handoff

## Start here

1. Read `.kiro/steering/mockup-first.md` and `.agents/skills/design-mockup/SKILL.md`.
2. S4 (#4155) is live (heading "Everything you need, in one place" with a blank slot under it). Verify the slot at all ten views.
3. Browser and device default states (selection, focus, accent-color, autofill, backdrop) are specified in `docs/design/foundation/system-states.md`. Follow it; change them in the foundation only.
4. Ask the owner which pending card is next (Home: next changes or T2).

## State
- Live on wecare.digital:
  - cookie banner #4100/#4101/#4115
  - phone text >=16px #4102
  - footer Cookie settings removed #4105
  - code panel gap #4108
  - R3 #4131, R6 #4132, R7 #4133, R1 #4134, F1 #4138
  - C1 option A #4153 (cookie banner text without "ads") and S2 option A #4149 ("We work in the background" heading above the code panel)
  - T1 option C #4142 (verified in a browser: no gradient; dots amber, purple, green, blue, lime; only the active tile outlined; no "whatsapp" in the panel)
- Live: S4 #4155 ("Everything you need, in one place" heading with a blank reserved slot; the heading is on live wecare.digital, the slot is still empty until S4a/S4b ship).
- Merged, deploy pending (check live buildId): P1 #4162, H1 sub #4163, N1 #4164, C2 #4165.
- Pending owner approval, one PR each, mockups in `mockups/prs/`, in board order: Home: next changes (`mockups/prs/home-next.html`, items H2 hero words, S4a, S4b, L1, L2, W1, T2a, T2b, T2c, A1, approved one by one) and the full T2 card. `home-final.html` is partly approved (the rest moved to home-next). R8, R5, S1 and S3 are replaced (their pages stay as reference). Notes: `mockups/proposals/home-v4.md`. Fresh findings: `mockups/proposals/home-assessment.md`.
- Next workstream: the foundation system states (`docs/design/foundation/system-states.md`, P1 list), mockup first. Pages not yet linked to the foundation: /404, plus the inner-shell note.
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

## Device views
Check every mockup, and verify every site change locally and on live, at all ten views: 320×568, 360×800, 390×844, 430×932, 344×882 (foldable folded), 673×841 (foldable unfolded), 768×1024, 1024×768, 1280×800, 1440×900. Full table, per-view checks and Playwright emulation notes: `mockups/README.md` ("Device views").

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
