import hashlib
import hmac
import json
import pytest
import ph_core as core
import ph_hub
import ph_meta_platform as mp
import ph_meta
import ph_registry as reg
from ph_core import HubError, PolicyDenied
from hub_fakes import FakeHttp, HUB_ENV, approval_kwargs, approve

G = "https://graph.facebook.com/v21.0/"
ACT, WABA, PIXEL, BIZ, CAT = "act_506155527842845", "1111111111", "2222222222", "3333333333", "4444444444"
SECRET = {"access_token": "TOK_SECRET_VALUE", "app_secret": "APP_SECRET_VALUE", "waba_t_id": WABA}
PROOF = hmac.new(b"APP_SECRET_VALUE", b"TOK_SECRET_VALUE", hashlib.sha256).hexdigest()
NOW = 1_800_000_000


def routes(extra=None):
    r = {
        ("GET", G + ACT + "/adspixels"): (200, {"data": [{"id": PIXEL, "name": "px"}]}),
        ("GET", G + ACT + "/campaigns"): (200, {"data": [{"id": "999000111", "name": "C", "status": "ACTIVE"}],
                                                 "paging": {"cursors": {"after": "AFT"}, "next": "https://graph.facebook.com/x?access_token=LEAK"}}),
        ("GET", G + ACT + "/insights"): (200, {"data": [
            {"ad_id": "1", "actions": [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "4"}, {"action_type": "link_click", "value": "9"}],
             "cost_per_action_type": [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "12.5"}]},
            {"ad_id": "2", "actions": [{"action_type": "link_click", "value": "3"}]}]}),
        ("GET", G + ACT + "?"): (200, {"business": {"id": BIZ}}),
        ("GET", G + WABA + "/phone_numbers"): (200, {"data": [{"id": "5555555555", "status": "CONNECTED"}]}),
        ("GET", G + WABA + "/flows"): (200, {"data": [{"id": "6666666666", "name": "f"}]}),
        ("GET", G + WABA + "/message_templates"): (200, {"data": [{"id": "1", "name": "hello", "status": "APPROVED"}]}),
        ("GET", G + WABA + "?"): (200, {"id": WABA, "owner_business_info": {"id": BIZ}, "account_review_status": "APPROVED"}),
        ("GET", G + "6666666666"): (200, {"id": "6666666666", "name": "f", "status": "PUBLISHED", "preview": {"preview_url": "https://business.facebook.com/p", "expires_at": "x"}}),
        ("GET", G + "7777777777"): (200, {"id": "7777777777", "mime_type": "image/png", "file_size": 5, "sha256": "ab", "url": "https://lookaside/secret"}),
        ("GET", G + "5555555555/settings"): (200, {"calling": {"status": "ENABLED"}}),
        ("GET", G + BIZ + "/owned_product_catalogs"): (200, {"data": [{"id": CAT}]}),
        ("GET", G + CAT + "/products"): (200, {"data": [{"id": "p1"}], "paging": {"cursors": {"after": "AFT"}, "next": "https://graph.facebook.com/x?access_token=LEAK"}}),
        ("GET", G + CAT + "/diagnostics"): (200, {"data": [{"severity": "warning"}]}),
        ("GET", G + PIXEL + "/stats"): (200, {"data": [{"count": 3}]}),
        ("GET", G + PIXEL + "?"): (200, {"id": PIXEL, "last_fired_time": "t"}),
        ("GET", G + PIXEL + "/da_checks"): (200, {"data": []}),
        ("GET", G + "me/accounts"): (200, {"data": [{"id": "8888888888", "name": "Pg", "instagram_business_account": {"id": "9999999999"}}]}),
        ("GET", G + "9999999999/media"): (200, {"data": [{"id": "m1"}]}),
        ("GET", G + "me/businesses"): (200, {"data": [{"id": BIZ, "name": "B"}, {"id": "123456789", "name": "Other"}]}),
        ("POST", G + PIXEL + "/events"): (200, {"events_received": 1, "fbtrace_id": "tr"}),
        ("POST", G + WABA + "/message_templates"): (200, {"id": "tpl1", "status": "PENDING"}),
        ("POST", G + "999000111"): (200, {"success": True}),
    }
    r.update(extra or {})
    return r


def adapter(extra=None, http=None):
    http = http or FakeHttp(routes(extra))
    return mp.MetaPlatformAdapter(lambda: SECRET, http, lambda: {"waba_accounts": {"1212121212": {}}}, now=lambda: NOW), http


