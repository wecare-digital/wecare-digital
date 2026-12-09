# Post-merge audit, 2026-12

Base: `origin/wecare.digital` at `6ea3795b3` (#3106). #3099 to #3107 are merged; no open PRs when this branch was cut.
Method: static inspection (grep, file listing, git diff) of the checked-out tree. No browser or deployed-site verification was done, so nothing here claims visual or runtime behaviour.

## Tracker as of branch fix/reference-conformance-ci

| Item | Status | Evidence |
|---|---|---|
| V4 forms | Partial | Shared primitives merged; legacy local forms not migrated (workstream 3). |
| V5 search | Partial | Same; local search controls remain. |
| V6 buttons | Done for shared primitives | Rendered in Chromium and compared with references 1, 3, 4; no deviation found. Local button styles remain. |
| V7 feedback card | Fixed here | `ActionFeedbackNotice` is two-line with trailing glyph, pale green for all tones (reference 2). |
| V7 per-action feedback | Partial | 44 files under `src` still use `useToastContext`, `useOptionalToastContext` or `usePublicToast` (workstream 2). |
| V8 selection | Fixed here | `.ui-switch` grey thumb and 56x32; checkbox/radio no longer 24x32 on desktop. The claim that `8a6ff319` fixed these is not on main; main had the white `.ui-switch` thumb. Public switch already grey. |
| V9 dialogs | Shared done | Danger variant is charcoal, not red, on main. Local modals remain. |
| V10 tables | Partial | Orders on shared Table (#3104); Workspace tables remain. |
| V11 loading | Partial | Remaining empty blocks listed in component-inventory.md. |
| V12 accessibility | Source done | No device, screen reader or forced-colors verification. |
| V13 legal acceptance | Merged | `lambda_utils/legal_acceptance.py` used by checkout and customer-profile handlers; 74 pytest tests pass, including tests/python/legal. Not verified live. |
| Master reference | Done here | One page, five reference specimens, SVGs retained, real screenshots. |
| CI release contracts | Done here | CI installs hash-pinned `requirements-ci.txt`, so the four boto3 checks run (source-only, no credentials) and pytest runs. Verified locally with boto3 and no AWS credentials. Newly wired: check_legal_acceptance_contracts.cjs, check_braces_depth_guard.cjs, check_checkout_routes.mjs, check_public_native_links.mjs, check_unified_search_skin.cjs, check_workspace_css_scope.cjs, check_payflow_evidence.py, check_item_process_contracts.py, check_f002_leave_review.py. |
| pytest collection | Fixed | `pytest.ini` `pythonpath = amplify/functions/shared`. |
| Not wired, failing on main | Open | check_green_ledger_ui.mjs (missing tests/green-ledger), check_nano_climate_presentation.mjs, check_nano_climate_refinement.mjs, check_public_qa_revision.mjs (needs openssl), check_backend_retirement.py, check_short_link_hosts.py, check_provider_allowlist.py, check_sinch_service_alerts.py, check_nano_climate_layout.py (needs Chrome). Left out deliberately. |
| Lint | 1 error remains | `src/components/LegalDocument.tsx:276` reads a ref during render (`placeContents`); not a trivial fix. |
| Browser matrix, SEO, device checks | Pending | Only desktop 1100 and mobile 390 LTR/RTL of the specimens were captured. Tablet, foldable, forced colors, keyboard and screen reader not done. |

Historical notes from the earlier audit follow and are superseded by the tracker above.

## Pull request state (checked with the GitHub API)

| PR | Branch | State | Notes |
|---|---|---|---|
| #3104 | feat/orders-table-v13-legal-acceptance | open, not merged | Carries Orders on the shared Table and V13 legal acceptance. 17 files, +1225/-216. |
| #3105 | feat/v8-v12-foundations-design-reference | closed, merged | Present on main as `29dc4a4cc`. Earlier planning notes called it open; it is merged. |
| #3106 | fix/foundation-reference-controls-and-gallery | open, not merged | Not part of this task's work. 16 files, +140/-124. CI failed in `scripts/check_home_palette.mjs` because the checked checkbox/radio border in `src/styles/form-controls.css` changed from `var(--accent)` to `var(--lime)`. |

Items present only on #3104 or #3106 are Pending on main.

## Status table

| Item | Status | Evidence on main |
|---|---|---|
| Skip-link removal | Complete | `grep -rniE "skip-link\|skip to\|skiplink\|skip-to" src` returns one hit, a design-reference checklist string ("Add skip-to-content link") in `src/components/workspace/platform/DesignReference.tsx:622`. No skip-link component or CSS remains. |
| V4/V5 forms and search | Complete (static) | `src/components/PublicSearchControls.tsx`, `PublicSearchDropdown.tsx`, `PublicSelectionControls.tsx`, `SearchClearButton.tsx`, `src/styles/form-controls.css` and `src/components/ui/{Select,DateField,TimeField,DateTimeField,ColorField,FieldFeedback}.tsx` exist. Behaviour not browser-verified. |
| V6 buttons | Complete (static) | Merged in #3101 (`011615287`). `src/components/ui/Button.tsx`, `IconButton.tsx`, `src/styles/button.css`, `public-button-theme.css` exist. |
| V7 contextual feedback / toasts | Partial | Merged in #3102 and #3103. Floating hosts are gone: `src/contexts/ToastContext.tsx` is now an adapter over `ActionNotificationProvider` with no portal or fixed-position host (grep for `createPortal`, `aria-live`, `fixed` in it returns nothing). Migration is staged, not finished: `useToastContext` is still referenced in 42 files under `src`, `useOptionalToastContext` in 2, `usePublicToast` in 1. `PublicToastProvider` still wraps `src/pages/_app.tsx:795`, `AuthShell.tsx:199`, `ws/WsAuthShell.tsx:81`. |
| V8-V12 foundations | Complete (static) | Merged in #3105. `src/components/ui/` has Modal, Popover, Tabs, Table, Pagination, EmptyState, InfoTooltip, KeyboardShortcuts, WorkspaceDataRegion, WorkspaceMetricGrid. Follow-up control fixes exist only on #3106. |
| Design reference folder `docs/design` | Complete | `docs/design/foundation/` has README.md, component-inventory.md, acceptance/ (accessibility, checklist, seo, v13-legal-acceptance, visual), samples/ (5 SVGs), screenshots/README.md, tokens/README.md. Also `docs/design/nano-climate-v11-mockup.html`. Screenshots folder holds a README only. |
| Orders table on shared Table | Pending | On main `src/components/orders/OrdersPage.tsx:530` still renders a raw `<table className="ord-table">`. The migration to `ui/Table` is only in #3104 (also changes `src/components/ui/Table.tsx`, +31 lines). |
| Workspace tables | Partial | `src/components/ui/Table.tsx` (107 lines) exists. `<Table` is used in 5 files under `src` (2 under `src/components/workspace`). Raw `<table` appears in 47 files under `src`, 33 of them under `src/components/workspace`. Most Workspace tables are not migrated. |
| Auth gating vs Orders and checkout | Complete | `OrdersPage.tsx:268` redirects to `/auth?return=/orders/`. `src/components/cart/CartPage.tsx:237` sets `SIGN_IN_PATH = '/auth?return=/checkout/'`. `src/pages/checkout/` has index, status, success. Terms and Privacy stay public. |
| V13 legal acceptance | Pending | On main there is only a decision note, `docs/design/foundation/acceptance/v13-legal-acceptance.md`, stating it is not implemented. No `legalAcceptance` or `LegalAcceptance` code exists in `src` or `amplify`. Implementation (`src/components/LegalAcceptanceStep.tsx`, `src/lib/legalAcceptance.ts`, `src/lib/legalDocuments.ts`, CartPage gate, `tests/python/legal/*`, `scripts/check_legal_acceptance_contracts.cjs`) exists only on #3104. Server-side storage of acceptance is not part of #3104's file list (no amplify changes), so that part remains an open owner decision. |
| SEO files unchanged | Complete | `git diff --stat` for `public/robots.txt`, `src/pages/sitemap.xml.ts`, `src/components/seo` between `3f55b5b5b~12` and HEAD is empty. `public/robots.txt` last changed in `91cf47cf4` (#2569), before the V6-V12 work. No `sitemap` or `robots` file exists under `src/pages`. |
| Retry safeguard, `amplify/infra/release-automation-trigger.py` | Complete | File has a one-retry-per-commit rule (header line 5), a permanent per-revision claim (`claim`, line 58), no retry when a newer job exists or the commit is missing (lines 91, 99), and suppression with an alert for deterministic or unclassified failures (line 106). `git diff` of `amplify/infra` since `011615287~1` is empty. |

## Items only on open PRs

- #3104: Orders on shared Table, V13 legal acceptance step and checkout gate, release-check and contract script updates (`scripts/checkout_release_check.py`, `check_action_ui_contracts.cjs`, `check_public_components_contract.cjs`), tests under `tests/python/legal/`.
- #3106: control and gallery fixes to `form-controls.css`, `public-button-theme.css`, `public-interactions.css`, `Tabs.tsx`, `ConfirmContext.tsx`, `DesignReference.tsx`, `PublicDesignReference.tsx`. Its CI failure is a palette contract mismatch: `scripts/check_home_palette.mjs` expects the checked checkbox/radio border to stay `var(--accent)`. On main, `src/styles/form-controls.css` still uses `var(--lime)` for backgrounds at lines 367 and 388 and `accent-color` at line 533; the palette script was not modified in this audit.

## Not verified

No browser, screenshot, accessibility or deployed-site checks were run. Statuses marked "static" mean the files and wiring exist, not that rendering was confirmed.
