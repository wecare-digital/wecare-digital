# Nano Climate: data, cost and gap audit (read-only)

Audit time: 2026-12-26 ~05:00 UTC. Worktree `/Users/wecaredigital/.gemini/antigravity/scratch/wt-nc-upgrade` at `ba21d2998`.
Nothing was deployed or modified. BigQuery was used with `--dry_run` only. AWS access was read-only (Lambda, DynamoDB get/scan, CloudWatch, API Gateway, Budgets). GCP access was read-only (Service Usage, Billing Budgets, API Keys list, `bq show`).

Abbreviations: `H` = `amplify/functions/core/vayulok-environment/handler.py`, `NCL` = `src/components/NanoClimateLive.tsx`, `RC` = `src/components/NanoClimateReadingClient.ts`.

---

## 0. Headline findings

1. **The browser key in the live page JS is the "WECARE Unified Google API Key" (`1febded3-...`).** I matched all 25 `/_next/static` chunks of `https://wecare.digital/atmos/nano-climate/` against `gcloud services api-keys get-key-string`. It has **no HTTP-referrer restriction** (only `apiTargets`), and the target list holds ~55 APIs. That includes YouTube, Vision, Translate, Custom Search, Solar, Routes, Route Optimization, Places and Business Profile. Anyone who views the page source can call all of these from any origin. Today only GCP daily-quota overrides limit the damage.
2. **The free tier is protected mainly by GCP daily-quota overrides, not by the Lambda caps.** Every Maps Platform API in the project has a daily override whose monthly sum is below the India free cap (section 2.3). This design is sound. It is also the only guard on the direct-from-browser calls (Maps JS, Places, Geocoding, Time Zone, heatmap tiles).
3. **Several daily quotas are far tighter than the Lambda caps, so a few visitors can lock out everyone.** Air HeatMap is 100/day, Weather Map Tile 50/day, Weather Forecast Minutes 50/day, Weather Public Alerts 50/day, Geocoding v4 150-300/day. Quota griefing is cheap.
4. **No GCP budget exists.** `billingbudgets` returns `{}` for billing account `016A1E-FB34AB-ABFE41`. AWS has 3 budgets. There is no CloudWatch alarm on this function or on the `WECARE/NanoClimate` metrics, although 3 metric filters exist.
5. **`air_grid` is a quota amplifier.** The page never calls it, but it is still in `OPERATIONS` (H:80-81). It is uncached (`CACHE_TTLS` has no key for it, H:160-174). One call fans out to 9 or 25 Air Quality upstream requests (H:752-786). 28 calls from one IP would consume the whole 700/day Air Current quota.
6. **The new monthly SKU counters only started at 04:46 UTC today.** The Lambda `live` alias (version 28) was last modified `2026-12-26T04:46:22Z`. This month's counters therefore under-count, and all earlier December traffic is unmeasured.
7. **The 30-day BigQuery history query is 1,071,532,800 B (dry-run). The 1 GiB cap is 1,073,741,824 B.** Headroom is 2,209,024 B (0.2%). Any schema or data-volume drift will make the query fail closed.
8. **WeatherNext 3 quantiles cost about 230 GiB per forecast run.** The p10/p50/p90 columns already exist, so no ensemble math is needed. The dry-run upper bound is 461 GiB for a 12 h `init_time` window and 932 GiB for 48 h. This is roughly 460x the per-query guard.

---

## 1. Inventory

### 1.1 Call graph: page to provider

The page (`NCL`) makes two kinds of calls.

**(a) Via the gateway.** `POST {API_BASE}/vayulok/environment` goes to API GW `zllr9lrg7j` (prod stage), then to Lambda `wecare-vayulok-environment:live`. The client queue spaces dispatches 550 ms apart and shares identical in-flight requests (RC:26-90).
- API route throttle: rate 2 rps, burst 4, auth NONE.
- Lambda: python3.15, 512 MB, 30 s timeout, no reserved concurrency, tracing PassThrough, log retention 30 d.

**(b) Direct from the browser with `NEXT_PUBLIC_GOOGLE_BROWSER_KEY`.** These calls bypass the Lambda, its DynamoDB caches and all Lambda caps.
- Maps JS loader (NCL:993).
- Places Autocomplete (new `AutocompleteSuggestion` plus legacy fallback) and Geocoding by `placeId` (NCL:1753-1900, 2081-2160).
- Time Zone: one call per selected place, `cache:'no-store'` (NCL:651).
- Air heatmap tiles: `airquality.googleapis.com/v1/mapTypes/{type}/heatmapTiles/z/x/y` (NCL:1086, helpers:91).
- Weather precipitation tiles: `weather.googleapis.com/v1/mapTypes/.../mapTiles` (NCL:1141). Only US and EU, so no India traffic.