def posts(http):
    return [c for c in http.calls if c["method"] == "POST"]


# ---- allow-list / denial --------------------------------------------------------------
def test_ad_account_and_waba_allowlist_denials():
    a, http = adapter()
    for args in ({"ad_account_id": "act_99999999"}, {"ad_account_id": "me"}, {"ad_account_id": "act_1; drop"}):
        with pytest.raises(HubError):
            a.campaign_set_status(dict(args, campaign_id="999000111", status="PAUSED"))
    with pytest.raises(HubError):
        a.template_create(tpl(waba_id="9999999999"))
    assert not http.calls
    assert a.allowed_wabas() == [WABA, "1212121212"]
    assert a.accounts_allowed({}) == {"ad_accounts": [ACT], "wabas": [WABA, "1212121212"]}
def test_discovered_ids_only_and_unexpected_args():
    a, _ = adapter()
    for fn, args in ((a.catalog_products, {"catalog_id": "5000000000"}),
                     (a.wa_flow_preview, {"waba_id": WABA, "flow_id": "5000000000"}),
                     (a.capi_send, dict(pixel_id="5000000000")),
                     (a.campaign_set_status, {"ad_account_id": ACT, "campaign_id": "999000111", "status": "PAUSED", "evil": 1})):
        with pytest.raises(HubError):
            fn(args)
# ---- reads -----------------------------------------------------------------------------
def test_reads_work_and_signed_without_token_in_url_or_next_url_leak():
    a, http = adapter()
    assert a.wa_flow_preview({"waba_id": WABA, "flow_id": "6666666666"})["preview_url"].startswith("https://")
    r = a.catalog_products({"catalog_id": CAT, "limit": 5})
    assert r["count"] == 1 and "LEAK" not in json.dumps(r) and r["next_cursor"] == "AFT"
    assert all("appsecret_proof=" + PROOF in c["url"] for c in http.calls)
    assert all("TOK_SECRET_VALUE" not in c["url"] and "APP_SECRET_VALUE" not in c["url"] for c in http.calls)
    assert all(c["headers"]["Authorization"] == "Bearer TOK_SECRET_VALUE" for c in http.calls)
def test_wa_media_drops_download_url_and_requires_phone_under_waba():
    a, _ = adapter()
    out = a.wa_media({"waba_id": WABA, "phone_number_id": "5555555555", "media_id": "7777777777"})
    assert "url" not in out and out["mime_type"] == "image/png"
    with pytest.raises(HubError):
        a.wa_media({"waba_id": WABA, "phone_number_id": "1234567890", "media_id": "7777777777"})
def test_graph_errors_hide_secrets():
    a, _ = adapter({("GET", G + CAT + "/products"): (400, {"error": {"code": 100, "message": "Bad TOK_SECRET_VALUE"}})})
    with pytest.raises(HubError) as e:
        a.catalog_products({"catalog_id": CAT})
    assert "TOK_SECRET" not in str(e.value) and "code 100" in str(e.value)
    a2, _ = adapter({("GET", G + CAT + "/products"): (401, None)})
    with pytest.raises(HubError, match="rejected"):
        a2.catalog_products({"catalog_id": CAT})
    a3 = mp.MetaPlatformAdapter(lambda: {}, FakeHttp())
    with pytest.raises(HubError, match="not configured"):
        a3.campaign_set_status({"ad_account_id": ACT, "campaign_id": "999000111", "status": "PAUSED"})
# ---- CAPI -------------------------------------------------------------------------------
def capi(**kw):
    base = {"pixel_id": PIXEL, "event_name": "Purchase", "event_id": "order-1001-purchase", "event_time": NOW - 60, "consent": True,
            "event_source_url": "https://wecare.digital/thanks", "custom_data": {"value": 10.5, "currency": "INR"},
            "user_data": {"email": "  Jane.Doe@Example.COM ", "phone": "+91 98765-43210", "first_name": " Jane ", "external_id": "BSUID-abc",
                          "client_ip_address": "203.0.113.5", "client_user_agent": "UA/1.0", "fbp": "fb.1.2.3"}}
    base.update(kw)
    return base


def sha(x):
    return hashlib.sha256(x.encode()).hexdigest()


