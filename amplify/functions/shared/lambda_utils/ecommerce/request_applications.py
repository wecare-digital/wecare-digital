"""Order-bound response attachments. Customer payments use the verified website request rail."""
import datetime
import hashlib
import json
import re
import time


def require(ok):
    if not ok:
        raise ValueError("REQUEST_UNAVAILABLE")


def label(value):
    require(isinstance(value, str) and 0 < len(value.strip()) <= 100)
    return value.strip()


def publish(raw):
    require(isinstance(raw, dict) and isinstance(raw.get("fields"), list)
            and 1 <= len(raw["fields"]) <= 20)
    fields = []
    for field in raw["fields"]:
        require(isinstance(field, dict))
        kind = field.get("type")
        require(kind in ("text", "textarea", "number", "date", "select", "radio", "document", "checkbox", "consent"))
        options = []
        if kind in ("select", "radio"):
            choices = field.get("options")
            require(isinstance(choices, list) and 2 <= len(choices) <= 15)
            options = [label(x) for x in choices]
            require(len(set(options)) == len(options))
        fields.append(dict(type=kind, label=label(field.get("label")), options=options,
                           required=kind == "consent" or field.get("required") is True))
    form = dict(title=label(raw.get("title")), fields=fields)
    encoded = json.dumps(form, sort_keys=True).encode()
    require(len(encoded) <= 6000)
    form["version"] = hashlib.sha256(encoded).hexdigest()
    return form


def validate(form, answers, complete):
    require(isinstance(answers, list) and len(answers) == len(form["fields"]))
    for field, value in zip(form["fields"], answers):
        kind = field["type"]
        if kind in ("checkbox", "consent"):
            require(type(value) is bool and (value or not complete or not field["required"]))
            continue
        require(isinstance(value, str) and len(value) <= (2000 if kind == "textarea" else 250))
        if not value.strip():
            require(value == "" and (not complete or not field["required"]))
        elif kind == "number":
            require(re.fullmatch(r"-?\d{1,15}(\.\d{1,6})?", value))
        elif kind == "date":
            datetime.date.fromisoformat(value)
        elif field["options"]:
            require(value in field["options"])
    require(len(json.dumps(answers)) <= 16000)


APPLICATION_BASE = 19900


def quote():
    from . import unified_pricing
    parts = unified_pricing.price_components(APPLICATION_BASE)
    lines = [
        ("Application", parts["itemSubtotalPaise"]),
        ("GST (18%)", parts["supplyGstPaise"]),
        ("Delight", -parts["delightPaise"]),
        ("Express", parts["expressPaise"]),
        ("Convenience fee", parts["convenienceFeePaise"]),
        ("GST on convenience fee (18%)", parts["convenienceGstPaise"]),
    ]
    return dict(currency="INR", lines=[dict(label=k, paise=v) for k, v in lines],
                tax="exclusive", totalPaise=parts["totalPayablePaise"])


def payment_state(keys, attempts, submissions, owner, oid, number, request_key):
    from . import website_submit_request as rail
    click = rail._read(keys, "orderId", rail._click_id(owner, request_key))
    if not click:
        return None
    require(click.get("customerId") == owner and click.get("selectedOrderId") == oid
            and click.get("selectedOrderNumber") == number and click.get("requestKey") == request_key)
    attempt = rail._owned_attempt(attempts, click)
    if not attempt:
        return "pending"
    require(attempt.get("applicationSnapshot"))
    if (attempt.get("status") == rail.payment_attempt.PAYMENT_PAID
            and rail._request_saved(submissions, attempt, owner=owner, order_id=oid, number=number)):
        return "received"
    return "pending"


