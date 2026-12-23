"""Hardening: GTM redaction defaults, OpenAI send rules, probe safety, Razorpay output, template-tag audit."""
import time
import pytest
import ph_core as core
import ph_gtm
import ph_openai_ads as oai
import ph_probes as pr
import ph_razorpay as rz
import ph_tracking_audit as audit
from ph_core import HubError
from hub_fakes import FakeHttp

NOW = int(time.time() * 1000)
PIX = oai.PRIMARY_PIXEL
SECRET = "EAABsbCS1iHgBO7ZCmZAh1Zz0aBcDeFgHiJkLmNoPqRsTuVwXyZ"


def flat(x):
    return str(x)


# ---- 3. GTM redaction -------------------------------------------------------
def test_constant_variable_value_is_redacted_even_with_innocent_key():
    v = {"variableId": "1", "name": "Meta CAPI", "type": "c", "parameter": [{"type": "template", "key": "value", "value": "tok_live_abc123"}]}
    out = ph_gtm.redact_gtm(v)
    assert "tok_live_abc123" not in flat(out) and out["parameter"][0]["value"] == "[redacted]" and out["parameter"][0]["key"] == "value"


@pytest.mark.parametrize("vtype", ["c", "smm", "jsm", "remm", "cvt_ABC_12"])
def test_secret_bearing_variable_types_are_redacted(vtype):
    v = {"variableId": "1", "name": "v", "type": vtype, "parameter": [{"type": "template", "key": "value", "value": "hide-me-1"},
         {"type": "list", "key": "map", "list": [{"type": "map", "map": [{"type": "template", "key": "key", "value": "hide-me-2"}]}]}]}
    assert "hide-me" not in flat(ph_gtm.redact_gtm(v))


def test_data_layer_variable_is_kept():
    v = {"variableId": "2", "name": "dlv", "type": "v", "parameter": [{"type": "template", "key": "name", "value": "ecommerce.items"}]}
    assert "ecommerce.items" in flat(ph_gtm.redact_gtm(v))


@pytest.mark.parametrize("key", ["accessKey", "access_key", "apiKey", "api-key", "authHeader", "Bearer", "signature", "jwt", "sasUrl",
                                 "privateKey", "credentials", "clientSecret", "client_secret", "pat", "githubPat", "passwd"])
def test_widened_key_regex(key):
    t = {"tagId": "1", "type": "googtag", "name": "x", "parameter": [{"type": "template", "key": key, "value": "s3cr3t-value"}]}
    assert "s3cr3t-value" not in flat(ph_gtm.redact_gtm(t))


def test_innocent_keys_are_not_over_redacted():
    t = {"tagId": "1", "type": "googtag", "name": "x", "parameter": [{"key": "path", "value": "/a/b"}, {"key": "pattern", "value": "x*"},
                                                                       {"key": "measurementId", "value": "G-1"}]}
    out = flat(ph_gtm.redact_gtm(t))
    assert "/a/b" in out and "x*" in out and "G-1" in out


def test_custom_template_tag_params_all_redacted_but_html_body_kept():
    tpl = {"tagId": "9", "name": "CAPI", "type": "cvt_NCN6S", "parameter": [{"key": "pixelId", "value": "4554612361454941"},
           {"key": "endpoint", "value": "https://graph.example/x"}]}
    html = {"tagId": "10", "name": "base", "type": "html", "parameter": [{"key": "html", "value": 'oaiq("init",{pixelId:"%s",debug:false});' % PIX}]}
    out = flat(ph_gtm.redact_gtm([tpl, html]))
    assert "4554612361454941" not in out and "graph.example" not in out
    assert PIX in out and 'oaiq("init"' in out


def test_server_client_and_transformation_params_all_redacted():
    client = {"clientId": "3", "name": "GA4", "type": "gaaw_client", "parameter": [{"key": "cookieName", "value": "FPID-visible?"}]}
    trans = {"transformationId": "4", "name": "t", "type": "tf_x", "parameter": [{"key": "anything", "value": "hide-this"}]}
    out = flat(ph_gtm.redact_gtm({"client": [client], "transformation": [trans]}))
    assert "FPID-visible" not in out and "hide-this" not in out


