"""Google tools: Maps Platform, PageSpeed, BigQuery. Fake HTTP only, no network and no credentials."""
import json
import aw_exec as ex
import aw_policy as p
import aw_safety as safety
import aw_tools
import aw_tools_google as g
import ph_core as core
import pytest
KEY = "AIzaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE123"
TOKEN = "ya29.fake-token-value-0123456789"
class FakeHttp:
    def __init__(self, replies=None):
        self.calls, self.replies = [], list(replies or [])
    def request(self, method, url, headers=None, json_body=None, form=None, timeout=20):
        self.calls.append({"method": method, "url": url, "headers": dict(headers or {}), "body": json_body})
        return self.replies.pop(0) if self.replies else (200, {})
def ctx(http, keys=None):
    def api_key(sid):
        if keys is not None and sid not in keys:
            raise LookupError("no credential")
        return KEY
    return g.GoogleContext(api_key, lambda: TOKEN, http)
def pipe(http, keys=None):
    tools = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [], google=ctx(http, keys))
    return ex.Pipeline(tools, ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", claim_idempotency=lambda k: True))
ADMIN, OPER, VIEW = p.Principal("a", "Admin", True), p.Principal("o", "Operator", True), p.Principal("v", "Viewer", True)
def run(pl, name, args, who=ADMIN, mode="direct"):
    return pl.execute(who, mode, name, args)
# ---- registration and policy --------------------------------------------------------------------
def test_tools_are_registered_read_only_and_only_when_a_google_context_is_given():
    assert not [n for n in aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: []) if n.startswith("google.")]
    tools = pipe(FakeHttp()).tools
    names = {n for n in tools if n.startswith("google.")}
    assert names == {"google.geocode", "google.places_search", "google.routes_compute", "google.weather_current", "google.air_quality_current",
                     "google.pollen_forecast", "google.pagespeed", "google.bigquery_datasets", "google.bigquery_query"}
    for n in names:
        t = tools[n].policy
        assert t.risk == p.READ and not t.approval_needed and t.provider in ("google", "google-cloud")
        assert tools[n].schema["additionalProperties"] is False
    for n in ("google.geocode", "google.places_search", "google.routes_compute", "google.weather_current", "google.air_quality_current", "google.pollen_forecast"):
        assert tools[n].policy.cost_class == "billed" and tools[n].policy.roles == {"Admin", "Operator"}
def test_bigquery_is_admin_mfa_and_not_model_selectable():
    pl = pipe(FakeHttp())
    for n in ("google.bigquery_datasets", "google.bigquery_query"):
        t = pl.tools[n].policy
        assert t.roles == {"Admin"} and t.mfa_needed and not t.ai_exposed
    with pytest.raises(ex.ExecError) as e:
        run(pl, "google.bigquery_query", {"query": "SELECT 1"}, who=OPER)
    assert e.value.status == 403
    with pytest.raises(ex.ExecError):
        run(pl, "google.bigquery_query", {"query": "SELECT 1"}, who=p.Principal("a", "Admin", False))
    with pytest.raises(ex.ExecError):
        run(pl, "google.bigquery_query", {"query": "SELECT 1"}, mode="ai")
def test_viewers_cannot_run_google_maps_tools_and_models_can_pick_only_public_ones():
    pl = pipe(FakeHttp())
    with pytest.raises(ex.ExecError):
        run(pl, "google.geocode", {"address": "Mumbai"}, who=VIEW)
    assert pl.tools["google.geocode"].policy.ai_exposed and pl.tools["google.pagespeed"].policy.ai_exposed
# ---- Maps: hosts, headers, field masks ----------------------------------------------------------
def test_places_uses_the_field_mask_and_sends_the_key_only_in_the_header():
    h = FakeHttp([(200, {"places": [{"id": "p1", "displayName": {"text": "Cafe"}, "formattedAddress": "x", "rating": 4.5, "extra": "dropped"}]})])
    out = run(pipe(h), "google.places_search", {"textQuery": "coffee", "pageSize": 3})
    c = h.calls[0]
    assert c["url"] == "https://places.googleapis.com/v1/places:searchText" and c["headers"]["X-Goog-FieldMask"] == g.PLACES_FIELD_MASK
    assert c["headers"]["X-Goog-Api-Key"] == KEY and KEY not in c["url"] and c["body"] == {"textQuery": "coffee", "pageSize": 3}
    assert "*" not in g.PLACES_FIELD_MASK and "extra" not in json.dumps(out)
    assert out["result"]["data"]["places"][0]["name"] == "Cafe"
