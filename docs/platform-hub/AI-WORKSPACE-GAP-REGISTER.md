# AI Workspace, MCP and BI gap register

Inspected 23 Dec 2026 against `origin/wecare.digital` @ `98a2f9806` and live account 775261844268 (us-east-1, read-only SSO session).
Status vocabulary: **confirmed defect** (reproduced in code or live metadata), **gap** (capability absent), **recommendation**, **unverified** (not checked in this pass).
"Done" below means code and tests are in this branch. Nothing here is deployed.

## What exists (verified)

| Area | Evidence |
|---|---|
| Staff shell | `WsShell.tsx` had 7 destinations; this branch adds one (`AI`), total 8. |
| AI page | `src/pages/ws/ai*` did not exist at HEAD. Now `src/pages/ws/ai.tsx`. |
| AI backend | No AI Lambda in repo or in the 80 live Lambdas. Only `wecare-google-mcp` (alias `live`, role `wecare-google-mcp-role`). |
| AI tables | `AIInteractionsTable`, `AIProviderPolicyTable`, `AgentApprovalsTable` exist live, PITR on, **0 items**. `AuditLogsTable` 1 item, `RateLimitTable` 40, `SystemConfigTable` 9. |
| Provider credentials | Secrets exist (metadata only checked): `wecare/ai/openai`, `wecare/ai/anthropic`, `wecare/google/{ads,cloud,mcp-oauth}`, `wecare/meta-system-user-token`, `wecare/razorpay/api`, `wecare/bing/api`, `wecare/amadeus-travel-builder`, `ecourts-india`, `wecare/sinch/*`, `wecare/plivo/api`. No Gemini or Vertex secret (those use WIF, see `google-mcp-platform-hub-infra-state`). |
| Hub | `platform-hub` library (risk classes, signed one-use approvals, audit) mounted in `wecare-google-mcp`; GTM, OpenAI Ads, Razorpay, probes. |
| Service worker | None. `_app.tsx` unregisters workers and deletes caches. Tool results cannot land in a public service-worker cache. |

## Register

Columns: Evidence / Missing / Security / Business / Fix / Reuse / New infra / Cost / Depends / Priority / Acceptance / Approval / Status.

### G1. No AI backend or conversation surface (gap)
- Evidence: no AI Lambda live or in repo; AI tables empty.
- Note: the CI provider allow-list (`scripts/provider_allowlist.py`) does not approve the `wecare/ai/` secret prefix, so the code holds no secret ids. They come from SystemConfig `ai.providerSecrets` (`{"openai": "<id>", ...}`). Adding the prefix is an owner provider decision.
- Fix: this branch adds a staff-only API package (`amplify/functions/integrations/ai-workspace`) and `/ws/ai`: chat with history, search and cancellation, MCP Explorer, execution history, approval inbox (also under Settings, view `ai-approvals`), provider status and usage. **Polling-based streaming is built (G12); token-level push, saved prompts, reports and model-driven tool loops are not built.**
- Reuse: AuditLogs, RateLimit, SystemConfig, AIInteractions, Cognito staff pool, `ph_core` approvals.
- New infra: one Lambda `wecare-ai-workspace` (not one per provider) and API routes `/ws-ai/*`. Cost: Lambda and DynamoDB on-demand at staff volume is negligible; model spend is variable and cannot be estimated until usage exists, so a spend limit is mandatory (G5).
- Priority P1. Acceptance: authorization tests (done), live route returns 401 unauthenticated, 403 for Viewer on admin tools. Approval: deploy needs owner OK.
- Status: **built, not deployed** (see `AI-WORKSPACE-DEPLOY.md`).

### G2. One authorization path for all execution modes (done)
- `aw_policy.decide` is called by `aw_exec.Pipeline` for `ai`, `direct` and `workflow` modes. Unknown identity, role, tool or mode deny. Tool policy names roles; Admin has no implicit access. Viewer and Partner are read-only. Operator is read and write only. Money and deploy tools are never model-selectable. Names matching cleanup, fresh start, erase, shell, exec, fetch_url, secret value are unregisterable. Partner tools must be read-only and tenant scoped.
- Acceptance: `tests/python/ai_workspace/test_aw_authorization.py` (negative tests for Viewer, Operator, Partner, Admin, anonymous, AI mode, approvals, replay, audit outage, rate limit).
- Status: **done (code and tests)**. The staff authorizer refuses Partner, so Partner tools are unreachable until a partner route and authorizer are approved.

