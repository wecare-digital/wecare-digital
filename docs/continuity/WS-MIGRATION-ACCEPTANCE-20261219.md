# WS migration acceptance register — 19 December 2026

Source baseline: `eb1cc4d9b04d7f7da00a7bf392167c4d68c274fc` (default branch `wecare.digital`); design-reference PR #3728 at its initial head `c42dd8f1fa83213b623ba4598e3ae3d3511abb39`. PR #3728 subsequently merged as `eaf644dc2318daa3f9dd925d62dfb15f160e0670` with the identical source tree; production deployment is not established. Recursive Git tree returned 2,264 entries, not truncated; no AGENTS.md found. This is a source census, not live functionality certification. All route rows remain **blocked for retirement** until the stated acceptance passes. Destinations marked proposed are not implemented routes.

## Complete legacy route-file census

| Legacy route | Candidate WS destination | Capability / gap identified | Priority | Required acceptance |
| --- | --- | --- | --- | --- |
| `/workspace` | /ws | Dashboard metrics, navigation and operations shortcuts | P1 | Compare all cards/actions, routes, scope and loading states |
| `/workspace/access` | /ws | Login entry and post-auth redirect | P0 | Signed-out return path, group access, logout and recovery |
| `/workspace/automation` | /ws/automation (proposed) | Rules, schedules, knowledge | P1 | All three views and server-owned saves, fixtures only |
| `/workspace/collect` | /ws/collect | CollectWorkbench and invoice/payment evidence | P0 | Quote, create, retry, receipt and delivery parity without live charge |
| `/workspace/commerce` | /ws/commerce | Orders; mutable product editor vs WS read-only price catalog | P1 | Orders search, legacy tab, product create/edit/variant/publish authorization |
| `/workspace/communications` | /ws/communications (proposed) | Inbox and management across WhatsApp/SMS/RCS/Email/Voice/Push; templates, flows, schedules, rules, delivery, webhooks, calling, analytics, usage, search, links, docs, WABA, onboarding | P0 | Every view/section/tool query, channel capability, approved recipient fixtures |
| `/workspace/content` | /ws/content (proposed) | Blog, SEO and short links | P1 | View/area query, draft/publish, discovery and short-link contracts |
| `/workspace/customers` | /ws/customers | Contacts, record selection, legacy operations vs mobile list | P1 | Contact deep link, CRUD/archive/locks/pagination, retention safeguards |
| `/workspace/engage/broadcast` | /ws/communications (proposed) | Broadcast composer | P0 | Template/recipient preview, approval and deduplication; no live send |
| `/workspace/engage/channels` | /ws/communications (proposed) | SMS, RCS, outbound voice, call history, email, push | P0 | tab and channel mapping; all existing provider controls |
| `/workspace/engage/inbox` | /ws/inbox | Full multichannel inbox vs WS WhatsApp-only reply; team metadata and phone-only history | P0 | channel/contactId continuation, all composer and team actions and history |
| `/workspace/engage/logs` | /ws/communications (proposed) | Delivery logs, channel filter and retry actions | P0 | Channel filters, status evidence, guarded retry, no live sends |
| `/workspace/engage/settings` | /ws/communications (proposed) | Channel settings entry links | P1 | Every config and provider route resolves with correct scope |
| `/workspace/engage/whatsapp/my-account` | /ws/partner-account (proposed) | Self-scoped WABA, wallet, ledger, messages, analytics | P0 | Partner-only shell, cross-tenant denial, no live top-up or message |
| `/workspace/payments` | /ws/payments (proposed) | Defaults, framework/timing, GST, ledger, configurable items, Collect/Vault redirect logic | P0 | view/tab/ledger/section/panel/item/search; money/receipt contract |
| `/workspace/platform` | /ws/platform (proposed); /ws/design-reference (merged source) | Architecture, Lambda, code repo, WA Graph, CORS and design reference | P0 | Tool permissions and view/tab anchors; static design preview |
| `/workspace/request` | /ws/request | Shared RequestWorkspace (compact on WS), Admin-only | P1 | order query, docs, response actions, links to orders/Vault/receipts |
| `/workspace/service` | /ws/services (proposed) | Service price/ledger/docs/logs, shipment tracking/pickup, Contribute and WhatsApp service logs | P0 | view/tab/search, service-specific actions, ownership and payments |
| `/workspace/task` | /ws/tasks (proposed) | Team inbox open/pending/resolved, assignee, tags, notes, transitions | P1 | State transitions and scope across roles |
| `/workspace/vault` | /ws/collect?view=vault | Private upload, publication, quote/payment/access delivery | P0 | Owner scope, quote, signed access, receipt evidence, expiry/recovery |