### 1.2 Gateway operations: upstream call, SKU, TTL, size

| Operation | Upstream (H lines) | India SKU | Lambda/DDB TTL (H:160-174) | Calls per load |
|---|---|---|---|---|
| `air_current` | AQ `currentConditions:lookup` (H:734) | Air Quality Usage | 20 min | 1 |
| `air_forecast` | AQ `forecast:lookup`, 95 h, pageSize 96 (H:~1090) | Air Quality Usage | 60 min | 1 |
| `air_history` 24/168/720 h | AQ `history:lookup`, pageSize min(168,h) | Air Quality Usage | 2 h | 1 / 1 / **5 pages** |
| `air_grid` (unused) | 9 or 25 x `currentConditions` | Air Quality Usage | **none** | **9 or 25** |
| `weather_current` | Weather `currentConditions` | Weather Essentials | 20 min | 1 |
| `weather_daily` | `forecast/days`, 10 days | Weather Essentials | 2 h | 1 |
| `weather_hourly` 24/48/96/240 h | `forecast/hours`, pageSize 24 | Weather Essentials | 45 min per page | 1 / 2 / 4 / **10 pages** |
| `weather_history` | `history/hours`, 24 h | Weather Essentials | 6 h | 1 |
| `weather_alerts` | `publicAlerts` (skipped for India, NCL:1440) | Weather Essentials | 5 min | 0 in India |
| `weather_minutes` | `forecast/minutes` | **Weather Pro** (35k free, separate SKU) | 15 min | 1 |
| `pollen_forecast` | Pollen `forecast` (skipped for India, NanoClimatePollen.tsx:25) | Pollen Pro (35k) | 3 h | 0 in India |
| `route_drive` | Routes `computeRoutes` TRAFFIC_UNAWARE, field mask | Compute Routes Essentials | 6 h | 0 (not used by the page) |
| `snapshot` | air_current + weather_current + weather_minutes | n/a | n/a | not used by the page |

Client-side caches: core readings 15 min (NCL:1162), daily 30 min (NCL:1249), forecast 30 min (NCL:1358), weather history 6 h (NCL:1586), air history 15 min for 24 h and 60 min for 7/30 d (NCL:1628).

Response sizes in the live shared cache (11 rows, 280,595 B payload in total):

| Rows | Payload size |
|---|---|
| 1 | 99,760 B |
| 4 | ~29,000 B |
| 1 | 20,565 B |
| remaining | 6,626 B or less |

The shared-cache write limit is 250,000 B (H:176). The upstream read limit is 6 MiB (H:52).

### 1.3 DynamoDB

All rows live in `stack-wecare-digital-RateLimitTable` (PK `id`, TTL attribute `lastUpdatedAt`, on-demand billing, TTL enabled). `describe_table` reports ItemCount 137 and a scan returned 108 rows (metadata is stale). This table is shared with `aiws` (86 rows), `travel-flights`, `site-language` and others.

| Key pattern | Written by | TTL | Notes |
|---|---|---|---|
| `vayulok-cache:<sha256[:40]>` | `_ddb_cache_put`, H:888 | operation TTL | holds `payloadJson`, channel `vayulok-cache` |
| `vayulok-env:global:YYYYMMDD` | `_bump`, H:248 | 3 d | `messageCount` includes cache hits |
| `vayulok-env:ip:<sha256[:24]>:YYYYMMDD` | `_bump` | 3 d | hashed IP |
| `vayulok-env:sku:{air,weather,routes}:YYYYMM` | `_enforce_monthly_sku_cap`, H:290 | 45 d, rolled forward on every write | only counts upstream cache misses |

A second table, `wecare-vayulok-rate-limit` (PK `pk`, TTL `expires_at`, 2 items), holds the hourly per-IP window: 60 requests per 3600 s (H:49-50, 396-430).

### 1.4 Live environment (Lambda `live`, v28)

