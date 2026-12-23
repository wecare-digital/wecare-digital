# Provider authentication matrix

Evidence date: 2026-12-23 (UTC). Account 775261844268, us-east-1. All credentials are read from AWS Secrets Manager inside a local Python process (`scripts/audit/provider_read_tests.py`); nothing but status codes, counts, non-secret ids, permission names and expiry dates is printed or committed. Every call was a GET/list. No sends, writes, payments, or model generation calls were made.

Classification used: **verified** (observed in this run), **previously reported** (earlier docs/memory, not re-run), **inferred**, **unverified**, **missing**.

## Summary

| Provider | Registered | Configured | Credential available | Authenticated | Read tested | Write tested | Deployed | Operational |
|---|---|---|---|---|---|---|---|---|
| Meta WhatsApp (WABA1 `2094615664435155`, WABA2 `2513394156072604`) | yes (verified: both WABAs APPROVED, verified business) | yes (verified) | yes | **yes** (token valid, never expires) | yes | no | yes (calling, inbound, outbound, templates, waba-mgmt Lambdas match source) | **yes**: both phones CONNECTED, quality GREEN; 14 + 4 approved templates |
| Meta Ads / Marketing API | yes (2 ad accounts) | yes | yes (same system-user token) | **yes** | yes | no | yes (`wecare-marketing-ads` live == source) | **no**: 0 campaigns in both accounts; one account status 101 (closed) |
| Meta Pixel / Dataset (CAPI) | yes (3 pixels incl. dataset `4554612361454941`) | partial | yes (token) | yes (read) | yes (adspixels) | no | partial: razorpay-webhook role references the OpenAI secret, Meta CAPI send path not exercised | **unverified** (no event send tested) |
| Razorpay | yes (live mode) | yes | yes | **yes** | yes (payments, settlements) | no | yes (webhook, shipping-info, abandoned-checkout live == source) | yes (payments 5 rows, webhook log 12 rows); webhook secret **exposed** (see G-01) |
| OpenAI (API) | yes | yes | yes (`wecare/ai/openai`) | **yes** | yes (`/v1/models`: 95 models) | no | unverified which Lambda uses it live | **unverified** |
| OpenAI server-side conversions | n/a | role permits it | **missing**: `wecare/openai-conversions-api` does not exist | no | no | no | wired in webhook role only | **no** (verified) |
| Anthropic API | yes | yes | yes (`wecare/ai/anthropic`) | **yes** | yes (`/v1/models`: 16) | no | unverified | **unverified** |
| Amazon Bedrock | yes | yes | yes (SSO role) | yes | yes (131 foundation models, 110 inference profiles, 0 custom models, 0 guardrails) | no | yes (`wecare-dastavez-sonnet-Draft` has `bedrock:InvokeModel` on Claude Sonnet 4.6) | partial: Cost Explorer shows $0.01 of Sonnet 4.6 in 30 days (inferred: pilot use) |
| GitHub (Actions read token) | yes | yes (secret exists) | **missing** (token is intentionally empty) | n/a | unauthenticated repo read 200 | no | yes (release gate runs unauthenticated) | yes (see note) |
| Bing Webmaster | yes | yes | yes | **yes** (200) | yes (`GetUserSites`: 1 site) | no | unverified | partial: configured `site_url` not matched in returned site list (inferred format mismatch) |
| Sinch RCS | yes | partial | yes (`wecare/sinch/rcs`) | **no**: 401 from Conversation API (us, eu, br) with stored username/password via Basic | no | no | yes (`rcs-send`, `rcs-dlr` Lambdas exist) | **unverified**; `webhook_secret` **missing** (G-04) |
| Sinch SMS | yes | yes | yes (`wecare/sinch/sms`: appid, userId, pass) | unverified | not possible: only a send-style GET API exists, not called | no | yes (`sinch_sms.py` transport behind flags) | **unverified** |
| Plivo | yes | yes | yes (`wecare/plivo/api`) | **yes** (account GET 200, type `standard`) | yes | no | yes (`plivo-answer`) | unverified; auth token **exposed** in git history (G-02) |
| Amadeus Travel Builder | yes | yes | yes (raw string, `X-API-Key`) | **yes** | yes (one `reference-data/airlines` lookup, 200) | no | yes (`travel-flights`, `travel-activities`) | yes (inferred from routes and daily-cap code) |
| Google (Ads, Cloud, Maps, Search Console, GA4, GTM, OAuth MCP) | yes | yes | yes (`wecare/google/ads`, `google/cloud`, `google-maps`, `google/mcp-oauth`, `seo/google-oauth`) | not re-tested here | not re-tested | no | yes (`wecare-google-mcp` v2 live == source) | **previously reported**: MCP discovery, DCR and authorize verified 24 Dec; authenticated tool calls need an owner browser sign-in |
| AWS (SSO `wecare-admin`) | yes | yes | yes | **yes** (AdministratorAccess SSO role) | yes | no | n/a | yes |

"Write tested = no" everywhere is by design for this workstream.

## Meta (verified)

