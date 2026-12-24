"""Google read adapters: BigQuery, Merchant, Business Profile, Vertex, Maps, Indexing. Offline, fake HTTP only."""
import json
import pathlib
import re

import pytest

import ph_bigquery as bq
import ph_business_profile as bp
import ph_core as core
import ph_gapi as g
import ph_google_auth as ga
import ph_hub
import ph_indexing as ix
import ph_maps as mp
import ph_merchant as mc
import ph_probes as pr
import ph_provider_probes as pp
import ph_registry as reg
import ph_vertex as vx
from hub_fakes import FakeHttp, HUB_ENV, approval_kwargs, approve

TOKEN = "ya29.SECRET-TOKEN-VALUE"
MAPS_KEY = "AIzaSECRETMAPSKEY123"
TOK = ga.StaticTokenProvider(TOKEN)
BQ = "https://bigquery.googleapis.com/bigquery/v2/projects/wecaredigitalbw/"
M = "https://merchantapi.googleapis.com/"


def bq_http(estimate="1000", rows=None, complete=True):
    def reply(url, body):
        if body.get("dryRun"):
            return 200, {"totalBytesProcessed": estimate, "jobComplete": True}
        return 200, {"jobComplete": complete, "schema": {"fields": [{"name": "n", "type": "INTEGER"}]},
                     "rows": rows if rows is not None else [{"f": [{"v": "1"}]}], "totalRows": "1", "totalBytesProcessed": "900"}
    return FakeHttp({("POST", BQ + "queries"): reply})


# ---- BigQuery ---------------------------------------------------------------
def test_bigquery_lists_datasets_tables_and_schema_with_bearer_token():
    http = FakeHttp({
        ("GET", BQ + "datasets?"): (200, {"datasets": [{"datasetReference": {"datasetId": "d1"}, "location": "US"}]}),
        ("GET", BQ + "datasets/d1/tables?"): (200, {"tables": [{"tableReference": {"tableId": "t1"}, "type": "TABLE"}]}),
        ("GET", BQ + "datasets/d1/tables/t1?"): (200, {"type": "TABLE", "numRows": "5", "numBytes": "10",
                                                        "schema": {"fields": [{"name": "a", "type": "RECORD", "fields": [{"name": "b", "type": "STRING"}]}]}})})
    a = bq.BigQueryAdapter(TOK, http)
    assert a.list_datasets({})["datasets"] == [{"datasetId": "d1", "location": "US"}]
    assert a.list_tables({"dataset_id": "d1"})["tables"][0]["tableId"] == "t1"
    sch = a.table_schema({"dataset_id": "d1", "table_id": "t1"})
    assert sch["schema"][0]["fields"][0]["name"] == "b" and sch["numRows"] == "5"
    assert all(c["method"] == "GET" and c["headers"]["Authorization"] == "Bearer " + TOKEN for c in http.calls)
    assert all(TOKEN not in c["url"] for c in http.calls)


@pytest.mark.parametrize("args", [{"dataset_id": "../x"}, {"dataset_id": "a b"}, {}, {"dataset_id": "d1", "extra": 1}, {"dataset_id": 3}])
def test_bigquery_rejects_invalid_identifiers_before_any_request(args):
    http = FakeHttp()
    with pytest.raises(core.HubError):
        bq.BigQueryAdapter(TOK, http).list_tables(args)
    assert http.calls == []


def test_query_dry_runs_first_then_runs_with_the_byte_cap_and_named_params():
    http = bq_http(estimate="5000")
    out = bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT COUNT(*) AS n FROM `wecaredigitalbw.ds.t` WHERE d >= @since",
                                               "params": [{"name": "since", "type": "DATE", "value": "2026-01-01"}],
                                               "max_bytes_billed": 10_000, "max_rows": 10})
    assert [c["json"]["dryRun"] for c in http.calls] == [True, False]
    run = http.calls[1]["json"]
    assert run["maximumBytesBilled"] == "10000" and run["maxResults"] == 10 and run["useLegacySql"] is False
    assert run["parameterMode"] == "NAMED" and run["queryParameters"][0]["parameterValue"] == {"value": "2026-01-01"}
    assert out["rows"] == [{"n": "1"}] and out["estimatedBytes"] == 5000 and out["maxBytesBilled"] == 10_000


