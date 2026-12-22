"""Client IP behind the Amplify proxy (right-most untrusted X-Forwarded-For) and the burst window."""
import hashlib
import importlib.util
import json
import logging
import pathlib
import sys
import types

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"
PEERS = "3.232.32.124/32, 3.218.26.144/32,34.195.237.176/32"


@pytest.fixture
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.setenv("TRAVEL_TRUSTED_PROXY_CIDRS", PEERS)
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "true")
    spec = importlib.util.spec_from_file_location("travel_client_ip_under_test", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "_customer_search_authenticated", lambda event: True)
    return module


def ev(peer, xff=None):
    headers = {"X-Forwarded-For": xff} if xff is not None else {}
    return {"requestContext": {"http": {"sourceIp": peer}}, "headers": headers}


def test_trusted_peer_uses_rightmost_untrusted_entry(tf):
    assert tf._client_ip(ev("3.232.32.124", "203.0.113.7")) == "203.0.113.7"


def test_spoofed_left_entries_are_ignored(tf):
    assert tf._client_ip(ev("3.232.32.124", "6.6.6.6, 7.7.7.7, 203.0.113.7")) == "203.0.113.7"


def test_trusted_hops_on_the_right_are_skipped(tf):
    assert tf._client_ip(ev("3.232.32.124", "6.6.6.6, 203.0.113.7, 3.218.26.144")) == "203.0.113.7"


def test_untrusted_peer_ignores_header_even_when_spoofed(tf):
    assert tf._client_ip(ev("198.51.100.4", "9.9.9.9")) == "198.51.100.4"


def test_malformed_entry_stops_the_walk_at_the_peer(tf):
    assert tf._client_ip(ev("3.232.32.124", "203.0.113.7, not-an-ip")) == "3.232.32.124"


def test_missing_header_or_all_trusted_returns_peer(tf):
    assert tf._client_ip(ev("3.232.32.124")) == "3.232.32.124"
    assert tf._client_ip(ev("3.232.32.124", "3.218.26.144")) == "3.232.32.124"


def test_port_suffix_and_lowercase_header(tf):
    event = {"requestContext": {"http": {"sourceIp": "3.232.32.124"}}, "headers": {"x-forwarded-for": "203.0.113.7:5000"}}
    assert tf._client_ip(event) == "203.0.113.7"


def test_ipv6_client_is_bucketed_by_slash_64(tf):
    a = tf._source_ip(ev("3.232.32.124", "2001:db8:1:2:aaaa::1"))
    b = tf._source_ip(ev("3.232.32.124", "2001:db8:1:2:bbbb::9"))
    c = tf._source_ip(ev("3.232.32.124", "2001:db8:1:3::1"))
    assert a == b == "2001:db8:1:2::/64" and c != a


def test_ipv4_mapped_peer_matches_ipv4_list(tf):
    assert tf._client_ip(ev("::ffff:3.232.32.124", "203.0.113.7")) == "203.0.113.7"


@pytest.mark.parametrize("entry", ["3.232.0.0/16", "3.232.32.0/24", "3.232.32.124/31", "2600:1f18::/48", "bogus"])
def test_wide_or_invalid_entries_are_refused(tf, monkeypatch, entry):
    monkeypatch.setenv("TRAVEL_TRUSTED_PROXY_CIDRS", entry)
    assert tf._trusted_proxies() == ()
    assert tf._client_ip(ev("3.232.32.124", "203.0.113.7")) == "3.232.32.124"


def test_exact_v6_128_is_accepted(tf, monkeypatch):
    monkeypatch.setenv("TRAVEL_TRUSTED_PROXY_CIDRS", "2600:1f18::1/128")
    assert len(tf._trusted_proxies()) == 1


def test_unknown_aws_peer_warns_without_xff_value(tf, caplog):
    with caplog.at_level(logging.WARNING):
        assert tf._client_ip(ev("3.99.99.99", "203.0.113.55")) == "3.99.99.99"
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "travel_unknown_proxy_peer" in text and "203.0.113.55" not in text
    assert '"xff_entries":1' in text


