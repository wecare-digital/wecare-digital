# Next-session prompt — WECARE.DIGITAL pending shared-platform items

Copy the block below into a new session. Current state: `docs/continuity/PENDING-AUDIT-20261215.md` and `docs/continuity/FINOPS-20261215.md`.

---

Continue WECARE.DIGITAL shared-platform closure. Repository: `~/wecare-aws/repo`, production branch `wecare.digital`. AWS account 775261844268, us-east-1, via the AWS MCP tools; do not use local AWS credentials. Another agent may be working in the same checkout and account. Before changing anything, check `git status`, open PRs and the last 3 hours of CloudTrail write events (CreateRole, PutRolePolicy, UpdateFunctionConfiguration, UpdateAlias), and skip any item that is in progress elsewhere.

Already done; do not repeat: API authorization probes (GET, safe POST, PUT/PATCH/DELETE, ANY all 401 or public by design), CodeQL (0 open), npm/pip/layer/mobile dependency scans, S3 consolidation to 3 buckets, CloudTrail move and digest-chain restart, DynamoDB PITR and deletion protection, restore tests, exact-revision Cloud QA (job 1504 PASS; newer jobs pending matching evidence), repository cleanup.

Accepted exceptions; do not reopen: `wecare-user` admin without MFA, no account password policy, Sinch RCS signing secret, Security Hub off, Lightsail voice bot, no credential rotation, no Git history rewrite, restricted non-root access unchanged.

Rules: small reversible PRs; run `scripts/check_release_contracts.py` first (needs `npm ci`, then `node scripts/guard_braces_depth.cjs && node scripts/guard_minimatch_preprocess.cjs`, and a venv with `requirements-ci.txt`). No payments, refunds or messages to real customers. Do not use mocked results as live acceptance. Record PASS, PARTIAL, FAIL, BLOCKED or DEFERRED in `PENDING-AUDIT-20261215.md` (or a dated successor).

Work in this order:
1. **Cloud QA race:** #3354 is deployed and verified in the `wecare-cloud-qa` stack; reuse the next scheduled run on the newest stable Amplify job as exact-revision evidence. Do not start extra paid builds.
2. **Shared Lambda role:** if no other session is migrating (check CloudTrail CreateRole/UpdateAlias in the last 3 hours), move the remaining functions off `wecare-digital-lambda-role` (26 on 2026-12-15; refreshed after four additional scoped migrations and concurrent outbound-email) one at a time with a reviewed `MANIFEST` entry in `scripts/migrate_lambda_scoped_role.py`: simulate, publish with the same CodeSha256, probe (401/403), move `live`, record the rollback version.
3. **Bulk-job defect:** recipients are queried by `jobId` but the table is keyed by `id` with no `jobId` index; the worker compares uppercase status while the creator writes lowercase; reports can include recipient details under a public prefix. GSI ACTIVE; #3357/#3362 merged and control v106 scoped. Fix remaining state/error, SQS batch acknowledgement and incorrect PUT/DELETE route mappings with provider-free fixtures; keep real dispatch untouched until reviewed.
4. **Unqualified routes (7):** add publish-version plus `live` alias moves to `auto_release.release_docs_scraper`, `scripts/deploy_seo_tools.py` and the MatterCount build. Then add alias-qualified invoke permissions (API Gateway, EventBridge `wecare-docs-scraper-daily`, Scheduler `wecare-seo-freshness-daily`) and switch the integrations, keeping the unqualified grants until the switch is verified.
5. **Docs-scraper residual:** 12 ECR HIGH (krb5, sqlite3, libfontenc) have no bookworm fix. Recheck when Debian publishes fixes or Playwright supports a base without them; the release scan gate decides.
6. **Lambda version retention:** dry-run a release step that keeps the newest 10 versions plus every alias, routing-config, event-source-mapping and EventBridge/Scheduler-referenced version; print counts before any deletion.
7. **Recovery:** confirm the first post-consolidation `wecare-digital-get` recovery point (daily rule 05:00 UTC) and run a single-object checksum restore test.
8. **Leftovers needing an owner yes:** `wecare-workspace-mcp` stack shell (KMS key `95369e23…`, table, Cognito client). Report what deletion would remove and stop.
9. Update `PENDING-AUDIT-20261215.md`, `SESSION-HANDOFF.md` and `CLEANUP-STATUS.md` in place.

Blocked until the owner provides input:
- Bahrain (me-south-1) CloudTrail digests: AWS reports the Region disrupted and unrecoverable (Health event open since 2026-03-02). Region opt-out needs an owner yes.
- Cognito OTP, MFA and session acceptance, and Vault upload/download and cross-owner denial: approved test staff and customer accounts.
- Razorpay: all five provider captures verified read-only (INR 353.44, no refunds); authoritative internal attribution and sandbox callback event still required.
- WhatsApp, Flows, RCS, email and voice delivery acceptance: approved recipients.
- Cloud Run weather fix from #3330: deploy through GCP (no GCP access in the agent environment).
- Business Support+ to Basic (about USD 55/month), a lower Kiro tier, and whether to batch merges (about USD 25–45/month).

---

Lambda-only latest readback: 24 shared role functions remain at 06:28 UTC. Product-image-gen v181 and PSTN softphone v87 verified; preserve v180/v86. Production batch execution for bulk-job-create/docs-scraper was blocked; do not bypass. See pending audit.

Latest Lambda-only readback 06:57 UTC: 54/72 functions off shared role, 18 pending. Six additional migrations verified (voice-aws, rcs-send, dlq-replay, outbound-sms, sms-aws, rcs-dlr); exact scopes and rollbacks recorded in pending audit. Bulk-worker production gate blocked; docs-scraper/bulk-job-create prior block unchanged. Service-api signer trust explicitly names the old role. Do not bypass execution restrictions or remove old role while needed for runtime or rollback.

## Latest priority — supersedes Lambda-only execution order

Functional acceptance proceeds independently of the remaining 18 IAM migrations. First verify exact post-#3387 production release and run guarded authenticated bulk acceptance without actual customer sends; PUT/DELETE routing was already repaired. MatterCount validated change set awaits authorized execution, not another bypass attempt. Eleven historical rollback metadata references corrected; recover originals or test retained candidates before deletion. Security controls and isolated GET restore verified; eight restricted skipped objects and Bahrain outage need owner recovery decisions. Five captured payments (INR 353.44) lack all authoritative internal binding and audit records; recover isolated evidence first, no manufactured financial state. Verify approved recipient communications, legacy analytics consumer retirement decision and actual Cloud Run revision; FinOps gross refresh verified, subscription/cadence decisions separate. See latest six-workstream table in PENDING-AUDIT-20261215 and exact rollback evidence in CLEANUP-STATUS. No unapproved provider, payment, IAM, retention or access-policy mutations.

## Latest continuation (07:44 UTC)
#3390 merged with passing CI and Amplify #1531; verify Lambda rollout in release #466 and exact Cloud QA. Seven retained rollback candidates passed 14 denial probes; original historical versions absent. One payment-attempt row recovered from November 27 isolated PITR with exact provider/order/reference/amount and ORDER_FINALIZED proof; original order/attempt/claim absent live. Preserve deletion-protected `wecare-recovery-20261215-attempts-nov27`; no financial writes or replay until order/ledger recovery. Further restore batch and bulk production probe batch blocked; no bypass. 18 IAM functions still pending. See latest pending-audit table for remaining acceptance and restrictions.
