# Provider authentication matrix (live, read-only)

Evidence: `python3 scripts/provider_auth_probe.py` run from the AWS shell (profile `wecare-admin`, account 775261844268), 24 Dec 2026. GET requests only; no secret value printed or stored. "Authenticated" means a live call returned 2xx. This is not deployment or operational status.

| Provider | Credential available | Authenticated | Read tested | Write tested | Notes |
|---|---|---|---|---|---|
| WhatsApp Business (WABA 2513394156072604) | yes (`wecare/meta-system-user-token`) | yes | account (review APPROVED, business verified), 1 phone number (CLOUD_API, quality GREEN), first page of templates (4 APPROVED), webhook subscribed apps (2) | no | Phone `code_verification_status` is `EXPIRED`; sending still works on Cloud API but confirm this is expected. Only the first 100 templates were counted. |
| Meta system user (app 2238810740192680) | yes | yes (both token slots) | debug_token: valid, SYSTEM_USER, never expires; 33 scopes incl. whatsapp_business_management, whatsapp_business_messaging, ads_read, ads_management, business_management, leads_retrieval, instagram_*, pages_* | no | `me/businesses` returned an empty list for this system user: Business Portfolio discovery needs the portfolio id or an admin token. |
| Meta Ads | yes | yes | 2 ad accounts (INR): `act_684044933054252` status 101 (closed), `act_506155527842845` status 1 (active) | no | See the extended read results below. |
| Razorpay | yes | yes (live mode) | list payments: statuses captured and failed present | no | Webhook secret coordination for #4042 still open. |
| OpenAI Platform | yes (`wecare/ai/openai`) | yes | GET /v1/models: 95 models | no | Chat call not made (paid). |
| Anthropic | yes (`wecare/ai/anthropic`) | yes | GET /v1/models: 16 models | no | Chat call not made (paid). |

Not covered here: Google (needs owner OAuth for MCP; WIF positive test needs the Lambda role), OpenAI Ads (conversions secret absent), Bing, Sinch, Plivo, Amadeus, eCourts, Bedrock invocation, Vertex, Gemini.

## Extended Meta read-only checks (verified live, 24 Dec 2026)
Run with `scripts/provider_auth_probe.py` (GET only, appsecret_proof, cursor paging; no secret printed or stored). Every call below returned HTTP 200. No call was denied, so no Graph error code or missing-permission mapping applies in this run.

| Area | Result (verified live) |
|---|---|
| Ad account `act_506155527842845` | status 1 (active), INR |
| Campaigns | 0 campaigns (empty list, not denied) |
| Insights, last 7 days | 0 rows, no delivery (spend, impressions, clicks, reach, ctr not available) |
| Pixels / datasets (`/adspixels`) | 2: `4554612361454941` WECARE_DATASET_PX (last fired 2026-10-09); `3411484995761247` "Wecare.Digital's pixel" (last fired 2026-12-22) |
| WhatsApp phone `1055232054343117` (+91 99033 00044) | status CONNECTED, CLOUD_API, quality GREEN, name_status APPROVED, throughput STANDARD, health_status AVAILABLE for PHONE_NUMBER, WABA, BUSINESS, APP, no errors |
| `messaging_limit_tier` | field not returned by Graph for this number (not a denial); tier is not verified |
| Message templates (all pages, 1 page) | 4 total; status APPROVED 4; category MARKETING 3, UTILITY 1 |
| WhatsApp Flows (`/flows`) | 10, all DEPRECATED |
| Business profile | present: about, address, description, email, profile_picture_url, vertical (PROF_SERVICES), 2 websites |
| Calling settings (`/settings`) | calling present, status ENABLED |
| Pages (`/me/accounts`) | 0 pages (empty, not denied); so no linked instagram_business_account ids visible to this system user |
| Catalogs | business id 382642103987922 derived from the ad account `business` field; `owned_product_catalogs`: 1 catalog `1352302853646323` "WECARE.DIGITAL Catalog" |

Not verified by this run: messaging limit tier, Instagram accounts (no Pages assigned to the system user; assigning a Page in Business Settings would be needed to list it and its Instagram account), any write operation, campaign/insight data (account has no campaigns).

Denied-call mapping the probe applies when a call fails (not observed in this run): code 10 or 200 or 299 means the scope or asset assignment is missing for the system user; 190 means the token is invalid or expired; 100 means the field or object is not visible to the token; 4, 17, 32, 80004 are rate limits.
