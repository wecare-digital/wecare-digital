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
| Local search inputs in Workspace files | 7 | 2 (see below) |
| Local toggle/switch classes | 15 | 9 |
| Raw `<button` tags (ratchet only) | 796 | 445 |
| `type="checkbox"` inputs (ratchet only) | 44 | 2 |

### Migrated

- Tables to `ui/Table` (V10), including the Green Ledger reports and flow response tables.
- Dialogs and overlays to `ui/Modal` (V9); every local overlay/backdrop class is gone.
- Empty and loading blocks to `EmptyState`, `DataLoading` and `Spinner` (V11).
- Search: PayFlow, templates, InboxView, CustomerList and others already used `ui/WorkspaceSearchField`. This pass moved TemplateSender (template search), PriceCatalogPanel and OrdersPage to it and removed the dead local `.search-input`, `.ord-search-input` and `.pc-toolbar input` rules. Debounce, query state and page reset on search are unchanged.
- Checkboxes: every Workspace, `ws` and `pages/workspace` checkbox now has `.wc-check` (the selection foundation from form-controls.css). Inline `accentColor`/size overrides were dropped in customers/index and CorsSettings.
- Buttons: inbox payment and voice-note composers (Cancel, Send) and the broadcast Send button use `ui/Button` (`ui-pay-cancel`, `ui-pay-send`, `bc-send` styles removed). Vault tab switch uses `ui/Tabs`; Vault history uses `.ui-switch`; Scheduled uses `Button`. No raw `tab-btn` buttons remain outside `ui/Tabs`.

### Migrated in this pass

