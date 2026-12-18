# Nano Climate environmental data
> Legacy deployed names (`wecare-vayulok-environment`, `/vayulok/environment`, `VAYULOK_*`, `gcp/vayulok-weather-insights`) are kept as written: legacy deployed name, pending staged migration. See [vayulok-infra-migration-plan-20261218.md](execution/vayulok-infra-migration-plan-20261218.md).

This document describes the data sources Nano Climate uses today. Anything not
listed here is not implemented.

The page at https://wecare.digital/atmos/nano-climate/ keeps the shared WECARE.DIGITAL
hero and search, with a location-aware Climate Clock and Air/Weather tabs. Separate maps are disabled by default. The public solar and research-observation panels, their server adapters and the `location_context` operation have been removed.

## Sources

| Source | What it provides | Attribution |
|---|---|---|
| Google Maps Platform: Weather, Air Quality, Routes | Current conditions, forecasts, 24-hour history, alerts, air quality, drive routes. Called server-side by the `wecare-vayulok-environment` Lambda with the server key. | Google Maps, shown in the UI |
| Google Maps JavaScript, Places, Geocoding, Time Zone | Map, search, place details, time zones. Called from the browser with the restricted browser key. | Google Maps, shown in the UI |
| Google historical weather (BigQuery) | 30-day modelled weather summary for the selected 0.1 degree grid cell. Served by the Cloud Run service in `gcp/vayulok-weather-insights`. | Google; modelled data, not station observations |

### Explicitly excluded

Google Solar API Data Layers (India SKU `259F-15E4-980A`), Google Solar Building
Insights and regional solar or research-observation panels are outside the Nano
Climate product scope. Do not add their endpoints, requests, map overlays, source
configuration, frontend panels or quota/budget allocation.

## Interactive Weather panel

Today, Forecast and History use the existing Air/Weather panel and shared design tokens.
The hourly forecast and 24-hour history views chart real returned rows; selecting a
measurement or an hour is presentation-only. Missing values are omitted and gaps
are not interpolated. Precipitation amount and probability are separate measurements.
The selected-hour cards use metric units; alerts retain their originating-authority
attribution and remain visible across weather views. Daily rows use page scrolling.
Current conditions, forecast and history use the existing /vayulok/environment gateway with the server credential. Requests are spaced by 550 ms per browser tab; the existing gateway 2 rps / 4 burst limit is unchanged. The existing gateway supplies 48 hourly weather forecast hours (two pages), up to 96 AQI forecast hours (range switches are local), 10 days and 24-hour weather history. Explicit selection resets stale data in all builds. The map is display-only: manual panning, zooming and optional controls are disabled. City selection still commits the reading location and reframes the map. Local utilities and guarded optional 30-day weather history are unchanged. No client-side fallback to the browser key for these web services.

Air forecast and history wait for a current AQI reading before dispatching. A rate-limited current-air request is reported explicitly; retries are user-initiated only. Empty or failed readings are not cached as successful snapshots. Typed and voice place searches share the existing autocomplete debounce, invalidate superseded selections and can activate the deferred Maps loader. Search-driven camera positioning and responsive overview framing remain enabled. Required Google attribution remains visible on deployed pages.

## How the safeguards work

### Lambda (`amplify/functions/core/vayulok-environment/handler.py`)

- Browser `Origin` must be `https://wecare.digital` or a subdomain. The check runs
  before any secret read or provider request. API Gateway adds a per-route throttle.
- A fixed operation allowlist and per-operation field allowlist. Callers cannot
  supply a URL, host, method, key, field mask or provider body. Unknown fields
  are rejected. Coordinates, region codes and page tokens are validated.
- Provider keys never appear in logs. Responses for selected operations are cached
  in memory for a short time (`CACHE_TTLS` in the handler).

### Retired extended sources: manual cleanup

The Lambda no longer reads the rate-limit table or any extended-source setting.
On the live account an operator should remove the leftovers (no AWS credentials
were available when the code was removed):

- Lambda `wecare-vayulok-environment`: delete the `VAYULOK_EXT*` environment variables.
- IAM role `wecare-vayulok-environment-role`: delete the inline policy
  `NanoClimateExtendedSources`.
- DynamoDB `stack-wecare-digital-RateLimitTable`: items with the id prefix
  `nano-climate:environment:` are unused and can be deleted.
- Amplify branch environment: delete the `NEXT_PUBLIC_VAYULOK_EXT*` variable.

There is no polling or automatic retry.

### Historical weather (`gcp/vayulok-weather-insights`)

- Only the 30-day range exists. Other `range` values return `400 invalid_request`.
- The query reads the raw BigQuery table with `maximumBytesBilled` never above
  1 GiB. A configured value can lower the cap, never raise it. A query over the
  cap returns `query_cost_cap_exceeded` (422).
- At most 8 query attempts per UTC day per process (hard maximum 12). This is not
  a project-wide quota. Set a project-level BigQuery usage quota in Google Cloud.
- Origin allowlist (`ALLOWED_ORIGINS`, default `https://wecare.digital`), 30
  requests per minute per client, 24-hour in-memory cache, and one shared query
  for simultaneous identical requests.
- The browser checks `/v1/weather-insights/status` for the server's cost guard
  before an uncached request.
- Results are modelled data, not weather-station observations.

## Release notes

- The Lambda reaches production only through the Amplify build and the guarded
  Lambda release (`python scripts/deploy_all_lambdas.py wecare-vayulok-environment
  --dry-run`, then the owning workflow with `--no-publish`). Committing code does
  not change credentials, permissions, quotas or the live alias.
- The Cloud Run service is deployed separately from `gcp/vayulok-weather-insights`
  (see `cloudbuild.yaml`). Amplify does not deploy it.
- Checks: `npm run typecheck`, `node scripts/check_lint_warning_ratchet.mjs`,
  `python scripts/check_release_contracts.py`, `npm run build`.

## Official sources

- https://developers.google.com/maps/documentation/weather
- https://developers.google.com/maps/documentation/air-quality

## Climate Clock redesign

