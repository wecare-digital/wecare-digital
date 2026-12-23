#!/usr/bin/env bash
# Idempotent Google side of AWS -> Google Workload Identity Federation for wecare-google-mcp.
# Uses only the existing pool and service account. Creates no keys. Re-run safely.
#   scripts/setup_google_wif.sh            # dry run, prints what would change
#   scripts/setup_google_wif.sh --apply    # create or update
set -euo pipefail
P=wecaredigitalbw; N=756034744787; POOL=wecare-platform-pool; PROVIDER=aws-prod
AWS_ACCOUNT=775261844268; ROLE=wecare-google-mcp-role
SA="wecare-google-mcp@${P}.iam.gserviceaccount.com"
APPLY=0; [[ "${1:-}" == "--apply" ]] && APPLY=1
run() { if ((APPLY)); then "$@"; else echo "DRY-RUN: $*"; fi; }

# Only this exact role in this account can exchange. The assumed-role ARN prefix pins account and role.
COND="assertion.arn.startsWith('arn:aws:sts::${AWS_ACCOUNT}:assumed-role/${ROLE}/')"
MAP="google.subject=assertion.arn,attribute.aws_role=assertion.arn.extract('assumed-role/{role}/')"

if gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool="$POOL" \
     --location=global --project="$P" >/dev/null 2>&1; then
  run gcloud iam workload-identity-pools providers update-aws "$PROVIDER" --workload-identity-pool="$POOL" \
    --location=global --project="$P" --attribute-mapping="$MAP" --attribute-condition="$COND"
else
  run gcloud iam workload-identity-pools providers create-aws "$PROVIDER" --workload-identity-pool="$POOL" \
    --location=global --project="$P" --account-id="$AWS_ACCOUNT" \
    --attribute-mapping="$MAP" --attribute-condition="$COND" --display-name="AWS prod (exact role)"
fi
# Only the federated principal for this exact role may impersonate the service account. add-iam-policy-binding is idempotent.
run gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$P" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/attribute.aws_role/${ROLE}" \
  --condition=None >/dev/null
echo "GOOGLE_WIF_AUDIENCE=//iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}"
echo "GOOGLE_WIF_SERVICE_ACCOUNT=${SA}"

# --- GitHub Actions -> Google (no keys). A pool alone grants nothing: bind a deploy service account later. ---
GH_POOL=wecare-github-pool; GH_PROVIDER=actions
GH_COND="assertion.repository=='wecare-digital/wecare-digital' && assertion.ref=='refs/heads/wecare.digital' && assertion.environment=='production'"
GH_MAP="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref,attribute.environment=assertion.environment"
gcloud iam workload-identity-pools describe "$GH_POOL" --location=global --project="$P" >/dev/null 2>&1 || \
  run gcloud iam workload-identity-pools create "$GH_POOL" --location=global --project="$P" --display-name="GitHub Actions"
if gcloud iam workload-identity-pools providers describe "$GH_PROVIDER" --workload-identity-pool="$GH_POOL" \
     --location=global --project="$P" >/dev/null 2>&1; then
  run gcloud iam workload-identity-pools providers update-oidc "$GH_PROVIDER" --workload-identity-pool="$GH_POOL" \
    --location=global --project="$P" --attribute-mapping="$GH_MAP" --attribute-condition="$GH_COND"
else
  run gcloud iam workload-identity-pools providers create-oidc "$GH_PROVIDER" --workload-identity-pool="$GH_POOL" \
    --location=global --project="$P" --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="$GH_MAP" --attribute-condition="$GH_COND"
fi
