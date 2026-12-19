# Current cleanup status — 2026-12-15

- Three permanent S3 buckets verified, four retired buckets absent. See [S3 consolidation](../execution/s3-three-bucket-consolidation-20261215.md); post-cutover backup and regional integrity remain independent gates.
- Seven retired CodeBuild projects and associated roles recorded removed; five projects remain at snapshot. Preserve documented rebuild paths and active services.
- Generic missing-page 404-to-Home and current registered routes remain the policy. No historical URL crawl; see [routing policy](ROUTING-POLICY.md).
- Superseded closure tracker removed from the working tree; current [pending audit](PENDING-AUDIT-20261215.md) and [reading order](BLOCKERS.md#where-to-start-replaces-the-former-next-session-prompt-file) replace stale duplicate open-item lists. Historical Git revisions remain intact.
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

## Version retention follow-up — 15 December 2026
The concurrent retention execution reduced regional Lambda code storage to 645,596,728 bytes. Immediate rollback versions of the four recent scoped migrations remain (media 100, catalog 100, marketing 108, bulk control 105). However, the live alias descriptions for six inspected functions still cite missing historical rollback versions: catalog-management 66, marketing-ads 74, sms-aws 7, notification-worker 73, whatsapp-calling 106, product-image-gen 144. Treat this as a recovery-evidence gap; do not pretend those versions can be restored by alias movement. Identify versioned release artifacts or tested equivalent rollback targets and correct the evidence. The retention tool now preserves documented rollback chains and refuses apply on missing references or incomplete manual inventory. No additional deletion was performed in this pass. The three permanent S3 buckets remain; temporary item-restore bucket is absent.

## Historical rollback reference repair — 2026-12-15

Full 72-function inventory found 11 missing historical version references. The following retained previous-live versions were confirmed by exact CloudTrail UpdateAlias event IDs; GetFunctionConfiguration confirmed active successful candidate configuration and existing execution role. Only live alias descriptions were updated with the replacement reference and explicit historical-missing/recovery-test-pending wording, using unchanged live FunctionVersion and revision precondition. Readbacks matched. No traffic moved, no versions pruned.

| Function | Live | Missing | Previous live retained | CloudTrail event ID |
|---|---:|---:|---:|---|
| stack-wecare-url-shortener | 101 | 68 | 100 | 89c66413-1af2-46f6-a20c-cf36b516de86 |
| wecare-catalog-management | 101 | 66 | 100 | f63e7c09-41f2-4473-b4e6-974dc8dd4a49 |
| wecare-inbound-whatsapp | 268 | 231 | 267 | e838bac7-4820-4b1a-8ea0-f0524e151149 |
| wecare-marketing-ads | 109 | 74 | 108 | 33e39ef4-4dd6-4e05-bf10-3ef3c44d77b9 |
| wecare-notification-worker | 110 | 73 | 109 | f015c00e-c85b-435d-9010-17bddec9bf81 |
| wecare-payments-read | 108 | 73 | 107 | 4468ec48-5304-43ca-a83b-9d63ebce4df6 |
| wecare-product-image-gen | 181 | 144 | 180 | 4c740620-de00-418f-96f6-c13d075fc4f0 |
| wecare-push-notifications | 104 | 69 | 103 | 6399aae7-dcc2-4717-be23-08b23a6c3928 |
| wecare-sms-aws | 108 | 7 | 107 | 2565835f-4087-4895-aad4-5580225e4930 |
| wecare-whatsapp-business-api | 483 | 444 | 482 | 2b290655-7ff1-468b-a3d5-61b0f06dc284 |
| wecare-whatsapp-calling | 141 | 106 | 140 | 48c36a88-a87c-4639-b597-2077ce1d7995 |

Catalog, marketing, product-image and SMS candidates have unchanged code but former role. The other seven have differing code and same role. Do not treat a prior successful deployment as fresh rollback acceptance. Preserve all listed candidates and historical exception evidence; no further retention deletion until recovery review. The old missing versions themselves are not recovered.

## 2026-12-15 rollback candidate authorization evidence
All eleven replacement candidates remain ACTIVE; original eleven historical versions remain missing. Candidate code digests now differ from latest live releases. 14/14 auth denials on seven: catalog100, marketing108, payments107, product-image180, push103, SMS107, WhatsApp-calling140. No traffic moved. Other four not invoked, positive acceptance not certified. Do not prune. Temporary payment evidence table `wecare-recovery-20261215-attempts-nov27` is deliberately retained with deletion protection for reconciliation; do not delete with cleanup until evidence is recorded and operator confirms recovery. No other recovery copy created.
## Lambda version retention run — 2026-12-15
Policy: newest 10 per function, plus referenced versions, the version before each alias target, versions whose description mentions rollback or that these docs name as rollback targets, and anything published in the last 7 days; `$LATEST` and CloudFormation-owned `AWS::Lambda::Version` versions never touched. Method: `scripts/prune_lambda_versions.py` plus an independent account enumeration (event source mappings, all event buses, Scheduler, both HTTP APIs and authorizers, REST APIs, function URLs, async destinations, Cognito triggers, S3 notifications, SNS, CloudFront Lambda@Edge, Step Functions, ALB, log subscriptions, SES, CloudFormation). The tool missed several of these; fixed in #3406. Only qualified references found were CloudFront `wecare-get-miss-redirect` v19 and 3 CloudFormation versions; every API, mapping, rule and schedule target uses a `live` alias.
Result: 72 functions, 798 published versions, 798 kept, 0 candidates, so no deletion was run. All were already within the newest 10, the 7-day window or a rollback rule, after the earlier concurrent retention execution. Post-check: 73 aliases, 72 HTTP integrations, 2 mappings, 12 rule targets and 1 schedule target all resolve. The hold above on pruning the 11 historical rollback candidates stands.
## 2026-12-17 repository pass 5
- Script-reference audit over 472 tracked files under `scripts/`, `tools/` and `upgrade-latest.sh` (full-checkout search by path, basename and import stem): 369 referenced, 72 manual-operational, 31 unreferenced. After reading each of the 31, 30 stay (read-only audits, guarded operator tools, provisioning/remediation tools, offline tests). Classification TSV is kept outside the tree.
- Removed `scripts/census_control_skins.py`: one-off control-skin census whose test and fixture were already removed, with no references; the live structural census is `scripts/check_foundation_section_inventory.cjs`. No generated screenshots or superseded dated reports remain tracked (`docs/continuity` dated files are still cited by BLOCKERS.md).
- Verified: `check_release_contracts.py` and the full pytest suite pass.
- Tracked tree: 1,832 files / 30580800 bytes before; 1,831 files / 30,556,936 bytes after (file contents, excluding .git).
## Remote branch v18 — 2026-12-16
`origin/v18` tip `cf37e37e868f7c6ad30253b3bf651e27cdd2d57c`: superseded by #3400 (refs/pull/3400/head). No open PR uses it as head or base. Delete the remote branch after this PR merges; the SHA above allows recreation.

### 18 Dec 2026 — remote branch cleanup (V18 #3427)
Deleted three remote branches whose PRs were closed and whose content is already on `wecare.digital`. Backup bundle: `/Users/wecaredigital/wecare-aws/rollback/v18-branch-cleanup-20261218.bundle` (verified; tips in `v18-branch-cleanup-20261218.tips.txt`).
- `codex/deadline-search-20261217` `7238e1fc3c517e0ed15177dd376fca1949126311` (PR #3437 closed): the single request deadline, no write replay and Idempotency-Key handling are on main in `src/api/core.ts` via #3434.
- `security/service-api-f003-prep` `613d1c07ffef08fec86d1ca7ca415231c5e24071` (PR #3447 closed): superseded by #3469; its finding is kept in BLOCKERS.md.
- `security/scoped-roles-comms-messaging5` `21d92053dff2d2bfc04ff0f16e5b90121a988027` (PR #3432 closed): all five manifest entries are on main via #3435.
Kept: `security/scoped-roles-final` (checked out in worktree `wt-iam`; delete after that worktree is released), `chore/greenledger-to-mattercount` (open PR #3480), `feat/sutra-identity-migration` (open PR #3481, uncommitted local work in the main checkout).

## 2026-12-19 evidence-based repository audit (autopilot/cleanup)
Method: for each of the 113 tracked Markdown files and 462 files under `scripts/`, `git grep -F` for the path, basename and stem across the whole tree (src, scripts, tests, `.github/workflows`, `package.json`, `amplify.yml`, `customHttp.yml`, docs, `.kiro`), then a separate search for dynamic consumers (directory walks, path concatenation). Classes: KEEP, CONSOLIDATE, REFACTOR, DELETE, ARCHIVE, UNVERIFIED. Result: 0 DELETE. No file was removed in this pass.

| Area | Files | Class | Consumer or reason evidence |
|---|---:|---|---|
| `SECURITY.md`, `.kiro/steering/*` | 4 | KEEP (protected) | Policy and agent rules; `check_gitignore_safety.cjs` probes `.kiro/steering`. |
| `docs/runbooks/*` | 2 | KEEP (protected) | On-call and release runbooks; rollback procedure. |
| `docs/continuity/BLOCKERS.md`, `TEST-RESULTS.md`, `DECISION-LOG.md`, `MASTER-PLAN.md`, `SESSION-HANDOFF.md`, `V13-MASTER-REGISTER-20261219.md` | 6 | KEEP | Active gates and register; cross-linked; `check_pr_contracts.py` classifies `docs/continuity/` paths. |
| `docs/continuity/NEXT-SESSION-PROMPT.md` | 1 | DELETED (19 Dec) | Folded into BLOCKERS.md "Where to start"; the four inbound references were migrated first. History keeps the old text. |
| `docs/continuity/V10-STATUS-20261218.md` | 1 | KEEP | Referenced by `customHttp.yml:651` (Apple Team ID), BLOCKERS, SESSION-HANDOFF, register. |
| `docs/continuity/PENDING-AUDIT-20261215.md`, `PENDING-AUDIT-20261216.md` | 2 | ARCHIVE (kept) | Linked from BLOCKERS and each other. They are the only copy of read-only provider evidence including the five Razorpay captures totalling INR 353.44 (lines 82 and 167 of the 15 Dec file). Financial evidence: not deletable. |
| `docs/continuity/DRIFT-RECONCILIATION-20261218.md`, `FINOPS-20261215.md`, `ROUTING-POLICY.md` | 3 | KEEP | DRIFT is cited by BLOCKERS and V10-STATUS. ROUTING-POLICY is the stated 404-to-Home policy and is linked from this file. FINOPS holds cost evidence. |
| `docs/continuity/CLEANUP-STATUS.md` | 1 | KEEP | This record. |
| `docs/green-ledger/stage-b/*` (19) | 19 | KEEP | `check_green_ledger_ui.mjs:52` walks the directory dynamically, so per-file basename counts of 0 are not zero consumers. |
| `docs/green-ledger/stage-a/*` (21) | 21 | ARCHIVE (kept) | Research and specification inputs; stage-a is cited by `.kiro/specs/green-ledger` and stage-b docs. Unique research with no replacement. |
| `.kiro/specs/*` | 6 | RESOLVED | `sinch-service-alerts` was a 43-line stub superseded by `customer-alerts-sinch` (264 lines, same feature) and was removed in the repository consolidation pass; `customer-alerts-sinch` and `green-ledger` are kept. |
| `docs/audit/*` | 4 | KEEP | Read by `check_action_ui_contracts.cjs` and design inventories (pass 4). |
| `docs/design/foundation/*`, `docs/unify/*` | 19 | KEEP | `check_public_experience_contract.cjs:217` reads `route-compliance-inventory.md`; `check_public_design_reference.cjs`, `ReferenceSpecimens.tsx` read samples. Zero-basename files (`acceptance/checklist.md`, `product-data-governance.md`, `unified-hero-geography.md`) are the approved design standard and per-release acceptance checklist, so they are consumed by people, not code. |
| `docs/execution/*.md` | 5 | KEEP | Dated execution plans and registers (S3 consolidation, GET reconciliation, VAYULOK plan, V6 registers, catalogue hygiene plan). Several contain "not applied" plans and root-use records. |
| `docs/gst-export.md`, `docs/nano-climate-*.md`, `docs/public-*.md`, `docs/razorpay-magic-checkout-deployment.md` | 10 | KEEP | `check_google_attribution_hidden.mjs` reads `public-provider-presentation.md`; the rest document live features and the payment deployment path. |
| `architecture/*.md` (3), `tools/cloud-qa/*.md` (3), `amplify/infra/mattercount-private-drafts.md` | 7 | KEEP | `release-verification.md` is rollback evidence; `tools/cloud-qa` is exercised by `scripts/test_amplify_revision.py`; others describe live handlers and infra JSON beside them. |
| `scripts/` + `tools/` + `upgrade-latest.sh` | 97 with no textual reference | KEEP | Same cohort as passes 4 and 5: read-only audits, guarded operator tools (`provision_*`, `protect_dynamodb_tables.py`, `enable_dynamodb_pitr.py`), recovery and restore helpers, manual `check_*_live.py`. Operators invoke them by path, so no static consumer is expected. Deleting them would remove rollback and recovery paths. The `*.json` IAM files still match live inline policies (pass 4). |
| `.github/workflows/*` | 2 | KEEP | `ci.yml` (required check `Public release regression checks`) and `auto-merge.yml`. |

Consolidation: no unique fact needed moving, because every superseded-looking prompt and status file still has inbound links or sole-copy evidence. The earlier passes already removed the genuinely unreferenced files (pass 2, 3, 4, 5).

Branch report (read-only, no deletions): local branches `wecare.digital` plus the three `autopilot/*` branches created by this task; remote only `origin/wecare.digital`; no stashes. Nothing obsolete to delete. The `security/scoped-roles-final` branch listed above is no longer on the remote.

`.gitignore`: reviewed, no change. It already covers `tsconfig.tsbuildinfo`, build output, env files (with the `.env*.example` negation) and CI-generated requirements files, and `check_gitignore_safety.cjs` protects `.github/` and `.kiro/steering/`. No tracked junk (`.DS_Store`, `.orig`, `.bak`, logs, `tsbuildinfo`) exists.
## 2026-12-19 repository pass 7 (knip and depcheck re-run)
- Re-check on HEAD `7c1342511`: `reviewLink.ts` and `bharat-stack-group.png` were already removed in pass 6. Remaining candidates below.
- Removed: `src/components/NanoClimateApprovedGlobe.tsx`. Zero importers (knip unused file; whole-repo grep finds only its own file and the comment at `public/nano-climate-globe.html:7`, now reworded). No check script, config budget entry or doc reads it. `public/nano-climate-globe.html` is kept: `customHttp.yml:492`, `check-retired-public-pages.cjs:150` and `check_nano_climate_refinement.mjs:9` still name it.
- Kept: `seo/schema/schema-templates.json` (organisation, address, phone and email match `src/lib/schema.ts`, but its `openingHours` "Mo-Fr 09:00-18:00" is not in live structured data, so it is the only record of that value); `public/meta-icon.png` (public URL, no proof it is unused); `tools/gh/pr.sh` (operator tool).
- Other knip-only files re-verified and kept: `NanoClimateSessionAlerts.tsx` (read by `check_google_attribution_hidden.mjs`, `check_nano_climate_presentation.mjs`, `check_public_acceptance_contracts.mjs`), `src/lib/orderPage.ts` (read by `checkout_release_check.py`), `customerMenuNotices.ts` (imported by `useCustomerMenuQuickSend.ts`, itself kept in pass 6).
- Dependencies: depcheck flags only `@capacitor/android`, `@capacitor/ios`, `@capacitor/haptics` (native projects). knip reports postcss, playwright, `@axe-core/playwright`, `@babel/core`, `styled-jsx` as unlisted (used only by scripts). No change. Python `requirements-dev.txt` was not touched.
## 2026-12-19 repository pass 6 (knip and depcheck sweep)
- Method: `knip` unused-file report and `depcheck` against the tracked tree, then a whole-repo `git grep` (path, basename, identifier) over src, scripts, docs, `.github`, `amplify.yml`, `customHttp.yml`, `.kiro` and `config/` for each candidate. Files named by a `check_*` contract, by `check_release_contracts.py` or by a document were kept even when no code imports them (for example `Pager.tsx`, `PillButton.tsx`, `SettingsGear.tsx`, `CheckoutRequest.tsx`, `ActionNotificationProvider.tsx`, `useCustomerMenuQuickSend.ts`, `tools/audit/*`).
- Removed, with zero remaining references: `src/components/NanoClimateWeatherInsights.tsx` (unused since the atlas rewrite; its `config/eslint-warning-budget.json` entry removed with it, so ESLint now reports 221 warnings under the 224 cap), `src/lib/reviewLink.ts` (no importer or test; the review Flow is triggered server-side), `src/lib/nanoClimateAtlas.ts` (no importer), and `public/images/bharat-stack-group.png` (legacy copy of an asset under the retired `bharat-stack` name; owner decision: legacy copies of renamed assets are deleted).
- Dependencies: no change. All 16 runtime and 9 dev dependencies are used. `@capacitor/android`, `@capacitor/ios` and `@capacitor/haptics` are only flagged because they are consumed by the native projects and `scripts/prepare_public_native.mjs`.
- Scripts: the 104 unreferenced files under `scripts/` were re-checked. None was deleted: the same operator, audit, recovery and offline-test cohort as passes 4 and 5. `scripts/test_pr_lint_cap.py`, `test_docs_scan_gate.py` and `test_maintenance_report_storage.py` pass when run directly but nothing in CI runs them (proposal: add to `check_release_contracts.py`, which needs a manual merge).
- Verified: `check_release_contracts.py`, `tsc --noEmit` and `eslint .` (0 errors, 221 warnings).

## 2026-12-19 repository pass 5 (concurrent audit)
Audit of all 1,879 tracked files (120 Markdown, 468 scripts, 2 workflows, 16 dependencies + 9 devDependencies).
- Removed `docs/nano-climate-ui-suggestions.md`: unreferenced in source, CI, workflows, package scripts, `amplify.yml`, CodeBuild templates, tests and docs; an unscheduled suggestion list that includes retired tools (World time, Currency). The implemented parts live in code; the live design rules are in `docs/nano-climate-atlas.md` and `docs/nano-climate-environment-data.md`.
- Scripts: 468 total, 371 wired, 71 operational, 26 zero-reference. All 26 kept: each is a read-only audit, guarded operator tool, offline test or security sweep (`local_secret_sweep.py`, `clean_shell_history.py`, `preview_selective_erasure.py`, `secrets_access_matrix.py`, the `iam-*.json` live-policy snapshots). No duplicates by content hash.
- Dependencies: every runtime and dev dependency has a source, config, Gradle or Swift Package reference. `@capacitor/haptics` and `@capacitor/ios` are native-linked; `@typescript/native` is the pinned TypeScript 7 alias documented in `packages/config/vendorVersions.ts`; `@types/react-dom` types `react-dom`. None removed, lockfile unchanged.
- Workflows: only `ci.yml` and `auto-merge.yml`, both required by `check_ci_minimal.cjs`. Kept.
- Content-hash duplicates are only Android/iOS platform asset slots required by the native projects. Kept. No tracked empty folders.
- Zero-reference Markdown kept: continuity and rollback records, green-ledger stage-a/b evidence, `tools/cloud-qa/*` backup and recovery runbooks, architecture release notes, `docs/execution/*` registers.
Live repair test B, 20261219085703.
Live repair test A, 20261219085703.
