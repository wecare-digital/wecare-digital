"""Sinch, Plivo, Amadeus, eCourts, GitHub, GitLab adapters and their mount. Every transport is a fake: nothing here touches a network."""
import base64
import datetime as dt
import json
import pytest
import ph_amadeus
import ph_comms as comms
import ph_core as core
import ph_ecourts
import ph_hub
import ph_plivo
import ph_sinch
import ph_vcs
from ph_core import HubError
from hub_fakes import FakeHttp, HUB_ENV, approval_kwargs, approve
TEST_NUMBER = "+919876543210"
OTHER_NUMBER = "+919811122233"
CONSENT = {"basis": "internal_test", "reference": "QA-ticket-1"}
class TextFake(FakeHttp):
    """FakeHttp plus the raw-text GET Sinch SMS uses."""
    def __init__(self, routes=None, text=(200, "wecarealt-1796041863849-8764-0401")):
        super().__init__(routes)
        self.text, self.text_calls = text, []
    def request_text(self, method, url, headers=None, timeout=20):
        self.text_calls.append((method, url))
        return self.text
def no_secret(blob, *secrets):
    text = json.dumps(blob, default=str)
    return not any(s in text for s in secrets)
# ---- shared guard ---------------------------------------------------------------
def test_consent_is_required_and_strict():
    for bad in (None, {}, {"basis": "opt_in"}, {"basis": "nope", "reference": "abc"}, {"basis": "opt_in", "reference": "ab"},
                {"basis": "opt_in", "reference": "+919876543210"}, {"basis": "opt_in", "reference": "abc", "x": 1}, "yes", True):
        with pytest.raises(HubError):
            comms.check_consent(bad)
    assert comms.check_consent({"basis": "opt_in", "reference": " contact-77 "}) == {"basis": "opt_in", "reference": "contact-77"}
def test_allowlist_blocks_live_sends_by_default_and_numbers_are_masked():
    with pytest.raises(HubError, match="no recipient allow-list"):
        comms.require_allowed(TEST_NUMBER, comms.parse_allowlist(""))
    with pytest.raises(HubError) as ei:
        comms.require_allowed(OTHER_NUMBER, comms.parse_allowlist(TEST_NUMBER))
    assert OTHER_NUMBER not in str(ei.value) and "2233" in str(ei.value)
    comms.require_allowed(TEST_NUMBER, comms.parse_allowlist(" %s , junk" % TEST_NUMBER))
    assert comms.mask(TEST_NUMBER) == "********3210"
# ---- Sinch -------------------------------------------------------------------------
SMS_URL = "https://sms.example.test/servlet/TextListener"
RCS_AUTH = "https://auth.example.test/token"
RCS_BASE = "https://conv.example.test/v1/projects"
ENDPOINTS = {"sms_url": SMS_URL, "rcs_auth_url": RCS_AUTH, "rcs_api_base": RCS_BASE}
SMS_SECRET = {"appid": "wecarealt", "userId": "wecarealt", "pass": "SMSPASSWORD"}
RCS_SECRET = {"username": "rcsuser", "password": "RCSPASSWORD", "project_id": "proj-1", "app_id": "app-1"}
SMS_ARGS = {"to": TEST_NUMBER, "sender_id": "WECARE", "entity_id": "110100000000000001", "template_id": "110700000000000002",
            "text": "Your code is 1234", "consent": CONSENT}
def sinch(http=None, allow=TEST_NUMBER, sms=SMS_SECRET, rcs=RCS_SECRET):
    http = http or TextFake()
    return ph_sinch.SinchAdapter(lambda: sms, lambda: rcs, http, lambda: allow, ENDPOINTS), http
def test_sinch_tool_risks_and_schemas_are_strict():
    a, _ = sinch()
    tools = {t.name: t for t in a.tools()}
    assert {n: t.risk for n, t in tools.items()} == {"sinch_rcs_message_status": "read", "sinch_sms_send": "write", "sinch_rcs_send_text": "write"}
    for t in tools.values():
        assert t.input_schema["additionalProperties"] is False
    assert "consent" in tools["sinch_sms_send"].input_schema["required"] and "dry_run" not in tools["sinch_sms_send"].input_schema["required"]
def test_sinch_sms_default_is_dry_run_with_no_network_and_no_secret_read():
    reads = []
    http = TextFake()
    a = ph_sinch.SinchAdapter(lambda: reads.append(1) or SMS_SECRET, lambda: {}, http, lambda: "", ENDPOINTS)
    out = a.sms_send(SMS_ARGS)
    assert out["dryRun"] is True and out["sent"] is False and out["to"] == "********3210" and reads == []
    assert http.calls == [] and http.text_calls == [] and "1234" not in json.dumps(out)
def test_sinch_sms_validation_and_consent_checked_even_in_dry_run():
    a, http = sinch()
    for patch in ({"consent": None}, {"to": "9876543210"}, {"to": "+6581234567"}, {"sender_id": "TOOLONGSENDER"}, {"entity_id": "12"},
                  {"template_id": "abc"}, {"text": ""}, {"text": "x" * 601}, {"dry_run": "no"}, {"unknown": 1}):
        with pytest.raises(HubError):
            a.sms_send(dict(SMS_ARGS, **patch))
    assert http.text_calls == []
