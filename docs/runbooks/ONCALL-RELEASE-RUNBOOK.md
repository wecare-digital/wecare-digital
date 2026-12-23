# On-call release runbook

Scope: AWS account in `ONCALL-RUNBOOK.md`, us-east-1 only. Branch `wecare.digital`. Read `ONCALL-RUNBOOK.md` for alarm details, retired routes and catalogue artwork; this file is the release flow end to end.

## 1. Release path
1. Open a PR against `wecare.digital`. Workflow `CI` runs "Public release regression checks" and "Checkout browsers". Ruleset "Required PR regression checks" makes both required; GitHub refuses a merge until both pass. CODEOWNERS (`@wecare-digital`) covers `.github/`, `amplify/infra/`, `scripts/` and `.kiro/steering/`.
2. `Auto-merge` (`.github/workflows/auto-merge.yml`) runs when CI completes and every 15 minutes. It merges a PR only when both checks succeeded on the PR's exact head commit (`--match-head-commit`), the PR is not a draft (drafts are never marked ready), and the release switch reads `on`. PRs that change workflows, release scripts, infrastructure, payments or sign-in are skipped; the owner merges them.
3. Merging does not deploy. The Gen 3 production environment has no PUSH trigger. Lambda `wecare-release-automation-trigger` runs the release train on its 15-minute tick: when the branch tip is ahead of production, every first-parent commit since production is a merged same-repo PR whose head passed both checks, no deployment or release build is running, and 60 minutes have passed since the last deployment, it creates ONE Gen 3 deployment of the tip (`CreateDeployment`, GitRef = tip SHA). Docs-only batches are not deployed. A refused batch emails once per tip.
4. Urgent fix: add label `urgent-release` to the PR, or run `aws lambda invoke --function-name wecare-release-automation-trigger --cli-binary-format raw-in-base64-out --payload '{"source":"train","urgent":true}' /dev/stdout`. Urgent skips only the 60-minute wait; the checks, the switch and the smoke are the same.
5. Gen 3 builds (`scripts/gen3_build.sh`, release gates) and auto-promotes (`ALL_AT_ONCE`) through the front door CloudFront `E3S985W8REDBY8`. The subscription filter `wecare-release-automation-gen3-promote` sends `GEN3 GATES PASSED` to the trigger Lambda, which waits for the `production` alias to serve that deployment.
6. Smoke (read-only, no form submission, OTP or payment): `/` serves the deployment's own `buildId`, `/auth/` renders Sign in, `/auth/state` answers, `/checkout/?test=WCTEST1R26` renders, `/api/ecommerce/service-prices` returns prices. Three attempts 15 s apart. Pass: recorded once per deployment, then the backend release starts (CodeBuild `wecare-release-automation`, `RELEASE_SHA` = deployment commit). Fail: the switch is set `off`, auto-promote is set MANUAL, production is routed back to the previous SUCCEEDED deployment, one email is sent, and no backend release starts.
7. After a release build SUCCEEDS the same smoke runs again. Failure sets the switch `off` and emails; Lambda aliases are not changed automatically (payment Lambdas keep their own payment release watch). Roll back the function by hand (section 3).
8. Safety nets in the same Lambda: reconcile every 15 minutes (releases the newest deployment if it has no successful build, after its smoke passed), daily run at 03:30 UTC, one email per failed Gen 3 deployment and per failed release build, circuit breaker after three failed release builds, at most one automatic retry per commit for transient errors and 3 attempts per failure fingerprint (clearing one is a reviewed delete of its RetryLedger item).
For a manual release of a commit that is already a Gen 3 production deployment, promote it with `aws amplifygen3 deployment promote --app wecare-digital --env production --id <deployment-id>`. Start the backend with `aws codebuild start-build --project-name wecare-release-automation --environment-variables-override name=RELEASE_SHA,value=<full sha>,type=PLAINTEXT name=RELEASE_REASON,value=manual,type=PLAINTEXT`.
### Stop switch (one command)
- Stop every automatic merge, deployment and backend release: `aws ssm put-parameter --region us-east-1 --name /wecare/release/automatic --value off --overwrite`
- Resume: `aws ssm put-parameter --region us-east-1 --name /wecare/release/automatic --value on --overwrite`. After an automatic rollback also run `aws amplifygen3 env edit --app wecare-digital --env production --auto-promote enable` once the cause is fixed (the train waits while auto-promote is MANUAL).
- A missing or unreadable parameter counts as `off` (both auto-merge and the Lambda fail closed). Monitoring and failure emails keep running while paused.
## 2. Verify a release

