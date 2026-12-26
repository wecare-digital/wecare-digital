# Nano Climate: language, monetization, design audit

Read-only. Repo: `/Users/wecaredigital/.gemini/antigravity/scratch/wt-nc-upgrade`. Live calls: 12 small POSTs to `https://wecare.digital/api/site-language/translate` plus one GET `/languages`. Nothing deployed or edited. Cost numbers are estimates from list prices I recall (Google Translate v2 $20/M chars is quoted in handler.py; others are unverified, check before committing).

---
## 1. Language audit

### 1.1 How translation works today
- UI: sitewide `.wc-langbar` in `src/components/SupportWidget.tsx` (chip + searchable picker, 5 rows, `BHARAT_DEFAULT_ORDER` en,hi,bn,mr,te,ta,gu,kn,ml,pa,ur,or,as at lines ~46-52).
- Trigger: user-initiated only. No persistence, no auto-translate on load (comments ~42-45, 558-562). The widget walks text nodes and translatable attributes under `main`, batches to `POST /api/site-language/translate`, and a MutationObserver (~576-617) translates new English text (search results, cards) after the first pass. In-session memory cache per language.
- Opt-outs: `data-wc-no-translate="true"` (49 uses in `NanoClimateMapOverlay.tsx`) and `data-wc-translate` opt-in. Also skips SCRIPT/INPUT/SVG etc.
- Lambda `amplify/functions/core/site-language/handler.py`:
  - Engine: Google Cloud Translation v2 when the key in Secrets Manager `wecare/google/cloud` (fields `api_key`, `unified_google_api_key`) resolves. Fallback: Amazon Translate. `provider` field is returned in the response. Live: all 10 calls returned `"provider":"google"`, so the key works.
  - Cache: DynamoDB `stack-wecare-digital-SiteLanguageCache`, per-string SHA-256 key of (provider, source, target, text), TTL 90 days. Separate namespace per provider. Dedupes within a batch. Cache failure is non-fatal.
  - Limits: 40 texts, 9,000 B/text, 30,000 B/request. API Gateway 15 rps/burst 30 (per comments). Daily caps (200 per IP, 5,000 global, table `stack-wecare-digital-RateLimitTable`) exist but are opt-in via `SITE_LANGUAGE_DAILY_CAP_ENFORCE`; I cannot tell from the repo whether it is on. Verify.
  - `/translate` requires an allowlisted `Origin`. Live check: no Origin gives 403. Good.
  - Polly/TTS routes are removed from this Lambda (comment says the IAM grant is still there, worth revoking).
- Catalogue: `/languages` returns 76 entries (Amazon Translate `list_languages`), the widget trims to ~71.

### 1.2 Supported languages, live-tested
Target string: "Air quality is poor. Feels like 38 degrees. Sensitive groups should limit outdoor activity." + "Moderate".

| Lang | In catalogue | Result | Quality note |
|---|---|---|---|
| Hindi hi | yes | OK | Good. |
| Bengali bn | yes | OK | "Sensitive groups ... limit outdoor activity" came out as "outside movement of the sensitive group should be limited": garbled. |
| Tamil ta | yes | OK | Fine. "Moderate" as மிதமான (adjective form, acceptable). |
| Telugu te | yes | OK | "Sensitive groups" became "people of sensitive mind" (సున్నితమైన మనస్తత్వం గలవారు). Wrong meaning for health advice. |
| Marathi mr | yes | OK | Fine, uses Devanagari digits ("३८"). |
| Gujarati gu | yes | OK | Fine. |
| Kannada kn | yes | OK | Fine. |
| Malayalam ml | yes | OK | "Sensitive" transliterated as സെൻസിറ്റീവ്; readable. |
| Punjabi pa | yes | OK | Fine. |
| Urdu ur | yes | OK text | **"Moderate" became اعتدال پسند ("moderate-minded", a political/personal term).** Wrong for an AQI band. RTL handled by `dir` (below). |
| **Odia or** | **no** | `400 unsupported targetLanguage` | Not in catalogue. Picker shows "or" in `NATIVE`/`BHARAT_DEFAULT_ORDER` but it can never appear. |
| **Assamese as** | **no** | `400 unsupported targetLanguage` | Same. |

