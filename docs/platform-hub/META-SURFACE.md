# Meta read surface (platform hub)

Code: `amplify/functions/integrations/platform-hub/ph_meta.py`. Credential: `wecare/meta-system-user-token` (`access_token`, `app_secret`; every call carries `appsecret_proof`). Graph v21.0. All tools are READ risk; no mutation exists in this module.

Live observations on 2026-12-24 (system user, SYSTEM_USER token, no expiry, 33 scopes, app 2238810740192680):

| Area | Tool(s) | Live result |
|---|---|---|
| Token | `meta_permissions` | valid, 33 scopes, granular scopes list 0 target ids each |
| Portfolio | `meta_businesses`, `meta_business_assets` | `me/businesses` returns 0 for a system user; 2 portfolios are found through its ad accounts. Portfolio 382642103987922 lists 3 owned + 1 client ad account, 1 Page, 2 owned + 2 client WABAs, 1 catalog, 7 pixels, 1 Instagram account. Portfolio 125951953587391 lists 2 client WABAs and nothing else (its Instagram edge returns code 10) |
| Ads | `meta_list_ad_accounts`, `meta_ads_list`, `meta_insights`, `meta_ctwa_ads` | reads return HTTP 200 on all ad accounts. The checked ad account has 0 campaigns, ad sets, ads and 0 insight rows for 30 days, 5 creatives. Click-to-WhatsApp matching is therefore untested against real ads |
| Pages | `meta_page_info`, `meta_page_posts` | BLOCKED: Graph code 10 for Page 1432612336599115. The Page is owned by the portfolio but not assigned to the system user, so no page-scoped access exists |
| Instagram | `meta_instagram_account`, `_media`, `_insights` | account, 1 media item, `reach` total all return 200 |
| WhatsApp | `meta_waba_overview`, `_phone_numbers`, `_templates`, `_flows` | 4 WABAs readable. Main WABA: review APPROVED, verified, can_send_message AVAILABLE, Marketing Messages Lite ONBOARDED, 1 phone CONNECTED/GREEN with calling status ENABLED, 14 templates (13 UTILITY + 1 AUTHENTICATION, all APPROVED), 25 flows (23 DRAFT, 2 DEPRECATED) |
| Catalog | `meta_catalog_feeds`, `meta_catalog_diagnostics` | 1 catalog, 1 product, 0 feeds, 0 diagnostics |
| Pixel / CAPI | `meta_pixel_stats`, `meta_pixel_diagnostics` | 7 pixels. Stats return 0 rows (no events in range). `da_checks` returns 2 checks, both passed. Last fire for WECARE_DATASET_PX: 2026-10-09 |

Not available through a Graph read, so not built:

- Embedded Signup configuration: no read endpoint (`whatsapp_business_embedded_signup_config` is not an App field; app `subscriptions` needs an app access token). Check it in the App Dashboard (WhatsApp > Embedded Signup / Facebook Login for Business configuration).
- Server-event diagnostics edge `server_events_diagnostics` does not exist in v21.0; `da_checks` and `stats?aggregation=event_source` are used instead.
- Marketing Messages Lite eligibility beyond `marketing_messages_lite_api_status` on the WABA.
- Server-side filtering of ad sets by `destination_type` (Graph rejects it), so `meta_ctwa_ads` filters client-side over the first 100 ads.

Never requested: Page or user access tokens, `sip` calling credentials, template bodies/components, flow JSON/assets, media downloads, Page inbox, conversations, comments, Instagram DMs.

## Design notes for mutations (not implemented; each would be a separate approval-gated tool)

| Capability | Risk | Required controls |
|---|---|---|
| Campaign/ad set/ad status or budget change | BUDGET | approval token bound to args, dry-run default (`validate_only` on Marketing API), idempotency key, per-account daily cap |
| Template create/delete, Flow publish | WRITE | approval, dry-run diff, no auto-submit for review |
| Catalog item/feed writes | WRITE | approval, batch `validate_only`, row cap |
| CAPI event send | WRITE | approval, `test_event_code` default, hashed PII only, dedupe `event_id` |
| WhatsApp send | out of scope | stays in the existing authorized staff paths |

## Implemented mutations and extra reads (`ph_meta_platform.py`)
Registered only with `extra_services`; write tools are listed only when `PLATFORM_HUB_WRITES` is enabled and always need the signed one-use approval. Every write defaults to `dry_run=true`. Ad accounts and WABAs must be in the allow-list (env `META_ALLOWED_AD_ACCOUNTS` / `META_ALLOWED_WABAS`, secret fields, `wecare/meta/payments` waba_accounts); pixel, catalog, flow and phone ids are accepted only when discovered under an allow-listed account.
| Tool | Service id | Risk | Controls |
|---|---|---|---|
| `meta_campaign_set_status` | meta-ads | BUDGET | pause/resume one campaign of an allow-listed account, dry-run default, no-op when status already matches |
| `meta_capi_send_event` | meta-pixel-capi | WRITE | `consent=true` and unique `event_id` required, PII SHA-256 hashed after Meta normalisation, `test_event_code` supported, in-process event_id dedupe |
| `meta_wa_template_create` | whatsapp-business | WRITE | component validation, submitted for Meta review, no send tool |
| `meta_allowed_assets`, `meta_catalog_products`, `meta_wa_flow_preview`, `meta_wa_media_info` | meta-ads, meta-catalogs, whatsapp-business | READ | read tools ph_meta.py lacks; media is metadata only |

