"""Quarterly GST draft exporter. Only the portal-tested B2CS and Table 13 sections.
No invoice, payment, or sequence writes. No GST portal submission."""
import hashlib
import json
import logging
import os
import re
import time
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

IST = timezone(timedelta(hours=5, minutes=30))
CENT = Decimal("0.01")
ZERO = Decimal("0")
VERSION = "GST3.2.4"
RATES = {Decimal(x) for x in ("0.1", "0.25", "1", "1.5", "3", "5", "6", "7.5", "12", "18", "28", "40")}
NUMBER = re.compile(r"^([A-Za-z0-9/-]*?)([0-9]+)$")
log = logging.getLogger(__name__)

def money(value):
    if value is None or isinstance(value, bool):
        raise ValueError("Missing monetary evidence")
    amount = Decimal(str(value))
    if not amount.is_finite() or amount < 0 or amount != amount.quantize(CENT):
        raise ValueError("Invalid monetary evidence")
    return amount

def q(value):
    return value.quantize(CENT, rounding=ROUND_HALF_UP)

def num(value):
    return float(q(value))

def period_bounds(fp):
    if not isinstance(fp, str) or not re.fullmatch(r"(03|06|09|12)20[0-9]{2}", fp):
        raise ValueError("Select a quarterly GSTR-1 period ending March, June, September or December.")
    month, year = int(fp[:2]), int(fp[2:])
    start = datetime(year, month - 2, 1, tzinfo=IST)
    end = datetime(year + (month == 12), month % 12 + 1, 1, tzinfo=IST)
    return int(start.timestamp()), int(end.timestamp())

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()).hexdigest()

def document_ranges(invoices, warn):
    groups = defaultdict(list)
    seen = set()
    for inv in invoices:
        number = str(inv.get("invoiceNumber") or "").strip()
        if not number:
            if inv.get("status") != "claiming":
                warn("UNNUMBERED_INVOICE", "", "Invoice has no statutory number.")
            continue
        if number in seen:
            raise ValueError("Duplicate statutory invoice number: " + number)
        seen.add(number)
        match = NUMBER.fullmatch(number)
        if not match or len(number) > 16:
            warn("INVALID_INVOICE_NUMBER", number, "Check the statutory number before filing.")
            continue
        prefix, suffix = match.groups()
        groups[(prefix, len(suffix))].append((int(suffix), number, inv.get("status") == "cancelled"))
    docs = []
    def append(run):
        cancelled = sum(1 for row in run if row[2])
        docs.append({"num": len(docs) + 1, "from": run[0][1], "to": run[-1][1],
                     "totnum": len(run), "cancel": cancelled, "net_issue": len(run) - cancelled})
    for key, rows in sorted(groups.items()):
        run = []
        for row in sorted(rows):
            if run and row[0] != run[-1][0] + 1:
                warn("NUMBER_GAP", row[1], "Gap in this series; no missing numbers were assumed cancelled.")
                append(run)
                run = []
            run.append(row)
        if run:
            append(run)
    return docs, seen