def test_sinch_sms_live_needs_allowlisted_recipient_and_never_leaks_the_password():
    a, http = sinch(allow="")
    with pytest.raises(HubError, match="no recipient allow-list"):
        a.sms_send(dict(SMS_ARGS, dry_run=False))
    a, http = sinch(allow="+919800000000")
    with pytest.raises(HubError, match="not on the allow-list"):
        a.sms_send(dict(SMS_ARGS, dry_run=False))
    assert http.text_calls == []
    a, http = sinch()
    out = a.sms_send(dict(SMS_ARGS, dry_run=False))
    assert out["sent"] is True and out["providerMessageId"].startswith("wecarealt-") and out["to"] == "********3210"
    assert no_secret(out, "SMSPASSWORD", "9876543210")
    method, url = http.text_calls[0]
    assert method == "GET" and url.startswith(SMS_URL + "?") and "dtm=110700000000000002" in url and "to=919876543210" in url
def test_sinch_sms_provider_refusal_and_missing_credentials():
    a, _ = sinch(TextFake(text=(200, "-10")))
    out = a.sms_send(dict(SMS_ARGS, dry_run=False))
    assert out["sent"] is False and out["providerCode"] == "-10"
    a, _ = sinch(TextFake(text=(500, "")))
    assert a.sms_send(dict(SMS_ARGS, dry_run=False))["providerCode"] == "HTTP_500"
    a, http = sinch(sms={})
    with pytest.raises(HubError, match="not configured"):
        a.sms_send(dict(SMS_ARGS, dry_run=False))
    assert http.text_calls == []
    a, _ = sinch()
    with pytest.raises(HubError, match="too long"):
        a.sms_send(dict(SMS_ARGS, text="é" * 590, dry_run=False))
RCS_ROUTES = {("POST", RCS_AUTH): (200, {"access_token": "TOKEN123"}),
              ("POST", RCS_BASE + "/proj-1/messages:send"): (200, {"message_id": "01HX"}),
              ("GET", RCS_BASE + "/proj-1/messages/"): (200, {"id": "01HX", "direction": "TO_CONTACT", "accept_time": "t",
                                                                           "channel_identity": {"channel": "RCS", "identity": "919876543210"},
                                                                           "delivery_status": "DELIVERED", "secret_field": "x"})}
def test_sinch_rcs_send_dry_run_and_live_payload_is_rcs_only():
    a, http = sinch(FakeHttp(RCS_ROUTES))
    assert a.rcs_send_text({"to": TEST_NUMBER, "text": "hi", "consent": CONSENT})["dryRun"] is True and http.calls == []
    out = a.rcs_send_text({"to": TEST_NUMBER, "text": "hi", "consent": CONSENT, "dry_run": False})
    assert out["sent"] is True and out["providerMessageId"] == "01HX"
    send = http.calls[-1]
    assert send["headers"]["Authorization"] == "Bearer TOKEN123" and "channel_priority_order" not in json.dumps(send["json"])
    assert send["json"]["recipient"]["identified_by"]["channel_identities"] == [{"channel": "RCS", "identity": "919876543210"}]
    assert no_secret(out, "TOKEN123", "RCSPASSWORD")
    a, http = sinch(FakeHttp(RCS_ROUTES), allow=OTHER_NUMBER)
    with pytest.raises(HubError, match="not on the allow-list"):
        a.rcs_send_text({"to": TEST_NUMBER, "text": "hi", "consent": CONSENT, "dry_run": False})
    assert http.calls == []
def test_sinch_rcs_401_is_reported_as_gap_g15_without_leaking():
    a, _ = sinch(FakeHttp({("POST", RCS_AUTH): (401, {"error": "invalid_grant"})}))
    with pytest.raises(HubError) as ei:
        a.rcs_message_status({"message_id": "01HX"})
    assert "401" in str(ei.value) and "G-15" in str(ei.value) and "RCSPASSWORD" not in str(ei.value)
def test_sinch_rcs_status_read_masks_identity_and_validates_id():
    a, http = sinch(FakeHttp(RCS_ROUTES))
    out = a.rcs_message_status({"message_id": "01HX"})
    assert out["found"] and out["message"]["delivery_status"] == "DELIVERED" and "secret_field" not in out["message"]
    assert out["message"]["channel_identity"]["identity"] == "********3210"
    assert http.calls[-1]["method"] == "GET"
    for bad in ("", "../x", "a/b", "x" * 200, 5, None):
        with pytest.raises(HubError):
            a.rcs_message_status({"message_id": bad})
    a, _ = sinch(FakeHttp({**RCS_ROUTES, ("GET", RCS_BASE + "/proj-1/messages/"): (404, None)}))
    assert a.rcs_message_status({"message_id": "nope"}) == {"found": False}
# ---- Plivo -------------------------------------------------------------------------
PLIVO = {"auth_id": "MAABCDEFGHIJKLMNOPQR", "auth_token": "PLIVOTOKEN"}
PB = ph_plivo.BASE + "MAABCDEFGHIJKLMNOPQR/"
def plivo(routes, allow=TEST_NUMBER):
    http = FakeHttp(routes)
    return ph_plivo.PlivoAdapter(lambda: PLIVO, http, lambda: allow), http