def document_page(documents, cursor):
    kwargs = dict(Select="SPECIFIC_ATTRIBUTES", Limit=100,
                  FilterExpression="(sourceType = :flow AND attribute_exists(dropDocsRequestId)) OR sourceType = :web",
                  ExpressionAttributeValues={":flow": "flow", ":web": "website-drop-docs"},
                  ProjectionExpression="documentId, sourceType, dropDocsRequestId, dropDocsPaymentAttemptId, "
                                       "orderNumber, targetReference, originalFileName, fileName, verificationStatus, "
                                       "createdAt, archivedAt, customerName, customerId, fileSize")
    if cursor:
        kwargs["ExclusiveStartKey"] = {"documentId": label(cursor)}
    page = documents.scan(**kwargs)
    rows = []
    for d in page.get("Items", []):
        rows.append(dict(source="WhatsApp" if d["sourceType"] == "flow" else "Website",
                         order=d.get("orderNumber") or d.get("targetReference") or d.get("dropDocsRequestId"),
                         customer=d.get("customerName") or d.get("customerId"),
                         request=d.get("dropDocsRequestId"), size=int(d.get("fileSize") or 0),
                         name=d.get("originalFileName") or d.get("fileName"), id=d["documentId"],
                         status="Archived" if d.get("archivedAt") else d.get("verificationStatus", "Unknown"),
                         payment=d.get("dropDocsPaymentAttemptId"), created=int(d.get("createdAt") or 0)))
    return dict(rows=rows, cursor=page.get("LastEvaluatedKey", {}).get("documentId"))


def uploads(keys, cursor):
    kwargs = dict(Select="SPECIFIC_ATTRIBUTES", Limit=150, FilterExpression="#kind = :kind",
                  ExpressionAttributeNames={"#kind": "kind"},
                  ExpressionAttributeValues={":kind": "WEBSITE_F003_UPLOAD_V1"},
                  ProjectionExpression="customerId, orderNumber, createdAt, files, validatedVersions, uploadExpiresAt, paymentAttemptId")
    if cursor:
        kwargs["ExclusiveStartKey"] = {"orderId": label(cursor)}
    page = keys.scan(**kwargs)
    rows = []
    for m in page.get("Items", []):
        for f in m["files"]:
            status = ("Verified" if f["documentId"] in m.get("validatedVersions", {}) else
                      "Expired / unverified" if m["uploadExpiresAt"] < time.time() else "Pending verification")
            rows.append(dict(customer=m.get("customerId"), size=int(f.get("size") or 0), order=m["orderNumber"], name=f["fileName"], id=f["documentId"],
                             created=int(m["createdAt"]), status=status, payment=m.get("paymentAttemptId", "")))
    return dict(rows=rows, cursor=page.get("LastEvaluatedKey", {}).get("orderId"))


def invoice_details(keys, attempts, invoices, owner, references):
    from . import order_keys
    from .f004_customer_view import _read
    result = []
    for ref in references:
        if not ref:
            continue
        reservation = order_keys.resolve_payment_reference(keys, ref) or {}
        aid = reservation.get("paymentAttemptId")
        if not aid or reservation.get("referenceId") != ref:
            continue
        attempt = _read(attempts, "paymentAttemptId", aid)
        iid = attempt.get("invoiceId")
        if (not iid or attempt.get("customerId") != owner or attempt.get("referenceId") != ref
                or attempt.get("status") != "PAYMENT_PAID" or not attempt.get("verifiedProviderPaymentId")):
            continue
        invoice = _read(invoices, "invoiceId", iid)
        if (invoice.get("referenceId") == ref and invoice.get("invoiceId") == iid
                and (invoice.get("providerPaymentId") or invoice.get("paymentId")) == attempt["verifiedProviderPaymentId"]):
            result.append(dict(reference=ref, number=invoice.get("invoiceNumber"),
                               total=str(invoice.get("total", "")), currency=invoice.get("currency", "INR")))
    return result


