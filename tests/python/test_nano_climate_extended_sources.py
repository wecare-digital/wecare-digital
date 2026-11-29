"""Provider-free tests: never contact Google, PVGIS, S3 or DynamoDB."""
import importlib.util
from pathlib import Path
from unittest.mock import Mock

import pytest

path = Path(__file__).resolve().parents[2] / "amplify/functions/core/vayulok-environment/handler.py"
spec = importlib.util.spec_from_file_location("nano_climate_environment_handler", path)
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)


def test_pvgis_requires_actual_annual_fields():
    source = {"outputs": {"totals": {"fixed": {"E_y": 4500, "H(i)_y": 1800}},
                          "monthly": {"fixed": [{"month": 1, "E_m": 400}]}}}
    data = h._pvgis_summary(source, 28.61, 77.21)
    assert data["annualEnergyKwh"] == 4500
    assert data["annualIrradianceKwhM2"] == 1800
    assert data["monthly"] == []
    with pytest.raises(h.ProviderFailure):
        h._pvgis_summary({"outputs": {}}, 28.61, 77.21)


def test_spartan_latest_unflagged_filter_observation():
    sample = (
        "# File Updated: 2026-10-13\n"
        "Site_Code,Start_Year_local,Start_Month_local,Start_Day_local,End_Year_local,End_Month_local,End_Day_local,Hours_sampled,Parameter_Code,Value,Units,Flag\n"
        "INDH,2024,3,5,2024,3,6,12,28101,41.52,Micrograms per cubic meter (ug/m3),\n"
        "INDH,2024,3,7,2024,3,8,12,28101,999,Micrograms per cubic meter (ug/m3),bad\n"
        "INDH,2024,3,8,2024,3,9,12,28401,99,Micrograms per cubic meter (ug/m3),\n"
    )
    data = h._spartan_summary(sample, h.SPARTAN_SITES[0], 3.2)
    assert data["pm25UgM3"] == 41.52
    assert data["endDate"] == "2024-03-06"
    assert data["method"] == "filter"


def _spartan_csv(code, value, parameter="28101"):
    return (
        "Site_Code,Start_Year_local,Start_Month_local,Start_Day_local,End_Year_local,End_Month_local,End_Day_local,Hours_sampled,Parameter_Code,Value,Units,Flag\n"
        f"{code},2024,3,5,2024,3,6,12,{parameter},{value},Micrograms per cubic meter (ug/m3),\n"
    )


@pytest.mark.parametrize("lat,lng,site,value", [
    (28.6139, 77.2090, "Delhi", 41.5),
    (26.9124, 75.7873, "Jaipur", 22.2),
    (26.4499, 80.3319, "Kanpur", 63.3),
])
def test_spartan_and_pvgis_follow_the_selected_place_not_a_previous_one(monkeypatch, lat, lng, site, value):
    """Regression for the reported stale-card case: Delhi data after moving to Jaipur or Kanpur."""
    h._extra_cache.clear()
    monkeypatch.setattr(h, "EXTRA_SOURCES", frozenset({"pvgis", "spartan"}))
    monkeypatch.setattr(h, "EXTRA_BUDGET_TABLE", h.RATE_TABLE)
    monkeypatch.setattr(h, "_reserve_extra", lambda source: None)
    files = {s[4]: _spartan_csv(s[0], v, "28101" if s[5] == "filter" else "28108")
             for s, v in zip(h.SPARTAN_SITES, (41.5, 22.2, 63.3))}
    monkeypatch.setattr(h, "_extra_read", lambda url, headers=None, limit=0: files[url.replace(h.SPARTAN_BASE, "")].encode())
    calls = []

    def fake_json(url):
        calls.append(url)
        return {"outputs": {"totals": {"fixed": {"E_y": 4000 + len(calls), "H(i)_y": 1900}}, "monthly": {"fixed": []}}}

    monkeypatch.setattr(h, "_extra_json", fake_json)
    # Select Delhi first so any process-level cache from it would leak into the next place.
    h._location_context(28.6139, 77.2090, "IN", {})
    result = h._location_context(lat, lng, "IN", {})
    assert result["latitude"] == lat and result["longitude"] == lng
    spartan = result["sources"]["spartan"]
    pvgis = result["sources"]["pvgis"]
    if site == "Kanpur":
        # Kanpur uses a daily estimate product with another parameter code, so the Delhi
        # filter value must never appear in its place.
        assert spartan.get("site") in (None, "Kanpur")
    else:
        assert spartan["site"] == site and spartan["pm25UgM3"] == value
    assert pvgis["gridLat"] == round(lat, 2) and pvgis["gridLng"] == round(lng, 2)
    assert any(f"lat={round(lat, 2)}" in c for c in calls)


