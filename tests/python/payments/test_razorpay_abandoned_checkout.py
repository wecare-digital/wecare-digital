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


def test_unsigned_delivery_is_stored_pii_safe(table):
    r = mod.handler(_event({"event": "checkout.abandoned", "order_id": "order_X1", "amount": 5000,
                            "contact": "+919999999999", "email": "A@b.com"}))
    assert r["statusCode"] == 200 and json.loads(r["body"]) == {"ok": True, "duplicate": False}
    item = table.put_item.call_args.kwargs["Item"]
    assert item["signature"] == "unsigned" and item["orderId"] == "order_X1"
    assert item["amountPaise"] == 5000
    assert "+919999999999" not in json.dumps(item) and "a@b.com" not in json.dumps(item).lower()
    assert item["contactSha256"] == hashlib.sha256(b"+919999999999").hexdigest()


def test_valid_signature_verified(table):
    body = json.dumps({"order_id": "order_X2"})
    r = mod.handler(_event(body, {"X-Razorpay-Signature": _sign(body)}))
    assert r["statusCode"] == 200
    assert table.put_item.call_args.kwargs["Item"]["signature"] == "verified"


def test_mismatched_signature_stored_unverified(table):
    r = mod.handler(_event({"order_id": "o"}, {"x-razorpay-signature": "bad"}))
    assert r["statusCode"] == 200
    assert table.put_item.call_args.kwargs["Item"]["signature"] == "unverified"


def test_duplicate_delivery_acknowledged_once(table):
    err = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
    table.put_item.side_effect = err
    r = mod.handler(_event({"order_id": "o"}))
    assert r["statusCode"] == 200 and json.loads(r["body"])["duplicate"] is True


def test_storage_failure_returns_500_so_provider_retries(table):
    table.put_item.side_effect = ClientError({"Error": {"Code": "InternalServerError"}}, "PutItem")
    assert mod.handler(_event({"order_id": "o"}))["statusCode"] == 500


def test_secret_unavailable_refuses_signed_delivery(table, monkeypatch):
    def boom():
        raise RuntimeError("no secret")
    monkeypatch.setattr(mod, "_webhook_secret", boom)
    r = mod.handler(_event({"order_id": "o"}, {"x-razorpay-signature": "x"}))
    assert r["statusCode"] == 503
    table.put_item.assert_not_called()


@pytest.mark.parametrize("event,code", [
    (_event("{}", method="GET"), 405),
    (_event("not json"), 400),
    (_event("[1]"), 400),
    (_event(""), 400),
    (_event("x" * (mod.MAX_BODY_BYTES + 1)), 400),
])
def test_rejections(table, event, code):
    assert mod.handler(event)["statusCode"] == code
    table.put_item.assert_not_called()
