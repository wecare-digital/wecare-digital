"""Google Workload Identity Federation for the AI Workspace: config pinning, token cache and refresh, sanitised failures."""
import json
import threading
import time
import pytest
from botocore.credentials import ReadOnlyCredentials
import aw_google as g
import ph_google_auth as ga
class FakeHttp:
    """(METHOD, url-prefix) -> (status, body) or a callable; longest prefix wins. Records every call."""
    def __init__(self, routes=None):
        self.routes, self.calls = routes or {}, []
    def request(self, method, url, headers=None, json_body=None, form=None, timeout=20):
        self.calls.append({"method": method, "url": url, "headers": headers or {}, "json": json_body})
        hits = [(len(p), r) for (m, p), r in self.routes.items() if m == method and url.startswith(p)]
        if not hits:
            return 404, None
        reply = max(hits, key=lambda h: h[0])[1]
        return reply(url, json_body) if callable(reply) else reply
AUD = g.AUDIENCE_PREFIX + "aws-prod"
SA = g.DEFAULT_SERVICE_ACCOUNT
GOOD = {"project": "wecaredigitalbw", "location": "us-central1", "audience": AUD, "serviceAccount": SA}
SECRET_TOKEN = "ya29.SECRET-ACCESS-TOKEN"
def creds():
    return ReadOnlyCredentials("AKIDEXAMPLE", "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", "session-token-xyz")
def routes(sts=(200, {"access_token": "fed-token"}), imp=None):
    return {("POST", ga.STS_URL): sts, ("POST", "https://iamcredentials.googleapis.com/"): imp or (200, {"accessToken": SECRET_TOKEN})}
def source(cfg=GOOD, http=None, logs=None):
    http = http or FakeHttp(routes())
    factory = lambda aud, sa, region: ga.WifTokenProvider(aud, sa, region, http, credentials_fn=creds)  # noqa: E731
    return g.GoogleTokenSource(lambda: cfg, factory, log=(logs if logs is not None else []).append), http
# ---- configuration is pinned to the approved project, pool and service-account project -------------------------
def test_defaults_are_the_approved_provider_and_service_account():
    r = g.resolve({"project": "wecaredigitalbw", "location": "us-central1"})
    assert r["audience"] == "//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/wecare-platform-pool/providers/aws-prod"
    assert r["serviceAccount"] == "wecare-ai-workspace@wecaredigitalbw.iam.gserviceaccount.com"
@pytest.mark.parametrize("patch", [
    {"project": "someone-elses-project"},
    {"audience": "//iam.googleapis.com/projects/111111111111/locations/global/workloadIdentityPools/wecare-platform-pool/providers/aws-prod"},
    {"audience": "//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/other-pool/providers/aws-prod"},
    {"audience": g.AUDIENCE_PREFIX + "x/../y"},
    {"audience": "https://evil.example/" + AUD},
    {"serviceAccount": "attacker@other-project.iam.gserviceaccount.com"},
    {"serviceAccount": "wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com.evil.com"},
    {"serviceAccount": "user@gmail.com"}])
def test_configuration_outside_the_approved_pool_and_project_is_refused_before_any_network_call(patch):
    src, http = source({**GOOD, **patch})
    with pytest.raises(LookupError):
        src()
    assert http.calls == [] and src.last_error["stage"] == "config_invalid"
def test_no_ai_google_row_keeps_google_off_without_network():
    src, http = source({})
    with pytest.raises(LookupError):
        src()
    assert http.calls == [] and src.last_error["stage"] == "not_configured"
def test_unreadable_configuration_fails_closed():
    def boom():
        raise RuntimeError("ddb down arn:aws:dynamodb:...")
    src = g.GoogleTokenSource(boom, log=lambda _l: None)
    with pytest.raises(LookupError, match="config_unreadable"):
        src()
# ---- the exchange ----------------------------------------------------------------------------------------------
def test_exchange_signs_the_aws_identity_then_impersonates_the_service_account_with_cloud_platform_scope():
    src, http = source()
    assert src() == SECRET_TOKEN
    sts, imp = http.calls
    assert sts["url"] == ga.STS_URL and sts["json"]["audience"] == AUD
    assert sts["json"]["subjectTokenType"] == "urn:ietf:params:aws:token-type:aws4_request"
    assert imp["url"] == "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/%s:generateAccessToken" % SA
    assert imp["headers"]["Authorization"] == "Bearer fed-token"
    assert imp["json"] == {"scope": [g.SCOPE], "lifetime": "900s"}
    subject = json.loads(__import__("urllib.parse").parse.unquote(sts["json"]["subjectToken"]))
    assert subject["url"].startswith("https://sts.us-east-1.amazonaws.com/") and "wJalrXUtnFEMI" not in json.dumps(subject)
def test_token_is_cached_then_refreshed_before_expiry(monkeypatch):
    src, http = source()
    now = [1_000_000.0]
    monkeypatch.setattr(ga.time, "time", lambda: now[0])
    src(); src(); src()
    assert len(http.calls) == 2                                   # one exchange (STS + impersonation), two cache hits
    now[0] += 840 - ga.REFRESH_MARGIN_SECONDS - 1                  # still inside the safe window
    src()
    assert len(http.calls) == 2
    now[0] += 2                                                   # inside the refresh margin: mint a new token
    src()
    assert len(http.calls) == 4
def test_google_reported_expiry_shortens_the_cache(monkeypatch):
    soon = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(1_000_000 + 130))
    http = FakeHttp(routes(imp=(200, {"accessToken": SECRET_TOKEN, "expireTime": soon})))
    src, _ = source(http=http)
    monkeypatch.setattr(ga.time, "time", lambda: 1_000_000.0)
    src()
    monkeypatch.setattr(ga.time, "time", lambda: 1_000_020.0)     # 110 s left < 120 s margin
    src()
    assert len(http.calls) == 4
