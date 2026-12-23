import hashlib
import hmac
import json
import pytest
import ph_core as core
import ph_hub
import ph_probes
import ph_meta_platform as mp
import ph_meta_platform_probes as mpp
import ph_provider_probes as pp
import ph_registry as reg
from ph_core import HubError, PolicyDenied
from hub_fakes import FakeHttp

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
        ("GET", G + CAT + "/products"): (200, {"data": [{"id": "p1"}]}),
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
            a.campaigns(args)
    with pytest.raises(HubError):
        a.wa_templates({"waba_id": "9999999999"})
    assert not http.calls
    assert a.allowed_wabas() == [WABA, "1212121212"]


def test_discovered_ids_only_and_unexpected_args():
    a, _ = adapter()
    for fn, args in ((a.pixel_stats, {"pixel_id": "5000000000"}), (a.catalog_products, {"catalog_id": "5000000000"}),
                     (a.business_assets, {"business_id": "5000000000", "asset": "owned_pages"}),
                     (a.ig_media, {"ig_user_id": "5000000000"}), (a.page_posts, {"page_id": "5000000000"}),
                     (a.wa_flow_preview, {"waba_id": WABA, "flow_id": "5000000000"}),
                     (a.wa_calling, {"waba_id": WABA, "phone_number_id": "5000000000"}),
                     (a.campaigns, {"ad_account_id": ACT, "evil": 1}), (a.insights, {"ad_account_id": ACT, "since": "2026-01-02", "until": "2026-01-01"}),
                     (a.insights, {"ad_account_id": ACT, "since": "2026-01-01", "until": "2026-01-02", "fields": ["secret"]})):
        with pytest.raises(HubError):
            fn(args)


def test_businesses_filtered_to_derived_set():
    a, _ = adapter()
    assert [b["id"] for b in a.businesses({})["rows"]] == [BIZ]


# ---- reads -----------------------------------------------------------------------------
def test_reads_work_and_signed_without_token_in_url_or_next_url_leak():
    a, http = adapter()
    r = a.campaigns({"ad_account_id": ACT, "limit": 5})
    assert r["next_cursor"] == "AFT" and "LEAK" not in json.dumps(r)
    assert a.wa_phones({"waba_id": WABA})["count"] == 1
    assert a.wa_flow_preview({"waba_id": WABA, "flow_id": "6666666666"})["preview_url"].startswith("https://")
    assert a.wa_calling({"waba_id": WABA, "phone_number_id": "5555555555"})["calling"]["status"] == "ENABLED"
    assert a.catalog_products({"catalog_id": CAT})["count"] == 1
    assert a.pixel_stats({"pixel_id": PIXEL})["data"][0]["count"] == 3
    assert a.ig_media({"ig_user_id": "9999999999"})["count"] == 1
    assert a.wa_marketing_eligibility({"waba_id": WABA})["id"] == WABA
    assert all("appsecret_proof=" + PROOF in c["url"] for c in http.calls)
    assert all("TOK_SECRET_VALUE" not in c["url"] and "APP_SECRET_VALUE" not in c["url"] for c in http.calls)
    assert all(c["headers"]["Authorization"] == "Bearer TOK_SECRET_VALUE" for c in http.calls)


def test_wa_media_drops_download_url_and_requires_phone_under_waba():
    a, _ = adapter()
    out = a.wa_media({"waba_id": WABA, "phone_number_id": "5555555555", "media_id": "7777777777"})
    assert "url" not in out and out["mime_type"] == "image/png"
    with pytest.raises(HubError):
        a.wa_media({"waba_id": WABA, "phone_number_id": "1234567890", "media_id": "7777777777"})


def test_ctwa_reports_only_messaging_actions_and_explains_ctwa_clid():
    a, _ = adapter()
    r = a.ctwa({"ad_account_id": ACT, "since": "2026-01-01", "until": "2026-01-07"})
    assert r["count"] == 1 and r["rows"][0]["messaging_actions"] == {"onsite_conversion.messaging_conversation_started_7d": "4"}
    assert "ctwa_clid" in r["note"]