The shared hero text and search are retained; the Climate Clock reads the selected location's returned daily forecast sunrise/sunset and local time. The same location-scoped daily forecast request/cache supplies the ten-day weather panel, including on Air. No independent solar request or fabricated fallback is used. Separate map/heatmap mounting is disabled by default; `NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP=true` is a temporary map rollback switch. Places search remains available. Air history has explicit 24h/7-day/30-day selections (the existing gateway already accepts 24/168/720 hours; eight-page guard retained). Weather history remains 24 hours; guarded BigQuery insights remain separate. Chart metric changes and scrubbers are presentation-only. Missing values and gaps are not interpolated; incompatible AQI scales are not charted together. No cloud configuration, API quota, credential or billing changes are made.

## Final refinement

Use the public searchable dropdown for Air and Weather metrics and currency selections; retain the existing Places search with a branded, counted suggestion panel. Counts reflect available options or returned suggestions. Use forest-green arrows on lime controls, data-local Google Maps attribution and concise public copy. Missing numbers and invalid observation timestamps are rejected; non-CPCB indexes do not inherit CPCB categories. Historical pagination distinguishes incomplete coverage and caches only complete results. In-memory reading caches are bounded; existing provider gateway, quota and billing settings are unchanged. Rainfall amounts use zero-based bars; other measurements retain lines and missing-hour gaps. Climate Clock displays local date, countdown, moon phase and day/night state from the existing selected-location forecast. Existing hero text and Places input remain in place. CI runs offline refinement checks; live browser QA, backend pagination optimization and IMD/CPCB integrations are separate review items.

## Approved final design

The public Nano Climate workspace uses fully rounded Air/Weather navigation, borderless search fields and panels, smaller rounded-rectangle period/health selectors, and a lime track and thumb. Keep the existing shared hero, Google autocomplete, data-local attribution and real provider requests. Forecast and history each keep their own metric selection across mode changes, expose a clearly labelled searchable dropdown, and display the selected timestamp's conditions permanently. Chart pointer selection resolves to the nearest actual timestamp; the keyboard-accessible range input remains. Display official alerts only when returned; absence is not an all-clear. No sample readings, synthetic rates, new APIs, forecast horizons or cloud settings are introduced by this design update.


## Live guidance and extended hourly forecast

Health guidance is permanently visible with a horizontally scrollable row of provider-returned groups; the same group selection is reused for real forecast guidance when the selected hour contains recommendations. No generative advice or sample data is shipped. The AQI selector uses only reported indexes. India AQI and Universal AQI have opposite improvement directions and are not compared across scales. Charts display actual timestamps and retain missing-hour gaps; the outlook summarizes only available forecast rows.

Weather requests retain the default 48-hour fetch. Explicit longer-range choices request 72, 96 or 240 hours within Google regional coverage (Japan and South Korea: at most 72 hours), with 24-hour pages and bounded pagination. Tokens must match the requested range; repeated tokens or incomplete results never become a complete cached snapshot. Display partial readings honestly and expose manual retries. Forecast-specific health recommendations and larger air-history pages require the updated environment Lambda's separately verified live alias. Do not enable BigQuery history, WeatherNext 3 views or experimental rain endpoints until their query budgets and data availability are proven.

The gateway allows only fixed forecast ranges and keeps its existing credential/origin/request throttles. The process-local response cache now expires all entries and caps entries and serialized size. Both frontend and gateway offline checks run in CI. The production rollout must verify the exact merged commit and the live Lambda version; frontend success alone does not prove extended API availability.


## Exact verified environment package

The production build stages the standalone environment gateway after the exact production CI gate, using the canonical deterministic package builder. The private artifact prefix is `customer-commerce/nano-climate-release/<sourceCommit>/`. The manifest includes source revision, Git blob digest, package hash and member list. CI exercises the same package builder. Staging does not publish or change Lambda aliases. An operator must verify the production CI receipt, artifact and source hashes, use Lambda revision preconditions, smoke-test a published version, then move only the environment live alias with its expected revision; preserve the previous version for rollback.


## Bounded longer history (2026-11-30)

Real BigQuery checks at New Delhi returned 168/168 hourly records for seven days and 720/720 for 30 days. The 30-day complete UTC-partition nearest-cell query returned all 720 temperature, precipitation and humidity values (725,614,592 bytes billed under the existing 1 GiB cap). Select only the four source columns and geography, one fixed nearest cell, full UTC partitions with a one-day publication buffer, and retain coverage counts. No synthetic fill, extrapolated rain totals or mixing multiple grid cells. Visitor queries are explicit, range-limited and require a verified project-wide quota as well as the existing per-instance and per-query limits. Keep the optional service disabled until its new Cloud Run revision, quota and frontend URL are verified. Public labels distinguish estimated past conditions from observations. Query jobs carry component/feature labels and log actual returned byte counts when provided.

WeatherNext 3: a temperature-only previous-run spatial query was rejected by the 1 GiB hard cap (629,895,331,840 bytes estimated required). Keep raw forecast queries and public extended-model feature disabled. Evaluate an explicitly cost-bounded point extraction from Google's Zarr/other approved provider distribution or a compact precomputed table; prove freshness, units, percentile ordering and coverage with actual provider data before exposing it. No cap increase or raw visitor-triggered forecast query.


## Free-allowance-only release gate

Owner requirement: no additional paid usage. Free allowances are shared with other projects/services as defined by the billing account; no fixed request count alone guarantees a zero invoice. Existing live services must not be silently relabeled as free. Do not enable a new billable product, enlarge a cap, run a new Cloud Build, or send traffic to a new revision until actual account headroom and intended-use rights have been verified.

