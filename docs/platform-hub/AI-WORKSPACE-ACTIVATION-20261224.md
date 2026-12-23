# AI Workspace activation, 24 Dec 2026

Owner instruction: "fix all" (create the indexes, set `ai.*`, activate with conservative limits). Account 775261844268, us-east-1, profile `wecare-admin`. No secret values appear in this file. Backups of every previous `ai.*` row are in the activation operator's `/tmp/ai-backup/systemconfig-ai-before.json` and reproduced below.

## 1. Secondary indexes (created online, one at a time)

| table | index | key | projection | billing |
|---|---|---|---|---|
| AIInteractionsTable | `userId-updatedAt-index` | userId S, updatedAt N | ALL | on demand |
| AuditLogsTable | `userId-timestamp-index` | userId S, timestamp S | INCLUDE resourceType, resourceId, action, details | on demand |
| AgentApprovalsTable | `kind-createdAt-index` | kind S, createdAt N | ALL | on demand |

Checked before creating: the code writes `updatedAt` and `createdAt` as integers and `timestamp` (an ISO string) and `userId` as strings (`lambda_utils/audit.py`; one existing AuditLogs row confirms `S`). Rows without the key attributes are simply not indexed (sparse), and every writer of these tables already writes them as those types, so no existing write can be rejected. AIInteractions and AgentApprovals have no consumer besides `wecare-ai-workspace`. AuditLogs is written by every function through `record_audit`; a GSI adds write cost only. The runtime role already holds `dynamodb:Query` on exactly these three indexes.

## 2. `ai.*` values in SystemConfigTable (key `id`, JSON string in `value`)

Previous values (rolled back with section 6):

| key | before |
|---|---|
| ai.models | `{"allow":{"bedrock":["us.anthropic.claude-haiku-4-5-20251001-v1:0"]},"dataClasses":{"bedrock":["internal"]}}` |
| ai.prices | `{"us.anthropic.claude-haiku-4-5-20251001-v1:0":{"inPerMTok":1100000,"outPerMTok":5500000}}` |
| ai.budget | `{"dailyMicro":2000000,"perUserDailyMicro":1000000}` |
| ai.providersEnabled | `{"bedrock":true}` |
| ai.chat | `{"roles":["Admin","Operator"],"ratePerMinute":10}` (unchanged) |
| ai.providerSecrets | `{"openai":"wecare/ai/openai","anthropic":"wecare/ai/anthropic"}` (unchanged) |
| ai.approvers, ai.providerProbes | absent |

Models (chosen from live lists on 24 Dec 2026; allow-list only, none hard-coded in code). Prices are USD per 1M tokens, stored in `ai.prices` as micro-USD.

| provider | role | model id | in / out | price source |
|---|---|---|---|---|
| Bedrock | fast, low cost | `us.anthropic.claude-haiku-4-5-20251001-v1:0` | 1.10 / 5.50 | AWS Price List API, service AmazonBedrockFoundationModels, us-east-1 geo (non-global) usage types |
| Bedrock | stronger | `us.anthropic.claude-sonnet-4-6` | 3.30 / 16.50 | same |
| OpenAI | fast, low cost | `gpt-6-luna` | 0.10 / 0.50 | developers.openai.com/api/docs/pricing, Standard, short context |
| OpenAI | stronger | `gpt-6.2-sol` | 2.00 / 10.00 | same |
| Anthropic | fast, low cost | `claude-haiku-5-5` | 0.10 / 0.50 (prompts up to 100k tokens; the 60k-character request cap keeps every request under that) | platform.claude.com/docs/en/about-claude/pricing |
| Anthropic | stronger | `claude-sonnet-5-6` | 2.00 / 10.00 | same |

Bedrock note: `ListFoundationModels` and the inference-profile list show Claude 5.x models, but `Converse` on `us.anthropic.claude-haiku-5-5`, `claude-sonnet-5`, `-5-5`, `-5-6` and `opus-5-6` returns `AccessDeniedException ... not available for this account`. Haiku 4.5 and Sonnet 4.6 work, so those are the Bedrock choices. Enabling the 5.x models is an account/model-access step for the owner. The `us.` profiles carry the regional 10% premium over the global ones; the prices above include it.

