# Platform hub

One policy, audit and capability layer over the services WECARE.DIGITAL runs. It reuses the
connections that already exist and adds adapters only where something is missing.

## What exists and what is reused

| Need | Reused | Built here |
|---|---|---|
| AWS | `aws-mcp` server (profile `wecare-prod`), IAM Identity Center | probes, capability evidence |
| GitHub | existing `gh` login | probes; Google-side Actions OIDC provider (`workflow-templates/`; repo CI policy allows only 3 workflows) |
| Razorpay | `wecare/razorpay/api`, `razorpay_verify.py`, `razorpay_refund.py` | read-only payments/settlements, attribution maths |
| OpenAI Ads | `wecare/openai-conversions-api` (same secret as `lambda_utils.openai_capi`) | event validation, `validate_only` probe, pixel audit |
| Google GA4 / Search Console / Ads | `wecare-google-mcp` (owner OAuth, read-only) | none yet |
| Google Tag Manager | none (no MCP, no CLI) | web + server container adapter |
| Workspace MCP | deliberately retired, **not restored** | |
| Cloudflare | excluded | |

There is no second MCP server and no second OAuth client. The hub is a library
(`amplify/functions/integrations/platform-hub/`) mounted into `wecare-google-mcp`:

```python
import ph_hub
HUB = ph_hub.build_gateway()                      # reads env + Secrets Manager lazily
# gm_mcp tools/list : gm_tools.TOOLS + HUB.list_tools()
# gm_mcp tools/call : if name in HUB.tools: return ph_hub.mcp_call(HUB, owner, name, arguments)
```

Packaging: `scripts/package_platform_hub.py` builds one flat zip of both source directories.

## Policy (enforced once, in `ph_core.Gateway`)

| Risk | Examples | Rule |
|---|---|---|
| `read` | list containers, audit tracking, list payments | allowed |
| `write` | create GTM tag, send conversion events | off unless `PLATFORM_HUB_WRITES=enabled` **and** signed approval |
| `budget` | campaign budget, bid, status | same as write (no budget tool exists yet) |
| `financial` | refund, payout | same; refunds stay in `razorpay_refund` |
| `deploy` | publish / roll back a GTM container | same |
| `destructive` | delete a GTM tag | same |

Approvals are HMAC-signed, bound to one tool and the SHA-256 of its exact arguments, expire in at
most 15 minutes, and are one-use (DynamoDB conditional put; the store fails closed). A human mints
one out of band: `scripts/platform_hub.py approve --tool gtm_publish_version --args '{...}' --approver you`.
Every write tool is also dry-run by default, so a token for a dry run cannot be replayed live
(`dry_run` is part of the hashed arguments).

Audit: one JSON line per call (actor hash, tool, risk, decision, outcome, approver, `argsSha256`).
Arguments and secrets are never logged.

## Credentials and isolation

* Google: Workload Identity Federation from the Lambda role, then impersonation of a service
  account, asking for only the scope each tool needs, 15-minute tokens. No Google key on this
  path (`ph_google_auth.WifTokenProvider`). Setup: `SETUP-GOOGLE.md`.
* AWS: SSO role (operator) and the Lambda role (runtime). GitHub Actions to Google: OIDC provider `github-actions`
  pinned to repository id 1342943014 and the `production` environment; activating a workflow needs an owner CI-policy change.
* OpenAI Ads, Razorpay, Bing: static keys in Secrets Manager (these providers offer nothing
  short-lived). Each is read by name only; the hub policy lists the three secrets it may read.
* Microsoft Advertising uses a delegated refresh token (no workload identity exists for it).
* Each adapter takes its own credential provider; none can see another's secret. All share one
  Lambda role, so isolation is by IAM resource list and code path, not by process.

## Trust rules for money

A webhook body is a trigger, not evidence (the webhook secret is in public git history, see
`razorpay_verify.py`). Attribution and ROAS use only payments that an authenticated Razorpay GET
reports as `captured`, net of refunds. Cross-currency revenue is never converted. CAC counts
distinct paying customers in the window, not verified first-time buyers.

## Capability evidence

`scripts/platform_hub.py probe` makes real read-only calls and records ok/failed per probe in
`evidence.json`. `matrix` renders `CAPABILITY_MATRIX.md`. Rules (`ph_capability.py`):

* registered: declared. configured: secret exists with non-empty keys. authenticated: a real
  credential exchange succeeded. tested: every required functional probe succeeded.
* operational: tested, evidence under 7 days old, no newer failure, adapter implemented, **and**
  proven on the path that serves it. For hub services that path is the deployed Lambda
  (`operational_path="production"`), so laptop probes stop at "tested".
* Mocked tests never raise a stage; they appear in their own column.

## Not built yet

Google Ads mutations, Merchant Center, BigQuery, Vertex AI, Firebase, Bing/Microsoft Advertising,
UET, Bing Webmaster adapter (probe only), IndexNow, Meta Ads, JSON-LD generation and sitemap/canonical
auditing, a Razorpay refund wrapper, and tool wiring inside `gm_mcp`. The matrix lists each with its blocker.