def test_query_over_the_byte_cap_is_refused_and_never_executed():
    http = bq_http(estimate="999999")
    with pytest.raises(core.HubError, match="above the cap"):
        bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT 1", "max_bytes_billed": 1000})
    assert [c["json"]["dryRun"] for c in http.calls] == [True]


def test_default_cap_is_100mb_and_hard_maximum_is_1gib():
    http = bq_http(estimate=str(100 * 1000 ** 2 + 1))
    with pytest.raises(core.HubError, match="above the cap"):
        bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT 1"})
    with pytest.raises(core.HubError):
        bq.BigQueryAdapter(TOK, bq_http()).query({"sql": "SELECT 1", "max_bytes_billed": 1024 ** 3 + 1})


def test_dry_run_without_estimate_fails_closed_and_dry_run_only_never_runs():
    http = FakeHttp({("POST", BQ + "queries"): (200, {"jobComplete": True})})
    with pytest.raises(core.HubError, match="no byte estimate"):
        bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT 1"})
    assert len(http.calls) == 1
    http = bq_http()
    assert bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT 1", "dry_run_only": True})["dryRun"] is True
    assert len(http.calls) == 1


@pytest.mark.parametrize("sql", [
    "DELETE FROM `wecaredigitalbw.d.t` WHERE true", "INSERT INTO d.t VALUES (1)", "CREATE TABLE d.t AS SELECT 1",
    "SELECT 1; DROP TABLE d.t", "SELECT 1 -- hi", "SELECT 1 /* x */", "SELECT 1 # x", "  ", "",
    "SELECT * FROM `other-project.ds.t`", "SELECT * FROM other-project.ds.t", "SELECT * FROM a.b, other-project.ds.t",
    "SELECT * FROM EXTERNAL_QUERY('c', 'select 1')", "SELECT * FROM ML.PREDICT(MODEL d.m, TABLE d.t)", "SELECT @@project_id",
    "EXPORT DATA OPTIONS(uri='gs://x') AS SELECT 1", "SELECT * FROM `p.d.t`"])
def test_query_rejects_non_select_comments_multi_statement_and_foreign_projects(sql):
    http = bq_http()
    with pytest.raises(core.HubError):
        bq.BigQueryAdapter(TOK, http).query({"sql": sql})
    assert http.calls == []


@pytest.mark.parametrize("params", [
    [{"name": "a", "type": "STRING", "value": 1}], [{"name": "a", "type": "BOOL", "value": "x"}], [{"name": "1a", "type": "STRING", "value": "x"}],
    [{"name": "a", "type": "ARRAY", "value": "x"}], [{"name": "a", "type": "STRING"}], [{"name": "a", "type": "STRING", "value": "x", "z": 1}],
    [{"name": "a", "type": "STRING", "value": "x"}] * 2, "x", [{"name": "a%d" % i, "type": "INT64", "value": 1} for i in range(21)]])
def test_query_rejects_bad_params(params):
    http = bq_http()
    with pytest.raises(core.HubError):
        bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT @a", "params": params})
    assert http.calls == []


@pytest.mark.parametrize("extra", [{"max_rows": 201}, {"max_rows": 0}, {"max_rows": True}, {"dry_run_only": "yes"}, {"default_dataset": "a;b"},
                                   {"location": "us central"}, {"unknown": 1}])
def test_query_rejects_invalid_options(extra):
    http = bq_http()
    with pytest.raises(core.HubError):
        bq.BigQueryAdapter(TOK, http).query(dict({"sql": "SELECT 1"}, **extra))
    assert http.calls == []


