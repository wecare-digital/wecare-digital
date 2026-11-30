"""Pinned Razorpay sessions for original-invoice collections.

TestProvider remains test-only. LiveProvider additionally requires the source
release gate. Both take trusted server-supplied credentials; no environment
fallback, redirects, credential logging or retries on POST.
"""
import base64
import hashlib
import hmac
import json
import re
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://api.razorpay.com/v1"
TIMEOUT = 20
MAX_BYTES = 1024 * 1024


class TestProviderUnavailable(RuntimeError):
    pass


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # Authorization must never be forwarded to another host.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class _PinnedProvider:
    def __init__(self, *, mode, key_id, key_secret, opener=None):
        if mode not in ("test", "live"):
            raise TestProviderUnavailable("invalid provider mode")
        prefix = "rzp_" + mode + "_"
        if (not isinstance(key_id, str) or not key_id.startswith(prefix)
                or len(key_id) <= len(prefix)
                or not isinstance(key_secret, str) or not key_secret
                or any(c.isspace() for c in key_id + key_secret)):
            raise TestProviderUnavailable("matching provider credentials required")
        self.mode = mode
        self.key_id = key_id
        self._secret = key_secret
        self._open = opener or urllib.request.build_opener(_NoRedirect()).open

    def _request(self, path, payload=None):
        if not path.startswith("/") or path.startswith("//"):
            raise TestProviderUnavailable("invalid provider path")
        token = base64.b64encode((self.key_id + ":" + self._secret).encode()).decode()
        data = None if payload is None else json.dumps(payload).encode()
        request = urllib.request.Request(BASE + path, data=data,
            method="GET" if payload is None else "POST",
            headers={"Authorization": "Basic " + token, "Content-Type": "application/json"})
        try:
            with self._open(request, timeout=TIMEOUT) as response:
                raw = response.read(MAX_BYTES + 1)
                if len(raw) > MAX_BYTES:
                    raise TestProviderUnavailable("provider response too large")
                result = json.loads(raw.decode("utf-8"))
        except (OSError, ValueError, UnicodeError) as exc:
            # Includes HTTPError, URLError and timeouts. POST ambiguity is
            # resolved by the caller's persistent receipt; never retry here.
            raise TestProviderUnavailable("provider request failed") from None
        if not isinstance(result, dict):
            raise TestProviderUnavailable("invalid provider response")
        return result

    @staticmethod
    def _identifier(value, prefix=""):
        if (not isinstance(value, str) or not value.startswith(prefix)
                or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value)):
            raise TestProviderUnavailable("invalid provider identifier")
        return urllib.parse.quote(value, safe="")

    @staticmethod
    def _receipt(value):
        if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,35}", value):
            raise TestProviderUnavailable("invalid receipt")
        return value

    @staticmethod
    def _complete(body):
        items, count = body.get("items"), body.get("count")
        # Refuse a full page; there could be more records. The first rollout
        # does not need more than 99 attempts and must fail closed at the bound.
        if (not isinstance(items, list) or type(count) is not int
                or count != len(items) or not 0 <= count < 100
                or not all(isinstance(x, dict) for x in items)):
            raise TestProviderUnavailable("incomplete provider collection")
        return items

    def find_orders(self, receipt):
        receipt = self._receipt(receipt)
        query = urllib.parse.urlencode({"receipt": receipt, "count": 100, "skip": 0})
        items = self._complete(self._request("/orders?" + query))
        if any(x.get("receipt") != receipt for x in items):
            raise TestProviderUnavailable("receipt filter not authoritative")
        return items

    def create_order(self, *, amount_paise, receipt, notes):
        if type(amount_paise) is not int or amount_paise <= 0:
            raise TestProviderUnavailable("invalid amount")
        receipt = self._receipt(receipt)
        if (not isinstance(notes, dict) or notes.get("referenceId") != receipt
                or notes.get("purpose") != "WEBSITE_DUE_RAZORPAY_STANDARD"
                or not notes.get("invoiceId") or not notes.get("paymentAttemptId")):
            raise TestProviderUnavailable("invalid collection notes")
        # There is one POST. Even an HTTP error does not establish absence.
        return self._request("/orders", {"amount": amount_paise, "currency": "INR",
            "receipt": receipt, "partial_payment": False, "notes": notes})

    def read_order(self, order_id):
        result = self._request("/orders/" + self._identifier(order_id, "order_"))
        if result.get("id") != order_id:
            raise TestProviderUnavailable("unexpected order")
        return result

    def read_payments(self, order_id):
        # The order's independently read attempts count is checked by execution.
        return self._complete(self._request("/orders/" + self._identifier(
            order_id, "order_") + "/payments"))

    def read_payment(self, payment_id):
        result = self._request("/payments/" + self._identifier(payment_id, "pay_"))
        if result.get("id") != payment_id:
            raise TestProviderUnavailable("unexpected payment")
        return result

    def verify_signature(self, order_id, payment_id, signature):
        self._identifier(order_id, "order_")
        self._identifier(payment_id, "pay_")
        if not isinstance(signature, str) or not re.fullmatch(r"[0-9a-f]{64}", signature):
            return False
        expected = hmac.new(self._secret.encode(), (order_id + "|" + payment_id).encode(),
                            hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature)


class TestProvider(_PinnedProvider):
    def __init__(self, *, key_id, key_secret, opener=None):
        super().__init__(mode="test", key_id=key_id, key_secret=key_secret, opener=opener)


class LiveProvider(_PinnedProvider):
    def __init__(self, *, key_id, key_secret):
        from lambda_utils.ecommerce import website_due_collection as plan
        if plan.ENABLED is not True:
            raise TestProviderUnavailable("live dues are disabled")
        super().__init__(mode="live", key_id=key_id, key_secret=key_secret)
