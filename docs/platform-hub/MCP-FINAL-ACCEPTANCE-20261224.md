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

## 9. Production debug pass, 24 Dec 2026 (09:25 UTC)
### 9.1 Live state
| Item | Value |
|---|---|
| `wecare-ai-workspace:live` | v9, 2026-12-24 08:52:46 UTC, `NDoeqmSLSCI21cbNv0YhnLo4+yuj+hLir1twt92YC1E=`. Versus v8 the only file difference is `lambda_utils/meta_version.py` (#4104). Every `.py` otherwise byte-identical |
| `wecare-google-mcp:live` | v9, `RYghnC/vOTM40RQHwK9IMkawOl9S9vQ1DAnfUtiW9BE=` (unchanged since 05:55 UTC) |
| Source head at start | `fa478718a` (docs/frontend only since `d63d72771`) |

### 9.2 Correction to section 6 and the 145-tool registry
The registry listed 122 `google-mcp` tools as if served. The deployed MCP lists **23**: 17 hub tools (15 `gtm_*`, `schema_audit_url`, `platform_federation_check`) plus 6 own tools (GA4, Search Console, Ads). I built the gateway with the live Lambda's environment and the deployed package (`gm_hub.tool_names()`, `gm_tools.TOOLS`) to get this. The other 100 hub tools (Meta, Bing, Razorpay, OpenAI Ads, Sinch, Plivo, Amadeus, Maps, BigQuery, Merchant, Indexing, writes and more) exist in code and tests but are not mounted: the live environment has no `PLATFORM_HUB_GOOGLE_SERVICES`, `PLATFORM_HUB_WRITES` or extra-services switch. `wecare-ai-workspace` serves 23 tools (6 core, 17 AWS), all registered.
Fix in this change: `scripts/mcp_registry_export.py` now builds the deployed-equivalent gateway, adds a `deployment.mounted` field and a `Live` column, and includes `platform_federation_check`, which was missing (146 tools). Test: `test_live_mount_flag_matches_the_deployed_google_mcp_tool_set`. 952 tests pass.
The "provider operational" rows in the matrix describe the provider API from an operator machine. They do not mean the tool is reachable through the MCP.

### 9.3 v9 runtime acceptance (non-HTTP entry points; no authentication bypassed)
| Check | Result |
|---|---|
| Runtime identity | `{"ok":true,"matchesGoogleSubject":true,"role":"wecare-ai-workspace-role","session":"wecare-ai-workspace"}` |
| Forced inference, five providers, v9 | bedrock `us.anthropic.claude-haiku-4-5-20251001-v1:0` 503 ms, openai `gpt-6-luna` 1563 ms, anthropic `claude-haiku-5-5` 691 ms, gemini `gemini-3.5-flash-lite` 915 ms, vertex `gemini-3.8-flash` 1639 ms. All ok, recorded in `ai.providerProbes`. Lambda log shows `START ... Version: 9` for both invocations |
| Service-identity workflow executions on v9 | `ws.ai_usage_summary` completed (correlation `44f6725878c34ea698497f9bc5627d7f`), `ws.ai_budget_status` completed (`83d9a156bd5345c585731646b7e1d01b`), `ws.integrations_catalog` completed (`5ec646d348e8427a9692075396eda58c`). Each has an `ai_workspace.tool` row in AuditLogsTable with that correlation id |
| Refusals (fail closed) | `ws.providers_status` and `ws.provider_probes`: `mfa_required` (a service identity has no MFA). `ws.audit_recent`: `forbidden` |
Method: a temporary `ai.workflows` item (absent before) enabled six read-only workflows; I invoked each once on `:live`, then deleted the item. `ai.workflows` is absent again. Rollback of this step is therefore already done.
Not done: signed-in HTTP acceptance (direct and AI-assisted execution, history, approvals decision, usage and audit views). It needs the owner's Cognito login with MFA, and I will not create or impersonate a user.

### 9.4 Authentication
| Observation | Verdict |
|---|---|
| `/ws-ai/*` 401 | Intentional negative tests (no token) and unauthenticated probes. Correct |
| Google OAuth callback 400 (24 Dec 06:48 UTC and 23 Dec 18:20 UTC) | From `Mozilla/5.0 (compatible)` clients on AWS addresses (98.91.77.46, 23.23.253.54), not the owner: link-preview or scanner traffic with no `state`. `gm_oauth.callback` returns 400 "Sign-in session is invalid or expired" when no pending state matches. Reproduced: `GET /oauth/callback` and `?code=x&state=y` both return 400. This is the intended fail-closed behavior, not an authentication fault |
| 405 on `GET /api/integrations/google/mcp` | Intended: the endpoint accepts POST only (`Allow: POST`) |
| 400 on `POST /oauth/register` (23 Dec) | Earlier negative tests: DCR rejects a foreign `redirect_uri` (acceptance check) |
| `scripts/google_mcp_acceptance.py` | 17 of 17 passed (401 challenge, RFC 9728 and 8414 discovery, OIDC discovery, PKCE S256 only, scopes read-only, foreign redirect refused, CORS refused) |
Not completed: the authorized token exchange, `initialize` and `tools/list` with a bearer token. They require the owner's interactive Google consent (PKCE). After consent, `tools/list` must return the 23 tools in 9.2.

### 9.5 CloudFront E3S985W8REDBY8
`site` is not missing. It is an **origin group** (`OriginGroups`: `site`, members `gen3` then `notfound`, failover on 404), which `get-distribution-config` returns separately from `Origins`. The live stack template equals `amplify/infra/gen3-front-door.json` (`==` on parsed JSON), stack `UPDATE_COMPLETE` 2026-12-23 20:02 UTC, CloudFormation drift detection `IN_SYNC` (0 drifted resources). Delivery: `/` 200, a real `/_next/static/chunks/*.js` asset 200 `text/javascript`, `/xnsn/?id=GTM-TXZ8JT78` 200 JavaScript, the three OAuth discovery paths 200 JSON, security headers present (HSTS, nosniff, SAMEORIGIN, referrer policy, CSP). No change was made or is needed.

### 9.6 Rollback
* Registry/test change: revert this commit. No runtime effect.
* No Lambda, IAM, CloudFront, secret or environment change was made in this pass. The `ai.workflows` item was created and deleted.
* Lambda rollback if ever needed: `aws lambda update-alias --function-name wecare-ai-workspace --name live --function-version 8` (and `wecare-google-mcp` to its prior version).

### 9.7 To mount the remaining tools (owner approval needed)
Setting `PLATFORM_HUB_GOOGLE_SERVICES=enabled` on `wecare-google-mcp` mounts the Google read tools only if the role can read the secrets they use, and Meta, Bing, Razorpay, OpenAI Ads, Sinch, Plivo, Amadeus and the conversions tools have no mount flag in the MCP at all. Mounting them means code plus IAM plus environment changes in a production Lambda that holds the owner OAuth token. I did not do that and recommend deciding it explicitly: serve them from `wecare-ai-workspace` (which already has a role, MFA and approvals) or from the MCP, not both.

## 10. Fix pass, 24 Dec 2026 (09:45 UTC), owner said "fix all"
| Change | Receipt | Rollback |
|---|---|---|
| `/ws/ai?view=connections` ("MCP connections"): Reconnect Google (PKCE public client), Verify Google MCP tools, Verify workspace tools | PR #4112 (`f60e2412e`), Gen 3 deployment `18ubn1aaql` SUCCEEDED; new strings found in a served chunk | `aws amplifygen3 deployment promote --app wecare-digital --env production --id 5vv631gg9u` |
| IAM inline policy `ai-workspace-aws-read-tools` on `wecare-ai-workspace-role` (read-only template, account id filled in) | Before: only `ai-workspace-runtime`. After: both | `aws iam delete-role-policy --role-name wecare-ai-workspace-role --policy-name ai-workspace-aws-read-tools` |
| `wecare-google-mcp` env: added exact redirect `https://wecare.digital/ws/ai/` to `ALLOWED_CLIENT_REDIRECTS` (all other variables unchanged). New version 10 (same code hash `RYghnC/…`), alias `live` moved 9 to 10 | `google_mcp_acceptance.py` 17/17; register with the new redirect 201, authorize 302 to Google, a different `/ws/evil/` redirect 400 | `aws lambda update-alias --function-name wecare-google-mcp --name live --function-version 9` |

AWS tools through the real Lambda role (v9, temporary `ai.workflows`, removed afterwards): 11 completed (lambda_list 2cf6c45d…, apigw_describe 40a7175f…, cw_alarms b57330e7…, cw_metric_stats d8cc7f06…, ddb_list_tables e36dc3c6…, s3_list_buckets 9d6db4f3…, glue_databases 28c485a9…, glue_tables cd5403ec…, events_buses 2053d5bf…, events_rules b794559a…, scheduler_schedules c216b6ad…). 5 refused `mfa_required` by design (lambda_get_config, logs_insights, ddb_describe_table, s3_list_objects, athena_describe): they need a signed-in Admin with MFA, so run them from the Explorer.
Still needs the owner: click Connect/Reconnect Google on the new tab and approve consent; then Verify Google MCP tools.

## 11. Fresh audit, 24 Dec 2026 (10:00 UTC)
| Area | Evidence |
|---|---|
| Release | origin head `f60e2412e`. Gen 3 deployment `18ubn1aaql` SUCCEEDED for that commit. Lambda fleet dry-run from an export of that commit: `updated=0 unchanged=62 failed=0 would_update=0`, so every Lambda equals main. Nothing needed deploying |
| Live Lambdas | `wecare-ai-workspace:live` v9 `NDoeqm…`; `wecare-google-mcp:live` v10 (code `RYghnC…`, environment adds the `/ws/ai/` redirect) |
| Runtime health, last 3 h | ai-workspace 46 invocations, 0 errors, 0 throttles. google-mcp 37 invocations, 0 errors, 0 throttles. No CloudWatch alarm in ALARM. Release switch `/wecare/release/automatic` is `on` |
| WIF self-test on google-mcp v10 | role `wecare-google-mcp-role`, STS exchange 200, `generateAccessToken` 200 for `wecare-google-mcp@`, read-only scope |
| Denial | `/ws-ai/*` GET and POST and the MCP endpoint return 401 without credentials. Function URLs: none on either function |
| Probes (operator machine) | 103 ok lines, 14 FAIL lines, same set as section 7 (Tag Manager, GA4, Search Console, OpenAI Ads, IndexNow, Merchant, Vertex publisher list, Indexing, Business Profile, Facebook Pages, Sinch) |
| GuardDuty | 1 unarchived finding, the known `RootCredentialUsage`. Root access key still present (deferred by the owner) |

Finding: the Merchant, Vertex, Indexing and Business Profile probe failures come from the operator probe identity, not necessarily the production service account. `wecare-google-mcp@` already holds `roles/aiplatform.viewer`. The production account cannot be tested directly because the owner account cannot impersonate it (`IAM_PERMISSION_DENIED`, correct) and those tools are not mounted on the MCP. They stay unverified for production until they are mounted (section 9.7).