def test_plivo_reads_are_get_only_masked_and_bounded():
    a, http = plivo({("GET", PB): (200, {"account_type": "standard", "cash_credits": "12.5", "state": "active", "resource_uri": "/v1/Account/MAABCDEFGHIJKLMNOPQR/"}),
                     ("GET", PB + "Number/"): (200, {"meta": {"total_count": 1}, "objects": [{"number": "919876543210", "type": "fixed", "voice_enabled": True}]}),
                     ("GET", PB + "Message/"): (200, {"meta": {}, "objects": [{"message_uuid": "u1", "from_number": "919876543210", "to_number": "+919811122233", "message_state": "delivered"}]}),
                     ("GET", PB + "Call/"): (200, {"meta": {}, "objects": [{"call_uuid": "c1", "from_number": "919876543210", "call_duration": 12}]})})
    assert a.account({}) == {"account_type": "standard", "state": "active", "cash_credits": "12.5"}
    assert a.numbers({"limit": 5})["numbers"][0]["number"] == "********3210"
    m = a.messages({"limit": 1, "message_direction": "outbound", "message_time__gte": "2026-12-01 00:00"})
    assert m["messages"][0]["to_number"] == "********2233" and "limit=1" in http.calls[-1]["url"] and "message_direction=outbound" in http.calls[-1]["url"]
    assert a.calls({})["calls"][0]["from_number"] == "********3210"
    assert {c["method"] for c in http.calls} == {"GET"} and http.calls[0]["headers"]["Authorization"].startswith("Basic ")
    for bad in ({"limit": 0}, {"limit": 21}, {"limit": True}, {"offset": -1}, {"offset": 10001}, {"message_direction": "sideways"},
                {"message_time__gte": "yesterday"}, {"junk": 1}):
        with pytest.raises(HubError):
            a.messages(bad)
def test_plivo_errors_do_not_leak_credentials_and_unconfigured_fails_closed():
    a, _ = plivo({("GET", PB): (401, None)})
    with pytest.raises(HubError) as ei:
        a.account({})
    assert "PLIVOTOKEN" not in str(ei.value) and "401" in str(ei.value)
    http = FakeHttp()
    with pytest.raises(HubError, match="not configured"):
        ph_plivo.PlivoAdapter(lambda: {}, http).account({})
    assert http.calls == []
def test_plivo_send_is_dry_run_consent_and_allowlist_gated():
    args = {"src": "+14155550100", "dst": TEST_NUMBER, "text": "hello", "consent": CONSENT}
    a, http = plivo({("POST", PB + "Message/"): (202, {"message_uuid": ["m-1"]})})
    d = a.send_sms(args)
    assert d["dryRun"] is True and d["sent"] is False and http.calls == [] and d["to"] == "********3210"
    for bad in ({"consent": None}, {"dst": "9876"}, {"src": "bad src!"}, {"text": ""}, {"dry_run": 1}):
        with pytest.raises(HubError):
            a.send_sms(dict(args, **bad))
    a2, http2 = plivo({}, allow="")
    with pytest.raises(HubError, match="no recipient allow-list"):
        a2.send_sms(dict(args, dry_run=False))
    out = a.send_sms(dict(args, dry_run=False))
    assert out["sent"] is True and out["messageUuid"] == ["m-1"] and no_secret(out, "PLIVOTOKEN", "9876543210")
    assert http.calls[-1]["method"] == "POST" and http.calls[-1]["json"]["dst"] == TEST_NUMBER
    assert {t.name: t.risk for t in a.tools()}["plivo_send_sms"] == "write"
# ---- Amadeus -----------------------------------------------------------------------
TODAY = dt.date(2026, 12, 24)
GATEWAY_URL = "https://amadeus.example.test"
def amadeus(routes=None, key="AMAKEY", budget=20):
    http = FakeHttp(routes or {})
    return ph_amadeus.AmadeusAdapter(lambda: key, http, GATEWAY_URL, clock=lambda: 1000.0, today=lambda: TODAY, searches_per_hour=budget), http
FLIGHT = {"origins": ["DEL"], "destinations": ["BOM"], "dates": ["2026-12-30"]}
def test_amadeus_reference_data_shapes_and_header_only_key():
    a, http = amadeus({("GET", GATEWAY_URL + "/v1/reference-data/airlines"): (200, {"data": [{"iataCode": "AI", "businessName": "AIR INDIA", "x": 1}]}),
                       ("GET", GATEWAY_URL + "/v1/reference-data/locations?"): (200, {"data": [{"subType": "AIRPORT", "iataCode": "DEL", "name": "Indira Gandhi", "address": {"cityName": "Delhi", "countryName": "India"}}]}),
                       ("GET", GATEWAY_URL + "/v1/reference-data/locations/airports"): (200, {"data": [{"iataCode": "DEL", "distance": {"value": 12, "unit": "KM"}, "address": {}}]})})
    assert a.airlines({"codes": ["AI", "6E"]})["airlines"] == [{"iataCode": "AI", "businessName": "AIR INDIA"}]
    assert http.calls[-1]["url"].endswith("airlineCodes=AI,6E") and http.calls[-1]["headers"]["X-API-Key"] == "AMAKEY"
    assert a.locations({"keyword": "Delhi", "country_code": "in"})["locations"][0]["cityName"] == "Delhi"
    assert "keyword=Delhi" in http.calls[-1]["url"] and "countryCode=IN" in http.calls[-1]["url"] and "AMAKEY" not in http.calls[-1]["url"]
    assert a.nearest_airports({"lat": 28.5, "lon": 77.1})["airports"][0]["distanceKm"] == 12
    assert "radius=100" in http.calls[-1]["url"]
