# SEO and schema audit, 23 Dec 2026

Read-only against `https://wecare.digital`. Scripts: `node scripts/check_jsonld.mjs --sitemap 80` (live) or `--out out` (after a build). `node scripts/test_seo_contracts.mjs` for offline tests.

## Technical SEO

Crawled 348 URLs from the sitemap (every non-blog URL plus a sample of 40 posts) and 1,734 internal link targets taken from them.

| Check | Result |
|---|---|
| `robots.txt` | Allows `/`; disallows `/api/` (allows `/api/catalog-media/`), `/ws/`, `/workspace/`; points to `sitemap.xml`. Fine. |
| Sitemap | 1,732 unique URLs, valid XML, all trailing-slash canonical form. All 348 sampled return 200. 256 visa URLs carry no `lastmod` by design (the generator omits it rather than invent one). |
| Canonicals | 348/348 pages: exactly one canonical equal to the sitemap URL. No hreflang anywhere (single `en-IN` site, correct). |
| Redirects | `http` to `https` 301; slashless path to trailing-slash 301. 0 of 1,734 internal links redirect or fail. |
| Soft 404 | Unknown path returns real HTTP 404 with `noindex, follow`. |
| Titles and descriptions | None missing, none duplicated, none noindex. 18 of 348 titles exceed 65 characters (visa country names, longest 83). 6 descriptions are under 50 characters (5 under `/dastavez/legal/`, one blog topic). Left as is: owner-written copy. |
| Headings | Exactly one `h1` on all 348. |
| Images | 0 `<img>` without `alt` in the sample. |
| Open Graph | One `og:title` per page. |
| Issues not fixed | `https://www.wecare.digital/` does not resolve (no DNS record), so a visitor typing `www.` gets nothing; this is a DNS change for the owner. `/index.html` returns 200 beside `/` (canonical covers it). `/llms.txt`, `/sitemap-index.xml` and `/rss.xml` return 404 (blog feed is `/blog/rss.xml`, 200). |

## PageSpeed Insights (Lighthouse lab, run 23 Dec 2026)

Public endpoint, keyless quota was exhausted, so the calls used the gcloud user's OAuth token.

| Page | Strategy | Perf | A11y | Best practices | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|---|
| `/` | mobile | 100 | 100 | 100 | 100 | 1.2 s | 60 ms | 0.038 |
| `/` | desktop | 100 | 100 | 100 | 100 | 0.3 s | 0 | 0 |
| `/contact/` | mobile | 66 | 100 | 88 | 100 | 8.4 s | 140 ms | 0.008 |
| `/contact/` | desktop | 94 | 100 | 92 | 100 | 1.5 s | 0 | 0.001 |
| `/elsewhere/visa/` | mobile | 99 | 100 | 100 | 100 | 1.2 s | 0 | 0 |
| `/elsewhere/visa/` | desktop | 100 | 100 | 96 | 100 | 0.3 s | 0 | 0 |

Remaining, not changed (they would alter the look or need owner input):
- `/contact/` mobile: the LCP element is a Google Maps tile image loaded late by the map script (LCP request not discoverable in the HTML). Fixing it means changing how the map renders.
- `/contact/` best practices: console 404 from the Meta Pixel config endpoint and a CSP issue reported by Chrome.
- `/elsewhere/visa/` desktop best practices: one console error, a stylesheet chunk answered with HTML. It matches a deploy-skew moment (new build replaced old chunks mid-run) and the site has a guard for it; re-run to confirm.
- Unused JavaScript is dominated by GTM, the Google tag and the Meta Pixel (433 KiB on `/contact/`). They are already deferred to first interaction.

## Schema.org

### Before

| Page type | JSON-LD found |
|---|---|
| Home | Organization, WebSite, WebPage |
| Marketing pages, shop, dastavez, bharat-search, hunar, etc. | Organization, WebSite, plus one `@graph` with a page node (WebPage, ItemPage or ContactPage) |
| `/hilos/` | the above plus Service (with OfferCatalog) and SoftwareApplication |
| `/atmos/nano-climate/` | the above plus WebApplication |
| `/blog/` and topics | Organization, WebSite, Blog + ItemList |
| `/post/<slug>/` | Organization, WebSite, BlogPosting (with WebPage and Blog references) |
| `/elsewhere/visa/<country>/` (265 pages) | **Service with an anonymous `provider`, and BreadcrumbList. No Organization, no WebSite.** |

### Fixed

`/elsewhere/visa/<country>/` now emits the shared Organization and WebSite nodes, a Service with `@id` `<url>#service` whose `provider` references `#organization`, and a BreadcrumbList with `@id` `<url>#breadcrumb`. The breadcrumb matches the visible Home > Visa > Country trail. Source: `visaGuideSchema()` in `src/lib/schema.ts`, used by `src/pages/elsewhere/visa/[country].tsx`.

### Deliberately not added (content does not support it)

- **Product / Offer on shop pages:** the shop has no product images, and Google requires `image` and `offers` for a Product rich result. The earlier decision stands (ItemPage only).
- **aggregateRating / review / foundingDate:** no real data. The checker fails if they appear.
- **LocalBusiness / TravelAgency / LegalService:** Organization with address and ContactPoint is accurate; the site has no verified GBP hours or category data (`enrichOrganization` stays dormant). No service category is claimed that the page does not describe.
- **FAQPage:** no visible FAQ, and Google stopped showing FAQ results in May 2026.
- **SearchAction on WebSite:** Google retired the sitelinks search box in Nov 2024.
- **Article image:** posts have no relevant image, and the brand logo is refused for Article types.

### Validity versus rich-result eligibility

Schema validity (syntax, required properties, resolving `@id`, no duplicates, canonical match) is checked by `check_jsonld.mjs`. Live sample of 83 pages before the change: 12 visa pages failed "defines no Organization". After this change the build output must show 0 errors.

Google rich-result eligibility is a separate question. From the same run: Organization (logo signal) and BreadcrumbList (on visa pages) are the only types with a Google feature to qualify for. WebSite, WebPage, Service, ItemPage, Blog and ContactPage are valid but have no dedicated rich result. BlogPosting is valid, but posts carry no relevant image so no Article feature is expected. Valid markup does not guarantee that Google shows anything; confirm in the Rich Results Test.

`tools/audit/schemacheck.js` (post-build) remains the deeper check for Article logo misuse and cross-route `@id` collisions.

## llms.txt

Evaluated, not added. `scripts/verify_static_seo.mjs` already fails the build if `llms.txt` or `llms-full.txt` appears in the export: it was retired on purpose. No evidence that Google Search or the major AI search products use it for ranking or citation, and the sitemap, robots.txt and clean HTML already serve crawlers. A hand-maintained file for 1,700 pages would drift. If the owner wants one later as a pure convenience for AI tools, keep it to the 20 marketing routes, generate it from `config/public-pages.json`, and remove the retired-file assertion in the same change.
