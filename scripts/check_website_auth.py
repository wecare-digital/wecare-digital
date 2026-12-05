#!/usr/bin/env python3
"""Provider-free regression of the real website auth handler. Never send an OTP."""
import importlib.util
import json
from pathlib import Path
from urllib.parse import urlencode
import unittest

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify/functions/auth/website-auth/handler.py"
if not SOURCE.is_file():
    raise SystemExit("RED: website authentication backend is missing")
spec = importlib.util.spec_from_file_location("website_auth_under_test", SOURCE)
auth = importlib.util.module_from_spec(spec)
spec.loader.exec_module(auth)

class MemoryStore:
    """Model only the atomic storage boundary; route, state and validation are real."""
    def __init__(self):
        self.rows = {}
        self.counts = {}
    def read(self, key, now):
        row = self.rows.get(key)
        return dict(row) if row and row["expiresAt"] > now else None
    def save(self, key, row):
        assert key not in self.rows
        self.rows[key] = dict(row)
    def claim(self, key, csrf_hash, now):
        row = self.read(key, now)
        if not row or row["csrfHash"] != csrf_hash:
            return False
        del self.rows[key]
        return True
    def consume(self, axis, subject, limit, now):
        key = (axis, subject, now // 3600)
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key] <= limit

class Provider:
    def __init__(self):
        self.calls = []
        self.unknown = False
        self.correct = True
        self.cookies = ["wd_csid=" + "s" * 43 + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800"]
    def start(self, phone):
        self.calls.append(("start", phone))
        return {"ChallengeParameters": {"registered": "false"}} if self.unknown else {
            "ChallengeName": "CUSTOM_CHALLENGE", "Session": "synthetic-session"}
    def answer(self, phone, session, code):
        self.calls.append(("answer", phone, session, code))
        return {"AuthenticationResult": {"AccessToken": "synthetic", "RefreshToken": "synthetic"}} if self.correct else {
            "ChallengeName": "CUSTOM_CHALLENGE", "Session": "next-synthetic-session"}
    def registration(self, action, phone, event, code=""):
        self.calls.append(("registration", action, phone, code))
        if action == "verify":
            self.unknown = False
        return True
    def finish(self, result, event):
        self.calls.append(("finish", result["AccessToken"]))
        return self.cookies, "synthetic-session-csrf", 1900000000000

def event(path, method="GET", query="", form=None, cookie="", origin="https://wecare.digital"):
    return {"rawPath": path, "rawQueryString": query,
            "requestContext": {"http": {"method": method, "sourceIp": "192.0.2.1"}},
            "headers": {"origin": origin, "content-type": "application/x-www-form-urlencoded"},
            "cookies": [cookie] if cookie else [],
            "body": urlencode(form) if form is not None else ""}

def body(result):
    return json.loads(result["body"])

class WebsiteAuth(unittest.TestCase):
    def setUp(self):
        self.store, self.provider, self.now = MemoryStore(), Provider(), 1800000000
    def route(self, e):
        return auth.route(e, self.store, self.provider, self.now)
    def begin(self, target="/orders/"):
        result = self.route(event("/auth/state", query=urlencode({"return": target})))
        self.assertEqual(result["statusCode"], 200)
        self.assertEqual(result["headers"]["Cache-Control"], "no-store")
        self.assertEqual(result["headers"]["Pragma"], "no-cache")
        data = body(result)
        self.assertEqual(data["phase"], "phone")
        self.assertTrue(data["website"])
        self.assertTrue(data["csrf"])
        cookie = result["cookies"][0]
        for attr in ("Secure", "HttpOnly", "SameSite=Lax", "Path=/"):
            self.assertIn(attr, cookie)
        self.assertNotIn("Domain=", cookie)
        return data, cookie.split(";")[0]
    def post(self, step, cookie, origin="https://wecare.digital", **values):
        form = {"csrf": step["csrf"], "_flow": "website", "_return": step["returnPath"], **values}
        return self.route(event("/auth/step", "POST", form=form, cookie=cookie, origin=origin))
    def test_initialization_returns_exact_destination_without_otp(self):
        for target in ("/orders/", "/checkout/", "/vault/"):
            data, _ = self.begin(target)
            self.assertEqual(data["returnPath"], target)
        self.assertEqual(self.provider.calls, [])
    def test_tracking_and_retired_oauth_do_not_open_external_redirect(self):
        data, _ = self.begin("https://evil.invalid/")
        self.assertEqual(data["returnPath"], "/")
        result = self.route(event("/auth/state", query="return=%2Forders%2F&utm_source=qa"))
        self.assertEqual(body(result)["returnPath"], "/orders/")
        self.assertEqual(self.route(event("/auth/state", query="return=/orders/&return=/checkout/"))["statusCode"], 400)
        self.assertEqual(self.route(event("/auth/state", query="client_id=retired"))["statusCode"], 400)
        for path in ("/mcp", "/oauth/token", "/oauth/authorize"):
            self.assertEqual(self.route(event(path))["statusCode"], 404)
        self.assertEqual(self.provider.calls, [])
    def test_cross_origin_and_csrf_do_not_send(self):
        step, cookie = self.begin()
        self.assertEqual(self.post(step, cookie, origin="https://evil.invalid", country="+91", phone="9000000000")["statusCode"], 403)
        wrong = {**step, "csrf": "bad"}
        self.assertEqual(body(self.post(wrong, cookie, country="+91", phone="9000000000"))["redirect"], "/auth/?return=%2Forders%2F")
        self.assertEqual(self.provider.calls, [])
    def test_registered_success_and_single_use_csrf(self):
        step, cookie = self.begin("/checkout/")
        result = self.post(step, cookie, country="+91", phone="9000000000")
        code = body(result)
        self.assertEqual(code["phase"], "code")
        self.assertNotEqual(code["csrf"], step["csrf"])
        replay = self.post(step, cookie, country="+91", phone="9000000000")
        self.assertIn("redirect", body(replay))
        self.assertEqual(self.provider.calls, [("start", "+919000000000")])
        self.provider.correct = False
        retry = body(self.post(code, cookie, code="000000"))
        self.assertEqual(retry["phase"], "code")
        self.assertNotEqual(retry["csrf"], code["csrf"])
        self.provider.correct = True
        finish = self.post(retry, cookie, code="123456")
        self.assertEqual(body(finish)["redirect"], "/checkout/")
        self.assertTrue(any(x.startswith("wd_csid=") for x in finish["cookies"]))
        self.assertTrue(any(x.startswith("wc_customer_session_hint=") for x in finish["cookies"]))
        self.assertEqual(len([x for x in self.provider.calls if x[0] == "finish"]), 1)
        self.assertNotIn("AccessToken", finish["body"])
    def test_refresh_edit_resend_and_expired_state(self):
        step, cookie = self.begin()
        code = body(self.post(step, cookie, country="+91", phone="9000000000"))
        refreshed = body(self.route(event("/auth/state", query="return=/orders/", cookie=cookie)))
        self.assertEqual(refreshed["phase"], "code")
        self.assertNotEqual(refreshed["csrf"], code["csrf"])
        resent = body(self.post(refreshed, cookie, action="resend"))
        self.assertEqual(resent["phase"], "code")
        self.assertEqual(resent["outcome"], "code_sent")
        edited = body(self.post(resent, cookie, action="edit_phone"))
        self.assertEqual(edited["phase"], "phone")
        self.now += 601
        self.assertEqual(body(self.post(edited, cookie, country="+91", phone="9000000000"))["redirect"], "/auth/?return=%2Forders%2F")
        self.assertEqual(len(self.provider.calls), 2)
    def test_unknown_phone_registration_remains_verification_gated(self):
        step, cookie = self.begin("/vault/")
        self.provider.unknown = True
        registration = body(self.post(step, cookie, country="+91", phone="9000000000"))
        self.assertEqual(registration["phase"], "registration")
        code = body(self.post(registration, cookie, code="123456"))
        self.assertEqual(code["phase"], "code")
        self.assertFalse(any(x[0] == "finish" for x in self.provider.calls))
        self.assertEqual(body(self.post(code, cookie, code="123456"))["redirect"], "/vault/")
    def test_invalid_number_and_send_budget(self):
        step, cookie = self.begin()
        invalid = body(self.post(step, cookie, country="+91", phone="123"))
        self.assertEqual(invalid["phase"], "phone")
        self.assertEqual(self.provider.calls, [])
        for _ in range(5):
            step, cookie = self.begin()
            self.assertEqual(body(self.post(step, cookie, country="+91", phone="9000000000"))["phase"], "code")
        step, cookie = self.begin()
        refused = self.post(step, cookie, country="+91", phone="9000000000")
        self.assertEqual(refused["statusCode"], 429)
        self.assertEqual(len(self.provider.calls), 5)
    def test_bad_session_cookie_cannot_be_forwarded(self):
        for cookie in ("wd_csid=" + "s"*43 + "; Domain=wecare.digital; Path=/; HttpOnly; Secure; SameSite=Lax",
                       "wd_csid=short; Path=/; HttpOnly; Secure; SameSite=Lax",
                       "other=" + "s"*43 + "; Path=/; HttpOnly; Secure; SameSite=Lax"):
            step, token = self.begin()
            code = body(self.post(step, token, country="+91", phone="9000000000"))
            self.provider.cookies = [cookie]
            result = self.post(code, token, code="123456")
            self.assertEqual(result["statusCode"], 503)
            self.assertNotIn("cookies", result)
    def test_return_binding_and_wrong_method(self):
        step, cookie = self.begin("/orders/")
        result = self.post(step, cookie, _return="/checkout/", country="+91", phone="9000000000")
        self.assertEqual(result["statusCode"], 400)
        self.assertEqual(self.provider.calls, [])
        self.assertEqual(self.route(event("/auth/step"))["statusCode"], 405)

if __name__ == "__main__":
    unittest.main(verbosity=2)