def _load_source_config():
    script = path.parents[4] / "scripts/configure_nano_climate_sources.py"
    spec = importlib.util.spec_from_file_location("configure_nano_climate_rollback_test", script)
    cfg = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cfg)
    return cfg


def test_disabled_sources_do_not_read_credentials_or_providers(monkeypatch):
    monkeypatch.setattr(h, "EXTRA_SOURCES", frozenset())
    forbidden = Mock(side_effect=AssertionError("network"))
    monkeypatch.setattr(h, "_extra_read", forbidden)
    monkeypatch.setattr(h, "_google_key", forbidden)
    r = h._location_context(28.6, 77.2, "IN", {})
    assert set(r["sources"]) == {"pvgis", "spartan"}
    assert all(x["status"] == "disabled" for x in r["sources"].values())
    forbidden.assert_not_called()


def test_only_pvgis_and_spartan_remain_with_unchanged_caps(monkeypatch):
    assert h.EXTRA_LIMITS == {"pvgis": (250, 7750), "spartan": (12, 372)}
    monkeypatch.setenv("VAYULOK_EXTENDED_SOURCES", "pvgis, spartan, cpcb, elevation, solar, nope")
    spec2 = importlib.util.spec_from_file_location("nano_climate_env_reload", path)
    reloaded = importlib.util.module_from_spec(spec2)
    spec2.loader.exec_module(reloaded)
    assert reloaded.EXTRA_SOURCES == frozenset({"pvgis", "spartan"})


@pytest.mark.parametrize("payload", [
    {"operation": "solar_data_layers", "latitude": 28.6, "longitude": 77.2},
    {"operation": "dataLayers:get", "latitude": 28.6, "longitude": 77.2},
    {"operation": "location_context", "latitude": 28.6, "longitude": 77.2,
     "solarDataLayers": True},
    {"operation": "location_context", "latitude": 28.6, "longitude": 77.2,
     "url": "https://solar.googleapis.com/v1/dataLayers:get"},
])
def test_solar_data_layers_requests_fail_before_provider_access(monkeypatch, payload):
    forbidden = Mock(side_effect=AssertionError("provider access"))
    monkeypatch.setattr(h, "_google_key", forbidden)
    monkeypatch.setattr(h, "_cached_dispatch", forbidden)
    response = h.handler({
        "httpMethod": "POST",
        "path": "/vayulok/environment",
        "headers": {"origin": "https://wecare.digital"},
        "body": payload,
    }, None)
    assert response["statusCode"] == 400
    forbidden.assert_not_called()


def test_building_candidate_is_no_longer_accepted():
    with pytest.raises(ValueError, match="unexpected field"):
        h._validate_payload_fields("location_context", {
            "operation": "location_context", "latitude": 1, "longitude": 2,
            "buildingCandidate": True})


@pytest.mark.parametrize("source,caps", [("pvgis", ["250", "7750"]), ("spartan", ["12", "372"])])
def test_two_atomic_reservations_and_fail_closed(monkeypatch, source, caps):
    monkeypatch.setattr(h, "EXTRA_SOURCES", frozenset({source}))
    monkeypatch.setattr(h, "EXTRA_BUDGET_TABLE", h.RATE_TABLE)
    ddb = Mock()
    monkeypatch.setattr(h, "_extra_dynamo", ddb)
    h._reserve_extra(source)
    rows = ddb.transact_write_items.call_args.kwargs["TransactItems"]
    assert len(rows) == 2
    assert all(r["Update"]["Key"]["id"]["S"].startswith(h.BUDGET_PREFIX + source + ":") for r in rows)
    assert [r["Update"]["ExpressionAttributeValues"][":cap"]["N"] for r in rows] == caps
    assert all("#count < :cap" in r["Update"]["ConditionExpression"] for r in rows)
    ddb.transact_write_items.side_effect = RuntimeError("unavailable")
    provider = Mock()
    monkeypatch.setattr(h, "_extra_json", provider)
    with pytest.raises(h.ProviderUnavailable):
        h._pvgis_context(10.123, 20.456) if source == "pvgis" else h._reserve_extra(source)
    provider.assert_not_called()


