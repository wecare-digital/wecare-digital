"""Owner rule: a complete customer profile is changed only through the WhatsApp Subscribe Flow.
No AWS or provider calls."""
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

ROOT = Path(__file__).resolve().parents[3]
SHARED = ROOT / "amplify" / "functions" / "shared"
if str(SHARED) not in sys.path:
    sys.path.insert(0, str(SHARED))
if importlib.util.find_spec("boto3") is None:  # pragma: no cover
    pytest.skip("boto3 unavailable", allow_module_level=True)

from lambda_utils import profile_lock  # noqa: E402

OWNER = "synthetic-owner"
COMPLETE_ROW = {"id": "contact-1", "checkoutCustomerId": OWNER, "firstName": "Asha", "lastName": "Rao",
                "companyName": "Acme", "designation": "Owner"}
ADDRESS = {"addressLine1": "1 Road", "addressLine2": "Block", "locality": "Area", "city": "Pune",
           "state": "MH", "postalCode": "411001", "country": "India", "countryCode": "IN"}


@pytest.fixture
def handler():
    path = ROOT / "amplify" / "functions" / "auth" / "customer-profile" / "handler.py"
    spec = importlib.util.spec_from_file_location("customer_profile_lock_under_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _setup(handler, monkeypatch, owned, address):
    upserts, audits = [], []
    session = SimpleNamespace(customer_id=OWNER, phone="+919999999999")
    monkeypatch.setattr(handler.customer_auth, "require_customer", lambda event: (session, None))
    monkeypatch.setattr(handler.identity, "normalize_phone_preserving_country", lambda phone: phone)
    monkeypatch.setattr(handler, "_owned_contact", lambda phone, cid: owned)
    monkeypatch.setattr(handler.contact_address, "from_contact", lambda row: address)
    monkeypatch.setattr(handler, "record_audit", lambda **kw: audits.append(kw) or "a1")
    monkeypatch.setattr(handler, "_promote_linked_orders", lambda *a, **k: 0)
    monkeypatch.setattr(handler, "_upsert_contact", lambda **kw: upserts.append(kw) or {"contactId": "contact-1"})
    return upserts, audits


def _call(handler, body):
    event = {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps(body),
             "headers": {"origin": "https://wecare.digital"}}
    response = handler.handler(event, None)
    return response["statusCode"], json.loads(response["body"])


@pytest.mark.parametrize("body", [{"fullName": "New Name"}, {"companyName": ""}, {"email": "a@b.co"},
                                  {"address": ADDRESS}, {"designation": "CEO"}])
def test_complete_profile_refuses_website_write(handler, monkeypatch, body):
    upserts, audits = _setup(handler, monkeypatch, dict(COMPLETE_ROW), ADDRESS)
    status, reply = _call(handler, body)
    assert status == 409 and reply["error"] == "PROFILE_LOCKED" and reply["route"] == "SUBSCRIBE"
    assert upserts == []
    assert audits and audits[0]["action"] == "customer.profile.write_refused"


def test_complete_profile_still_allows_identity_bootstrap(handler, monkeypatch):
    upserts, _ = _setup(handler, monkeypatch, dict(COMPLETE_ROW), ADDRESS)
    status, _body = _call(handler, {})
    assert status == 200 and len(upserts) == 1


def test_incomplete_profile_allows_first_completion(handler, monkeypatch):
    partial = {"id": "contact-1", "checkoutCustomerId": OWNER, "firstName": "Asha"}
    upserts, _ = _setup(handler, monkeypatch, partial, None)
    status, _body = _call(handler, {"fullName": "Asha Rao", "companyName": "Acme", "designation": "Owner"})
    assert status == 200 and len(upserts) == 1


def test_complete_details_without_address_is_not_locked(handler, monkeypatch):
    upserts, _ = _setup(handler, monkeypatch, dict(COMPLETE_ROW), None)
    status, _body = _call(handler, {"fullName": "Asha Rao"})
    assert status == 200 and len(upserts) == 1


def test_completeness_rule_is_shared_with_checkout():
    source = (ROOT / "amplify" / "functions" / "ecommerce" / "checkout" / "handler.py").read_text()
    assert "profile_lock.profile_complete(row)" in source and "profile_lock.address_complete(address)" in source
    assert profile_lock.is_locked(COMPLETE_ROW, ADDRESS)
    assert not profile_lock.is_locked({**COMPLETE_ROW, "designation": " "}, ADDRESS)
    assert not profile_lock.is_locked(COMPLETE_ROW, {**ADDRESS, "postalCode": "12"})


def test_subscribe_flow_writes_contact_directly_not_via_website_route():
    source = (ROOT / "amplify" / "functions" / "messaging" / "whatsapp-business-api" / "flows"
              / "subscribe_profile.py").read_text()
    assert "profile_lock" not in source and "customer/profile" not in source
    assert "update_item" in source


def test_staff_edit_is_not_locked_and_records_actor():
    source = (ROOT / "amplify" / "functions" / "core" / "contacts" / "handler.py").read_text()
    assert "profile_lock" not in source
    assert "staff.contact.profile_updated" in source and "actor=str(_auth.get('username')" in source
