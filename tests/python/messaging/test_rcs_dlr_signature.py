"""Sinch RCS DLR callback authentication: offline, no network, no real secret."""
import base64
import hashlib
import hmac
import importlib.util
import json
import time
from pathlib import Path
from unittest.mock import MagicMock

import pytest

PATH = (Path(__file__).resolve().parents[3]
        / "amplify/functions/messaging/rcs-dlr/handler.py")
SPEC = importlib.util.spec_from_file_location("rcs_dlr_handler", PATH)
mod = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mod)

SECRET = "test-not-a-real-secret"


def _sign(body, nonce="n1", ts=None, secret=SECRET):
    ts = str(int(time.time())) if ts is None else ts
    digest = hmac.new(secret.encode(), f"{body}.{nonce}.{ts}".encode(), hashlib.sha256).digest()
    return {
        "x-sinch-webhook-signature": base64.b64encode(digest).decode(),
        "x-sinch-webhook-signature-nonce": nonce,
        "x-sinch-webhook-signature-timestamp": ts,
        "x-sinch-webhook-signature-algorithm": "HmacSHA256",
    }


def _http(body, headers=None):
    return {"requestContext": {"http": {"method": "POST"}}, "headers": headers or {}, "body": body}


def _delivery(status="DELIVERED", mid="MSG1", identity="919999999999"):
    return json.dumps({"message_delivery_report": {
        "message_id": mid, "status": status,
        "channel_identity": {"channel": "RCS", "identity": identity},
        "reason": {"description": "RCS disabled"} if status == "FAILED" else {}}})


INBOUND = json.dumps({"message": {"id": "X", "contact_message": {"text_message": {"text": "hi"}}}})


@pytest.fixture
def env(monkeypatch):
    table = MagicMock()
    ddb = MagicMock()
    ddb.Table.return_value = table
    monkeypatch.setattr(mod, "dynamodb", ddb)
    monkeypatch.setattr(mod, "_process_inbound", MagicMock())
    marker = MagicMock()
    monkeypatch.setattr(mod.rcs_reachability, "mark_unreachable", marker)
    monkeypatch.setattr(mod.rcs_reachability, "clear_marker", marker)
    monkeypatch.delenv("RCS_DLR_REQUIRE_SIGNATURE", raising=False)
    return type("E", (), {"table": table, "marker": marker, "monkeypatch": monkeypatch})


def _secret(env, value):
    env.monkeypatch.setattr(mod, "_load_webhook_secret", lambda: value)


def test_valid_signature_processes_delivery_and_contact_marker(env):
    _secret(env, SECRET)
    body = _delivery("FAILED")
    r = mod.handler(_http(body, _sign(body)), None)
    assert r["statusCode"] == 200
    assert env.table.update_item.called
    assert env.marker.called  # verified: contact-level marker allowed


def test_valid_signature_allows_inbound(env):
    _secret(env, SECRET)
    r = mod.handler(_http(INBOUND, _sign(INBOUND)), None)
    assert r["statusCode"] == 200
    mod._process_inbound.assert_called_once()


@pytest.mark.parametrize("mutate", ["bad_sig", "wrong_secret", "stale", "missing", "tampered"])
def test_configured_secret_rejects_bad_callbacks(env, mutate):
    _secret(env, SECRET)
    body = _delivery()
    headers = _sign(body)
    if mutate == "bad_sig":
        headers["x-sinch-webhook-signature"] = "AAAA"
    elif mutate == "wrong_secret":
        headers = _sign(body, secret="other")
    elif mutate == "stale":
        headers = _sign(body, ts=str(int(time.time()) - 3600))
    elif mutate == "missing":
        headers = {}
    elif mutate == "tampered":
        body = body.replace("MSG1", "MSG2")
    r = mod.handler(_http(body, headers), None)
    assert r["statusCode"] == 401
    assert not env.table.update_item.called


def test_secret_unreadable_is_503_not_unverified(env):
    _secret(env, None)
    r = mod.handler(_http(_delivery()), None)
    assert r["statusCode"] == 503
    assert not env.table.update_item.called


def test_unverified_mode_still_applies_delivery_receipts_without_contact_writes(env, capsys):
    _secret(env, "")
    r = mod.handler(_http(_delivery("FAILED")), None)
    assert r["statusCode"] == 200
    kwargs = env.table.update_item.call_args.kwargs
    assert "attribute_exists(id)" in kwargs["ConditionExpression"]  # never creates rows
    assert not env.marker.called  # forged FAILED cannot mark a contact unreachable
    assert "UnverifiedCallback" in capsys.readouterr().out


@pytest.mark.parametrize("body", [INBOUND, json.dumps({"opt_in_notification": {}}),
                                  json.dumps({"opt_out_notification": {}})])
def test_unverified_mode_refuses_state_changing_event_types(env, body, capsys):
    _secret(env, "")
    r = mod.handler(_http(body), None)
    assert r["statusCode"] == 503
    mod._process_inbound.assert_not_called()
    assert not env.table.update_item.called
    assert "UnverifiedRefused" in capsys.readouterr().out


@pytest.mark.parametrize("flag", ["true", "1", "ON", "yes"])
def test_fail_closed_flag_refuses_everything_without_secret(env, monkeypatch, flag, capsys):
    _secret(env, "")
    monkeypatch.setenv("RCS_DLR_REQUIRE_SIGNATURE", flag)
    r = mod.handler(_http(_delivery()), None)
    assert r["statusCode"] == 503
    assert not env.table.update_item.called
    assert "UnverifiedRefused" in capsys.readouterr().out


def test_fail_closed_flag_does_not_affect_signed_callbacks(env, monkeypatch):
    _secret(env, SECRET)
    monkeypatch.setenv("RCS_DLR_REQUIRE_SIGNATURE", "true")
    body = _delivery()
    assert mod.handler(_http(body, _sign(body)), None)["statusCode"] == 200


def test_direct_invoke_and_health_probe_unchanged(env):
    _secret(env, SECRET)
    probe = {"requestContext": {"http": {"method": "GET"}}}
    assert mod.handler(probe, None)["statusCode"] == 200
    assert mod.handler({"body": _delivery()}, None)["statusCode"] == 200  # typed invoke
