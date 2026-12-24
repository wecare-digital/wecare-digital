import hashlib
from urllib.parse import urlparse

import pytest

import ph_conversions as cv
import ph_core as core
import ph_google_auth as ga
import ph_hub
from ph_core import HubError
from hub_fakes import FakeHttp, HUB_ENV, approval_kwargs, approve

NOW = 1_800_000_000_000
ALL_GRANTED = {"ad_storage": "granted", "ad_user_data": "granted", "ad_personalization": "granted", "analytics_storage": "granted"}
PIXEL = "SeJnm9pfoyex1LyNkDzsbM"


def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()


def event(name="purchase", consent=None, **kw):
    ev = {"eventId": cv.make_event_id(name, kw.pop("key", "att1")), "eventName": name, "eventVersion": 1, "registryVersion": "1.0.0",
          "source": "webhook", "occurredAt": NOW - 60_000, "tenant": "wecare", "consent": ALL_GRANTED if consent is None else consent,
          "value": 49900, "currency": "INR", "orderId": "order_1", "paymentId": "pay_1",
          "user": {"email": " Test@Example.com ", "phone": "+91 98765-43210"},
          "attribution": {"gclid": "G1", "fbclid": "F1", "fbp": "fb.1.1.2", "oppref": "OP1", "msclkid": "M1", "ga_client_id": "123.456",
                          "click_at": NOW - 3_600_000}}
    ev["dedupKey"] = ev["eventId"]
    ev.update(kw)
    return ev


def pay(i, status="captured", amount=49900, refunded=0, attempt=None, at=1000):
    return {"id": "pay_%s" % i, "status": status, "amount": amount, "amount_refunded": refunded, "currency": "INR",
            "created_at": at, "notes": {"attemptId": attempt} if attempt else {}}


class FakeRzp:
    def __init__(self, items):
        self.items, self.calls = items, []

    def __call__(self, args):
        self.calls.append(args)
        s = args.get("skip", 0)
        return {"items": self.items[s:s + args.get("count", 25)]}


def svc(http=None, items=None, **kw):
    kw.setdefault("openai_key_fn", lambda: "oai-key")
    kw.setdefault("ga4_fn", lambda: {"measurement_id": "G-TEST", "api_secret": "s3"})
    kw.setdefault("meta_fn", lambda: {"access_token": "mt"})
    return cv.ConversionService(http or FakeHttp(), cv.InMemoryIdempotencyStore(), FakeRzp(items if items is not None else [pay(1, attempt="att1")]),
                                clock_ms=lambda: NOW, **kw)


OPTS = {"openai_pixel_id": PIXEL, "meta_pixel_id": "1234567890"}
OK_ROUTES = {("POST", "https://bzr.openai.com/"): (200, {}), ("POST", "https://www.google-analytics.com/"): (200, {}),
             ("POST", "https://graph.facebook.com/"): (200, {"events_received": 1})}


# ---- envelope + event id
def test_event_id_is_deterministic_and_keeps_live_purchase_key():
    assert cv.make_event_id("purchase", "att1") == "purchase:att1" == cv.make_event_id("purchase", "att1")
    assert cv.make_event_id("refund", "rfnd_1") == "refund:rfnd_1"
    for bad in ("", "a b", "-x", "x" * 200, None):
        with pytest.raises(HubError):
            cv.make_event_id("purchase", bad)
    with pytest.raises(HubError):
        cv.make_event_id("order_created", "x")


def test_envelope_validation_rules():
    assert cv.validate_envelope(event()) == []
    assert any("registry" in e for e in cv.validate_envelope(event(eventName="bogus")))
    assert any("dedupKey" in e for e in cv.validate_envelope(event(dedupKey="x")))
    assert any("integer" in e for e in cv.validate_envelope(event(value=499.5)))
    assert any("integer" in e for e in cv.validate_envelope(event(value=True)))
    assert any("paymentId" in e for e in cv.validate_envelope(event(paymentId="")))
    assert any("refund" in e for e in cv.validate_envelope(event("refund", key="r1")))
    r = event("refund", key="r1", refundId="r1")
    assert cv.validate_envelope(r) == []
    assert any("top-level email" in e for e in cv.validate_envelope(event(email="a@b.co")))
    assert any("browser purchase" in e for e in cv.validate_envelope(event(source="browser")))
    assert any("consent" in e for e in cv.validate_envelope({k: v for k, v in event().items() if k != "consent"}))