def test_entity_name_matching_regex_redacts_values():
    t = {"tagId": "1", "type": "googtag", "name": "Prod API key holder", "parameter": [{"key": "tagId", "value": "G-SECRET1"}]}
    assert "G-SECRET1" not in flat(ph_gtm.redact_gtm(t))


@pytest.mark.parametrize("cred", [SECRET, "sk-" + "a1B2" * 8, "ghp_" + "a1B2c3" * 7, "github_pat_" + "A1b2C3d4E5" * 5,
                                  "a" * 20 + "1" * 20 + "Zz", "0123456789abcdef" * 2])
def test_credential_looking_strings_are_masked_in_html_bodies(cred):
    html = {"tagId": "10", "name": "base", "type": "html", "parameter": [{"key": "html", "value": 'fetch("/x",{headers:{k:"%s"}}); oaiq("init",{pixelId:"%s"});' % (cred, PIX)}]}
    out = flat(ph_gtm.redact_gtm(html))
    assert cred not in out and PIX in out and "[redacted]" in out


def test_resource_paths_and_ids_survive_masking():
    p = "accounts/6372080304/containers/261596462/workspaces/12/tags/33"
    assert p in flat(ph_gtm.redact_gtm({"path": p, "fingerprint": "1700000000000"}))


def test_reader_tools_apply_default_redaction_for_constant_and_access_key():
    var = {"variableId": "1", "name": "n", "type": "c", "parameter": [{"key": "value", "value": "tok-xyz-1"}]}
    tag = {"tagId": "2", "type": "cvt_X", "name": "t", "parameter": [{"key": "accessKey", "value": "AKIA-ish-2"}]}
    ws = "accounts/6372080304/containers/261596462/workspaces/5"
    http = FakeHttp({("GET", ph_gtm.BASE + ws + "/variables"): (200, {"variable": [var]}),
                     ("GET", ph_gtm.BASE + ws + "/tags/2"): (200, tag)})

    class Tk:
        def token(self, scopes):
            return "t"
    r = ph_gtm.GtmReader(Tk(), http)
    out = flat([r.list_entities({"workspace_path": ws, "kind": "variables"}), r.get_entity({"workspace_path": ws, "kind": "tags", "id": "2"})])
    assert "tok-xyz-1" not in out and "AKIA-ish-2" not in out


# ---- 12. insufficient scope -------------------------------------------------
class _Tk:
    def token(self, scopes):
        return "t"


def _reader(status, body):
    return ph_gtm.GtmReader(_Tk(), FakeHttp({("GET", ph_gtm.BASE): (status, body)}))