def test_unconfigured_budget_table_fails_closed(monkeypatch):
    monkeypatch.setattr(h, "EXTRA_SOURCES", frozenset({"pvgis"}))
    monkeypatch.setattr(h, "EXTRA_BUDGET_TABLE", "")
    forbidden = Mock(side_effect=AssertionError("network"))
    monkeypatch.setattr(h, "_extra_json", forbidden)
    h._extra_cache.clear()
    r = h._location_context(28.6, 77.2, "IN", {})
    assert r["sources"]["pvgis"]["status"] == "unavailable"
    forbidden.assert_not_called()


def test_pvgis_request_shape_is_unchanged(monkeypatch):
    h._extra_cache.clear()
    monkeypatch.setattr(h, "EXTRA_SOURCES", frozenset({"pvgis"}))
    monkeypatch.setattr(h, "EXTRA_BUDGET_TABLE", h.RATE_TABLE)
    monkeypatch.setattr(h, "_reserve_extra", lambda source: None)
    seen = []
    monkeypatch.setattr(h, "_extra_json", lambda url: seen.append(url) or {
        "outputs": {"totals": {"fixed": {"E_y": 4500, "H(i)_y": 1800}}, "monthly": {"fixed": []}}})
    r = h._pvgis_context(28.6139, 77.209)
    assert seen == [h.PVGIS_URL + "?lat=28.61&lon=77.21&peakpower=3&loss=14&optimalinclination=1&outputformat=json"]
    assert r == {"status": "ok", "annualEnergyKwh": 4500, "annualIrradianceKwhM2": 1800,
                 "peakPowerKw": 3, "lossPct": 14, "gridLat": 28.61, "gridLng": 77.21, "monthly": []}


def test_spartan_requires_india_and_known_site(monkeypatch):
    monkeypatch.setattr(h, "EXTRA_SOURCES", frozenset({"spartan"}))
    monkeypatch.setattr(h, "EXTRA_BUDGET_TABLE", h.RATE_TABLE)
    forbidden = Mock(side_effect=AssertionError("network"))
    monkeypatch.setattr(h, "_extra_read", forbidden)
    r = h._location_context(51.5, -0.12, "GB", {})
    assert r["sources"]["spartan"]["status"] == "no_data"
    forbidden.assert_not_called()


def test_source_config_trims_to_pvgis_and_spartan_and_clears_retired_settings(monkeypatch, capsys):
    import json
    import sys
    cfg = _load_source_config()
    assert cfg.SOURCES == ("pvgis", "spartan")
    assert cfg._previous_sources({"VAYULOK_EXTENDED_SOURCES": " spartan, cpcb, solar,pvgis,spartan"}) == ["pvgis", "spartan"]
    clients = {name: Mock() for name in ("sts", "lambda", "iam", "dynamodb")}
    monkeypatch.setattr(cfg.boto3, "client", lambda name, **kwargs: clients[name])
    clients["sts"].get_caller_identity.return_value = {"Account": cfg.ACCOUNT}
    table_arn = f"arn:aws:dynamodb:{cfg.REGION}:{cfg.ACCOUNT}:table/{cfg.TABLE}"
    clients["dynamodb"].describe_table.return_value = {"Table": {
        "TableStatus": "ACTIVE", "TableArn": table_arn,
        "KeySchema": [{"AttributeName": "id", "KeyType": "HASH"}]}}
    old = {"Role": f"arn:aws:iam::{cfg.ACCOUNT}:role/{cfg.ROLE}", "RevisionId": "r",
           "Environment": {"Variables": {"VAYULOK_EXTENDED_SOURCES": "cpcb,pvgis",
                                          "VAYULOK_CPCB_PARAMETER": "/wecare/nano-climate/cpcb",
                                          "UNRELATED": "preserve"}}}
    clients["lambda"].get_function_configuration.side_effect = [old, {"Environment": {"Variables": {
        "VAYULOK_EXTENDED_SOURCES": "pvgis,spartan", "VAYULOK_EXTENDED_BUDGET_TABLE": cfg.TABLE,
        "UNRELATED": "preserve"}}}]
    monkeypatch.setattr(sys, "argv", ["configure", "--sources", "pvgis", "spartan", "--apply"])
    cfg.main()
    statements = json.loads(clients["iam"].put_role_policy.call_args.kwargs["PolicyDocument"])["Statement"]
    assert len(statements) == 1 and statements[0]["Resource"] == table_arn
    variables = clients["lambda"].update_function_configuration.call_args.kwargs["Environment"]["Variables"]
    assert "VAYULOK_CPCB_PARAMETER" not in variables and variables["UNRELATED"] == "preserve"
    assert variables["VAYULOK_EXTENDED_SOURCES"] == "pvgis,spartan"
    assert "--sources pvgis --apply" in capsys.readouterr().out
    monkeypatch.setattr(sys, "argv", ["configure", "--sources", "cpcb"])
    with pytest.raises(SystemExit):
        cfg.main()


