import re
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts"))
import deploy_all_lambdas as deploy  # noqa: E402


def test_zip_is_self_contained_and_imports_without_repo_paths(tmp_path):
    spec = next(s for s in deploy.SPECS if s.name == "wecare-ai-workspace")
    payload, members = deploy.build_zip(spec)
    assert deploy.validate_handler(members, "handler.lambda_handler") == []
    (tmp_path / "z.zip").write_bytes(payload)
    zipfile.ZipFile(tmp_path / "z.zip").extractall(tmp_path / "x")
    code = ("import sys; sys.path[:] = [sys.argv[1]] + [p for p in sys.path if 'site-packages' in p or 'lib/python' in p]; "
            "import handler; t = sorted(handler._pipeline().tools); w = [x for x in t if x.startswith('ws.')]; h = [x for x in t if x.startswith('hub.')]; assert w[:3] == ['ws.ai_budget_status','ws.ai_usage_summary','ws.audit_recent'] and len(w) == 24 and all(x.startswith('ws.aws_') for x in w[3:20]) and len(h) >= 60 and len(t) == len(w) + len(h), t; print('ok')")
    r = subprocess.run([sys.executable, "-c", code, str(tmp_path / "x")], capture_output=True, text=True, cwd=tmp_path,
                       env={"PATH": "/usr/bin", "AWS_DEFAULT_REGION": "us-east-1", "AWS_ACCESS_KEY_ID": "x", "AWS_SECRET_ACCESS_KEY": "x"})
    assert r.returncode == 0 and "ok" in r.stdout, r.stderr[-800:]


def _policies():
    return (ROOT / "infra" / "ai-workspace.yml").read_text().split("      Policies:")[1]
def _statement(sid):
    text = _policies()
    start = text.index("- Sid: " + sid)
    nxt = text.find("              - Sid:", start + 10)
    return text[start: nxt if nxt != -1 else len(text)]
def test_role_template_is_least_privilege():
    text = _policies()
    assert "Action: secretsmanager:*" not in text and "Action: dynamodb:*" not in text and "Action: bedrock:*" not in text
    # Resource '*' only where AWS has no resource-level permission for the action (list/describe-all calls of the read tools).
    star_ok = {"LambdaListAndConfigOnly", "CloudWatchAlarmsAndMetrics", "LogsInsightsResultsAndStop", "DynamoDbMetadataOnly",
               "S3ListBuckets", "EventBridgeRulesAndBuses"}
    for sid in re.findall(r"Sid:\s*(\S+)", text):
        block = _statement(sid)
        if re.search(r"Resource:\s*'?\*'?\s*$", block, re.M):
            assert sid in star_ok, sid
            assert re.search(r"Action:\s*\[?\s*(lambda:ListFunctions|cloudwatch:DescribeAlarms|logs:GetQueryResults|dynamodb:ListTables|s3:ListAllMyBuckets|events:ListEventBuses)", block), sid
    for guarded in ("aiappr#*", "aiidem#*", "aiws:*", "aiws#*", "ai.*"):
        assert guarded in text
    assert "ainonce#" not in text                                    # signed-token approvals are gone
def test_secret_values_are_readable_only_for_the_two_named_provider_keys():
    block = _statement("ProviderApiKeysForTheGatewayOnly")
    assert block.count("secret:wecare/ai/") == 2 and "GetSecretValue" in block
    assert "GetSecretValue" not in text_without(block)
def test_bedrock_is_invoke_only():
    block = _statement("BedrockConverse")
    assert "bedrock:InvokeModel" in block and block.count("Action:") == 1 and "Action: bedrock:*" not in block
def test_approval_table_scan_is_attribute_limited_and_writes_are_prefix_limited():
    assert "dynamodb:Attributes" in _statement("ApprovalInboxProjectedScan")
    write = _statement("ApprovalRecordsAndIdempotency")
    assert "LeadingKeys" in write and "dynamodb:Scan" not in write and "DeleteItem" not in write
    convo = _statement("ConversationsAndRequestRecords")
    assert "aiws#*" in convo and "DeleteItem" not in convo and "Scan" not in convo
def text_without(block):
    return _policies().replace(block, "")
def test_routes_are_exact_and_staff_scoped():
    import importlib.util
    spec = importlib.util.spec_from_file_location("provision_ai_workspace_t", ROOT / "scripts" / "provision_ai_workspace.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["provision_ai_workspace_t"] = mod
    spec.loader.exec_module(mod)
    assert len(mod.ROUTES) == 26 and len(set(mod.ROUTES)) == 26
    assert all("{" not in r and "*" not in r and r.split(" ")[1].startswith("/ws-ai/") for r in mod.ROUTES)
    assert {r for r in mod.ROUTES if r.startswith("POST")} == {"POST /ws-ai/tools/call", "POST /ws-ai/chat", "POST /ws-ai/chat/cancel", "POST /ws-ai/approvals/decide",
                                                                "POST /ws-ai/providers/test"}
    assert all(r in mod.ROUTES for r in mod.ROUTE_THROTTLES)
    assert mod.ROUTE_THROTTLES["POST /ws-ai/chat"][0] <= 1.0                         # the billable route is the tightest
    src = (ROOT / "scripts" / "provision_ai_workspace.py").read_text()
    assert "ADMIN_MFA_REQUIRED" in src and "AI_APPROVAL_SECRET_ID" not in src.split("def static_env")[1].split("def route_source_arn")[0].replace("AI_APPROVAL_SECRET_ID unset", "")
# ---- dynamodb:Attributes allow-lists (AWS: every table and index key attribute must be listed, otherwise DynamoDB cannot
# run the request and the Lambda sees AccessDeniedException). Missing `id` on the audit Scan was the cause of the
# GET /ws-ai/executions 503s. ------------------------------------------------------------------------------------------
KEYS = {"AuditLogsTable": {"id", "userId", "timestamp"}, "AgentApprovalsTable": {"planHash", "kind", "createdAt"},
        "AIInteractionsTable": {"id", "userId", "updatedAt"}}
def _allow(sid):
    m = re.search(r"dynamodb:Attributes:\s*\[([^\]]*)\]", _statement(sid))
    return {a.strip() for a in m.group(1).split(",")}
def test_every_attribute_allow_list_names_the_table_and_index_keys():
    sids = {"AuditProjectedRead": "AuditLogsTable", "AuditOwnRowsIndexQuery": "AuditLogsTable",
            "ApprovalInboxProjectedScan": "AgentApprovalsTable", "ApprovalIndexQuery": "AgentApprovalsTable",
            "AiUsageAndHistoryScan": "AIInteractionsTable", "AiConversationIndexQuery": "AIInteractionsTable"}
    for sid, table in sids.items():
        missing = KEYS[table] - _allow(sid)
        assert not missing, "%s omits key attributes %s" % (sid, sorted(missing))
def test_executions_projection_filter_and_key_are_inside_both_audit_allow_lists():
    used = {"timestamp", "details", "resourceId", "userId", "resourceType"}   # handler._executions: projection + filter + key condition
    for sid in ("AuditProjectedRead", "AuditOwnRowsIndexQuery"):
        assert used <= _allow(sid), sid