def test_amadeus_input_bounds():
    a, http = amadeus()
    for call, bad in ((a.airlines, {"codes": []}), (a.airlines, {"codes": ["ai"]}), (a.airlines, {"codes": ["AI"] * 21}),
                      (a.locations, {"keyword": "a&b=c"}), (a.locations, {"keyword": "x" * 31}), (a.locations, {"keyword": "ok", "sub_type": "HOTEL"}),
                      (a.locations, {"keyword": "ok", "country_code": "IND"}), (a.nearest_airports, {"lat": 91, "lon": 0}),
                      (a.nearest_airports, {"lat": "1", "lon": 0}), (a.nearest_airports, {"lat": True, "lon": 0})):
        with pytest.raises(HubError):
            call(bad)
    assert http.calls == []
def test_amadeus_flight_query_rules():
    a, _ = amadeus()
    q = a.flight_query(dict(FLIGHT, adults=2, children=1, infants=1, nonstop=True, max_offers=3))
    assert "origins=DEL" in q and "destinations=BOM" in q and "dates=2026-12-30" in q and "number_of_results=3" in q and "nonstop=true" in q
    assert "adults=2" in q and "infants=1" in q
    bad_cases = [dict(FLIGHT, origins=["DEL", "BOM"]), dict(FLIGHT, dates=["2026-12-23"]), dict(FLIGHT, dates=["2027-12-30"]), dict(FLIGHT, dates=["2026-13-40"]),
                 dict(FLIGHT, destinations=["DEL"]), dict(FLIGHT, adults=0), dict(FLIGHT, adults=9, children=1), dict(FLIGHT, adults=1, infants=2),
                 dict(FLIGHT, travel_class="LUXURY"), dict(FLIGHT, currency="inr"), dict(FLIGHT, max_offers=11), dict(FLIGHT, nonstop="yes"),
                 dict(FLIGHT, origins=["D;L"]), dict(FLIGHT, extra=1),
                 {"origins": ["DEL"] * 4, "destinations": ["BOM"] * 4, "dates": ["2026-12-30"] * 4},
                 {"origins": ["DEL", "BOM"], "destinations": ["BOM", "DEL"], "dates": ["2026-12-31", "2026-12-30"]}]
    for bad in bad_cases:
        with pytest.raises(HubError):
            a.flight_query(bad)
def test_amadeus_flight_search_caps_results_and_enforces_hourly_budget():
    offers = [{"id": i} for i in range(30)]
    a, http = amadeus({("GET", GATEWAY_URL + "/api/v3/search/"): (200, {"results": offers, "errors": {}})}, budget=2)
    out = a.flight_search(dict(FLIGHT, max_offers=4))
    assert out["shown"] == 4 and out["total"] == 30 and len(out["results"]) == 4
    assert "tfl_id=" in http.calls[-1]["url"] and http.calls[-1]["method"] == "GET"
    a.flight_search(FLIGHT)
    with pytest.raises(HubError, match="budget"):
        a.flight_search(FLIGHT)
    assert len(http.calls) == 2  # the refused search never reached the provider
def test_amadeus_errors_hide_key_and_unconfigured_fails_closed():
    a, _ = amadeus({("GET", GATEWAY_URL + ""): (403, None)})
    with pytest.raises(HubError) as ei:
        a.airlines({"codes": ["AI"]})
    assert "AMAKEY" not in str(ei.value)
    a, http = amadeus(key="")
    with pytest.raises(HubError, match="not configured"):
        a.airlines({"codes": ["AI"]})
    assert http.calls == []
    assert all(t.risk == "read" for t in a.tools())
# ---- eCourts -----------------------------------------------------------------------
def test_ecourts_refuses_with_contract_unknown_and_makes_no_call():
    t = ph_ecourts.EcourtsAdapter().tools()[0]
    assert t.risk == "read" and t.name == "ecourts_case_status"
    with pytest.raises(HubError, match="contract"):
        t.handler({"cnr": "DLHC010012342020"})
    for bad in ("short", "dlhc010012342020", 5, None):
        with pytest.raises(HubError, match="cnr must"):
            t.handler({"cnr": bad})
    with pytest.raises(HubError, match="unexpected"):
        t.handler({"cnr": "DLHC010012342020", "x": 1})
    assert ph_ecourts.CONTRACT is None
# ---- GitHub / GitLab ---------------------------------------------------------------
GH = ph_vcs.GITHUB_API
def github(routes, token="GHTOKEN", owners=("wecare-digital",)):
    http = FakeHttp(routes)
    return ph_vcs.GitHubAdapter(lambda: token, http, owners), http