- Token: type SYSTEM_USER, `is_valid` true, `expires_at` never, `data_access_expires_at` none, app id `2238810740192680` (matches stored `app_id`). `debug_token` succeeded with the app access token built from `app_id|app_secret`. The stored `app_token` field does **not** work as an app token (HTTP 400) and should be treated as a different credential type or stale.
- `access_token` and `access_token_waba2` are the same value, as are `app_secret` and `app_secret_waba2` (compared in-process, not printed). The "WABA2" slots do not isolate anything.
- Every Graph call used `appsecret_proof` (HMAC-SHA256 of token with app secret).
- Granted scopes (33): ads_management, ads_read, business_management, catalog_management, facebook_branded_content_ads_brand, instagram_basic, instagram_branded_content_ads_brand, instagram_branded_content_brand, instagram_content_publish, instagram_manage_comments, instagram_manage_contents, instagram_manage_insights, instagram_manage_messages, instagram_shopping_tag_products, leads_retrieval, manage_app_solution, pages_manage_ads, pages_manage_engagement, pages_manage_metadata, pages_manage_posts, pages_messaging, pages_read_engagement, pages_read_user_content, pages_show_list, pages_utility_messaging, paid_marketing_messages, public_profile, publish_video, read_insights, threads_business_basic, whatsapp_business_manage_events, whatsapp_business_management, whatsapp_business_messaging.
- System user id `871324399114953`. `me/businesses` returned an empty list (the system user is not listed under a business via that edge); WABAs were read directly by id, both succeeded with the primary token.
- WABAs: both `account_review_status` APPROVED, `business_verification_status` verified, currency INR.

| WABA | Phone id | Display number | Verified name | Status | Quality | Name status | Templates (count, status) |
|---|---|---|---|---|---|---|---|
| 2094615664435155 | 1016149501586345 | +91 93309 94400 | WECARE.DIGITAL | CONNECTED | GREEN | APPROVED | 14 APPROVED |
| 2513394156072604 | 1055232054343117 | +91 99033 00044 | Manish Agarwal | CONNECTED | GREEN | APPROVED | 4 APPROVED |

`messaging_limit_tier` returned null for both phones on this API version: the field is **unverified**.

- Ad accounts: `act_506155527842845` (status 1, active, INR) and `act_684044933054252` (status 101, closed, INR). Campaigns: 0 and 0.
- Pixels / datasets (ids): `4554612361454941` and `3411484995761247` on both accounts, `1908313132836242` on the closed account only.

## Razorpay (verified)

`wecare/razorpay/api` (mode `live`, key id prefix `rzp_live`): `GET /v1/payments?count=1` 200 (1 item), `GET /v1/settlements?count=1` 200 (1 item). Webhook signing secret is a separate secret (`wecare/razorpay-webhook`) and its current value is in public git history: see `SECURITY-GAP-REGISTER.md` G-01. The Razorpay API key secret itself was not found in git history (verified by value match).

## AI providers (verified)

- OpenAI `GET /v1/models`: 200, 95 models. No inference call.
- Anthropic `GET /v1/models`: 200, 16 models. No inference call.
- Bedrock `ListFoundationModels`: 131 across 17 providers (Amazon, Anthropic, Cohere, DeepSeek, Google, Meta, MiniMax, Mistral AI, Moonshot AI, NVIDIA, OpenAI, Qwen, Stability AI, TwelveLabs, Writer, Z.AI, xAI). `ListInferenceProfiles`: 110. No model access check or invoke.
- `wecare/openai-conversions-api`: **missing** (verified: not in `list-secrets`). The webhook role `wecare-razorpay-webhook-role` already permits `GetSecretValue` on it, so creating the secret is the only remaining step on the AWS side. The OpenAI conversions log filters and alarms from stack `wecare-platform-hub-monitoring` exist.

## GitHub (verified; the 401 is explained)

`wecare/github/actions-read` holds JSON with keys `note` and `token`, and `token` is an empty string. This is the neutralised state recorded in memory (old PAT revoked, release gate runs unauthenticated). Authenticated call: not made (nothing to send). Unauthenticated `GET /repos/wecare-digital/wecare-digital`: 200, `private` false, default branch `wecare.digital`. So the earlier 401 came from the old revoked token and **does not reproduce**: the release gate is expected to log "unauthenticated" and continue. Risk left: the repository is public, so anything ever committed is world-readable (G-01, G-02).

## Bing (verified)

`GetUserSites` with the stored key: 200, 1 site returned. The `site_url` stored in the secret did not match the returned site string (exact or trailing-slash comparison): either a different property format or a different verified site (**inferred**, not investigated further to avoid printing site data).

## Sinch and Plivo

- Plivo `GET /v1/Account/{auth_id}/` with Basic auth: 200, account type `standard`. No number, call or message calls.
- Sinch RCS: Conversation API app GET returned 401 in all three regions with the stored `username`/`password` as Basic credentials. Sinch's Conversation API normally wants an access key id/secret or OAuth2 client credentials, so this is **unverified**, not proof the credential is dead. The same secret has no `webhook_secret`, so inbound delivery callbacks cannot be signature-verified.
- Sinch SMS: credential keys present (`appid`, `enterprise`, `oauth_host`, `pass`, `userId`); the only API in code is a send-style GET, so no safe read test exists. **Unverified**.

## Amadeus (verified, with a deviation)

The stored secret is a plain API key used as `X-API-Key`; there is no OAuth token endpoint in the code or the secret. One reference-data lookup (`GET /v1/reference-data/airlines?airlineCodes=AI`) returned 200 with 1 record. This is a metered API, so exactly one call was made.

## Caveats

- Secrets Manager `LastAccessedDate` is date-granular and this audit read every secret once (to list key names), so "last accessed" shows 2026-12-23 for all of them and cannot be used to find unused secrets today.
- Re-run with `AWS_PROFILE=wecare-admin python scripts/audit/provider_read_tests.py [--only meta,razorpay,...]`.
