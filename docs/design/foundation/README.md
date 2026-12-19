# WECARE.DIGITAL shared design foundation

## Master index

| Document | Purpose |
| --- | --- |
| [WS migration acceptance register](../../continuity/WS-MIGRATION-ACCEPTANCE-20261219.md) | Canonical WS design reference and legacy capability parity gates |
| [Light-only surface audit](light-surface-audit-20261219.md) | Owner-approved light surfaces and forest ink, source evidence and remaining runtime acceptance |
| [tokens/README.md](tokens/README.md) | Colour, type, spacing, radius, shadow, motion, layer and layout values from tokens.css and design-tokens.ts |
| [component-inventory.md](component-inventory.md) | Version status (V6 to V13), PR tracking, remaining legacy components, gallery consolidation plan |
| [samples/README.md](samples/README.md) | Original PNGs and SVG archive with provenance |
| [Regenerate visual QA](#regenerate-visual-qa-on-demand) | Regenerate temporary QA captures from verified renders |
| [acceptance/visual.md](acceptance/visual.md) | Visual checklist |
| [acceptance/accessibility.md](acceptance/accessibility.md) | Desktop, mobile, foldable, RTL, keyboard and screen reader checklist |
| [acceptance/seo.md](acceptance/seo.md) | Search Console, Core Web Vitals, canonical, sitemap, robots |

V6 buttons (#3101), V7 feedback (#3102, #3103, #3108), V8-V12 (#3105, #3106) and V10 Table/Pagination with V13 legal acceptance (#3104) are merged. See component-inventory.md for what is still open.

Owner direction, 9 December 2026: public browsing without sign-in, unified V6 actions, no standalone skip control, and contextual V7 feedback instead of floating toasts.

## Sample archive

Keep original design inputs and editable SVGs in [samples/](samples/). Generate browser QA screenshots outside the tracked tree on demand. Original assets must be identified; reconstructed concepts and real screenshots must not be confused. Never include private customer information.

| Reference | Provenance |
| --- | --- |
| [V6 buttons](samples/v6-buttons.svg) | User-supplied buuton.svg, geometry retained, chat renderer metadata removed |
| [V7 feedback](samples/v7-action-feedback.svg) | Reconstructed chat concept |
| [V8 selection](samples/v8-selection-controls.svg) | Reconstructed chat concept |
| [V13 account legal review](concepts/v13-account-legal-review.svg) | Reconstructed chat concept, not evidence of implementation |

V4 forms and V5 search use the live components in DesignReference and PublicDesignReference; original standalone images were not supplied in this conversation. Existing [Nano Climate mockup](../nano-climate-v11-mockup.html) remains in place.

## Shared foundation

Use tokens.css and design-tokens.ts, existing shared components, and one design gallery. V6: labeled actions 54px/13px, desktop 17px, mobile 18px; icon targets 44px. V7: reuse FieldFeedback shapes, preserving meaningful accessible error text and confirming outcomes before showing success. V8–V12: migrate selection, dialogs, data table, pagination, progress and accessibility components. V13 requires server-side versioned acceptance evidence and privacy notices/consent before applicable processing, not blanket consent or client-only acceptance.

Public URLs, metadata, sitemap, robots directives and native links remain unchanged. Gate only owned transactions, preserving existing API authentication, ownership checks, staff sign-in, and Vault access control. Main landmarks and Alt+Shift+M provide keyboard bypass without a standalone skip control. Validate keyboard accessibility, desktop/mobile/narrow/RTL, and native action semantics in targeted QA. Keep the existing release build job; do not reintroduce the obsolete CI matrix.

## Initial migration

Home ClosingBand and shared PillButton, Button and IconButton use the V6 action vocabulary. Both design galleries demonstrate the real reusable components. Orders account actions, table copy/more controls, request forms and checkout request actions opt into the same styles. Copy feedback is local and shown only after the clipboard confirms success. The remaining toast call sites and older local buttons need a staged migration, not a global deletion that hides operational errors.

## V6 navigation continuation

[More products](concepts/v6-more-products.svg) is a reference concept, not a live screenshot. Header uses the shared secondary action and circular glyph; the original double-chevron SVG and scroll behaviour remain. Public, Workspace and compact /ws no longer render standalone skip controls; existing main landmarks and the shared Alt+Shift+M shortcut remain. Release contracts now validate the intended keyboard behaviour rather than the removed links.

## Tracking
See [component-inventory.md](component-inventory.md), [acceptance/](acceptance/), [tokens/](tokens/) and [visual QA instructions](#regenerate-visual-qa-on-demand). V6 sizes and icon tones, the shared busy glyph and the V7 `useActionStatus` primitive are documented there.

## Audit 9 Dec 2026 (fix/audit-ui-a11y-feedback)
Fixed: Workspace legacy hover/active/focus rules no longer override V6 actions; disabled beats icon tones; checked checkbox keeps a 3:1 border and the selected tab has an underline; persistent errors are not replaced by later success/info; urgent feedback scrolls into view (reduced motion respected); shallow route changes keep results; one live region per notice; Tabs no longer point aria-controls at missing panels; Table headers align to start; PayFlow and Orders report failures they used to swallow; legal acceptance counts only for the contact's current owner.
Current correction: Vault now uses the approved V7 contextual feedback for failed owner-scoped actions and genuine post-verification pricing progress. Identity restoration, owner lookup and redirects remain silent; no change to the private preflight release guard. The earlier presentation-only prohibition on owner-verified inline notices is superseded by the latest feedback reference. Open (owner decision): dues payment and native WhatsApp cart are not legal-gated; post-payment Leave Review/Track/Referral are no longer legal-gated (#3120); payment gates remain; Orders search covers loaded pages only (the orders API accepts only limit and cursor, so the control is labelled "Search loaded orders"; a server-side query needs an API change).

The shared V6 action type follows the public CTA role tokens (including Home mobile overrides); compact actions retain their compact scale. Native disclosure summaries opt in via the same action contract. Source compliance and deployed acceptance remain separate.

Owner-approved 10 December 2026 (Option B): the canonical PolicyDetails native disclosure alone reverses the primary Checkout resting pair, using `--public-action-primary-glyph-fill` (#E8F5BD) via `--public-policy-surface` for its summary and `--public-brand-lime` (#D1F470) for its chevron circle. Forest ink, geometry, secondary hover, keyboard focus, open/close rotation and forced-colour support remain shared V6. Ordinary secondary actions and the original V6 sample are unchanged.

## V14 Unified Contextual Control Shelf

Owner-selected direction: Option 4 (unified tonal surfaces with contextual purpose labels and compact tool names) with the existing five-colour Shop palette on labels and circular icons. Search is the first control, all tabs stay in a single native horizontally scrollable row, and only the selected tab receives the full palette tint. See [V14 acceptance and integration](v14-control-shelf.md). The approved component is included in Activities, MatterCount and the provider-free design reference. Deployed acceptance is recorded separately.

## 15 December shared foundation continuation

Source changes: single-field Auth uses a 400px maximum, the existing connected tonal label (no repeated placeholder), and shared checking feedback via the original glyph and accessible announcement (the added field-level perimeter pulse is withdrawn); Vault keeps its compact 560px maximum and customer details retain 720px. Reduced-motion and forced-colour behavior remains explicit. StatusBadge is the shared presentation primitive for migrated WhatsApp, SEO and ledger statuses; missing risk, flag and invoice information is not inferred as a confirmed value. Workspace Table reuses Checkbox and preserves caller-provided cell styles and accessibility names. Product SEO metrics reuse WorkspaceMetricGrid. The shared outcome predicate rejects explicit false and ok:false results; retry captures the attempted callback (callers must capture immutable input). CSS/TS delivery status values are checked for parity. Existing design reference specimens demonstrate real shared components with synthetic values.

Not a claim of complete platform migration: V15 data provenance and result families, remaining card/status consumers, server-wide search, complete journey contracts, overlay reconciliation and native/assistive technology acceptance remain open. Preserve source rights, owner checks, explicit provider acknowledgement and the closure gates in docs/continuity/BLOCKERS.md. Exact-release Cloud QA is required separately.

Owner correction, 15 December: loading is not field focus. The added checking-specific field outline, active fill, glow and animation were removed in #3369. The subsequently approved whole-task frame extends the Auth/Vault design to customer, checkout, request, search, assistant, data and staff input sections: a thin pale-lime resting perimeter stays visible; real pending work adds a stronger lime border and a moving accent for two 2.4s passes, then a steady border until settled. The shared frame uses existing palette, radius and spacing tokens; it does not resize fields or intercept interaction. Reduced-motion and unsupported mask implementations use the static pending border; forced colors use system colors. Preserve ordinary focus indicators, compact measures, typography, validation and all session/ownership safeguards. Initial Vault identity restoration remains silent by existing contract; only owner-verified visible price preparation (for unpaid files) or file actions animate the Vault section. The rollout explicitly opts in existing task containers, customer details and legal acceptance, paid/nonpayment requests, appointment and travel assistants, staff customer and Vault editors, inbox composer, workspace search, the four local Green Ledger forms, published results and service data states. Nested tasks contribute their genuine pending state to the outermost opted-in section without drawing another perimeter. Tight or scroll-contained sections use the same line at the inside edge; print omits the decoration. No global rule boxes individual inputs, native/provider controls, menus or every dashboard card. Local synchronous calculators use the resting state only. Unreviewed consumers and authenticated/device acceptance remain open. The existing public gallery shows the same shared frame with synthetic states.

## Shared typography and truthful data continuation

One responsive form-value role now governs ordinary public fields, connected inputs, phone calling code and shared pickers. Keep the existing 20px desktop and 18px approved phone/coarse-pointer values, 15px tonal labels, 400px Auth measure, and separate dense staff scale. Base CSS/TS type, spacing and radius parity is checked without confusing responsive overrides with the base definitions. Auth geometry QA also asserts rendered value and label typography.

V15 supports explicit partial, stale and unavailable results in the existing result surface: partial/stale zero rows cannot claim a complete empty result, and missing provenance is visibly unavailable. No provider, publication right or new data is assumed. Static architecture reference counts are labelled as documentation, not live AWS counts; the existing metric grid presents them. Shared major-unit invoice formatting is separated from exact safe-integer INR paise.

Remaining: actual data rights and chart/map/export contracts, all remaining card and badge consumers, complete server-side owner-scoped search, full operation-result and idempotency contracts, legacy overlay bands, native/assistive acceptance and exact-revision deployment QA. The structural JSX checks are scoped to the reviewed shared consumers, not a replacement for the legacy ratchet. No live identities, OTPs, payment actions, IAM or audit policy changes are part of this source batch.

## Section-frame coverage and spacing closure

The approved Auth/Vault perimeter remains one decorative layer: 1px pale lime at rest, 2px lime while genuine work is pending, with the existing two 2.4-second passes. It now lies inside the section bounds, rather than protruding into the gutter. Reserve 24px desktop, 16px mobile/coarse-pointer/fold, and 12px below 360px through the shared task-padding token. Existing 400/560/720px maximum measures, transparent surfaces and ordinary field/action geometry remain. Nested frames do not add another border or another shared padding layer. Existing staff panels with intentional padding retain their layout.

Additional source adoption: Request Workspace directory, order lookup, response/application composer and document register; Website Drop Docs review/download and response; Subscribe configuration/customer search; Shop/blog search and V14 local result sections. The public shelf rail and local filters remain synchronous and never simulate loading. Workspace search retains its query/debounce status but animates only actual retrieval. Elsewhere remains tied to its real loading state. Direct static pending styling is independent of :has; nested aggregation and travelling accents progressively enhance capable engines. Native controls, actual provider widgets, permissions, money and existing security gates are unchanged.

The structural source census runs with the existing public-experience checks and can be exported with `node scripts/check_foundation_section_inventory.cjs --json`. It reports native forms, explicit lexical frame ancestry, uncovered form candidates, and frame roots. It rejects per-input decoration, invalid literal frame states, and missing frames on the reviewed paths. In existing PR CI it also compares lexical misses per changed file with the exact base revision and rejects an increase unless the form has a documented inherited/specialist exception. Exceptions require a literal rationale and remain visible in the census; this ratchet does not establish runtime ancestry. Component composition and conditional rendering require separate runtime evidence; an unframed lexical form is a review candidate, not necessarily a defect. Do not describe this census as full production or device acceptance. The original native-control census and exception register remain intact.

## Interaction and data closure continuation

The #3381 exact CI census reported 385 TSX/JSX files, 22 native forms, 20 with lexical frame coverage, 51 frame occurrences, and two candidates. Resolve the two candidates with explicit narrow navigation/search exceptions: the V14 rail retains its compact horizontal geometry and the native article search keeps its search-field skin; article matching results use ordinary shared search rows and announce archive retrieval without a perimeter. Re-run the structural census on the exact change, and distinguish lexical coverage and exceptions from runtime composition.

The existing async mutation wrapper now claims its operation before calling it, rejects overlapping submissions, keeps processing through an attempted reset, and permits explicit retry only after failure. This is a local single-flight guard, not backend idempotency or confirmation of provider outcomes. Latest-request presentation semantics for other hooks remain intact. Service zero-row partial responses are incomplete, not confirmed empty; public published records show page ranges and essential supplied provenance outside disclosures. The WS customer directory uses the shared metric grid and discards superseded directory reads; loaded counts are not global totals. Orders retains its existing loaded-scope behavior without adding wording previously rejected by the owner. Invoice display uses each stored currency's standard precision, without changing stored amounts or payment logic. Shared popover Escape consumes the key before subsequent window listeners.

Still open: authoritative owner-scoped server search and cursor/coverage contracts, validation and idempotency per mutating service, live provider and ownership acceptance, V15 charts/maps/export rights, broader composite migration, overlay stack parity across legacy surfaces, exact deployment QA and manual device/accessibility. No new design palette, motion or infrastructure.

## Owner correction: scope the section perimeter to real tasks

The animated outer perimeter belongs to Auth/OTP, customer details and registration, request/application/appointment forms, owner-verified Vault file actions, checkout/payment/recovery and actual staff input or submission tasks. Do not frame articles, navigation, search results, directories, read-only reporting or reference panels simply for compliance. The V14 rail and native blog/article searches are explicit nontransactional form exceptions. Their focus indicators and loading/status announcements remain. The previous broad perimeter rollout is superseded by this narrower rule; existing ordinary card borders are not prohibited.

Header, Workspace search, article matching results and V14 local results now share semantic title, detail, row and status roles, based on Home's existing responsive body size and card weight (20px desktop title, 22px enlarged mobile), supporting text (16px), Inter, body tracking and line height. Search inputs retain their original pale lime and focus tint; ordinary result rows are white, selected/hovered and best-match rows use the distinct existing #E3EFC6 tone, and neutral card hairlines separate rows. Literal match emphasis uses an underline instead of another input-coloured fill. Natural wrapping and keyboard/forced-colour focus remain. No changes to result ranking, source permissions or search coverage.

## Regenerate visual QA on demand

Generated QA screenshots are disposable. Generate fresh evidence from the exact revision when needed.

- Use `npm run qa:public-design` for the provider-free gallery. Set `PUBLIC_DESIGN_OUTPUT` outside the tracked source tree.
- Use `scripts/verify_public_browser.mjs` and `scripts/verify_foundation_adoption.mjs` with `PUBLIC_QA_OUTPUT` outside the tracked tree.
- Use `node scripts/check_layout_overflow.cjs --base http://localhost:3000 --routes /,/contact/ --widths 280,320,390,768` for overflow checks. Supply a temporary `--shots` directory only when images are needed.
- Record revision, browser, viewport and test results. Never commit generated captures, customer information or temporary unauthenticated pages.

Preserve [original design references](samples/originals/) and [component inventory](component-inventory.md). Create a fresh explicit comparison baseline only when required.

## Consolidated closure — search reading layout and staff CSS ownership

Discovery results use shared `SearchResultCopy` and `SearchResultArrow` with stacked title/category/detail, Home typography, neutral separation, 16px row padding and a white resting surface. Best-match ranking is a group label, not a permanent selection tint; active/focused/hovered results retain the existing soft lime. V14 tool selection keeps its check indicator. No discovery perimeter, no provider-picker or transaction redesign. Workspace quick search deduplicates local/remote contact identifiers and discloses bounded retrieval; it is not complete server search.

`WorkspaceMetricGrid` owns its staff metric layout within the component, so both authenticated shells share it without placing `/ws` rules in the removable Workspace-only sheet. Keep the CSS scope gate intact and prove geometry with the existing fixture. The 33-project closure matrix remains in the route inventory; no project is certified by this source pass.

## Staff search and explicit recovery contract (staged, not production-activated)

Workspace quick search uses typed existing list/search results: denied/unavailable or malformed source responses are incomplete, not confirmed empty. Abandon obsolete link retrieval. The invoice and flow-submission handlers gain an opt-in `staff-record-v1` read-only query mode after the existing role gates (Viewer for invoices, Operator for submissions). One projected DynamoDB scan page per request, 20 returned matches maximum, query-bound continuation and explicit partial/complete coverage. It excludes addresses, form payloads, tokens and other non-display data. No new route, permissions, indexes, write operation or provider action. This is a bounded search foundation, not indexed global ranking or a transactional snapshot. Do not switch the UI to this mode until exact packaged runtime, role denial, deployed contract, pagination and capacity tests pass; existing quick search remains bounded and labeled. No full cross-owner or public search expansion.

Shared async actions now decline callback retry when explicit failure metadata says outcome unknown or retry is not permitted. Domain reconciliation and server-side idempotency remain mandatory. Legacy boolean/exception callers still require migration.

## Progressive discovery and exact indexed lookup

Remote sources now publish independently, retain selected positions, deduplicate canonical contacts, and show up to eight quick matches per remote source without a global twelve-result truncation. Existing authorization and bounded list behavior remain in force. The staged server search adds explicit case-sensitive exact lookup on existing invoice and submission keys/indexes; no scan fallback for exact queries, no new permissions, no production activation. Broad text remains bounded and explicitly incomplete until all pages are examined. Verify the actual deployed roles, packaging, capacity and client contract before activating. The existing source gate now enforces all 33 canonical project IDs against the acceptance matrix.

## V15 — owner-selected compact discovery rows (2026-12-15)

Supersedes plain-arrow/soft-lime discovery presentation. Header, Workspace quick search, article matches, contextual tool discovery (including Bharat Search), cross-channel message/contact results and filtered legal contents share the existing five Shop colours in displayed order, Home title/supporting font roles, a 36 × 3px accent, a 44px decorative rounded arrow/check, white rest and matching pastel active/hover/focus. The content remains immediately visible. One short supporting text block, no additional badges, shadows or task perimeter. Bounded accent-only reveal (220ms, at most 120ms stagger), logical arrow nudge, reduced-motion and forced-colour support. Progressive Workspace results retain their positions and palette slots. Actual selected tool uses a check; rank, links, keyboard selection, privacy and authorization are unchanged. Preserve specialized form/places/currency pickers, catalogue/editorial cards, factual record tables and data views. Existing staff search coverage and release gates are unchanged. Verify rendered geometry and motion before declaring exact-release visual acceptance.

## V16 staged bounded discovery and read lifecycle

The two remaining filtered discovery surfaces (Blog archive and WS section finder) use V15 only during actual search; normal editorial browsing and sidebar navigation retain their original roles. The quick record search is staged against the explicit staff-record-v1 projection/coverage envelope, with no legacy invoice or submission list fallback. Each source has one bounded request; broad text remains a scan page, not a full-text index. A partial zero-row response does not establish absence. Communications search uses the existing authenticated contact search and inbox history pages (100 per user-driven page), never preloads the entire directory or 2,000 messages. The caller may explicitly search older history. Typed source failures, sampled/partial coverage and obsolete requests are distinct. Safe read cancellation does not record an outage or replay an abandoned read; writes retain the existing timeout/unknown result and idempotency policy. API error logs omit query/body/error details. The draft must remain gated until exact served staff contracts, role-denial/positive fixtures, capacity and browser acceptance are recorded. No changes to backend roles, customer access, payments or provider actions.

## Unified search lifecycle and data states

`src/lib/searchCoordinator.ts` owns every search surface's lifecycle: per-source status and coverage, cancellation of obsolete requests, retry of only the failed source, continuation, and keyboard selection keyed by record identity so late results never move the highlighted row. The workspace palette and the messaging search page run remote sources through it. The header menu and the `/ws` sidebar are local-only finders and use its `localSearchState`; the blog archive uses `resolveDataState` for its single static index.

`src/lib/dataState.ts` defines the one vocabulary (loading, ready, empty, partial, stale, unavailable, access-restricted) used by `ServiceDataState`, `PublicDataResults`, `ErrorState`, `DataLoading` and `SkeletonRegion`. `empty` is reachable only from a complete, successful read: a failed, refused, stale or partial zero-row read is `unavailable` or `access-restricted`.

`src/lib/recordIdentity.ts` is the canonical record key and deep-link registry. Staff record routes cannot be resolved for a public or customer audience.

Quick staff search (`src/lib/staffQuickSearch.ts`) uses the backend's existing `exact` lookups automatically for identifier-shaped queries (invoiceId, referenceId, submissionId, submissionNumber, orderId, phone). An exact hit skips the scan. Otherwise one bounded `staff-record-v1` page runs, and "Search more records" continues it with the server cursor. No new route, IAM permission or DynamoDB index is involved, and responses must still satisfy the strict `staff-record-v1` envelope or the source is unavailable. Release acceptance on the deployed alias (role denial, exact and cursor fixtures, capacity) is unchanged and still required before relying on this in production.


## Production reference

Use /ws/design-reference as the master staff reference for public and authenticated controls. Source examples belong in the existing embedded gallery using src/components/ui and src/styles/tokens.css. Keep src/lib/design-tokens.ts synchronized for inline consumers. The width selector limits a container. It cannot test viewport media queries by itself.

Run PUBLIC_DESIGN_SCOPE=master node scripts/verify_public_design_reference.mjs with the separate Playwright QA dependencies. Inspect master-gallery.json and screenshots for desktop, tablet, phone, forced colors and narrow RTL. The harness uses synthetic data and workspace CSS. Repeat on the actual WS export and public routes before accepting visual parity. Record baseline revision, browser version, CSS hash, keyboard results and unexpected network requests.

Set PUBLIC_DESIGN_SHELL=ws with the master scope to exercise WsShell, the public stylesheet and the embedded gallery together. The QA harness replaces the remote brand image with public/meta-icon.png and blocks other network traffic. It substitutes router methods and does not sign in. Run node scripts/test_ws_mount.mjs for the separate synthetic role matrix.