def test_github_reads_scope_and_headers():
    wf = base64.b64encode(b"name: ci\non: push\n").decode()
    a, http = github({("GET", GH + "/orgs/wecare-digital/repos"): (200, [{"full_name": "wecare-digital/x", "private": True, "token": "leak"}]),
                      ("GET", GH + "/repos/wecare-digital/x/pulls/7"): (200, {"number": 7, "title": "t", "head": {"ref": "h"}, "base": {"ref": "b"}, "user": {"login": "u"}}),
                      ("GET", GH + "/repos/wecare-digital/x/pulls"): (200, [{"number": 7, "title": "t", "user": {"login": "u"}}]),
                      ("GET", GH + "/repos/wecare-digital/x/actions/runs"): (200, {"total_count": 1, "workflow_runs": [{"id": 1, "status": "completed", "conclusion": "success"}]}),
                      ("GET", GH + "/repos/wecare-digital/x/contents/.github/workflows/ci.yml"): (200, {"encoding": "base64", "content": wf, "size": 20, "path": ".github/workflows/ci.yml", "sha": "s"}),
                      ("GET", GH + "/repos/wecare-digital/x/contents/.github/workflows"): (200, [{"name": "ci.yml", "path": ".github/workflows/ci.yml", "size": 20, "type": "file"}, {"name": "d", "type": "dir"}])})
    assert a.repos({"limit": 3})["repos"] == [{"full_name": "wecare-digital/x", "private": True}]
    assert a.pulls({"repo": "wecare-digital/x"})["pulls"][0]["user"] == "u"
    assert a.pull({"repo": "wecare-digital/x", "number": 7})["head"] == "h"
    assert a.runs({"repo": "wecare-digital/x", "status": "completed", "branch": "main"})["runs"][0]["conclusion"] == "success"
    assert [f["name"] for f in a.workflow_files({"repo": "wecare-digital/x"})["files"]] == ["ci.yml"]
    assert a.workflow_file({"repo": "wecare-digital/x", "path": ".github/workflows/ci.yml"})["content"].startswith("name: ci")
    h = http.calls[0]["headers"]
    assert h["Authorization"] == "Bearer GHTOKEN" and h["X-GitHub-Api-Version"] == "2022-11-28" and {c["method"] for c in http.calls} == {"GET"}
def test_github_rejects_out_of_scope_and_malformed_arguments_before_any_call():
    a, http = github({})
    for call, bad in ((a.pulls, {"repo": "evil/x"}), (a.pulls, {"repo": "wecare-digital/../x"}), (a.pulls, {"repo": "wecare-digital"}),
                      (a.pulls, {"repo": "wecare-digital/x", "state": "weird"}), (a.pulls, {"repo": "wecare-digital/x", "limit": 31}),
                      (a.pull, {"repo": "wecare-digital/x", "number": 0}), (a.repos, {"owner": "evil"}),
                      (a.workflow_file, {"repo": "wecare-digital/x", "path": ".github/workflows/../../secrets.yml"}),
                      (a.workflow_file, {"repo": "wecare-digital/x", "path": "README.md"}), (a.workflow_files, {"repo": "wecare-digital/x", "ref": "a..b"}),
                      (a.runs, {"repo": "wecare-digital/x", "status": "weird"}), (a.pulls, {"repo": "wecare-digital/x", "extra": 1})):
        with pytest.raises(HubError):
            call(bad)
    assert http.calls == []
def test_github_without_token_fails_closed_and_errors_hide_the_token():
    a, http = github({}, token="")
    with pytest.raises(HubError, match="GitHub is not configured"):
        a.repos({})
    assert http.calls == []
    a, _ = github({("GET", GH): (403, None)})
    with pytest.raises(HubError) as ei:
        a.repos({})
    assert "GHTOKEN" not in str(ei.value)
def test_github_writes_are_dry_run_default_and_only_listed_when_writes_on():
    a, http = github({("POST", GH + "/repos/wecare-digital/x/issues"): (201, {"number": 9, "html_url": "https://github.com/wecare-digital/x/issues/9"}),
                      ("POST", GH + "/repos/wecare-digital/x/issues/9/comments"): (201, {"html_url": "https://github.com/c"})})
    assert [t.name for t in a.tools(False) if t.risk != "read"] == []
    assert {t.name for t in a.tools(True) if t.risk != "read"} == {"github_create_issue", "github_comment"}
    assert a.create_issue({"repo": "wecare-digital/x", "title": "t", "body": "b"})["dryRun"] is True and http.calls == []
    assert a.comment({"repo": "wecare-digital/x", "number": 9, "body": "b"})["created"] is False and http.calls == []
    assert a.create_issue({"repo": "wecare-digital/x", "title": "t", "body": "b", "dry_run": False})["number"] == 9
    assert a.comment({"repo": "wecare-digital/x", "number": 9, "body": "b", "dry_run": False})["created"] is True
    for bad in ({"title": ""}, {"title": "t" * 257}, {"body": "x" * 10001}, {"body": "\x00"}):
        with pytest.raises(HubError):
            a.create_issue(dict({"repo": "wecare-digital/x", "title": "t", "body": "b"}, **bad))