def test_query_rows_are_capped_and_incomplete_jobs_error():
    rows = [{"f": [{"v": str(i)}]} for i in range(5)]
    out = bq.BigQueryAdapter(TOK, bq_http(rows=rows)).query({"sql": "SELECT n", "max_rows": 2})
    assert len(out["rows"]) == 2
    with pytest.raises(core.HubError, match="did not finish"):
        bq.BigQueryAdapter(TOK, bq_http(complete=False)).query({"sql": "SELECT 1"})


def test_bigquery_only_ever_targets_the_one_project():
    assert g.GCP_PROJECT == "wecaredigitalbw"
    http = bq_http()
    bq.BigQueryAdapter(TOK, http).query({"sql": "SELECT 1"})
    assert all(c["url"].startswith(BQ) for c in http.calls)


# ---- Merchant ---------------------------------------------------------------
def test_merchant_reads_accounts_products_issues_and_status():
    http = FakeHttp({
        ("GET", M + "accounts/v1/accounts?"): (200, {"accounts": [{"name": "accounts/1", "accountId": "1", "accountName": "WECARE"}]}),
        ("GET", M + "products/v1/accounts/1/products?"): (200, {"products": [{"name": "accounts/1/products/x", "offerId": "o",
            "productAttributes": {"title": "T"}, "productStatus": {"itemLevelIssues": [{"code": "c", "severity": "ERROR", "extra": "z"}]}}]}),
        ("GET", M + "accounts/v1/accounts/1/issues?"): (200, {"accountIssues": [{"title": "t", "severity": "CRITICAL"}]}),
        ("GET", M + "issueresolution/v1/accounts/1/aggregateProductStatuses?"): (200, {"aggregateProductStatuses": [{"name": "n"}]})})
    a = mc.MerchantAdapter(TOK, http)
    assert a.accounts({})["accounts"][0]["accountId"] == "1"
    p = a.products({"account_id": "1"})["products"][0]
    assert p["title"] == "T" and "extra" not in p["itemLevelIssues"][0]
    assert a.issues({"account_id": "1"})["accountIssues"][0]["severity"] == "CRITICAL"
    assert a.product_status({"account_id": "1", "filter": 'reportingContext = "SHOPPING_ADS"'})["aggregateProductStatuses"]
    assert "filter=reportingContext%20%3D%20%22SHOPPING_ADS%22" in http.calls[-1]["url"]
    assert all(c["method"] == "GET" for c in http.calls)


def test_merchant_404_is_reported_as_the_known_blocker_without_echoing_the_body():
    http = FakeHttp({("GET", M + "accounts/v1/accounts"): (404, {"error": {"status": "NOT_FOUND", "message": "user x@y.iam.gserviceaccount.com"}})})
    with pytest.raises(core.HubError) as e:
        mc.MerchantAdapter(TOK, http).accounts({})
    msg = str(e.value)
    assert "HTTP 404" in msg and "NOT_FOUND" in msg and "wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com" in msg
    assert "x@y" not in msg


@pytest.mark.parametrize("args", [{"account_id": "abc"}, {"account_id": "1/../2"}, {}, {"account_id": "1", "filter": "country = 'IN'; x"}, {"account_id": "1", "page_size": 0}])
def test_merchant_rejects_invalid_arguments(args):
    http = FakeHttp()
    with pytest.raises(core.HubError):
        mc.MerchantAdapter(TOK, http).product_status(args)
    assert http.calls == []


