# Next-session prompt — WECARE.DIGITAL pending shared-platform items

Copy the block below into a new session. Current state: `docs/continuity/PENDING-AUDIT-20261215.md` and `docs/continuity/FINOPS-20261215.md`.

---

Continue WECARE.DIGITAL shared-platform closure. Repository: `~/wecare-aws/repo`, production branch `wecare.digital`. AWS account 775261844268, us-east-1, via the AWS MCP tools; do not use local AWS credentials. Another agent may be working in the same checkout and account. Before changing anything, check `git status`, open PRs and the last 3 hours of CloudTrail write events (CreateRole, PutRolePolicy, UpdateFunctionConfiguration, UpdateAlias), and skip any item that is in progress elsewhere.

Already done; do not repeat: API authorization probes (GET, safe POST, PUT/PATCH/DELETE, ANY all 401 or public by design), CodeQL (0 open), npm/pip/layer/mobile dependency scans, S3 consolidation to 3 buckets, CloudTrail move and digest-chain restart, DynamoDB PITR and deletion protection, restore tests, exact-revision Cloud QA (job 1501 PASS), repository cleanup.

Accepted exceptions; do not reopen: `wecare-user` admin without MFA, no account password policy, Sinch RCS signing secret, Security Hub off, Lightsail voice bot, no credential rotation, no Git history rewrite, restricted non-root access unchanged.

Rules: small reversible PRs; run `scripts/check_release_contracts.py` first (needs `npm ci`, then `node scripts/guard_braces_depth.cjs && node scripts/guard_minimatch_preprocess.cjs`, and a venv with `requirements-ci.txt`). No payments, refunds or messages to real customers. Do not use mocked results as live acceptance. Record PASS, PARTIAL, FAIL, BLOCKED or DEFERRED in `PENDING-AUDIT-20261215.md` (or a dated successor).

Work in this order:
1. **Cloud QA race:** make `tools/cloud-qa/run.sh` wait while any Amplify job on `wecare.digital` is PENDING or RUNNING before pinning the revision, and report "superseded" instead of FAILED when a newer job succeeds mid-run. The script is embedded (gzip and SHA-256) in the `wecare-cloud-qa` CloudFormation stack: update the template with a change set and verify one run.
2. **Shared Lambda role:** if no other session is migrating, move the remaining functions off `wecare-digital-lambda-role` (33 at last count, 2026-12-15 about 04:00 UTC) one at a time. For each, review the code it reaches and add a reviewed `MANIFEST` entry to `scripts/migrate_lambda_scoped_role.py`. Then create the scoped role, simulate the allowed and must-deny actions, publish a version with the same CodeSha256, probe it unauthenticated (expect 401/403) and move `live`. Record the rollback version.
3. **Docs-scraper image:** test-build the image on a newer Debian base (for example `python:3.12-slim-trixie`) with the existing Playwright `--with-deps` install. If it builds and the function's Admin-only smoke passes, release it through the normal release automation and confirm the ECR scan no longer shows the 12 HIGH krb5, sqlite3 and libfontenc CVEs.
4. **Lambda version retention:** add a step to the release path that deletes published versions older than the newest 10, never touching alias targets, routing-config versions or versions referenced by EventBridge targets or event-source mappings (5,770 versions at last count). Dry-run first and print counts.
5. **Leftovers needing evidence:** recheck that the `wecare-workspace-mcp` stack is still a shell (function and APIs deleted 2026-11-29 by #2569). Report what deleting it would remove (KMS key `95369e23…`, DynamoDB table, Cognito client, 2 alarms) and stop for an owner yes before deleting. Check whether anything runs in me-south-1 (Bahrain), which has no CloudTrail logs; report and stop for an owner yes before any region opt-out.
6. Update `PENDING-AUDIT-20261215.md`, `SESSION-HANDOFF.md` and `CLEANUP-STATUS.md`.

Blocked until the owner provides input:
- Cognito OTP, MFA and session acceptance, and Vault upload/download and cross-owner denial: approved test staff and customer accounts.
- Razorpay: attribution of the 5 parked captures (INR 353.44 total, `CAPTUREQUARANTINE#…` rows in CommerceKeys) from the Razorpay dashboard, plus a sandbox event for signature and replay tests.
- WhatsApp, Flows, RCS, email and voice delivery acceptance: approved recipients.
- Cloud Run weather fix from #3330: deploy through GCP (no GCP access in the agent environment).
- Business Support+ to Basic (about USD 55/month), a lower Kiro tier, and whether to batch merges (about USD 25–45/month).

---
