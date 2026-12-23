import json
import urllib.parse

import pytest
from botocore.credentials import ReadOnlyCredentials

import ph_google_auth as ga
from ph_core import HubError
from hub_fakes import FakeHttp

AUD = "//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/aws-prod/providers/aws"
SA = "gtm-hub@wecaredigitalbw.iam.gserviceaccount.com"


def creds():
    return ReadOnlyCredentials("AKIDEXAMPLE", "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", "session-token-xyz")


def provider(http):
    return ga.WifTokenProvider(AUD, SA, "us-east-1", http, credentials_fn=creds)


def routes(sts=(200, {"access_token": "fed"}), imp=(200, {"accessToken": "ya29.final"})):
    return {("POST", ga.STS_URL): sts, ("POST", "https://iamcredentials.googleapis.com/"): imp}


def test_subject_token_is_a_signed_sts_request_bound_to_audience():
    tok = ga.aws_subject_token(AUD, "us-east-1", creds())
    d = json.loads(urllib.parse.unquote(tok))
    assert d["method"] == "POST" and d["url"].startswith("https://sts.us-east-1.amazonaws.com/?Action=GetCallerIdentity")
    h = {x["key"].lower(): x["value"] for x in d["headers"]}
    assert h["x-goog-cloud-target-resource"] == AUD
    assert h["authorization"].startswith("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/")
    assert "x-goog-cloud-target-resource" in h["authorization"]  # audience is part of the signature
    assert h["x-amz-security-token"] == "session-token-xyz" and h["host"] == "sts.us-east-1.amazonaws.com"
    assert "wJalrXUtnFEMI" not in tok  # secret key never leaves the process


def test_exchange_then_impersonate_with_only_requested_scopes():
    http = FakeHttp(routes())
    t = provider(http).token([ga.SCOPE_GTM_READ])
    assert t == "ya29.final"
    sts, imp = http.calls
    assert sts["json"]["subjectTokenType"] == ga.SUBJECT_TOKEN_TYPE and sts["json"]["audience"] == AUD
    assert imp["url"].endswith("/serviceAccounts/%s:generateAccessToken" % SA)
    assert imp["json"] == {"scope": [ga.SCOPE_GTM_READ], "lifetime": "900s"}
    assert imp["headers"]["Authorization"] == "Bearer fed"


def test_tokens_cached_per_scope_set():
    http = FakeHttp(routes())
    p = provider(http)
    p.token([ga.SCOPE_GTM_READ]); p.token([ga.SCOPE_GTM_READ])
    assert len(http.calls) == 2
    p.token([ga.SCOPE_GTM_PUBLISH])
    assert len(http.calls) == 4


def test_sts_rejection_and_impersonation_denied_have_actionable_errors():
    with pytest.raises(HubError, match="STS rejected"):
        provider(FakeHttp(routes(sts=(400, {})))).token([ga.SCOPE_GTM_READ])
    with pytest.raises(HubError, match="workloadIdentityUser"):
        provider(FakeHttp(routes(imp=(403, {})))).token([ga.SCOPE_GTM_READ])


def test_bad_audience_or_service_account_rejected():
    with pytest.raises(HubError):
        ga.WifTokenProvider("https://evil", SA)
    with pytest.raises(HubError):
        ga.WifTokenProvider(AUD, "user@gmail.com")


def test_local_provider_refuses_inside_lambda(monkeypatch):
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "x")
    with pytest.raises(HubError, match="Lambda"):
        ga.LocalGcloudTokenProvider("{}")
