# AI Workspace: owner deployment runbook
Nothing in this branch is deployed. Every step below needs the owner. Run from a clean checkout of `origin/wecare.digital` after this PR is merged, with `AWS_PROFILE=wecare-admin` (account 775261844268, us-east-1). Use the `.deployvenv` interpreter for the Python scripts.

## 1. Role and log group (IAM change, owner approval)
```
aws cloudformation deploy --stack-name wecare-ai-workspace --template-file infra/ai-workspace.yml --capabilities CAPABILITY_NAMED_IAM --region us-east-1
```
Review the change set first (`--no-execute-changeset`). The role grants: `bedrock:InvokeModel` (foundation models and this account's inference profiles; narrow it to specific models if preferred, the allow-list in `ai.models` is the application-level control), `secretsmanager:GetSecretValue` and `DescribeSecret` on `wecare/ai/openai-*` and `wecare/ai/anthropic-*` only, `Get/Put/UpdateItem` under `aiws#` on `AIInteractionsTable`, `aiappr#` and `aiidem#` on `AgentApprovalsTable`, an attribute-limited Scan on `AgentApprovalsTable`, `UpdateItem` under `aiws:` on `RateLimitTable`, read of `ai.*` rows on `SystemConfigTable`, `PutItem` and `Scan` on `AuditLogsTable`.

## 2. Function, alias and routes (dry run first)
```
.deployvenv/bin/python scripts/provision_ai_workspace.py            # dry run: prints what would change
.deployvenv/bin/python scripts/provision_ai_workspace.py --apply    # creates the function, `live` alias, 24 route keys, throttles
```
Later code updates: `.deployvenv/bin/python scripts/deploy_all_lambdas.py wecare-ai-workspace --dry-run`, then without `--dry-run`. Never run `deploy_all_lambdas.py` without a function name. Rollback: point `live` at the previous version, or delete the route keys listed in the script.
The CloudFront `/api/*` behaviour strips `/api`, so the browser reaches `/api/ws-ai/...` and the route keys have no `/api`. Cross-check `config/lambda-env-manifest.json` before applying: that file is edited by another workstream, so this branch does not touch it.

## 3. Configuration (SystemConfigTable, key `id`, attribute `value` = JSON string). No model call works until all of these exist
| key | value |
|---|---|
| `ai.models` | `{"allow":{"bedrock":["<model id>"]},"dataClasses":{"bedrock":["public","internal"]}}` (model ids are yours to choose; none are hard-coded) |
| `ai.prices` | `{"<model id>":{"inPerMTok":<micro-USD per 1M input tokens>,"outPerMTok":<micro-USD per 1M output tokens>}}` |
| `ai.budget` | `{"dailyMicro":<int>,"perUserDailyMicro":<int, optional>}` |
| `ai.providersEnabled` | `{"bedrock":true}` (enable one provider at a time) |
| `ai.approvers` | `["<cognito username of each approving administrator>"]` |
| `ai.chat` | `{"roles":["Admin","Operator"],"ratePerMinute":10}` (optional) |
| `ai.providerSecrets` | `{"openai":"wecare/ai/openai","anthropic":"wecare/ai/anthropic"}` (secret string = the API key; the CI provider allow-list does not approve this prefix, see G1) |
| `ai.providerProbes` | written only after a real successful call, e.g. `{"bedrock":{"ok":true,"at":<unix>}}`. Vertex and Gemini additionally need a working WIF token source (not implemented) |
| `ai.workflows` | `{"<name>":{"enabled":true,"tool":"ws.ai_usage_summary","arguments":{"limit":50},"asRole":"Viewer"}}` (optional) |

## 4. Scheduled workflows (optional, new infrastructure)
Create an EventBridge Scheduler or rule targeting `wecare-ai-workspace:live` with input `{"source":"wecare.ai-workspace.workflow","workflow":"<name>"}` and grant `lambda:InvokeFunction` to that rule's principal only. Not created here.

## 5. Verify after deploy (no model spend)
1. Unauthenticated `GET /api/ws-ai/tools` returns 401. A Viewer token on `POST /api/ws-ai/chat` returns 403.
2. `GET /api/ws-ai/models` as an Operator lists only enabled providers; Gemini and Vertex show `selectable:false`.
3. `GET /api/ws-ai/approvals` returns `{"approvals":[]}`.
4. Provider status in `/ws/ai?view=providers` shows `configured` or `not verified`, never verified, until a probe is recorded.
5. Only then send one short chat with a cheap model and confirm the usage row and audit row exist.
