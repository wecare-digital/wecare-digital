"""Conversion reconciler: hashing vectors, consent gate, deduplication, dry-run isolation, send gating."""
import hashlib
import json

import pytest

import ph_conversions as pc
import ph_core as core
import ph_hub
import ph_razorpay as rz
from ph_core import HubError
from hub_fakes import FakeHttp

NOW = 1_800_000_000
GRANTED = {"v": 1, "status": "granted", "ts": "2027-01-15T07:59:00+00:00"}  # before NOW
EMAIL, PHONE = "Jane.Doe@Gmail.com ", "+91 98765 43210"


def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()


class Attempts:
    def __init__(self, rows):
        self.rows = rows

    def by_reference(self, ref):
        return self.rows.get(ref)


def payment(i, ref=None, status="captured", amount=49900, at=NOW - 3600, order="order_1", **over):
    p = {"id": "pay_%s" % i, "order_id": order + str(i), "status": status, "amount": amount, "currency": "INR", "created_at": at,
         "email": EMAIL, "contact": PHONE, "notes": {"referenceId": ref or "ref%s" % i}}
    p.update(over)
    return p


def attempt(i, consent=GRANTED, attribution=None, order=None):
    a = {"paymentAttemptId": "att%s" % i, "providerOrderId": order or "order_1%s" % i, "status": "PAYMENT_PAID"}
    if consent is not None:
        a["adConsent"] = consent
    if attribution is not None:
        a["attribution"] = attribution
    return a


def rec(payments, attempts, ledger=None, http=None, **kw):
    http = http or FakeHttp()
    body = {"items": payments}
    adapter = rz.RazorpayAdapter(lambda: {"key_id": "k", "key_secret": "s"}, FakeHttp({("GET", rz.API): (200, body)}))
    kw.setdefault("now_fn", lambda: NOW)
    return pc.Reconciler(adapter, Attempts(attempts), ledger, http, **kw), http


FULL_ATTR = {"gclid": "Cj0KCQiA123", "msclkid": "abcdef0123456789", "fbp": "fb.1.1700000000.123", "ga_client_id": "123456.7890",
             "oppref": "opp_123", "client_user_agent": "Mozilla/5.0"}


# ---- hashing -----------------------------------------------------------------------------------
def test_sha256_known_vector_and_email_normalisation():
    assert pc.sha256_hex("test@example.com") == "973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b"
    assert pc.hash_email("  Test@Example.COM ") == pc.sha256_hex("test@example.com")
    assert pc.hash_email("not-an-email") == "" and pc.hash_email(None) == ""


def test_google_drops_dots_only_for_gmail_and_googlemail():
    assert pc.hash_email("Jane.Doe@Gmail.com", "google_ads") == sha("janedoe@gmail.com")
    assert pc.hash_email("a.b@googlemail.com", "google_ads") == sha("ab@googlemail.com")
    assert pc.hash_email("Jane.Doe@Gmail.com", "meta") == sha("jane.doe@gmail.com")
    assert pc.hash_email("a.b@example.com", "google_ads") == sha("a.b@example.com")


@pytest.mark.parametrize("raw", ["+91 98765 43210", "919876543210", "09876543210", "98765-43210", "0091 98765 43210", "+91 (98765) 43210"])
def test_phone_normalises_to_country_code_digits(raw):
    assert pc.normalize_phone_digits(raw) == "919876543210"


def test_phone_hash_per_platform_and_rejections():
    assert pc.hash_phone("+91 98765 43210", "meta") == sha("919876543210")
    assert pc.hash_phone("+91 98765 43210", "openai") == sha("919876543210")
    assert pc.hash_phone("+91 98765 43210", "google_ads") == sha("+919876543210")  # E.164 with '+'
    assert pc.hash_phone("12345", "meta") == "" and pc.hash_phone("", "meta") == "" and pc.hash_phone(None, "meta") == ""


