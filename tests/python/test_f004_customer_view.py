"""Owner-scoped F004 display and explicit customer update publication."""
from unittest.mock import Mock

import pytest

from lambda_utils.ecommerce import f004_customer_view as f004

NUMBER = "WD-ORD-7ZTSG8X7"
FOREIGN = "WD-ORD-K4M7PQR9"
REFERENCE = "WD-SR-AB1234CD"
UPDATE_ID = "72412508-e794-4134-a43a-c9ff392028d2"
OWNER = "customer-a"


def tables(order_owner=OWNER, submission_owner=OWNER, payment_status="captured"):
    activity = {"serviceCode": "SUBMIT_REQUEST", "paymentAttemptId": "a1",
                "flowSubmissionId": REFERENCE}
    saved = {"submissionId": REFERENCE, "submissionNumber": REFERENCE,
             "flowToken": "website:f004:a1", "channel": "website",
             "paymentAttemptId": "a1", "customerId": submission_owner,
             "orderId": "order1", "orderNumber": NUMBER, "status": "in_progress",
             "createdAt": 1000, "updatedAt": 1200, "notes": "internal-only",
             "description": "submitted note", "referenceId": "payment-internal",
             "customerPhone": "private", "websiteCustomerUpdates": [
                 {"id": UPDATE_ID, "text": "We are reviewing your request.", "postedAt": 1300,
                  "staffActor": "private"},
             ]}
    keys = Mock()
    keys.get_item.side_effect = lambda **kw: {"Item": {
        "WD-ORD-7ZTSG8X7": {"orderIdRef": "order1"},
        "WD-ORD-K4M7PQR9": {"orderIdRef": "order2"},
    }.get(kw["Key"]["orderId"].removeprefix("ORDERNO#"))}
    orders = Mock()
    orders.get_item.side_effect = lambda **kw: {"Item": {
        "order1": {"customerId": order_owner, "orderNumber": NUMBER, "paymentStatus": payment_status,
                   "serviceActivities": [activity]},
        "order2": {"customerId": "other", "orderNumber": FOREIGN, "paymentStatus": "captured",
                   "serviceActivities": [activity]},
    }.get(kw["Key"]["orderId"])}
    submissions = Mock()
    submissions.get_item.return_value = {"Item": saved}
    return keys, orders, submissions, saved


def test_owner_projection_contains_only_explicit_public_fields():
    keys, orders, submissions, _ = tables()
    result = f004.summaries(keys, orders, submissions, OWNER, [NUMBER, FOREIGN])
    assert result == {NUMBER: [{
        "reference": REFERENCE, "status": "in_progress", "active": True,
        "createdAt": 1000, "updatedAt": 1200, "updates": [
            {"text": "We are reviewing your request.", "postedAt": 1300},
        ],
    }]}
    submissions.get_item.assert_called_once_with(Key={"submissionId": REFERENCE}, ConsistentRead=True)


@pytest.mark.parametrize("payment_status", ["refunded", "disputed"])
def test_owned_paid_request_history_survives_later_order_status_changes(payment_status):
    keys, orders, submissions, _ = tables(payment_status=payment_status)
    summaries = f004.summaries(keys, orders, submissions, OWNER, [NUMBER])
    assert summaries[NUMBER][0]["reference"] == REFERENCE
    assert summaries[NUMBER][0]["updates"][0]["text"] == "We are reviewing your request."


def test_another_customers_order_never_reads_its_submission():
    keys, orders, submissions, _ = tables(order_owner="other")
    assert f004.summaries(keys, orders, submissions, OWNER, [NUMBER, FOREIGN]) == {}
    submissions.get_item.assert_not_called()


def test_order_activity_is_not_enough_without_matching_submission_owner():
    keys, orders, submissions, _ = tables(submission_owner="other")
    assert f004.summaries(keys, orders, submissions, OWNER, [NUMBER]) == {}


def test_closed_request_remains_in_history_and_is_not_active():
    keys, orders, submissions, saved = tables()
    saved["status"] = "cancelled"
    assert f004.summaries(keys, orders, submissions, OWNER, [NUMBER])[NUMBER][0]["active"] is False


def test_batch_numbers_are_bounded_valid_and_deduplicated():
    assert f004.order_numbers([NUMBER.lower(), NUMBER, FOREIGN]) == [NUMBER, FOREIGN]
    for raw in ([NUMBER] * 21, ["untrusted"], [True], NUMBER, []):
        with pytest.raises(ValueError):
            f004.order_numbers(raw)


def test_publish_only_accepts_public_text_on_verified_website_f004():
    _, _, table, saved = tables()
    new_id = "cd2a47de-ff4a-4b2c-b3f4-e8aa7357bee5"
    assert f004.publish_update(table, saved, {"id": new_id, "text": "  New information.  "}, 1400, actor="staff")
    values = table.update_item.call_args.kwargs["ExpressionAttributeValues"]
    assert values[":next"][-1] == {"id": new_id, "text": "New information.", "postedAt": 1400, "postedBy": "staff"}
    assert ":previous" in values
    assert not f004.publish_update(table, saved,
                                   {"id": UPDATE_ID, "text": "We are reviewing your request."}, 1300, actor="staff")
    table.update_item.assert_called_once()
    with pytest.raises(ValueError, match="CUSTOMER_UPDATE_UNAVAILABLE"):
        f004.publish_update(table, {**saved, "channel": "whatsapp"},
                            {"id": new_id, "text": "New information."}, 1400, actor="staff")
    with pytest.raises(ValueError, match="INVALID_CUSTOMER_UPDATE"):
        f004.publish_update(table, saved, {"id": new_id, "text": "x" * 501}, 1400, actor="staff")
    with pytest.raises(ValueError, match="CUSTOMER_UPDATE_CONFLICT"):
        f004.publish_update(table, saved, {"id": UPDATE_ID, "text": "different"}, 1400, actor="staff")


def test_publish_keeps_existing_updates_when_customer_view_is_bounded():
    _, _, table, saved = tables()
    previous = [{"id": f"existing-{index}", "text": "Previous update", "postedAt": 1200 + index}
                for index in range(42)]
    saved[f004.UPDATE_FIELD] = previous
    update = {"id": UPDATE_ID, "text": "Latest update"}
    assert f004.publish_update(table, saved, update, 1400, actor="staff")
    values = table.update_item.call_args.kwargs["ExpressionAttributeValues"]
    assert values[":next"][:-1] == previous
    assert f004._public_updates(values[":next"])[0]["text"] == "Latest update"
