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
## 2026-12-15 repository pass 3
Removed 5 files with no references in source, CI, checks or Kiro config, after a passing `check_release_contracts.py` run: `infra/sinch-sms-egress.yml` (stack deleted), `scripts/github-mcp-launch.sh` (MCP removed in #2569), `scripts/triage_codeql_logging.py` (one-off triage; 0 open alerts), `docs/continuity/CHANGE-TRAIL.jsonl` (stale; Git history is the trail) and `docs/continuity/RELEASE-STATUS.md` (stale snapshot; Amplify job history is authoritative). Remaining unreferenced scripts are manually run audits, provisioning, reconciliation, restore and offline test tools and are kept. Only `wecare.digital` remains as a remote branch.
## 2026-12-15 repository pass 4
- Removed `architecture/phase4-backend-as-code-design-2026-11-02.md` and `architecture/workspace-audit-2026-11-02.md`: dated November plan and audit, referenced only by each other, citing the removed `docs/ops/*` and `scripts/ops/generate_backend_registry.py`; superseded by release automation and these continuity records.
- Script-reference audit: 433 scripts (331 wired, 72 operational, 30 review). All 30 review items kept after reading each one: read-only audits, guarded operator tools for live systems, offline tests, or website/project-phase tools. The three `scripts/iam-*.json` files exactly match live inline policies (`paid-submit-request-recipient`, `vault-file-selection`, `CheckoutNativeCatalogAuthority` ×2).
- Kept `docs/audit/*`: read by `scripts/check_action_ui_contracts.cjs` and the design-foundation inventories.
- Branches: GitHub now holds only `wecare.digital` plus open PR branches. Stale tracking refs `origin/audit/repo-light` (#3328, squash-merged) and `origin/pr3336` (superseded by #3335, fixes verified on main) and merged local branches removed. Tip SHAs recorded outside the tree.
- Tracked tree before this pass: 1,785 files, 29,482,734 bytes.

## Additional retention readback — 2026-12-15
Full regional fleet preliminary version inventory: 5,238 published, 618 retained by newest-10/known reference rules, 4,620 preliminary candidates. All 72 function reads completed, no deletion. Direct invocation/source and older documented rollback references need independent inspection. Full local checkout remains unavailable due DNS; the recorded 433-script audit in pass 4 was not independently rerun here. Post-cutover GET backup job created at 05:00 UTC; wait for COMPLETED recovery point before checksum restore.
