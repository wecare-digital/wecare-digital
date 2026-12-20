# WS canonical workspace: capability matrix and findings

Audit revision: `eaf644dc2` (default branch `wecare.digital`, PR #3728 merged 19 December 2026 13:17 UTC).
Method: source read at that revision plus the local contract scripts named below. Nothing here is a live-site or deployed-revision result. Items marked UNVERIFIED need a browser, device or authenticated session that this audit did not have.

## 1. Current shape

| Item | Evidence |
| --- | --- |
| Static export, trailing slash | `next.config.js:15-16` (`trailingSlash: true`, `output: 'export'` in production). No server redirects exist. |
| Two authenticated shells | `src/pages/_app.tsx:1047` selects `WsAuthShell` for `/ws*` and `AuthShell` for everything else; `_app.tsx:1116` wraps only `/workspace*` in `WorkspaceShell`. |
| Two stylesheets | `_app.tsx:1065`: `/workspace*` loads `/vendor/global-workspace.css` (`workspace.css`, `workspace-shell.css`, about 1,760 lines for workspace.css); every other route including `/ws*` loads the public stylesheet. `/ws` chrome comes from `WsNotionTheme.tsx` (607 lines) and styled-jsx. |
| Size | `src/pages/workspace`: 20 pages. `src/components/workspace`: about 30,700 lines. `src/components/ws` + `src/pages/ws`: 8 pages, about 6,500 lines of components. |
| WS routes | `/ws`, `/ws/inbox`, `/ws/collect`, `/ws/customers`, `/ws/commerce`, `/ws/request`, `/ws/settings`, `/ws/design-reference`, plus `/ws/account` added by this change. |
| Role source | `src/hooks/useUserRole.ts`: Cognito groups `Admin`, `Operator`, `Viewer`, `Partner`, otherwise `unknown`. |
| PWA | `public/manifest-workspace.json`: `id` and `start_url` are `/workspace/`, `scope` is `/`. |

## 2. Legacy to WS capability matrix

Status: `WS` = a WS route exists and is the canonical home; `PARTIAL` = WS covers part; `NONE` = no WS home yet; `EMBEDS` = WS route renders the legacy component (not a rewrite).

| Legacy route | Query contract read by the page | Capability | WS status | Proposed WS home |
| --- | --- | --- | --- | --- |
| `/workspace` | none | Launchpad | WS | `/ws` |
| `/workspace/communications` | `view`, `section`, `tool` | Inbox and Manage (SMS, RCS, email, voice, push, templates, flows, automation, scheduled, analytics, usage, search, logs, docs, links, WhatsApp profile, calling, webhooks, WABA, embedded signup, connected accounts, BSUID, migration, send test, campaign, auto-response, conversions API, CTWA, templates) | PARTIAL: `/ws/inbox` only | `/ws/inbox`, `/ws/manage?section=` |
| `/workspace/engage/inbox` | `channel`, `contactId` | Unified inbox, voice filter | WS (new `InboxView`) | `/ws/inbox` |
| `/workspace/engage/channels` | `tab` | SMS, RCS, voice, voice-in, email, push | NONE | `/ws/manage?section=` |
| `/workspace/engage/broadcast` | none | Broadcast | NONE | `/ws/manage?section=broadcast` |
| `/workspace/engage/logs` | `channel` | Delivery logs | NONE | `/ws/manage?section=delivery` |
| `/workspace/engage/settings` | none | Channel settings | NONE | `/ws/manage` |
| `/workspace/engage/whatsapp/my-account` | none | Partner tenant self-view | WS (this change) | `/ws/account` |
| `/workspace/customers` | `contact` | Customers, consent, cleanup, manage data | WS (`CustomerList`, embeds `ManageData`) | `/ws/customers` |
| `/workspace/commerce` | `view`, `tab`, `search` | Orders, catalog | EMBEDS (`Orders`, `PriceCatalogPanel`) | `/ws/commerce` |
| `/workspace/payments` | `view`, `tab`, `section`, `ledger`, `panel`, `item`, `search` | Collect, ledger, invoices, GST exports, fixed invoice items, framework defaults, vault delivery timing, Contribute | PARTIAL: `/ws/collect` covers create, log, vault; no invoices, GST, defaults, timing, Contribute | `/ws/collect`, `/ws/payments/ledger` |
| `/workspace/collect`, `/workspace/vault` | none | Collect and Vault entry points | WS | `/ws/collect` |
| `/workspace/request` | none | Order requests, drop docs | EMBEDS (`RequestWorkspace`) | `/ws/request` |
| `/workspace/service` | `view`, `tab`, `search` (via `recordIdentity`) | Service overview, ledger, upload, pricing, documents, logs, tracking, pickup, payments, messages | NONE | `/ws/request` tabs |
| `/workspace/content` | `view`, `area` | Blog, SEO pages and tools, links | NONE | `/ws/publish` |
| `/workspace/automation` | `view` | Rules, schedules, knowledge | NONE | `/ws/automate` |
| `/workspace/platform` | `view`, `tab` | System architecture, Lambda functions, code repo, WA Graph tools, CORS, design reference | PARTIAL: design reference only | `/ws/platform`, `/ws/design-reference` |
| `/workspace/task` | `view` | Open, pending, resolved tasks | NONE | `/ws/tasks` |
| `/workspace/access` | none | Access tools | NONE | `/ws/settings/access` |

## 3. Legacy callers that must move before retirement

Runtime callers outside `src/pages/workspace` and `src/components/workspace` (counts from `grep` at the audit revision):

- `src/config/navigation.ts` (82 paths), `src/components/SearchModal.tsx`, `SettingsGear.tsx`, `ui/Breadcrumbs.tsx`, `config/services.ts`, `lib/scroll-to-end.ts`, `lib/wa-media.ts`, `lib/vault-delivery-review.ts`.
- `src/lib/recordIdentity.ts:21-26`: staff deep links for contact, message, order, invoice, service and link all emit `/workspace/...`.
- WS pages that link back to legacy: `ws/customers/CustomerActionsSheet.tsx:126` (message customer goes to legacy inbox), `ws/collect/CollectLogPanel.tsx:250` and `ws/collect/VaultPanel.tsx:478` (order links go to legacy Commerce).
- Backend text: `amplify/functions/auth/customer-profile/handler.py:50,395` and `core/messages-read/handler.py:112` mention `/workspace` in comments and staff-visible markers; confirm none emits a URL.
- Native and association files: `public/.well-known/apple-app-site-association` lists `/workspace/*` and not `/ws`; `native/public/SceneDelegate.swift.in` and `MainActivity.java.in` block `/workspace` and `/admin` from the public shell but not `/ws`.
- `public/manifest-workspace.json` and `_app.tsx:1081` (manifest link).
- Guards and docs that mention the namespace: `scripts/check-retired-public-pages.cjs`, `scripts/check_public_design_reference.cjs`, `scripts/verify_workspace_controls.mjs`, `scripts/check_workspace_navigation.mjs`, `tools/audit/routegraph.js`, `docs/continuity/ROUTING-POLICY.md`.

## 4. Findings

Priority: P0 data exposure or auth bypass; P1 broken or unsafe user path; P2 consistency or parity gap; P3 hygiene.

| ID | P | Finding | Evidence | Acceptance criterion | State |
| --- | --- | --- | --- | --- | --- |
| WS-001 | P1 | `WsShell` had no role gate. A Partner or unknown identity who opened any `/ws/*` URL got the staff shell and staff panels mounted (their API calls rely only on server authorization). The legacy shell has a Partner redirect, WS did not. | Before: no `useUserRole` in `src/components/ws/WsShell.tsx` or `src/pages/ws/*` except settings and design-reference. | For every `/ws/*` route: signed-out sees sign-in; Partner is redirected to `/ws/account/` and no staff component mounts; unknown sees an alert and no staff component mounts; Admin, Operator and Viewer see content. | Fixed in this change, source only. Browser proof UNVERIFIED. |
| WS-002 | P1 | No tenant-scoped Partner route in `/ws`. | Partner home was `/workspace/engage/whatsapp/my-account`. | `/ws/account/` renders the shared `my-account` self-view and calls only `/partners/*`. | Added in this change. |
| WS-003 | P1 | Large parts of legacy capability have no WS home (see matrix: Manage/channels, payments ledger, service, content, automation, platform, tasks, access). | Section 2. | Every row `NONE` or `PARTIAL` reaches `WS` with equal functions before its legacy route is replaced. | Open |
| WS-004 | P1 | `recordIdentity.ts` and three WS components emit legacy URLs, so staff are pushed out of `/ws` into a different shell. | Section 3. | A grep for `/workspace` in `src/lib`, `src/config` and `src/components/ws` returns only the compatibility map. | Open |
| WS-005 | P1 | `/ws` loads the public stylesheet while embedding legacy components that were written against `workspace.css`. Any class they depend on may be missing. | `_app.tsx:1065`; `ws/commerce`, `ws/request`, `ws/design-reference` embed legacy components. | Pixel diff of each embedded surface in `/ws` against `/workspace` at 390, 768, 1280 px shows no layout loss. | UNVERIFIED, needs browser |
| WS-006 | P1 | PWA `id` and `start_url` are `/workspace/`. Installed staff apps open the legacy shell. | `public/manifest-workspace.json`. | `start_url` becomes `/ws/`; `id` stays `/workspace/` so the installed identity is kept; a compatibility handoff exists at `/workspace/`. | Open (blocked on WS-003) |
| WS-007 | P2 | AASA lists `/workspace/*` but not `/ws/*`; native debug public shells block `/workspace` but not `/ws`. | Files in section 3. | `/ws/*` is associated with the staff app only where `/workspace/*` is today and is blocked from the public shell. | Open |
| WS-008 | P2 | `safeReturnPath.ts` blocks `workspace` as a first segment but not `ws`. Defence in depth only, because returns are an exact allowlist. | `src/lib/safeReturnPath.ts:21-35`. | `ws` added to the block set in step with the backend list. | Open |
| WS-009 | P2 | `/ws/design-reference` renders `DesignReference` from the legacy Platform folder (1,539 lines) plus `PublicDesignReference` (319). One shell now, but the gallery still lives under `components/workspace`. | `src/pages/ws/design-reference.tsx`. | Gallery moved under `components/ws` or a shared folder; each production component shown in every state with a test fixture. | Open |
| WS-010 | P2 | Three style systems for staff UI: `workspace.css`, `WsNotionTheme.tsx` and per-page styled-jsx (settings page alone repeats each rule twice for `data-wcs`). | `src/pages/ws/settings/index.tsx`. | One token source (`tokens.css` generated TypeScript already exists, `check_design_token_source.mjs` passes) consumed by all staff surfaces; no per-page duplicated rule blocks. | Open |
| WS-011 | P2 | Legacy gate renders children while redirecting a Partner. Not carried into WS (WS-001 withholds children). | `WorkspaceShell.tsx:71`. | n/a once `/workspace` is retired. | Noted |
| WS-012 | P3 | Navigation header cites a test on `getAllNavItems()`; no file under `scripts/` or `tests/` references it. | `src/config/navigation.ts` header. | Header rewritten when the WS navigation model replaces it. | Open |

## 5. Constraints that shape the plan

- Owner decision (memory `tests-removed-on-purpose-for-build-speed`, `pr-ci-scoped-on-owner-decision`): there is no unit/integration test CI stage. Verification is scoped release contracts plus local, untracked browser and device runs. This plan therefore adds source contracts, not a new test CI stage; a heavier gate needs an owner request.
- Region lock `us-east-1`, account 775261844268. No live payment or live message send in tests.
- Static export: compatibility handoffs for legacy URLs must be client-side (a small page at the old path that reads `location.search` and `location.hash`, maps them and calls `location.replace`), plus the existing Amplify rules. No Next `redirects()`.

## 6. Migration order

1. Role gate and Partner account in WS (this change).
2. Rewrite `recordIdentity.ts` and the three WS links to emit `/ws` targets only once the target exists (WS-004), with a compatibility map.
3. Add `/ws/manage`, `/ws/payments`, `/ws/publish`, `/ws/automate`, `/ws/platform`, `/ws/tasks`, each moving the existing component without cloning business logic, one PR per area, each with the matrix row and the role fixtures.
4. Replace `/workspace/*` pages with handoff pages, one area at a time, keeping the old CSS until no consumer remains.
5. Switch manifest `start_url`; update AASA and native allow-lists.
6. Remove `WorkspaceShell`, `workspace.css`, `/workspace` pages after one release window with rollback by reverting the handoff PR.

## Scoped order-link candidate (19 December 2026)

Collect Log and Vault order links now use the shared `wsOrderRecordPath` helper in the candidate; `/ws/commerce` and legacy Commerce embed the same Orders component, which reads `router.query.search`. The helper preserves the encoded reference and returns null for blank references, so no unfiltered order link is emitted. Global `recordPath` and all other legacy links remain unchanged. Focused source and path contracts passed (18 path/audience, 10 source assertions); authorized browser/record parity and static deployment pending. See the [consolidated 16-loop acceptance register](WS-MIGRATION-ACCEPTANCE-20261219.md#16-loop-execution-register) for overall status.

### Partner self-service release contract

The only Partner screen is `/ws/account`. Partner is outside the staff hierarchy.
The four GET routes under `/partners/` are `me`, `messages`, `billing` and
`billing/analytics`. They require the pinned staff pool and client, a complete
Partner-only group lookup, and a server-managed assignment. The caller cannot
select the account by URL. Staff authorization for all other routes is unchanged.

Before testing a non-production account, the identity owner must independently
confirm the business assignment. The tenant record at `partner_tenant_<wabaId>`
must have `status` set to `CONNECTED`, the matching `wabaId`, and a
`partnerSubject` equal to the approved Cognito user's immutable `sub`.
The user's `custom:partner_waba_id` must match too. Do not infer assignments from
legacy emails, self-reported attributes or public onboarding. There is no automatic
backfill. Missing assignments deny access. Removing the assignment or disconnecting
the tenant denies subsequent Partner reads.

Release requires two independently assigned test tenants. Verify profile, wallet,
ledger, analytics, message refresh, sign-out and return on physical phones. Repeat
with foreign selectors, reversed assignments, missing assignments and disconnected
tenants. Confirm no foreign data, staff directory, send or funding controls.
Revert the Partner change as a unit to restore the previous denial policy. Do not
delete tenant records or change staff roles for rollback.

#### Account response consistency and rollout

Deploy and verify the scoped read API before releasing its UI consumer. For a
linked self-view, billing, analytics and messages must each return the same
top-level `wabaId` as the account profile. The client fails closed if the
identifier is absent or different. A final 401 or 403 clears the entire private
view and cancels pending reads. This browser check supplements server enforcement.
It does not detect revocation until a request receives a denial.

In two controlled sessions, verify each balance and inbox, revoke one test
assignment, and refresh messages. The revoked session must clear the profile,
wallet, ledger, analytics and inbox and show an access warning. The other
session must remain scoped to its own data. Roll back the UI before reverting
the additive response fields. Do not delete business records.
