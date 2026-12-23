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
- Fix: this branch adds a staff-only API package (`amplify/functions/integrations/ai-workspace`) and `/ws/ai` (MCP Explorer, providers, usage). **Conversations, streaming, saved prompts, workflows, reports and approvals UI are not built.**
- Reuse: AuditLogs, RateLimit, SystemConfig, AIInteractions, Cognito staff pool, `ph_core` approvals.
- New infra: one Lambda `wecare-ai-workspace` (not one per provider) and API routes `/ws-ai/*`. Cost: Lambda and DynamoDB on-demand at staff volume is negligible; model spend is variable and cannot be estimated until usage exists, so a spend limit is mandatory (G5).
- Priority P1. Acceptance: authorization tests (done), live route returns 401 unauthenticated, 403 for Viewer on admin tools. Approval: deploy needs owner OK.
- Status: **partial**.

### G2. One authorization path for all execution modes (done)
- `aw_policy.decide` is called by `aw_exec.Pipeline` for `ai`, `direct` and `workflow` modes. Unknown identity, role, tool or mode deny. Tool policy names roles; Admin has no implicit access. Viewer and Partner are read-only. Operator is read and write only. Money and deploy tools are never model-selectable. Names matching cleanup, fresh start, erase, shell, exec, fetch_url, secret value are unregisterable. Partner tools must be read-only and tenant scoped.
- Acceptance: `tests/python/ai_workspace/test_aw_authorization.py` (negative tests for Viewer, Operator, Partner, Admin, anonymous, AI mode, approvals, replay, audit outage, rate limit).
- Status: **done (code and tests)**. The staff authorizer refuses Partner, so Partner tools are unreachable until a partner route and authorizer are approved.

### G3. MFA is enrolment, not step-up (confirmed limitation)
- Evidence: `lambda_utils/middleware.py` `_has_enrolled_mfa` docstring: a Cognito access token carries no reliable `amr`, so only enrolment is checked, and only when `required_role == 'Admin'`.
- Impact: "sensitive operations require MFA" is enforced as "has a second factor enrolled". The AI handler treats Operators as MFA-absent, so Operators cannot run any state-changing tool.
- Fix (recommendation): step-up challenge per approval, or approval signed by a second admin. Approval: owner. Status: **open**.

### G4. Fail-open rate limit and audit (confirmed in code)
- Evidence: `check_rate_limit` fails open by default; `record_audit` returns None on failure and callers continue.
- Fix: the AI pipeline calls the limiter with `fail_closed=True` and refuses any non-read call when the audit write fails. Existing callers unchanged. Status: **done for AI path**.
- Related: `AuditLogsTable` has no TTL enabled although `audit.py` writes `expiresAt` for 180 days. Retention is therefore unlimited. Recommendation only; deleting audit data needs owner OK.

### G5. AI spend limits (gap, partly built)
- `aw_budget` refuses unpriced models and missing limits. No limit or price table is configured in SystemConfig yet, so no model call can run. Owner must set `ai.limits` and prices. Status: **primitive done, not wired to a model call**.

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
- The AI handler only reads an approval key when `AI_APPROVAL_SECRET_ID` is set. It is unset, so no state-changing tool can run. Target design: KMS `Sign` for approvers, `Verify` only for the Lambda. Status: **open by design (fails closed)**.

### G12. Model adapters and streaming (gap)
- OpenAI and Anthropic secrets exist; Bedrock needs an IAM statement; Gemini and Vertex need a WIF service account without project-wide roles (earlier finding F1). HTTP API v2 buffers responses, so streaming needs a Lambda Function URL with response streaming or a WebSocket. Both are architecture decisions. Status: **gateway library built, not wired to a route or deployed** (`aw_models.py`: Bedrock Converse, OpenAI and Anthropic adapters behind one `Gateway.chat` with allow-list, data-class boundary, redaction, priced budget check and a content-free usage row; Vertex and Gemini return 501 until a WIF probe from the Lambda role succeeds; streaming still undecided). The Providers tab reports `configured` or `not_configured` from secret metadata and `connected` only with a live probe in the last 24 hours.

### G13. Google marketing and SEO breadth (gap)
- Read-only Search Console, GA4, Ads and GTM exist in `wecare-google-mcp`. Not built: Merchant Center, Business Profile, PageSpeed, CrUX, BigQuery, Keyword Planner, Measurement Protocol validation, Consent Mode and Enhanced Conversions checks, URL inspection and indexing. Each needs its own OAuth scope or service account; none are added here. Status: **not built**.

### G14. Business intelligence contracts (gap, unverified inputs)
- No metric contract exists. Glue, Athena and BigQuery resources were not enumerated in this pass. Needed first: one doc fixing event identity (Razorpay payment id), currency (INR minor units), time zone (IST), attribution window and consent rules, then views over existing tables. Status: **not built**.

### G15. Reliability (partial)
- Present: SQS DLQs (bulk, inbound, notification, outbound, EventBridge, async failure), PITR on every inspected table, rollback via Lambda `live` alias. Not verified: circuit breakers, provider timeouts per adapter, data-freshness alarms, MCP protocol-compat tests. `wecare-google-mcp` supports `2025-06-18` and `2025-03-26` only.

### G16. Workspace experience
- Done: keyboard-labelled tabs, 44px targets, loading, error, empty, cancel, pagination (25 rows), CSV export with formula neutralisation, no client-side persistence of results.
- Open: mobile bottom bar now has 8 destinations (scrolls horizontally below ~360px). Owner may prefer folding AI under Settings instead; that is a one-line change.
- Not tested in a browser here: screen-reader pass, offline state (no service worker, so offline shows network errors), responsive screenshots.

## Boundaries kept
No Cloudflare, no restored Workspace MCP, no root-key change, no new permanent credentials, no second MCP server or OAuth client, no new database, no production change. The existing Google MCP endpoint is untouched. A unified endpoint is not justified until the Pipeline serves hub tools too and has been tested with ChatGPT, Kiro and MCP Inspector.

## Owner approvals needed (consolidated)
1. Merge this PR (it only adds files and one nav item; no deploy).
2. Deploy `wecare-ai-workspace` with a scoped role (read on the three secrets' metadata, read/write on SystemConfig idempotency rows, AuditLogs put, RateLimit update) and `/ws-ai/*` routes.
3. Set `ai.limits`, `ai.approvers`, price table in SystemConfig before any model call.
4. Decide streaming transport (G12) and Gemini/Vertex service-account scope.
5. Merge #4042 (Razorpay signature) and schedule the no-redirect fix (G10).
6. Decide AuditLogs retention (G4) and MFA step-up approach (G3).