| Variable | Live value | Code default |
|---|---|---|
| `VAYULOK_DAILY_IP_CAP` | **60** | 20 |
| `VAYULOK_DAILY_GLOBAL_CAP` | **2000** | 500 |
| `VAYULOK_ENFORCE_MONTHLY_SKU_CAPS` | true | off |
| `VAYULOK_MONTHLY_AIR_CAP` | 8500 | 8500 |
| `VAYULOK_MONTHLY_WEATHER_CAP` | 60000 | 60000 |
| `VAYULOK_MONTHLY_ROUTES_CAP` | 8500 | 8500 |
| `VAYULOK_COARSE_CACHE_GRID` | **not set**, so cache keys use 4-decimal lat/lng (~11 m) | off |
| `VAYULOK_GOOGLE_TIMEOUT` | 10 s | |
| `VAYULOK_MAX_REQUEST_BYTES` | 8192 | |

Note: `tests/python/core/test_nano_climate_daily_caps.py` covers the defaults, not the live values.

### 1.5 Current counters (read-only get/scan, 05:00 UTC 2026-12-26)

| Counter | Value | Cap | Remaining TTL |
|---|---|---|---|
| `vayulok-env:sku:air:202612` | **absent (0 recorded)** | 8,500 | n/a |
| `vayulok-env:sku:weather:202612` | **1** | 60,000 | 3,887,499 s (~45 d) |
| `vayulok-env:sku:routes:202612` | **absent (0)** | 8,500 | n/a |
| `vayulok-env:global:20261226` | 71 | 2,000 | |
| `vayulok-env:global:20261225` | 9 | 2,000 | |
| `vayulok-env:ip:*:20261226` (2 IPs) | 63 and 8 | 60 | |
| `vayulok-env:ip:*:20261225` (2 IPs) | 6 and 3 | 60 | |

- The counter value 63 against a cap of 60 means 3 requests were refused. The counter increments before the comparison, so refused requests are counted.
- The monthly counters began with the 04:46 UTC deploy. Air = 0 with 71 gateway calls today is consistent with cache hits plus counters starting minutes ago. Treat them as "since 04:46 UTC".
- Lambda CloudWatch, last 14 days: 495 invocations, 0 errors, 0 throttles, average 534 ms, max 6.85 s. The 7-day log scan found 237 REPORT lines and no `vayulok_google_http_error`, `transport_error` or `cap_unavailable` events.
- Traffic is currently ~35 invocations/day, so the free tier is nowhere near its limits today.

### 1.6 GCP project `wecaredigitalbw`

Billing is enabled. Cloud Run services `wecare-digital` and `wecare-translation-relay` exist in asia-south1. The `vayulok-weather-insights` service is not deployed. BigQuery datasets:
- `weather_insights` is a linked dataset (source `422336524662:weather_lth_in`) with `restrictions: RESTRICTED_DATA_EGRESS`. It contains view `weather_history_in`. The view body is hidden, and the columns include `forecast_time`, `geography`, `temperature_c`, `qpf_mm` and `relative_humidity_percent`.
- `weathernext_3` is a linked dataset (source `866962084172:WeatherNext_3`), described as "Experimental dataset of medium-range global ensemble weather forecasts". It has views `weathernext_3_0_0_0p05deg` and `..._0p1deg`.
- Three hidden `_<hash>` datasets.

---

## 2. Free-tier usage estimate (India SKUs)

### 2.1 Free caps (fetched today from `developers.google.com/maps/billing-and-pricing/pricing-india` and the Environment SKU page)

| SKU | Free per month | Over-free price per 1k |
|---|---|---|
| Dynamic Maps (India) | 70,000 | $2.10 |
| Autocomplete Requests | 70,000 | $0.85 |
| Autocomplete Session Usage | unlimited ($0) | n/a |
| Geocoding | 70,000 | $1.50 |
| Time Zone | 70,000 | $1.50 |
| Air Quality Usage (current, forecast, history, heatmap tiles) | **70,000** | $0.50 |
| Weather Usage Essentials (current, days, hours, history, publicAlerts) | 70,000 | $0.06 |
| Weather Usage Pro (**forecast.minutes, mapTiles**) | **35,000** | $0.30 |
| Pollen Usage (Pro) | 35,000 | $1.00 |
| Compute Routes Essentials | 70,000 | $1.50 |
| Solar Building Insights (Essentials) | 70,000 | $4.00 |
| Solar Data Layers (Enterprise) | 7,000 | $30.00 |