GL = "https://gitlab.example.test/api/v4"
PROJECT = "wecare/site"
ENC = "wecare%2Fsite"
def gitlab(routes=None, token="GLTOKEN", projects=(PROJECT,)):
    http = FakeHttp(routes or {})
    return ph_vcs.GitLabAdapter(lambda: token, http, projects, GL), http
def test_gitlab_fails_closed_without_allowlist_or_token_and_makes_no_call():
    for token, projects, msg in (("GLTOKEN", (), "no authorized projects"), ("", (PROJECT,), "no token"), ("", (), "no authorized projects")):
        a, http = gitlab(token=token, projects=projects)
        for call, args in ((a.projects_info, {}), (a.merge_requests, {"project": PROJECT}), (a.pipelines, {"project": PROJECT}), (a.ci_file, {"project": PROJECT})):
            with pytest.raises(HubError, match="GitLab is not configured") as ei:
                call(args)
            assert msg in str(ei.value)
        assert http.calls == []
    with pytest.raises(HubError, match="https"):
        ph_vcs.GitLabAdapter(lambda: "t", FakeHttp(), [PROJECT], "http://gitlab.example/api/v4")
def test_gitlab_reads_only_authorized_projects():
    ci = base64.b64encode(b"stages: [build]\n").decode()
    a, http = gitlab({("GET", GL + "/projects/%s/merge_requests" % ENC): (200, [{"iid": 3, "title": "t", "state": "opened", "author": {"username": "u"}, "token": "x"}]),
                      ("GET", GL + "/projects/%s/pipelines" % ENC): (200, [{"id": 1, "status": "success", "ref": "main"}]),
                      ("GET", GL + "/projects/%s/repository/files/.gitlab-ci.yml" % ENC.replace("%2F", "%2F")): (200, {"encoding": "base64", "content": ci, "size": 16, "file_path": ".gitlab-ci.yml"}),
                      ("GET", GL + "/projects/%s" % ENC): (200, {"path_with_namespace": PROJECT, "visibility": "private", "secret": "x"})})
    assert a.projects_info({})["projects"] == [{"path_with_namespace": PROJECT, "visibility": "private"}]
    assert a.merge_requests({"project": PROJECT})["merge_requests"][0]["author"] == "u"
    assert a.pipelines({"project": PROJECT, "status": "success", "ref": "main"})["pipelines"][0]["id"] == 1
    assert a.ci_file({"project": PROJECT})["content"].startswith("stages")
    assert http.calls[0]["headers"]["PRIVATE-TOKEN"] == "GLTOKEN" and {c["method"] for c in http.calls} == {"GET"}
    before = len(http.calls)
    for call, bad in ((a.merge_requests, {"project": "other/project"}), (a.merge_requests, {"project": PROJECT, "state": "x"}),
                      (a.pipelines, {"project": PROJECT, "status": "x"}), (a.ci_file, {"project": PROJECT, "path": "../x.yml"}),
                      (a.ci_file, {"project": PROJECT, "path": "/etc/passwd.yml"}), (a.merge_requests, {"project": PROJECT, "limit": 99})):
        with pytest.raises(HubError):
            call(bad)
    assert len(http.calls) == before
def test_gitlab_writes_dry_run_default_and_listed_only_with_writes():
    a, http = gitlab({("POST", GL + "/projects/%s/issues" % ENC): (201, {"iid": 4, "web_url": "https://gitlab.com/i"}),
                      ("POST", GL + "/projects/%s/issues/4/notes" % ENC): (201, {"id": 5})})
    assert [t for t in a.tools(False) if t.risk != "read"] == []
    assert a.create_issue({"project": PROJECT, "title": "t", "description": "d"})["created"] is False and http.calls == []
    assert a.create_issue({"project": PROJECT, "title": "t", "description": "d", "dry_run": False})["iid"] == 4
    assert a.comment({"project": PROJECT, "kind": "issues", "iid": 4, "body": "b", "dry_run": False})["noteId"] == 5
    with pytest.raises(HubError):
        a.comment({"project": PROJECT, "kind": "commits", "iid": 4, "body": "b"})
# ---- mount through the gateway ------------------------------------------------------
class Secrets:
    def __init__(self, data=None):
        self.data = data or {}
        self.reads = []
    def get(self, name):
        self.reads.append(name)
        return self.data.get(name)
    def get_text(self, name):
        self.reads.append(name)
        return "AMAKEY" if name == "amadeus-secret-id" else ""
DIRECT_SMS = {"sinch_sms_send", "plivo_send_sms", "plivo_list_messages"}
BUSINESS_TOOLS = {"sinch_rcs_message_status", "sinch_sms_send", "sinch_rcs_send_text", "plivo_account", "plivo_list_numbers", "plivo_list_messages",
                  "plivo_list_calls", "plivo_send_sms", "amadeus_airlines", "amadeus_locations", "amadeus_nearest_airports", "amadeus_flight_search",
                  "ecourts_case_status", "schema_generate_jsonld", "seo_audit_site", "github_list_repos", "github_list_pulls", "github_get_pull",
                  "github_list_workflow_runs", "github_list_workflow_files", "github_get_workflow_file", "github_create_issue", "github_comment",
                  "gitlab_list_projects", "gitlab_list_merge_requests", "gitlab_list_pipelines", "gitlab_get_ci_file", "gitlab_create_issue", "gitlab_comment",
                  "indexnow_verify_key"}
