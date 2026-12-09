"""Checkout legal gate: behavior of `_legal_accepted` and the 409 in `_website_prepare`.

No AWS calls. Skipped when the checkout handler cannot be imported in a bare environment.
"""
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest

from test_legal_acceptance import OWNER, ROOT, la  # noqa: F401  (also stubs boto3 when absent)

CHECKOUT = ROOT / "amplify" / "functions" / "ecommerce" / "checkout"


def _extend_boto3_stub():
    """Add the extra boto3 modules the checkout handler imports, only when boto3 is stubbed."""
    from unittest.mock import MagicMock
    boto3 = sys.modules.get("boto3")
    if boto3 is None or getattr(boto3, "__file__", None):
        return
    dynamodb = sys.modules["boto3.dynamodb"]
    dynamodb.__path__ = []
    types = ModuleType("boto3.dynamodb.types")
    types.TypeDeserializer = MagicMock()
    types.TypeSerializer = MagicMock()
    dynamodb.types = types
    sys.modules["boto3.dynamodb.types"] = types


@pytest.fixture
def checkout(monkeypatch):
    _extend_boto3_stub()
    monkeypatch.syspath_prepend(str(CHECKOUT))
    spec = importlib.util.spec_from_file_location("checkout_handler_under_test", CHECKOUT / "handler.py")
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception as exc:  # noqa: BLE001 - dependencies missing in a bare environment
        pytest.skip("checkout handler unavailable: " + repr(exc))
    return module


IDENTITY = SimpleNamespace(customer_id=OWNER, phone="+919999999999")


class FakeContacts:
    def __init__(self, row):
        self.row, self.reads = row, []

    def get_item(self, **kwargs):
        self.reads.append(kwargs)
        return {"Item": self.row}


def _accepted_row(**extra):
    return {"id": "c1", "checkoutCustomerId": OWNER,
            la.ATTRIBUTE: la.build_record(customer_id=OWNER, now=100), **extra}


def test_fast_answer_yes_skips_consistent_read(checkout, monkeypatch):
    table = FakeContacts(None)
    monkeypatch.setattr(checkout, "_table", lambda name: table)
    assert checkout._legal_accepted(IDENTITY, _accepted_row()) is True
    assert table.reads == []


def test_stale_index_row_is_rechecked_with_consistent_read(checkout, monkeypatch):
    table = FakeContacts(_accepted_row())
    monkeypatch.setattr(checkout, "_table", lambda name: table)
    monkeypatch.setattr(checkout.contact_key, "resolve", lambda row: "c1")
    stale = {"id": "c1", "checkoutCustomerId": OWNER}
    assert checkout._legal_accepted(IDENTITY, stale) is True
    assert table.reads[0]["ConsistentRead"] is True


@pytest.mark.parametrize("fresh", [
    {"id": "c1", "checkoutCustomerId": OWNER},
    {"id": "c1", "checkoutCustomerId": "someone-else", la.ATTRIBUTE: la.build_record(customer_id=OWNER, now=1)},
])
def test_not_accepted_or_foreign_row_is_refused(checkout, monkeypatch, fresh):
    monkeypatch.setattr(checkout, "_table", lambda name: FakeContacts(fresh))
    monkeypatch.setattr(checkout.contact_key, "resolve", lambda row: "c1")
    assert checkout._legal_accepted(IDENTITY, {"id": "c1", "checkoutCustomerId": OWNER}) is False


def test_soft_deleted_row_is_refused(checkout, monkeypatch):
    monkeypatch.setattr(checkout, "_table", lambda name: FakeContacts(_accepted_row(deletedAt=5)))
    monkeypatch.setattr(checkout.contact_key, "resolve", lambda row: "c1")
    assert checkout._legal_accepted(IDENTITY, {"id": "c1", "checkoutCustomerId": OWNER}) is False


def test_legacy_row_without_acceptance_and_no_profile(checkout, monkeypatch):
    monkeypatch.setattr(checkout, "_table", lambda name: FakeContacts({}))
    monkeypatch.setattr(checkout.contact_key, "resolve", lambda row: "")
    assert checkout._legal_accepted(IDENTITY, {"id": "c1"}) is False
    assert checkout._legal_accepted(IDENTITY, None) is False


def test_required_body_names_current_versions(checkout):
    body = checkout._legal_required_body()
    assert body["error"] == "LEGAL_ACCEPTANCE_REQUIRED" and body["legalVersions"] == la.current_versions()


class _PastGate(Exception):
    pass


