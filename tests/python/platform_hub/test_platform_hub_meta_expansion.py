"""Meta Business read tools and probes: signing, field allow-lists, bounds, no secrets in outputs, honest probe results."""
import hashlib
import hmac
import json
import re
import urllib.parse

import pytest

import ph_meta
import ph_probes as pr
import ph_provider_probes as pp
import ph_registry as reg
from ph_core import HubError
from hub_fakes import FakeHttp

G = ph_meta.GRAPH
TOKEN, APPSEC = "TOKSECRET123", "APPSEC456"
PROOF = hmac.new(APPSEC.encode(), TOKEN.encode(), hashlib.sha256).hexdigest()
SECRETS = {"wecare/meta-system-user-token": {"access_token": TOKEN, "app_secret": APPSEC},
           "wecare/meta/payments": {"waba_accounts": {"2094615664435155": {}}}}
B, ACT, IG, PX, CAT, WABA, PAGE = "382642103987922", "act_506155527842845", "17841476734674720", "4554612361454941", "1352302853646323", "2094615664435155", "1432612336599115"


def adapter(routes):
    http = FakeHttp(routes)
    return ph_meta.MetaAdsAdapter(lambda: {"access_token": TOKEN, "app_secret": APPSEC}, http), http


def query(call):
    return urllib.parse.parse_qs(urllib.parse.urlparse(call["url"]).query)


def requested_fields(http):
    return {f for c in http.calls for f in query(c).get("fields", [""])[0].replace("{", ",").replace("}", ",").split(",") if f}


def test_every_tool_is_read_and_has_strict_schema_and_unique_name():
    a, _ = adapter({})
    tools = a.tools()
    assert len({t.name for t in tools}) == len(tools) >= 20
    for t in tools:
        assert t.risk == "read", t.name
        assert t.input_schema["additionalProperties"] is False, t.name
    assert {t.adapter for t in tools} >= {"meta-ads", "meta-devtools", "whatsapp-business", "facebook-pages", "instagram", "meta-catalogs", "meta-pixel-capi"}
    for t in tools:  # every adapter id used by a tool is a registered service
        assert t.adapter in reg.BY_ID, t.adapter


def test_all_calls_carry_appsecret_proof_and_keep_token_out_of_urls_and_outputs():
    a, http = adapter({
        ("GET", G + "me/businesses"): (200, {"data": []}),
        ("GET", G + "me/adaccounts"): (200, {"data": [{"business": {"id": B, "name": "W"}}]}),
        ("GET", G + B): (200, {"id": B, "name": "W", "verification_status": "verified"}),
        ("GET", G + B + "/"): (200, {"data": [{"id": "111111", "name": "x", "access_token": "LEAK"}]}),
        ("GET", G + ACT + "/campaigns"): (200, {"data": [{"id": "1", "name": "c", "status": "ACTIVE", "effective_status": "ACTIVE", "objective": "OUTCOME_SALES", "secret": "LEAK"}]}),
        ("GET", G + WABA): (200, {"id": WABA, "name": "W", "account_review_status": "APPROVED", "marketing_messages_lite_api_status": "ONBOARDED",
                                  "health_status": {"can_send_message": "AVAILABLE", "entities": [{"entity_type": "WABA", "can_send_message": "AVAILABLE", "id": "9"}]}}),
        ("GET", G + WABA + "/subscribed_apps"): (200, {"data": [{}, {}]}),
        ("GET", G + WABA + "/phone_numbers"): (200, {"data": [{"id": "5551234567", "status": "CONNECTED", "quality_rating": "GREEN"}]}),
        ("GET", G + "5551234567/settings"): (200, {"calling": {"status": "ENABLED", "callback_permission_status": "ENABLED", "sip": {"servers": [{"password": "LEAK"}]}}}),
    })
    assert a.businesses({})["rows"][0]["verification_status"] == "verified"
    assert a.business_assets({"business_id": B, "asset": "owned_pixels"})["owned_pixels"]["rows"][0] == {
        "id": "111111", "name": "x", "last_fired_time": None, "is_unavailable": None, "creation_time": None}
    camp = a.ads_list({"ad_account_id": ACT, "kind": "campaigns"})
    assert camp["rows"][0].keys() == {"id", "name", "status", "effective_status", "objective"}
    ov = a.waba_overview({"waba_id": WABA})
    assert ov["can_send_message"] == "AVAILABLE" and ov["subscribed_app_count"] == 2 and ov["marketing_messages_lite_api_status"] == "ONBOARDED"
    assert "id" not in ov["health_entities"][0]
    ph = a.waba_phone_numbers({"waba_id": WABA})["rows"][0]
    assert ph["calling"]["status"] == "ENABLED" and "sip" not in ph["calling"]
    assert http.calls and all(query(c)["appsecret_proof"] == [PROOF] for c in http.calls)
    assert all(TOKEN not in c["url"] and c["headers"]["Authorization"] == "Bearer " + TOKEN for c in http.calls)
    for out in (ov, ph, camp):
        blob = json.dumps(out)
        assert TOKEN not in blob and APPSEC not in blob and "LEAK" not in blob