- `ui/SearchableLocationField`: World time From and To and the Route searches in `VayuLokLive.tsx` (selected location, editable query, integrated label, autocomplete listbox). Base styles are global in `form-controls.css` (`ui-location-*`, zero specificity); Nano Climate paint moved from the scoped block to one global block keyed to the classes it passes. Computed styles of every part matched before and after at 390px and 1280px in Chromium.
- `ui/Switch`: one implementation for the public switch (Map layers, design references) and the Workspace Vault history switch.
- `ui/PolicyTable`: the policy rows of `PolicyDetails` (stacks on phones at the 22px body size). No raw `<table>` remains outside `ui/`.
- `ui/ActionLink`: the `ClosingBand` CTA and both `CustomerAccountActions` links. Their rules are `:global(...[data-wc-action])` so specificity is unchanged; the Home closing CTA computed style matched before and after.
- Raw buttons 701 to 445: the Workspace button migrations already merged on `wecare.digital` (#3130, #3133, #3134, #3135, #3136, #3132, #3138) were cherry-picked. Conflicts kept this branch's wording (`Done.`, `Couldn't complete. Try again.`, `Copy order ID`), shared `Checkbox` and `Switch`, and icon-only labels were reduced to `Close` and `Remove`.

### Remaining other items

- Search inputs left as they are: `ws/WsShell.tsx` sidebar search (own shell styling, expanding results and keyboard handling), `TemplateSender.tsx` media-library search (Enter triggers a server load, which `WorkspaceSearchField` does not forward), `workspace/messaging/Search.tsx` (already uses the shared `data-public-search-field` skin and accessories directly), and the public Header, SearchModal, Blog and VayuLok search fields (public skin, covered by `check_unified_search_skin.cjs`).
- Local toggle/switch class names (9), none of them a binary switch: `RotatingPill` (`rp-toggle`, pause/play pressed button), `WsShell` (`ws-sidebar-toggle`, sidebar collapse), `Header` (`nav-section-toggle`, menu section disclosure), `TemplateSender` (`recip-mode-toggle`, two-option mode choice; `schedule-toggle`, label around the shared `Checkbox`), `PayFlow` (`pf-advanced-toggle`, disclosure in the payment composer, left unchanged), `VayuLokLive` (`vl-live-air-toggle`, Air/Weather tablist), `BlogIndexView` (`category-switch`, category links), `pages/workspace/service/index.tsx` (`service-switch`, view navigation).
- Raw checkboxes: all inputs now use `ui/Checkbox` (or `ui/ConsentField`). The 2 ratchet matches left are CSS selector strings, not inputs: `WorkspaceShell.tsx` (`:not([type="checkbox"])`) and `workspace/channels/Sms.tsx` (`.checkbox-label input[type="checkbox"]`). Radios use `ui/Radio`.
- Typography roles: owned by `tokens.css`. Page-local re-declarations of the enlarged body, form and CTA sizes were removed from `PublicPageFoundation`, `HomeMobilePilotStyles`, `ClosingBand`, `pages/index.tsx` and `ProductPage`. Nano Climate and compare inputs read `--public-mobile-form-font-size`.
- Raw `<button>`: 445 kept, listed per file below with the reason. Several Workspace-only kinds (row actions, chips, composer tools) could still move to `Button`/`IconButton` after an authenticated visual check.
- The checkout status local spinner was removed in #3126. Re-measure the complete tree before lowering remaining legacy ceilings.


### Render check

Screenshots in `docs/design/foundation/screenshots/` (`v10-v9-desktop`, `-mobile`, `-rtl-mobile`, `v9-modal-desktop`, `v9-modal-rtl-mobile`) were rendered with Chromium from a temporary fixture page using the migrated primitives (the fixture was removed). Workspace pages need sign-in, so real screens were not captured.

### Kept raw buttons by file

Generated from the source by the same pattern as the ratchet (`<button` outside `src/components/ui/`). Kinds: tab (ARIA tab), pressed toggle (aria-pressed selection), disclosure or menu trigger (aria-expanded/aria-haspopup), list option or menu item, icon or glyph control, bespoke styled control.

| File | Raw buttons | Kind (count) | Why kept |
| --- | --- | --- | --- |
| `src/components/ws/customers/CustomerList.tsx` | 21 | bespoke styled control 16, pressed toggle or segmented choice 5 | selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `CSS module`) |
| `src/components/workspace/platform/DesignReference.tsx` | 19 | bespoke styled control 7, inline-styled bespoke control 10, icon or glyph control 2 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `btn`) |
| `src/pages/workspace/engage/inbox/index.tsx` | 16 | bespoke styled control 5, icon or glyph control 11 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `ui-conv`, `ui-back`, `ui-icon-btn`, `ui-tpl-btn`) |
| `src/components/ws/collect/VaultPanel.tsx` | 12 | bespoke styled control 12 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `vc-btn`, `vl-btn`) |
| `src/components/VayuLokLive.tsx` | 11 | tab 2, pressed toggle or segmented choice 8, bespoke styled control 1 | ARIA tab pattern with its own roving focus; selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `vl-live-air-toggle-btn`, `vl-live-wx-alert-map-btn`, `is-air`, `is-weather`) |
| `src/components/ws/inbox/InboxView.tsx` | 11 | bespoke styled control 11 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `ib-ghost`, `ib-row`, `ib-back`, `ib-composer-send`) |
| `src/components/orders/OrderServiceForm.tsx` | 10 | bespoke styled control 10 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`, `drop-docs-remove`) |
| `src/components/ws/collect/CollectLogPanel.tsx` | 10 | bespoke styled control 10 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `cl-btn`, `cl-record`) |
| `src/pages/workspace/customers/index.tsx` | 10 | inline-styled bespoke control 7, icon or glyph control 3 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `contacts-icon-action`, `customer-page-btn`) |
| `src/components/cart/CartPage.tsx` | 8 | bespoke styled control 6, combobox trigger 1, icon or glyph control 1 | combobox trigger; bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `cart-auth-action`, `cart-remove`) |
| `src/components/greenLedger/CbamPack.tsx` | 8 | bespoke styled control 8 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/orders/DropDocsUploadJourney.tsx` | 8 | bespoke styled control 8 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`) |
| `src/components/orders/SubmitRequestForm.tsx` | 8 | bespoke styled control 8 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `sr-action`) |
| `src/components/workspace/channels/Sms.tsx` | 8 | bespoke styled control 8 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `pick-btn`) |
| `src/components/workspace/platform/SystemArchitecture.tsx` | 8 | inline-styled bespoke control 4, icon or glyph control 3, tab 1 | ARIA tab pattern with its own roving focus; bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/greenLedger/PermitTracker.tsx` | 7 | bespoke styled control 7 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/workspace/messaging/Links.tsx` | 7 | icon or glyph control 3, bespoke styled control 4 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `link-act-btn`, `link-gen-btn`) |
| `src/components/ws/customers/CustomerActionsSheet.tsx` | 7 | bespoke styled control 6, disclosure or menu trigger 1 | opens a panel or menu (aria-expanded/haspopup); bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `cas-field`, `cas-btn`) |
| `src/components/cart/CheckoutDue.tsx` | 6 | bespoke styled control 6 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `checkout-action`) |
| `src/components/greenLedger/PermitReport.tsx` | 6 | bespoke styled control 6 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/workspace/channels/Voice.tsx` | 6 | bespoke styled control 6 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `pick-btn`) |
| `src/components/workspace/customers/ManageData.tsx` | 6 | bespoke styled control 6 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `preview-btn`, `customer-open`, `action`, `ghost`) |
| `src/components/ws/collect/CollectCreatePanel.tsx` | 6 | bespoke styled control 5, icon or glyph control 1 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `cc-btn`, `cc-remove`) |
| `src/pages/auth.tsx` | 6 | disclosure or menu trigger 1, list option or menu item 1, bespoke styled control 4 | listbox or menu items, not actions; opens a panel or menu (aria-expanded/haspopup); bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `country-trigger`, `country-row`, `auth-action`) |
| `src/components/public/AppointmentPlanner.tsx` | 5 | bespoke styled control 5 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/public/SavedAppointmentDrafts.tsx` | 5 | bespoke styled control 5 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/ws/customers/CustomerEditor.tsx` | 5 | icon or glyph control 2, bespoke styled control 3 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `CSS module`) |
| `src/pages/orders/request.tsx` | 5 | bespoke styled control 5 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`) |
| `src/components/greenLedger/AssessmentReport.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/greenLedger/CbamReport.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/greenLedger/EnergyCalculator.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/greenLedger/Scope12Inventory.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/greenLedger/Scope12Report.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `gl-btn`) |
| `src/components/Header.tsx` | 4 | disclosure or menu trigger 3, bespoke styled control 1 | opens a panel or menu (aria-expanded/haspopup); bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `nav-trigger`, `nav-item`, `nav-products-more`) |
| `src/components/orders/OrderActionsMenu.tsx` | 4 | disclosure or menu trigger 1, icon or glyph control 3 | opens a panel or menu (aria-expanded/haspopup); bespoke icon or glyph geometry; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `orm-more`, `orm-item`) |
| `src/components/orders/OrderInvoiceChooser.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `oic-refresh`) |
| `src/components/orders/OrdersPage.tsx` | 4 | bespoke styled control 2, icon or glyph control 2 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `ord-quiet`, `ord-account-action`, `ord-copy`) |
| `src/components/PublicShare.tsx` | 4 | disclosure or menu trigger 2, bespoke styled control 2 | opens a panel or menu (aria-expanded/haspopup); bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `ps-action`, `ps-menu-item`) |
| `src/components/SettingsGear.tsx` | 4 | disclosure or menu trigger 1, icon or glyph control 1, bespoke styled control 2 | opens a panel or menu (aria-expanded/haspopup); bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `sg-back`, `sg-link`) |
| `src/components/workspace/platform/PublicDesignReference.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/seo/PagesManager.tsx` | 4 | inline-styled bespoke control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `btn`) |
| `src/components/WorkspaceShell.tsx` | 4 | icon or glyph control 1, disclosure or menu trigger 1, bespoke styled control 2 | opens a panel or menu (aria-expanded/haspopup); bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `workspace-action`, `profile-scrim`, `profile-signout`) |
| `src/pages/workspace/communications/index.tsx` | 4 | bespoke styled control 4 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `manage-row`) |
| `src/components/ElsewhereTravelAssistant.tsx` | 3 | tab 1, bespoke styled control 1, pressed toggle or segmented choice 1 | ARIA tab pattern with its own roving focus; selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `eta-action`) |
| `src/components/orders/DropDocsOrderHistory.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`) |
| `src/components/orders/WebsiteNonpaymentJourney.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`) |
| `src/components/PillButton.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/TemplateSender.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `mode-pill`, `place-option`) |
| `src/components/VayuLokAirTimeline.tsx` | 3 | bespoke styled control 2, pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/VayuLokUiPrimitives.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/workspace/channels/Push.tsx` | 3 | icon or glyph control 1, bespoke styled control 2 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `push-plat-btn`) |
| `src/components/workspace/messaging/Automation.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `au-create`, `au-toggle`, `au-del`) |
| `src/components/workspace/pay/ContributeStaffControls.tsx` | 3 | pressed toggle or segmented choice 1, bespoke styled control 2 | selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `primary`) |
| `src/components/workspace/pay/VaultWorkspace.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `CSS module`) |
| `src/components/workspace/platform/LambdaFunctions.tsx` | 3 | inline-styled bespoke control 2, icon or glyph control 1 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/service/VaultJourneyPreview.tsx` | 3 | pressed toggle or segmented choice 1, bespoke styled control 2 | selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `CSS module`) |
| `src/components/ws/settings/FreshStartPanel.tsx` | 3 | bespoke styled control 3 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `fs-btn`) |
| `src/components/CheckoutIdentityCard.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `public-auth-action`) |
| `src/components/CheckoutProfile.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `checkout-profile-action`) |
| `src/components/ErrorBoundary.tsx` | 2 | inline-styled bespoke control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/get/GetPage.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `sf-file-action-button`) |
| `src/components/orders/SubmitRequestJourney.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `sr-journey-action`) |
| `src/components/orders/VaultOrderDirectory.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`) |
| `src/components/ProductBlogPanel.tsx` | 2 | pressed toggle or segmented choice 1, bespoke styled control 1 | selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/public/AuthCustomerProfileReview.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `auth-action`) |
| `src/components/PublicSearchDropdown.tsx` | 2 | disclosure or menu trigger 1, list option or menu item 1 | listbox or menu items, not actions; opens a panel or menu (aria-expanded/haspopup); public surface with an approved local design (classes: `public-picker-trigger`) |
| `src/components/SupportWidget.tsx` | 2 | disclosure or menu trigger 1, list option or menu item 1 | listbox or menu items, not actions; opens a panel or menu (aria-expanded/haspopup); public surface with an approved local design (classes: `wc-chip`, `wc-row`) |
| `src/components/wa/masked.tsx` | 2 | inline-styled bespoke control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/WorkflowTerminal.tsx` | 2 | bespoke styled control 1, icon or glyph control 1 | bespoke icon or glyph geometry; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `wt-play`) |
| `src/components/workspace/commerce/Catalog.tsx` | 2 | pressed toggle or segmented choice 1, inline-styled bespoke control 1 | selection state (aria-pressed), not an action; bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/commerce/Orders.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `orders-mobile-card`) |
| `src/components/workspace/customers/ContactCleanupPanel.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `action`) |
| `src/components/workspace/pay/InvoiceRecords.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `ir-pill`) |
| `src/components/workspace/pay/PayFlow.tsx` | 2 | disclosure or menu trigger 1, bespoke styled control 1 | opens a panel or menu (aria-expanded/haspopup); bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `pf-advanced-toggle`, `btn`) |
| `src/components/workspace/pay/VaultDeliveryTiming.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `vdt-retry`, `vdt-save`) |
| `src/components/workspace/pay/VaultPdfPreview.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows |
| `src/components/workspace/platform/WaGraphTools.tsx` | 2 | inline-styled bespoke control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/seo/Tools.tsx` | 2 | inline-styled bespoke control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `btn`) |
| `src/components/workspace/service/ShipmentTrackingPanel.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/whatsapp/auto-response.tsx` | 2 | pressed toggle or segmented choice 2 | selection state (aria-pressed), not an action |
| `src/components/workspace/whatsapp/catalog-builder.tsx` | 2 | inline-styled bespoke control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/ws/commerce/PriceCatalogPanel.tsx` | 2 | icon or glyph control 1, pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; bespoke icon or glyph geometry |
| `src/components/ws/customers/ErasureScopeReview.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `CSS module`) |
| `src/components/ws/WsShell.tsx` | 2 | disclosure or menu trigger 1, bespoke styled control 1 | opens a panel or menu (aria-expanded/haspopup); bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `ws-sidebar-toggle`, `ws-signout`) |
| `src/contexts/ConfirmContext.tsx` | 2 | inline-styled bespoke control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/pages/workspace/commerce/index.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/pages/workspace/content/index.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/pages/workspace/service/index.tsx` | 2 | pressed toggle or segmented choice 2 | selection state (aria-pressed), not an action |
| `src/pages/workspace/task/index.tsx` | 2 | bespoke styled control 2 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/cart/CheckoutActive.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `checkout-action`) |
| `src/components/ContactMessageComposer.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `w-full`) |
| `src/components/LegalDocument.tsx` | 1 | disclosure or menu trigger 1 | opens a panel or menu (aria-expanded/haspopup); public surface with an approved local design (classes: `lgd-return-to-contents`) |
| `src/components/orders/OrderDueChooser.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `osf-action`) |
| `src/components/PageShell.tsx` | 1 | tab 1 | ARIA tab pattern with its own roving focus; public surface with an approved local design (classes: `ps-tab`) |
| `src/components/PublicSelectionControls.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design |
| `src/components/PushOptIn.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/components/RotatingPill.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design (classes: `rp-toggle`) |
| `src/components/SearchClearButton.tsx` | 1 | icon or glyph control 1 | bespoke icon or glyph geometry; public surface with an approved local design (classes: `public-search-clear`) |
| `src/components/VayuLokCompare.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design (classes: `nc-compare-action`) |
| `src/components/VayuLokLocationActions.tsx` | 1 | icon or glyph control 1 | bespoke icon or glyph geometry; public surface with an approved local design (classes: `nc-location-share`) |
| `src/components/VayuLokPollutantInfo.tsx` | 1 | disclosure or menu trigger 1 | opens a panel or menu (aria-expanded/haspopup); public surface with an approved local design |
| `src/components/VayuLokReferenceTimeline.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design |
| `src/components/VayuLokSessionAlerts.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design |
| `src/components/VayuLokWeatherTimeline.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design |
| `src/components/VoiceSearchMic.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design (classes: `voice-search-mic`) |
| `src/components/wa/banners.tsx` | 1 | icon or glyph control 1 | bespoke icon or glyph geometry; public surface with an approved local design |
| `src/components/workspace/channels/RcsTemplates.tsx` | 1 | inline-styled bespoke control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/customers/ConsentPanel.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `cp-btn`) |
| `src/components/workspace/pay/CollectCreate.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `primary`) |
| `src/components/workspace/pay/CollectLog.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows |
| `src/components/workspace/pay/CollectWorkbench.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows |
| `src/components/workspace/pay/PaymentCustomerPicker.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows |
| `src/components/workspace/service/VaultLogs.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows |
| `src/components/workspace/service/VaultMessageTimeline.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; order, cart, payment, Vault or sign-in flow: left unchanged to avoid touching guarded flows (classes: `CSS module`) |
| `src/components/workspace/service/WhatsAppServiceLogs.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/whatsapp/calling.tsx` | 1 | inline-styled bespoke control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration |
| `src/components/workspace/whatsapp/subscribe-settings.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action |
| `src/pages/post/[slug].tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration; public surface with an approved local design |
| `src/pages/relay-os/index.tsx` | 1 | pressed toggle or segmented choice 1 | selection state (aria-pressed), not an action; public surface with an approved local design (classes: `pp-tab`) |
| `src/pages/shop/[slug].tsx` | 1 | combobox trigger 1 | combobox trigger; public surface with an approved local design |
| `src/pages/workspace/engage/broadcast/index.tsx` | 1 | inline-styled bespoke control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `bc-ch`) |
| `src/pages/ws/collect/index.tsx` | 1 | tab 1 | ARIA tab pattern with its own roving focus (classes: `wsc-tab`) |
| `src/pages/ws/settings/index.tsx` | 1 | bespoke styled control 1 | bespoke layout (row, chip, card or tool) that the V6 action shape would change; needs a visual check before migration (classes: `ws-settings-signout`) |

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
| Reference archive | Five references documented in [samples/README.md](samples/README.md). References 1, 3 and 4 come from one SVG. All five raster originals and their checksum manifest are archived under `samples/originals/`; see the README for provenance |
| Concepts | `v6-more-products.svg` and `v13-account-legal-review.svg` moved to [concepts/](concepts/) so `samples/` holds only the references |
| Dead CSS and duplicate icons | A grep of `ui-` and `wc-` selectors in `src/styles` found no class without a user in source. Nothing was removed. No duplicate icon implementation was proven unused |
| Ratchet | Recomputed: tables 0, toggles 9, raw buttons 445, checkboxes 2 |
| Remaining migrations | Raw buttons and local toggles listed above with reasons; no raw table remains |
| Device acceptance | Pending (cannot be done in this environment) |
| Screen-reader acceptance | Pending |
| SEO acceptance | Pending |
| Search Console acceptance | Pending |

### Public action follow-up

Nano Climate has permanent From/To labels and no visible hero SKU; the catalogue identity is unchanged. Orders embeds one canonical policy. Checkout, Blog, map, legal contents and travel actions use the V6/V7 contracts. The original PNGs are in samples/originals. Live authenticated and device acceptance remains distinct from implementation.

## Public correction closure

#3124–#3126 unified World time labels, Contact, policy disclosure and mobile policy text, product/appointment/checkout actions, Orders policy, map/swap controls, legal contents and travel actions; Nano Climate hero SKU removed. This follow-up covers Contact operation feedback, Vault safe contextual recovery, Green Ledger help and consent checkboxes, and shared CTA role tokens. Do not mark the remaining raw-control census, live browser acceptance, Search Console or payment/ownership end-to-end tests passed without evidence.

### Container and control follow-up (9 December 2026)

The previous 445 raw-button matches are a regression upper bound, not 445 defects. The original-invoice actions (5), disabled Vault states (2), and non-payment request Submit/Cancel (2) now use Button while preserving the existing visible labels and disabled/click semantics. Recompute the ratchet after a full source census; do not count arbitrary native or specialist controls as defects. The customer task measure is 720px. Arogya Yatra's parent and policy column use that token, and Checkout status no longer owns legacy card CSS. The wide Travel and Green Ledger forms share the unboxed surface but preserve their existing content width, inner controls, reports, tabs and functional boundaries. Authenticated Workspace and real payment/device acceptance remain separate.
