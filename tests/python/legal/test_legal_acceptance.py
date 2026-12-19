"""Versioned legal acceptance: pure rules, the profile handler action and version parity.

No AWS or provider calls. boto3 is stubbed only when it is not installed.
"""
import importlib.util
import json
import re
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import MagicMock

import pytest

ROOT = Path(__file__).resolve().parents[3]
SHARED = ROOT / "amplify" / "functions" / "shared"
if str(SHARED) not in sys.path:
    sys.path.insert(0, str(SHARED))


def _stub_boto3_if_missing():
    """The lambda_utils package imports boto3 at import time. Stub it only when absent."""
    if importlib.util.find_spec("boto3") is not None:
        return
    boto3 = ModuleType("boto3")
    boto3.resource = MagicMock()
    boto3.client = MagicMock()
    boto3.session = MagicMock()
    dynamodb = ModuleType("boto3.dynamodb")
    conditions = ModuleType("boto3.dynamodb.conditions")
    conditions.Key = MagicMock()
    conditions.Attr = MagicMock()
    boto3.dynamodb = dynamodb
    dynamodb.conditions = conditions
    botocore = ModuleType("botocore")
    exceptions = ModuleType("botocore.exceptions")
    exceptions.ClientError = type("ClientError", (Exception,), {})
    config = ModuleType("botocore.config")
    config.Config = MagicMock()
    botocore.exceptions = exceptions
    botocore.config = config
    sys.modules.update({"botocore": botocore, "botocore.exceptions": exceptions,
                        "botocore.config": config})
    sys.modules.update({"boto3": boto3, "boto3.dynamodb": dynamodb,
                        "boto3.dynamodb.conditions": conditions})


_stub_boto3_if_missing()
from lambda_utils import legal_acceptance as la  # noqa: E402

VERSIONS = la.current_versions()
OWNER = "synthetic-owner"


def test_ts_and_python_versions_match():
    source = (ROOT / "src" / "lib" / "legalDocuments.ts").read_text()
    for doc_id, version in la.LEGAL_DOCUMENTS.items():
        match = re.search(doc_id + r": \{ version: '([^']+)'", source)
        assert match and match.group(1) == version, doc_id


def test_validate_submitted_requires_exact_current_versions():
    assert la.validate_submitted(dict(VERSIONS)) == VERSIONS
    with pytest.raises(la.StaleOrInvalidVersion):
        la.validate_submitted({"terms": "1999-01", "privacy": VERSIONS["privacy"]})
    with pytest.raises(la.StaleOrInvalidVersion):
        la.validate_submitted({"terms": VERSIONS["terms"]})
    with pytest.raises(la.StaleOrInvalidVersion):
        la.validate_submitted({**VERSIONS, "extra": "x"})
    with pytest.raises(la.StaleOrInvalidVersion):
        la.validate_submitted("terms")


def test_record_has_version_timestamp_and_identity():
    record = la.build_record(customer_id=OWNER, now=1700000000)
    assert record["customerId"] == OWNER
    for doc_id, version in VERSIONS.items():
        assert record["documents"][doc_id] == {"version": version, "acceptedAt": 1700000000,
                                               "basis": la.BASIS[doc_id]}
    assert la.is_current({la.ATTRIBUTE: record})
    with pytest.raises(ValueError):
        la.build_record(customer_id="", now=1)


def test_is_current_rejects_missing_old_or_malformed():
    assert not la.is_current(None)
    assert not la.is_current({})
    old = la.build_record(customer_id=OWNER, now=5)
    old["documents"]["terms"]["version"] = "1999-01"
    assert not la.is_current({la.ATTRIBUTE: old})
    no_time = la.build_record(customer_id=OWNER, now=5)
    no_time["documents"]["privacy"]["acceptedAt"] = 0
    assert not la.is_current({la.ATTRIBUTE: no_time})
    anonymous = la.build_record(customer_id=OWNER, now=5)
    anonymous["customerId"] = ""
    assert not la.is_current({la.ATTRIBUTE: anonymous})


def test_status_payload_never_echoes_identity():
    row = {la.ATTRIBUTE: la.build_record(customer_id=OWNER, now=9)}
    payload = la.status_payload(row)
    assert payload["legalAccepted"] is True and payload["legalAcceptedAt"] == 9
    assert OWNER not in json.dumps(payload)
    assert la.status_payload({})["legalAccepted"] is False


# ---- profile handler action -------------------------------------------------------------

@pytest.fixture
def handler(monkeypatch):
    path = ROOT / "amplify" / "functions" / "auth" / "customer-profile" / "handler.py"
    spec = importlib.util.spec_from_file_location("customer_profile_handler_under_test", path)
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except ImportError as exc:  # pragma: no cover - dependency missing in a bare environment
        pytest.skip("handler dependencies unavailable: " + str(exc))
    return module