Also missing: Nepali (`ne`), Sindhi, Konkani, Maithili, Dogri. Google v2 does support `or` and `as`, but the handler validates against Amazon Translate's list, so the Google path never gets the chance. Fix: union the catalogue with a Google list, or hard-code the 13 India codes as always-supported when Google is active.

Cached flag was false on all calls, so I did a cold-path test only; warm path not measured.

### 1.3 What is NOT translated (Nano Climate)
Generic page text is translated by the widget. Gaps by design or by accident:
- Everything inside `data-wc-no-translate`: place names, numbers, units, hour strips, charts, pollutant names (`.nco-p-name`), AQI pill text (`NanoClimateMapOverlay.tsx:801`), "Primary: PM2.5" value, search results list (line 497 `role="listbox" ... data-wc-no-translate`), unit toggle, quick-city strip (527), alert meta/source (`NanoClimateLive.tsx` 2566-2597). The AQI category word in the overlay is inside the no-translate pill, so it stays English. In `NanoClimateLive.tsx:2640` `currentAirCategory` is outside it and gets machine-translated.
- Dynamic Google text: weather condition text, UAQI/CPCB category (`idx.category`), health recommendations, alert titles/descriptions arrive in English. The frontend `readingPayload` (`NanoClimateReadingClient.ts:8-17`) never sends `languageCode`, although the Lambda `vayulok-environment/handler.py:96-98` already accepts 13 languages (en hi bn ta te mr gu kn ml pa ur or as) and forwards `languageCode` to Google (lines 745, 857, 958, 1005-1161). Unused capability.
- Hard-coded English in code: `aqiCategory()` (`NanoClimateLive.helpers.ts:157`), `HEALTH_PERSONAS` (247), `dominantPollutantAction/Label`, `statusWord`, "Feels like", "Humidity", "Rain / Storm", "Past 24h temperature", "Next 24h". These are plain JSX text, so the widget translates them via Google at runtime (the translation quality issues above apply, and they cost cache writes).
- aria-labels: the widget translates attributes it whitelists, but the overlay's labels sit under no-translate containers in many places (`aria-label="Celsius"`, "Fahrenheit", "Temperature unit", "Air quality index scale", "Quick locations", "Matching places"). Screen-reader users in Hindi hear English labels.
- Map labels: Google Maps JS API is loaded without `language=`/`region=` (`NanoClimateLive.tsx:993` URL has only key, loading, v, callback). Map tiles and Places autocomplete respond in browser language, not the chosen site language. SVG `<text>` pins (overlay 427) are English.
- Number/date formatting: all `Intl.DateTimeFormat('en-IN', ...)` (overlay 136; Live 1320-1321). Digits stay Latin; weekday and month names stay English even after translation. Google Translate itself sometimes converts digits (Marathi sample returned "३८") so a page can show mixed numeral systems.
- Back-end `languageCode` is also rejected by `weather_minutes` (handler 1012 comment), so nowcast text must stay local.

