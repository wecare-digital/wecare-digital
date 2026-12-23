# Google setup (exact commands)

Project `wecaredigitalbw` (number `756034744787`), AWS account `775261844268`. Run as a project owner.

## 1. Workload Identity Federation for the hub Lambda

```bash
P=wecaredigitalbw; N=756034744787; ROLE=wecare-google-mcp-role
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com tagmanager.googleapis.com --project $P

gcloud iam workload-identity-pools create aws-prod --project $P --location=global --display-name="AWS prod"
gcloud iam workload-identity-pools providers create-aws aws --project $P --location=global \
  --workload-identity-pool=aws-prod --account-id=775261844268 \
  --attribute-mapping="google.subject=assertion.arn,attribute.aws_role=assertion.arn.extract('assumed-role/{role}/')" \
  --attribute-condition="attribute.aws_role=='$ROLE'"

# Read-only service account for the hub
gcloud iam service-accounts create wecare-hub --project $P --display-name="WECARE platform hub (read-only)"
gcloud iam service-accounts add-iam-policy-binding wecare-hub@$P.iam.gserviceaccount.com --project $P \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$N/locations/global/workloadIdentityPools/aws-prod/attribute.aws_role/$ROLE"
```

Lambda environment (no secrets):

```
GOOGLE_WIF_AUDIENCE=//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/aws-prod/providers/aws
GOOGLE_WIF_SERVICE_ACCOUNT=wecare-hub@wecaredigitalbw.iam.gserviceaccount.com
GTM_ACCOUNT_ID=6372080304
```

## 2. Give the service account Tag Manager access (UI, GTM has no gcloud role)

tagmanager.google.com > Admin > Account `WECARE.DIGITAL` > User management > add
`wecare-hub@wecaredigitalbw.iam.gserviceaccount.com` as **User**, then per container
(`GTM-TXZ8JT78` web, `GTM-NPR6TB98` server) set **Read**. Raise to Edit/Publish only when you turn on
`PLATFORM_HUB_WRITES`, and lower it again afterwards. A write attempted with Read permission gets 403.

## 3. Verify, then retire the stored key

Deploy the Lambda, then record production-path evidence (probe against the deployed MCP). Only then:

```bash
gcloud iam service-accounts keys list --iam-account=automation@wecaredigitalbw.iam.gserviceaccount.com
# check what else reads wecare/seo/google-oauth (SEO tooling) before disabling
gcloud iam service-accounts keys disable KEY_ID --iam-account=automation@wecaredigitalbw.iam.gserviceaccount.com
```

Today the operator probes still use that key, via an isolated gcloud config.

## 4. GitHub Actions to Google Cloud (deploy pipelines, no key)

```bash
gcloud iam workload-identity-pools create github --project $P --location=global
gcloud iam workload-identity-pools providers create-oidc actions --project $P --location=global \
  --workload-identity-pool=github --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='wecare-digital/wecare-digital' && assertion.ref=='refs/heads/wecare.digital'"
```

Bind `roles/iam.workloadIdentityUser` on a dedicated deploy service account to
`principalSet://.../workloadIdentityPools/github/attribute.repository/wecare-digital/wecare-digital`,
and grant that account only the roles the target needs (for example `roles/run.developer` for Cloud Run).

## 5. User OAuth (GA4, Search Console, Ads)

Handled by `wecare-google-mcp` (owner-only, read-only). The OAuth client secret goes in
`wecare/google/mcp-oauth` `{"client_secret": ...}`. The Tag Manager scope is **not** requested there:
GTM goes through the service account, so the owner consent stays unchanged.
