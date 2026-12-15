# Current cleanup status — 2026-12-15

- Three permanent S3 buckets verified. Four retired buckets absent; migration and owner-approved CloudTrail history reset recorded in [S3 consolidation](../execution/s3-three-bucket-consolidation-20261215.md). Verify fresh integrity chain independently.
- Primary-region retired SMS networking and obsolete CodeBuild cleanup previously verified. Active RCS remains in scope.
- Generic missing-page 404-to-Home and current registered routes remain the policy. No historical URL crawl; see [ROUTING-POLICY.md](ROUTING-POLICY.md).
- Private release-artifact prefixes need version-level dependency, rollback and retention reconciliation. Investigate retired maintenance-report bucket's unidentified writer; do not recreate the bucket without approval.
- Remove generated screenshot PNGs; keep original design references, tests, deployment scripts, manifests, product register and current source.
- Classify scripts and Markdown by references, operational use, redundancy and necessary evidence before further removal. Never execute destructive utilities as a reference audit. No credential rotation, history rewrite or unverified customer/recovery deletion.

Active gates: [BLOCKERS.md](BLOCKERS.md). Historical detailed cleanup evidence remains in prior revisions, not duplicated here.
