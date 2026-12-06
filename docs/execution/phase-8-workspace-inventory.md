# Phase 8.1 — Workspace design inventory (2026-12-06 IST)

Status: **source inventory only**; no authenticated rendering, customer data, configuration, backend, or visual changes. Baseline `61f6bb1c92ed8c67ff7465e9533f0316a7121f98`. Full Phase 7 production acceptance is not closed until the live map, latest deployment and authenticated customer journeys are verified. Historical context: [November Workspace audit](../../architecture/workspace-audit-2026-11-02.md); the counts below are from the current Git tree, not that earlier audit.

## Scope and boundaries

The repository has two distinct protected staff experiences. Preserve both routes and access boundaries until a separately approved migration. The legacy-named but active `/workspace/` has 19 page files (including compatibility wrappers), `/ws/` has 6. The latter is not a public route. These are file counts, not unique operational features or claims of browser coverage.

| Surface | Current entry points / source owner |
| --- | --- |
| Workspace landing/access | `/workspace/`, `/workspace/access/`; `WorkspaceShell.tsx`, `Layout.tsx`, `AuthShell.tsx` |
| Communications | `/workspace/communications/`, `/workspace/engage/{broadcast,channels,inbox,logs,settings}/`, `/workspace/engage/whatsapp/my-account/` |
| Customer and commerce | `/workspace/customers/`, `/workspace/commerce/`, `/workspace/collect/`, `/workspace/payments/`, `/workspace/vault/`, `/workspace/service/` |
| Operations | `/workspace/automation/`, `/workspace/content/`, `/workspace/task/`, `/workspace/platform/` |
| Separate WS shell | `/ws/`, `/ws/{inbox,collect,customers,commerce,settings}/`; `WsShell.tsx`, `WsNotionTheme.tsx`, `WsAuthShell.tsx` |

All page sources are under `src/pages/`. Workspace feature files under `src/components/workspace/` total 92 TS/TSX/CSS files: channels 8, commerce 2, content 1, customers 3, messaging 8, pay 24, platform 7, SEO 3, service 10, WhatsApp 26. Do not count copied or retired-looking file names as active route destinations without tracing their imports.

## Existing primitives — reuse before introducing anything

- `src/components/WorkspaceShell.tsx`: authenticated chrome, header/footer, keyboard shortcuts, partner restrictions, search and mobile navigation. `Layout.tsx` delegates rather than mounting another shell.
- `src/components/PageShell.tsx`: title/subtitle/actions, controlled/uncontrolled tabs, embedded mode. It currently sets role/selected but no explicit roving tabIndex or Arrow/Home/End handler; an icon-only tab's label is inside an aria-hidden span. Review tab names, panel associations and keyboard operation in Phase 8.2; do not change active-tab state, URLs or navigation destinations.
- `src/components/ui/index.ts`: Button, IconButton, Spinner, Tabs, EmptyState, Breadcrumbs, KeyboardShortcuts, Modal, Pagination, Table, Popover, Select, DateField, TimeField, DateTimeField, ColorField. Inspect actual callers before replacing local controls. Reuse native form semantics and string-valued field contracts.
- `src/components/workspace/platform/DesignReference.tsx` and `PublicDesignReference.tsx`: existing reference gallery (Platform > Design Reference). Use it as the starting point; do not create a competing gallery or record new baselines without approval.
- `src/styles/tokens.css`, `workspace-shell.css`, `workspace.css`: shared tokens and shell-scoped additions. Public tokens already exist, including 8px/4px progress geometry, muted contrast, 16px cards, lime actions. Staff-specific density must be intentionally scoped, not accomplished by changing public tokens.
- `src/pages/_app.tsx` chooses the distinct authenticated shells and generated global workspace/public CSS. `scripts/generate-global-css.cjs` and `scripts/check_workspace_css_scope.cjs` protect the CSS separation; preserve cascade order, keep public/Vault CSS unaffected, and do not ship staff CSS into public bundles.

## Migration order and acceptance