def build(env=None, extra=True, secrets=None, http=None):
    from ph_google_auth import StaticTokenProvider
    return ph_hub.build_gateway(dict({"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_DIRECT_SMS": "enabled", "PLATFORM_HUB_ENV": HUB_ENV}, **(env or {})),
                                secrets or Secrets({}), http or FakeHttp(),
                                StaticTokenProvider("t"), StaticTokenProvider("t"), None, lambda r: None, extra_services=extra,
                                **approval_kwargs())
def test_business_tools_are_mounted_only_behind_extra_services():
    assert not (BUSINESS_TOOLS & set(build(extra=False).tools))
    gw = build()
    assert BUSINESS_TOOLS <= set(gw.tools)
    write = {n for n, t in gw.tools.items() if t.risk != "read" and n in BUSINESS_TOOLS}
    assert write == {"sinch_sms_send", "sinch_rcs_send_text", "plivo_send_sms", "github_create_issue", "github_comment", "gitlab_create_issue", "gitlab_comment"}
    assert all(gw.tools[n].risk == "write" for n in write)
def test_direct_sms_tools_are_off_by_default_because_repo_policy_keeps_plivo_off_sms():
    for env in ({"PLATFORM_HUB_DIRECT_SMS": ""}, {"PLATFORM_HUB_DIRECT_SMS": "yes"}):
        names = set(build(env).tools)
        assert not names & DIRECT_SMS and "sinch_rcs_send_text" in names and {"plivo_account", "plivo_list_numbers", "plivo_list_calls"} <= names
    assert DIRECT_SMS <= set(build({"PLATFORM_HUB_DIRECT_SMS": "enabled"}).tools)
def test_unconfigured_providers_fail_closed_through_the_gateway_with_no_network():
    http = FakeHttp()
    gw = build(http=http, secrets=Secrets({}))
    for tool, args, msg in (("sinch_rcs_message_status", {"message_id": "abc"}, "Sinch"), ("plivo_account", {}, "Plivo"),
                            ("amadeus_airlines", {"codes": ["AI"]}, "Amadeus"), ("github_list_repos", {}, "GitHub"), ("gitlab_list_projects", {}, "GitLab")):
        with pytest.raises(HubError, match="not configured") as ei:
            gw.call("o", tool, args)
        assert msg in str(ei.value)
    assert http.calls == []
def test_configured_mount_reads_secret_names_from_config_only():
    sec = Secrets({"plivo-secret-id": PLIVO})
    http = FakeHttp({("GET", PB): (200, {"state": "active"})})
    gw = build({"PLIVO_SECRET": "plivo-secret-id"}, secrets=sec, http=http)
    assert gw.call("o", "plivo_account", {}) == {"state": "active"}
    assert "plivo-secret-id" in sec.reads
    gw = build({"AMADEUS_SECRET": "amadeus-secret-id", "AMADEUS_GATEWAY_URL": GATEWAY_URL}, secrets=sec, http=FakeHttp({("GET", GATEWAY_URL): (200, {"data": []})}))
    assert gw.call("o", "amadeus_airlines", {"codes": ["AI"]}) == {"airlines": []}
def test_sinch_and_amadeus_without_endpoint_config_refuse_before_any_request():
    http = TextFake(RCS_ROUTES)
    a = ph_sinch.SinchAdapter(lambda: SMS_SECRET, lambda: RCS_SECRET, http, lambda: TEST_NUMBER, {})
    with pytest.raises(HubError, match="SINCH_RCS_AUTH_URL"):
        a.rcs_message_status({"message_id": "abc"})
    with pytest.raises(HubError, match="SINCH_SMS_URL"):
        a.sms_send(dict(SMS_ARGS, dry_run=False))
    for bad in ("http://insecure.example", "https://x.example/?a=b", ""):
        with pytest.raises(HubError, match="not configured"):
            ph_sinch.SinchAdapter(lambda: {}, lambda: RCS_SECRET, http, endpoints=dict(ENDPOINTS, rcs_auth_url=bad)).rcs_message_status({"message_id": "abc"})
    assert http.calls == [] and http.text_calls == []
    with pytest.raises(HubError, match="AMADEUS_GATEWAY_URL"):
        ph_amadeus.AmadeusAdapter(lambda: "k", http).airlines({"codes": ["AI"]})
    with pytest.raises(HubError, match="GITLAB_BASE_URL"):
        ph_vcs.GitLabAdapter(lambda: "t", http, [PROJECT]).merge_requests({"project": PROJECT})
def test_write_tools_are_not_listed_when_writes_are_disabled_and_building_reads_no_secret():
    sec = Secrets()
    gw = build({"PLATFORM_HUB_WRITES": "disabled"}, secrets=sec)
    names = set(gw.tools)
    assert "sinch_rcs_message_status" in names and "github_list_repos" in names
    assert not names & {"sinch_sms_send", "sinch_rcs_send_text", "plivo_send_sms", "github_create_issue", "gitlab_comment"}
    assert not [r for r in sec.reads if any(x in r for x in ("sinch", "plivo", "amadeus", "github", "gitlab"))]
