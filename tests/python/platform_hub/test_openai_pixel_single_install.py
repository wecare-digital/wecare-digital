import importlib.util
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location("px", ROOT / "scripts" / "check_openai_pixel_single_install.py")
px = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(px)

LOADER = '(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");'
ONE = "const OPENAI_PIXEL_ID = process.env.X ?? 'AAAAAAAAAAAA';\nconst t = `" + LOADER + '\noaiq("init",{pixelId:"${OPENAI_PIXEL_ID}",debug:false});`;'
TWO = ("const OPENAI_PIXEL_ID = process.env.X ?? 'AAAAAAAAAAAA';\nconst OPENAI_PIXEL_ID_2 = process.env.Y ?? 'BBBBBBBBBBBB';\n"
       "const t = `" + LOADER + '\noaiq("init",{pixelId:"${OPENAI_PIXEL_ID}",debug:false});'
       '${OPENAI_PIXEL_ID_2 ? `\\noaiq("init",{pixelId:"${OPENAI_PIXEL_ID_2}",debug:false});` : ""}`;')


def test_committed_document_passes():
    assert px.check_source((ROOT / "src/pages/_document.tsx").read_text()) == []


def test_preserved_two_pixel_change_through_one_loader_passes():
    assert px.check_source(TWO) == []


def test_second_loader_snippet_fails():
    assert any("at most one" in p for p in px.check_source(ONE + "\n" + LOADER))


def test_same_pixel_initialised_twice_fails():
    dup = ONE + '\noaiq("init",{pixelId:"AAAAAAAAAAAA",debug:false});'
    assert any("more than once" in p for p in px.check_source(dup))
    dup2 = TWO.replace("BBBBBBBBBBBB", "AAAAAAAAAAAA")
    assert any("more than once" in p for p in px.check_source(dup2))


def test_debug_true_and_unknown_constant_fail():
    assert any("debug" in p for p in px.check_source(ONE.replace("debug:false", "debug:true")))
    assert any("no default id" in p for p in px.check_source(ONE.replace("const OPENAI_PIXEL_ID =", "const OTHER =")))


def test_gtm_audit_duplicates_fail_but_info_does_not():
    bad = {"container": "GTM-X", "findings": [{"code": "OPENAI_SITE_AND_GTM_BOTH", "message": "m"}, {"code": "PAUSED_TAGS", "message": "p"}]}
    assert len(px.check_gtm_audit(bad)) == 1 and px.check_gtm_audit({"findings": [{"code": "PAUSED_TAGS"}]}) == []


def test_cli_exit_codes(tmp_path):
    doc = tmp_path / "d.tsx"; doc.write_text(ONE)
    audit = tmp_path / "a.json"; audit.write_text(json.dumps({"findings": [{"code": "OPENAI_DUPLICATE_INIT", "message": "x"}]}))
    loader = tmp_path / "empty-loader.ts"; loader.write_text("")   # isolate from the real consent loader (src/lib/consent.ts)
    run = lambda *a: subprocess.run([sys.executable, str(ROOT / "scripts/check_openai_pixel_single_install.py"), "--loader", str(loader), *a],  # noqa: E731
                                    capture_output=True, text=True)
    assert run("--document", str(doc)).returncode == 0
    assert run("--document", str(doc), "--gtm-audit", str(audit)).returncode == 1


def test_site_without_any_pixel_code_passes_once_gtm_is_the_single_installer():
    assert px.check_source("export default function Document() { return null }") == []
    assert any("without a loader" in p for p in px.check_source('oaiq("init",{pixelId:"AAAAAAAAAAAA",debug:false});'))
