# Owner actions, commands and acceptance tests

Everything below needs your approval. Nothing here has been run, except where marked **done**.
AWS commands use the SSO profile `wecare-admin` (AdministratorAccess, short-lived). No root key is used or touched.
Run `aws sso login --profile wecare-admin` first.

## 0. Already done (verified)
| Item | Evidence |
|---|---|
| Google WIF provider `aws-lambda`, exact role `wecare-google-mcp-role` | `gcloud iam workload-identity-pools providers describe aws-lambda --workload-identity-pool=wecare-platform-pool --location=global --project=wecaredigitalbw` |
| Impersonation binding on `wecare-google-mcp@...` for that role only | `gcloud iam service-accounts get-iam-policy wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` |
| GitHub provider `github-actions` (repo id 1342943014, environment `production`), SA `wecare-ci-check@` with no roles | same describe, provider `github-actions` |
| GitHub environment `production` (required reviewer, branch `wecare.digital` only) and two repo variables | `gh api repos/wecare-digital/wecare-digital/environments/production` |
| AWS stack `wecare-google-mcp`: CMK, table (deletion protection, PITR, TTL), log group, role | `aws cloudformation describe-stacks --stack-name wecare-google-mcp --profile wecare-admin` |
| Secret `wecare/google/mcp-oauth` (only `client_secret`, CMK-encrypted) | `aws secretsmanager describe-secret --secret-id wecare/google/mcp-oauth --profile wecare-admin` |
| Google Ads developer token present (22 chars, not a placeholder); `manager_customer_id` present | length and shape only; never printed. Whether Google accepts it, and its access level, is only known after the first live Ads call |
| Exposed GitHub PAT | both the exposed version and the current `wecare/github/actions-read` token return HTTP 401, so the exposed one is dead. The release gate now runs unauthenticated; create a new read-only fine-grained PAT only if you want it authenticated |
Two corrections to earlier work, both fixed in this PR: the merged key policy blocked DynamoDB table creation for the deployer (first stack attempt rolled back; the failed stack, an empty table and an unused key were cleaned up, the key is pending deletion until 2026-12-30), and the CI policy forbids extra workflows, so the two I drafted are now templates under `workflow-templates/`.

## 1. Merge the PR (your OK)
The PR is a draft so auto-merge cannot take it. After CI is green and you agree: `gh pr ready <n>`.

## 2. Front door: OAuth discovery URLs (your OK, changes the production CloudFront)
Adds three exact paths that ChatGPT-style clients probe. Follow `docs/runbooks/gen3-cutover.md` "Changing the front door" (change set, never a direct update).
Expect only: 1 new CloudFront Function and 3 new cache behaviors. Then `python3 scripts/google_mcp_acceptance.py` must show both path-insertion discovery checks passing.

## 3. Deploy the connector (your OK, creates a public endpoint)
```bash
export AWS_PROFILE=wecare-admin AWS_REGION=us-east-1
python scripts/provision_google_mcp.py --owner-email wecare.digital.bw@gmail.com            # dry run, review
python scripts/provision_google_mcp.py --owner-email wecare.digital.bw@gmail.com --apply    # Lambda, alias live, 10 routes, throttles
python scripts/google_mcp_acceptance.py --register                                          # automated checks, no login
```
Code updates later: `python scripts/deploy_all_lambdas.py wecare-google-mcp`. Rollback: `aws lambda update-alias --function-name wecare-google-mcp --name live --function-version <previous>`.

## 4. Google console (UI)
1. APIs & Services > OAuth consent screen > Data access: add `.../auth/tagmanager.readonly` (and keep the three existing read scopes).
2. Credentials > OAuth client `WECARE.DIGITAL`: confirm redirect URI `https://wecare.digital/api/integrations/google/oauth/callback`.

## 5. Connect ChatGPT and run the authenticated acceptance tests
Settings > Connectors > add `https://wecare.digital/api/integrations/google/mcp`, sign in as `wecare.digital.bw@gmail.com`, accept all four read scopes. Then ask:
| # | Prompt | Pass when |
|---|---|---|
| 1 | "List my Tag Manager containers" | returns `GTM-TXZ8JT78` (web) and `GTM-NPR6TB98` (server) |
| 2 | "List the tags in the web container's default workspace" | tag 3, 29, 30, 32, 34, 36; no secret values |
| 3 | "List the server container's clients and tags" | the Meta CAPI tag with its token shown as `[redacted]` |
| 4 | "Audit tracking for GTM-TXZ8JT78 on https://wecare.digital/" | findings include `OPENAI_SITE_AND_GTM_BOTH`, `OPENAI_DEBUG_ENABLED` until section 7 is done; afterwards zero errors |
| 5 | "Run platform_federation_check" | `federated: true`, service account `wecare-google-mcp@...`, about 899 s |
| 6 | "List GA4 properties", "list Search Console sites", "list accessible Google Ads customers" | each returns data; if Ads fails, the message names the cause (developer token access level or manager id) |
| 7 | "Audit the schema of https://wecare.digital/" | `schema_audit_url` returns types and 0 errors |
| 8 | Ask it to publish a GTM version | refused: no such tool exists in this deployment |
Record the results with `python scripts/platform_hub.py record --service google-tag-manager --stage tested --probe production_mcp --detail "ChatGPT tests 1-8 passed"` only after they pass. Operational status needs production-path evidence.