### G3. MFA is enrolment, not step-up (confirmed limitation)
- Evidence: `lambda_utils/middleware.py` `_has_enrolled_mfa` docstring: a Cognito access token carries no reliable `amr`, so only enrolment is checked, and only when `required_role == 'Admin'`.
- Impact: "sensitive operations require MFA" is enforced as "has a second factor enrolled". The AI handler treats Operators as MFA-absent, so Operators cannot run any state-changing tool.
- Fix (recommendation): step-up challenge per approval, or approval signed by a second admin. Approval: owner. Status: **partly closed (review round 2)**: `POST /ws-ai/approvals/decide` now also requires a recent sign-in. The handler reads `auth_time` (else `iat`) from the already-verified access token payload (shared middleware is unchanged) and answers 401 `step_up_required` when it is older than SystemConfig `ai.approvals.stepUpSeconds` (strict read; default 900, accepted range 60 to 3600, out of range uses 900). Cognito access tokens carry no `amr`, so this proves a recent sign-in, not that a second factor was used in it. A true per-approval challenge is still open.

### G4. Fail-open rate limit and audit (confirmed in code)
- Evidence: `check_rate_limit` fails open by default; `record_audit` returns None on failure and callers continue.
- Fix: the AI pipeline calls the limiter with `fail_closed=True` and refuses any non-read call when the audit write fails. Existing callers unchanged. Status: **done for AI path**.
- Related: `AuditLogsTable` has no TTL enabled although `audit.py` writes `expiresAt` for 180 days. Retention is therefore unlimited. Recommendation only; deleting audit data needs owner OK.

### G5. AI spend limits (gap, partly built)
- `aw_budget` refuses unpriced models and missing limits. `aw_store.Ledger` now enforces them: one conditional DynamoDB ADD per call on `RateLimitTable` (`aiws:budget:all:<day>` and a per-user counter), reserved before the call at the worst case and settled to the actual cost; a failed provider call keeps the whole estimate. `ai.budget` (`dailyMicro`, optional `perUserDailyMicro`) and `ai.prices` must be set or every call is refused. Status: **done in code, nothing configured live**.

### G6. Razorpay abandoned-checkout webhook does not reject bad signatures (confirmed defect)
- Evidence: `razorpay-abandoned-checkout/handler.py` L14-20, L139-150 tags `verified/unverified/unsigned` and never rejects.
- Fix: PR #4042 (draft, mergeable, touches only the handler and its test) enforces it. Not duplicated here. Note the auto-merge bot may merge a non-protected-path PR on its own schedule. Status: **fix pending in #4042**.

### G7. Dastavez authorization (fix merged, runtime unverified)
- Evidence: `dc5972274` "Put Dastavez AI review on the shared customer access gate and server reference (#4017)" is in HEAD. I did not exercise it against the live API. Status: **verify live with an unauthenticated and a wrong-tenant request**.

### G8. GitHub credential (unverified)
- `wecare/github/actions-read` exists (changed 2026-12-23). Whether the exposed token was revoked on GitHub cannot be determined from AWS. Owner decision under `github-actions-read-token-optional-release-gate`. Status: **unverified**.

### G9. Deployment drift (unverified)
- Not checked: needs a build of each Lambda from HEAD compared with live `CodeSha256`. `scripts` already carry release-contract checks. Run per function before any deploy. Status: **unverified**.

### G10. Outbound HTTP follows redirects (confirmed at HEAD)
- Evidence: `gm_common.http_request` and `ph_core.Http.request` use `urllib.request.urlopen` with the default redirect handler; only `ph_gtm` installs `_NoRedirect`. Reported earlier as F5 (blind SSRF). The AI Workspace exposes no URL-fetching tool by design (name filter).
- Fix: a no-redirect opener in both. Touches the deployed MCP Lambda, so it is left for an approved release. Status: **open**.

### G11. Approval key readable by the executing role (recommendation, F3)
- Superseded. Approvals are no longer signed tokens, so there is no approval key. They are records in `AgentApprovalsTable` (`aiappr#<id>`) bound to requester, tenant, tool, SHA-256 of the canonical arguments, resources, risk, expiry and a hash of the Idempotency-Key. `decide` and `consume` are single conditional updates, so an approval is used once, a changed argument matches nothing, the requester cannot approve, and a service identity or model cannot approve. The role has no KMS or secret access for approvals. Status: **done (code and tests)**. Remaining weakness: an approver is anyone in `ai.approvers` with an enrolled MFA factor (G3), not a fresh step-up.

