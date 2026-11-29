#!/usr/bin/env python3
"""Focused no-network checks for the staged service alert integration."""
import copy
import io
import json
import os
from pathlib import Path
import sys
import time
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "amplify/functions/shared"))
from lambda_utils.notifications import service_alerts as a, service_alert_transport as t
from lambda_utils.notifications import keys
from lambda_utils.identity import consent

PHONE = "+919876543210"
NOW = int(time.time())
FLAGS = {a.FLAG: "true", "NOTIF_SINCH_SERVICE_ALERTS_CUTOVER": str(NOW-100),
         "NOTIF_SINCH_RCS_HEADER_APPROVED": "true", "SINCH_RCS_ENABLED": "true"}

def contact():
    return {"consentLedger": [
        consent.build_record(channel=c, state="OPTED_IN", source="WEB_FORM",
                             purpose="SERVICE", at=NOW-10, reference="test")
        for c in ("SMS", "RCS")
    ]}

def card(pair):
    return {"name": pair.rcs_name, "status": "approved", "type": "rich_card",
            "component": {"richCard": {"standaloneCard": {
                "cardOrientation": "VERTICAL", "cardContent": {
                    "title": pair.rcs_title, "description": pair.rcs_description,
                    "media": {"height": "SHORT", "contentInfo": {
                        "fileUrl": a.HEADER_URL, "forceRefresh": False}},
                    "suggestions": [{"action": {"text": pair.rcs_button,
                        "postbackData": pair.rcs_name,
                        "openUrlAction": {"url": pair.rcs_url, "application": "BROWSER"}}}]
                }
            }}}}

def reply(code, body):
    return {"Payload": io.BytesIO(json.dumps({"statusCode": code,
                                             "body": json.dumps(body)}).encode())}

class ServiceAlertsTest(unittest.TestCase):
    def test_templates_and_newlines(self):
        for name in a.INCOMING_EVENTS:
            self.assertIs(a.template_for(name), a.INCOMING)
        self.assertIs(a.template_for(a.OUTGOING_EVENT), a.OUTGOING)
        self.assertEqual(a.OUTGOING.sms_body.count("\n"), 3)
        self.assertTrue(a.OUTGOING.sms_body.endswith("\n \n \nWECARE.DIGITAL"))
        self.assertTrue(a.OUTGOING.rcs_description.endswith("\n\nWECARE.DIGITAL"))
        self.assertEqual(a.INCOMING.sms_id, "1777179463224608235")
        self.assertEqual(a.OUTGOING.sms_id, "1777179461096551225")
        self.assertNotIn(a.HEADER_URL, a.OUTGOING.sms_body)
        config = {"senderId": a.SENDER, "entityId": a.ENTITY_ID, "templates": {
            "AlertWA": {"templateId": a.OUTGOING.sms_id, "body": a.OUTGOING.sms_body}}}
        self.assertIs(a.validate_dlt_config(config, "AlertWA"), a.OUTGOING)
        config["templates"]["AlertWA"]["body"] = a.OUTGOING.sms_body.replace("\n", "/n")
        with self.assertRaises(ValueError):
            a.validate_dlt_config(config, "AlertWA")

    def test_disabled_and_unconfirmed(self):
        args = dict(event_type=a.OUTGOING_EVENT, source_id="wamid.test", phone=PHONE,
                    occurred_at=NOW)
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(a.enqueue_verified_event(**args)["reason"], "feature_disabled")
        with patch.dict(os.environ, FLAGS, clear=True):
            self.assertEqual(a.enqueue_verified_event(**args)["reason"], "whatsapp_update_unconfirmed")
            self.assertEqual(a.enqueue_verified_event(**args, automated=True)["reason"], "suppressed")
        self.assertTrue(a.optout_text("STOP!"))
        self.assertFalse(a.valid_recipient("+12025550123"))

    def test_claim_namespace_and_cooldown(self):
        with patch.dict(os.environ, FLAGS, clear=True), \
             patch.object(a, "resolve_contact", return_value=contact()), \
             patch.object(a.store, "claim_event_and_publish", return_value={"claimed": True}) as publish:
            for _ in range(2):
                a.enqueue_verified_event(event_type="rcs_message_received",
                    source_id="same-provider-id", phone=PHONE, occurred_at=NOW)
            e1, d1 = publish.call_args_list[0].args
            e2, _ = publish.call_args_list[1].args
            self.assertEqual(e1.parent_claim_key, e2.parent_claim_key)
            self.assertEqual(keys.parent_of(e1.child_claim_key("rcs")), e1.parent_claim_key)
            self.assertEqual(set(d1), {"sms", "rcs"})
            self.assertFalse(d1["sms"].eligible)  # Contract unverified: never fall back.
            self.assertTrue(d1["rcs"].eligible)
            self.assertTrue(publish.call_args.kwargs["cooldown_key"])
            self.assertEqual(publish.call_args.kwargs["cooldown_seconds"], 300)

    def test_consent_and_old_media_refused(self):
        approved = card(a.INCOMING)
        self.assertTrue(t.rcs_binding_matches(approved, a.INCOMING))
        old = copy.deepcopy(approved)
        old["component"]["richCard"]["standaloneCard"]["cardContent"]["media"]["contentInfo"]["fileUrl"] = "https://old.example/image.png"
        self.assertFalse(t.rcs_binding_matches(old, a.INCOMING))
        client = Mock()
        delivery = {"destination": PHONE, "templateName": a.INCOMING.rcs_name, "deliveryId": "test"}
        with patch.dict(os.environ, FLAGS, clear=True):
            self.assertEqual(t.send_rcs(delivery, client=client, contact_lookup=lambda _: {})[2], "CONSENT_REQUIRED")
            client.invoke.assert_not_called()
            client.invoke.return_value = reply(200, {"templates": [old]})
            self.assertEqual(t.send_rcs(delivery, client=client, contact_lookup=lambda _: contact())[2], "RCS_HEADER_OR_TEMPLATE_UNAPPROVED")
            self.assertEqual(client.invoke.call_count, 1)

    def test_approved_template_send_and_ambiguous_timeout(self):
        delivery = {"destination": PHONE, "templateName": a.OUTGOING.rcs_name, "deliveryId": "test"}
        with patch.dict(os.environ, FLAGS, clear=True):
            client = Mock()
            client.invoke.side_effect = [reply(200, {"templates": [card(a.OUTGOING)]}),
                                         reply(200, {"success": True, "messageId": "provider-id"})]
            self.assertEqual(t.send_rcs(delivery, client=client, contact_lookup=lambda _: contact()),
                             ("SENT", "provider-id", ""))
            payload = json.loads(client.invoke.call_args.kwargs["Payload"])
            send = json.loads(payload["body"])
            self.assertEqual(send["template"], "smsalert")
            self.assertNotIn("fallback", send)
            self.assertNotIn("card", send)
            client.reset_mock()
            client.invoke.side_effect = [reply(200, {"templates": [card(a.OUTGOING)]}), TimeoutError()]
            self.assertEqual(t.send_rcs(delivery, client=client, contact_lookup=lambda _: contact())[0], "RECONCILE")
            self.assertEqual(client.invoke.call_count, 2)
            self.assertEqual(t.send_sms(delivery)[2], "SINCH_SMS_CONTRACT_UNVERIFIED")

if __name__ == "__main__":
    unittest.main()