**Stale comments in `H:143-148`.** They say Air Quality is 10,000/month and Routes is "10,000 global / 70,000 India". Today's India page shows 70,000 for both. The 8,500 air and routes caps are about 12% of the real allowance. That is safe but needlessly tight. Weather Pro is a separate 35k SKU, but the Lambda counter lumps `weather_minutes` into the 60,000 "weather" family (H:283-284).

### 2.2 Per-action call pattern, cold caches, one India place

| Action | Gateway calls (upstream) | Browser-direct |
|---|---|---|
| Page load plus map | 4 (air 1, weather Essentials 2, weather Pro 1) | 1 Maps load, 1 Time Zone |
| Search a new city | 4 (cache keys use 4-decimal lat/lng, so repeats of the same place hit, map clicks mostly miss) | ~N Autocomplete requests (1 session), 1 Geocoding, 1 Time Zone |
| Forecast tab, 48 h default | +3 (hourly 2 pages, `air_forecast` 1) | none |
| 96 h / 240 h | +4 / +10 (separate cache key per `hours`) | none |
| History 24 h / 7 d / 30 d | +1 / +1 / **+5** (plus 1 `weather_history`) | none |
| Air heatmap on | none | ~15-25 tiles per viewport, again per pan or zoom |
| Exhaustive tour of one city | up to **30 gateway calls**: air 9, weather Essentials 20, Pro 1 | |

Exhaustive tour arithmetic: weather Essentials = 1 current + 1 daily + 17 hourly pages (1+2+4+10) + 1 history = 20. Air = 1 + 1 + 1 + 1 + 5 = 9.

### 2.3 What actually bounds monthly usage

**Gateway side (live env).** 2,000 calls/day globally x 31 = 62,000/month maximum, including cache hits. At 60/day per IP, one IP can make at most 1,860/month. Monthly counters stop air at 8,500 and weather at 60,000, which is fine.

**GCP daily quota overrides (all marked OVERRIDE).** Monthly sums are at or below the free cap:

| API group | Daily quotas | x31 | vs free |
|---|---|---|---|
| Air Quality | current 700, forecast 650, heatmap 100, history 800 = 2,250 | 69,750 | under 70,000 |
| Weather Essentials | current 500, days 350, hours 900, history 350, alerts 50 = 2,150 | 66,650 | under 70,000 |
| Weather Pro | minutes 50, map tile 50 = 100 | 3,100 | under 35,000 |
| Pollen | forecast 900, heatmap 225 = 1,125 | 34,875 | under 35,000 |
| Places Autocomplete | 2,250 | 69,750 | under 70,000 |
| Time Zone | 2,250 | 69,750 | under 70,000 |
| Maps JS map loads | 1,125 (plus 3D loads 1,125) | 34,875 | under 70,000 |
| Geocoding | v3 1,500 + v4 (300+200+150+100) = 2,250 | 69,750 | under 70,000 |
| Routes | 220 + 220 | 13,640 | under 70,000 |
| Places GetPlace / Text / Nearby / Photo | 220 each | | far under |

**Conclusion.** With the daily quotas in place and billing capped by them, **worst-case monthly SKU spend is $0 for every SKU the page uses**. Billing can only leak if (a) a quota override is removed, (b) a SKU has no override, or (c) another service in the same project shares the quota. Solar has **no** daily override. Its per-minute defaults are 60-600/min, which is enough to burn 70k in hours.

### 2.4 Cache TTLs vs the free tier

| Check | Result |
|---|---|
| Caches keep the gateway under the caps | Yes. Worst-case misses (all unique places) are bounded by the 2,000/day global and the quota arithmetic above, not by cache hit rate. |
| Cache hit rate for real use | Low on map clicks. The 4-decimal key (~11 m) makes nearly every click a new key. `VAYULOK_COARSE_CACHE_GRID` exists (2 decimals, ~1.1 km) but is not set live. |
| Search-selected places | Repeat well, because the lat/lng comes from the same Geocoding result. |
| Language | Included in the key, so 13 UI languages can multiply misses (`air_current`, `weather_*` except minutes). |

### 2.5 Single-visitor burn risks