def test_permissions_returns_scope_names_only():
    a, http = adapter({("GET", G + "debug_token"): (200, {"data": {"is_valid": True, "type": "SYSTEM_USER", "app_id": "1", "expires_at": 0,
                                                                   "scopes": ["ads_read", "pages_show_list"],
                                                                   "granular_scopes": [{"scope": "pages_show_list", "target_ids": []}, {"scope": "pages_read_engagement", "target_ids": ["9"]}]}})})
    out = a.permissions({})
    assert out["valid"] and out["scopes"] == ["ads_read", "pages_show_list"] and out["pageScopesWithTargets"] == ["pages_read_engagement"]
    assert TOKEN not in json.dumps(out)
    assert query(http.calls[0])["input_token"] == [TOKEN] and query(http.calls[0])["appsecret_proof"] == [PROOF]


def test_requested_fields_never_include_secrets_messages_or_media_downloads():
    a, http = adapter({("GET", G): (200, {"data": []})})
    a.business_assets({"business_id": B})
    a.ads_list({"ad_account_id": ACT, "kind": "ads"})
    a.ads_list({"ad_account_id": ACT, "kind": "creatives"})
    a.ctwa_ads({"ad_account_id": ACT})
    a.page_posts({"page_id": PAGE})
    a.instagram_media({"instagram_id": IG})
    a.waba_templates({"waba_id": WABA})
    a.waba_flows({"waba_id": WABA})
    a.catalog_diagnostics({"catalog_id": CAT})
    fields = requested_fields(http)
    forbidden = re.compile(r"token|secret|sip|password|messages|conversations|inbox|image_url|object_story|body|components|json|asset|media_url")
    assert not [f for f in fields if forbidden.search(f)], fields
    assert "thumbnail_url" in fields
    paths = " ".join(c["url"] for c in http.calls)
    assert "/conversations" not in paths and "/messages" not in paths and "/media_download" not in paths and "/assets" not in paths


def test_insights_date_range_and_field_allow_list():
    a, http = adapter({("GET", G + ACT + "/insights"): (200, {"data": [{"spend": "1"}]})})
    base = {"ad_account_id": ACT, "since": "2026-10-01", "until": "2026-12-29"}  # 90 days inclusive
    assert a.insights(base)["count"] == 1
    for bad in (dict(base, until="2026-12-30"), dict(base, since="2026-02-30"), dict(base, since="2026-12-30", until="2026-12-01"),
                dict(base, fields=["access_token"]), dict(base, fields=[]), dict(base, fields=["spend"] * 13), dict(base, fields="spend"),
                dict(base, extra=1), dict(base, ad_account_id="act_1")):
        with pytest.raises(HubError):
            a.insights(bad)
    a.insights(dict(base, fields=["spend", "frequency"]))
    assert query(http.calls[-1])["fields"] == ["spend,frequency"]
    assert len(http.calls) == 2


def test_other_ranges_limits_enums_and_ids_are_validated():
    a, http = adapter({("GET", G): (200, {"data": []})})
    bad_calls = [
        (a.pixel_stats, {"pixel_id": PX, "since": "2026-12-01", "until": "2027-01-05"}),  # 36 days
        (a.pixel_stats, {"pixel_id": PX, "aggregation": "custom_data_field"}),
        (a.pixel_stats, {"pixel_id": "px"}),
        (a.pixel_stats, {"pixel_id": PX, "since": "2026-12-01"}),
        (a.instagram_insights, {"instagram_id": IG, "metric": "follower_demographics"}),
        (a.instagram_insights, {"instagram_id": IG, "metric": "reach", "since": "2026-11-01", "until": "2026-12-15"}),
        (a.ads_list, {"ad_account_id": ACT, "kind": "campaigns", "limit": 51}),
        (a.ads_list, {"ad_account_id": ACT, "kind": "campaigns", "limit": True}),
        (a.ads_list, {"ad_account_id": ACT, "kind": "creatives", "effective_status": "ACTIVE"}),
        (a.ads_list, {"ad_account_id": ACT, "kind": "campaigns", "effective_status": "x"}),
        (a.business_assets, {"business_id": B, "asset": "owned_apps"}),
        (a.business_assets, {"business_id": "../me"}),
        (a.waba_templates, {"waba_id": WABA, "status": "SENT"}),
        (a.waba_flows, {"waba_id": WABA + "/x"}),
        (a.page_info, {"page_id": PAGE, "fields": "access_token"}),
        (a.ctwa_ads, {"ad_account_id": ACT, "since": "2026-12-01"}),
    ]
    for fn, args in bad_calls:
        with pytest.raises(HubError):
            fn(args)
    assert http.calls == []  # nothing was sent for rejected input