### 1.4 RTL and Indic script behaviour
- RTL: `SupportWidget.tsx:~139-193` sets `<html dir>` for ar, fa, he, ur, ps, sd. Urdu is the only Indian RTL language. The overlay uses absolute `left/right`/`translateX(-50%)` positioning (e.g. `.nco-topbar`, `.nco-city-strip`, dock). `.wc-langbar` has a `[dir=rtl]` override (line 941); the overlay CSS has none I could find (grep for `dir=` in overlay returned nothing). Expect misplaced cards, `H 32 L 24` string order, and "°" placement under Urdu. **Not tested in a browser** (read-only, no headless run); treat as high-risk, needs a Playwright check at 390x844.
- Fonts: the site ships only Inter (`public/fonts/InterVariable-4.1.woff2`, `inter-4.1.css`) and Material Symbols. `--font-sans` (`src/styles/tokens.css:91`) falls back to `ui-sans-serif, system-ui, -apple-system, ..., Roboto`. No Noto, no `unicode-range` stack, no `:lang()` font rules. Coverage per OS: iOS/macOS have Devanagari/Bengali/Tamil/Telugu/Kannada/Malayalam/Gujarati/Gurmukhi/Odia and Urdu (Nastaliq not present, Arabic-style Naskh used). Android varies: stock Pixel has Noto for all, but low-end/older Android and many Chinese OEM builds lack Odia, Assamese, Kannada or Malayalam shaping, showing tofu boxes. Windows has Nirmala UI (all Indic scripts). Verdict: acceptable on modern phones, risk on low-end Android, which is the India majority. Also Inter's line-height of 1.2-1.3 clips Indic matras (Tamil, Malayalam, Telugu need 1.5+) and Urdu needs a taller line-height too.
- Text expansion: Indic strings run 20-60% longer than English; the pills `.nco-pill-meta`, `.nco-unit-seg`, 11-13px labels in tight grids have no `min-width:0`/wrap fallback visible. Overflow is likely in "Heat / Chill", "UV / Cloud" metric cards.
- Overlay font sizes: 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13px appear 30+ times. Below the owner rule (phone text 16px) and worse in Indic scripts where small glyphs lose legibility.

### 1.5 Cost per page view and cache efficiency (estimates)
- Google Translate v2: $20 per 1M chars (comment in handler). First view of the Nano Climate page in a new language: assume ~2,500-3,500 translatable chars of static UI. Cold cost about $0.05-0.07 once per language per unique string set. With 12 languages cold = ~$0.7 total, then ~0 for 90 days. The shared DDB cache is global (not per user), so cost does NOT scale with traffic for static UI strings.
- Dynamic text is where cost can leak: unique strings with embedded numbers/place names not wrapped in no-translate, alert text, health tips composed with numbers. Each new variant is a cold miss. Mitigation: dictionary (section 2) removes most.
- Free tier: Google gives 500k chars/mo free for Translation Basic (verify current). 12 languages x ~3k chars = ~36k chars, so static UI is free; only dynamic text could breach.
- DDB cost: on-demand, 1 read per string per batch (individual `get_item`, no BatchGetItem; 40 strings = 40 reads). At $0.125/M read units that is ~$0.000005 per page view. Negligible. Latency: 40 sequential `get_item`s is the real cost (~200-400ms warm). `batch_get_item` would cut that.
- Abuse ceiling: Origin check blocks casual abuse; daily caps are opt-in. Per comments, a determined caller can still spend up to the cap (5,000 x ~$0.60 = $3,000/day worst case if caps are enforced; unbounded if not). Recommend a Budget alarm and enforcing caps.

---
## 2. Design: regional-language weather and AQI

### 2.1 Principle
Three layers, in order: (1) static curated dictionary for everything with a closed vocabulary, (2) Google `languageCode` for open vocabulary text Google already localises, (3) translate Lambda as the last resort. Numbers, units, and place names stay structured data, formatted per locale on the client.

### 2.2 Layer 1: curated dictionary (12 languages + en)
Closed sets worth hand-curating once and reviewing with native speakers:
- AQI bands, CPCB (Good, Satisfactory, Moderate, Poor, Very Poor, Severe) and Google UAQI categories.
- ~40 weather condition names (clear, partly cloudy, light rain, thunderstorm, haze, fog, dust, heat wave...). Google returns a condition `type` enum (e.g. `CLEAR`, `LIGHT_RAIN`), so key by enum not text.
- Pollutant names/short descriptions and sources/effects (PM2.5, PM10, O3, NO2, SO2, CO), the `HEALTH_PERSONAS` advice per band, wind directions (N, NE...), UI labels (Feels like, Humidity, Wind, Pressure, UV, Sunrise, Sunset, Today, Tomorrow, Rain, Storm).
- Specific fixes: Urdu "Moderate" (CPCB) must be درمیانہ not اعتدال پسند; "sensitive groups" as "حساس افراد"-style phrasing; Telugu/Bengali sensitive-group wording. These are exactly the errors found in section 1.2.
- Size estimate: ~250 keys x 12 languages = 3,000 strings, ~120 KB uncompressed JSON, ~30 KB gzipped per language if split.

