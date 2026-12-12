# Nano Climate redesign review

Scope: `/atmos/nano-climate/`. This review covers every surface that mentions or renders Nano Climate, the tab and mode structure, consistency with the rest of the site, and which Google data we could show. It changes no source. Line numbers refer to branch `feat/nano-climate-redesign` at commit `b97195e22` and will drift as the redesign lands.

Constraints that apply to everything below:

- Google attribution stays hidden (`.kiro/steering/google-attribution-hidden.md`; `OMIT_GOOGLE_ATTRIBUTION`, `VayuLokAttribution` returns null, `scripts/check_google_attribution_hidden.mjs`). No Google credits are proposed anywhere.
- CI stays minimal (`.kiro/steering/ci-minimal.md`). No new workflows, no added build or browser runs in `check_release_contracts.py`.
- World time is removed. The location time zone logic stays, because forecast and history labels and the Climate Clock need it.
- Controls come from `src/components/ui` (Tabs, Table, Button, Select, IconButton). Tokens are `--public-*` from `src/styles/tokens.css`. Classes use the `vl-` or `nc-` prefix. No em dashes in copy.

## Part A. Current sections and where they live

`src/pages/atmos/nano-climate.tsx` (172 lines) owns page-level `mode` state (line 90, `'air' | 'weather'`), feeds it to `nanoClimateHeroWords(mode)` (line 94, `src/lib/nanoClimateHeroWords.ts`) and passes `mode` and `onModeChange` to `VayuLokLive` (line 125). The hero is a `RotatingHero` with the Climate Clock passed as `heroClock`. `PageMeta` is at line 117.

`src/components/VayuLokLive.tsx` (5355 lines). Default (non-legacy) render order:

| # | Section | Anchor | Lines |
|---|---|---|---|
| 1 | Root `<section class="vl-live vl-live-clock-layout">`, styles, hero slot | `aria-label="Nano Climate conditions"` | 2483-2489 |
| 2 | Location block: search field, share, address, local-time fallback, Air/Weather toggle | `.vl-live-workspace-location` | 2544-2630 |
| 3 | Weather alerts (only regions in `WEATHER_ALERT_REGION_CODES`; India has none) | `.vl-live-wx-alerts`, `VayuLokSessionAlerts.tsx` | 2636-2660 |
| 4 | Hero Climate Clock | `.nc-v13-hero-clock`, `VayuLokClimateClock.tsx` | 2685 |
| 5 | Air & weather now (two cards: Air quality, Weather) | `#vl-live-current-readings`, `.nc-v13-current` | 2687-2728 |
| 6 | Explore readings: heading plus Forecast/History `Tabs` | `.nc-trend-heading`, `.nc-trend-tabs` | 3001 |
| 7 | Forecast panel: Air forecast (`VayuLokAirTimeline`), Weather forecast (daily `VayuLokReferenceDaily`, hourly `VayuLokWeatherTimeline`) | `ClimateTrendPanel kind="forecast"` | 3003-3106 |
| 8 | History panel: Air history, Weather history | `ClimateTrendPanel kind="history"` | 3107-3159 |
| 9 | Side map (Maps JS, lazy, off until requested) | `.vl-live-side-map` | 3207-3230 |
| 10 | Atmospheric context card (visibility, pressure, cloud, thunderstorm) | `.nc-v13-context` | 3232-3239 |
| 11 | Environmental measurements (pollutant `Table` plus weather group tables) | `.nc-v10-measurements` | 3240-3268 |
| 12 | Health guidance (`VayuLokHealthGuidance.tsx`) | `.nc-v13-health` | 3270-3273 |
| 13 | `VayuLokCompare` (compare against another place) | `VayuLokCompare.tsx` | 3275 |
| 14 | World time utility (two `SearchableLocationField`s plus swap) | `.nc-v10-utility`, `#vl-live-world-title` | 3276-3370 |
| 15 | `NanoClimateHistoryOffer` (paid historical report CTA) | `src/components/public/NanoClimateHistoryOffer.tsx` | 3374 |

Other state that matters: `trendTab` (line 190), `detailTab` (191), `localDetailTab` (189), `ClimateTrendPanel` (176-181), `worldSource`/`worldDestination` (304-305), `swapWorldPlaces` (2420), `worldDisplay` (2342). Data fetch goes through `fetchVayuLokReading` (`VayuLokReadingClient.ts`) to `POST /vayulok/environment`. Readings are queued 550 ms apart because the gateway allows 2 rps with burst 4.

