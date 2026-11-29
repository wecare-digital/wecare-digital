# Nano Climate environmental data

This document describes the data sources Nano Climate uses today. Anything not
listed here is not implemented.

The page at https://wecare.digital/atmos/nano-climate/ keeps the shared WECARE.DIGITAL
hero, globe, search, map and Air/Weather tabs. Public PVGIS and SPARTAN panels and automatic location_context requests have been removed. The dormant server adapters retain their existing limits.

## Sources

| Source | What it provides | Attribution |
|---|---|---|
| Google Maps Platform: Weather, Air Quality, Routes | Current conditions, forecasts, 24-hour history, alerts, air quality, drive routes. Called server-side by the `wecare-vayulok-environment` Lambda with the server key. | Google Maps, shown in the UI |
| Google Maps JavaScript, Places, Geocoding, Time Zone | Map, search, place details, time zones. Called from the browser with the restricted browser key. | Google Maps, shown in the UI |
| EC JRC PVGIS 5.3 (server adapter only; not requested by the page) | Regional solar estimate. | Photovoltaic Geographical Information System (PVGIS), European Commission Joint Research Centre |
| SPARTAN (server adapter only; not requested by the page) | Historical research observations. | SPARTAN network, CC BY 4.0 |
| Google historical weather (BigQuery) | 30-day modelled weather summary for the selected 0.1 degree grid cell. Served by the Cloud Run service in `gcp/vayulok-weather-insights`. | Google; modelled data, not station observations |

PVGIS and SPARTAN need no provider key. PVGIS is called server-side only.

### Explicitly excluded: Google Solar API Data Layers

Google Solar API Data Layers (India SKU `259F-15E4-980A`) is outside the
Nano Climate product scope. Do not add its endpoint, requests, map overlays,
source configuration, frontend panels or quota/budget allocation. PVGIS and SPARTAN are no longer displayed or requested by the public page. Their dormant server-side limits remain unchanged. The previously
removed Google Solar Building Insights integration remains removed.

## Interactive Weather panel

Today, Forecast and History use the existing Air/Weather panel and shared design tokens.
The hourly forecast and 24-hour history views chart real returned rows; selecting a
measurement or an hour is presentation-only. Missing values are omitted and gaps
are not interpolated. Precipitation amount and probability are separate measurements.
The selected-hour cards use metric units; alerts retain their originating-authority
attribution and remain visible across weather views. Daily rows use page scrolling.
Current conditions, forecast and history use the existing /vayulok/environment gateway with the server credential. Requests are spaced by 550 ms per browser tab; the existing gateway 2 rps / 4 burst limit is unchanged. The existing gateway supplies 48 hourly weather forecast hours (two pages), up to 96 AQI forecast hours (range switches are local), 10 days and 24-hour weather history. Explicit selection resets stale data in all builds. Map pan/zoom changes the camera only; search commits the reading location. Local utilities and guarded optional 30-day weather history are unchanged. No client-side fallback to the browser key for these web services.

Air forecast and history wait for a current AQI reading before dispatching. A rate-limited current-air request is reported explicitly; retries are user-initiated only. Empty or failed readings are not cached as successful snapshots. Typed and voice place searches share the existing autocomplete debounce, invalidate superseded selections and can activate the deferred Maps loader. Map panning and zooming remain camera-only.

## How the safeguards work

### Lambda (`amplify/functions/core/vayulok-environment/handler.py`)

- Browser `Origin` must be `https://wecare.digital` or a subdomain. The check runs
  before any secret read or provider request. API Gateway adds a per-route throttle.
- A fixed operation allowlist and per-operation field allowlist. Callers cannot
  supply a URL, host, method, key, field mask or provider body. Unknown fields
  are rejected. Coordinates, region codes and page tokens are validated.
- `location_context` runs the extended sources, PVGIS and SPARTAN, and returns one
  status per source: `ok`, `no_data`, `budget_limited`, `unavailable` or `disabled`.
- Redirects are never followed for these sources. Logs contain only the fixed
  provider host, HTTP status and exception type.
- Only open-data results are cached in memory (PVGIS 7 days per grid cell, SPARTAN
  files 24 hours).

### Budget and rate limits (fail closed)

Before every PVGIS or SPARTAN upstream request the Lambda reserves one attempt in a
DynamoDB transaction on the existing `stack-wecare-digital-RateLimitTable`
(string key `id`, prefix `nano-climate:environment:`). The transaction increments a
UTC-day counter and a calendar-month counter, each with a conditional cap.

| Source | UTC day | Month |
|---|---|---|
| PVGIS | 250 | 7,750 |
| SPARTAN | 12 | 372 |

If the table is not configured, a cap is reached, access is denied or the
transaction fails, no upstream request is made. Failed upstream attempts are not
refunded. The counters do not depend on table TTL.

### Enabling sources

Sources are off by default. `VAYULOK_EXTENDED_SOURCES` is a comma-separated list
that accepts only `pvgis` and `spartan`. Other names are ignored.
`VAYULOK_EXTENDED_BUDGET_TABLE` must equal the rate-limit table name above.

Dry-run the configuration, then apply with an authorized operator:

    python scripts/configure_nano_climate_sources.py --sources pvgis spartan
    python scripts/configure_nano_climate_sources.py --sources pvgis spartan --apply

The script preserves other environment variables, rewrites the
`NanoClimateExtendedSources` role policy with one DynamoDB `UpdateItem` statement
limited to the `nano-climate:environment:*` key prefix, removes any retired
`VAYULOK_CPCB_*` variables, and configures `$LATEST` only. It prints a rollback
command that restores the previous PVGIS/SPARTAN selection. Use
`--disable-all` to turn all extended sources off (dry-run unless `--apply`).
Validate on `$LATEST` before moving the live alias through the established
release workflow.

The public page no longer mounts the extended-source hook, regardless of the former NEXT_PUBLIC_VAYULOK_EXTENDED build flag. The server configuration is left unchanged. There is no polling or automatic retry.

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
- Tests: `python -m pytest tests/python/test_nano_climate_extended_sources.py -q`,
  `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`.

## Official sources

- https://developers.google.com/maps/documentation/weather
- https://developers.google.com/maps/documentation/air-quality
- https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en
- https://registry.opendata.aws/spartan-cloud/
- https://www.spartan-network.org/data