def test_cloudfront_64_252_peer_counts_as_aws_looking(tf, caplog):
    with caplog.at_level(logging.WARNING):
        tf._client_ip(ev("64.252.66.17", "203.0.113.55, 198.51.100.9"))
    assert '"xff_entries":2' in " ".join(r.getMessage() for r in caplog.records)


def test_no_warning_without_xff_or_for_non_aws_peer(tf, caplog):
    with caplog.at_level(logging.WARNING):
        tf._client_ip(ev("3.99.99.99"))
        tf._client_ip(ev("198.51.100.4", "203.0.113.55"))
        tf._client_ip(ev("3.232.32.124", "203.0.113.55"))
    assert not caplog.records


class Counters:
    def __init__(self):
        self.counts, self.ids = {}, []

    def __call__(self, counter_id, now, ttl=0):
        self.ids.append(counter_id)
        self.counts[counter_id] = self.counts.get(counter_id, 0) + 1
        return self.counts[counter_id]


def test_burst_window_allows_ten_then_429_with_retry_after(tf, monkeypatch):
    counters = Counters()
    monkeypatch.setattr(tf, "_bump", counters)
    monkeypatch.setattr(tf.time, "time", lambda: 1_000_000_040)
    event = ev("3.232.32.124", "203.0.113.7")
    for _ in range(10):
        tf._enforce_ip_rate_limit(event)
    with pytest.raises(tf.RateLimited) as caught:
        tf._enforce_ip_rate_limit(event)
    assert caught.value.retry_after == 40  # 60 - 20
    # another visitor behind the same proxy peer has its own bucket
    tf._enforce_ip_rate_limit(ev("3.232.32.124", "203.0.113.8"))


def test_burst_key_is_hashed_and_holds_no_address(tf, monkeypatch):
    counters = Counters()
    monkeypatch.setattr(tf, "_bump", counters)
    tf._enforce_ip_rate_limit(ev("3.232.32.124", "203.0.113.7"))
    key = counters.ids[0]
    assert "203.0.113.7" not in key and "3.232.32" not in key
    assert hashlib.sha256(b"203.0.113.7").hexdigest()[:32] in key


def test_burst_window_resets_in_next_window(tf, monkeypatch):
    counters = Counters()
    monkeypatch.setattr(tf, "_bump", counters)
    now = {"t": 1_000_000_040}
    monkeypatch.setattr(tf.time, "time", lambda: now["t"])
    event = ev("198.51.100.4")
    for _ in range(10):
        tf._enforce_ip_rate_limit(event)
    now["t"] += 60
    tf._enforce_ip_rate_limit(event)


def test_burst_window_fails_closed(tf, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("ddb down")
    monkeypatch.setattr(tf, "_bump", boom)
    with pytest.raises(tf.SpendCapUnavailable):
        tf._enforce_ip_rate_limit(ev("198.51.100.4"))


def test_daily_cap_is_keyed_on_real_client(tf, monkeypatch):
    counters = Counters()
    monkeypatch.setattr(tf, "_bump", counters)
    tf._enforce_daily_caps(ev("3.232.32.124", "203.0.113.7"))
    assert any(i.startswith("travel-flights:ip:203.0.113.7:") for i in counters.ids)


def test_429_body_and_header(tf, monkeypatch):
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 99)
    event = ev("198.51.100.4")
    event.update({"rawPath": "/travel/flights", "headers": {"sec-fetch-site": "same-origin"},
                  "queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"}})
    event["requestContext"]["http"]["method"] = "GET"
    reply = tf.handler(event, None)
    body = json.loads(reply["body"])
    assert reply["statusCode"] == 429 and body["error"] == "rate_limited"
    assert reply["headers"]["Retry-After"] == str(body["retryAfterSeconds"])


def test_proxy_like_resolved_client_warns_without_values(tf, caplog):
    with caplog.at_level(logging.WARNING):
        assert tf._client_ip(ev("3.232.32.124", "203.0.113.55, 64.252.66.17")) == "64.252.66.17"
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "travel_client_proxy_like" in text and '"xff_entries":2' in text
    assert "64.252" not in text and "203.0.113.55" not in text
