# On-call release runbook

Scope: AWS account in `ONCALL-RUNBOOK.md`, us-east-1 only. Branch `wecare.digital`. Read `ONCALL-RUNBOOK.md` for alarm details, retired routes and catalogue artwork; this file is the release flow end to end.

## 1. Release path

1. Open a PR against `wecare.digital`. Workflow `CI` (`.github/workflows/ci.yml`) must pass. CODEOWNERS (`@wecare-digital`) covers `.github/`, `amplify/infra/`, `scripts/` and `.kiro/steering/`.
2. `Auto-merge` (`.github/workflows/auto-merge.yml`) merges when `CI` succeeds. QA-only branches and PRs never auto-merge.
3. The merge triggers a deployment of Amplify Gen 3 app `wecare-digital`, environment `production` (deploy on push, trigger `PUSH` on branch `wecare.digital`, auto-promote on, `ALL_AT_ONCE`). `wecare.digital` has been served by Gen 3 since 07:56 UTC 22 Dec 2026 through the front door CloudFront `E3S985W8REDBY8`. The classic Amplify app was deleted on 23 Dec 2026; nothing in the release path reads or depends on it.
4. The release automation reads Gen 3 (#3981, #3988). Lambda `wecare-release-automation-trigger` starts CodeBuild `wecare-release-automation` with `RELEASE_SHA` set to the commit of the newest SUCCEEDED Gen 3 production deployment, accepted only while the `production` alias routes 100% to a SUCCEEDED deployment of that exact commit from this repository. One claim per Gen 3 deployment id, so a duplicate delivery releases once and a redeploy of the same SHA releases again. A classic job SUCCEED event only starts a build for the Gen 3 deployment of the same commit. Each backend build uses that one SHA, checks Gen 3 for it, and reports drift. The reconciliation schedule picks up newer commits that arrive during a release.
5. Fast trigger and safety nets, all in the same Lambda:
   - Gen 3 promote trigger: `scripts/gen3_build.sh` prints `GEN3 GATES PASSED` as its last line, a few seconds before Gen 3 promotes the deployment. Subscription filter `wecare-release-automation-gen3-promote` on log group `/aws/amplifygen3/wecare-digital/build` (stream name = deployment id) sends that line to the trigger Lambda, which waits up to 75 s for the `production` alias to serve that deployment and then runs the reconcile logic with reason `gen3-promote deployment <id>`. Same gates as reconcile (alias 100% to a SUCCEEDED deployment of the exact commit, no running build, circuit closed, budget), and reserved concurrency 1 serializes it with reconcile, so a commit is released once. Gen 3 writes no CloudTrail event when it promotes (no `UpdateAliasRouting` from the service; only `CreateDeployment` at push time), so the build log is the earliest signal. If the line never arrives or the alias does not switch in time, the 15-minute reconcile releases it. Measured 23 Dec 2026 (deployment `w41wojn3sr`, commit `da51e7be`): the trigger ran 4 s before the alias switched at 05:32:55 UTC, the release build started 5 s after the switch and SUCCEEDED (`Frontend verified: Gen 3 w41wojn3sr for da51e7be...`); the next reconcile logged `already released` and started nothing.
   - Reconcile every 15 minutes: starts a release if the newest SUCCEEDED Gen 3 production deployment commit has no SUCCEEDED build with the same `RELEASE_SHA`, nothing is running and the circuit is closed.
   - Daily run at 03:30 UTC.
   - A failed release build sends one SNS email. The same reconcile run emails once per FAILED Gen 3 production deployment (claim `gen3/production/failed/<id>`). CodeBuild release failures are covered by rule `BuildFailedRule`.
6. Circuit breaker: if the three newest release builds did not succeed, all automatic starts stop and one alert is sent. A release build that SUCCEEDS closes it. Start that build manually after fixing the cause.
7. Failed builds: at most one automatic retry per commit, only for explicit transient service errors. Each failure fingerprint has a permanent budget of 3 automatic attempts. Clearing an exhausted budget is a reviewed manual delete of its RetryLedger item.

For a manual release, `aws amplifygen3 deploy` cannot target a remote commit (it uploads the working tree), so the commit must already be a Gen 3 production deployment: merge it (deploy on push builds it), or, when it is built but not live, promote it with `aws amplifygen3 deployment promote --app wecare-digital --env production --id <deployment-id>` (ids from `deployment list`; expired deployments cannot be promoted). Then `python3 scripts/release_exact_commit.py --commit "$commit" --start --wait` waits for a running deployment of that SHA, starts `wecare-release-automation` with `RELEASE_SHA` and verifies it exactly as the automation does: the `production` alias routes 100% to a SUCCEEDED deployment of that commit, and a build for that SHA that started after the deployment ended finished with the log line `RELEASED_SHA=<sha>`. Omit `--start` for read-only verification. `commit` is the full protected-branch SHA.
Emergency stop: disable EventBridge rules `-daily` and `-reconcile`, and delete the subscription filter (`aws logs delete-subscription-filter --log-group-name /aws/amplifygen3/wecare-digital/build --filter-name wecare-release-automation-gen3-promote`). Re-enable after the fix (reconcile with a change set on the stack restores the filter).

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
- Lambda: repoint alias `live` to the previous published version (`aws lambda update-alias --function-name <fn> --name live --function-version <prev>`).
- Release stack: re-apply the previous `amplify/infra/release-automation.json` through a change set, review it, then execute.
- After any rollback, the reconcile job releases only while the alias routes 100% to a SUCCEEDED deployment of the newest SUCCEEDED deployment commit; with an older deployment promoted it logs `no successful Gen 3 deployment to reconcile` and starts nothing (check the Lambda log of `wecare-release-automation-trigger`). Promote the newest deployment back (or merge the revert) and the next reconcile releases it.

## 4. Alarms and DLQ triage

1. Open the alarm email link, note the build or alarm name and the failed phase.
2. `wecare-inbound-dlq-depth`: messages are parked on purpose. Inspect one message, review the contact mapping, replay once or discard. Never purge or bulk redrive. Retention is 14 days.
3. Release build failure: read the CodeBuild log for the failed phase. Contract or source errors are deterministic, so fix them with a PR. Infrastructure errors (throttling, service unavailable) can wait for the next reconcile.
4. Circuit open: find the cause of the last three builds, fix it, start `wecare-release-automation` manually with `RELEASE_SHA` set to the full SHA of the commit the Gen 3 `production` alias serves.
5. `Release blocked: Required check 'Public release regression checks' is not green for pull request #N head` (payment release and docs-scraper image build both fail): PR #N was merged while its CI was red. Branch protection no longer requires the check, so GitHub allows it, but `require_release_ci.py` still refuses to publish the backend for that merge commit. Gen 3 may still deploy it. Do not bypass the gate: merge the next PR with green CI (or a fix PR), and its merge commit releases every earlier change. Example: #3793 (20 Dec 2026) was merged red because the base then carried #3792's raw control. Build 665 refused `e1010ef`, and the next green merge released it.

## 5. Cloud QA daily

CodeBuild `wecare-cloud-qa` runs at 09:00 IST. It pins the commit of the Gen 3 production deployment (waits while one is QUEUED or IN_PROGRESS) and checks the apex serves that build id. The build id is read from the deployment's own URL (`QA_EVIDENCE ... source=gen3-deployment-url`); no private build evidence or classic app is read. Check the latest build each morning. A failure means a live check regressed: open the log, reproduce, and fix through a PR. CloudFormation shows the schedule as DELETED; this is a known false positive. Confirm with `aws scheduler get-schedule`.

## 6. Who approves what

| Change | Approval |
| --- | --- |
| Normal code or content PR | CI pass, then auto-merge |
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