def build_draft(fp, gstin, invoices, items_by_id, reservations=()):
    start, end = period_bounds(fp)
    if not re.fullmatch(r"[0-9]{2}[A-Z0-9]{13}", gstin):
        raise ValueError("Seller GSTIN configuration is invalid")
    warnings = []
    def warn(code, invoice, message):
        warnings.append({"code": code, "invoiceNumber": invoice, "message": message})
    grouped = defaultdict(lambda: [ZERO, ZERO])
    known_count = included_count = 0
    invoice_total = recorded_tax = ZERO
    warn("DRAFT_ONLY", "", "B2CS and Table 13 only. Review B2B, credit/debit notes, HSN, exempt and other sections separately before filing.")
    warn("QUARTER_RECONCILIATION", "", "Reconcile all issued documents and supplies for the entire quarter, including external records.")
    invoices = sorted((i for i in invoices if start <= int(i.get("createdAt") or 0) < end),
                      key=lambda i: (str(i.get("invoiceNumber") or ""), str(i.get("invoiceId") or "")))
    docs, seen = document_ranges(invoices, warn)
    for reservation in sorted(reservations, key=lambda r: str(r.get("invoiceNumber") or "")):
        number = str(reservation.get("invoiceNumber") or "")
        if start <= int(reservation.get("reservedAt") or 0) < end and number and number not in seen:
            warn("UNMATCHED_RESERVATION", number, "Reserved number has no matching invoice; reconcile rather than invent a cancellation.")
    for inv in invoices:
        number = str(inv.get("invoiceNumber") or "")
        if not number:
            continue
        known_count += 1
        if inv.get("status") == "cancelled":
            warn("CANCELLED_DOCUMENT", number, "Included in document counts; confirm any tax reversal or credit note.")
            continue
        if inv.get("status") == "claiming":
            warn("INCOMPLETE_INVOICE", number, "Incomplete invoice excluded from supply rows.")
            continue
        if inv.get("buyerGstin"):
            warn("B2B_UNSUPPORTED", number, "Buyer GSTIN exists; report separately in B2B.")
            continue
        if inv.get("paymentStatus") == "refunded" or inv.get("remarks") or inv.get("refundAmount"):
            warn("ADJUSTMENT_REVIEW", number, "Check refund/credit note evidence; original supply retained unless cancelled.")
        if inv.get("currency") != "INR":
            warn("CURRENCY_UNSUPPORTED", number, "Non-INR or missing currency excluded.")
            continue
        accounting = inv.get("gstAccounting") or {}
        pos = str(accounting.get("gstStateCode") or "")
        if not re.fullmatch(r"(0[1-9]|[12][0-9]|3[0-8]|97)", pos):
            warn("POS_MISSING", number, "Unresolved place of supply; invoice excluded.")
            continue
        if (accounting.get("sellerGstin") or inv.get("gstin")) != gstin:
            warn("SELLER_MISMATCH", number, "Seller GSTIN differs or is missing; invoice excluded.")
            continue
        lines = sorted(items_by_id.get(str(inv.get("invoiceId")), []), key=lambda r: int(r.get("itemIndex", -1)))
        if not lines:
            warn("ITEMS_MISSING", number, "No stored invoice items; invoice excluded.")
            continue
        if len({str(row.get("itemIndex")) for row in lines}) != len(lines):
            raise ValueError("Duplicate line item index for " + number)
        invoice_groups = defaultdict(lambda: [ZERO, ZERO])
        try:
            total = money(inv.get("total"))
            if pos != gstin[:2] and total > Decimal("100000"):
                warn("B2CL_UNSUPPORTED", number, "Large inter-state B2C invoice requires separate review; excluded.")
                continue
            subtotal = money(inv.get("subtotal"))
            discount = money(inv.get("discount", 0))
            shipping = money(inv.get("shipping", 0))
            handling = money(inv.get("handling", 0))
            fee = money(inv.get("convenienceFeeNet", 0))
            fee_tax = money(inv.get("convenienceFeeGst", 0))
            supply_tax = money(accounting.get("supplyTax", inv.get("tax")))
            gst = money(accounting.get("totalGst"))
            if gst != supply_tax + fee_tax:
                raise ValueError("GST header does not reconcile")
            if money(inv.get("convenienceFee", 0)) != fee + fee_tax:
                raise ValueError("Convenience fee does not reconcile")
            if subtotal - discount + shipping + handling + supply_tax + fee + fee_tax != total:
                raise ValueError("Invoice total does not reconcile")
            line_total = line_tax = ZERO
            for row in lines:
                quantity = Decimal(str(row.get("quantity")))
                if not quantity.is_finite() or quantity <= 0 or quantity != quantity.to_integral_value():
                    raise ValueError("Invalid quantity")
                value = money(row.get("amount")) * quantity
                rate = Decimal(str(row.get("gstRate")))
                tax = money(row.get("taxAmount"))
                line_total += value
                line_tax += tax
                if not row.get("hsnSac"):
                    warn("HSN_MISSING", number, "Line " + str(row.get("itemIndex")) + " has no HSN/SAC.")
                if rate == ZERO and tax == ZERO:
                    warn("ZERO_RATE_UNCLASSIFIED", number, "Zero-rate amount INR " + str(value) + " excluded; verify exempt, nil, non-GST or reimbursement treatment.")
                    continue
                if rate not in RATES or q(value * rate / 100) != tax:
                    raise ValueError("Line GST rate or tax does not reconcile")
                invoice_groups[(pos, rate)][0] += value
                invoice_groups[(pos, rate)][1] += tax
            if line_total != subtotal or line_tax != supply_tax:
                raise ValueError("Line amounts or taxes do not reconcile to header")
            if fee or fee_tax:
                if q(fee * Decimal("0.18")) != fee_tax:
                    raise ValueError("Convenience fee tax is not consistent with 18 percent")
                invoice_groups[(pos, Decimal("18"))][0] += fee
                invoice_groups[(pos, Decimal("18"))][1] += fee_tax
                warn("FEE_CLASSIFICATION", number, "Convenience fee included provisionally at 18%; confirm SAC.")
            if shipping or handling:
                warn("ANCILLARY_CHARGES", number, "Shipping/handling INR " + str(shipping + handling) + " excluded; confirm GST treatment.")
            if discount:
                warn("DISCOUNT_REVIEW", number, "Discount INR " + str(discount) + " retained as commercial reduction; confirm taxable value treatment.")
            if inv.get("paymentStatus") not in ("captured", "paid"):
                warn("UNPAID_DOCUMENT", number, "Numbered invoice included regardless of payment; confirm time of supply.")
            for key, values in invoice_groups.items():
                grouped[key][0] += values[0]
                grouped[key][1] += values[1]
            invoice_total += total
            recorded_tax += gst
            included_count += 1
        except (ValueError, InvalidOperation, TypeError) as exc:
            warn("AMOUNT_RECONCILIATION", number, "Invoice excluded: " + str(exc))
    b2cs = []
    exported_tax = ZERO
    for (pos, rate), (value, source_tax) in sorted(grouped.items()):
        intra = pos == gstin[:2]
        expected = q(value * rate / (200 if intra else 100))
        result_tax = expected * (2 if intra else 1)
        if result_tax != source_tax:
            warn("TAX_ROUNDING", "", "POS " + pos + " rate " + str(rate) + ": exported tax " + str(result_tax) + " vs stored " + str(source_tax) + "; reconcile.")
        entry = {"sply_ty": "INTRA" if intra else "INTER", "typ": "OE", "pos": pos,
                 "rt": num(rate), "txval": num(value), "csamt": 0}
        if intra:
            entry.update(camt=num(expected), samt=num(expected))
        else:
            entry["iamt"] = num(expected)
        b2cs.append(entry)
        exported_tax += result_tax
    payload = {"gstin": gstin, "fp": fp, "version": VERSION, "hash": "hash"}
    if b2cs:
        payload["b2cs"] = b2cs
    if docs:
        payload["doc_issue"] = {"doc_det": [{"doc_num": 1, "docs": docs}]}
    summary = {"invoiceCount": known_count, "includedInvoiceCount": included_count,
               "documentCount": sum(d["totnum"] for d in docs), "cancelledCount": sum(d["cancel"] for d in docs),
               "includedInvoiceTotal": num(invoice_total), "recordedGst": num(recorded_tax),
               "exportedGst": num(exported_tax), "taxableValue": num(sum((v[0] for v in grouped.values()), ZERO))}
    result = {"payload": payload, "summary": summary, "warnings": warnings, "filingReady": False}
    result["fingerprint"] = digest(result)
    return result

