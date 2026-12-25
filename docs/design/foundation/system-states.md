# System and browser default states

Shared-foundation spec for UI the browser or device draws for us: selection, scrollbars, focus, native controls, autofill, dialogs backdrop, tap feedback and similar. Status: proposed. No `src/` change ships from this document; each group goes through the mockup-first flow in section 6.

Audit sources: live https://wecare.digital (Home, Playwright computed styles) and the code at the line numbers cited below (branch `docs/foundation-system-states`).

## 1. Purpose

One place in the shared foundation styles every public page and inner page. A change is made once, in the foundation, and never per page. A page that needs a local override is a bug in the foundation, not a reason for a page rule.

Where each rule will live:

| Kind of rule | File |
| --- | --- |
| Values (colours, ring width, press scale, backdrop) | `src/styles/tokens.css` |
| Document-level states: `::selection`, `accent-color`, `:focus-visible`, `::backdrop`, `:target`, `scroll-padding`, `mark`, print | `src/styles/public-interactions.css` |
| Native control skins: placeholder, autofill, range, progress, meter, number spinners, file button, date/time, search cancel | `src/styles/form-controls.css` |
| Buttons, pressed feedback, busy state | `src/styles/public-button-theme.css` |
| Behaviour that CSS cannot do (skip target, focus not hidden by fixed bars, `inert`) | `src/components/public/PublicPageFoundation.tsx` |

### Is the foundation loaded everywhere?

`scripts/generate-global-css.cjs:13-44` builds `global-public.css` from `amplify-base, Pages, Layout (with tokens.css inlined), Dashboard, inner-pages, inner-ux, flex-layout, button, form-controls, public-interactions, public-button-theme, public-commerce-foundation`. The workspace bundle adds `workspace.css` and `workspace-shell.css`. `src/pages/_app.tsx` links it per branch:

| Branch | Stylesheet | PublicPageFoundation | Linked? |
| --- | --- | --- | --- |
| Public pages (`isPublic`) | `GLOBAL_PUBLIC_LITE_STYLESHEET` (`_app.tsx:812`, falls back to global-public) | yes (`_app.tsx:1022`) | yes |
| Authenticated and inner pages | global-public, or global-workspace for `/ws/operations/*` (`_app.tsx:1078`) | no | yes (CSS), no (JS foundation) |
| `/vault` | global-public (`_app.tsx:777`) | not in this branch (the component comment says Vault mounts it, verify) | CSS yes |
| `/404` | none. Branch at `_app.tsx:~765` renders `<Component>` only, and `src/pages/404.tsx:17` has its own `<Head>` with no stylesheet | no | **not linked** |

Findings:
- `/404` gets no foundation CSS from `_app.tsx`. It would show browser-default selection, focus, scrollbar and form states. Fix in the foundation: link the public stylesheet in that branch. Verify what 404.tsx loads before changing.
- Inner (authenticated) pages get the CSS but not `PublicPageFoundation`. Any rule that needs the component (focus not hidden under fixed bars, `inert`) needs an equivalent mount in the inner shell.
- `global-public.css` includes `Layout.css` and `inner-ux.css`, which hold several of the legacy rules cited below. New rules go to the files in the table above, not into those.

## 2. Status table

Priority: P1 visible on every page or breaks the lime rule, P2 visible on some pages or some devices, P3 polish.

`Today` cites file:line. "Live" means confirmed on https://wecare.digital by Playwright.

