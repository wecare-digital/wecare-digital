# Security, FinOps and repair audit, 19 Dec 2026

Read-only. Account 775261844268 as `KiroAgentSandboxRole`, base `origin/wecare.digital` (54bbe16d2). No AWS write, no credential change, no secret value read. Raw metadata is in `.agents/tasks/task-wecare-final-hardening/evidence/`.

| Sub-priority | Status |
| --- | --- |
| P1 root access key | VERIFIED (dependency proven); retirement NEEDS-OWNER-ACTION. See `docs/runbooks/ROOT-ACCESS-KEY-RETIREMENT.md` |
| P1 IAM users and MFA | VERIFIED; four items NEEDS-OWNER-ACTION (section 1) |
| P1 secrets | VERIFIED inventory (20 active); rotation NEEDS-OWNER-ACTION (section 2) |
| P4 FinOps | Budgets and build/retention VERIFIED; Cost Explorer BLOCKED (retryable, rate limited) (section 3) |
| P5 repair and protected paths | VERIFIED; one gap FIXED (section 4) |
| P5 hygiene | VERIFIED listing; nothing deleted, NEEDS-OWNER-ACTION (section 5) |

## 1. IAM users and MFA

Credential report, metadata only.

| User | Console password | MFA | Access key | Last key use | Policies | Finding |
| --- | --- | --- | --- | --- | --- | --- |
| root | yes | yes | 1 active | 2026-12-19, `aws-mcp` | n/a | In use for deploys; retire per runbook |
| `asterisk-ivr-service` | no | no (not needed, no console) | 1 active, created 2026-10-15 | 2026-12-18, lambda | `AllowLambdaInvoke`, `IVRAccess` | Service key at 65 days. Owner: rotate on a 90 day schedule or move to a role |
| `wecare-admin` | yes | yes | 1 active, created 2026-09-18 | 2026-10-08, sts | AdministratorAccess | Key unused 72 days with admin rights. Deactivate or delete on owner approval |
| `wecare-user` | no login profile | no | none | password last used 2026-09-25 | AdministratorAccess | Dormant admin identity with no way to sign in. Detach admin or delete on owner approval |
| `wecare-xacct-reader` | no | no | none | never | none attached | Empty identity. Delete on owner approval |

No account password policy was returned by the API in this session. Owner to confirm one exists.

## 2. Secrets Manager

Reconciliation of 10 vs 20: `aws secretsmanager list-secrets --query 'length(SecretList)'` applies the query per CLI page, so a multi-page listing can print a per-page count such as 10 (one `--output text` run here printed 10 for the last page). A boto3 paginator in `us-east-1` returns 20 active secrets plus 1 scheduled for deletion (`wecare/arogya/apollo`). All other regions return 0. Rotation enabled: 0 of 20.

All 20 carry `owner=wecare` (a team label, not a named person), `rotation-policy=manual-provider-issued` and `rotation-review-days=90`. `scripts/secrets_rotation_report.py` (new, metadata only, tests in `scripts/test_secrets_rotation_report.py`) classifies them:

- PROVIDER_MANUAL (16): Razorpay, Meta, Plivo, Sinch, Google, Bing, Amadeus. The provider issues the value, so Secrets Manager automatic rotation cannot be used. Approved exception: manual rotation at each 90 day review. The owner must record an exception tag `rotation-exception` when a review is missed.
- SELF_GENERATED (4): `wecare/otp/pepper`, `wecare/flow-private-key`, `wecare/backup/recovery-passphrase`, `wecare/agent-connector-token`. A custom rotation Lambda is possible but each consumer must first accept two valid versions. Planned exception until then. Do not rotate the OTP pepper without a dual-pepper window, since it invalidates in-flight OTPs.
- AWS_NATIVE: none.

Known exposure tags (git history, detected 2026-10-01, `RotationDue=project-close.owner-action`): `wecare/meta-system-user-token`, `wecare/razorpay-webhook`, `wecare/plivo/api`. These need provider-side rotation by the owner. This is the highest priority secret action.

Caveat: `LastChangedDate` is 2026-12-19 for 19 of 20 secrets (bulk tagging), so computed due dates (2027-03-19) are not evidence of a real rotation. The first genuine rotation date is unknown for these.

Expiry monitoring: run `scripts/secrets_rotation_report.py --strict` on a schedule. It fails on a missing owner, interval or strategy, or a missed review without an exception tag. Wiring it into a workflow is a CI policy change and needs a manual merge.

## 3. FinOps

Budgets (this month, 19 Dec): `wecare-all-services-before-credits` $243.07 actual, $310.70 forecast, limit $200. `wecare-monthly-gross` $120.49 actual, $194.57 forecast, limit $200.