* Google Maps Platform Weather and Air Quality: each global SKU has 10,000 monthly free billable events; eligible India SKUs have 70,000. Start conservatively with the global limits until billing eligibility is confirmed. A proposed Nano Climate allocation is at most 200 billable requests/day (6,200 in 31 days) per Weather and Air Quality SKU, reduced to leave room for other account usage. Count successful pages individually, including forecast/history and heatmap tiles. Rate limiting or process-local cache is not a monthly quota. Set verified provider-side project limits and allocate remaining headroom across all projects; do not claim they are configured without read-back. Browser Maps/Places/geocoding/time-zone SKUs also need separate verified caps; some requests trigger more than one SKU. No unbounded public feature may be described as free-only.
* BigQuery: keep maximumBytesBilled at or below 1 GiB per query, require the previously specified project-wide QueryUsagePerDay override of at most 10 GiB/day, and check billing-account usage against the 1 TiB/month on-demand query free allowance. A daily 10 GiB target amounts to at most 310 GiB over a 31-day month before other workloads and quota overshoot. Google documents that custom quotas are approximate. The linked dataset is not a new table-storage allocation. Keep history disabled unless quota and billing headroom are confirmed.
* Cloud Run: stage the new history revision with no traffic, request-based CPU allocation, no startup CPU boost, zero revision minimum, one revision maximum, and quota attestation reset to false. The operator must verify project quota, billing headroom (compute, memory, requests, networking, Cloud Build, registry and logs), service-level scaling and the exact image/revision. Do not promote the staged revision or set INSIGHTS_PROJECT_QUOTA_VERIFIED=true on the basis of source code alone. Before promotion, confirm service-level min=0 and max=1 are appropriate for this dedicated history service. The maximum can briefly be exceeded and is not a billing cap. Keep the previous revision available for rollback. Verify live /v1/weather-insights/status, bounded real history for both ranges, and the public feature gate. Do not enable the frontend until all checks pass.
* Google Cloud Billing: inspect actual and forecast usage for the whole relevant billing account; configure project-filtered alerts using the owner's approved budget/recipient and confirm delivery. An alerts-only budget does not stop spend. Cloud Run spend-cap budgets (where supported) use gross estimates before credits; do not claim they enforce net zero. No automatic billing disconnection of the shared project.
* WeatherNext 3: the raw BigQuery path is disabled; dry-run tests found a single point and hour still exceeds 1 GiB. The official precomputed-statistics Zarr bucket has Requester Pays off and is allowlisted, not anonymous public access. Evaluate bounded point extraction only after verifying access, terms for production use, compute/egress headroom and actual forecast coverage; do not deploy paid managed inference or make a live forecast claim before verification. Preserve official warnings and attribution.

Read-only operator checks in an authenticated Google Cloud Shell:
```sh
gcloud run services describe wecare-digital --project=wecaredigitalbw --region=asia-south1
gcloud billing projects describe wecaredigitalbw
# Use the billing account ID returned locally; do not share credentials.
gcloud billing budgets list --billing-account=ACCOUNT_ID
```
Use IAM & Admin > Quotas & System Limits to confirm the effective BigQuery project quota (QueryUsagePerDay) and Maps Platform > Quotas for all relevant SKUs. Use Billing Reports to verify account-wide remaining free-tier headroom. Record the actual quota, revision, budget/alert and verification time privately. No deployment or cloud administration was performed by this source change.

Official references: https://developers.google.com/maps/billing-and-pricing/pricing ; https://developers.google.com/maps/billing-and-pricing/pricing-india ; https://cloud.google.com/bigquery/pricing ; https://docs.cloud.google.com/bigquery/docs/custom-quotas ; https://cloud.google.com/run/pricing ; https://docs.cloud.google.com/billing/docs/how-to/budgets ; https://developers.google.com/weathernext/guides/gcs ; https://developers.google.com/weathernext/guides/disclaimers .


## Quota exhaustion and usage audit (2026-11-30)

The supplied Cloud Monitoring audit recorded 1,125 Weather requests (1,025 2xx, 100 4xx) and 1,252 Air Quality requests (1,159 2xx, 92 4xx, one 5xx); Gemini recorded 27 4xx. These are completed requests, not billable SKU quantities or evidence of a particular error code. BigQuery's project daily query quota was read back as 10,240 MiB. The Cloud Run service had zero minimum instances, service/revision max one, CPU throttling on and startup CPU boost on. No budgets were displayed. No claim of zero total billing follows from these observations.

Run the read-only diagnostics from a checkout in authenticated Cloud Shell:

```sh
python3 scripts/nano_climate_api_usage.py --self-test
python3 scripts/nano_climate_api_usage.py --project wecaredigitalbw
```

The report groups completed requests by consumed API service, method and exact response code, pages through the Monitoring results, and distinguishes absent metrics from zero. It does not invoke weather/AQI/Gemini endpoints. A 429 is rate limiting; a 403 may instead be access or key restrictions; investigate exact codes and do not retry failed Gemini calls. The monitoring call itself counts as API usage and reporting can lag. Reference: https://docs.cloud.google.com/apis/docs/monitoring.

On provider HTTP 429 the gateway returns a public 429 with a bounded Retry-After, and a process-local cooldown of at least five minutes (up to one day when instructed). The client suppresses further requests to that reading operation during the cooldown, with no automatic retries or paid alternative. Unaffected methods and valid already-cached readings continue to work; missing readings remain unavailable. This is defense in depth, not an account-wide or durable quota. The coordinate selection accepts a literal latitude, longitude pair without autocomplete or geocoding; it does not guess a city/country or provide a complete independent city/pincode index. Other Maps operations may still run. Google attribution stays on Google data.

### Production checks (must be performed by an authorized operator)

- Verify account-wide India SKU eligibility and actual billing usage in Billing Reports, including all projects and Maps/Places SKU tiers. Eligible India Weather and Air Quality have 70,000 free billable events each; retain the earlier conservative allocation until eligibility and headroom are established. The observed 2,000/day **per method** limits are not safe monthly ceilings. Set project-wide daily caps whose combined per-SKU allocation fits account headroom; never raise caps just to bypass errors.
- Verify the existing project-scoped spending budget; if absent, create a near-zero alert budget with approved recipients and verify delivery. Budget alerts are not a hard cost cap.
- Retain the existing BigQuery query quota and per-query cap. The merged Cloud Build config stages no-traffic revisions with min zero, max one, CPU throttling and no startup CPU boost; verify the serving revision before enabling history. Do not deploy or promote until compute, build, registry and storage free headroom are checked.
- An independent named-place index (e.g. licensed GeoNames export), alternative weather/air providers and WeatherNext extraction require separate data provenance, commercial-use and cost review. Do not fabricate readings, extend provider cache lifetimes beyond terms or enable a paid fallback. The free-only target also includes existing AWS hosting and request charges.


## On-demand consumption optimization and independent city search

The existing globe's eleven city entries supply the first local search index (coordinates and IANA zone IDs mirrored and checked in CI). The main search matches these city names and common aliases without Places or Geocoding; unmatched addresses and pincodes still use the existing Google search, and literal coordinates do not require geocoding. No new third-party API, fabricated readings, or new external dataset is introduced. The registry is deliberately limited to eleven curated cities, not a complete offline geographic database. The existing Time Zone API is skipped for exact registry coordinates and known Indian locations. Other locations may still need the existing Time Zone API. The existing hero, selected location, required provider attribution and weather sources remain unchanged.

