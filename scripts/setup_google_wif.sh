#!/usr/bin/env bash
# Google side of Workload Identity Federation inside the EXISTING pool wecare-platform-pool. Creates no keys and no pool.
# NEVER updates an existing provider: if one exists, its attribute condition is verified and the script stops on any
# difference. Live state recorded 2026-12-23: providers aws-lambda and github-actions (see docs/platform-hub/SETUP-GOOGLE.md).
# DRY-RUN by default.
#   scripts/setup_google_wif.sh            # dry run, prints what would change
#   scripts/setup_google_wif.sh --apply    # create missing providers and bindings
set -euo pipefail
P=wecaredigitalbw; N=756034744787; POOL=wecare-platform-pool
AWS_ACCOUNT=775261844268; ROLE=wecare-google-mcp-role
AWS_PROVIDER=aws-lambda; GH_PROVIDER=github-actions
SA="wecare-google-mcp@${P}.iam.gserviceaccount.com"           # Lambda identity (read-only GTM user; raise only when writes are on)
CI_SA="wecare-ci-check@${P}.iam.gserviceaccount.com"          # GitHub Actions federation check: holds NO roles
GH_REPO=wecare-digital/wecare-digital; GH_REPO_ID=1342943014
APPLY=0; [[ "${1:-}" == "--apply" ]] && APPLY=1
run() { if ((APPLY)); then "$@"; else echo "DRY-RUN: $*"; fi; }

# ensure_provider NAME EXPECTED_CONDITION CREATE_SUBCOMMAND ARGS...
# Exists with the expected condition: leave it. Exists with anything else: STOP (the owner narrows or disables it).
ensure_provider() {
  local name="$1" cond="$2" sub="$3"; shift 3
  if gcloud iam workload-identity-pools providers describe "$name" --workload-identity-pool="$POOL" \
       --location=global --project="$P" >/dev/null 2>&1; then
    local have
    have="$(gcloud iam workload-identity-pools providers describe "$name" --workload-identity-pool="$POOL" \
            --location=global --project="$P" --format='value(attributeCondition)')"
    if [[ "$have" != "$cond" ]]; then
      echo "STOP: provider $name already exists with a different attribute condition. Not modifying it; the owner must narrow or disable it." >&2
      diff <(printf '%s\n' "$have") <(printf '%s\n' "$cond") >&2 || true
      exit 1
    fi
    echo "provider $name already exists with the expected condition; leaving it unchanged"
  else
    run gcloud iam workload-identity-pools providers "$sub" "$name" --workload-identity-pool="$POOL" \
      --location=global --project="$P" --attribute-condition="$cond" "$@"
  fi
}

# 1. AWS -> Google. Only this exact role in this account may exchange (attribute.aws_role is the role name from the STS ARN).
AWS_COND="assertion.account=='${AWS_ACCOUNT}' && attribute.aws_role=='${ROLE}'"
AWS_MAP="google.subject=assertion.arn,attribute.aws_role=assertion.arn.extract('assumed-role/{role}/'),attribute.account=assertion.account"
ensure_provider "$AWS_PROVIDER" "$AWS_COND" create-aws --display-name="AWS Lambda MCP role" --account-id="$AWS_ACCOUNT" --attribute-mapping="$AWS_MAP"
# Only the federated principal for this exact role may impersonate the service account. Additive and idempotent.
run gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$P" --role=roles/iam.workloadIdentityUser --condition=None \
  --member="principalSet://iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/attribute.aws_role/${ROLE}" >/dev/null

# 2. GitHub Actions -> Google (no keys). Pinned to the repository ID and the protected `production` environment
#    (its deployment-branch rule limits it to wecare.digital). Trust is never based on job_workflow_ref.
GH_COND="assertion.repository_id=='${GH_REPO_ID}' && assertion.repository=='${GH_REPO}' && assertion.environment=='production'"
GH_MAP="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.environment=assertion.environment"
ensure_provider "$GH_PROVIDER" "$GH_COND" create-oidc --display-name="GitHub Actions production" \
  --issuer-uri=https://token.actions.githubusercontent.com --attribute-mapping="$GH_MAP"
gcloud iam service-accounts describe "$CI_SA" --project="$P" >/dev/null 2>&1 || \
  run gcloud iam service-accounts create wecare-ci-check --project="$P" --display-name="GitHub Actions federation check (no roles)"
run gcloud iam service-accounts add-iam-policy-binding "$CI_SA" --project="$P" --role=roles/iam.workloadIdentityUser --condition=None \
  --member="principalSet://iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/attribute.repository_id/${GH_REPO_ID}" >/dev/null

echo "GOOGLE_WIF_AUDIENCE=//iam.googleapis.com/projects/${N}/locations/global/workloadIdentityPools/${POOL}/providers/${AWS_PROVIDER}"
echo "GOOGLE_WIF_SERVICE_ACCOUNT=${SA}"
echo "GitHub variable GCP_WIF_PROVIDER=projects/${N}/locations/global/workloadIdentityPools/${POOL}/providers/${GH_PROVIDER}"
echo "GitHub variable GCP_CHECK_SERVICE_ACCOUNT=${CI_SA}"
