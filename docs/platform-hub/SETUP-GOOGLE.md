# Google setup (state as of 2026-12-23)
Project `wecaredigitalbw` (756034744787), existing pool `wecare-platform-pool`, AWS account `775261844268`.
No pool was created and no APIs were enabled here; both existed. No service-account key was created.

## Done (applied, re-verify with `scripts/setup_google_wif.sh` (dry run))
| Item | Value |
|---|---|
| AWS provider | `wecare-platform-pool/providers/aws-lambda`. Condition: `assertion.account=='775261844268' && attribute.aws_role=='wecare-google-mcp-role'` |
| Impersonation | `roles/iam.workloadIdentityUser` on `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` for `principalSet://.../attribute.aws_role/wecare-google-mcp-role` only |
| GitHub provider | `wecare-platform-pool/providers/github-actions`. Condition: repository id `1342943014` + `wecare-digital/wecare-digital` + environment `production` |
| GitHub service account | `wecare-ci-check@...`: **no project roles**. May be impersonated only by that repository id |
| GitHub environment | `production`: required reviewer, deploys only from branch `wecare.digital` |
| GitHub variables | `GCP_WIF_PROVIDER`, `GCP_CHECK_SERVICE_ACCOUNT` (resource names, not secrets) |
| AWS | stack `wecare-google-mcp` (CMK, table, log group, role `wecare-google-mcp-role`); secret `wecare/google/mcp-oauth` holds only `client_secret` |
`scripts/setup_google_wif.sh` records all of the above and is idempotent (`--apply` to re-run).

## 1. Workload Identity Federation for the hub Lambda
Pool `wecare-platform-pool` and service account `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com` already exist.
The live provider is `aws-lambda` (table above). Its condition `assertion.account=='775261844268' && attribute.aws_role=='wecare-google-mcp-role'`,
with `attribute.aws_role` extracted from `assumed-role/{role}/`, accepts only sessions of the exact role, so it meets the exact-role requirement and is the one the Lambda uses.
`scripts/setup_google_wif.sh` never updates a provider. If a provider already exists it compares the attribute condition and stops on any difference.
If the live condition is ever broader than the exact role, the owner must narrow or disable that provider in Google; the script will not change it.
```bash
scripts/setup_google_wif.sh           # dry run; verifies the live providers and prints what is missing
scripts/setup_google_wif.sh --apply   # creates only what is missing
```
Lambda environment (no secrets; set by `scripts/provision_google_mcp.py`):
```
GOOGLE_WIF_AUDIENCE=//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/wecare-platform-pool/providers/aws-lambda
GOOGLE_WIF_SERVICE_ACCOUNT=wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com
GTM_ACCOUNT_ID=6372080304
```
The GitHub provider `github-actions` maps `assertion.job_workflow_ref` to an attribute but nothing trusts it; trust is the repository id, repository and `production` environment only.
Its only binding is to `wecare-ci-check@`, which holds no roles.

## 2. Two Google identities, on purpose
* **Reads** use the owner's OAuth consent (`tagmanager.readonly` and the GA4/Search Console/Ads read scopes). The
  owner `wecare.digital.bw@gmail.com` has Publish rights in GTM, but the token can only read.
* **Writes** (off by default) use the WIF service account, never the owner token, with only the one scope each tool needs.

## 2b. GTM permissions found (read from the Tag Manager API)
| Identity | Account | Web 261596462 | Server 266564216 |
|---|---|---|---|
| `automation@` (key stored in `wecare/seo/google-oauth`) | **admin** | **publish** | read |
| `wecare.digital.bw@gmail.com` | admin | publish | publish |
| `manish@wecare.digital` | admin | publish | read |
| `wecare-google-mcp@` | **not a user yet** | | |
The stored `automation@` key can publish the live site container. Treat it as high privilege: rotate it, after this project is validated.

## 3. Verify, then retire the stored key
Deploy the Lambda, then record production-path evidence (probe against the deployed MCP, which uses WIF and no service-account key). Only then:
```bash
gcloud iam service-accounts keys list --iam-account=automation@wecaredigitalbw.iam.gserviceaccount.com
# check what else reads wecare/seo/google-oauth (SEO tooling) before disabling
gcloud iam service-accounts keys disable KEY_ID --iam-account=automation@wecaredigitalbw.iam.gserviceaccount.com
```
Only the operator CLI (`scripts/platform_hub.py gtm-plan`) still reads that stored key, through an isolated gcloud config. The hub Lambda has no Secrets Manager access from this stack.
## 4. OAuth scopes
The connector requests `tagmanager.readonly` together with the GA4, Search Console and Ads scopes. The Tag Manager scope is optional: sign-in succeeds without it
and only the GTM tools answer `Reconnect the connector to grant Tag Manager access`. Add the scope to the consent screen (see the owner actions below), then reconnect once.
## 5. Owner actions in Google (UI only, GTM has no gcloud role)
1. Only if you want WIF reads or writes: tagmanager.google.com > Admin > User management > add
   `wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com`: Account **User**, containers `GTM-TXZ8JT78` and `GTM-NPR6TB98` **Read**.
   Raise to Edit/Publish only for the minutes a write runs.
2. OAuth consent screen: add scope `https://www.googleapis.com/auth/tagmanager.readonly` (a sensitive scope; it needs listing even for an owner-only app in Testing).
3. OAuth client `WECARE.DIGITAL`: authorised redirect URI `https://wecare.digital/api/integrations/google/oauth/callback` (already registered).