# ---- Business Profile -------------------------------------------------------
def test_business_profile_reads_and_reports_zero_quota_429():
    http = FakeHttp({
        ("GET", "https://mybusinessaccountmanagement.googleapis.com/v1/accounts"): (429, {"error": {"status": "RESOURCE_EXHAUSTED", "message": "quota 0"}}),
        ("GET", "https://mybusinessbusinessinformation.googleapis.com/v1/accounts/7/locations"): (200, {"locations": [{"name": "locations/9"}]}),
        ("GET", "https://mybusiness.googleapis.com/v4/accounts/7/locations/9/reviews"): (200, {"reviews": [
            {"name": "r", "starRating": "FIVE", "comment": "ok", "reviewer": {"displayName": "private"}, "reviewReply": {"comment": "x"}}], "totalReviewCount": 1})})
    a = bp.BusinessProfileAdapter(TOK, http)
    with pytest.raises(core.HubError, match=r"HTTP 429, RESOURCE_EXHAUSTED") as e:
        a.accounts({})
    assert "quota is 0" in str(e.value)
    assert a.locations({"account_id": "7"})["locations"][0]["name"] == "locations/9"
    rv = a.reviews({"account_id": "7", "location_id": "9", "order_by": "rating desc"})
    assert rv["reviews"][0]["hasReply"] is True and "reviewer" not in rv["reviews"][0] and "orderBy=rating%20desc" in http.calls[-1]["url"]
    assert all(c["method"] == "GET" for c in http.calls)


@pytest.mark.parametrize("args", [{"account_id": "7"}, {"account_id": "x", "location_id": "9"}, {"account_id": "7", "location_id": "9", "order_by": "name; drop"}])
def test_business_profile_rejects_invalid_arguments(args):
    http = FakeHttp()
    with pytest.raises(core.HubError):
        bp.BusinessProfileAdapter(TOK, http).reviews(args)
    assert http.calls == []


# ---- Vertex -----------------------------------------------------------------
def test_vertex_discovery_is_get_only_pinned_to_project_and_validates_location():
    http = FakeHttp({
        ("GET", "https://us-central1-aiplatform.googleapis.com/v1/projects/wecaredigitalbw/locations/us-central1/endpoints"): (200, {"endpoints": [{"name": "e", "deployedModels": [{}]}]}),
        ("GET", "https://europe-west4-aiplatform.googleapis.com/v1/projects/wecaredigitalbw/locations/europe-west4/models"): (200, {"models": [{"name": "m"}]}),
        ("GET", "https://aiplatform.googleapis.com/v1beta1/publishers/google/models"): (200, {"publisherModels": [{"name": "publishers/google/models/gemini", "launchStage": "GA"}]})})
    a = vx.VertexAdapter(TOK, http)
    assert a.endpoints({})["endpoints"][0]["deployedModels"] == 1
    assert a.models({"location": "europe-west4"})["models"][0]["name"] == "m"
    assert a.publisher_models({})["publisherModels"][0]["launchStage"] == "GA"
    assert all(c["method"] == "GET" for c in http.calls)
    for bad in ({"location": "us-central1.evil.com/x"}, {"location": "US"}, {"location": 3}):
        with pytest.raises(core.HubError):
            a.endpoints(bad)
    with pytest.raises(core.HubError):
        a.publisher_models({"publisher": "../x"})
    assert len(http.calls) == 3


def test_vertex_403_names_the_viewer_role_boundary():
    http = FakeHttp({("GET", "https://us-central1-aiplatform.googleapis.com/"): (403, {"error": {"status": "PERMISSION_DENIED"}})})
    with pytest.raises(core.HubError, match="aiplatform.viewer"):
        vx.VertexAdapter(TOK, http).endpoints({})


def test_vertex_module_has_no_prediction_or_write_call():
    import inspect
    src = inspect.getsource(vx)
    assert ":predict" not in src and ":generateContent" not in src and '"POST"' not in src
    assert all(t.risk == core.READ for t in vx.VertexAdapter(TOK, FakeHttp()).tools())


# ---- Maps -------------------------------------------------------------------
def maps(routes=None, key=MAPS_KEY):
    http = FakeHttp(routes or {})
    return mp.MapsAdapter(lambda: key, http), http