Other surfaces that reference Nano Climate:

| File | Lines | What |
|---|---|---|
| `src/lib/publicNavigation.ts` | 64 | Nav entry, `match: '/atmos/nano-climate'`, search terms `air quality, weather, forecast, AQI` (no pollen, no history) |
| `src/pages/_app.tsx` | 396 | `PUBLIC_PAGE_META` entry; also referenced near 882 in the double-ship note |
| `src/content/shopProducts.ts` | 26 | Slug `vayulok`, blurb "live air quality, weather, a 96-hour forecast and recent history" |
| `src/content/publicPolicyDetails.ts` | 130-131 | Shipping and fulfilment text |
| `src/components/workspace/seo/Tools.tsx` | 17 | Route in SEO tools allowlist |
| `src/components/VayuLokSessionAlerts.tsx` | whole file (70) | Session alert list used by section 3 |
| `public/vayulok-globe.html` | rows with `timeZone:` | City list used by `VayuLokApprovedGlobe.tsx`; must match `VayuLokLocalCities.ts` (asserted by `check_nano_climate_refinement.mjs`) |
| `docs/design/foundation/component-inventory.md` | 53, 72, 91, 184, 188 | Mentions World time From/To and `SearchableLocationField` |
| `docs/design/foundation/route-compliance-inventory.md` | 36 | Route entry that says "first two V6 actions are icon-only Swap buttons". Removing World time changes this line |
| `docs/nano-climate-ui-suggestions.md` | items 1, 2, 5, 7 | Earlier suggestions: tabbed card, section index, segmented range, group tools |
| `docs/nano-climate-environment-data.md` | Sources table, "Explicitly excluded" | Source of truth for data; says Solar is excluded |
| `docs/nano-climate-atlas.md` | whole | Preview flag `NEXT_PUBLIC_NANO_CLIMATE_ATLAS`; "use the existing component system" |

Page copy in `nano-climate.tsx` (lines 99-112) records that Pollen, Heatmap and Solar are deliberately not in the meta description because no endpoint is wired. That rule stays until each is built.

## Part B. Tab and mode problems

1. **Page-level Air/Weather mode.** `mode` lives in the page (line 90) and in `VayuLokLive` as `detailTab` (191, `controlledMode ? mode : localDetailTab`). In the default layout it no longer switches content: sections 5, 7, 8, 10 and 11 already show Air and Weather together. It still changes the hero words (`nanoClimateHeroWords(mode)`), the map layer logic (lines 1013, 1059, 1105), `LocationActions` (line 2553) and the `aria-controls` of the toggle (2602, 2617). A control that does not switch the visible content is misleading. Replace with no mode: show both, and let the hero rotate through both word sets.
2. **Two tab sets.** The toggle (Air | Weather, built from `.vl-live-air-toggle`, `.vl-live-mode-indicator`, 2586-2630, styled again at 3490 and 4557-4570) and `Tabs variant="main"` (Forecast | History, line 3001) are different widgets with different CSS. The Forecast/History tabs sit far below the toggle, after the Now cards, so there are effectively two navigation levels with no shared frame.
3. **Hand-rolled toggle, not the shared control.** The toggle uses custom `role="tab"` buttons with a sliding lime indicator instead of `src/components/ui/Tabs.tsx`. The same file has about 40 lines of CSS for it, including the 252 px and container-query fallbacks (4565-4570).
4. **Legacy `detailTab` tablist behind `LEGACY_MAP_ENABLED`.** `LEGACY_MAP_ENABLED` (line 173, `NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP === 'true'`) gates 91 references. Examples: tablist 2586, air and weather tabpanels 2836 and 2929, mobile snapshot 2740, range pills 3006 and 3110, legacy map card 3165, labels at 2436-2455. Production never sets it. It is dead weight, makes `ClimateTrendPanel` return unwrapped children (179), and doubles every contract that parses the source. Delete the legacy branch in the redesign.
5. **Unused `role="tabpanel"` linkage.** The mode toggle points `aria-controls` at `vl-live-current-readings vl-live-air-panel`, two ids, one of which does not exist in the default layout. This will fail a real tab pattern check. A single tab set with one panel per tab fixes it.
6. **History data loading depends on `trendTab`.** The history fetch effect (443-461) only fires when `trendTab === 'history'` or the legacy flag is set. Keep that lazy behavior, and key it to the new History tab. Do the same for Forecast so the Now tab only loads current readings.
7. **Sequence of sections does not match the task.** Details (measurements, context, health, compare) are below the tabs and outside them, so the page reads as one long scroll with a tab control in the middle.

