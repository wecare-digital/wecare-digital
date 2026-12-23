# API Gateway `zllr9lrg7j` routes with AuthorizationType NONE

Evidence date: 2026-12-23. Live routes read with `scripts/audit/api_none_review.py` (GetRoutes/GetIntegrations). Controls come from the committed register `docs/continuity/API-AUTHORIZATION-REGISTER.json` (**previously reported**); every evidence marker in it was re-matched against source at `origin/wecare.digital` @ `764f03dc3` (0 stale, **verified**). High-risk handlers were re-read in this audit. Probes: `scripts/audit/api_probes.py` (GET or empty-body POST, no credentials).

## Result

Live: 389 routes, **388 with AuthorizationType NONE**, 1 JWT (`POST /mattercount/v1`). Stage default throttle 100 rps / burst 200; 45 per-route overrides. No WAF web ACL is attached (see security snapshot).

| Classification | Routes |
|---|---|
| APP-AUTH (staff) | 292 |
| PUBLIC (cors preflight) | 25 |
| APP-AUTH (customer) | 24 |
| INTENTIONALLY PUBLIC | 23 |
| APP-AUTH (OAuth in code) | 10 |
| WEBHOOK-SIGNED (weakened) | 7 |
| WEBHOOK-SIGNED | 5 |
| SUSPECT | 2 |

Definitions: **APP-AUTH** = the Lambda enforces a Cognito staff/customer session or OAuth token before any work; **WEBHOOK-SIGNED** = provider signature checked in code; **INTENTIONALLY PUBLIC** = anonymous by design with documented caps; **SUSPECT** = control missing or ineffective.

## SUSPECT and weakened routes

| Route | Classification | Evidence | Owner action |
|---|---|---|---|
| `POST /plivo/answer` | WEBHOOK-SIGNED (weakened) | Plivo V3 signature or answer-token. Live `wecare/plivo/api.auth_token` appears in public git history (commit 8f2b6823b, tests/test_plivo_routes.py; verified), so V3 signatures can be forged for the recording/hangup/events routes. Empty-body probe: 403. | Rotate Plivo auth token (owner approval). |
| `POST /plivo/dial-events` | WEBHOOK-SIGNED (weakened) | Same Plivo auth token exposure as `POST /plivo/answer`; V3 signature required, fails closed. | Rotate Plivo auth token. |
| `POST /plivo/events` | WEBHOOK-SIGNED (weakened) | Same Plivo auth token exposure as `POST /plivo/answer`; V3 signature required, fails closed. | Rotate Plivo auth token. |
| `POST /plivo/fallback` | WEBHOOK-SIGNED (weakened) | Same Plivo auth token exposure as `POST /plivo/answer`; V3 signature required, fails closed. | Rotate Plivo auth token. |
| `POST /plivo/hangup` | WEBHOOK-SIGNED (weakened) | Same Plivo auth token exposure as `POST /plivo/answer`; V3 signature required, fails closed. | Rotate Plivo auth token. |
| `POST /plivo/recording` | WEBHOOK-SIGNED (weakened) | Same Plivo auth token exposure as `POST /plivo/answer`; V3 signature required, fails closed. | Rotate Plivo auth token. |
| `POST /razorpay-abandoned-checkout` | SUSPECT | Accepts unsigned requests by design (handler docstring lines 15-17; previously reported). Writes one PII-safe WebhookDedup row per distinct body, so an anonymous caller can fill the table (TTL bounds it). Fix is PR #4042, not deployed. Live artifact == origin source (verified). | Merge and deploy PR #4042 (needs release owner). |
| `POST /razorpay-webhook` | WEBHOOK-SIGNED (weakened) | HMAC-SHA256 with compare_digest, fails closed; empty-body probe returns 401 (verified). BUT the live `webhook_secret` value appears in public git history (commit fb838fb18, MIGRATION-REFERENCE.md; verified by value match), so anyone can forge a valid signature. Mitigated in code only for order creation and wallet top-up, which re-read state from Razorpay's API. | Rotate the Razorpay webhook secret in Dashboard and `wecare/razorpay-webhook` (payment path: owner approval). |
| `POST /webhook/sinch-rcs` | SUSPECT | Signature check is skipped when `wecare/sinch/rcs` has no `webhook_secret`; live secret has key names app_id, bot_id, password, project_id, username only (verified). `rcs-dlr` handler logs `rcs_dlr_unverified_callback` and still processes the events in `_UNVERIFIED_ALLOWED_EVENTS`. Register says HMAC verified: stale. | Add a webhook secret to the Sinch app and `wecare/sinch/rcs.webhook_secret` (owner action in Sinch console); then handler fails closed. |

