---
inclusion: always
---
# CI and pull request rules (owner decision, Dec 2026)

The owner wants fast CI. Every agent working in this repo must follow these rules unless the owner asks otherwise in the current conversation.

## CI stays minimal
- The only workflows are `.github/workflows/ci.yml` and `.github/workflows/auto-merge.yml`. Do not add workflow files, including QA-only, browser, acceptance or push-triggered ones.
- The required job "Public release regression checks" runs only: checkout, revision check, pinned `npm ci`, Python dependency install and `python3 scripts/check_release_contracts.py` (about 45 seconds).
- Do not add to CI or to `scripts/check_release_contracts.py`: `npm run build`, ESLint or the lint warning ratchet, `pytest`, `node --test`, Playwright/Chromium or any browser run. Amplify runs the production build after merge. `check_release_contracts.py` also runs inside every Amplify build, so anything added there slows production deploys too.
- `scripts/check_ci_minimal.cjs` enforces this and fails the required check if it is broken. Do not edit or remove it to get a PR through.
- Run browser, lint and Python test checks locally when you need them. Do not wire them into CI.

## Do not hold or block PRs
- Do not add the `do-not-merge` label and do not keep PRs as drafts to stop auto-merge. Branches named `qa/...` are skipped by auto-merge, so do not use a `qa/` branch for work that should ship.

## One PR per batch, based on current main
- Open one consolidated PR for a batch of related changes. Do not open a second PR that edits the same files as another open PR. Update the existing one instead.
- Before opening or pushing a PR, merge or rebase the latest `origin/wecare.digital` and resolve conflicts, keeping what is already on main.
- Another agent may be pushing to the same branch. Fetch before you push; never force-push over someone else's commits.

## Keep the release contracts green in the same PR
- The `scripts/check_*.cjs` / `check_*.mjs` contracts assert exact source text. If your change renames a component, swaps `<button>` for the shared `<Button>`, or rewrites markup a contract quotes, update that assertion in the same PR so it checks the same behaviour against the new code. Do not delete an assertion to make it pass.
- Before pushing, run the contracts locally: `python3 scripts/check_release_contracts.py` (needs boto3), or at least `node scripts/<name>` for each Node check listed in it, plus `npx tsc --noEmit`. CI no longer builds the site, so a type error otherwise first shows up as a failed Amplify build.