class FakeTable:
    def __init__(self):
        self.updates = []

    def update_item(self, **kwargs):
        self.updates.append(kwargs)


def _setup(handler, monkeypatch, owned):
    table = FakeTable()
    audits = []
    session = SimpleNamespace(customer_id=OWNER, phone="+919999999999")
    monkeypatch.setattr(handler.customer_auth, "require_customer", lambda event: (session, None))
    monkeypatch.setattr(handler.identity, "normalize_phone_preserving_country", lambda phone: phone)
    monkeypatch.setattr(handler, "_owned_contact", lambda phone, cid: owned)
    monkeypatch.setattr(handler, "_table", lambda name: table)
    monkeypatch.setattr(handler, "record_audit", lambda **kw: audits.append(kw) or "audit-1")
    return table, audits


def _call(handler, body):
    event = {"requestContext": {"http": {"method": "POST"}}, "body": json.dumps(body),
             "headers": {"origin": "https://wecare.digital"}}
    response = handler.handler(event, None)
    return response["statusCode"], json.loads(response["body"])


def test_record_uses_session_identity_and_writes_once(handler, monkeypatch):
    owned = {"id": "contact-1", "checkoutCustomerId": OWNER}
    table, audits = _setup(handler, monkeypatch, owned)
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 200 and body["legalAccepted"] is True
    assert len(table.updates) == 1 and len(audits) == 1
    update = table.updates[0]
    record = update["ExpressionAttributeValues"][":record"]
    assert record["customerId"] == OWNER
    assert update["ExpressionAttributeValues"][":owner"] == OWNER
    assert record["documents"]["terms"]["version"] == VERSIONS["terms"]
    assert record["acceptedAt"] > 0


def test_record_is_idempotent_when_current(handler, monkeypatch):
    owned = {"id": "contact-1", "checkoutCustomerId": OWNER,
             la.ATTRIBUTE: la.build_record(customer_id=OWNER, now=100)}
    table, audits = _setup(handler, monkeypatch, owned)
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 200 and body["legalAccepted"] is True
    assert table.updates == [] and audits == []


def test_stale_version_is_refused_without_write(handler, monkeypatch):
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "recordLegalAcceptance",
                                   "documents": {"terms": "1999-01", "privacy": VERSIONS["privacy"]}})
    assert status == 409 and body["error"] == "LEGAL_VERSION_STALE"
    assert table.updates == [] and audits == []


def test_identity_fields_in_body_are_refused(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS),
                                   "customerId": "someone-else"})
    assert status == 400 and body["error"] == "UNEXPECTED_FIELD"
    assert table.updates == []


def test_requires_owned_profile_row(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, None)
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 409 and body["error"] == "PROFILE_REQUIRED"
    assert table.updates == []


def test_status_read_does_not_write(handler, monkeypatch):
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "legalAcceptanceStatus"})
    assert status == 200 and body["legalAccepted"] is False
    assert table.updates == [] and audits == []


@pytest.mark.parametrize("extra", [{"acceptanceMethod": "pay-click"},
                                   {"documents": dict(VERSIONS)},
                                   {"confirmations": {"termsAgreed": True, "privacyAcknowledged": True}}])
def test_status_read_cannot_carry_acceptance_fields(handler, monkeypatch, extra):
    # The read is what a page may call on load. It must never become a record, even when a
    # client attaches the fields a pay click sends.
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "legalAcceptanceStatus", **extra})
    assert status == 400 and body["error"] == "UNEXPECTED_FIELD"
    assert table.updates == [] and audits == []


def test_audit_unavailable_keeps_acceptance_and_logs_marker(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    monkeypatch.setattr(handler, "record_audit", lambda **kw: None)
    logged = []
    monkeypatch.setattr(handler.logger, "error", lambda message, *a, **k: logged.append(message))
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 200 and body["legalAccepted"] is True and len(table.updates) == 1
    assert any("legal_acceptance_audit_missing" in m for m in logged)


def test_failed_write_leaves_no_audit_entry(handler, monkeypatch):
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})

    def boom(**kwargs):
        raise RuntimeError("write failed")

    table.update_item = boom
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 500 and audits == []


def test_write_condition_covers_owner_soft_delete_and_prior_acceptance(handler, monkeypatch):
    first, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    cond = first.updates[0]["ConditionExpression"]
    assert "checkoutCustomerId = :owner" in cond and "deletedAt" in cond
    assert "attribute_not_exists(#a)" in cond

    old = {"customerId": OWNER, "acceptedAt": 50, "documents": {"terms": {"version": "2025-01",
           "acceptedAt": 50}, "privacy": {"version": "2025-01", "acceptedAt": 50}}}
    second, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER, la.ATTRIBUTE: old})
    _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    update = second.updates[0]
    assert "#a.acceptedAt = :prior" in update["ConditionExpression"]
    assert update["ExpressionAttributeValues"][":prior"] == 50
    assert update["ExpressionAttributeValues"][":history"] == [old]