def test_capi_dry_run_hashes_pii_per_meta_rules_and_returns_no_raw_pii():
    a, http = adapter()
    out = a.capi_send(capi(test_event_code="TEST123"))
    ud = out["payload"]["data"][0]["user_data"]
    assert ud["em"] == [sha("jane.doe@example.com")] and ud["ph"] == [sha("919876543210")] and ud["fn"] == [sha("jane")]
    assert ud["external_id"] == [sha("bsuid-abc")]
    assert ud["client_ip_address"] == "203.0.113.5" and ud["fbp"] == "fb.1.2.3"   # unhashed per Meta
    text = json.dumps(out)
    for raw in ("Jane", "example.com", "98765", "BSUID"):
        assert raw not in text
    assert out["dry_run"] is True and out["executed"] is False and out["payload"]["test_event_code"] == "TEST123"
    assert not posts(http)


def test_capi_consent_refusal():
    a, http = adapter()
    for c in (False, None, "true", 1):
        args = capi()
        args["consent"] = c
        with pytest.raises(HubError, match="consent"):
            a.capi_send(args)
    args = capi()
    del args["consent"]
    with pytest.raises(HubError, match="consent"):
        a.capi_send(args)
    assert not http.calls


def test_capi_requires_event_id_and_validates():
    a, _ = adapter()
    bad = [capi(event_id=""), capi(event_id="short"), capi(event_time=NOW - 9 * 86400), capi(event_time=NOW + 99999), capi(event_name="Hack"),
           capi(pixel_id="5000000000"), capi(user_data={"email": "nope"}), capi(user_data={"client_user_agent": "x"}),
           capi(user_data={"email": "a@b.co", "ssn": "1"}), capi(test_event_code="PROD"), capi(custom_data={"value": 1}),
           capi(event_source_url="http://wecare.digital/")]
    d = capi()
    del d["event_id"]
    bad.append(d)
    for args in bad:
        with pytest.raises(HubError):
            a.capi_send(args)


def test_capi_live_sends_once_and_dedupes_event_id():
    a, http = adapter()
    r = a.capi_send(capi(dry_run=False, test_event_code="TEST123"))
    assert r["executed"] and r["test_mode"] and r["events_received"] == 1
    body = posts(http)[0]["json"]
    assert body["test_event_code"] == "TEST123" and body["data"][0]["event_id"] == "order-1001-purchase"
    assert "jane" not in json.dumps(body).lower()
    with pytest.raises(HubError, match="deduplication"):
        a.capi_send(capi(dry_run=False, test_event_code="TEST123"))
    assert len(posts(http)) == 1


# ---- other writes --------------------------------------------------------------------------
def test_campaign_status_dry_run_default_and_live():
    a, http = adapter({("GET", G + ACT + "/campaigns"): (200, {"data": [{"id": "999000111", "name": "C", "status": "ACTIVE"}]})})
    d = a.campaign_set_status({"ad_account_id": ACT, "campaign_id": "999000111", "status": "PAUSED"})
    assert d["dry_run"] and not d["executed"] and d["plan"]["from"] == "ACTIVE" and not posts(http)
    with pytest.raises(HubError):
        a.campaign_set_status({"ad_account_id": ACT, "campaign_id": "999000111", "status": "DELETED"})
    other, _ = adapter({("GET", G + ACT + "/campaigns"): (200, {"data": []})})
    with pytest.raises(HubError, match="not a campaign"):
        other.campaign_set_status({"ad_account_id": ACT, "campaign_id": "999000112", "status": "PAUSED"})
    live = a.campaign_set_status({"ad_account_id": ACT, "campaign_id": "999000111", "status": "PAUSED", "dry_run": False})
    assert live["executed"] and posts(http)[0]["url"].startswith(G + "999000111?")


def tpl(**kw):
    base = {"waba_id": WABA, "name": "order_update", "language": "en_US", "category": "UTILITY", "components": [
        {"type": "BODY", "text": "Hi {{1}}", "example": {"body_text": [["Jane"]]}},
        {"type": "BUTTONS", "buttons": [{"type": "FLOW", "text": "Open", "flow_id": "6666666666", "flow_action": "NAVIGATE", "navigate_screen": "HOME"},
                                        {"type": "FLOW", "text": "Go", "flow_id": "6666666666", "flow_action": "data_exchange"}]}]}
    base.update(kw)
    return base