## 6. Writes, only when you want them (your OK each time)
```bash
# one-time: approval key and policy
aws cloudformation deploy --stack-name wecare-platform-hub --template-file infra/platform-hub.yml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides AttachPolicy=true --profile wecare-admin --region us-east-1
# GTM UI: add wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com as Account User; web container Edit (Publish only for the publish step)
python scripts/hub_writes_switch.py status --profile wecare-admin
python scripts/hub_writes_switch.py enable --profile wecare-admin --apply     # merges one variable, carries the rest
python scripts/platform_hub.py --profile wecare-admin approve --tool gtm_set_tag_paused --approver you --args '{...}'   # one token per call, 5 minutes, single use
```
Afterwards: `python scripts/hub_writes_switch.py disable --profile wecare-admin --apply`, and lower the GTM permission again.

## 7. OpenAI pixel and conversions
See `OPENAI-TRACKING-MIGRATION.md`. Short form: decide whether pixel `RQbAvk8...` is wanted, merge the preserved site patch, run
`python scripts/platform_hub.py --profile wecare-admin gtm-plan --site-pixel SeJnm9pfoyex1LyNkDzsbM --site-pixel RQbAvk8osPsNoQvWJBtJWE`,
apply with approvals, publish with approval, re-audit. For server-side events create the secret and apply the webhook role stack:
```bash
aws secretsmanager create-secret --profile wecare-admin --region us-east-1 --name wecare/openai-conversions-api \
  --kms-key-id arn:aws:kms:us-east-1:775261844268:key/9b5b8734-9968-4464-90a9-329dad12c1a9 --secret-string file:///dev/stdin   # paste {"api_key":"..."}, Ctrl-D
aws cloudformation deploy --stack-name wecare-razorpay-webhook-role --template-file infra/razorpay-webhook-role.yml --capabilities CAPABILITY_NAMED_IAM --profile wecare-admin --region us-east-1
python scripts/platform_hub.py --profile wecare-admin probe --service openai-ads      # capi_validate_only must pass (validate_only, stores nothing)
```
The second command changes the payment webhook's IAM role: review its change set first (`--no-execute-changeset`).

## 8. Later, in this order (deferred by you)
1. Activate GitHub-to-Google federation check: needs a CI-policy change to allow a fourth workflow; template in `workflow-templates/`.
2. Rotate the stored `automation@` service-account key (it is GTM account admin with publish on the web container) and retire `wecare/seo/google-oauth`'s private key once SEO tooling uses WIF.
3. AWS root access key remediation, as the final hardening step.
## 9. Added 24 Dec 2026 (platform-hub integration branch)
Done and verified, no approval needed:
| Item | Evidence |
|---|---|
| `wecare-google-mcp` live v2 equals merged source | package built from origin 98a2f98 is file-for-file identical to the `live` download |
| Monitoring stack `wecare-platform-hub-monitoring` (4 alarms, 2 metric filters on `wecare-alarm-notifications`) | deployed 23 Dec; template in `infra/platform-hub-monitoring.yml` equals the deployed template; all 4 alarms OK |
| Live read tests through the operator service account: Search Console (2 sites), GA4 runReport, BigQuery (2 datasets), PageSpeed (mobile 86), Plivo, Amadeus, Bedrock (catalog, entitlement, IAM simulation) | `python scripts/platform_hub.py --profile wecare-admin probe`; `CAPABILITY_MATRIX.md` |
Needs you, in priority order:
1. **Razorpay abandoned-checkout is rejecting genuine deliveries since 23 Dec 17:05 UTC** (gap G-23). Razorpay Dashboard > Webhooks > the abandoned-checkout URL: set a new secret; then store it:
   `aws secretsmanager put-secret-value --secret-id wecare/razorpay-webhook --secret-string file:///dev/stdin --profile wecare-admin` (paste the full JSON with the new `webhook_secret`; keep the other keys). The main payment webhook uses the same secret field, so set the same new value on both Razorpay webhooks in one sitting.
   If you prefer to stop the rejections first: `aws lambda update-alias --function-name wecare-razorpay-abandoned-checkout --name live --function-version 3 --profile wecare-admin`.
2. **Remove roles/owner from `automation@wecaredigitalbw`** (gap G-21):
   `gcloud projects remove-iam-policy-binding wecaredigitalbw --member=serviceAccount:automation@wecaredigitalbw.iam.gserviceaccount.com --role=roles/owner`
   then grant only what SEO tooling needs, and plan to delete its key once WIF is used. Locate and delete the untracked `gtm-admin@` key (G-22):
   `gcloud iam service-accounts keys list --iam-account=gtm-admin@wecaredigitalbw.iam.gserviceaccount.com --managed-by=user`
3. Front-door deploy (section 2) and `ALLOWED_CLIENT_REDIRECTS` `loopback` token: both needed for Claude Code, MCP Inspector and other non-ChatGPT clients (`MCP-CONNECT.md`).
4. Google provider access: add `wecare-google-mcp@` as a read user in Merchant Center (Merchant API returns 404 today); submit the Business Profile API access request (project quota is 0, HTTP 429).
5. Vertex AI prediction: grant `roles/aiplatform.user` to `wecare-google-mcp@` only when a Vertex model call is approved (it has `aiplatform.viewer`).
6. Sinch RCS credential type (G-15) and webhook secret (G-04); IndexNow key (`wecare/indexnow`); Microsoft Advertising (no credential exists, see `SETUP-MICROSOFT.md`).
7. Governed analytics in the MCP: grant the MCP role Athena/Glue/S3 read limited to workgroup `wecare-analytics-governed`, database `wecare_analytics`, prefix `secure/d/analytics/whatsapp/`, then mount `ph_analytics`.
8. Paid security services (G-08) and WAF (G-06): see `audit/SECURITY-AND-COST-SNAPSHOT.md` before enabling.
