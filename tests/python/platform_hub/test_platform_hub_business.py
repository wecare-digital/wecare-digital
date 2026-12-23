import datetime
import pytest
import ph_business as pb
import ph_core as core
import ph_hub
import ph_razorpay as rz
from ph_core import HubError
from hub_fakes import FakeHttp

NOW = datetime.datetime(2026, 12, 24, 12, 0, 0, tzinfo=datetime.timezone.utc)
PLIVO = {"auth_id": "MAXXXXXXXXXXXXXXXXXX", "auth_token": "PLIVOTOKEN"}
BASE = pb.PLIVO_API + "MAXXXXXXXXXXXXXXXXXX/"


def _no_secret(result, *values):
    text = repr(result)
    return all(v not in text for v in values)


def test_every_new_tool_is_read_with_strict_schema():
    tools = pb.all_tools(lambda n: {}, FakeHttp())
    assert {t.name for t in tools} == {"plivo_account", "plivo_numbers", "plivo_recent_activity", "amadeus_airline_lookup",
                                       "amadeus_place_search",
                                       "ecourts_available_dates", "ecourts_facet_search"}
    assert all(t.risk == core.READ and t.input_schema["additionalProperties"] is False for t in tools)


def test_plivo_account_uses_basic_auth_and_drops_identifiers():
    http = FakeHttp({("GET", BASE): (200, {"name": "WD", "account_type": "standard", "state": "active", "cash_credits": "12.5", "state": "AddressState",
                                           "timezone": "Asia/Kolkata", "auth_id": "MAXXXXXXXXXXXXXXXXXX", "address": "private"})})
    out = pb.PlivoAdapter(lambda: PLIVO, http).account({})
    assert out["account_type"] == "standard" and "address" not in out and "state" not in out and "auth_id" not in out
    assert http.calls[0]["headers"]["Authorization"].startswith("Basic ") and http.calls[0]["method"] == "GET"
    assert _no_secret(out, "PLIVOTOKEN")


def test_plivo_rejected_credentials_and_missing_config():
    bad = pb.PlivoAdapter(lambda: PLIVO, FakeHttp({("GET", BASE): (401, None)}))
    with pytest.raises(HubError, match="rejected"):
        bad.account({})
    with pytest.raises(HubError, match="not configured"):
        pb.PlivoAdapter(lambda: {}, FakeHttp()).account({})
    with pytest.raises(HubError, match="not configured"):  # auth_id is interpolated into the URL: must be a safe token
        pb.PlivoAdapter(lambda: {"auth_id": "../x", "auth_token": "t"}, FakeHttp()).account({})


def test_plivo_activity_counts_without_phone_numbers_and_flags_truncation():
    calls = [{"call_direction": "inbound", "call_state": "ANSWER", "from_number": "+919999999999"}] * 20

    def calls_reply(url, _):
        return 200, {"objects": calls, "meta": {"next": "/more"}}
    http = FakeHttp({("GET", BASE + "Call/"): calls_reply,
                     ("GET", BASE + "Message/"): (200, {"objects": [{"message_direction": "outbound", "message_state": "delivered"}], "meta": {"next": None}})})
    out = pb.PlivoAdapter(lambda: PLIVO, http, now_fn=lambda: NOW).activity({"days": 7})
    assert out["calls"] == {"count": 100, "truncated": True, "by_direction": {"inbound": 100}, "by_state": {"ANSWER": 100}}
    assert out["messages"]["count"] == 1 and out["messages"]["truncated"] is False
    assert "919999999999" not in repr(out)
    assert "end_time__gte=2026-12-17+12%3A00%3A00" in http.calls[0]["url"]
    with pytest.raises(HubError):
        pb.PlivoAdapter(lambda: PLIVO, http).activity({"days": 31})
    with pytest.raises(HubError):
        pb.PlivoAdapter(lambda: PLIVO, http).activity({"days": True})


def test_plivo_numbers_limits_and_unknown_args():
    http = FakeHttp({("GET", BASE + "Number/"): (200, {"objects": [{"number": "9193", "type": "fixed", "voice_enabled": True, "verification_info": "x"}],
                                                       "meta": {"total_count": 1}})})
    out = pb.PlivoAdapter(lambda: PLIVO, http).numbers({"limit": 5})
    assert out["total"] == 1 and "verification_info" not in out["numbers"][0]
    with pytest.raises(HubError):
        pb.PlivoAdapter(lambda: PLIVO, http).numbers({"offset": 1})