### G12. Model adapters and streaming (built, not deployed)
- Wired: `POST /ws-ai/chat` runs the gateway (`aw_models.py`) behind Cognito staff auth, role check (Admin and Operator only, from `ai.chat.roles`), a per-minute limit on `RateLimitTable`, provider/model allow-list from SystemConfig `ai.models`, data-class boundary, redaction, the spend ledger (G5), a request/usage row and conversation in `AIInteractionsTable` (`aiws#req#`, `aiws#conv#`), and an audit row without prompt text. Adapters: Bedrock Converse, OpenAI, Anthropic, and a shared Vertex `generateContent` adapter registered as both `vertex` and `gemini`.
- Gemini and Vertex are refused unless the provider is enabled AND a successful live probe is recorded (`ai.providerProbes`, under 24 h). The Workload Identity token source is implemented (`aw_google.GoogleTokenSource`, service account `wecare-ai-workspace@`). Live probes passed on 23 Dec 2026 for bedrock, openai, anthropic, gemini and vertex. Gemini runs on Vertex AI only; there is no Gemini Developer API path.
- Allow-list location: the task named `AIProviderPolicyTable`. That table (key `countryCode`, 0 items) is the WhatsApp AI-provider market-pricing policy used by `whatsapp-business-api`, not a model allow-list, so the allow-list is read from SystemConfig `ai.models` instead.
- Streaming-equivalent chat (built, not deployed): `POST /ws-ai/chat` validates, records a `queued` turn in `AIInteractionsTable` and invokes the same Lambda with `InvocationType=Event` (the role may invoke only this function; no Function URL, no new always-on infrastructure). The worker streams from the provider (Bedrock ConverseStream, OpenAI and Anthropic server-sent events; Gemini/Vertex arrives as one chunk because it has no streaming adapter), writes the redacted text to the request item about once a second (the last 48 characters are withheld until the turn ends so a split secret is never shown), and `GET /ws-ai/chat/status?requestId=&offset=` returns the new text, state and cost. The UI polls with back-off. Only the turn's owner can read or cancel it (the key is derived from the caller's subject; another user gets 404). Limits: this is polling at about 1 s granularity, not token-level push; a turn is capped at 270 s and `maxTokens` 4096; at most 5 turns stream at once (reserved concurrency); a queued turn whose worker never starts is failed after 120 s and a running turn with no progress after 300 s (its reservation stays charged). `{"async": false}` keeps the one-shot path.
- Cancellation: `POST /ws-ai/chat/cancel` flips the request from `queued` or `running` to `cancelled` with one conditional update. A streaming worker notices at its next progress write (about 1 s) and closes the provider stream; the budget is settled on what was received (provider-reported usage if it had arrived, otherwise the input estimate plus 1 token per 3 bytes of received text). The reply is not saved. A non-streaming provider call already in flight (Gemini/Vertex, the one-shot path) cannot be recalled and is still charged. A provider error mid-stream keeps the whole worst-case reservation, because the provider may have billed it.
- Chat can attach up to three registered read-only, model-selectable tools (execution mode `ai`); their output is redacted, enveloped as untrusted data and raises the data-class floor to the tool's sensitivity. There is no autonomous tool-calling loop.
### G17. Tool registry governance (done in code)
- Every `ToolPolicy` carries provider, version, input schema (registry), roles, permission text, tenant scope, read/write risk, approval, timeout, rate limit, cost class, idempotency requirement, audit (always) and data sensitivity; `GET /ws-ai/tools` returns them and MCP Explorer shows them. All three registered tools are read-only. There is no shell, arbitrary SDK or network tool, and names matching those are unregisterable. Timeouts are recorded per tool but only the adapters enforce one (25 s provider timeout, 29 s Lambda); an in-process tool body is not preempted.
### G18. Execution modes (done in code)
- AI-assisted (`ai`: chat-attached tools), direct (`direct`: MCP Explorer, no model) and scheduled (`workflow`) all call `Pipeline.execute`. The scheduled entry is a non-HTTP invocation `{"source":"wecare.ai-workspace.workflow","workflow":"<name>"}`; it only runs a workflow enabled in `ai.workflows`, as service identity `svc:<name>` with role Viewer or Operator. A service has no MFA, so non-read tools are refused: scheduled writes cannot happen. The EventBridge/Scheduler target and the lambda:InvokeFunction permission are infrastructure and are not created.
### G19. Scale limits (known)
- The three tables belong to the legacy stack, so this repo cannot define their indexes. The code queries `userId-updatedAt-index` (AIInteractions), `userId-timestamp-index` (AuditLogs) and `kind-createdAt-index` (AgentApprovals) and falls back to the bounded filtered Scan (at most 10 pages) when an index does not exist or the Query fails. The role holds `dynamodb:Query` on exactly those three index ARNs. Status: code and IAM done; **the indexes do not exist yet** (checked read-only on 2026-12-24: no GSIs on any of the three). Owner commands: `AI-WORKSPACE-DEPLOY.md` section 2b. Until then the Scans apply and are fine at one team's volume. `AgentApprovalsTable` and `AIInteractionsTable` have no TTL enabled, so records are kept (AIInteractions request rows now carry `expiresAt`, see round 2 item 6).
- Fixed with the same change: the AuditLogs Scan role condition did not list `details`, which the execution history reads, so it would have been denied; `details` is now listed.
### G13. Google marketing and SEO breadth (gap)
- Read-only Search Console, GA4, Ads and GTM exist in `wecare-google-mcp`. Not built: Merchant Center, Business Profile, PageSpeed, CrUX, BigQuery, Keyword Planner, Measurement Protocol validation, Consent Mode and Enhanced Conversions checks, URL inspection and indexing. Each needs its own OAuth scope or service account; none are added here. Status: **not built**.

