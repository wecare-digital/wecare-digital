# Component inventory and migration tracking

Status: merged source inventory; production and device acceptance tracked separately.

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

ActionDisclosure, ActionLink, Breadcrumbs, Button, Checkbox, ColorField, ConsentField, Radio, DateField, DateTimeField, EmptyState, FieldFeedback (FieldGlyph), IconButton, InfoTooltip, KeyboardShortcuts, Modal, Pagination, Popover, Select, Spinner, Table, Tabs, TimeField, WorkspaceDataRegion, WorkspaceMetricGrid, ActionGlyph, plus `Switch` (re-export of `PublicSwitch`) and the `useAsyncAction` hook. Import through `index.ts`. New components add no visible copy: labels, summaries and statements come from the caller.

See [route-compliance-inventory.md](route-compliance-inventory.md) for the per-route list and approved exceptions.

## Legacy migration status (measured by `node scripts/check_foundation_legacy_ratchet.cjs`)

Baselines live in `config/foundation-legacy-ratchet.json`. The script is listed in `scripts/check_release_contracts.py` and fails if any count rises. Lower the baselines after a migration with `node scripts/check_foundation_legacy_ratchet.cjs --update`.

| Metric | Before | Now |
| --- | --- | --- |
| Files with raw `<table` (outside ui/) | 46 | 1 |
| Raw `<table` tags | 90 | 1 |
| Local overlay/backdrop classes | 21 | 0 |
| Local `*-empty` blocks (pf, sc, an, cl, co, se, au, sl, ir) | 13 | 0 |
| Local spinner keyframes | not measured | 0 |
| Local search inputs in Workspace files | 7 | 2 (see below) |
| Local toggle/switch classes | 15 | 13 |
| Raw `<button` tags (ratchet only) | 796 | 703 |
| `type="checkbox"` inputs (ratchet only) | 44 | 2 |

### Migrated

- Tables to `ui/Table` (V10), including the Green Ledger reports and flow response tables.
- Dialogs and overlays to `ui/Modal` (V9); every local overlay/backdrop class is gone.
- Empty and loading blocks to `EmptyState`, `DataLoading` and `Spinner` (V11).
- Search: PayFlow, templates, InboxView, CustomerList and others already used `ui/WorkspaceSearchField`. This pass moved TemplateSender (template search), PriceCatalogPanel and OrdersPage to it and removed the dead local `.search-input`, `.ord-search-input` and `.pc-toolbar input` rules. Debounce, query state and page reset on search are unchanged.
- Checkboxes: every Workspace, `ws` and `pages/workspace` checkbox now has `.wc-check` (the selection foundation from form-controls.css). Inline `accentColor`/size overrides were dropped in customers/index and CorsSettings.
- Buttons: inbox payment and voice-note composers (Cancel, Send) and the broadcast Send button use `ui/Button` (`ui-pay-cancel`, `ui-pay-send`, `bc-send` styles removed). Vault tab switch uses `ui/Tabs`; Vault history uses `.ui-switch`; Scheduled uses `Button`. No raw `tab-btn` buttons remain outside `ui/Tabs`.

### Remaining raw `<table` files (1, intentional)

- `src/components/public/PolicyDetails.tsx`: public legal policy table with its own responsive reading layout.

### Remaining other items

