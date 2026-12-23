"""Offline tests for the travel-share Lambda (WhatsApp share of a flight search).
AWS is fully mocked. Plain unittest so scripts/check_travel_share_contracts.py can run it without pytest."""
import base64
import datetime as dt
import importlib.util
import io
import json
import logging
import os
import pathlib
import sys
import types
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]
PHONE = "+919876543210"
CLIENT = "4avmt9n4gpmkvkdk88qbtit33o"
POOL = "us-east-1_46ULYuukt"


class ConditionalFailure(Exception):
    response = {"Error": {"Code": "ConditionalCheckFailedException"}}


class FakeDynamo:
    def __init__(self):
        self.counters, self.records, self.fail_counters = {}, {}, False

    def update_item(self, TableName, Key, **kw):
        key = Key["id"]["S"]
        if TableName.endswith("RateLimitTable"):
            if self.fail_counters:
                raise RuntimeError("throttled")
            self.counters[key] = self.counters.get(key, 0) + 1
            return {"Attributes": {"messageCount": {"N": str(self.counters[key])}}}
        self.records[key]["status"] = kw["ExpressionAttributeValues"][":s"]["S"]
        return {}

    def put_item(self, TableName, Item, **kw):
        key = Item["id"]["S"]
        if key in self.records and self.records[key]["status"] != "failed":
            raise ConditionalFailure()
        self.records[key] = {k: (v.get("S") if "S" in v else v) for k, v in Item.items()}
        return {}

    def delete_item(self, TableName, Key):
        self.records.pop(Key["id"]["S"], None)
        return {}


class FakeCognito:
    def __init__(self):
        self.phone, self.error = PHONE, None

    def get_user(self, AccessToken):
        if self.error:
            raise self.error
        return {"UserAttributes": [{"Name": "phone_number", "Value": self.phone}]}


class FakeLambda:
    def __init__(self):
        self.calls, self.status = [], 200

    def invoke(self, FunctionName, InvocationType, Payload):
        self.calls.append((FunctionName, json.loads(Payload)))
        return {"Payload": io.BytesIO(json.dumps({"statusCode": self.status}).encode())}


def token(iss=None, client=CLIENT, use="access"):
    def part(obj):
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")
    claims = {"iss": iss or f"https://cognito-idp.us-east-1.amazonaws.com/{POOL}", "client_id": client,
              "token_use": use}
    return f"{part({'alg': 'RS256'})}.{part(claims)}.{part('signature-bytes')}"


def search(**extra):
    day = (dt.date.today() + dt.timedelta(days=30)).isoformat()
    back = (dt.date.today() + dt.timedelta(days=37)).isoformat()
    body = {"trip": "return", "legs": [{"from": "DEL", "to": "BOM", "date": day}], "returnDate": back,
            "adults": 2, "children": 1, "infants": 0, "infantSeats": 0, "cabin": "ECONOMY",
            "consentVersion": "TRAVEL-SHARE-WA-consent-v1", "whatsappConsent": True}
    body.update(extra)
    return body


def event(body=None, path="/travel/share", method="POST", bearer=None, headers=None, raw=None):
    h = {"sec-fetch-site": "same-origin", "content-type": "application/json"}
    if bearer is not False:
        h["authorization"] = "Bearer " + (bearer or token())
    h.update(headers or {})
    return {"rawPath": path, "headers": h,
            "requestContext": {"http": {"method": method, "sourceIp": "198.51.100.7"}},
            "body": raw if raw is not None else json.dumps(body if body is not None else search())}


