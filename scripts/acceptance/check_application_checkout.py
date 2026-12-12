"""Run standalone with checkout and shared on PYTHONPATH. No provider or AWS calls."""

from types import SimpleNamespace
from unittest.mock import Mock
import os

os.environ["AWS_EC2_METADATA_DISABLED"] = "true"
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
import handler as h


def main():
    c = h.request_service_contracts.request_service_contract("SUBMIT_REQUEST")
    h._native_product_reader = lambda: (
        lambda pid: dict(
            id=pid,
            status="active",
            variants=[dict(sku=c.sku, priceMinor=4900, expressPaise=4900)],
        )
    )
    number = "WD-ORD-ABC23456"
    customer = SimpleNamespace(customer_id="test", phone="919999999999")
    keys = Mock()
    keys.get_item.side_effect = lambda Key, **kw: (
        {"Item": {"orderIdRef": "oid"}} if Key["orderId"].startswith("ORDERNO#") else {}
    )
    orders = Mock()
    orders.get_item.return_value = {
        "Item": dict(
            orderId="oid",
            orderNumber=number,
            customerId="test",
            paymentStatus=h.payment_status.CAPTURED,
        )
    }
    h._keys_table = lambda: keys
    h._orders_table = lambda: orders
    h._attempts_table = lambda: Mock()
    h._table = lambda t: Mock()
    h._website_f004_ready = lambda **kw: True
    h._checkout_profile = lambda i: dict(name="Test")
    h._legal_accepted = lambda *args: True
    h.contact_key.resolve = lambda p: "contact"
    h._profile_phone = lambda i: i.phone
    h.website_submit_request.prepare_native = Mock(return_value={"state": "pending"})
    res = h._website_f004(
        customer,
        dict(
            selectedOrderNumber=number,
            requestKey="a" * 32,
            note="Application for order",
            expectedTotalPaise=29099,
        ),
        "",
        "request-service-web-prepare",
        application={"order": number},
    )
    print(res["statusCode"], res["body"])
    assert h.website_submit_request.prepare_native.called
    kwargs = h.website_submit_request.prepare_native.call_args.kwargs
    assert kwargs["attempt_fields"]["invoiceLines"]["totalPaise"] == 29099
    assert kwargs["initiation_enabled"]
    assert (
        kwargs["attempt_fields"]["invoiceLines"]["lines"][0]["name"]
        == "Submit Application"
    )
    ordinary = h._native_quote(
        customer, [dict(productId=c.product_id, variantId=c.sku, quantity=1)], 1234
    )
    assert (
        h.website_submit_request.quote(ordinary, number)["totalPayablePaise"] == 10968
    )
    print("Application and standard checkout passed")


if __name__ == "__main__":
    main()