- Search inputs left as they are: `ws/WsShell.tsx` sidebar search (own shell styling, expanding results and keyboard handling), `TemplateSender.tsx` media-library search (Enter triggers a server load, which `WorkspaceSearchField` does not forward), `workspace/messaging/Search.tsx` (already uses the shared `data-public-search-field` skin and accessories directly), and the public Header, SearchModal, Blog and VayuLok search fields (public skin, covered by `check_unified_search_skin.cjs`).
- Local toggle/switch class names (13): `RotatingPill` (rp-toggle), `WsShell` (ws-sidebar-toggle), `Header` (nav-section-toggle), `TemplateSender` (recip-mode-toggle, schedule-toggle), `PayFlow` (pf-advanced-toggle), `VayuLokLive` (vl-live-air-toggle), `BlogIndexView` (category-switch), `pages/workspace/service/index.tsx` (service-switch), `PublicSelectionControls` (public-switch). Most are tab or disclosure buttons, not switches.
- Raw checkboxes: all inputs now use `ui/Checkbox` (or `ui/ConsentField`). The 2 ratchet matches left are CSS selector strings, not inputs: `WorkspaceShell.tsx` (`:not([type="checkbox"])`) and `workspace/channels/Sms.tsx` (`.checkbox-label input[type="checkbox"]`). Radios use `ui/Radio`.
- Search location fields: the World time and Route city searches in `VayuLokLive.tsx` were not extracted into a shared `SearchableLocationField`. Their state, Places lookup and combobox keyboard handling live in a 5,000-line component, and their styles are styled-jsx scoped to it, so moving the markup would drop the styles. They keep the public search skin (`data-public-search-field`) and stay as is.
- Typography roles: owned by `tokens.css`. Page-local re-declarations of the enlarged body, form and CTA sizes were removed from `PublicPageFoundation`, `HomeMobilePilotStyles`, `ClosingBand`, `pages/index.tsx` and `ProductPage`. Nano Climate and compare inputs read `--public-mobile-form-font-size`.
- Raw `<button>` (703, kept; no button is marked as migrated without a visual check): mostly chat composer tools in `pages/workspace/engage/inbox` (`ui-tool-btn`, `ui-icon-btn`, `ui-conv`), customers/index, calling, PagesManager, groups, send-test, VaultPanel and CustomerList. These have bespoke layout (emoji grid, conversation rows, row actions) and were not migrated without a visual check. Largest counts first: inbox 37, customers 27, calling 27, PagesManager 26, CustomerList 21, groups 20.
- The checkout status local spinner was removed in #3126. Re-measure the complete tree before lowering remaining legacy ceilings.


### Render check

Screenshots in `docs/design/foundation/screenshots/` (`v10-v9-desktop`, `-mobile`, `-rtl-mobile`, `v9-modal-desktop`, `v9-modal-rtl-mobile`) were rendered with Chromium from a temporary fixture page using the migrated primitives (the fixture was removed). Workspace pages need sign-in, so real screens were not captured.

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
| Reference archive | Five references documented in [samples/README.md](samples/README.md). References 1, 3 and 4 come from one SVG. Original raster images are not in the repository and were not recreated |
| Concepts | `v6-more-products.svg` and `v13-account-legal-review.svg` moved to [concepts/](concepts/) so `samples/` holds only the references |
| Dead CSS and duplicate icons | A grep of `ui-` and `wc-` selectors in `src/styles` found no class without a user in source. Nothing was removed. No duplicate icon implementation was proven unused |
| Ratchet | Counts unchanged by this change, baseline not recomputed |
| Remaining migrations | Raw buttons, raw checkboxes and local toggles (see current ratchet baseline) and one raw table remain at the ratchet baseline |
| Device acceptance | Pending (cannot be done in this environment) |
| Screen-reader acceptance | Pending |
| SEO acceptance | Pending |
| Search Console acceptance | Pending |

### Public action follow-up

Nano Climate has permanent From/To labels and no visible hero SKU; the catalogue identity is unchanged. Orders embeds one canonical policy. Checkout, Blog, map, legal contents and travel actions use the V6/V7 contracts. The original PNGs are in samples/originals. Live authenticated and device acceptance remains distinct from implementation.

## Public correction closure

#3124–#3126 unified World time labels, Contact, policy disclosure and mobile policy text, product/appointment/checkout actions, Orders policy, map/swap controls, legal contents and travel actions; Nano Climate hero SKU removed. This follow-up covers Contact operation feedback, Vault safe contextual recovery, Green Ledger help and consent checkboxes, and shared CTA role tokens. Do not mark the remaining raw-control census, live browser acceptance, Search Console or payment/ownership end-to-end tests passed without evidence.