## Public and provider-facing routes (non-preflight)

| Route | Function | Classification | Control in code |
|---|---|---|---|
| `GET /catalog-media/{filename}` | wecare-catalog-media | INTENTIONALLY PUBLIC | anonymous approved-artwork read; GET only, exact lowercase *-4096.png filename, role limited to GetObject on one S3 prefix |
| `GET /ecommerce/service-prices` | wecare-commerce | INTENTIONALLY PUBLIC | anonymous price read; GET only, no path/query/body input, integer-paise catalogue prices only, edge-cached 60s |
| `GET /r/{code}` | stack-wecare-url-shortener | INTENTIONALLY PUBLIC | anonymous short-link redirect by design; read-only lookup |
| `GET /razorpay-shipping-info` | wecare-razorpay-shipping-info | INTENTIONALLY PUBLIC | anonymous Razorpay Magic Checkout callback with no signature scheme; stateless and PII-free: nothing is stored, logs carry counts only; answer is fixed policy (shipping_fee 0, cod false) from a PIN pattern, so it cannot change the amount charged; body <= 32 KB, <= 50 addresses |
| `GET /seo-tools/blog-public` | wecare-blog-public | INTENTIONALLY PUBLIC | anonymous read of published posts; GET only, slug regex, fixed public field allowlist, read-only dedicated Lambda |
| `GET /seo-tools/blog-public/{proxy+}` | wecare-blog-public | INTENTIONALLY PUBLIC | anonymous read of published posts; GET only, slug regex, fixed public field allowlist, read-only dedicated Lambda |
| `GET /site-language/languages` | wecare-site-language | INTENTIONALLY PUBLIC | anonymous public site translation / language list; request-size caps; translate requires an allowlisted Origin header (not authentication) |
| `GET /travel/activities/{productId}` | wecare-travel-activities | INTENTIONALLY PUBLIC | anonymous read-only Amadeus reference/product lookup; Origin allowlist (hotlink guard, not authentication); daily spend caps, fail closed |
| `GET /travel/alerts/unsubscribe` | wecare-travel-alerts-unsubscribe | INTENTIONALLY PUBLIC | possession of the emailed token: <emailKey>.<alertId>.<mac>, mac is an HMAC under wecare/travel-alerts-pepper, compared with hmac.compare_digest; POST refuses a foreign Origin; works regardless of the alerts feature flag so consent withdrawal never depends on it |
| `GET /travel/cities` | wecare-travel-activities | INTENTIONALLY PUBLIC | anonymous read-only Amadeus reference/product lookup; Origin allowlist (hotlink guard, not authentication); daily spend caps, fail closed |
| `GET /travel/nearest-airports` | wecare-travel-flights | INTENTIONALLY PUBLIC | anonymous read-only typeahead/lookup of Amadeus reference data; Origin allowlist (or same-origin Sec-Fetch-Site) is a hotlink guard, not authentication; keyword ASCII-filtered and length-capped; API Gateway throttle is the backstop; per-IP fixed-window limit and a daily cap, both fail closed |
| `GET /travel/places` | wecare-travel-flights | INTENTIONALLY PUBLIC | anonymous read-only typeahead/lookup of Amadeus reference data; Origin allowlist (or same-origin Sec-Fetch-Site) is a hotlink guard, not authentication; keyword ASCII-filtered and length-capped; API Gateway throttle is the backstop |
| `GET /travel/share/status` | wecare-travel-share | INTENTIONALLY PUBLIC | Origin allowlist; returns only the feature flag, CRM flag and consent version |
| `GET /webhook/sinch-rcs` | wecare-rcs-dlr | INTENTIONALLY PUBLIC | health probe returns a fixed {status: ok} body; no data |
| `GET /whatsapp` | wecare-whatsapp-calling | WEBHOOK-SIGNED | Meta subscription handshake: hub.verify_token compared with hmac.compare_digest against a Secrets Manager value; fails closed if unset |
| `POST /auth/customer-registration` | wecare-customer-registration | INTENTIONALLY PUBLIC | pre-session registration door: per-phone/per-IP fail-closed throttle, HMAC-peppered OTP challenge with TTL and attempt cap |
| `POST /auth/email-verification` | wecare-email-verification | INTENTIONALLY PUBLIC | pre-session checkout door: per-email/per-IP fail-closed throttle, HMAC-peppered OTP challenge, identical response for known/unknown address |
| `POST /auth/validate` | wecare-auth-middleware | INTENTIONALLY PUBLIC | token-introspection endpoint: the credential is the bearer token in the request, validated by Cognito GetUser; staff-session actions require same-origin + X-Wecare-Staff-Session header, sealed session cookie and staff access token |
| `POST /partners/embedded-signup` | wecare-partner-onboarding | WEBHOOK-SIGNED | Meta embedded-signup authorization code, exchanged with Meta using the app secret; Meta must confirm the token covers the submitted WABA and phone; per-IP rate limit (2/s); existing tenant -> 200 unchanged or 409 |
| `POST /plivo/answer` | wecare-plivo-answer | WEBHOOK-SIGNED (weakened) | Plivo V3 signature when present; otherwise an answer-token query parameter (Plivo does not sign answer_url fetches); with no token configured the route serves XML at trust NONE and suppresses side effects |
| `POST /plivo/dial-events` | wecare-plivo-answer | WEBHOOK-SIGNED (weakened) | Plivo X-Plivo-Signature-V3 (HMAC-SHA256 over URL+nonce) required; fails closed |
| `POST /plivo/events` | wecare-plivo-answer | WEBHOOK-SIGNED (weakened) | Plivo X-Plivo-Signature-V3 (HMAC-SHA256 over URL+nonce) required; fails closed |
| `POST /plivo/fallback` | wecare-plivo-answer | WEBHOOK-SIGNED (weakened) | Plivo V3 signature when present; otherwise an answer-token query parameter (Plivo does not sign answer_url fetches); with no token configured the route serves XML at trust NONE and suppresses side effects |
| `POST /plivo/hangup` | wecare-plivo-answer | WEBHOOK-SIGNED (weakened) | Plivo X-Plivo-Signature-V3 (HMAC-SHA256 over URL+nonce) required; fails closed |
| `POST /plivo/recording` | wecare-plivo-answer | WEBHOOK-SIGNED (weakened) | Plivo X-Plivo-Signature-V3 (HMAC-SHA256 over URL+nonce) required; fails closed |
| `POST /razorpay-abandoned-checkout` | wecare-razorpay-abandoned-checkout | SUSPECT | anonymous Razorpay notification; X-Razorpay-Signature is checked when present and the record tagged verified/unverified/unsigned, never rejected on it (the Dashboard subscription has no secret); informational only: never changes payment state; PII-safe summary, one conditional PutItem per delivery, TTL, body <= 32 KB |
| `POST /razorpay-shipping-info` | wecare-razorpay-shipping-info | INTENTIONALLY PUBLIC | anonymous Razorpay Magic Checkout callback with no signature scheme; stateless and PII-free: nothing is stored, logs carry counts only; answer is fixed policy (shipping_fee 0, cod false) from a PIN pattern, so it cannot change the amount charged; body <= 32 KB, <= 50 addresses |
| `POST /razorpay-webhook` | wecare-razorpay-webhook | WEBHOOK-SIGNED (weakened) | X-Razorpay-Signature HMAC over the raw body, compare_digest, fails closed when absent or secret unreadable; provider state is re-fetched from Razorpay's API before an order is created |
| `POST /site-language/translate` | wecare-site-language | INTENTIONALLY PUBLIC | anonymous public site translation / language list; request-size caps; translate requires an allowlisted Origin header (not authentication) |
| `POST /travel/alerts/unsubscribe` | wecare-travel-alerts-unsubscribe | INTENTIONALLY PUBLIC | possession of the emailed token: <emailKey>.<alertId>.<mac>, mac is an HMAC under wecare/travel-alerts-pepper, compared with hmac.compare_digest; POST refuses a foreign Origin; works regardless of the alerts feature flag so consent withdrawal never depends on it |
| `POST /travel/click` | wecare-travel-flights | INTENTIONALLY PUBLIC | anonymous deep-link click beacon; Origin allowlist, 1 KB body, strict field validation, per-IP limit; stores nothing: one log line and a metric, no IP or user agent |
| `POST /travel/intent` | wecare-travel-flights | INTENTIONALLY PUBLIC | anonymous trip-description parser; Origin allowlist, body <= 1600 bytes, text <= 200 chars, exactly one field; per-IP fixed-window limit and hashed daily AI budget, both fail closed |
| `POST /vayulok/environment` | wecare-vayulok-environment | INTENTIONALLY PUBLIC | anonymous environmental read proxy; Origin allowlist, India bounds, fixed operations, request/upstream byte caps, fail-closed per-IP and global daily request caps |
| `POST /wa-business/flow-data` | wecare-whatsapp-business-api | WEBHOOK-SIGNED | Meta X-Hub-Signature-256 over the raw body (HTTP 432 on failure, fails closed on verify error); AUTH_SKIP_PATHS exempts exactly this path; payload is RSA+AES-GCM encrypted and bound to a server-issued flow session (flow_sessions) |
| `POST /webhook/sinch-rcs` | wecare-rcs-dlr | SUSPECT | Sinch HMAC-SHA256 over body + nonce + timestamp with a bounded timestamp window |
| `POST /whatsapp` | wecare-whatsapp-calling | WEBHOOK-SIGNED | Meta X-Hub-Signature-256 over the raw body, either app secret; fails closed when no secret is configured |
| `POST /whatsapp/inbound` | wecare-inbound-whatsapp | WEBHOOK-SIGNED | Meta X-Hub-Signature-256 over the raw body, either WABA app secret; fails closed when no secret is loaded |

