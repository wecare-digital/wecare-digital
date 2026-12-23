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
| OpenAI server-side conversions | n/a | role permits it | **missing**: `wecare/openai-conversions-api` does not exist and no other secret holds an Ads/conversions key (24 Dec re-check, key names of all 24 secrets) | no | no | no | wired in webhook role; sender code matches the official request shape | **no** (verified) |
| Anthropic API | yes | yes | yes (`wecare/ai/anthropic`) | **yes** | yes (`/v1/models`: 16) | no | unverified | **unverified** |
| Amazon Bedrock | yes | yes | yes (SSO role) | yes | yes (131 foundation models, 110 inference profiles, 0 custom models, 0 guardrails) | no | yes (`wecare-dastavez-sonnet-Draft` has `bedrock:InvokeModel` on Claude Sonnet 4.6) | partial: Cost Explorer shows $0.01 of Sonnet 4.6 in 30 days (inferred: pilot use) |
| GitHub (Actions read token) | yes | yes (secret exists) | **missing** (token is intentionally empty) | n/a | unauthenticated repo read 200 | no | yes (release gate runs unauthenticated) | yes (see note) |
| Bing Webmaster | yes | yes | yes | **yes** (200) | yes (`GetUserSites`: 1 site) | no | unverified | partial: configured `site_url` not matched in returned site list (inferred format mismatch) |
| Sinch RCS (India platform, `aclwhatsapp.com`) | yes | yes | yes (`wecare/sinch/rcs`) | **yes** (verified 24 Dec: Keycloak password grant 200; the 23 Dec 401 came from testing the wrong platform, see section below) | yes (list apps 200, get app 200, list templates 200) | no (no send made by this audit; 99 production sends in 7 days) | yes (`rcs-send`, `rcs-dlr`) | **yes**: 99 sends / 99 successes / 0 failures, last 2026-12-23 13:18 UTC; `webhook_secret` **missing** (G-04): all 217 delivery callbacks processed unverified |
| Sinch SMS | yes | yes | yes (`wecare/sinch/sms`: appid, userId, pass) | unverified | not possible: only a send-style GET API exists, not called | no | yes (`sinch_sms.py` transport behind flags) | **unverified** |
| Plivo | yes | yes | yes (`wecare/plivo/api`) | **yes** (account GET 200, type `standard`) | yes | no | yes (`plivo-answer`) | unverified; auth token **exposed** in git history (G-02) |
| Amadeus Travel Builder | yes | yes | yes (raw string, `X-API-Key`) | **yes** | yes (one `reference-data/airlines` lookup, 200) | no | yes (`travel-flights`, `travel-activities`) | yes (inferred from routes and daily-cap code) |
| Google (Ads, Cloud, Maps, Search Console, GA4, GTM, OAuth MCP) | yes | yes | yes (`wecare/google/ads`, `google/cloud`, `google-maps`, `google/mcp-oauth`, `seo/google-oauth`) | not re-tested here | not re-tested | no | yes (`wecare-google-mcp` v2 live == source) | **WIF negative control verified 24 Dec** (SSO role rejected by both providers); **positive WIF exchange not yet run** (needs the self-test deployed, see section). Previously reported: MCP discovery, DCR and authorize verified 24 Dec; authenticated tool calls need an owner browser sign-in |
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
- Sinch RCS: superseded by the 24 Dec section below. The 23 Dec 401 was a test against the global Sinch hosts, which this credential is not for.
- Sinch SMS: credential keys present (`appid`, `enterprise`, `oauth_host`, `pass`, `userId`); the only API in code is a send-style GET, so no safe read test exists. **Unverified**.

