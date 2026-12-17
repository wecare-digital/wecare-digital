"""OpenAI Conversions API sender: offline, no network, no real secret."""
import hashlib
import json
from unittest.mock import MagicMock

import pytest

from lambda_utils import openai_capi

FAKE_KEY = "test-not-a-real-key"


@pytest.fixture(autouse=True)
def reset_cache(monkeypatch):
    monkeypatch.setattr(openai_capi, "_api_key_cache", openai_capi._UNSET)


def _secret(monkeypatch, value=None, error=None):
    sm = MagicMock()
    if error:
        sm.get_secret_value.side_effect = error
    else:
        sm.get_secret_value.return_value = {"SecretString": value}
    monkeypatch.setattr("boto3.client", lambda *a, **k: sm)
    return sm


def _urlopen(monkeypatch, status=200, error=None):
    calls = []

    class Resp:
        def __init__(self):
            self.status = status

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def fake(request, timeout=None):
        calls.append((request, timeout))
        if error:
            raise error
        return Resp()

    monkeypatch.setattr(openai_capi.urllib.request, "urlopen", fake)
    return calls


@pytest.mark.parametrize("value,error", [
    (None, Exception("AccessDeniedException")),
    (None, Exception("ResourceNotFoundException")),
    (json.dumps({"api_key": ""}), None),
    (json.dumps({}), None),
    ("not json", None),
])
def test_no_secret_makes_no_http_call(monkeypatch, value, error):
    _secret(monkeypatch, value, error)
    calls = _urlopen(monkeypatch)
    assert openai_capi.send_purchase("att1", 49900) is False
    assert calls == []


def test_secret_cached_per_container(monkeypatch):
    sm = _secret(monkeypatch, json.dumps({"api_key": FAKE_KEY}))
    _urlopen(monkeypatch)
    openai_capi.send_purchase("a", 100)
    openai_capi.send_purchase("b", 100)
    assert sm.get_secret_value.call_count == 1
    assert sm.get_secret_value.call_args.kwargs["SecretId"] == "wecare/openai-conversions-api"


def test_success_url_headers_body_amount_in_paise(monkeypatch):
    _secret(monkeypatch, json.dumps({"api_key": FAKE_KEY}))
    calls = _urlopen(monkeypatch)
    contents = [{"id": "p1", "quantity": 2, "amount": 24950}]
    ok = openai_capi.send_purchase("att-9", 49900, "inr", contents,
                                   email=" User@Example.com ", phone="+91 98765-43210")
    assert ok is True
    request, timeout = calls[0]
    assert timeout == 2
    assert request.full_url == "https://bzr.openai.com/v1/events?pid=SeJnm9pfoyex1LyNkDzsbM"
    assert request.get_method() == "POST"
    assert request.get_header("Authorization") == f"Bearer {FAKE_KEY}"
    assert request.get_header("Content-type") == "application/json"
    event = json.loads(request.data)["events"][0]
    assert event["id"] == "purchase:att-9"
    assert event["type"] == "order_created"
    assert event["action_source"] == "web"
    assert event["source_url"] == "https://wecare.digital/checkout/status/"
    assert isinstance(event["timestamp_ms"], int)
    assert event["data"] == {"type": "contents", "amount": 49900, "currency": "INR",
                             "contents": contents}
    assert event["user"]["emails_sha256"] == [hashlib.sha256(b"user@example.com").hexdigest()]
    assert event["user"]["phone_numbers_sha256"] == [hashlib.sha256(b"919876543210").hexdigest()]
    assert FAKE_KEY not in request.data.decode()


def test_user_omitted_without_identifiers(monkeypatch):
    _secret(monkeypatch, json.dumps({"api_key": FAKE_KEY}))
    calls = _urlopen(monkeypatch)
    openai_capi.send_purchase("att", 100, email="bad", phone="12")
    assert "user" not in json.loads(calls[0][0].data)["events"][0]


@pytest.mark.parametrize("amount", [0, -5, 499.0, "499", None, True])
def test_non_integer_or_nonpositive_amount_not_sent(monkeypatch, amount):
    _secret(monkeypatch, json.dumps({"api_key": FAKE_KEY}))
    calls = _urlopen(monkeypatch)
    assert openai_capi.send_purchase("att", amount) is False
    assert calls == []


def test_http_error_and_exception_swallowed(monkeypatch):
    _secret(monkeypatch, json.dumps({"api_key": FAKE_KEY}))
    _urlopen(monkeypatch, error=TimeoutError("timed out"))
    assert openai_capi.send_purchase("att", 100) is False
    _urlopen(monkeypatch, status=500)
    assert openai_capi.send_purchase("att", 100) is False