def test_money_comes_from_integer_minor_units():
    assert pc.money(49900) == 499.0 and pc.money(1) == 0.01 and pc.money(10) == 0.1


# ---- consent gate ------------------------------------------------------------------------------
@pytest.mark.parametrize("record,state", [
    (None, "unknown"), ({}, "unknown"), ("granted", "unknown"),
    ({"v": 2, "status": "granted", "ts": "2027-01-15T07:59:00Z"}, "unknown"),
    ({"v": 1, "status": "maybe", "ts": "2027-01-15T07:59:00Z"}, "unknown"),
    ({"v": 1, "status": "granted"}, "unknown"),
    ({"v": 1, "status": "granted", "ts": "2999-01-01T00:00:00Z"}, "unknown"),
    ({"v": 1, "status": "denied", "ts": "2027-01-15T07:59:00Z"}, "denied"),
    (GRANTED, "granted")])
def test_consent_states(record, state):
    assert pc.consent_state(record, NOW)[0] == state


@pytest.mark.parametrize("consent", [None, {"v": 1, "status": "denied", "ts": "2027-01-15T07:59:00Z"}])
def test_consent_missing_or_denied_means_nothing_is_built_or_sent(consent):
    r, http = rec([payment(1)], {"ref1": attempt(1, consent=consent, attribution=FULL_ATTR)}, pc.MemoryLedger())
    out = r.reconcile(remote_validate=True, meta_test_event_code="TEST123")
    row = out["payments"][0]
    assert row["consent"]["state"] in ("unknown", "denied")
    assert {v["decision"] for v in row["platforms"].values()} == {"suppressed_no_consent"}
    assert all(v["validation"] is None and v["remote"] is None for v in row["platforms"].values())
    assert http.calls == [] and r._last_plan == []


def test_send_refuses_payments_without_consent_even_when_not_dry_run():
    ledger = pc.MemoryLedger()
    r, http = rec([payment(1)], {"ref1": attempt(1, consent=None, attribution=FULL_ATTR)}, ledger, openai_key_fn=lambda: "k")
    out = r.send(None, None, None, False, "idem-0001-abc")
    assert out["sent"] == {} and out["failed"] == {} and http.calls == [] and ledger.items == {}


# ---- eligibility / join ------------------------------------------------------------------------
def test_only_captured_payments_with_a_matching_attempt_are_considered():
    pays = [payment(1), payment(2, status="authorized"), payment(3, status="failed"),
            payment(4, ref="missing"), payment(5, order="order_wrong"), payment(6, notes={})]
    atts = {"ref1": attempt(1), "ref5": attempt(5, order="order_other"), "ref6": attempt(6)}
    r, _ = rec(pays, atts, pc.MemoryLedger())
    out = r.reconcile()
    assert out["summary"]["capturedPayments"] == 4  # authorized and failed never enter
    assert out["summary"]["join"] == {"ok": 1, "attempt_not_found": 1, "order_mismatch": 1, "no_reference_id": 1}


def test_notes_attempt_id_must_agree_with_the_joined_attempt():
    p = payment(1)
    p["notes"]["paymentAttemptId"] = "att999"
    r, _ = rec([p], {"ref1": attempt(1, attribution=FULL_ATTR)}, pc.MemoryLedger())
    assert r.reconcile()["summary"]["join"] == {"attempt_mismatch": 1}


def test_event_id_is_the_browser_pixel_id_and_present_in_every_payload():
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, pc.MemoryLedger())
    c = pc.Candidate(payment(1), attempt(1, attribution=FULL_ATTR))
    assert c.event_id == "purchase:att1"
    assert pc.build_openai(c)[0]["id"] == "purchase:att1"
    assert pc.build_meta(c)[0]["event_id"] == "purchase:att1"
    assert pc.build_ga4(c)[0]["events"][0]["params"]["transaction_id"] == "purchase:att1"
    assert pc.build_google_ads(c)[0]["orderId"] == "purchase:att1"