## Sinch RCS re-test (24 Dec 2026, supersedes the 401 above)
**Verdict: RCS is working in production. The stored credential is the correct type for the platform the code uses. No new credential is needed.**
- Two different Sinch platforms exist. Official Sinch docs (https://developers.sinch.com/docs/conversation/api-reference/) say the global Conversation API (`{us,eu,br}.conversation.api.sinch.com`) takes an access **Key ID + Key Secret**, either as OAuth2 client credentials at `https://auth.sinch.com/oauth2/token` (production) or as Basic (testing only, heavily rate limited). The repo does not use that platform. `sinch_rcs.py` and `rcs-send/handler.py` use the Sinch India platform: Keycloak password grant at `https://auth.aclwhatsapp.com/realms/ipmessaging/protocol/openid-connect/token` (`client_id=ipmessaging-client`, `username`/`password` from `wecare/sinch/rcs`), then `Authorization: Bearer` on `https://convapi.aclwhatsapp.com/v1/projects/{project_id}/...` and `https://api.aclwhatsapp.com/access-api/v2/rcs/{username}/templates`. `username`/`password` are the India portal login, not an access key pair, so Basic against `*.conversation.api.sinch.com` and `auth.sinch.com` returning 401 is expected (re-confirmed: 401 in us, eu, br, and 401 at `auth.sinch.com` with the same values).
- Read-only tests with the stored values (statuses only): token grant 200; `GET /v1/projects/{project_id}/apps` 200; `GET .../apps/{app_id}` 200 (one RCS channel credential, processing mode DISPATCH); `GET /access-api/v2/rcs/{username}/templates` 200 (20 templates, all `approved`); `GET .../webhooks` 501 (not implemented on this platform); `GET /access-api/v2/rcs/{username}` and `/v1/rcs/{bot_id}` 404 (no such resource, not an auth failure). No message was sent.
- CloudWatch Logs Insights, last 7 days: `wecare-rcs-send` 257 invocations, 99 `RCS auth success`, 99 `rcs_send_request`, 99 `rcs_send_success`, 0 auth failures, 0 errors (97 `wecareivralert_v2`, 2 `smsalert_v2`); first success 2026-12-17 06:01 UTC, last 2026-12-23 13:18 UTC. `wecare-rcs-dlr`: 261 invocations, 217 delivery callbacks, all logged `rcs_dlr_unverified_callback` (no `webhook_secret`), 15 contacts marked unreachable.
- Remaining owner action is G-04, not the credential: generate and register the webhook secret (commands in `RCS-DLR-WEBHOOK-AUTH.md`). If the owner ever moves RCS to the global platform, the credential to create is an access key in the Sinch Build Dashboard (Settings > Access Keys): store `key_id` and `key_secret` with the project id of a project that has a Conversation API app in us/eu/br, and the sender code must be changed to OAuth2 client credentials at `auth.sinch.com`. That is not required today.

## OpenAI conversions credential (24 Dec 2026)
- `wecare/openai-conversions-api` is absent (also absent with `--include-planned-deletion`; no SSM parameter or Lambda env var named for it). Key names of all 24 secrets were checked for conversion/ads/pixel/OpenAI names. The only OpenAI-related secret is `wecare/ai/openai` with a single key `OPENAI_API_KEY`: that is the Platform API key, **not** an Ads credential, and was not copied. No usable Ads credential exists anywhere in the account.
- Official docs (https://developers.openai.com/ads/conversions-api): `POST https://bzr.openai.com/v1/events?pid=<PIXEL-ID>` with `Authorization: Bearer <API-KEY>`; the Pixel ID and the Conversions API key are provisioned in Ads Manager (Conversions tab), or through the Ads API conversion-setup endpoints for approved partners. So the required credential is an Ads Manager Conversions API key, a different credential from a Platform key.
- Code check: `lambda_utils/openai_capi.py` reads `wecare/openai-conversions-api` JSON `{"api_key": ...}`, posts `{"events":[...]}` to the documented URL with `pid=SeJnm9pfoyex1LyNkDzsbM` and a Bearer header, uses event type `order_created`, `action_source: web`, `source_url`, ms timestamp, `emails_sha256`/`phone_numbers_sha256` normalised as documented, and event id `purchase:<attemptId>` for dedupe with the Pixel. The shape matches the docs. `razorpay-webhook/handler.py` calls it best-effort after a verified capture. The webhook role already allows `GetSecretValue` on the secret. CloudWatch (7 days, `wecare-razorpay-webhook`): 0 `openai_capi_*` events and no captured-payment events, so no live evidence of the skip path either way.
- Owner action: create the key in Ads Manager and run the `create-secret` command in `OWNER-ACTIONS.md`; then `validate_only` probe via the hub.

## Google Workload Identity Federation (24 Dec 2026)
- Live state (read with the project-owner automation key, no changes): pool `wecare-platform-pool` has providers `aws-lambda` (condition `assertion.account=='775261844268' && attribute.aws_role=='wecare-google-mcp-role'`), `aws-prod` (condition `assertion.arn.startsWith('arn:aws:sts::775261844268:assumed-role/wecare-google-mcp-role/')`) and `github-actions`. The deployed Lambda env `GOOGLE_WIF_AUDIENCE` points at **`aws-lambda`**, not `aws-prod`; `aws-prod` is the redundant provider already listed for owner-approved deletion. `wecare-google-mcp@wecaredigitalbw` has `roles/iam.workloadIdentityUser` for `principalSet://.../attribute.aws_role/wecare-google-mcp-role` only. Project roles of that service account: aiplatform.viewer, bigquery.dataViewer, bigquery.jobUser, cloudasset.viewer, logging.viewer, mcp.toolUser, monitoring.viewer, run.viewer, serviceusage.serviceUsageConsumer, storage.objectViewer.
- Negative control (verified): the SSO administrator role's signed `GetCallerIdentity` exchanged at `sts.googleapis.com` against both `aws-lambda` and `aws-prod` returned HTTP 400 `unauthorized_client: The given credential is rejected by the attribute condition.` So the provider conditions bind to the Lambda role and nothing else.
- Positive control: **not yet run**. The role trust policy allows only `lambda.amazonaws.com`, so an operator cannot assume it. The deployed code (v4, 2026-12-23 18:16 UTC) has no health or WIF path: WIF is used only by write tools, which need `PLATFORM_HUB_WRITES=enabled` and a signed approval, and reads use the owner OAuth token. This PR adds `gm_wif.py`: an internal self-test reachable only by a direct `aws lambda invoke` with `{"action":"wif-selftest"}` (any event with `requestContext`, `routeKey`, `rawPath`, `headers`, `httpMethod`, `version` or `body` is refused, and API Gateway always sets `requestContext`). It does STS exchange, `generateAccessToken` with the `cloud-platform.read-only` scope, then GETs enabled services and BigQuery dataset ids, and returns only statuses, counts and names. It was not deployed: production deployment of this Lambda needs owner approval (platform-hub owner constraints).
- To run after merge and deploy: `aws lambda invoke --profile wecare-admin --region us-east-1 --function-name wecare-google-mcp --cli-binary-format raw-in-base64-out --payload '{"action":"wif-selftest"}' /tmp/wif.json && cat /tmp/wif.json`.

## Amadeus (verified, with a deviation)

The stored secret is a plain API key used as `X-API-Key`; there is no OAuth token endpoint in the code or the secret. One reference-data lookup (`GET /v1/reference-data/airlines?airlineCodes=AI`) returned 200 with 1 record. This is a metered API, so exactly one call was made.

## Caveats

- Secrets Manager `LastAccessedDate` is date-granular and this audit read every secret once (to list key names), so "last accessed" shows 2026-12-23 for all of them and cannot be used to find unused secrets today.
- Re-run with `AWS_PROFILE=wecare-admin python scripts/audit/provider_read_tests.py [--only meta,razorpay,...]`.