def test_graph_errors_hide_secrets():
    a, _ = adapter({("GET", G + ACT + "/campaigns"): (400, {"error": {"code": 100, "message": "Bad TOK_SECRET_VALUE"}})})
    with pytest.raises(HubError) as e:
        a.campaigns({"ad_account_id": ACT})
    assert "TOK_SECRET" not in str(e.value) and "code 100" in str(e.value)
    a2, _ = adapter({("GET", G + ACT + "/campaigns"): (401, None)})
    with pytest.raises(HubError, match="rejected"):
        a2.campaigns({"ad_account_id": ACT})
    a3 = mp.MetaPlatformAdapter(lambda: {}, FakeHttp())
    with pytest.raises(HubError, match="not configured"):
        a3.campaigns({"ad_account_id": ACT})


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
            return {"wecare/meta-system-user-token": SECRET, "wecare/platform-hub/approval-key": {"key": "k" * 40}}.get(n)

    class Tok(object):
        def token(self, scopes):
            return "x"
    env = {"PLATFORM_HUB_WRITES": "enabled"} if writes else {}
    from ph_google_auth import TokenProvider
    return ph_hub.build_gateway(env, Sec(), FakeHttp(routes()), reader_tokens=None, writer_tokens=Tok() if writes else None,
                                extra_services=True, audit_sink=lambda r: None)


def test_gateway_lists_reads_only_without_writes_and_never_deletes():
    gw = gateway()
    names = set(gw.tools)
    assert "meta_mkt_campaigns" in names and "meta_ctwa_attribution" in names and "meta_wa_templates" in names
    assert not {"meta_campaign_set_status", "meta_capi_send_event", "meta_wa_template_create"} & names
    assert not [n for n in names if "delete" in n or "send_message" in n]
    assert {t.risk for t in gw.tools.values() if t.name.startswith("meta_") and t.name in ("meta_mkt_campaigns",)} == {"read"}


def test_gateway_write_tools_need_signed_approval_and_bound_args():
    gw = gateway(writes=True)
    assert gw.tools["meta_campaign_set_status"].risk == "budget" and gw.tools["meta_capi_send_event"].risk == "write"
    args = capi(test_event_code="TEST123")
    with pytest.raises(PolicyDenied):
        gw.call("owner", "meta_capi_send_event", args)
    key = ("k" * 40).encode()
    args["event_time"] = int(__import__("time").time()) - 5
    tok = core.mint_approval(key, "meta_capi_send_event", args, "owner")
    assert gw.call("owner", "meta_capi_send_event", args, tok)["dry_run"] is True
    with pytest.raises(PolicyDenied, match="already used"):
        gw.call("owner", "meta_capi_send_event", args, tok)
    tok2 = core.mint_approval(key, "meta_capi_send_event", args, "owner")
    with pytest.raises(PolicyDenied, match="does not match"):
        gw.call("owner", "meta_capi_send_event", dict(args, dry_run=False), tok2)
    assert "TOK_SECRET_VALUE" not in json.dumps(gw.audit.records) and "jane" not in json.dumps(gw.audit.records).lower()


def test_gateway_without_extra_services_has_no_new_tools():
    class Sec:
        def get(self, n):
            return None
    gw = ph_hub.build_gateway({}, Sec(), FakeHttp(), extra_services=False, audit_sink=lambda r: None)
    assert not [n for n in gw.tools if n.startswith("meta_")]


# ---- probes and registry --------------------------------------------------------------------------
def pctx(secrets, rts):
    return ph_probes.ProbeContext(lambda n: secrets.get(n), None, None, FakeHttp(rts), now=7)


def test_probes_pass_with_fake_http_and_leak_nothing():
    c = pctx({"wecare/meta-system-user-token": SECRET, "wecare/meta/payments": {}}, routes())
    for svc, fn in mpp.PROBES.items():
        ev = fn(c)
        assert ev and all(e.ok for e in ev), (svc, [e.to_json() for e in ev if not e.ok])
        assert any(e.stage == "authenticated" for e in ev)
        assert "TOK_SECRET" not in repr([e.to_json() for e in ev])
    assert not [x for x in c.http.calls if x["method"] != "GET"]


def test_probe_without_credentials_fails_cleanly_and_registry_matches_probes():
    ev = mpp.probe_marketing(pctx({}, {}))
    assert len(ev) == 1 and not ev[0].ok
    assert set(mpp.PROBES) <= set(pp.PROBES) and set(mpp.PROBES) <= set(reg.BY_ID)
    for svc in mpp.PROBES:
        d = reg.BY_ID[svc]
        assert d.implemented and set(d.required_tests) <= {"campaigns", "insights", "businesses", "pages", "pixels", "pixel_diagnostics", "catalogs",
                                                           "wabas", "phone_numbers", "templates", "flows", "onboarding_status", "ctwa_report"}


def test_pages_fall_back_to_business_owned_pages():
    a, _ = adapter({("GET", G + "me/accounts"): (200, {"data": []}),
                    ("GET", G + BIZ + "/owned_pages"): (200, {"data": [{"id": "8080808080", "name": "Owned", "instagram_business_account": {"id": "9090909090"}}]})})
    assert a.pages({})["rows"] == [{"id": "8080808080", "name": "Owned", "instagram_business_account": "9090909090"}]
