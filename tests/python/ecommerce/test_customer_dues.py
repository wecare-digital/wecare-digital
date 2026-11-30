"""Provider-free regression tests for the customer-owned dues projection."""
from decimal import Decimal
from types import SimpleNamespace
import pytest

from lambda_utils.ecommerce import customer_dues as dues


UUID = "fbb54cf6-9a7b-4a40-bb90-dc0b9ebd3b13"
CONTACT = {"id": "contact-a", "contactId": "contact-a",
           "checkoutCustomerId": "customer-a", "customerUuid": UUID,
           "phone": "+919876543210"}
IDENTITY = SimpleNamespace(customer_id="customer-a", phone="+919876543210")
INVOICE = {"invoiceId": "inv-a", "invoiceNumber": "INV-001",
           "contactId": "contact-a", "customerUuid": UUID,
           "customerPhone": "919876543210", "status": "pending_payment",
           "paymentStatus": "pending", "currency": "INR",
           "referenceId": "WD-INVOICE-TEST", "total": Decimal("123.45")}


def test_minimum_projection_and_exact_amount():
    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    assert dues.invoice_summary(dict(INVOICE, customerEmail="private@example.test"), owner) == {
        "invoiceId": "inv-a", "invoiceNumber": "INV-001",
        "amountPaise": 12345, "currency": "INR"}


@pytest.mark.parametrize("change", [
    {"contactId": "contact-b"}, {"customerUuid": "none"},
    {"customerPhone": "+449876543210"}, {"customerPhone": "9876543210"},
    {"status": "paid"}, {"status": "cancelled"}, {"paymentStatus": "captured"},
    {"paymentStatus": "refunded"}, {"paymentStatus": "disputed"},
    {"paymentStatus": "unknown"}, {"providerPaymentId": "pay_example"},
    {"paymentId": "pay_example"}, {"paidAt": 123}, {"currency": "USD"},
    {"total": Decimal("123.456")}, {"total": Decimal("NaN")},
    {"total": True}, {"total": 0}, {"referenceId": ""},
])
def test_refuses_unowned_settled_or_ambiguous_invoice(change):
    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    assert dues.invoice_summary({**INVOICE, **change}, owner) is None


@pytest.mark.parametrize("change", [
    {"checkoutCustomerId": "customer-b"}, {"phone": "+449876543210"},
    {"deletedAt": 1}, {"isDeleted": True}, {"customerUuid": ""},
])
def test_refuses_unowned_contact(change):
    with pytest.raises(dues.DuesUnavailable):
        dues.owner_from_contact({**CONTACT, **change}, IDENTITY)


def test_index_is_not_authority_and_pagination_is_bounded():
    class Fake:
        def __init__(self):
            self.calls = 0

        def query(self, **kwargs):
            assert kwargs["IndexName"] == "contactId-index"
            assert kwargs["ExpressionAttributeValues"] == {":owner": "contact-a"}
            self.calls += 1
            if self.calls == 1:
                return {"Items": [{"invoiceId": "inv-a"}, {"invoiceId": "inv-paid"}],
                        "LastEvaluatedKey": {"invoiceId": "inv-paid"}}
            assert kwargs["ExclusiveStartKey"] == {"invoiceId": "inv-paid"}
            return {"Items": [{"invoiceId": "inv-a"}]}

        def get_item(self, Key, ConsistentRead):
            assert ConsistentRead is True
            if Key["invoiceId"] == "inv-paid":
                return {"Item": dict(INVOICE, invoiceId="inv-paid", status="paid")}
            return {"Item": INVOICE}

    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    table = Fake()
    assert dues.list_dues(table, owner) == [dues.invoice_summary(INVOICE, owner)]
    assert table.calls == 2


class ExactInvoiceTable:
    def __init__(self, row):
        self.row = row

    def get_item(self, *, Key, ConsistentRead):
        assert Key == {"invoiceId": "inv-a"} and ConsistentRead is True
        return {"Item": self.row}


def test_review_reuses_original_total_without_payment_side_effects():
    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    invoice = dict(INVOICE, subtotal=Decimal("100"), discount=Decimal("2"),
                   shipping=Decimal("5"), handling=Decimal("0"), tax=Decimal("18"),
                   convenienceFee=Decimal("2.45"), customerEmail="private@example.test")
    result = dues.review_due(ExactInvoiceTable(invoice), owner, "inv-a")
    assert result == {**dues.invoice_summary(INVOICE, owner), "paymentAvailable": False,
                      "breakdownPaise": {"subtotal": 10000, "discount": 200, "shipping": 500,
                                         "handling": 0, "tax": 1800, "convenienceFee": 245}}


@pytest.mark.parametrize("change", [{"status": "paid"}, {"contactId": "other"}, {"invoiceId": "other"}, {"providerPaymentId": "pay_existing"}])
def test_review_refuses_changed_or_foreign_invoice(change):
    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    with pytest.raises(dues.DuesUnavailable):
        dues.review_due(ExactInvoiceTable({**INVOICE, **change}), owner, "inv-a")


def test_review_omits_unreconciled_breakdown():
    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    result = dues.review_due(ExactInvoiceTable(INVOICE), owner, "inv-a")
    assert result["breakdownPaise"] is None and result["paymentAvailable"] is False


def test_review_refuses_invalid_selection_without_read():
    owner = dues.owner_from_contact(CONTACT, IDENTITY)
    with pytest.raises(dues.DuesUnavailable):
        dues.review_due(None, owner, "../inv-a")