# ---- consent
def test_consent_unknown_and_denied_have_explicit_reasons():
    assert cv.consent_decision({}, "meta")["reasons"] == ["consent_unknown:ad_storage", "consent_unknown:ad_user_data"]
    d = cv.consent_decision({"ad_storage": "granted", "ad_user_data": "denied"}, "openai")
    assert not d["allowed"] and d["reasons"] == ["consent_denied:ad_user_data"]
    assert cv.consent_decision({"analytics": "granted"}, "ga4")["allowed"]
    assert not cv.consent_decision({"analytics": "granted"}, "meta")["allowed"]
    assert not cv.consent_decision({"advertising": "GRANTED", "analytics": "yes"}, "ga4")["allowed"]  # exact strings only
    assert cv.consent_decision({"advertising": "granted"}, "google_ads")["allowed"]


def test_send_blocked_without_consent_makes_no_http_call_and_claims_nothing():
    http = FakeHttp(OK_ROUTES)
    s = svc(http)
    ev = event(consent={"ad_storage": "granted", "ad_user_data": "denied", "analytics_storage": "granted"})
    r = s.send(ev, ["openai", "meta", "ga4"], OPTS, dry_run=False)
    st = {x["destination"]: x for x in r["results"]}
    assert st["openai"]["status"] == st["meta"]["status"] == "suppressed_no_consent"
    assert st["openai"]["reasons"] == ["consent_denied:ad_user_data"]
    assert st["ga4"]["status"] == "sent" and len(http.calls) == 1 and "google-analytics.com/mp/collect" in http.calls[0]["url"]
    assert not s.idem.seen("openai#" + ev["eventId"])


def test_missing_consent_is_unknown_hence_denied():
    s = svc(FakeHttp(OK_ROUTES))
    r = s.send(event(consent={}), ["openai"], OPTS, dry_run=False)
    assert r["results"][0]["status"] == "suppressed_no_consent" and "consent_unknown:ad_storage" in r["results"][0]["reasons"]


# ---- dedupe / idempotency
def test_second_live_send_is_duplicate_and_shares_id_with_browser():
    http = FakeHttp(OK_ROUTES)
    s = svc(http)
    ev = event()
    first = s.send(ev, ["openai", "meta"], OPTS, dry_run=False)
    assert [x["status"] for x in first["results"]] == ["sent", "sent"]
    again = s.send(ev, ["openai", "meta"], OPTS, dry_run=False)
    assert [x["status"] for x in again["results"]] == ["duplicate", "duplicate"] and len(http.calls) == 2
    assert http.calls[0]["json"]["events"][0]["id"] == "purchase:att1"  # OpenAI id == browser pixel event id
    assert http.calls[1]["json"]["data"][0]["event_id"] == "purchase:att1"  # Meta event_id == browser fbq eventID


def test_failed_send_releases_claim_for_retry():
    http = FakeHttp({("POST", "https://bzr.openai.com/"): (503, None)})
    s = svc(http)
    with pytest.raises(HubError):
        s.send(event(), ["openai"], OPTS, dry_run=False)
    assert not s.idem.seen("openai#purchase:att1")
    http.routes[("POST", "https://bzr.openai.com/")] = (200, {})
    assert s.send(event(), ["openai"], OPTS, dry_run=False)["results"][0]["status"] == "sent"


def test_in_memory_store_ttl_and_claim_race():
    t = [0]
    st = cv.InMemoryIdempotencyStore(lambda: t[0])
    assert st.claim("k", 10) and not st.claim("k", 10)
    t[0] = 11
    assert st.claim("k", 10)
    st.commit("k", 100)
    t[0] = 50
    assert not st.claim("k") and st.seen("k")
    st.release("k")
    assert st.claim("k")