Evidence: each row maps to its corresponding `src/pages/workspace/**/*.tsx`; WS counterpart sources in `src/pages/ws/`. Existing WS routes: Home, Inbox, Collect, Customers, Commerce, Request, Settings. PR #3728 added Design Reference to the default-branch source. No new proposed route is claimed complete.

## Cross-cutting findings and acceptance

| Priority | Source evidence | Required acceptance |
| --- | --- | --- |
| P0 | `src/components/ws/WsAuthShell.tsx`, `src/hooks/useUserRole.ts`, `src/components/WorkspaceShell.tsx`: both auth skins use Cognito; legacy shell redirects Partner but WS previously accepted every authenticated role. | Staged WS UI gate resolves role before rendering any staff page. Positive Admin/Operator/Viewer, negative Partner/unknown and signed-out browser tests on every WS route; legacy tenant link remains available. API checks remain authoritative. |
| P0 | `src/lib/recordIdentity.ts`: six staff record destinations remain legacy (contact, message, order, invoice, service, link). | Enumerate real callers; preserve encoded ID/search, channel, query arrays and hash; never redirect unmapped identities. |
| P0 | `src/pages/_app.tsx`, `next.config.js`, `scripts/check-retired-public-pages.cjs`: static export, explicit WS private routes, separate auth/shell and CSS. | No server-only page redirects, enumerate exported paths, noindex/nofollow and sitemap exclusion, test trailing slash and deep reload via static host. No blanket rewrite. |
| P0 | `docs/continuity/API-AUTHORIZATION-REGISTER.json`, `architecture/inbox-read-rollout.md`, `architecture/whatsapp-inbound-release.md`: server-owned auth, scoped tenant and deduplication contracts. | Existing endpoint authorizers, handler ownership rules, index status and provider routes unchanged; approved isolated fixtures verify negative and positive use. |
| P1 | `public/manifest-workspace.json`: id and start_url both /workspace/, scope /. | Preserve id and scope; switch start_url only after verified login, launch, deep links, rollback and native app acceptance. |
| P1 | `src/styles/tokens.css`, `src/lib/design-tokens.generated.ts`, `docs/design/foundation/tokens/README.md`: canonical token source already exists; generated mirror and legacy compatibility styling. | Keep existing token generator and contract; lower legacy ratchets incrementally, do not reset budgets; compare visual states under WS scoped CSS. |
| P1 | `src/components/workspace/platform/DesignReference.tsx`, `scripts/verify_public_design_reference.mjs`: real gallery and fixture runner; source check alone is not visual evidence. | 280/320/390/768/1280px, fold cover, keyboard, RTL, forced colors, 200% zoom, reduced motion; exact release evidence with no provider action. |
| P1 | `architecture/release-verification.md`, current `.github/workflows/ci.yml`, `scripts/check_pr_contracts.py`: current CI requires the scoped public release job on an exact synthetic merge; old architecture description is historical where it differs. | Verify actual current job against latest base/head, full type/lint/provider-free suite and static export. Exact successful Amplify revision and private release evidence, not green PR alone. |
| P2 | `src/components/ws/WsShell.tsx`, `src/config/navigation.ts`: distinct navigation and search inventories. | Only link to verified WS capabilities; retain legacy availability during migration and check keyboard navigation + search. |
| P2 | `src/styles/workspace.css`, `src/styles/workspace-shell.css`, `src/pages/_app.tsx`: legacy bundle still consumed by legacy routes. | Track CSS/bundle bytes and render performance at identical revision/environment; eliminate styles only with zero runtime consumers. No metric claimed before measured. |
| P3 | `docs/design/foundation/component-inventory.md` and existing design sample archive. | Keep one current reference and evidence provenance; reconcile old docs and remove only proven-unused files after rollback window. |

## 16-loop execution register