## Part C. Site-design inconsistencies against Home and Relay OS

References: `src/pages/index.tsx` (`home-flow` section, line 268, title at 288) and `src/pages/relay-os/` (product page using `ProductPage`).

| Area | Nano Climate today | Site standard | Fix |
|---|---|---|---|
| Section spacing | `margin:30px 0 0` (5050), `16px 0 0` (5145), mixed hand-set gaps | `--public-section-gap: 96px`, `--public-mobile-section-gap: 64px` (`tokens.css` 181, 341) | Use tokens for vertical rhythm between the four tab panels and the page tail |
| Section heading | `.nc-v10-measure-title` 22px/700 (5051) then overridden to `--public-section-size` (5147); `h2` in Explore readings is a different size again | `--public-section-size: clamp(28px,3.2vw,40px)`, weight 700, leading 1.08, tracking -1.2px (`tokens.css` 155-158) | One `h2` style per tab panel using the section tokens; card titles use `--public-card-size` 22px (165-168) |
| Card padding | Cards use fixed values in `nc-v13-*` rules | `--public-card-padding: 24px`, mobile 20px, reflow 12px (317-319) | Bind `.nc-v13-current` cards and the context card to those tokens |
| Heading hierarchy | `h2` Air & weather now, `h3` Air quality/Weather, `h2` Explore readings, `h2` per forecast/history block, `h2` context, `h2` measurements, `h3` pollutants (uses `.nc-combined-subheading`), `h3` group titles | Product pages: one `h2` per section, `h3` inside | One `h2` per tab panel (Now, Forecast, History, Details); cards are `h3` |
| Tab styling | Custom toggle (lime pill) plus `Tabs variant="main"` | Site uses `Tabs` variants `main`, `sub`, `band`, `shelf` (`ui/Tabs.tsx` line 26) | One `Tabs variant="main"` for the page set, `variant="sub"` for Air/Weather metric selection inside a panel if still needed |
| Period/range controls | `ReferenceControlRow` with own pills, plus `VayuLokCompactPill` | `Tabs variant="sub"` or `Select` from `ui` | Move to `Tabs variant="sub"` (matches suggestion 5 in `nano-climate-ui-suggestions.md`) |
| Borders and colours | Hard-coded `#e0edc6` borders (5053), `var(--green)` and `var(--pill-r)` legacy names in 3490 | `--public-*` tokens only | Replace literals with `--public-card-hairline` style tokens (see line 277) |
| Primitives | `VayuLokUiPrimitives.tsx` (compact pill, data card, icon action) used only here | Shared `Button`, `Table`, `IconButton` | Replace the compact pill with `Button` size small, keep data card as the one Nano specific primitive |
| Utility block | World time with two location fields and an icon-only Swap (3276-3370) | Home and Relay OS carry no unrelated utility widgets (checked section lists only) | Remove (this task) |
| Hero | `RotatingHero` with `heroClock` visual, same as other product pages | Same | Keep; the page-level mode only changes words, so the hero stops depending on `mode` |
| Page tail | `NanoClimateHistoryOffer` styled locally | Shared tail used on other routes | Keep, move into the Details tab or below the tab set, using the shared tail spacing |
| Tap targets | Toggle `min-height: 48px` at 4559, `var(--tap-min)` at 3490, others unspecified | Single tap size in tokens | Inherit from `Tabs` |
| File size | One 5355-line component with about 1,960 lines of `<style jsx>` (3384-5245 and 5248-5350) | Other routes split by component | Move CSS for Now, Forecast, History and Details panels next to their components as part of FEAT-002 to FEAT-004 |

Contract scripts that assert on source text will need equivalent updates (never deletions), per the CI steering: `check_nano_climate_refinement.mjs`, `check_nano_climate_unified.mjs`, `check_nano_climate_hero.mjs`, `check_nano_climate_presentation.mjs`, `check_nano_climate_layout.py`, `check_public_controls_contract.cjs`, `check_action_ui_contracts.cjs`.