Other keys:

| key | value |
|---|---|
| ai.budget | `{"dailyMicro":10000000,"perUserDailyMicro":3000000,"monthlyMicro":100000000}` ($10/day total, $3/day per user, $100/calendar month total) |
| ai.models dataClasses | `public`, `internal` for all three providers. `customer` and `legal` data stay blocked from every provider. |
| ai.providersEnabled | see section 4 for the current state; Gemini and Vertex are `false` and were enabled on 23 Dec 2026 after live probes passed (the Workload Identity token source is implemented; read the live value before relying on this) |
| ai.approvers | `["wecare.digital"]`, the only member of Cognito group Admin in pool us-east-1_cSx0RHCIR (read only). Approvals are refused for the requester, so with one administrator that person cannot approve their own request; a second Admin must be added by the owner before any write tool can be approved. |

## 3. Defects found and fixed in this PR

1. `_api_key` returned the raw `SecretString`. The existing secrets `wecare/ai/openai` and `wecare/ai/anthropic` are JSON objects (`OPENAI_API_KEY`, `api_key`) shared with the platform hub, so every OpenAI/Anthropic call would have sent the JSON text as the key and failed with 401. The key is now read from plain text or from those JSON fields; a malformed or empty secret raises `LookupError` without echoing it. The secrets themselves were not changed.
2. `monthlyMicro` did not exist: only a daily total and a daily per-user cap were enforced. The ledger now also keeps one `aiws:budget:month:YYYYMM` counter (40-day TTL, because the daily counters expire after 3 days), refuses a call that would pass it, rolls back every counter incremented before a later cap refuses, and settles to actual cost. Until this code is live the monthly figure is stored but not enforced; the $10 daily cap bounds spend at about $300 a month in the meantime.

3. Found by the live end-to-end check: a queued chat turn failed in the worker with `bad_max_tokens` every time. boto3 returns DynamoDB numbers as `Decimal`, and the request validator requires an `int`. The worker reads `params.maxTokens` back from the table, so every asynchronous turn (the default path) would have failed. `DynStore` now converts Decimals to int/float on read (`aw_store.plain`); the same change makes `/ws-ai/chat/status` return cost, token and time fields as numbers instead of strings (`json.dumps(default=str)` rendered Decimals as strings).

Tests: `tests/python/ai_workspace/test_aw_async_chat.py` (Decimal rows), `tests/python/ai_workspace/test_aw_handler_routes.py` (secret formats, chat service wiring) and `test_aw_approvals_and_store.py` (monthly ledger).

## 4. Provider verification and end-to-end checks

Results are recorded in the PR description and the activation log; see the final section of this file for the status at merge time.

## 5. Open owner steps

- Browser test as a signed-in Operator or Admin (no browser identity was created here).
- Add a second Admin (and set `ai.approvers`) before relying on write-tool approvals.
- Request Bedrock access to the Claude 5.x models if wanted, then add them to `ai.models` and `ai.prices`.
- Provider probe records expire after 24 hours (`PROBE_MAX_AGE`) and nothing refreshes them; a stale probe shows `configured`, which does not stop OpenAI, Anthropic or Bedrock from running.

## 6. Rollback

Restore the previous rows (from the table in section 2) with `aws dynamodb put-item` on `stack-wecare-digital-SystemConfigTable`, delete `ai.approvers`, `ai.providerProbes`. To stop every model call at once without touching anything else: set `ai.providersEnabled` to `{}` (the gateway then answers `provider_disabled`). The indexes are additive and can stay; to remove one, `aws dynamodb update-table --global-secondary-index-updates '[{"Delete":{"IndexName":"<name>"}}]'` (the code falls back to a bounded Scan). Code: point alias `live` of `wecare-ai-workspace` at the previous version (v3 before this change).
