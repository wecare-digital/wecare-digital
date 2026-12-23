# SEO, schema and tracking audit (read-only)

Date of evidence: 2026-12-23 (live fetches ~17:10 UTC). Branch `audit/seo-tracking`, base `origin/wecare.digital` @ 5eb1bd1a3.
Scope: read-only. No GTM publish, no Indexing API calls, no site changes, no secrets read. Pixel IDs, the GTM container id and the GA/Ads ids below are public values rendered in page HTML.

Legend: **[V]** verified by a command run against live site or repo. **[I]** inferred, with the reason.

Raw outputs were kept in `/tmp/seo` on the auditor's machine (home.html, gtm.js, crawl.json, rows.json); they are not committed.

## 0. Method and limits

- Live host: `https://wecare.digital/` (apex). `www.wecare.digital` has **no A/AAAA record** (DNS returns NOERROR with an empty answer), so the URL `https://www.wecare.digital/` named in the request cannot be fetched. The apex is canonical and is what `robots.txt`, the sitemap and every `<link rel=canonical>` use. [V]
- Sitemap sample: 150 of 1,732 URLs, stratified (every top-level section, then random from `/elsewhere/` and `/post/`), fetched one at a time with a 0.4 s pause. Redirects were not followed on the sample (all 150 returned 200 directly). Findings on the other ~1,580 URLs are extrapolation [I].
- Live GTM container was read from the public `gtm.js?id=GTM-TXZ8JT78` runtime (version 14). This is what visitors receive; it is not a workspace/draft view. Tag names are not in the runtime, only tag ids and types. [V]
- Browser behaviour (does a tag actually fire, request counts, consent updates) was NOT executed. Statements about firing are read from source/HTML/container JSON [I].

## 1. Severity-ranked defects

### High

**H1. OpenAI and Meta pixels load for every visitor with no consent gate.** [V]
- `src/pages/_document.tsx` lines ~165-185 and ~305-322: the Meta Pixel (`fbq('init','3411484995761247')` + `PageView`) and the OpenAI pixel (`oaiq("init",{pixelId:"SeJnm9pfoyex1LyNkDzsbM"})`) are inline and unconditional on any route outside `/workspace`, `/ws`, `/auth`, `/vault`. The OpenAI block comment says "no consent gate yet" (owner decision 2026-12-17).
- Live `https://wecare.digital/` HTML: one `fbq('init'...)`, one `oaiq("init"...)`, plus the Meta `<noscript>` image (`facebook.com/tr?...&noscript=1`) on all 150 sampled pages. Nothing reads consent state.
- Consent Mode v2 default (`denied` for ad_storage, ad_user_data, ad_personalization, analytics_storage, `wait_for_update:500`) is present and correctly placed before the GTM loader (offset 8178 vs GTM loader 8450 in the live HTML), but it only governs Google tags. No `gtag('consent','update'...)` exists anywhere in `src/` (grep) and there is no consent banner component. So Google tags are effectively off for everyone while Meta and OpenAI run for everyone. Risk: DPDP Act / GDPR for any EU visitors, and Meta/OpenAI policy compliance. Assessment of legal duty is outside this audit.

