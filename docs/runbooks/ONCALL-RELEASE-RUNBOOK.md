# On-call release runbook

Scope: AWS account in `ONCALL-RUNBOOK.md`, us-east-1 only. Branch `wecare.digital`. Read `ONCALL-RUNBOOK.md` for alarm details, retired routes and catalogue artwork; this file is the release flow end to end.

## 1. Release path

1. Open a PR against `wecare.digital`. Workflow `CI` (`.github/workflows/ci.yml`) must pass. CODEOWNERS (`@wecare-digital`) covers `.github/`, `amplify/infra/`, `scripts/` and `.kiro/steering/`.
2. `Auto-merge` (`.github/workflows/auto-merge.yml`) merges when `CI` succeeds. QA-only branches and PRs never auto-merge.
3. The merge triggers an Amplify build of app `d22dm4b0jn71jw`, branch `wecare.digital`.
4. On Amplify job SUCCEED, EventBridge calls Lambda `wecare-release-automation-trigger`, which starts CodeBuild `wecare-release-automation` with `RELEASE_SHA` set to the job commit. That build deploys backend changes and reports drift.
5. Safety nets, all in the same Lambda:
   - Reconcile every 15 minutes: starts a release if the newest SUCCEED Amplify job commit has no SUCCEEDED build with the same `RELEASE_SHA`, nothing is running and the circuit is closed.
   - Daily run at 03:30 UTC.
   - A failed release build sends one SNS email.
6. Circuit breaker: if the three newest release builds did not succeed, all automatic starts stop and one alert is sent. A release build that SUCCEEDS closes it. Start that build manually after fixing the cause.
7. Amplify FAILED jobs: at most one automatic retry per commit, only for explicit transient service errors. Each failure fingerprint has a permanent budget of 3 automatic attempts. Clearing an exhausted budget is a reviewed manual delete of its RetryLedger item.

Emergency stop: disable EventBridge rules `wecare-release-automation-amplify`, `-daily` and `-reconcile`. Re-enable after the fix.

## 2. Verify a release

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
4. Circuit open: find the cause of the last three builds, fix it, start `wecare-release-automation` manually.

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

`auto-merge.yml` job `repair` handles open same-repo PRs in `DIRTY` state. It is off unless both repository variables `CONFLICT_REPAIR_ENABLED` and `CONFLICT_REPAIR_RECEIVER_CONFIRMED` are `true`.

- **Receiver precondition.** Nothing in this repository listens for the `conflict-repair` repository_dispatch event. The receiver is an external, approved coding-agent integration. Set `CONFLICT_REPAIR_RECEIVER_CONFIRMED=true` only after it is installed and verified. Without it the job exits before posting any comment or dispatch.

- The decision logic is `scripts/pr_conflict_repair.py`. It never resolves conflicts. It dispatches the `conflict-repair` event (payload: PR, head SHA, merge base, fingerprint) to that external receiver, which must resolve in an isolated worktree and push to the PR branch.
- A defect fingerprint is the merge base, PR head SHA and conflicted file list. Each request posts a PR comment with a `conflict-repair` marker holding the fingerprint, attempt number and a 30 minute lock. Max 3 attempts per unchanged fingerprint, then the PR gets the `conflict-needs-owner` label. A per-PR cap of 6 requests across all fingerprints also escalates, so an agent that keeps pushing a still-conflicting head is bounded. If the marker comment fails after a dispatch, the PR is labelled `conflict-needs-owner` to stop re-dispatch.
- Skipped: `do-not-merge` label, forks, QA branches, PRs whose head moved since listing, PRs already labelled `conflict-needs-owner`.
- Failure handling: each PR runs in its own shell, so one failure logs a warning and the sweep continues. The dispatch is sent before the attempt comment, so a failed dispatch does not use an attempt. Only comments by the `AUTOMERGE_TOKEN` owner count as repair state, and the job fetches PR refs with that token.
- Escalated straight to the owner: conflicts in payments, ecommerce, auth, IAM, edge and shared functions, `package.json`, `customHttp.yml`, `_routes.json`, `amplify/infra`, `.github/`, CI policy scripts, steering, secrets, lock files, and legal or privacy files.
- Blanket `ours` or `theirs` resolution is refused. A repair PR that changes CI policy is still merged manually by the owner.
- To retry after exhaustion: resolve by hand, or remove the `conflict-needs-owner` label after the head SHA changes.

CI carries no test steps by owner decision. Do not add test steps or opt-out features to pass a release.