- Gen 3: `aws amplifygen3 env get --app wecare-digital --env production --output json` shows `ActiveDeployment` SUCCEEDED, and `deployment get --app wecare-digital --env production --id <id>` shows the merged commit (`SourceConfig.GitSource.CommitId`).
- CodeBuild `wecare-release-automation`: a production build SUCCEEDED with `RELEASE_SHA` equal to the Gen 3 commit and the log line `RELEASED_SHA=<sha>`. Dry runs and builds that started before the current Gen 3 deployment ended do not count.
- Live site: `curl -sI https://wecare.digital/` returns 200, and the changed pages render. The `buildId` in the page's `__NEXT_DATA__` equals the one at the active deployment's own URL (`https://<id>--wecare-digital.amplify.app/`).
- Local contracts: `python scripts/check_release_contracts.py` (the release build also runs it). Browser check: `node scripts/verify_public_browser.mjs`.
- No new alarm email and `wecare-inbound-dlq-depth` is 0 (section 4).

## 3. Rollback
The classic Amplify app `d22dm4b0jn71jw` was deleted on 23 Dec 2026, so it is no longer a rollback target. Frontend rollback is a Gen 3 `deployment promote` (below) or a revert PR.

- Frontend (Gen 3 promote, rebuilds nothing, measured below): pick the target with `aws amplifygen3 deployment list --app wecare-digital --env production --output json` (newest SUCCEEDED before the active one, not `EXPIRED`), then
  ```bash
  export CI=true
  aws amplifygen3 env edit --app wecare-digital --env production --auto-promote disable   # otherwise the next push goes live over the rollback
  aws amplifygen3 deployment promote --app wecare-digital --env production --id <target>   # or: aws amplifygen3 rollback --env production
  curl -s https://wecare.digital/ | grep -o '"buildId":"[^"]*"'                            # must equal the buildId at https://<target>--wecare-digital.amplify.app/
  ```
  Rehearsed 22 Dec 2026 (17:14 UTC, owner approved): target `oj4ib9o8y5`, a deployment whose frontend files (`src public packages next.config.js package.json package-lock.json amplify.jsonc customHttp.yml`) are identical to the active `39sndl5ywm`, so only the build id differed. `promote` returned in 4 s and the apex served the target build id 8 s after the command started; promoting the original back took 5 s and the apex served the original build id again 8 s later. `auto-promote` was disabled for 22 s in total (the env showed `RoutingMode: MANUAL`, then `AUTO_ROUTE_TO_LATEST` again, original deployment active). The next 15-minute reconcile after the window logged normally and started the release build for the active deployment; no release build failed.
  Record the original active deployment id first (`env get` -> `ActiveDeployment`) so you can promote it back. Keep auto-promote disabled only while the rollback is the intended state; then revert the bad commit through a normal PR and run `aws amplifygen3 env edit ... --auto-promote enable`. A disabled auto-promote means every merged deployment is built but not live, and the release automation then refuses to release (the alias gate fails) until someone promotes. Do not leave it disabled overnight. CloudFront may serve cached pages for a short time; the `/_next/static` assets are content hashed.
- Automatic frontend rollback (smoke failure) leaves auto-promote MANUAL and the switch `off`. Rehearse without changing what customers see: `aws lambda invoke --function-name wecare-release-automation-trigger --cli-binary-format raw-in-base64-out --payload '{"source":"drill","action":"rollback","target":"<deployment id whose frontend files equal the active one>"}' /dev/stdout` routes to the target, checks the apex serves it, routes back and restores the mode.
- Backend no longer matches the frontend (after a frontend rollback, or a failed or partial release): `python3 scripts/release_exact_commit.py --commit <sha the production alias serves>` exits 1 or 2, and `python3 scripts/check_deployed_source.py` lists DIFFERS for the affected functions. Fix forward: merge the revert or fix (the next train releases frontend and backend together), or promote the newest deployment back and let reconcile release it. Fix back: repoint the affected `live` aliases (next item).
- Lambda: repoint alias `live` to the previous published version (`aws lambda update-alias --function-name <fn> --name live --function-version <prev>`).
- Release stack: re-apply the previous `amplify/infra/release-automation.json` through a change set, review it, then execute.
- After any rollback, the reconcile job releases only while the alias routes 100% to a SUCCEEDED deployment of the newest SUCCEEDED deployment commit; with an older deployment promoted it logs `no successful Gen 3 deployment to reconcile` and starts nothing (check the Lambda log of `wecare-release-automation-trigger`). Promote the newest deployment back (or merge the revert) and the next reconcile releases it.

## 4. Alarms and DLQ triage

1. Open the alarm email link, note the build or alarm name and the failed phase.
2. `wecare-inbound-dlq-depth`: messages are parked on purpose. Inspect one message, review the contact mapping, replay once or discard. Never purge or bulk redrive. Retention is 14 days.
3. Release build failure: read the CodeBuild log for the failed phase. Contract or source errors are deterministic, so fix them with a PR. Infrastructure errors (throttling, service unavailable) can wait for the next reconcile.
4. Circuit open: find the cause of the last three builds, fix it, start `wecare-release-automation` manually with `RELEASE_SHA` set to the full SHA of the commit the Gen 3 `production` alias serves.
5. `Release blocked: Required check 'Public release regression checks' is not green for pull request #N head` (payment release and docs-scraper image build both fail): PR #N was merged while its CI was red. Branch protection no longer requires the check, so GitHub allows it, but `require_release_ci.py` still refuses to publish the backend for that merge commit. Gen 3 may still deploy it. Do not bypass the gate: merge the next PR with green CI (or a fix PR), and its merge commit releases every earlier change. Example: #3793 (20 Dec 2026) was merged red because the base then carried #3792's raw control. Build 665 refused `e1010ef`, and the next green merge released it.