class FakeTable:
    def __init__(self):
        self.items, self.kw = {}, []

    def put_item(self, Item, ConditionExpression=None, ExpressionAttributeValues=None):
        self.kw.append(ConditionExpression)
        old = self.items.get(Item["pk"])
        if ConditionExpression and old and old["expiresAt"] >= ExpressionAttributeValues[":now"]:
            e = Exception("cond")
            e.response = {"Error": {"Code": "ConditionalCheckFailedException"}}
            raise e
        self.items[Item["pk"]] = Item

    def get_item(self, Key, ConsistentRead=False):
        return {"Item": self.items[Key["pk"]]} if Key["pk"] in self.items else {}

    def delete_item(self, Key):
        self.items.pop(Key["pk"], None)


def test_dynamo_store_conditional_put_and_fail_closed():
    t = FakeTable()
    d = cv.DynamoIdempotencyStore(t, lambda: 1000)
    assert d.claim("meta#purchase:a") and not d.claim("meta#purchase:a")
    assert "attribute_not_exists(pk)" in t.kw[0] and "conv#meta#purchase:a" in t.items
    d.commit("meta#purchase:a")
    assert d.seen("meta#purchase:a") and t.items["conv#meta#purchase:a"]["state"] == "sent"
    d.release("meta#purchase:a")
    assert not d.seen("meta#purchase:a") and d.claim("meta#purchase:a")

    class Broken:
        def put_item(self, **k):
            raise RuntimeError("boom")
    with pytest.raises(HubError):
        cv.DynamoIdempotencyStore(Broken()).claim("x")


# ---- hashing vectors
def test_hash_vectors_per_destination():
    assert cv.hash_email("  Test@Example.COM ", "meta") == sha("test@example.com")
    assert cv.hash_email("test@example.com", "openai") == "973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b"
    assert cv.hash_email("Jane.Doe@Gmail.com", "google_ads") == sha("janedoe@gmail.com")
    assert cv.hash_email("Jane.Doe@Gmail.com", "meta") == sha("jane.doe@gmail.com")
    assert cv.hash_email("not-an-email", "meta") == ""
    assert cv.hash_phone("+91 98765-43210", "meta") == sha("919876543210")
    assert cv.hash_phone("09876543210", "meta") == sha("919876543210")
    assert cv.hash_phone("9876543210", "openai") == sha("919876543210")
    assert cv.hash_phone("+91 98765 43210", "google_ads") == sha("+919876543210")
    assert cv.hash_phone("0091 9876543210", "meta") == sha("919876543210")
    assert cv.hash_phone("123", "meta") == ""
    assert cv.user_hashes({"email": "a@b.co"}, "ga4") == {}
    pre = "a" * 64
    assert cv.user_hashes({"email_sha256": pre, "phone": "9876543210"}, "meta") == {"em": pre, "ph": sha("919876543210")}
    assert cv.user_hashes({"email_sha256": "NOTHEX"}, "meta") == {}


def test_payloads_never_contain_raw_pii():
    ev = event()
    blob = repr([cv.format_openai(ev), cv.format_meta(ev), cv.format_ga4(ev), cv.format_google_ads(ev), cv.format_microsoft(ev)])
    for raw in ("example.com", "Test@", "98765", "9876543210"):
        assert raw not in blob
    s = svc()
    r = s.validate_event_tool({"event": ev, "destinations": ["meta"]})
    assert "user" not in r["event"] and "example.com" not in repr(r)


# ---- formatters
def test_openai_format_validates_and_uses_oppref():
    p = cv.format_openai(event())
    assert p["id"] == "purchase:att1" and p["type"] == "order_created" and p["oppref"] == "OP1"
    assert p["data"] == {"type": "contents", "amount": 49900, "currency": "INR"}
    assert p["user"]["emails_sha256"] == [sha("test@example.com")]
    assert cv.validate_openai(p, NOW) == []
    assert cv.validate_openai(cv.format_openai(event(occurredAt=NOW - 8 * 86400_000)), NOW)  # >7 days rejected


