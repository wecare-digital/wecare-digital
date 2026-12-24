# MCP completion status, 24 Dec 2026

Source of truth for each row is live evidence in `evidence.json` (run by `python scripts/platform_hub.py --profile wecare-admin probe` on 24 Dec 2026, 20:0x UTC) and the code in `TOOL-REGISTRY.json`. A provider is "operational" only when `CAPABILITY_MATRIX.md` says so. Credentials existing, or an API being enabled, never counts.

## 1. What this change fixes

| Item | Finding | Change |
|---|---|---|
| Execution history HTTP 503 | API access log: `GET /ws-ai/executions` returned 200 at 19:07, 19:23 and 19:33 UTC. The 503s were on `GET /ws-ai/approvals` (19:23, 19:33). Cause: the `wecare-ai-workspace-role` policy did not yet allow the approval Scan/Query. The policy was updated at 19:45 UTC (CloudTrail `PutRolePolicy`) and the three indexes are ACTIVE. | None needed. Re-ran `_executions`, approvals and conversations against the live tables with the real handler: all HTTP 200. IAM simulation with the exact `dynamodb:Attributes` and `dynamodb:Select` context keys: Query and Scan allowed on all three tables. |
| Audit HTTP 502 | Not API Gateway. The Lambda itself returned 502 `tool_error` ("tool failed") for `POST /ws-ai/tools/call` (19:07:32, 19:33:07) whenever a tool's DynamoDB read was denied (same role-policy gap). Reproduced locally by forcing the Scan to fail. After 19:45 UTC the same calls return 200 (19:59:20, :31, :40). | `aw_exec.py`: a storage failure now returns **503 `store_unavailable`** with the sanitised AWS error code, not a generic 502. Test: `test_tool_storage_failure_is_503_with_reason_not_generic_502`. |
| Unified registry | Governance fields existed per component, not in one place. | `scripts/mcp_registry_export.py` builds `TOOL-REGISTRY.json/.md` from code: 43 tools. Controls the code does not enforce (hub rate limit, cost control) are `null`. Test: `test_tool_registry_export.py`. |

Not verified: a signed-in browser session. No staff identity was created or impersonated; the handler was exercised with a stubbed `require_auth` against the real tables.

## 2. Google Tag Gateway

Live CloudFormation stack `wecare-gen3-front-door-prod` (UPDATE_COMPLETE 20:02 UTC) has a template **identical** to `amplify/infra/gen3-front-door.json` on PR #4086 (`feat/google-tag-gateway-xnsn`, CI green, still draft). `https://wecare.digital/xnsn/` returns 200 JavaScript. The site HTML does not load through `/xnsn` yet because the frontend loader change is in that PR. Owner action: `gh -R wecare-digital/wecare-digital pr ready 4086` (the file is an owner-merge path).

## 3. Capability matrix (live evidence, 24 Dec 2026)

| State | Services |
|---|---|
| Operational (10) | Amazon Bedrock, Anthropic API, OpenAI API, AWS Data Analytics (Glue, governed Athena), GitHub, WhatsApp Business, Plivo, Meta DevTools, PageSpeed, Amadeus. Gemini and Vertex are proven by inference through the AI Workspace (section 4) but are not rows with that status in the hub matrix |
| Tested, not operational | Google Tag Manager, Razorpay, Meta Ads, GA4, Search Console, BigQuery: pass from an operator machine; the deployed Lambda has not been probed |
| Authenticated only | AWS Core (`aws_mcp_run_script` probe not defined for this environment), Bing Webmaster (`url_submission_quota`, `sitemaps` fail) |
| Configured only | Google Ads, Google Cloud, Google Maps, Gemini API key path, Sinch (no read endpoint), eCourts (contract not in repo) |
| Registered only | OpenAI Ads CAPI, IndexNow, Merchant Center, Business Profile, Vertex via hub, Firebase, Microsoft Advertising and Entra, GitLab, AWS Context, Schema audit, Kiro/Claude Code |

## 4. AI providers (inference, live)

