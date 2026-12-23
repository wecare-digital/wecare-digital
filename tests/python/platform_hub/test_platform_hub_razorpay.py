import hashlib
import hmac

import pytest

import ph_razorpay as rz
from ph_core import HubError
from hub_fakes import FakeHttp


def pay(i, status="captured", amount=10000, refunded=0, attempt=None, at=1000, cur="INR", email=None):
    p = {"id": "pay_%s" % i, "status": status, "amount": amount, "amount_refunded": refunded, "currency": cur, "created_at": at,
         "notes": {"attemptId": attempt} if attempt else {}}
    if email:
        p["email_sha256"] = email
    return p


def test_webhook_signature():
    body, secret = b'{"event":"payment.captured"}', "whsec"
    sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    assert rz.verify_webhook_signature(body, sig, secret)
    assert not rz.verify_webhook_signature(body + b" ", sig, secret)
    assert not rz.verify_webhook_signature(body, "", secret) and not rz.verify_webhook_signature(body, sig, "")


def test_only_captured_net_of_refunds_counts_as_revenue():
    ps = [pay(1), pay(2, "authorized"), pay(3, "failed"), pay(4, amount=5000, refunded=5000), pay(5, amount=9000, refunded=1000), pay(6, cur="USD", amount=700)]
    assert rz.verified_revenue(ps) == {"INR": 18000, "USD": 700}


def test_last_touch_attribution_ignores_future_touches_and_non_captured():
    touches = [{"key": "a1", "platform": "google_ads", "at": 100}, {"key": "a1", "platform": "meta_ads", "at": 500},
               {"key": "a1", "platform": "openai_ads", "at": 5000},  # after payment: ignored
               {"key": "a2", "platform": "openai_ads", "at": 10}]
    ps = [pay(1, attempt="a1", at=1000, email="e1"), pay(2, attempt="a2", at=1000, email="e2"), pay(3, "authorized", attempt="a2"), pay(4, attempt="zz", at=1000)]
    r = rz.attribute_payments(ps, touches)
    assert r["platforms"]["meta_ads"]["revenue"] == {"INR": 10000} and r["platforms"]["openai_ads"]["payments"] == 1
    assert "google_ads" not in r["platforms"] and r["unattributed"]["payments"] == 1


def test_roas_cac_same_currency_only():
    attr = {"platforms": {"meta_ads": {"payments": 3, "revenue": {"INR": 30000, "USD": 500}, "customers": 2}}}
    out = rz.roas_and_cac(attr, {"meta_ads": {"amount": 10000, "currency": "INR"}, "google_ads": {"amount": 0, "currency": "INR"}})
    assert out["meta_ads"]["roas"] == 3.0 and out["meta_ads"]["cac"] == 5000.0
    assert any("USD" in n for n in out["meta_ads"]["notes"])
    assert out["google_ads"]["roas"] is None and out["google_ads"]["cac"] is None


def test_reconcile_finds_missing_and_orphan_events():
    ps = [pay(1, attempt="a1"), pay(2, attempt="a2"), pay(3, "failed", attempt="a3")]
    r = rz.reconcile_conversions(ps, ["purchase:a1", "purchase:a3", "pageview:x"])
    assert r == {"missing_events": ["purchase:a2"], "events_without_captured_payment": ["purchase:a3"]}


def adapter(status=200, body=None):
    http = FakeHttp({("GET", rz.API): (status, body if body is not None else {"items": []})})
    return rz.RazorpayAdapter(lambda: {"key_id": "rzp_live_x", "key_secret": "sekret"}, http), http


def test_list_payments_basic_auth_hashes_email_drops_card_and_contact():
    a, http = adapter(body={"items": [{"id": "p", "status": "captured", "amount": 1, "email": " A@B.com ", "contact": "+91999", "card": {"last4": "1"}, "notes": {}}]})
    out = a.list_payments({"count": 5, "from_ts": 10})
    c = http.calls[0]
    assert c["url"] == rz.API + "payments?from=10&count=5" and c["headers"]["Authorization"].startswith("Basic ")
    row = out["items"][0]
    assert row["email_sha256"] == hashlib.sha256(b"a@b.com").hexdigest()
    assert "email" not in row and "contact" not in row and "card" not in row


def test_errors_do_not_leak_credentials_and_inputs_validated():
    a, _ = adapter(status=401)
    with pytest.raises(HubError, match="rejected") as ei:
        a.list_payments({})
    assert "sekret" not in str(ei.value)
    with pytest.raises(HubError):
        a.list_payments({"count": 1000})
    with pytest.raises(HubError):
        a.list_payments({"from_ts": "1; DROP"})
    with pytest.raises(HubError, match="not configured"):
        rz.RazorpayAdapter(lambda: {}, FakeHttp()).list_payments({})


def test_razorpay_tools_are_all_read_only():
    a, _ = adapter()
    assert {t.risk for t in a.tools()} == {"read"}