def test_openai_validate_only_flag_on_test_mode():
    http = FakeHttp(OK_ROUTES)
    r = svc(http).send(event(), ["openai"], OPTS, dry_run=False, test=True)
    assert r["results"][0]["status"] == "test_ok" and http.calls[0]["json"]["validate_only"] is True


def test_openai_pixel_must_be_registered_and_key_absent_is_clear_error():
    with pytest.raises(HubError, match="registered"):
        svc(FakeHttp(OK_ROUTES)).send(event(), ["openai"], {"openai_pixel_id": "other_pixel_x"}, dry_run=False)
    with pytest.raises(HubError, match="wecare/openai-conversions-api"):
        svc(FakeHttp(OK_ROUTES), openai_key_fn=lambda: "").send(event(), ["openai"], OPTS, dry_run=False)


def test_ga4_format_value_from_paise_and_debug_endpoint():
    b = cv.format_ga4(event())
    e = b["events"][0]
    assert e["name"] == "purchase" and e["params"]["value"] == 499.0 and e["params"]["transaction_id"] == "purchase:att1"
    assert b["client_id"] == "123.456" and "user_data" not in b and "email" not in repr(b)
    assert cv.format_ga4(event(value=49950))["events"][0]["params"]["value"] == 499.5
    http = FakeHttp({("POST", "https://www.google-analytics.com/debug/mp/collect"): (200, {"validationMessages": [{"fieldPath": "events"}]})})
    r = svc(http).send(event(), ["ga4"], OPTS, dry_run=False, test=True)
    assert r["results"][0]["response"]["accepted"] is False and "/debug/mp/collect" in http.calls[0]["url"]
    no_client = event()
    no_client["attribution"] = {}
    assert svc().prepare(no_client, "ga4", {})["status"] == "invalid"


def test_meta_format_and_test_event_code():
    p = cv.format_meta(event())
    assert p["event_name"] == "Purchase" and p["event_id"] == "purchase:att1" and p["event_time"] == (NOW - 60_000) // 1000
    assert p["custom_data"] == {"currency": "INR", "value": 499.0}
    assert p["user_data"]["fbc"] == "fb.1.%d.F1" % (NOW - 3_600_000) and p["user_data"]["fbp"] == "fb.1.1.2"
    assert p["user_data"]["em"] == [sha("test@example.com")]
    http = FakeHttp(OK_ROUTES)
    s = svc(http)
    with pytest.raises(HubError, match="test_event_code"):
        s.send(event(), ["meta"], OPTS, dry_run=False, test=True)
    r = s.send(event(), ["meta"], dict(OPTS, meta_test_event_code="TEST123"), dry_run=False, test=True)
    assert r["results"][0]["status"] == "test_ok" and http.calls[0]["json"]["test_event_code"] == "TEST123"
    assert not s.idem.seen("meta#purchase:att1")  # test sends do not burn the dedupe slot
    ctwa = event()
    ctwa["attribution"] = {"ctwa_clid": "C1"}
    q = cv.format_meta(ctwa)
    assert q["action_source"] == "business_messaging" and q["user_data"]["ctwa_clid"] == "C1"


def test_google_ads_enhanced_conversion_shape_and_format_only():
    b = cv.format_google_ads(event(), "123", "456")
    c = b["conversions"][0]
    assert b["validateOnly"] is True and b["partialFailure"] is True
    assert c["gclid"] == "G1" and "gbraid" not in c and c["orderId"] == "order_1"
    assert c["conversionAction"] == "customers/123/conversionActions/456" and c["conversionValue"] == 499.0 and c["currencyCode"] == "INR"
    assert c["conversionDateTime"].endswith("+05:30") and len(c["conversionDateTime"]) == 25
    assert {"hashedEmail": sha("test@example.com")} in c["userIdentifiers"] and {"hashedPhoneNumber": sha("+919876543210")} in c["userIdentifiers"]
    assert c["consent"]["adUserData"] == "GRANTED"
    http = FakeHttp(OK_ROUTES)
    r = svc(http).send(event(), ["google_ads", "microsoft"], OPTS, dry_run=False)
    assert [x["status"] for x in r["results"]] == ["format_only", "format_only"] and http.calls == []
    ms = cv.format_microsoft(event())["OfflineConversions"][0]
    assert ms["MicrosoftClickId"] == "M1" and ms["ConversionValue"] == 499.0 and ms["ConversionTime"].endswith("Z")
    assert cv.validate_google_ads(cv.format_google_ads(dict(event(), attribution={}, user={}))) != []