Only 24 hours of hourly forecast are requested initially, instead of 48; longer supported ranges require a user selection. The active mode's 24-hour history is requested once its History card approaches the viewport for each newly selected location; the 168/720-hour Air ranges remain explicit selections. The BigQuery 7/30-day panel remains separately gated. The reading client shares identical in-flight requests (operation, coordinates, region, range and page token), with independent subscriber cancellation and no added persistence or cache lifetime. The first-page 24-hour request and legacy 48-hour path remain distinct. The browser still uses its existing queue, 429 cooldown and no paid fallback. This limits requests but cannot guarantee a zero bill or replace provider-side caps.

Do not enable Weather Insights or WeatherNext based only on repository state; the Cloud Run quota attestation, exact revision and account free headroom remain release prerequisites. Before enabling named-city data beyond the existing registry, verify provenance and commercial-use terms of a local dataset. No provider is added in this release.

## Connected Air / Weather workspace (2026-12-01)

The shared mode-aware hero, Climate Clock, one location search, current readings, provider guidance, scrollable forecasts, history and utilities occupy one leading column. A single mode-aware location map occupies the trailing column on desktop and precedes readings on smaller screens. The map shows current geography only; historical/forecast selections do not relabel or synthesize current map tiles. Air uses the existing Universal AQI and PM2.5 tile types; Weather supports the provider's experimental US/EU precipitation tiles where available. Temperature, cloud cover, wind and rain chance remain selected-point readings, not regional heatmaps. The Air forecast remains capped at its existing 96-hour supported range and Weather history at 24 hours.

The current workspace loads the configured Google map automatically as the location section approaches the viewport, with Universal AQI selected by default in Air mode. Supported overlays can be selected directly. No additional environment flags or manual activation are required. Existing browser-key restrictions, provider-side quotas, billing terms, attribution and unavailable-state handling still apply; automatic map/heatmap requests may consume provider allowance and incur charges. No quota, budget, credential or cloud configuration has been changed. No new provider, request range, API call for the clock or fabricated data is introduced.

## Reading clarity and deferred history (2026-12-01)

Keep one current, provider-returned Air health guidance card with a compact population selector; do not repeat it for the selected forecast hour. Forecast data and supported ranges remain unchanged. The active mode loads its default 24-hour history when its card approaches the viewport (320px prefetch margin), retaining location reset, cancellation, cache, pagination and rate-limit handling. Longer Air history ranges remain user-initiated. Daily `displayDate` is a provider civil date, encoded at UTC midnight: compare to the selected location's local calendar date before labeling Today and never shift the civil date twice. Hourly and historical readings use the selected timezone, including offset changes. The map uses the existing automatic load, current-only overlays and provider attribution; remove the duplicate map heading and secondary point summary, without hiding the required map logo. No environment gates, new providers or quota changes.

## Compact forecast and reading hierarchy (2026-12-01)

Weather has one forecast: daily selection, that civil day's hourly readings and chart, optional day/night details. Remove the redundant Next 24 hours summary and Weather Insights panel from this page. Default hourly requests remain 24h; selecting a day can extend the existing request within supported regional horizons, with existing cache, cancellation and rate-limit safeguards. Use location-aware civil-day filtering including DST; do not shift provider displayDate or show past dates as forecasts. For unsupported dates, keep the daily reading and report missing hourly data. Keyboard-accessible forecast cards replace the duplicate slider, which remains for history. Compact typography and dates apply to reading surfaces, not the hero. One current-reading region precedes the mobile map; desktop retains the sticky map. Keep required map attribution and provider palette names rather than an unrelated brand ramp. No credentials, quotas, flags or new services are changed.


## Reading and map clarity (2026-12-01)

This section supersedes earlier presentation-only descriptions of map placement, color legends and weather forecast controls. The public product name, hero, Climate Clock, automatic map startup, default Universal AQI layer and existing request paths remain unchanged. Current readings precede the map on smaller screens; desktop retains the sticky map.

- For the reported India AQI use its 0–500 scale with lower values indicating better air; for Universal AQI use the 0–100 scale with higher values indicating better air. Keep unrelated local indexes separate. Use Google's documented red-green UAQI palette for its gauge and current map legend (https://developers.google.com/maps/architecture/air-quality-awareness-for-places). PM2.5 displays the named provider palette and the reported selected-point concentration; no unverified numerical color stops or tile-derived point values.
- Display the provider-returned location address, dominant pollutant, update age and explicit missing timestamp state. An older-reading label uses the existing age criterion, not an assertion that hourly provider data are invalid. Show official Weather alerts near the location header in Weather mode, retaining issuing authority and details; no new alert requests and absence is not an all-clear.
- Weather hourly cards use the same metric and actual timestamps as the chart. History reports mean and first-to-last change only for finite, comparable samples with known endpoints; percentage change in a percentage-valued measurement is expressed in percentage points. For rainfall amounts, report the sum of available hourly amounts, not an extrapolated period total. Show coverage relative to returned rows. India AQI charts use the known CPCB bands only, and all charts preserve missing-hour gaps.
- Adjusting Air heatmap opacity updates the existing ImageMapType in place. Full screen uses the existing map and legend when the browser supports it, with the browser's normal exit control. It does not initiate a separate map. Zoom/recenter and geographic framing are unchanged; expanding the viewport can consume additional tiles. No click-to-select geocoding, new provider, request-range, credential, quota, environment or billing change.
- The public acceptance audit now fulfills only current Air and Weather fixture responses locally in its isolated browser. It never forwards these POSTs. It checks the actual compiled reading nodes for shared styled-jsx scope and computed grid/list styling, not synthetic DOM with manually added scope classes. Fixture rendering is separate from live-provider accuracy and post-deployment visual verification.


## Location experience (2026-12-01)

The connected layout retains the existing hero, Air/Weather panels, automatic map startup, map attribution, forecasts, history and utilities. The map supports cooperative gestures and keyboard camera navigation; a map click stages a coordinate, and only **View readings here** commits it through the existing search selection path. Cancel does not make a reading or geocoding request. Coordinates do not imply a country or regional AQI scale. The legacy rollback layout keeps its previous display-only map.

