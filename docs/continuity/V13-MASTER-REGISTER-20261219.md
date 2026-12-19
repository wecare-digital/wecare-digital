# V13 master register, 19 Dec 2026

**Section 31.8 is current. Sections 1–31.7 are historical evidence at the indicated revisions.** Status values are verified complete, blocked, awaiting authorization and not run.

## 1. Session and path consolidation

| Item | Verdict | Evidence |
| --- | --- | --- |
| Repo `.kiro/specs` | verified complete | `customer-alerts-sinch` and `green-ledger` (the superseded `sinch-service-alerts` stub was removed), each with requirements, design, tasks. Content not re-audited here. (present) |
| Repo `.kiro/steering` | verified complete | `aws-agent-toolkit.md`, `ci-minimal.md`, `google-attribution-hidden.md` (present) |
| `/projects/.kiro` | verified complete | Directories: cloud-cache, enterprise-management, identities, keys, powers, sandbox-curl, sandbox-state, session-index, session-leases, session-relationships, sessions, settings, web-session, workspace-roots. Contents of identities, keys and web-session were not opened. One session directory exists in `sessions/`; prior Kiro session history is blocked. (present) |
| `/Users/wecare-aws/*`, `/tmp/wd-full` | blocked | Paths do not exist in this sandbox. Local evidence there is blocked. |
| Commits 4608f4ae0e, 4b8edc2 | blocked | Not objects in this clone. PR #3564 merge 885bb3b83 is an ancestor of HEAD. |
| V10 file (75 tables), V9 directive | blocked | Not on disk. The 37-item payment matrix and the V9-32/V9-33 definitions below depend on them. |

## 2. AWS identity and read-only probes (account 775261844268, us-east-1)