def test_not_mapped_events_are_reported():
    ev = event("payment_captured", key="pay_1")
    r = svc().send(ev, ["openai", "ga4", "meta"], OPTS)
    assert {x["status"] for x in r["results"]} == {"not_mapped"}


# ---- attribution
def test_click_id_capture_and_priority():
    ids = cv.capture_click_ids("https://wecare.digital/x?utm_source=g&FBCLID=F9&gclid=G9&msclkid=M9&ctwa_clid=C9&wbraid=W9&gbraid=B9&oppref=O9&junk=<script>")
    assert ids == {"gclid": "G9", "gbraid": "B9", "wbraid": "W9", "msclkid": "M9", "ctwa_clid": "C9", "fbclid": "F9", "oppref": "O9"}
    assert cv.primary_click(ids) == ("gclid", "G9") and cv.platform_for(ids) == "google_ads"
    assert cv.google_click_field({"wbraid": "W", "gbraid": "B"}) == ("gbraid", "B")
    assert cv.platform_for({"fbp": "fb.1.1.1"}) == "meta" and cv.platform_for({"obref": "x"}) == "openai"
    assert cv.platform_for({"ctwa_clid": "c", "fbclid": "f"}) == "meta" and cv.platform_for({"msclkid": "m", "fbclid": "f"}) == "microsoft"
    assert cv.capture_click_ids({"gclid": "bad value<"}) == {} and cv.capture_click_ids(None) == {}
    assert cv.capture_click_ids({"gclid": "x" * 600}) == {}


# ---- captured-only counting
PAYS = [pay(1, attempt="a1", at=1000), pay(2, "authorized", attempt="a2"), pay(3, "failed", attempt="a3"),
        pay(4, amount=5000, refunded=5000, attempt="a4"), pay(5, amount=9000, refunded=1000, attempt="a5"), pay(6, "created", attempt="a6")]


def test_captured_report_counts_only_captured_net_of_refunds():
    tps = [{"key": "a1", "click_ids": {"gclid": "g"}, "at": 10}, {"key": "a2", "click_ids": {"fbclid": "f"}, "at": 10},
           {"key": "a5", "platform": "meta", "at": 10}]
    rep = cv.captured_report(PAYS, tps)
    assert rep["verifiedRevenue"] == {"INR": 49900 + 8000} and rep["capturedPayments"] == 2
    assert rep["attribution"]["platforms"]["google_ads"]["revenue"] == {"INR": 49900}
    assert rep["attribution"]["platforms"]["meta"]["revenue"] == {"INR": 8000}  # authorized a2 not counted for meta fbclid
    assert rep["excluded"]["authorized"]["payments"] == 1 and rep["excluded"]["failed"]["payments"] == 1
    assert rep["excluded"]["refunded"]["amount"] == {"INR": 5000} and rep["excluded"]["created"]["payments"] == 1


def test_attribution_tool_pages_reader_and_reports_truncation():
    many = [pay(i, attempt="a%d" % i) for i in range(250)]
    s = svc(items=many)
    out = s.attribution_tool({"touchpoints": []})
    assert out["paymentsRead"] == 250 and out["truncated"] is False and out["capturedPayments"] == 250
    assert [c["skip"] for c in s.payments_fn.calls] == [0, 100, 200]
    big = svc(items=[pay(i) for i in range(1100)]).attribution_tool({})
    assert big["truncated"] is True and big["paymentsRead"] == 1000
    with pytest.raises(HubError):
        cv.ConversionService(FakeHttp()).attribution_tool({})
    with pytest.raises(HubError):
        s.attribution_tool({"bogus": 1})


