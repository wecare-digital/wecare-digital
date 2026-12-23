# Provider authentication matrix (live, read-only)

Evidence: `python3 scripts/provider_auth_probe.py` run from the AWS shell (profile `wecare-admin`, account 775261844268), 24 Dec 2026. GET requests only; no secret value printed or stored. "Authenticated" means a live call returned 2xx. This is not deployment or operational status.

| Provider | Credential available | Authenticated | Read tested | Write tested | Notes |
|---|---|---|---|---|---|
| WhatsApp Business (WABA 2513394156072604) | yes (`wecare/meta-system-user-token`) | yes | account (review APPROVED, business verified), 1 phone number (CLOUD_API, quality GREEN), first page of templates (4 APPROVED), webhook subscribed apps (2) | no | Phone `code_verification_status` is `EXPIRED`; sending still works on Cloud API but confirm this is expected. Only the first 100 templates were counted. |
| Meta system user (app 2238810740192680) | yes | yes (both token slots) | debug_token: valid, SYSTEM_USER, never expires; 33 scopes incl. whatsapp_business_management, whatsapp_business_messaging, ads_read, ads_management, business_management, leads_retrieval, instagram_*, pages_* | no | `me/businesses` returned an empty list for this system user: Business Portfolio discovery needs the portfolio id or an admin token. |
| Meta Ads | yes | yes | 2 ad accounts (INR): `act_684044933054252` status 101 (closed), `act_506155527842845` status 1 (active) | no | Insights and campaign reads not yet run. |
| Razorpay | yes | yes (live mode) | list payments: statuses captured and failed present | no | Webhook secret coordination for #4042 still open. |
| OpenAI Platform | yes (`wecare/ai/openai`) | yes | GET /v1/models: 95 models | no | Chat call not made (paid). |
| Anthropic | yes (`wecare/ai/anthropic`) | yes | GET /v1/models: 16 models | no | Chat call not made (paid). |

Not covered here: Google (needs owner OAuth for MCP; WIF positive test needs the Lambda role), OpenAI Ads (conversions secret absent), Bing, Sinch, Plivo, Amadeus, eCourts, Bedrock invocation, Vertex, Gemini.
