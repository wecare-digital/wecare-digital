"""Order-bound response attachments. No payment authority in this module."""
import datetime
import hashlib
import json
import os
import re
import time
from decimal import Decimal

QUOTE_TTL_SECONDS = 15 * 60
MAX_CHARGES = 20
MAX_TOTAL_PAISE = 5_000_000
DRAFT_KIND = "WEBSITE_REQUEST_APPLICATION_DRAFT_V1"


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


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                     ensure_ascii=True).encode()).hexdigest()


def _integer(value):
    if type(value) is int:
        return value
    if isinstance(value, Decimal) and value.is_finite() and value == value.to_integral_value():
        return int(value)
    raise ValueError("INVALID_STORED_INTEGER")


def quote(version):
    """No policy means no quote. No browser-supplied amount or tax authority."""
    policies = json.loads(os.getenv("REQUEST_APPLICATION_PRICING", "{}"))
    require(isinstance(policies, dict))
    policy = policies.get(version)
    if policy is None:
        return None
    require(isinstance(policy, dict) and policy.get("tax") in ("inclusive", "exclusive"))
    charges = policy.get("charges")
    require(isinstance(charges, list) and len(charges) <= MAX_CHARGES)
    lines = [{"label": "Application", "paise": 19900}]
    for charge in charges:
        require(isinstance(charge, dict) and set(charge) == {"label", "paise"})
        amount = charge["paise"]
        require(type(amount) is int and 0 < amount <= MAX_TOTAL_PAISE)
        lines.append(dict(label=label(charge["label"]), paise=amount))
    if policy["tax"] == "exclusive":
        rate = policy.get("gstBasisPoints")
        require(type(rate) is int and 0 <= rate <= 10000)
        lines.append(dict(label="GST", paise=(sum(x["paise"] for x in lines)*rate+5000)//10000))
    total = sum(x["paise"] for x in lines)
    require(19900 <= total <= MAX_TOTAL_PAISE)
    pricing = dict(currency="INR", lines=lines, tax=policy["tax"], totalPaise=total)
    pricing["pricingVersion"] = _digest({"version": version, "policy": policy})
    return pricing


def _bound_quote(pricing, binding, answers, now):
    if pricing is None:
        return None
    record = {**pricing, "createdAt": now, "expiresAt": now + QUOTE_TTL_SECONDS,
              "answersHash": _digest(answers), "assignmentId": binding["assignmentId"],
              "formVersion": binding["formVersion"]}
    record["quoteId"] = _digest({**record, "binding": binding})
    return record


def _public_quote(draft, binding, pricing, now):
    """Only return a current quote matching the saved answers and policy.
    DynamoDB numeric attributes may be Decimal; convert before hashing.
    """
    value = draft.get("quote")
    if not isinstance(value, dict) or not isinstance(pricing, dict):
        return None
    try:
        created = _integer(value.get("createdAt"))
        if not created <= now < _integer(value.get("expiresAt")):
            return None
        expected = _bound_quote(pricing, binding, draft["answers"], created)
        if value != expected:
            return None
        return expected
    except (ValueError, KeyError, TypeError):
        return None


def _draft_matches(draft, binding):
    # Earlier development snapshots have only a hash-derived key and no kind;
    # allow reading those exact legacy records but never another key namespace.
    return (not draft or
            (draft.get("kind") is None and set(draft) <= {"orderId", "revision", "answers", "updatedAt"}) or
            (draft.get("kind") == DRAFT_KIND and all(draft.get(k) == v for k, v in binding.items())))


def document_page(documents, cursor):
    kwargs = dict(Limit=100,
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
    kwargs = dict(Limit=25, FilterExpression="#kind = :kind",
                  ExpressionAttributeNames={"#kind": "kind"},
                  ExpressionAttributeValues={":kind": "WEBSITE_F003_UPLOAD_V1"},
                  ProjectionExpression="customerId, orderNumber, createdAt, files, validatedVersions, verifiedFiles, uploadExpiresAt, paymentAttemptId")
    if cursor:
        kwargs["ExclusiveStartKey"] = {"orderId": label(cursor)}
    page = keys.scan(**kwargs)
    rows = []
    for m in page.get("Items", []):
        verified = set(m.get("validatedVersions", {})) | {
            f.get("documentId") for f in (m.get("verifiedFiles") or []) if isinstance(f, dict)
        }
        for f in (m.get("files") or [])[:50]:
            if not isinstance(f, dict) or not f.get("documentId"):
                continue
            status = ("Verified metadata / access not granted" if f["documentId"] in verified else
                      "Expired / unverified" if int(m.get("uploadExpiresAt") or 0) < time.time()
                      else "Pending verification")
            rows.append(dict(customer=m.get("customerId"), size=int(f.get("size") or 0), order=m.get("orderNumber"),
                             name=f.get("fileName"), id=f["documentId"],
                             created=int(m.get("createdAt") or 0), status=status, payment=m.get("paymentAttemptId", "")))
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
            attempts=None, invoices=None, documents=None):
    from . import f004_customer_view as view, order_keys
    require(isinstance(body, dict) and bool(actor) != bool(customer))
    op = body.get("op")
    if actor and op == "uploads":
        if body.get("source") == "documents":
            return document_page(documents, body.get("cursor"))
        require(body.get("source") == "reservations")
        return uploads(keys, body.get("cursor"))
    number = view.order_numbers([body.get("order")])[0]
    oid = view._read(keys, "orderId", order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
    require(oid)
    order = view._read(orders, "orderId", oid)
    owner = order.get("customerId")
    require(owner and order.get("orderNumber") == number and (actor or owner == customer))
    history, payments = view.history(keys, orders, submissions, owner, [number])
    if actor and op == "read":
        reference = order.get("referenceId")
        refs = [reference] + [p["referenceId"] for p in payments[number]]
        return dict(requests=history[number], invoices=payments[number], reference=reference,
                    details=invoice_details(keys, attempts, invoices, owner, refs))
    ref = body.get("reference")
    require(any(r["reference"] == ref and (r["active"] or op in ("load", "application-state")) for r in history[number]))
    row = view._read(submissions, "submissionId", ref)
    require(row.get("customerId") == owner and row.get("orderId") == oid)
    rid = body.get("response")
    require(isinstance(rid, str) and view._UPDATE_ID.fullmatch(rid))
    if actor and op == "publish":
        raw = body.get("forms", [])
        require(isinstance(raw, list) and len(raw) <= 3)
        forms = [publish(f) for f in raw]
        require(len(set(f["version"] for f in forms)) == len(forms))
        file_id = body.get("fileId") or ""
        if file_id:
            require(isinstance(file_id, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", file_id))
            file = view._read(vault, "fileId", file_id)
            require(file.get("ownerCustomerId") == owner and file.get("status") == "active"
                    and file.get("orderNumber", number) == number and file.get("orderId", oid) == oid)
        view.publish_update(submissions, row, dict(id=rid, text=body.get("text")),
                            int(time.time()), actor=actor, attachments=dict(forms=forms, fileId=file_id))
        return {"published": True}
    require((actor and op == "application-state") or (customer and op in ("load", "save", "quote")))
    updates = row[view.UPDATE_FIELD]
    form = next((f for u in updates if u["id"] == rid for f in u.get("forms", [])
                 if f["version"] == body.get("version")), None)
    require(form)
    choices = {}
    if not actor and any(f["type"] == "document" for f in form["fields"]):
        from . import website_drop_docs_view
        docs = website_drop_docs_view.customer_history(keys, orders, attempts, documents, owner=owner, number=number)
        choices = {d["documentId"]: d["fileName"] for d in docs["documents"] if d["status"] == "approved"}
    assignment = _digest([owner, oid, ref, rid, form["version"]])
    # Keep the original draft key compatible with the other development branch.
    key = "APPDRAFT#" + hashlib.sha256(json.dumps([owner, oid, ref, rid, form["version"]]).encode()).hexdigest()
    binding = dict(assignmentId=assignment, customerId=owner, selectedOrderId=oid,
                   orderNumber=number, requestReference=ref, responseId=rid,
                   formVersion=form["version"])
    draft = view._read(keys, "orderId", key)
    require(_draft_matches(draft, binding))
    revision = _integer(draft.get("revision", 0))
    require(0 <= revision < 2**53 - 1)
    now = int(time.time())
    pricing = quote(form["version"])
    current_quote = _public_quote(draft, binding, pricing, now)
    if op == "application-state":
        # Staff sees lifecycle and quote metadata, not the customer's unsubmitted answers.
        return dict(assignmentId=assignment, state="quote_ready" if current_quote else
                    "draft" if revision else "assigned", revision=revision, quote=current_quote,
                    paymentEnabled=False)
    if op == "load":
        return dict(assignmentId=assignment, revision=revision, answers=draft.get("answers"),
                    documents=choices, quote=current_quote, paymentEnabled=False)
    answers = body.get("answers")
    validate(form, answers, op == "quote")
    for field, answer in zip(form["fields"], answers):
        if field["type"] == "document" and answer:
            require(answer in choices)
    supplied = body.get("revision")
    require(type(supplied) is int and supplied >= 0)
    # Replaying the same immediately previous write is safe after a lost response.
    # Changed answers, stale revisions or expired quotes require a fresh load.
    if supplied != revision:
        require(supplied + 1 == revision and draft.get("answers") == answers
                and draft.get("lastOperation") == op and (op == "save" or current_quote is not None))
        return dict(assignmentId=assignment, revision=revision,
                    quote=current_quote if op == "quote" else None, paymentEnabled=False)
    if op == "quote" and current_quote and draft.get("answers") == answers:
        return dict(assignmentId=assignment, revision=revision, quote=current_quote, paymentEnabled=False)
    frozen = _bound_quote(pricing, binding, answers, now) if op == "quote" else None
    next_row = dict(orderId=key, kind=DRAFT_KIND, **binding, revision=revision+1,
                    answers=answers, updatedAt=now, lastOperation=op)
    if frozen is not None:
        next_row["quote"] = frozen
    args = {} if not revision else {"ExpressionAttributeValues": {":rev": revision}}
    try:
        keys.put_item(Item=next_row,
                      ConditionExpression="revision = :rev" if revision else "attribute_not_exists(orderId)", **args)
    except Exception as exc:
        if not order_keys.is_conditional_failure(exc):
            raise
        latest = view._read(keys, "orderId", key)
        require(_draft_matches(latest, binding) and latest.get("revision") == revision+1
                and latest.get("answers") == answers and latest.get("lastOperation") == op)
        frozen = _public_quote(latest, binding, pricing, now) if op == "quote" else None
        require(op == "save" or frozen is not None)
    return dict(assignmentId=assignment, revision=revision+1, quote=frozen, paymentEnabled=False)