class _ConditionalFailure(Exception):
    response = {"Error": {"Code": "ConditionalCheckFailedException"}}


def _conflict_setup(handler, monkeypatch, consistent_row):
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    reads = []

    def lose(**kwargs):
        raise _ConditionalFailure()

    def get_item(**kwargs):
        reads.append(kwargs)
        return {"Item": consistent_row}

    table.update_item = lose
    table.get_item = get_item
    return reads, audits


def test_conditional_failure_after_concurrent_accept_returns_200(handler, monkeypatch):
    row = {"id": "c", "checkoutCustomerId": OWNER,
           la.ATTRIBUTE: la.build_record(customer_id=OWNER, now=100)}
    reads, audits = _conflict_setup(handler, monkeypatch, row)
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 200 and body["legalAccepted"] is True
    assert reads and reads[0]["ConsistentRead"] is True and audits == []


def test_conditional_failure_without_acceptance_returns_409_not_500(handler, monkeypatch):
    reads, _ = _conflict_setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 409 and body["error"] == "LEGAL_ACCEPTANCE_CONFLICT"


def test_is_current_rejects_acceptance_from_previous_owner():
    record = la.build_record(customer_id="cust-old", now=1_700_000_000)
    assert la.is_current({la.ATTRIBUTE: record, "checkoutCustomerId": "cust-old"})
    assert not la.is_current({la.ATTRIBUTE: record, "checkoutCustomerId": "cust-new"})


# ---- consent vs acknowledgement, backward compatibility, version parity, token binding --------

def test_record_distinguishes_terms_agreement_from_privacy_acknowledgement():
    record = la.build_record(customer_id=OWNER, now=7)
    assert record["documents"]["terms"]["basis"] == "agreement"
    assert record["documents"]["privacy"]["basis"] == "acknowledgement"


def test_legacy_record_without_basis_stays_current():
    legacy = {"customerId": OWNER, "acceptedAt": 5, "source": "website_checkout",
              "documents": {d: {"version": v, "acceptedAt": 5} for d, v in VERSIONS.items()}}
    assert la.is_current({la.ATTRIBUTE: legacy})


def test_versions_match_published_document_dates():
    for doc_id, const in (("terms", "TERMS_UPDATED"), ("privacy", "PRIVACY_UPDATED")):
        source = (ROOT / "src" / "content" / "legal" / (doc_id + ".ts")).read_text()
        match = re.search(const + r" = '([^']+)'", source)
        assert match and match.group(1) == la.LEGAL_DOCUMENTS[doc_id], doc_id


def test_confirmations_optional_but_must_be_both_true_when_sent():
    la.validate_confirmations(None)
    la.validate_confirmations({"termsAgreed": True, "privacyAcknowledged": True})
    for bad in ({"termsAgreed": True}, {"termsAgreed": True, "privacyAcknowledged": False},
                {"termsAgreed": True, "privacyAcknowledged": "yes"}, "x"):
        with pytest.raises(la.StaleOrInvalidVersion):
            la.validate_confirmations(bad)


def test_handler_records_basis_and_accepts_confirmations(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, _body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS),
                                    "confirmations": {"termsAgreed": True, "privacyAcknowledged": True}})
    assert status == 200
    record = table.updates[0]["ExpressionAttributeValues"][":record"]
    assert record["documents"]["terms"]["basis"] == "agreement"
    assert record["documents"]["privacy"]["basis"] == "acknowledgement"


def test_handler_refuses_partial_confirmations_without_write(handler, monkeypatch):
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS),
                                   "confirmations": {"termsAgreed": True, "privacyAcknowledged": False}})
    assert status == 400 and body["error"] == "CONFIRMATIONS_INVALID"
    assert table.updates == [] and audits == []


def test_unauthenticated_request_is_refused_before_any_read_or_write(handler, monkeypatch):
    table = FakeTable()
    reads = []
    monkeypatch.setattr(handler, "_table", lambda name: table)
    monkeypatch.setattr(handler, "_owned_contact", lambda phone, cid: reads.append((phone, cid)))

    def deny(event):
        raise handler.customer_auth.CustomerNotAuthenticated()

    monkeypatch.setattr(handler.customer_auth, "authenticate", deny)
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 401 and reads == [] and table.updates == []