| Stage | Work and proof |
| --- | --- |
| 8.1 | Inventory live call sites and existing tokens; record anonymous/synthetic fixtures, scoped CSS and pre-change screenshot evidence. This file is the source baseline, not the completed visual audit. |
| 8.2 | Shell, navigation and PageShell tab semantics; one landmark/header; keyboard/active state, mobile drawer and focus recovery; preserve access. |
| 8.3 | Shared search, selection and filter controls, retaining exact field names, option keys, validation and query state. |
| 8.4 | Tables, cards and typography; test 280/390/768/1440/3840 widths, row/action containment, intentional horizontal rails, labels and data density. |
| 8.5 | Forms, dialogs and drawers; focus return, labels/errors and pending-submit behavior; use only isolated fixtures for destructive/payment/message operations. |
| 8.6 | Loading/empty/error/success states and neutral feedback; no fabricated operational values or failure masking. |
| 8.7 | Desktop/mobile/RTL/forced-colors plus screen-reader and keyboard tests; authenticated fixtures scoped to a non-production test tenant. |
| 8.8 | Exact revision export, asset comparison and browser evidence, no new public CSS/JS leakage, release verification, merge and Amplify confirmation. |

## Explicit blockers

No real staff session or customer data was accessed. CSS-selector inventory is not proof of rendered UI or authorized role behavior. Authenticated test tenants and administrator-controlled required status checks are not provisioned by this work. Keep actual OTP, customer ownership, payment, provider-map and production browser gates separate from synthetic checks. Never create a real payment, message, consent change, deletion or provider overlay to validate presentation. Prioritize shared shell/tokens over high-risk PayFlow, Inbox, customer deletion and service/Vault feature internals.

## Phase 8.2 — shared navigation foundation

The common PageShell uses a named tablist, stable per-instance IDs, one selected shared panel and roving focus. Left/Right (RTL-aware), Home and End only move focus; native Enter/Space/click activate the existing callback. This avoids fetching another operational panel just by browsing tabs. Empty or embedded shells no longer emit orphan tabpanels. Existing active IDs, controlled router query behavior, component mount structure and route destinations are preserved. Workspace-only CSS supplies 44px tab targets, contained focus outlines, forced-color distinction and wrapping header actions. Both protected shells have skip-to-main links; Workspace Home and Tasks are real links without prefetch, and profile dismissal restores focus. /ws keeps the same six destinations and collapsed preference. No auth, partner allowlists, staff settings, search data or business mutations changed. The shared release runner exercises pure keys and actual React markup. Full authenticated shell/browser acceptance and other bespoke tab implementations remain follow-up work, not certified by the fixture.

The isolated gallery check (check mode only) also bundles the real PageShell with actual generated workspace CSS, tests desktop, phone, fold, RTL and forced-colors, and records separate keyboard/geometry/axe evidence. This is not an authenticated staff session; public baseline record/compare semantics are untouched.

## Phase 8.3 — shared controls foundation

Workspace search retains the same record endpoints, result destinations and debounce. It now clears stale selections immediately, ignores closed/superseded responses, reports incomplete searches separately from genuinely empty results, and uses the shared clear action, a visible close button, focus restoration, a keyboard focus loop and instance-safe listbox IDs. /ws section search uses the same clear action without adding record requests. The shared staff picker portal carries its anchor's explicit scope, uses actual panel geometry for narrow viewports and RTL, caps dimensions, and distinguishes selected/active/disabled rows without changing value contracts. Date, time, datetime and color remain existing components; no native-field replacement, backend, auth, validation or payload changes. Public checkout retains its existing explicit theme. A provider-free release contract covers the search epoch, keyboard transitions, geometry and selector scope. Authenticated route-by-route validation, additional filters and dense form call sites remain subsequent work.

The isolated gallery check also runs actual SearchModal, Select, DateField and TimeField browser interactions with fake records and a mocked router/API boundary, verifies stale results, close/clear/focus, disabled option skipping, picker containment and exact form values on desktop, phone and fold/RTL. It uses independent evidence files and blocks all external requests. Public gallery controls are explicitly excluded from staff portal treatment.

## Phase 8.4a — bounded staff data presentation

