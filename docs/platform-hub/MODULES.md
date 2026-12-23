# Modules built and modules still to build
"Built" means code and offline tests exist. Only live evidence in `CAPABILITY_MATRIX.md` says whether a service works.

| Module | State | Auth | Risk classes | Notes |
|---|---|---|---|---|
| Google Tag Manager read | built, mounted in the owner MCP | owner OAuth `tagmanager.readonly` | read | accounts, containers, workspaces, tags, triggers, variables, folders, templates, built-ins, server clients/transformations/zones, versions, audit. Allowlist: account 6372080304, containers 261596462 and 266564216. Credential-looking parameters redacted |
| Google Tag Manager write | built, **not listed** unless enabled | WIF service account, never the owner token | write, deploy, destructive | create/update tag, trigger, variable; create version; publish; rollback; delete. Dry-run default plus signed one-use approval |
| Schema.org / JSON-LD audit | built, mounted | public HTTP, host allowlist | read | `schema_audit_url`. Not built: JSON-LD generation, sitemap/canonical/indexing audit |
| OpenAI Ads | built (extra services, not in the owner MCP) | API key `wecare/openai-conversions-api` (missing) | read, write | event validation, `validate_only`, audit, send (approval) |
| Razorpay | built (extra services) | `wecare/razorpay/api` | read | payments, settlements, attribution, ROAS/CAC, reconciliation, webhook signature. Refund stays in `razorpay_refund.py` |
| Meta Ads | built, read-only (extra services) | `wecare/meta-system-user-token` + `appsecret_proof` | read | the token also has `ads_management`; no write tool exists |
| Bing Webmaster + IndexNow | built (extra services) | `wecare/bing/api`, `wecare/indexnow` (missing) | read, write | IndexNow submit is dry-run + approval |
| AWS Core | reuse | SSO / `aws-mcp` | n/a | probes only; deployments stay with `deploy_all_lambdas.py` and the release gate |
| GitHub | reuse | `gh` login | n/a | probes only |
| Google Maps | probe only | API key | | restrict the key |
| Google Ads | read-only GAQL in `wecare-google-mcp` | owner OAuth + developer token | read | login-customer-id now falls back to `manager_customer_id` |
| GA4, Search Console | read-only in `wecare-google-mcp` | owner OAuth | read | |
| Merchant Center | **to build** | WIF service account added as a Merchant Center user | read first | Merchant API (v1) products/accounts; needs the SA invited in Merchant Center |
| BigQuery | **to build** | WIF SA with `bigquery.dataViewer` + `jobUser` | read | no connector exists in this repo; data lives in project `wecaredigitalbw` |
| Microsoft Advertising + UET | **to build** | Entra OAuth refresh token + developer token (no workload identity exists) | read, budget | see `SETUP-MICROSOFT.md` |
| Captured-payment conversions (`ph_conversions`) | built (extra services), dry-run only | `wecare/razorpay/api`; per platform: `wecare/openai-conversions-api` (missing), `wecare/meta-system-user-token`, GA4 MP secret (missing) | read (`conversions_reconcile_dry_run`), write (`conversions_send`, approval) | see `CONVERSIONS-RECONCILER.md`: no consent or click ids are stored server-side, so nothing is eligible yet |
| Vertex AI, Firebase | **to build** | WIF SA | read | |
Each new module follows the same pattern: a class with `tools()` returning `ToolSpec`s, a risk class per tool, strict input validation,
a test file with a fake HTTP double, a probe in `ph_probes.py`, and a row in `ph_registry.py` with the probe names required for "tested".