def test_maps_key_goes_only_in_the_header_and_fixed_field_masks_are_used():
    a, http = maps({
        ("GET", mp.GEOCODE + "address/"): (200, {"results": [{"placeId": "p"}]}),
        ("GET", mp.GEOCODE + "location/"): (200, {"results": []}),
        ("POST", mp.PLACES + "places:searchText"): (200, {"places": [{"id": "x"}]}),
        ("GET", mp.PLACES + "places/"): (200, {"id": "x"}),
        ("POST", mp.ROUTES): (200, {"routes": [{"distanceMeters": 1}]}),
        ("GET", mp.WEATHER + "currentConditions:lookup"): (200, {"temperature": {}}),
        ("GET", mp.WEATHER + "forecast/days:lookup"): (200, {"forecastDays": []}),
        ("POST", mp.AIR): (200, {"indexes": []}),
        ("GET", mp.POLLEN): (200, {"dailyInfo": []})})
    pt = {"latitude": 28.6, "longitude": 77.2}
    a.geocode({"address": "Connaught Place / New Delhi"})
    a.reverse_geocode(pt)
    a.places_search({"query": "India Gate", "max_results": 3, "region_code": "in"})
    a.place_details({"place_id": "ChIJ_abcdefghij"})
    a.route({"origin": {"address": "A"}, "destination": {"latitude": 1.5, "longitude": 2.5}, "travel_mode": "WALK"})
    a.weather_current(pt)
    a.weather_forecast(dict(pt, days=3))
    a.air_quality(pt)
    a.pollen(dict(pt, days=2))
    assert len(http.calls) == 9
    for c in http.calls:
        assert c["headers"]["X-Goog-Api-Key"] == MAPS_KEY
        assert MAPS_KEY not in c["url"] and MAPS_KEY not in json.dumps(c["json"])
        assert c["url"].startswith("https://")
    assert "Connaught%20Place%20%2F%20New%20Delhi" in http.calls[0]["url"]
    assert http.calls[2]["json"]["regionCode"] == "IN" and http.calls[2]["headers"]["X-Goog-FieldMask"] == mp.PLACE_MASK
    assert http.calls[4]["headers"]["X-Goog-FieldMask"] == mp.ROUTE_MASK and "routingPreference" not in http.calls[4]["json"]


def test_maps_errors_and_results_never_contain_the_key():
    a, _ = maps({("GET", mp.GEOCODE): (403, {"error": {"status": "PERMISSION_DENIED", "message": "key " + MAPS_KEY + " blocked"}})})
    with pytest.raises(core.HubError) as e:
        a.geocode({"address": "x"})
    assert MAPS_KEY not in str(e.value) and "PERMISSION_DENIED" in str(e.value)
    a, http = maps(key="")
    with pytest.raises(core.HubError, match="wecare/google-maps"):
        a.geocode({"address": "x"})
    assert http.calls == []


@pytest.mark.parametrize("fn,args", [
    ("geocode", {}), ("geocode", {"address": ""}), ("geocode", {"address": "a" * 301}), ("geocode", {"address": "a\nb"}), ("geocode", {"address": "a", "key": "k"}),
    ("reverse_geocode", {"latitude": 91, "longitude": 0}), ("reverse_geocode", {"latitude": "1", "longitude": 0}), ("reverse_geocode", {"latitude": True, "longitude": 0}),
    ("weather_forecast", {"latitude": 1, "longitude": 1, "days": 11}), ("pollen", {"latitude": 1, "longitude": 1, "days": 6}),
    ("places_search", {"query": "x", "region_code": "IND"}), ("places_search", {"query": "x", "max_results": 21}), ("place_details", {"place_id": "../x"}),
    ("route", {"origin": {"address": "A"}, "destination": {"address": "B"}, "travel_mode": "FLY"}), ("route", {"origin": {}, "destination": {"address": "B"}}),
    ("route", {"origin": {"address": "A", "latitude": 1}, "destination": {"address": "B"}}), ("air_quality", {"latitude": 1})])