def execute(body, keys, orders, submissions, vault, *, actor=None, customer=None,
            attempts=None, invoices=None, documents=None, checkout=None):
    from . import f004_customer_view as view, order_keys
    op = body.get("op")
    if actor and op == "uploads":
        if body.get("source") == "documents":
            return document_page(documents, body.get("cursor"))
        return uploads(keys, body.get("cursor"))
    number = view.order_numbers([body.get("order")])[0]
    oid = view._read(keys, "orderId", order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
    require(oid)
    order = view._read(orders, "orderId", oid)
    owner = order.get("customerId")
    require(owner and order.get("orderNumber") == number and (actor or owner == customer))
    history, payments = view.history(keys, orders, submissions, owner, [number])
    if actor and op == "read":
        for request in history[number]:
            saved = view._read(submissions, "submissionId", request["reference"])
            if (saved.get("applicationSnapshot") and saved.get("customerId") == owner
                    and saved.get("orderId") == oid and saved.get("paymentStatus") == "paid"):
                request["application"] = json.loads(saved["applicationSnapshot"])
        reference = order.get("referenceId")
        refs = [reference] + [p["referenceId"] for p in payments[number]]
        return dict(requests=history[number], invoices=payments[number], reference=reference,
                    details=invoice_details(keys, attempts, invoices, owner, refs))
    ref = body.get("reference")
    require(any(r["reference"] == ref and (r["active"] or op in ("load", "status")) for r in history[number]))
    row = view._read(submissions, "submissionId", ref)
    require(row.get("customerId") == owner and row.get("orderId") == oid)
    rid = body.get("response")
    require(isinstance(rid, str) and view._UPDATE_ID.fullmatch(rid))
    if actor:
        require(op == "publish")
        raw = body.get("forms", [])
        require(isinstance(raw, list) and len(raw) <= 3)
        forms = [publish(f) for f in raw]
        require(len(set(f["version"] for f in forms)) == len(forms))
        file_id = body.get("fileId") or ""
        if file_id:
            require(isinstance(file_id, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", file_id))
            file = vault.get_item(Key={"fileId": file_id}, ConsistentRead=True,
                                  ProjectionExpression="fileId, ownerCustomerId, #state, orderNumber, orderId",
                                  ExpressionAttributeNames={"#state": "status"}).get("Item") or {}
            require(file.get("ownerCustomerId") == owner and file.get("status") == "active"
                    and file.get("orderNumber", number) == number and file.get("orderId", oid) == oid)
        view.publish_update(submissions, row, dict(id=rid, text=body.get("text")),
                            int(time.time()), actor=actor, attachments=dict(forms=forms, fileId=file_id))
        return {"published": True}
    require(op in ("load", "save", "quote", "pay", "status", "resume"))
    updates = row[view.UPDATE_FIELD]
    form = next((f for u in updates if u["id"] == rid for f in u.get("forms", [])
                 if f["version"] == body.get("version")), None)
    require(form)
    choices = {}
    if any(f["type"] == "document" for f in form["fields"]):
        from . import website_drop_docs_view
        docs = website_drop_docs_view.customer_history(keys, orders, attempts, documents, owner=owner, number=number)
        choices = {d["documentId"]: d["fileName"] for d in docs["documents"] if d["status"] == "approved"}
    key = "APPDRAFT#" + hashlib.sha256(json.dumps([owner, oid, ref, rid, form["version"]]).encode()).hexdigest()
    draft = view._read(keys, "orderId", key)
    revision = int(draft.get("revision", 0))
    request_key = hashlib.sha256(key.encode()).hexdigest()[:32]
    state = payment_state(keys, attempts, submissions, owner, oid, number, request_key)
    if op == "load":
        return dict(revision=revision, answers=draft.get("answers"), documents=choices, state=state)
    if op in ("status", "resume"):
        require(state)
        if state == "received":
            return {"state": state}
        return checkout(op, request_key, None, quote()["totalPaise"])
    require(not state)

    answers = body.get("answers")
    validate(form, answers, op in ("quote", "pay"))
    for field, answer in zip(form["fields"], answers):
        if field["type"] == "document" and answer:
            require(answer in choices)
    require(body.get("revision") == revision)
    pricing = quote() if op in ("quote", "pay") else None
    if op == "pay":
        require(revision and draft.get("answers") == answers and draft.get("quote") == pricing
                and draft.get("expires", 0) > time.time() and body.get("expectedTotalPaise") == pricing["totalPaise"])
        snapshot = dict(reference=ref, response=rid, form=form, answers=answers, revision=revision,
                        order=number, quote=pricing)
        return checkout(op, request_key, snapshot, pricing["totalPaise"])
    args = {} if not revision else {"ExpressionAttributeValues": {":rev": revision}}
    keys.put_item(Item=dict(orderId=key, revision=revision+1, answers=answers, quote=pricing, expires=int(time.time())+900, updatedAt=int(time.time())),
                  ConditionExpression="revision = :rev" if revision else "attribute_not_exists(orderId)", **args)
    return dict(revision=revision+1, quote=pricing)