- The compact location actions provide up to eight favourites and five recent references on this device, an optional user-entered nickname, removal and clear-recent controls, and a location/mode-specific copyable URL. No sign-in or new service is needed. The fragment is validated before resolving a location. Unknown or malformed links leave the search available; provider-ID resolution uses the existing Geocoder and latest-selection cancellation. No reading data is encoded in the link.
- Provider-derived places store the exempt place ID, not returned addresses, coordinates, forecasts or history. Registry cities and manually selected coordinate points use their own references. Provider display names are used in session memory only; after reload, an unnamed provider reference uses a generic label. The obsolete invisible recent-place storage key is removed when the new controls mount. See https://developers.google.com/maps/documentation/geocoding/policies and https://developers.google.com/maps/documentation/places/web-service/place-id.
- AQI preference is a presentation-only browser preference; the existing fallback selects a reported index when the preferred one is absent.
- Reopening a provider place ID, confirming a new coordinate, and panning or zooming can consume the existing provider allowance. No quota, key, gateway operation, billing configuration, provider, request horizon or persistent environmental-data retention is added. Multi-location comparison, unit preferences and additional forecast intelligence are separate follow-on work.
- Unit and source checks cover reference validation, link round trips, invalid bounds and IDs, bookmark de-duplication and the connected-map selection path. Interactive browser checks and deployed visual verification remain separate from the source checks.


## Comparison, measurement preferences and environmental outlook (2026-12-01)

- Compare the selected place with one other location (existing curated cities, saved/recent references or typed coordinates). Comparison is on-demand, uses the existing Geocoder only for a saved place ID, checks for identical coordinates, cancels superseded work and requests only the current reading for the active mode. It reuses the unexpired existing per-location snapshot where available; no separate persistent data cache, polling or additional map is created. Current cache keys now also include the region hint to prevent reuse across incompatible regional index requests. Universal AQI is the common comparison scale; PM2.5 retains its reported unit. Both readings display their own update timestamp and provider attribution, including required JP/KR attribution.
- Weather preferences (metric/imperial) are local presentation-only. Celsius/Fahrenheit absolute values and differences are converted separately; wind, visibility, precipitation and pressure use the corresponding display units. All calculations, forecast geometry and gateway requests retain their canonical input. AQI and pollutant concentration units are not converted.
- Air forecast outlook uses reported future readings on a known comparable India or Universal AQI scale. Relative better/worse hours select the existing timeline, not a guarantee of outdoor safety. Weather outlook uses the reported future hours of the selected day, shows temperature and humidity ranges, peak wind and rain probability, and groups only adjacent hours with a positive reported precipitation amount. Missing hours are not filled or assumed dry. Current/history comparisons require known timestamps, finite readings and the same index where relevant, and identify the earliest comparable sample in the selected history. Derived presentation is attributed with “Includes data from Google Maps.” No synthetic index, weather score, new model, new provider or extra forecast request.
- Browser weather notifications are opt-in and session-only: they use official, dated, unexpired alerts already present in the active Weather panel; no service worker, push registration, polling, or background request. Users are told the limitations and the issuing authority is included. The existing public WECARE.DIGITAL manifest gains a Nano Climate shortcut. The intentionally removed web service-worker/cache architecture stays removed; no offline reading cache or new installation dependency.
- The existing CI Verify job now executes a focused offline presentation regression script, including known conversions, missing data, opposite AQI scale direction, gap-aware precipitation windows, actual provider-parser handling, time comparisons, alert eligibility, link round trips, and SSR rendering. The public acceptance script adds fixture-only comparison and unit-switch checks; it still never forwards POST requests. Actual cross-device rendering, interactions and provider responses require deployed browser verification separately.
- Provider boundaries: Google's Weather API documents up to 24 hours of hourly history (https://developers.google.com/maps/documentation/weather/overview). Current supported regional overlays and forecast horizons remain unchanged. No historical download/export, persistent/offline provider data, unsupported weather radar/satellite/temperature/cloud/wind regional tiles or longer weather history is added. Confirm any further entitlement and custom data licensing before expanding. See https://developers.google.com/maps/documentation/air-quality/policies and https://developers.google.com/maps/documentation/weather/policies. No new integration, provider, key, quota, billing setting, activation gate or background service.


## Block 01 — Standalone hero and Climate Clock (2026-12-01)

This supersedes the earlier persistent right-hand map layout. Nano Climate now uses the existing compact shared RotatingHero foundation (as on Auth), with only the Climate Clock opposite the headline. The hero is outside the environmental grid; no reading-size overrides or map columns constrain its typography. The existing breadcrumb, brand, selected-mode headline and live clock callback remain intact. Search and selected-location controls use the full public container below the hero. On desktop the existing map shares only the current-reading row; subsequent forecast, history, comparison and utility content spans the full container. Mobile and segmented displays preserve reading-first order. These changes establish the page structure for subsequent block-by-block design review, not a redesign of the individual data panels.

The clock's time, date and countdown are normal wrapping HTML above the independent solar SVG. The original sunrise/sunset trajectory, moving sun/moon and daylight calculations are unchanged. The marker is checked throughout its travel against the SVG view box; the text no longer shares its drawing area. The existing offline CI test and responsive/browser audits check standalone hero order, full-width content, and clock geometry. Browser interaction/visual checks remain required. No provider, data-fetching behavior, activation gate, key, quota or billing change.


## Block 02 — Location and mode controls (2026-12-01)

Keep the existing opt-in unified search field (transparent, bottom underline, existing voice and clear buttons). Do not introduce a search card or outlined input. The selected location keeps its name and address plus one accessible icon-only copy-link action; successful clipboard feedback or manual copy fallback appears only after interaction. Remove favourites, recents, nicknames and their management UI; no new location history is written. Retire the three previous Nano Climate location-history storage keys on mount, leaving unrelated site preferences and existing AQI/unit preferences intact. Comparison retains curated cities and coordinates without reading saved/recent storage. Shared-location URL parsing is retained.

The page-controlled mode is the single source of truth for the headline, tabs, map and detail panels; standalone callers keep their existing local fallback. Consolidate the switch's connected-layout rules into a two-column grid with equal tracks, minimum 44px touch targets, visible focus, wrapping labels and a narrow-container stacked fallback. Weather units move into current readings; optional session notifications move below the current/map row. Actual provider warnings remain above the readings. No changes to providers, gateway operations, automatic map initialization, request limits or branding. Offline assertions and browser acceptance checks cover icon-only sharing, no history controls, mode selection, keyboard focus and responsive switch bounds; actual browser verification remains separate.