def test_template_create_dry_run_default_and_validation():
    a, http = adapter()
    d = a.template_create(tpl())
    acts = [b["flow_action"] for b in d["payload"]["components"][1]["buttons"]]
    assert d["dry_run"] and acts == ["navigate", "data_exchange"] and not posts(http)
    for bad in (tpl(waba_id="9999999999"), tpl(category="PROMO"), tpl(name="Bad Name"), tpl(components=[]),
                tpl(components=[{"type": "BODY", "text": "Hi {{1}}"}]),
                tpl(components=[{"type": "BODY", "text": "x"}, {"type": "BUTTONS", "buttons": [{"type": "FLOW", "text": "o", "flow_id": "6666666666", "flow_action": "OTHER"}]}]),
                tpl(components=[{"type": "FOOTER", "text": "x"}])):
        with pytest.raises(HubError):
            a.template_create(bad)
    assert a.template_create(tpl(dry_run=False))["id"] == "tpl1" and len(posts(http)) == 1


# ---- gateway integration ----------------------------------------------------------------------
def gateway(writes=False):
    class Sec:
        def get(self, n):
            return {"wecare/meta-system-user-token": SECRET}.get(n)

    class Tok(object):
        def token(self, scopes):
            return "x"
    env = {"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_ENV": HUB_ENV} if writes else {}
    from ph_google_auth import TokenProvider
    return ph_hub.build_gateway(env, Sec(), FakeHttp(routes()), reader_tokens=None, writer_tokens=Tok() if writes else None,
                                extra_services=True, audit_sink=lambda r: None, **approval_kwargs())


def test_gateway_lists_reads_only_without_writes_and_never_deletes():
    gw = gateway()
    names = set(gw.tools)
    assert {"meta_allowed_assets", "meta_catalog_products", "meta_wa_flow_preview", "meta_wa_media_info"} <= names
    assert not {"meta_campaign_set_status", "meta_capi_send_event", "meta_wa_template_create"} & names
    assert not [n for n in names if "delete" in n or "send_message" in n]
    assert {gw.tools[n].risk for n in ("meta_allowed_assets", "meta_catalog_products", "meta_wa_flow_preview", "meta_wa_media_info")} == {"read"}
def test_no_duplicate_tool_ids_with_ph_meta_and_services_exist_in_registry():
    own = {t.name: t for t in mp.MetaPlatformAdapter(lambda: SECRET, FakeHttp()).tools()}
    base = {t.name for t in ph_meta.MetaAdsAdapter(lambda: SECRET, FakeHttp()).tools()}
    assert not set(own) & base
    assert {t.adapter for t in own.values()} <= set(reg.BY_ID)
    assert set(own) == {"meta_allowed_assets", "meta_catalog_products", "meta_wa_flow_preview", "meta_wa_media_info",
                        "meta_campaign_set_status", "meta_capi_send_event", "meta_wa_template_create"}
def test_gateway_write_tools_need_signed_approval_and_bound_args():
    gw = gateway(writes=True)
    assert gw.tools["meta_campaign_set_status"].risk == "budget" and gw.tools["meta_capi_send_event"].risk == "write"
    args = capi(test_event_code="TEST123")
    args["event_time"] = int(__import__("time").time()) - 5
    assert gw.call("owner", "meta_capi_send_event", args)["dry_run"] is True  # dry run: no approval, nothing sent
    live = dict(args, dry_run=False)
    with pytest.raises(PolicyDenied):
        gw.call("owner", "meta_capi_send_event", live)
    tok = approve("meta_capi_send_event", live, "owner")
    try:
        gw.call("owner", "meta_capi_send_event", live, tok)
    except HubError:  # approved; the fake Graph API may refuse the live send, which is fine here
        pass
    with pytest.raises(PolicyDenied, match="already used"):
        gw.call("owner", "meta_capi_send_event", live, tok)
    with pytest.raises(PolicyDenied, match="does not match"):
        gw.call("owner", "meta_capi_send_event", dict(live, test_event_code="OTHER1"), approve("meta_capi_send_event", live, "owner"))
    assert "TOK_SECRET_VALUE" not in json.dumps(gw.audit.records) and "jane" not in json.dumps(gw.audit.records).lower()


def test_gateway_without_extra_services_has_no_new_tools():
    class Sec:
        def get(self, n):
            return None
    gw = ph_hub.build_gateway({}, Sec(), FakeHttp(), extra_services=False, audit_sink=lambda r: None)
    assert not [n for n in gw.tools if n.startswith("meta_")]
