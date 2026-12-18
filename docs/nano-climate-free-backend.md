# Nano Climate: zero-cost backend options
> Legacy deployed names (`wecare-vayulok-environment`, `/vayulok/environment`, `VAYULOK_*`, `gcp/vayulok-weather-insights`) are kept as written: legacy deployed name, pending staged migration. See [vayulok-infra-migration-plan-20261218.md](execution/vayulok-infra-migration-plan-20261218.md).

Limits below were read from the providers' pages on 2026-11-29. Re-check before committing to a design, since free tiers change.

## Where cost comes from today

| Part | Used for | Cost exposure |
|---|---|---|
| Google Weather and Air Quality APIs, called through Lambda `wecare-vayulok-environment` and from `public/nano-climate-globe.html` | Current, forecast, history, alerts | Billed per request by Google Maps Platform (free monthly allowance per SKU not re-verified here) |
| Google Routes API via the same Lambda | Drive route check | Billed per request |
| Cloud Run + BigQuery in `gcp/vayulok-weather-insights` | 30-day modelled history | BigQuery bytes scanned, Cloud Run |
| API Gateway `POST /vayulok/environment` (2 rps, burst 4) | Public entry point | API Gateway free tier is 12 months for new accounts only ([pricing](https://aws.amazon.com/api-gateway/pricing/)); this account is past that |
| Lambda | Proxy | Lambda keeps a permanent monthly free allowance; confirm on the [Lambda pricing page](https://aws.amazon.com/lambda/pricing/) |

The PVGIS solar and SPARTAN sources were already free and have been removed.

## Free options

| Option | Limit (free) | Fits | Catch |
|---|---|---|---|
| [Open-Meteo](https://open-meteo.com/en/pricing) Forecast and Air Quality APIs (Air Quality is CAMS data) | 600/min, 5,000/hour, 10,000/day, 300,000/month, no key | Current weather, 7 to 16 day forecast, hourly air quality (PM2.5, PM10, NO2, O3, SO2, CO, UV) | **Free tier is non-commercial only.** wecare.digital is a business site, so it likely needs the paid plan (Standard, 1M calls/month) or self-hosting. No uptime guarantee. Data is CC BY 4.0, attribution required. Model data at about 11 km, not station readings, and there is no India NAQI index (compute it yourself from pollutant values) |
| [OpenAQ](https://docs.openaq.org/using-the-api/rate-limits) v3 | Free key, 60/min and 2,000/hour | Real station readings (including CPCB stations) as a "nearest station" card | Needs an API key (keep it in the proxy). Sparse and uneven station coverage. Attribution required |
| Cloudflare Workers free plan ([limits](https://developers.cloudflare.com/workers/platform/limits/)) | 100,000 requests/day, 10 ms CPU, 50 subrequests per request | Thin proxy with cache and origin check | Error 1027 after the daily cap. Cache API calls share the 50 subrequest quota |
| AWS Lambda Function URL | Lambda free allowance only; no API Gateway charge | Replace API Gateway with a Function URL (the CSP already allows `*.lambda-url.us-east-1.on.aws`) | No built-in throttle: set reserved concurrency and keep the Origin check and in-handler rate limit |

Google remains the only source in this list with India NAQI and minute-fresh nowcast. Free replacements trade accuracy and the NAQI label for cost.

## Recommended design

1. **Proxy**: one Cloudflare Worker (or keep the existing Lambda behind a Function URL) with the same allowlist rules as `handler.py`: Origin check, fixed operations, India bounds validation.
2. **Cache first**: round coordinates to 0.1 degrees and cache with the Cache API for 10 minutes (weather and air), 1 hour (forecast). At the 100,000/day Worker cap and 10,000/day Open-Meteo cap, caching is what keeps traffic inside the free limits. Each distinct grid cell then costs at most one upstream call per TTL window, however many visitors view it.
3. **Sources**: Open-Meteo for weather and air (on a paid or self-hosted plan if the site stays commercial), OpenAQ for the nearest-station card, both through the proxy so no key reaches the browser and limits are enforced once.
4. **History**: replace the BigQuery service with Open-Meteo's historical API (ERA5, Professional plan or higher for commercial use) or drop the 30-day card. Cloud Run scale-to-zero plus the existing 1 GiB bytes-billed cap keeps it near zero if retained.
5. **Failure display**: keep the existing "Try again" states and show a source and "last updated" line with the required attribution text.

## Migration order

1. Remove the leftover live settings for the retired solar and research sources (see `docs/nano-climate-environment-data.md`).
2. Add the proxy and the Open-Meteo adapter behind the existing `/vayulok/environment` contract (`air_current`, `weather_current`) and run it beside Google for a week; compare values for Delhi, Kolkata, Bengaluru.
3. Add a client fallback to the proxy when the Google key is missing or a call fails (the CSP already allows `api.open-meteo.com`, but route it through the proxy to cache and hide any key).
4. Move forecast and history operations, then the globe tiles' per-city readings in `public/nano-climate-globe.html`.
5. Disable the Google Weather and Air Quality APIs and the Cloud Run service once parity is accepted. Keep Google Maps JS and Places for the map and search, which this plan does not replace.

## Decision needed

Whether wecare.digital may use Open-Meteo's free non-commercial tier. If not, the lowest-cost compliant path is the Standard plan (check current price) or self-hosting the open-source server.