def test_routes_field_mask_and_waypoints():
    h = FakeHttp([(200, {"routes": [{"duration": "100s", "distanceMeters": 5, "polyline": "SECRETSHAPE"}]})])
    out = run(pipe(h), "google.routes_compute", {"origin": {"address": "A street"}, "destination": {"latitude": 18.5, "longitude": 73.8}})
    c = h.calls[0]
    assert c["headers"]["X-Goog-FieldMask"] == g.ROUTES_FIELD_MASK and "polyline" not in g.ROUTES_FIELD_MASK
    assert c["body"]["origin"] == {"address": "A street"} and c["body"]["destination"]["location"]["latLng"] == {"latitude": 18.5, "longitude": 73.8}
    assert "SECRETSHAPE" not in json.dumps(out)
def test_routes_waypoint_without_address_or_coordinates_is_refused():
    with pytest.raises(ex.ExecError) as e:
        run(pipe(FakeHttp()), "google.routes_compute", {"origin": {"latitude": 1}, "destination": {"address": "B road"}})
    assert e.value.status == 502
def test_geocode_status_errors_and_hosts():
    h = FakeHttp([(200, {"status": "REQUEST_DENIED", "error_message": "The provided API key is invalid " + KEY})])
    with pytest.raises(ex.ExecError) as e:
        run(pipe(h), "google.geocode", {"address": "Mumbai"})
    assert "REQUEST_DENIED" in e.value.message and KEY not in e.value.message
    assert h.calls[0]["url"].startswith("https://maps.googleapis.com/maps/api/geocode/json?")
def test_weather_air_pollen_hit_their_hosts_with_coordinates():
    h = FakeHttp([(200, {"temperature": {"degrees": 20}}), (200, {"regionCode": "in", "indexes": []}), (200, {"regionCode": "US", "dailyInfo": []})])
    pl = pipe(h)
    run(pl, "google.weather_current", {"latitude": 19.07, "longitude": 72.87})
    run(pl, "google.air_quality_current", {"latitude": 19.07, "longitude": 72.87})
    run(pl, "google.pollen_forecast", {"latitude": 37.7, "longitude": -122.4, "days": 2})
    urls = [c["url"] for c in h.calls]
    assert urls[0].startswith("https://weather.googleapis.com/v1/currentConditions:lookup?") and "location.latitude=19.07" in urls[0]
    assert urls[1] == "https://airquality.googleapis.com/v1/currentConditions:lookup" and h.calls[1]["body"]["location"]["longitude"] == 72.87
    assert urls[2].startswith("https://pollen.googleapis.com/v1/forecast:lookup?") and "days=2" in urls[2]
    assert all(c["headers"]["X-Goog-Api-Key"] == KEY and KEY not in c["url"] for c in h.calls)
def test_every_call_goes_to_an_allow_listed_https_host():
    c = ctx(FakeHttp())
    for bad in ("http://maps.googleapis.com/x", "https://evil.example.com/x", "https://maps.googleapis.com.evil.com/x", "https://user:pw@maps.googleapis.com/x"):
        with pytest.raises(core.HubError):
            g._call(c, "t", "GET", bad, {})
    assert c.http.calls == []
    assert g.HOSTS == {"maps.googleapis.com", "places.googleapis.com", "routes.googleapis.com", "weather.googleapis.com", "airquality.googleapis.com",
                       "pollen.googleapis.com", "pagespeedonline.googleapis.com", "bigquery.googleapis.com"}
def test_http_errors_report_status_codes_only_never_bodies():
    h = FakeHttp([(403, {"error": {"status": "PERMISSION_DENIED", "message": "key " + KEY + " is not allowed"}})])
    with pytest.raises(ex.ExecError) as e:
        run(pipe(h), "google.places_search", {"textQuery": "coffee"})
    assert e.value.message == "places HTTP 403 PERMISSION_DENIED" and KEY not in e.value.message
def test_missing_credential_is_a_clean_error():
    with pytest.raises(ex.ExecError) as e:
        run(pipe(FakeHttp(), keys=set()), "google.geocode", {"address": "Mumbai"})
    assert "credential unavailable" in e.value.message
# ---- schema bounds ------------------------------------------------------------------------------
@pytest.mark.parametrize("name,args", [
    ("google.geocode", {"address": "x"}), ("google.geocode", {"address": "a" * 201}), ("google.geocode", {"address": "Mumbai", "extra": 1}),
    ("google.places_search", {"textQuery": "coffee", "pageSize": 11}), ("google.places_search", {"textQuery": "coffee", "regionCode": "india"}),
    ("google.weather_current", {"latitude": 91, "longitude": 0}), ("google.weather_current", {"latitude": 0}),
    ("google.pollen_forecast", {"latitude": 0, "longitude": 0, "days": 6}),
    ("google.routes_compute", {"origin": {"address": "A road"}, "destination": {"address": "B road"}, "travelMode": "FLY"}),
    ("google.pagespeed", {"url": "https://example.com/"}), ("google.pagespeed", {"url": "http://wecare.digital/"}),
    ("google.pagespeed", {"url": "https://wecare.digital.evil.com/"}), ("google.pagespeed", {"url": "https://wecare.digital/?x=1"}),
    ("google.bigquery_datasets", {"limit": 51}), ("google.bigquery_query", {"query": "SELECT 1", "maxBytes": g.BQ_MAX_BYTES + 1}),
    ("google.bigquery_query", {"query": "SELECT 1", "maxRows": 101}), ("google.bigquery_query", {"query": "x" * (g.BQ_MAX_QUERY_CHARS + 1)}),
])
def test_arguments_outside_the_schema_are_rejected_before_any_http(name, args):
    h = FakeHttp()
    with pytest.raises(ex.ExecError) as e:
        run(pipe(h), name, args)
    assert e.value.status == 400 and h.calls == []