### 2.3 Layer 2: Google `languageCode`
- Already supported server-side (`vayulok-environment/handler.py` `SUPPORTED_LANGUAGES`, `_language_code`). Frontend must pass it. Per handler comments, `weather_minutes` rejects it with HTTP 400: never send. Pollen: handler passes it for `pollen_forecast` (line 1089 forces `"en"` in one branch; check which).
- Cache key already includes language (handler 857), so each language gets its own cache entry. CACHE_TTLS stay (e.g. current 20 min). Note this multiplies upstream calls by active languages. Quota: free tier air 10k/mo (cap 8.5k), weather 70k/mo (cap 60k, handler 143-148). Multiple languages for the same place triple-bill misses. Mitigation: ask Google for English only, translate via dictionary (Layer 1), and only use `languageCode` for free-text fields (alert titles, health recommendation sentences) where the dictionary cannot reach. Alerts: unsupported in India per `NanoClimateLive.tsx:1434` so no billing.
- Critical hazard: `severityFromCategory()` (`NanoClimateLive.helpers.ts:179-198`) matches on English substrings ("good", "poor", "unhealthy"). With a Hindi category string it returns null and falls back to numeric thresholds, so colour/band stays right only by luck; the label would also no longer match. Fix: always derive severity from the numeric index or from the enum `code`, never from category text.

### 2.4 Layer 3: fallback
Anything not in the dictionary and not localised by Google goes to the existing `/site-language/translate` path (already automatic via the widget, since non-flagged text is translatable). Add `data-wc-translate` only to dynamic prose, keep no-translate on numbers.