| Element | Today | Our design | Priority | Notes |
| --- | --- | --- | --- | --- |
| Text selection `::selection` | Lime fill, forest text. `Layout.css:2254`. Live: ok | Keep. Move value to `--public-selection-fill` and `--public-selection-ink` | P3 | Already correct. Add `::-moz-selection` is not needed. |
| Scrollbar | `scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track)` and thin, `inner-ux.css:2851`. Tokens `tokens.css:632-636`. Live: lime thumb, lime 22% track | Keep | P3 | Local overrides exist at `Pages.css:2544` and `SupportWidget.tsx:810` (forest 15%), by design for small panels. |
| `accent-color` | `auto` on html and body. Set only on `main` form controls to `--public-brand-green` (`Layout.css:2300-2303`, forest, not lime), `.checkbox-no-outline` forest (`Layout.css:1955`), custom checkbox `--lime` (`form-controls.css:537`, inert once `appearance:none`) | `html { accent-color: var(--public-brand-lime) }`. Native range, progress, meter, date/time and any raw checkbox then follow | P1 | Lime fill with forest tick is not guaranteed by browsers: check contrast of the tick (Chrome picks black or white). If it fails, skin the control instead (see range, progress). |
| Checkbox and radio `:checked` | Lime fill + forest tick, only for `input:not([data-ui-raw]):not([data-public-ui]):not(.amplify-input)` (`form-controls.css:560, 575`) | Same look, also for `[data-public-ui]` controls | P1 | `[data-public-ui]` is used on dock buttons (`PublicShare.tsx:212`) and `ui/Switch.tsx`. No `[data-public-ui]` checkbox or radio found in `src/`. Today nothing is unchecked-looking, but a future one would be browser blue. Foundation rule: apply the lime rule to `[data-public-ui]` too. |
| Select option selected | `.ui-select-option[aria-selected=true]` lime, `.public-checkout-select`. Live: ok | Keep | P3 | Native `<select>` popup (OS drawn) cannot be skinned. Use the custom `ui-select` for public forms. |
| Switch | `ui/Switch.tsx`, `.ui-switch` (`form-controls.css:1308`) | Lime track when on | P3 | Verify checked fill on live. |
| `caret-color` | Forest ink on workspace inputs (`form-controls.css:1435`) and green on search (`public-interactions.css:55, 238`). Live: rgb(26,58,42) | `caret-color: var(--public-forest-ink)` on html | P3 | Public forms outside search/workspace inherit `auto` (text colour, same result). Low risk. |
| Tap highlight `-webkit-tap-highlight-color` | `transparent` at `tokens.css:951`, `public-button-theme.css:42, 298`, `Layout.css:1194, 1786, 2164` | Keep transparent, but give every tappable element its own pressed feedback (next row) | P1 | Transparent without a replacement leaves Android and iOS taps with no feedback. |
| Pressed feedback `:active` | Buttons only: `public-button-theme.css:82` (and `:275-281` auth buttons), legacy `.btn:active` scale .98 (`tokens.css:818-824`). Links, cards, list rows, tabs, chips have none | One rule for `a, summary, [role=button], [role=tab], [role=option], label` : lime tint fill or `scale(var(--public-press-scale))`, off under reduced motion | P1 | Needs mockup. Do not add a ripple. |
| `:focus-visible` | Three rings. Global: `2px solid var(--accent)` (`tokens.css:1092`; `--accent` = `--text` = forest `#1a3a2a`, `tokens.css:57, 46`). Public chrome: `--public-focus-outline` = 3px forest, offset 3px (`tokens.css:151`, `Layout.css:2296`). Controls: `3px solid --public-control-focus` olive `#637b39` (`tokens.css:324`; `public-button-theme.css:70, 385`; `form-controls.css:525, 1275, 1308, 1410`). Buttons `.btn*`: box-shadow (`tokens.css:1103`) | One ring everywhere: `--public-focus-ring` (width), colour `--public-control-focus`, offset `--public-focus-gap`. Optional lime inner halo so the ring is visible on dark and lime fills | P1 | Inconsistent today: forest 2px, forest 3px and olive 3px. Pick one in the mockup. The bare `:focus-visible` rule also forces `border-radius: var(--radius-sm)` on every element, which can distort round and pill controls. |
| `:focus` mouse ring | `:focus:not(:focus-visible){outline:none}` (`tokens.css:1099`). Form controls use `:focus` (`form-controls.css:143, 288`) so a clicked field shows a ring, by design | Keep | P3 | Documented in the file. |
| `::placeholder` | Styled for workspace scope only (`form-controls.css:1443`) and search (`public-interactions.css:30, 420, 439`), `Layout.css:585, 678` (sidebar). Public forms get browser grey | `::placeholder { color: var(--public-field-placeholder-ink); opacity: 1 }` for all inputs and textarea | P1 | Token exists (`--public-field-placeholder-ink`). Check contrast >= 4.5:1 is not required for placeholder but keep >= 3:1. |
| Autofill `:autofill` | No rule anywhere (grep: none in `src/styles`). Chrome paints pale blue/yellow, Safari yellow | `:-webkit-autofill` and `:autofill`: box-shadow inset fill `--public-form-field-surface`, text forest, `caret-color` forest, `transition: background-color 9999s` fallback | P1 | Chrome ignores `background`; the inset box-shadow is the standard workaround. Check that it does not hide the focus ring (ring is outline, so ok). |
| `<dialog>` and `::backdrop` | No `dialog::backdrop` rule. Modals are `div`s: `.modal-backdrop, .popup-backdrop, .overlay` use `rgba(55,53,47,.6)` (`Layout.css:1746-1757`), `ui/Modal.tsx` | `--public-backdrop` token used by both `.modal-backdrop` and `dialog::backdrop`. Colour: forest ink at about 55%. | P1 | Today's backdrop is warm grey (Notion colour), not from our tokens. No `<dialog>` element is used, so add `::backdrop` only for future use. |
| `overscroll-behavior` | Conflicting: `html{overscroll-behavior:none}` (`tokens.css:1003`), `body{overscroll-behavior-y:contain}` (`tokens.css:1068`), `html,body{overscroll-behavior-y:auto; -x:none}` (`Layout.css:74-75, 90-91`). Live: auto | Decide: `auto` on the page (keep pull-to-refresh and the iOS bounce), `contain` on modals, drawers, menus, pickers | P2 | Remove the dead `none` rules once decided. Scroll chaining out of a modal is the real bug to fix. |
| `scroll-behavior` | `smooth` only on `.main-content, .sidebar-nav, .ps-content, .dm-channels` (`tokens.css:1063`) and one block `Layout.css:1625`. Reduced motion resets (`tokens.css:1185`). Live: auto on html | `html { scroll-behavior: smooth }` inside `@media (prefers-reduced-motion: no-preference)` | P2 | Anchor links (`#...`) jump today. |
| `scroll-margin-top` / `scroll-padding` | `scroll-margin-block-start: var(--reading-target-gap)` on `h1-h3` and `summary` inside `main` (`Layout.css:2259, 2290`). Not on arbitrary `[id]` | `html { scroll-padding-block-start: var(--reading-target-gap) }` so every anchor, `:target` and focus scroll clears the sticky header | P2 | `--reading-target-gap` = header height + `--space-4` (`Layout.css:2250-2253`). |
| `:target` | No rule | Lime 2px underline or lime tint on the target block, fades out. Respect reduced motion | P3 | |
| `meta theme-color` | `#ffffff` (`_app.tsx:828`) | Keep white (header is white) | P3 | Revisit if the header surface changes. |
| `color-scheme` | `light` (`Layout.css:69`) | Keep. We stay light | P3 | Stops auto-dark native controls. |
| `mark` / search highlight | `.public-search-match` pale-lime surface, weight 600 (`public-interactions.css:217`), used by `SearchMatchText.tsx:8`. Forced colours use Highlight (`:234`). Bare `<mark>` not styled | `mark { background: var(--public-brand-lime); color: var(--public-forest-ink) }` and make `.public-search-match` use the same token | P2 | Bare `<mark>` shows browser yellow. Search match uses a paler lime than selection: decide whether that is intended. |
| `::-webkit-search-cancel-button` | Hidden only in the control shelf (`public-interactions.css:564`) | Hide everywhere and use the shared clear button (`public-search-clear`) | P2 | Otherwise Chrome and Safari draw a grey x next to ours. |
| `input[type=number]` spinners | Not styled | Hide spinners (`appearance: textfield`, `::-webkit-inner-spin-button { appearance: none }`). Use inputmode and steppers where needed | P2 | Spinners also change values on wheel scroll. |
| `details` / `summary` marker | Public: custom chevron `public-button-theme.css:375`, min height `--tap-min` (`Layout.css:2288`). Other `summary` keep the native triangle | `summary { list-style: none }`, `::marker` and `::-webkit-details-marker` hidden, use the shared chevron | P2 | |
| `::marker` (lists) | No rule | `li::marker { color: var(--public-forest-ink) }` | P3 | |
| `::file-selector-button` | Styled for non-public inputs (`form-controls.css:407`) | Same skin for `[data-public-ui]` | P3 | The OS file chooser cannot be changed. |
| `progress` / `meter` | `--public-progress-*` tokens (`tokens.css:351-356`) for custom bars. Native `<progress>` and `<meter>` use `accent-color` (auto) | Skin both: lime fill, `--public-progress-track` track, height `--public-progress-height` | P2 | Depends on the `accent-color` row. |
| `input[type=range]` | No rule found | Lime track fill, forest thumb 44px target, focus ring as above | P2 | Needs `::-webkit-slider-*` and `::-moz-range-*`. |
| Date / time pickers | Indicator icon styled (`form-controls.css:206-208`). Popup is OS drawn | Prefer the shared `ui-date` popover (`form-controls.css:1398`) on public forms | P2 | Native popup follows `accent-color` and `color-scheme`. |
| Native `<select>` arrow | Custom for non-public selects | Use `ui-select` on public pages | P2 | |
| Link `:visited` | No rule. Inline links use forest underline (`Layout.css:2279-2283`) | Keep one colour for visited and unvisited (forest ink). Do not use purple | P3 | Visited colour is hidden from CSS for privacy anyway, only `color` is allowed. |
| `::cue` | No rule | No change. We have no `<track>` captions | P3 | Add when captions ship. |
| Print styles | Only two component rules (`public-interactions.css:511, 588`; `public-commerce-foundation.css:649`) | `@media print`: hide header, dock, chat pill, cookie banner, backdrops. Black text on white, show link URLs for body links | P3 | |
| `prefers-reduced-motion` | Global reset `tokens.css:1169-1187`, plus many component blocks | Keep. All new motion must use `--motion-duration-*` | P3 | |
| `prefers-contrast` | No rule found | `@media (prefers-contrast: more)`: borders 2px, placeholder darker, lime tints replaced by solid lime plus forest border | P3 | |
| `forced-colors` | Widely handled (`public-interactions.css`, `public-button-theme.css`, `form-controls.css`) | Keep. Every new selected state needs a Highlight fallback | P2 | Use `Highlight`, `HighlightText`, `CanvasText`. |
| `-webkit-text-size-adjust` | `100%` (`tokens.css:722`) | Keep | P3 | |
| iOS input zoom | 16px minimum (`--public-mobile-form-font-size`, `tokens.css:372`) | Keep. Contract tests exist | P3 | |
| Safe-area insets | `--safe-*` tokens (`tokens.css:581-584`), body padding top (`Layout.css:95`), bottom nav and dock. `viewport-fit=cover` set (`_app.tsx:827`) | Keep. Check landscape left and right insets on fixed bars | P2 | Foldables and notched phones in landscape. |
| Pull-to-refresh / overscroll glow | See `overscroll-behavior` row | Same decision | P2 | |
| Long-press callout `-webkit-touch-callout` | `none` on `button, a, label, .nav-item ...` (`tokens.css:1018`) | Keep for UI controls. Body copy, prices and codes stay selectable and callable | P3 | `user-select:none` on `a` also blocks selecting link text. Limit to nav and button chrome. |
| `user-select` on buttons | `none` on `button, a, label` (`tokens.css:1010-1019`) | `none` on `button` and chrome only. Allow `a` inside body text | P2 | Same rule as above. |
| Image drag | No rule | `img { -webkit-user-drag: none }` for logos, icons and UI images, not for product photos users may save | P3 | |
| Skip link | None, by owner decision (README: Alt+Shift+M and landmarks, `PublicPageFoundation` `useMainContentShortcut`) | Keep. Document in the checklist | P3 | The scan found none, and that is expected. `#public-content-start` exists (`_app.tsx:1023`). |
| Loading state | Skeletons `tokens.css:1190+`, spinner `public-form-spin` (`public-button-theme.css:350`) | One skeleton colour from tokens and one spinner. Lime accent | P2 | |
| Empty state | Per page | One shared empty block: icon, line, one action | P2 | Not audited in detail. |
| Error state | `FieldFeedback` V7, `ErrorBoundary` | Keep | P3 | |
| Toasts | Owner direction: no floating toasts, contextual V7 feedback (`README.md`) | Keep | P3 | |
| Tooltips and native `title` | Not audited per component | No `title` for essential info (not available on touch). Shared tooltip only for icon-only desktop buttons, shown on hover and focus | P2 | Grep `title=` for icon buttons and fix to `aria-label` plus tooltip. |
| Context menu | Browser default | Keep the browser menu. No custom right-click | P3 | |
| Cursor | `cursor:pointer` per component (e.g. `Layout.css:2288`) | One rule: `:is(a[href], button, summary, [role=button], label[for], select):not(:disabled) { cursor: pointer }` | P3 | |
| Disabled state | `button.css:~320`, `Layout.css:1740` (`color:#d1d5db`), form disabled surface `--public-form-disabled-surface` | One token set: `--public-disabled-ink`, `--public-form-disabled-surface`, `cursor: not-allowed` | P2 | `#d1d5db` text on white fails contrast but disabled is exempt. Keep the label readable. |
| Busy / loading on buttons | `aria-busy`, `[data-wc-action-progress]` spinner (`public-button-theme.css:350`) | Keep. Add `pointer-events:none` and keep width | P3 | |

