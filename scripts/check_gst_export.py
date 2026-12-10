#!/usr/bin/env python3
"""Offline tests with synthetic invoices. No AWS credentials or writes."""
import importlib.util
import unittest
from datetime import datetime, timezone
from pathlib import Path

path = Path(__file__).resolve().parents[1] / "amplify/functions/payments/gst-export/handler.py"
spec = importlib.util.spec_from_file_location("gst_export", path)
gst = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gst)
SELLER = "19AAAAA0000A1Z5"
AT = int(datetime(2026, 11, 1, tzinfo=timezone.utc).timestamp())

def fixture():
    invoice = {"invoiceId": "synthetic", "invoiceNumber": "T/2627/A/00001",
        "createdAt": AT, "status": "paid", "paymentStatus": "captured", "currency": "INR",
        "gstin": SELLER, "gstAccounting": {"sellerGstin": SELLER, "gstStateCode": "19", "supplyTax": "9.19", "totalGst": "9.19"},
        "subtotal": "51.06", "tax": "9.19", "total": "60.25"}
    item = {"itemIndex": 0, "quantity": 1, "amount": "51.06", "gstRate": 18, "taxAmount": "9.19", "hsnSac": ""}
    return invoice, item

class TestGst(unittest.TestCase):
    def test_portal_shape_and_equal_tax(self):
        inv, line = fixture()
        r = gst.build_draft("122026", SELLER, [inv], {"synthetic": [line]})
        self.assertEqual(r["payload"]["b2cs"], [{"sply_ty": "INTRA", "typ": "OE", "pos": "19", "rt": 18, "txval": 51.06, "csamt": 0, "camt": 4.6, "samt": 4.6}])
        self.assertEqual(r["payload"]["doc_issue"], {"doc_det": [{"doc_num": 1, "docs": [{"num": 1, "from": inv["invoiceNumber"], "to": inv["invoiceNumber"], "totnum": 1, "cancel": 0, "net_issue": 1}]}]})
        self.assertFalse(r["filingReady"])
        self.assertIn("TAX_ROUNDING", {x["code"] for x in r["warnings"]})
        self.assertIn("HSN_MISSING", {x["code"] for x in r["warnings"]})

    def test_cancellation_gap_and_missing_reservation(self):
        inv, line = fixture()
        other = dict(inv, invoiceId="two", invoiceNumber="T/2627/A/00003", status="cancelled")
        r = gst.build_draft("122026", SELLER, [other, inv], {"synthetic": [line]},
                            [{"invoiceNumber": "T/2627/A/00002", "reservedAt": AT}])
        docs = r["payload"]["doc_issue"]["doc_det"][0]["docs"]
        self.assertEqual(len(docs), 2)
        self.assertEqual(docs[1]["cancel"], 1)
        self.assertEqual(docs[1]["net_issue"], 0)
        self.assertIn("UNMATCHED_RESERVATION", {x["code"] for x in r["warnings"]})

    def test_b2b_excluded_not_disguised(self):
        inv, line = fixture()
        inv["buyerGstin"] = "19BBBBB0000B1Z5"
        r = gst.build_draft("122026", SELLER, [inv], {"synthetic": [line]})
        self.assertNotIn("b2cs", r["payload"])
        self.assertIn("B2B_UNSUPPORTED", {x["code"] for x in r["warnings"]})

    def test_unbalanced_invoice_excluded(self):
        inv, line = fixture()
        inv["total"] = "60.00"
        r = gst.build_draft("122026", SELLER, [inv], {"synthetic": [line]})
        self.assertNotIn("b2cs", r["payload"])

    def test_ist_boundary_and_period(self):
        start, end = gst.period_bounds("122026")
        self.assertEqual(datetime.fromtimestamp(start, gst.IST).isoformat(), "2026-10-01T00:00:00+05:30")
        self.assertEqual(datetime.fromtimestamp(end, gst.IST).isoformat(), "2027-01-01T00:00:00+05:30")
        with self.assertRaises(ValueError):
            gst.period_bounds("112026")

    def test_auth_fail_closed(self):
        self.assertEqual(gst.handler({"headers": {"Authorization": "Admin"}}, None)["statusCode"], 403)
        claims = {"token_use": "access", "sub": "synthetic", "cognito:groups": "[Operator, Viewer]"}
        event = {"requestContext": {"authorizer": {"jwt": {"claims": claims}}}}
        self.assertIsNone(gst.admin_actor(event))
        claims["cognito:groups"] = "[Admin, Viewer]"
        self.assertEqual(gst.admin_actor(event), "synthetic")
        claims["token_use"] = "id"
        self.assertIsNone(gst.admin_actor(event))

if __name__ == "__main__":
    unittest.main()