Fresh baseline: `dab7540bce024c4c5989ea78fc93c3ab8cf97829` (PR #3731, current default branch at audit). Prior PRs #3728, #3729 and #3731 merged; GitHub PR CI for #3729 and #3731 passed. No exact live Amplify revision or authenticated fixture results verified in this slice.

| Loop | Scope | Current state / next gate |
| --- | --- | --- |
| 01 | Authentication and roles | PARTIAL — reconcile outer/inner Partner route policies; local contract passed 146 policy cases, 16 source assertions and 20 legacy routes reconciled; approved user/tenant browser acceptance and exact deployment pending |
| 02 | Navigation and routing | PARTIAL — nine committed WS routes; legacy deep links remain until verified target parity; public native boundary hardened in candidate |
| 03 | Customers and CRM | PARTIAL — staged exact-ID lookup, stale-response cancellation, explicit failure/retry, and contact-specific WS Inbox link; authenticated action parity pending |
| 04 | Inbox and communications | PARTIAL — staged exact-contact history deep link independent of recent activity, scoped messages and reciprocal CRM link; remaining channel management, team actions and composer parity pending |
| 05 | Commerce | PARTIAL — product editor and search parity pending |
| 06 | Collect, payment, Vault | PARTIAL — ledger/defaults/timing and financial fixture parity pending |
| 07 | Requests and services | PARTIAL — shared RequestWorkspace, service controls pending |
| 08 | Administration | PARTIAL — Partner route exists; automation, publishing, platform, tasks and access parity pending |
| 09 | Design foundation | PARTIAL — canonical tokens retained; style consumer audit pending |
| 10 | Component consolidation | PARTIAL — existing primitives retained; parity and visual checks pending |
| 11 | Public shared design | PARTIAL — existing public design scope retained; responsive and accessibility evidence pending |
| 12 | Design Reference | PARTIAL — canonical source merged #3728; browser and actual release verification pending |
| 13 | Legacy retirement | BLOCKED — no deletion until all capability/role/deep-link parity and rollback acceptance |
| 14 | AWS and API audit | BLOCKED — AWS reconnect and approved staged auth fixtures needed; no infra changes |
| 15 | Comprehensive QA | PARTIAL — focused local policy contract; candidate CI, static export, browser/device, performance and authorization pending |
| 16 | Final production audit | BLOCKED — exact deployed release and all prior acceptance gates required |

No loop has full production certification. The register distinguishes source/CI evidence from live acceptance. Do not reclassify a blocked loop based on a merge alone.

### Loop 07 and 08 independent source candidates (19 December 2026)

- PR #3744: Admin-gated WS Request views reuse customer flow document review, shipment tracking and WhatsApp service logs. Existing exact order query behavior and legacy routes retained; request composer links to native WS Vault. Focused contract: 26 assertions; scoped lint zero errors (one existing advisory warning). Full CI, deployment, role and service fixture acceptance pending.
- Loop 08 candidate: Admin-only platform diagnostics in `/ws/settings?view=architecture|lambda-inventory|code-repo`. Existing component behavior and verification preserved; Lambda inventory category filters now tonal lime with forest text. Focused contract: 26 assertions; scoped lint zero errors. CORS, WA Graph, automation, publishing, access and task migration remain pending, as do authenticated parity and deployment. No infrastructure changes.
- Keep legacy routes and release gates intact. None of these source candidates certifies a complete loop.

## Acceptance status

- Source inventory: complete for committed legacy page files at baseline, not an exhaustive runtime caller or backend authorization audit.
- Shared component design baseline: existing token and UI foundations retained; no global restyling or token duplication.
- Merged source: canonical Design Reference (#3728), outer staff gate (#3729), inner shell gate and Partner account (#3731). Fresh review of `dab7540bce024c4c5989ea78fc93c3ab8cf97829` found the outer gate still blocked `/ws/account`; this slice reconciles both gates against the same exact route decision. Legacy Partner account remains a rollback path.
- Pending: all capability parity rows, authenticated role/tenant tests, complete API/caller inventory, full build and static hosting, browser/physical device checks, performance measurements, actual Amplify release and rollback.
- No production mutation, customer data access, live payment or outbound messages performed. No legacy route removed. Keep current PWA id/start_url until parity.

See [routing policy](ROUTING-POLICY.md) and [design foundation](../design/foundation/README.md). A new or removed legacy route must update this route census before release. No individual generic public URL redirect registry is created by this register.

### Loop 03–04 source slice (19 December 2026)

Fresh audit base `6adfbc592c0c17281a4da5f6d06b84a9e88abfcd`; rebased candidate onto `e51eb86478f95df6d7d91c77a23f3e371cdcfe67` after confirming all edited existing blobs unchanged. Customer direct lookups previously consumed the requested ID before the server response and could reopen an older record after navigation; the nullable lookup silently hid denial/not-found/network errors. Candidate uses a structured existing GET, exact identity check, lookup generation fence, and explicit retry. The Customer action now targets WS Inbox by encoded contact ID; exact history is requested independently of recent activity and filtered to the selected contact even in compatibility mode. The reciprocal Customers link uses the same ID contract. Draft and metadata are keyed to selection; direct replies remain WhatsApp-only and require matching history, no new provider endpoint or write action. Global legacy record links, channel management and other legacy routes remain until runtime parity. Focused provider-free contract passed 80 exact identity/path/race assertions and 15 source assertions; authenticated fixture and exact release acceptance remain pending.

### Light surfaces and next commerce gate (19 December 2026)

PR #3737 merged at `a7e7376aa496d4a3c216e789d3673c6a0ed78ab1` after passing its exact-head CI. Production/authenticated acceptance remains outstanding. PR #3739 (light Inbox and full editor) initially failed typecheck on repeated equal literal comparisons; corrected palette roles and queued fresh CI. Broader source audit and light UI remediation: [light-surface audit](../design/foundation/light-surface-audit-20261219.md). Retain semantic tokens, provider data and legacy routes. Loop 05 gap: WS Commerce reuses Orders and read-only PriceCatalogPanel; legacy Catalog has native ProductsTable editing, variants, inventory/publishing and server-owned price validation. Migrate the existing editor under role-appropriate WS access, preserving read-only pricing and all provider/price authority. No complete loop is certified by this note.

### Loop 06 and production light-surface sample (19 December 2026)

Verified Amplify job 1722 SUCCEED, revision `ce69b66150a27512ea8dd909661c0a7c7c0b0d15` (PR #3739); jobs 1720 and 1721 also SUCCEED (#3737 and #3742). PR #3741 merged into this revision. AutoBuild is enabled. Public browser sampled 13 routes, 8251 visible-sized elements, zero flagged large dark computed backgrounds (width ≥40, height ≥20, area >4800 CSS pixels, RGB luma <105, nontransparent). Routes: /, /shop/, /hilos/, /contact/, /privacy/, /checkout/, /blog/, /atmos/nano-climate/, /elsewhere/visa/, /dastavez/drafting/, /aastha/vidhi/, /niji-setu/parichay/, /bharat-search/indices/. This is not a full visual/accessibility audit; images, gradients, overlays, alternate states and authenticated routes remain unverified.

Loop 06 candidate: existing read-only invoice records (including search and delivery evidence) and message framework (Collect/Vault/Contribute) embedded in native WS Collect. GST export is restricted to Admin, consistent with the existing server handler; timing settings additionally restricted to Admin until the existing write-role matrix is verified. Existing payment/Vault workflows and APIs unchanged. Canonical routes: /ws/collect?view=records&search=..., ?view=framework&section=vault|collect|contribute, ?view=gst, ?view=timing. Fixed-item payment and contribution workflows, exact provider-backed payment/Vault parity, legacy query callers and Operator timing scope remain open. All legacy routes remain in place. No financial transaction, outbound communication, GST export, setting change or customer record access performed.

Initial Loop 06 CI (50503320705) passed TypeScript but failed ESLint on React Compiler preservation of the preview callback memoization. Explicit setter dependencies fixed the rule; scoped ESLint rerun: zero errors, one existing image warning; route/role contract rerun: 111 assertions passed. Fresh full CI required before merge.

### Release and extended public design evidence (19 December 2026)

- Loop 06 PR #3743: corrected head `978e4912542189986e3f0d272e7160f63bd926c4` passed CI 50503604202 and merged at `d0d57c6af7dbffb93e060ecb2e6f33a54adf4bcf`. Exact production job verification and authenticated acceptance pending.
- Loop 07 PR #3744: head `defc02c3c2ba06b7fabda14ae37c07a4bcb99bf9` passed CI 50503428402; merged `7837bf24123730c401d96c2ee99a5ef4b802a30b`; Amplify 1723 observed RUNNING, not certified deployed.
- Loop 08 PR #3745: head `9d54b904cafc7d363d3a413457cc2ac5ce12501e` passed CI 50503647345; merged `14fe1a646b37a72cfd2521288a83f17779ea5949`; production verification pending.
- Loop 09 PR #3746: 4 focused source assertions and scoped lint 0 errors. First CI 50503779220 cancelled during base updates; fresh CI required. Do not merge without successful exact-base checks.
- Extended browser audit: 39 page loads, 19,955 visible-sized elements, zero flagged large dark solid backgrounds using the threshold above. 38 of 39 registered public paths in config/public-pages.json plus Checkout. Orders excluded because the content requires the approved customer fixture. Additional paths: /atmos/mattercount/, /elsewhere/trip/, /elsewhere/flight/, /elsewhere/activities/, /elsewhere/rail/, /elsewhere/cruise/, /elsewhere/arogya-yatra/, /dastavez/registration/, /dastavez/legal-reference/, /aastha/panchang/, /aastha/samagri/, /hunar/kaushal/, /hunar/prastuti/, /niji-setu/khata/, /udyam-bids/, /get-kosh/, /bharat-search/economy/, /bharat-search/jan-suvidha/, /bharat-search/registry/, /bharat-search/yojana/, /bharat-search/ip/, /bharat-search/geography/, /bharat-search/statistics/, /expo-week/, /anew/, /terms/. This extended pass occurred during rollout and is not pinned to one exact release for every sample. Not a complete visual or access audit.
- Owner final retirement intent: after capability parity, verified caller and PWA migration, and rollback window, remove all legacy Workspace route files and redundant shell/assets. Deleted /workspace and /workspace/* should use the existing shared HTTP 404 document then Home in browser, with a Home link for no-JS. No broad rewrite onto WS or legacy record data deletion. Existing marker, checkout, shop, auth, callbacks and explicit service host policies stay intact. Production 404 behavior requires raw HTTP status and browser handoff checks after deletion; no legacy removal today.