def test_disable_all_is_explicit_and_dry_run_by_default(monkeypatch, capsys):
    import sys
    cfg = _load_source_config()
    clients = {name: Mock() for name in ("sts", "lambda", "iam", "dynamodb")}
    monkeypatch.setattr(cfg.boto3, "client", lambda name, **kwargs: clients[name])
    clients["sts"].get_caller_identity.return_value = {"Account": cfg.ACCOUNT}
    clients["dynamodb"].describe_table.return_value = {"Table": {
        "TableStatus": "ACTIVE",
        "TableArn": f"arn:aws:dynamodb:{cfg.REGION}:{cfg.ACCOUNT}:table/{cfg.TABLE}",
        "KeySchema": [{"AttributeName": "id", "KeyType": "HASH"}]}}
    old = {"Role": f"arn:aws:iam::{cfg.ACCOUNT}:role/{cfg.ROLE}", "RevisionId": "r",
           "Environment": {"Variables": {"VAYULOK_EXTENDED_SOURCES": "pvgis,spartan", "UNRELATED": "preserve"}}}
    clients["lambda"].get_function_configuration.return_value = old
    monkeypatch.setattr(sys, "argv", ["configure", "--disable-all"])
    cfg.main()
    assert '"sources": []' in capsys.readouterr().out
    clients["iam"].put_role_policy.assert_not_called()
    clients["lambda"].update_function_configuration.assert_not_called()
    clients["lambda"].get_function_configuration.side_effect = [old, {"Environment": {"Variables": {
        "VAYULOK_EXTENDED_SOURCES": "", "VAYULOK_EXTENDED_BUDGET_TABLE": cfg.TABLE, "UNRELATED": "preserve"}}}]
    monkeypatch.setattr(sys, "argv", ["configure", "--disable-all", "--apply"])
    cfg.main()
    assert "--sources pvgis spartan --apply" in capsys.readouterr().out
    variables = clients["lambda"].update_function_configuration.call_args.kwargs["Environment"]["Variables"]
    assert variables["VAYULOK_EXTENDED_SOURCES"] == "" and variables["UNRELATED"] == "preserve"


@pytest.mark.parametrize("url,host", [
    (h.PVGIS_URL + "?key=unit-test-placeholder", "re.jrc.ec.europa.eu"),
    (h.SPARTAN_BASE + "unit-test-placeholder", "spartan-cloud.s3.us-west-2.amazonaws.com"),
    ("https://unit-test-placeholder.invalid/private?key=unit-test-placeholder", "unknown"),
])
def test_extended_source_diagnostics_log_only_known_host_and_error_type(monkeypatch, caplog, url, host):
    import urllib.error
    fake = Mock()
    fake.open.side_effect = urllib.error.HTTPError(url, 403, "unit-test-placeholder", {}, None)
    monkeypatch.setattr(h.urllib.request, "build_opener", lambda *_: fake)
    with pytest.raises(h.ProviderFailure):
        h._extra_read(url)
    assert f"nano_climate_upstream_http host={host} code=403" in caplog.text
    fake.open.side_effect = urllib.error.URLError("unit-test-placeholder")
    with pytest.raises(h.ProviderFailure):
        h._extra_read(url)
    assert f"nano_climate_upstream_error host={host} type=URLError" in caplog.text
    assert "unit-test-placeholder" not in caplog.text