### 2.5 File-level plan (each as its own small PR with its own mockup, per `.kiro/steering/mockup-first.md`; nothing here is built yet)
1. `src/lib/nanoClimateI18n/` (new): `dictionary.en.json` plus 12 language files (`hi, bn, ta, te, mr, gu, kn, ml, pa, ur, or, as`), `index.ts` with `t(key, lang)`, `conditionName(enum, lang)`, `aqiBand(code, lang)`. Lazy-load per language via dynamic `import()` so cost is ~30 KB only when chosen.
2. `src/components/SupportWidget.tsx`: after language pick, set `document.documentElement.lang` (already done, line 705) and dispatch a `wc:language` CustomEvent; add `or`/`as` visibility (catalogue union below). Do not edit text-node walker.
3. `amplify/functions/core/site-language/handler.py`: `_handle_translate` validates `target` against union(catalogue, `{or, as, ne}` when Google enabled). Add `batch_get_item` in `_cached_translation`. Add a test in `tests/python/core/`.
4. `src/components/NanoClimateReadingClient.ts:8` `readingPayload`: add optional `languageCode`, omitted for `weather_minutes` and unsupported ops. Existing Python test `tests/python/core/test_nano_climate_daily_caps.py:225-233` already pins the server contract.
5. `src/components/NanoClimateLive.helpers.ts`: replace `aqiCategory()`/`statusWord()`/`HEALTH_PERSONAS` literals with dictionary lookups; change `severityFromCategory` to take a code. Keep English default.
6. `src/components/NanoClimateLive.tsx` and `NanoClimateMapOverlay.tsx`: use a `useNanoClimateLang()` hook; format with `Intl.NumberFormat(locale)` / `Intl.DateTimeFormat(locale)` where `locale` = `hi-IN`, `bn-IN`, `ta-IN`, `te-IN`, `mr-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `ur-IN`, `or-IN`, `as-IN`. Decide digits explicitly: use `-u-nu-latn` by default (Indian weather apps overwhelmingly show Latin digits), with a toggle for native digits if the owner wants it. Remove `en-IN` hard-codes (overlay:136, Live:1320-1321).
7. Google Maps loader (`NanoClimateLive.tsx:993`): add `&language=<lang>&region=IN` when the language changes (requires reload of the script; simplest is to set it on first load from the stored choice or leave map labels in the local language that Google picks per browser). Flag as optional.
8. `src/styles/tokens.css` plus a new `src/styles/fonts-indic.css`: self-hosted Noto Sans subsets with `unicode-range` and `:lang()` stacks. Needed families: Noto Sans Devanagari (hi, mr), Bengali (bn, as), Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi (pa), Oriya (or), plus Noto Nastaliq Urdu for ur. Variable fonts, WOFF2, subset to the script block; `font-display:swap`. Roughly 40-90 KB each, loaded only by `unicode-range`, so zero cost for English pages. Add `:lang(ta,te,ml,kn){ line-height:1.55 }`, `:lang(ur){ line-height:1.9 }`.
9. RTL: add `[dir=rtl]` mirrors to the overlay (`.nco-topbar`, `.nco-city-strip`, `.nco-bottom-dock`, `.nco-card` positions) and use logical properties; wrap numeric runs in `<bdi>`.

### 2.6 Test plan
- Unit (vitest): dictionary completeness (every key present in every language; fails CI on missing key; no empty strings); `conditionName` for all Google condition enums; `severityFromCategory`/band from code in every language; `readingPayload` omits `languageCode` for `weather_minutes`.
- Python: extend `test_nano_climate_daily_caps.py` for `or`/`as`; site-language handler test that `or`/`as` pass validation and that cache keys differ by provider.
- Playwright: for each of 12 languages at 390x844 and 1280x800: no horizontal overflow, text 16px on phone, tap targets 44px, no tofu (screenshot compare against baseline, or check `document.fonts.check`), `html[lang]` and `dir` correct, Urdu mirrored layout, AQI pill colour matches band, search results and aria-labels in-language.
- Human review: one native reviewer per language for the dictionary (cost: ~$15-40 per language through freelancers, estimate), specifically the health advice lines. Health advice is safety content: do not ship machine output unreviewed.
- Live smoke after deploy: curl `/site-language/translate` for all 12 incl. `or`, `as` (expect 200), and watch DDB cache hit rate and Google quota.

### 2.7 Voice / audio (Polly and alternatives)
- Polly's Indic range is only Hindi (Kajal neural, Aditi standard) and Indian English (Kajal); see `amplify/functions/messaging/whatsapp-voice/handler.py:92-125`. The site-language handler comment says the same. So Polly covers hi and en-IN only. Price: neural ~$16/M chars, standard ~$4/M. A 200-char spoken summary = $0.0032 neural. Cheap, but 2 of 12 languages.
- For ta, te, bn, mr, gu, kn, ml, pa the realistic option is Google Cloud Text-to-Speech (these locales exist: `ta-IN`, `te-IN`, `bn-IN`, `mr-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `hi-IN`). The Google key is already in Secrets Manager; the Cloud TTS API would need to be enabled on that project (not verified). Pricing: Standard ~$4/M chars, WaveNet/Neural2 ~$16/M, with a monthly free allowance (verify).
- Design: pre-render, do not synthesise per request. The spoken text is built from dictionary templates (condition + AQI band + one health line) so there are only ~(40 conditions x 6 bands x 12 languages) combos; render the *clauses* once, store MP3/OGG in S3, and have the client or WhatsApp sender concatenate. One-time cost is under $1. Serves from CloudFront, near-zero marginal cost.
- Web UI: a "Listen" button using the Web Speech API (`speechSynthesis`) as a free first step; availability of regional voices varies by device, so hide the button if `getVoices()` has no match for the language (mirrors the removed Polly button logic).

