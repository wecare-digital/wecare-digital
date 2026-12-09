# Screenshots

Captured so far: `reference-specimens-{desktop,mobile}-ltr.png` and `reference-specimens-mobile-rtl.png`, re-captured 9 Dec 2026 after the mobile overflow fix (branch `fix/reference-specimens-mobile-overflow`, component as merged in #3114 at eb453e2). Playwright 1.65 Chromium, deviceScaleFactor 2, at 1100 px and 390 px wide, of the real `[data-reference-specimens]` block rendered by `npm run dev` (generated global CSS). Fixed and sticky site chrome (header, WhatsApp button, support widget, Next dev indicator) is hidden for the capture only. The earlier 390 px captures were clipped: the Original artwork table's long paths set a 677 px grid column (fixed in #3114). Overflow was also measured at 280, 320, 390, 768 and 1280 px LTR and 390 px RTL: page scrollWidth equals the viewport and no specimen element extends past it.

Screenshots must come from a verified render of the real components, for example the design gallery at the Workspace platform design reference page. Do not add mockups, reconstructed concepts or edited images here. Reconstructed concepts belong in [../samples/](../samples/) with their provenance recorded.


## Naming

`<area>-<viewport>-<direction>.png`, for example `selection-controls-mobile-rtl.png`. Record the commit hash, browser and viewport in the PR that adds a file.

## Required captures (remaining)

| Capture | Viewports | Direction |
| --- | --- | --- |
| Public gallery | desktop, mobile, foldable | LTR, RTL |
| Platform gallery | desktop, mobile | LTR |
| V8 tabs, switch, checkbox, radio | desktop, mobile | LTR, RTL |
| V9 modal and popover | desktop, mobile | LTR, RTL |
| V11 empty state, spinner, tooltip | desktop, mobile | LTR, RTL |

Never include private customer data.
