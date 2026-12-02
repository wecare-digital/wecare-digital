"""Offline validation of native pickup gates, intent and saved form binding."""
import json
from datetime import date, timedelta

import pytest

from lambda_utils.ecommerce import pickup_activation, service_requests, website_pickup as pickup
from lambda_utils.ecommerce import website_submit_request as requests


def fields(**changes):
    return {
        "pickup_address": "Synthetic address",
        "preferred_date": (date.today() + timedelta(days=2)).isoformat(),
        "pickup_window": "morning",
        "package_description": "Synthetic parcel",
        **changes,
    }


def test_gates_are_independent(monkeypatch):
    monkeypatch.delenv(pickup.FLAG, raising=False)
    monkeypatch.delenv(pickup_activation.FEATURE_FLAG, raising=False)
    monkeypatch.delenv(pickup_activation.ASSET_ATTESTATION, raising=False)
    assert not pickup.ready()
    assert not pickup_activation.enabled()
    monkeypatch.setenv(pickup.FLAG, pickup.VERSION)
    assert pickup.ready()
    assert not pickup_activation.enabled()
    monkeypatch.setenv(pickup_activation.FEATURE_FLAG, "true")
    monkeypatch.setenv(pickup_activation.ASSET_ATTESTATION, "invalid")
    assert pickup.ready()
    assert not pickup_activation.enabled()
    monkeypatch.setenv(pickup_activation.ASSET_ATTESTATION, pickup_activation.EXPECTED_META_ASSET_SHA_PREFIX)
    assert pickup.ready() and pickup_activation.enabled()
    monkeypatch.setenv(pickup.FLAG, "true")
    assert not pickup.ready()
    assert pickup_activation.enabled()


def pickup_line():
    return {"catalogReference": {"catalogItemId": service_requests.SERVICE_PRODUCT_BY_VARIANT[pickup.SKU],
                                 "options": {"variantId": pickup.SKU}}, "quantity": 1}


def pickup_context(**changes):
    return dict(singleOrder=True, serviceCode="REQUEST_PICKUP", selectedOrderId="synthetic-order",
                selectedOrderNumber="WD-ORD-TEST2345", sku=pickup.SKU,
                flowCapability="request_pickup", websiteForm=pickup.VERSION, **changes)


def test_only_dedicated_owned_native_route_uses_native_gate(monkeypatch):
    monkeypatch.delenv(pickup_activation.FEATURE_FLAG, raising=False)
    monkeypatch.delenv(pickup_activation.ASSET_ATTESTATION, raising=False)
    monkeypatch.setenv(pickup.FLAG, pickup.VERSION)
    lines = [pickup_line()]
    ctx = pickup_context()
    check = service_requests.checkout_preflight
    assert check(lines, {}, verified_service_context=ctx, native_website_pickup=True) is None
    assert check(lines, {}, verified_service_context=ctx)[0] == 409
    assert check(lines, {"websiteForm": pickup.VERSION, "native_website_pickup": True,
                         "verified_service_context": ctx})[0] == 409
    assert check(lines, {}, native_website_pickup=True)[0] == 409
    for key, value in [("websiteForm", "wrong"), ("selectedOrderId", ""), ("singleOrder", False),
                       ("sku", "RAM5Q8K4"), ("flowCapability", "submit_request")]:
        assert check(lines, {}, verified_service_context=dict(ctx, **{key: value}),
                     native_website_pickup=True)[0] == 409
    assert check([pickup_line(), pickup_line()], {}, verified_service_context=ctx,
                 native_website_pickup=True)[0] == 409


def test_legacy_asset_gate_does_not_enable_native_checkout(monkeypatch):
    monkeypatch.delenv(pickup.FLAG, raising=False)
    monkeypatch.setenv(pickup_activation.FEATURE_FLAG, "true")
    monkeypatch.setenv(pickup_activation.ASSET_ATTESTATION, pickup_activation.EXPECTED_META_ASSET_SHA_PREFIX)
    lines, ctx = [pickup_line()], pickup_context()
    assert service_requests.checkout_preflight(lines, {}, verified_service_context=ctx) is None
    assert service_requests.checkout_preflight(lines, {}, verified_service_context=ctx,
                                               native_website_pickup=True)[0] == 409


@pytest.mark.parametrize("window", ["morning", "afternoon", "evening", "flexible"])
def test_clean(window):
    raw = fields(pickup_window=window)
    assert pickup.clean(raw) == raw
    assert pickup.clean(fields(pickup_address="  Synthetic address  "))["pickup_address"] == "Synthetic address"


@pytest.mark.parametrize("changes", [
    {"pickup_address": " "}, {"pickup_address": "x" * 501},
    {"preferred_date": "2026-02-30"}, {"preferred_date": "20261231"},
    {"pickup_window": "asap"}, {"pickup_window": None},
    {"package_description": "x" * 121}, {"package_description": "x\x00"},
    {"customerId": "other"}, {"fee": 1},
])
def test_invalid_details(changes):
    with pytest.raises(ValueError, match="INVALID_PICKUP_FIELDS"):
        pickup.clean(fields(**changes))


def test_missing_field():
    raw = fields()
    del raw["preferred_date"]
    with pytest.raises(ValueError, match="INVALID_PICKUP_FIELDS"):
        pickup.clean(raw)


def test_saved_form_binding():
    raw = fields()
    attempt = {"websitePickup": raw, "websiteRequestNote": raw["package_description"]}
    saved = {"serviceCode": requests.PICKUP.service, "formData": json.dumps(raw)}
    assert requests._pickup_saved_matches(saved, attempt)
    assert not requests._pickup_saved_matches(dict(saved, serviceCode=requests.SUBMIT.service), attempt)
    assert not requests._pickup_saved_matches(dict(saved, formData=json.dumps(fields(pickup_window="evening"))), attempt)
    assert not requests._pickup_saved_matches(saved, dict(attempt, websiteRequestNote="Changed parcel"))


def test_click_fingerprint_includes_all_pickup_fields(monkeypatch):
    class Table:
        def __init__(self):
            self.rows = {}
            self.writes = 0

        def get_item(self, *, Key, ConsistentRead):
            assert ConsistentRead is True
            return {"Item": self.rows.get(Key["orderId"], {})}

        def put_item(self, *, Item, **kwargs):
            assert kwargs["ConditionExpression"]
            self.rows[Item["orderId"]] = Item
            self.writes += 1

    table = Table()
    monkeypatch.setattr(requests, "_owned_pointer", lambda *a, **kw: {})
    monkeypatch.setattr(requests, "state", lambda *a, **kw: {"state": "idle"})
    raw = fields()
    args = dict(orders=None, submissions=None, owner="synthetic-owner",
                order_id="synthetic-order", number="WD-ORD-TEST2345",
                key="1" * 32, note=raw["package_description"], amount=100,
                attempt_id="synthetic-attempt", spec=requests.PICKUP)
    assert requests.reserve(table, None, pickup_fields=raw, **args)
    assert table.writes == 2
    assert not requests.reserve(table, None, pickup_fields=raw, **args)
    with pytest.raises(ValueError, match="REQUEST_KEY_CONFLICT"):
        requests.reserve(table, None, pickup_fields=fields(pickup_window="evening"), **args)
    assert table.writes == 2
