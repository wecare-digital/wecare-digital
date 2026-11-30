# Stage B evidence: security and accessibility

## Security

| Check | Result |
|---|---|
| No network, storage, cookie, clock or random APIs in `src/lib/greenLedger`, `src/components/greenLedger`, the page | `scripts/check_green_ledger_ui.mjs` (comments stripped first); passes. `new Date(text)` parsing in the registry date check is allowed, `new Date()` and `Date.now` are not |
| No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function` | Same script; passes. All user text is rendered by React |
| Browser run | 0 requests caused by form use, calculation, export or import; storage unchanged |
| Import hardening | 262,144 character limit, JSON parse in try, strict schema check, text length caps, choices checked against allowed lists, only known keys copied (no prototype pollution, tested), hash check, full recompute |
| CSV injection | User text starting with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'`; negative numbers stay numeric (tested) |
| Secrets, accounts, payment | None. No login, email or payment field |
| Residual | The shared site shell loads site-wide analytics, fonts and a languages API call on every page (seen in the browser run: `/api/site-language/languages`, blocked by CORS on a local origin). The calculator does not add to it, and the page states that general analytics still apply. Whether the analytics tag captures any field value is OQ-4 and Gate 5, not reviewed here |
| Dependencies | No new npm dependency |

## Accessibility

| Item | Result |
|---|---|
| Labels | Every control has a visible `<label for>`; checked on rendered markup (21 fields plus the file input) |
| Help | Every field has a native "Why do we need this?" `<details>`; count equals field count |
| Errors | Inline text with "Error:" word and symbol, `aria-invalid`, `aria-describedby`; error summary with `role="alert"`, `tabindex=-1`, receives focus; links move focus to the field |
| Status | Polite live region announces results and import outcome |
| Keyboard | Completed SYN-E01 with the keyboard only in a real browser. No positive tabindex, no click handlers on non-interactive elements (static check) |
| Contrast | `check_green_ledger_ui.mjs` computes WCAG ratios from the `--gl-*` variables: ink on white 17.40, ink on tint 16.08, muted on white 7.56, forest on white 12.48, forest on tint 11.53, forest on lime 10.04, lime on forest 10.04, input border on white 4.83 (non-text, needs 3). Brand pair forest #1a3a2a and lime #d1f470 confirmed. The lime halo around the focus ring is supplementary; the 3 px forest outline carries the contrast |
| Colour not the only signal | UNKNOWN cells carry the word UNKNOWN and a symbol; NOT ACHIEVED has its own word and symbol; errors carry "Error:" text and a thick border |
| Zoom and reflow | No sideways page scroll at 640 and 320 CSS px (200 and 400 percent of a 1280 px window) or 280 px; tables wrap |
| Touch targets | Buttons, inputs, selects and summaries 44 px or more. Checkbox is 24 px with a 44 px label row |
| Reduced motion | With `prefers-reduced-motion: reduce` there were 0 running animations on the page and the hero word did not change over 3 seconds. Calculator CSS also disables animation and transitions |
| Forced colours and print | CSS rules present; print media verified |
| Heading structure | One h1 (RotatingHero), report h2 and section h3 |
| Not tested | Screen reader speech, voice control, Safari, Firefox, real device |
