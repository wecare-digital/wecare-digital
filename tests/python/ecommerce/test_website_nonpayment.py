"""Synthetic owner-bound native form acceptance. No AWS/provider calls."""
from types import SimpleNamespace

import pytest

from lambda_utils import flow_completion
from lambda_utils.ecommerce import order_keys, website_nonpayment as web


class Table:
    def __init__(self, pk):
        self.pk = pk
        self.rows = {}
        self.puts = 0

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        return {"Item": self.rows.get(Key[self.pk], {})}

    def put_item(self, *, Item, **kwargs):
        assert kwargs.get("ConditionExpression")
        self.rows[Item[self.pk]] = dict(Item)
        self.puts += 1


@pytest.fixture
def setup(monkeypatch):
    for version, flag in web.SERVICES.values():
        monkeypatch.setenv(flag, version)
    monkeypatch.setenv(web.REFERRAL_CONSENT_FLAG, web.REFERRAL_CONSENT_VERSION)
    owner = SimpleNamespace(customer_id="synthetic-owner", contact_id="synthetic-contact",
                            customer_uuid="synthetic-uuid", phone="+919999999999")
    keys, orders, submissions = Table("orderId"), Table("orderId"), Table("submissionId")
    number = "WD-ORD-TEST2345"
    assert order_keys.is_public_order_number(number)
    keys.rows[order_keys.ORDER_NUMBER_PREFIX + number] = {"orderIdRef": "synthetic-order"}
    orders.rows["synthetic-order"] = {"orderId": "synthetic-order", "customerId": owner.customer_id,
                                     "contactId": owner.contact_id, "orderNumber": number}
    calls = []

    def claim(**data):
        calls.append(data)
        assert data["channel"] == "website"
        assert data["requires_payment"] is False
        expected_ttl = flow_completion.DEFAULT_TTL_SECONDS if data["flow_type"] == "referral" else 0
        assert data["ttl_seconds"] == expected_ttl
        submissions.rows[data["submission_id"]] = {
            "submissionId": data["submission_id"], "contactId": data["contact_id"],
            "flowCode": data["flow_code"], "channel": data["channel"],
            "paymentRequired": data["requires_payment"], **data["extra"]}
        return SimpleNamespace(status="created")

    def run(body, **overrides):
        return web.dispatch(body, **{
            "owner": owner, "keys": keys, "orders": orders, "submissions": submissions,
            "now": 86400, "claim": claim, **overrides})
    return SimpleNamespace(run=run, owner=owner, keys=keys, orders=orders, submissions=submissions,
                           number=number, calls=calls)


def idea(**changes):
    return {"action": "website-nonpayment-submit", "service": "leave-review",
            "clickKey": "1" * 32, "topic": "improvement", "idea": "A synthetic idea", **changes}


def track(number, **changes):
    return {"action": "website-nonpayment-submit", "service": "shipments-track",
            "clickKey": "2" * 32, "orderNumber": number, "note": "A synthetic tracking note", **changes}


def test_disabled_gate_never_writes(setup, monkeypatch):
    monkeypatch.delenv("WEBSITE_F002_ENABLED")
    assert setup.run({"action": "website-nonpayment-readiness", "service": "leave-review"}) == (
        200, {"contract": "F002-website-v1", "available": False})
    assert setup.run(idea())[0] == 503
    assert not setup.calls and not setup.keys.puts


def test_private_idea_exact_replay(setup):
    first = setup.run(idea())
    assert first[0] == 200 and first[1]["status"] == "SUBMITTED"
    assert setup.run(idea()) == first
    assert len(setup.calls) == setup.keys.puts == 1
    saved = setup.submissions.rows[first[1]["reference"]]
    assert saved["visibility"] == "private" and saved["reviewType"] == "customer_idea"
    assert saved["source"] == "website"
    assert setup.run(idea(idea="different text"))[0] == 409
    assert len(setup.calls) == 1


def test_tracking_is_linked_to_owned_order(setup):
    first = setup.run(track(setup.number))
    assert first[0] == 200
    saved = setup.submissions.rows[first[1]["reference"]]
    assert saved["orderId"] == "synthetic-order" and saved["targetReference"] == setup.number
    assert setup.run(track(setup.number)) == first
    assert len(setup.calls) == 1
    setup.orders.rows["synthetic-order"]["customerId"] = "other-owner"
    assert setup.run(track(setup.number, clickKey="3" * 32))[0] == 404
    assert len(setup.calls) == 1


