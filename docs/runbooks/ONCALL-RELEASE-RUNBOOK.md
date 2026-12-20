# On-call release runbook

Scope: AWS account in `ONCALL-RUNBOOK.md`, us-east-1 only. Branch `wecare.digital`. Read `ONCALL-RUNBOOK.md` for alarm details, retired routes and catalogue artwork; this file is the release flow end to end.

## 1. Release path

1. Open a PR against `wecare.digital`. Workflow `CI` (`.github/workflows/ci.yml`) must pass. CODEOWNERS (`@wecare-digital`) covers `.github/`, `amplify/infra/`, `scripts/` and `.kiro/steering/`.
2. `Auto-merge` (`.github/workflows/auto-merge.yml`) merges when `CI` succeeds. QA-only branches and PRs never auto-merge.
3. The merge triggers an Amplify build of app `d22dm4b0jn71jw`, branch `wecare.digital`.
4. On Amplify job SUCCEED, EventBridge calls Lambda `wecare-release-automation-trigger`, which starts CodeBuild `wecare-release-automation` with `RELEASE_SHA` set to the job commit. That build deploys backend changes for exactly that commit and reports drift.
   - Every build carries an exact 40-character `RELEASE_SHA`; the build fails with `RELEASE_SHA_REQUIRED` without one and never picks "the newest job" itself.
   - Before deploying, the build checks that the newest SUCCEED Amplify job (what production serves) is the same commit. If a newer commit is live it logs `RELEASE_SUPERSEDED`, deploys nothing and exits 0; the newer commit gets its own build. A real release logs `RELEASED_SHA=<commit>`.
   - `auto_release.py` checks the live Amplify commit again before publishing any backend.
5. Safety nets, all in the same Lambda:
   - Reconcile every 15 minutes: starts a release if the newest SUCCEED Amplify job commit has no SUCCEEDED build with the same `RELEASE_SHA`, nothing is running and the circuit is closed.
   - Daily run at 03:30 UTC.
   - A failed release build sends one SNS email.
6. Circuit breaker: if the three newest release builds did not succeed, all automatic starts stop and one alert is sent. A release build that SUCCEEDS closes it. Start that build manually after fixing the cause.
7. Amplify FAILED jobs: at most one automatic retry per commit, only for explicit transient service errors. Each failure fingerprint has a permanent budget of 3 automatic attempts. Clearing an exhausted budget is a reviewed manual delete of its RetryLedger item.

Emergency stop: disable EventBridge rules `wecare-release-automation-amplify`, `-daily` and `-reconcile`. Re-enable after the fix.

Manual releases: never run `aws amplify start-job --job-type RELEASE` without `--commit-id`, and never RETRY a job whose commit is `HEAD`. Amplify then builds a symbolic `HEAD`, and `scripts/check_amplify_revision.py` refuses it before deployment (job 1755, 20 Dec 2026). The trigger never retries such a job and sends one alert. Use:

```
python3 scripts/release_exact_commit.py --commit <40-char sha> --start --wait
```

It refuses anything other than a full SHA on `wecare.digital`, starts the Amplify RELEASE job with `commitId=<sha>` only when that commit has no running or successful job, and starts CodeBuild with `RELEASE_SHA=<sha>` only if the trigger event was lost.

## 2. Verify a release

- One command, read-only: `python3 scripts/release_exact_commit.py --commit <sha>` exits 0 only when, for that same commit, the newest Amplify job is SUCCEED and is the live (newest SUCCEED) job, and a CodeBuild build with `RELEASE_SHA=<sha>` started after it SUCCEEDED and logged `RELEASED_SHA=<sha>`. Exit 2 means still running; 1 means failed or superseded.
- Amplify: the job for the merged commit is SUCCEED.
- CodeBuild `wecare-release-automation`: latest build SUCCEEDED and its `RELEASE_SHA` equals the commit.
- Live site: `curl -sI https://wecare.digital/` returns 200, and the changed pages render.
- Local contracts: `python scripts/check_release_contracts.py` (the release build also runs it). Browser check: `node scripts/verify_public_browser.mjs`.
- No new alarm email and `wecare-inbound-dlq-depth` is 0 (section 4).

## 3. Rollback

- Frontend: in Amplify, redeploy the last good job. Then revert the bad commit through a normal PR, otherwise the next merge re-ships it.
- Lambda: repoint alias `live` to the previous published version (`aws lambda update-alias --function-name <fn> --name live --function-version <prev>`).
- Release stack: re-apply the previous `amplify/infra/release-automation.json` through a change set, review it, then execute.
- After any rollback, expect the reconcile job to try to release the newest Amplify SUCCEED commit. If you redeployed an older commit through Amplify, check that the release build matches the live commit.

## 4. Alarms and DLQ triage

1. Open the alarm email link, note the build or alarm name and the failed phase.
2. `wecare-inbound-dlq-depth`: messages are parked on purpose. Inspect one message, review the contact mapping, replay once or discard. Never purge or bulk redrive. Retention is 14 days.
3. Release build failure: read the CodeBuild log for the failed phase. Contract or source errors are deterministic, so fix them with a PR. Infrastructure errors (throttling, service unavailable) can wait for the next reconcile.
4. Circuit open: find the cause of the last three builds, fix it, then start `wecare-release-automation` with `RELEASE_SHA=<live commit>` (`aws codebuild start-build --project-name wecare-release-automation --environment-variables-override name=RELEASE_SHA,value=<sha>,type=PLAINTEXT`).

## 5. Cloud QA daily

CodeBuild `wecare-cloud-qa` runs at 09:00 IST. Check the latest build each morning. A failure means a live check regressed: open the log, reproduce, and fix through a PR. CloudFormation shows the schedule as DELETED; this is a known false positive. Confirm with `aws scheduler get-schedule`.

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
4. Start `wecare-release-automation` with `RELEASE_SHA=<live commit>` and confirm the log shows `GitHub gate token: configured`.
5. Rotate before expiry: create a new token, run `aws secretsmanager put-secret-value --secret-id wecare/github/actions-read --secret-string file://...` the same way, then revoke the old token in GitHub.