def test_maps_rejects_invalid_arguments_without_any_request(fn, args):
    a, http = maps()
    with pytest.raises(core.HubError):
        getattr(a, fn)(args)
    assert http.calls == []


# ---- Indexing ---------------------------------------------------------------
def test_indexing_publish_is_dry_run_by_default_and_validates_urls():
    http = FakeHttp()
    a = ix.IndexingAdapter(TOK, http)
    assert a.publish({"url": "https://wecare.digital/jobs/1/"})["dryRun"] is True
    assert http.calls == []
    for bad in ("http://wecare.digital/", "https://evil.com/", "https://wecare.digital.evil.com/", "https://wecare.digital:444/", "https://u:p@wecare.digital/",
                "https://wecare.digital/#f", "https://wecare.digital/a b", "https://wecare.digital:99999999/", "", None, 5):
        with pytest.raises(core.HubError):
            a.publish({"url": bad, "dry_run": False})
    with pytest.raises(core.HubError):
        a.publish({"url": "https://wecare.digital/", "dry_run": "no"})
    with pytest.raises(core.HubError):
        a.publish({"url": "https://wecare.digital/", "type": "URL_DELETED"})
    assert http.calls == []


def test_indexing_real_publish_sends_only_url_updated_and_metadata_404_is_not_an_error():
    http = FakeHttp({("POST", ix.ENDPOINT + ":publish"): (200, {"urlNotificationMetadata": {"url": "https://wecare.digital/x/"}}),
                     ("GET", ix.ENDPOINT + "/metadata"): (404, {"error": {"status": "NOT_FOUND"}})})
    a = ix.IndexingAdapter(TOK, http)
    assert a.publish({"url": "https://wecare.digital/x/", "dry_run": False})["published"] is True
    assert http.calls[0]["json"] == {"url": "https://wecare.digital/x/", "type": "URL_UPDATED"}
    assert a.metadata({"url": "https://wecare.digital/x/"})["latestUpdate"] is None
    http2 = FakeHttp({("GET", ix.ENDPOINT + "/metadata"): (403, {"error": {"status": "PERMISSION_DENIED"}})})
    with pytest.raises(core.HubError, match="Search Console"):
        ix.IndexingAdapter(TOK, http2).metadata({"url": "https://wecare.digital/x/"})


# ---- gateway mount ----------------------------------------------------------
KEY = "k" * 40


class Secrets:
    def __init__(self, data):
        self.data = data

    def get(self, name):
        return self.data.get(name)


def gateway(writes=False, tokens=TOK, http=None, **kw):
    env = {"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_ENV": HUB_ENV} if writes else {}
    sec = Secrets({"wecare/google-maps": {"api_key": MAPS_KEY}})
    audit = []
    gw = ph_hub.build_gateway(env, secrets=sec, http=http or FakeHttp(), writer_tokens=tokens, audit_sink=audit.append,
                              **dict(approval_kwargs(), **kw))
    return gw, audit


GOOGLE_TOOLS = {"bigquery_list_datasets", "bigquery_list_tables", "bigquery_table_schema", "bigquery_query", "merchant_list_accounts", "merchant_list_products",
                "merchant_list_account_issues", "merchant_product_status", "gbp_list_accounts", "gbp_list_locations", "gbp_list_reviews",
                "vertex_list_publisher_models", "vertex_list_models", "vertex_list_endpoints", "maps_geocode", "maps_reverse_geocode", "maps_places_search",
                "maps_place_details", "maps_compute_route", "maps_weather_current", "maps_weather_forecast", "maps_air_quality", "maps_pollen_forecast",
                "indexing_get_metadata", "indexing_publish_url_updated"}


