# On-call release runbook

Scope: AWS account in `ONCALL-RUNBOOK.md`, us-east-1 only. Branch `wecare.digital`. Read `ONCALL-RUNBOOK.md` for alarm details, retired routes and catalogue artwork; this file is the release flow end to end.

## 1. Release path

1. Open a PR against `wecare.digital`. Workflow `CI` (`.github/workflows/ci.yml`) must pass. CODEOWNERS (`@wecare-digital`) covers `.github/`, `amplify/infra/`, `scripts/` and `.kiro/steering/`.
2. `Auto-merge` (`.github/workflows/auto-merge.yml`) can merge eligible PRs before CI finishes. QA-only branches and PRs never auto-merge.
3. The merge triggers an Amplify Gen 3 deployment (app `wecare-digital`, environment `production`). The classic app remains available for rollback. Check its deployed revision before use.
4. Gen 3 publishes no deployment event. During the rollback window the classic event path remains available. A classic success can trigger a release only for a matching Gen 3 commit. The existing retry budget and failure notifications remain in place. The 15-minute reconcile in Lambda `wecare-release-automation-trigger` reads the newest SUCCEEDED Gen 3 production deployment, accepts it only while the `production` alias routes 100% to it, and starts CodeBuild `wecare-release-automation` with `RELEASE_SHA` set to that deployment's commit. Each backend build uses that one SHA, checks Gen 3 succeeded for it, and reports drift. A newer commit that arrives during a release is picked up by the next reconcile.
5. Safety nets, all in the same Lambda:
   - Reconcile every 15 minutes: starts a release if the newest SUCCEEDED Gen 3 deployment commit has no SUCCEEDED build with the same `RELEASE_SHA`, nothing is running and the circuit is closed.
   - Daily run at 03:30 UTC.
   - A failed release build, or a failed Gen 3 production deployment, sends one SNS email.
6. Circuit breaker: if the three newest release builds did not succeed, all automatic starts stop and one alert is sent. A release build that SUCCEEDS closes it. Start that build manually after fixing the cause.
7. Failed Gen 3 deployments are alerted once and never retried automatically. Redeploy by hand (below). Each release failure fingerprint has a permanent budget of 3 automatic attempts. Clearing an exhausted budget is a reviewed manual delete of its RetryLedger item.

For a manual Amplify release, use `python3 scripts/release_exact_commit.py --commit "$commit" --start --wait`, where `commit` is the full protected-branch SHA. It creates a Gen 3 production deployment for that SHA (or reuses a successful one), waits for it, then starts and verifies the release build. Omit `--start` for read-only verification. To redeploy the branch tip without the release build, use `aws amplifygen3 deploy --app wecare-digital -e production --logs`.

Emergency stop: disable EventBridge rules `wecare-release-automation-daily`, `-reconcile` and `-amplify`. Record their prior states and restore only those previously enabled.

## 2. Verify a release

- Amplify Gen 3: the production deployment for the merged commit is SUCCEEDED and the `production` alias routes 100% to it.
- CodeBuild `wecare-release-automation`: a production build SUCCEEDED with `RELEASE_SHA` equal to the Gen 3 deployment commit and the log line `RELEASED_SHA=<sha>`. Dry runs and builds from before the current Gen 3 deployment do not count.
- Live site: `curl -sI https://wecare.digital/` returns 200, and the changed pages render.
- Local contracts: `python scripts/check_release_contracts.py` (the release build also runs it). Browser check: `node scripts/verify_public_browser.mjs`.
- No new alarm email and `wecare-inbound-dlq-depth` is 0 (section 4).

## 3. Rollback

- Frontend: redeploy the last good commit as a Gen 3 production deployment (`python3 scripts/release_exact_commit.py --commit <sha> --start`, or `aws amplifygen3 deploy --app wecare-digital -e production`). Then revert the bad commit through a normal PR, otherwise the next merge re-ships it.
- Lambda: repoint alias `live` to the previous published version (`aws lambda update-alias --function-name <fn> --name live --function-version <prev>`).
- Release stack: re-apply the previous `amplify/infra/release-automation.json` through a change set, review it, then execute.
- After any rollback, expect the reconcile job to try to release the newest SUCCEEDED Gen 3 deployment commit. If you redeployed an older commit, check that the release build matches the live commit.

## 4. Alarms and DLQ triage

1. Open the alarm email link, note the build or alarm name and the failed phase.
2. `wecare-inbound-dlq-depth`: messages are parked on purpose. Inspect one message, review the contact mapping, replay once or discard. Never purge or bulk redrive. Retention is 14 days.
3. Release build failure: read the CodeBuild log for the failed phase. Contract or source errors are deterministic, so fix them with a PR. Infrastructure errors (throttling, service unavailable) can wait for the next reconcile.
4. Circuit open: find the cause of the last three builds, fix it, start `wecare-release-automation` manually with `RELEASE_SHA` set to the full SHA of the latest successful Gen 3 production deployment.
5. `Release blocked: Required check 'Public release regression checks' is not green for pull request #N head` (payment release and docs-scraper image build both fail): PR #N was merged while its CI was red. Branch protection no longer requires the check, so GitHub allows it, but `require_release_ci.py` still refuses to publish the backend for that merge commit. Gen 3 may still SUCCEED for it. Do not bypass the gate: merge the next PR with green CI (or a fix PR), and its merge commit releases every earlier change. Example: #3793 (20 Dec 2026) was merged red because the base then carried #3792's raw control. Build 665 refused `e1010ef`, and the next green merge released it.

## 5. Cloud QA daily

CodeBuild `wecare-cloud-qa` runs at 09:00 IST. It pins the newest SUCCEEDED Gen 3 production deployment and reads that deployment's private build evidence (see `tools/cloud-qa/README.md`). Check the latest build each morning. A failure means a live check regressed: open the log, reproduce, and fix through a PR. CloudFormation shows the schedule as DELETED; this is a known false positive. Confirm with `aws scheduler get-schedule`.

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
