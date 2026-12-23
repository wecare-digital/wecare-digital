"""Business metrics for the staff dashboard and the weekly summary.

Pure calculations plus bounded readers over governed DynamoDB tables. Shared by the
`wecare-whatsapp-business-api` dashboard route and the `wecare-ops-alerts` monitor, so the numbers on
screen and in the weekly email come from one definition.

Definitions (stated on the dashboard too):
  * A purchase is a payment with status `captured`. Authorized-only, failed, created and abandoned
    payments are excluded from revenue. Settlement rows (recordType SETTLEMENT) are not payments.
  * Money is integer paise (INR). Revenue is gross captured. Refunds come from Razorpay refund webhooks
    logged in RazorpayWebhookLogTable, so a refund made without a webhook is not counted (a stated gap).
  * Payment success rate = attempts that reached PAYMENT_PAID / attempts created in the window. Open
    (pending) attempts count as not converted, so the rate is lower for very recent windows.
  * WhatsApp delivery and read rates are over outbound WhatsApp rows by their latest stored status.
    Read receipts exist only for recipients who have them enabled, so the read rate is a lower bound.
  * Nothing here returns phone numbers, names, message bodies, contact ids or payment ids.
"""
from __future__ import annotations

import json
import time
from decimal import Decimal
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

DAY = 86400
ALLOWED_DAYS = (1, 7, 30)
MAX_PAGES = 25            # DynamoDB pages (<= 1 MB each) read per source
MAX_ITEMS = 20000         # rows examined per source before the result is marked truncated
CAPTURED = "captured"
PAID = "PAYMENT_PAID"
REFUND_EVENTS = ("refund.processed", "refund.created")
DELIVERED_STATES = frozenset({"delivered", "read"})
FAILED_STATES = frozenset({"failed", "undelivered", "rejected"})


def _num(value: Any) -> Optional[int]:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, Decimal):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    try:
        return int(Decimal(str(value)))
    except Exception:  # noqa: BLE001
        return None


def parse_days(raw: Any, default: int = 7) -> int:
    """The window length. Only the allowed values are honoured, anything else gets the default."""
    try:
        days = int(str(raw).strip())
    except (TypeError, ValueError):
        return default
    return days if days in ALLOWED_DAYS else default


def rate(numerator: int, denominator: int) -> Optional[float]:
    """Ratio rounded to 4 places, or None when there is nothing to divide by (never a fake 0%)."""
    if not denominator:
        return None
    return round(numerator / denominator, 4)


# ---- payments ----------------------------------------------------------------------------

def is_captured_payment(row: Dict[str, Any]) -> bool:
    """True only for a real captured payment. Settlements, authorized, failed and created rows are not."""
    if str(row.get("recordType") or "").upper() == "SETTLEMENT":
        return False
    status = str(row.get("status") or "").lower()
    if status:
        return status == CAPTURED
    return row.get("captured") is True


def payment_amount_paise(row: Dict[str, Any]) -> int:
    for key in ("amountPaise", "amount"):
        value = _num(row.get(key))
        if value is not None and value >= 0:
            return value
    return 0


def payment_time(row: Dict[str, Any]) -> Optional[int]:
    for key in ("razorpayCreatedAt", "createdAt"):
        value = _num(row.get(key))
        if value:
            return value
    return None


def captured_in_window(rows: Iterable[Dict[str, Any]], start: int, end: int) -> List[Dict[str, Any]]:
    """Captured payments inside [start, end), one per Razorpay payment id (duplicates are one purchase)."""
    seen = set()
    out = []
    for row in rows:
        if not is_captured_payment(row):
            continue
        at = payment_time(row)
        if at is None or not start <= at < end:
            continue
        pid = str(row.get("paymentId") or row.get("id") or "")
        if pid and pid in seen:
            continue
        if pid:
            seen.add(pid)
        out.append(row)
    return out


def refunds_in_window(webhook_rows: Iterable[Dict[str, Any]], start: int, end: int) -> Tuple[int, int]:
    """(count, paise) of refund events seen in the window, one per refund entity (created+processed = one)."""
    seen = set()
    count = paise = 0
    for row in webhook_rows:
        if str(row.get("eventType") or "") not in REFUND_EVENTS:
            continue
        at = _num(row.get("createdAt"))
        if at is None or not start <= at < end:
            continue
        key = str(row.get("entityId") or row.get("entityKey") or row.get("id") or "")
        if key in seen:
            continue
        seen.add(key)
        count += 1
        paise += _num(row.get("amountPaise")) or _num(row.get("amount")) or 0
    return count, paise