| Resource | Why one visitor can hurt | Severity |
|---|---|---|
| `air_grid` (unused) | 9 or 25 upstream calls per gateway call, uncached. 28 calls from one IP exhaust Air Current's 700/day. | **High**, trivial fix |
| Air HeatMap tiles, 100/day quota | ~20 tiles per view. Five pan or zoom views by one person lock the layer for everyone until the quota resets. Tiles bypass all Lambda caps. | **High** |
| Weather Forecast Minutes, 50/day | Each distinct place costs 1. One IP (60 calls/day) can use 15. Four IPs exhaust it for the day, and the rain nowcast then fails. This quota binds before the Lambda global cap (2,000 calls = ~500 loads). | **High** |
| Weather Map Tile, 50/day, and Public Alerts, 50/day | Only matter outside India, but either is a tiny shared pool. | Medium |
| Geocoding v4 (100-300/day) and Autocomplete (2,250/day), browser-direct | The key is unrestricted, so a script can drain them from anywhere. | **High** (key finding) |
| `weather_hourly` 240 h and `air_history` 720 h | 10 and 5 gateway calls per click, so ~6 clicks use a 60/day IP budget. | Medium (UX, not cost) |
| `pageToken` (up to 2,048 chars, H:564) | Arbitrary tokens make unique cache keys, force misses, and count against quotas and the monthly counter even though Google answers 400. | Medium |
| IP caps vs CGNAT | India mobile carriers share one IP across many users, so 60/day per IP will 429 legitimate users. | Medium (availability) |
| Global cap 2,000/day, counted before cache | An attacker with ~34 IPs spends the whole day's allowance without any upstream call. | Medium |

### 2.6 Missing guardrails

| Guardrail | State |
|---|---|
| GCP budget and alerts | **None** (`budgets` list is empty for `016A1E-FB34AB-ABFE41`) |
| Cloud Monitoring alert on quota usage (`serviceruntime.googleapis.com/quota/*`) | Not checked, assume none |
| API key HTTP-referrer restriction | **None** on the unified key |
| API key `apiTargets` | **~55 APIs**, far more than the page needs |
| Separate server key vs browser key | Not evidenced. I did not read secret `wecare/google/cloud`, so I cannot say whether the Lambda uses the same key. The `Gemini API Key` is correctly scoped to `generativelanguage` only. |
| Solar daily quota overrides | **None** (60-600/min defaults) |
| Pollen daily overrides | Present |
| Lambda reserved concurrency | None (`get_function_concurrency` empty). Throttle comes from API GW only. |
| AWS Budgets | 3 exist ($200 gross, $200 all-services-before-credits, $50 bedrock trial); none is specific to this function |

---

## 3. Expansions

### 3A. Cloud Run + BigQuery 7d / 30d history

**Dry-run results**, using `weatherSql()` from `gcp/vayulok-weather-insights/weather-data.mjs` with columns `forecast_time`, `temperature_c`, `qpf_mm`, `relative_humidity_percent` and `geography` against `weather_insights.weather_history_in`:

| Range | Bytes processed (upper bound) | MiB | Share of 1 GiB guard |
|---|---|---|---|
| 7d | 250,024,320 | 238.4 | 23.3% |
| 30d | 1,071,532,800 | 1,021.9 | **99.8%** (headroom 2,209,024 B) |

The scan is about 35.7 MB per day of window and does not shrink with the geography box. A one-point and a 30-point query cost the same. The service guard (`server.mjs:12-24`) rejects queries above 1,073,741,824 B via `maximumBytesBilled`, so a failed job is not billed.

**Cost model** (list price $6.25/TiB on-demand and 1 TiB/month free, not re-verified today):
- Code limit: 8 queries/day per instance (max 12), `max-instances=1` (`cloudbuild.yaml:47-48`), so ≤ 8 GiB/day for 30d = 240 GiB/month, about 23% of the free TiB: **$0**.
- Hypothetical 100 distinct places/day at 30d = 3 TiB/month = ~$12.5. This cannot happen under the 8/day guard.
- 7d, same 100 places/day: 0.72 TiB/month, free.
- Cloud Run in asia-south1 (min 0, max 1, 512 MiB): at <5k requests/month, inside the published free tier. Estimated **$0-1/month**, including Artifact Registry and Cloud Build for occasional builds.

**RESTRICTED_DATA_EGRESS risk.** `weather_insights` is a linked dataset with `RESTRICTED_DATA_EGRESS`. Per the Analytics Hub docs, this blocks copy, clone, export, snapshot, BigQuery Data Transfer Service, `CREATE TABLE AS SELECT`, writing to a destination table, and `CREATE VIEW AS SELECT`. A plain `SELECT` is allowed unless the publisher also restricted "query results". I could not see that flag and did not run a paid query to test it. Consequences:
- The service cannot materialise results in BigQuery. All caching must live outside BigQuery (DynamoDB, Cloud Run memory, or GCS written by app code).
- The first live call might fail if query results are restricted. Test with one capped query before building anything on it (step 3 below).