### G14. Business intelligence contracts (gap, unverified inputs)
- No metric contract exists. Glue, Athena and BigQuery resources were not enumerated in this pass. Needed first: one doc fixing event identity (Razorpay payment id), currency (INR minor units), time zone (IST), attribution window and consent rules, then views over existing tables. Status: **not built**.

### G15. Reliability (partial)
- Present: SQS DLQs (bulk, inbound, notification, outbound, EventBridge, async failure), PITR on every inspected table, rollback via Lambda `live` alias. Not verified: circuit breakers, provider timeouts per adapter, data-freshness alarms, MCP protocol-compat tests. `wecare-google-mcp` supports `2025-06-18` and `2025-03-26` only.

### G16. Workspace experience
- Done: keyboard-labelled tabs, 44px targets, loading, error, empty, cancel, pagination (25 rows), CSV export with formula neutralisation, no client-side persistence of results or chat text, `Cache-Control: no-store` on every API response, JSON-Schema-driven forms with selects for enums and booleans, an approval inbox with confirmation, and provider status that reads verified only after a passed live probe.
- Open: mobile bottom bar now has 8 destinations (scrolls horizontally below ~360px). Owner may prefer folding AI under Settings instead; that is a one-line change.
- Not tested in a browser here: screen-reader pass, offline state (no service worker, so offline shows network errors), responsive screenshots.

