# Complete search-foundation control scan — 10 December 2026

## Scope and reference

Original review base: `4c771a3bb12126dc7140312101694be3b3fa2e97` on `wecare.digital`, including the previously merged V6–V8 reference-sheet work in #3172. The publication branch also preserves `63cc3b23bba17aa33d995162b77b57d7f35f7017` (MatterCount cases, #3173), merged after the original review. Its two added TSX files and nine native controls are included in the current census below. The owner's follow-up asks to scan each control, complete the adoption and unify it using the existing search box. The current search and the five supplied reference sheets are the references; no parallel design system or gallery is introduced.

The review covers native input/select/textarea source nodes, shared UI primitives, local search callers, ordinary form wrappers, legacy CSS overrides, both authenticated shells and the existing design gallery. Source-node counts are not screen counts: a source node inside a map can render many fields, and routes reuse shared components.

The [complete per-control census](../design/foundation/native-control-census-20261210.json) traverses all 359 TSX files under `src` and classifies all 421 native input/select/textarea occurrences. It records every source location, control type, value expression, classification and rationale:

| Classification | Source occurrences | Treatment |
| --- | ---: | --- |
| Explicit canonical UI, integrated or shared fields | 308 | Shared field foundation and native semantics |
| Green Ledger render-prop field | 1 | Already integrated by its shared `Shell`; corrected AST ancestry false positive |
| Native controls inside canonical search wrappers | 19 | Existing search skin and owner-controlled queries |
| Native specialty types | 34 | 22 file, five hidden, three radio, three checkbox and one range; preserve their native/shared role |
| Reviewed rich editors and composers | 7 | Explicit layout/font exceptions |
| Owner-layout and fallback fields | 52 | Classified below; no ordinary portal escapes the shared skin |
| **Total** | **421** | **Every native source occurrence classified** |

This diff adds 272 explicit integrated-wrapper source occurrences and 16 search adoptions: 13 live placements and three real DesignReference specimens. Fourteen use `WorkspaceSearchField`; two composite searches use the canonical wrapper directly. The shared control also forwards native props so the existing media-library Enter behavior remains available. The five additional frames beyond the original review's 267 connect the newly merged MatterCount case fields.

The association review also closes 112 pre-existing sibling-caption gaps in 19 migrated files. Three additional conditional template fields are covered after reviewing JSX-fragment ancestry. Safe single-control frames use a real implicit label with valid phrasing content; controls keep their native attributes, callbacks, refs, limits and disabled/required semantics. Actual transformed JSX samples verify accessible names and caption-click focus at 390px LTR and 280px RTL, including dynamic labels, counters, code textareas, read-only and disabled fields.

## Common foundation

| Role | Current contract |
| --- | --- |
| Search frame and ordinary connected field | 13px outer corner, pale `#F3F9E0` resting surface, active `#EBF5D2`, transparent reserved perimeter and lime focus perimeter |
| Permanent label | Connected tonal `#E3EFC6` label; 2px/10px padding; lime when focused; logical alignment in RTL |
| Text and prompt | Shared Inter body scale and forest ink; explicit useful prompts use neutral `#52635A`; caller retains actual value and accessible name |
| Native row and accessories | 44px minimum row/hit target; 32px painted circle where the existing control uses an icon accessory |
| Textarea | Multiline minimum height and vertical padding; rich message composers and code editors preserve their specialized sizing |
| Keyboard focus | Short contrasting inner mark and existing label emphasis; system outline in forced colours |
| Invalid, read-only, disabled | Real ARIA/native state; readable recovery text; dashed invalid resting cue; muted protected/disabled surface; no cosmetic success |
| Actions, feedback and selection | Existing V6 Button/IconButton, V7 contextual feedback and V8 Tabs/Switch/Checkbox/Radio; shared roles are preserved |

## Adoption completed in source

| Area | Changes |
| --- | --- |
| Search | Shared search adoption for Settings, invoice records, customer picker, Vault workbench/logs, shipment tracking, subscription settings, SEO filters and template media search. Command palette and WS navigation share the canonical skin while keeping their composite behavior. Existing gallery examples exercise the real shared control. |
| Messaging and channels | Ordinary fields in Push, RCS, SMS, Voice, automation, links, document scraping, contact and location composers use connected labels. Message body and rich composer ownership is preserved. |
| WhatsApp | Business profile, calling, campaigns, catalog builder, conversions, CTWA ads, flow tools, migration, templates and WABA management adopt the ordinary field foundation. Four legacy calling radios use the shared Radio. |
| Customers and commerce | Catalog and order forms, customer creation/editing, consent, contact cleanup and customer action dialogs use the same label/field contracts. Disabled service-form previews remain disabled; consent uses the shared native checkbox primitive. |
| Payments and Vault | Collect creation, payment customer details, item payment/service forms, payment flow, Vault forms and both Workspace/WS counterparts share the field skin. Amount, currency, number, date, read-only and required semantics remain with each caller. |
| Platform and support | Graph tools, Lambda preview inputs, SEO pages, confirmation prompts, fresh-start confirmation and TOTP entry adopt the ordinary field foundation. TOTP normalization and autocomplete remain unchanged. |
| MatterCount reconciliation | Connect five ordinary case-field wrappers and move the existing evidence-input caption into the shared Select label. All nine native opening tags, all three Select value/options/change contracts, and native fieldset ancestry remain unchanged. |
| Shared controls | Select/Date/Colour triggers, Switch, feedback disclosure and table sorting are protected from old generic button paint. Contextual feedback dismisses through IconButton. Popover retains staff portal positioning and viewport clamping. |
| CSS | Remove obsolete square/underline workspace form rules and duplicate search paint. Share the ordinary native fallback between Workspace and WS. Explicit integrated fields work inside dialogs and outside either shell. Honor reduced motion, forced colours and reviewed specialty exceptions. |