**Recommendation: proceed with 7d only. Do 30d via one batched query.**
1. Do not rely on a per-visitor 30d query, because headroom is 0.2%.
2. Run one scheduled query per day for the top ~20 Indian metros (`UNNEST` of a coordinate array, rank per point). One scan (1 GiB) covers all points: 30 GiB/month, $0. Store results in the Lambda DynamoDB table (TTL 26 h). Serve 30d as a cache lookup, with a 7d on-demand fallback for other places.
3. Raise the 30d ceiling only if you accept a bigger guard. The current constant is `HARD_MAX_BYTES_PER_QUERY = 1073741824n` (`server.mjs:12`).

**Exact steps (nothing executed):**
1. In the Cloud console, set the BigQuery quota "Query usage per day" for `wecaredigitalbw` to 20 GiB (or lower). Then set `INSIGHTS_PROJECT_QUOTA_VERIFIED=true` on the service (`server.mjs:36`).
2. Create the GCP budget (see 4.6).
3. Verify egress with one query: `bq query --use_legacy_sql=false --location=US --maximum_bytes_billed=20971520 "SELECT 1 FROM \`wecaredigitalbw.weather_insights.weather_history_in\` WHERE forecast_time = TIMESTAMP('2000-01-01') LIMIT 1"`. This should bill ≤ 20 MiB. A `RESTRICTED_DATA_EGRESS` error means stop and ask the publisher.
4. Build and deploy with `gcloud builds submit --config gcp/vayulok-weather-insights/cloudbuild.yaml` (asia-south1). Set `ALLOWED_ORIGINS=https://wecare.digital`, `BQ_MAX_BYTES_BILLED_7D=314572800`, `BQ_MAX_BYTES_BILLED_30D=1073741824`, `INSIGHTS_INSTANCE_MAX_DAILY_QUERIES=8`. Keep the service private (`--no-allow-unauthenticated`) and call it from a new Lambda proxy route with a Google ID token, not from the browser (CORS and `Origin` are not authentication).
5. Add a `history_insights` operation in `H` with a DynamoDB cache (TTL 24 h) and a counter.
6. Add CloudWatch alarms (4.5) and a Cloud Monitoring alert on BigQuery bytes billed.

### 3B. Cached WeatherNext 3 ensemble p10/p50/p90

**Feasibility.** The view `weathernext_3_0_0_0p1deg` already exposes `_p10`, `_p25`, `_p50`, `_p75`, `_p90` and `_mean` for each variable (e.g. `forecast.temperature_2m_p10/p50/p90`). Precipitation is `total_precipitation_1hr_p*`. No ensemble computation is needed.

**Cost (dry run, query shape = 3 temperature quantiles + `forecast.time`, `init_time >= now-12h`, 0.2-degree box):**

| Window | Upper-bound bytes | GiB |
|---|---|---|
| 12 h of `init_time` | 495,139,564,800 | **461** |
| 48 h of `init_time` | 1,000,549,152,000 | **932** |

That is about 230 GiB per forecast run, whatever the number of points. A box filter does not prune it.

| Plan | Scan per month | Cost per month (list $6.25/TiB, 1 TiB free) |
|---|---|---|
| 1 run/day | ~6.7 TiB | **~$36** |
| 2 runs/day | ~13.5 TiB | **~$78** |
| 4 runs/day | ~27 TiB | **~$163** |

- It is 460x the 1 GiB guard, so the current service cannot run it.
- Values are "Experimental" per the dataset description. Production licensing and egress terms are unverified.
- My `0p05deg` probe failed on the query shape and was not evaluated.

**Recommendation: do not build now.** Revisit only if one daily batched scan for ~20 metros at ~$36/month is justified. If done, use a dedicated service and guard (not `HARD_MAX_BYTES_PER_QUERY`), a project BQ quota, and store only the 3 quantiles per metro per lead hour in DynamoDB.

### 3C. `solar.googleapis.com`