### Block 02 — unified search and refined location row (approved)

Preserve the existing unified compact search input, lime underline, shared focus treatment, placeholder, microphone and clear controls; no leading icon, new search styles, border or panel. Only the no-match feedback offers more useful guidance. Use a prominent forest-green place name (24–32px, 22px on the smallest viewport), with the same 44px icon-only copy action directly beside the name and a muted secondary address on its own line. The two Air/Weather icons remain independent borderless 44px circular targets with 8px spacing, lime active and transparent inactive; retain tooltips, roving keyboard focus and one selected-mode state. Stack the mode group below the location below 320px container width, and stack icons only when both cannot fit. Keep location sharing, manual-copy fallback, existing requests and history retirement unchanged. Fixture browser checks cover unified input geometry, location/link separation, icon states and screenshots across responsive profiles. No other blocks, shared styles, providers, request limits or billing changes.


### Block 01 — integrated Climate Clock refinement
The standalone shared hero is unchanged. Replace the separate bordered clock card with a borderless solar visual. The existing location, local time, date and real sunrise/sunset countdown use accessible HTML inside a mathematically protected central rectangle, with a measured non-overlapping fallback below the arch for narrow widths, long text or unsupported ResizeObserver. The elapsed daylight path ends at the moving sun; the arc is a normalized sunrise-to-sunset progress diagram, not actual solar elevation. Nighttime uses a muted appearance and the next returned sunrise when available, with no fake lunar trajectory. Sunrise, sunset, daylight and known moon phases retain their real values, supplemented by conventional icons. Invalid or missing data remains unavailable. No additional requests, providers or storage. Regression checks sample 1,441 positions including endpoints and verify clock bounds and text/marker separation in responsive browser audits.


## Block 03 — Current conditions and map (2026-12-01)

The standalone hero and simplified navigation remain unchanged. The connected desktop workspace uses equal current-readings and map columns with a 32px gap; narrow viewports place the readings first. Within the current column the air score and pollutant rows stack; weather uses a compact two-column metric grid, a Celsius/Fahrenheit control, and expandable additional conditions. Preserve all reported finite values, including zero, pollutant units, freshness, official health guidance and warnings. Remove the manual current-AQI selector and its preference read/write. The existing parser chooses the returned local index, then Universal AQI; the chart's existing metric selector remains separate. Read the current index's returned color, score, category and dominant pollutant; missing category or color remains unavailable. Exact documented India and Universal AQI reading scale bands are separate from Google's UAQI tile palette; unknown local scales do not get fabricated ramps. See https://developers.google.com/maps/documentation/air-quality/laqis and https://developers.google.com/maps/documentation/air-quality/reference/rest/v1/AirQualityIndex.

Air maps retain base map, UAQI_RED_GREEN and PM25_INDIGO_PERSIAN plus the existing opacity control and attribution. No India AQI heatmap is invented. Weather offers only a standard map in unsupported regions; a visitor may explicitly select the existing US/EU experimental precipitation tiles for a supported selected location. Remove the temperature/cloud/wind map buttons and duplicated local reading panel. No new layer type, automatic precipitation load or additional provider integration. Native Street View Pegman uses the map's default panorama only; remove the custom zoom/recenter/fullscreen controls and keep cooperative gestures and keyboard navigation. Hide overlay legends while viewing the native panorama; return to map when selecting a new location. No separate panorama constructor, coverage probe, billing, key or quota changes. Existing dynamic map and tiles can still consume provider allowance; a larger map viewport or navigation may load more tiles. See https://developers.google.com/maps/documentation/weather/weather-map and https://developers.google.com/maps/documentation/javascript/streetview/. No later design block is modified. Browser acceptance/reflow checks are updated; live coverage and visual verification remain separate.


### Block 03 — approved premium current conditions revision
The connected current panel now uses a single accessible semicircular air-quality dial. No India AQI, NAQI, Universal AQI, UAQI or local index name, manual selector or secondary score appears in this block (including map and rollback current readouts). The already-reported index is still the source of its value, category, color, exact scale bounds, and direction; forecast/history/comparison retain their own scale-aware semantics and are not redesigned in this revision. Known scales use proportional segments from Google's documented index ranges, not equal-width categories. An unknown scale or invalid out-of-range score has no invented dial. The text is normal HTML with an in-flow overlap-safe central readout, and narrow-width fallback. Preserve dominant pollutant, returned concentrations and units, information controls, freshness and health guidance. No added data fetches.

Weather uses a larger provider weather icon, prominent temperature, the existing units switch and value-first atmospheric metrics. A proportional low/high bar uses only today's forecast for the actual selected civil date when returned; otherwise it is explicitly the **past 24 hours** range from currentConditionsHistory. An out-of-range current value, absent current value, or zero-width range does not produce a fabricated marker. When today's forecast is shown, the returned 24-hour range remains in More conditions. All other returned fields and units remain available. See https://developers.google.com/maps/documentation/weather/current-conditions.

The default air map is the standard map: the Universal AQI tile control, tile request path, legend, and point readout are removed from the connected and rollback map. Only the existing PM25_INDIGO_PERSIAN layer is available by explicit selection. The provider's named Indigo/Persian palette and existing opacity adjustment appear only when that overlay is active; no undocumented numerical color stops are fabricated. The weather map still offers current precipitation only where the existing US/EU coverage helper allows it. Street View, map attribution, ordinary gestures, point selection and responsive dimensions remain. No new provider, credentials, gateway operations, billing settings, or default heatmap requests. Native imagery and map navigation continue to use existing provider allowance. Offline fixtures cover every integer position of both supported dial scales, missing/invalid inputs and temperature range marker conditions; browser audits cover the visible controls, marker clearance and metric layout. Live rendering still requires verification.


### Block 03 — acceptance hardening
Daily rows are associated with their rounded-coordinate and region request key before use. Cached and delayed responses cannot supply another location's forecast range; unavailable daily data retains the explicitly labelled current-history fallback. A committed new location returns the Air map to its standard, no-overlay state. Connected map controls have visible text, the gauge can expand to 380px, headings follow document hierarchy, and compact/landscape map height is bounded. The PM2.5 explanation remains qualitative because the provider does not publish a calibrated numeric legend for this map type; never substitute an index palette or infer concentration thresholds. No new data provider, endpoint, credentials, paid default overlays or later-block design changes. Fixture checks and live provider/manual verification are separate; neither a passing build nor synthetic fixture screenshots alone constitutes production acceptance.


