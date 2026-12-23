"""Pure-helper tests for scripts/provider_auth_probe.py using mocked Graph responses (not live evidence)."""
import importlib.util
import json
import pathlib

SPEC = importlib.util.spec_from_file_location(
    "provider_auth_probe", pathlib.Path(__file__).resolve().parents[3] / "scripts" / "provider_auth_probe.py")
probe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(probe)

TOKEN = "EAAB-SECRET-TOKEN-VALUE"
APP = "appsecret-value-123"


def test_explain_error_maps_codes():
    r = probe.explain_error(400, {"error_code": 200, "error_subcode": None, "error_type": "OAuthException"})
    assert r["denied"] and r["error_code"] == 200 and "permission" in r["maps_to"]
    assert "network" in probe.explain_error(0, {"error_type": "URLError"})["maps_to"]
    assert "unmapped" in probe.explain_error(400, {"error_code": 99999})["maps_to"]


def test_count_by_and_summaries():
    rows = [{"status": "APPROVED", "category": "MARKETING"}, {"status": "APPROVED", "category": "UTILITY"}, {"status": "REJECTED"}]
    t = probe.summarize_templates(rows)
    assert t == {"total": 3, "by_status": {"APPROVED": 2, "REJECTED": 1},
                 "by_category": {"MARKETING": 1, "UNKNOWN": 1, "UTILITY": 1}}
    assert probe.summarize_flows([{"status": "PUBLISHED"}, {"status": "DRAFT"}])["by_status"] == {"DRAFT": 1, "PUBLISHED": 1}
    c = probe.summarize_campaigns([{"status": "ACTIVE", "effective_status": "PAUSED"}])
    assert c["by_effective_status"] == {"PAUSED": 1} and c["by_configured_status"] == {"ACTIVE": 1}


def test_insights_and_pixels():
    assert probe.summarize_insights([])["rows"] == 0
    i = probe.summarize_insights([{"spend": "1.5", "impressions": "10", "clicks": "2", "reach": "9", "ctr": "20", "date_start": "a", "date_stop": "b", "junk": 1}])
    assert i["spend"] == "1.5" and "junk" not in i
    assert probe.summarize_pixels([{"id": "1", "name": "p", "last_fired_time": "t", "x": 1}]) == [{"id": "1", "name": "p", "last_fired_time": "t"}]


def test_phone_and_pages():
    p = probe.summarize_phone({"id": "1", "quality_rating": "GREEN", "messaging_limit_tier": "TIER_1K", "other": "x",
                               "health_status": {"can_send_message": "AVAILABLE", "entities": [{"entity_type": "PHONE_NUMBER", "can_send_message": "AVAILABLE", "errors": [{"error_code": 1, "error_description": "d"}]}]}})
    assert p["messaging_limit_tier"] == "TIER_1K" and "other" not in p
    assert p["health_status"]["entities"][0]["errors"] == [{"error_code": 1}]
    pg = probe.summarize_pages([{"id": "9", "name": "N", "access_token": TOKEN, "instagram_business_account": {"id": "17"}}, {"id": "8", "name": "M"}])
    assert pg[0]["instagram_business_account_id"] == "17" and pg[1]["instagram_business_account_id"] is None
    assert TOKEN not in json.dumps(pg)


def test_profile_and_business_id():
    s = probe.summarize_profile([{"about": "x", "email": "", "websites": ["w"], "vertical": "RETAIL"}])
    assert s["fields_present"] == ["about", "vertical", "websites"] and s["websites"] == 1
    assert probe.derive_business_id(None, {"id": 5}) == "5" and probe.derive_business_id({}) is None


def test_fetch_all_paginates_by_cursor_and_ignores_next_url():
    calls = []

    def fetch(path, **q):
        calls.append(q.get("after"))
        if q.get("after") is None:
            return 200, {"data": [{"id": 1}], "paging": {"cursors": {"after": "C1"}, "next": "https://x/?access_token=" + TOKEN}}
        return 200, {"data": [{"id": 2}], "paging": {"cursors": {"after": "C2"}}}
    rows, err, pages = probe.fetch_all(fetch, "p")
    assert [r["id"] for r in rows] == [1, 2] and err is None and pages == 2 and calls == [None, "C1"]


def test_fetch_all_error_and_cap():
    rows, err, _ = probe.fetch_all(lambda p, **q: (400, {"error_code": 10}), "p")
    assert rows == [] and err["error_code"] == 10
    loop = lambda p, **q: (200, {"data": [{}], "paging": {"cursors": {"after": "z"}, "next": "n"}})
    rows, err, pages = probe.fetch_all(loop, "p", max_pages=3)
    assert pages == 3 and err == {"truncated_at_pages": 3}


def test_extended_probe_mocked_no_secret_in_output():
    def fetch(path, **q):
        if path == probe.AD_ACCOUNT:
            return 200, {"account_status": 1, "currency": "INR", "business": {"id": "B1"}, "access_token": TOKEN}
        if path.endswith("/campaigns"):
            return 200, {"data": [{"status": "ACTIVE", "effective_status": "ACTIVE"}]}
        if path.endswith("/insights"):
            return 200, {"data": []}
        if path.endswith("/adspixels"):
            return 200, {"data": [{"id": "px", "name": "n"}]}
        if path == "W":
            return 200, {"owner_business_info": {"id": "B2"}}
        if path == "W/phone_numbers":
            return 200, {"data": [{"id": "P1"}]}
        if path == "P1":
            return 200, {"quality_rating": "GREEN"}
        if path == "P1/whatsapp_business_profile":
            return 200, {"data": [{"about": "a"}]}
        if path == "P1/settings":
            return 400, {"error_code": 100, "error_type": "GraphMethodException", "access_token": TOKEN}
        if path == "W/message_templates":
            return 200, {"data": [{"status": "APPROVED", "category": "UTILITY"}]}
        if path == "W/flows":
            return 400, {"error_code": 200}
        if path == "me/accounts":
            return 200, {"data": [{"id": "pg", "name": "Page", "instagram_business_account": {"id": "ig"}}]}
        if path == "B1/owned_product_catalogs":
            return 400, {"error_code": 200}
        return 404, {}
    out = {}
    probe.probe_meta_extended(out, TOKEN, APP, "W", fetch=fetch)
    assert out["meta_ads_active"]["campaigns"]["total"] == 1
    assert out["whatsapp_extended"]["calling_settings"]["P1"]["error_code"] == 100
    assert out["whatsapp_extended"]["flows"]["error_code"] == 200
    assert out["pages_instagram"]["pages"][0]["instagram_business_account_id"] == "ig"
    assert out["catalogs"]["business_id"] == "B1" and out["catalogs"]["result"]["error_code"] == 200
    dumped = json.dumps(out)
    assert TOKEN not in dumped and APP not in dumped and "access_token" not in dumped


def test_graph_never_leaks_token_in_error_record(monkeypatch):
    monkeypatch.setattr(probe, "get", lambda url, headers=None: (400, {"error_code": 190, "error_type": "OAuthException", "error_subcode": None}))
    st, d = probe.graph("me", TOKEN, APP)
    assert TOKEN not in json.dumps(d)
