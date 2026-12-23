"""Vertex AI / Gemini adapter and the settings-driven gateway config. Provider HTTP is injected: no network."""
import pytest
import aw_models as m
GOOD = [{"role": "user", "content": "Summarise this note."}]
PRICES = {"gem-test": {"inPerMTok": 1_000_000, "outPerMTok": 2_000_000}}
class Ledger:
    def reserve(self, actor, est, limit):
        return 1
    def settle(self, rid, row):
        pass
def gw(enabled=True, verified=True, adapter=None):
    cfg = m.config_from_settings({"allow": {"gemini": ["gem-test"], "vertex": ["gem-test"]}, "dataClasses": {"gemini": ["internal"], "vertex": ["internal"]}},
                                 PRICES, {"dailyMicro": 5_000_000}, {"gemini": enabled, "vertex": enabled}, {"gemini": verified, "vertex": verified})
    ad = {} if adapter is None else {"gemini": adapter, "vertex": adapter}
    return m.Gateway(ad, lambda: cfg, Ledger())
def err(fn):
    with pytest.raises(m.GatewayError) as e:
        fn()
    return e.value.code
@pytest.mark.parametrize("p", ["gemini", "vertex"])
def test_google_providers_are_disabled_by_default(p):
    ok = lambda *a: ("x", 1, 1)  # noqa: E731
    assert err(lambda: gw(enabled=False, adapter=ok).chat("u", p, "gem-test", GOOD, 10)) == "provider_disabled"
    assert err(lambda: m.Gateway({p: ok}, lambda: m.config_from_settings({}, {}, {}, {}, {}), Ledger()).chat("u", p, "gem-test", GOOD, 10)) == "provider_disabled"
@pytest.mark.parametrize("p", ["gemini", "vertex"])
def test_enabled_but_unverified_google_provider_is_refused_without_calling(p):
    calls = []
    assert err(lambda: gw(verified=False, adapter=lambda *a: calls.append(a)).chat("u", p, "gem-test", GOOD, 10)) == "provider_unverified"
    assert calls == []
def test_enabled_verified_without_adapter_is_unconfigured():
    assert err(lambda: gw().chat("u", "gemini", "gem-test", GOOD, 10)) == "provider_unconfigured"
def test_verified_google_provider_runs_through_the_same_controls():
    r = gw(adapter=lambda model, system, msgs, n: ("hello", 100, 10)).chat("u", "gemini", "gem-test", GOOD, 10)
    assert r.text == "hello" and r.cost_micro_usd == 120
    assert err(lambda: gw(adapter=lambda *a: ("x", 1, 1)).chat("u", "gemini", "not-listed", GOOD, 10)) == "model_not_allowed"