def test_platform_payloads_hash_identifiers_and_never_carry_raw_values():
    c = pc.Candidate(payment(1), attempt(1, attribution=FULL_ATTR))
    meta, ads = pc.build_meta(c)[0], pc.build_google_ads(c, "customers/1/conversionActions/2")[0]
    blob = json.dumps([pc.build_openai(c)[0], meta, ads, pc.build_ga4(c)[0], pc.build_microsoft(c, "Purchase")[0]])
    for raw in ("jane", "98765", "Gmail", EMAIL.strip()):
        assert raw.lower() not in blob.lower(), raw
    assert meta["user_data"]["em"] == [sha("jane.doe@gmail.com")] and meta["user_data"]["ph"] == [sha("919876543210")]
    assert ads["userIdentifiers"] == [{"hashedEmail": sha("janedoe@gmail.com")}, {"hashedPhoneNumber": sha("+919876543210")}]
    assert ads["gclid"] == "Cj0KCQiA123" and ads["conversionDateTime"].endswith("+05:30")
    assert meta["custom_data"] == {"currency": "INR", "value": 499.0, "order_id": "purchase:att1"}
    assert meta["action_source"] == "website" and meta["event_source_url"]


def test_missing_identifiers_block_platforms_precisely():
    c = pc.Candidate(payment(1, email=None, contact=None), attempt(1))
    assert pc.build_ga4(c) == (None, ["ga_client_id"])
    assert pc.build_microsoft(c)[1] == ["msclkid"]
    assert pc.build_meta(c)[1] == ["email_or_phone_or_fbp_or_fbc"]
    assert pc.build_openai(c)[1] == ["email_or_phone_or_oppref"]
    assert pc.build_google_ads(c)[1]


def test_stale_payments_are_too_old_per_platform():
    r, _ = rec([payment(1, at=NOW - 5 * 86400)], {"ref1": attempt(1, attribution=FULL_ATTR)}, pc.MemoryLedger())
    d = r.reconcile()["payments"][0]["platforms"]
    assert d["ga4"]["decision"] == "too_old" and d["openai"]["decision"] != "too_old"


# ---- deduplication -----------------------------------------------------------------------------
def test_ledger_hit_for_same_payment_is_skipped_and_other_payment_conflicts():
    ledger = pc.MemoryLedger()
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, ledger, openai_key_fn=lambda: "k")
    assert r.reconcile(platforms=["openai"])["payments"][0]["platforms"]["openai"]["decision"] == "would_send"
    assert ledger.claim("openai", "purchase:att1", "pay_1", "idem", NOW)
    ledger.finish("openai", "purchase:att1", "sent", 200, NOW)
    d = r.reconcile(platforms=["openai"])["payments"][0]["platforms"]["openai"]
    assert d["dedup"] == "already_sent" and d["decision"] == "skipped_duplicate"
    # same attempt, a different captured payment: a second purchase for one event id must not be sent
    r2, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, ledger, openai_key_fn=lambda: "k")
    ledger.items[pc.MemoryLedger.key("openai", "purchase:att1")]["paymentRef"] = pc.sha256_hex("pay_other")[:32]
    assert r2.reconcile(platforms=["openai"])["payments"][0]["platforms"]["openai"]["dedup"] == "event_id_conflict"


def test_two_captures_for_one_attempt_in_one_batch_are_not_both_sent():
    pays = [payment(1, ref="same"), payment(2, ref="same", order="order_1")]
    pays[1]["order_id"] = "order_11"
    atts = {"same": attempt(1, attribution=FULL_ATTR)}
    r, _ = rec(pays, atts, pc.MemoryLedger(), openai_key_fn=lambda: "k")
    decisions = sorted(p["platforms"]["openai"]["decision"] for p in r.reconcile(platforms=["openai"])["payments"])
    assert decisions == ["skipped_duplicate", "would_send"]


