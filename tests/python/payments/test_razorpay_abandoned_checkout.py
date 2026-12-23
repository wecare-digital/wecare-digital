"""Abandoned-checkout receiver: offline, no network, no real secret."""
import hashlib
import hmac
import importlib.util
import json
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from botocore.exceptions import ClientError

PATH = (Path(__file__).resolve().parents[3]
        / "amplify/functions/payments/razorpay-abandoned-checkout/handler.py")
SPEC = importlib.util.spec_from_file_location("abandoned_handler", PATH)
mod = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mod)

SECRET = "test-not-a-real-secret"


@pytest.fixture
def table(monkeypatch):
    t = MagicMock()
    monkeypatch.setattr(mod, "_table", lambda: t)
    monkeypatch.setattr(mod, "_webhook_secret", lambda: SECRET)
    return t


def _event(body, headers=None, method="POST"):
    return {"requestContext": {"http": {"method": method}}, "headers": headers or {},
            "body": body if isinstance(body, str) else json.dumps(body)}


def _sign(body):
    return hmac.new(SECRET.encode(), body.encode(), hashlib.sha256).hexdigest()


def _signed(body):
    return _event(body, {"X-Razorpay-Signature": _sign(body)})


def test_valid_signature_stored_pii_safe(table):
    body = json.dumps({"event": "checkout.abandoned", "order_id": "order_X1", "amount": 5000,
                       "contact": "+919999999999", "email": "A@b.com"})
    r = mod.handler(_signed(body))
    assert r["statusCode"] == 200 and json.loads(r["body"]) == {"ok": True, "duplicate": False}
    item = table.put_item.call_args.kwargs["Item"]
    assert item["signature"] == "verified" and item["orderId"] == "order_X1"
    assert item["amountPaise"] == 5000 and "ttl" in item
    assert "+919999999999" not in json.dumps(item) and "a@b.com" not in json.dumps(item).lower()
    assert item["contactSha256"] == hashlib.sha256(b"+919999999999").hexdigest()


def test_missing_signature_401_no_write(table):
    r = mod.handler(_event({"order_id": "o"}))
    assert r["statusCode"] == 401
    table.put_item.assert_not_called()


def test_wrong_signature_401_no_write(table):
    r = mod.handler(_event({"order_id": "o"}, {"x-razorpay-signature": "bad"}))
    assert r["statusCode"] == 401
    table.put_item.assert_not_called()


def test_tampered_body_401_no_write(table):
    sig = _sign(json.dumps({"order_id": "o", "amount": 100}))
    r = mod.handler(_event(json.dumps({"order_id": "o", "amount": 999999}), {"x-razorpay-signature": sig}))
    assert r["statusCode"] == 401
    table.put_item.assert_not_called()


def test_secret_not_configured_fails_closed(table, monkeypatch):
    monkeypatch.setattr(mod, "_webhook_secret", lambda: "")
    body = json.dumps({"order_id": "o"})
    # signature computed with empty key must not be accepted
    sig = hmac.new(b"", body.encode(), hashlib.sha256).hexdigest()
    r = mod.handler(_event(body, {"x-razorpay-signature": sig}))
    assert r["statusCode"] == 503
    table.put_item.assert_not_called()


def test_replayed_event_deduped(table):
    table.put_item.side_effect = [None, ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")]
    body = json.dumps({"order_id": "o"})
    first = mod.handler(_signed(body))
    second = mod.handler(_signed(body))
    assert json.loads(first["body"])["duplicate"] is False
    assert second["statusCode"] == 200 and json.loads(second["body"])["duplicate"] is True
    ids = {c.kwargs["Item"]["eventId"] for c in table.put_item.call_args_list}
    assert len(ids) == 1


def test_storage_failure_returns_500_so_provider_retries(table):
    table.put_item.side_effect = ClientError({"Error": {"Code": "InternalServerError"}}, "PutItem")
    assert mod.handler(_signed(json.dumps({"order_id": "o"})))["statusCode"] == 500


def test_secret_unavailable_refuses_signed_delivery(table, monkeypatch):
    def boom():
        raise RuntimeError("no secret")
    monkeypatch.setattr(mod, "_webhook_secret", boom)
    r = mod.handler(_event({"order_id": "o"}, {"x-razorpay-signature": "x"}))
    assert r["statusCode"] == 503
    table.put_item.assert_not_called()


@pytest.mark.parametrize("event,code", [
    (_event("{}", method="GET"), 405),
    (_signed("not json"), 400),
    (_signed("[1]"), 400),
    (_event(""), 400),
    (_event("x" * (mod.MAX_BODY_BYTES + 1)), 400),
])
def test_rejections(table, event, code):
    assert mod.handler(event)["statusCode"] == code
    table.put_item.assert_not_called()
