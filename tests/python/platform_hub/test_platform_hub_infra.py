"""Static checks on infra/platform-hub.yml and the deploy workflow: signing split, IAM scope, no auto-deploy."""
import re
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]
TPL = (ROOT / "infra" / "platform-hub.yml").read_text()
WF = (ROOT / "docs" / "platform-hub" / "workflow-templates" / "platform-hub-deploy.yml").read_text()
def section(text, start, end):
    a = text.index(start)
    return text[a:text.index(end, a)]
def test_key_is_p256_sign_verify_and_has_no_hmac_secret():
    assert "KeySpec: ECC_NIST_P256" in TPL and "KeyUsage: SIGN_VERIFY" in TPL
    assert "AWS::SecretsManager::Secret" not in TPL and "GenerateSecretString" not in TPL
def test_sign_is_operator_only_and_lambda_gets_verify_and_public_key_only():
    key = section(TPL, "  ApprovalSigningKey:", "  ApprovalSigningKeyAlias:")
    admin = section(key, "RootAdministersKeyWithoutSigning", "OperatorMintsApprovals")
    assert "kms:Sign" not in admin and "kms:Verify" not in admin and "kms:*" not in admin
    operator = section(key, "OperatorMintsApprovals", "OperatorReadsKeyMetadata")
    assert "kms:Sign" in operator and "ArnLike" in operator and "kms:SigningAlgorithm: ECDSA_SHA_256" in operator
    lam = section(key, "HubLambdaVerifiesOnly", "NobodyElseSigns")
    assert "kms:Verify" in lam and "kms:GetPublicKey" in lam and not re.search(r"kms:Sign\b", lam)
    assert "kms:SigningAlgorithm: ECDSA_SHA_256" in section(lam, "HubLambdaVerifiesOnly", "HubLambdaReadsPublicKey")
    deny = key[key.index("NobodyElseSigns"):]
    assert "Effect: Deny" in deny and "kms:Sign" in deny and "ArnNotLike" in deny
    assert "AWSReservedSSO_AdministratorAccess_*" in TPL and "775261844268" in TPL
def test_lambda_policy_has_no_secrets_and_no_sign():
    pol = section(TPL, "  HubPolicy:", "  CiDeployRole:")
    assert "secretsmanager" not in pol and not re.search(r"kms:Sign\b", pol) and "GenerateMac" not in pol
    assert "kms:Verify" in pol and "dynamodb:PutItem" in pol
    assert not re.search(r"openai-conversions-api|razorpay", TPL)
def test_hub_lambda_role_in_google_mcp_stack_has_no_openai_or_razorpay_secret_access():
    gm = (ROOT / "infra" / "google-mcp.yml").read_text()
    assert "openai-conversions-api" not in gm and "razorpay" not in gm
def test_single_approvals_table_with_ttl_on_expiresAt():
    assert "TableName: wecare-platform-hub-approvals" in TPL and "TimeToLiveSpecification: {AttributeName: expiresAt, Enabled: true}" in TPL
def test_deploy_workflow_is_manual_gated_oidc_and_runs_both_suites():
    on = section(WF, "\non:", "\npermissions:")
    assert "workflow_dispatch" in on and not re.search(r"^\s*(push|pull_request|schedule|workflow_run)\s*:", on, re.M)
    assert "environment: production" in WF
    assert "tests/python/integrations" in WF and "tests/python/platform_hub" in WF
    assert "id-token: write" in WF and "role-to-assume" in WF
    assert not re.search(r"AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|aws-access-key-id", WF, re.I)
    assert WF.index("pytest") < WF.index("configure-aws-credentials")