## 3. Selected and active state uses lime

Rule: every selected, checked, current, pressed or highlighted state uses `--public-brand-lime` (fill) with `--public-forest-ink` (text and tick), and keyboard focus uses a ring. Under forced colours use `Highlight` and `HighlightText`. A selected state may add `box-shadow: inset 0 -3px 0 var(--public-control-focus)` as the second, non-colour cue (`public-button-theme.css:472`).

### Already lime

| State | Where |
| --- | --- |
| Text selection | `Layout.css:2254` |
| Scrollbar thumb and track | `inner-ux.css:2851`, `tokens.css:632-636` |
| Checkbox and radio checked (non-public scope) | `form-controls.css:560, 575` |
| Select option `aria-selected` | `.ui-select-option`, `.public-checkout-select` |
| Segmented control and tabs `aria-pressed`, `aria-current="page"` | `public-button-theme.css:432` |
| `button.btn[data-wc-action]` with `aria-pressed`, `aria-current`, `.is-selected` | `public-button-theme.css:472` |
| Search result row selected, active and `aria-current` | `public-interactions.css:146-148` |
| Picker option active | `public-interactions.css:284, 445` |
| Search match highlight (pale lime) | `public-interactions.css:217` |

### Not lime yet

| State | Today | Fix |
| --- | --- | --- |
| `accent-color` (native range, progress, meter, date/time, raw checkbox) | `auto` (browser blue). `main` controls get forest green (`Layout.css:2302`) | `html { accent-color: var(--public-brand-lime) }` |
| `[data-public-ui]` checkbox and radio | Excluded from the lime rule (`form-controls.css:560`). None in use today | Include in the rule |
| Bare `<mark>` | Browser yellow | Lime, forest text |
| `:target` | None | Lime marker |
| Autofill | Browser blue or yellow | Neutral field surface (not lime, since lime means selected) |
| Pressed state of links, cards, rows, tabs | None | Lime tint while pressed |
| Primary nav `aria-current` (header, footer, bottom nav `.bn-item`) | Not verified in this audit | Verify on live, add lime marker if missing |
| Focus ring colour | Forest and olive, not lime | A lime ring is invisible on white. Keep the dark ring and add a lime halo (decide in the mockup) |
| Native `<progress>` and `<meter>` | Browser blue or green | Lime fill |
| `.checkbox-no-outline` | `accent-color: var(--text)` (`Layout.css:1955`) | Remove, inherit the foundation |