# ---- PageSpeed ----------------------------------------------------------------------------------
def test_pagespeed_summarises_lab_data_and_uses_the_cloud_secret():
    seen = []
    c = g.GoogleContext(lambda sid: seen.append(sid) or KEY, lambda: TOKEN, FakeHttp([(200, {"lighthouseResult": {"finalUrl": "https://wecare.digital/", "categories": {"performance": {"score": 0.85}},
                                                                                     "audits": {"largest-contentful-paint": {"displayValue": "4.4 s"}, "huge": {"x": 1}}}})]))
    out = g.build(c)["google.pagespeed"].handler(ADMIN, {"url": "https://wecare.digital/"})
    assert seen == [g.CLOUD_SECRET] and out["performanceScore"] == 85 and out["labMetrics"] == {"largest-contentful-paint": "4.4 s"} and "huge" not in json.dumps(out)
    assert c.http.calls[0]["url"].startswith("https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed?") and KEY not in c.http.calls[0]["url"]
# ---- BigQuery -----------------------------------------------------------------------------------
@pytest.mark.parametrize("sql", ["SELECT 1", "select a from `p.d.t` where b = 'DELETE'", "WITH x AS (SELECT 1) SELECT * FROM x;", "-- hi\nSELECT 1 /* DROP TABLE x */",
                                 "SELECT \"UPDATE\" AS word"])
def test_select_only_accepts_reads_even_when_forbidden_words_sit_in_comments_or_literals(sql):
    assert g.check_select_only(sql).upper().startswith(("SELECT", "WITH", "-- HI"))
@pytest.mark.parametrize("sql", ["DELETE FROM d.t WHERE true", "INSERT INTO d.t VALUES (1)", "UPDATE d.t SET a = 1 WHERE true", "MERGE d.t USING d.s ON true WHEN MATCHED THEN DELETE",
                                 "CREATE TABLE d.t AS SELECT 1", "DROP TABLE d.t", "ALTER TABLE d.t ADD COLUMN c INT64", "TRUNCATE TABLE d.t", "CALL d.proc()",
                                 "EXPORT DATA OPTIONS(uri='gs://b/*') AS SELECT 1", "SELECT 1; DROP TABLE d.t", "SELECT 1; SELECT 2", "BEGIN SELECT 1; END",
                                 "DECLARE x INT64; SELECT x", "SELECT * FROM EXTERNAL_QUERY('c', 'select 1')", "WITH x AS (SELECT 1) DELETE FROM d.t WHERE true",
                                 "EXECUTE IMMEDIATE 'SELECT 1'", "GRANT `roles/x` ON TABLE d.t TO 'user:a@b.c'", "SET @x = 1"])
def test_select_only_refuses_everything_else(sql):
    with pytest.raises(core.HubError):
        g.check_select_only(sql)
def bq_reply(rows=None, **extra):
    return (200, {"jobComplete": True, "totalRows": str(len(rows or [])), "schema": {"fields": [{"name": "n"}, {"name": "v"}]},
                  "rows": [{"f": [{"v": a}, {"v": b}]} for a, b in (rows or [])], **extra})
def test_bigquery_dry_runs_first_then_runs_with_a_byte_cap():
    h = FakeHttp([(200, {"totalBytesProcessed": "5000"}), bq_reply([("a", "1"), ("b", "2")])])
    out = run(pipe(h), "google.bigquery_query", {"query": "SELECT n, v FROM `wecaredigitalbw.d.t`", "maxBytes": 10000, "maxRows": 10})["result"]["data"]
    dry, real = h.calls
    assert dry["body"]["dryRun"] is True and "maximumBytesBilled" not in dry["body"] and real["body"].get("dryRun") is None
    assert real["body"]["maximumBytesBilled"] == "10000" and real["body"]["useLegacySql"] is False and real["body"]["maxResults"] == 10
    assert dry["headers"]["Authorization"] == "Bearer " + TOKEN and dry["url"] == "https://bigquery.googleapis.com/bigquery/v2/projects/wecaredigitalbw/queries"
    assert out["estimatedBytes"] == 5000 and out["rows"] == [{"n": "a", "v": "1"}, {"n": "b", "v": "2"}] and TOKEN not in json.dumps(out)