Cost Explorer `GetCostAndUsage` returned `LimitExceededException` after 4 rounds of backoff (20 to 80 seconds). Per-service drivers are not recorded here. Rerun: `aws ce get-cost-and-usage --time-period Start=2026-12-01,End=2026-12-19 --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE`. The figures in the request (gross $236.62, subscriptions $116.13, usage $94.39, support $26.10) are not independently confirmed by this audit.

Measured:

- CodeBuild `wecare-release-automation`: 100 most recent builds, 14 on 16 Dec, 10 on 17 Dec, 51 on 18 Dec, 25 on 19 Dec (to 05:03 UTC). 94 succeeded, 6 failed. Compute BUILD_GENERAL1_SMALL, 90 minute timeout. 51 builds in one day is the main controllable usage driver. See FEAT-002 (package scope) for the fan-out fix, which reduces rebuild work but not build count.
- CodeBuild projects: 5 (`wecare-cloud-qa`, `wecare-cloud-qa-validation`, `wecare-release-automation`, `wecare-mattercount-release-20261211`, `wecare-docs-scraper-image-build`). The mattercount project is dated 2026-12-11. Candidate for owner review if idle.
- CloudWatch Logs: 93 groups, all with a retention policy (0 without). No change needed.
- ECR: `wecare-docs-scraper` keeps 15 images (6.4 GB stored, lifecycle policy present, raised from 5 on 15 Dec for restorability). Candidate: return to 5 to save about $0.43 per month. Negligible; not recommended. `cdk-hnb659fds-container-assets` is empty with an expiry rule.

Candidate savings (no action taken): reduce redundant releases (batch merges, skip no-op rounds), cut paid usage not flat-rate, owner review of the flat-rate subscriptions, owner review of the idle mattercount CodeBuild project. Do not recreate retired infrastructure or previously removed alarms.

## 4. Conflict repair and protected paths

PR #3615 (`test/conflict-repair-e2e-202612190417`) fetched through `gh api`: closed, not merged, one changed file (`docs/continuity/CLEANUP-STATUS.md`), head branch deleted. Comments show the plan, attempt marker "attempt 1 of 3", agent resolution commit b565b362b and required CI success, then closed as planned. This matches the guard design (attempt marker written before the agent runs, push job verifies head, base and file set). PR #3597 (repair hardening) merged 19 Dec 03:36 UTC.

Review of `.github/workflows/auto-merge.yml` and `scripts/auto_merge_repair.py`:

- Agent job has no `AUTOMERGE_TOKEN`; only resolved files cross as an artifact; `stage` refuses symlinks, extra files and unsafe paths; `verify` rejects conflict markers and edits outside the set. Verified by existing tests.
- Retry budget is 3 per fingerprint; only OWNER, MEMBER or COLLABORATOR comments count; reset needs a trusted `/auto-repair-reset`. Verified.
- Exact checks: the push job tests `HEAD^1 == planned head`, `HEAD^2 == planned base` and the live PR head before a non-force push. The merge job uses `--match-head-commit` and requires the required check on the exact head. Verified.
- PRs touching workflows or CI contract scripts are never auto-merged. Verified.
- Gap found and fixed: `ESCALATE` did not cover `CODEOWNERS`, `Dockerfile*`, `buildspec*`, `.npmrc`, `.husky/`, `.kiro/hooks` and `.kiro/settings`, `pnpm-lock.yaml`, `yarn.lock`, `poetry.lock`, `pyproject.toml`, `next.config.*`, `public/_headers`, or Athena and workgroup configuration. They would have been agent-repaired. The pattern now escalates them; tests added to `scripts/test_auto_merge_repair.py`. The change only widens escalation.
- Remaining owner item: the workflow's "queue starvation" bound is 20 PRs per run, oldest first, and every candidate is planned, so one exhausted PR does not block others. No change needed. Reset authorization depends on `authorAssociation`, which is correct for a private team repository. `scripts/auto_merge_repair.py` is not on the manual-merge list in `auto-merge.yml`, so a PR editing it can auto-merge. Recommend adding it (owner decision, CI policy change).

## 5. Hygiene candidates (nothing deleted)

- Remote branches: `autopilot/integrated` (PR #3594 merged), `autopilot/repair-hardening` (PR #3597 merged), `fix/checkout-automatic-payment-recovery` (27 commits not in base; merge status not confirmed here). The first two are safe to delete after owner approval; keep the third until its owner decides.
- Workflows: only `ci.yml` and `auto-merge.yml`. No obsolete workflow.
- Scripts: 102 of 439 non-test scripts under `scripts/` have no reference from outside `docs/continuity` (list: `.agents/tasks/task-wecare-final-hardening/evidence/script-zero-consumer-candidates.txt`). Most are manual operator tools run by hand, so zero references does not prove they are unused. Nothing removed.
- Markdown: 92 files under `docs/`; historical evidence in `docs/continuity` and `docs/audit` is preserved.