## 4. Proposed tokens

Names only. Values map to existing tokens where possible. Add them to `tokens.css` in the public block near `tokens.css:105-152`.

| New token | Maps to |
| --- | --- |
| `--public-selection-fill` | `var(--public-brand-lime)` |
| `--public-selection-ink` | `var(--public-forest-ink)` |
| `--public-accent-color` | `var(--public-brand-lime)` (value for `accent-color`) |
| `--public-focus-color` | `var(--public-control-focus)` |
| `--public-focus-halo` | lime, for the inner halo (new) |
| `--public-press-fill` | `var(--lime-tint)` (`tokens.css:586`) |
| `--public-press-scale` | `0.98` (matches `tokens.css:823`) |
| `--public-backdrop` | forest ink at about 55% alpha (new, replaces `rgba(55,53,47,.6)`) |
| `--public-placeholder-ink` | `var(--public-field-placeholder-ink)` (alias, existing) |
| `--public-autofill-surface` | `var(--public-form-field-surface)` or existing field surface token |
| `--public-target-fill` | `var(--lime-tint)` |
| `--public-scroll-offset` | `var(--reading-target-gap)` |
| `--public-disabled-ink` | muted ink token, existing |

Existing and reused as is: `--public-focus-ring` (3px, `tokens.css:241`), `--public-focus-gap`, `--public-control-focus`, `--scrollbar-*`, `--public-progress-*`, `--safe-*`, `--motion-duration-*`, `--tap-min`.