@pytest.mark.parametrize("body", [
    {"error": {"code": 403, "message": "Request had insufficient authentication scopes.", "status": "PERMISSION_DENIED"}},
    {"error": {"code": 403, "message": "x", "details": [{"reason": "ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}])
def test_insufficient_scope_403_tells_owner_to_reconnect(body):
    with pytest.raises(HubError, match="Reconnect the connector to grant Tag Manager access"):
        _reader(403, body).list_accounts({})


def test_other_403_keeps_generic_message():
    with pytest.raises(HubError, match="denied access"):
        _reader(403, {"error": {"code": 403, "message": "The caller does not have permission"}}).list_accounts({})


# ---- 7, 8. OpenAI rules -----------------------------------------------------
def purchase(attempt="att1"):
    return oai.build_order_event(attempt, 4200, "inr", "https://wecare.digital/checkout/status/", timestamp_ms=NOW)


def adapter(checker=None):
    http = FakeHttp({("POST", oai.ENDPOINT): (200, {"ok": True})})
    return oai.OpenAiAdsAdapter(lambda: "K", http, payment_checker=checker), http


def test_server_validate_refuses_purchase_ids_and_sends_nothing():
    a, http = adapter()
    with pytest.raises(HubError, match="purchase"):
        a.validate_events({"pixel_id": PIX, "events": [purchase()], "server_validate": True})
    assert http.calls == []
    assert a.validate_events({"pixel_id": PIX, "events": [purchase()]})["valid"] is True  # local validation is still fine
    out = a.validate_events({"pixel_id": PIX, "events": [purchase()], "server_validate": True}, from_purchase_path=True)
    assert out["serverValidated"]["validateOnly"] is True


def test_probe_sends_page_viewed_validate_only_with_probe_prefix_never_order_created():
    c = pr.ProbeContext(lambda n: {"api_key": "K"} if "openai" in n else None, None, None,
                        FakeHttp({("POST", oai.ENDPOINT): (200, {})}), now=int(time.time()), gh_token_fn=lambda: "")
    pr.probe_openai(c)
    posts = [x["json"] for x in c.http.calls if x["method"] == "POST"]
    assert len(posts) == 1 and posts[0]["validate_only"] is True
    ev = posts[0]["events"][0]
    assert ev["type"] == "page_viewed" and ev["id"].startswith("probe:") and not ev["id"].startswith("purchase:")


def test_only_the_primary_pixel_is_accepted_second_pixel_is_unverified():
    a, http = adapter()
    for tool in (a.validate_events, a.send_events):
        with pytest.raises(HubError, match="unverified pixel, confirm in Ads Manager"):
            tool({"pixel_id": "RQbAvk8osPsNoQvWJBtJWE", "events": [purchase()]})
    assert oai.DEFAULT_PIXELS == (PIX,) and http.calls == []


@pytest.mark.parametrize("bad_id", ["purchase:", "purchase:a b", "purchase:" + "x" * 65, "order_1", "Purchase:abc", "purchase:a/b", "purchase:é"])
def test_order_created_id_pattern_enforced_on_send(bad_id):
    a, http = adapter(lambda attempt, e: True)
    e = purchase()
    e["id"] = bad_id
    with pytest.raises(HubError):
        a.send_events({"pixel_id": PIX, "events": [e], "dry_run": False})
    assert http.calls == []


def test_order_created_without_checker_is_denied_even_in_dry_run():
    a, http = adapter(None)
    for dry in (True, False):
        with pytest.raises(HubError, match="no Razorpay reconciliation"):
            a.send_events({"pixel_id": PIX, "events": [purchase()], "dry_run": dry})
    assert http.calls == []


def test_checker_must_confirm_captured_payment_and_failures_deny():
    seen = []
    a, http = adapter(lambda attempt, e: seen.append(attempt) or False)
    with pytest.raises(HubError, match="no captured Razorpay payment"):
        a.send_events({"pixel_id": PIX, "events": [purchase("att9")], "dry_run": False})
    assert seen == ["att9"] and http.calls == []

    def boom(attempt, e):
        raise RuntimeError("razorpay down")
    a, http = adapter(boom)
    with pytest.raises(HubError, match="no captured Razorpay payment"):
        a.send_events({"pixel_id": PIX, "events": [purchase()], "dry_run": False})
    a, http = adapter(lambda attempt, e: "yes")  # truthy but not True: still denied
    with pytest.raises(HubError):
        a.send_events({"pixel_id": PIX, "events": [purchase()], "dry_run": False})
    assert http.calls == []


def test_confirmed_purchase_is_sent():
    a, http = adapter(lambda attempt, e: attempt == "att1" and e["data"]["amount"] == 4200)
    out = a.send_events({"pixel_id": PIX, "events": [purchase("att1")], "dry_run": False})
    assert out["validateOnly"] is False and http.calls[0]["json"]["events"][0]["id"] == "purchase:att1"


@pytest.mark.parametrize("patch", [{"id": "probe:hubprobe-1"}, {"id": "test-123"}, {"id": "synthetic_1"}, {"test": True},
                                   {"type": "custom", "custom_event_name": "test_event"}])
def test_test_and_synthetic_events_never_sent(patch):
    a, http = adapter(lambda attempt, e: True)
    e = {"id": "lead-1", "type": "lead_created", "timestamp_ms": NOW, "action_source": "web", "source_url": "https://wecare.digital/",
         "data": {"type": "customer_action"}}
    e.update(patch)
    with pytest.raises(HubError):
        a.send_events({"pixel_id": PIX, "events": [e], "dry_run": False})
    assert http.calls == []


def test_ordinary_non_purchase_event_still_sends():
    a, http = adapter()
    e = {"id": "latest-lead-1", "type": "lead_created", "timestamp_ms": NOW, "action_source": "web", "source_url": "https://wecare.digital/",
         "data": {"type": "customer_action"}}
    assert a.send_events({"pixel_id": PIX, "events": [e], "dry_run": False})["httpStatus"] == 200


# ---- 10. Razorpay output ----------------------------------------------------
def test_razorpay_notes_allowlisted_and_no_email_hash():
    body = {"items": [{"id": "p", "status": "captured", "amount": 1, "email": "a@b.com", "contact": "+91999",
                       "notes": {"attemptId": "a1", "paymentAttemptId": "a2", "orderRef": "o1", "customer_name": "Asha", "phone": "+91999",
                                 "address": "12 Main St", "email": "a@b.com"}}]}
    a = rz.RazorpayAdapter(lambda: {"key_id": "k", "key_secret": "s"}, FakeHttp({("GET", rz.API): (200, body)}))
    row = a.list_payments({"count": 1})["items"][0]
    assert row["notes"] == {"attemptId": "a1", "paymentAttemptId": "a2", "orderRef": "o1"}
    text = flat(row)
    assert "email" not in text and "Asha" not in text and "12 Main" not in text and "+91999" not in text and len(text) < 400


# ---- 9. audit: debug, canonical, template tags ------------------------------
def _codes(findings):
    return {f["code"]: f["severity"] for f in findings}


def test_debug_true_in_gtm_or_site_is_an_error():
    v = {"tag": [{"tagId": "1", "name": "p", "type": "html", "firingTriggerId": ["1"],
                  "parameter": [{"key": "html", "value": 'oaiq("init",{pixelId:"%s",debug:true});' % PIX}]}]}
    assert _codes(audit.analyze_version(v))["OPENAI_DEBUG_ENABLED"] == "error"
    site = audit.extract_site_signals('oaiq("init",{pixelId:"%s",debug:true});' % PIX)
    assert _codes(audit.analyze_version({"tag": []}, site))["OPENAI_DEBUG_ENABLED_SITE"] == "error"


def test_non_canonical_pixel_in_gtm_or_site_is_an_error():
    v = {"tag": [{"tagId": "1", "name": "p", "type": "html", "firingTriggerId": ["1"],
                  "parameter": [{"key": "html", "value": 'oaiq("init",{pixelId:"RQbAvk8osPsNoQvWJBtJWE",debug:false});'}]}]}
    assert _codes(audit.analyze_version(v))["OPENAI_PIXEL_NOT_CANONICAL"] == "error"
    site = audit.extract_site_signals('oaiq("init",{pixelId:"Other123456",debug:false});')
    assert "OPENAI_PIXEL_NOT_CANONICAL" in _codes(audit.analyze_version({"tag": []}, site))
    ok = {"tag": [{"tagId": "1", "name": "p", "type": "html", "firingTriggerId": ["1"],
                   "parameter": [{"key": "html", "value": 'oaiq("init",{pixelId:"%s",debug:false});' % PIX}]}]}
    assert "OPENAI_PIXEL_NOT_CANONICAL" not in _codes(audit.analyze_version(ok))


def test_custom_template_tags_are_scanned_for_pixel_install_and_debug():
    tpl = {"tagId": "7", "name": "OpenAI pixel (template)", "type": "cvt_1_2", "firingTriggerId": ["1"],
           "parameter": [{"key": "pixelId", "value": PIX}, {"key": "debug", "value": "true"}]}
    html = {"tagId": "8", "name": "base", "type": "html", "firingTriggerId": ["1"],
            "parameter": [{"key": "html", "value": 'oaiq("init",{pixelId:"%s",debug:false});' % PIX}]}
    c = _codes(audit.analyze_version({"tag": [tpl, html]}))
    assert c["OPENAI_DUPLICATE_INIT"] == "error" and c["OPENAI_DEBUG_ENABLED"] == "error"
    other = dict(tpl, parameter=[{"key": "pixelId", "value": "Other123456"}])
    assert "OPENAI_PIXEL_NOT_CANONICAL" in _codes(audit.analyze_version({"tag": [other]}))
    meta = {"tagId": "9", "name": "Meta CAPI", "type": "cvt_3_4", "firingTriggerId": ["1"], "parameter": [{"key": "pixelId", "value": "4554612361454941"}]}
    assert not {k for k in _codes(audit.analyze_version({"tag": [meta]})) if k.startswith("OPENAI")} - {"OPENAI_NO_PURCHASE_EVENT_IN_GTM"}
