#!/usr/bin/env bash
# Idempotent Google side of Workload Identity Federation, inside the EXISTING pool wecare-platform-pool.
# Creates no keys and no pool. Records exactly what was applied on 2026-12-23. Re-run safely.
#   scripts/setup_google_wif.sh            # dry run, prints what would change
#   scripts/setup_google_wif.sh --apply    # create or update
set -euo pipefail
P=wecaredigitalbw; N=756034744787; POOL=wecare-platform-pool
AWS_ACCOUNT=775261844268; ROLE=wecare-google-mcp-role
SA="wecare-google-mcp@${P}.iam.gserviceaccount.com"           # Lambda identity (read-only GTM user; raise only when writes are on)
CI_SA="wecare-ci-check@${P}.iam.gserviceaccount.com"          # GitHub Actions federation check: holds NO roles
GH_REPO=wecare-digital/wecare-digital; GH_REPO_ID=1342943014
APPLY=0; [[ "${1:-}" == "--apply" ]] && APPLY=1
run() { if ((APPLY)); then "$@"; else echo "DRY-RUN: $*"; fi; }
exists() { gcloud iam workload-identity-pools providers describe "$1" --workload-identity-pool="$POOL" --location=global --project="$P" >/dev/null 2>&1; }

# 1. AWS -> Google. Only this exact role in this account may exchange (attribute.aws_role is the role name from the STS ARN).
AWS_MAP="google.subject=assertion.arn,attribute.aws_role=assertion.arn.extract('assumed-role/{role}/'),attribute.account=assertion.account"
AWS_COND="assertion.account=='${AWS_ACCOUNT}' && attribute.aws_role=='${ROLE}'"
if exists aws-lambda; then
  run gcloud iam workload-identity-pools providers update-aws aws-lambda --workload-identity-pool="$POOL" --location=global --project="$P" \
    --attribute-mapping="$AWS_MAP" --attribute-condition="$AWS_COND"
else
  run gcloud iam workload-identity-pools providers create-aws aws-lambda --workload-identity-pool="$POOL" --location=global --project="$P" \
    --display-name="AWS Lambda MCP role" --account-id="$AWS_ACCOUNT" --attribute-mapping="$AWS_MAP" --attribute-condition="$AWS_COND"
fi
run gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$P" --role=roles/iam.workloadIdentityUser --condition=None \
  --member="principalSet://iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/attribute.aws_role/${ROLE}" >/dev/null

# 2. GitHub Actions -> Google. Pinned to the repository ID (survives renames and blocks recreated-name takeover)
#    and to the protected `production` environment, which only the wecare.digital branch may deploy to.
GH_MAP="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.environment=assertion.environment,attribute.workflow_ref=assertion.job_workflow_ref"
GH_COND="assertion.repository_id=='${GH_REPO_ID}' && assertion.repository=='${GH_REPO}' && assertion.environment=='production'"
if exists github-actions; then
  run gcloud iam workload-identity-pools providers update-oidc github-actions --workload-identity-pool="$POOL" --location=global --project="$P" \
    --attribute-mapping="$GH_MAP" --attribute-condition="$GH_COND"
else
  run gcloud iam workload-identity-pools providers create-oidc github-actions --workload-identity-pool="$POOL" --location=global --project="$P" \
    --display-name="GitHub Actions production" --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="$GH_MAP" --attribute-condition="$GH_COND"
fi
gcloud iam service-accounts describe "$CI_SA" --project="$P" >/dev/null 2>&1 || \
  run gcloud iam service-accounts create wecare-ci-check --project="$P" --display-name="GitHub Actions federation check (no roles)"
run gcloud iam service-accounts add-iam-policy-binding "$CI_SA" --project="$P" --role=roles/iam.workloadIdentityUser --condition=None \
  --member="principalSet://iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/attribute.repository_id/${GH_REPO_ID}" >/dev/null

echo "GOOGLE_WIF_AUDIENCE=//iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/providers/aws-lambda"
echo "GOOGLE_WIF_SERVICE_ACCOUNT=${SA}"
echo "GitHub variable GCP_WIF_PROVIDER=projects/${N}/locations/global/workloadIdentityPools/${POOL}/providers/github-actions"
echo "GitHub variable GCP_CHECK_SERVICE_ACCOUNT=${CI_SA}"
