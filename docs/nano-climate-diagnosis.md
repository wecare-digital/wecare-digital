# Nano Climate: why Air and Weather were missing, and the stale solar and research-observation cards

Page: `https://wecare.digital/atmos/nano-climate/`. Checked 2026-11-29 (UTC) from a sandbox with curl and no AWS or GCP credentials.

## Findings

1. **The solar and research-observation cards were already retired in the repo and in the live bundle.**
   - PR #2592 and #2593 removed the panels and the `useVayuLokEnvironmentData` mount from `src/components/VayuLokLive.tsx`.
   - The live page HTML (last modified 2026-11-29 06:44 UTC) and all 12 chunks it loads contain no "Regional solar potential" string and no extended-source build flag.
   - The report in the request ("Annual modeled generation 4,250 kWh/year ... No supported reading for this location") matches Kolkata (22.57, 88.36) on the earlier build. A hard refresh or a deploy after #2593 clears it.
2. **Probable root cause of missing Air and Weather on that earlier build: the 2 rps API gateway throttle.**
   - `POST /vayulok/environment` is throttled at 2 requests per second (burst 4), as recorded in `.agents/tasks/task-nano-climate-audit-activation/audit-report.md`.
   - The earlier build fired `air_current`, `weather_current`, the `location_context` call (solar plus research observations) and the forecast/history calls at once. Calls beyond the burst return HTTP 429. The old `fetchAir` code ignored non-OK responses silently and `coreError` only fired when both Air and Weather failed, so the cards showed nothing useful.
   - Fixed in #2592 (reading queue in `src/components/VayuLokReadingClient.ts` spaces calls 550 ms apart) and #2593 (stops `location_context`, defers forecast/history until current air is loaded, and reports 429 explicitly via `airRateLimited`).
3. **The upstream providers and the key work.** Evidence from today:
   - `POST https://airquality.googleapis.com/v1/currentConditions:lookup` with the production browser key and `Referer: https://wecare.digital/` returned 200 for Kolkata (AQI 39) and Delhi.
   - `GET https://weather.googleapis.com/v1/currentConditions:lookup` returned 200 for Kolkata (29.3 C, Sunny).
   - `POST https://wecare.digital/api/vayulok/environment` with `air_current` and `weather_current` for 22.57, 88.36 returned 200 with data (NAQI 96 and weather).
   - Kolkata is inside the India envelope, so the region and bounds checks are not the cause.
   - The CSP on the page is report-only and allows `weather.googleapis.com`, `airquality.googleapis.com` and the API origin in `connect-src`.
4. **The key is embedded in the live bundle** (`NEXT_PUBLIC_GOOGLE_BROWSER_KEY` is set at build in `amplify.yml`), so a "missing key" build is not the cause today. If a future build fails to read the secret, `amplify.yml` fails the build (`test -n`).
5. **The backend still served the removed sources.** A live `location_context` call returned both, so the Lambda adapters were removed in the following change. The deployed Lambda stays on the old code until the guarded release runs.

## Current error handling

`VayuLokLive.tsx` shows "Loading air quality..." and "Loading weather...", a specific rate-limit message for Air, a generic blocked message otherwise, and a "Try again" button (`retryCurrentReadings`) when a key exists. No further code change was needed for this diagnosis.

## Not verifiable here

- Throttle, Lambda alias and env settings of the deployed stack (no AWS credentials). The 429 theory rests on the audit report and the removed client code, not on a captured 429.
- Referrer restrictions and billing on the Google key beyond the `wecare.digital` referrer test above.
- Real browser rendering. Weather and Air render client side, so a headless curl cannot reproduce the UI.