def summarize_revenue(payments: Iterable[Dict[str, Any]], refund_rows: Iterable[Dict[str, Any]],
                      orders: Iterable[Dict[str, Any]], attempts: Iterable[Dict[str, Any]],
                      start: int, end: int) -> Dict[str, Any]:
    captured = captured_in_window(payments, start, end)
    gross = sum(payment_amount_paise(r) for r in captured)
    refund_count, refund_paise = refunds_in_window(refund_rows, start, end)
    order_rows = [o for o in orders if _in(o.get("createdAt"), start, end) and str(o.get("paymentStatus") or "") == PAID]
    window_attempts = [a for a in attempts if _in(a.get("createdAt"), start, end)]
    paid_attempts = [a for a in window_attempts if str(a.get("status") or "") == PAID]
    return {
        "capturedCount": len(captured),
        "grossPaise": gross,
        "refundCount": refund_count,
        "refundPaise": refund_paise,
        "netPaise": gross - refund_paise,
        "aovPaise": (gross // len(captured)) if captured else None,
        "ordersCount": len(order_rows),
        "attempts": len(window_attempts),
        "paidAttempts": len(paid_attempts),
        "notPaidAttempts": len(window_attempts) - len(paid_attempts),
        "successRate": rate(len(paid_attempts), len(window_attempts)),
    }


def _in(value: Any, start: int, end: int) -> bool:
    n = _num(value)
    return n is not None and start <= n < end


# ---- messaging ---------------------------------------------------------------------------

def _template_name(row: Dict[str, Any]) -> str:
    name = row.get("templateName")
    if not name:
        meta = row.get("message_metadata")
        if isinstance(meta, str):
            try:
                meta = json.loads(meta)
            except ValueError:
                meta = None
        if isinstance(meta, dict):
            name = meta.get("templateName") or meta.get("template_name")
    text = str(name or "").strip()
    return text[:80] if text else "(unnamed template)"


def summarize_messaging(rows: Iterable[Dict[str, Any]], start: int, end: int) -> Dict[str, Any]:
    """WhatsApp rows only. Counts are from the latest stored status of each row."""
    conversations = set()
    inbound = outbound = delivered = read = failed = 0
    templates: Dict[str, Dict[str, int]] = {}
    for row in rows:
        if str(row.get("channel") or "").lower() != "whatsapp":
            continue
        if not _in(row.get("timestamp") if row.get("timestamp") is not None else row.get("createdAt"), start, end):
            continue
        contact = str(row.get("contactId") or "")
        if contact:
            conversations.add(contact)
        direction = str(row.get("direction") or "").lower()
        if direction == "inbound":
            inbound += 1
            continue
        if direction != "outbound":
            continue
        outbound += 1
        status = str(row.get("status") or "").lower()
        is_delivered = status in DELIVERED_STATES
        is_read = status == "read"
        is_failed = status in FAILED_STATES
        delivered += is_delivered
        read += is_read
        failed += is_failed
        if str(row.get("messageType") or "").lower() == "template":
            t = templates.setdefault(_template_name(row), {"sent": 0, "delivered": 0, "read": 0, "failed": 0})
            t["sent"] += 1
            t["delivered"] += is_delivered
            t["read"] += is_read
            t["failed"] += is_failed
    rows_out = [{"name": n, **c, "deliveryRate": rate(c["delivered"], c["sent"]), "readRate": rate(c["read"], c["sent"])}
                for n, c in sorted(templates.items(), key=lambda kv: (-kv[1]["sent"], kv[0]))[:20]]
    return {"conversations": len(conversations), "inbound": inbound, "outbound": outbound,
            "delivered": delivered, "read": read, "failed": failed,
            "deliveryRate": rate(delivered, outbound), "readRate": rate(read, outbound),
            "templates": rows_out}


# ---- bounded readers ---------------------------------------------------------------------

def bounded_pages(fetch: Callable[[Optional[dict]], Dict[str, Any]], max_pages: int = MAX_PAGES,
                  max_items: int = MAX_ITEMS) -> Tuple[List[Dict[str, Any]], bool]:
    """Drain a paged DynamoDB call within a page and row budget. Returns (items, truncated)."""
    items: List[Dict[str, Any]] = []
    start_key: Optional[dict] = None
    for _ in range(max_pages):
        page = fetch(start_key)
        items.extend(page.get("Items") or [])
        start_key = page.get("LastEvaluatedKey")
        if not start_key:
            return items, False
        if len(items) >= max_items:
            return items[:max_items], True
    return items, True


def _kw(**kw: Any) -> Dict[str, Any]:
    if kw.get("ExclusiveStartKey") is None:
        kw.pop("ExclusiveStartKey", None)
    return kw


def read_payments(table: Any, start: int, end: int) -> Tuple[List[Dict[str, Any]], bool]:
    from boto3.dynamodb.conditions import Attr
    # createdAt is when WECARE recorded it; razorpayCreatedAt can be a little earlier, so widen the filter
    # by a day and let captured_in_window() apply the exact bound.
    cond = Attr("createdAt").gte(start - DAY) & Attr("createdAt").lt(end + DAY)
    return bounded_pages(lambda k: table.scan(**_kw(FilterExpression=cond, ExclusiveStartKey=k)))


def read_orders(table: Any, start: int, end: int) -> Tuple[List[Dict[str, Any]], bool]:
    from boto3.dynamodb.conditions import Attr
    cond = Attr("createdAt").gte(start) & Attr("createdAt").lt(end)
    return bounded_pages(lambda k: table.scan(**_kw(
        FilterExpression=cond, ExclusiveStartKey=k,
        ProjectionExpression="orderId, createdAt, paymentStatus, amountPaise")))


def read_attempts(table: Any, start: int, end: int) -> Tuple[List[Dict[str, Any]], bool]:
    from boto3.dynamodb.conditions import Attr
    cond = Attr("createdAt").gte(start) & Attr("createdAt").lt(end)
    return bounded_pages(lambda k: table.scan(**_kw(
        FilterExpression=cond, ExclusiveStartKey=k,
        ProjectionExpression="paymentAttemptId, createdAt, #s, amountPaise",
        ExpressionAttributeNames={"#s": "status"})))


def read_refund_events(table: Any, start: int, end: int) -> Tuple[List[Dict[str, Any]], bool]:
    from boto3.dynamodb.conditions import Attr, Key
    rows: List[Dict[str, Any]] = []
    truncated = False
    for event in REFUND_EVENTS:
        got, cut = bounded_pages(lambda k, e=event: table.query(**_kw(
            IndexName="eventType-index", KeyConditionExpression=Key("eventType").eq(e),
            FilterExpression=Attr("createdAt").gte(start) & Attr("createdAt").lt(end),
            ProjectionExpression="id, eventType, createdAt, amountPaise, amount, entityId, entityKey",
            ExclusiveStartKey=k)))
        rows += got
        truncated = truncated or cut
    return rows, truncated


def read_whatsapp_messages(table: Any, start: int, end: int) -> Tuple[List[Dict[str, Any]], bool]:
    from boto3.dynamodb.conditions import Key
    return bounded_pages(lambda k: table.query(**_kw(
        IndexName="channel-index",
        KeyConditionExpression=Key("channel").eq("whatsapp") & Key("timestamp").between(start, end - 1),
        ProjectionExpression="id, #t, createdAt, channel, direction, #s, messageType, contactId, message_metadata",
        ExpressionAttributeNames={"#t": "timestamp", "#s": "status"},
        ExclusiveStartKey=k)))


TABLE_NAMES = {
    "payments": "stack-wecare-digital-PaymentsTable",
    "orders": "stack-wecare-digital-OrderTable",
    "attempts": "stack-wecare-digital-PaymentAttemptsTable",
    "webhooks": "stack-wecare-digital-RazorpayWebhookLogTable",
    "messages": "stack-wecare-digital-MessagesTable",
}


def default_tables(dynamodb: Any) -> Dict[str, Any]:
    """The governed tables, as boto3 Table objects, from a boto3 DynamoDB resource."""
    return {key: dynamodb.Table(name) for key, name in TABLE_NAMES.items()}


def business_summary(tables: Dict[str, Any], days: int, now: Optional[float] = None) -> Dict[str, Any]:
    """Everything the dashboard and weekly summary need from the governed tables, plus honest coverage notes.

    `tables` maps payments, orders, attempts, webhooks, messages to boto3 Table objects. A source that
    fails to read is reported under `missing` and its figures are None, never silently zero.
    """
    end = int(now if now is not None else time.time())
    start = end - days * DAY
    truncated: List[str] = []
    missing: List[str] = []

    def load(name: str, reader: Callable[..., Tuple[List[Dict[str, Any]], bool]]) -> List[Dict[str, Any]]:
        try:
            rows, cut = reader(tables[name], start, end)
        except Exception:  # noqa: BLE001 - one unreadable source must not blank the whole page
            missing.append(name)
            return []
        if cut:
            truncated.append(name)
        return rows

    payments = load("payments", read_payments)
    orders = load("orders", read_orders)
    attempts = load("attempts", read_attempts)
    refunds = load("webhooks", read_refund_events)
    messages = load("messages", read_whatsapp_messages)
    revenue = summarize_revenue(payments, refunds, orders, attempts, start, end)
    messaging = summarize_messaging(messages, start, end)
    if "payments" in missing:
        revenue.update(capturedCount=None, grossPaise=None, netPaise=None, aovPaise=None)
    if "attempts" in missing:
        revenue.update(attempts=None, paidAttempts=None, notPaidAttempts=None, successRate=None)
    if "webhooks" in missing:
        revenue.update(refundCount=None, refundPaise=None, netPaise=None)
    if "orders" in missing:
        revenue.update(ordersCount=None)
    if "messages" in missing:
        messaging = {k: ([] if k == "templates" else None) for k in messaging}
    return {"range": {"days": days, "start": start, "end": end}, "revenue": revenue, "whatsapp": messaging,
            "coverage": {"truncated": truncated, "missing": missing, "notes": COVERAGE_NOTES}}


COVERAGE_NOTES = [
    "Revenue counts captured payments only. Authorized-only, failed, created and abandoned payments are excluded.",
    "Refunds come from Razorpay refund webhooks. A refund without a webhook is not counted.",
    "Payment success rate counts attempts still open as not converted, so recent windows read low.",
    "WhatsApp delivery and read rates use each message's latest stored status. Read receipts exist only for recipients who allow them, so the read rate is a lower bound.",
    "Conversations are distinct contacts with WhatsApp traffic in the window. Sales are not attributed to ads or campaigns here.",
]
