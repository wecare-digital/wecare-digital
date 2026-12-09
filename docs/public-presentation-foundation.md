# Public presentation foundation — Phase 2

Approved reference: shared public card, action, typography, spacing and state design. This builds on [Phase 1](public-control-foundation.md), the existing tokens and public interactions. No second design framework.

| Role | Standard |
| --- | --- |
| Brand | Forest #1a3a2a, lime #d1f470 |
| Ordinary card / secondary surface | #f3f5f0; hairline #e5e8dd, no decorative lift or shadow |
| Weather surface | #edf5fc; retain weather-specific variants |
| Control / dropdown / standard card / feature | 6 / 8 / 16 / 20 px |
| Public type | Existing responsive Home hero, section 28–40, card 22, body 20, support 16, meta 14; retain deliberate compact and mobile variants |
| Numeric readings | Tabular figures; main air reading 36–64; temperature/clock and compact readings keep their own size roles |
| Spacing | Use existing 4px-based tokens, public card padding 24/20/12 for desktop/mobile/extreme reflow |
| Primary browse actions | Lime/dark green, 6px radius, no hover lift, visible focus; native links remain links |
| Public empty/loading/error panels | Explicit data-public-state, optional compact density; existing messages, live regions, retry actions and min-height reservations remain owned by callers |

Adopters: Blog/News listing via BlogIndexView, Shop, product perspectives, public browse buttons, RSS, Nano Climate main/current/context/measurement/utility/forecast/history/compare cards and Climate Clock, shared inline notice geometry. Retain editorial accent spines, the Home hero/dock, intentional climate clock illustration, heatmap and Phase 1 progress/picker controls. Selection lime is not a severity color; AQI/UV calculations, colors, missing-data handling and provider attribution are unchanged. No changes to requests, provider credentials, billing, quotas, routing, authentication flows or staff surfaces. Existing checkout/receipt card consumers inherit the shared radius and padding; verify them as part of regression QA.

## Review before merge

- Run the source release contract and existing Nano Climate presentation checks.
- Run typecheck/full production build.
- Compare Home, Blog/News, Shop, product pages, Nano Climate and checkout on desktop and mobile, including 160–340px reflow, translated labels and RTL.
- Test real search, pagination, forecasts, heatmap, retries, keyboard focus, disabled controls, forced colors and reduced motion. Check neutral/lime contrast; visible numerical values must remain readable.
- Source assertions are not proof of browser rendering or complete accessibility. Keep as draft until reviewed; no production deployment requested by this PR.

## Status palette (owner-approved)

