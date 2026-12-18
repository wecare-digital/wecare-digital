# Component inventory and migration tracking

Status: current source inventory. Production, authenticated operation and physical-device acceptance are tracked separately. The complete 10 December search-foundation follow-up is recorded in [the scan audit](../../audit/2026-12-unified-control-scan.md); older rollout notes below retain their historical context.

## Where each version stands

| Version | Scope | Status |
| --- | --- | --- |
| V6 | Buttons, icon buttons, action glyphs | Merged (#3097, #3101). |
| V7 | Contextual feedback replacing toasts | Merged (#3098, #3102, #3103). |
| V8 | Segmented tabs, shared switch, checkbox and radio resting state | Done here (commit d7495dca9; CSS rule order fixed in ea89c0935). |
| V9 | Modal variant/description/footer alignment, Popover RTL | Done here (commit 63593533b). |
| V10 | Table and Pagination | Merged in #3104; production and backend acceptance still require verification. |
| V11 | InfoTooltip, Spinner label/tone, EmptyState tone/compact | Done here (commit 63593533b). Seven local empty blocks migrated. |
| V12 | Accessibility audit | Done here (commit ea89c0935). |
| V13 | Versioned legal acceptance | Merged in #3104; production and backend acceptance still require verification. |

Use the canonical primitives below; preserve native semantics and confirmed operation results.

## Shared primitives (src/components/ui/)

ActionDisclosure, ActionLink, Breadcrumbs, Button, Checkbox, ColorField, ConsentField, Radio, DateField, DateTimeField, EmptyState, FieldFeedback (FieldGlyph), IconButton, InfoTooltip, KeyboardShortcuts, Modal, Pagination, PolicyTable, Popover, SearchableLocationField, Select, Spinner, Switch, Table, Tabs, TimeField, WorkspaceDataRegion, WorkspaceMetricGrid, ActionGlyph, and the `useAsyncAction` hook. `Switch` is the one switch implementation (`appearance="public"` or `"workspace"`); `PublicSwitch` no longer exists. Import through `index.ts`. New components add no visible copy: labels, summaries and statements come from the caller.

See [route-compliance-inventory.md](route-compliance-inventory.md) for the per-route list and approved exceptions.

## Legacy migration status (measured by `node scripts/check_foundation_legacy_ratchet.cjs`)

Baselines live in `config/foundation-legacy-ratchet.json`. The script is listed in `scripts/check_release_contracts.py` and fails if any count rises. Lower the baselines after a migration with `node scripts/check_foundation_legacy_ratchet.cjs --update`.

| Metric | Before | Now |
| --- | --- | --- |
| Files with raw `<table` (outside ui/) | 46 | 0 |
| Raw `<table` tags | 90 | 0 |
| Local overlay/backdrop classes | 21 | 0 |
| Local `*-empty` blocks (pf, sc, an, cl, co, se, au, sl, ir) | 13 | 0 |
| Local spinner keyframes | not measured | 0 |
| Local toggle/switch classes | 15 | 8 |
| Raw `<button` tags (ratchet only) | 796 | 15 |
| Shared `Button variant="bare"` (structural controls, ratchet) | not measured | 63 |
| `type="checkbox"` inputs (ratchet only) | 44 | 2 |

### Migrated

- Tables to `ui/Table` (V10), including the Green Ledger reports and flow response tables.
- Dialogs and overlays to `ui/Modal` (V9); every local overlay/backdrop class is gone.
- Empty and loading blocks to `EmptyState`, `DataLoading` and `Spinner` (V11).
- Search: PayFlow, templates, InboxView, CustomerList and others already used `ui/WorkspaceSearchField`. This pass moved TemplateSender (template search), PriceCatalogPanel and OrdersPage to it and removed the dead local `.search-input`, `.ord-search-input` and `.pc-toolbar input` rules. Debounce, query state and page reset on search are unchanged.
- Checkboxes: every Workspace, `ws` and `pages/workspace` checkbox now has `.wc-check` (the selection foundation from form-controls.css). Inline `accentColor`/size overrides were dropped in customers/index and CorsSettings.
- Buttons: inbox payment and voice-note composers (Cancel, Send) and the broadcast Send button use `ui/Button` (`ui-pay-cancel`, `ui-pay-send`, `bc-send` styles removed). Vault tab switch uses `ui/Tabs`; Vault history uses `.ui-switch`; Scheduled uses `Button`. No raw `tab-btn` buttons remain outside `ui/Tabs`.

### Migrated in this pass

- `ui/SearchableLocationField`: no current Nano Climate use (the World time From and To searches were removed; the main and compare searches use their own fields) (selected location, editable query, integrated label, autocomplete listbox). Base styles are global in `form-controls.css` (`ui-location-*`, zero specificity); Nano Climate paint moved from the scoped block to one global block keyed to the classes it passes. Computed styles of every part matched before and after at 390px and 1280px in Chromium.
- `ui/Switch`: one implementation for the public switch (Map layers, design references) and the Workspace Vault history switch.
- `ui/PolicyTable`: the policy rows of `PolicyDetails` (stacks on phones at the 22px body size). No raw `<table>` remains outside `ui/`.
- `ui/ActionLink`: the `ClosingBand` CTA and both `CustomerAccountActions` links. Their rules are `:global(...[data-wc-action])` so specificity is unchanged; the Home closing CTA computed style matched before and after.
- Raw buttons 701 to 427: the Workspace button migrations already merged on `wecare.digital` (#3130, #3133, #3134, #3135, #3136, #3132, #3138) were cherry-picked. Conflicts kept this branch's wording (`Done.`, `Couldn't complete. Try again.`, `Copy order ID`), shared `Checkbox` and `Switch`, and icon-only labels were reduced to `Close` and `Remove`.

### Remaining other items

- Search: `TemplateSender.tsx` media-library search now uses `WorkspaceSearchField`, which forwards its existing Enter handler and input props. `ws/WsShell.tsx` and `SearchModal.tsx` retain their composite keyboard/result behavior and use the canonical search marker without local duplicate paint. `workspace/messaging/Search.tsx`, public Header, Blog and Nano Climate use the same skin directly. The new adoption assertions and the scan audit cover settings, invoices, customer selection, Vault, shipments, subscriptions and SEO filters too.
- Local toggle/switch class names (8), decision per class (the ninth, `schedule-toggle` in `TemplateSender`, was a label around a checkbox for an on/off setting and now uses the shared `Switch`; the Automation rule On/Off control `au-toggle` also moved to `Switch`):
  - `rp-toggle` (`RotatingPill`): headline animation pause control, an a11y motion control with no visible label. Kept; `Switch` would add visible wording.
  - `ws-sidebar-toggle` (`WsShell`): sidebar collapse disclosure (aria-expanded), now `IconButton`. Not a setting.
  - `nav-section-toggle` (`Header`): menu section disclosure (aria-expanded) row. Not a setting.
  - `pf-advanced-toggle` (`PayFlow`): disclosure for advanced tax fields, now `Button` (ghost). Not a setting.
  - `recip-mode-toggle` (`TemplateSender`): wrapper of a two-option mode choice (Single/Bulk), now two `Button` chips. Not binary on/off.
  - `vl-live-air-toggle` (`NanoClimateLive`): Air/Weather tab list, legacy rollback layout only (`NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP`). The default page uses one shared `ui/Tabs` set (Now, Forecast, History, Details) and has no Air/Weather mode.
  - `category-switch` (`BlogIndexView`): blog category navigation of links. Not a control.
  - `service-switch` (`pages/workspace/service`): navigation wrapper of section chips (now `Button`). Not a control.
- Raw checkboxes: all inputs now use `ui/Checkbox` (or `ui/ConsentField`). The 2 ratchet matches left are CSS selector strings, not inputs: `WorkspaceShell.tsx` (`:not([type="checkbox"])`) and `workspace/channels/Sms.tsx` (`.checkbox-label input[type="checkbox"]`). Radios use `ui/Radio`.
- Typography roles: owned by `tokens.css`. Page-local re-declarations of the enlarged body, form and CTA sizes were removed from `PublicPageFoundation`, `HomeMobilePilotStyles`, `ClosingBand`, `pages/index.tsx` and `ProductPage`. Nano Climate and compare inputs read `--public-mobile-form-font-size`.
- Raw `<button>`: 15 left, listed below with the reason. Everything else moved to `Button`, `IconButton`, `Tabs` or `Switch`; 63 structural controls use `Button variant="bare"` (listed below). After the rebase on `wecare.digital` (#3147, #3148, #3149 merged) the 12 buttons formerly owned by #3147 are gone: `GetPage`, `WebsiteNonpaymentJourney`, `AppointmentPlanner` and the Elsewhere Checkout action arrived as `Button` from #3147, `PillButton` became a `Button`/`ActionLink` adapter, and this branch moved the Elsewhere travel tabs and preference chips and the Drop Docs preview Remove action.
- The checkout status local spinner was removed in #3126. Re-measure the complete tree before lowering remaining legacy ceilings.


### Render check

Earlier Chromium screenshots were rendered from a temporary fixture page using the migrated primitives (the fixture was removed). Generated captures are no longer tracked; regenerate visual evidence on demand using [the QA instructions](README.md#regenerate-visual-qa-on-demand). Workspace pages need sign-in, so real screens were not captured.

### Kept raw buttons by file (15)

| File | Raw buttons | Reason |
| --- | --- | --- |
| `src/components/PageShell.tsx` | 1 | Shared layout component: icon tabs with dividers and its own roving focus (structural control inside a shared component) |
| `src/components/ErrorBoundary.tsx` | 2 | Crash fallback (Refresh, Home); it must not depend on shared components or theme CSS that may be what failed |
| `src/components/NanoClimateLive.tsx` | 4 | Specialist scientific and map controls: Air/Weather ARIA tabs (2, legacy rollback only), alert boundary map toggle, forecast day chart choice |
| `src/components/NanoClimateAirTimeline.tsx` | 3 | Specialist air-quality timeline (hour bars, best/worst hour jumps) |
| `src/components/NanoClimateWeatherTimeline.tsx` | 1 | Specialist weather timeline hour bars |
| `src/components/NanoClimateReferenceTimeline.tsx` | 1 | Specialist forecast reference cards |
| `src/components/NanoClimateUiPrimitives.tsx` | 3 | Nano Climate specialist primitives (compact pill, data card, icon action) used only by the scientific views |

### Structural controls on `Button variant="bare"` (63)

`bare` keeps the shared button behaviour (type default, ref, busy guard) without the V6 look. It is used only where the control is a list row, option, menu item, scrim or composite card whose own class owns a block layout. `bareButtonUses` is a budget that may only go down: every new use needs a row below, and a bare control that gains an approved accessible name or V6 look moves to `Button` or `IconButton` and lowers the ratchet.

| File | Uses | Reason |
| --- | --- | --- |
| `src/components/Header.tsx` | 4 | Menu trigger, section and family disclosure rows, More products continuation (keeps V6 attributes) |
| `src/components/PublicShare.tsx` | 4 | Contribute and Share dock triggers, and two menu items. The triggers already carry an accessible name (`Contribute`, `Share this page`), but `IconButton` was measured in Chromium at 390 and 1280 px and changes the owner-approved dock circle (48px to 44px, rest fill to lime, glyph 25px to 22px, while the Subscribe link beside them stays 48px), so they stay bare |
| `src/components/ElsewhereTravelAssistant.tsx` | 1 | Travel preference chips (multi-select `aria-pressed`, shared `data-public-choice="pill"` selection role). Travel tabs now use the V14 shared shelf and the `ui/Tabs` roving focus implementation. |
| `src/components/PublicSelectionControls.tsx` | 1 | Shared public segmented control options (`data-public-choice` selection role owns the look) |
| `src/components/orders/OrderActionsMenu.tsx` | 3 | Menu item rows |
| `src/components/SettingsGear.tsx` | 2 | Menu link rows |
| `src/components/PublicSearchDropdown.tsx` | 2 | Listbox trigger and role=option rows |
| `src/components/SupportWidget.tsx` | 2 | Language panel trigger and role=option rows |
| `src/pages/auth.tsx` | 2 | Country listbox trigger and role=option rows (auth calls unchanged) |
| `src/components/TemplateSender.tsx` | 1 | Place autocomplete option row |
| `src/components/RotatingPill.tsx` | 1 | Headline animation pause overlay (a11y motion control) |
| `src/components/WorkspaceShell.tsx` | 1 | Profile scrim (tabIndex -1 overlay) |
| `src/components/NanoClimate*.tsx` | 7 | Specialist scientific controls (units in two places, pollutant info, Air/Weather choices). The location copy action, session alert toggle and compare retry moved to `IconButton` and `Button` |
| `src/pages/workspace/engage/inbox/index.tsx` | 5 | Conversation rows, template and quick-reply rows, emoji grid cells, unlabelled media remove glyph (`✕`). The original markup (baseline 0ef924902) has no aria-label or title, so an `IconButton` would need a new accessible name; documented bare |
| `src/components/workspace/channels/Sms.tsx`, `Voice.tsx` | 2 | Unlabelled recipient tag remove glyph. The original markup has no aria-label or title, so it stays bare until an accessible name is approved |
| `src/components/workspace/customers/ManageData.tsx` | 2 | Whole customer rows |
| `src/pages/workspace/communications/index.tsx` | 2 | Manage rows |
| `src/pages/workspace/customers/index.tsx` | 1 | Tag menu option rows |
| `src/components/ws/customers/CustomerList.tsx` | 2 | Whole customer row, stat card |
| `src/components/ws/customers/CustomerActionsSheet.tsx` | 1 | Field rows (label and value) |
| `src/components/ws/inbox/InboxView.tsx` | 1 | Conversation rows |
| `src/components/ws/collect/CollectLogPanel.tsx`, `workspace/pay/CollectLog.tsx` | 2 | Invoice record rows |
| `src/components/ws/commerce/PriceCatalogPanel.tsx` | 1 | Price row (aria-pressed selection of a composite row) |
| `src/components/workspace/pay/PaymentCustomerPicker.tsx`, `ContributeStaffControls.tsx` | 2 | Customer result rows (name, phone, state) |
| `src/components/workspace/commerce/Catalog.tsx`, `Orders.tsx` | 2 | Product row, mobile order card |
| `src/components/workspace/channels/RcsTemplates.tsx` | 1 | Template type card (title and description) |
| `src/components/workspace/platform/LambdaFunctions.tsx`, `SystemArchitecture.tsx` | 4 | Category count cards and full-width function expand rows |
| `src/components/workspace/seo/PagesManager.tsx` | 1 | Audit result row |
| `src/components/workspace/service/VaultJourneyPreview.tsx` | 1 | Journey step cards |
| `src/pages/workspace/task/index.tsx` | 1 | Status count cards |

Styled-jsx rules: styled-jsx scopes classes only to native elements, so every migrated `Button`/`IconButton` in a file with `<style jsx>` carries `data-wcs="<file>"` and each local rule that targets it has a matching `:global([data-wcs="<file>"]...)` copy. The original rules are unchanged.

## Migrated to shared EmptyState

ManageData (2), ContactCleanupPanel, VaultLogs, WhatsApp templates, WABA dashboard, WhatsApp campaign.

## Remaining legacy components

Migrated the listed Voice, SMS, PayFlow, Scheduled, Analytics, Content, Search, Automation, Push, campaign, templates and WhatsAppServiceLogs empty/loading cases to shared EmptyState/DataLoading. Shared Table uses the same data states. PR #3109 also migrates 13 controlled dropdowns and 28 search fields; operation callbacks and search refs are preserved.

Known remaining work: audit native actions and specialized controls individually, with authenticated page-level verification. Toast adapters are retired and the measured overlay classes are zero.

## Running the contracts

- `scripts/check_release_contracts.py` must run with the CI virtualenv: `/projects/sandbox/venv-ci/bin/python scripts/check_release_contracts.py`. The system Python lacks boto3, which `check_shop_unified_pricing.py` and other Python contracts import.
- The Python tests run with `PYTHONPATH=amplify/functions/shared /projects/sandbox/venv-ci/bin/python -m pytest`.
- No contract in `check_release_contracts.py` needs Playwright. Browser checks do: `scripts/check_layout_overflow.cjs` and the `scripts/verify_*.mjs` scripts (public browser, reference gallery, checkout fixture, navigation, reflow, button theme). They need a running dev server and Chromium; start and stop the server in one shell command.
- Build with `npx next build --webpack`; Turbopack rejects the `node_modules` symlink used in worktrees.

## Gallery consolidation

Two galleries exist: `DesignReference.tsx` (Workspace platform, 20 numbered sections built partly from inline styles) and `PublicDesignReference.tsx` (public components, provider-free). They are already served from one page: `DesignReference` renders `<PublicDesignReference />` when its view toggle is set to public, and the page mounts only `DesignReference`. Users therefore have one entry point.

Merging the two files into one was not done. `scripts/check_public_design_reference.cjs` asserts strings in both files, and `scripts/verify_public_design_reference.mjs` renders `PublicDesignReference` alone in a fixture, and needs Playwright, which was unavailable. A merge could not be verified.

Plan:
1. Move the shared section list (palette, typography, spacing) into one data module read by both views.
2. Replace the inline-styled sections in `DesignReference` (buttons, forms, tabs, empty states, loading, modals) with the real components from `src/components/ui/`. Do this after PRs #3101, #3102 and #3104 merge, because they change Button, toast, Table and Pagination.
3. Add V8, V9 and V11 demos (Tabs, switch, checkbox, radio, Modal variants, Popover RTL, InfoTooltip, Spinner, EmptyState tones).
4. Update both contract scripts in the same change, and run the Playwright verifier where a browser exists.

## Follow-up
V7 shared in-flow notice now uses a two-line message/status and trailing glyph. Design gallery native selection samples and legal acceptance checkbox use the shared selection foundation. Remaining operation-specific migrations and browser acceptance are not marked complete.

## Gallery consolidation (this PR)
`DesignReference` is now one master page: Reference specimens, Public components, Workspace catalog. The view toggle was removed.

Additional screen-local feedback: WhatsApp scripts, subscribe settings, migration, CTWA ads and conversions API. Platform Lambda Functions and System Architecture searches, and the inbox emoji search, use the shared search control. The remaining modal-specific feedback and specialized native inputs retain their existing ownership/semantics pending targeted acceptance.

## Branch tracker: feat/foundation-legacy-migration
| Item | State |
|---|---|
| Reference archive | Five references documented in [samples/README.md](samples/README.md). References 1, 3 and 4 come from one SVG. Five original raster references are archived in `samples/originals/` with a checksum manifest |
| Concepts | `v6-more-products.svg` and `v13-account-legal-review.svg` moved to [concepts/](concepts/) so `samples/` holds only the references |
| Dead CSS and duplicate icons | A grep of `ui-` and `wc-` selectors in `src/styles` found no class without a user in source. Nothing was removed. No duplicate icon implementation was proven unused |
| Ratchet | Recomputed after the rebase: tables 0, toggles 8, raw buttons 15, bare structural buttons 63, checkboxes 2 |
| Remaining migrations | 15 raw buttons and 8 local toggle classes listed above with reasons; no raw table remains |
| Device acceptance | Pending (cannot be done in this environment) |
| Screen-reader acceptance | Pending |
| SEO acceptance | Pending |
| Search Console acceptance | Pending |

### Public action follow-up

Nano Climate has permanent From/To labels and no visible hero SKU; the catalogue identity is unchanged. Orders embeds one canonical policy. Checkout, Blog, map, legal contents and travel actions use the V6/V7 contracts. The original PNGs are in samples/originals. Live authenticated and device acceptance remains distinct from implementation.

## Public correction closure

#3124–#3126 unified World time labels, Contact, policy disclosure and mobile policy text, product/appointment/checkout actions, Orders policy, map/swap controls, legal contents and travel actions; Nano Climate hero SKU removed. This follow-up covers Contact operation feedback, Vault safe contextual recovery, Green Ledger help and consent checkboxes, and shared CTA role tokens. Do not mark the remaining raw-control census, live browser acceptance, Search Console or payment/ownership end-to-end tests passed without evidence.

The public layout follow-up migrates five AppointmentPlanner actions, three WebsiteNonpaymentJourney actions, two disabled Vault actions and one Travel checkout action to Button. Their native type, handlers, disabled/busy states, labels and provider/ownership boundaries are retained. Remaining native tabs, menus, specialist controls and Workspace rows are not indiscriminately restyled. Authenticated and device acceptance is still required.

## 10 December 2026 — unified component-family review

The existing master gallery and foundation remain authoritative; no parallel gallery or new design system. The compact connected search (#3170) is the geometry reference for related fields, not a rule to turn every component into a search box. Native semantics, data ownership, business and provider contracts, public and staff security, semantic colours and owner-approved exceptions are retained.

| Family | Shared owner / existing implementations | This batch / remaining verification |
| --- | --- | --- |
| Search, voice, clear, results | PublicSearchControls, VoiceSearchMic, WorkspaceSearchField, SearchableLocationField | Reuse the exact deployed search label and placeholder values via common tokens; preserve selected-city and no-speech staff exceptions. |
| Native text, name, email, address, phone, OTP, note | CheckoutProfile, AddressFields, auth, SubmitRequestForm, AppointmentPlanner, Green Ledger, FieldFeedback | Compact connected label, neutral marked native placeholders; preserve full-name subscription variant, required/optional and validation rules. Other native/provider-managed fields need individual acceptance. |
| Dropdown, date, time, date-time, colour | Select, DateField, TimeField, DateTimeField, ColorField, Popover | Common label, visible neutral empty selection, 32px accessories, date format, compact calendar navigation and grouped time/hex field. Preserve values, date grid, palette and keyboard/portal behaviour. |
| Upload, attachment, preview and download | DropDocsUploadJourney, OrderServiceForm, native file input, Button, IconButton, Vault | Native integrated upload field, document and note in Drop Docs and preview. Keep file types, handlers, previews, size limits, multi-select, payment and ownership. Other uploads need page-level review. |
| Feedback, validation, read-only and disabled | FieldFeedback, FieldFeedbackFrame, ContextualFeedback, ActionFeedbackNotice, PublicNotice | Keep the approved state components and actual messages; label tokens shared, no fake validation or success. |
| Actions and selection | Button, IconButton, ActionLink, ActionDisclosure, ActionGlyph, Tabs, Switch, Checkbox, Radio, ConsentField | Already shared; preserve approved V6-V8 and Checkout reversed pair. |
| Overlays | Modal, Popover, InfoTooltip | Already shared; preserve V9 dialog layouts, role, focus and dismissal; calendar/colour panel improvements only in this batch. |
| Data and navigation | Table, PolicyTable, Pagination, Breadcrumbs, Header, Footer, WorkspaceShell, WsShell | Already shared foundations; preserve sorting, responsive data layouts, menu destinations, approved dock/navigation exceptions. |
| Cards, badges and dashboards | ShopListingView, ProductPage, ProductBuyBox, BlogIndexView, WorkspaceMetricGrid, WorkspaceDataRegion, wa/badges | Preserve the approved five-colour shop, distinct report/status/quality colours and role-specific data surfaces. Local composite card and badge census remains. |
| Loading and progress | EmptyState, DataLoading, Spinner, Skeleton, PublicProgressIndicator, PublicProgressSlider | Shared; retain loading, progress and empty/error semantics, scientific scales and motion. |
| Specialist and service journeys | Nano Climate, Green Ledger, ElsewhereTravelAssistant, WorkflowTerminal, Checkout, Orders, Vault, AppointmentPlanner, Workspace messaging and payments | Use existing primitives for ordinary controls. Preserve scientific controls, provider UX, protected actions and layouts. Audit remaining local controls and authenticated routes before declaring complete. |

The actual changes in this batch are the field/picker foundation and reviewed native form/upload callers, not a wholesale repaint of approved components. The source inventory and existing ratchet remain the record of legacy exceptions. Device, screen-reader and authenticated browser acceptance are separate from CI and Amplify deployment.

## V14 Unified Contextual Control Shelf

Activities and MatterCount use `src/components/public/PublicControlShelf.tsx`; the master design reference includes a provider-free EquityLens specimen. The shared shelf uses V4/V5 labels and search, V8 Tabs, the Shop palette, and `PublicProgressSlider`. Share keeps its existing dock and adds only allowlisted public tab identifiers. See [V14 acceptance](v14-control-shelf.md).