- Enabled in the project. India coverage: the 2026-05-06 BASE-quality GeoJSON contains Delhi, Mumbai and Bengaluru. HIGH and MEDIUM do not. (Point-in-polygon on the published GeoJSON, approximate per Google.)
- India pricing: Building Insights Essentials, 70,000 free, $4.00/1k above. Data Layers Enterprise, 7,000 free, $30/1k above.
- **No daily quota override exists.** Defaults of 300/min (Building Insights) and 60/min (Data Layers) can use the free tier in hours.
- Product fit is weak. `buildingInsights` returns the **closest building** to a point, so a city-centre click yields an arbitrary roof. It suits an "enter your address, estimate rooftop solar" card, not a city climate view.

**Recommendation:** defer. If built:
1. Set daily overrides first, e.g. Building Insights 1,500/day (~46k/month) and Data Layers 150/day (~4.6k/month).
2. Add a gateway operation, cache by building id for 30 days in DynamoDB, and fold the call into the monthly counter family `solar`.
3. Expected cost: **$0** within those overrides.

---

## 4. Gaps and improvements

### 4.1 Data accuracy
- `weather_minutes` is cached 15 min on the server, with no browser cache for the 15-minute-segment nowcast (NCL:1230-1243). Displayed minutes can lag by up to 15 min (H:163). A 5-minute TTL would cost up to 3x calls against a 50/day quota, so a bigger quota or per-region sharing is needed first.
- `air_current` is cached 20 min on the server plus 15 min in the browser, so a reading can be ~35 min old. Google's hourly AQ updates make this acceptable, but the UI should show the provider timestamp.
- `air_forecast` builds its period from `now` (H:~1075), but the cache key omits the hour (H:821-860). A response cached for up to 60 min can start in the past.
- `weather_history` (H:~1060) is hard-coded to 24 h. The History tab's "Past 30 days" label is carried by air history only (720 h) and by BigQuery once deployed.
- Region fallbacks: pollen and alerts are skipped for India (correct and free), so the Details tab depends on Air and Weather data.
- India AQI: the code passes `customLocalAqis: ind_cpcb` (H:556), correct per Google. The AQI heatmap has no India palette (NCL:2374). Keep the explanatory note.

### 4.2 Caching
- Set `VAYULOK_COARSE_CACHE_GRID=1` (or add a 3-decimal tier) so map clicks share rows. About 1 km is fine for air and weather grids at 0.1-degree resolution.
- Add a negative cache for 400/404 results (unsupported region, bad token) so repeat requests don't spend counters.
- Cache `air_grid` or remove it.
- Normalise `pageToken` (validate the shape, reject tokens not issued by Google responses).
- Local process cache holds 32 entries / 16 MiB (H:153-154). Fine.

### 4.3 Error handling
- The monthly counter increments **before** the upstream call (H:306) and is not rolled back if the call fails, so 4xx/5xx responses consume the cap.
- When a monthly cap is hit the response is `daily_cap_exceeded` with `Retry-After: 3600` (H:295-296, 1213). It should say `monthly_cap_exceeded` and return seconds until month end. The browser then cools down that operation for 1 h instead of the rest of the month.
- If any cap or table read fails the Lambda fails closed with 503 (H:1216). That is correct, but nothing alerts on it.
- `ProviderRateLimited` is a 5-minute process-local pause (H:703-712). Other warm containers don't know, so each retries once.
- Partial results from `snapshot` are labelled, but the page doesn't use `snapshot`.

### 4.4 Security
- Unified key: add HTTP-referrer restriction (`https://wecare.digital/*` and `https://*.wecare.digital/*`) and cut `apiTargets` to the ~9 APIs the page needs (Maps JS, Places, Geocoding, Time Zone, Air Quality tiles, Weather tiles). Put the server key in `wecare/google/cloud` on a separate key restricted to Weather, Air Quality, Pollen and Routes (Google keys cannot be IP-restricted for AWS Lambda unless an egress IP is fixed; accept referrer-less but API-scoped).
- `Origin` checks (H:360-376) and CORS stop only browsers. Add AWS WAF rate-based rule or Turnstile on `/vayulok/environment`.
- Route auth is NONE by design. Make sure `X-Forwarded-For` isn't trusted. The code uses `requestContext.http.sourceIp` (H:243-245), which is correct.
- Hashed IPs in DynamoDB are fine. The 24-hex-char SHA-256 prefix is not salted, so a brute-force of IPv4 is possible. Add a salt from Secrets Manager if that matters.
- CSP allows `maps.googleapis.com` and tile hosts (page headers checked). No finding.

