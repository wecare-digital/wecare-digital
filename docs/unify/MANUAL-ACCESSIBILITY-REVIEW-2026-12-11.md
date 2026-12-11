# Manual accessibility review — 11 December 2026

## Result and scope

The 70 incomplete rule instances from the fresh shared-component audit are closed with recorded dispositions. They represent **230 target occurrences**, rather than 70 confirmed defects: 35 `color-contrast` instances contain 195 targets, and 35 `label-content-name-mismatch` instances contain one target each. No product correction is required by this review.

The review used the production `PublicDesignReference` component, its actual shared components and global CSS at revision `008dd0312b83e7330a2b04d2860356609f612306`. The existing isolated browser runner built these sources into a temporary local fixture. It retained the original interaction sequence, axe configuration, assertions and network restrictions. Only evidence capture was added; unrelated Workspace fixture calls were omitted for this focused review.

This closes the specific incomplete results from the preceding audit. It is not a claim of complete site-wide accessibility conformance or a hardware screen-reader test. Synthetic fields, local state and local fixture assets were used; the review did not exercise provider operations or real customer data.

The complete [230-row occurrence ledger](evidence/manual-accessibility-2026-12-11.csv) identifies each scenario, state, selector, rule, measured colors, alpha, ratio, applicable threshold, disposition and raw evidence file. The separate release evidence bundle contains the raw axe results, Chrome accessibility-tree records, source hashes, screenshot hashes, pixel-count receipts, capture helpers and calculation script. Raw JSON references in the CSV are relative to the bundle's `accessibility/capture/` directory. Screenshot filenames identify captures retained for internal visual inspection and their recorded hashes; the published bundle does not include image files.

## Coverage and reconciliation

All five original states were reproduced in every mode: resting; open filtered picker; field validation; open dialog; and reset. The fresh incomplete results match the original rule IDs and selectors exactly. There are no missing or additional target occurrences in that reconciliation. The original runner reported zero axe violations and passed its interaction, keyboard, state, geometry and network assertions in all seven modes.

| Mode | Viewport | Rule instances | Target occurrences | Measured contrast passes | Modal-background cases | Opaque picker targets | Symbol/name cases |
|---|---:|---:|---:|---:|---:|---:|---:|
| Desktop | 1440 × 900 | 10 | 35 | 22 | 5 | 3 | 5 |
| Tablet | 768 × 1024 | 10 | 35 | 22 | 5 | 3 | 5 |
| Phone | 390 × 844 | 10 | 34 | 21 | 5 | 3 | 5 |
| Narrow | 320 × 800 | 10 | 34 | 21 | 5 | 3 | 5 |
| Fold cover | 280 × 653 | 10 | 35 | 22 | 5 | 3 | 5 |
| Phone, RTL | 390 × 844 | 10 | 34 | 21 | 5 | 3 | 5 |
| Forced colors | 390 × 844 | 10 | 23 | 12 | 3 | 3 | 5 |
| **Total** | | **70** | **230** | **141** | **33** | **21** | **35** |

The 54 inactive or obscured contrast targets are recorded separately from measured passes: 31 inactive controls behind a modal, two static swatch labels outside the scroll-locked modal viewport, and 21 labels behind the opaque picker. Axe continues to return its incomplete results; no rule was disabled or converted into an automated pass.

## Contrast findings

The assessment uses Chromium's computed foreground and backing colors, including the actual `::placeholder` style, transparent ancestor surfaces and element opacity. Relative luminance is calculated from sRGB values using the WCAG formula. Ratios are compared before rounding. Representative screenshot pixel counts confirm the captured foreground/backdrop pairs; antialiased edge pixels are not used to lower the normative foreground contrast. [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) specifies the relevant text thresholds and exceptions.

| Component/state | Actual pair or treatment | Ratio | Disposition |
|---|---|---:|---|
| Empty ordinary fields | `#52635a` placeholder on `#f3f9e0` | **5.906:1** | Pass against 4.5:1 |
| Filled ordinary fields | `#1a3a2a` on `#f3f9e0` | **11.552:1** | Pass against 4.5:1 |
| Filtered picker query | `#1a3a2a` on `#ebf5d2` | **11.009:1** | Pass against 4.5:1 |
| Picker result-count footer | `#1a3a2a` on white | **12.481:1** | Pass against 4.5:1 |
| Information symbol | Forest at 0.85 opacity on white | **7.853:1** | Pass against the 3:1 graphical-control threshold; also exceeds 4.5:1 |
| Forced-color Forest and Charcoal swatch labels | Actual CanvasText black on Canvas white | **21:1** | Pass against 4.5:1 |
| Forced-color information symbol | Black at 0.85 opacity on white | **15.085:1** | Pass against 3:1; also exceeds 4.5:1 |

