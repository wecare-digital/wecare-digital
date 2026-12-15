# Current execution handoff — WECARE.DIGITAL, 2026-12-15

This replaces older repeated work lists. Use [PENDING-AUDIT-20261215.md](PENDING-AUDIT-20261215.md) as the evidence archive, [BLOCKERS.md](BLOCKERS.md) as the current gate list, and [PRODUCT-STATUS.json](PRODUCT-STATUS.json) for individual projects. Work from one verified baseline, not the old chronological instructions.

Repository: wecare-digital/wecare-digital, branch wecare.digital. Production AWS account 775261844268, primary region us-east-1. Other sessions may change live state: verify target files and resource revision IDs before mutations. Use normal reviewed PR and release gates. No actual charges, customer communications, uncontrolled deletions, credential changes, or safety-block bypass. Do not start redundant paid QA builds.

## Closed or contained — do not repeat

- Bulk PUT/DELETE routes corrected and #3387/#3390 deployed; create/control/worker 104/109/104 as of 07:56 UTC. Atomic parent/recipient claim, duplicate-contact handling, queue/state/outcome guards. Provider-free tests passed; actual authenticated acceptance remains.
- #3394 merged with all checks passing. Fresh-start preview only in merged code, paid attempt protection, retained ledger evidence, missing required table refusal, acknowledged vs resolved reporting. Legacy unconditional restore refused. Do not run destructive fresh-start or restore; verify exact deployed version.
- #3395 merged with all checks passing. Release stack update COMPLETE; CodeBuild concurrency=1, explicit abort on older-build timeout. Existing payment watch includes three business-integrity metrics and revision-safe rollback; no extra IAM.
- Financial/audit write-only CloudTrail selector enabled for eight exact tables; management selector, private bucket, 365-day retention and log validation retained. Six critical log groups now have audit-write-failure metric filters, one existing-topic alarm (>0 / five minutes). Cleanup log retention 3 -> 30 days. Readback confirmed; actual future data event and alarm delivery not certified.
- S3 consolidated to three buckets; 78 production DynamoDB tables protected; one separate temporary recovery evidence table. Historical rollback metadata repaired; 11 retained candidates active, seven passed 14 auth probes. Never prune historical evidence.
- QA #46 PASS pinned Amplify 1538, revision 913d3d42f8ef5cd3850c2061b038f315e2f4df82; 12/12 checks, 39/39 HTTP, 38/38 anonymous browser and isolated business regressions. Backend release #472 SUCCEEDED. All CI/release/cloud/individual acceptance are distinct.
- Do not reopen accepted exceptions: wecare-user admin without MFA, no account password policy, Sinch RCS signing posture, Security Hub off, Lightsail voice bot, deferred non-root access, credential rotation/revocation and history rewrite.

- Partner refresh $LATEST: exact scoped role, 17/17 IAM, retained version 9, schedule unchanged; no invocation or credential changes. Plivo answer v117: 21/21 IAM, 6/6 candidate/live safe rejection probes, version 116 retained. Analytics exporter v4: 12/12 IAM checks; former public writes denied. SEO #3401 deployment preserves runtime role/configuration and pinned routes.

## Remaining work — only action against these gates

1. Shared exact-release QA #46 closed on 913d3d42. Verify changed revisions only, plus authenticated fresh-start refusal and individual acceptance; no real sends or payments.
2. Financial recovery: 5 captures INR 353.44 unresolved; one authoritative historical paid/finalized attempt recovered, two other snapshot attempts already match live. Preserve isolated deletion-protected recovery table. Additional historical restore batch was blocked; do not retry through another tool. Authorized operator must restore/correlate missing order/ledger/key records and reconcile with idempotency, no double credit or refund.
3. MatterCount change set subsequently EXECUTE_COMPLETE, stack UPDATE_COMPLETE, POST /mattercount/v1 targets live alias with JWT and exact admin scope; authenticated acceptance remains. Bulk production probe, bulk-worker and docs-scraper execution previously blocked; do not bypass. 13 shared-role functions remain (59/72 off shared role; template management and bulk-job-create concurrently migrated); scope individually, service-api signer trust needs coordinated exact change, retain rollback roles.
4. Backup warning (eight restricted objects), Bahrain outage, authenticated Cognito/Vault/CRM/catalogue/checkout fixtures, approved communication recipient/provider tests. Preserve security boundaries. Resolve owner/operator gates once, not by repeating audits.
5. Analytics: four private exports and private-only IAM verified; legacy Meta Glue table absent; preserve archive retention and confirm legacy consumer status. BigQuery datasets/views confirmed; actual GCP Cloud Run revision, remaining deployed dependencies and image findings. FinOps subscription decisions remain separate; no realized savings claimed. Review disabled alarm reasons individually; sparse error counters properly use notBreaching.
6. Complete 33 project acceptance records only after exact evidence. No project is certified merely by shared-platform or public smoke tests.

Do not create a new audit document for the same work. Update these existing records only when the evidence changes. Record PASS, PARTIAL, BLOCKED or DEFERRED with exact live proof and one next action.