## Second independent review: remaining findings (round 2)
Source: `semantic-review/2026-12-23-230445-pr-4044-4045-security.md`. All items below are code and tests only; nothing is deployed and no AWS resource was changed.
| # | Finding | Fix | Status |
|---|---|---|---|
| 1 | Approver could not see the arguments | `argsView`: redacted (`aw_safety.redact`), canonical, capped at 4096 bytes, stored on the approval and returned by inbox and decide; shown as text in `AiApprovals.tsx` list and confirm dialog | done |
| 2 | No step-up for decisions | recent sign-in required (see G3), 401 `step_up_required`, UI asks to sign in again | done (sign-in age only) |
| 3 | Data class floor was per turn | `dataClassFloor` stored on the conversation, applied from `precheck` through the gateway on every later turn (sync, async start and worker), never lowered; an unreadable value fails closed | done |
| 4 | AIInteractions Scan had no attribute condition | `AiUsageAndHistoryScan` and `AiConversationIndexQuery` now carry `dynamodb:Attributes` (id, kind, userId, title, messages, msgCount, updatedAt, status, model, costMicroUsd) plus `Select: SPECIFIC_ATTRIBUTES`; tests record every scan and query and assert the projection and filter names fit the list. Turn rows hold the prompt in `params` and the reply in `partial`, which no read path can now fetch | done in IaC, **not deployed** |
| 5 | Approval burned when the idempotency claim failed | order is now check (read-only) then claim then consume; a claim failure or duplicate leaves the approval approved, and replay stays impossible (consume is one conditional update, the claim is one-use). Residual: if consume loses a race after the claim, that key is spent and the approval lapses at expiry | done |
| 6 | Request rows unbounded | provider/model/class are validated by `precheck` before any row is written (sync path; async already did); request and turn rows get `expiresAt` = created + 90 days. **`describe-time-to-live` on `stack-wecare-digital-AIInteractionsTable` returns DISABLED (checked read-only 2026-12-24), so the attribute does nothing until the owner enables TTL on `expiresAt`.** Conversations are not expired | code done, **owner action: enable TTL on `expiresAt`** |
| 7 | Viewer saw global usage | `ws.ai_usage_summary` v1.2.0: Admin sees all rows, Operator and Viewer only their own (`scope` field says which) | done |
| 8 | Failed ledger settle was silent | structured `ai_ledger_settle_failed` log line (errorType, provider, model, cost, no content); alarm via a metric filter on that event (not created) | done in code, alarm not created |
## Boundaries kept
No Cloudflare, no restored Workspace MCP, no root-key change, no new permanent credentials, no second MCP server or OAuth client, no new database, no production change. The existing Google MCP endpoint is untouched. A unified endpoint is not justified until the Pipeline serves hub tools too and has been tested with ChatGPT, Kiro and MCP Inspector.

## Owner approvals needed (consolidated)
1. Merge this PR (it only adds files and one nav item; no deploy).
2. Deploy `wecare-ai-workspace`, its role and the 12 `/ws-ai/*` routes with the commands in `AI-WORKSPACE-DEPLOY.md` (the role now also holds Bedrock InvokeModel, GetSecretValue on two named secrets and item access under `aiws#` and `aiappr#`).
3. Set `ai.models`, `ai.prices`, `ai.budget`, `ai.providersEnabled`, `ai.approvers`, `ai.chat` in SystemConfig before any model call.
4. Create the three indexes (G19) and decide Gemini/Vertex service-account scope. Streaming no longer needs a transport decision (G12).
5. Merge #4042 (Razorpay signature) and schedule the no-redirect fix (G10).
6. Decide AuditLogs retention (G4) and MFA step-up approach (G3).

## Deployment record (23 Dec 2026)
- Merged: PR #4044 (squash 5362c95e3). Code deployed from a clean worktree at origin/wecare.digital 59dbced4a; reviewed branch content was identical (`git diff` empty for the AI paths).
- AWS: CloudFormation stack `wecare-ai-workspace` (role `wecare-ai-workspace-role`, log group), Lambda `wecare-ai-workspace` (python3.15 arm64, reserved concurrency 5, alias `live` -> v1), 24 `/ws-ai/*` routes on API `zllr9lrg7j` stage `prod`, per-route throttling merged. Created with SSO AdministratorAccess; no root credentials.
- Frontend: Gen 3 production deployment created 22:58 IST became active; `https://wecare.digital/ws/ai/` returns 200.
- Verified live without credentials: all `/ws-ai` routes answer 401 (no token and junk token); a foreign Origin gets no CORS headers; the Lambda refuses an unknown identity (tools `[]`, 401); no ERROR log lines; AIInteractions and AgentApprovals hold 0 items. An independent validation agent confirmed these.
- NOT verified: any authenticated staff call (needs a Cognito session with MFA), and any model call. No `ai.limits`, price table, `ai.approvers` or `ai.providerSecrets` setting exists in SystemConfig, so chat refuses by design until the owner sets them.
- Rollback: delete the 24 route keys (or move alias `live` away), `aws cloudformation delete-stack --stack-name wecare-ai-workspace`; frontend via `aws amplifygen3 deployment promote` of the previous deployment.
- Open items from the second audit: approvers cannot see argument values (S2), approval inbox is an unordered 100-row sample (S4), `AIInteractions` Scan and AuditLogs PutItem are not attribute/overwrite limited (S1 partial), per-user budget optional, provider-secret to provider binding, Bedrock not pinned to named models.