### 4.5 Observability
- Existing: 3 metric filters on `/aws/lambda/wecare-vayulok-environment` in namespace `WECARE/NanoClimate` (`ProviderHttpErrors`, `ProviderQuotaErrors`, `ProviderTransportErrors`). **No alarm uses them**, and none exists for this function.
- Add alarms: Lambda `Errors` ≥ 1 (5 min), `Throttles` ≥ 1, `Duration` p99 > 20 s, `ProviderQuotaErrors` ≥ 1, `ProviderHttpErrors` ≥ 5/5 min, plus new filters for `vayulok_cap_unavailable`, `vayulok_monthly_cap_unavailable`, and responses with `daily_cap_exceeded`.
- Emit EMF metrics: `UpstreamCalls{family,operation}`, `CacheHit{layer}`, `CapRejected{kind}`. Today nothing records cache hit rate or per-operation upstream counts, so true SKU use cannot be measured except through GCP Metrics.
- Add a weekly report of the `vayulok-env:sku:*` counters against caps, and a CloudWatch alarm at 80% of each.
- GCP: create a Cloud Monitoring alert on each daily quota at 80% (the 50 and 100/day ones will alarm first), and on `serviceruntime.googleapis.com/api/request_count` by credential id.
- Enable Lambda X-Ray (currently PassThrough) only if you debug latency. The max duration seen was 6.85 s.

### 4.6 Budgets
- Create a GCP budget on billing account `016A1E-FB34AB-ABFE41` filtered to project `wecaredigitalbw`, e.g. $5/month with alerts at 50/90/100% and a Pub/Sub or email target. Budgets alert, they do not stop spend, so the quota overrides stay the real guard.

---

## 5. Prioritized top 10

| # | Action | Why | Effort |
|---|---|---|---|
| 1 | Restrict the browser key: HTTP referrers + trim `apiTargets`; give the Lambda its own key | Public key allows ~55 APIs from anywhere | S (console) |
| 2 | Create a GCP budget with alerts (none today) | Only guard on a surprise bill | S |
| 3 | Remove `air_grid` from `OPERATIONS` (H:80-81), or cache it and count it per call | 25x amplifier, unused by the page | S (code) |
| 4 | Add CloudWatch alarms on the existing `WECARE/NanoClimate` filters, Lambda Errors/Throttles, and cap/503 events | Zero alarms today | S |
| 5 | Set Solar daily overrides (or disable `solar.googleapis.com`) before any use | No daily cap on a $30/1k SKU | S |
| 6 | Align quotas and caps: GCP quotas for minutes (50), heatmap (100), map tile (50) bind first. Add per-operation daily counters in the Lambda and a graceful UI state; raise those overrides within the free cap | Few visitors can lock out everyone | M |
| 7 | Emit EMF metrics for upstream calls and cache hits; alert at 80% of each monthly counter | Counters started 04:46 UTC today and nothing shows hit rate | M |
| 8 | Set `VAYULOK_COARSE_CACHE_GRID=1`, validate `pageToken`, add the hour to the `air_forecast` key | Raises hit rate, closes cache-bypass, fixes stale first hour | S-M |
| 9 | Fix monthly-cap semantics: count only successful calls, return `monthly_cap_exceeded` with seconds to month end, correct stale "10,000" comments (India air is 70,000) | Wrong error code and 1 h Retry-After for a month-long cap | S |
| 10 | History expansion: ship 7d only; do 30d (and metros) as one daily batched query cached in DynamoDB; set the BQ "Query usage per day" quota; run the capped egress test. Defer WeatherNext (~$36-163/month, 461 GiB per run) and Solar | 30d is at 99.8% of the guard; egress restriction unverified | M-L |

## 6. Limits of this audit
- I did not read secret `wecare/google/cloud`, so I cannot confirm the Lambda uses the same key as the browser.
- GCP quota names were read from Service Usage `consumerQuotaMetrics`. Whether the quota pools I summed are exactly the SKU boundaries Google bills (for example how Air HeatMap tiles bill under "Air Quality Usage") rests on Google's SKU documentation, not on billing exports. No billing export or actual usage reports were available.
- BigQuery numbers are dry-run upper bounds. Real bytes billed may be lower.
- BigQuery price ($6.25/TiB) and the Cloud Run free tier were quoted from memory and not re-verified.
- Reverse geocoding and exact autocomplete request counts per keystroke were not measured; they depend on typing behaviour and on how sessions end (Geocoding by `placeId`).