def test_amadeus_airlines_and_places_use_api_key_header_and_validate():
    http = FakeHttp({("GET", pb.AMADEUS_API + "airlines"): (200, {"data": [{"type": "airline", "iataCode": "AI", "icaoCode": "AIC", "businessName": "AIR INDIA", "commonName": "AIR INDIA", "x": 1}]}),
                     ("GET", pb.AMADEUS_API + "locations"): (200, {"data": [{"subType": "CITY", "iataCode": "DEL", "name": "DELHI", "address": {"cityName": "DELHI", "countryName": "INDIA"}}]})})
    ad = pb.AmadeusAdapter(lambda: {"_raw": " KEY123 \n"}, http)
    assert ad.airlines({"codes": ["AI"]})["airlines"][0]["iataCode"] == "AI"
    assert ad.places({"keyword": "Delhi", "country_code": "IN"})["places"][0]["cityName"] == "DELHI"
    assert all(c["headers"]["X-API-Key"] == "KEY123" for c in http.calls)
    assert "countryCode=IN" in http.calls[1]["url"] and "subType=AIRPORT%2CCITY" in http.calls[1]["url"]
    for bad in ({"codes": []}, {"codes": ["a,b"]}, {"codes": ["AI"] * 21}, {"codes": "AI"}, {"codes": ["AI"], "x": 1}):
        with pytest.raises(HubError):
            ad.airlines(bad)
    for bad in ({"keyword": "D"}, {"keyword": "Delhi", "sub_type": "HOTEL"}, {"keyword": "Delhi", "country_code": "in"}):
        with pytest.raises(HubError):
            ad.places(bad)
    with pytest.raises(HubError, match="not configured"):
        pb.AmadeusAdapter(lambda: {}, http).airlines({"codes": ["AI"]})


def test_ecourts_only_free_endpoints_with_bearer_key():
    http = FakeHttp({("GET", pb.ECOURTS_API + "causelist/available-dates"): (200, {"data": ["2026-12-23", "2026-12-22"]}),
                     ("GET", pb.ECOURTS_API + "v2/facets/search"): (200, {"q": "delhi", "groups": [{"name": "court"}]})})
    ad = pb.EcourtsAdapter(lambda: {"_raw": "eci_live_abc"}, http)
    assert ad.available_dates({"state": "DL"}) == {"state": "DL", "count": 2, "latest": ["2026-12-23", "2026-12-22"]}
    assert ad.facet_search({"q": "delhi", "limit": 2})["groups"] == [{"name": "court"}]
    assert all(c["headers"]["Authorization"] == "Bearer eci_live_abc" and c["method"] == "GET" for c in http.calls)
    assert not any("/case/" in c["url"] or "/search?" in c["url"].replace("facets/search?", "") for c in http.calls)
    for bad in ({"state": "dl"}, {"state": "DEL"}, {}):
        with pytest.raises(HubError):
            ad.available_dates(bad)
    with pytest.raises(HubError, match="not configured"):
        pb.EcourtsAdapter(lambda: {"_raw": "other"}, http).available_dates({"state": "DL"})
    with pytest.raises(HubError, match="rejected"):
        pb.EcourtsAdapter(lambda: {"_raw": "eci_live_bad"}, FakeHttp({("GET", pb.ECOURTS_API): (401, None)})).available_dates({"state": "DL"})


def test_razorpay_summary_counts_and_verified_revenue_and_pagination_cap():
    full = [{"id": "p%d" % i, "status": "captured", "amount": 100, "amount_refunded": 10, "currency": "INR"} for i in range(100)]
    pages = {"n": 0}

    def payments(url, _):
        pages["n"] += 1
        return 200, {"items": full}  # always a full page: forces the cap
    http = FakeHttp({("GET", rz.API + "payments"): payments,
                     ("GET", rz.API + "settlements"): (200, {"items": [{"id": "s1", "status": "processed", "amount": 500}]})})
    ad = rz.RazorpayAdapter(lambda: {"key_id": "k", "key_secret": "s"}, http)
    out = ad.summary({"from_ts": 1, "to_ts": 2})
    assert pages["n"] == rz.SUMMARY_MAX_PAGES
    assert out["payments"]["truncated"] is True and out["payments"]["count"] == 500
    assert out["payments"]["verified_revenue_minor_units"] == {"INR": 500 * 90}
    assert out["settlements"] == {"count": 1, "truncated": False, "amount_minor_units_by_status": {"processed": 500}}
    assert all(c["method"] == "GET" for c in http.calls)
    with pytest.raises(HubError):
        ad.summary({"count": 5})
    assert "razorpay_summary" in {t.name for t in ad.tools()}


def test_hub_mounts_business_tools_and_reads_bare_string_secrets():
    class Client:
        def get_secret_value(self, SecretId):
            return {"SecretString": "eci_live_xyz"}
    assert ph_hub.SecretCache(Client()).get("ecourts-india") == {"_raw": "eci_live_xyz"}
    gw = ph_hub.build_gateway({}, secrets=ph_hub.SecretCache(Client()), http=FakeHttp(), extra_services=True)
    assert {"plivo_account", "amadeus_place_search", "ecourts_available_dates", "razorpay_summary"} <= set(gw.tools)
    assert all(gw.tools[n].risk == core.READ for n in ("plivo_account", "ecourts_facet_search", "razorpay_summary"))