No red or amber paint for general errors, warnings, pending/delayed or unavailable states. Use a neutral surface (#f3f5f0), charcoal error ink (#374151), muted green-grey warning ink (#52635a), and explicit state wording/icons. Keep lime for selection/actions/success and retain accessible focus and persistent error/warning feedback. Informational/processing notifications are neutral; successful notifications retain the established lime treatment. Preserve existing Home/category identity, provider attribution, scientific AQI/UV/weather-risk scales, and their severity semantics. This is a presentation-only rule, not a change to freshness thresholds, request behavior, or data.

## Phase 3A — Internal component reference and visual regression workflow

Open Workspace → Platform → Design Reference → Public website. The existing Workspace reference remains available under its own selection. The gallery is a synthetic, interactive specimen of the real public search/dropdown/selection/progress/notice and Nano Climate primitives, using the shared production theme in a local scope. Card/typography examples consume CSS tokens; no independent design framework. Width presets demonstrate container reflow; actual viewport breakpoints are checked separately. The microphone specimen is deliberately disabled and must never construct speech recognition.

### Browser QA (provider-free)

Use an installed repository checkout (Node version specified by package.json) and Playwright with Chromium installed in the QA environment. No production dependency or authentication is needed. The runner builds an isolated temporary static Next.js fixture from the same gallery and production CSS order, blocks nonlocal and non-read-only network requests, uses synthetic readings, and cleans up the fixture. It never adds a route to the production application.

- `npm run qa:public-design` — check interactions, keyboard, computed styles, missing data, responsive layout and screenshots (desktop, tablet, phone, narrow phone, RTL and forced colors; reduced motion).
- `PUBLIC_DESIGN_MODE=record PUBLIC_DESIGN_BASELINE=/absolute/new/baseline npm run qa:public-design` — after visual review, record an immutable candidate baseline in a new directory whose parent exists.
- `PUBLIC_DESIGN_MODE=compare PUBLIC_DESIGN_BASELINE=/absolute/approved/baseline npm run qa:public-design` — exact PNG comparisons; a mismatch fails and retains actual screenshots for review. Use the same Chromium version, OS, fonts, and device scale factor. Set PUBLIC_DESIGN_OUTPUT to an explicit evidence directory if needed; otherwise a temp output directory is reported.

The existing scripts/verify_public_browser.mjs remains the deployed public-route smoke test. Its approved origin and provider rules still apply. This fixture does not certify complete accessibility, production-route layout, or live provider correctness. Do not claim a visual baseline is approved until the screenshots have actually been generated and reviewed. The provider-free source contract runs in the existing release runner; optional browser QA is separate, respecting the repository's current CI configuration.

### Review checklist

- Inspect all six screenshots and keyboard focus on real components, particularly the approved lime progress track against the neutral track.
- Check existing Workspace reference selection and confirm the gallery theme is scoped, not a Workspace-wide reset.
- Confirm gallery actions only mutate sample state, and status colors are neutral except selection/success and scientific scales.
- Run the production build and public-route browser smoke test before claiming live parity. No new APIs, quotas, billing, credentials, or authentication paths.

## Canonical public design hierarchy (owner approved)

Home is the reference for typography, hero, spacing, page alignment and brand; its existing buttons are protected. Submit Request is the reference for ordinary public fields and labelled actions outside Home: soft lime tint, 6px radius, borderless field surfaces, 52px action/field role, 116px multiline role, forest focus, underlined action labels and no decorative lift. This supersedes the Phase 2 bright-lime browse button decision. Existing icon controls, tabs, progress, search/language pickers, native file controls, provider chrome and scientific illustrations retain their functional roles. Red/amber are not ordinary status colors.

This migration consolidates the non-Home action theme, adds a scoped ordinary-field opt-in, and migrates the four MatterCount tools to one mounted screen/print stylesheet. Their report palette, content, calculations and exports remain intact. Elsewhere's checkout action and composer use the same treatment; appointment actions are explicitly opted in. Product SKU, Contact text and Legal panels consume the established Home/presentation tokens. Existing RotatingHero and ProductPage adopters retain their content and layouts. The internal gallery includes safe, interactive sample request fields. Remaining specialized surfaces must be reviewed against actual browser evidence; source adoption alone is not a visual certification.

The deployed public browser smoke now includes a specific protected Home closing-action check (route marker, bright-lime fill, original radius and decoration). The internal gallery runner checks sample form dimensions, focus, fill, disabled state and reset. Those browser checks require actual execution and visual review in an approved QA environment before full sitewide acceptance.

## Phase 4 - Existing shared component consolidation

The non-Home public action theme owns labelled actions; local AppointmentPlanner, OrderServiceFrame and InvoiceChooser action paint is retired. Existing IconButton, Modal, InfoTooltip and Table accept an explicit public appearance without changing the Workspace defaults. Orders quiet icons retain transparent idle paint, 44px targets, their approved 28px glyph role and lime hover. The order menu shares public panel appearance while retaining visualViewport-aware geometry and search/focus behavior. Existing language and searchable Select pickers remain the reference. Native disclosures and Legal navigation summaries share public tokens without replacing their semantics. Native file inputs share appearance while retaining acceptance, validation and upload contracts. Order and report table regions share scroll/focus and cell-spacing tokens; report-specific print and table roles remain. Pending and authorized order markers use the neutral palette. Gallery and isolated runner include safe icon, tooltip, modal, disclosure, local file-selection and synthetic table specimens. Browser execution remains necessary; source checks alone do not certify pixels.

## Phase 5 - Revision-pinned accessibility and browser acceptance

Use a clean checkout of the target commit. Install Playwright, Chromium and @axe-core/playwright in the separate QA environment, not as application dependencies. The gallery now exercises RTL from the first interaction, includes a 280px fold-cover scenario, checks WCAG A/AA rules in resting, filtered picker, modal and reset states, and retains per-scenario accessibility JSON, screenshots and the Git revision in its evidence manifest. Automated axe findings require review; incomplete checks require manual assessment. Do not record a new approved baseline merely because the runner generated screenshots.

For the existing route smoke, button theme and synthetic checkout suites, set PUBLIC_QA_REVISION to the full SHA in the export's revision.txt (Amplify writes it after successful build). Each suite verifies the exact revision before and after the run. For provider-free route testing, serve the immutable export using scripts/serve_public_qa.mjs at its fixed TLS loopback address, and set PUBLIC_QA_SNAPSHOT=1 and PUBLIC_QA_BASE=https://127.0.0.1:4173/. The route runner blocks nonlocal and non-read-only requests in snapshot mode. Use PUBLIC_QA_STANDARD_MATRIX=1 PUBLIC_QA_BASELINE_ONLY=1 for the seven standard viewport checks across the entire catalogue; then exercise the existing full interaction, menu and focused route suites as appropriate. Preserve the synthetic checkout fixtures and never use real credentials or provider payment actions. Set PUBLIC_QA_OUTPUT separately for each suite. No workflow, deployment or application dependency changes are needed. Live production verification and manual accessibility/visual sign-off remain distinct from static and synthetic evidence.

Run `node scripts/check_public_qa_revision.mjs` before starting the static QA server to exercise matching, mismatched, abbreviated, redirected, missing, oversized and changed revision responses using a temporary local TLS fixture. The test uses OpenSSL and cleans up its temporary certificate. It does not reach production or establish full browser acceptance.

## Phase 6A - Measured performance baseline (no speculative redesign)

At the Phase 5 merge (c9b34a62), the global stylesheet import closure comprised 15 CSS source files totaling 616,753 bytes. This is source size, not compiled CSS or network transfer. The Workspace-specific global layers (workspace.css and workspace-shell.css) total 73,191 source bytes; determine actual coverage and cascade dependencies before moving any rule. Header/SupportWidget and Nano Climate source size likewise does not prove bundle cost. Existing vendor CSS extraction, dynamic authenticated shells, font preconnects and native static export remain intact.

Run `python3 scripts/check_public_asset_audit.py` for synthetic, provider-free checks. Run `python3 scripts/audit_public_assets.py --export-dir out --revision <full-sha> --output /absolute/new/performance-baseline.json` on the immutable successful export, whose revision.txt must match the expected SHA. It inventories the registered public catalogue, six nonindexable public transactional/prelaunch entry points and available sitemap template samples; records HTML/Next data bytes, unique declared JS/CSS/preload assets, deterministic per-file gzip estimates and shared asset route counts; flags missing local assets. It never fetches external URLs. On the candidate export use the same command with its SHA, a different output file and `--baseline /absolute/performance-baseline.json` to compare route-by-route deltas. Inspect missing sample categories and added/removed routes separately. The export is never modified and existing evidence is never overwritten. Actual CDN compression, runtime chunks, deferred images/fonts and executed code require browser/network evidence.

The existing `scripts/audit_public_acceptance.mjs` now verifies PUBLIC_QA_REVISION at both boundaries, supports its existing fixed TLS snapshot origin for metadata reads, records initial load/font-ready LCP, CLS, FCP, observed long tasks and known resource transfer totals before scripted interaction, and records the later observation separately. Scripted event timing is an interaction sample, NOT INP. Browser results remain lab evidence; use repeatable browser/environment conditions and real field p75 for Core Web Vitals acceptance. Avoid live provider traffic by using the approved immutable loopback export for static/synthetic QA. No new production dependencies, workflow changes, resource quotas, CSS changes or UI redesign. Do not delete Workspace CSS or defer public chrome until before/after artifact and actual browser evidence justify the change.

## Phase 6B - Exact duplicate cleanup and build artifact measurement

Twelve earlier, identical complete CSS rules were removed from Pages.css, Dashboard.css, inner-pages.css, inner-ux.css and button.css. The retained last rule has the same selector, declarations and media/support context in each case; no surviving rule was reordered, no comment was deleted, and no design token or component code changed. This removes 784 bytes from authored source. Next's compiler may already coalesce duplicates, so this is not a claim of an equivalent transfer-size or Core Web Vitals improvement.

The Workspace normalization candidates remain 73,191 source bytes in workspace.css and workspace-shell.css. Their selectors are scoped, but their existing position between shared styles and native-control styles is intentional. Do not simply move them to a next/head link before the shared bundle: that would change cascade order. Actual compiled asset coverage and browser comparisons must establish a safe split.

Amplify now runs the existing offline asset auditor after the revision marker on its actual successful static export and stores the small JSON report in its existing private validation destination under public-performance/<commit>/assets.json. If the audit returns a finding or cannot run, retain an audit-failure.log in the same location; do not weaken or bypass any existing release gate and do not upload the export or put diagnostics in the public site. The report is advisory and measures declared compiled assets, not live browser transfer or timing. Read the report from a successful build before selecting the next optimization. Compare a candidate only against a complete revision-matched report. Full browser acceptance remains necessary.

## Phase 6C/6D preflight - preserve the Workspace cascade

Build #1041 completed BUILD, DEPLOY and VERIFY successfully on 2026-12-05 at 00:47:48 UTC, at revision 65fe8bd783afa8930d06e5a3cab7c6544722e92b. Its private schema-2 asset inventory reports 42 routes, 82 unique declared static assets, no missing samples and zero issues. The separately classified brand SVG is referenced by 42 routes and the PNG by two. Home declares 390,229 CSS bytes (59,225 estimated gzip bytes) and 684,926 JavaScript bytes (200,074 estimated gzip bytes); the six recorded CSS content hashes and sizes match the previous build. This confirms the audit classification repair, not a transfer-size improvement. The 12 synthetic asset-audit tests and live CDN HTTP checks still need independent execution.

At this exact revision, source inspection found:
- workspace.css: 59,471 UTF-8 bytes, 260 rule blocks, 441 selector-list members.
- workspace-shell.css: 13,720 UTF-8 bytes, 43 rule blocks, 119 selector-list members.
- All 560 selector-list members start with .workspace-shell; the two sheets contain no live @import or url() references. These counts are from a source scan that respects parentheses, quoted values, brackets and conditional blocks, not compiled coverage.
- The real shell has both layout and workspace-shell classes; its main element has both main-content and workspace-main classes. The two imports follow button.css and precede form-controls.css and the public presentation imports. The existing Amplify vendor extraction uses next/head links BEFORE Next's shared CSS, so that same extraction technique cannot simply be reused for Workspace.
- Equal-specificity, equally important declarations are present in inner-pages.css, inner-ux.css and workspace.css. The shared native-control layer also overlaps the Workspace control properties. Reordering is a cascade change, not just an asset-loading change.

A reduced offline Chromium fixture using the relevant committed selector/property excerpts and synthetic markup demonstrated three order-dependent cases. When Workspace follows the earlier shared rules, the .btn and .btn-primary specimens have a 10px radius and the active .ps-tab has a forest border (rgb(26, 58, 42)). When Workspace precedes those shared rules, the two radii become 999px and the active-tab border becomes lime (rgb(209, 244, 112)). These are reduced CSS tests, not authenticated production screenshots, nor proof that all real buttons compute these values. Relevant sources: workspace.css lines 21, 169-178, 323-328; inner-pages.css lines 150-165, 2433-2438, 2517-2526; inner-ux.css lines 3108-3124. Preserve the current runtime order until a candidate demonstrates parity.

Next safe implementation gate:
1. Run the existing asset-audit tests and capture the immutable schema-2 export baseline. Measure actual rule coverage and compiled bytes attributable to the candidate sheets; do not equate 73,191 authored bytes with savings.
2. Prototype conditional delivery in an isolated branch/build. Maintain the relative order of early shared rules, both Workspace layers, late shared form/public rules and route/component rules; verify initial HTML/hydration and both directions of client navigation. Do not rely on next/head insertion or blanket cascade layers without testing important declarations, specificity and order. Do not add a production stylesheet loader merely to shift the risk to runtime.
3. On provider-free synthetic Workspace fixtures, compare computed styles, screenshots, keyboard/focus and geometry for action buttons, selected tabs, inputs/selects, modal and table controls, scroll containers, mobile reflow, forced colors and reduced motion. Check /workspace and /ws separately, and preserve public Home, Submit Request, checkout and scientific visualizations. Check cold reload, client navigation, stylesheet failure and return to public routes; never exercise real customer/provider operations.
4. Compare the candidate's complete schema-2 asset report against build #1041, verify runtime requests and actual CSS coverage in Chromium, and require a measurable public benefit with no regressions. If no order-preserving implementation is justified by the compressed savings, retain the current CSS and prioritize measured public JavaScript reductions instead.

This preflight records evidence only. No production CSS/import changes, new dependencies, build workflow changes, API, payment or infrastructure changes. No claim of a completed Workspace split or loading-speed gain.

## Mandatory provider presentation review

The [public provider-presentation standard](public-provider-presentation.md) is required for all public routes and provider integrations. Preserve the recorded Contact and Nano Climate presentation decisions, detect regressions with the release and live browser checks, and review applicable provider obligations before altering or extending a treatment. Earlier provider-presentation statements are historical snapshots; the register is the current source of truth. Internal design approval does not supersede external licensing or legal requirements.

## Editorial shelf follow-up (2026-12-07)

Shop and Blog share the exact five-slot shelf palette in `src/lib/publicHeroRotation.ts`. Anew Perspectives uses that same palette and the native continuous PublicProgressSlider below the single horizontal shelf; search filters the unpaginated category and keeps its original colours. Related articles on individual posts use the palette in their short responsive grid; there is no artificial pager for a small related set. Shared tag links keep their identity dots and use forest ink, neutral hairlines and passive hover without decorative lift. The exception is confined to browse/editorial card surfaces: Home's four hero words, transactional forms, status colours, data tables and scientific scales retain their own roles. Source contract checks do not substitute for browser QA.

## Full article typography and reflow (2026-12-07)

Individual `/post/[slug]/` pages use Home's actual font-family, forest heading/body roles, narrative weight/leading/tracking, section heading and feature-heading tokens, including the globally promoted 22px body and larger heading roles on phones, coarse-pointer tablets and foldable panes. The reading column retains the 700px token but aligns to the hero's logical start. Quotes and lists use the same narrative scale; metadata uses the secondary forest role. Related cards keep the approved editorial palette; adjacent titles and tags wrap without truncation or decorative lift. The article uses one-column navigation when a phone or real two-segment fold is reported. No post content, canonical URL, schema, search or category semantics are changed. Public acceptance preferentially tests the reported Independence article if it is still present in the exact export's sitemap, including computed type roles and fold geometry; this is not a claim that browser verification has already run.

## Policy and Home motion refinement — 8 December 2026

Home and labelled primary actions share the existing directional arrow via the public mask token; mirror it for RTL and keep static reduced-motion behaviour. Home hero and workflow motion preserve the rotating headline cadence and terminal controls. Home restores the original coordinated Everyday Bharat entrance from 63f9349896da: eyebrow 480ms, static title and lead, divider 620ms, points 500ms with 340/430/520ms delays, CTA 240ms after 620ms. The observer starts once at the original adaptive threshold, without hiding content before activation; other closing bands retain individual arrivals. Reduced motion and focus settle the sequence. The three Stay Connected icons are the explicit exception to borderless actions: 2px forest-green circular borders with no extra focus ring or shadow, retaining an internal keyboard indicator and system forced-colour boundaries. The existing compact bottom tooltip is hidden while a menu opens. Policy Details uses semantic row headings and green, blue and purple topic accents; the fourth Privacy row and unlabelled final note use the quiet neutral #f3f5f0 surface. Customer-facing final notes avoid internal fee and workflow terminology while retaining disclosures and statutory rights. Legal contents and policy tables use the Home Inter type scale, with the shared compact supporting role on narrow screens. Preserve native disclosure, reduced-motion and forced-colour behaviour.

## Approved Home motion replay — 9 December 2026

Home retains the current 10px rise, 480ms headline/feature timing, 450ms description and 120/240ms feature stagger, adding the approved readable 75%→100% fade. Home's original Everyday Bharat timing remains unchanged. A fresh return to the top after a substantial descent rearms only Home's text entrances and closing-band observer; small scroll reversals never rearm. The rotating words, terminal playback, shared dock/footer, other routes, static layout, fonts and controls are unchanged. Reduced motion and focus settle the existing observers. The release CI includes an isolated read-only Chromium check against the exact candidate static export, with desktop/mobile/fold viewports and no external requests.

## Approved full Home motion coordination — 9 December 2026

Home's complete downward pass coordinates individual visible workflow headings/points, the original Everyday Bharat elements, Stay Connected label/icons and the original footer rise/dash/colour sweep. Existing durations, delays, keyframes, text, controls and typography remain intact; long mobile sections start each effect only when the element enters the viewport. A substantial descent followed by return to the actual top rearms the next pass; small reversals and upward entrances never replay. Fast exits settle pending entrances. Footer's explicit hover/click colour sweep is retained, as are independent rotation and terminal playback. Other public pages retain their existing observers. The required export browser regression verifies four viewport profiles, full replay, actual visible animation starts, short scroll reversals, fast skips, reduced motion, no JS and preserved layout roles.

## Approved Home footer spacing and tagline width — 9 December 2026

Home only: preserve the existing desktop closing-band-to-dock spacing (92px); reduce the phone gap to 64px by changing only the dock top margin from 32px to 14px. Keep the tooltip line and original menu-open clearance; reduce the closed action tail's bottom padding by 24px (desktop 48→24px, phone 40→16px), yielding approximately 113px/89px from the icon row to the footer brand. Remove the 340px tagline width cap on Home's enlarged mobile type profiles, permitting natural wraps on small screens without changing text or font size. All branding, logo sizes, controls, alignment, safe areas, animations and other routes are unchanged. The mandatory Home browser check now also verifies typography, natural wrapping, geometry and icon sizes on all four viewport profiles.
