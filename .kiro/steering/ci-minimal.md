---
inclusion: always
---
# CI and pull request rules (owner decision, Dec 2026)

The owner wants fast CI. Every agent working in this repo must follow these rules unless the owner asks otherwise in the current conversation.

## No PR CI (owner decision, 14 Dec 2026)
- PR CI took too long, so the owner turned it off. `.github/workflows/ci.yml` has one no-op step under the required job name "Public release regression checks" so branch protection and auto-merge.yml keep working. Do not add checkout, installs, tests, lint, builds or any other step to it, and do not add other workflows.
- Full provider-free release contracts still run before every Amplify production build (amplify.yml runs scripts/check_release_contracts.py). A failing contract or type error shows up as a failed Amplify build; the previous site stays live.
- scripts/check_ci_minimal.cjs enforces this. Changes to CI policy require manual review and an explicit owner request.
- Run the checks locally before merging shared/policy changes (see below).
## Do not hold or block PRs
- Do not add the `do-not-merge` label and do not keep PRs as drafts to stop auto-merge. Branches named `qa/...` are skipped by auto-merge, so do not use a `qa/` branch for work that should ship.

## One PR per batch, based on current main
- Open one consolidated PR for a batch of related changes. Do not open a second PR that edits the same files as another open PR. Update the existing one instead.
- Before opening or pushing a PR, merge or rebase the latest `origin/wecare.digital` and resolve conflicts, keeping what is already on main.
- Another agent may be pushing to the same branch. Fetch before you push; never force-push over someone else's commits.

## Keep the release contracts green in the same PR
- The `scripts/check_*.cjs` / `check_*.mjs` contracts assert exact source text. If your change renames a component, swaps `<button>` for the shared `<Button>`, or rewrites markup a contract quotes, update that assertion in the same PR so it checks the same behaviour against the new code. Do not delete an assertion to make it pass.
- Before pushing policy/shared changes, run the contracts locally: `python3 scripts/check_release_contracts.py` (needs boto3), or at least `node scripts/<name>` for each Node check listed in it, plus `npx tsc --noEmit`. CI no longer builds the site, so a type error otherwise first shows up as a failed Amplify build.