def test_mount_is_unchanged_unless_switched_on():
    gw, _ = gateway()
    assert not GOOGLE_TOOLS & set(gw.tools)
    gw, _ = gateway(google_services=True)
    assert GOOGLE_TOOLS <= set(gw.tools)
    gw = ph_hub.build_gateway({"PLATFORM_HUB_GOOGLE_SERVICES": "enabled"}, secrets=Secrets({}), http=FakeHttp(), writer_tokens=TOK)
    assert GOOGLE_TOOLS <= set(gw.tools)


def test_service_account_tools_need_the_wif_provider_not_the_owner_token():
    gw = ph_hub.build_gateway({}, secrets=Secrets({}), http=FakeHttp(), reader_tokens=TOK, google_services=True)
    names = set(gw.tools)
    assert "maps_geocode" in names
    assert not names & {"bigquery_query", "merchant_list_accounts", "gbp_list_accounts", "vertex_list_models", "indexing_publish_url_updated"}


def test_only_indexing_publish_is_a_write_and_every_input_schema_is_strict():
    gw, _ = gateway(google_services=True)
    for name in GOOGLE_TOOLS:
        t = gw.tools[name]
        assert t.input_schema["additionalProperties"] is False, name
        assert t.risk == (core.WRITE if name == "indexing_publish_url_updated" else core.READ), name
    assert "approval_token" in gw.tools["indexing_publish_url_updated"].mcp_definition()["inputSchema"]["properties"]


def test_indexing_publish_denied_without_writes_or_approval_then_one_use_approval_works():
    http = FakeHttp({("POST", ix.ENDPOINT + ":publish"): (200, {"urlNotificationMetadata": {}})})
    args = {"url": "https://wecare.digital/x/", "dry_run": False}
    off, audit = gateway(google_services=True, http=http)
    with pytest.raises(core.PolicyDenied, match="disabled"):
        off.call("o", "indexing_publish_url_updated", dict(args))
    assert audit[-1]["decision"] == "denied" and http.calls == []
    on, audit = gateway(google_services=True, writes=True, http=http)
    with pytest.raises(core.PolicyDenied, match="approval"):
        on.call("o", "indexing_publish_url_updated", dict(args))
    tok = approve("indexing_publish_url_updated", args, "o")
    assert on.call("o", "indexing_publish_url_updated", dict(args), tok)["published"] is True
    with pytest.raises(core.PolicyDenied, match="already used"):
        on.call("o", "indexing_publish_url_updated", dict(args), tok)
    other = dict(args, url="https://wecare.digital/y/")
    tok2 = approve("indexing_publish_url_updated", args, "o")
    with pytest.raises(core.PolicyDenied, match="does not match"):
        on.call("o", "indexing_publish_url_updated", other, tok2)
    assert len(http.calls) == 1


def test_no_secret_reaches_audit_records_results_or_errors():
    http = FakeHttp({("GET", mp.GEOCODE): (200, {"results": []}),
                     ("GET", "https://mybusinessaccountmanagement.googleapis.com/"): (429, {"error": {"status": "RESOURCE_EXHAUSTED", "message": TOKEN}})})
    gw, audit = gateway(google_services=True, http=http)
    out = ph_hub.mcp_call(gw, "owner", "maps_geocode", {"address": "x"})
    err = ph_hub.mcp_call(gw, "owner", "gbp_list_accounts", {})
    bad = ph_hub.mcp_call(gw, "owner", "maps_geocode", {"address": "x", "api_key": MAPS_KEY})
    assert err["isError"] and bad["isError"] and not out["isError"]
    blob = json.dumps([out, err, bad, audit])
    assert MAPS_KEY not in blob and TOKEN not in blob and KEY not in blob


def test_google_modules_use_core_http_only():
    root = pathlib.Path(pp.__file__).parent
    names = ("ph_gapi", "ph_bigquery", "ph_merchant", "ph_business_profile", "ph_vertex", "ph_maps", "ph_indexing")
    for n in names:
        src = (root / (n + ".py")).read_text()
        assert not re.search(r"urllib\.request|requests|http\.client|urlopen", src), n
        assert "http://" not in src, n