## Part D. Google data inventory

### Already used

| Product | Operation or call | Shown today | Cache | India |
|---|---|---|---|---|
| Air Quality API | `air_current` (`currentConditions:lookup`) | AQI, category, dominant pollutant, pollutants, health recommendations | 15 min | Supported |
| Air Quality API | `air_forecast`, `air_history` | Air timeline (forecast up to 96 h, history up to 30 days by period) | 30 min, 60 min | Supported |
| Air Quality API | `air_grid` and heatmap tiles (`UAQI_RED_GREEN`, `PM25_INDIGO_PERSIAN`, `VayuLokLive.helpers.ts` 71-77) | Heatmap overlay on the map, off until chosen | none, tiles | Supported |
| Weather API | `weather_current` | Temperature, feels like, humidity, wind, UV, pressure, visibility, cloud, precipitation | 15 min | Supported |
| Weather API | `weather_hourly`, `weather_daily` | Hourly strip, 10-day strip, sunrise, sunset, moon phase | 30 min | Supported |
| Weather API | `weather_history` | Last 24 hours | 6 h | Supported |
| Weather API | `weather_alerts` | Alert list | 5 min | Not supported. `WEATHER_ALERT_REGION_CODES` in `handler.py` lacks IN, so India shows nothing. The UI already hides the panel when none |
| Time Zone API | Browser call (`VayuLokLive.tsx` about 612 and 1948) | Local clock, daylight arc, forecast labels | n/a | Supported |
| Maps JavaScript API | Browser | Side map, street view | n/a | Supported |
| Places (New) Autocomplete and Details, Geocoding | Browser | Location search | n/a | Supported |
| Routes API | `route_drive` in `handler.py` | Nothing. Operation exists server-side but the UI was retired (see `check_nano_climate_refinement.mjs` header) | 6 h | Supported |
| Google historical weather (BigQuery via Cloud Run `gcp/vayulok-weather-insights`) | `VayuLokWeatherInsights.tsx` | 30-day modelled summary | per service | Global |

### Candidates

| Candidate | What it would show | Cost and quota | India | Recommendation |
|---|---|---|---|---|
| Pollen API (`pollen.googleapis.com/v1/forecast:lookup`) | Up to 5-day forecast with index per type (grass, tree, weed) and plant detail | Billed per request on the Environment SKU family, separate quota. Needs one new server operation plus an allowlist entry, `OPERATION_FIELDS`, `CACHE_TTLS` (use 6 h; pollen changes slowly) and gateway budget check. Cache by 0.1 degree grid to cut requests | Coverage is by country list; confirm India with a live call before building. Not verified here (no API key in this environment) | Yes, if the live call returns data for Indian coordinates. Put it in the Now tab as one card and the Forecast tab as a 5-day row. If the call returns empty for India, ship nothing and say nothing; do not show a permanent "unavailable" card |
| Air Quality heatmap tiles (already wired) | Regional AQI or PM2.5 colour field | Tile requests per view | Supported | Already available. Move the existing map layer control into the Details tab as "Map". Keep lazy, off by default |
| Solar API (Building Insights, Data Layers) | Rooftop solar potential | Per request, high unit cost | Data Layers India SKU `259F-15E4-980A` | No. `docs/nano-climate-environment-data.md` lists it under "Explicitly excluded" and says not to add endpoints, panels or quota. Daylight comes from Weather API sunrise/sunset and the existing Climate Clock, so no Solar API is needed |
| Routes API | Drive time between two places | Per request | Supported | No. Retired from the UI; it is unrelated to air and weather. Remove `route_drive` from `handler.py` only if the owner wants a cleanup, since the Lambda is out of scope for this task |
| Weather API `forecast/days` extras already returned (not yet shown) | Daytime/nighttime split, moon rise and set, precipitation type per half-day | none extra, same response | Supported | Show moonrise and moonset beside the daylight card; no new call |
| Air Quality `history` beyond 30 days | Not offered by API | n/a | n/a | Keep the paid historical report (`NanoClimateHistoryOffer`) as the long-range path |

