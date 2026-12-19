# Decision log

| Date | Decision | Basis |
|---|---|---|
| 2026-12-14 | Public Orders/GetKosh/UdyamBids indexed; customer data remains private | Owner |
| 2026-12-14 | No historical URL registry or individual old-path crawl; generic 404-to-Home | Owner |
| 2026-12-14 | Retire SMS egress, preserve Sinch RCS | Owner |
| 2026-12-14 | Remove verified unnecessary objects, not unverified recovery/customer data | Cleanup scope; implementation safeguard |
| 2026-12-14 | Catalogue compatibility GET uses staff-only native ProductsTable; no write alias | Prior implementation |
| 2026-12-14 | Dynamic posts/topics discoverable through Blog, not thousands of global menu entries | Prior implementation |
| 2026-12-14 | Public P0/P1 before workspace | Existing plan |
| 2026-12-14 | Include offline fixtures in release runner; distinguish mocked auth from live credentials | Implementation |
| 2026-12-15 | Do not retain generated QA screenshots in the active repository; regenerate on demand | Owner |
| 2026-12-18 | Remove Razorpay Magic Checkout; Standard Checkout for all purchases; Custom Checkout for cart behind server flag (off) | Owner |
| 2026-12-19 | Delete 46 of 123 CloudWatch alarms (kept payment, DLQ, backup, API 5xx, WhatsApp, vault); 77 remain; pre-delete definitions backed up in S3 (see alarm backup below); the 46 definitions were removed from the repo provisioning scripts so a manual run cannot recreate them | Owner |
| 2026-12-18 | Schedule deletion of KMS key 95369e23 (deletion 2026-12-25) | Owner |
| 2026-12-19 | The 46 alarms were removed for cost; backup `s3://wecare-digital-get/secure/d/internal/audit/cloudwatch-alarms/backup-2026-12-19-all-123-alarms.json` (version `HQ83oFskRKHRWswWYaDFhamw4YVMOD50`). The Cost Explorer API charge comes from agent sessions that query Cost Explorer; there is no schedule or automation to remove | Owner |
| 2026-12-19 | Do not change build triggers or plans (Amplify build per push, release-automation CodeBuild run, Business Support+, Kiro tier) | Owner |
| 2026-12-19 | V13: consolidate into one register (V13-MASTER-REGISTER-20261219.md) rather than new audit files; payment matrix verdicts withheld because the 37-item list is not on disk; AWS probes read-only | V13 directive, no fabrication |
| 2026-12-19 | V13.1: withdraw the standalone payment-recovery operator requirement (status SUPERSEDED_BY_OWNER_DECISION). The five captures (INR 353.44) stay recorded as unreconciled with records preserved; no deletion, refund, capture, write-off, replay or modification is authorized, and no replacement operator task is created | Owner |