| Probe | Verdict | Result |
| --- | --- | --- |
| `sts get-caller-identity` | verified complete | Account 775261844268; principal type assumed-role `KiroAgentSandboxRole` (session name omitted). Role policy not inspected, so least-privilege status is blocked. |
| `secretsmanager list-secrets` (metadata) | verified complete | 19 secrets, see section 5. Values not requested. |
| `lambda get-function-configuration` flag | verified complete | `wecare-checkout` `$LATEST` and alias `live` (v416): `WEBSITE_CUSTOM_CHECKOUT_ENABLED` is unset (None), so Custom Checkout is OFF. |
| Lambda aliases | verified complete | `wecare-checkout`: live 416, short-commerce-rc-off 289, short-commerce-stage 289. `wecare-razorpay-webhook`: live 360. `wecare-razorpay-shipping-info`: live 1. `wecare-razorpay-abandoned-checkout`: live 3. |
| Lambda function count | verified complete | 73 functions listed when written (two pages: 50 + 23). Live count at 19 Dec ~07:15 UTC is 75. (historical by section 18) |
| `amplify list-jobs` (app d22dm4b0jn71jw, branch wecare.digital) | verified complete | 1641 RUNNING (ac83ac985), 1640 SUCCEED (3b886205d, the #3578 merge), 1639 SUCCEED (489708bb5, #3576). 1641 outcome blocked. |
| `cloudwatch describe-alarms` | verified complete | 77 metric alarms when written (50 + 27), 0 composite, 0 in ALARM. Live count at 19 Dec ~07:15 UTC is 82. (historical by section 18) |
| `dynamodb list-tables` | verified complete | 79 tables. Matches the 19 Dec record. |
| `ce get-cost-and-usage` (billing) | blocked | `LimitExceededException: Rate limit exceeded` after retries, twice. Permission is not shown to be denied; retry later. Cost figures remain those in [FINOPS-20261215.md](FINOPS-20261215.md). |

## 3. MCP configuration inventory

File `/projects/.kiro/settings/mcp.json` (names and auth mode only). One server: `tool-server`, URL transport on loopback `http://127.0.0.1:8080/mcp`. No `headers`, `env` or auth keys are present, so auth mode is none (local loopback). No plaintext token found. Finding: none. `permissions.yaml` exists beside it and was not interpreted. The loopback server availability is blocked.

## 4. Provider connectivity register

No provider call was made (no sends, charges, refunds or replays). Connectivity is therefore blocked for every provider; the only evidence is that a credential record exists.

| Provider | Credential record (section 5) | Verdict | Missing dependency |
| --- | --- | --- | --- |
| Razorpay | `wecare/razorpay/api`, `wecare/razorpay-webhook` | blocked | Approved test transaction and owner approval |
| Meta / WhatsApp Business | `wecare/meta-system-user-token`, `wecare/meta/payments` | blocked | Approved test recipient |
| Sinch (RCS, SMS, portal) | `wecare/sinch/rcs`, `wecare/sinch/sms`, `wecare/sinch-portal/*` | blocked | Approved test recipient; SMS egress retired by owner decision (14 Dec) |
| Plivo | `wecare/plivo/api`, `wecare/plivo-answer` | blocked | Approved test call/recipient |
| Google (Ads, Cloud, Maps, SEO OAuth) | `wecare/google/*`, `wecare/google-maps`, `wecare/seo/google-oauth` | blocked | Provider read-only token check not run |
| Bing | `wecare/bing/api` | blocked | Provider check not run |
| GitHub code scanning, Dependabot alerts | n/a | blocked | HTTP 403 on both APIs (TEST-RESULTS.md) |

## 5. Secrets register (names and metadata only)

No secret has `RotationEnabled` true or a `LastRotatedDate`. Rotation is an accepted exception (section 9). Dates are LastChangedDate (UTC).

| Name | Last changed |
| --- | --- |
| wecare/flow-private-key | 2026-02-23 |
| wecare/sinch/rcs | 2026-05-05 |
| wecare/agent-connector-token | 2026-07-20 |
| wecare/bing/api | 2026-09-18 |
| wecare/backup/recovery-passphrase | 2026-09-19 |
| wecare/seo/google-oauth | 2026-09-19 |
| wecare/plivo-answer | 2026-09-19 |
| wecare/meta-system-user-token | 2026-09-30 |
| wecare/razorpay-webhook | 2026-09-30 |
| wecare/plivo/api | 2026-09-30 |
| wecare/razorpay/api | 2026-10-02 |
| wecare/google/ads | 2026-10-03 |
| wecare/google/cloud | 2026-10-03 |
| wecare/otp/pepper | 2026-10-03 |
| wecare/google-maps | 2026-10-14 |
| wecare/meta/payments | 2026-10-15 |
| wecare/sinch-portal/sms-traffic-analyzer | 2026-11-29 |
| wecare/sinch-portal/acl-console | 2026-11-29 |
| wecare/sinch/sms | 2026-11-29 |

## 6. Payment test matrix (37 items)

The 37-item matrix definition is blocked: no file in the repository, `.kiro`, or the task folder lists it (the V9/V10 source files are not on disk). Mapping 37 unnamed items to tests would be fabrication, so no per-item verdict is given. Items stay blocked until the list is supplied.

What exists: payment-related pytest files, all run in FEAT-001 as part of 241 passed on Python 3.11 (CI uses 3.14, so 3.14 is blocked). Each file below is verified complete for the behaviour its tests assert, in mocked, provider-free form only.

| Test file | Tests | Behaviour covered |
| --- | --- | --- |
| tests/python/payments/test_checkout_ui_flag.py | 6 | Flag `true` selects Custom, any other value is Standard, `qa` mode only for the internal QA cart |
| tests/python/payments/test_razorpay_webhook_hardening.py | 20 | Signature check, unsigned and mismatched deliveries, duplicate acknowledgement, storage failure returns 500, secret unavailable |
| tests/python/payments/test_webhook_dedup_concurrency.py | 17 | Lease claim, salvage, stale worker, fail-closed dedup |
| tests/python/payments/test_razorpay_webhook_gaps.py | 9 | Authorized and pending states, late event cannot overwrite captured, provider outage answers 500 |
| tests/python/payments/test_razorpay_abandoned_checkout.py | 7 | Abandoned checkout handling |
| tests/python/payments/test_razorpay_shipping_info.py | 5 | Serviceable PIN, multiple addresses |
| tests/python/payments/test_payment_history_entry_numbers.py | 2 | History entry numbering |
| tests/python/legal/test_checkout_legal_gate.py | 11 | Legal acceptance gate on prepare |
| tests/python/ecommerce/test_website_nonpayment.py, test_website_pickup.py | 12, 8 | Non-payment and pickup flows |

Not covered by any test in this repo and therefore blocked: a live card settlement, refund, capture and replay against Razorpay, signature verification with the live secret, and any Custom Checkout browser journey. These need owner approval (section 10).

## 7. Magic Checkout, Custom Checkout

- Magic Checkout retirement: historical. Owner decision 18 Dec 2026 removed it; Standard Checkout serves all purchases. Old Magic verification item P0-5 is historical, not open.
- Custom Checkout implementation: present in source (`amplify/functions/shared/lambda_utils/ecommerce/checkout_ui.py`, QA canary mode from #3578), tests verified complete (section 6).
- Custom Checkout activation: OFF. Live read-back on 19 Dec shows `WEBSITE_CUSTOM_CHECKOUT_ENABLED` unset on `$LATEST` and on alias `live` (v416) of `wecare-checkout`. Activation (`true` or `qa`) needs owner approval and a controlled QA cart; no activation was made.

## 8. V9-32 and V9-33

- V9-32 (dry-run needs): the item text is blocked on disk. Generic prerequisites from existing records, stated as needs and not as results: a named approved test recipient or card, owner approval, and an exact-SHA deployed release. Verdict blocked.
- V9-33 (device limitation): the item text is blocked. Known limitation from existing records: this sandbox has no physical Android or iOS device, so native device journeys are blocked here. Apple Team ID and Android SHA-256 are still owner-supplied placeholders (SESSION-HANDOFF.md).

## 9. Accepted exceptions (do not reopen; owner decisions)

wecare-user admin without MFA; no account password policy; Sinch RCS signing posture; Security Hub off; Lightsail voice bot; deferred non-root access; credential rotation and revocation; history rewrite; me-south-1 opted out (not a decision). Source: SESSION-HANDOFF.md, BLOCKERS.md. No change made in V13.

## 10. Consolidated approval register

| ID | Approval needed | From | Blocks | Status |
| --- | --- | --- | --- | --- |
| A1 | One controlled live settlement with real card and refund path | Owner | Payment matrix live rows, Custom Checkout activation | awaiting authorization |
| A2 | Set `WEBSITE_CUSTOM_CHECKOUT_ENABLED` to `qa` or `true` | Owner | Custom Checkout journeys | awaiting authorization |
| A3 | Approved staff and customer test accounts and recipients | Owner | Auth, provider and CRM acceptance | blocked |
| A4 | Deploy bulk dispatch and set `BULK_DISPATCH_APPROVED=true` for an approved send test | Owner | Bulk job acceptance | awaiting authorization |
| A5 | Financial recovery of five captures (INR 353.44) (Owner decision (owner, 19 Dec 2026). Recorded unreconciled; records preserved) | None | None | verified complete |
| A6 | `POST /vayulok/environment` spend cap | Owner | Vayulok | awaiting authorization |
| A7 | docs-scraper CVE option (accept, compare, Debian 13) | Owner | Scraper image gate | awaiting authorization |
| A8 | KMS key 95369e23 deletion on 2026-12-25 (cancel before then if wrong) | Owner | None if intended | awaiting authorization |
| A9 | Apple Team ID and Android SHA-256 | Owner | Native app link files | blocked |
| A10 | V10 file (75 tables), V9 directive and 37-item matrix | Owner | Matrix, V9-32, V9-33 | blocked |
| A11 | Billing read access or retry after rate limit | Owner/operator | Cost verification | blocked |
| A12 | GitHub code-scanning and Dependabot read access | Owner | Alert counts | blocked |
| A13 | Lint warning baseline: 225 then, 220 on `129316332` (cap 224) (verified complete for the cap (section 30); owner still to accept the baseline figure) | Owner | Lint baseline claim | verified complete |

## 11. Branch reconciliation, 19 Dec 2026 (base origin/wecare.digital f0180b782)

Method: per-file reverse-apply of each branch patch against origin, then manual review of diverged hunks. Squash merges make `git cherry` report false positives. Nothing was deleted. Deletion of the branches marked MERGED-EQUIVALENT or OBSOLETE is an owner action.

| Branch | Verdict | Evidence |
| --- | --- | --- |
| chore/alarms-docs-20261219 | verified complete | Content landed as #3573 and #3576, later reshaped by #3577 and #3585. Remaining diffs are origin moving on. (MERGED-EQUIVALENT) |
| chore/remove-deleted-alarm-definitions | verified complete | #3577 and #3585. Deleted alarm scripts and the customer-profile change reverse-apply cleanly on origin. (MERGED-EQUIVALENT) |
| chore/v13-master-register-20261219 | verified complete | #3580. BLOCKERS, SESSION-HANDOFF, TEST-RESULTS and V10 hunks present. (MERGED-EQUIVALENT) |
| feat/v13-1-checkout-ui | verified complete | #3583 and #3586. Doc hunks present. The panel and script diverge only because origin continued from them. (MERGED-EQUIVALENT) |
| fix/magic-gaps-a | verified complete | Magic code (`magic_checkout.py`, `test_magic_webhook_gaps.py`) was removed in #3564. The non-Magic parts are on origin already: `claim_event_lease(fail_closed=True)` with real-table tests, and permanent 4xx readback acknowledgement in `_confirmed_provider_payment` (status-based, from #3553). (OBSOLETE) |
| fix/magic-gaps-b | verified complete | Magic checkout variant only; `magic_checkout.py` is absent on origin. (OBSOLETE) |
| fix/magic-gaps-c | verified complete | The unpaid DownloadGrants fix (fe91a3400) was tried on current origin and its 3 plan tests fail: #3552 made `DownloadGrantsTable` a kept commerce table, so grants are never in the delete set. Porting would reverse that decision. `.kiro/specs/razorpay-magic-checkout` is retired. (OBSOLETE) |
| feat/v13-1-checkout-design-20261219 (local, 2cb5373e6) | blocked | Same design as #3583. Ported to `scripts/verify_custom_checkout_adapter.mjs`: single Cancel/Pay row, amount once, no third-party promo text, duplicate Pay click makes one payment, dialog markup has no fixed-width overflow at 320, 360, 390, 768, 1024, 1440, unstyled (17/17 pass against origin source; origin's own script has 9 scenarios). UNIQUE and not ported: panel focus trap and focus restore, `payingRef` duplicate guard, a harness that loads the real shared stylesheets (the overflow check here runs unstyled, so it is a weak check), `--shots` capture, four 360/1440 before and after PNGs (104 KB). Port needs a panel change, so it is a separate decision. (PARTLY PORTED, branch kept) |

Custom Checkout canary matrix (`checkout_ui.py`, read per request, no rebuild):

| `WEBSITE_CUSTOM_CHECKOUT_ENABLED` | Result |
| --- | --- |
| unset, empty, `false`, `True`, ` true`, `1`, anything else | Standard |
| `qa` | Custom only for the exact QA carts (`native:commerce-test-1` / `WCTEST1R26`, quantity 1, or `native:commerce-test-2` / `WCTEST2R26`, any quantity), decided from the server-side cart; other, mixed, malformed or empty carts get Standard |
| `true` | Custom for every website cart (needs explicit owner approval) |

Activation for `qa` (A2): set the variable on `wecare-checkout` through the approved deployment path, publish a version, move `live`. Verify the QA cart returns `checkoutUi: "custom"` and a normal cart returns Standard, then one owner-controlled payment must settle through verify and webhook. Rollback: unset the variable, republish, move `live` back. Order creation, amounts and settlement do not depend on the flag. Readback 19 Dec: `wecare-checkout` live v417 and `wecare-commerce` live v300, same code SHA256, flag unset. Physical iOS and Android devices remain blocked.

## 12. Execution register, refreshed discovery (base 747e7225c)

Read-only refresh. Sources: `git`, `gh api` REST, `aws` list/describe/get calls. No push, deploy, alias change or other mutation was made.

Baseline on branch `autopilot/discovery` (Node v24, Python 3.11 locally; CI uses 3.14):

| Check | Result | Note |
| --- | --- | --- |
| `npm ci` | verified complete | |
| `npm run typecheck` | verified complete | `tsc --noEmit`, no errors |
| `npm run lint` | blocked | 0 errors, 220 warnings on `129316332`, under cap 224; section 30). Earlier result: blocked against the cap. 0 errors, 225 warnings. `LINT_WARNING_CAP` in `scripts/check_pr_contracts.py` is 224, so the cap check would fail by one warning here. Not weakened. Cause of the one-warning gap vs the 224 recorded in #3591 is blocked (local toolchain difference or drift). Supersedes the seven-warning baseline in A13 |
| `python3 scripts/check_pr_contracts.py --plan` | blocked | locally. Self-tests pass. The plan needs a synthetic PR merge commit whose first parent is the base SHA (`HEAD^1`), which a local branch does not have. Passing `origin/wecare.digital` is rejected as not an exact SHA |
| `pytest` (hash-pinned `requirements-ci.txt` in a venv) | verified complete | 266 passed. Earlier V13 record was 241, so 25 tests were added since |

Corrections to the briefed state: no open PRs; one remote branch (`wecare.digital`); no git stashes; no local branches other than `wecare.digital` and this one (the branches in section 11 are not in this clone).

| Item | Status | Evidence | Owner |
| --- | --- | --- | --- |
| PRs #3588 to #3592 | blocked | All merged 19 Dec. Amplify 1648 SUCCEED for 85d18974 (#3592). Job 1649 RUNNING for 747e7225 (#3591). Outcome of 1649 blocked (merged-not-deployed (3592) / deployed-not-verified (earlier)) | Operator |
| Amplify 1641 from section 2 | verified complete | Later jobs 1645 to 1648 SUCCEED | None |
| `wecare-checkout` alias `live` | blocked | Now v418 (section 2 recorded v416, section 11 v417). Flag `WEBSITE_CUSTOM_CHECKOUT_ENABLED` still unset. `short-commerce-rc-off` and `short-commerce-stage` remain v289 (deployed-not-verified) | Owner (A2) |
| CloudWatch alarms in ALARM | verified complete | 0 | None |
| CI on 747e7225 | verified complete | `Push on wecare.digital` and `Auto-merge` runs concluded success | None |
| Closed-unmerged PR #3587 | verified complete | Same work landed as #3583 and #3586 (section 11) | None |
| Closed-unmerged #3556, #3557, #3558 | verified complete | Magic Checkout retired (section 7), section 11 | None |
| Closed-unmerged #3546 | verified complete | Webhook hardening landed via later PRs (tests in section 6) | None |
| Closed-unmerged #3565 | blocked | docs-scraper CVE allowlist; depends on A7 | Owner |
| Closed-unmerged #3522, #3525 | blocked | Action SHA pinning; whether pinning exists on origin was not checked | Operator |
| Closed-unmerged #3524 | blocked | Release retry budget hardening; landing on origin not checked | Operator |
| Closed-unmerged #3516 | blocked | Hilos nav icon change, not checked | Operator |
| Closed-unmerged #3493 | blocked | Dependabot `@capacitor/haptics` 9.0.0 bump; not applied here | Operator |
| `.kiro/specs` (customer-alerts-sinch, green-ledger) | blocked | Present; task completion not audited | Operator |
| Lint cap gap (225 vs 224) | blocked | See baseline table | Operator |
| Billing (Cost Explorer) | blocked | Not retried in this refresh; A11 | Owner/operator |

## 13. Checkout and form verification (branch `autopilot/checkout-forms`, base `autopilot/discovery`)

Method: `npm run build`, then the static `out/` export served locally and driven with Playwright 1.66.1 headless Chromium at widths 320, 360, 390, 768, 1024 and 1440. All API responses were mocked in the browser (customer session, `checkout/status`, `prepare-checkout`). This is desktop browser emulation only. No physical device, no Android or iOS WebView, and no production browser session was tested. No real payment window was opened and no provider call was made. Screenshots and a JSON log are kept outside the repository in `.agents/tasks/task-wecare-autopilot-hardening/evidence/before/` and `.../after/`.

Flow checked: SELECT METHOD (cart Pay screen), PAY, AUTOMATIC VERIFICATION (`/checkout/?a=<attempt>`), RESULT.

| Check | Result | Evidence |
| --- | --- | --- |
| Status states VERIFYING, PENDING, FINALIZING, SUCCESS, UNAVAILABLE render one compact panel with "Please do not pay again" where applicable | verified complete | `status-*-<width>.png`; heading and `data-payment-state` in `log.json` |
| RETRY_ALLOWED with `resumeAvailable` shows Pay only on the same attempt; RETRY_ALLOWED without resume and CANCELLED return to the ordinary cart | verified complete | `status-retry*`, `status-cancelled*` |
| No automatic second charge: page loads only sent `status`, `active-checkout`, `prepare:profile` and `prepare:quote`; never `resume-checkout` or `prepare:prepare` without a click | verified complete | `posts` entries in `log.json` |
| No raw card, CVV, OTP or PIN inputs on checkout, status, auth, contact, request, shop | verified complete | `cardFields` empty in `log.json`; `razorpayCustomCheckout.tsx` (flag off) has only method radios and bank/wallet selects |
| Horizontal overflow at any width | verified complete | none. `overflowX` false for every page and width |
| Retry Pay screen did not match the cart Pay screen: Cancel carried a forward arrow glyph and Cancel/Pay sat side by side on phones, so "Pay ₹500.00" wrapped to two lines at 320 | verified complete | `before/status-retry-320.png` vs `after/status-retry-320.png`; `src/pages/checkout/status.tsx` now uses `glyph={ false }` and stacks `.pay-actions` below 768px like `.cart-actions`; contract in `scripts/check_payment_no_manual_recovery.cjs` |
| Contact page phone and email links are 24 to 26px tall | verified complete | Meets the 24px minimum and falls below the 44px guideline. `page-contact-*` |
| Cart legal line links (Terms, Privacy Policy) are 20px tall | blocked | Inline links in a sentence are exempt from WCAG 2.5.8. `checkout-cart-*` |
| Due-invoice and Request journeys (`CheckoutDue`, `/orders/request/`) | blocked | beyond the signed-in empty state; they need a real order and invoice. `page-orders-request-*` |
| `npm run qa:public-design` (default `all` scope) | blocked, pre-existing | The fixture copies a fixed list of 31 files; 14 imports are missing from it (for example `lib/iconGlyphs`, `hooks/useOverlay`, `ui/Checkbox`, `design-tokens.generated.ts`), so `next build` in the fixture fails. Failed the same way before any edit. `PUBLIC_DESIGN_SCOPE=master` passes. Not fixed here |
| `npm run lint` after a build | 2 errors from `public/vendor/mattercount-ocr/` (gitignored build output, `window.prompt` rule); 225 warnings unchanged | With that directory ignored: 0 errors, 225 warnings |

Form inventory (files containing raw `<input>`, `<select>` or `<textarea>`):

| Surface | Raw-control files | Notes |
| --- | --- | --- |
| Dashboard and admin (`src/pages/workspace`, `src/components/workspace`, `src/components/ws`) | 59 | Largest group |
| Mattercount tools (`src/components/mattercount`) | 19 | Has its own `FormFields.tsx` |
| Public task forms (orders, cart, public, auth, checkout profile, address) | 11 | `DropDocsUploadJourney`, `OrderActionsMenu`, `OrderServiceForm`, `RequestApplication`, `SubmitRequestForm`, `WebsiteNonpaymentJourney`, `AppointmentPlanner`, `PublicControlShelf`, `auth.tsx`, `CheckoutProfile`, `AddressFields` |
| WhatsApp Flow preview (`src/components/wa`) | 1 | `flow.tsx` |
| WebViews | Same code | Capacitor apps load the same `out/` export (`webDir: 'out'`), so they share these forms; not tested on a device |

Shared-primitive consolidation candidates (reported, not changed, because each touches payment, consent or admin behaviour):

- Raw `<select>` that could use `src/components/ui/Select.tsx`: `orders/RequestApplication.tsx`, `lib/razorpayCustomCheckout.tsx`, `workspace/customers/ConsentPanel.tsx`, `workspace/pay/ItemPaymentProcess.tsx`, `workspace/pay/UnifiedPaymentWorkspace.tsx`, `workspace/service/RequestWorkspace.tsx`, `workspace/whatsapp/ctwa-ads.tsx`, `pages/workspace/engage/inbox/index.tsx`.
- Raw checkboxes that could use `src/components/ui/Checkbox.tsx`: `WorkspaceShell.tsx`, `workspace/channels/Sms.tsx`, `ws/WsNotionTheme.tsx`.
- `mattercount/FormFields.tsx` duplicates field and feedback styling that `ui/FieldFeedback.tsx` already provides.

## 14. Reconciled baseline, 19 Dec 2026 ~06:00 UTC (supersedes the live values in sections 2 and 7)
Read-only probes, account 775261844268, us-east-1. GitHub HEAD, deployed code and runtime behavior are recorded separately.
| Item | Verdict | Evidence |
| --- | --- | --- |
| GitHub HEAD | verified complete | `0450d641c` (#3622, merged by the auto-merge workflow). 0 open PRs. One remote branch, `wecare.digital`. PR #3622 (repair planning without a cap) passed Public release regression checks and CodeQL before merge. It changes only `.github/workflows/auto-merge.yml`. |
| Amplify | blocked | #1666 SUCCEED on `54bbe16d2` (the #3621 merge), ended 05:03:57. #1667 on `0450d641c` was RUNNING at 06:02 (workflow-only change, no runtime effect expected). (verified complete for #1666, blocked for #1667) |
| Lambda `wecare-checkout` | verified complete | alias `live` = v421. Package hash `xLilZm7twQLHBoMN0CmxUs6ORtPgd/RyUYAIQZKkFzQ=`. |
| Lambda `wecare-commerce` | verified complete | alias `live` = v304. Same package hash as checkout, so the parity contract holds. |
| Lambda `wecare-customer-profile` | verified complete | alias `live` = v126, hash `fsVes5LCQGVpXOL2qX1vWh5PKDwkLQxrR38+eW6ck8c=`, no routing split. Downloaded package contains `ACCEPTANCE_METHODS = {"pay-click","checkbox"}` and `validate_acceptance_method`. Order: backend #3619 merged 04:32:01, v126 modified 04:40:43, frontend #3621 merged 04:58:05, Amplify #1666 done 05:03:57. |
| `WEBSITE_CUSTOM_CHECKOUT_ENABLED` | verified complete | Not set on `live` of checkout, commerce or customer-profile, so every cart is Standard. No change made. (off) |
| API Gateway | verified complete | `wecare-digital-api` (zllr9lrg7j), stage `prod`, deployment `k31g1b`, throttle 100 rps / burst 200. Every Lambda integration returned (73 integration records) targets a `:live` alias. `wecare-customer-web-auth` (rcjr7v32bd), stage `$default`, throttle 10 / 20. No REST APIs. |
| Public site | verified complete | `/` and `/checkout` return HTTP 200. No payment or browser journey was run. |
| Local worktrees | verified complete | wt-audit, wt-checkout, wt-forms, wt-repair: no commits ahead of origin, clean trees, no stashes. The other agent's `guard/stale-revert-20261219` branch and an untracked `scripts/check_stale_revert.py` were left untouched. |
| Kiro conflict repair, unit level | verified complete | `scripts/test_auto_merge_repair.py`: 18 passed (local Python 3.14). |
| Kiro conflict repair, live agent | blocked | Local `kiro-cli` 2.36.0 is not logged in. The workflow pins CLI 3.13.0 with the `KIRO_API_KEY` repo secret (present). No live conflict run is recorded. A live test needs a base commit and a conflicting PR on the protected repo, which auto-merge would then land in production. Needs owner go-ahead (A14). |
| Still not run in this pass | blocked | Full test suite, lint count against the cap of 224, browser viewport tests, native WebView tests, Cost Explorer comparison, backup and restore checks, repository file inventory, form audit. |
| A14 | awaiting authorization | Owner approval for a live Kiro repair test using a throwaway docs-only conflict that lands two small commits on `wecare.digital`. |

## 15. Release efficiency (branch `fix/release-efficiency`, base `54bbe16d2`)

Why job 1663 updated 47 non-payment and nine payment packages: `deploy_all_lambdas.build_zip` copied every file of `amplify/functions/shared/lambda_utils` (230 modules) into every package that is not `standalone`. The skip test compares `CodeSha256` (sha256 of the zip), so any edit under `shared/lambda_utils` changed all 56 non-standalone zips even when a package imports 10 of the 230 modules. Replaying the last six commits that touched `amplify/functions/shared` with the old and new packager (offline, no AWS):

| Commit | Non-payment packages changed, before | after | Payment packages changed |
| --- | --- | --- | --- |
| a63d4da0 remove standalone Terms step | 47 | 4 | 8 |
| a5b0a6c8 provider-confirmed retry | 47 | 3 | 8 |
| 85d18974 automatic payment verification | 47 | 0 | 8 |
| 4c81e2f6 stop resuming Magic-era orders | 47 | 1 | 8 |
| 3b886205 Custom Checkout QA canary | 47 | 0 | 8 |
| 359ce78b amountPaise as a number | 47 | 3 | 8 |

Change (`scripts/deploy_all_lambdas.py`, `shared_closure`): a package now ships the lambda_utils modules its code can import, found by walking every import (lazy imports inside functions included) from the package files through lambda_utils, with parent packages kept. `static_knowledge_base.py` ships only when imported (`wecare-faq-handler`). Any dynamic import (`importlib`, `__import__`, a `"lambda_utils.x"` string) or unparseable file keeps the whole tree. A real shared dependency still fans out: editing `lambda_utils/response.py` changes every non-standalone package.

Preserved: the nine payment functions and `wecare-inbound-whatsapp` (a short-commerce receiver that `check_short_commerce_packages.py` pins byte for byte) still ship the whole tree and still release together under the preflight, watch and rollback in `auto_release.py`. Payment zips therefore still change on any shared edit. Expected first-release effect: because package contents shrink once, the first release after this merges updates the non-payment fleet one time (new hashes) and nothing after that for unrelated shared edits. That release needs the owner's deployment-lock approval.

Failed builds a7adfb38 and c2c9e7e8:

- Gate rate limit: already handled by #3609 (merged after both builds). The gate waits for GitHub's reset header up to 300 s in CodeBuild, then proves protected-branch ancestry over Git; failed, pending or missing evidence still blocks. A scoped Actions-read token (`WECARE_GITHUB_ACTIONS_READ_TOKEN`) is still not configured, which is an owner action.
- Sticky `rc=1` (`amplify/infra/release-automation.json` buildspec): round 1 failure set `rc=1` and later successful rounds never cleared it, so c2c9e7e8 ended FAILED although rounds 2 and 3 released cleanly. Each round now sets `rc` from its own result; a newer exact commit that releases cleanly carries every older change, and the last round decides the build status. A failed final round, or a repeat of the same commit after a failure, still fails the build. The CloudFormation stack needs an owner-approved update to apply the new buildspec.

Tests: `scripts/test_release_package_scope.py` (closure rules, payment group whole, unrelated edit changes no non-payment package, shared edit still fans out, every package still validates, buildspec loop exit codes run in bash). All fail when the two source changes are reverted.

## 16. Security, FinOps and repair audit (branch `chore/security-finops-audit`, base `origin/wecare.digital` 54bbe16d2)

Read-only AWS (account 775261844268). Full detail: `docs/audit/2026-12-security-finops-repair-audit.md`; root key plan: `docs/runbooks/ROOT-ACCESS-KEY-RETIREMENT.md`.

| Sub-priority | Status | Evidence |
| --- | --- | --- |
| P1 root access key | awaiting authorization | Credential report: key active, last used 2026-12-19 via `aws-mcp`. CloudTrail: 310 root-key events in 3 days including Lambda deploy calls (verified complete dependency; retirement awaiting authorization) |
| P1 IAM users and MFA | awaiting authorization | 4 users: `wecare-admin` admin key idle 72 days, `wecare-user` dormant admin, `wecare-xacct-reader` empty, `asterisk-ivr-service` key 65 days. Root MFA on (verified complete; awaiting authorization) |
| P1 secrets | awaiting authorization | 20 active in us-east-1 (plus 1 scheduled for deletion), 0 rotation enabled, 3 with exposure tags. `scripts/secrets_rotation_report.py` added (verified complete inventory; rotation awaiting authorization) |
| P4 FinOps | blocked | Budgets $243.07 and $120.49 actual. 51 CodeBuild builds on 18 Dec. All 93 log groups have retention (blocked; Cost Explorer blocked (retryable)) |
| P5 repair | verified complete | PR #3615 comments show plan, marker, isolated agent, CI, closed unmerged. `ESCALATE` widened for supply-chain and infra files, tests added (verified complete; gap FIXED) |
| P5 hygiene | awaiting authorization | Two merged autopilot branches deletable on approval; 102 zero-reference scripts listed, none deleted (verified complete listing; awaiting authorization) |

## 17. Continuation pass, 19 Dec 2026 ~07:00 UTC (supersedes the "blocked" rows in section 14 where stated)
Account 775261844268, us-east-1, read-only except the GitHub test PRs named below. GitHub HEAD, tested code, deployed code and runtime are listed separately.
| Item | Verdict | Evidence |
| --- | --- | --- |
| GitHub HEAD at pass start | verified complete | `6e08b9233` (#3625). Amplify #1667 SUCCEED on `0450d641c`; #1668 RUNNING on `e88ee7d18`; #1669 PENDING on `6e08b9233`. Other sessions merge continuously, so this row is a snapshot. |
| Lambda release chain | verified complete | checkout `live` = v421 and commerce `live` = v304, both CodeSha256 `xLilZm7twQLHBoMN0CmxUs6ORtPgd/RyUYAIQZKkFzQ=` (parity holds). customer-profile `live` = v126, hash `fsVes5LCQGVpXOL2qX1vWh5PKDwkLQxrR38+eW6ck8c=`; its downloaded package contains `pay-click` in `lambda_utils/legal_acceptance.py`. The live `/checkout/` chunk `06bep2f4gyhun.js` contains `pay-click`, so frontend and backend agree. No routing config on any alias. |
| `WEBSITE_CUSTOM_CHECKOUT_ENABLED` | verified complete | Not present in the environment of checkout `live` (v421). Not enabled by this pass. (off) |
| Persisted `pay-click` acceptance records | blocked | No customer acceptance row was read. Needs a real paid journey or an owner-approved read of the acceptance table. |
| Kiro conflict repair, live agent | verified complete | Earlier: #3615 (agent repair pushed `b565b362b`, CI ran, closed unmerged). This pass, run 50455505109 / 50456332332 on real PR #3646 (`flight-merchant-errors`): attempt markers written at 06:42:20, 06:44:29 and 06:48:56 (three durable attempts), agent runner and push runner separate, and the push job failed closed with `VERIFY FAILED: src/components/FlightSearch.tsx: conflict markers remain` (agent left markers; nothing pushed). After attempt 3 the planner escalated at 06:52:28 ("3 corrective attempts already made"). In the same planning pass it escalated #3650 (protected path `scripts/check_form_consolidation.mjs`) and test PR #3652 (protected path `.github/workflows/auto-merge.yml`) without an agent run, so the exhausted PR did not starve the later candidates. #3652 was closed unmerged and its branch deleted. Untested live: stale-head skip, push race rejection, agent timeout. Those stay covered by `scripts/test_auto_merge_repair.py` (passes) and the workflow's `live == HEAD_SHA` check. (observed, not injected) |
| Local CLI | blocked | Local `kiro-cli` 2.36.0 is not logged in; CI pins 3.13.0 with `KIRO_API_KEY`. A local agent run was not possible and was not attempted. (NOTE) |
| Preserved local work | verified complete | Patches and bundles in `~/wecare-preserved/20261219/` (forms bundles, uncommitted forms patch, uncommitted checkout patch, main-checkout diff, branches bundle). Integrated: forms remainder as #3638 (merged), custom checkout canonical Select, no branding image and one Cancel/Pay row as #3639 (merged). #3651 closed as a no-op (identical to base after #3630 and #3638). Main checkout commit `6300f31dc` (first form of the retry fix) conflicts with current main in 3 files; superseded by #3595 and #3648, kept only in the bundle. |
| Custom checkout browser test | verified complete | `scripts/verify_custom_checkout_adapter.mjs`: 24/24 in Chromium including styled Cancel/Pay same-row and no overflow at 320, 360, 390, 768, 1024 and 1440 px, and Escape closes an open Bank list without cancelling checkout. Other viewports of the live cart and status pages: not run this pass. |
| Release contracts, current head | verified complete | `scripts/check_release_contracts.py` exit 0 on `32afecdd3` after `npm ci` and the postinstall guards. `tsc --noEmit` clean. ESLint 220 warnings, 0 errors (cap 224). Full pytest passes with `PYTHONPATH=amplify/functions/shared`. `scripts/test_auto_merge_repair.py` passes. |
| Cost Explorer (gross, credits and refunds excluded) | verified complete | 1-18 Nov $140.42 (Kiro $111.15, Amplify $10.20); 1-18 Dec $236.60 (Kiro $116.13, Amplify $40.94, Business Support+ $26.10, CodeBuild $21.43). Full Oct $164.27, full Nov $251.05. No saving is realized. Observed driver: Amplify and CodeBuild grow with merge count (dozens of merges a day from parallel sessions). Opportunity, not a saving: batching small merges. Estimate not computed. |
| Native device and WebView tests | not run | No authorized device or simulator access in this session. Not counted as passed. |
| Backup and restore readiness | blocked | Last verified 18-19 Dec 2026 (see earlier sections). Not re-run. (blocked this pass) |
| Repository cleanup | blocked | Passes 1-6 recorded in `CLEANUP-STATUS.md`; pass 6 landed as #3645. No further deletion in this pass. (IN PROGRESS) |
| Owner holds | verified complete | Deployment lock, A14 and the other approvals in section 10 were not acted on. No AWS write was made. (RESPECTED) |
## 18. Release chain trace and corrected live counts, 19 Dec 2026 ~07:15-07:25 UTC
Account 775261844268, us-east-1 only, read-only AWS (no write, no secret value read, no deploy). Production was read with non-mutating GETs. Times are UTC unless marked IST (UTC+5:30).

### 18.1 Chain for the head at pass start and the two merges before it
| Step | Evidence |
| --- | --- |
| Merge SHAs (first-parent order) | `b40343253` #3666 (travel observability, 06:58:58) then `879af31c8` #3667 (checkout retry row, merged 07:03:20) then `2e0e9b6ae` #3646 (flight merchant errors, 07:04:53) then `48df4f508` #3664 (click beacon, 07:07:05, head at pass start). All merged by the auto-merge workflow. By the time of the last check the head had moved on to `9e533c636` (#3669); other sessions merge continuously. |
| PR CI before merge | #3667 head `bba611b88`, #3646 head `05bf364bd`, #3664 head `b61c35445`: Public release regression checks, CodeQL, Analyze (actions, javascript-typescript, python) all SUCCESS on each. |
| CI on the merge commit | `879af31c8` and `2e0e9b6ae`: Merge verified PRs and all three Analyze jobs SUCCESS; Push run 50457648537 and 50457786423 SUCCESS. `48df4f508`: Push run 50457993403 and the Analyze jobs were still in progress at first read; Merge verified PRs SUCCESS. |
| Amplify (app d22dm4b0jn71jw, branch wecare.digital) | Job 1678 SUCCEED on `b40343253` (12:32:40 to 12:38:12 IST). Job 1679 on `48df4f508` ran 12:38:12 to 12:44:09 IST and SUCCEEDED (`jobId` 1679, `commitId` `48df4f508530313b30935debda77d73e3d2d9751`); job 1680 on `9e533c636` was RUNNING at the last read. **No job exists for `879af31c8` or `2e0e9b6ae`.** Amplify builds the newest commit when a build slot frees, so those two merges ship inside 1679 with `48df4f508`. This is coalescing, not a failure. |
| CodeBuild `wecare-release-automation` | Triggered by the Amplify SUCCEED event: `RELEASE_SHA` is the commit of the job that just ended, `RELEASE_REASON` is `amplify job N`. Build `482157f9` (RELEASE_SHA `b40343253`, reason `amplify job 1678`) SUCCEEDED 12:38:12 to 12:39:36 IST. Phases all SUCCEEDED (PROVISIONING 5 s, INSTALL 22 s, BUILD 52 s). Log: zip fleet 51 functions `updated=0 unchanged=51`, payment set `unchanged=9`, "Everything is current; nothing deployed." Previous build `2fd8b075` (RELEASE_SHA `9b67eb0ab`, job 1677) SUCCEEDED, same outcome. Build `1e069610` (RELEASE_SHA `48df4f508`, reason `amplify job 1679`) SUCCEEDED 12:44:11 to 12:45:28 IST with the same result: fleet `updated=0 unchanged=51`, payment set `unchanged=9`, "Everything is current; nothing deployed." |
| Functions the three merges changed | #3667, #3646 and #3664 touch only `src/` and `scripts/` (frontend). They change no Lambda, so no Lambda hash moved for them. #3666 changed `amplify/functions/core/travel-flights/handler.py` and `scripts/deploy_travel_flights.py`. |
| `wecare-travel-flights` | Not in the release-automation fleet. It was deployed by `scripts/deploy_travel_flights.py` (LastModified 06:59:28, 30 s after #3666 merged, so before Amplify 1678 or the release build ran). `$LATEST` CodeSha256 `LE06JsYVY5fyv9M0/HjZfFQMZdPRzV/u8AFS/pkBQjo=`; alias `live` = v16 with the same hash. API Gateway stage `prod` moved to deployment `4sgut5` at 06:59:36 (8 s later), the route set including `POST /travel/click`. |
| Lambda `live` vs `$LATEST` (all functions) | 75 functions. 70 have a `live` alias and all 70 have the same CodeSha256 on `live` and `$LATEST`; 0 mismatches. 5 have no `live` alias: `wecare-arogya-booking` (CloudFormation-managed), `wecare-release-automation-trigger`, `wecare-get-miss-redirect`, `wecare-log-retention-enforcer`, `wecare-partner-token-refresh`. |
| Checkout and commerce | `wecare-checkout` `live` = v422 and `wecare-commerce` `live` = v305. Both have CodeSha256 `rhHhvJrjE7CYGFPZy3lND5DuKVSt37dRdT8TxbDR9Cc=` on `live` and on `$LATEST` (parity between the two holds; matches the release build candidate hashes). `WEBSITE_CUSTOM_CHECKOUT_ENABLED` is absent from the environment of `$LATEST` and of `live` on both, so Custom Checkout is OFF. Not changed. |
| API Gateway | `wecare-digital-api` (zllr9lrg7j), stage `prod`, deployment `4sgut5` (06:59:36, auto-deploy on), status deployed. It replaced `k31g1b` named in section 14. |
| Production behaviour | `GET https://wecare.digital/` and `/checkout/` return 200 from S3 behind CloudFront (`cache-control: public, max-age=0, must-revalidate, s-maxage=31536000`). Both objects have `last-modified: Sat, 19 Dec 2026 07:07:58 GMT`, which is the end of Amplify job 1678 (07:08:12). So production served the 1678 build (`b40343253`), not yet 1679. The Next.js `buildId` is random (`02gSUVE0jrk5kHzTmtgmx`) and no commit marker is exposed. Behaviour check: at 07:11 no chunk of `/elsewhere/flight/` contained `/travel/click`, the string added by #3664 (1679 not yet served). At 07:16 `/checkout/` had `last-modified` 07:13:56 GMT and chunk `/_next/static/chunks/0fr5uctx7vg4n.js` of `/elsewhere/flight/` contained `/travel/click`, so 1679 (with #3667 and #3646 inside it) was serving production. `/pricing/`, `/travel/` and `/flights/` return 404 (not pages; the site pages are in `config/public-pages.json`). `GET /api/travel/nearest-airports` without a token returns 403. No payment or POST request was made. |

### 18.2 Lag and mismatch notes
| Item | Finding |
| --- | --- |
| Frontend lag | Expected: Amplify takes about 5 to 6 minutes per job, and each merge lands every 1 to 5 minutes, so the served build trails the GitHub head by one to two merges. |
| Skipped Amplify jobs | `879af31c8` and `2e0e9b6ae` never had their own job. Their code is in 1679. Nothing is missing, but a per-merge audit trail from merge to job does not exist for them. |
| Release build is one job behind | The CodeBuild release for a commit starts only after that commit's Amplify job succeeds, so Lambda release trails the frontend by the job duration. |
| Out-of-band Lambda deploy | `wecare-travel-flights` and its API routes are deployed by hand with `deploy_travel_flights.py`. The release automation does not cover it. Live matches the repo head for that handler only as far as the hash equals `$LATEST`; the built package was not rebuilt and compared in this pass. |
| Failures | None found in the three merges, the Amplify jobs 1672 to 1678 or the last 8 release builds. |

### 18.3 Corrected live counts (read at ~07:15 UTC)
| Item | Earlier value in this register | Live value | How read |
| --- | --- | --- | --- |
| API routes on zllr9lrg7j | 359 | **365** (364 with gateway auth NONE, 1 JWT: `POST /mattercount/v1`) | `apigatewayv2 get-routes` (365 unique route keys). The 6 extra are `/travel/*` routes. |
| CloudWatch metric alarms | 77 and 78 | **82** (0 composite, 0 in ALARM, all OK) | `describe-alarms` (82 unique names). Includes `wecare-travel-global-cap-80pct`, `-lambda-errors`, `-lambda-throttles`, `-upstream-5xx-rate`. |
| DynamoDB tables | 79 | **79** (unchanged) | `dynamodb list-tables` |
| Lambda functions | 73 and 74 | **75** | `lambda list-functions`, 75 unique names. |
The figures in the request (359 routes, 78 alarms, 74 Lambdas) were checked live and are lower than what exists now. Only the DynamoDB count matches. The 74 IAM roles row in the audit section was not re-read.

### 18.4 FinOps, gross, 1 to 19 Dec 2026 (Cost Explorer, UnblendedCost, Credit and Refund record types excluded)
Total **$243.07**. Kiro $122.58, AWS Amplify $40.94, AWS Business Support+ $26.10, CodeBuild $21.43, CloudWatch $5.40, Secrets Manager $4.61, S3 $4.57. Net of credits the same period reads about $0.00. These figures re-confirm the earlier audit row (243.07) now that Cost Explorer responds. No saving is realized by this pass.

### 18.5 `wecare-arogya-booking` access model
- The public function URL has `AuthType NONE` (`https://udjoxscuuvmn6lz2j535atwmnu0xdmjo.lambda-url.us-east-1.on.aws/`, CORS origin `https://wecare.digital`). The resource policy has the two statements AWS requires for a NONE URL (`lambda:InvokeFunctionUrl` for `*` with `FunctionUrlAuthType = NONE`, and `lambda:InvokeFunction` with `InvokedViaFunctionUrl = true`).
- Authentication is in the handler (`amplify/functions/ecommerce/arogya-booking/handler.py`, lines 50 to 58): any method other than POST returns 405; every POST calls `require_customer(event)` and returns 401 without a valid customer JWT, and 403 when the WhatsApp number is not verified, before the body is parsed.
- Operator reads (`listAssistanceRequests`, `getAssistanceRequest`, lines 37 to 49) run only when the event has no `requestContext`. A Function URL event always has one, so these actions are reachable only by a native IAM `lambda:Invoke`, not through the URL.
- This is an accepted pattern (the gateway layer shows NONE, enforcement is in code). The deployed package hash is `BT0+tu3AZKTQENTYcohdKLwYSExCO3kNvJ5MKzeaK2A=`; it was not rebuilt from the repo and compared here.

### 18.6 Post-merge verification of this PR
Recorded in the PR description and the hand-off message, because this file cannot name its own merge commit before it exists.

### 17a. Follow-up evidence, 19 Dec 2026 ~08:00 UTC
| Item | Verdict | Evidence |
| --- | --- | --- |
| Amplify | verified complete | Jobs 1682-1685 SUCCEED (1685 on `57098fb8a`, ended 07:57:52); 1686 RUNNING on `7c1342511`. |
| Persisted legal acceptance | blocked | Aggregate-only scan of `stack-wecare-digital-ContactsTable` (5 items): 1 row carries `legalAcceptance`, accepted 2026-12-18 13:37:41 UTC, before the `pay-click` frontend went live (Amplify #1666 ended 2026-12-19 05:03:57), so it has no `acceptanceMethod` (legacy shape by design). No record written after the deploy exists yet, so a persisted `pay-click` value is still blocked. It needs a real customer click; none was fabricated. |
| Live browser sweep | verified complete | Chromium against production: `/`, `/checkout/`, `/shop/`, `/contact/`, `/elsewhere/flight/`, `/checkout/status/` at 320, 360, 390, 768, 1024 and 1440 px: 36 page loads, HTTP 200, no horizontal overflow, no page errors. One `/contact/` load at 390 px timed out waiting for network idle and passed three retries. The side-by-side Cancel/Pay row on a live retry state was not exercised (needs a real failed payment). (verified complete for load and overflow) |

## 19. Release chain, integrated tests and CI fixes, 19 Dec 2026 ~08:30-09:00 UTC
Read-only run. No push, deploy or AWS write. Account 775261844268, us-east-1.

### 19.1 Release chain (read 08:30 to 08:33 UTC)
| Link | Verdict | Evidence |
| --- | --- | --- |
| CI on head `8d5376b72` | verified complete | Push run 50465047013 success; Merge verified PRs and the three Analyze jobs success. |
| Amplify `d22dm4b0jn71jw` | verified complete | Job 1688 (`58bec60fc`) SUCCEED 08:21 to 08:27. Head job 1689 (`8d5376b72`) was still RUNNING at read time and 1690 PENDING. (verified complete for job 1688) |
| CodeBuild `wecare-release-automation` | verified complete | Build `bef4eb63-9794-4e3c-bf0f-d10262a8f2e2` SUCCEEDED for amplify job 1688. Zip fleet 51 unchanged, payment set 9 unchanged, nothing deployed. (verified complete for `58bec60`) |
| checkout and commerce | verified complete | `wecare-checkout` live v422 and `wecare-commerce` live v305 (one version above earlier notes) share hash `rhHhvJrj...9Cc=`, equal to `$LATEST`. |
| customer-profile (#3619) | verified complete | live v127, package hash matches `$LATEST`. The package accepts `pay-click` and `checkbox` (`lambda_utils/legal_acceptance.py:46`). Not invoked. |
| Custom Checkout flag | verified complete | `WEBSITE_CUSTOM_CHECKOUT_ENABLED` is absent on `wecare-checkout` live and `$LATEST` (feature OFF). |
| API Gateway `zllr9lrg7j` | verified complete | All 365 route integrations end in `:live`. Checkout routes go through `wecare-commerce:live`. |
| Production pages | verified complete | `/`, `/checkout/`, `/contact/`, `/auth/` return 200 with Last-Modified 08:26:49 GMT (job 1688). CORS preflight on `/customer/profile` returns 200. |

Gap: head `8d5376b72` was not yet built at read time. The chain for `58bec60` is complete and consistent.

### 19.2 Integrated tests (base `027a8e35f`, includes #3683)
| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm run lint` (cap unchanged) | exit 0, 0 errors, 220 warnings |
| `npm run build` (with fix branch) | exit 0, sitemap 1470 urls, 0 failures |
| `scripts/check_release_contracts.py` | exit 0 with venv `wc-venv`; exit 1 with system python (no boto3) |
| `pytest tests/python` | exit 0 |
| `pytest scripts/test_*.py` | 1 failure on base, 0 with fix branch (see below) |
| Payment and checkout checks (`check_payment_no_manual_recovery.cjs`, `check_checkout_acceptance_contracts.cjs`, invoice summary, profile layout, routes) | exit 0 each |
| `npm run qa:public-design` | exit 0 |
| Browser pass, signed out, API aborted, 0 POSTs | `/checkout/` empty and with a cart item at 320, 360, 390, 768, 1024, 1440: 200, no overflow, no page errors. `/cart/` is 404 because the repo has no such page; the cart is covered through `/checkout/`. |

Real failure: `test_bulk_create_queue_failure` leaves `create._eligible_recipients` stubbed, and `test_bulk_scheduling_and_duplicate_recipient_guard` then runs against the stub under pytest file order. The fix saves and restores the real function in the scheduling test (+4 lines in `scripts/test_bulk_job_model.py`). No test, lint or guard was weakened.

### 19.3 Local branches (unpushed, awaiting owner PR review)
| Branch | SHA | Content |
| --- | --- | --- |
| `fix/bulk-test-order-isolation` | `d97f2d973` | Test isolation fix above. |
| `fix/ci-base-moved-rerun` | `dfdfc4ea5` | Exact-merge guard unchanged. A moved base now fails with a `base moved:` annotation, and `auto-merge.yml` closes and reopens the PR (newest check run only, max 3 reopens per head) to get a fresh merge commit (a rerun would reuse the stale ref). |
| `fix/auto-merge-release-infra-manual` | `55adcacde` | Manual-merge regex adds `amplify/infra/`, `amplify.yml`, `buildspec*.y(a)ml` and the release and deploy scripts. |

The two `.github` branches change workflows, so they are manual-merge. They merge cleanly with each other. Their tests pass (39 and 36 in `test_auto_merge_repair.py` plus `test_pr_lint_cap.py`) and `check_release_contracts.py` returns 0.

### 19.4 Not run
- QA sign-in flows and authenticated checkout.
- Native simulators and device tests.
- Kiro credential (live planner run).
- Checkout payment status panels for CANCELLED and RETRY_ALLOWED (#3686) were not exercised in the browser pass here. They were covered by `verify_payment_status_behaviour.mjs` in section 14.
## 20. Live Kiro repair, baseline correction and branch reconciliation, 19 Dec 2026 ~09:10 UTC
Read-only except this PR. Account 775261844268, us-east-1. The briefed baseline (HEAD `54bbe16d2`, 0 open PRs, 1 branch) was stale: at read time HEAD was `750ec8bcd` (#3696), PR #3699 was open and 3 remote branches existed (`wecare.digital`, `fix/codeql-clear-text-logging-2`, `travel/pr6-dates`).
| Item | Verdict | Evidence |
| --- | --- | --- |
| Kiro conflict repair, injected live test | verified complete | Owner-authorized docs-only PRs #3698 (A) and #3696 (B) both appended to `docs/continuity/CLEANUP-STATUS.md`. A merged first (`8cfe53d57`); B then conflicted. Auto-merge commented "attempt 1 of 3" (marker `auto-repair:7a901d8cca8e8fac attempt=1`), the agent runner resolved it, and github-actions[bot] pushed a normal merge commit `84919c9c1` (parent `c3c04b83c` and base; no force push) changing one file. Required CI ran on the repaired head and B merged as `750ec8bcd`. Both lines were kept. |
| Kiro repair, failure paths | verified complete | Real PR #3646: three durable attempt markers, push job failed closed on remaining conflict markers, planner escalated after attempt 3. Protected-path, stale-head and guard behaviour: 28 and 39 unit tests (#3655, #3659); not injected live. (observed earlier, section 17) |
| Test lines | verified complete | The two "Live repair test" lines in `CLEANUP-STATUS.md`. (Removed by this PR) |
| Local branches | verified complete | Every local branch in both clones is bundled in `~/wecare-preserved/branches-*-20261219.bundle`. By diff-apply test against origin, 10 branches are fully landed; the rest are superseded by differently-shaped merged work (checkout, forms, release gate) or belong to the separate travel flight programme (`travel/*`, `flight-share-whatsapp`, `feat/flight-live-search`, `pr12a`), which another session owns. Nothing deleted. (preserved) |
| Not done | awaiting authorization | Native device and WebView tests (not run, no device). Persisted `pay-click` record (needs a real paid journey or owner-approved table read). Admin form remainder. A15-A19 AWS changes under the deployment lock. (blocked / awaiting authorization) |
## 21. Final gates and release chain, 19 Dec 2026 ~09:30 UTC
Read-only except this PR. Gates run on `22f2d561e` (macOS, Python venv from requirements-ci.txt). Chain read against head `03fa0ffa4`, which was still building, so it is a snapshot.
| Item | Verdict | Evidence |
| --- | --- | --- |
| `tsc --noEmit` | verified complete | exit 0 |
| `eslint .` | verified complete | 0 errors, 220 warnings, cap 224 unchanged |
| `scripts/check_release_contracts.py` | verified complete | exit 0 |
| `pytest tests/python` | verified complete | exit 0 |
| `pytest scripts/test_*.py` | verified complete | 2 failures in `test_release_package_scope.py`, both local-only: `test_plain_string_secret` expects `child: 12` but BSD `wc` pads (`child:       12`); `test_round_loop_exit_code_in_bash` fails under macOS bash 3.2 (no newer bash installed, so unconfirmed on bash 5). These tests are not wired into CI. Not marked passed; no test changed. (historical (all pass in a Linux venv on `129316332`, section 30). Earlier result: blocked) |
| Forms | verified complete | #3706 emptied the `check_form_consolidation.mjs` exemption list; any new raw select, date, time, radio or checkbox now fails the guard. (merged) |
| Lambda live | verified complete | checkout v423 and commerce v306 share hash `1MCCQXhV...Kdo=`, equal to `$LATEST`; customer-profile v127 hash equals `$LATEST`; no alias routing config; `WEBSITE_CUSTOM_CHECKOUT_ENABLED` absent on all three. |
| API Gateway `zllr9lrg7j` | blocked | Of 78 integrations listed, 75 end in `:live`. `wecare-travel-alerts-confirm`, `-subscribe`, `-unsubscribe` are unqualified (travel programme, new). Unqualified is by design only for seo-tools, docs-scraper and mattercount, so this needs the travel owner to decide. (FINDING) |
| Amplify | blocked | 1697 SUCCEED (`4cb35387f`); 1698 (`22f2d561e`) RUNNING and 1699 (`03fa0ffa4`) PENDING at read. Live pages `/`, `/checkout/`, `/contact/`, `/auth/` 200, Last-Modified 09:21:13 GMT. (IN FLIGHT) |
| Still open | awaiting authorization | Native device and WebView tests (no device). Persisted `pay-click` record (needs a paid journey or owner-approved table read). A15-A19 AWS changes under the deployment lock. Restore run, Cost Explorer re-comparison and the exact chain for the final head. (awaiting authorization / not run) |

## 22. Evidence-based re-baseline, 19 Dec 2026 09:00-09:15 UTC (supersedes HEAD, Amplify job, flag and lock rows in sections 14 to 19)
Read-only run. No push, deploy or AWS write. Account 775261844268, us-east-1 (the only region the register lists). Branch `chore/register-rebaseline-20261219`, based on `origin/wecare.digital` `4cb35387f`.

### 22.1 The five layers, kept separate
| Layer | Value at read time (09:14 UTC) | Evidence |
| --- | --- | --- |
| GitHub HEAD | `4cb35387f` (#3705), committed 09:13:30Z | `gh api repos/wecare-digital/wecare-digital/branches/wecare.digital`. |
| Tested code | `750ec8bcd` (local clone, before fetch). `4cb35387f` is 6 commits newer (#3699, #3701, #3700, #3702, #3704, #3705) and was not re-tested here. | Section 22.2. |
| Built artifact | Amplify `d22dm4b0jn71jw` job 1695 SUCCEED for `750ec8bcd` (09:03:23 to 09:09:55Z). Job 1696 (`43b9bd2a5`) RUNNING since 09:09:56Z. Job 1697 (`4cb35387f`) PENDING. | `aws amplify list-jobs`. |
| Deployed code | Frontend: job 1695 (pages Last-Modified 09:09:41 GMT, buildId `2iXdDN0kTSypnWNP6bQ1B`). Lambdas: see 22.3. | HTTP probes and Lambda reads. |
| Runtime behavior | Pages 200. Custom Checkout OFF. Not exercised: signed-in checkout, paid journey. | 22.3. |

Stale values replaced: HEAD `8d5376b72`, Amplify job 1688/1689, "nothing deployed" for travel alerts (see 22.3).

### 22.2 Baseline on `750ec8bcd` (Node v24.24.0, venv `wc-venv`)
| Command | Exit |
| --- | --- |
| `npm ci` | 0 |
| `npm run typecheck` | 0 |
| `npm run lint` (cap 224 unchanged) | 0, 0 errors, 220 warnings |
| `npm run build` | 0 |
| `python3 scripts/check_release_contracts.py` | 0 |
| `pytest tests/python` | 0 |
| `pytest scripts/test_*.py` | 0 (the bulk-order failure of 19.2 is fixed on base by #3691) |
| `npm run qa:public-design` | 1. BLOCKER: Playwright and Chromium are not installed in this sandbox (script says "Install Playwright and Chromium in the separate QA environment"). Not a code failure. Last green run is section 19.2. |

`pip install -r requirements-ci.txt -r requirements-dev.txt` in one call fails under hash mode (dev file is unhashed). Installing the two files in separate calls works. CI uses `--require-hashes --no-deps` for the ci file.

### 22.3 GitHub and AWS state
| Item | Result |
| --- | --- |
| Branch protection `wecare.digital` | Protected. Required check `Public release regression checks` (strict false). Admins enforced. No force push, no deletion. Signatures not required. Repository rulesets: none. |
| Open PRs | #3706 `refactor/forms-final-20261219` (a6638aa21), #3703 `fix/public-read-caps-20261219` (ab902dbbd). #3699 is merged (`f50eec958`). |
| Remote branches | `wecare.digital`, `fix/public-read-caps-20261219`, `refactor/forms-final-20261219`, `refactor/forms-admin-workspace-20261219` (seen on fetch, PR state not checked), `travel/pr6-dates`. |
| Commits since `54bbe16d2` | 65 on the clone at `750ec8bcd`, 71 at `4cb35387f`. Sections 14 to 19 cover through #3683 and #3685 to #3689. Newer, not yet in the register: #3690 to #3705 (travel share template script, register 19, bulk test fix, CodeQL fixes, auto-merge manual list and base-moved rerun, public read caps, privacy row, DR targets, admin WhatsApp labels). |
| CodeBuild `wecare-release-automation` | Latest `568f020b-91ad-4461-9a3d-85ff0743ee60` SUCCEEDED 09:09:57 to 09:11:13Z, `RELEASE_REASON=amplify job 1695`, `RELEASE_SHA=750ec8bcd`. Previous `e15b039e-d81b-428e-b836-47ff2f2a1071` SUCCEEDED for job 1694 (`529c5314a`). |
| `wecare-checkout` | Aliases: `live`=422, `short-commerce-rc-off`=289, `short-commerce-stage`=289. No routing config. v422 and `$LATEST` CodeSha256 `rhHhvJrj...9Cc=`, LastModified 06:47:37Z. |
| `wecare-commerce` | `live`=305, `short-commerce-rc-off`=169, `short-commerce-stage`=169. Same CodeSha256 as checkout, LastModified 06:47:42Z. |
| `wecare-customer-profile` | `live`=127, CodeSha256 `zGZ1HnqN...IcteaBtcIMY=` equal to `$LATEST`, LastModified 06:29:14Z. Source `amplify/functions/shared/lambda_utils/legal_acceptance.py:46` allows `pay-click` and `checkbox`. Frontend `src/lib/legalAcceptance.ts:37` has `SEND_ACCEPTANCE_METHOD = true`, so the live frontend sends it. A persisted `pay-click` record is still unverified (needs a paid journey). |
| `WEBSITE_CUSTOM_CHECKOUT_ENABLED` | Absent on `wecare-checkout` live and `$LATEST`. Feature OFF. |
| API Gateway `zllr9lrg7j` (HTTP API) | 373 routes. Stage `prod` deployment `bk6luk`, AutoDeploy true, updated 08:58:57Z, DEPLOYED. 75 integrations end in `:live`. |
| Public probes | `/`, `/checkout/`, `/contact/`, `/auth/` all 200, Last-Modified Sat, 19 Dec 2026 09:09:41 GMT, buildId `2iXdDN0kTSypnWNP6bQ1B`. |
| Deployment lock and owner holds | Not changed. Lock text in sections 26 and 27, A15 to A19 still awaiting authorization. No AWS write made by this pass. |

DISCREPANCY to confirm with the owner: section 19 and #3683 say travel alerts were "off by default, nothing deployed". At read time AWS has `wecare-travel-alerts-subscribe`, `-confirm`, `-unsubscribe` (LastModified 09:10:01Z to 09:10:19Z) and `-run` (09:10:27Z), `TRAVEL_ALERTS_ENABLED=true` on `-run`, EventBridge rule `wecare-travel-alerts-daily` ENABLED, and five `/travel/alerts*` API routes integrated to the unaliased functions (not `:live`). This is consistent with an owner-run `scripts/deploy_travel_alerts.py` just before this read. This pass did not make it and did not verify who did. The earlier "all integrations end in `:live`" row (19.1) no longer holds for these three. Also to review: the 09:10 deploy happened under the lock, and the privacy row for fare alerts landed in #3702 at 09:07Z.

### 22.4 Unique work inventory
| Item | State | Action |
| --- | --- | --- |
| `origin/travel/pr6-dates` (`b1248d2e1`) | 4 commits ahead, 27 behind (before the 6 newer commits). Only unique content: `src/components/flight/dateWindow.ts`, `scripts/check_flight_date_window.mjs`, `FlightSearch.tsx` edit and a contract line. It implements an 11 month window with `alignDates`, an alternative to the 330 day window merged in #3669. Overlaps merged work and would delete files if merged as is. | Not merged. Preserved locally as `preserve/travel-pr6-dates`. Owner decides whether to port the date alignment. |
| Local branches in register 19.3 (`d97f2d973`, `dfdfc4ea5`, `55adcacde`) | Not present in this clone (objects absent). Content landed upstream: #3691 (bulk test isolation), #3692 (base moved rerun), #3693 (manual-merge for release and infra). | No unique work left here. Original workspace not reachable, so that workspace is blocked. |
| Stash, worktrees, reflog, fsck | No stashes. One worktree. Reflog only clone and checkouts. `git fsck --lost-found` empty. Only one `.git` found within depth 4 of `/`. | Nothing to recover. |
| Untracked | `wc-venv/` (local venv, not committed). | None. |

### 22.5 Open after this pass
- Rerun the baseline on `4cb35387f` once Amplify job 1697 has built (gap: HEAD not built at read time).
- Travel alerts discrepancy above.
- `refactor/forms-admin-workspace-20261219` PR state, open PRs #3703 and #3706 not reviewed here.
- Playwright QA run needs the separate QA environment.

### 22.6 Kiro conflict repair verification by execution (FEAT-002)
Evidence classes: LIVE = real `kiro-cli` on GitHub Actions (earlier rows above, PR #3698/#3696, #3646). STUB = local harness `RepairHarnessTest` in `scripts/test_auto_merge_repair.py`: temporary bare repo as origin, real merge conflicts, the real guard CLI, a stub agent standing in for `kiro-cli`. STUB rows are NOT live Kiro evidence; they test orchestration only. No GitHub or deployment credential was used. The guard CLI ran with a scrubbed environment plus a sentinel `AUTOMERGE_TOKEN` that never appeared in its output.

| Check | Result | Evidence |
| --- | --- | --- |
| Install `kiro-cli` 3.13.0 headlessly | verified complete | install only. `cli.kiro.dev/install` SHA-256 matches the workflow pin `a8bce4c6...`; `bash install --version 3.13.0` into a temporary HOME; `kiro-cli --version` prints 3.13.0; `chat --help` lists `--v2`, `--no-interactive`, `--trust-tools`. |
| Live Kiro run in this session | blocked | Component: `kiro-cli chat --v2 --no-interactive --trust-tools=fs_read "..."`. Error: `Not logged in. Set the KIRO_API_KEY environment variable or run kiro-cli login first.` Needed: owner-provided `KIRO_API_KEY` (the repo secret is not readable here). Next: provide it for a one-off run, or rely on the LIVE rows above. Not marked passed. |
| Detection and successful repair | verified complete | STUB. Conflict in `docs/a.md` planned as `repair`, staged, verified, merge commit has parents PR head and planned base, plain push moved only the PR branch; `wecare.digital` unchanged. |
| Protected-path enforcement and escalation | verified complete | STUB; unit tests too. Real conflict in `src/lib/paymentState.ts` plans `escalate` with the path in the reason; the agent is not run. |
| Retry exhaustion, durable tracking | verified complete | STUB. Two owner markers keep `repair`; three give `escalate`, attempts 3. Marker is written before the agent runs (workflow text). |
| Stale head and concurrent update | verified complete | STUB. After a concurrent push to the PR branch, the plain push is rejected and the remote head is unchanged. The workflow also compares the live head before pushing. |
| Non-force push only | verified complete | Exactly one `git push` in the workflow, no `--force`, `+HEAD`, `--mirror`, `--delete` (existing test). |
| Agent failure, malformed output, unrelated files | verified complete | STUB. Missing output, leftover markers, extra file in artifact, and an edited unrelated file are each rejected with exit 1. |
| Timeout | verified complete | shell semantics only. `timeout` returns 124 under `set -euo pipefail`, so no artifact is produced; step uses `timeout 20m`, job 30 minutes. A live timeout was not forced. |
| Blocked-candidate starvation | verified complete | existing tests, workflow text. Every candidate is planned, no cap, marker-write failure `continue`s to the next PR. Not injected live. |
| Required CI after repair | verified complete | by design, not exercised here. Push uses `AUTOMERGE_TOKEN` (not `GITHUB_TOKEN`), so workflows trigger; observed live in the PR #3696 row above. |
| Agent cannot read deployment credentials or push | verified complete | workflow text. The `repair-agent` job contains neither `AUTOMERGE_TOKEN` nor `GITHUB_TOKEN`, checks out with `persist-credentials: false`, and has `contents: read`. Its only secret is `KIRO_API_KEY`. |
| Push to `wecare.digital` | verified complete | by design. Refspec is `HEAD:refs/heads/$BRANCH` where `$BRANCH` is a same-repo PR head ref; the base branch cannot be a PR head. |
| Defects found | None | 0 defects demonstrated, so `scripts/auto_merge_repair.py` and `auto-merge.yml` are unchanged. Tests: `scripts/test_auto_merge_repair.py` and `scripts/test_pr_lint_cap.py` pass; `check_ci_minimal.cjs` passes. |

Branch check (read-only): `refactor/forms-admin-workspace-20261219` was merged as PR #3707 at 2026-12-19T09:16Z. PRs #3703 and #3706 remain unreviewed here.

## 23. Checkout, legal acceptance and admin form remainder, 19 Dec 2026 ~09:40 UTC (branch `fix/checkout-forms-final`, base `origin/wecare.digital` `22f2d561e`, includes #3707)
Local only, no AWS writes. `WEBSITE_CUSTOM_CHECKOUT_ENABLED` unchanged, Magic Checkout untouched. Browser checks ran in headless Chromium (Playwright 1.x installed outside the repo, not a dependency) against mocked routes; no real payment.
| Item | Verdict | Evidence |
| --- | --- | --- |
| Custom checkout modal | verified complete | `verify_custom_checkout_adapter.mjs` 24/24: methods from the ready payload, one Cancel/Pay row, amount shown once, no third-party promotional text, duplicate Pay creates one payment, error becomes one `payment.failed`, card fallback reuses the same order, no overflow at 320, 360, 390, 768, 1024 and 1440 px (unstyled and styled). |
| Payment outcome screens | verified complete | `verify_payment_status_behaviour.mjs` 34/34 against `next dev`: automatic verifying to success, server-confirmed retry row, 5 Pay clicks give one resume, no downgrade after SUCCESS, distinct pending, success, retry, cancelled and indeterminate copy, no blank panel at all six widths, no banned manual-recovery links. |
| Checkout static contracts | verified complete | `check_checkout_acceptance_contracts.cjs`, `check_checkout_invoice_summary.cjs`, `check_checkout_profile_layout.cjs`, `check_payment_no_manual_recovery.cjs` exit 0. |
| Pay-click acceptance trace | verified complete | Frontend `SEND_ACCEPTANCE_METHOD = true` (`src/lib/legalAcceptance.ts`) sends `acceptanceMethod: 'pay-click'` with `documents` and both `confirmations`. Cart, Drop Docs, paid requests and Request application call `recordLegalAcceptance` once, only inside the server `LEGAL_ACCEPTANCE_REQUIRED` refusal of a pay action. `customer-profile` `_legal_acceptance` validates the allowlist (`ACCEPTANCE_METHODS`), identity comes from the session, and `build_record` stores `acceptanceMethod` beside versions, basis and timestamps; superseded records move whole into history. Only the stale comment above the flag was corrected. (no defect found) |
| Page load is not acceptance | verified complete | pytest `test_status_read_cannot_carry_acceptance_fields` (the status read refuses `acceptanceMethod`, `documents` or `confirmations` with 400 and writes nothing). Behaviour scenarios 13, 13b and 13c assert zero record calls before the pay click; scenario 13 asserts the record body carries `acceptanceMethod: 'pay-click'`. `check_legal_acceptance_contracts.cjs` asserts the record call sits in the refusal branch and no journey calls `readLegalAcceptance`. (new tests) |
| Admin form remainder after #3707 | verified complete | Remaining labelled fields moved to the integrated-field frame with `data-public-ui`: Links short code (label no longer wraps the Random button), PayFlow address fields, Vault delivery delay (bespoke input CSS removed), CORS custom origin, three design-reference state samples, Flow JSON textarea. `check_form_consolidation.mjs` guards each. Business logic, authorization and consent unchanged. |
| Admin fields intentionally not framed | verified complete | Search boxes using the shared search skin (`Search.tsx`, `WsShell.tsx`, `PublicDesignReference.tsx` search), inline table-cell editors (customers list, Cost rates, connected-accounts top-up), repeated template button rows with `aria-label`, chat composers marked `data-ui-raw` (inbox), the lime specimen mock-ups in `DesignReference.tsx`, and the public-form samples in `PublicDesignReference.tsx` that use `data-public-form-field`. (ACCEPTED (by design)) |
| Gates | verified complete | `npm run typecheck` clean; `npm run lint` 220 warnings (cap 224); `check_release_contracts.py` no failures; `pytest tests/python` and `pytest scripts/test_*.py` pass; `npm run qa:public-design` pass on the committed tree; `npm run build` pass with no generated diff. |
| Not done | blocked | Persisted `pay-click` row in the live table (needs a real paid journey or owner-approved read). Native device and WebView checks. (blocked / not run) |


## 24. Final integration, cleanup, AWS read-only audit and gates, 19 Dec 2026 ~09:45-10:05 UTC
Branch `final/engineering-continuation`, rebased on `origin/wecare.digital` `f8c867eac` (#3710). No push, deploy or AWS write was made. Numbering note: upstream already used sections 20 and 21 (#3710 and earlier), so the branch sections written in parallel were renumbered 22 (re-baseline, 22.6 Kiro repair verification) and 23 (checkout, legal acceptance, forms). Their content is unchanged. Where section 22 and 23 text says "section 20" or "section 21" it refers to the content now numbered 22 and 23.

### 24.1 Integrated gates on the final branch (Node v24.24.0, `wc-venv`)
| Command | Exit | Result |
| --- | --- | --- |
| `npm ci` | 0 | |
| `npm run typecheck` | 0 | |
| `npm run lint` | 0 | 0 errors, 220 warnings, cap 224 unchanged |
| `npm run build` | 0 | no generated-file diff in `git status` |
| `python3 scripts/check_release_contracts.py` | 0 | `failures: []` |
| `pytest tests/python` | 0 | all pass |
| `pytest scripts/test_*.py` | 0 | all pass on this Linux sandbox. The two macOS-only failures recorded in section 21 (BSD `wc` padding, bash 3.2) do not occur here. |
| `npm run qa:public-design` | 0 | Playwright, Chromium and axe from `/projects/sandbox/qa-tools`, linked into `node_modules` for the run and removed afterwards. Covers phone, fold, tablet, desktop, 4k, rtl and forced-colors viewports. Evidence directory is in `/tmp` and not persisted. |
| Native device and WebView tests | not run | No device. |
| Signed-in checkout and paid journey in a browser | not run | No QA credentials, no paid order. `verify_payment_status_behaviour.mjs` (34/34) and `verify_custom_checkout_adapter.mjs` (24/24) from section 23 were run before the rebase onto `f8c867eac`, not re-run on the final head. |
| Live Kiro conflict repair in this session | blocked | No `KIRO_API_KEY`. Earlier live evidence (PR #3698/#3696, #3646) stands. Owner key needed. |

### 24.2 Cleanup
`git ls-files`: 1,937 tracked files. `scripts/audit_script_references.cjs` exit 0, listing 20 zero-reference non-operational scripts as human-review. `knip@6.56.2` reports 184 unused files and `depcheck@1.4.7` reports three unused dependencies (`@capacitor/android`, `@capacitor/haptics`, `@capacitor/ios`, all consumed by the native projects). Within `src/`, knip flags `CheckoutRequest.tsx`, `NanoClimateSessionAlerts.tsx`, `Pager.tsx`, `PillButton.tsx`, `SettingsGear.tsx`, `ActionNotificationProvider.tsx`, `useCustomerMenuQuickSend.ts`, `customerMenuNotices.ts` and `orderPage.ts`. Every one is still read by a contract or check script (for example `check_action_ui_contracts.cjs`, `check_contextual_feedback.cjs`, `checkout_release_check.py` for `orderPage.ts`), and `packages/config/vendorVersions.ts` is used by `scripts/check-versions.ts`. Nothing was deleted: no item had zero references plus no contract, legal, financial, security, deployment or rollback value. This matches `CLEANUP-STATUS.md` passes 5 to 7. No new plan or runbook document was added.

### 24.3 AWS read-only audit (account 775261844268, us-east-1)
| Area | Verdict | Evidence |
| --- | --- | --- |
| Travel alerts discrepancy | awaiting authorization | Re-verified at ~09:55 UTC. `wecare-travel-alerts-subscribe`, `-confirm`, `-unsubscribe` and `-run` have LastModified 09:10:01Z to 09:10:27Z and `TRAVEL_ALERTS_ENABLED=true`. EventBridge `wecare-travel-alerts-daily` is ENABLED, `cron(30 3 * * ? *)`. Six `/travel/alerts*` routes (`POST /travel/alerts`, `GET /travel/alerts/status`, `GET` and `POST /travel/alerts/confirm`, `GET` and `POST /travel/alerts/unsubscribe`) point at the unaliased functions. Lambda metrics for the week: subscribe 7, confirm 2, unsubscribe 1, run 1 invocations, 0 errors. This contradicts the earlier "nothing deployed" claim. Not changed, owner to confirm under the deployment lock. (historical: owner kept the stack; functions aliased, integrations on `:live`, PITR enabled (section 29, re-verified in section 30). Earlier status: DISCREPANCY, awaiting authorization) |
| New table PITR | blocked | `stack-wecare-digital-TravelAlerts` has PITR DISABLED. The other 80 of 81 DynamoDB tables have PITR ENABLED. Enabling it is awaiting authorization. (FINDING) |
| Lambda, 12 to 19 Dec | verified complete | 80 functions. Errors 0 on every function that had invocations except `wecare-release-automation-trigger` (474 invocations, 28 errors, 2 throttles, memory 128 MB, timeout 60 s): FINDING, cause not investigated. `wecare-email-verification`, `wecare-checkout`, `wecare-customer-invoice`, `wecare-invoice-engine` and `wecare-service-requests` show no metric datapoints in the window. Large volumes: `wecare-blog-public` 551,516, `wecare-whatsapp-business-api` 7,367, `wecare-razorpay-webhook` 2,178, `wecare-scheduled-messages` 2,152, all 0 errors, 0 throttles. |
| Webhook delivery | verified complete | Razorpay webhook Lambda 2,178 invocations, 0 errors. WhatsApp business API Lambda 7,367 invocations, 0 errors. Provider-side delivery dashboards were not read. (verified complete for Lambda side) |
| API Gateway `zllr9lrg7j` | blocked | Authorizers: `mattercount-customer-jwt`, `workspace-mcp-staff` (both JWT). Of 373 routes, 1 has JWT and 372 have NONE, so authentication is enforced inside the Lambdas. Stage `prod` default throttling 100 rps, burst 200, detailed metrics off. (FINDING (known design)) |
| S3 | verified complete | Three buckets (`cdk-hnb659fds-assets-...`, `wecare-digital-get`, `wecare-digital-mta-sts`): encryption on (KMS, AES256, AES256), all four public-access-block settings true, lifecycle rules 2, 8 and 1. |
| AWS Backup | blocked | 1 backup plan exists. Coverage per table was not mapped in this pass. |
| IAM Access Analyzer | verified complete | Analyzer `wecare.digital` ACTIVE. Findings were not listed in this pass. (historical (findings listed in section 30)) |
| Security Hub | blocked | Account is not subscribed to Security Hub CSPM. Enabling is awaiting authorization and has a cost. (NOT ENABLED) |
| Cost Explorer, 1 to 19 Dec vs 12 Nov to 30 Nov (same 19 days) | blocked | `GetCostAndUsage`, `GetCostForecast` and `ListExports` all returned rate-limit errors after repeated tries with back-off. No figure is invented. The requested method stays: gross `UnblendedCost` excluding record types Credit and Refund, credits and refunds queried separately, forecast separate. (blocked (retryable)) |
| Budgets | verified complete | `wecare-all-services-before-credits` actual $243.07, forecast $310.70. `wecare-monthly-gross` actual $120.49, forecast $194.57. These are budget figures, not the Cost Explorer comparison. (unchanged) |
| Realized savings | blocked | No cost change was made in this pass. Estimated opportunities remain those in `FINOPS-20261215.md`, unvalidated. (None claimed) |
| Billing export | blocked | The export list call was rate limited. |

### 24.4 Write actions awaiting authorization
1. Decide whether the live travel alerts stack stays (owner), and if not, disable the `wecare-travel-alerts-daily` rule.
2. Enable PITR on `stack-wecare-digital-TravelAlerts`.
3. Alias the four travel alerts functions to `live` and repoint the integrations, if the stack stays.
4. Investigate `wecare-release-automation-trigger` errors (read-only first: CloudWatch Logs).
5. A15 to A19 from earlier sections (unchanged, still under the deployment lock).

### 24.5 Branches (local, nothing pushed)
`final/engineering-continuation` contains the Kiro harness tests, the checkout and legal acceptance work and the register sections above. Source branches `chore/register-rebaseline-20261219`, `fix/kiro-repair-live-verification` and `fix/checkout-forms-final` are fully included by cherry-pick. `preserve/travel-pr6-dates` is preserved and deliberately not merged (alternative 11 month window design).

## 25. FinOps, restore test and acceptance-record check, 19 Dec 2026 ~09:50 UTC (renumbered from 22 on merge; sections 22 to 24 above are already taken)
Account 775261844268, us-east-1. Cost and acceptance reads were read-only. The restore test created and deleted one temporary table.
| Item | Verdict | Evidence |
| --- | --- | --- |
| Cost Explorer, 1-18 Nov vs 1-18 Dec (gross, Credit and Refund excluded) | verified complete | Gross $140.43 to $236.62 (+$96.19, +68%). Largest rises: Amplify +$30.74 ($10.20 to $40.94), Business Support+ +$24.55, CodeBuild +$21.13 ($0.29 to $21.43), Kiro +$4.98, S3 +$4.02, GuardDuty +$3.38. Credits offset gross in both periods (-$140.43, -$236.62); refunds $0. December is marked Estimated by Cost Explorer. (measured) |
| Realized savings | blocked | No like-for-like decrease in any top-8 service. Amplify and CodeBuild track merge volume. Opportunity (not a saving): batch small merges; no estimate computed. (NONE) |
| Forecast | blocked | Cost Explorer forecast $310.70 for 19 Dec to 1 Jan (13 days); looks high against $236.62 for 18 days. Not relied on. (ESTIMATE ONLY) |
| Restore test | verified complete | PITR restore of `stack-wecare-digital-ProductsTable` to temp table `wecare-restore-test-20261219`: ACTIVE in 227 s; 48 items; key SHA-256 `ebb2a11ab72eb6f1...4039de` equal to source. Temp table deleted (ResourceNotFound confirmed). No other table or backup touched. |
| Persisted acceptance records | blocked | `stack-wecare-digital-ContactsTable` (same name on customer-profile and checkout live): 7 rows, 6 without `legalAcceptance`, 1 legacy row with no method; 0 `pay-click`, 0 `checkbox`. The `pay-click` path is deployed on both sides, but no customer has completed it. Needs one real paid journey. `legalAcceptanceHistory` was not scanned. (no data yet) |
| A15-A19, native devices | not run | Deployment lock and owner holds respected; no device or simulator available. (NOT ACTED ON) |
## 26. Audit results (was a second section 13), 19 Dec 2026 (HEAD `6e08b9233`, #3625)
Measured by read-only probes and local runs. Fixes are in open PRs and are not verified complete until merged and deployed.
| Area | Verdict | Evidence |
| --- | --- | --- |
| Quality gates | verified complete | `tsc` 0 errors; eslint 0 errors, 222 warnings (cap 224); `npm audit` 0; pytest 329 passed; 17 Python release tests pass; `npm run build` passes (1470 sitemap URLs); `verify_public_bundle_secrets.py` pass; full release runner passes on rerun. |
| Gate defects | verified complete | `check_global_css_development.cjs` is load-flaky (5 s deadline). `eslint .` after a build fails on the generated `public/vendor` file. The PR changes only these two. (PR #3659) |
| Lint ratchet script | blocked | `check_lint_warning_ratchet.mjs` (manual, not in CI) reports `CartPage.tsx` +1 and `razorpayCustomCheckout.tsx` +1. Owned by the open checkout PR. |
| Kiro repair, live | verified complete | Run 50442407985 (PR #3615): plan `repair`, agent edited only the conflicted docs file, plain push, CI ran on the new head. Run 50438256222 failed on an invalid `KIRO_API_KEY` and cost one attempt. The #3622 planner has not run the agent live. PR #3652 is the escalation test. (one path) |
| Kiro repair, defects | verified complete | D1: guard files were not protected by the ESCALATE or manual-merge regexes. D2: a lone `=======` line failed `verify`. Needs a manual owner merge (CI path). D3, D4, D5 are low and fail closed; unchanged. (PR #3655) |
| Checkout | blocked | Radio method choice, automatic verification (21/21), server-driven retry, pay-click only after a Pay press, no auto second charge, Magic removed: verified complete. Cancel/Pay stacks at 320 and 360 px in the custom modal: FAIL (fix in PR #3647). Cart page Pay row at 768+: blocked. No distinct FAILED state (maps to RETRY_ALLOWED). |
| Forms | blocked | 453 fields in `src` outside `ui/`: 82 outside the canonical frame, 56 without a label, 285 with at least one issue, mostly admin WhatsApp and workspace. PRs #3650 and #3651 are open. |
| Browser and native | blocked | Playwright scripts ran: payment status 21/21, adapter 17/17, layout overflow pass, public browser 20/20 on `/auth`. `qa:public-design` not run in the gates worktree. Native devices blocked (no `adb`, no booted simulator). |
| Cost | verified complete | Gross USD, Dec 1-19: 243.07 vs 148.14 for Nov 1-19. Credits offset gross; net about 0. Top: Kiro 122.58, Amplify 40.94, Business Support+ 26.10, CodeBuild 21.43. Realized savings measured: 0. The 46 alarm deletions of 19 Dec are not yet in billing (estimate about 4.60 per month). No Data Export or CUR exists. (read) |
| Lambda and API | verified complete | 74 functions when written. Only `release-automation-trigger` errors: 28 of 418 (6.7%), no alarm. `seo-tools` p99 24.5 s against a 30 s gateway limit. 358 of 359 routes had gateway auth NONE when written (live: 364 of 365) (in-Lambda auth; deployed code not checked). All 73 integrations use `:live` aliases. (verified complete with findings (counts superseded by section 18: 75 functions, 365 routes)) |
| DynamoDB and S3 | verified complete | 79 of 79 tables: PITR on, deletion protection on. 78 of 79 have a backup point in the last 2 days (`wecare-vayulok-rate-limit` is the exception). 3 buckets: encrypted, public access blocked. `wecare-digital-mta-sts` has no lifecycle rule. Restore not run. |
| IAM | verified complete | 74 Lambda roles: none with AdministratorAccess or `*:*`. |
| SNS and queues | blocked | `wecare-security-findings` has 0 subscribers. All DLQs empty; 78 alarms OK when written (live: 82, all OK). (FINDING) |
| Cleanup candidates | blocked | 1,889 tracked files. No `knip` or `depcheck` run (`npm ci` timed out there). Candidates with no references: `src/components/NanoClimateApprovedGlobe.tsx`, `src/lib/reviewLink.ts`, `seo/schema/schema-templates.json`. Keep: financial, legal, runbook and platform files. |
Owner decisions needed (all AWS changes are held by the manual deployment lock): A15 add an Errors alarm for `release-automation-trigger`; A16 subscribe an endpoint to `wecare-security-findings`; A17 add a noncurrent-version lifecycle rule to `wecare-digital-mta-sts`; A18 delete 4 orphan on-demand backups; A19 attach the staff JWT authorizer to destructive routes; A20 merge PR #3655 (CI path).

## 27. Continuation, 19 Dec 2026 ~08:45 (was a second section 14) UTC
| Item | Verdict | Evidence |
| --- | --- | --- |
| Kiro repair guard D1, D2 | verified complete | #3655 (`b30566be7`), 28 unit tests. (merged) |
| Gate defects | verified complete | #3659 (`c060e4051`). (merged) |
| Checkout status copy | verified complete | #3686 (`5cddb53a6`): CANCELLED and RETRY_ALLOWED no longer paint an empty "Payment" frame. `verify_payment_status_behaviour.mjs` 34/34, new scenario 15 fails 12/12 without the fix. (merged, deployed) |
| Cancel/Pay rows | verified complete | Custom modal (fixed by #3639) and cart page measured in Chromium at 320, 360, 390, 768, 1024, 1440: same top, no overlap, 0 overflow; one `.receipt-total`. `verify_custom_checkout_adapter.mjs` 24/24. |
| Customer form consolidation | verified complete | #3681 (`58bec60fc`): RequestApplication canonical fields and aria, labelled bank/wallet selects, ConfirmContext and ErrorBoundary. Admin forms remain open. (merged, deployed) |
| Cleanup pass 7 | verified complete | #3682 (`8d5376b72`): removed `NanoClimateApprovedGlobe.tsx`. knip and depcheck run; no npm dependency removed (Capacitor packages used by native builds). (merged, deployed) |
| Frontend release chain | verified complete | Amplify job 1690 on `027a8e35f` SUCCEED 08:39:30; it contains #3681, #3682, #3686. Live `Last-Modified` 08:39:16, buildId `PqVy_EIUCPB0ovKrD3BLS`. Job 1691 on `28cdbcebe` (#3687) RUNNING. |
| Backend live | verified complete | checkout v422 and commerce v305 share hash `rhHhvJrj...9Cc=`; customer-profile v127; flag unset on all three. 74 integrations target `:live`. |
| Restore readiness | verified complete | Payments, Order and PaymentAttempts tables: PITR from 2026-11-14 to now; AWS Backup points COMPLETED 2026-12-19 05:00Z. No restore run. (read) |
| CI on pushes | verified complete | "Public release regression checks" runs on PRs only (owner CI scope). (By design) |
| Open | awaiting authorization | A15-A19 in section 26 (AWS changes under the deployment lock). Admin forms. Native device tests blocked. Live Kiro run of the #3622 planner not yet observed. (awaiting authorization / blocked) |

## 28. Audit fixes (was a second section 15), 19 Dec 2026 ~09:30 UTC
| Item | Verdict | Evidence |
| --- | --- | --- |
| Admin forms | verified complete | #3705 WhatsApp admin (flagged fields 101 to 18), #3707 other admin (169 to 90). tsc clean, eslint 0 errors and 220 warnings. MatterCount scoped classes kept (census-approved). (merged) |
| Kiro repair, live on current planner | verified complete | PRs #3698 and #3696; auto-merge run 50468021723 planned `repair`, Kiro CLI 3.13.0 (SHA-checked) edited only the conflicted file with fs tools, plain push `c3c04b83c..84919c9c1` with parents (head, base), CI run 50468131577 passed, #3696 merged as `750ec8bcd`. Test lines removed by #3701. |
| Staff route auth (deployed code) | verified complete | 41 `:live` packages read. Every non-public route reaches `require_auth` or the customer session check first; destructive routes need Admin (and MFA where coded). Unauthenticated GETs return 401. `wecare-docs-scraper` is an image: repo source checked only. Gateway authorizer not added (not needed; would risk staff and ESG tokens). |
| `wecare-native-catalog-admin` MFA | verified complete | `ADMIN_MFA_REQUIRED=true` set; v80 published, `live` moved from v79; code hash and the other 4 variables unchanged. Manifest updated. Rollback: move `live` to v79. (applied) |
| `wecare-security-findings` | blocked | Ops email subscribed (`5f26c119`); PendingConfirmation until the confirm link is clicked. Only publisher: EventBridge rule `wecare-guardduty-findings`. (APPLIED, owner confirmation pending) |
| `wecare-digital-mta-sts` lifecycle | verified complete | Rule `noncurrent-expire-30d-abort-mpu-7d` (noncurrent 30 days, keep 3; abort multipart 7 days); no prior lifecycle. Undo: DeleteBucketLifecycle. (applied) |
| `release-automation-trigger` errors | verified complete | All 17 tracebacks are `AccountLimitExceededException` from 16 to 18 Dec; the deployed code now catches it (26 handled log lines, 0 errors since 18 Dec). (RESOLVED (no change)) |
| Orphan DynamoDB backups | verified complete | 4 backups, 218,163 bytes, about USD 0.00002 a month. Deletion is irreversible and saves nothing. (KEPT) |
| `wecare-vayulok-rate-limit` backup | verified complete | TTL counters only, 0 items, PITR on. (NO CHANGE NEEDED) |
| Public design and browser QA | verified complete | `qa:public-design` pass; `verify_public_browser.mjs` 20/20 profiles on `/`, `/shop/`, `/checkout/`, `/orders/`, `/auth/` locally and live; layout overflow pass; axe 0 findings. |
| Home CTA size assertion | blocked | `audit_public_acceptance.mjs:921` expects 20 px; `src/pages/index.tsx:751` sets 18 px deliberately (#2497). Not a CI gate. (OPEN (harness)) |
| Native device tests | blocked | No `adb`, no booted simulator. |

## 29. Owner approvals applied (was a second section 25), 19 Dec 2026 ~10:15-10:40 UTC
Owner approved the four open actions. Account 775261844268, us-east-1. #3713 merged as `8f4c9faa0` (required check passed on head `debdb095d`).
| Item | Verdict | Evidence |
| --- | --- | --- |
| `stack-wecare-digital-TravelAlerts` PITR | verified complete | `UpdateContinuousBackups` then `DescribeContinuousBackups`: ENABLED, 35 days, earliest restorable 10:13:51Z. All 81 tables now have PITR. (applied) |
| Travel alerts kept and aliased | verified complete | Version 1 published and alias `live` created on subscribe, confirm, unsubscribe and run. Invoke permissions added on the alias (`...-live` statement ids). The three API integrations (`4hd9lda`, `eji6j3s`, `omhryc5`) now end in `:live`; rule `wecare-travel-alerts-daily` stays ENABLED and targets `wecare-travel-alerts-run:live`. Probe: `GET /api/travel/alerts/status` 200 `{"enabled": true}`; unsubscribe with an invalid token 400 (function ran). Rollback: point the integrations and rule target back at the unqualified ARNs, which keep their original permissions. (applied) |
| Cost Explorer, 1-19 Dec vs 12-30 Nov (19 days each, gross `UnblendedCost` excluding Credit and Refund) | verified complete | USD 243.07 vs 164.88, an increase of 78.19. Largest movers: Amplify +25.53, Business Support+ +24.86, CodeBuild +21.10 (0.33 to 21.43, release automation builds), S3 +4.07, GuardDuty +3.03, Kiro -4.09. Credits, refunds and forecast not queried here. No realized savings; this is a cost increase driven by release volume and support plan. (read) |
| CodeBuild increase | verified complete | Cost Explorer by usage type, 1-18 Dec: all `Build-Min:Linux` (g1.small plus a little g1.medium for the docs-scraper image). Peak days 6, 7 and 9 Dec (USD 3.52, 2.00, 2.30; 679, 387, 439 small minutes), from the 11 Dec MatterCount and cloud-qa work; since 12 Dec USD 0.5 to 1.8 a day. Release automation: 100 builds on 18-19 Dec, 3 to 6 minutes each on `BUILD_GENERAL1_SMALL`, success except 5. Nov base was near zero because the pipeline did not exist. Cutting it would trade release evidence for under USD 1 a day, so nothing changed. Projects: 5, all small except docs-scraper (medium), no cache. (EXPLAINED, NO CHANGE) |
| Still open | awaiting authorization | A15-A19 under the deployment lock; Security Hub; security-findings email confirmation; `travel/pr6-dates`; `KIRO_API_KEY` for a new live run; paid journey for a persisted `pay-click` row; native device tests. (awaiting authorization) |

## 30. Final closure pass, 19 Dec 2026 ~10:15-10:55 UTC (historical)
Account 775261844268, us-east-1. All AWS calls were read-only. No secret value, customer data or charge was touched. `WEBSITE_CUSTOM_CHECKOUT_ENABLED` was not changed. Status words: verified complete, awaiting authorization, blocked, not run. The programme is **not complete**: owner actions in 30.8 are open.

Audited head: `129316332fdcd451137eb6bed4756e809b162b61` (#3717). Code gates ran on that head plus this branch's one-line fix. `origin/wecare.digital` moved during the pass (#3719 to #3721, then `ee2753d6c` #3718); the release chain for those later heads was in progress (Amplify job 1708 RUNNING) and is not claimed here.

### 30.1 Items
| Item | Status | Evidence |
| --- | --- | --- |
| #3713 merged | verified complete | Merged as `8f4c9faa0`. `travel/pr6-dates` untouched at `b1248d2e1`. Owner-approval register (#3716) and CodeBuild note (#3717) also merged. |
| a. CTA assertion | verified complete | `scripts/audit_public_acceptance.mjs:921` now expects `t.cta===18`, matching `src/pages/index.tsx:751` (`font-size:18px`, #2497). Only that value changed. The live audit itself was not run (needs production access). historical by 31.2: the live audit was run read-only. |
| b. Release-automation-trigger errors | verified complete | CloudWatch metrics 12-19 Dec: invocations 480, errors 28 (15 Dec 11, 16 Dec 3, 17 Dec 12, 18 Dec 2, 19 Dec 0), throttles 2 (18 Dec). Log group (created 1 Dec) holds events only from 16 Dec 03:30Z, so the 11 errors on 15 Dec have no readable log. All 17 logged `[ERROR]` events (16 Dec 05:04Z to 18 Dec 02:57Z) are `AccountLimitExceededException` from `StartBuild` (project limit of 1 concurrent build), raised from `start_release` at `index.py:52`. Repo source `amplify/infra/release-automation-trigger.py` absorbs that code since #3508 (`566a68302`, 18 Dec 03:42Z, after the last error), and the deployed `$LATEST` (LastModified 19 Dec 08:02Z) is byte-identical to the repo file (`diff` empty). 0 errors on 19 Dec. The "resolved" claim holds for 16-18 Dec; the 15 Dec errors are unexplained for lack of logs (cause not demonstrated, not claimed). The function has only `$LATEST` (no version or alias). (no repo defect; no change) |
| c. Gates | verified complete | Node v24.24.0, Python venv from `requirements-ci.txt` plus none extra. `npm ci` ok. `npm run typecheck` exit 0. `npx eslint .` 0 errors, 220 warnings (cap 224). `npm run build` exit 0 (1470 sitemap URLs, 0 SEO failures). `python scripts/check_release_contracts.py` exit 0, `failures: []`. `pytest -q tests/python` and `pytest -q scripts/test_*.py` all passed (no failures). `npm run qa:public-design` exit 0 (needs a clean worktree). `verify_payment_status_behaviour.mjs` 34/34 scenarios. `verify_custom_checkout_adapter.mjs` 24/24. Playwright 1.x, Chromium headless shell 161 and axe from a separate QA folder, linked for the run and removed. |
| d. Register reconciled | verified complete | Duplicate section numbers fixed (later 13, 14, 15, 25 became 26, 27, 28, 29). Stale rows marked historical: lint (225 to 220), A13, pytest scripts, travel alerts discrepancy, Access Analyzer. Header points here. |
| d. Cost Explorer, same period | verified complete | Retried with back-off (5 attempts, 5 to 80 s waits) for 1-19 Dec and 12-30 Nov gross `UnblendedCost` excluding Credit and Refund: `LimitExceeded` on every attempt. No new figure. The earlier read in section 29 (USD 243.07 vs 164.88, +78.19) is from a previous pass and is not re-verified here. (historical by 31.5 (read succeeded later); was: blocked) |
| d. Billing export status | verified complete | `bcm-data-exports list-exports` returned `ThrottlingException` after retries; `cur describe-report-definitions` returned no report names. Export existence unverified. (historical by 31.5 (ListExports succeeded: 0 exports); was: blocked) |
| e. Zero-reference scripts (20) | verified complete | `node scripts/audit_script_references.cjs`: 487 scripts, 398 wired, 69 operational, 20 review. `git grep` of each basename finds no inbound reference, so deletion was judged on value. Keep (financial, security, deploy, rollback or live-ops value): `commerce_health.py`, `razorpay_add_webhook_events.py`, `webhook_inventory.py`, `rcs_webhook_control_plane.py`, `set_lambda_env_flag.py` (safe env update), `otel_lambda_canary.py` (canary, version publish), `home_fallback_dns.py` (restored stack DNS), `ops/enforce_log_retention.py`, `aws_multiregion_sweep.py`, `iam-paid-submit-request.json`, `iam-vault-file-selection.json`, `merchant_center_register.py`. Keep (feeds a committed file or content gate): `generate_integration_inventory.py` (writes `src/content/integration-registry.json`, has `--check`), `generate-business-profile.py` (writes the file `src/lib/schema.ts` reads), `conversations_batch.py` and `gastronomy_batch.py` (content batch gates; manifests in `content/conversations/batches/`; `blog_quality_v2.py` mirrors the latter), `measure_live_public_performance.mjs` (12/18 Dec release evidence). Keep (read-only inventory, low value but no basis to delete): `generate_runtime_inventory.py`, `ops/build_handler_inventory.py`, `setup_devtools.sh` (QA tooling setup). (all keep, none deleted) |

### 30.2 Release chain, head `129316332`
| Link | Value |
| --- | --- |
| GitHub HEAD | `129316332fdcd451137eb6bed4756e809b162b61` (#3717), at the start of the pass |
| CI | Run 50475670613 (`Push on wecare.digital`, CodeQL jobs for javascript-typescript, python and actions: success). Auto-merge runs 50475670969 and 50476284712: success. |
| Amplify | App d22dm4b0jn71jw, branch `wecare.digital`, job 1706 SUCCEED, `commitId` `129316332fdcd451137eb6bed4756e809b162b61`, ended 10:30:55Z |
| CodeBuild | `wecare-release-automation:0b232e0b-3174-4dce-9de6-93fe469bf610` SUCCEEDED 10:30:57Z to 10:32:13Z, `RELEASE_SHA` `129316332fdcd451137eb6bed4756e809b162b61`, reason `amplify job 1706` |
| Lambda | 80 functions; 75 have alias `live`. `wecare-checkout` live = v424, CodeSha256 `y8d4kLYVmrg6CLvd98q5YM92JSE9782OjYlp8mm90Zk=` (equal to `$LATEST`). `wecare-customer-web-auth` live = v1 `aQ0E6+cxSc2IWnZVVvojYPAUouDzG6Y1+e8haZnRZWQ=`. Travel alerts live = v1: subscribe `nsDdfxTk+u3L39bt/NovNUb4bk2c4QrdkBraT7e8ZCw=`, confirm `lGwvQNTF7DRzXeg455b4NTElNyv6U2HlkZqo5xG83Dw=`, unsubscribe `5QfOy/G/V8ws7qzIP8W4GBjTmNByE+lISgraTjWaapE=`, run `eCxUIwCRngM7K8YhpL1oNSNviGCvsZIe6BvpRE54Cx0=`. SHA-256 prefix of the sorted `name vN hash` table for all 75 live versions: `b4f7c2acedacc8de`. |
| Without alias (5) | `wecare-arogya-booking` (function URL, auth NONE, one of the Access Analyzer findings), `wecare-get-miss-redirect`, `wecare-log-retention-enforcer`, `wecare-partner-token-refresh`, `wecare-release-automation-trigger`. None is an API Gateway integration target. |
| API Gateway | 79 HTTP API Lambda integrations across all HTTP APIs; 0 lack `:live`. No REST APIs. |
| Checkout flag | `WEBSITE_CUSTOM_CHECKOUT_ENABLED` is not set on `wecare-checkout` live v424 (no `CUSTOM_CHECKOUT` key at all). Unset means the Standard modal (`checkout_ui.py`). |
| Live behaviour | `GET https://wecare.digital/` 200. `GET /api/travel/alerts/status` 200 `{"enabled": true}`. |

### 30.3 IAM Access Analyzer (analyzer `wecare.digital`, ACTIVE)
13 ACTIVE findings (all `ExternalAccess`), many more RESOLVED. Active: `wecare-digital-cognito-unauth-role`, `wecare-digital-cognito-auth-role`, SSO roles `AWSReservedSSO_AdministratorAccess_39eb59d8bf7f2071`, `AWSReservedSSO_SystemAdministrator_5993d0f8cdc999d9` and `AWSReservedSSO_ChatGPTAmplifyLogsReadOnly_1a27b5e738493611`, OIDC deploy roles `wecare-payment-deploy-oidc`, `wecare-inbound-whatsapp-deploy-oidc`, `wecare-waba-management-deploy-oidc`, `wecare-staff-api-deploy-oidc`, `wecare-whatsapp-smoke-oidc`, `wecare-whatsapp-analytics-deploy-oidc`, `wecare-amplify-frontend-release-oidc`, and Lambda `wecare-arogya-booking`. Status: verified complete (listed). Archiving or remediating any finding is a write and is awaiting authorization; the cognito and OIDC roles are expected trust, but that is an owner judgment and was not changed.

### 30.4 AWS Backup and PITR coverage per table
81 DynamoDB tables. PITR ENABLED on 81 of 81 (checked per table). Plan `wecare-backup-plan` (rules `daily-35d` 05:00 UTC, `monthly-365d` 05:00 UTC on the 1st, vault `wecare-backup-vault`, 2693 recovery points). Selections: tag `backup=daily`; ARN pattern `stack-wecare-digital-*`; `wecare-arogya-bookings`, `wecare-mattercount`, `wecare-release-automation-RetryLedger-19I50R3QS8D2N`; S3 `wecare-digital-get`. Three tables have no Backup protection yet: `stack-wecare-digital-TravelAlerts` (matches the selection pattern, created 19 Dec 08:57Z, no recovery point yet), `wecare-travel-share-records` (19 Dec 08:57Z, outside every selection) and `wecare-vayulok-rate-limit` (17 Dec, outside every selection). All three have 0 items and PITR on. Adding the last two to the backup selection is a write and is awaiting authorization.

### 30.5 Owner decisions and writes
| Item | Status |
| --- | --- |
| Travel alerts stack keep, PITR on TravelAlerts, aliasing travel functions, repointing integrations (verified complete: owner approved and the actions were applied (section 29). Re-checked read-only in this pass: PITR ENABLED, alias `live` v1 on the four functions, no API integration without `:live`. Nothing further to authorize.) | verified complete |
| Add `wecare-travel-share-records` and `wecare-vayulok-rate-limit` to AWS Backup selection | awaiting authorization |
| Archive or accept Access Analyzer findings | awaiting authorization |
| Alias the five functions without `live` (none is an integration target; the owner may decide it is unnecessary) | awaiting authorization |
| Security Hub enablement (cost) | awaiting authorization |
| KMS key 95369e23 (A8) (`PendingDeletion`, deletion date 2026-12-25T13:37Z. Cancel before then if wrong. awaiting authorization) | awaiting authorization |

### 30.6 Kiro conflict tests (Step 4)
historical by 31.6 (harness cases re-run locally; live repair run 50474865260 recorded). Was: blocked. `KIRO_API_KEY` is not set in this environment, so the controlled conflict, protected-path conflict and stale-head cases were not run. No test PR was opened. Earlier live evidence (PR #3698, #3696, #3646) stands.

### 30.7 Other checks
GitHub code-scanning and Dependabot alert APIs still return HTTP 403 (A12 stays blocked). Persisted `pay-click` acceptance rows: not run (needs one real paid journey). Native device and WebView tests: not run (no device).

### 30.8 Earlier owner actions, superseded by 31.7 and 31.8
1. One paid pay-click journey (a persisted `pay-click` row and the A1 settlement).
2. QA credentials and approved test recipients (A3).
3. Apple Team ID and Android SHA-256 (A9).
4. A physical device for native and WebView tests.
5. `KIRO_API_KEY` so Step 4 can run.
6. Billing read access or a quieter window for Cost Explorer and the export check (A11).
7. A4, A6, A7, A8, A10, A12, A13 as listed in section 10 (A8 deletes KMS key 95369e23 on 25 Dec).
8. Decisions in 30.5 (backup selection, Access Analyzer findings, Security Hub).

## 31. Final closure addendum, 19 Dec 2026 ~10:20-12:10 UTC (adds to section 30; supersedes 30.1 a, the two blocked billing rows and 30.6)
Branch `chore/final-closure-20261219`, implementation head `00efa90596b3361f639d0f141158b35f4c1b6100` on `origin/wecare.digital` `f2a7ab450` (#3723). Account 775261844268, us-east-1, read-only. The AWS MCP session signs as the account root identity (`sts get-caller-identity` = `:root`), so this audit added root-key events too. No deploy, no AWS write, no charge, no secret or customer value read. `WEBSITE_CUSTOM_CHECKOUT_ENABLED` untouched (absent on all 80 functions, `$LATEST` and `live`). `travel/pr6-dates` untouched at `b1248d2e1`. Status words: verified complete, awaiting authorization, blocked, not run.

### 31.1 Source changes in this PR
| Item | Status | Evidence |
| --- | --- | --- |
| CTA assertion (`audit_public_acceptance.mjs:921`) | verified complete | Already merged in #3722; this branch's identical change dropped out on rebase. Live check: Home on `wecare.digital` (buildId `avvdvEoNpundMd7C3Z6os`) at 390 and 768 px measures `.home-close-cta` 18 px; the corrected predicate passes at both widths and the old `cta===20` fails. |
| Flight share token: impossible dates | verified complete | `src/components/flight/link.ts` accepted `20271301`, `20270231`, `20270100` because the regex checks digits only; those built an invalid `YYYY-MM-DD` that `datesStillValid` string-compares. Added a calendar check and kept #3723's lowercase airport marker. New `scripts/check_flight_link.mjs` (4 tests: one-way, return, multi, `lcy`, 19 malformed tokens, 6 impossible dates, 2028-02-29, past/today) wired into `check_release_contracts.py`. (defect fixed) |
| Flight review, #3715 | verified complete | Malformed tokens return null; past dates refill places and ask for new dates (`FlightSearch.tsx`); IATA resolution prefers CITY, then exact airport (#3723 adds `LCY+`); acronym casing covered by `test_travel_flights_airline_case.py`. `wecare-travel-flights` LastModified 19 Dec 10:15:52Z, after #3715. |
| `test_release_package_scope.py` (2 tests) | verified complete | Failed on macOS only: bash 3.2 has no `${arr[-1]}` and BSD `wc -c` pads output. The harness now uses `${arr[${#arr[@]}-1]}` and `tr -d " "`. Assertions unchanged. Production buildspec unaffected (CodeBuild runs Linux bash). (test defect fixed) |
| `verify_payment_status_behaviour.mjs` scenario 15 | verified complete | Intermittent 32/34 or 33/34 on a fresh dev server. `status.tsx` renders "Payment not completed" and calls `location.replace` in the same task by design, so the frame-only sampler sometimes missed it. A MutationObserver now records every DOM commit as well as every frame. The blank-panel check gets stricter and the copy check becomes deterministic: 34/34 three runs in a row, plus the final-head run. One earlier run had hit a stale `next-server` on port 3113 from worktree `wt-forms4` (pid 96119, started 14:33). That run was discarded and port 3213 was used. The process was not stopped. (test race fixed) |
| Zero-reference scripts (20) | verified complete | Section 30.1 e reviewed each of the 20. No later change invalidates it, so it was not repeated. (none deleted) |

### 31.2 Final-head gates (`00efa9059`, macOS, Node v26.15.0, Python 3.14.8 venv from `requirements-ci.txt` then `requirements-dev.txt`)
| Command | Exit | Result |
| --- | --- | --- |
| `npm ci` | 0 | |
| `npm run typecheck` | 0 | |
| `npm run lint` | 0 | 0 errors, 220 warnings (cap 224) |
| `npm run build` | 0 | 1470 sitemap URLs, 0 SEO failures, no tracked-file diff |
| `python3 scripts/check_release_contracts.py` | 0 | `failures: []` |
| `pytest tests/python` | 0 | 654 passed |
| `pytest scripts/test_*.py` | 0 | 296 passed, 77 subtests |
| `npm run qa:public-design` | 0 | Playwright, Chromium and axe from `~/.local/share/wecare-digital/qa-tools`, linked for the run and removed |
| `node scripts/verify_payment_status_behaviour.mjs` (BASE `http://localhost:3213`, own dev server) | 0 | 34/34 |
| `node scripts/verify_custom_checkout_adapter.mjs .` | 0 | 24/24 |
| Flight: `check_flight_link.mjs`, `check_flight_nearest/ask/alerts/merchant_errors.mjs`, `check_travel_share_ui.mjs`; `pytest` travel flights, share and alerts | 0 | 4/4; all pass; 102 passed |
| `pytest scripts/test_auto_merge_repair.py` | 0 | 38 passed |
| Corrected public acceptance audit, live, `PUBLIC_QA_PROFILE=desktop` (full route set) | 1 | 43 automated-pass, 1 gated, 11 fail. Home and the CTA pass. Failures, not fixed here (outside this PR's scope; audit expectations versus current product): `/atmos/nano-climate/` map region timeout; `/atmos/mattercount/` missing five detail links plus axe `label-content-name-mismatch`; "unpublished service policy" on `/elsewhere/flight/` (also axe), `/elsewhere/rail/`, `/elsewhere/cruise/`, `/niji-setu/parichay/`, `/niji-setu/khata/`, `/udyam-bids/`, `/get-kosh/`; "unexpected route redirect" on `/checkout/status/` and `/checkout/success/`, which redirect by design since #3592 (`status.tsx` `legacyCheckoutHref`). Status: not run (triage and fix). Phone profile: the full set exceeded the 30-minute limit. Not run. The CTA check for phone was measured directly (31.1). |
| Authentication negative probes, live | 0 failures | 20 protected GET routes (`/contacts`, `/messages`, `/payments`, `/crm/leads`, `/dlq`, `/bulk/jobs`, `/wa-business/profile`, `/wa-business/orders`, `/secure-files/mine`, `/invoices`, `/docs/sources`, `/billing`, `/automation/rules`, `/native-catalog/products`, `/partners/me`, `/scheduled`, `/waba`, `/system-cleanup`, `/voice/calls`, `/templates/analytics`) each return 401 with no token and 401 with an invalid bearer token. `POST /ecommerce/my-orders`, `/customer/profile` and `/mattercount/v1` with no token return 401. |
| Signed-in checkout, paid journey, native devices and WebView | not run | No approved QA credentials, no authorized payment, no device. |

### 31.3 Release chain
| Link | Value |
| --- | --- |
| Branch protection | Required check `Public release regression checks`, strict false, admins enforced, force push off. |
| Head `129316332` (#3717) | CI 50475670613 success. Amplify job 1706 SUCCEED, `commitId` match. CodeBuild run `RELEASE_SHA` matches. |
| Amplify to CodeBuild traceability | The release project has source type `NO_SOURCE`, so `resolvedSourceVersion` is always null by design. Traceability comes from the build environment `RELEASE_SHA` and `RELEASE_REASON=amplify job N`. For the 10 latest builds (jobs 1694 to 1705) each `RELEASE_SHA` equals that Amplify job's `commitId`. The build log prints `Commit: <sha>`, the `EXPRESS49_LIVE_COMPARISON` package-hash match (for example `wecare-checkout` v424 `packageMatches: true`), and "Everything is current; nothing deployed" when no function changed. |
| Lambda | 80 functions; 75 with `live`, all 75 `live` CodeSha256 equal to `$LATEST`; no alias routing config. The 5 without `live` are not API targets (30.2). |
| API Gateway | `zllr9lrg7j`: 373 routes, 78 integrations, 0 orphan integrations, 373/373 routes on `:live`. `rcjr7v32bd`: 2 routes, on `:live`. No REST APIs. Superseded: "75 integrations end in `:live`" (22.3) and the travel alerts unaliased rows (22.3, 24.3). |
| Later heads (#3718 to #3723) | Not traced in this pass. |

### 31.4 Security
| Area | Status | Evidence and owner action |
| --- | --- | --- |
| Access Analyzer | verified complete | Analyzer available and ACTIVE, 13 ACTIVE findings (as in 30.3). Read-back: the 7 OIDC roles trust only `repo:wecare-digital/wecare-digital:ref:refs/heads/wecare.digital` with `aud sts.amazonaws.com`. Both Cognito roles are scoped to identity pool `us-east-1:471c2c38-...` and have no attached or inline policies, so they grant nothing. `wecare-arogya-booking` is public through its function URL (auth NONE, CORS `https://wecare.digital`), the intended public booking endpoint. Archive: awaiting authorization. (listed) |
| IAM users | awaiting authorization | 4 users; account MFA on; root access key present. `wecare-admin`: AdministratorAccess, MFA, access key created 18 Sep, last used 8 Oct (unused for 72 days). Owner action: deactivate that key or record why it is kept. `asterisk-ivr-service`: no console, key created 15 Oct, used 19 Dec by Lambda, inline policies `AllowLambdaInvoke` and `IVRAccess` only. `wecare-xacct-reader`: no password, keys or policies (unused). Owner action: delete or keep. `wecare-user` admin without MFA is an accepted exception (section 9). |
| Root access key | awaiting authorization | Dependency confirmed again: this pass's AWS MCP session is root, and GuardDuty has 1 ACTIVE finding `Policy:IAMUser/RootCredentialUsage` (severity 2, updated 19 Dec). Migration and retirement plan: `docs/runbooks/ROOT-ACCESS-KEY-RETIREMENT.md` (map callers from CloudTrail, create scoped roles by PR, move the AWS MCP and CLI callers to roles, watch 7 days, deactivate, watch 7 days, delete). Owner authorization needed for each step. Not revoked or deactivated. |
| Handler-level authorization | verified complete | `API-AUTHORIZATION-REGISTER.json` lists 353 of the 373 live `zllr9lrg7j` routes. The 20 not listed: 17 `/travel/*` routes (Origin allowlist, per-IP limits and daily caps in `travel-flights` and `travel-activities`; HMAC tokens in alerts confirm and unsubscribe; Cognito token in `travel-share`) and `GET`/`POST /razorpay-shipping-info` (stateless, fee always 0, no COD) plus `POST /razorpay-abandoned-checkout` (signature checked when present, PII-safe). All are public by design; none was treated as a vulnerability. JWT was not applied (A19 stays an owner decision). Regenerating the register with `scripts/audit_api_authorization_register.py`: not run. (verified complete for the probed set; register drift found) |
| Backup | verified complete | PITR ENABLED on 81 of 81 tables, re-read for TravelAlerts, travel-share-records, vayulok-rate-limit and recovery-20261215 (35 days). Backup selection gaps are unchanged from 30.4. 28 USER on-demand DynamoDB backups exist (Oct to Dec, including `-recovery-` copies). A18 asked to delete 4. Owner action: choose which, if any, after the recovery review in CLEANUP-STATUS. |
| GuardDuty | verified complete | Detector ENABLED (CloudTrail, DNS, flow, S3 data, EKS audit, EBS malware, RDS login, Lambda network). 1 active finding (root credential use, above). |
| Notifications | awaiting authorization | `wecare-alarm-notifications`: 1 email subscription, confirmed. `wecare-security-findings`: 1 email subscription, still `PendingConfirmation` (A16). Owner action: confirm the email. Open PR #3718 adds WhatsApp delivery. Security Hub CSPM: not subscribed (accepted exception, section 9). |
| Alarms | verified complete | 83 metric alarms, 83 OK, 83 with actions. A15 (Errors alarm on `wecare-release-automation-trigger`): none exists. awaiting authorization. |
| S3 | verified complete | 3 buckets: all four public-access-block settings on, `IsPublic` false. A17: `wecare-digital-mta-sts` has versioning on and rule `noncurrent-expire-30d-abort-mpu-7d` enabled, so A17 is verified complete. |
| Travel alerts ownership | awaiting authorization | Not in any CloudFormation stack (no stack matches; functions and table untagged), deployed by `scripts/deploy_travel_alerts.py`, outside the release-automation fleet (`auto_release.py` has no travel-alerts entry). Rule `wecare-travel-alerts-daily` ENABLED, `cron(30 3 * * ? *)`. Owner kept the stack (section 29). Open question: should release automation own these functions? (verified complete (state); awaiting authorization (ownership)) |
| `release-automation-trigger` errors | verified complete | Consistent with 30.1 b. Extra evidence: 29 handled `release build limit reached; reconcile will cover` lines on 18 Dec (16) and 19 Dec (13) are the caught `AccountLimitExceededException`, not errors. From 18 Dec 03:00Z, 258 invocations and 2 errors (the 02:56Z and 02:57Z tracebacks fall in the 02:00 hour, before the 03:42Z fix). Log retention 30 days. No new failure, so no source change. |

### 31.5 FinOps (December 1-18 compared with November 1-18, gross `UnblendedCost` excluding Credit and Refund)
Two Cost Explorer calls in this pass (USD 0.01 each) and one `ListExports`. Both succeeded on the first try.
| Measure | Nov 1-18 | Dec 1-18 |
| --- | --- | --- |
| Gross | 140.43 | 236.62 (+96.19) |
| Credits | Nov 1-30 credits -251.07 equal Nov 1-30 gross | -236.62 |
| Net | 0 | 0 |
| Realized savings | none | none |
Dec 1-18 by service (Nov 1-18 in brackets): Kiro 116.13 (111.15), Amplify 40.94 (10.20), Business Support+ 26.10 (1.55), CodeBuild 21.42 (0.30), CloudWatch 5.40 (4.42), Secrets Manager 4.61 (3.86), S3 4.57 (0.55), GuardDuty 3.38 (0.00), Lightsail 2.87, Cost Explorer 2.70 (0.51), KMS 2.46, API Gateway 2.22. These match the independent figures. By record type, December is FlatRateSubscription 116.13 (Kiro), Support 26.10 and Usage 94.39. Billing export: `bcm-data-exports ListExports` returned 0 exports (none configured). This supersedes the two blocked rows in 30.1 d. Deployment churn: 26 of 138 first-parent commits since 18 Dec 08:00Z were docs-only, and each still ran an Amplify build and a release CodeBuild. The owner already declined the levers that would change this (docs-only skip, batching, plan changes), so nothing is proposed.

### 31.6 Kiro repair (Step 4)
verified complete (harness and existing live evidence); further live runs blocked. Live: workflow 50474865260 (Auto-merge, success) repaired #3713, produced `debdb095d`, and pushed normally (given; not repeated). Local isolated Git fixtures, `scripts/test_auto_merge_repair.py` 38 passed on `00efa9059`: `test_protected_conflict_escalates_and_agent_is_not_run`, `test_stale_head_and_concurrent_update_are_never_forced`, `test_timeout_fails_the_step_without_artifact`, `test_retry_exhaustion_uses_durable_markers`, `test_agent_output_failures_are_rejected`, `test_agent_job_never_holds_the_push_token`, `test_push_is_never_forced`. Workflow: `timeout 20m kiro-cli`, job `timeout-minutes: 30`. Another live run would need `KIRO_API_KEY` plus a test PR, which the one-PR limit rules out. No test PR or remote test branch was created.

### 31.7 Approval register reconciliation (section 10)
| ID | Status |
| --- | --- |
| A1, A2 (paid journey; flag stays off) | awaiting authorization |
| A3 (QA credentials and recipients) | blocked |
| A4, A6, A7 (unchanged) | awaiting authorization |
| A8 (awaiting authorization: KMS 95369e23 deletes on 2026-12-25 unless cancelled) | awaiting authorization |
| A9 (Apple Team ID, Android SHA-256) | blocked |
| A10 (V10 file, V9 directive, 37-item matrix) | blocked |
| A11 (billing reads in 31.5 succeeded) | verified complete |
| A12 (code-scanning and Dependabot APIs return 403, see 30.7) | blocked |
| A13 (220 warnings, cap 224) | verified complete |
| A15 (no alarm exists) | awaiting authorization |
| A16 (email confirmation pending) | awaiting authorization |
| A17 (rule present) | verified complete |
| A18 (28 user backups; choose which) | awaiting authorization |
| A19 (handler auth verified; JWT is a design decision) | awaiting authorization |
| A20 (PR #3655) (merged 2026-12-19T07:45:54Z) | verified complete |

### 31.8 Closure on 19 Dec 2026 — CLOSED WITH EXPLICIT BLOCKERS

Account 775261844268, us-east-1. Source 74751b43ba89f4328840f75f51c37dfd0c02c111 on #3724. This evidence edit follows the tested source. Deployment lock and exceptions retained.

| Item | Status | Evidence and action |
| --- | --- | --- |
| Flights #3715 and #3723 | verified complete | src/components/flight/link.ts accepted inherited keys, impossible or reversed dates and mismatched return legs. Constructor regression failed before correction. scripts/check_flight_link.mjs covers exact airports, IATA format, stale dates and malformed tokens. FlightSearch clears stale dates. Python airline tests cover ITA, TAP and KLM. |
| Script retention | verified complete | Retain the 20 tools assessed in 30.1. node scripts/audit_script_references.cjs exited 0 with 490 scripts, 420 wired, 70 operational and zero review candidates. Documentation references alone do not establish execution. |
| Branch cleanup | verified complete | GitHub compare against c7e81da and git diff of 711b41d showed eight identical lines plus the heading now numbered 29. Deleted only chore/register-owner-approvals-20261219 and verified absence via git ls-remote. |
| Deployed baseline | verified complete | c7e81da3f5a2b7b2fbb10cebc0d34743cee970f1 → GitHub push 50486695931 → Amplify d22dm4b0jn71jw job 1711 → wecare-release-automation:9be91134-3f5c-4de3-a96d-baf790523f01. All succeeded. CodeBuild log contains this SHA alongside a second revision. Builds 1ebcf33a and 87e91585 contain f2a7ab4 and f5a1180 respectively. |
| New source release | blocked | No approved release observed for 74751b4. Alias comparisons establish deployed byte parity only. No artifact manifest ties all packages to this commit. |
| Trigger | verified complete | No demonstrated current defect. CloudWatch GetMetricStatistics Sum and Logs Insights 81e294ec-5eb7-4af4-8161-12fe40a21834 for wecare-release-automation-trigger through partial Dec 19 UTC. The 28 errors include 11 on Dec 15 without readable logs and 17 on Dec 16–18 matching exception lines. 474 was an earlier invocation snapshot. Zero after the fix refers to a later window (30.1). No source change. |

| Dec UTC | Invocations | Errors | Log START | AccountLimitExceededException lines |
| --- | ---: | ---: | ---: | ---: |
| 1 | 15 | 3 | unavailable | unavailable |
| 2 | 25 | 0 | unavailable | unavailable |
| 3 | 12 | 0 | unavailable | unavailable |
| 4 | 16 | 0 | unavailable | unavailable |
| 5 | 27 | 0 | unavailable | unavailable |
| 6 | 98 | 0 | unavailable | unavailable |
| 7 | 63 | 0 | unavailable | unavailable |
| 8 | 20 | 0 | unavailable | unavailable |
| 9 | 95 | 0 | unavailable | unavailable |
| 10 | 29 | 0 | unavailable | unavailable |
| 11 | 40 | 0 | unavailable | unavailable |
| 12 | 31 | 0 | unavailable | unavailable |
| 13 | 23 | 0 | unavailable | unavailable |
| 14 | 39 | 0 | unavailable | unavailable |
| 15 | 85 | 11 | unavailable | unavailable |
| 16 | 20 | 3 | 18 | 3 |
| 17 | 25 | 12 | 25 | 12 |
| 18 | 144 | 2 | 144 | 2 |
| 19 | 131 | 0 | 132 | 0 |

Dec 16 logs cover part of the day. Dec 19 START exceeded the metric by one at read time.

#### Access Analyzer and IAM

ListFindings ACTIVE, ExternalAccess. Intent is provisional until the owner validates each trust relationship. Federation alone does not demonstrate another AWS account used the role.

| Resource | Type and exposure | Assessment | Status | Owner action |
| --- | --- | --- | --- | --- |
| wecare-digital-cognito-unauth-role | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm identity pool and audience |
| wecare-digital-cognito-auth-role | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm identity pool and audience |
| AWSReservedSSO_AdministratorAccess_39eb59d8bf7f2071 | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm SSO assignments and provider |
| AWSReservedSSO_SystemAdministrator_5993d0f8cdc999d9 | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm SSO assignments and provider |
| wecare-payment-deploy-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-inbound-whatsapp-deploy-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-waba-management-deploy-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-staff-api-deploy-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-whatsapp-smoke-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-whatsapp-analytics-deploy-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-amplify-frontend-release-oidc | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm repository, ref and audience |
| wecare-arogya-booking | AWS::Lambda::Function public | remediation review | awaiting authorization | Restrict anonymous invocation unless approved |
| AWSReservedSSO_ChatGPTAmplifyLogsReadOnly_1a27b5e738493611 | AWS::IAM::Role external federated | likely intentional | awaiting authorization | Confirm SSO assignments and provider |

| Item | Status | Evidence and owner action |
| --- | --- | --- |
| asterisk-ivr-service | awaiting authorization | IAM GetAccessKeyLastUsed, active since Oct 15, last Lambda Dec 19 07:15 UTC. No MFA. AllowLambdaInvoke and IVRAccess allow scoped Lambda, S3 and logs plus Polly synthesis, CloudWatch metric writes and Transcribe on *. Move workload to a role or stage rotation with a call test. Require MFA for interactive access. |
| wecare-admin | awaiting authorization | Active since Sep 18, last STS Oct 8 15:33 UTC. AdministratorAccess and AWSManagementConsoleBasicUserAccess, one MFA device. Prioritize removal after dependency review, prefer temporary credentials. |
| Root key | awaiting authorization | Identify callers via CloudTrail and job owners, replace with scoped roles, validate each job and recovery access, then authorize staged deactivation, observation and retirement. |
| Security | blocked | GuardDuty enabled. DescribeAlarms found 83 metric alarms with enabled actions, 12 Errors alarms, none directly dimensioned to the trigger. A15 review coverage. A16 security-findings Lambda confirmed, email pending. Confirm and verify receipt. No test message sent. All three S3 bucket policies nonpublic with four public access blocks each. |
| Security Hub CSPM | awaiting authorization | Owner to approve subscription and spend. |
| API zllr9lrg7j | blocked | python scripts/audit_route_auth.py --api zllr9lrg7j --gate --require-source-coverage exit 1. 373 routes, one gateway JWT, 322 handler auth detections, 11 allowlisted, no missing source or dangling target. Fourteen additional anonymous routes are public travel reads/actions and stateless shipping GET/POST. No protected bypass demonstrated. Static detection cannot attest each method. Reconcile classifications and A19 without relaxing checks. |
| Travel alerts | verified complete | Keep decision stands (29). scripts/deploy_travel_alerts.py provisions directly. No CloudFormation tags on run or subscribe. EventBridge wecare-travel-alerts-daily enabled 03:30 UTC targets unqualified run. Four aliases now v2. Unqualified API integrations 0nnpzcg, gudm2mr and tzuj2nu are unused drift. All routed travel alerts targets use live. |
| Scheduled backups | blocked | ListRecoveryPointsByBackupVault, DynamoDB COMPLETED with BackupPlanId. PITR remains separate. Check TravelAlerts next scheduled job and authorize selection for the two other gaps. |

**missing (3)** stack-wecare-digital-TravelAlerts, wecare-travel-share-records, wecare-vayulok-rate-limit

**2026-12-19 (78)** stack-wecare-digital-AIInteractionsTable, stack-wecare-digital-AIProviderPolicyTable, stack-wecare-digital-AgentApprovalsTable, stack-wecare-digital-AuditLogsTable, stack-wecare-digital-AutomationRulesTable, stack-wecare-digital-BulkJobsTable, stack-wecare-digital-BulkRecipientsTable, stack-wecare-digital-CartTable, stack-wecare-digital-CatalogCacheTable, stack-wecare-digital-CommerceKeys, stack-wecare-digital-ContactsTable, stack-wecare-digital-ConversationHistoryTable, stack-wecare-digital-ConversationMetaTable, stack-wecare-digital-CrmActivities, stack-wecare-digital-CrmLeads, stack-wecare-digital-CrmOpportunities, stack-wecare-digital-CrmPipelines, stack-wecare-digital-CrmStages, stack-wecare-digital-CustomerSessionsTable, stack-wecare-digital-DLQMessagesTable, stack-wecare-digital-DLTTemplates, stack-wecare-digital-DocumentHistoryTable, stack-wecare-digital-DocumentTable, stack-wecare-digital-DownloadGrantsTable, stack-wecare-digital-FaqTable, stack-wecare-digital-FlowDraftTable, stack-wecare-digital-FlowLogTable, stack-wecare-digital-FlowRegistryTable, stack-wecare-digital-FlowSubmissionTable, stack-wecare-digital-IdentityClaimsTable, stack-wecare-digital-InvoiceAssetsTable, stack-wecare-digital-InvoiceDeliveryLogTable, stack-wecare-digital-InvoiceItemsTable, stack-wecare-digital-InvoiceSequenceTable, stack-wecare-digital-InvoicesTable, stack-wecare-digital-LinkClicksTable, stack-wecare-digital-MediaFilesTable, stack-wecare-digital-MessagesTable, stack-wecare-digital-NotificationAttempts, stack-wecare-digital-NotificationDeliveries, stack-wecare-digital-NotificationEvents, stack-wecare-digital-NotificationOutbox, stack-wecare-digital-OrderTable, stack-wecare-digital-PartnerLedger, stack-wecare-digital-PartnerWallet, stack-wecare-digital-PaymentAttemptsTable, stack-wecare-digital-PaymentsTable, stack-wecare-digital-ProductsTable, stack-wecare-digital-PstnSoftphoneSessions, stack-wecare-digital-PushTokensTable, stack-wecare-digital-RateLimitTable, stack-wecare-digital-RazorpayWebhookLogTable, stack-wecare-digital-RequestStatusHistoryTable, stack-wecare-digital-ScheduledMessagesTable, stack-wecare-digital-SecureFilesTable, stack-wecare-digital-SeoToolsTable, stack-wecare-digital-ServiceRequestsTable, stack-wecare-digital-ShortLinksTable, stack-wecare-digital-SiteLanguageCache, stack-wecare-digital-StaffSessionsTable, stack-wecare-digital-SystemConfigTable, stack-wecare-digital-SystemEventTable, stack-wecare-digital-TemplateAnalyticsTable, stack-wecare-digital-VoiceAwsTable, stack-wecare-digital-VoiceCDRTable, stack-wecare-digital-WebhookDedup, stack-wecare-digital-WhatsAppCallingTable, stack-wecare-digital-WhatsAppGroupTable, stack-wecare-digital-WhatsAppInboundTable, stack-wecare-digital-WhatsAppOutboundTable, stack-wecare-digital-WhatsAppPhonesTable, stack-wecare-digital-WhatsAppTemplateFlowMappingTable, stack-wecare-digital-WhatsAppTemplateRegistryTable, stack-wecare-digital-WhatsAppVoiceTable, wecare-arogya-bookings, wecare-mattercount, wecare-recovery-20261215-attempts-nov27, wecare-release-automation-RetryLedger-19I50R3QS8D2N

#### Lambda parity

ListFunctions, ListAliases and GetFunctionConfiguration. All 76 live aliases matched $LATEST CodeSha256 at read time. Five functions have no live alias. Review alias need separately.

| Function | Live version | CodeSha256 | Status |
| --- | ---: | --- | --- |
| stack-wecare-url-shortener | 128 | MgiMgzRCgChIvCnrOcB6aYYE3SLlWC+y34dPrALiY64= | verified complete |
| wecare-arogya-booking | None | - | awaiting authorization |
| wecare-auth-middleware | 126 | Q+1Ir8yMee+3WinqJ6BAm8fPQzvS+BTmIDNgGQhoDc4= | verified complete |
| wecare-automation-rules | 123 | vmygo+/7NyKjNQEl7KfC0BRJ/Ck5QGSk0QlskYYQg9g= | verified complete |
| wecare-billing | 129 | PpPQ4yjI3bsrRfjrtOuX8ksGLxHv5lTJsg3ykkjzVEg= | verified complete |
| wecare-blog-public | 7 | gsZmVo6Btaq9XA0BGXhbxP06C71YZNZ1zQInyfnDb4c= | verified complete |
| wecare-bulk-job-control | 134 | wB+i5L1vx1RXSJWCfx5wzY+T4c2lXqSnXe7AUQzpeU8= | verified complete |
| wecare-bulk-job-create | 130 | KmnZeoPxeVAoZpqqSfAhOJl3/RzjsOrQsQONbbC9eVQ= | verified complete |
| wecare-bulk-worker | 130 | scuqrx72q7naRqvgq1ey02OJnyUqud3CuFc5whlJY20= | verified complete |
| wecare-catalog-management | 127 | +fUP9cOrhRsWhevABQBZnU7x3cThvGBJn90iJRzmzNU= | verified complete |
| wecare-catalog-media | 10 | HKMSAUzOLGWBEPUbnkolbFYyfRxZOkEbqaCZZ/J9GF0= | verified complete |
| wecare-checkout | 424 | y8d4kLYVmrg6CLvd98q5YM92JSE9782OjYlp8mm90Zk= | verified complete |
| wecare-cognito-custom-message | 8 | w4HGiq9tz8DCQFPlCT2XALwovApqWEVQ1/9qdcaN3cE= | verified complete |
| wecare-commerce | 307 | y8d4kLYVmrg6CLvd98q5YM92JSE9782OjYlp8mm90Zk= | verified complete |
| wecare-contacts | 149 | gtf3QzbnK7sqc/QZ2xG28kXGUQGJbujTYQpoSOhAQL8= | verified complete |
| wecare-conversation-meta | 123 | akiF7KRmgQJGk9HNZK/gIgN1Wz5Qr2tLQA/GjfQhYxQ= | verified complete |
| wecare-crm | 122 | Zp/nnnQ6xF23g2jYNAGIEqLaV6KGcmZ2ecLSRBLHczI= | verified complete |
| wecare-customer-invoice | 100 | twBTIkC96NMkBBh8WtG2xyrRINl8X3JY1nEUA3u5kF4= | verified complete |
| wecare-customer-orders | 109 | +VN3lMKw89p5v81zBhchDaMXlEtLZNiKW1puacD5v7U= | verified complete |
| wecare-customer-profile | 127 | zGZ1HnqNrxa4u1QM2b8vrSTixbhhKBd3IcteaBtcIMY= | verified complete |
| wecare-customer-registration | 105 | zUPEvFeIEQBlGCBS291RWE7vJoK+H1kIYn5HXfi0raM= | verified complete |
| wecare-customer-session | 108 | bhamwRVd0usXLIqA02x5S48HwuvWgDbitRHpI+LH45g= | verified complete |
| wecare-customer-web-auth | 1 | aQ0E6+cxSc2IWnZVVvojYPAUouDzG6Y1+e8haZnRZWQ= | verified complete |
| wecare-customer-whatsapp-auth | 23 | LnyiNgRtbyl2UlJRJlPdFp7U3CQ+RWAXBEu4RNMKmYg= | verified complete |
| wecare-dlq-replay | 130 | R/ubgLQZj6xm2ltt2CZq03hfO1fWOEAbdWDreuKWZks= | verified complete |
| wecare-docs-scraper | 33 | abcac9b7c7ad780b699264084857810a5a5aeef24f924689dc17776bef6875f6 | verified complete |
| wecare-email-verification | 109 | dqoRGpKJ2ncCoQSXt7KLsY5jjJntoefpp0oqotoHUvc= | verified complete |
| wecare-faq-handler | 130 | SHYuNRI5UrXDLmK0gjMwqjGCb5B7sKLp8G+cGM3Crik= | verified complete |
| wecare-get-miss-redirect | None | - | awaiting authorization |
| wecare-inbound-whatsapp | 295 | yPcNfNWL64hFrTa//rewhxBP+FFdLL6aBdew0f9zm5Y= | verified complete |
| wecare-invoice-engine | 387 | 7gyf+AiBPjTbtRsu9RZO6c2WSasTCIHt3OqhBIAM3jk= | verified complete |
| wecare-log-retention-enforcer | None | - | awaiting authorization |
| wecare-marketing-ads | 135 | oPGd1/Rrwf4P38doFnGKcV63/SlXUQximt90B2lxstY= | verified complete |
| wecare-mattercount | 1 | 0UqPimDqm+uGbmyZZU3CM5Es6GKS1ve5IFuW0eDKe1Y= | verified complete |
| wecare-media-cleanup | 127 | mpdCWhF6Y4myRPixrCo7gxN5qshccN20oQy5acCik6w= | verified complete |
| wecare-messages-delete | 138 | hY5EGB3PSm4gtGzk30rvL7VUT5fECOzvvqJ/3N6StGs= | verified complete |
| wecare-messages-read | 146 | xOLmDX3AzHof65N5F72VynVB3Lm7e9iABVn+Gl19yAY= | verified complete |
| wecare-native-catalog-admin | 80 | lzHiLJNX/lKzBK3R9b0DfwyQLE8S39jzTZTNRpRfU8M= | verified complete |
| wecare-notification-worker | 137 | +JYwohffox5cRsiSGPWiJ8Tpusxs33UhOz9m9fLy5Gc= | verified complete |
| wecare-ops-alerts | 1 | NtsXKmHzkwTe8P0GFhD98tSk1Ssm0EH03PSk3E1vrII= | verified complete |
| wecare-outbound-email | 130 | m81CtIiF/MpGU9BroKiNUxkt4bgbOlu84/DQAds4GEM= | verified complete |
| wecare-outbound-sms | 128 | n7SNNu7BK3k+Vs1Ya8vb5l9i/P14eqoWYk5sNyG4uXo= | verified complete |
| wecare-outbound-whatsapp | 352 | B5UHrCOvvHwx3ifmqy718It/ic1vBo8vhriD0fi7OQo= | verified complete |
| wecare-partner-onboarding | 134 | pL32E0DNwzgcLOqyrYUX+z+f1Jo3uggJfC6E5wS6doc= | verified complete |
| wecare-partner-token-refresh | None | - | awaiting authorization |
| wecare-payments-read | 135 | qZZhplbsjPcR/0RK79uHHzOJo0pWYf9yhV+xTrZh+kY= | verified complete |
| wecare-plivo-answer | 140 | mthBFF/ZvoPjJTKtYhxvp9gxWc11u9uARtwPpRWMiv4= | verified complete |
| wecare-product-image-gen | 207 | nCvflFG7sO1clNP0VA8rLerILzgaiG8rm+nBF910Fpk= | verified complete |
| wecare-pstn-softphone | 113 | IV23EuVZLNJOlOqwVZtoOoAZTHuNg5QYM9dyNUvRfn8= | verified complete |
| wecare-push-notifications | 130 | lArU0XS7Smumh3SfQ23DD2hldRaqXoiK5ywfeOf7fQw= | verified complete |
| wecare-razorpay-abandoned-checkout | 3 | 8pk9HmZ9gS69alKBXFriW1bvW8xhqcZ5iQDzPU5nsQU= | verified complete |
| wecare-razorpay-shipping-info | 1 | PaWbvafZw6BtBdntFDf6uVu5x4YqULj9l8Q3/uQkgWA= | verified complete |
| wecare-razorpay-webhook | 367 | DC2aycJ8ZAvV1p1ULlFtQVA77Sz1U27mM8w6wCHhOGQ= | verified complete |
| wecare-rcs-dlr | 133 | YwHVEq7VRLRhdd6d0dtNtU95Ee70bBJ1qAJU1uiHUK8= | verified complete |
| wecare-rcs-send | 133 | RlqcAUPFtBfBywtBsb8ASMhEbKnp+GCdmJ26o4JevNA= | verified complete |
| wecare-release-automation-trigger | None | - | awaiting authorization |
| wecare-scheduled-messages | 133 | 1ubz3rQaEnJWjS4KxBWJ/Xmzc4R5k+LisNNuscv8M2k= | verified complete |
| wecare-secure-files | 279 | 08lEqpTGk/DKJGqEjWOdTcN4Ij/GQVk3IoIRzOP2DeI= | verified complete |
| wecare-seo-tools | 3 | 69vDRTU2Nm4KDrkwTojNcTnkNxv1Xb4ou1HKAsJYagU= | verified complete |
| wecare-service-api | 336 | uVZrO9Ksz14T5Zvq/sQVKZRktxZpz/ukO8UWEN2g3LM= | verified complete |
| wecare-service-requests | 112 | /3qdS6tFbhaP5lUIjh4JvNYnQXYkHGDSmb2OGeufnyo= | verified complete |
| wecare-site-language | 16 | 2bCbVy/BElrCD5fwsycZ1VwI4Bbqt0Wa/+uA8CjlqT8= | verified complete |
| wecare-sms-aws | 134 | Fdq9BXjMk4W8AfyUlZy0lWm54Dsb8CcAIpLis4es5oU= | verified complete |
| wecare-system-cleanup | 146 | KDNmoTZaS+B2nwNleCBRIfutl4S4eLOn3yCs/shIMSI= | verified complete |
| wecare-template-analytics | 127 | rp4Hd7X4CvOEovb0mqxahlqi0lkGI5Ykxx9iCJAhDoA= | verified complete |
| wecare-travel-activities | 1 | JSbRFznrtUt+t3nhZBWqJkoafsXjjOolczBcP/k7FXo= | verified complete |
| wecare-travel-alerts-confirm | 2 | A/e4EjZUgWPQeP52KAUkFJObnu/zIgxvPt2urlJb+Ww= | verified complete |
| wecare-travel-alerts-run | 2 | uX0cNPO4CdKIX2C6F6selFlQGexv6mZ/aqGeXY6qQDQ= | verified complete |
| wecare-travel-alerts-subscribe | 2 | xxY3Wx1ssEc9eXt2Yk6RG4k88yeyEayZx71evmKzZgA= | verified complete |
| wecare-travel-alerts-unsubscribe | 2 | m+IWE77BBL2PCC7hpDl9DnpC6FK6v+XoXPELhRvhJ2Q= | verified complete |
| wecare-travel-flights | 19 | Qy0enLNf3RKY83/qMqClAgt4iVZNndW1p4espuEO7xc= | verified complete |
| wecare-travel-share | 3 | MhDwCmTWhwCvipG+o23xfN+BJ95nPrZ6wS6J2yXJ3q0= | verified complete |
| wecare-vayulok-environment | 23 | M0Vy8MBk0oYFXVNpJyWdoiGHHBAXqvnzkyHgeK+Fp9A= | verified complete |
| wecare-voice-aws | 129 | oqB8sTxFzmYQ9ZiXJ3ZoWR4U2HuCeAYF+shJ8T07K84= | verified complete |
| wecare-voice-cdr-read | 129 | fZUeT6JvXaznlMJgoQf0WEC+DdfmVIBE9ul3Eryhgb8= | verified complete |
| wecare-waba-management | 158 | TKyPzM9fk11RECkZlBcwEm+ndb7AML00IQG4t1jxYpg= | verified complete |
| wecare-whatsapp-analytics-export | 4 | 69Z/7bVqN93RPU89621qTkkIjBbyefZMwNixJM9WanM= | verified complete |
| wecare-whatsapp-business-api | 511 | uxYifj+gcL86LKhWejPjrGu0k17u7Jg8AhBKROe1xVA= | verified complete |
| wecare-whatsapp-calling | 168 | joBcsXkIt8cCn2AU5S3zmBF1FXXbhXUe8UlHLfJAL6g= | verified complete |
| wecare-whatsapp-template-management | 166 | gejzoTolU09uu1btxPAluG7yQ2pMHyeJhXAWysEchs8= | verified complete |
| wecare-whatsapp-voice | 139 | c7opdEYTkZ0vV0EkY18wE5C5dDWuKnKRJsOHKO+FQVs= | verified complete |

#### Gate evidence

Local commands ran on 74751b43ba89f4328840f75f51c37dfd0c02c111, Node 26.15 and Python 3.14. Local runs have no GitHub ID. Initial Python setup inherited a missing profile (contracts exit 1, pytest exit 2 for each suite). Isolated dummy test credentials resolved collection. Initial design and adapter runs exited 1 before loading Playwright. Linked the installed QA dependencies locally. No tracked dependency or gate changes.

| Command | Exit | Status | Result and action |
| --- | ---: | --- | --- |
| npm run typecheck | 0 | verified complete | No diagnostics |
| npm run lint -- --max-warnings 224 | 0 | verified complete | 0 errors and 220 warnings |
| npm run build | 0 | verified complete | 1,505 generated pages, 1,424 blog posts, 453 editorial reviews |
| python scripts/check_release_contracts.py | 0 | verified complete | Includes 38 auto-merge repair tests with protected paths, stale heads, concurrent push and timeout using local fixtures. No live Kiro call or key needed. Live repair 50474865260 was not repeated. |
| python -m pytest -q tests/python | 0 | verified complete | 656 passed including airline casing, malformed alert tokens and unauthenticated legal acceptance |
| python -m pytest -q scripts/test_*.py | 1 | blocked | 294 passed, 2 failed under Bash 3.2 and BSD wc. Require full Linux CI evidence. |
| python -m pytest scripts/test_release_package_scope.py -k 'plain_string_secret or round_loop_exit_code_in_bash' | 0 | verified complete | Both failed cases passed unchanged with Bash 5.3 and GNU wc. 15 deselected. |
| npm run qa:public-design | 0 | verified complete | 40 reported passing checks |
| node --test scripts/check_flight_*.mjs | 0 | verified complete | 20 passed, 0 skipped |
| node scripts/verify_custom_checkout_adapter.mjs | 0 | verified complete | 24/24 mocked scenarios |
| node scripts/verify_payment_status_behaviour.mjs | 1 | blocked | 33/34 mocked browser cases. CANCELLED at 1024px saw only verification copy. Exact scenario by name exited 0 on isolated retry (1/1). Timing remains unresolved. |
| scripts.audit_api_authorization_register.probe() | 0 | verified complete | All 11 predefined anonymous GET checks returned 401. Unknown-role and caller checks also ran in test_lambda_auth_hardening.py. |
| node scripts/audit_public_acceptance.mjs | 1 | blocked | Live desktop, 55 results. 43 automated passes, 1 sign-in gate and 11 failures. Deployment fingerprint changed mid-run. Triage Nano Climate timeout, MatterCount links and accessibility, seven service policy checks and two legacy checkout redirects (31.2). No single-revision acceptance claim. |
| Integration after concurrent merges | 0 | verified complete | Integrated eaf644dc2 (#3725–3728), retained #3725 realDate and consolidated tests in check_flight_link.mjs. On d9095d9e1706c6dbb95293c5ac7ee0ea62564e7f, node --test scripts/check_flight_*.mjs passed 24/24, npm run typecheck and eslint on both changed files exited 0. |
| Full gates on integrated revision | — | not run | Earlier suite evidence applies only to 74751b4. No audit restart. Hold merge and deployment pending CI, consistent acceptance evidence and owner decisions. |

API Gateway v2 get_routes and get_integrations matched all 353 recorded targets and gateway auth modes for this API, including 290 staff, 15 customer-owner, 12 provider-signed and 36 public routes. The other 20 cover travel and Razorpay. Alert confirmations and unsubscribe require signed tokens. The abandoned-checkout handler treats submissions as untrusted informational events and grants no payment authority. Keep them outside payment decisions.

#### FinOps and unresolved owner decisions

| Item | Status | Evidence and action |
| --- | --- | --- |
| Dec 1–18 UTC costs | verified complete | CE GetCostAndUsage UnblendedCost by SERVICE and RECORD_TYPE, exclusive end Dec 19. USD 236.62 gross (116.13 subscription, 94.39 usage, 26.10 support), −236.62 credits and 0.00 net rounded. Kiro 116.13, Amplify 40.94, Support+ 26.10, CodeBuild 21.42, CloudWatch 5.40, Secrets Manager 4.61, S3 4.57, GuardDuty 3.38, Cost Explorer 2.70, Lambda 0.24. CodeBuild differs from the prior figure by one cent. |
| Billing export | blocked | BCM Data Exports ListExports returned no entries on one successful request. No export file available for reconciliation. Owner to identify any separate export location. |
| Cost controls | awaiting authorization | Exclude documentation-only releases after confirming path dependencies, deduplicate successful builds by source SHA, retain bounded repair retries, review Kiro seat utilization and Support+ before renewal. No savings claimed. |
| Paid journey A1 | not run | Owner-controlled pay-click evidence, settlement and refund remain outstanding. Checkout activation stays off. |
| A3, A9 and devices | blocked | Supply QA accounts and recipients, Apple Team ID, Android SHA-256 and physical devices for native and WebView coverage. |
| A4, A6, A7, A8 | awaiting authorization | Decide bulk send trial, environment spend cap and scraper image option. Confirm KMS 95369e23 retirement before Dec 25 13:37 UTC if recovery is needed. |
| A10 and A12 | blocked | Provide missing matrix and directives and grant scanning alert read access. |
| A15, A16, A18, A19 | awaiting authorization | Review trigger alarm, confirm security email, select on-demand backup candidates only after verifying ownership and decide staff JWT coverage on destructive methods. |
| Operational ownership | awaiting authorization | Decide release automation ownership of the four retained travel functions. Review unused wecare-xacct-reader before retirement. Root migration must include aws-mcp and deployment callers identified in 31.4. |