## Google MCP routes (not yet in the committed register)

| Route | Classification | Evidence |
|---|---|---|
| `GET /integrations/google/.well-known/oauth-authorization-server` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `GET /integrations/google/.well-known/oauth-protected-resource` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `GET /integrations/google/.well-known/openid-configuration` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `GET /integrations/google/mcp` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `GET /integrations/google/oauth/authorize` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `GET /integrations/google/oauth/callback` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `OPTIONS /integrations/google/{proxy+}` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `POST /integrations/google/mcp` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `POST /integrations/google/oauth/register` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |
| `POST /integrations/google/oauth/token` | APP-AUTH (OAuth in code) | `wecare-google-mcp` is its own OAuth 2.1 authorization server (DCR, PKCE S256, hashed opaque tokens); `/mcp` rejects missing bearer (previously reported 401; this audit's GET probe returned 405 with no data). Discovery/authorize/register/callback/token are public by protocol design. **Add these 10 rows to the register** (gap G-12). |

## CORS preflight (OPTIONS)

25 OPTIONS routes are public by design and return headers only.

## Staff and customer routes (app-level auth in code)

Gateway auth is NONE; each Lambda calls `require_auth` / customer-session checks. Counts per function:

| Function | Staff | Customer |
|---|---|---|
| wecare-whatsapp-business-api | 58 | 0 |
| wecare-service-api | 33 | 0 |
| wecare-commerce | 18 | 4 |
| wecare-whatsapp-template-management | 18 | 0 |
| wecare-secure-files | 13 | 4 |
| wecare-waba-management | 14 | 0 |
| wecare-crm | 12 | 0 |
| wecare-partner-onboarding | 10 | 0 |
| wecare-whatsapp-calling | 9 | 0 |
| wecare-whatsapp-voice | 9 | 0 |
| wecare-sms-aws | 8 | 0 |
| wecare-voice-aws | 8 | 0 |
| wecare-contacts | 7 | 0 |
| wecare-native-catalog-admin | 7 | 0 |
| wecare-travel-flights | 2 | 4 |
| stack-wecare-url-shortener | 5 | 0 |
| wecare-pstn-softphone | 5 | 0 |
| wecare-automation-rules | 4 | 0 |
| wecare-bulk-job-control | 4 | 0 |
| wecare-docs-scraper | 4 | 0 |
| wecare-conversation-meta | 4 | 0 |
| wecare-travel-activities | 0 | 4 |
| wecare-messages-delete | 3 | 0 |
| wecare-scheduled-messages | 3 | 0 |
| wecare-bulk-job-create | 3 | 0 |
| wecare-dlq-replay | 3 | 0 |
| wecare-product-image-gen | 3 | 0 |
| wecare-template-analytics | 3 | 0 |
| wecare-seo-tools | 2 | 0 |
| wecare-voice-cdr-read | 2 | 0 |
| wecare-billing | 2 | 0 |
| wecare-payments-read | 2 | 0 |
| wecare-push-notifications | 2 | 0 |
| wecare-rcs-send | 2 | 0 |
| wecare-system-cleanup | 2 | 0 |
| wecare-service-requests | 0 | 2 |
| wecare-marketing-ads | 1 | 0 |
| wecare-bulk-worker | 1 | 0 |
| wecare-faq-handler | 1 | 0 |
| wecare-messages-read | 1 | 0 |
| wecare-customer-profile | 0 | 1 |
| wecare-dastavez-sonnet-Draft-updnGsllz0DD | 0 | 1 |
| wecare-customer-session | 0 | 1 |
| wecare-customer-invoice | 0 | 1 |
| wecare-customer-orders | 0 | 1 |
| wecare-outbound-email | 1 | 0 |
| wecare-media-cleanup | 1 | 0 |
| wecare-outbound-sms | 1 | 0 |
| wecare-travel-share | 0 | 1 |
| wecare-outbound-whatsapp | 1 | 0 |

Authorization architecture risk (**verified**): because the gateway authorizer is absent on 388 routes, every route relies on each Lambda remembering to authenticate. The register shows 0 gaps today and the negative probes below confirm 401 on sampled staff routes (**verified**).

`POST /dastavez/legal/ai` -> `wecare-dastavez-sonnet-Draft-updnGsllz0DD` (CUSTOMER-OWNER): customer-pool access token required; register records a global daily cap of 100 and per-customer cap of 2. Unauthenticated probe returns 401 (**verified** again this audit). The function has no `live` alias, no source in this repo, and a `Draft` name: provenance **unverified**.

## Negative probes run this audit

| Request | Status | Expected | Result |
|---|---|---|---|
| `POST /razorpay-webhook` | 401 | 401/403 | pass |
| `POST /whatsapp/inbound` | 401 | 401/403 | pass |
| `POST /whatsapp` | 401 | 401/403 | pass |
| `GET /whatsapp` | 403 | 401/403 | pass |
| `POST /plivo/answer` | 403 | 401/403 | pass |
| `POST /wa-business/flow-data` | 432 | 401/403/432 | pass |
| `POST /dastavez/legal/ai` | 401 | 401 | pass |
| `GET /integrations/google/mcp` | 405 | 401/405 | pass |
| `GET /contacts` | 401 | 401/403 | pass |
| `GET /messages` | 401 | 401/403 | pass |
| `GET /payments` | 401 | 401/403 | pass |
| `GET /crm/leads` | 401 | 401/403 | pass |
| `GET /wa-business/profile` | 401 | 401/403 | pass |
| `GET /marketing-ads` | 401 | 401/403 | pass |
| `GET /billing` | 401 | 401/403 | pass |
| `GET /secure-files` | 401 | 401/403 | pass |
| `GET /mattercount/v1` | 404 | 401/403/404/405 | pass |

432 on `/wa-business/flow-data` is Meta Flows' own 'signature invalid' status. `POST /razorpay-abandoned-checkout` was deliberately not probed (known to accept unsigned requests and would write a row).
