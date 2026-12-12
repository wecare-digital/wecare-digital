# Nano Climate V14 plan

Status: proposal. No production change until the mockup is approved.
Mockup: `docs/design/nano-climate-v14-mockup.html` (screenshots `nano-climate-v14-mockup-*.png` beside it).

## What changes

1. Remove the pale decorative shapes.
2. Replace the four plain tabs with PublicControlShelf cards, the same look as Search travel services.
3. Make each tab a clear home for named data sources.

## Remove

| Where | Rule | Effect |
|---|---|---|
| `src/components/VayuLokLive.tsx` ~4702 | `.vl-live-connected-workspace[data-v13-hero=true]>.nc-v15-hero-frame:after` | Pale green wavy band under the hero (two radial gradients `#edf1db`, `#e7efd0`) |
| `src/components/VayuLokLive.tsx` ~4819 | `...nc-v15-hero-frame:after{display:none}` inside the 640px media query | Override for the band, no longer needed |
| `src/components/VayuLokLive.tsx` ~4752 | `.nc-v13-dominant:after` | Pale blob at the dominant pollutant corner (`#dceab7`, `#e6efcc`) |

Grep of `:before` and `:after` rules in `VayuLokLive.tsx` and `src/pages/atmos/nano-climate.tsx` found no other pale decorative shapes. The remaining pseudo-elements are functional: tooltip arrows (~3200-3204), loading skeletons (~4379, ~4617) and the dominant-pollutant dot (~4460). The coder should re-grep before editing.

## Replace the tabs

`CLIMATE_TAB_ITEMS` (`VayuLokLive.tsx` ~161), rendered with `Tabs variant=main` (~2411), becomes `PublicControlShelf` items (same markup and CSS as Search travel services in `ElsewhereTravelAssistant.tsx`). Each card has a coloured label tab at the top-start corner, a bold name, and a round 30px icon button at the inline end. The selected card takes the tint and an underline. The rail scrolls horizontally on mobile.

| Order | Label tab | Name | Accent | Icon |
|---|---|---|---|---|
| 1 | Search places | placeholder "Find a place" | green `#acdf9e` | round mic |
| 2 | Air today | Now | amber `#f8d477` (tint `#fef3c7`) | wind |
| 3 | Next 5 days | Forecast | purple `#d8b8f7` (tint `#ede9fe`) | calendar |
| 4 | Past 30 days | History | green `#acdf9e` (tint `#e0f7c8`) | clock |
| 5 | Pollen and sun | Details | blue `#93c5fd` (tint `#dbeafe`) | sun |

World time is not shown.

## Data to tab

| Tab | Data | Source |
|---|---|---|
| Now | AQI, dominant pollutant, health advice | Google Air Quality, current |
| Now | Temperature, feels like, humidity, wind, conditions | Google Weather, current |
| Now | Sunrise, sunset, daylight left | Solar and daylight |
| Forecast | Hourly AQI | Google Air Quality, hourly forecast |
| Forecast | Hourly and 5 day weather | Google Weather, hourly and daily forecast |
| Forecast | Pollen outlook | Google Pollen forecast |
| History | Daily AQI for 30 days, days by category | Google Air Quality history |
| History | Highs, lows, rain days | Google Weather history |
| Details | Tree, grass, weed levels and plants | Google Pollen |
| Details | PM2.5, PM10, O3, NO2, CO | Google Air Quality pollutants |
| Details | Sunrise, sunset, daylight length, UV | Solar and daylight |

Every panel shows a one-line source label.

## Accessibility

- Rail has `role="tablist"`; each card is `role="tab"` with `aria-selected`, `aria-controls`, and roving `tabindex`.
- Left and Right arrows move between tabs (reversed in RTL), Home and End jump to the first and last tab. Activation follows focus.
- Panels are `role="tabpanel"` with `aria-labelledby`. The search card is outside the tablist.
- Tap targets are at least 44px, focus ring is 2px, `prefers-reduced-motion` disables transitions, forced-colors uses `ButtonText` and `Highlight`.
- Type scale 40 / 22 / 17 / 14.

## RTL

- Logical properties only (`inline-start`, `inline-end`, `border-start-start-radius`), so label tab, icon and underline mirror.
- The search card stays first (right edge in RTL); the rail scrolls from the right.
- Numbers with units (`31 C`, `12 km/h`) stay left-to-right inside values.

## Implementation files (after approval)

- `src/components/VayuLokLive.tsx`: remove the three rules, swap `Tabs` for `PublicControlShelf`, add context labels and icons.
- `src/pages/atmos/nano-climate.tsx`: wire the tab state if it is owned here, and add any missing Forecast and History panel data.
- `src/components/public/PublicControlShelf.tsx`: reuse as is; the `shelfContent` already renders label, name and icon.
- Tests and screenshots under `docs/design/foundation/screenshots/public/` refreshed.

## Approval gate

No production file under `src` or `amplify` changes until the user approves the mockup.
