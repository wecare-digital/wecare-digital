# Screenshots

Captured so far: `reference-specimens-{desktop,mobile}-ltr.png` and `reference-specimens-mobile-rtl.png`. Each is a Playwright Chromium (headless shell 159) capture of the `[data-reference-specimens]` block of the master reference, rendered by `next dev` with the production CSS pipeline, at 1100 px and 390 px wide, branch `fix/reference-conformance-ci`. Nothing else is captured yet. The floating WhatsApp button in the frame is the site chrome.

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