def admin_actor(event):
    # Only claims verified by the configured API Gateway JWT authorizer.
    jwt = (event.get("requestContext") or {}).get("authorizer", {}).get("jwt", {})
    claims = jwt.get("claims") or {}
    if claims.get("token_use") != "access" or not claims.get("sub"):
        return None
    groups = claims.get("cognito:groups", [])
    if isinstance(groups, str):
        groups = [part.strip(" []\"'") for part in groups.split(",")]
    return claims["sub"] if isinstance(groups, list) and "Admin" in groups else None

def response(code, data):
    return {"statusCode": code, "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps(data, ensure_ascii=True, separators=(",", ":"))}

def read_sources(fp, context):
    import boto3
    from boto3.dynamodb.conditions import Attr, Key
    start, end = period_bounds(fp)
    db = boto3.resource("dynamodb")
    def all_pages(table, operation, **kwargs):
        paginator = table.meta.client.get_paginator(operation)
        result = []
        for page in paginator.paginate(TableName=table.name, ConsistentRead=True, **kwargs):
            result.extend(page.get("Items", []))
            if len(result) > 10000 or context.get_remaining_time_in_millis() < 4000:
                raise RuntimeError("Report exceeds synchronous export budget")
        return result
    def project(fields):
        aliases = {"#f" + str(i): field for i, field in enumerate(fields.split())}
        return {"ProjectionExpression": ",".join(aliases), "ExpressionAttributeNames": aliases}
    inv = db.Table(os.environ["INVOICES_TABLE"])
    lines = db.Table(os.environ["INVOICE_ITEMS_TABLE"])
    keys = db.Table(os.environ["COMMERCE_KEYS_TABLE"])
    invoices = all_pages(inv, "scan", FilterExpression=Attr("createdAt").gte(start) & Attr("createdAt").lt(end),
        **project("invoiceId invoiceNumber createdAt status paymentStatus buyerGstin currency gstin gstAccounting total subtotal discount shipping handling convenienceFee convenienceFeeNet convenienceFeeGst tax remarks refundAmount"))
    items = {}
    for row in invoices:
        if row.get("invoiceId"):
            items[str(row["invoiceId"])] = all_pages(lines, "query", KeyConditionExpression=Key("invoiceId").eq(row["invoiceId"]),
                **project("invoiceId itemIndex amount quantity gstRate taxAmount hsnSac"))
    reservations = all_pages(keys, "scan", FilterExpression=Attr("orderId").begins_with("INVOICENO#") & Attr("reservedAt").gte(start) & Attr("reservedAt").lt(end),
        **project("invoiceNumber reservedAt"))
    return db, invoices, items, reservations

def handler(event, context):
    actor = admin_actor(event)
    if not actor:
        return response(403, {"error": "Workspace Admin access required"})
    try:
        if event.get("requestContext", {}).get("http", {}).get("method") != "POST":
            return response(405, {"error": "POST required"})
        body = json.loads(event.get("body") or "{}")
        if not isinstance(body, dict):
            raise ValueError("Invalid request")
        fp = body.get("period")
        period_bounds(fp)
        if body.get("action") not in ("preview", "export"):
            raise ValueError("Select preview or export")
        if body["action"] == "export" and (body.get("acknowledgeDraft") is not True or not isinstance(body.get("fingerprint"), str)):
            raise ValueError("Review the draft and acknowledge its limitations first")
        db, invoices, items, reservations = read_sources(fp, context)
        result = build_draft(fp, os.environ["SELLER_GSTIN"], invoices, items, reservations)
        if len(json.dumps(result)) > 200000:
            return response(413, {"error": "Report too large for synchronous export"})
        if body["action"] == "preview":
            return response(200, result)
        if result["fingerprint"] != body["fingerprint"]:
            return response(409, {"error": "Source changed since preview. Review again."})
        if not result["payload"].get("b2cs") and not result["payload"].get("doc_issue"):
            return response(422, {"error": "No eligible rows to export. Review warnings."})
        export_id = str(uuid.uuid4())
        snapshot = json.dumps(result, sort_keys=True, separators=(",", ":"))
        from boto3.dynamodb.conditions import Attr
        db.Table(os.environ["GST_EXPORTS_TABLE"]).put_item(
            Item={"period": fp, "exportId": export_id, "createdAt": int(time.time()),
                  "actor": actor, "sha256": result["fingerprint"], "snapshot": snapshot, "status": "DRAFT"},
            ConditionExpression=Attr("exportId").not_exists())
        result["exportId"] = export_id
        return response(200, result)
    except (ValueError, InvalidOperation, TypeError) as exc:
        return response(400, {"error": str(exc)[:250]})
    except Exception:
        log.exception("GST draft generation failed")
        return response(503, {"error": "GST export unavailable; no completed draft returned."})
