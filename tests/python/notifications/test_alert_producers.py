"""Handler-level wiring: Plivo IVR producer and the notification-worker `alert` action.

Imports the real handlers with fake AWS credentials and a dead endpoint; every provider and
AWS call is replaced. whatsapp-calling, inbound-whatsapp, rcs-dlr and outbound-whatsapp
create AWS clients at import, so their wiring is covered by source-contract checks below.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
FUNCS = ROOT / "amplify" / "functions" / "messaging"


def _load(name: str, rel: str):
    spec = importlib.util.spec_from_file_location(name, FUNCS / rel)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def plivo(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_PRODUCER_ENABLED", "true")
    return _load("plivo_answer_under_test", "plivo-answer/handler.py")


def _capture(monkeypatch):
    from lambda_utils.notifications import alerts
    calls = []
    monkeypatch.setattr(alerts, "request_alert",
                        lambda *a, **k: calls.append((a, k)) or {"queued": True, "reason": "q"})
    return calls


def test_plivo_inbound_call_queues_one_inbound_alert(plivo, monkeypatch):
    calls = _capture(monkeypatch)
    plivo._send_post_call_sms("+919812345678", "uuid-1", "req", "inbound")
    (args, kwargs), = calls
    assert args[0] == "INBOUND_CONTACT" and args[1] == "+919812345678"
    assert kwargs["source"] == "plivo_call" and kwargs["source_event_id"] == "uuid-1"


@pytest.mark.parametrize("direction", ["outbound", "outbound-api", "", "weird"])
def test_plivo_non_inbound_calls_do_not_alert(plivo, monkeypatch, direction):
    calls = _capture(monkeypatch)
    plivo._send_post_call_sms("+919812345678", "uuid-1", "req", direction)
    assert calls == []


def test_plivo_hangup_route_wires_direction_and_dedups(plivo, monkeypatch):
    calls = _capture(monkeypatch)
    seen = set()
    monkeypatch.setattr(plivo, "_claim_once",
                        lambda cid, sfx: not (cid in seen or seen.add(cid)))
    monkeypatch.setattr(plivo, "_persist_cdr", lambda *a, **k: True)
    from lambda_utils.notifications import events
    monkeypatch.setattr(events, "is_business_number", lambda p: False)
    params = {"CallUUID": "uuid-9", "Direction": "inbound", "From": "919812345678",
              "To": "918031830030", "CallStatus": "completed"}
    plivo._route_hangup(params, "req")
    plivo._route_hangup(params, "req")           # Plivo redelivery
    assert len(calls) == 1
    assert calls[0][1]["source_event_id"] == "uuid-9"


def test_plivo_retired_sms_settings_are_gone():
    src = (FUNCS / "plivo-answer" / "handler.py").read_text()
    for name in ("IVR_SMS_BODY =", "DLT_TEMPLATE_KEY =", "POST_CALL_SMS_ENABLED =",
                 "SMS_FUNCTION =", "wecare-sms-aws"):
        assert name not in src


def test_worker_alert_action_routes_to_process_alert(monkeypatch):
    worker = _load("notification_worker_under_test", "notification-worker/handler.py")
    from lambda_utils.notifications import alerts
    seen = []
    monkeypatch.setattr(alerts, "process_alert",
                        lambda alert, request_id="": seen.append(alert) or {"status": "processed"})
    out = worker.handler({"action": "alert", "alert": {"intent": "INBOUND_CONTACT"}}, None)
    assert out["statusCode"] == 200 and seen == [{"intent": "INBOUND_CONTACT"}]
    assert worker.handler({"action": "alert"}, None)["statusCode"] == 400


def test_worker_alert_retryable_propagates_for_lambda_retry(monkeypatch):
    worker = _load("notification_worker_under_test2", "notification-worker/handler.py")
    from lambda_utils.notifications import alerts

    def boom(alert, request_id=""):
        raise alerts.AlertRetryable("throttled")
    monkeypatch.setattr(alerts, "process_alert", boom)
    with pytest.raises(alerts.AlertRetryable):
        worker.handler({"action": "alert", "alert": {}}, None)


# ── source contracts for handlers that cannot be imported offline ────────────


@pytest.mark.parametrize("rel,needles", [
    ("whatsapp-calling/handler.py",
     ["if call.get('direction') == 'USER_INITIATED' and from_number and call_id:",
      "source=notif_alerts.SOURCE_WHATSAPP_CALL", "source_event_id=call_id"]),
    ("inbound-whatsapp-handler/handler.py",
     ["_notif_alerts.qualifies_whatsapp_message(msg_type, message)",
      "source=_notif_alerts.SOURCE_WHATSAPP_MESSAGE",
      "source_event_id=whatsapp_message_id or ''"]),
    ("rcs-dlr/handler.py",
     ["_notif_alerts.qualifies_rcs_inbound(inbound_msg)",
      "source=_notif_alerts.SOURCE_RCS_INBOUND, source_event_id=stable_id"]),
    ("outbound-whatsapp/handler.py",
     ["return _queue_wa_update_alert(_handle_order_status_send(",
      "return _queue_wa_update_alert(_handle_live_send(",
      "notification_intent=str(body.get('notificationIntent') or '')",
      "source=notif_alerts.SOURCE_WHATSAPP_UPDATE, source_event_id=wamid"]),
])
def test_producer_wiring(rel, needles):
    src = (FUNCS / rel).read_text()
    for needle in needles:
        assert needle in src, needle


def test_inbound_alert_runs_after_message_dedup():
    src = (FUNCS / "inbound-whatsapp-handler" / "handler.py").read_text()
    assert src.index("message_dedup.should_skip_duplicate(") < src.index(
        "_notif_alerts.qualifies_whatsapp_message(")


def test_whatsapp_call_alert_runs_after_call_event_claim():
    src = (FUNCS / "whatsapp-calling" / "handler.py").read_text()
    assert src.index("f'call:{call_id}:{event_type}'") < src.index(
        "_queue_call_alert(from_number, call_id, request_id)")


def test_no_wdbeep_left_in_runtime_or_ui():
    hits = []
    for base in ("amplify", "src", "scripts", "config"):
        for path in (ROOT / base).rglob("*"):
            if path.is_file() and path.suffix in {".py", ".ts", ".tsx", ".json", ".yml"} \
                    and "node_modules" not in path.parts:
                if "WDBEEP" in path.read_text(errors="ignore").replace("WDBEEP-era", ""):
                    hits.append(str(path.relative_to(ROOT)))
    hits = [h for h in hits if not h.startswith("tests/")]
    assert hits == []


def test_proposed_rcs_successors_change_only_media_and_postback():
    for name in ("wecareivralert", "smsalert"):
        live = json.loads((ROOT / "rcs/templates/source" / f"{name}.json").read_text())
        prop = json.loads((ROOT / "rcs/templates/proposed" / f"{name}_v2.json").read_text())
        a = live["component"]["richCard"]["standaloneCard"]
        b = prop["component"]["richCard"]["standaloneCard"]
        assert a["cardOrientation"] == b["cardOrientation"] == "VERTICAL"
        ca, cb = a["cardContent"], b["cardContent"]
        assert ca["title"] == cb["title"] and ca["description"] == cb["description"]
        assert cb["media"]["height"] == "SHORT"
        assert cb["media"]["contentInfo"]["fileUrl"].endswith(
            "/secure/d/public/whatsapp/wa-tpl/rcs-header.png")
        for sa, sb in zip(ca["suggestions"], cb["suggestions"]):
            assert sa["action"]["text"] == sb["action"]["text"]
            assert sa["action"]["openUrlAction"] == sb["action"]["openUrlAction"]
            assert sb["action"]["postbackData"] == f"{name}_v2"
        assert json.loads(prop["createTemplateInvoke"]["text"]) == prop["component"]

def test_no_unverified_sip_alert():
    src = (FUNCS / "whatsapp-calling" / "handler.py").read_text()
    sip = src[src.index("def _handle_post_call_sip("):src.index("def _terminate_call(")]
    assert "_queue_call_alert(" not in sip

def test_unsigned_completed_plivo_answer_cannot_alert(plivo, monkeypatch):
    calls = _capture(monkeypatch)
    params = {"CallUUID": "uuid-9", "Direction": "inbound", "From": PHONE_FOR_TEST,
              "CallStatus": "completed"}
    out = plivo._route_answer(params, "req", plivo.TRUST_TOKEN)
    assert out["statusCode"] == 202
    assert not calls

PHONE_FOR_TEST = "+919812345678"
