# Screenshots

Captured so far: `reference-specimens-{280,390,768,1100}px-{ltr,rtl}.png`. Each is a Playwright Chromium (headless shell, build 1255) capture of the `[data-reference-specimens]` block of the master reference (`ReferenceSpecimens.tsx`), rendered by `next dev --webpack` with the generated workspace stylesheet, on the branch `feat/foundation-legacy-migration`. 280px stands for a folded foldable, 390px for a phone, 768px for a tablet. RTL captures set `dir="rtl"` on the document with the same English copy. The Next dev indicator is hidden in the frame.

They replace the earlier `reference-specimens-{desktop-ltr,mobile-ltr,mobile-rtl}.png`. Those showed 616px wide content in a 390px frame: the specimen block was a CSS grid whose single automatic column was sized by the long file paths of the artwork table (no wrapping, `white-space: nowrap` inherited from the global `td` rule), so every card, button row and tab strip was stretched past the viewport and cut off. The grid now uses `minmax(0, 1fr)` and the table wraps.

`node scripts/check_layout_overflow.cjs` repeats the check (document scroll, boxes outside the viewport, text outside the viewport, clipped content) at 280 to 1024px in LTR and RTL. It is optional and not part of the release contracts. Example: `node scripts/check_layout_overflow.cjs --base http://localhost:3000 --routes /,/contact/ --widths 280,320,390,768`. It needs a running server and a `playwright` module (`PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`). The master gallery and the specimens are behind the Workspace sign-in, so render them with a temporary unauthenticated page that mounts `DesignReference` or `ReferenceSpecimens` and do not commit that page.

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
