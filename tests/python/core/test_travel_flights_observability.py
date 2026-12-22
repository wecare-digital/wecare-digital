"""Upstream log lines, EMF metrics and the deploy script's alarms and route settings."""
import importlib.util
import io
import json
import logging
import pathlib
import sys
import types
import urllib.error

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[3]
HANDLER = ROOT / "amplify/functions/core/travel-flights/handler.py"
DEPLOY = ROOT / "scripts/deploy_travel_flights.py"
SEARCH_ID = "33333333-3333-4333-8333-333333333333"
SECRET = "sk-test-SECRET-KEY-value"


def _load(name, path, monkeypatch, client=None):
    fake = types.ModuleType("boto3")
    fake.client = client or (lambda *a, **k: object())
    fake.resource = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def tf(monkeypatch):
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "true")
    monkeypatch.syspath_prepend(str(ROOT / "amplify/functions/shared"))
    module = _load("travel_obs_under_test", HANDLER, monkeypatch)
    monkeypatch.setattr(module, "_customer_search_authenticated", lambda event: True)
    module._key_cache["key"] = SECRET
    return module


def emf_lines(capsys):
    out = []
    for line in capsys.readouterr().out.splitlines():
        data = json.loads(line)
        assert data["_aws"]["CloudWatchMetrics"][0]["Namespace"] == "WECARE/Travel"
        out.append(data)
    return out


def names(lines):
    return [m["Name"] for d in lines for m in d["_aws"]["CloudWatchMetrics"][0]["Metrics"]]


class Reply(io.BytesIO):
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def search_event(**extra):
    return {"rawPath": "/api/travel/flights", "headers": {"sec-fetch-site": "same-origin"},
            "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
            "queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01", **extra}}


def test_upstream_log_line_has_path_status_latency_and_request_id_only(tf, monkeypatch, caplog, capsys):
    body = {"request_id": "req-123", "results": []}
    monkeypatch.setattr(tf._opener, "open", lambda request, timeout=None: Reply(json.dumps(body).encode()))
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)
    with caplog.at_level(logging.DEBUG):
        reply = tf.handler(search_event(tfl_id=SEARCH_ID), None)
    assert reply["statusCode"] == 200
    lines = [json.loads(r.getMessage()) for r in caplog.records if "travel_upstream" in r.getMessage()]
    assert lines and lines[0] == {"event": "travel_upstream", "route": "flights", "upstream": "/api/v3/search/",
                                  "status": 200, "latency_ms": lines[0]["latency_ms"], "request_id": "req-123"}
    text = " ".join(r.getMessage() for r in caplog.records) + capsys.readouterr().out
    for forbidden in (SECRET, "198.51.100.4", "DEL", "2999-01-01", SEARCH_ID):
        assert forbidden not in text


def test_upstream_4xx_and_5xx_metrics(tf, monkeypatch, capsys):
    def fail(code):
        def opener(request, timeout=None):
            raise urllib.error.HTTPError(request.full_url, code, "x", {}, io.BytesIO(b"{}"))
        return opener
    for code, metric in ((404, "Upstream4xx"), (503, "Upstream5xx")):
        monkeypatch.setattr(tf._opener, "open", fail(code))
        tf._route["name"] = "places"
        assert tf._get("/v1/reference-data/locations?keyword=x")[0] == code
        got = names(emf_lines(capsys))
        assert got == ["UpstreamCalls", metric]


def test_network_failure_counts_as_5xx(tf, monkeypatch, capsys):
    def boom(request, timeout=None):
        raise urllib.error.URLError("down")
    monkeypatch.setattr(tf._opener, "open", boom)
    assert tf._get("/v1/x")[0] == 502
    assert names(emf_lines(capsys)) == ["UpstreamCalls", "Upstream5xx"]