def test_ctwa_filters_whatsapp_destination_and_joins_insights():
    a, http = adapter({
        ("GET", G + ACT + "/ads"): (200, {"data": [
            {"id": "1", "name": "wa", "effective_status": "ACTIVE", "adset": {"id": "10", "destination_type": "WHATSAPP"}, "creative": {"id": "c", "name": "n", "thumbnail_url": "https://t/x.jpg"}},
            {"id": "2", "name": "web", "adset": {"id": "11", "destination_type": "WEBSITE"}}]}),
        ("GET", G + ACT + "/insights"): (200, {"data": [{"ad_id": "1", "spend": "5", "impressions": "100", "clicks": "7",
                                                         "actions": [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "3"}, {"action_type": "link_click", "value": "7"}]}]})})
    out = a.ctwa_ads({"ad_account_id": ACT, "since": "2026-12-01", "until": "2026-12-07"})
    assert out["count"] == 1 and out["rows"][0]["id"] == "1"
    assert out["rows"][0]["insights"]["messagingActions"] == [{"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "3"}]
    no_dates = a.ctwa_ads({"ad_account_id": ACT})
    assert "insights" not in no_dates["rows"][0] and len(http.calls) == 3


def test_graph_errors_are_sanitised_and_token_errors_are_distinguished():
    a, _ = adapter({("GET", G): (400, {"error": {"code": 10, "message": "(#10) needs pages_read_engagement " + TOKEN + " " + APPSEC}})})
    with pytest.raises(HubError) as ei:
        a.page_info({"page_id": PAGE})
    msg = str(ei.value)
    assert "code 10" in msg and "pages_read_engagement" in msg and TOKEN not in msg and APPSEC not in msg
    a, _ = adapter({("GET", G): (400, {"error": {"code": 190, "message": "expired"}})})
    with pytest.raises(HubError, match="rejected the token"):
        a.page_info({"page_id": PAGE})


def test_no_mutating_graph_verbs_or_edges_are_used():
    a, http = adapter({("GET", G): (200, {"data": [], "id": "1"})})
    for t in a.tools():
        sample = {"ad_account_id": ACT, "business_id": B, "page_id": PAGE, "instagram_id": IG, "waba_id": WABA, "catalog_id": CAT,
                  "pixel_id": PX, "metric": "reach"}
        try:
            t.handler({k: v for k, v in sample.items() if k in t.input_schema["properties"]})
        except HubError:
            pass
    assert {c["method"] for c in http.calls} == {"GET"}
    assert all(c["json"] is None for c in http.calls)


# ---- probes -------------------------------------------------------------------
def pctx(routes):
    return pr.ProbeContext(lambda n: SECRETS.get(n), None, None, FakeHttp(routes), now=1798113600)  # 2026-12-24 12:00 UTC


PORTFOLIO = {
    ("GET", G + "me/businesses"): (200, {"data": []}),
    ("GET", G + "me/adaccounts"): (200, {"data": [{"id": ACT, "business": {"id": B, "name": "W"}}]}),
    ("GET", G + B): (200, {"id": B, "verification_status": "verified"}),
    ("GET", G + B + "/owned_pages"): (200, {"data": [{"id": PAGE, "name": "P"}]}),
    ("GET", G + B + "/owned_instagram_accounts"): (200, {"data": [{"id": IG, "username": "u"}]}),
    ("GET", G + B + "/owned_product_catalogs"): (200, {"data": [{"id": CAT, "name": "C"}]}),
    ("GET", G + B + "/owned_pixels"): (200, {"data": [{"id": PX, "name": "px"}]}),
}


def merge(extra):
    return {**PORTFOLIO, **extra}


def ok_probes(ev):
    return {e.probe for e in ev if e.ok and e.stage == "tested"}


def test_pages_probe_reports_permission_block_honestly():
    routes = merge({("GET", G + PAGE): (400, {"error": {"code": 10, "message": "(#10) needs pages_read_engagement"}})})
    ev = pp.PROBES["facebook-pages"](pctx(routes))
    assert ok_probes(ev) == {"pages_listed"}
    failed = {e.probe: e.detail for e in ev if not e.ok}
    assert set(failed) == {"page_info", "page_posts"} and "code 10" in failed["page_info"]
    assert not reg.BY_ID["facebook-pages"].required_tests or set(reg.BY_ID["facebook-pages"].required_tests) > ok_probes(ev)


def test_instagram_catalog_and_pixel_probes_pass_on_good_responses_and_leak_nothing():
    routes = merge({
        ("GET", G + IG + "/media"): (200, {"data": []}),
        ("GET", G + IG + "/insights"): (200, {"data": [{"name": "reach", "period": "day", "total_value": {"value": 4}}]}),
        ("GET", G + IG): (200, {"id": IG, "username": "u"}),
        ("GET", G + CAT + "/product_feeds"): (200, {"data": []}),
        ("GET", G + CAT + "/diagnostics"): (200, {"data": []}),
        ("GET", G + CAT): (200, {"id": CAT, "product_count": 1}),
        ("GET", G + PX + "/stats"): (200, {"data": []}),
        ("GET", G + PX + "/da_checks"): (200, {"data": [{"key": "k", "title": "t", "result": "passed", "description": "d"}]}),
        ("GET", G + PX): (200, {"id": PX, "name": "px", "last_fired_time": "2026-10-09T00:28:11+0000"}),
    })
    for svc in ("instagram", "meta-catalogs", "meta-pixel-capi"):
        c = pctx(routes)
        ev = pp.PROBES[svc](c)
        assert ok_probes(ev) == set(reg.BY_ID[svc].required_tests), (svc, [e.to_json() for e in ev])
        assert any(e.stage == "authenticated" and e.ok for e in ev)
        text = repr([e.to_json() for e in ev])
        assert TOKEN not in text and APPSEC not in text
        assert all(query(call)["appsecret_proof"] == [PROOF] for call in c.http.calls)


def test_probes_fail_closed_without_credentials_or_assets():
    empty = pr.ProbeContext(lambda n: None, None, None, FakeHttp({}), now=1)
    for svc in ("facebook-pages", "instagram", "meta-catalogs", "meta-pixel-capi"):
        ev = pp.PROBES[svc](empty)
        assert ev and not any(e.ok for e in ev)
    no_assets = pctx({("GET", G + "me/businesses"): (200, {"data": []}), ("GET", G + "me/adaccounts"): (200, {"data": []})})
    assert not any(e.ok for e in pp.PROBES["meta-pixel-capi"](no_assets))


def test_meta_ads_probe_runs_ad_reads_with_bounded_dates():
    routes = merge({
        ("GET", G + "me/permissions"): (200, {"data": [{"permission": "ads_read", "status": "granted"}]}),
        ("GET", G + B + "/owned_ad_accounts"): (200, {"data": [{"id": ACT}]}),
        ("GET", G + ACT + "/campaigns"): (200, {"data": []}),
        ("GET", G + ACT + "/insights"): (200, {"data": []}),
        ("GET", G + ACT + "/ads"): (200, {"data": []}),
    })
    c = pctx(routes)
    ev = pr.probe_meta(c)
    assert ok_probes(ev) == set(reg.BY_ID["meta-ads"].required_tests)
    ins = [x for x in c.http.calls if "/insights" in x["url"]]
    assert ins and json.loads(query(ins[0])["time_range"][0]) == {"since": "2026-11-25", "until": "2026-12-24"}


def test_registry_declares_new_services_with_accurate_blockers():
    for svc in ("facebook-pages", "instagram", "meta-catalogs", "meta-pixel-capi"):
        d = reg.BY_ID[svc]
        assert d.implemented and d.required_tests and d.next_step and d.secrets[0][0] == "wecare/meta-system-user-token"
        assert svc in pp.PROBES
    assert "assigned" in reg.BY_ID["facebook-pages"].next_step
    assert {"flows_read", "calling_settings"} <= set(reg.BY_ID["whatsapp-business"].required_tests)
