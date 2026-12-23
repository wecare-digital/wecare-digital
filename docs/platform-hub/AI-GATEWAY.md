# Unified AI gateway

Evidence: `python scripts/ai_gateway_audit.py` writes `docs/platform-hub/ai-gateway-audit.json` (no secret values, no model invocation).

## Routing rules
| Need | Route | Credential |
|---|---|---|
| OpenAI models | OpenAI Platform API | `wecare/ai/openai` (field `OPENAI_API_KEY`) |
| Claude via Anthropic | Anthropic API | `wecare/ai/anthropic` (field `api_key`) |
| Claude, Nova, OpenAI-on-Bedrock, Mistral and others inside AWS | Amazon Bedrock | IAM role, no key |
| Gemini, Vertex AI | Vertex AI through Workload Identity Federation | none stored (the stored Google key correctly returns 403 for the Generative Language API) |
| Kiro, Claude Code | Same remote MCP URL, `https://wecare.digital/api/integrations/google/mcp` | per-client OAuth |

Model lists are fetched at run time (`bedrock:ListFoundationModels`, `ListInferenceProfiles`, `GET /v1/models`). Nothing in the repo lists model names.

## Three separate facts per Bedrock model
1. Catalog: the model appears in this region's list.
2. Entitlement: `GetFoundationModelAvailability` authorization/agreement state.
3. IAM: `bedrock:InvokeModel` allowed for the specific calling role (policy simulation, one call per model).

Audit result on 24 Dec 2026 (us-east-1): 131 catalog models, 110 system inference profiles, 87 ACTIVE text-output candidates, all entitled and allowed for the SSO administrator role. That says nothing about the Lambda role that will run the gateway. Run the audit again with `--principal-arn` set to that role before any model is routed to it. No real invocation has been made; that is a paid test.

## Controls (apply before any routing code ships)
- Allow-list of model ids per task class, stored in config and resolved against the live catalog; an id that disappears falls back to the next allowed id.
- Per-request `max_tokens` ceiling and a daily token budget per provider; hard stop at budget.
- Privacy boundary: customer PII, payment data, Aadhaar-style identifiers and legal matter text never go to a provider that is not on the approved list for that data class. Dastavez legal text stays on Bedrock in-region unless the owner approves otherwise.
- Paid test calls need a signed one-use approval (`approve` in `platform_hub.py`), one call, capped tokens.
- Provider errors are logged by type and HTTP status only. Prompts and completions are not logged.

## Bedrock Agents, Knowledge Bases, Flows, AgentCore: not proposed
Inventories are empty (confirmed by `aws_inventory_audit.py`). The existing Google MCP Lambda plus the hub gateway already provides tool routing, OAuth, approval gating and audit. An AgentCore Runtime or Gateway would duplicate that and add a second OAuth and policy surface. A Knowledge Base needs a vector store (OpenSearch Serverless has a standing minimum charge of about two OCUs, order of USD 350/month at list price) and a document corpus that has been classified for privacy. Revisit only if a concrete retrieval use case with an owner-approved corpus appears. Decision: do not deploy.
