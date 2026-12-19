"""Offline tests for the #3616 flight proxy hardening that #3620 restored. No network, no AWS."""
import importlib.util
import pathlib
import urllib.request

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    monkeypatch.setenv("TRAVEL_DAILY_IP_CAP", "2")
    monkeypatch.setenv("TRAVEL_DAILY_GLOBAL_CAP", "100")
    spec = importlib.util.spec_from_file_location("travel_flights_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def test_redirects_are_never_followed(mod):
    handler = mod._NoRedirect()
    request = urllib.request.Request("https://api.amadeus.com/x")
    assert handler.redirect_request(request, None, 302, "Found", {}, "https://evil.example/") is None


def test_gateway_must_be_https(mod, monkeypatch):
    monkeypatch.setattr(mod, "GATEWAY", "http://api.amadeus.com")
    with pytest.raises(RuntimeError):
        mod._get("/v1/x")


def test_network_failure_is_a_502_not_an_exception(mod, monkeypatch):
    monkeypatch.setattr(mod, "_api_key", lambda: "k")

    class Opener:
        def open(self, *a, **k):
            raise OSError("down")
    monkeypatch.setattr(mod, "_opener", Opener())
    assert mod._get("/v1/x") == (502, {})


def test_digit_patterns_are_ascii_only(mod):
    assert mod.DATE.match("2027-01-02")
    assert not mod.DATE.match("\u0662\u0660\u0662\u0667-01-02")  # Arabic-Indic digits


def test_ip_cap_is_counted_before_global(mod, monkeypatch):
    order = []
    monkeypatch.setattr(mod, "_cap_enforced", lambda: True)
    monkeypatch.setattr(mod, "_bump", lambda counter, now: order.append(counter.split(":")[1]) or 1)
    mod._enforce_daily_caps({"headers": {}, "requestContext": {"http": {"sourceIp": "203.0.113.9"}}})
    assert order == ["ip", "global"]


def test_ip_over_cap_does_not_spend_global_budget(mod, monkeypatch):
    seen = []
    monkeypatch.setattr(mod, "_cap_enforced", lambda: True)

    def bump(counter, now):
        seen.append(counter.split(":")[1])
        return 99
    monkeypatch.setattr(mod, "_bump", bump)
    with pytest.raises(mod.SpendCapExceeded):
        mod._enforce_daily_caps({"headers": {}, "requestContext": {"http": {"sourceIp": "203.0.113.9"}}})
    assert seen == ["ip"]


def test_airline_lookup_is_batched_with_short_timeout_and_iata_only(mod, monkeypatch):
    calls = []

    def get(path, timeout=None):
        calls.append((path, timeout))
        return 200, {"data": []}
    monkeypatch.setattr(mod, "_get", get)
    codes = [chr(65 + i // 26) + chr(65 + i % 26) for i in range(310)]
    results = [{"bounds": [{"flights": [{"marketing_airline": c, "operating_airline": "ZZ",
                                         "operating_airline_type": "OTHER"} for c in codes]}]}]
    mod._airline_names(results)
    assert len(calls) == 3 and all(t == 5 for _, t in calls)
    assert all("ZZ" not in path.split("=")[1].split(",") for path, _ in calls)