First migrate two existing native table rails: Scheduled messages in `/workspace` and the verified message evidence table in `/ws/collect`. The staff-only WorkspaceDataRegion names the scroll region and makes it keyboard reachable without changing the table's rows, status semantics, exact time/gap values, cancel or inspection callbacks, or authentication. Keep caller-local styles and public/Vault CSS bundles untouched. The Scheduled frame uses 16px radius, wrapping filter actions and intentional horizontal containment; the evidence table keeps its existing minimum width and displays tabular timestamps/gaps without rounding or inference. A provider-free gallery check covers the actual shared primitive at 280/390/768/1440/3840 widths and 280 RTL, synthetic native table values and a local action only. It does not render authenticated pages or prove full route geometry. Evidence file: `workspace-data-region.json` with screenshots. Further card/typography/table call sites and actual staff device testing remain open; this is not Phase 8.4 completion.

## Phase 8.4b — shared tables, pagination and metric cards

The staff Table has a named focusable horizontal region, labelled columns, page-local mixed select-all state, disabled unavailable/loading selection and opt-in logical-end numeric alignment. Its public appearance stays separate. Controlled Pagination uses native non-submit buttons, finite valid targets, a named navigation landmark, a visible focus ring, 44px targets, RTL glyph direction and announced page changes; it never emits a page automatically. WorkspaceMetricGrid renders supplied values as definition pairs with wrapping responsive cards and tabular numerals; it performs no aggregation or reformatting. Invoice Records uses it with the exact existing count and server-stored currency totals. Invoice Records, message logs and call history opt into the shared region/table geometry, with explicit column headers and preserved records and API callbacks. Message log empty/loading spans respect the locked-channel column count. The Workspace design gallery now uses the real controls with synthetic data. Styles are confined to the removable Workspace stylesheet and explicit markers; public, Vault, /ws-specific custom layouts and separate draft Home palette changes are untouched. Browser fixtures cover 280/390/768/1440/3840 widths, RTL and forced colors, actual controls, selection/pagination callbacks, scroll containment, numeric/card geometry and accessibility. No authenticated role, provider, customer, invoice, order, payment or message operations are performed. Other bespoke table/action layouts remain subsequent migration and acceptance work.

## Phase 8.5a — shared dialog safety

Fresh audit against the merged Home design standard and current shared Modal/ConfirmProvider found a keyboard approval hazard: the confirm backdrop intercepted Enter from Cancel and from links, bypassing native activation. Restrict the approval shortcut to an explicitly labelled valid single-line confirmation field; leave buttons, links, multiline text and composition native. Confirm remains one-shot, concurrent requests fail closed, Escape cancels, exact typed confirmation and trimmed prompt validation are retained. Add Tab containment, safe backdrop press/release, labelled typed confirmation, 44px actions and a scrollable viewport-contained panel. Shared Modal keeps a stable focus/scroll lifetime across callback changes, respects nested dialogs and open pickers, excludes hidden/disabled tab stops and restores the opener. Shared scroll locks are reference counted, with balanced shortcut cleanup. Staff modal presentation uses the existing Home ink, white surfaces and shared radius without changing public gallery styling. The isolated browser check exercises actual provider/Modal with only local synthetic approval results, no real destructive actions, no API, auth, payment or provider changes. This is a bounded safety foundation, not complete borderless form migration or certification of every bespoke staff drawer.

## Phase 8.5b — scoped shared picker field skin (candidate)

Apply the existing Home-derived tinted field role to valid, enabled shared staff Select triggers and DateField text inputs (including their existing TimeField and DateTimeField composition). Keep the current 54px staff control floor, native names, string values, callback behavior, chevron, popup geometry, and raw/public exclusions. Use a logical-start 3 × 16 px black marker instead of a perimeter or glow in normal focus, and a system outline in forced colors. Invalid and disabled styling, bespoke forms, contact and payment workflow internals, and the separate /ws shell remain outside this bounded increment. The provider-free real-component fixture checks the computed rest/focus/blur surfaces, arrow, geometry, RTL and forced colors without requests; results require candidate CI. No authenticated acceptance or completion claim.