### Block 01 — approved premium Climate Clock
Keep the existing compact shared hero, brand and live location callback. Refine only the borderless clock: prominent local time, thin solar progress, subtle lime halo, distinct rising/setting event glyphs, tighter metric spacing and a fixed symbolic moon at night (never a calculated lunar position). The halo is included in protected geometry, with a measured HTML fallback below the arc; no SVG text. Respect reduced motion. Use the selected location's valid timezone and returned solar events; at event boundaries count down to the next valid returned event. Partial event data does not imply daylight duration or solar position; invalid event pairs or timezones remain unavailable. The offline suite samples 14,401 positions including halo and tests event boundaries, missing data, invalid timezone and symbolic night rendering. Existing browser acceptance checks the rendered safe zone; live visual and provider verification remain separate. No changes to other blocks, data requests, credentials, providers, quotas or billing.


### Block 01 — horizon clock redesign
Supersedes the previous incremental clock styling. Keep the existing shared compact hero and all provider/location state. Use a borderless 520px maximum-width editorial local-time readout (up to 68px), with explicit day/night/unavailable state, above a wide shallow sunrise-to-sunset horizon, a 9-unit solid forest-green elapsed path, muted remaining track and lime sun disk. Sunrise and sunset are aligned immediately below the horizon; the next actual solar event countdown and daylight/moon phase form concise HTML metric rows. All text is in separate normal-flow rows, never painted into or absolutely positioned over the SVG. At night the fixed moon symbol sits beside the state label, not on the solar trajectory. Report the elapsed percentage only for valid solar pairs, without inventing solar altitude. Existing validity, partial-data and timezone handling remain. Check all 14,401 solar positions and responsive browser layouts; no new provider requests, credential, quota, billing or other-block changes. Isolated fixture screenshots verify this component, not live provider data or full-page production appearance.


### Block 01 — restored tall solar arch (approved)
The user preferred the earlier tall solar arch with centered local time over the shallow Horizon Clock. Restore the 360 × 230 solar graphic, thin forest-green progress, subtle lime halo, symbolic night moon, normal HTML location/time/date/countdown inside a measured protected rectangle, and only sunrise/sunset plus daylight/moon-phase rows below. The clock can reach 460px wide, with time up to 48px. Narrow containers, long place names, enlarged text and browsers without ResizeObserver use a non-overlapping normal-flow readout below the arch. Preserve the latest validated timezone, solar event and location-bound daily-data logic; do not fabricate solar data or lunar position. Restore the 14,401-position halo clearance regression and full-page layout assertions. Component QA mounts the actual React component and checks its ResizeObserver decision across 13 responsive/data scenarios, including desktop embedding and narrow/200% fallback. No provider, credential, quota, billing, shared hero or later-block changes. Component evidence does not certify live production appearance.

### Block 01 — homepage-aligned tall-arch refinement (approved)
Preserve the 360 × 230 arch, 460px clock width, shared compact hero and all validated clock data and fallback behavior. Increase the normal desktop time readout to 54px with the shared hero leading/tracking tokens and the existing section weight; use shared supporting and metadata tokens for place, date and countdown. Keep the full existing local date and timezone. Align both metric rows and their thin hairline precisely with the arch endpoints at normal widths, retain full-width narrow fallback, and tighten the divider spacing. The night outline is consistently muted and continuous before sunrise and after sunset, with only the existing symbolic moon and no daylight-progress marker or path. Do not change providers, request logic, credentials, storage, billing, shared hero or other blocks. Browser QA adds pre-sunrise coverage and actual geometry checks; use the runner's installed Chrome when present, otherwise the pinned Playwright headless shell, and record the browser version. Fixture results do not establish live visual acceptance.

### Blocks 01/02 — final connected switch and device reflow (approved)
Keep the shared hero, brand badge, typography, 360 × 230 tall solar arch, 460px clock width, protected HTML readout and all genuine solar calculations. Reduce only Nano Climate's inner hero top padding to 40px desktop, 32px tablet and 24px phone; preserve shared header clearance. Improve date and metric readability, with standard CSS font/normal-flow fallback when container queries are unavailable. Refresh the local clock on visible/focus/pageshow as well as its existing timer; do not add provider operations. Preserve the unified search markup and CSS exactly, including the factual zero-results contract, voice availability fallback and clear control. Use one connected borderless capsule (shared #F2F9DE hover surface) with visible Air and Weather labels, forest-green icons/text, an exact #D1F470 moving selection and pointer-only lime hover; use 48px minimum button heights, keyboard roving selection, reduced-motion and a full-width/stacked fallback in narrow containers. Keep the separate icon-only location link; generate its public HTTPS origin independently of a native app's local origin and retain manual clipboard fallback. No shared component style, homepage, provider, billing or later-block UI changes. Verify the existing release gate plus static checks and full exported-page fixtures at 280–2560px with Chromium, WebKit and Firefox; include touch emulation, mode synchronization, typed search/clear, canonical clipboard-denied fallback and scoped accessibility checks. Reuse runner Chrome to avoid the earlier full-download stall. Native WKWebView and Android WebView, real keyboard/speech permissions, OS lifecycle, VoiceOver/TalkBack and actual physical-device acceptance remain separate release evidence; emulation is not native certification.

### Block 03 — compact current conditions and returned data completeness (approved)
Preserve the original gauge scale, geometry, single current index and provider colours; show the dominant pollutant first, all finite returned pollutant concentrations (including zero and unknown future codes), actual units, accessible 44px information controls and a two-column borderless list with one-column narrow fallback. Supply friendly labels for every documented pollutant, retaining both PM2.5 code spellings. Preserve up to two decimal places in the current concentration display and avoid rounding current temperatures, wind and other continuous values before formatting. Move freshness to the heading area, display the returned day/night state, use compact icon/value/label weather metrics and a lime range track. Use a connected pale-lime map-layer capsule with exact brand-lime selection and pointer-only hover; maintain standard map default, explicit overlays, bounded map height, native attribution and gestures. Fix the health group picker wrapping and keep returned advice unchanged. The existing METRIC weather response exposes separate total precipitation (liquid water equivalent) and snowfall (actual snow amount) over the past hour and past 24 hours; parse both, retain finite zero, honor explicit units and omit unknown/absent fields. Surface cardinal wind direction, independent gust units, zero temperature change and thunderstorm probability. Retain validated provider timezone and condition type as optional metadata without changing the clock's location timezone logic. No new API, endpoint, request operation, credential, quota or billing changes; Google may omit fields by coverage. Sources: https://developers.google.com/maps/documentation/air-quality/pollutants ; https://developers.google.com/maps/documentation/weather/reference/rest/v1/currentConditions/lookup ; https://developers.google.com/maps/documentation/weather/reference/rest/v1/Precipitation . Fixture checks cover optional fields, zero, precision, units, reflow and explicit information controls. Browser fixture and native device verification are distinct. Forecast/history and shared search remain outside this design revision.