@pytest.mark.parametrize("payload", [
    idea(idea=""), idea(idea="x" * 2001), idea(topic="unapproved"),
    idea(customerId="forged"), idea(clickKey="bad"), idea(idea="\u0000bad"),
    track("WD-ORD-TEST2345", note="x" * 301),
    track("WD-ORD-TEST2345", contactId="forged"),
])
def test_strict_validation_before_writes(setup, payload):
    assert setup.run(payload)[0] == 400
    assert not setup.calls and not setup.keys.puts


def test_daily_cap_does_not_block_replay(setup):
    first = setup.run(idea())
    for n in range(2, web.DAILY_LIMIT + 1):
        assert setup.run(idea(clickKey=f"{n:032x}"))[0] == 200
    assert setup.run(idea(clickKey="f" * 32))[0] == 429
    assert setup.run(idea()) == first
    assert len(setup.calls) == web.DAILY_LIMIT


def test_failed_write_never_returns_success(setup):
    failed = lambda **data: SimpleNamespace(status="error")
    assert setup.run(idea(), claim=failed)[0] == 503
    assert not setup.submissions.rows


def referral(**changes):
    return {"action": "website-nonpayment-submit", "service": "referral",
            "clickKey": "a" * 32, "referred_name": "Synthetic referral",
            "referred_whatsapp": "+12025550123", "referral_details": "Synthetic fixture only",
            "permission_confirmed": True, "consentVersion": web.REFERRAL_CONSENT_VERSION, **changes}


def test_referral_requires_independent_consent_gate(setup, monkeypatch):
    monkeypatch.delenv(web.REFERRAL_CONSENT_FLAG)
    assert setup.run({"action": "website-nonpayment-readiness", "service": "referral"}) == (
        200, {"contract": "F008-website-v1", "available": False})
    assert setup.run(referral())[0] == 503
    assert not setup.calls and not setup.keys.puts


@pytest.mark.parametrize("changes", [
    {"permission_confirmed": False}, {"permission_confirmed": "true"},
    {"consentVersion": "stale"}, {"marketingOptIn": True},
    {"referred_whatsapp": "123"}, {"referred_name": ""},
    {"referral_details": "x" * 301}, {"customerId": "foreign"},
])
def test_referral_refuses_unapproved_or_invalid_data(setup, changes):
    assert setup.run(referral(**changes))[0] == 400
    assert not setup.calls and not setup.keys.puts


def test_referral_is_private_owner_bound_and_idempotent(setup):
    first = setup.run(referral())
    assert first[0] == 200
    assert setup.run(referral()) == first
    saved = setup.submissions.rows[first[1]["reference"]]
    assert saved["flowCode"] == "WD-F008-REFERRAL"
    assert saved["marketingOptIn"] is False and saved["visibility"] == "private"
    assert saved["referralConsentScope"] == "number_shared_for_referral"
    assert saved["referralConsentVersion"] == web.REFERRAL_CONSENT_VERSION
    assert saved["customerId"] == setup.owner.customer_id
    assert len(setup.calls) == setup.keys.puts == 1
    assert setup.run(referral(referral_details="Changed fixture"))[0] == 409


def test_referral_stale_disclosure_approval_cannot_enable_revision(setup, monkeypatch):
    monkeypatch.setenv(web.REFERRAL_CONSENT_FLAG, "F008-website-sharing-consent-v1")
    assert setup.run({"action": "website-nonpayment-readiness", "service": "referral"}) == (
        200, {"contract": "F008-website-v1", "available": False})
    assert setup.run(referral())[0] == 503
    assert not setup.calls and not setup.keys.puts


def test_referral_stale_client_disclosure_cannot_submit(setup):
    assert setup.run(referral(consentVersion="F008-website-sharing-consent-v1"))[0] == 400
    assert not setup.calls and not setup.keys.puts


@pytest.mark.parametrize("factory", [idea, referral])
def test_optional_order_context_is_owner_verified_and_frozen(setup, factory):
    body = factory(orderNumber=setup.number)
    first = setup.run(body)
    assert first[0] == 200
    row = setup.submissions.rows[first[1]["reference"]]
    assert row["customerId"] == setup.owner.customer_id
    assert row["orderId"] == "synthetic-order" and row["orderNumber"] == setup.number
    assert setup.run(body) == first
    assert setup.run(factory())[0] == 409
    setup.orders.rows["synthetic-order"]["customerId"] = "foreign-owner"
    assert setup.run(factory(orderNumber=setup.number, clickKey="9" * 32))[0] == 404
    assert len(setup.calls) == 1