def test_concurrent_callers_share_one_exchange():
    src, http = source()
    out = []
    ts = [threading.Thread(target=lambda: out.append(src())) for _ in range(8)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert out == [SECRET_TOKEN] * 8 and len(http.calls) == 2
def test_changed_configuration_uses_a_new_provider_not_the_old_cached_token():
    cfg = {"v": GOOD}
    http = FakeHttp(routes())
    factory = lambda aud, sa, region: ga.WifTokenProvider(aud, sa, region, http, credentials_fn=creds)  # noqa: E731
    src = g.GoogleTokenSource(lambda: cfg["v"], factory, log=lambda _l: None)
    src()
    cfg["v"] = {**GOOD, "audience": g.AUDIENCE_PREFIX + "aws-lambda"}
    src()
    assert [c["json"]["audience"] for c in http.calls if c["url"] == ga.STS_URL] == [AUD, g.AUDIENCE_PREFIX + "aws-lambda"]
# ---- failures are classified, logged without secrets, and never cached ---------------------------------------
def test_sts_rejection_reports_stage_status_and_google_error_code_only():
    body = {"error": "invalid_grant", "error_description": "The attribute condition must evaluate to true: arn:aws:sts::775261844268:assumed-role/wecare-ai-workspace-role/wecare-ai-workspace"}
    logs = []
    src, http = source(http=FakeHttp(routes(sts=(400, body))), logs=logs)
    with pytest.raises(LookupError) as e:
        src()
    assert src.last_error == {"stage": "sts_exchange", "http": 400, "code": "invalid_grant"}
    blob = str(e.value) + json.dumps(logs)
    assert "assumed-role" not in blob and "775261844268" not in blob and "wecare-ai-workspace-role" not in blob
    assert json.loads(logs[0]) == {"event": "ai_workspace_google_token", "ok": False, "stage": "sts_exchange", "http": 400, "code": "invalid_grant"}
    assert all(c["url"] == ga.STS_URL for c in http.calls)        # impersonation was never attempted
def test_impersonation_denied_is_distinguished_from_sts_rejection():
    imp = (403, {"error": {"code": 403, "status": "PERMISSION_DENIED", "message": "Permission 'iam.serviceAccounts.getAccessToken' denied on " + SA}})
    src, _ = source(http=FakeHttp(routes(imp=imp)))
    with pytest.raises(LookupError):
        src()
    assert src.last_error == {"stage": "impersonation", "http": 403, "code": "permission_denied"}
def test_failures_are_not_cached_and_recovery_works_without_restart():
    state = {"sts": (403, {"error": "access_denied"})}
    http = FakeHttp({("POST", ga.STS_URL): lambda u, b: state["sts"], ("POST", "https://iamcredentials.googleapis.com/"): (200, {"accessToken": SECRET_TOKEN})})
    src, _ = source(http=http)
    with pytest.raises(LookupError):
        src()
    state["sts"] = (200, {"access_token": "fed"})
    assert src() == SECRET_TOKEN and src.last_error is None
def test_missing_aws_credentials_and_network_errors_are_classified():
    def no_creds():
        raise ga.HubError("no AWS credentials available for workload identity federation")
    factory = lambda aud, sa, region: ga.WifTokenProvider(aud, sa, region, FakeHttp(), credentials_fn=no_creds)  # noqa: E731
    src = g.GoogleTokenSource(lambda: GOOD, factory, log=lambda _l: None)
    with pytest.raises(LookupError):
        src()
    assert src.last_error["stage"] == "aws_credentials"
    class Down:
        def request(self, *a, **k):
            raise ga.HubError("network error contacting sts.googleapis.com (TimeoutError)")
    src, _ = source(http=Down())
    with pytest.raises(LookupError):
        src()
    assert src.last_error["stage"] == "network"
def test_error_text_never_contains_the_token_even_on_odd_provider_failures():
    class Weird:
        def request(self, *a, **k):
            raise ValueError(SECRET_TOKEN)
    logs = []
    src, _ = source(http=Weird(), logs=logs)
    with pytest.raises(LookupError) as e:
        src()
    assert SECRET_TOKEN not in str(e.value) + json.dumps(logs) and src.last_error["stage"] == "unexpected_valueerror"
def test_description_text_is_never_taken_from_google_errors():
    assert ga._error_code({"error": "x" * 100}) == "" and ga._error_code({"error": "Bad Value!"}) == ""
    assert ga._error_code({"error": {"status": "NOT_FOUND"}}) == "not_found" and ga._error_code(None) == ""

# ---- runtime identity must be the exact federated subject ---------------------------------------------------
class _Sts:
    def __init__(self, arn):
        self.arn = arn
    def get_caller_identity(self):
        return {"Arn": self.arn}
def test_runtime_identity_matches_only_the_exact_subject():
    ok = g.runtime_identity(_Sts("arn:aws:sts::775261844268:assumed-role/wecare-ai-workspace-role/wecare-ai-workspace"))
    assert ok == {"matchesGoogleSubject": True, "role": "wecare-ai-workspace-role", "session": "wecare-ai-workspace"}
    for arn in ("arn:aws:sts::775261844268:assumed-role/wecare-ai-workspace-role/other",
                "arn:aws:sts::775261844268:assumed-role/wecare-google-mcp-role/wecare-ai-workspace",
                "arn:aws:sts::111111111111:assumed-role/wecare-ai-workspace-role/wecare-ai-workspace", "arn:aws:iam::775261844268:user/x"):
        assert g.runtime_identity(_Sts(arn))["matchesGoogleSubject"] is False