### Nano Climate — approved environmental bento composition

The connected public page inherits the homepage typography tokens instead of redefining them. Header, footer, shared hero, Climate Clock, unified search, canonical location sharing and approved mode capsule remain unchanged. The current summary is a restrained pale surface with the single reported AQI or current temperature, freshness and genuine health guidance or key weather measurements. The map shares the desktop row. All remaining returned pollutant and weather measurements occupy a full-width responsive grid below, with no current-condition accordion or invented data; zero, decimals, units and true time periods remain visible. Keep official weather alerts and required Google/region-specific attribution. Optional session notification controls are removed from this page, without changing official alert retrieval. No change to the provider's scale, gauge geometry, supported ranges or fallback behavior.

Restore street geography contrast through the existing map styles. Disable optional built-in map controls, including Pegman, and use explicit external Street View and Close Street View controls on the existing map's default panorama (no automatic panorama activation, new map or separate coverage probe). The explicit position request can consume existing Street View allowance; unavailable coverage returns to the map with a short notice. Restore selected overlays on exit; preserve map selection, cooperative gestures, keyboard navigation, image attribution and current-region coverage restrictions. Map and Street View usage remain subject to existing provider allowance and billing; no quota or billing configuration change. See https://developers.google.com/maps/documentation/javascript/streetview and https://developers.google.com/maps/documentation/javascript/reference/street-view.

Forecast and history retain all real timeline and coverage logic, using compact chart-plus-statistics layouts on wide screens and normal stacked layout on narrow screens. Connected range and unit controls use pale lime and selected brand lime. Comparison remains explicitly on-demand, with real common-scale comparisons and no hard-coded example city data. Utilities use paired panels with existing functionality and the public layout tokens. Browser fixture checks retain previous data, geometry, interaction and accessibility assertions and check the new details row, external panorama controls, coverage failure, visible zero values and absent notification UI. Production and real native devices require separate verification. No new provider, environmental operation, range, key, infrastructure, permission, budget or credential changes.


## V14 — existing-data visual refinement

The public UI adds humidity bars, a UV category and scale, a meteorological wind-from compass, provider-reported 24-hour temperature change, comparable AQI history change with its reference timestamp, valid local-date moonrise/moonset, and an optional comparison selector limited to already returned compatible measurements. These are presentation-only; no request, API, billing, configuration or provider changes. Missing values do not become zeros or synthetic measurements. WeatherNext and 7/30-day modeled weather history remain gated until the documented quota, billing headroom, access rights and revision checks pass. Existing exclusions remain in force.


## V14.1 — heatmap controls (proposed release)

Replace the PM2.5-only button with a selection-only on/off switch and the shared searchable layer picker. Standard map remains the default; choosing a palette while off makes no tile requests. The existing Air Quality API supports PM25_INDIGO_PERSIAN, UAQI_RED_GREEN, UAQI_INDIGO_PERSIAN, GBR_DEFRA, DEU_UBA, CAN_EC, FRA_ATMO and US_AQI (https://developers.google.com/maps/documentation/air-quality/reference/rest/v1/mapTypes.heatmapTiles/lookupHeatmapTile). The three nonregional palettes are listed generally; each named regional AQI palette is offered only for its corresponding selected country, a conservative UI policy rather than a claim about provider tile coverage. No CPCB, PM10, NO2, SO2, CO, ozone, temperature, wind or cloud tiles are fabricated. Current US/EU experimental precipitation retains the existing region/bounds check; both layouts require an explicit switch. One active overlay at a time; opacity changes in place, and committing a new location resets both overlays. Keep the existing browser key and attribution, tile zoom bounds and quota restrictions. All layers share the existing products; switching tiles can still consume billable events. This is a source-only proposal until actual quota/billing headroom, allowed use, release checks and visual verification are satisfied. No new SKU, paid product, credential, cloud configuration or usage limit is enabled by this change.


## Unified public progress design

Blogs and News listings share the URL-driven Pager with a native page disclosure and real crawlable links, including rel=prev/next, in place of separate arrow buttons. Product perspectives, shop, forecast/history and map opacity use the same PublicProgressSlider native range, with an 8px lime active track, 4px separation, soft grey-green inactive track, 8×20px rounded rectangle and 44px hit area. Read-only measurements use PublicProgressIndicator with no handle; min/max range offsets and real observed percentages are preserved. AQI, UV and solar-arc semantics are intentionally unchanged. Heatmap controls remain opt-in, with no change to provider requests, keys or quotas.

## Pollen forecast (Pollen API)

- Operation `pollen_forecast` in the Lambda calls `GET https://pollen.googleapis.com/v1/forecast:lookup` with `location.latitude`, `location.longitude`, `days=5`, `languageCode=en`, `plantsDescription=false`. The key comes from the existing Secrets Manager lookup and is sent in `X-Goog-Api-Key`. Fields are the common set only. The response is cached for 3 hours.
- Assumed response shape (Google Pollen API reference, not verified live here): `dailyInfo[]` with `date {year, month, day}` and `pollenTypeInfo[]` entries coded `GRASS`, `TREE`, `WEED`, each with `inSeason`, `indexInfo {value, category}` and `healthRecommendations[]`. The API supports up to 5 days. Coverage is by country list.
- India coverage is unverified. The Forecast tab (`NanoClimatePollen.tsx`) loads lazily on first view, queues through `fetchNanoClimateReading` (550 ms spacing), and shows "Pollen is not available for this location." for any empty, 4xx, 5xx, rate-limited or network outcome. Page metadata says "pollen where available". Hero words are unchanged.
- Manual steps before it works in production: enable the Pollen API on the Google Cloud project that owns the server key (and allow it in the key's API restrictions), then deploy the Lambda. Neither is done by this change.
