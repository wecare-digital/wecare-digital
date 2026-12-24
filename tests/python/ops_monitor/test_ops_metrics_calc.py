"""Business metric definitions: captured only is a purchase; failed, authorized and abandoned are excluded."""
from decimal import Decimal

import pytest

from lambda_utils import ops_metrics as m

START, END = 1_000_000, 1_000_000 + 7 * 86400


def pay(pid, status="captured", amount=10000, at=START + 100, **extra):
    row = {"id": "row-" + pid, "paymentId": pid, "status": status, "amount": Decimal(amount),
           "createdAt": Decimal(at), "razorpayCreatedAt": Decimal(at)}
    row.update(extra)
    return row


def test_only_captured_counts_as_a_purchase():
    rows = [pay("a"), pay("b", status="authorized"), pay("c", status="failed"), pay("d", status="created"),
            pay("e", recordType="SETTLEMENT", status="captured"), pay("f", amount=5000)]
    got = m.captured_in_window(rows, START, END)
    assert sorted(r["paymentId"] for r in got) == ["a", "f"]


def test_captured_flag_used_only_when_status_missing():
    assert m.is_captured_payment({"captured": True})
    assert not m.is_captured_payment({"captured": True, "status": "authorized"})
    assert not m.is_captured_payment({"captured": False})


def test_duplicate_payment_id_is_one_purchase():
    assert len(m.captured_in_window([pay("a"), pay("a")], START, END)) == 1


def test_window_bounds_are_half_open():
    rows = [pay("in", at=START), pay("edge", at=END), pay("before", at=START - 1)]
    assert [r["paymentId"] for r in m.captured_in_window(rows, START, END)] == ["in"]


def test_revenue_refunds_net_aov_and_success_rate():
    payments = [pay("a", amount=10000), pay("b", amount=30000), pay("x", status="failed", amount=99999)]
    refunds = [{"eventType": "refund.processed", "createdAt": START + 5, "amountPaise": 4000, "entityId": "r1"},
               {"eventType": "refund.created", "createdAt": START + 4, "amountPaise": 4000, "entityId": "r1"},
               {"eventType": "refund.processed", "createdAt": END + 5, "amountPaise": 777, "entityId": "r2"},
               {"eventType": "payment.captured", "createdAt": START + 5, "amountPaise": 123, "entityId": "p"}]
    orders = [{"createdAt": START + 1, "paymentStatus": "PAYMENT_PAID"}, {"createdAt": START + 2, "paymentStatus": "PAYMENT_PENDING"}]
    attempts = [{"createdAt": START + i, "status": s} for i, s in enumerate(
        ["PAYMENT_PAID", "PAYMENT_PAID", "PAYMENT_PENDING", "PAYMENT_PENDING"])]
    r = m.summarize_revenue(payments, refunds, orders, attempts, START, END)
    assert r["capturedCount"] == 2 and r["grossPaise"] == 40000
    assert r["refundCount"] == 1 and r["refundPaise"] == 4000, "created+processed of one refund is one refund"
    assert r["netPaise"] == 36000 and r["aovPaise"] == 20000
    assert r["ordersCount"] == 1
    assert r["attempts"] == 4 and r["paidAttempts"] == 2 and r["successRate"] == 0.5


def test_empty_window_has_no_fake_zero_rates():
    r = m.summarize_revenue([], [], [], [], START, END)
    assert r["capturedCount"] == 0 and r["aovPaise"] is None and r["successRate"] is None


def msg(i, direction="outbound", status="sent", mtype="text", channel="whatsapp", contact="c1", **extra):
    row = {"id": str(i), "timestamp": Decimal(START + i), "channel": channel, "direction": direction,
           "status": status, "messageType": mtype, "contactId": contact}
    row.update(extra)
    return row


def test_messaging_rates_and_conversations_whatsapp_only():
    rows = [msg(1, status="read"), msg(2, status="delivered"), msg(3, status="sent"), msg(4, status="failed"),
            msg(5, direction="inbound", status="received", contact="c2"),
            msg(6, channel="sms", contact="c9"), msg(7, channel="rcs", contact="c8")]
    r = m.summarize_messaging(rows, START, END)
    assert r["outbound"] == 4 and r["inbound"] == 1
    assert r["delivered"] == 2 and r["read"] == 1 and r["failed"] == 1
    assert r["deliveryRate"] == 0.5 and r["readRate"] == 0.25
    assert r["conversations"] == 2, "sms/rcs contacts are not WhatsApp conversations"


def test_template_performance_groups_by_name():
    rows = [msg(1, mtype="template", status="read", message_metadata='{"templateName": "order_paid"}'),
            msg(2, mtype="template", status="delivered", message_metadata='{"templateName": "order_paid"}'),
            msg(3, mtype="template", status="failed", templateName="reminder"),
            msg(4, mtype="text", status="read")]
    r = m.summarize_messaging(rows, START, END)
    by = {t["name"]: t for t in r["templates"]}
    assert by["order_paid"]["sent"] == 2 and by["order_paid"]["readRate"] == 0.5
    assert by["reminder"]["failed"] == 1 and by["reminder"]["deliveryRate"] == 0.0
    assert "text" not in by


def test_parse_days_only_allows_known_windows():
    assert m.parse_days("30") == 30 and m.parse_days("1") == 1 and m.parse_days(None) == 7
    assert m.parse_days("365") == 7 and m.parse_days("x") == 7 and m.parse_days("-1") == 7


class FakeTable:
    def __init__(self, rows, fail=False, pages=1):
        self.rows, self.fail, self.pages, self.calls = rows, fail, pages, 0

    def _page(self, **kw):
        if self.fail:
            raise RuntimeError("boom")
        self.calls += 1
        if self.pages > 1:
            return {"Items": self.rows, "LastEvaluatedKey": {"id": "more"}}
        return {"Items": self.rows}

    scan = query = lambda self, **kw: self._page(**kw)


def test_bounded_pages_stops_at_page_budget_and_flags_truncation():
    table = FakeTable([{"id": 1}], pages=2)
    items, truncated = m.bounded_pages(lambda k: table.scan(), max_pages=3)
    assert truncated is True and table.calls == 3 and len(items) == 3


def test_unreadable_source_is_reported_missing_not_zero():
    tables = {"payments": FakeTable([pay("a")], fail=True), "orders": FakeTable([]), "attempts": FakeTable([]),
              "webhooks": FakeTable([]), "messages": FakeTable([])}
    s = m.business_summary(tables, 7, now=END)
    assert "payments" in s["coverage"]["missing"]
    assert s["revenue"]["grossPaise"] is None and s["revenue"]["capturedCount"] is None
    assert s["revenue"]["ordersCount"] == 0, "readable sources still report"


def test_summary_reports_truncation():
    tables = {"payments": FakeTable([pay("a")], pages=2), "orders": FakeTable([]), "attempts": FakeTable([]),
              "webhooks": FakeTable([]), "messages": FakeTable([])}
    s = m.business_summary(tables, 7, now=END)
    assert "payments" in s["coverage"]["truncated"]


def test_summary_contains_no_identifiers():
    rows = [pay("pay_SECRET1", contact="+919999999999", email="a@b.c")]
    tables = {"payments": FakeTable(rows), "orders": FakeTable([]), "attempts": FakeTable([]),
              "webhooks": FakeTable([]), "messages": FakeTable([msg(1, contact="contact-123")])}
    text = str(m.business_summary(tables, 7, now=END))
    for needle in ("pay_SECRET1", "+919999999999", "a@b.c", "contact-123"):
        assert needle not in text
