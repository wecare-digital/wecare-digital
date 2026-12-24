# MCP platform acceptance report, 24 Dec 2026 (07:40 UTC)
Every statement below comes from a command run in this pass. Where something was not run, it says so. Provider status follows `CAPABILITY_MATRIX.md` (regenerated in this change from `evidence.json`, which a fresh `platform_hub.py probe` run rewrote). A provider is not called operational because a credential or an enabled API exists.

## 1. Deployment receipts
| Item | Value |
|---|---|
| Source head (origin/wecare.digital) | `d63d72771c2e62eedbc82ca57244e1fd05c466aa` (#4102) |
| MCP/hub source commits | `e8655f0c1` (#4099 consolidated tools), `cf8919993` (#4086 Tag Gateway loader), `8c336342c` (#4092 hub hardening) |
| Frontend (Amplify Gen 3, env production) | deployment `7wf7o1v933`, SUCCEEDED, commit `d63d72771`. Earlier: `ps02e2dvyh` (#4092), `vn9fwlana5` (#4099) |
| `wecare-ai-workspace:live` | version 8, modified 2026-12-24 05:55:37 UTC, CodeSha256 `ZNKtGDlbxceYm2y7KuEYou2ximZhVLo1IuSObnvraYY=` |
| `wecare-google-mcp:live` | version 9, modified 2026-12-24 05:55:34 UTC, CodeSha256 `RYghnC/vOTM40RQHwK9IMkawOl9S9vQ1DAnfUtiW9BE=` |
| Live code equals source | Downloaded both `live` packages; every `.py` in `integrations/ai-workspace`, `integrations/google-mcp` and `integrations/platform-hub` present in the zip is byte-identical to `d63d72771` (0 differences) |
| CI | Merge workflow succeeded on `d63d72771`. Open PR #4104: `Public release regression checks` and CodeQL succeeded |
| Local tests | `tests/python/ai_workspace` + `tests/python/platform_hub`: 951 passed |
| Branch | `feat/mcp-final-completion` in worktree `/private/tmp/wt-mcp-final`. The shared checkout (dirty, 60 commits behind) was not touched |

## 2. Reported defects
| Defect | Result in this pass |
|---|---|
| Execution history HTTP 503 | API access log, last 12 h: no 5xx on any `/ws-ai/*` route. `GET /ws-ai/tools` 200 at 06:03 UTC from the owner's browser. Cause and fix are in `MCP-COMPLETION-20261224.md` section 1 |
| Audit HTTP 502 | `POST /ws-ai/tools/call` 200 (three calls at 19:59 UTC on 23 Dec). A storage failure now returns 503 `store_unavailable` |
| Tag Gateway | `https://wecare.digital/xnsn/?id=GTM-TXZ8JT78` returns 200 `application/javascript`. The home page HTML loads the container through `xnsn/?id=` with `googletagmanager.com` as fallback only; `_document.tsx` carries the loader |

## 3. Authorization denial tests (live, no credentials sent)
| Request | Result |
|---|---|
| `POST /api/ws-ai/tools/call` | 401 `No authorization token provided` |
| `POST /api/ws-ai/approvals/decide` | 401 |
| `POST /api/ws-ai/chat` | 401 |
| `POST /api/ws-ai/providers/test` | 401 (23 Dec 20:22 UTC, API log) |
| `GET /api/ws-ai/tools`, `/executions`, `/approvals`, `/providers`, `/conversations` | 401 each, also `GET /models` |
| `POST /api/integrations/google/mcp` | 401 `unauthorized` |

## 4. Real execution evidence
### 4.1 AWS tools (17 `ws.aws_*` read tools) executed against the real account
Run with the operator SSO identity (`wecare-admin`), through the same tool code and enumerated allow-lists the Lambda uses. This does **not** prove the Lambda runtime role: that role has only `ai-workspace-runtime` plus X-Ray, so in production each tool returns 403 `aws_access_denied` until the owner applies the policy (section 7, item 1).
| Tool | Result |
|---|---|
| lambda_list, lambda_get_config | ok (functions listed, configuration without env values) |
| apigw_describe | ok (`wecare-customer-web-auth` routes and stages) |
| cw_alarms | ok (`wecare-apigw-5xx-wecare-digital-api` OK) |
| cw_metric_stats | ok (`AWS/Lambda Invocations` for `wecare-ai-workspace`, hourly datapoints) |
| logs_insights | ok (`errors_per_hour` on `/aws/amplifygen3/wecare-digital/build`) |
| ddb_list_tables, ddb_describe_table | ok (metadata only) |
| s3_list_buckets, s3_list_objects | ok (`ops/` prefix: names, sizes, dates) |
| athena_describe | ok (`wecare-analytics-governed`) |
| glue_databases, glue_tables | ok (`wecare_analytics`, `whatsapp_delivery_lifecycle`) |
| events_buses, events_rules, scheduler_schedules | ok |
| athena_run_named | not run (metered query; needs approval) |
Two first-attempt errors (`not_allow_listed`) were my harness passing arguments outside the allow-list; the tools refused them, and both passed with allow-listed arguments.

### 4.2 Provider probes (`platform_hub.py --profile wecare-admin probe`, operator machine, read-only)
Passed: Razorpay (payments, settlements), AWS Core (STS, Lambda, DynamoDB, CloudWatch, API Gateway), AWS Data Analytics (governed Athena workgroup, Glue), GitHub (user, repo, workflows), Bing Webmaster (sites, quota, sitemaps), Meta Ads (permissions, ad accounts, business assets, campaigns, insights, CTWA), Meta DevTools, WhatsApp Business (2 WABAs, numbers CONNECTED/GREEN, templates, Flows, calling settings), Instagram (account, media, insights), Meta catalogs, Meta Pixel (7 pixels, stats, diagnostics), Plivo, Amadeus, BigQuery (list, dry run), Vertex (list endpoints), Google Maps, Places, Routes, Geocoding, Weather, Air Quality, Pollen, PageSpeed (mobile 99), OpenAI list models, Anthropic list models, Bedrock (catalog, entitlement, IAM simulation).
Failed in this run (details in section 6): Google Tag Manager, GA4, Search Console (owner OAuth needs reconnect), OpenAI Ads CAPI (secret absent), Merchant Center, Business Profile, Indexing, Vertex publisher-model list, Facebook Pages posts/info, Sinch RCS, IndexNow.

### 4.3 AI inference
`ai.providerProbes` (written by `wecare-ai-workspace:live` itself) holds one real minimal inference per provider: Bedrock, OpenAI, Anthropic, Gemini and Vertex (Vertex and Gemini through Google WIF, SA `wecare-ai-workspace@`). Budgets $10/day, $3/day per user, $100/month. No new paid inference was run in this pass.

## 5. Not verified in this pass
* Signed-in `/ws/ai` browser execution (chat, Explorer, approvals, export). It needs the owner's Cognito sign-in; no test user was created.
* Any tool served by `wecare-google-mcp` (122 of 145) through its production path. It needs the owner's OAuth session. The probes above ran from an operator machine.
* Any write tool. All writes are dry-run by default and need a signed single-use approval; none was run live (no ad, payment or messaging mutation was approved).
* `next build` was not run in this worktree.
* The new hub tool groups are gated by env flags not set on the live Lambda (section 7, item 2): the live `wecare-google-mcp` environment has none of the `PLATFORM_HUB_*` variables.

## 6. Capability matrix (145 registered tools, 43 matrix services)
Operational (live, authenticated, tested): Amazon Bedrock, Anthropic, OpenAI, Gemini (via Vertex), AWS Data Analytics, GitHub, Google Cloud, BigQuery, Google Maps Platform (Maps, Places, Routes, Geocoding, Weather, Air Quality, Pollen), PageSpeed, WhatsApp Business, Meta DevTools, Plivo, Amadeus.
Tested from the operator machine, production path not probed: Meta Ads, Meta Pixel and CAPI diagnostics, Instagram, Meta catalogs, Razorpay, Bing Webmaster, Vertex.
Authenticated or configured, functional probe failing: Google Tag Manager, GA4, Search Console, AWS Core (no Lambda-role evidence), Google Ads (no authenticated call), Google Merchant Center, Google Indexing, Facebook Pages, Sinch.
Registered, no live evidence: OpenAI Ads, IndexNow, Business Profile, Microsoft Advertising and UET, eCourts, GitLab, AWS Context, Schema audit, consent-aware conversions, Kiro and Claude Code interoperability.
Full per-service table: `CAPABILITY_MATRIX.md`. Per-tool governance (ID, provider, schemas, credential locator, permissions, read/write class, risk, approval, rate limit, cost control, health, last real execution, audit): `TOOL-REGISTRY.json` and `TOOL-REGISTRY.md`. Rate limit and cost control are `null` where code does not enforce one; that is reported, not filled in.

## 7. Specific external blockers and exact owner actions
Items 1 to 3 change production and need your explicit go-ahead (standing rule); I have not run them.
1. **AWS tools in the workspace.** Apply the read-only policy to `wecare-ai-workspace-role` (template `infra/ai-workspace-aws-tools.policy.json`, command in `AI-WORKSPACE-AWS-TOOLS.md`; replace `ACCOUNT_ID` with `775261844268`). Then run the 17 tools from `/ws/ai` and record the result.
2. **Hub tool groups on the live MCP.** Set `PLATFORM_HUB_GOOGLE_SERVICES=enabled` on `wecare-google-mcp` (merge into the existing variables; `aws lambda update-function-configuration` replaces the whole map, so read it first). Keep `PLATFORM_HUB_WRITES` and `PLATFORM_HUB_DIRECT_SMS` off until you approve specific writes.
3. **Owner OAuth reconnect.** Reconnect the connector at `https://wecare.digital/api/integrations/google/mcp` and accept Tag Manager, GA4, Search Console and Ads scopes. The probe says "Reconnect the connector to grant Tag Manager access". Then run tests 1 to 8 in `OWNER-ACTIONS.md` section 5.
4. **OpenAI Ads CAPI.** Create `wecare/openai-conversions-api` with `{"api_key": ...}` (command in `OWNER-ACTIONS.md` section 7).
5. **Merchant Center.** Add `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` as a user (Merchant API returns 403 PERMISSION_DENIED).
6. **Business Profile.** Submit the API access request (project quota 0).
7. **Search Console / Indexing.** Make the service account an owner of the `wecare.digital` property for the Indexing API (403 today).
8. **Vertex model listing.** Grant `roles/aiplatform.viewer` to `wecare-google-mcp@` (403 on publisher-model list). Prediction through the AI Workspace is unaffected.
9. **Facebook Pages.** Add `pages_read_engagement` (or Page Public Content Access) to the Meta system-user token (Meta error code 10).
10. **Sinch.** Provide the RCS auth URL and credential type (`SINCH_RCS_AUTH_URL` unset; G-15). SMS tools stay off by policy.
11. **IndexNow.** Create `wecare/indexnow` and host the key file.
12. **Microsoft Advertising and UET.** Create the Entra app and developer token (`SETUP-MICROSOFT.md`). Nothing exists to test.
13. **eCourts India.** Provide the API contract; the tool refuses without it.
14. **GitLab.** Name a project and create a read token if GitLab is wanted.
15. **Google Ads.** The first authenticated call needs item 3. The developer token access level is unknown until then.
16. **Browser acceptance.** Sign in to `/ws/ai` as Admin, run chat, Explorer, history, approvals and export; add a second Admin and set `ai.approvers` before approving any write.
17. Last, unchanged: remove `roles/owner` from `automation@wecaredigitalbw`, delete the untracked `gtm-admin@` key, and remediate the root access key. No root key was touched.

## 8. Security findings (open)
* AWS role gap above is fail-closed (403), not exposure.
* `automation@wecaredigitalbw` still holds `roles/owner` and GTM publish (G-21); an untracked `gtm-admin@` key exists (G-22).
* GuardDuty `RootCredentialUsage` finding persists (a root console session, not an agent).
* Direct-invoke paths (`workflow`, `probe`, `chat-turn`) reject any event carrying `requestContext` or `headers`; `_auth` supplied by a caller is discarded.
* No secret value was printed or stored by this pass.