## 5. Device and browser notes

- iOS Safari: ignores `scrollbar-color`, uses overlay scrollbars. Native `<select>`, date and time pickers are OS sheets, only `accent-color` and `color-scheme` apply. 16px minimum input font avoids zoom. `-webkit-touch-callout` and tap highlight are WebKit only. `overscroll-behavior` is supported from iOS 16. Autofill uses `:-webkit-autofill`. Safe areas need `viewport-fit=cover` (set).
- Android Chrome: tap highlight is off, so pressed feedback must be ours. Pull-to-refresh follows `overscroll-behavior-y`. Native pickers follow `accent-color`. Theme colour bar follows `meta theme-color`.
- Foldables (344 folded, 673 unfolded): no hinge API needed. Check 344px for overflow and tap targets, and that fixed bars use `--safe-*` after a fold change.
- Desktop Chrome and Edge: `::-webkit-*` pseudo elements work, scrollbar uses both `scrollbar-color` and `::-webkit-scrollbar` (the foundation uses the standard property only). Autofill needs the inset shadow trick.
- Desktop Firefox: `scrollbar-width` is not inherited (see `tokens.css:622`). Uses `::-moz-range-*` and `::-moz-progress-bar` for range and progress. `:autofill` is supported, `:-webkit-autofill` is aliased.
- Desktop Safari: `::-webkit-search-cancel-button`, `::-webkit-details-marker` and slider pseudo elements apply. Autofill fills with yellow unless overridden.
- Forced colours (Windows High Contrast): authors lose colour. Use `Highlight`, `HighlightText`, `ButtonText`, `CanvasText`. Do not use `forced-color-adjust:none` except for drawn glyphs (existing practice).
- `prefers-contrast: more`: see table. `prefers-reduced-motion`: scale, smooth scroll and spinners must switch off or slow down.
- Dark mode: we stay light. `color-scheme: light` stays on `html` and `meta theme-color` stays white. Do not add `prefers-color-scheme: dark` rules.