def test_send_through_gateway_needs_a_signed_approval_and_stays_dry_run():
    gw = build({"PLATFORM_HUB_SEND_ALLOWLIST": TEST_NUMBER})
    args = {"to": TEST_NUMBER, "text": "hi", "consent": CONSENT}
    out = gw.call("owner", "sinch_rcs_send_text", args)  # dry run (the default) changes nothing: no approval
    assert out["dryRun"] is True and out["sent"] is False
    live = dict(args, dry_run=False)
    with pytest.raises(core.PolicyDenied):
        gw.call("owner", "sinch_rcs_send_text", live)
    token = approve("sinch_rcs_send_text", live, "owner")
    with pytest.raises(HubError, match="not configured"):  # approved, then refuses: no Sinch endpoints in this test
        gw.call("owner", "sinch_rcs_send_text", live, token)
    with pytest.raises(core.PolicyDenied, match="already used"):
        gw.call("owner", "sinch_rcs_send_text", live, token)
    with pytest.raises(core.PolicyDenied, match="does not match"):
        gw.call("owner", "sinch_rcs_send_text", dict(live, text="different"), approve("sinch_rcs_send_text", live, "owner"))
    with pytest.raises(core.PolicyDenied):  # an approval for another actor or environment does not transfer
        gw.call("owner", "sinch_rcs_send_text", live, approve("sinch_rcs_send_text", live, "someone-else"))
def test_gateway_gitlab_reports_not_configured_and_ecourts_contract_unknown():
    gw = build()
    with pytest.raises(HubError, match="GitLab is not configured"):
        gw.call("o", "gitlab_list_projects", {})
    with pytest.raises(HubError, match="contract"):
        gw.call("o", "ecourts_case_status", {"cnr": "DLHC010012342020"})
def test_every_new_tool_schema_is_strict_and_ids_are_registry_safe():
    import re
    gw = build()
    for n in BUSINESS_TOOLS:
        t = gw.tools[n]
        assert t.input_schema["additionalProperties"] is False and re.fullmatch(r"[a-z][a-z0-9_.]{2,63}", n)
        if t.risk != "read":
            assert "approval_token" in t.mcp_definition()["inputSchema"]["properties"]
# ---- probes -------------------------------------------------------------------------
def _pctx(secrets, http):
    import ph_probes as pr
    return pr.ProbeContext(lambda n: secrets.get(n), http=http, now=1)
def test_sinch_probe_records_gap_g15_on_401_and_never_sends(monkeypatch):
    import ph_provider_probes as pp
    for k, v in (("SINCH_SMS_URL", SMS_URL), ("SINCH_RCS_AUTH_URL", RCS_AUTH), ("SINCH_RCS_API_BASE", RCS_BASE)):
        monkeypatch.setenv(k, v)
    http = FakeHttp({("POST", RCS_AUTH): (401, {"error": "x"})})
    ev = pp.probe_sinch(_pctx({"wecare/sinch/rcs": RCS_SECRET}, http))
    assert [(e.stage, e.probe, e.ok) for e in ev] == [("tested", "rcs_auth", False)] and "G-15" in ev[0].detail
    assert all("messages" not in c["url"] for c in http.calls) and "RCSPASSWORD" not in json.dumps([e.to_json() for e in ev])
    ok = pp.probe_sinch(_pctx({"wecare/sinch/rcs": RCS_SECRET}, FakeHttp(RCS_ROUTES)))
    assert {(e.stage, e.ok) for e in ok} == {("tested", True), ("authenticated", True)}
    assert pp.probe_sinch(_pctx({}, FakeHttp()))[0].ok is False
def test_plivo_probe_runs_three_get_reads_and_never_touches_the_message_resource():
    import ph_provider_probes as pp
    http = FakeHttp({("GET", PB): (200, {"state": "active"}), ("GET", PB + "Number/"): (200, {"objects": []}),
                     ("GET", PB + "Message/"): (200, {"objects": []}), ("GET", PB + "Call/"): (200, {"objects": []})})
    ev = pp.probe_plivo(_pctx({"wecare/plivo/api": PLIVO}, http))
    assert {e.probe for e in ev if e.stage == "tested" and e.ok} == {"account_get", "list_numbers", "list_calls"}
    assert {c["method"] for c in http.calls} == {"GET"} and all("limit=1" in c["url"] for c in http.calls[1:])
    assert not [c for c in http.calls if "Message" in c["url"]]
def test_github_list_repos_falls_back_to_user_repos_when_the_owner_is_a_user_account():
    import ph_vcs
    class H:
        def __init__(self): self.calls = []
        def request(self, method, url, headers=None, json_body=None, form=None, timeout=20):
            self.calls.append(url)
            if "/orgs/" in url:
                return 404, {"message": "Not Found"}
            return 200, [{"full_name": "wecare-digital/wecare-digital", "owner": {"login": "wecare-digital"}, "private": True},
                         {"full_name": "someone/else", "owner": {"login": "someone"}}]
    h = H()
    out = ph_vcs.GitHubAdapter(lambda: "github_pat_x", h, ["wecare-digital"]).repos({})
    assert [r["full_name"] for r in out["repos"]] == ["wecare-digital/wecare-digital"]
    assert "/user/repos" in h.calls[1]
