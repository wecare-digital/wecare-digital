import copy
import hashlib
import time

import pytest

import ph_core as core
import ph_openai_ads as oai
from ph_core import HubError
from hub_fakes import FakeHttp

NOW = int(time.time() * 1000)
PIX = oai.DEFAULT_PIXELS[0]


def ev(**over):
    e = oai.build_order_event("att1", 4200, "inr", "https://wecare.digital/checkout/status/", email=" A@B.com ", phone="+91 (98765) 43210", timestamp_ms=NOW)
    e.update(over)
    return e


def test_hashing_matches_documented_examples_and_existing_server_sender():
    assert oai.hash_phone("+1 (415) 555-2671") == hashlib.sha256(b"14155552671").hexdigest()
    assert oai.hash_name("O'Connor") == hashlib.sha256(b"oconnor").hexdigest()
    assert oai.hash_name("José") == hashlib.sha256("josé".encode()).hexdigest()
    assert oai.hash_email("  Foo@Bar.COM ") == hashlib.sha256(b"foo@bar.com").hexdigest()
    assert oai.hash_phone("123") == "" and oai.hash_email("nope") == ""
    from lambda_utils import openai_capi  # parity: one normalisation, two callers
    for e, p in (("X@y.io", "+44 20 7946 0958"), (" a@b.c ", "0091-9876543210")):
        assert oai.hash_email(e) == openai_capi.hash_email(e) and oai.hash_phone(p) == openai_capi.hash_phone(p)


def test_event_id_convention_matches_server_sender_for_dedup():
    from lambda_utils import openai_capi
    assert oai.build_order_event("abc", 100, "INR", "https://x.y/", timestamp_ms=NOW)["id"] == openai_capi.build_event("abc", 100)["id"]


def test_valid_event_passes_and_has_no_raw_pii():
    e = ev()
    assert oai.validate_event(e, NOW) == []
    assert "a@b.com" not in str(e) and e["data"]["currency"] == "INR"


@pytest.mark.parametrize("patch,needle", [
    ({"id": ""}, "id"), ({"type": "purchase"}, "type"), ({"timestamp_ms": NOW - 8 * 86400 * 1000}, "timestamp"),
    ({"timestamp_ms": NOW + 11 * 60 * 1000}, "timestamp"), ({"timestamp_ms": "1"}, "integer"),
    ({"source_url": "checkout"}, "source_url"), ({"action_source": "tv"}, "action_source"),
    ({"data": {"type": "contents", "amount": 5}}, "currency"), ({"data": {"type": "nope"}}, "data.type"),
    ({"data": {"type": "customer_action", "contents": []}}, "contents"),
    ({"user": {"emails_sha256": ["a@b.com"]}}, "SHA-256"), ({"user": {"emails": ["a@b.com"]}}, "raw identifiers"),
    ({"user": {"emails_sha256": ["a" * 64] * 1 + ["b" * 64, "c" * 64, "d" * 64]}}, "at most 3"),
])
def test_invalid_events_rejected(patch, needle):
    e = copy.deepcopy(ev())
    e.update(patch)
    assert any(needle in x for x in oai.validate_event(e, NOW))


def test_custom_and_app_event_rules():
    base = {"id": "1", "timestamp_ms": NOW, "action_source": "web", "source_url": "https://a.b/", "data": {"type": "custom"}}
    assert oai.validate_event(dict(base, type="custom", custom_event_name="vault_viewed"), NOW) == []
    assert oai.validate_event(dict(base, type="custom", custom_event_name="order_created"), NOW)
    assert oai.validate_event(dict(base, type="custom", custom_event_name="-bad"), NOW)
    assert oai.validate_event(dict(base, type="app_opened", data={"type": "customer_action"}), NOW)


def test_batch_limits_and_duplicate_ids():
    with pytest.raises(HubError):
        oai.validate_batch([])
    with pytest.raises(HubError):
        oai.validate_batch([ev()] * 1001)
    r = oai.validate_batch([ev(), ev()], NOW)
    assert r["valid"] is False and r["duplicateIds"] == ["purchase:att1"]


def adapter(key="KEY123", status=200):
    http = FakeHttp({("POST", oai.ENDPOINT): (status, {"ok": True})})
    return oai.OpenAiAdsAdapter(lambda: key, http), http


def lead(**over):
    e = {"id": "lead-1", "type": "lead_created", "timestamp_ms": NOW, "action_source": "web", "source_url": "https://wecare.digital/",
         "data": {"type": "customer_action"}}
    e.update(over)
    return e
def test_server_validate_uses_validate_only_and_bearer_key():
    a, http = adapter()
    out = a.validate_events({"pixel_id": PIX, "events": [lead()], "server_validate": True})
    c = http.calls[0]
    assert out["serverValidated"]["validateOnly"] is True and c["json"]["validate_only"] is True
    assert c["url"] == "%s?pid=%s" % (oai.ENDPOINT, PIX) and c["headers"]["Authorization"] == "Bearer KEY123"
    assert c["json"]["integration_source"] == "wecare_platform_hub"


def test_invalid_events_never_reach_the_network():
    a, http = adapter()
    bad = ev(type="nope", id="x1")
    assert a.validate_events({"pixel_id": PIX, "events": [bad], "server_validate": True})["serverValidated"] is None
    with pytest.raises(HubError, match="validation"):
        a.send_events({"pixel_id": PIX, "events": [bad], "dry_run": False})
    assert http.calls == []


def test_send_is_dry_run_by_default_and_real_send_stores():
    a, http = adapter()
    assert a.send_events({"pixel_id": PIX, "events": [lead()]})["dryRun"] is True and http.calls == []
    out = a.send_events({"pixel_id": PIX, "events": [lead()], "dry_run": False})
    assert out["validateOnly"] is False and http.calls[0]["json"]["validate_only"] is False


def test_missing_key_rejected_key_and_pixel_errors_are_safe():
    a, _ = adapter(key="")
    with pytest.raises(HubError, match="not configured"):
        a.validate_events({"pixel_id": PIX, "events": [lead()], "server_validate": True})
    a, _ = adapter(status=401)
    with pytest.raises(HubError, match="rejected") as ei:
        a.validate_events({"pixel_id": PIX, "events": [lead()], "server_validate": True})
    assert "KEY123" not in str(ei.value)
    with pytest.raises(HubError, match="registered"):
        a.validate_events({"pixel_id": "Unknown12345", "events": [ev()]})


def test_tool_risks():
    a, _ = adapter()
    r = {t.name: t.risk for t in a.tools()}
    assert r == {"openai_ads_validate_events": core.READ, "openai_ads_audit_tracking": core.READ, "openai_ads_send_events": core.WRITE}