Recommendation summary: keep every current call, add Pollen behind a live India check, show moon data already returned, move the heatmap into Details, and leave Solar and Routes out. Cost stays inside the existing gateway limits (2 rps, burst 4) because Pollen would be one more queued request per location, loaded only when the Now or Forecast tab is visible.

## Part E. Proposed information architecture

One page, one search, one tab set. Air and weather appear together everywhere. No page-level Air/Weather mode, no World time.

```
Hero (RotatingHero, Climate Clock)         words rotate through air + weather + pollen; no mode state
Location search (one field, share, "use my location")
Alert strip (only when alerts exist; never on India)
Tabs variant="main":  Now | Forecast | History | Details
```

| Tab | Content | Source today |
|---|---|---|
| Now | Air quality card and Weather card side by side (existing `.nc-v13-current`, 2687); Daylight card from Climate Clock (sunrise, sunset, daylight length, moon); Pollen card (new); short health guidance line | sections 4, 5, 12 |
| Forecast | One period control (`Tabs variant="sub"`: 24 h, 48 h, 96 h, 10 days), air timeline plus weather timeline in one panel, Pollen 5-day row | section 7 |
| History | One period control (24 h, 7 d, 30 d), air history plus weather history, `NanoClimateHistoryOffer` as the closing action | sections 8, 15 |
| Details | Pollutant table, atmospheric table, atmospheric context, full health guidance by persona, compare place, map with heatmap toggle | sections 9, 10, 11, 12, 13 |

Placement notes:

- **Pollen**: Now (current index card) and Forecast (5-day row). Absent when the lookup returns nothing.
- **Daylight**: Now. The hero Climate Clock keeps its arc; the Now tab card shows the same numbers as text so nothing depends on the visual.
- **Removed**: page-level mode toggle (2586-2630, CSS 3490 and 4557-4570), World time (3276-3370, `worldSource`, `worldDestination`, `swapWorldPlaces`, `worldDisplay`), the `LEGACY_MAP_ENABLED` branch, `ClimateTrendPanel` legacy bypass (179), `nc-trend-heading` as a separate heading above the tabs.
- **Kept**: `fetchVayuLokReading` queueing, location time zone resolution, lazy history load, `OMIT_GOOGLE_ATTRIBUTION`.
- **Panels**: each tab owns one `role="tabpanel"` with matching `aria-labelledby` and `hidden` when inactive. Use the `tabId` and `panelId` props already supported by `ui/Tabs.tsx`.
- **URL**: use `#now`, `#forecast`, `#history`, `#details` fragments so a link opens a tab, replacing the old `#vl-live-current-readings` anchor (update `aria-controls` users and any inbound link checks).

Follow-up docs to update in the implementation features: `docs/design/foundation/component-inventory.md` lines 53 and 188 (World time), `docs/design/foundation/route-compliance-inventory.md` line 36 (the two Swap buttons), `docs/nano-climate-ui-suggestions.md` items 2 and 7, and the `nanoClimateHeroWords` signature.

## Appendix. Baseline check results (before any change)

Run on node v24.23 after `npm ci`, branch `feat/nano-climate-redesign`, commit `b97195e22`.

| Check | Result |
|---|---|
| `npx tsc --noEmit` | pass |
| `npx eslint src/pages/atmos src/components/VayuLok*` | pass, 0 errors, 18 warnings (mostly `react-hooks/set-state-in-effect`) |
| `check_nano_climate_build_flags.mjs`, `_hero.mjs`, `_presentation.mjs`, `_unified.mjs`, `_gateway.py` | pass |
| `check_nano_climate_refinement.mjs` | **fails at baseline**: line 16 `utilities.includes('id="vl-live-world-title"')`. The `utilities` slice runs from `<section className="vl-live-tools"` to `<VayuLokCompare key=`, but Compare renders before the tools section (3275 vs 3276), so the slice is empty. It is not in `check_release_contracts.py`. Fix when World time is removed |
| `check_nano_climate_layout.py` | **fails at baseline**: "Install Chromium or set CHROME_BIN". Environment only |
| `check_public_controls_contract.cjs`, `check_action_ui_contracts.cjs`, `check_unified_search_skin.cjs`, `check_google_attribution_hidden.mjs`, `check_public_acceptance_contracts.mjs` | pass |
| `python3 scripts/check_release_contracts.py` | pass (needs boto3; system pip did not expose it, a venv with `boto3` worked) |
