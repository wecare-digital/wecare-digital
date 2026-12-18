"""Payment status entry sends whole numbers as JSON numbers (boto3 returns Decimal)."""
import json
from decimal import Decimal

from lambda_utils.ecommerce import payment_attempt
from lambda_utils.response import cors_response


def test_decimal_fields_serialize_as_numbers():
    entry = payment_attempt.payment_history_entry({
        "paymentAttemptId": "a1", "referenceId": "WD-PAY-X", "amountPaise": Decimal("100"),
        "currency": "INR", "status": payment_attempt.PAYMENT_PENDING,
        "attemptNumber": Decimal("1"), "createdAt": Decimal("1797602881")})
    body = json.loads(cors_response(200, {"attempt": entry}, "https://wecare.digital")["body"])["attempt"]
    assert body["amountPaise"] == 100 and isinstance(body["amountPaise"], int)
    assert body["attemptNumber"] == 1 and body["createdAt"] == 1797602881


def test_non_decimal_values_unchanged():
    entry = payment_attempt.payment_history_entry({"amountPaise": 250, "status": "PAID", "createdAt": None})
    assert entry["amountPaise"] == 250 and entry["createdAt"] is None and entry["attemptNumber"] == 1