def test_reconcile_reports_gaps_and_excludes_refund_failed_authorized():
    claims = [{"platform": "meta", "eventId": "purchase:a1", "value": 49900},
              {"platform": "meta", "eventId": "purchase:a2", "value": 49900},  # authorized only
              {"platform": "meta", "eventId": "purchase:a3", "value": 49900},  # failed
              {"platform": "meta", "eventId": "purchase:a4", "value": 5000},   # fully refunded
              {"platform": "meta", "eventId": "purchase:a5", "value": 9000},   # gross while 1000 refunded
              {"platform": "meta", "eventId": "purchase:zz", "value": 100},    # unknown
              {"platform": "meta", "eventId": "purchase:a1", "value": 49900}]  # duplicate
    rep = svc(items=PAYS).reconcile_tool({"claims": claims})
    types = sorted((g["type"], g["eventId"]) for g in rep["gaps"])
    assert ("claim_on_non_captured_payment", "purchase:a2") in types and ("claim_on_non_captured_payment", "purchase:a3") in types
    assert ("claim_on_non_captured_payment", "purchase:a4") in types
    assert ("claim_includes_refunded_amount", "purchase:a5") in types and ("claim_without_payment", "purchase:zz") in types
    assert ("duplicate_claim", "purchase:a1") in types
    assert rep["capturedRevenue"] == {"INR": 57900} and rep["reconciled"] is False
    assert rep["claimedRevenue"]["meta"]["INR"] == 49900 * 4 + 5000 + 9000 + 100


def test_reconcile_clean_and_captured_not_claimed():
    s = svc(items=[pay(1, attempt="a1"), pay(2, attempt="a2")])
    ok = s.reconcile_tool({"claims": [{"platform": "ga4", "eventId": "purchase:a1", "value": 49900}, {"platform": "ga4", "eventId": "purchase:a2", "value": 49900}]})
    assert ok["reconciled"] and ok["gaps"] == []
    miss = s.reconcile_tool({"claims": [{"platform": "ga4", "eventId": "purchase:a1", "value": 49900}]})
    assert miss["gaps"] == [{"type": "captured_not_claimed", "platform": "ga4", "eventId": "purchase:a2", "paymentId": "pay_2"}]
    wrong = s.reconcile_tool({"claims": [{"platform": "ga4", "eventId": "purchase:a1", "value": 1}]})
    assert wrong["gaps"][0]["type"] == "amount_mismatch"


# ---- payment verification gate on send
@pytest.mark.parametrize("p,reason", [(pay(1, "authorized", attempt="att1"), "payment_not_captured:authorized"),
                                      (pay(1, "failed", attempt="att1"), "payment_not_captured:failed"),
                                      (pay(1, amount=49900, refunded=49900, attempt="att1"), "payment_not_captured:refunded"),
                                      (pay(1, amount=100, attempt="att1"), "value_or_currency_mismatch")])
def test_purchase_send_requires_captured_payment(p, reason):
    http = FakeHttp(OK_ROUTES)
    r = svc(http, items=[p]).send(event(), ["meta"], OPTS, dry_run=False)
    assert r["results"][0]["status"] == "payment_not_verified" and r["results"][0]["reasons"] == [reason] and http.calls == []


def test_purchase_without_payment_or_reader_is_blocked():
    assert svc(items=[]).send(event(), ["meta"], OPTS)["results"][0]["reasons"] == ["payment_not_found_in_window"]
    s = cv.ConversionService(FakeHttp(), clock_ms=lambda: NOW)
    assert s.send(event(), ["meta"], OPTS)["results"][0]["reasons"] == ["razorpay_reader_not_configured"]


def test_refund_event_needs_recorded_refund():
    ev = event("refund", key="r1", refundId="r1", value=1000)
    assert svc(items=[pay(1, amount=49900, refunded=1000)]).send(ev, ["ga4"], OPTS)["results"][0]["status"] == "dry_run"
    assert svc(items=[pay(1)]).send(ev, ["ga4"], OPTS)["results"][0]["reasons"] == ["refund_not_recorded_by_razorpay"]