def test_identity_comes_only_from_verified_token(handler, monkeypatch):
    """The verified identity drives the ownership lookup and the stored customerId."""
    table = FakeTable()
    lookups = []
    session = SimpleNamespace(customer_id=OWNER, phone="+919999999999")
    monkeypatch.setattr(handler.customer_auth, "authenticate", lambda event: session)
    monkeypatch.setattr(handler.identity, "normalize_phone_preserving_country", lambda phone: phone)

    def owned(phone, customer_id):
        lookups.append((phone, customer_id))
        return {"id": "c", "checkoutCustomerId": customer_id}

    monkeypatch.setattr(handler, "_owned_contact", owned)
    monkeypatch.setattr(handler, "_table", lambda name: table)
    monkeypatch.setattr(handler, "record_audit", lambda **kw: "a")
    status, _ = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 200 and lookups == [("+919999999999", OWNER)]
    assert table.updates[0]["ExpressionAttributeValues"][":record"]["customerId"] == OWNER


def test_contact_owned_by_another_customer_cannot_be_accepted(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, None)  # ownership lookup finds no row for this identity
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 409 and body["error"] == "PROFILE_REQUIRED" and table.updates == []


# --- Rows read back through boto3 carry Decimal numbers (18 Dec 2026 checkout outage) --------
def test_is_current_accepts_decimal_timestamps_as_read_from_dynamodb():
    from decimal import Decimal
    from lambda_utils import legal_acceptance as la
    row = {"checkoutCustomerId": "c1", la.ATTRIBUTE: {
        "customerId": "c1", "acceptedAt": Decimal(1797601061),
        "documents": {d: {"version": v, "acceptedAt": Decimal(1797601061)}
                      for d, v in la.LEGAL_DOCUMENTS.items()}}}
    assert la.is_current(row) is True


def test_epoch_seconds_rejects_non_integral_bool_and_non_positive():
    from decimal import Decimal
    from lambda_utils import legal_acceptance as la
    assert la.epoch_seconds(Decimal("1797601061")) == 1797601061
    assert la.epoch_seconds(1797601061) == 1797601061
    for bad in (True, False, 0, -5, Decimal("0"), Decimal("1.5"), Decimal("NaN"), "1797601061", None, 1.0):
        assert la.epoch_seconds(bad) is None
def test_acceptance_method_allowlist():
    assert la.validate_acceptance_method(None) is None
    assert la.validate_acceptance_method("pay-click") == "pay-click"
    assert la.validate_acceptance_method("checkbox") == "checkbox"
    for bad in ("", "Pay-Click", "click", 1, True, ["checkbox"], {"a": 1}):
        with pytest.raises(la.StaleOrInvalidVersion):
            la.validate_acceptance_method(bad)
def test_record_stores_method_only_when_supplied_and_versions_unchanged():
    legacy = la.build_record(customer_id=OWNER, now=100)
    assert "acceptanceMethod" not in legacy
    with_method = la.build_record(customer_id=OWNER, now=100, acceptance_method="pay-click")
    assert with_method["acceptanceMethod"] == "pay-click"
    assert {k: v for k, v in with_method.items() if k != "acceptanceMethod"} == legacy
    assert la.is_current({la.ATTRIBUTE: with_method, "checkoutCustomerId": OWNER})
def test_handler_persists_acceptance_method_and_history_carries_it(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, _body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS),
                                    "acceptanceMethod": "pay-click"})
    assert status == 200
    assert table.updates[0]["ExpressionAttributeValues"][":record"]["acceptanceMethod"] == "pay-click"
    # A stale record moves whole into history, so the method stays with the old evidence.
    old = {"customerId": OWNER, "acceptedAt": 5, "acceptanceMethod": "checkbox",
           "documents": {"terms": {"version": "2025-01-01", "acceptedAt": 5},
                         "privacy": {"version": "2025-01-01", "acceptedAt": 5}}}
    table2, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER, la.ATTRIBUTE: old})
    status, _body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS),
                                    "acceptanceMethod": "checkbox"})
    values = table2.updates[0]["ExpressionAttributeValues"]
    assert status == 200 and values[":history"][-1]["acceptanceMethod"] == "checkbox"
    assert values[":record"]["acceptanceMethod"] == "checkbox"
def test_handler_legacy_request_without_method_writes_no_method(handler, monkeypatch):
    table, _ = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, _body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS)})
    assert status == 200
    assert "acceptanceMethod" not in table.updates[0]["ExpressionAttributeValues"][":record"]
@pytest.mark.parametrize("bad", ["admin", "", "PAY-CLICK", 7, ["pay-click"], True])
def test_handler_rejects_unknown_acceptance_method_without_write(handler, monkeypatch, bad):
    table, audits = _setup(handler, monkeypatch, {"id": "c", "checkoutCustomerId": OWNER})
    status, body = _call(handler, {"action": "recordLegalAcceptance", "documents": dict(VERSIONS),
                                   "acceptanceMethod": bad})
    assert status == 400 and body["error"] == "ACCEPTANCE_METHOD_INVALID"
    assert table.updates == [] and audits == []