## 6. Rollout

1. Mockup first: one page, `mockups/prs/foundation-system-states.html` ("Foundation: system states"), Current vs Proposed per group, at the 10 device views from `.agents/skills/design-mockup/SKILL.md`. Native pieces (autofill, native pickers, scrollbars) are shown with real inputs, not pictures.
2. Owner picks groups. One site PR per group, P1 first, one group at a time, never bundled:
   - G1 (P1): `accent-color`, focus ring unification, pressed feedback, placeholder, autofill, dialog backdrop token, `[data-public-ui]` checked rule.
   - G2 (P2): scroll (`scroll-padding`, smooth, overscroll), `mark`, search cancel, number spinners, `details` marker, range, progress, meter, `user-select`, tooltips, loading and empty states, disabled, safe-area landscape check.
   - G3 (P3): `:target`, `::marker`, print, `prefers-contrast`, image drag, cursor, remaining tokens.
   - Separate small fix: link the foundation CSS on `/404`.
3. After each PR deploys, verify at all ten device views on https://wecare.digital (320x568, 360x800, 390x844, 430x932, 344x882, 673x841, 768x1024, 1024x768, 1280x800, 1440x900), then start the next group.
4. Run `scripts/check_*` contract scripts that touch the changed CSS and the existing CSS tests before merge.

## 7. Verification checklist (Playwright, on live)

Run per view in the matrix. Use Chromium, plus WebKit and Firefox for rows marked (all).

```js
const cs = (sel, prop, pseudo) => getComputedStyle(document.querySelector(sel), pseudo)[prop];
```