No package, lockfile, workflow, deployment configuration, backend, provider protocol or operation payload is changed. Search queries, clear behavior, refs, keyboard callbacks, native validation, disabled fieldsets, file restrictions and submission handlers retain their owners.

## Specialty boundaries

The shared foundation does not change an element's role. Hidden values remain hidden; native file/color/range controls retain their browser or shared-component contract. Scientific map/timeline controls, crash recovery, provider-managed controls and structural navigation keep their reviewed ownership. Rich inbox composers, Flow JSON editing, template/test JSON and Markdown editing retain code/composer sizing and font through explicit specialty markers. They still use shared actions and surrounding labels where applicable.

The 52 owner-layout entries are fully classified: 18 action composites (phone/contact, delay/suffix, prefix/link, OTP, wallet and command rows); ten conditional template/header/button/card/Flow fields; ten message/group form fields; nine inline record, table or payment-line editors; two read-only design specimens; one Lambda environment preview; one PayFlow address render site with the connected `.form-group` rule; and one public FX amount/currency composite. The 51 staff entries use the shared native fallback while retaining their owner-defined grouping. The FX amount/currency line retains its specialized public presentation. These are explicit role/layout decisions, not unreviewed alternate ordinary themes.

The existing ratchet remains: zero raw tables outside the shared UI, zero local overlays, empty blocks or spinner keyframes; 15 documented raw buttons, 63 structural bare-button uses, eight disclosure/navigation class names and two checkbox selector-string matches. These names do not mean eight remaining binary switch implementations or two raw checkbox controls.

## Verification and limits

The browser fixture uses actual production components and CSS, isolated from accounts and providers. It exercises Workspace and WS at 1440px, 390px and 280px RTL, including native semantics, controlled values, search Enter/clear/focus, Select/Date/Colour portal containment, switch keyboard/disabled states, invalid/forced-colour focus and inherited disabled fieldsets. The existing full gallery adds public reference states and accessibility checks. Source contracts remain in the existing release runner; no build or browser workflow is added.

Local Python contract checks use fixture credentials with SDK metadata discovery disabled and a harness that rejects all Python networking. This is a local verification environment, not a change to production or CI. An earlier unconfigured run was stopped when SDK initialization tried instance-metadata discovery; it is not counted as a pass.

Supporting local checks completed during the original review:

- Full `check_release_contracts.py`: 72 gate invocations, including 50 Node source contracts and 83 reported Python unittest cases; exit 0; zero Python network attempts recorded.
- `tsc --noEmit`: passed after all caller and label-association changes.
- Full repository ESLint: exit 0, zero errors and 230 existing warnings.
- Shared native production-CSS matrix: all six shell/width/direction combinations passed, including multiline geometry, select/feedback clearance and specialized editor sizing.
- Actual shared-component browser fixture: all six combinations passed, including native validation/submission, keyboard/clear behavior, portal containment, switch state and forced-colour focus.
- Source-extracted accessible-name/label-focus checks: passed at 390px LTR and 280px RTL for every migrated label shape.
- The legacy ratchet and whitespace checks passed; protected backend, package, lockfile, workflow and deployment paths have no diff.

The original final browser run passed all 46 scenarios, and the production build exported 1,589 pages with zero SEO failures and unresolved editorial pages. These were observed at implementation revision `94e37df2242a5251c6bf390f96dbf78b5b0b718e`; the session reset removed the temporary final checkout and logs. The original source remained available. The recorded four-file focus/RTL delta has been restored, the latest main branch merged cleanly, and the new MatterCount field adoption has passed TypeScript and semantic/source checks. Fresh release, browser and build verification of the combined publication source is being recorded before opening the PR.

The owner explicitly approved publication and deployment after the original automatic approval-review block. The intended delivery is one normal PR from `fix/unified-controls-search-foundation-20261210` into `wecare.digital`, using the existing required check, auto-merge and Amplify workflow. Successful fixtures and source checks do not claim a real payment, message send, provider mutation, authenticated operation or physical assistive-technology session. Required CI and the live delivered revision must be verified before production completion is reported.
