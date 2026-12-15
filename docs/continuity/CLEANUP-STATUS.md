# Current cleanup status — 2026-12-15

- Three permanent S3 buckets verified, four retired buckets absent. See [S3 consolidation](../execution/s3-three-bucket-consolidation-20261215.md); post-cutover backup and regional integrity remain independent gates.
- Seven retired CodeBuild projects and associated roles recorded removed; five projects remain at snapshot. Preserve documented rebuild paths and active services.
- Generic missing-page 404-to-Home and current registered routes remain the policy. No historical URL crawl; see [routing policy](ROUTING-POLICY.md).
- Superseded closure tracker removed from the working tree; current [pending audit](PENDING-AUDIT-20261215.md) and [prompt](NEXT-SESSION-PROMPT.md) replace stale duplicate open-item lists. Historical Git revisions remain intact.
- Generated screenshot folder removed; regeneration instructions live in the [design foundation](../design/foundation/README.md#regenerate-visual-qa-on-demand). Preserve original references.
- At initial review only the protected production branch remained. No branch deletion needed. No verified obsolete operational script identified: preserve current tests, security guards, deployment/recovery utilities and manually invoked tools. Continue full-checkout script-reference review before deleting.
- Release-artifact retirement needs exact dependency, rollback and retention proof. Maintenance report source targets the consolidated bucket; do not recreate retired buckets. No credential rotation, history rewrite or customer/recovery deletion.

Active gates: [BLOCKERS.md](BLOCKERS.md).

## 2026-12-15 repository pass 2
Removed 5 unreferenced files after a reference scan and a passing release-contract run: `architecture/app-router-migration-evaluation-2026-11-02.md` (dated evaluate-only decision), `tools/audit/{buildcheck,indexcheck,navcheck}.js` (unused audits), `scripts/plan_f003_upload_security.py` (planner for the retired F003 acceptance stack). Kept: continuity records, green-ledger stage-b docs (read by `check_green_ledger_ui.mjs`), design-foundation inputs, runbooks, operational scripts, tests. Tracked tree: 1,956 files / 65.2 MB at the start of 2026-12-14 → 1,790 files after this pass.