def test_bigquery_refuses_over_the_byte_cap_without_running_the_query():
    h = FakeHttp([(200, {"totalBytesProcessed": str(g.BQ_MAX_BYTES + 1)})])
    with pytest.raises(ex.ExecError) as e:
        run(pipe(h), "google.bigquery_query", {"query": "SELECT * FROM `p.d.t`"})
    assert "over the" in e.value.message and len(h.calls) == 1 and h.calls[0]["body"]["dryRun"] is True
def test_a_lower_requested_cap_wins_and_a_missing_estimate_is_refused():
    h = FakeHttp([(200, {"totalBytesProcessed": "2000"})])
    with pytest.raises(ex.ExecError):
        run(pipe(h), "google.bigquery_query", {"query": "SELECT 1", "maxBytes": 1000})
    assert len(h.calls) == 1
    h = FakeHttp([(200, {})])
    with pytest.raises(ex.ExecError):
        run(pipe(h), "google.bigquery_query", {"query": "SELECT 1"})
    assert len(h.calls) == 1
def test_non_select_never_reaches_google():
    h = FakeHttp()
    with pytest.raises(ex.ExecError) as e:
        run(pipe(h), "google.bigquery_query", {"query": "DROP TABLE d.t"})
    assert e.value.status == 502 and h.calls == []
def test_bigquery_row_cap_and_incomplete_jobs():
    rows = [(str(i), "x") for i in range(5)]
    h = FakeHttp([(200, {"totalBytesProcessed": "1"}), bq_reply(rows)])
    out = run(pipe(h), "google.bigquery_query", {"query": "SELECT 1", "maxRows": 2})["result"]["data"]
    assert len(out["rows"]) == 2 and out["truncated"] is True
    h = FakeHttp([(200, {"totalBytesProcessed": "1"}), (200, {"jobComplete": False})])
    out = run(pipe(h), "google.bigquery_query", {"query": "SELECT 1"})["result"]["data"]
    assert out["jobComplete"] is False and out["rows"] == [] and "did not finish" in out["note"]
def test_bigquery_permission_denied_is_reported_as_status_only_and_federation_failure_is_clean():
    h = FakeHttp([(403, {"error": {"status": "PERMISSION_DENIED", "message": "User does not have bigquery.jobs.create"}})])
    with pytest.raises(ex.ExecError) as e:
        run(pipe(h), "google.bigquery_datasets", {})
    assert e.value.message == "bigquery HTTP 403 PERMISSION_DENIED"
    def boom():
        raise LookupError("google federation failed at sts_exchange")
    tools = g.build(g.GoogleContext(lambda s: KEY, boom, FakeHttp()))
    with pytest.raises(core.HubError, match="sts_exchange"):
        tools["google.bigquery_datasets"].handler(ADMIN, {})
def test_datasets_listing():
    h = FakeHttp([(200, {"datasets": [{"datasetReference": {"datasetId": "weather", "projectId": "x"}, "location": "US"}]})])
    out = run(pipe(h), "google.bigquery_datasets", {"limit": 5})["result"]["data"]
    assert out["datasets"] == [{"id": "weather", "location": "US"}] and "maxResults=5" in h.calls[0]["url"]
# ---- redaction and catalog ----------------------------------------------------------------------
def test_output_is_redacted_by_the_pipeline_envelope():
    h = FakeHttp([(200, {"places": [{"id": "p", "displayName": {"text": "Call +91 98765 43210 or mail owner@example.com " + KEY}}]})])
    blob = json.dumps(run(pipe(h), "google.places_search", {"textQuery": "coffee"}))
    assert KEY not in blob and "owner@example.com" not in blob and "98765 43210" not in blob
def test_catalog_lists_google_tools_and_keeps_google_mcp_entries():
    ids = {i["id"]: i for i in aw_tools.INTEGRATIONS}
    assert ids["bigquery"]["servedBy"] == "ai-workspace" and "google.bigquery_query" in ids["bigquery"]["tools"]
    assert ids["google-maps"]["servedBy"] == "ai-workspace" and "google.geocode" in ids["google-maps"]["tools"] and ids["google-pagespeed"]["tools"] == ["google.pagespeed"]
    for k in ("ga4", "search-console", "google-ads"):
        assert ids[k]["servedBy"] == "google-mcp"
    served = {t for i in aw_tools.INTEGRATIONS if i["servedBy"] == "ai-workspace" for t in i["tools"] if t.startswith("google.")}
    assert served == {n for n in pipe(FakeHttp()).tools if n.startswith("google.")}