# ---- hub tools
KEY = "k" * 40


class Secrets:
    def __init__(self, d): self.d = d
    def get(self, n): return self.d.get(n)


def gateway(http=None, env=None, table=None):
    sec = {"wecare/razorpay/api": {"key_id": "i", "key_secret": "s"},
           "wecare/openai-conversions-api": {"api_key": "k"}}
    return ph_hub.build_gateway(env if env is not None else {"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_ENV": HUB_ENV}, Secrets(sec), http or FakeHttp(),
                                ga.StaticTokenProvider("t"), ga.StaticTokenProvider("w"), table, lambda r: None, extra_services=True,
                                **approval_kwargs())


def test_tools_registered_only_behind_extra_services_with_right_risks():
    g = gateway()
    assert g.tools["conversion_send"].risk == core.WRITE
    for n in ("conversion_validate_event", "conversion_attribution_report", "conversion_reconcile_captured"):
        assert g.tools[n].risk == core.READ
    off = ph_hub.build_gateway({}, Secrets({}), FakeHttp(), ga.StaticTokenProvider("t"), None, None, lambda r: None)
    assert not [n for n in off.tools if n.startswith("conversion_")]


def test_conversion_send_needs_signed_approval_and_defaults_to_dry_run():
    rz_items = {"items": [pay(1, attempt="att1")]}
    http = FakeHttp({("GET", "https://api.razorpay.com/v1/payments"): (200, rz_items)})
    g = gateway(http)
    args = {"event": event(), "destinations": ["meta"], "meta_pixel_id": "1234567890"}
    out = g.call("o", "conversion_send", args)  # dry run (the default) needs no approval and sends nothing
    assert out["dryRun"] is True and out["results"][0]["status"] == "dry_run"
    assert not [c for c in http.calls if urlparse(c["url"]).hostname == "graph.facebook.com"]
    live = dict(args, dry_run=False)
    with pytest.raises(core.PolicyDenied):
        g.call("o", "conversion_send", live)
    tok = approve("conversion_send", live, "o")
    with pytest.raises(HubError, match="Meta CAPI token"):  # approved, then refuses: no Meta token in this test
        g.call("o", "conversion_send", live, tok)
    assert not [c for c in http.calls if urlparse(c["url"]).hostname == "graph.facebook.com"]
    with pytest.raises(core.PolicyDenied):  # one-use
        g.call("o", "conversion_send", live, tok)
    off = gateway(http, env={})
    with pytest.raises(core.PolicyDenied, match="disabled"):
        off.call("o", "conversion_send", live, approve("conversion_send", live, "o"))


def test_conversion_validate_event_read_tool_works_without_approval():
    g = gateway()
    out = g.call("o", "conversion_validate_event", {"event": event(consent={}), "destinations": ["openai", "ga4"]})
    assert [r["status"] for r in out["results"]] == ["suppressed_no_consent"] * 2
    bad = g.call("o", "conversion_validate_event", {"event": event(eventName="x")})
    assert bad["valid"] is False
    with pytest.raises(HubError):
        g.call("o", "conversion_validate_event", {"event": event(), "destinations": ["tiktok"]})
    with pytest.raises(HubError):
        g.call("o", "conversion_validate_event", {"event": event(), "nope": 1})


def test_validate_event_server_validate_hits_only_validate_endpoints():
    http = FakeHttp({("POST", "https://bzr.openai.com/"): (200, {}), ("POST", "https://www.google-analytics.com/debug/"): (200, {"validationMessages": []}),
                     ("POST", "https://graph.facebook.com/"): (200, {})})
    out = svc(http).validate_event_tool({"event": event(), "destinations": ["openai", "ga4", "meta"], "server_validate": True, **OPTS})
    assert len(http.calls) == 2 and http.calls[0]["json"]["validate_only"] is True and "/debug/mp/collect" in http.calls[1]["url"]
    assert out["results"][2].get("serverValidation") is None