class TravelShareTest(unittest.TestCase):
    def setUp(self):
        fake = types.ModuleType("boto3")
        fake.client = lambda *a, **k: object()
        patcher = mock.patch.dict(sys.modules, {"boto3": fake})
        patcher.start()
        self.addCleanup(patcher.stop)
        env = mock.patch.dict(os.environ, {"TRAVEL_SHARE_ENABLED": "true", "TRAVEL_SHARE_TEMPLATE": "owner_tpl_x"})
        env.start()
        self.addCleanup(env.stop)
        quiet = mock.patch("sys.stdout", new_callable=io.StringIO)  # EMF metric lines go to stdout
        quiet.start()
        self.addCleanup(quiet.stop)
        spec = importlib.util.spec_from_file_location("travel_share_under_test",
                                                      ROOT / "amplify/functions/core/travel-share/handler.py")
        self.h = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.h)
        self.ddb, self.cog, self.lam = FakeDynamo(), FakeCognito(), FakeLambda()
        self.h._ddb, self.h._cognito, self.h._lambda = self.ddb, self.cog, self.lam

    def call(self, ev):
        out = self.h.handler(ev, None)
        return out["statusCode"], json.loads(out["body"]) if out["body"] else {}

    # ---- flag and configuration
    def test_unset_flag_is_on_when_template_configured(self):
        with mock.patch.dict(os.environ):
            os.environ.pop("TRAVEL_SHARE_ENABLED")
            self.assertTrue(self.call(event(path="/travel/share/status", method="GET"))[1]["enabled"])
    def test_explicit_false_is_the_kill_switch_and_post_is_404_without_reading_anything(self):
        with mock.patch.dict(os.environ):
            os.environ["TRAVEL_SHARE_ENABLED"] = "false"
            self.assertEqual(self.call(event(path="/travel/share/status", method="GET")),
                             (200, {"enabled": False, "crm": False, "consentVersion": "TRAVEL-SHARE-WA-consent-v1"}))
            self.assertEqual(self.call(event(raw="not json")), (404, {"error": "disabled"}))
        self.assertEqual(self.lam.calls, [])

    def test_flag_on_without_template_still_reports_disabled(self):
        with mock.patch.dict(os.environ):
            os.environ["TRAVEL_SHARE_TEMPLATE"] = ""
            os.environ.pop("TRAVEL_SHARE_ENABLED", None)
            self.assertFalse(self.call(event(path="/travel/share/status", method="GET"))[1]["enabled"])
            self.assertEqual(self.call(event())[0], 404)

    def test_status_when_enabled_never_offers_crm(self):
        status, body = self.call(event(path="/travel/share/status", method="GET"))
        self.assertEqual((status, body["enabled"], body["crm"]), (200, True, False))

    def test_origin_check(self):
        self.assertEqual(self.call(event(headers={"sec-fetch-site": "cross-site"}))[0], 403)
        self.assertEqual(self.call(event(headers={"origin": "https://evil.example"}))[0], 403)
        self.assertEqual(self.call(event(headers={"origin": "https://wecare.digital", "sec-fetch-site": "none"}))[0], 200)

    # ---- validation
    def test_body_rules(self):
        self.assertEqual(self.call(event(raw="x" * 3000))[0], 413)
        self.assertEqual(self.call(event(headers={"content-type": "text/plain"}))[0], 400)
        self.assertEqual(self.call(event(raw="{bad"))[0], 400)
        self.assertEqual(self.call(event(raw="[]"))[0], 400)

    def test_typed_phone_prices_and_free_text_are_refused(self):
        for extra in ({"phone": "+919000000000"}, {"price": 100}, {"note": "hello"}, {"summary": "x"}):
            self.assertEqual(self.call(event(search(**extra)))[0], 400, extra)
        self.assertEqual(self.call(event(search(legs=[{"from": "Delhi", "to": "BOM", "date": "2999-01-01"}])))[0], 400)
        self.assertEqual(self.call(event(search(legs=[{"from": "DEL", "to": "BOM", "date": "2999-01-01", "label": "x"}])))[0], 400)
        self.assertEqual(self.lam.calls, [])

    def test_search_rules(self):
        h = self.h
        bad = [dict(cabin="LUXURY"), dict(adults=0, children=0), dict(adults=10), dict(adults=True),
               dict(adults=1, infants=2), dict(trip="x"), dict(returnDate=None),
               dict(legs=[{"from": "DEL", "to": "DEL", "date": search()["legs"][0]["date"]}]),
               dict(legs=[{"from": "DEL", "to": "BOM", "date": "2020-01-01"}]),
               dict(legs=[{"from": "DEL", "to": "BOM", "date": "2999-01-01"}]),
               dict(legs=[{"from": "DEL", "to": "BOM", "date": "2027-02-30"}])]
        for patch in bad:
            with self.assertRaises(h.BadRequest, msg=str(patch)):
                h.validate_search({**search(), **patch})
        with self.assertRaises(h.BadRequest):
            h.validate_search({**search(), "trip": "oneway"})  # returnDate on a one-way
        with self.assertRaises(h.BadRequest):
            h.validate_search({**search(), "returnDate": "1999-01-01"})

    def test_city_codes_stay_upper_case_in_token(self):
        s = self.h.validate_search({"trip": "oneway", "adults": 1, "legs": [{"from": "DEL", "to": "BOM", "date": "2027-01-28"}]},
                                   dt.date(2027, 1, 1))
        self.assertEqual(s["token"], "o~DEL-BOM-20270128~1.0.0.0~E")
        self.assertEqual(s["route"], "DEL to BOM")

    def test_airport_marker_never_makes_origin_equal_destination_valid(self):
        with self.assertRaises(self.h.BadRequest):
            self.h.validate_search({"trip": "oneway", "adults": 1, "legs": [{"from": "LON+", "to": "LON", "date": "2027-01-28"}]},
                                   dt.date(2027, 1, 1))

    def test_summary_text_and_token(self):
        h = self.h
        today = dt.date(2027, 1, 1)
        s = h.validate_search({**search(), "legs": [{"from": "del+", "to": "bom", "date": "2027-01-28"}],
                               "returnDate": "2027-02-04"}, today)
        self.assertEqual(s["route"], "DEL to BOM")
        self.assertEqual(s["dates"], "28 Jan 2027, return 4 Feb 2027")
        self.assertEqual(s["travellers"], "2 adults, 1 child")
        self.assertEqual(s["cabin"], "Economy")
        # "del+" picked one airport: the token writes it lowercase so the link reopens that airport.
        self.assertEqual(s["token"], "r~del-BOM-20270128_BOM-del-20270204~2.1.0.0~E")
        multi = h.validate_search({"trip": "multi", "adults": 1, "cabin": "BUSINESS", "legs": [
            {"from": "DEL", "to": "BOM", "date": "2027-01-28"}, {"from": "BOM", "to": "GOI", "date": "2027-02-01"}]}, today)
        self.assertEqual(multi["route"], "DEL to BOM then BOM to GOI")
        self.assertEqual(multi["dates"], "28 Jan 2027, 1 Feb 2027")
        for value in multi.values():
            self.assertNotRegex(value, r"[\n\t]| {4}")

    # ---- consent
    def test_consent_must_match_version_and_be_ticked(self):
        for patch in ({"consentVersion": "old"}, {"whatsappConsent": False}, {"whatsappConsent": "true"}):
            self.assertEqual(self.call(event(search(**patch))), (400, {"error": "consent_required"}))
        del_body = search()
        del del_body["consentVersion"]
        self.assertEqual(self.call(event(del_body))[0], 400)

    def test_crm_consent_is_refused_until_the_lead_path_exists(self):
        self.assertEqual(self.call(event(search(crmConsent=True, crmConsentVersion="TRAVEL-SHARE-CRM-consent-v1"))),
                         (400, {"error": "crm_not_enabled"}))
        self.assertEqual(self.lam.calls, [])

    # ---- verification
    def test_no_or_bad_token_sends_nothing(self):
        for ev in (event(bearer=False), event(bearer="junk"), event(bearer=token(iss="https://cognito-idp.us-east-1.amazonaws.com/us-east-1_staff")),
                   event(bearer=token(client="staffclient")), event(bearer=token(use="id"))):
            self.assertEqual(self.call(ev), (401, {"error": "verification_required"}))
        self.cog.error = RuntimeError("NotAuthorizedException")
        self.assertEqual(self.call(event())[0], 401)
        self.cog.error, self.cog.phone = None, "not a phone"
        self.assertEqual(self.call(event())[0], 401)
        self.assertEqual(self.lam.calls, [])
        self.assertEqual(self.ddb.records, {})

    # ---- send
    def test_happy_path_sends_to_the_verified_phone_only(self):
        status, body = self.call(event())
        self.assertEqual((status, body), (200, {"status": "sent"}))
        name, sent = self.lam.calls[0]
        self.assertEqual(name, "wecare-whatsapp-business-api:live")
        self.assertNotIn("requestContext", sent)  # internal invoke shape
        self.assertEqual(sent["path"], "/wa-business/messages/send/template")
        payload = json.loads(sent["body"])
        self.assertEqual((payload["to"], payload["templateName"], payload["language"], payload["phoneId"]),
                         (PHONE, "owner_tpl_x", "en", "1016149501586345"))
        body_params = [p["text"] for p in payload["components"][0]["parameters"]]
        self.assertEqual(body_params[0], "DEL to BOM")
        self.assertEqual(payload["components"][1]["sub_type"], "url")
        self.assertRegex(payload["components"][1]["parameters"][0]["text"], r"^r~DEL-BOM-\d{8}_BOM-DEL-\d{8}~2\.1\.0\.0~E$")
        self.assertNotRegex(json.dumps(payload).lower(), r"price|fare|inr|₹|\$")
        record = next(iter(self.ddb.records.values()))
        self.assertEqual(record["status"], "sent")
        self.assertEqual(record["consentText"], self.h.WA_CONSENT_TEXT)  # server's text, verbatim
        self.assertEqual(record["consentVersion"], "TRAVEL-SHARE-WA-consent-v1")
        self.assertNotIn(PHONE, json.dumps(record))
        self.assertEqual(record["crmConsent"], {"BOOL": False})

    def test_double_click_sends_once(self):
        self.assertEqual(self.call(event())[1], {"status": "sent"})
        self.assertEqual(self.call(event())[1], {"status": "already_sent"})
        self.assertEqual(len(self.lam.calls), 1)

    def test_failed_send_is_502_and_can_be_retried(self):
        self.lam.status = 500
        self.assertEqual(self.call(event()), (502, {"error": "send_failed"}))
        self.assertEqual(next(iter(self.ddb.records.values()))["status"], "failed")
        self.lam.status = 200
        self.assertEqual(self.call(event())[1], {"status": "sent"})
        self.assertEqual(len(self.lam.calls), 2)

    # ---- caps (decision D)
    def test_phone_cap_is_two_per_day_and_releases_the_claim(self):
        def other(i):  # a different search each time so idempotency does not answer first
            return event(search(adults=i))
        self.assertEqual(self.call(other(1))[0], 200)
        self.assertEqual(self.call(other(2))[0], 200)
        status, body = self.call(other(3))
        self.assertEqual((status, body["error"]), (429, "daily_cap_exceeded"))
        self.assertEqual(len(self.lam.calls), 2)
        self.assertEqual(len(self.ddb.records), 2)  # the refused request left no claim

    def test_ip_cap_is_three_and_global_cap_is_300(self):
        h = self.h
        now = 1_800_000_000
        for i in range(3):
            h.enforce_caps("203.0.113.1", f"p{i}", now)
        with self.assertRaises(h.CapExceeded):
            h.enforce_caps("203.0.113.1", "p9", now)
        self.assertEqual(self.ddb.counters[f"travel-share:global:{dt.datetime.fromtimestamp(now, dt.timezone.utc):%Y%m%d}"], 3)
        with mock.patch.dict(os.environ, {"TRAVEL_SHARE_IP_DAILY_CAP": "1000", "TRAVEL_SHARE_PHONE_DAILY_CAP": "1000"}):
            self.ddb.counters.clear()
            for i in range(300):
                h.enforce_caps(f"10.0.{i // 250}.{i % 250}", f"q{i}", now)
            with self.assertRaises(h.CapExceeded):
                h.enforce_caps("10.9.9.9", "q-last", now)

    def test_caps_fail_closed_when_the_store_errors(self):
        self.ddb.fail_counters = True
        self.assertEqual(self.call(event()), (503, {"error": "cap_unavailable"}))
        self.assertEqual(self.lam.calls, [])
        self.assertEqual(self.ddb.records, {})

    def test_zero_or_bad_cap_env_means_default_not_unlimited(self):
        with mock.patch.dict(os.environ, {"TRAVEL_SHARE_PHONE_DAILY_CAP": "0", "TRAVEL_SHARE_IP_DAILY_CAP": "x"}):
            self.assertEqual(self.h._cap("TRAVEL_SHARE_PHONE_DAILY_CAP", 2), 2)
            self.assertEqual(self.h._cap("TRAVEL_SHARE_IP_DAILY_CAP", 3), 3)

    # ---- privacy of logs
    def test_logs_and_metrics_hold_no_phone_token_or_summary(self):
        stream = io.StringIO()
        handler = logging.StreamHandler(stream)
        self.h.logger.addHandler(handler)
        self.addCleanup(self.h.logger.removeHandler, handler)
        bearer = token()
        with mock.patch("sys.stdout", new_callable=io.StringIO) as out:
            self.call(event(bearer=bearer))
            self.lam.status = 500
            self.call(event(search(adults=2), bearer=bearer))
            self.cog.error = RuntimeError(f"bad {PHONE}")
            self.call(event(bearer=bearer))
        logged = stream.getvalue() + out.getvalue()
        self.assertIn("travel_share_sent", logged)
        for secret in (PHONE, PHONE[3:], bearer, "DEL to BOM", "Economy", "198.51.100.7"):
            self.assertNotIn(secret, logged)


if __name__ == "__main__":
    unittest.main()