def test_vertex_adapter_request_shape_and_parsing():
    seen = {}
    def post(url, headers, body):
        seen.update(url=url, headers=headers, body=body)
        return {"candidates": [{"content": {"parts": [{"text": "hi "}, {"text": "there"}]}, "finishReason": "STOP"}],
                "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 3}}
    call = m.vertex_adapter(lambda: "tok", "my-project-1", "us-central1", post)
    out = call("gem-test", "be brief", [{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}, {"role": "user", "content": "c"}], 50)
    assert out == ("hi there", 7, 3)
    assert seen["url"] == "https://us-central1-aiplatform.googleapis.com/v1/projects/my-project-1/locations/us-central1/publishers/google/models/gem-test:generateContent"
    assert seen["headers"]["Authorization"] == "Bearer tok"
    assert [c["role"] for c in seen["body"]["contents"]] == ["user", "model", "user"]
    assert seen["body"]["systemInstruction"]["parts"][0]["text"] == "be brief" and seen["body"]["generationConfig"]["maxOutputTokens"] == 50
@pytest.mark.parametrize("resp,code", [
    ({"candidates": [{"finishReason": "SAFETY"}], "usageMetadata": {"promptTokenCount": 1}}, "blocked"),
    ({"promptFeedback": {"blockReason": "OTHER"}, "candidates": [{}], "usageMetadata": {"promptTokenCount": 1}}, "blocked"),
    ({"candidates": []}, "bad_provider_response"), ({}, "bad_provider_response")])
def test_vertex_adapter_blocked_and_malformed(resp, code):
    call = m.vertex_adapter(lambda: "tok", "my-project-1", "us-central1", lambda *a: resp)
    assert err(lambda: call("gem-test", None, GOOD, 5)) == code
@pytest.mark.parametrize("project,location,model", [("../x", "us-central1", "m"), ("my-project-1", "us-central1/../../", "m"),
                                                    ("my-project-1", "us-central1", "m/../../x"), ("", "us-central1", "m")])
def test_vertex_adapter_rejects_url_injection(project, location, model):
    called = []
    call = m.vertex_adapter(lambda: "tok", project, location, lambda *a: called.append(a))
    assert err(lambda: call(model, None, GOOD, 5)) == "provider_unconfigured" and not called
def test_http_post_refuses_hosts_outside_the_allow_list():
    assert err(lambda: m._http_post("https://evil.example/v1/projects/p/locations/l/publishers/google/models/m:generateContent", {}, {})) == "host_not_allowed"
    assert err(lambda: m._http_post("https://us-central1-aiplatform.googleapis.com.evil.example/v1/projects/my-project-1/locations/us/publishers/google/models/m:generateContent", {}, {})) == "host_not_allowed"
def test_missing_google_token_source_is_unconfigured_not_a_crash():
    def no_token():
        raise LookupError("none")
    call = m.vertex_adapter(no_token, "my-project-1", "us-central1", lambda *a: {})
    assert err(lambda: call("gem-test", None, GOOD, 5)) == "provider_unconfigured"
# ---- settings -> gateway config: malformed config yields an empty allow-list, never a permissive one ----
@pytest.mark.parametrize("raw", [None, "x", [], {"allow": "x"}, {"allow": {"openai": "gpt"}}, {"allow": {"openai": [1, None]}}])
def test_malformed_model_settings_allow_nothing(raw):
    cfg = m.config_from_settings(raw, {}, {}, {"openai": True}, {})
    assert all(v == [] for v in cfg.allow.values()) and cfg.daily_limit_micro is None
def test_only_integer_prices_and_limits_are_accepted_and_unknown_data_classes_dropped():
    cfg = m.config_from_settings({"allow": {"a": ["m"]}, "dataClasses": {"a": ["public", "secret"]}}, {"m": {"inPerMTok": "1", "outPerMTok": 2}, "n": {"inPerMTok": 1, "outPerMTok": 2}},
                                 {"dailyMicro": True}, {"a": "yes"}, None)
    assert cfg.prices == {"n": {"inPerMTok": 1, "outPerMTok": 2}} and cfg.daily_limit_micro is None
    assert cfg.data_classes == {"a": ["public"]} and cfg.enabled == {"a": False}
def test_gemini_developer_api_uses_api_key_header_and_its_own_host_never_a_bearer_token():
    seen = {}
    def post(url, headers, body):
        seen.update(url=url, headers=headers)
        return {"candidates": [{"content": {"parts": [{"text": "ok"}]}, "finishReason": "STOP"}],
                "usageMetadata": {"promptTokenCount": 4, "candidatesTokenCount": 1}}
    assert m.gemini_adapter(lambda: "key-1", post)("gem-test", None, GOOD, 8) == ("ok", 4, 1)
    assert seen["url"] == "https://generativelanguage.googleapis.com/v1beta/models/gem-test:generateContent"
    assert seen["headers"]["x-goog-api-key"] == "key-1" and "Authorization" not in seen["headers"]
def test_gemini_developer_api_rejects_model_ids_that_could_alter_the_url_and_missing_keys():
    called = []
    assert err(lambda: m.gemini_adapter(lambda: "k", lambda *a: called.append(a))("../x", None, GOOD, 5)) == "provider_unconfigured"
    def nokey():
        raise LookupError("no credential registered")
    e = pytest.raises(m.GatewayError, m.gemini_adapter(nokey, lambda *a: called.append(a)), "gem-test", None, GOOD, 5).value
    assert e.code == "provider_unconfigured" and e.status == 503 and "no credential registered" in e.message and called == []
def test_http_allowlist_admits_only_the_two_google_endpoints():
    for bad in ("https://generativelanguage.googleapis.com.evil.test/v1beta/models/x:generateContent",
                "https://generativelanguage.googleapis.com/v1beta/models/x:streamGenerateContent",
                "http://generativelanguage.googleapis.com/v1beta/models/x:generateContent"):
        assert err(lambda: m._http_post(bad, {}, {})) == "host_not_allowed"
