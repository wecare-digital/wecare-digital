"""Vertex AI gets its token from the existing WIF provider; the Gemini Developer API uses its own Secrets Manager key."""
import importlib.util
import pathlib
import sys
import types
import pytest
PATH = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/integrations/ai-workspace/handler.py"
@pytest.fixture
def h(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    spec = importlib.util.spec_from_file_location("aw_handler_cred_under_test", PATH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
def test_gemini_secret_json_field_names(h):
    assert h._secret_key("gemini", '{"GEMINI_API_KEY": " g "}') == "g"
    assert h._secret_key("gemini", '{"api_key": "k"}') == "k"
def test_google_token_requires_audience_and_service_account(h, monkeypatch):
    monkeypatch.setattr(h, "_config", lambda k, d: {"project": "p"} if k == "ai.google" else d)
    with pytest.raises(LookupError, match="audience/serviceAccount"):
        h._google_token()
def test_google_token_uses_the_wif_provider_with_cloud_platform_scope(h, monkeypatch):
    seen = {}
    class P:
        def __init__(self, aud, sa, region):
            seen.update(aud=aud, sa=sa, region=region)
        def token(self, scopes):
            seen["scopes"] = tuple(scopes)
            return "tok"
    monkeypatch.setitem(sys.modules, "ph_google_auth", types.SimpleNamespace(WifTokenProvider=P))
    cfg = {"audience": "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/p/providers/q",
           "serviceAccount": "sa@proj.iam.gserviceaccount.com"}
    monkeypatch.setattr(h, "_config", lambda k, d: cfg if k == "ai.google" else d)
    assert h._google_token() == "tok"
    assert seen["scopes"] == ("https://www.googleapis.com/auth/cloud-platform",) and seen["sa"].endswith("gserviceaccount.com")
def test_wif_failure_is_reported_as_a_lookup_error_naming_the_step(h, monkeypatch):
    class P:
        def __init__(self, *a):
            pass
        def token(self, scopes):
            raise RuntimeError("Google STS rejected the AWS identity (HTTP 403). Check the workload identity provider condition.")
    monkeypatch.setitem(sys.modules, "ph_google_auth", types.SimpleNamespace(WifTokenProvider=P))
    monkeypatch.setattr(h, "_config", lambda k, d: {"audience": "a", "serviceAccount": "b"} if k == "ai.google" else d)
    h._WIF.clear()
    with pytest.raises(LookupError, match="STS rejected"):
        h._google_token()
def test_gateway_wires_gemini_and_vertex_to_different_adapters(h, monkeypatch):
    monkeypatch.setattr(h, "_config", lambda k, d: d)
    class T:
        def __init__(self, *a): pass
    monkeypatch.setattr(h.store, "Ledger", lambda *a, **k: object())
    monkeypatch.setattr(h, "_ddb", types.SimpleNamespace(Table=lambda n: None))
    gw = h._gateway(None)
    assert gw.adapters["gemini"] is not gw.adapters["vertex"]
