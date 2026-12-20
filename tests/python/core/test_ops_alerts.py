import importlib.util
import json
import pathlib
import unittest
from unittest import mock

PATH = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/ops-alerts/handler.py"
spec = importlib.util.spec_from_file_location("ops_alerts_handler", PATH)
ops = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ops)

ALARM = {"AlarmName": "wecare-checkout-errors", "NewStateValue": "ALARM",
         "NewStateReason": "Threshold Crossed:\n 1 datapoint was greater", "StateChangeTime": "2026-12-19T10:15:30.000+0000"}


def sns(message, subject=None):
    return {"Records": [{"Sns": {"Message": message if isinstance(message, str) else json.dumps(message), "Subject": subject}}]}


class FakeLambda:
    def __init__(self, status=200, error=None, body=None):
        self.calls, self.status, self.error, self.body = [], status, error, body

    def invoke(self, **kw):
        self.calls.append(kw)
        payload = mock.Mock()
        payload.read.return_value = json.dumps({"statusCode": self.status, **({"body": json.dumps(self.body)} if self.body is not None else {})}).encode()
        out = {"Payload": payload}
        if self.error:
            out["FunctionError"] = "Unhandled"
        return out


class OpsAlertsTest(unittest.TestCase):
    def run_handler(self, event, fake, to="+919330994400"):
        with mock.patch.dict("os.environ", {"OPS_ALERT_TO": to}), mock.patch.object(ops, "_client", return_value=fake):
            return ops.handler(event)

    def body(self, fake):
        return json.loads(json.loads(fake.calls[0]["Payload"])["body"])

    def test_alarm_becomes_four_single_line_params(self):
        fake = FakeLambda()
        self.run_handler(sns(ALARM), fake)
        body = self.body(fake)
        self.assertEqual(body["templateName"], "wecare_ops_alert_v1")
        self.assertEqual(body["to"], "+919330994400")
        texts = [p["text"] for p in body["components"][0]["parameters"]]
        self.assertEqual(len(texts), 4)
        self.assertEqual(texts[0], "wecare-checkout-errors")
        self.assertEqual(texts[1], "ALARM")
        self.assertEqual(texts[3], "2026-12-19 10:15")
        self.assertTrue(all("\n" not in t and "  " not in t for t in texts))
        self.assertEqual(fake.calls[0]["FunctionName"], "wecare-whatsapp-business-api:live")

    def test_long_values_are_truncated(self):
        fake = FakeLambda()
        self.run_handler(sns({**ALARM, "NewStateReason": "x" * 900}), fake)
        self.assertLessEqual(len(self.body(fake)["components"][0]["parameters"][2]["text"]), 200)

    def test_non_alarm_message_is_still_forwarded(self):
        fake = FakeLambda()
        self.run_handler(sns("GuardDuty finding: something happened", subject="Security finding"), fake)
        texts = [p["text"] for p in self.body(fake)["components"][0]["parameters"]]
        self.assertEqual(texts[0], "Security finding")
        self.assertEqual(texts[1], "NOTICE")

    def test_heartbeat(self):
        fake = FakeLambda()
        self.run_handler({"heartbeat": True}, fake)
        self.assertEqual(self.body(fake)["components"][0]["parameters"][0]["text"], "alerts heartbeat")

    def test_transient_failure_raises_so_sns_retries(self):
        meta = lambda **e: {"error": {"error": {"type": "OAuthException", **e}}}  # noqa: E731  (the sender wraps Meta's envelope and returns HTTP 400)
        for fake in (FakeLambda(status=500), FakeLambda(status=429), FakeLambda(status=408), FakeLambda(error=True),
                     FakeLambda(status=400), FakeLambda(status=400, body=meta(code=2, message="temporarily unavailable")),
                     FakeLambda(status=400, body=meta(code=131016)), FakeLambda(status=400, body=meta(code=131000, message="Something went wrong")), FakeLambda(status=400, body=meta(code=80007)),
                     FakeLambda(status=400, body=meta(code=999, is_transient=True)), FakeLambda(status=400, body="not an envelope"),
                     FakeLambda(status=400, body={"error": {"message": "bad gateway", "code": 502}})):
            with self.assertRaises(ops.SendFailed):
                self.run_handler(sns(ALARM), fake)
    def test_permanent_refusal_on_sns_alert_does_not_raise_and_logs_structured_error(self):
        fake = FakeLambda(status=400, body={"error": {"error": {"message": "(#100) Invalid parameter", "type": "OAuthException", "code": 100}}})
        with self.assertLogs(ops.LOG, level="ERROR") as logs:
            result = self.run_handler(sns(ALARM), fake)
        self.assertEqual(result, {"sent": 0, "refused": 1})
        line = json.loads(next(l.getMessage() for l in logs.records if "ops_alert_send_refused" in l.getMessage()))
        self.assertEqual(line, {"event": "ops_alert_send_refused", "sender_status": 400, "function_error": False, "permanent": True})
        self.assertNotIn("9330994400", "\n".join(r.getMessage() for r in logs.records))
    def test_permanent_refusal_on_heartbeat_still_raises(self):
        with self.assertRaises(ops.SendFailed):
            self.run_handler({"heartbeat": True}, FakeLambda(status=400, body={"error": {"error": {"type": "OAuthException", "code": 100}}}))
    def test_permanent_six_digit_whatsapp_code_is_not_retried(self):
        body = {"error": {"error": {"type": "OAuthException", "code": 131030}}}
        self.assertEqual(self.run_handler(sns(ALARM), FakeLambda(status=400, body=body)), {"sent": 0, "refused": 1})
    def test_sender_validation_error_is_permanent(self):
        self.assertEqual(self.run_handler(sns(ALARM), FakeLambda(status=400, body={"error": "to is required"})),
                         {"sent": 0, "refused": 1})
    def test_mixed_batch_transient_still_raises(self):
        event = {"Records": sns(ALARM)["Records"] * 2}
        fakes = [FakeLambda(status=400, body={"error": {"error": {"type": "OAuthException", "code": 100}}}), FakeLambda(status=503)]
        class Seq:
            calls = []
            def invoke(self, **kw):
                return fakes.pop(0).invoke(**kw)
        with self.assertRaises(ops.SendFailed):
            self.run_handler(event, Seq())
    def test_sender_phone_defaults_to_waba1_and_is_selectable(self):
        fake = FakeLambda()
        self.run_handler(sns(ALARM), fake)
        self.assertEqual(self.body(fake)["phoneId"], "1016149501586345")
        fake = FakeLambda()
        with mock.patch.dict("os.environ", {"OPS_ALERT_PHONE_ID": "1055232054343117"}):
            self.run_handler(sns(ALARM), fake)
        self.assertEqual(self.body(fake)["phoneId"], "1055232054343117")
    def test_bad_phone_id_raises_and_sends_nothing(self):
        fake = FakeLambda()
        with mock.patch.dict("os.environ", {"OPS_ALERT_PHONE_ID": "abc; drop"}):
            with self.assertRaises(ops.SendFailed):
                self.run_handler(sns(ALARM), fake)
        self.assertEqual(fake.calls, [])

    def test_unconfigured_recipient_raises_and_sends_nothing(self):
        fake = FakeLambda()
        for to in ("", "9330994400"):
            with self.assertRaises(ops.SendFailed):
                self.run_handler(sns(ALARM), fake, to=to)
        self.assertEqual(fake.calls, [])

    def test_phone_never_in_handler_source_logs(self):
        self.assertNotIn("9330994400", PATH.read_text())


if __name__ == "__main__":
    unittest.main()
