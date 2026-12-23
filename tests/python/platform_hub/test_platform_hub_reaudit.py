"""Re-audit fixes: purchase gate bypasses, verifier guards, approve CLI, WIF script, deploy smoke test, KMS policy."""
import base64
import importlib.util
import json
import re
import subprocess
import sys
import time
from pathlib import Path
import pytest
import ph_core as core
import ph_google_auth as ga
import ph_openai_ads as oai
from ph_core import AuditLog, Gateway, HubError, NonceStore, PolicyDenied, ToolSpec, object_schema
from hub_fakes import FakeHttp, FakeKms
ROOT = Path(__file__).resolve().parents[3]
NOW = int(time.time() * 1000)
PIX = oai.DEFAULT_PIXELS[0]
def _load(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
# ---- B. purchase gate ------------------------------------------------------
def custom(name="vault_viewed", **over):
    e = {"id": "c-1", "type": "custom", "custom_event_name": name, "timestamp_ms": NOW, "action_source": "web",
         "source_url": "https://wecare.digital/", "data": {"type": "custom"}}
    e.update(over)
    return e
def adapter(checker=None):
    http = FakeHttp({("POST", oai.ENDPOINT): (200, {"ok": True})})
    return oai.OpenAiAdsAdapter(lambda: "KEY", http, payment_checker=checker), http
@pytest.mark.parametrize("name", ["purchase", "Purchase", "PURCHASE", "order", "Order", "order_created", "checkout_completed", "CheckOut_Completed", " purchase "])
@pytest.mark.parametrize("dry_run", [True, False])
def test_custom_purchase_named_events_are_refused_without_a_captured_payment(name, dry_run):
    a, http = adapter()
    e = custom(name, id="purchase:abc", data={"type": "custom", "amount": 100, "currency": "INR"})
    with pytest.raises(HubError):
        a.send_events({"pixel_id": PIX, "events": [e], "dry_run": dry_run})
    assert http.calls == []
def test_custom_event_with_amount_is_a_purchase_whatever_its_name():
    a, http = adapter()
    for e in (custom("vault_viewed", data={"type": "custom", "amount": 5, "currency": "INR"}), custom("vault_viewed", amount=5)):
        with pytest.raises(HubError, match="Razorpay|purchase"):
            a.send_events({"pixel_id": PIX, "events": [e], "dry_run": False})
    assert http.calls == []
def test_custom_purchase_with_a_captured_payment_passes_the_same_check():
    seen = []
    a, http = adapter(lambda attempt, e: seen.append(attempt) or True)
    e = custom("purchase", id="purchase:abc123", data={"type": "custom", "amount": 100, "currency": "INR"})
    assert a.send_events({"pixel_id": PIX, "events": [e], "dry_run": False})["httpStatus"] == 200
    assert seen == ["abc123"]
def test_custom_purchase_rejected_when_checker_says_no_or_raises():
    for checker in (lambda *_: False, lambda *_: (_ for _ in ()).throw(RuntimeError("x")), lambda *_: "yes"):
        a, http = adapter(checker)
        with pytest.raises(HubError, match="captured"):
            a.send_events({"pixel_id": PIX, "events": [custom("purchase", id="purchase:abc")], "dry_run": False})
        assert http.calls == []
@pytest.mark.parametrize("bad_id", ["purchase:abc\n", "purchase:abc\n\n", "PURCHASE:abc", "purchase:", "purchase:é", "purchase:" + "a" * 65, "purchase:a b"])
def test_purchase_id_is_a_full_ascii_match(bad_id):
    assert not oai._PURCHASE_ID.fullmatch(bad_id)
    a, http = adapter(lambda *_: True)
    e = custom("purchase", id=bad_id)
    with pytest.raises(HubError):
        a.send_events({"pixel_id": PIX, "events": [e], "dry_run": False})
    assert http.calls == []
def test_purchase_id_regex_accepts_the_canonical_form():
    assert oai._PURCHASE_ID.fullmatch("purchase:abc_DEF-123")
@pytest.mark.parametrize("e", [
    {"id": "PURCHASE:x", "type": "page_viewed"},
    {"id": "Purchase:x", "type": "order_created"},
    {"id": "x1", "type": "order_created"},
    {"id": "x2", "type": "custom", "custom_event_name": "Purchase"},
    {"id": "x3", "type": "custom", "custom_event_name": "vault_viewed", "data": {"type": "custom", "amount": 1}}])
def test_server_validate_refuses_purchases_case_insensitively(e):
    a, http = adapter()
    base = custom("vault_viewed")
    base.update(e)
    with pytest.raises(HubError, match="server_validate refuses"):
        a.validate_events({"pixel_id": PIX, "events": [base], "server_validate": True})
    assert http.calls == []
def test_server_validate_still_allows_ordinary_events():
    a, http = adapter()
    out = a.validate_events({"pixel_id": PIX, "events": [custom("vault_viewed")], "server_validate": True})
    assert out["serverValidated"]["validateOnly"] is True and len(http.calls) == 1
# ---- E. verifier guards ----------------------------------------------------
KMS = FakeKms()
VERIFIER = core.KmsVerifier(KMS, "arn:aws:kms:us-east-1:775261844268:key/abc")
def gw():
    g = Gateway(approval_verifier=VERIFIER, env_name="prod", writes_enabled=True, nonces=NonceStore(), audit=AuditLog(lambda r: None))
    g.register(ToolSpec("write_it", "t", "w", core.WRITE, object_schema({"x": {"type": "integer"}}), lambda a: {"ok": 1}))
    g.register(ToolSpec("read_it", "t", "r", core.READ, object_schema({"q": {"type": "string"}}), lambda a: {"ok": 1}))
    return g
def tok(payload_text, sig=b"sig"):
    return base64.urlsafe_b64encode(payload_text.encode()).rstrip(b"=").decode() + "." + base64.urlsafe_b64encode(sig).rstrip(b"=").decode()
@pytest.mark.parametrize("token", [
    "a" * 4097 + "." + "b",                       # over 4096 bytes
    "a" * 5000 + "." + "a" * 5000,
    "no-dot", "a.b.c", ".", "abc.", ".abc",
    "!!!.???",                                    # not base64url
    "é.abc",                                      # non-ASCII
    tok("not json"), tok("[]"), tok("123"), tok("null"),
    tok('{"tool":1,"args":2}'),                   # wrong claim types
    tok("[" * 5000 + "]" * 5000),                 # deep nesting
    tok('{"a":' * 50 + "1" + "}" * 50),
    tok(json.dumps({"tool": "write_it", "args": "x", "pad": "p" * 3000})),  # payload too large
])
def test_malformed_or_oversized_tokens_are_denied_before_any_kms_call(token):
    KMS.verify_calls.clear()
    with pytest.raises(PolicyDenied):
        gw().call("o@example.com", "write_it", {"x": 1}, token)
    assert KMS.verify_calls == []
def test_tool_mismatch_is_denied_before_kms():
    KMS.verify_calls.clear()
    t = tok(json.dumps({"tool": "other", "args": core.args_hash({"x": 1})}))
    with pytest.raises(PolicyDenied):
        gw().call("o@example.com", "write_it", {"x": 1}, t)
    assert KMS.verify_calls == []
def test_lone_surrogate_arguments_hash_deterministically_and_do_not_crash():
    args = {"q": "\ud800 lone"}
    assert core.args_hash(args) == core.args_hash(json.loads(json.dumps(args)))
    assert core.args_hash({"q": "\ud800"}) != core.args_hash({"q": "\ud801"})
    g = gw()
    assert g.call("o", "read_it", json.loads('{"q":"\\ud800"}')) == {"ok": 1}
    assert g.audit.records[-1]["outcome"] == "ok"
def test_args_that_are_not_json_data_are_a_hub_error_not_a_crash():
    with pytest.raises(HubError):
        core.args_hash({"x": object()})
def test_audit_records_are_a_bounded_ring():
    g = gw()
    for i in range(core.MAX_AUDIT_RECORDS + 150):
        g.call("o", "read_it", {"q": str(i)})
    assert len(g.audit.records) == core.MAX_AUDIT_RECORDS
    assert g.audit.records[-1]["argsSha256"] == core.args_hash({"q": str(core.MAX_AUDIT_RECORDS + 149)})
def test_verifier_rejects_a_response_from_a_different_key_when_pinned_by_arn():
    class Other(FakeKms):
        def verify(self, **kw):
            out = super().verify(**kw)
            out["KeyId"] = "arn:aws:kms:us-east-1:775261844268:key/other"
            return out
    k = Other()
    v = core.KmsVerifier(k, "arn:aws:kms:us-east-1:775261844268:key/abc")
    sig = k.sign("k", b"m", "RAW", "ECDSA_SHA_256")["Signature"]
    assert v.verify(b"m", sig) is False
# ---- F. approve CLI --------------------------------------------------------
@pytest.fixture(scope="module")
def cli():
    return _load("platform_hub_cli", "scripts/platform_hub.py")
def test_approve_refuses_unknown_and_read_tools(cli):
    tools = cli.registered_tools()
    assert any(t.risk != core.READ for t in tools.values())
    with pytest.raises(HubError, match="unknown tool"):
        cli.check_approval_request(tools, "made_up_tool", {})
    read = next(n for n, t in tools.items() if t.risk == core.READ)
    with pytest.raises(HubError, match="READ"):
        cli.check_approval_request(tools, read, {})
def test_approve_requires_dry_run_false_for_dry_run_capable_tools(cli):
    tools = cli.registered_tools()
    dry = [n for n, t in tools.items() if t.risk != core.READ and "dry_run" in t.input_schema["properties"]]
    assert dry
    for name in dry:
        for args in ({}, {"dry_run": True}, {"dry_run": "false"}, {"dry_run": 0}, {"dry_run": None}):
            with pytest.raises(HubError, match="dry_run"):
                cli.check_approval_request(tools, name, args)
        assert cli.check_approval_request(tools, name, {"dry_run": False}).name == name
def _approve_args(cli, tool, args, key="arn:aws:kms:us-east-1:775261844268:key/abc"):
    class A:
        pass
    a = A()
    a.tool, a.args, a.approver, a.owner, a.env, a.ttl, a.kms_key, a.profile = tool, json.dumps(args), "alice", "o@example.com", "prod", 300, key, "p"
    return a
def _a_dry_tool(cli):
    return next(n for n, t in cli.registered_tools().items() if t.risk != core.READ and "dry_run" in t.input_schema["properties"])
def test_approve_prints_canonical_args_and_needs_the_typed_tool_name(cli, monkeypatch, capsys):
    name = _a_dry_tool(cli)
    signed = []
    monkeypatch.setattr(cli, "aws_session", lambda p: type("S", (), {"client": lambda self, n: FakeKms()})())
    monkeypatch.setattr("builtins.input", lambda prompt="": "wrong-name")
    with pytest.raises(SystemExit, match="nothing signed"):
        cli.cmd_approve(_approve_args(cli, name, {"z": 1, "dry_run": False, "a": 2}))
    assert '{"a":2,"dry_run":false,"z":1}' in capsys.readouterr().err
    monkeypatch.setattr("builtins.input", lambda prompt="": name)
    cli.cmd_approve(_approve_args(cli, name, {"dry_run": False}))
    out = capsys.readouterr().out.strip()
    assert out.count(".") == 1
def test_approve_requires_a_key_arn_not_an_alias(cli, monkeypatch):
    name = _a_dry_tool(cli)
    monkeypatch.setattr("builtins.input", lambda prompt="": name)
    with pytest.raises(SystemExit, match="ARN"):
        cli.cmd_approve(_approve_args(cli, name, {"dry_run": False}, key="alias/wecare-platform-hub-approvals"))
# ---- I. probe never loads the SA key --------------------------------------
def test_probe_does_not_read_the_long_lived_service_account_key():
    src = (ROOT / "scripts" / "platform_hub.py").read_text()
    assert "wecare/seo/google-oauth" not in src and "private_key" not in src and "LocalGcloudTokenProvider" not in src
    assert not hasattr(ga, "LocalGcloudTokenProvider") and "activate-service-account" not in Path(ga.__file__).read_text()
def test_caller_token_provider_refuses_inside_lambda_and_gives_instructions(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "x")
    with pytest.raises(HubError, match="Lambda"):
        ga.GcloudCallerTokenProvider()
    monkeypatch.delenv("AWS_LAMBDA_FUNCTION_NAME")
    monkeypatch.delenv("AWS_EXECUTION_ENV", raising=False)
    monkeypatch.setattr(ga.subprocess, "run", lambda *a, **k: type("R", (), {"returncode": 1, "stdout": ""})())
    with pytest.raises(HubError, match="gcloud auth application-default login"):
        ga.GcloudCallerTokenProvider().token(["s"])
# ---- H. WIF script ---------------------------------------------------------
WIF = (ROOT / "scripts" / "setup_google_wif.sh").read_text()
def test_wif_script_never_updates_a_provider_and_creates_a_new_exact_role_provider():
    assert not re.search(r"providers update", WIF) and "update-aws" not in WIF and "update-oidc" not in WIF
    assert "AWS_PROVIDER=aws-lambda" in WIF and "wecare-google-mcp-aws" not in WIF and "POOL=wecare-platform-pool" in WIF
    assert "attribute.aws_role=='${ROLE}'" in WIF and "assertion.account=='${AWS_ACCOUNT}'" in WIF and "job_workflow_ref" not in WIF.replace("Trust is never based on job_workflow_ref","") and "AWS_ACCOUNT=775261844268" in WIF
    assert "ROLE=wecare-google-mcp-role" in WIF and "STOP" in WIF and "diff " in WIF
    assert "attribute.aws_role/${ROLE}" in WIF and "roles/iam.workloadIdentityUser" in WIF
    assert "wecare-google-mcp@${P}.iam.gserviceaccount.com" in WIF
    assert "APPLY=0" in WIF and 'run() { if ((APPLY))' in WIF
def test_wif_script_dry_run_mutates_nothing(tmp_path):
    log = tmp_path / "calls.log"
    fake = tmp_path / "gcloud"
    fake.write_text('#!/usr/bin/env bash\necho "$@" >> %s\nexit 1\n' % log)  # describe fails => "does not exist" path
    fake.chmod(0o755)
    r = subprocess.run(["bash", str(ROOT / "scripts" / "setup_google_wif.sh")], capture_output=True, text=True,
                       env={"PATH": str(tmp_path) + ":/usr/bin:/bin", "HOME": str(tmp_path)})
    assert r.returncode == 0, r.stderr
    assert "DRY-RUN: gcloud iam workload-identity-pools providers create-aws aws-lambda" in r.stdout
    calls = log.read_text().splitlines()
    assert calls and all(" describe " in (" " + c + " ") for c in calls)
def test_wif_script_stops_when_provider_exists_with_a_different_condition(tmp_path):
    log = tmp_path / "calls.log"
    fake = tmp_path / "gcloud"
    fake.write_text('#!/usr/bin/env bash\necho "$@" >> %s\nif [[ "$*" == *"--format"* ]]; then echo "assertion.arn.startsWith(\'something-else\')"; fi\nexit 0\n' % log)
    fake.chmod(0o755)
    r = subprocess.run(["bash", str(ROOT / "scripts" / "setup_google_wif.sh"), "--apply"], capture_output=True, text=True,
                       env={"PATH": str(tmp_path) + ":/usr/bin:/bin", "HOME": str(tmp_path)})
    assert r.returncode == 1 and "STOP" in r.stderr and "something-else" in r.stderr
    assert not [c for c in log.read_text().splitlines() if " create" in c or " update" in c or "add-iam-policy-binding" in c]
# ---- A/D. KMS policy and OIDC trust ---------------------------------------
TPL = (ROOT / "infra" / "platform-hub.yml").read_text()
GM = (ROOT / "infra" / "google-mcp.yml").read_text()
OPERATOR_ARN = "arn:aws:iam::775261844268:role/aws-reserved/sso.amazonaws.com/AWSReservedSSO_AdministratorAccess_39eb59d8bf7f2071"
def _glob_match(pattern, text):
    return re.fullmatch(re.escape(pattern).replace(r"\*", ".*").replace(r"\?", "."), text) is not None
def test_operator_pattern_matches_the_real_sso_role_and_is_identical_in_allow_and_deny():
    pat = "arn:aws:iam::775261844268:role/aws-reserved/sso.amazonaws.com/*AWSReservedSSO_AdministratorAccess_*"
    assert _glob_match(pat, OPERATOR_ARN)
    assert _glob_match(pat, OPERATOR_ARN.replace("sso.amazonaws.com/", "sso.amazonaws.com/us-west-2/"))  # regional path variant
    assert not _glob_match(pat, OPERATOR_ARN.replace("775261844268", "111111111111"))
    assert not _glob_match(pat, "arn:aws:iam::775261844268:role/wecare-google-mcp-role")
    lines = re.findall(r"aws:PrincipalArn: !Sub '([^']*OperatorRoleNamePattern[^']*)'", TPL)
    assert len(lines) >= 3 and len(set(lines)) == 1 and lines[0].endswith("sso.amazonaws.com/${OperatorRoleNamePattern}")
    assert "Default: '*AWSReservedSSO_AdministratorAccess_*'" in TPL
    allow = TPL[TPL.index("OperatorMintsApprovals"):TPL.index("OperatorReadsKeyMetadata")]
    deny = TPL[TPL.index("NobodyElseSigns"):TPL.index("  ApprovalSigningKeyAlias:")]
    assert "ArnLike:" in allow and "ArnNotLike:" in deny
    assert "role/aws-reserved/sso.amazonaws.com/*AWSReservedSSO_AdministratorAccess_*" in GM
def test_sign_and_verify_pin_the_signing_algorithm_and_lambda_uses_the_key_arn():
    for sid, nxt in (("OperatorMintsApprovals", "OperatorReadsKeyMetadata"), ("HubLambdaVerifiesOnly", "HubLambdaReadsPublicKey")):
        assert "kms:SigningAlgorithm: ECDSA_SHA_256" in TPL[TPL.index(sid):TPL.index(nxt)]
    assert "Action: kms:Verify\n            Resource: !GetAtt ApprovalSigningKey.Arn\n            Condition:\n              StringEquals:\n                kms:SigningAlgorithm: ECDSA_SHA_256" in TPL
    assert "ApprovalSigningKeyArn: {Value: !GetAtt ApprovalSigningKey.Arn}" in TPL and "ApprovalSigningKeyArn" in TPL.split("PLATFORM_HUB_APPROVAL_KMS_KEY_ID")[1][:80]
def test_ci_role_trusts_only_the_environment_subject_and_audience():
    trust = TPL[TPL.index("AssumeRolePolicyDocument"):TPL.index("      Policies:")]
    assert "StringEquals:" in trust and "StringLike" not in trust and "job_workflow_ref" not in TPL
    assert "token.actions.githubusercontent.com:aud: sts.amazonaws.com" in trust
    assert "token.actions.githubusercontent.com:sub: !Sub 'repo:${GitHubRepo}:environment:${GitHubEnvironment}'" in trust
    assert "Default: wecare-digital/wecare-digital" in TPL and "Default: production" in TPL
# ---- D. deploy workflow smoke test ----------------------------------------
WF = (ROOT / "docs" / "platform-hub" / "workflow-templates" / "platform-hub-deploy.yml").read_text()
def test_alias_moves_only_after_the_new_version_passes_the_smoke_test():
    step = WF[WF.index("Deploy new version"):WF.index("Roll back alias")]
    assert step.index("publish-version") < step.index("--qualifier") < step.index("update-alias")
    assert "--publish" not in step
    assert "for check in health challenge" in step and 'platform_hub_smoke.py event "$check"' in step
    assert "platform_hub_smoke.py check" in step and "live alias left unchanged" in step
    assert step.count("update-alias") == 1 and "set -euo pipefail" in step
    assert "lambda:InvokeFunction" in TPL
def test_smoke_script_checks_health_and_the_401_challenge():
    smoke = _load("platform_hub_smoke", "scripts/platform_hub_smoke.py")
    h = smoke.event("health")
    assert h["routeKey"] == "GET /integrations/google/.well-known/oauth-protected-resource"
    c = smoke.event("challenge")
    assert c["routeKey"] == "POST /integrations/google/mcp" and "authorization" not in {k.lower() for k in c["headers"]}
    good_h = {"statusCode": 200, "body": json.dumps({"authorization_servers": ["x"]})}
    good_c = {"statusCode": 401, "headers": {"WWW-Authenticate": 'Bearer resource_metadata="https://x"'}, "body": "{}"}
    assert smoke.check("health", good_h) == [] and smoke.check("challenge", good_c) == []
    assert smoke.check("health", {"statusCode": 500, "body": "{}"})
    assert smoke.check("health", {"statusCode": 200, "body": "not json"})
    assert smoke.check("challenge", {"statusCode": 200, "headers": {}, "body": "{}"})
    assert smoke.check("challenge", {"statusCode": 401, "headers": {}, "body": "{}"})
    assert smoke.check("health", {"errorMessage": "boom", "errorType": "Runtime.ImportModuleError"})
def test_smoke_events_pass_against_the_real_handler(monkeypatch):
    sys.path.insert(0, str(ROOT / "amplify" / "functions" / "integrations" / "google-mcp"))
    sys.path.insert(0, str(ROOT / "amplify" / "functions" / "integrations" / "platform-hub"))
    import handler
    smoke = _load("platform_hub_smoke2", "scripts/platform_hub_smoke.py")
    for name in ("health", "challenge"):
        resp = handler.lambda_handler(smoke.event(name), None)
        assert smoke.check(name, json.loads(json.dumps(resp))) == [], name
# ---- J. PR contract --------------------------------------------------------
def test_pixel_check_runs_for_src_script_and_platform_hub_changes():
    src = (ROOT / "scripts" / "check_pr_contracts.py").read_text()
    block = src[src.index("Never install the OpenAI pixel twice"):src.index('if "full" in scopes', src.index("Never install the OpenAI pixel twice"))]
    for prefix in ('"src/"', '"amplify/functions/integrations/platform-hub/"', '"scripts/platform_hub.py"', '"infra/platform-hub.yml"'):
        assert prefix in block
    assert "check_openai_pixel_single_install.py" in block