def test_search_cache_hit_rate_limit_and_cap_metrics(tf, monkeypatch, capsys):
    monkeypatch.setattr(tf, "_get", lambda path, timeout=None: (200, {"results": []}))
    counts = {}

    def bump(counter_id, now, ttl=0):
        counts[counter_id] = counts.get(counter_id, 0) + 1
        return counts[counter_id]
    monkeypatch.setattr(tf, "_bump", bump)
    tf.handler(search_event(), None)
    first = emf_lines(capsys)
    assert "Searches" in names(first)
    gauge = [d for d in first if "GlobalCapUsed" in d][0]
    assert gauge["GlobalCapUsed"] == round(100 / 3000, 1)
    assert gauge["_aws"]["CloudWatchMetrics"][0]["Metrics"][0]["Unit"] == "Percent"
    tf.handler(search_event(), None)
    assert names(emf_lines(capsys)) == ["Searches", "CacheHits"]
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 10_000)
    tf.handler(search_event(adults="2"), None)
    assert "RateLimited" in names(emf_lines(capsys))
    monkeypatch.setattr(tf, "_enforce_ip_rate_limit", lambda *a, **k: None)
    tf.handler(search_event(adults="3"), None)
    assert "CapHits" in names(emf_lines(capsys))


class FakeCW:
    def __init__(self):
        self.calls = []

    def put_metric_alarm(self, **kwargs):
        self.calls.append(kwargs)


@pytest.fixture
def deploy(monkeypatch):
    cw = FakeCW()
    monkeypatch.setattr(sys, "argv", ["deploy"])
    module = _load("travel_deploy_under_test", DEPLOY, monkeypatch, client=lambda name, **k: cw)
    module._cw = cw
    return module


def test_alarms_are_idempotent_put_and_point_at_shared_topic(deploy):
    deploy.ensure_alarms()
    deploy.ensure_alarms()
    calls = deploy._cw.calls
    assert [c["AlarmName"] for c in calls] == deploy.ALARM_NAMES * 2
    assert calls[:4] == calls[4:]
    for call in calls:
        assert call["AlarmActions"] == ["arn:aws:sns:us-east-1:775261844268:wecare-alarm-notifications"]
    by_name = {c["AlarmName"]: c for c in calls}
    rate = by_name["wecare-travel-upstream-5xx-rate"]
    assert rate["Threshold"] == 20.0 and rate["EvaluationPeriods"] * 300 == 900
    assert {m["Id"] for m in rate["Metrics"]} == {"e5xx", "calls", "rate"}
    assert by_name["wecare-travel-global-cap-80pct"]["Threshold"] == 80.0
    errors = by_name["wecare-travel-lambda-errors"]
    assert (errors["MetricName"], errors["Threshold"], errors["Period"]) == ("Errors", 5.0, 300)
    throttles = by_name["wecare-travel-lambda-throttles"]
    assert (throttles["MetricName"], throttles["Threshold"]) == ("Throttles", 0.0)


class FakeAPI:
    def __init__(self, settings):
        self.settings = settings
        self.updates = []

    def get_integrations(self, **k):
        return {"Items": [{"IntegrationId": "i1", "IntegrationUri": "arn:x:wecare-travel-flights:live"}]}

    def get_routes(self, **k):
        return {"Items": [{"RouteKey": r} for r in DEPLOY_ROUTES]}

    def get_stage(self, **k):
        return {"RouteSettings": dict(self.settings), "DefaultRouteSettings": {"ThrottlingRateLimit": 500}}

    def update_stage(self, **kwargs):
        self.updates.append(kwargs)


DEPLOY_ROUTES = []


class FakeLambda:
    class exceptions:
        class ResourceConflictException(Exception):
            pass

    def add_permission(self, **k):
        raise self.exceptions.ResourceConflictException()


def test_detailed_metrics_only_on_travel_routes(monkeypatch):
    api = FakeAPI({"GET /other": {"ThrottlingRateLimit": 1}})
    clients = {"apigatewayv2": api, "lambda": FakeLambda()}
    monkeypatch.setattr(sys, "argv", ["deploy"])
    module = _load("travel_deploy_routes_under_test", DEPLOY, monkeypatch, client=lambda name, **k: clients[name])
    DEPLOY_ROUTES[:] = module.ROUTE_KEYS
    module.ensure_api_routes("arn:x:wecare-travel-flights:live")
    (update,) = api.updates
    assert "DefaultRouteSettings" not in update
    settings = update["RouteSettings"]
    assert settings["GET /other"] == {"ThrottlingRateLimit": 1}
    for key in module.ROUTE_KEYS:
        assert settings[key]["DetailedMetricsEnabled"] is True