## 5. Cloud QA weekly

CodeBuild `wecare-cloud-qa` runs weekly, Monday 09:00 IST (EventBridge Scheduler `wecare-cloud-qa/wecare-cloud-qa-weekly`). It pins the commit of the Gen 3 production deployment (waits while one is QUEUED or IN_PROGRESS) and checks the apex serves that build id. The build id is read from the deployment's own URL (`QA_EVIDENCE ... source=gen3-deployment-url`); no private build evidence or classic app is read. Check the latest build each Monday. A failure means a live check regressed: open the log, reproduce, and fix through a PR. CloudFormation shows the schedule as DELETED; this is a known false positive. Confirm with `aws scheduler get-schedule`.

## 6. Who approves what

| Change | Approval |
| --- | --- |
| Normal code or content PR | Both checks pass on the exact head, then auto-merge; released by the next train |
| Payments or sign-in PR | Owner merge |
| `.github/`, `amplify/infra/`, `scripts/`, steering | Owner review (CODEOWNERS) |
| Release stack deploy, change-set execution | Owner |
| Clearing a RetryLedger item, disabling release rules | Owner |
| DLQ replay or discard | On-call, after contact-mapping review |
| Rollback of frontend or Lambda alias | On-call, tell the owner |
| Anything outside us-east-1 or any credential work | Owner, explicit request only |

## 7. Merge conflict repair

`auto-merge.yml` job `repair` handles one open same-repo PR in `DIRTY` state per run. It skips PRs labelled `do-not-merge` and `qa` branches.

- Decision logic is `scripts/auto_merge_repair.py`, always taken from the base branch, never from the PR. Tests are `scripts/test_auto_merge_repair.py`.
- An approved coding agent (Kiro CLI, headless, file read/write tools only, no shell) resolves conflict markers in job `repair-agent`, on its own runner with only the `KIRO_API_KEY` secret. `AUTOMERGE_TOKEN` is never on that runner. Only the resolved files cross to job `repair-push`, as an artifact; `auto_merge_repair.py stage` refuses symlinks, extra files and paths outside the planned conflict set, and the push job re-checks the PR head and the planned base SHA.
- A conflict fingerprint is the PR number plus the conflicted file list. Each attempt posts a PR comment with an `auto-repair` marker. Max 3 attempts per fingerprint, then the PR gets one escalation comment for a person. Attempt and escalation markers count only when an owner, member or collaborator wrote them (the automation token is the owner account), so public commenters cannot exhaust or suppress repair.
- Conflicts in protected paths (`.github/`, steering, `amplify/`, `infra/`, payment, checkout, auth, secrets, dependency files, release scripts) go straight to a person.
- The result is a normal merge commit pushed without force. Required CI runs on it, then the merge job merges it. `verify` rejects edits outside the conflicted files and leftover markers.
- To retry after exhaustion: resolve by hand by merging the base into the branch.

CI carries no test steps by owner decision. Do not add test steps or opt-out features to pass a release.

## 8. GitHub token for the release gate (owner only)

The release build checks the GitHub Actions Verify result. Without a token it calls the API unauthenticated and can hit the shared rate limit. With the secret below, the build sends a read-only token. If the secret is absent or unreadable, the build continues unauthenticated and logs `GitHub gate token: unauthenticated`.

1. As the repo owner, create a fine-grained personal access token (or a GitHub App installation token). Resource owner `wecare-digital`, repository access only `wecare-digital/wecare-digital`, permissions Actions: read, Checks: read, Contents: read, Metadata: read, and nothing else. Set the shortest expiry you can tolerate (GitHub allows at most one year).
2. Store it without the value touching shell history or the repo. Paste the token into a file created with `umask 077`, or read it from a hidden prompt, then delete the file:
   ```
   read -rs -p "token: " T; echo
   umask 077; printf '%s' "$T" > /tmp/gh-token; unset T
   aws secretsmanager create-secret --region us-east-1 --name wecare/github/actions-read --secret-string file:///tmp/gh-token
   shred -u /tmp/gh-token
   ```
   The secret may be the plain token or JSON `{"token": "..."}`.
3. The read permission is in `amplify/infra/release-automation.json` (statement `GithubGateTokenRead`, that one secret only). Merge the template PR, then apply it with a change set as in `ONCALL-RUNBOOK.md`.
4. Start `wecare-release-automation` with the full production `RELEASE_SHA` and confirm the log shows `GitHub gate token: configured`.
5. Rotate before expiry: create a new token, run `aws secretsmanager put-secret-value --secret-id wecare/github/actions-read --secret-string file://...` the same way, then revoke the old token in GitHub.