| # | Check | How | Pass |
| --- | --- | --- | --- |
| 1 | Selection | `cs('p','backgroundColor','::selection')` | lime `rgb(209,244,112)`, text `rgb(26,58,42)` |
| 2 | Scrollbar | `cs('html','scrollbarColor')` | thumb lime, track lime tint |
| 3 | accent-color | `cs('html','accentColor')` and `cs('body','accentColor')` | lime, not `auto` |
| 4 | Checked controls | add `input[type=checkbox]`, `[type=radio]` with and without `data-public-ui`, check them, read `backgroundColor` | lime fill, forest tick |
| 5 | Native range, progress, meter | insert each, screenshot | lime fill, no blue |
| 6 | Selected option | open a `ui-select`, read `[aria-selected=true]` background | lime |
| 7 | Current and pressed | `[aria-current=page]`, `[aria-pressed=true]` in header, tabs, chips | lime fill, forest text |
| 8 | Focus ring | press Tab through the page, read `outline` of `:focus-visible` | one width and colour everywhere, never clipped, not hidden under fixed bars |
| 9 | Mouse focus | click a button and a link | no ring on buttons, rings on text fields only |
| 10 | Pressed feedback | `page.mouse.down()` on a link, card, row, tab, chip, button, screenshot | visible feedback on each |
| 11 | Tap highlight | `cs('body','-webkit-tap-highlight-color')` | transparent, with row 10 passing |
| 12 | Placeholder | `cs('input','color','::placeholder')` | `--public-field-placeholder-ink`, opacity 1 |
| 13 | Autofill | Chromium: fill via autofill test, or check `input:-webkit-autofill` rule exists with `document.styleSheets` | no blue or yellow |
| 14 | Caret | `cs('input','caretColor')` | forest ink |
| 15 | Backdrop | open a modal, read `.modal-backdrop` background | `--public-backdrop` value |
| 16 | `<dialog>` | `document.querySelector('dialog')` then `::backdrop` computed | same colour (when used) |
| 17 | Overscroll | `cs('html','overscrollBehaviorY')`, same on modal panels | page auto, modals contain |
| 18 | Smooth anchor | click `a[href^="#"]`, record `scrollY` over frames. Repeat with `reducedMotion:'reduce'` | smooth normally, instant when reduced |
| 19 | Anchor offset | navigate to `/page#id`, `getBoundingClientRect().top` of the target | at least header height |
| 20 | `:target` | same navigation | lime marker visible |
| 21 | `mark` | insert `<mark>`, read background | lime |
| 22 | Search cancel and spinners | `input[type=search]` with text, `input[type=number]`, screenshot | no native x, no spinner |
| 23 | `details` | `summary` computed `listStyle` and marker | custom chevron only |
| 24 | File and date | `input[type=file]`, `[type=date]` screenshot | styled button and indicator |
| 25 | Theme and scheme | `cs('html','colorScheme')`, `meta[name=theme-color]` | `light`, `#ffffff` |
| 26 | Forced colors | `page.emulateMedia({forcedColors:'active'})`, repeat 7, 8 | Highlight used, text readable |
| 27 | Contrast mode | `emulateMedia({contrast:'more'})` | stronger borders |
| 28 | Reduced motion | `emulateMedia({reducedMotion:'reduce'})`, check animations | none running |
| 29 | Text size and zoom | phone views, all inputs | computed font-size >= 16px |
| 30 | Safe area | WebKit iPhone and landscape, fixed bars | content not under notch or home bar |
| 31 | Touch callout and select | `cs('button','userSelect')`, body copy selectable | buttons none, body text selectable |
| 32 | Skip target | press Alt+Shift+M | focus lands in `#public-content-start` or `main` |
| 33 | Tooltips | grep icon-only buttons for `title` without `aria-label` | none |
| 34 | Disabled and busy | `button:disabled`, `[aria-busy=true]` | token colours, no pointer, width stable |
| 35 | Print | `page.emulateMedia({media:'print'})`, screenshot | no fixed chrome |
| 36 | Overflow and targets | each of the 10 views | no horizontal scroll, targets 44px or more |
| 37 | `/404` | open an unknown URL | foundation CSS loaded (selection lime, scrollbar lime) |
| 38 | Inner pages | one sign-in page and one `/ws` page | same results for rows 1 to 12 |