`ai.providerProbes` in SystemConfig, written by the AI Workspace probe: Bedrock (Haiku 4.5), OpenAI (gpt-6-luna), Anthropic (claude-haiku-5-5) and Gemini (gemini-3.5-flash-lite) each returned `inference ok` at 20:19 UTC. Vertex (gemini-3.8-flash, via Google Workload Identity Federation) also returned `inference ok`. `ai.providersEnabled` is true for all five. Budgets: $10/day, $3/day per user, $100/month (monthly cap enforced since #4075). The Claude 5.x models on Bedrock return AccessDenied for this account.

## 5. Not built (no tool in the registry)

These have no MCP tool today. Nothing in this PR claims otherwise.
- Google: Merchant Center, Business Profile, Maps/Places/Routes/Geocoding/Weather/Air Quality/Pollen, Indexing API, Gemini/Vertex as MCP tools, GTM server container writes.
- Meta: campaign, creative and reporting writes, Pixel and CAPI tools, catalogs and commerce, Flows, Calling, Marketing Messages, Embedded Signup, click-to-WhatsApp attribution tools. Only `meta_*` read tools (2) exist.
- Advertising: Microsoft Advertising and UET, Google Ads enhanced conversions, consent-aware event collection and deduplication service.
- Business: Sinch, Plivo, Amadeus and eCourts have no MCP tool (their Lambdas run in production independently).
- SEO: IndexNow submit exists (write, dry-run) but its key is missing; JSON-LD generation, sitemap audit.
- Development: GitLab, Kiro and Claude Code interoperability beyond the shared OAuth endpoint.
- AWS: Lambda, API Gateway, CloudWatch, DynamoDB, S3, Athena, Glue, EventBridge and Scheduler have probes, not MCP tools. Adding them to the AI Workspace needs an IAM change (owner approval).

## 6. Owner actions, in order

1. `gh -R wecare-digital/wecare-digital pr ready 4086` (Tag Gateway loader).
2. Browser test of `/ws/ai` as Admin or Operator (executions, approvals, audit tool). Add a second Admin and set `ai.approvers` before any write tool is approved.
3. Create secret `wecare/openai-conversions-api` and apply `infra/razorpay-webhook-role.yml` (OWNER-ACTIONS section 7).
4. Merchant Center: add `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` as a read user. Business Profile: submit the API access request (quota is 0).
5. Sinch RCS credential type (G-15); IndexNow key and host file; Microsoft Advertising app (`SETUP-MICROSOFT.md`).
6. Approve the IAM change that gives `wecare-ai-workspace-role` read-only Lambda, API Gateway, CloudWatch, DynamoDB (metadata), S3 (list), Athena (governed workgroup), Glue, EventBridge and Scheduler, so those tools can be built.
7. Name a GitLab project if GitLab is wanted.
8. Last: root access key remediation (unchanged, deferred by the owner).

## 7. Local-environment note

The python.org build used for local probes fails TLS verification for `api.amadeus.com` (`self-signed certificate in chain`). Set `SSL_CERT_FILE` to certifi's bundle. The deployed Lambda is not affected.

## 8. Consolidated build (second pass, 24 Dec 2026)

Six parallel work packages were merged into one branch and reconciled with PR #4095 (Explorer/registry metadata) and #4096 (Meta read tools); duplicates were removed rather than kept side by side.

| Package | Added | Status |
|---|---|---|
| AWS | 17 read-only `ws.aws_*` tools (Lambda, API Gateway, CloudWatch, DynamoDB metadata, S3 list, Athena governed, Glue, EventBridge, Scheduler). IAM template `infra/ai-workspace-aws-tools.policy.json` | Code merged. Every tool returns 403 `aws_access_denied` until the owner applies the policy (command in `AI-WORKSPACE-AWS-TOOLS.md`). Verified with fake clients only |
| Google | BigQuery, Merchant, Business Profile, Vertex discovery, Maps/Places/Routes/Geocoding/Weather/Air Quality/Pollen, Indexing | Behind `PLATFORM_HUB_GOOGLE_SERVICES=enabled`. Live read probes passed for BigQuery, Merchant (operator SA), Vertex, Indexing, Maps. Business Profile: HTTP 429, quota 0 |
| Meta | 7 tools not already in #4096: `meta_campaign_set_status` (BUDGET), `meta_capi_send_event`, `meta_wa_template_create`, plus allowed-assets, catalog products, flow preview, media info | Writes are dry-run by default and approval-gated; none was run live |
| Conversions | `ph_conversions`: consent, dedupe, hashing, attribution, captured-only reconciliation; OpenAI, GA4, Meta live-capable, Google Ads and Microsoft format-only | Offline tests only. Needs the OpenAI and GA4 secrets (owner) |
| Business and SEO | Sinch, Plivo, Amadeus, eCourts skeleton, GitHub/GitLab, JSON-LD generator, site SEO audit, IndexNow key check, Bing quota/sitemaps probes | Bing probes now pass. SMS tools stay off unless `PLATFORM_HUB_DIRECT_SMS=enabled` (policy decision). eCourts refuses: no API contract in the repo |
| Workspace UI | Schema-driven forms, result masking and truncation, export allow-list, usage and budget panel, 401/403/429/503 states | `tsc`, eslint, `check_ws_ai.mjs` pass. Not rendered in a browser; `next build` not run |

New open items found in this pass: Facebook Pages probes fail (`pages_read_engagement` missing on the system-user token); Sinch RCS probe needs `SINCH_RCS_AUTH_URL` and related env on the probing host; the new tools are not live until `wecare-google-mcp` and `wecare-ai-workspace` are redeployed with the matching env and IAM.
