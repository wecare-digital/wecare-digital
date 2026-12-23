import importlib.util
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location("pkg", ROOT / "scripts" / "package_platform_hub.py")
pkg = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pkg)

HUB_MODULES = {"ph_core.py", "ph_google_auth.py", "ph_gtm.py", "ph_hub.py", "ph_openai_ads.py", "ph_razorpay.py", "ph_schema.py", "ph_tracking_audit.py"}


def test_zip_contains_server_and_hub_modules_flat(tmp_path):
    out = tmp_path / "f.zip"
    pkg.build(out)
    names = set(zipfile.ZipFile(out).namelist())
    assert {"handler.py", "gm_hub.py", "gm_mcp.py", "gm_oauth.py"} <= names and HUB_MODULES <= names
    assert not [n for n in names if "workspace" in n.lower() or "cloudflare" in n.lower()]


def test_packaged_function_imports_and_lists_gtm_tools_without_repo_paths(tmp_path):
    out = tmp_path / "f.zip"
    pkg.build(out)
    zipfile.ZipFile(out).extractall(tmp_path / "x")
    code = ("import sys; sys.path[:] = [sys.argv[1]] + [p for p in sys.path if 'site-packages' in p or 'lib/python' in p]; "
            "import handler, gm_hub; n = gm_hub.tool_names(); "
            "assert 'gtm_list_containers' in n and 'gtm_audit_tracking' in n and not any('create' in x or 'publish' in x for x in n), n; print('ok')")
    r = subprocess.run([sys.executable, "-c", code, str(tmp_path / "x")], capture_output=True, text=True, cwd=tmp_path,
                       env={"PATH": "/usr/bin", "AWS_DEFAULT_REGION": "us-east-1"})
    assert r.returncode == 0 and "ok" in r.stdout, r.stderr[-800:]
def test_release_spec_packages_every_ph_module_imported_by_ph_hub():
    """The release build runs deploy_all_lambdas.py for the whole fleet; a ph_* import missing from the
    wecare-google-mcp spec fails packaging and therefore the whole release build (seen at 59dbced4a)."""
    import re
    sys.path.insert(0, str(ROOT / "scripts"))
    import deploy_all_lambdas as deploy
    spec = next(s for s in deploy.SPECS if s.name == "wecare-google-mcp")
    packaged = {dst for _src, dst in spec.external_files}
    hub = (ROOT / "amplify" / "functions" / "integrations" / "platform-hub" / "ph_hub.py").read_text()
    imported = {m + ".py" for m in re.findall(r"^\s*(?:import|from)\s+(ph_[a-z_]+)", hub, re.M)}
    assert imported <= packaged, sorted(imported - packaged)
