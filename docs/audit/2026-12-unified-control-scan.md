# Complete search-foundation control scan — updated 11 December 2026

## Scope and reference

Original review base: `4c771a3bb12126dc7140312101694be3b3fa2e97` on `wecare.digital`, including the V6–V8 reference-sheet work in #3172. The current release base is `5dd1afbba44614d8755b4e20780f6bf2196c3473`, which includes MatterCount cases (#3173), navigation repair (#3174), consolidated tools (#3175), and estimate/evidence workflow improvements (#3176). The final runtime candidate is `cf2340515c5abe0dd3e4ceb47743b1524a4b129a`; the shared foundation and its 46-scenario fixture retain the verified implementation from `127ec77eed7d8d8e7d39cb815f53095101d4e90f`. The owner's follow-up asks to scan each control, complete the adoption and unify it using the existing search box. The existing search and five supplied reference sheets remain the references within the existing V6–V8 foundation.

The current candidate preserves the consolidated MatterCount page, its calculator-navigation callback, the shared Tabs component's optional band variant, the estimate-to-case handoff, evidence-file cancellation/checksum handling, and unique report heading IDs. The nine native controls introduced by #3173 remain in the census. Removal of five standalone page shells in #3175 reduces the TSX-file count from 359 to 354 without removing any native control. Four tool-specific file-input IDs and the affected census coordinates were refreshed against the combined source. The later #3176 reconciliation changed ten source positions without adding controls or changing their IDs, categories or rationales.

The review covers native input/select/textarea source nodes, shared UI primitives, local search callers, ordinary form wrappers, legacy CSS overrides, both authenticated shells and the existing design gallery. Source-node counts are not screen counts: a source node inside a map can render many fields, and routes reuse shared components.

The [complete per-control census](../design/foundation/native-control-census-20261210.json) traverses all 354 TSX files under `src` and classifies all 421 native input/select/textarea occurrences. It records every source location, control type, value expression, classification and rationale:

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

## Popup initialization correction

Fresh browser verification reproduced a first-open defect in the shared Popover. Eight fresh Colour-field mounts exposed a visible panel at the viewport origin without its staff ownership on the first animation frame. Two initially-open mounts also showed that the panel's ResizeObserver was not attached after mounting. The positioning effect now uses a server-safe browser layout effect, runs after the portal is mounted, and retains its second measurement, observers, dismissal and focus behavior.

The same first-frame check identified a second cause of movement: the global reduced-motion rule assigns a small nonzero transition duration to every element. With the default `transition-property: all`, the panel's computed coordinates animated from zero despite correct inline coordinates. The existing `.ui-popover` rule now sets `transition-property: none`, so measured positioning is immediate.

The existing shared-field verifier retains its immediate ownership assertion and adds bounded checks of ownership and viewport containment on the first visible frame for Select, Date and Colour. Independent before-and-after tests fail on the prior implementation and pass on the correction: eight fresh openings plus two initially-open mounts, including observer cleanup. No assertion was weakened.

## MatterCount tab accessibility correction

The focused review of the incoming consolidated MatterCount page identified a label-in-name mismatch: its visible tab read “Permits”, while its accessible name was “Permit tracker”. The page now keeps the visible tab label in its accessible name, producing “Permits: Permit tracker”; the other four tab names and all visible labels remain unchanged. This one-line caller correction adds one page to the original 96-file scope. The unchanged current MatterCount source gate passes all 56 checks, TypeScript passes, and focused lint reports zero errors and zero warnings.

The initial export fixture blocked the site's external Material Symbols font and rendered its ligature strings as text, which produced four additional findings. The exact public stylesheet and font were then cached and served locally. Provider APIs, analytics, sockets and writes remain blocked. Final accessibility checks use the actual font; the controlled diagnostic with a temporary DOM correction is excluded from product-verification results.

## Fresh verification — 11 December 2026

The final runtime candidate is `cf2340515c5abe0dd3e4ceb47743b1524a4b129a`, tree `443d467a834aa7b05a5433cb863c8c8db7ce59b2`, against production base `5dd1afbba44614d8755b4e20780f6bf2196c3473`. The 46-scenario shared-component suite ran at `127ec77`. An independent dependency traversal follows 45 actual fixture roots and compares all 136 component, script and imported dependency blobs, plus the styles, fonts and package inputs: every blob matches the final candidate. This preserves the result's provenance without claiming a rerun at the later revision. Subsequent changes preserve the incoming MatterCount work and correct its tab accessible name. Three fresh MatterCount scenarios pass against the unmodified `cf23405` production export, with no diagnostic DOM overrides. The report is updated separately from runtime code.

