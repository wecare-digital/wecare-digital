"""Razorpay Magic Checkout shipping-info endpoint.

Route: POST|GET /razorpay-shipping-info (public as https://wecare.digital/api/razorpay-shipping-info),
configured in Razorpay Dashboard > Magic Checkout > Shipping Setup > API.

Contract (https://razorpay.com/docs/payments/magic-checkout/web/, "Interact with Shipping Info
API"): request `{order_id, razorpay_order_id, email?, contact, addresses:[{id, zipcode,
state_code?, country}]}`; response `{addresses:[{id, zipcode, state_code?, country,
shipping_methods:[{id, name, description, serviceable, shipping_fee, cod, cod_fee}]}]}`.

WECARE.DIGITAL policy, mirrored from the checkout: delivery is always free
(`native_shipping.ShippingPolicy()` flat_rate_paise=0) and there is no cash on delivery. So every
Indian six-digit PIN is serviceable with `shipping_fee: 0`, `cod: false`, `cod_fee: 0`, and
anything else is not serviceable. Because the fee is always 0 and COD is off, this endpoint can
never change the amount Razorpay charges; the order amount stays the frozen quote that every
existing verification compares against.

Stateless and PII-free: nothing is stored, and logs carry only counts.
"""
import base64
import json
import logging
import os
import re
import urllib.parse

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

MAX_BODY_BYTES = 32 * 1024
MAX_ADDRESSES = 50
PIN = re.compile(r"^[1-9][0-9]{5}$")
FREE_METHOD = {"id": "free", "name": "Free delivery",
               "description": "Free delivery across India", "shipping_fee": 0,
               "cod": False, "cod_fee": 0}


def _response(status, body):
    return {"statusCode": status,
            "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps(body)}


def _payload(event):
    body = event.get("body") or ""
    if body:
        raw = base64.b64decode(body) if event.get("isBase64Encoded") else body.encode("utf-8")
        if len(raw) > MAX_BODY_BYTES:
            raise ValueError("body too large")
        data = json.loads(raw.decode("utf-8"))
    else:
        # Some callers send the documented fields as query parameters on GET.
        query = event.get("rawQueryString") or ""
        params = dict(urllib.parse.parse_qsl(query))
        data = dict(params)
        if isinstance(params.get("addresses"), str):
            data["addresses"] = json.loads(params["addresses"])
    if not isinstance(data, dict):
        raise ValueError("object required")
    return data


def shipping_for(address):
    """One response address for one request address. Never raises."""
    if not isinstance(address, dict):
        return None
    zipcode = str(address.get("zipcode") or "").strip()
    country = str(address.get("country") or "").strip().upper()
    out = {"id": str(address.get("id") if address.get("id") is not None else "")[:64],
           "zipcode": zipcode[:16], "country": country[:2]}
    if address.get("state_code"):
        out["state_code"] = str(address["state_code"])[:8]
    serviceable = country == "IN" and bool(PIN.match(zipcode))
    out["shipping_methods"] = [dict(FREE_METHOD, serviceable=serviceable)]
    return out


def handler(event, context=None):
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method", "")
    if method not in ("POST", "GET"):
        return _response(405, {"error": "Method not allowed"})
    try:
        data = _payload(event)
    except (ValueError, TypeError, UnicodeDecodeError):
        return _response(400, {"error": "Invalid request"})
    addresses = data.get("addresses")
    if not isinstance(addresses, list) or not addresses or len(addresses) > MAX_ADDRESSES:
        return _response(400, {"error": "addresses required"})
    result = [a for a in (shipping_for(x) for x in addresses) if a is not None]
    if not result:
        return _response(400, {"error": "addresses required"})
    logger.info(json.dumps({"event": "magic_shipping_info", "addresses": len(result),
                            "serviceable": sum(1 for a in result
                                               if a["shipping_methods"][0]["serviceable"])}))
    return _response(200, {"addresses": result})