def _prepare_setup(checkout, monkeypatch, profile, consistent_row):
    monkeypatch.setattr(checkout.short_purchase, "one_unit_lines", lambda lines: True)
    monkeypatch.setattr(checkout.service_requests, "checkout_preflight", lambda lines, body: None)
    monkeypatch.setattr(checkout, "_verify_vault_website_renewal", lambda *a, **k: None)
    monkeypatch.setattr(checkout, "_checkout_profile", lambda identity: profile)
    monkeypatch.setattr(checkout.contact_address, "from_contact", lambda row: {"x": 1})
    monkeypatch.setattr(checkout, "_website_profile_complete", lambda row: True)
    monkeypatch.setattr(checkout, "_website_address_complete", lambda addr: True)
    monkeypatch.setattr(checkout.contact_key, "resolve", lambda row: "c1")
    monkeypatch.setattr(checkout, "_table", lambda name: FakeContacts(consistent_row))
    # Anything the gate lets through reaches the delivery step; make that observable.
    def reached(*a, **k):
        raise _PastGate()
    monkeypatch.setattr(checkout, "_basket_requires_delivery", reached)


BODY = {"lineItems": [{"catalogReference": {"catalogItemId": "x"}, "quantity": 1}], "requestKey": "k"}


def test_prepare_returns_409_without_acceptance(checkout, monkeypatch):
    profile = {"id": "c1", "checkoutCustomerId": OWNER}
    _prepare_setup(checkout, monkeypatch, profile, profile)
    response = checkout._website_prepare(IDENTITY, dict(BODY), "https://wecare.digital")
    assert response["statusCode"] == 409
    assert json.loads(response["body"])["error"] == "LEGAL_ACCEPTANCE_REQUIRED"


def test_prepare_passes_gate_with_acceptance(checkout, monkeypatch):
    _prepare_setup(checkout, monkeypatch, _accepted_row(), _accepted_row())
    with pytest.raises(_PastGate):
        checkout._website_prepare(IDENTITY, dict(BODY), "https://wecare.digital")


def test_prepare_passes_gate_when_only_consistent_read_shows_acceptance(checkout, monkeypatch):
    stale = {"id": "c1", "checkoutCustomerId": OWNER}
    _prepare_setup(checkout, monkeypatch, stale, _accepted_row())
    with pytest.raises(_PastGate):
        checkout._website_prepare(IDENTITY, dict(BODY), "https://wecare.digital")


def _submit_event():
    return {"requestContext": {"http": {"method": "POST", "path": "/api/ecommerce/checkout"}},
            "rawPath": "/api/ecommerce/checkout", "headers": {"origin": "https://wecare.digital"},
            "body": json.dumps({"action": "website-nonpayment-submit", "service": "referral"})}


def _handler_setup(checkout, monkeypatch, profile):
    monkeypatch.setattr(checkout.customer_auth, "require_customer", lambda event: (IDENTITY, None))
    monkeypatch.setattr(checkout, "_checkout_profile", lambda identity: profile)
    monkeypatch.setattr(checkout, "_table", lambda name: FakeContacts(profile))
    monkeypatch.setattr(checkout.contact_key, "resolve", lambda row: "c1")
    from lambda_utils.ecommerce import website_nonpayment
    calls = []

    def dispatch(*args, **kwargs):
        calls.append(args)
        return 200, {"status": "SUBMITTED"}
    monkeypatch.setattr(website_nonpayment, "dispatch", dispatch)
    monkeypatch.setattr(checkout, "_verified_dues_owner", lambda identity: "owner")
    monkeypatch.setattr(checkout, "_keys_table", lambda: None)
    monkeypatch.setattr(checkout, "_orders_table", lambda: None)
    return calls


def test_nonpayment_submit_returns_409_without_acceptance(checkout, monkeypatch):
    calls = _handler_setup(checkout, monkeypatch, {"id": "c1", "checkoutCustomerId": OWNER})
    response = checkout.handler(_submit_event(), None)
    assert response["statusCode"] == 409
    assert json.loads(response["body"])["error"] == "LEGAL_ACCEPTANCE_REQUIRED"
    assert calls == []


def test_nonpayment_submit_proceeds_with_acceptance(checkout, monkeypatch):
    calls = _handler_setup(checkout, monkeypatch, _accepted_row())
    response = checkout.handler(_submit_event(), None)
    assert response["statusCode"] == 200 and len(calls) == 1


def test_nonpayment_readiness_is_not_gated(checkout, monkeypatch):
    calls = _handler_setup(checkout, monkeypatch, {"id": "c1", "checkoutCustomerId": OWNER})
    event = _submit_event()
    event["body"] = json.dumps({"action": "website-nonpayment-readiness", "service": "referral"})
    assert checkout.handler(event, None)["statusCode"] == 200 and len(calls) == 1
