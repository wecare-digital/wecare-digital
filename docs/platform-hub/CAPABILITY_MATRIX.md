# Service capability matrix

Generated 2026-12-23 14:09 UTC by `scripts/platform_hub.py matrix`. A stage counts only with live, successful, authenticated evidence. `unit tests` are offline and never raise a stage.

| P | Service | Registered | Configured | Authenticated | Tested | Operational | Unit tests | Auth mode | Blocker / next step |
|---|---|---|---|---|---|---|---|---|---|
| 1 | OpenAI Ads conversion tracking (CAPI + pixel) | yes | - | - | - | - | none | Bearer API key from Secrets Manager (no OAuth available) | passing live probes: audit_tracking; latest probe failed: secret wecare/openai-conversions-api is absent or has no api_key / Create secret wecare/openai-conversions-api {api_key} from Ads Manager > Conversions; server-side purchases are not being sent until it exists. |
| 1 | Google Tag Manager (web + server) | yes | yes | yes | yes | - | none | Workload Identity Federation -> SA impersonation (prod); isolated gcloud + stored SA key (operator probe only) | passing live probes: audit_tracking, list_containers, live_version; proven from an operator machine only; deployed hub (production path) not yet probed / Create the WIF pool/provider (docs/platform-hub/SETUP-GOOGLE.md) then retire the stored SA key. |
| 2 | AWS Core (Lambda, API Gateway, DynamoDB, S3, CloudWatch) | yes | yes | yes | yes | yes | none | IAM Identity Center / role credentials (short-lived) |  |
| 2 | AWS Data Analytics MCP | yes | - | - | - | - | none | n/a | no live evidence recorded / Connection not discovered. Add the awslabs data-processing MCP only if wanted; otherwise use aws-core. |
| 2 | GitHub (repos, PRs, Actions, OIDC deploys) | yes | yes | yes | yes | yes | none | gh CLI keyring login (operator); Actions OIDC for pipelines |  |
| 2 | Google Ads (all campaign types) | yes | yes | - | - | - | none | Owner OAuth + developer token | authentication not proven; no functional probes defined / Deploy wecare-google-mcp; budget/campaign mutations need a BUDGET-risk tool and approval. |
| 2 | Google Analytics 4 | yes | - | - | - | - | none | Owner OAuth via wecare-google-mcp | latest probe failed: missing: wecare/google/mcp-oauth (absent) / Deploy wecare-google-mcp and complete owner OAuth. |
| 2 | Google Search Console | yes | - | - | - | - | none | Owner OAuth via wecare-google-mcp | latest probe failed: missing: wecare/google/mcp-oauth (absent) / Deploy wecare-google-mcp and complete owner OAuth. |
| 2 | Razorpay payments, settlements, attribution truth | yes | yes | yes | yes | - | none | Basic auth key pair from Secrets Manager (read-only calls) | passing live probes: list_payments, list_settlements; proven from an operator machine only; deployed hub (production path) not yet probed / Refund wrapper intentionally not in hub: use existing razorpay_refund (FINANCIAL, approval). |
| 3 | Meta Ads + Conversions API | yes | - | - | - | - | none | System-user token from Secrets Manager | no live evidence recorded / Not built. Verify ads_read scope first. |
| 3 | BigQuery | yes | - | - | - | - | none | WIF -> SA | no live evidence recorded / Not built. |
| 3 | Firebase | yes | - | - | - | - | none | WIF -> SA | no live evidence recorded / Not built. |
| 3 | Google Maps Platform | yes | yes | - | - | - | none | API key (restricted) | authentication not proven; no functional probes defined / Not built. |
| 3 | Google Merchant Center | yes | - | - | - | - | none | WIF -> SA | no live evidence recorded / Not built. |
| 3 | Vertex AI | yes | - | - | - | - | none | WIF -> SA | no live evidence recorded / Not built. |
| 3 | Bing Webmaster Tools API | yes | yes | yes | yes | - | none | API key from Secrets Manager | passing live probes: get_user_sites; adapter not implemented / Probe only. Adapter (sitemaps, URL submission quota, crawl stats) not built. |
| 3 | IndexNow | yes | - | - | - | - | none | Key file on site | no live evidence recorded / Not built. Needs key file hosted at /<key>.txt. |
| 3 | Microsoft Advertising (Bing Ads) + UET | yes | - | - | - | - | none | Entra ID OAuth (delegated, refresh token) + developer token | no live evidence recorded / Not built. See docs/platform-hub/SETUP-MICROSOFT.md. |
| 3 | Microsoft Entra ID app registration | yes | - | - | - | - | none | OAuth 2.0 auth code + PKCE | no live evidence recorded / Not built. Create the app registration per SETUP-MICROSOFT.md. |
| 3 | Schema.org / JSON-LD + technical SEO audit | yes | - | - | - | - | none | none (repo + HTTP) | no live evidence recorded / Not built. CI validation planned. |
