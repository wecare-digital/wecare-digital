"""Magic Checkout shipping-info endpoint: documented contract, free delivery, no COD. Offline."""
import importlib.util
import json
from pathlib import Path

import pytest

PATH = (Path(__file__).resolve().parents[3]
        / "amplify/functions/payments/razorpay-shipping-info/handler.py")
SPEC = importlib.util.spec_from_file_location("shipping_info_handler", PATH)
mod = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mod)


def ev(body, method="POST", query=""):
    return {"requestContext": {"http": {"method": method}}, "body": body if isinstance(body, str)
            else json.dumps(body), "rawQueryString": query}


REQ = {"order_id": "WD-PAY-1", "razorpay_order_id": "EKwxwAgItm", "contact": "+919000090000",
       "addresses": [{"id": "0", "zipcode": "700001", "state_code": "WB", "country": "IN"}]}


def test_indian_pin_is_free_and_serviceable_without_cod():
    r = mod.handler(ev(REQ))
    assert r["statusCode"] == 200
    a = json.loads(r["body"])["addresses"][0]
    assert a["id"] == "0" and a["zipcode"] == "700001" and a["country"] == "IN" and a["state_code"] == "WB"
    m = a["shipping_methods"][0]
    assert m == {"id": "free", "name": "Free delivery", "description": "Free delivery across India",
                 "shipping_fee": 0, "cod": False, "cod_fee": 0, "serviceable": True}


@pytest.mark.parametrize("zipcode,country", [("70001", "IN"), ("070001", "IN"), ("abcdef", "IN"),
                                             ("700001", "US"), ("", "IN"), ("700001", "")])
def test_not_serviceable(zipcode, country):
    body = dict(REQ, addresses=[{"id": "1", "zipcode": zipcode, "country": country}])
    m = json.loads(mod.handler(ev(body))["body"])["addresses"][0]["shipping_methods"][0]
    assert m["serviceable"] is False and m["shipping_fee"] == 0 and m["cod"] is False


def test_multiple_addresses_keep_ids():
    body = dict(REQ, addresses=[{"id": "a", "zipcode": "560060", "country": "IN"},
                                {"id": "b", "zipcode": "1", "country": "IN"}])
    out = json.loads(mod.handler(ev(body))["body"])["addresses"]
    assert [(a["id"], a["shipping_methods"][0]["serviceable"]) for a in out] == [("a", True), ("b", False)]


def test_get_with_query_parameters():
    q = "order_id=X&addresses=" + json.dumps([{"id": "0", "zipcode": "110001", "country": "IN"}])
    r = mod.handler(ev("", method="GET", query=q))
    assert json.loads(r["body"])["addresses"][0]["shipping_methods"][0]["serviceable"] is True


@pytest.mark.parametrize("event,code", [
    (ev(REQ, method="PUT"), 405), (ev("nope"), 400), (ev("[1]"), 400),
    (ev(dict(REQ, addresses=[])), 400), (ev(dict(REQ, addresses="x")), 400),
    (ev(dict(REQ, addresses=[1, 2])), 400),
    (ev(dict(REQ, addresses=[{"id": str(i), "zipcode": "700001", "country": "IN"} for i in range(51)])), 400),
    (ev("x" * (mod.MAX_BODY_BYTES + 1)), 400),
])
def test_rejections(event, code):
    assert mod.handler(event)["statusCode"] == code