# ---- registry and probes ----------------------------------------------------
NEW = ("google-bigquery", "google-merchant", "google-business-profile", "google-vertex", "google-maps", "google-indexing")


def test_registry_rows_exist_with_probe_for_every_new_service():
    for sid in NEW:
        assert reg.BY_ID[sid].implemented and sid in {**pr.PROBES, **pp.PROBES}
    assert reg.BY_ID["google-maps"].secrets == (("wecare/google-maps", ("api_key",)),)
    assert set(reg.UNIT_TEST_MODULES["test_platform_hub_google_read"]) == set(NEW)


def pctx(http, tokens=TOK, secrets=None):
    return pr.ProbeContext(lambda n: (secrets or {}).get(n), tokens, None, http, now=7)


def test_bigquery_probe_dry_runs_select_one_and_never_leaks_the_token():
    http = FakeHttp({("GET", BQ + "datasets"): (200, {"datasets": [{"datasetReference": {"datasetId": "d"}}]}),
                     ("POST", BQ + "queries"): (200, {"totalBytesProcessed": "0"})})
    ev = pp.probe_bigquery(pctx(http))
    assert {(e.stage, e.probe) for e in ev if e.ok} == {("tested", "list_datasets"), ("tested", "dry_run_select"), ("authenticated", "")}
    assert [c["json"]["dryRun"] for c in http.calls if c["method"] == "POST"] == [True]
    assert TOKEN not in repr([e.to_json() for e in ev])


def test_probes_record_known_live_blockers_honestly():
    ev = pp.probe_merchant(pctx(FakeHttp({("GET", M + "accounts/v1/accounts"): (404, None)})))
    assert len(ev) == 1 and not ev[0].ok and "404" in ev[0].detail
    ev = pp.probe_business_profile(pctx(FakeHttp({("GET", "https://mybusinessaccountmanagement.googleapis.com/"): (429, {"error": {"status": "RESOURCE_EXHAUSTED"}})})))
    assert not ev[0].ok and "429" in ev[0].detail and "RESOURCE_EXHAUSTED" in ev[0].detail
    ev = pp.probe_vertex(pctx(FakeHttp({("GET", "https://us-central1-aiplatform.googleapis.com/"): (403, None)})))
    assert not any(e.ok for e in ev if e.probe == "list_endpoints")
    assert not any(e.ok for e in pp.probe_merchant(pctx(FakeHttp(), tokens=None)))


def test_maps_probe_uses_secret_key_in_header_and_reports_missing_key():
    ok = (200, {"results": [1], "places": [1], "routes": [1], "x": 1})
    http = FakeHttp({("GET", mp.GEOCODE): ok, ("POST", mp.PLACES): ok, ("POST", mp.ROUTES): ok, ("GET", mp.WEATHER): ok, ("POST", mp.AIR): ok, ("GET", mp.POLLEN): ok})
    ev = pp.probe_maps(pctx(http, secrets={"wecare/google-maps": {"api_key": MAPS_KEY}}))
    assert {e.probe for e in ev if e.ok and e.stage == "tested"} == set(reg.BY_ID["google-maps"].required_tests)
    assert all(c["headers"]["X-Goog-Api-Key"] == MAPS_KEY and MAPS_KEY not in c["url"] for c in http.calls)
    assert MAPS_KEY not in repr([e.to_json() for e in ev])
    http = FakeHttp()
    ev = pp.probe_maps(pctx(http))
    assert ev and not any(e.ok for e in ev) and all("not configured" in e.detail for e in ev) and http.calls == []


def test_indexing_probe_reads_metadata_only():
    http = FakeHttp({("GET", ix.ENDPOINT + "/metadata"): (200, {"url": "https://wecare.digital/"})})
    ev = pp.probe_indexing(pctx(http))
    assert any(e.ok and e.probe == "get_metadata" for e in ev) and all(c["method"] == "GET" for c in http.calls)