### 2.8 WhatsApp delivery
Existing infra: `amplify/functions/messaging/outbound-whatsapp`, `whatsapp-voice` (Polly TTS then sends OGG audio via Meta Graph API, line 288-350), `scheduled-messages` (CRUD + due-dispatch for template messages), `whatsapp-template-management`, `inbound-whatsapp-handler`.
- Daily digest: user opts in on the Nano Climate page (phone + language + PIN/city). A scheduler calls the vayulok handler for the stored place (cache-friendly: group by place), renders a template in the user's language, and sends via a pre-approved **utility** template with variables (`{{city}}`, `{{aqi}}`, `{{band}}`, `{{temp}}`, `{{tip}}`). One template per language (12) must be approved in Meta.
- Alert push: trigger when AQI crosses a band or when a heat/rain warning exists; send utility template. Opt-in must be explicit, with STOP handled by `inbound-whatsapp-handler`.
- Voice note variant: reuse `whatsapp-voice` with Polly for hi/en-IN, pre-rendered clips for others.
- Cost: Meta India per-message rates (approx. ₹0.12-0.15 utility, ~₹0.78 marketing after the July 2025 move to per-message pricing; verify with Meta's current rate card). Utility messages inside a 24h customer-service window are free. Typical digest: 30 msgs/user/month = about ₹4 per user per month. At ₹49-99/month pricing the margin is fine, but a free tier of WhatsApp is not.
- Constraints: consent record per user (DPDP Act 2023), quiet hours, one-tap unsubscribe, no health claims beyond official bands.

---
## 3. Monetization (India, weather + AQI, within free-tier limits)

### 3.1 The cost envelope
- Upstream Google quotas (code comments): Air Quality 10k/mo free, Weather 70k/mo free, caps set at 8.5k and 60k upstream misses. With 20-min cache TTL on current data and a 4-decimal location key (handler:840; `VAYULOK_COARSE_CACHE_GRID` flag exists to use a coarser grid), the free tier supports roughly 1,000-3,000 distinct places/day, which in practice is maybe 30-80k page views per month if traffic concentrates on metros. Anything beyond requires paying Google (about $0.0015-0.005 per call range; verify) so every paid feature must either rely on cached data or carry its own margin.
- Per-IP daily cap is 20 and global is 500 (handler:141-142). Those are hard ceilings for anonymous use today, so any B2B/API product needs separate caps and a separate quota counter, not these.
- Therefore the primary rule: sell what is cheap to compute (digests, thresholds, scheduling, reports), not raw per-call reads.

### 3.2 Ranked options (feasibility on existing infra, then expected value)

| Rank | Option | Built on | Effort | Realistic revenue (estimate) | Notes |
|---|---|---|---|---|---|
| 1 | WhatsApp daily digest / alert subscription (consumer) | outbound-whatsapp, scheduled-messages, whatsapp-template-management | 3-4 wks | ₹49/mo or ₹399/yr; 500 paying users = about ₹25k/mo; cost ~₹4-6 per user per month | Highest fit. Regional-language templates are the draw. Free tier: 1 city, weekly summary. |
| 2 | Sponsored/affiliate blocks (air purifiers, masks), shown only when AQI is Poor or worse | Static content slot in NanoClimateLive; no backend | 1-2 wks | ₹5-40 CPC-equivalent; at 50k views/mo and 1-2% CTR on Poor days = ₹5-20k/mo | Must follow owner rules: short crisp copy, no third-party company names in cookie copy (names in the ad slot itself are the advertiser's, but keep them out of consent text), lime/forest style, labelled "Sponsored". Gate by consent, no tracking pixels without it. Keep out of health advice text. |
| 3 | B2B scheduled reports and alerts (agri, logistics, schools, construction, events, insurance) | scheduled-messages plus email (`outbound-email`), WhatsApp | 4-6 wks per vertical, shared core | ₹2,000-15,000 per org per month; 10 orgs = ₹50k-1L/mo | Lowest cost: reuse same cached readings. See 3.3. |
| 4 | API access with keys and quotas | API Gateway usage plans + new key table (DynamoDB) + a thin proxy to `vayulok-environment` | 4-5 wks | Free 1k calls/mo; Pro ₹999 for 50k; Business ₹4,999 for 500k | Margin works only on cache-hit traffic. Needs its own quota counter separate from the public 20/500 caps. Risk: Google Maps Platform terms restrict caching/redistributing Google content; **read the ToS before reselling Google-sourced data**. Safer: sell derived products (alerts, indices, reports) not raw Google responses. Alternative inputs: CPCB/OpenAQ open data for AQI API. |
| 5 | Premium web tier (history 30/90 days, exports, multi-location, ad-free) | `air_history`, `weather_history`, existing exports | 3 wks | ₹99/mo; 200 users = ₹20k/mo | History caches are already 2-6h. |
| 6 | White-label widget for schools / RWAs / newsrooms | Existing page/embed + language set | 2-3 wks | ₹1,500-5,000 per org per month | Multilingual is the selling point. |
| 7 | SMS alerts | outbound-sms, sms-aws | 2 wks | SMS in India needs DLT registration and costs more per message (about ₹0.15-0.25) | Use only as fallback for no-WhatsApp users. |

### 3.3 B2B verticals (concrete hooks)
- Agri: daily rain/heat/wind alerts per village PIN in the farmer's language; spray-window hint (wind < 15 km/h, no rain 6h) from `weather_hourly`. WhatsApp voice note for low-literacy users. Sell to FPOs/agri-input dealers, ₹2-5k/mo per 500 farmers.
- Logistics: AQI/heat/rain risk per route or hub; GRAP-stage style alerts for Delhi NCR; uses `route_drive` operation already in handler (cap 8,500/mo).
- Schools: AQI threshold alert to parents' WhatsApp when PM2.5 band is Poor+ ("outdoor assembly off"). Sold per school ₹1-3k/mo.
- Construction: dust-control compliance reminders when AQI high or wind high; daily site log PDF. Fits CPCB/State construction-dust rules.
- Events: rain/heat probability digest 72h ahead, go/no-go note.
- Insurance: parametric trigger evidence (rain mm, heat index) via history exports and signed PDF. Higher price (₹10k+), needs data-licence check with Google.

### 3.4 Privacy and policy constraints
- DPDP Act 2023: collect phone numbers and locations only with explicit, itemised consent; store purpose, timestamp, language; honour withdrawal; no processing of children's data for ads (schools product: parent consent).
- Do not store precise location history; store PIN or city. Do not log phone numbers in CloudWatch (the repo already has rules in `.kiro/steering/00-common.md`; follow them).
- Ads: show only after consent; no third-party trackers by default; label "Sponsored"; no health claims (do not say "cures", "protects from"; say "N95 masks" as product category only after AQI Poor).
- Cookie banner copy: short, no company names (owner rule, `mockup-first.md`). Reject and Accept look identical.
- Google attribution: `OMIT_GOOGLE_ATTRIBUTION` flag exists in `NanoClimateLive.tsx:22`; Google's terms require attribution for Maps Platform data. Check before enabling any commercial reuse.
- Any paid tier needs Terms, refund policy, GST invoice (18%), and Razorpay or equivalent (check repo for existing payment integration; not looked at).

### 3.5 What to build first
1. WhatsApp digest, free city + paid multi-city (shared template infra, regional language dictionary from section 2 doubles as template content).
2. AQI-gated sponsored slot (cheap, owner-rule compatible).
3. B2B schools and agri pilots using the same digest engine with a group roster.
4. API product only after a legal read of Google data terms; start with an AQI-only derived API.

---
## 4. Design and accessibility improvements

### 4.1 Consistent with the design system
Rules to keep: shared Button (`src/styles/button.css`: lime fill, no border, 13px radius, 54px, 600, 17/18px, no end icon), Inter, `#d1f470` lime, `#1a3a2a` forest, phone text >= 16px, short crisp copy, one section per PR with a mockup first.
- The overlay uses its own `NanoClimateCompactPill` (`NanoClimateUiPrimitives`) and 9.5-13px inline CSS (30+ sizes under 16px). Either document this as a data-dense exception in `docs/design/foundation` or move to tokens. On phones this breaks the owner rule; propose: card labels 14px min on desktop, 16px on phones; collapse secondary metrics behind "More".
- Inline `<style>` blocks inside `NanoClimateMapOverlay.tsx` (lines ~930-1086) duplicate token values (`#1a3a2a`, rgba whites). Move to CSS using `var(--text)`, `var(--lime)`; stops design-drift checks (`scripts/check_design_drift.py`) from flagging.
- Language bar vs overlay collision is handled by CSS comments (overlay 964, 1079). Make it structural: reserve a `--wc-langbar-clear` custom property set by the widget (it already computes `--wc-visible-right`) and consume it in the overlay.
- Mockup candidates (one each): (a) AQI band chip with band name in-language plus icon, not colour alone; (b) "Listen" and "WhatsApp me this" actions as two shared Buttons below the AQI card; (c) language-aware "Today / Tomorrow" strip; (d) sponsored slot design.

### 4.2 Accessibility gaps found
- Contrast: lime `#d1f470` on white is 1.24:1, so lime is never usable as text or a boundary on white; forest on lime is 10.0:1 and forest on white 12.5:1 (computed). Fine as the Button pairing. Check any `.nco-*` use of lime as a border or active-state indicator against white cards (3:1 needed for non-text UI). The "no-red" AQI palette (`severityFromCategory` comment) relies on colour bands: add text label/shape so it passes WCAG 1.4.1.
- Focus: `NanoClimateMapOverlay.tsx:950` sets `outline:0` on the search input with no visible replacement found in that block; `NanoClimateLive.tsx` has 29 focus-visible rules, overlay has 0. `button.css` gives 3px forest outline with 3px offset (line 99); forest on a lime-on-map background must be checked at 3:1. Give overlay controls the shared focus ring.
- Keyboard: search results use `role="listbox"` (overlay 497): check arrow-key navigation, `aria-activedescendant`, Escape to close. Map pins are SVG `<g onClick>` (overlay 424) with no `tabIndex`/role/key handler, so they cannot be reached by keyboard; the quick-city strip (nav, 527) is the equivalent, but pins should be `role="button"` or hidden from AT. Segmented controls use `aria-pressed` (good), `role="group"` with labels (good).
- Screen reader: no `aria-live` for the AQI value changing when the user changes city (only a `role="status"` result count at Live:2626). Add a polite live region announcing "Delhi, AQI 312, Very Poor". Gauge/hour-strip graphics (`data-wc-no-translate` divs) need text alternatives or `role="img"` with summaries; hour strips are plain divs with numbers, OK if reading order is sane. Aria-labels on the overlay are English-only (section 1.3). `lang` attribute on in-page native names handled via `dir="auto"`, but no `lang` on translated fragments.
- Reduced motion: overlay has 0 `prefers-reduced-motion` rules, Live has 5, SupportWidget 2. The map particle/transition effects and `transition` rules in the overlay should be gated. Heatmap animation is already removed per Live comments; check CSS transitions on cards and the dock.
- Touch targets: phone targets must be 44px; `.nco-*` pills at 11-12px font with small padding likely fall short (verify with the ten device views). Search input is 44px (good).
- Zoom/reflow: 320x568 and foldable 344x882 are in the owner's matrix; the overlay absolute-position layout with `max-width:calc(100% - 290px)` on the dock (overlay 1061) likely breaks at 320. Test.
- Language: Urdu `dir=rtl` needs overlay mirroring (1.4). Set `lang` per language so screen readers pick the right voice (done on `<html>`, line 705).

### 4.3 Suggested order of work
1. Dictionary + `languageCode` plumbing + `or`/`as` catalogue fix (fix Urdu "Moderate" and Telugu/Bengali sensitive-group strings now through dictionary overrides).
2. Fonts (`unicode-range` Noto) and number/date `Intl` locale.
3. Overlay a11y pass (focus ring, live region, reduced motion, pin keyboard).
4. WhatsApp digest MVP.
5. Sponsored slot, then B2B pilots.

---
## 5. Limitations
- No browser rendering was done (no Playwright run), so RTL layout, font fallback, overflow and contrast on real backgrounds are inferred from code. Verify with the device matrix before any PR.
- Did not read `.env.omni`/secrets; did not check the AWS account for whether daily caps or Budgets alarms are enabled.
- Prices are list-price recollections; confirm before using in a business case. Google Maps Platform terms for caching/resale were not reviewed.
- Hindi/Tamil/etc. translation quality judged by reading short samples, not by native review; Urdu "Moderate" mistranslation and Telugu "sensitive groups" error are my judgement and should be confirmed by native speakers.
