---
inclusion: always
---
# CI and pull request rules (owner decision, Dec 2026)

The owner wants fast CI. Every agent working in this repo must follow these rules unless the owner asks otherwise in the current conversation.

## Scoped PR CI is ON (owner decision, 14 Dec 2026)
- The owner turned automatic PR checks back on after the brief no-op period (#3286). Do not turn them off again without an explicit owner request.
- Keep PR CI in ci.yml, auto-merge in auto-merge.yml, and conflict repair in auto-merge-repair.yml. Keep the job names and exact synthetic-merge revision checks.
- scripts/check_pr_contracts.py plans from the actual base-to-merge diff, including deletions and renames. Continuity records under docs/continuity/ need only the route/policy/gitignore guards and JSON validation, without dependency installation.
- Narrow product-owned frontend changes run the shared safety, checkout, authentication, privacy and current-route contracts plus the affected product tests. A change outside those explicitly scoped directories, including backend, shared code, policy, config, dependency or test changes, runs the full existing release-contract suite.
- PR CI (owner decision, 26 Dec 2026) runs only: stale-revert guard, retired-page guard, source syntax checks, typecheck, and the CORE_NODE safety contracts plus the OpenAI pixel check. ESLint, product acceptance suites and the full release contracts no longer run on PRs.
- Full provider-free release contracts still run before every Amplify production build. The “Checkout browsers” PR job was removed by owner decision on 23 Dec 2026; checkout flows are covered by the scoped contracts and the post-promote smoke. Do not remove a safety assertion simply to obtain a passing result.
- scripts/check_ci_minimal.cjs enforces the new CI policy. Changes to CI policy require manual review. Do not maintain a historical public URL registry; current registration and synthetic missing-page probes are the authority.
- Before independent backend production publishing, run the complete release suite against the exact release revision and follow the existing deployment approval path.
- GitHub Actions in workflows must be pinned to full 40-character commit SHAs with the version in a trailing comment (for example `actions/checkout@<sha> # v7`). Do not use mutable tags. scripts/check_ci_minimal.cjs enforces this.

## Merge gate and release train (owner decision, 23 Dec 2026)
- No required checks (owner decision, 26 Dec 2026): the "Required PR regression checks" ruleset was deleted. CI still runs and reports, but nothing waits for it: auto-merge.yml merges a non-draft PR on open/push without checking CI, the release train and scripts/require_release_ci.py only require the commit to be the merge of one same-repo PR. Full release contracts still run in scripts/gen3_build.sh, so a broken change fails the production build.
- auto-merge.yml never merges or readies drafts and stops when the release switch (SSM `/wecare/release/automatic`) is not `on`.
- Workflow, release, infrastructure, payment and sign-in changes are merged by the owner only. Agents must not merge them with `gh pr merge`.
- Merging does not deploy. The release train in the release-automation trigger deploys the branch tip at most once per 60-minute window (label `urgent-release` skips the wait). Do not start Gen 3 deployments or release builds by hand to get around it.
- Labels (`do-not-merge`, `qa-only`), `[QA only]` titles and `qa/` branch names are not holds; open a draft instead.
## One PR per batch, based on current main
- Open one consolidated PR for a batch of related changes. Do not open a second PR that edits the same files as another open PR. Update the existing one instead.
- Before opening or pushing a PR, merge or rebase the latest `origin/wecare.digital` and resolve conflicts, keeping what is already on main.
- Another agent may be pushing to the same branch. Fetch before you push; never force-push over someone else's commits.

## Keep the release contracts green in the same PR
- The `scripts/check_*.cjs` / `check_*.mjs` contracts assert exact source text. If your change renames a component, swaps `<button>` for the shared `<Button>`, or rewrites markup a contract quotes, update that assertion in the same PR so it checks the same behaviour against the new code. Do not delete an assertion to make it pass.
- Before pushing policy/shared changes, run the contracts locally: `python3 scripts/check_release_contracts.py` (needs boto3), or at least `node scripts/<name>` for each Node check listed in it, plus `npx tsc --noEmit`. CI no longer builds the site, so a type error otherwise first shows up as a failed Amplify build.