| Verification | Measured result |
| --- | --- |
| Full production command | `npm run build` passed, including TypeScript, compilation, generation and static export of 1,585 pages, and the content checks |
| Release contracts | Unmodified runner passed all 72 gate invocations: 50 Node source contracts, 83 Python unittest cases across nine suites, and 355 Python sources compiled without imports |
| Provider isolation | Zero attempted Python or Node networking during the guarded release-contract run; dummy credentials and SDK metadata discovery disabled |
| Existing browser suite | All 46 scenarios passed: public gallery 7, shared fields 6, shell/navigation 8, controls 3, data regions 6, catalogue 3, data presentation 9, dialogs 4 |
| Final MatterCount export | All three scenarios passed at 1440px, 390px and 280px RTL, including all five tools, keyboard tabs, deep links, history, retained input, explicit estimate adoption, protected unsaved case values, evidence checksum reset and unique report heading IDs |
| Automated accessibility | Shared suite: 37 scenarios and 65 Axe audit states, zero reported violations. Final MatterCount export: three scenarios and 21 additional Axe states, zero reported violations. Incomplete checks remain in the raw results |
| Popup regression | All six strengthened shared-field scenarios and all ten independent initial-frame/mount cases passed |
| Source census | Independent TypeScript AST traversal reconciled all 421 entries across 354 TSX files, with zero missing, extra, mismatched or unclassified entries |
| Adoption | 272 additional integrated wrappers, 14 additional shared search instances and two additional direct search frames |
| Static SEO | 1,521 unique sitemap URLs, zero failures |
| Editorial audit | 1,568 audited pages, zero unresolved pages |
| Blog audit | 1,424 posts, zero static failures; 453 entries retain the audit's non-blocking review classification |
| Lint | Full repository at `456024a`: zero errors and 230 warnings. Eighteen integrated files at `878c498`: zero errors. Popover and its verifier at `127ec77`: zero errors, with one unchanged existing Popover warning. The merged CasesWorkspace and MatterCount page at `cf23405`: zero errors and zero warnings |
| Scope | 97 files: 80 TSX, five stylesheets, eight verification scripts, and four documentation/inventory files |
| Protected paths and formatting | No backend, provider payload, package, lockfile, workflow, infrastructure or deployment configuration changes; whitespace checks passed |
| Portable preview | Actual shared components, CSS and embedded font at `127ec77`; 1100px, 390px and 280px plus RTL passed, preserving 54px actions and 13px corners, with zero external requests, browser errors or reported Axe violations |

The browser fixtures use the production components and CSS with synthetic values and blocked provider traffic. They exercise public reference states, both staff shells, connected labels, controlled values, search Enter/clear/focus, selection, date/colour portals, keyboard and touch behavior, disabled fieldsets, dialogs, data presentation and catalogue editing. All three catalogue scenarios recorded zero writes. The final MatterCount export scenarios recorded zero page errors and downloads. Their revision stamp is explicitly a local fixture stamp backed by the successful build receipt and exported HTML hash, not a production-deployment signal. Relevant scenarios cover 280px layouts, RTL and forced colours. Desktop and phone gallery renders were visually inspected; this is not a pixel comparison against an approved screenshot baseline.

The local runtime was Node 24.22.3, Python 3.12.16 and Chromium 158.0.8127.0. Existing dependencies were used without changing the package or lockfile. The repository's CI retains its own pinned Node/Python installation and remains a separate required gate. Axe's incomplete colour-contrast, ARIA-reference and symbolic information-button checks are retained for human assessment; zero reported violations is not a claim of complete accessibility certification.

Successful local builds and fixtures do not establish live authenticated workflows, payment capture, message sending, provider mutations or physical assistive-technology coverage.

## Delivery state

The earlier V6–V8 alignment in #3172 is deployed. The published unification branch `fix/unified-controls-search-foundation-20261210` exists at `456024a11959d0548486248bc68f9d3f73bbbe98`; the reconciliation, popup correction and tab-label correction are committed locally. At the final GitHub source read, the feature branch had no PR and no CI check runs, while `wecare.digital` was at `5dd1afbba44614d8755b4e20780f6bf2196c3473`.

At 04:27 IST on 11 December 2026, the working AWS Primary connection confirmed that Amplify job #1355 had succeeded for that base revision, including BUILD, DEPLOY and VERIFY. The then-public build marker returned the same base revision; historical evidence, not a current route. The final unified-controls candidate is not deployed; AWS reconnection is not required.

The intended release updates that existing feature branch and opens one normal PR into `wecare.digital`. The existing `Public release regression checks` gate and custom Auto-merge workflow govern delivery; the custom workflow can merge draft PRs too. Production completion requires the merge, a successful Amplify deployment, and verification of the live delivered revision. No remote publication, PR, merge or deployment was performed during this verification.
