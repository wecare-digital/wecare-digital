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
            "import handler; t = sorted(handler._pipeline().tools); assert t == ['ws.ai_usage_summary','ws.audit_recent','ws.providers_status'], t; print('ok')")
    r = subprocess.run([sys.executable, "-c", code, str(tmp_path / "x")], capture_output=True, text=True, cwd=tmp_path,
                       env={"PATH": "/usr/bin", "AWS_DEFAULT_REGION": "us-east-1", "AWS_ACCESS_KEY_ID": "x", "AWS_SECRET_ACCESS_KEY": "x"})
    assert r.returncode == 0 and "ok" in r.stdout, r.stderr[-800:]


def test_role_template_is_least_privilege():
    text = (ROOT / "infra" / "ai-workspace.yml").read_text().split("      Policies:")[1]
    assert "GetSecretValue" not in text and "secretsmanager:*" not in text and "dynamodb:*" not in text
    assert not re.search(r"Resource:\s*'?\*'?\s*$", text, re.M)
    assert "bedrock" not in text.lower() and "lambda:Invoke" not in text
    for guarded in ("ainonce#*", "aiidem#*", "aiws:*", "ai.*"):
        assert guarded in text


def test_routes_are_exact_and_staff_scoped():
    src = (ROOT / "scripts" / "provision_ai_workspace.py").read_text()
    routes = re.findall(r'"((?:GET|POST|OPTIONS) /ws-ai/[^"]*)"', src.split("ROUTE_THROTTLES")[0])
    assert routes and all("{proxy+}" not in r and "*" not in r for r in routes)
    assert "ADMIN_MFA_REQUIRED" in src and "AI_APPROVAL_SECRET_ID" not in src.split("def static_env")[1].split("def route_source_arn")[0].replace("AI_APPROVAL_SECRET_ID unset", "")