The ordinary fields' focus gradient has zero painted width in the recorded states. The open picker query has a 2px underline whose upper edge is 4.4–5.8px below its text line box. These gradients therefore do not replace the measured solid text backdrop. The raw axe results identify empty values and background gradients as reasons automated contrast could not be resolved.

When the picker is open, its opaque panel completely covers the text line boxes of the selections heading and the Air/Weather pills in all seven modes. Those **21 occurrences** are `NOT_VISIBLE_OCCLUDED`, with underlying color ratios retained in the ledger. They are not counted as visible-text passes.

In the seven open-dialog states, the full-viewport backdrop covers the underlying gallery, focus is inside an `aria-modal="true"` dialog, and the original keyboard checks verify the dialog's focus cycle and focus return. **31 control occurrences** are `EXEMPT_INACTIVE_MODAL`. Their composed dimmed ratios, approximately 3.087–4.123:1, are recorded explicitly instead of being described as active-text passes. The [W3C modal-dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) describes the underlying window as inactive and commonly dimmed while the dialog owns interaction. Their ordinary backing colors pass outside that modal state.

The other **two modal-background occurrences** are static Forest and Charcoal swatch labels, rather than controls. They are `NOT_VISIBLE_OFFSCREEN_MODAL`: their text line boxes are entirely above the 390 × 844 viewport (bottom edges approximately −2404.8px and −2108.7px), and both the HTML and BODY scrolling are locked. Their normal forced-color contrast is 21:1. Their theoretical backdrop-composited ratio is retained in the ledger, but an inactive-control exemption is not applied to these static labels.

The symbolic information control is assessed under [W3C non-text contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). Its 0.85 alpha is included in the calculation; the unmodified forest color alone is not used as its effective foreground.

## Visible labels and accessible names

Every one of the **35 name-related occurrences** is the same information control in a different mode or state. The visible content is the circled information glyph `ⓘ`, with the glyph span hidden from the accessibility tree. Chrome reports a button named **“About this sample”** in all 35 actual states.

The real control's focus behavior was exercised in all seven modes. Focus opens the tooltip, `aria-describedby` points to that tooltip, the content explains the local sample, the panel fits the viewport, and Escape closes it. This verifies the intended function rather than inferring it solely from an `aria-label` attribute.

These rows are `NOT_APPLICABLE_SYMBOL` for SC 2.5.3. The [W3C label-in-name guidance](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) distinguishes symbolic characters from visible language labels and calls for a functional accessible name in that case. Adding the literal glyph to the accessible name would not improve the action's description. This conclusion is specific to the recorded symbol and verified function; it is not a general waiver for mismatched text labels.

## Forced-color capture correction

A capture issue was found before accepting the forced-color rows. In this Chromium 158 environment, a full-page screenshot that changes viewport metrics can reset forced-color paint while `matchMedia('(forced-colors: active)')` remains true. A minimal local reproduction confirmed the effect. Axe, Chrome accessibility-tree reads and ordinary viewport screenshots preserved the actual forced-color paint.

The affected initial forced-color captures were retained as superseded evidence. Only the five forced-color states were repeated, using viewport screenshots and explicit assertions that the Forest swatch remained CanvasText black on Canvas white before and after each capture. All five states passed those guards and the original interaction checks. The final ledger uses only the repeated records. The final full-gallery screenshot is not used for forced-color contrast conclusions.

The raw axe output still infers a white-on-white pair for two forced-color swatches. The recorded computed paint and screenshot pixels show black text on white in the actual browser; the measured result is 21:1. Both the raw incomplete result and the evidence used to resolve it remain available.

## Repeating the focused review

The evidence bundle contains `run-manual-review.mjs`, `capture-manual-evidence.mjs`, `assess-manual-evidence.py` and `prior-incomplete-inventory.json`. With the same dependencies, a clean checkout and the documented Chromium executable, run:

```sh
PUBLIC_QA_CHROMIUM_EXECUTABLE=/path/to/chromium \
PUBLIC_QA_REVISION=008dd0312b83e7330a2b04d2860356609f612306 \
node run-manual-review.mjs /path/to/clean-checkout
python3 assess-manual-evidence.py
```

The wrapper creates an instrumented copy of the existing runner, verifies each replacement anchor, and does not edit production sources. The assessor requires all 70 original rule instances and 230 occurrences, rejects axe violations, and leaves unsupported paint effects or failing ratios as `REVIEW`. The evidence bundle's `review-manifest.json` is the canonical manifest, distinguishing the six normal-mode captures from the corrected forced-color run. `source-hashes.json` identifies the exact component, style, font and runner inputs.
