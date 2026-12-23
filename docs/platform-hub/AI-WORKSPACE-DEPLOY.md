# AI Workspace: owner deployment runbook
Nothing in this branch is deployed. Every step below needs the owner. Run from a clean checkout of `origin/wecare.digital` after this PR is merged, with `AWS_PROFILE=wecare-admin` (account 775261844268, us-east-1). Use the `.deployvenv` interpreter for the Python scripts.

## 1. Role and log group (IAM change, owner approval)
```
aws cloudformation deploy --stack-name wecare-ai-workspace --template-file infra/ai-workspace.yml --capabilities CAPABILITY_NAMED_IAM --region us-east-1
```
Review the change set first (`--no-execute-changeset`). The role grants: `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` (foundation models and this account's inference profiles; narrow it to specific models if preferred, the allow-list in `ai.models` is the application-level control), `secretsmanager:GetSecretValue` and `DescribeSecret` on `wecare/ai/openai-*` and `wecare/ai/anthropic-*` only, `Get/Put/UpdateItem` under `aiws#` on `AIInteractionsTable`, `aiappr#` and `aiidem#` on `AgentApprovalsTable`, an attribute-limited Scan on `AgentApprovalsTable`, `UpdateItem` under `aiws:` on `RateLimitTable`, read of `ai.*` rows on `SystemConfigTable`, `PutItem` and `Scan` on `AuditLogsTable`, `Query` on three named secondary indexes (section 2b), and `lambda:InvokeFunction` on `wecare-ai-workspace` and its aliases only (a chat turn starts its own streaming worker; there is no Function URL).

## 2. Function, alias and routes (dry run first)
```
.deployvenv/bin/python scripts/provision_ai_workspace.py            # dry run: prints what would change
.deployvenv/bin/python scripts/provision_ai_workspace.py --apply    # creates the function, `live` alias, 24 route keys, throttles
```
Later code updates: `.deployvenv/bin/python scripts/deploy_all_lambdas.py wecare-ai-workspace --dry-run`, then without `--dry-run`. Never run `deploy_all_lambdas.py` without a function name. Rollback: point `live` at the previous version, or delete the route keys listed in the script.
The CloudFront `/api/*` behaviour strips `/api`, so the browser reaches `/api/ws-ai/...` and the route keys have no `/api`. Cross-check `config/lambda-env-manifest.json` before applying: that file is edited by another workstream, so this branch does not touch it.

The provisioner also sets the function timeout to 300 s (streaming turns run up to about 270 s; the HTTP routes keep the 29 s API limit) and an async invoke config of 0 retries, 300 s event age, so Lambda never re-runs a billable turn. Reserved concurrency stays 5, so at most 5 turns stream at once; raise `RESERVED_CONCURRENCY` if the team grows.
## 2b. Secondary indexes (owner commands; the tables belong to the legacy stack, not to this repo)
The code queries these indexes and falls back to a bounded Scan when they do not exist, so it works before and after. Creating an index backfills in the background, on-demand tables bill for the storage and writes. Run one at a time and wait for `IndexStatus` ACTIVE (`aws dynamodb describe-table --table-name <t> --query 'Table.GlobalSecondaryIndexes[].[IndexName,IndexStatus]'`).
```
aws dynamodb update-table --table-name stack-wecare-digital-AIInteractionsTable \
  --attribute-definitions AttributeName=userId,AttributeType=S AttributeName=updatedAt,AttributeType=N \
  --global-secondary-index-updates '[{"Create":{"IndexName":"userId-updatedAt-index","KeySchema":[{"AttributeName":"userId","KeyType":"HASH"},{"AttributeName":"updatedAt","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}}}]'
aws dynamodb update-table --table-name stack-wecare-digital-AuditLogsTable \
  --attribute-definitions AttributeName=userId,AttributeType=S AttributeName=timestamp,AttributeType=S \
  --global-secondary-index-updates '[{"Create":{"IndexName":"userId-timestamp-index","KeySchema":[{"AttributeName":"userId","KeyType":"HASH"},{"AttributeName":"timestamp","KeyType":"RANGE"}],"Projection":{"ProjectionType":"INCLUDE","NonKeyAttributes":["resourceType","resourceId","action","details"]}}}]'
aws dynamodb update-table --table-name stack-wecare-digital-AgentApprovalsTable \
  --attribute-definitions AttributeName=kind,AttributeType=S AttributeName=createdAt,AttributeType=N \
  --global-secondary-index-updates '[{"Create":{"IndexName":"kind-createdAt-index","KeySchema":[{"AttributeName":"kind","KeyType":"HASH"},{"AttributeName":"createdAt","KeyType":"RANGE"}],"Projection":{"ProjectionType":"ALL"}}}]'
```
Check the table's billing mode first: if it is provisioned, add `ProvisionedThroughput` to each `Create`. The AuditLogs `timestamp` type must match the table's existing attribute (this repo writes ISO strings; confirm with one `get-item`). The AIInteractions index holds conversation text (projection ALL) so it carries the same sensitivity as the table.
## 3. Configuration (SystemConfigTable, key `id`, attribute `value` = JSON string). No model call works until all of these exist
| key | value |
|---|---|
| `ai.models` | `{"allow":{"bedrock":["<model id>"]},"dataClasses":{"bedrock":["public","internal"]}}` (model ids are yours to choose; none are hard-coded) |
| `ai.prices` | `{"<model id>":{"inPerMTok":<micro-USD per 1M input tokens>,"outPerMTok":<micro-USD per 1M output tokens>}}` |
| `ai.budget` | `{"dailyMicro":<int>,"perUserDailyMicro":<int, optional>,"monthlyMicro":<int, optional>}` (monthly = calendar month UTC, counter `aiws:budget:month:YYYYMM` on RateLimit, 40-day TTL) |
| `ai.providersEnabled` | `{"bedrock":true}` (enable one provider at a time) |
| `ai.approvers` | `["<cognito username of each approving administrator>"]` |
| `ai.chat` | `{"roles":["Admin","Operator"],"ratePerMinute":10}` (optional) |
| `ai.providerSecrets` | `{"openai":"wecare/ai/openai","anthropic":"wecare/ai/anthropic"}` (secret string = the API key as plain text, or the JSON object the platform hub uses: `{"OPENAI_API_KEY":"..."}` / `{"api_key":"..."}`; the CI provider allow-list does not approve this prefix, see G1) |
| `ai.providerProbes` | written only after a real successful call, e.g. `{"bedrock":{"ok":true,"at":<unix>}}`. Vertex and Gemini additionally need a working WIF token source (not implemented) |
| `ai.workflows` | `{"<name>":{"enabled":true,"tool":"ws.ai_usage_summary","arguments":{"limit":50},"asRole":"Viewer"}}` (optional) |

## 4. Scheduled workflows (optional, new infrastructure)
Create an EventBridge Scheduler or rule targeting `wecare-ai-workspace:live` with input `{"source":"wecare.ai-workspace.workflow","workflow":"<name>"}` and grant `lambda:InvokeFunction` to that rule's principal only. Not created here.

## 5. Verify after deploy (no model spend)
1. Unauthenticated `GET /api/ws-ai/tools` returns 401. A Viewer token on `POST /api/ws-ai/chat` returns 403.
2. `GET /api/ws-ai/models` as an Operator lists only enabled providers; Gemini and Vertex show `selectable:false`.
3. `GET /api/ws-ai/approvals` returns `{"approvals":[]}`.
4. Provider status in `/ws/ai?view=providers` shows `configured` or `not verified`, never verified, until a probe is recorded.
5. `POST /api/ws-ai/chat` returns 202 `queued`; `GET /api/ws-ai/chat/status?requestId=` moves `queued` to `running` to `completed` with `delta` text, and another user's token gets 404 for the same id. Check `aws lambda get-function-event-invoke-config --function-name wecare-ai-workspace` shows `MaximumRetryAttempts: 0`.
6. Only then send one short chat with a cheap model and confirm the usage row and audit row exist.