def test_without_a_ledger_nothing_is_sendable():
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, None, openai_key_fn=lambda: "k")
    assert r.reconcile(platforms=["openai"])["payments"][0]["platforms"]["openai"]["decision"] == "blocked_no_ledger"
    with pytest.raises(HubError):
        r.send(None, None, ["openai"], False, "idem-0001-abc")


def test_dynamo_ledger_uses_a_conditional_put():
    class T:
        def __init__(self):
            self.calls = []
        def put_item(self, **kw):
            self.calls.append(kw)
    t = T()
    assert pc.DynamoLedger(t).claim("meta", "purchase:a", "pay_1", "idem", 1)
    kw = t.calls[0]
    assert "attribute_not_exists(id)" in kw["ConditionExpression"] and kw["Item"]["id"].startswith("CONVLEDGER#meta#")
    assert "pay_1" not in json.dumps(kw["Item"])


# ---- dry-run isolation -------------------------------------------------------------------------
def test_dry_run_default_makes_no_http_call_even_when_everything_is_configured():
    ledger = pc.MemoryLedger()
    r, http = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, ledger, openai_key_fn=lambda: "k",
                  meta_secret_fn=lambda: {"access_token": "t", "app_secret": "s"}, meta_dataset_id="555",
                  ga4_secret_fn=lambda: {"measurement_id": "G-X", "api_secret": "x"})
    out = r.reconcile()
    d = out["payments"][0]["platforms"]
    assert d["openai"]["decision"] == d["meta"]["decision"] == d["ga4"]["decision"] == "would_send"
    # no conversion action / UET goal configured: the payload is reported invalid, never sent
    assert d["google_ads"]["decision"] == d["microsoft"]["decision"] == "invalid_payload"
    assert "not configured" in d["google_ads"]["validation"]["problems"][0]
    assert http.calls == [] and ledger.items == {}
    sent = r.send(None, None, None, True, "")
    assert sent["dryRun"] is True and sent["wouldSend"]["openai"] == 1 and http.calls == [] and ledger.items == {}


def test_remote_validation_only_hits_validate_only_endpoints():
    ok = {"events_received": 1, "messages": [], "fbtrace_id": "x"}
    http = FakeHttp({("POST", "https://bzr.openai.com/"): (200, {}), ("POST", "https://graph.facebook.com/"): (200, ok),
                     ("POST", "https://www.google-analytics.com/debug/mp/collect"): (200, {"validationMessages": []})})
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, pc.MemoryLedger(), http, openai_key_fn=lambda: "k",
               meta_secret_fn=lambda: {"access_token": "t", "app_secret": "s"}, meta_dataset_id="555",
               ga4_secret_fn=lambda: {"measurement_id": "G-X", "api_secret": "x"})
    out = r.reconcile(remote_validate=True, meta_test_event_code="TEST12345")
    d = out["payments"][0]["platforms"]
    assert d["openai"]["remote"]["validateOnly"] is True and d["meta"]["remote"]["testEventCode"] is True
    assert d["ga4"]["remote"]["status"] == "ok" and d["google_ads"]["remote"] is None
    urls = [c["url"] for c in http.calls]
    assert len(urls) == 3
    assert all("/debug/mp/collect" in u or "bzr.openai.com" in u or "graph.facebook.com" in u for u in urls)
    assert not any(u.startswith("https://www.google-analytics.com/mp/collect") for u in urls)
    openai_call = next(c for c in http.calls if "openai" in c["url"])
    assert openai_call["json"]["validate_only"] is True
    meta_call = next(c for c in http.calls if "facebook" in c["url"])
    assert meta_call["json"]["test_event_code"] == "TEST12345"


def test_meta_remote_needs_a_test_event_code_and_ga4_needs_its_secret():
    http = FakeHttp()
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, pc.MemoryLedger(), http,
               meta_secret_fn=lambda: {"access_token": "t", "app_secret": "s"}, meta_dataset_id="555")
    d = r.reconcile(remote_validate=True)["payments"][0]["platforms"]
    assert d["meta"]["remote"]["status"] == "not_run" and "test_event_code" in d["meta"]["remote"]["reason"]
    assert d["ga4"]["remote"]["reason"] == "ga4_measurement_id_or_api_secret_absent"
    assert d["openai"]["remote"]["reason"] == "openai_conversions_api_key_absent"
    assert http.calls == []


