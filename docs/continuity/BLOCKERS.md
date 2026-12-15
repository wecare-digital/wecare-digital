# Current shared-platform closure gates — 2026-12-15

| Priority | Gate | Required closure |
|---|---|---|
| P0 | Effective IAM and API authorization | Classify public, handler-authorized and provider-signed routes; ownership and denial tests; verify scoped roles on served Lambda versions (latest active inventory and invocation-policy evidence in PENDING-AUDIT-20261215.md; remaining functions require individual review). |
| P0 | Audit and recovery controls | Verify fresh CloudTrail integrity chain, private-prefix isolation, retention and deployed backup protection. |
| P0 | Exact-revision production QA | Match latest successful Amplify revision to standard Cloud QA. |
| P1 | Cognito, Vault and native catalogue | Approved real sessions, OTP/MFA policy, owner and cross-owner acceptance. |
| P1 | Razorpay | Approved sandbox/fixture checkout, signature, replay/idempotency and reconciliation; no key changes or unapproved charges. |
| P1 | Communications | Approved recipient and signed callback acceptance; verify active RCS and regional dependencies. |
| P1 | Dependencies and deployment drift | Full manifest, native, layer and image coverage; reconcile deployed infrastructure safely. |
| P1 | CRM, mobile, AI/WebMCP | Shared-platform permission, data isolation, compatibility and usage acceptance. |
| P1 | Storage, repository and spend | Verified obsolete artifacts only; trace consumers; measure gross cost and realized savings separately. |
| Deferred | Non-root operational access, credential changes and history rewriting | Owner deferred; do not reopen without new authorization. Website and all 33 projects last. |

Closed at verified scope: 78/78 DynamoDB backup coverage, isolated DynamoDB/S3 recovery, primary-region SMS network cleanup, concurrency regression, three-bucket S3 consolidation and prior scoped dependency checks. These do not certify every deployed dependency or live business journey. See [TEST-RESULTS.md](TEST-RESULTS.md), [MASTER-PLAN.md](MASTER-PLAN.md) and [S3 consolidation](../execution/s3-three-bucket-consolidation-20261215.md). Keep sensitive account, financial and provider evidence private.