**H2. GA4 is not collecting; only the Google Ads tag is live in the container.** [V for container content, I for consequence]
- Live GTM v14 `tags`: tag 3 `googtag` (AW-18396505964, active); tags 29 (`googtag`), 30 (`gaawe`), 32 (`html`), 34 (`html`) are `__paused`; tag 36 `html` is active (see H3). No `G-` measurement id string appears anywhere in the served container JS.
- Source comments name GA4 as `G-6GW8JXKKT7` (`_document.tsx`, `_app.tsx`). The container no longer carries it. Combined with consent default `denied` and no update (H1), the AW tag sends nothing either (the repo's own 2026-10-27 measurement says so). Net: no Google Analytics or Ads data from any visitor. [I: not browser-tested]
- Source comments are stale vs live state (they say GA4 fires from the container).

### Medium

**H3. OpenAI Ads: two different pixels, split between source and GTM; `page_viewed` goes through GTM only.** [V]
- Site HTML initialises `SeJnm9pfoyex1LyNkDzsbM` once (debug false). Live GTM v14 tag 36 initialises `RQbAvk8osPsNoQvWJBtJWE` once and sends `oaiq("measure","page_viewed",...)`. Tags 32/34 (the old base-pixel and page-view tags) are paused. So the duplicate init described in `docs/platform-hub/OPENAI-TRACKING-MIGRATION.md` (container v13: `SeJnm9…` initialised three times) **is already resolved on the `SeJnm9…` side in v14**. That document is out of date.
- Remaining issues: (a) both pixel IDs are active simultaneously, in two places, with no single owner; the migration doc says to keep `RQbAvk8…` only if Ads Manager says it is needed (owner check still open). (b) Tag 36 guards with `window.oaiq&&` and fires at its trigger time. The site stub defines `window.oaiq` synchronously, so `init` + `page_viewed` queue correctly; if the site snippet is ever removed per the migration doc step 3, tag 36 would silently stop (no loader of its own). (c) With two pixels initialised on one page, which pixel receives `measure` events (including the commerce events from `src/lib/openaiPixel.ts`: contents_viewed, items_added, order_created) depends on OpenAI SDK semantics. Not verified; I did not find documentation in the repo. Server CAPI uses `SeJnm9…`, so browser/server dedupe holds only if browser events reach that pixel.
- The repo's test fixture `tests/python/platform_hub/test_platform_hub_gtm.py` assumes both inits in site HTML, which does not match live HTML. [V]

**M1. [RESOLVED in fix/seo-structured-data: PageMeta now emits the approved brand card og:image by default; Service.provider references `#organization`; Organization/WebSite nodes were added by #4049.] 41 of 42 sampled `/elsewhere/` pages lack `og:image`** (and thus social preview image). [V] e.g. `https://wecare.digital/elsewhere/visa/argentina/` has 3 of 4 OG tags. These pages also carry only `Service` + `BreadcrumbList` JSON-LD, with no `Organization`/`WebSite`/`WebPage` nodes, unlike all other sampled templates. 265 such URLs in the sitemap [I: extrapolated from sampled sibling pages].

**M2. [PARTLY RESOLVED: the 'pending verification' meta/Service description is replaced by one built from the page's own data. The visible body copy still says requirements are pending verification, deliberately, and the pages remain templated; the thin-content risk is NOT resolved.] Templated, low-uniqueness pages at scale.** [V for sample, I for scale] 265 `/elsewhere/` visa guides use a single description template ("Compare tourist and work guide options for X. Check official contacts before applying. Guide requirements are pending verification.") and the Service schema repeats "pending verification". Sample word counts 295-784 (median 699), titles are unique. Risk is "thin/duplicate templated content", a Google quality judgement that I cannot verify; flagged only as a risk.

**M3. [RESOLVED: the page-level catalog Service now has the page-scoped `@id` `https://wecare.digital/hilos/#service-catalog`; `#organization`/`#website` unchanged.] `/hilos/` emits a site-root `@id` for a page-level Service.** [V] `https://wecare.digital/hilos/` has `Service` with `@id` `https://wecare.digital/#service` (the root fragment, which sits beside `#organization`/`#website`) AND `https://wecare.digital/hilos/#service` plus a `SoftwareApplication`. Two Service entities for one page, the first with a root-scoped id; `Offer` items in its `OfferCatalog` have no price. Valid JSON-LD, but a graph-modelling inconsistency.

### Low

- **L1. [PARTLY RESOLVED: `buildPageTitle` drops the ` | WECARE.DIGITAL` suffix when it would push a title past 60 characters and the label fits; visa and shop titles have data-driven fallbacks. Authored `/post/` titles whose own label exceeds 60 characters are unchanged. Descriptions >160 and <70 not touched.]** Title length. 39 of 150 titles are >60 characters (max 86), e.g. `/shop/guided-resolution/` ("Clear Closure · Guided Resolution — price and what it includes | WECARE.DIGITAL") and several `/post/` pages. 17 of 150 descriptions are >160 chars; 7 are <70 (shortest 38: `/dastavez/legal/legal-dictionary/` "Look up a term and see how it is used."). Truncation in SERPs only. [V]
- **L2. Non-canonical URL variants return 200 without redirect.** [V] `https://wecare.digital/index.html` (canonical points to `/`, fine), `https://wecare.digital//privacy/` (canonical points to `/privacy/`, fine), `/?utm_source=x`. All carry correct self-canonicals, so impact is low. `/PRIVACY/` correctly 404s.
- **L3. No hreflang anywhere (0/150).** [V] Site is `<html lang="en">` while JSON-LD says `inLanguage: en-IN`; the language switcher is client-side (SupportWidget) so alternates do not exist as URLs. No action needed unless localized URLs are added. Minor mismatch `en` vs `en-IN`.
- **L4. [RESOLVED: `sameAs` carries the Google Play developer page, the only official profile the site already links (Android/iOS navigation entries). No other profile URL exists in source, so none was added; the Google Business Profile has no public URL in source.]** Organization has no `sameAs`. [V] (Google Business Profile and Play Store links exist in `src/config/analytics.ts` and could be used; adding is a content decision.)
- **L5. [RESOLVED: now `UtilitiesApplication`, a value on Google's list; the free `Offer` is unchanged.]** `applicationCategory: "HealthApplication"` on Nano Climate WebApplication is arguably wrong for an air-quality/weather tool. [V value, I judgement]
- **L6. Security headers.** [V] Present: HSTS (`max-age=31536000; includeSubDomains`, no `preload`), `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, CSP. CSP allows `'unsafe-inline'` for scripts (needed by the inline tags) and `connect-src https://*.openai.com`. Absent: `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`. The comment in `customHttp.yml` mentions a Report-Only CSP; none was served on `/`.
- **L7. `sitemap.xml` `lastmod` values are build-time stamps, not content dates** (e.g. many entries 2026-10-05, first entries 2026-12-23T16:39:43Z). [V] Google ignores inaccurate lastmod; harmless.

## 2. Passed checks (verified)

| Check | Result |
|---|---|
| robots.txt | 200 `text/plain`; `User-agent: *` Allow `/`; Disallow `/api/` (Allow `/api/catalog-media/`), `/ws/`, `/workspace/`; `Sitemap: https://wecare.digital/sitemap.xml` |
| Sitemap | `https://wecare.digital/sitemap.xml` 200, `text/xml`, 232,399 bytes, well-formed `urlset`, 1,732 unique `<loc>`, all apex https with trailing slash, none under `/api/ /ws/ /workspace/`. No sitemap index (not needed under 50k URLs). `/orders/` is listed. `/sitemap_index.xml`, `/sitemap-0.xml` 404. |
| Status codes (sample 150) | 150/150 HTTP 200, no redirects, `content-type: text/html` |
| Redirects | `http://wecare.digital/` -> 301 `https://wecare.digital/` (single hop). `/post`, `/shop`, `/privacy` -> 301 to trailing-slash form (single hop). No chains found. |
| 404 handling | `/nonexistent-page-xyz/` and `/post/nonexistent-xyz/` return real HTTP 404 with `noindex`; no soft-404 |
| Canonical | present on 150/150, equal to the sampled URL exactly (apex, https, trailing slash) |
| Title / description | present on 150/150, one description each, no duplicate titles or descriptions within the sample |
| H1 | exactly one `<h1>` on 150/150 |
| Images | 556 `<img>` in sample, none lacking `alt`. 405 are decorative site logo SVGs with `alt=""` + `aria-hidden="true"`; 150 are the Meta noscript pixel (`alt=""`); 1 other. No content images with empty alt found in the sample |
| robots meta | `index, follow, max-image-preview:large` on all 150; no `X-Robots-Tag` headers |
| Crawler parity | Same 200/211,055 bytes for UA Googlebot, GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot (no UA-based blocking at the edge) |
| JSON-LD syntax | every block in 150 pages parses as JSON; no parse failures |

## 3. Schema.org

Types found in sample (counts of nodes): Organization 216 (109 pages x 2: one top-level plus nested provider references), WebSite 109, WebPage 100, BlogPosting 66, Blog 68 (referenced), Service 56, BreadcrumbList 41, ItemPage 6, ItemList 2, WebApplication 1, SoftwareApplication 1, CollectionPage 1, ContactPage 1, OfferCatalog 1, Offer 5.

Verified:
- `@id` scheme is consistent: `https://wecare.digital/#organization` and `#website` are identical on all 109 pages that carry them and the `publisher`/`isPartOf` references resolve. Page-level ids use `<url>#webpage` / `#service` / `#article`. No `@id` collides with different content, except the `/hilos/` root-scoped `#service` (M3).
- No `aggregateRating`, `review`, `ratingValue`, `reviewCount`, or `Product` anywhere in the sample. The only price is `Offer.price "0"` / `INR` on the Nano Climate WebApplication, consistent with `isAccessibleForFree: true`. **No fabricated-looking ratings or prices found.**
- Organization data (address Kolkata 700012, phone `+91-9330994400`, `one@wecare.digital`) also appears in visible text on `/contact/`. Geo coordinates are consistent with Kolkata. [V that they match site text; not independently verified as true]
- BlogPosting has headline, dates, author (Organization "Anew by WECARE.DIGITAL"), publisher by `@id`, and an image reference. Author as an Organization is allowed.

Schema validity vs rich-result eligibility (important distinction):
- All of the above is **syntactically valid JSON-LD** and uses real schema.org types [V for syntax, I for vocabulary conformance: I did not run the Schema.org validator or Google's Rich Results Test, which need a browser/API].
- **Google rich results**: Organization (logo/knowledge panel signals), BreadcrumbList (41 `/elsewhere/` pages) and BlogPosting (Article) are the types Google can use. Google currently does not offer rich results for `Service`, `WebPage`, `ItemPage`, `WebApplication`/`SoftwareApplication` without rating/offer data in a qualifying form, or `Blog`. The sitelinks searchbox (`WebSite` + `SearchAction`) was retired and none is emitted. So most nodes are semantic markup for understanding, not rich-result eligible. Article rich-result enhancements are optional and not guaranteed. Eligibility is decided by Google's systems; none of this can be confirmed without Search Console / the Rich Results Test.
- The `Offer` nodes in Hilos `OfferCatalog` have no price, so they do not qualify for any merchant/product feature and are not claiming one.

## 4. AI-search readiness

- `robots.txt` has only the wildcard group, so GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended, CCBot, etc. are all allowed by default (no specific block or allow). [V] Edge serves identical content to those UAs. [V]
- `/llms.txt` and `/llms-full.txt` return 404 (`text/html`). Optional, not a ranking standard; none of the major search engines document using it. [V]
- Content is server-rendered static export (full HTML includes headings and body text, ~200 KB home), so non-JS crawlers see content. [V for home and sampled pages]
- Decision for owner: if you want to opt out of training but stay in AI search, add explicit `GPTBot`/`Google-Extended`/`CCBot` Disallow groups and keep `OAI-SearchBot` allowed. Not applied here.

## 5. Recommended tracking ownership (proposal, nothing changed)

Principle: one initialiser per vendor pixel; consent gating in one place; GTM owns marketing tags, source owns what needs app data or must run before/without GTM.

| Item | Today (verified) | Recommended owner | Why / action |
|---|---|---|---|
| Consent Mode v2 defaults | Source (`_document.tsx`, before GTM) | **Source** | Must be synchronous before any tag. Keep. |
| Consent updates (banner/CMP) | Missing | **Source** (CMP component calling `gtag('consent','update')` and gating Meta/OpenAI) | Needed to make H1/H2 resolvable. Product decision. |
| GTM container loader `GTM-TXZ8JT78` | Source, deferred | **Source** | Keep one loader. |
| GA4 (G-6GW8JXKKT7 per comments) | Paused/absent in v14 | **GTM** (single GA4 config tag, consent-aware) | Reinstate in a workspace after owner confirms the property; never also in source. Update stale comments. |
| Google Ads `AW-18396505964` | GTM tag 3 | **GTM** | Keep; fires only after consent update. |
| Meta Pixel `3411484995761247` | Source (`fbq` init + PageView + noscript) | **GTM** (consent-gated) for base + PageView; **source** for commerce events via `metaPixel.ts` (needs retailer ids) | Move base init into GTM only together with the consent gate; avoid double init during overlap (stub already guards `if(f.fbq)return`). |
| Meta CAPI dataset `4554612361454941` | Server | **Server** | Never in browser. Dedupe by event id. |
| OpenAI pixel `SeJnm9pfoyex1LyNkDzsbM` | Source init (once) | **One owner**: choose source *or* GTM, not both | Per the migration doc, GTM-owned is the plan; either is fine if single. Keep `openaiPixel.ts` `measure` calls (they only call `window.oaiq`). |
| OpenAI pixel `RQbAvk8osPsNoQvWJBtJWE` | GTM tag 36 init + `page_viewed` | **Owner decision** in OpenAI Ads Manager: keep as the only pixel, or drop | Two active pixels need justification (H3). |
| OpenAI `page_viewed` | GTM tag 36 | **GTM** (same owner as the pixel init) | Keep with the initialiser so removal of one cannot orphan the other. |
| OpenAI commerce events (`contents_viewed`, `items_added`, `order_created`) | Source (`openaiPixel.ts`) | **Source** | Need cart/order data. Event id `purchase:<attemptId>` matches server CAPI. |
| OpenAI CAPI key | Server secret | **Server** | Never browser. |
| Search-console verification | env tokens, `public/google907ae7b9233a31c5.html` | **Source** | Unchanged. |

## 6. Suggested follow-ups (not done, need owner approval)

1. Decide the consent approach (H1/H2); until then Meta/OpenAI remain ungated by owner decision.
2. Confirm in OpenAI Ads Manager whether both pixels are required (H3); refresh `OPENAI-TRACKING-MIGRATION.md` to container v14 reality.
3. Reinstate GA4 in a GTM workspace, preview in Tag Assistant, publish only with explicit approval.
4. Add `og:image` and Organization/WebSite nodes to `/elsewhere/` templates (M1).
5. Review `/hilos/` Service graph (M3), Nano Climate category (L5).
6. Optional: `llms.txt`, explicit AI-crawler groups, HSTS preload, COOP/CORP.

## 7. Verified vs inferred summary

- Verified by command: all counts and quotes above in sections 1-4, DNS result for `www`, header set, container v14 tag types and active/paused states, absence of `G-` id in container JS, HTML ordering of consent vs tags.
- Inferred: that GA4/Ads send no data in practice (needs a browser run), scale extrapolation beyond the 150-URL sample, which OpenAI pixel receives `measure` events, Google's rich-result decisions, legal exposure.