def test_output_has_no_pii_and_no_raw_payment_id():
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, pc.MemoryLedger(), openai_key_fn=lambda: "k")
    blob = json.dumps(r.reconcile(), default=str).lower()
    for raw in ("jane", "gmail", "98765", "pay_1", "att1", "cj0kcqia123", "abcdef0123456789", "fb.1.", "123456.7890", "mozilla"):
        assert raw not in blob, raw
    assert sha("jane.doe@gmail.com")[:8] in blob and sha("jane.doe@gmail.com") not in blob


# ---- real send --------------------------------------------------------------------------------
def test_real_send_posts_once_records_in_the_ledger_and_second_run_skips():
    ledger = pc.MemoryLedger()
    http = FakeHttp({("POST", "https://bzr.openai.com/"): (200, {})})
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, ledger, http, openai_key_fn=lambda: "k")
    out = r.send(None, None, ["openai"], False, "idem-0001-abc")
    assert out["sent"] == {"openai": 1} and len(http.calls) == 1 and http.calls[0]["json"].get("validate_only") is None
    assert list(ledger.items.values())[0]["status"] == "sent"
    again = r.send(None, None, ["openai"], False, "idem-0002-abc")
    assert again["sent"] == {} and len(http.calls) == 1


def test_failed_send_is_marked_failed_and_can_be_retried():
    ledger = pc.MemoryLedger()
    http = FakeHttp({("POST", "https://bzr.openai.com/"): (500, None)})
    r, _ = rec([payment(1)], {"ref1": attempt(1, attribution=FULL_ATTR)}, ledger, http, openai_key_fn=lambda: "k")
    assert r.send(None, None, ["openai"], False, "idem-0001-abc")["failed"] == {"openai": 1}
    assert list(ledger.items.values())[0]["status"] == "failed"
    assert r.reconcile(platforms=["openai"])["payments"][0]["platforms"]["openai"]["dedup"] == "new"


# ---- tools and gateway -------------------------------------------------------------------------
def test_tool_risks_and_schemas():
    r, _ = rec([], {})
    tools = {t.name: t for t in r.tools()}
    assert tools["conversions_reconcile_dry_run"].risk == core.READ and tools["conversions_send"].risk == core.WRITE
    for t in tools.values():
        assert t.input_schema["additionalProperties"] is False


def test_write_tool_requires_idempotency_key_and_rejects_unknown_args():
    r, _ = rec([], {})
    send = {t.name: t for t in r.tools()}["conversions_send"].handler
    with pytest.raises(HubError):
        send({"dry_run": False})
    with pytest.raises(HubError):
        send({"dry_run": "no"})
    with pytest.raises(HubError):
        send({"surprise": 1})


def test_window_is_bounded_and_platforms_validated():
    r, _ = rec([], {})
    with pytest.raises(HubError):
        r.reconcile(from_ts=NOW - 8 * 86400, to_ts=NOW)
    with pytest.raises(HubError):
        r.reconcile(platforms=["tiktok"])


def test_hub_registers_conversions_tools_only_with_extra_services_and_write_is_blocked():
    class Secrets:
        def get(self, n):
            return None
    g = ph_hub.build_gateway({}, Secrets(), FakeHttp(), None, None, None, lambda r: None, extra_services=True)
    assert "conversions_reconcile_dry_run" in g.tools and "conversions_send" in g.tools
    res = ph_hub.mcp_call(g, "owner", "conversions_send", {"dry_run": True})
    assert res["isError"] is True and "read-only" in res["content"][0]["text"]
    g2 = ph_hub.build_gateway({}, Secrets(), FakeHttp(), None, None, None, lambda r: None)
    assert "conversions_reconcile_dry_run" not in g2.tools
