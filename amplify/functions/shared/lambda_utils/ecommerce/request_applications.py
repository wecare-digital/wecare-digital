"""Order-bound response attachments. Customer payments use the verified website request rail."""
import datetime
import hashlib
import json
import re
import time
from decimal import Decimal

QUOTE_SECONDS = 900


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


def _digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _whole(value):
    if type(value) is int or (isinstance(value, Decimal) and value.is_finite()
                              and value == value.to_integral_value()):
        return int(value)
    raise ValueError("INVALID_INTEGER")


def quote_identity(key, revision, answers, pricing, expires):
    return _digest([key, revision, answers, pricing, expires])


def current_quote(draft, key, pricing, now):
    """Read a saved quote, not an amount or quote supplied by the browser."""
    try:
        expires = _whole(draft.get("expires"))
        revision = _whole(draft.get("revision"))
        if revision < 1 or expires <= now or draft.get("quote") != pricing:
            return None
        qid = quote_identity(key, revision, draft["answers"], pricing, expires)
        # Legacy drafts predate quoteId; the existing stored answer, price and
        # revision checks still apply. A present but contradictory ID fails.
        if draft.get("quoteId", qid) != qid:
            return None
        return {**pricing, "quoteId": qid, "pricingVersion": _digest(pricing),
                "expiresAt": expires}
    except (ValueError, KeyError, TypeError):
        return None


def payment_context(keys, attempts, submissions, owner, oid, number, request_key):
    from . import website_submit_request as rail
    click = rail._read(keys, "orderId", rail._click_id(owner, request_key))
    if not click:
        return None, {}, None
    require(click.get("customerId") == owner and click.get("selectedOrderId") == oid
            and click.get("selectedOrderNumber") == number and click.get("requestKey") == request_key)
    attempt = rail._owned_attempt(attempts, click)
    if not attempt:
        return "pending", {}, None
    snapshot = json.loads(attempt.get("applicationSnapshot") or "null")
    require(isinstance(snapshot, dict) and snapshot.get("order") == number
            and _whole(attempt.get("amountPaise")) > 0
            and snapshot.get("quote", {}).get("totalPaise") == _whole(attempt["amountPaise"]))
    if attempt.get("status") == rail.payment_attempt.PAYMENT_PAID:
        phase = "received" if rail._request_saved(
            submissions, attempt, owner=owner, order_id=oid, number=number) else "saving"
    else:
        phase = "pending"
    return phase, attempt, snapshot


def payment_state(keys, attempts, submissions, owner, oid, number, request_key):
    return payment_context(keys, attempts, submissions, owner, oid, number, request_key)[0]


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


def _related_staff_records(orders, submissions, attempts, *, owner, oid, number):
    """Recent related records for an already-authorized staff order.
    Index candidates are not proof of ownership/payment. A bounded or denied
    read is explicitly marked incomplete; never scan unrelated customers.
    """
    from . import f004_customer_view as view, order_keys
    related_requests, related_payments, incomplete = [], [], []
    try:
        args = dict(IndexName="orderId", KeyConditionExpression="orderId = :order",
                    FilterExpression="websiteNonpaymentService IN (:review, :referral)",
                    ExpressionAttributeValues={":order": oid, ":review": "leave-review", ":referral": "referral"},
                    ProjectionExpression="submissionId", Select="SPECIFIC_ATTRIBUTES", Limit=100)
        seen = set()
        for _ in range(5):
            page = submissions.query(**args)
            for item in page.get("Items", []):
                sid = item.get("submissionId")
                if not isinstance(sid, str) or sid in seen or len(sid) > 100:
                    continue
                seen.add(sid)
                row = view._read(submissions, "submissionId", sid)
                service = row.get("websiteNonpaymentService")
                if (row.get("customerId") == owner and row.get("orderId") == oid
                        and row.get("orderNumber") == number and row.get("submissionId") == sid
                        and row.get("channel") == "website" and row.get("source") == "website"
                        and service in ("leave-review", "referral") and row.get("paymentRequired") is False
                        and row.get("paymentStatus") == "none" and not row.get("paymentAttemptId")):
                    related_requests.append(dict(reference=sid, service=service,
                        status=str(row.get("status") or "")[:50], createdAt=view._timestamp(row.get("createdAt"))))
            if not page.get("LastEvaluatedKey"):
                break
            args["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        else:
            incomplete.append("relatedRequests")
    except Exception:
        incomplete.append("relatedRequests")
    rows, complete = view.linked_receipts(orders, attempts, owner, oid, number)
    related_payments = [dict(reference=row["referenceId"], order=row["orderNumber"],
                             currency=row["currency"], total=str(Decimal(row["amountPaise"]) / Decimal(100)),
                             paidAt=row["paidAt"], service=row["service"]) for row in rows]
    if not complete:
        incomplete.append("relatedPayments")
    return related_requests, related_payments, incomplete


# Immutable reusable templates, within the existing CommerceKeys store. No scan
# of financial keys and no mutable aliases: assignments keep their frozen form.
_TEMPLATE_REGISTER = "REQUESTFORMREGISTRY#v1"
_TEMPLATE_LIMIT = 100
_TEMPLATE_BYTES = 240_000


def template_library(keys):
    from .f004_customer_view import _read
    row = _read(keys, "orderId", _TEMPLATE_REGISTER)
    entries = row.get("forms", [])
    require(isinstance(entries, list) and len(entries) <= _TEMPLATE_LIMIT)
    checked = []
    versions = set()
    for item in entries:
        require(isinstance(item, dict) and isinstance(item.get("form"), dict))
        form = publish(item["form"])
        require(form == item["form"] and form["version"] not in versions)
        versions.add(form["version"])
        checked.append(dict(form=form, createdAt=_whole(item["createdAt"]),
                            createdBy=label(item["createdBy"])))
    revision = _whole(row.get("revision", 0))
    require(revision >= 0 and bool(row) == (revision > 0))
    return dict(forms=checked, revision=revision)


def save_template(keys, raw, actor):
    form = publish(raw)
    old = template_library(keys)
    if any(x["form"]["version"] == form["version"] for x in old["forms"]):
        return old
    entries = old["forms"] + [dict(form=form, createdAt=int(time.time()), createdBy=label(actor))]
    require(len(entries) <= _TEMPLATE_LIMIT and len(json.dumps(entries).encode()) <= _TEMPLATE_BYTES)
    revision = old["revision"]
    if not revision:
        keys.put_item(Item=dict(orderId=_TEMPLATE_REGISTER, kind="REQUEST_FORM_REGISTER_V1",
                                revision=1, forms=entries), ConditionExpression="attribute_not_exists(orderId)")
    else:
        keys.update_item(Key={"orderId": _TEMPLATE_REGISTER},
                         UpdateExpression="SET forms = :forms, revision = :next",
                         ConditionExpression="#kind = :kind AND revision = :old",
                         ExpressionAttributeNames={"#kind": "kind"},
                         ExpressionAttributeValues={":forms": entries, ":next": revision+1, ":old": revision,
                                                    ":kind": "REQUEST_FORM_REGISTER_V1"})
    return dict(forms=entries, revision=revision+1)


def _verified_request_kind(order, oid, row):
    from . import f004_customer_view as view, website_submit_request as service
    ref = row.get("submissionId")
    if (not isinstance(ref, str) or row.get("customerId") != order.get("customerId")
            or not order.get("customerId") or row.get("orderId") != oid
            or row.get("orderNumber") != order.get("orderNumber")):
        return None
    if view.is_saved_website_track(row):
        return ("Track", True)
    if view._REQUEST_REFERENCE.fullmatch(ref):
        activities = order.get("serviceActivities")
        for activity in activities if isinstance(activities, list) else []:
            if not isinstance(activity, dict):
                continue
            spec = service.SPECS.get(activity.get("serviceCode"))
            if (spec and activity.get("flowSubmissionId") == ref
                    and activity.get("paymentAttemptId") == row.get("paymentAttemptId")
                    and ref.startswith(spec.reference_prefix + "-")
                    and service.is_saved_website_request(row, spec)):
                name = "Submit Application" if row.get("applicationSnapshot") and spec is service.SUBMIT else spec.label
                return (name, True)
    nonpaid = row.get("websiteNonpaymentService")
    if (nonpaid in ("leave-review", "referral") and row.get("channel") == "website"
            and row.get("source") == "website" and row.get("paymentRequired") is False
            and row.get("paymentStatus") == "none" and not row.get("paymentAttemptId")
            and isinstance(row.get("websiteNonpaymentFingerprint"), str)
            and re.fullmatch(r"[a-f0-9]{64}", row["websiteNonpaymentFingerprint"])):
        return ("Referral" if nonpaid == "referral" else "Leave Review", False)
    return None


def request_directory(keys, orders, submissions, cursor):
    """Administrator-only paged history over the existing known flow indexes.
    Index keys discover candidates; exact base reads establish order membership.
    No note, phone, answers or document path leaves this directory projection.
    """
    from . import f004_customer_view as view, order_keys, website_submit_request as service
    from lambda_utils import track_shipping_response, customer_ideas, referral_response
    codes = list(dict.fromkeys([s.flow_code for s in service.SPECS.values()]
                             + [track_shipping_response.FLOW_CODE, customer_ideas.FLOW_CODE, referral_response.FLOW_CODE]))
    if cursor is None or cursor == "":
        index, previous = 0, ""
    else:
        require(isinstance(cursor, dict) and set(cursor) == {"index", "submissionId"})
        index, previous = cursor["index"], cursor["submissionId"]
        require(type(index) is int and 0 <= index < len(codes) and isinstance(previous, str)
                and len(previous) <= 128)
    code = codes[index]
    args = dict(IndexName="flowCode", KeyConditionExpression="flowCode = :code",
                ExpressionAttributeValues={":code": code}, ProjectionExpression="submissionId",
                Select="SPECIFIC_ATTRIBUTES", Limit=30)
    if previous:
        args["ExclusiveStartKey"] = {"flowCode": code, "submissionId": previous}
    page = submissions.query(**args)
    rows = []
    seen = set()
    for candidate in page.get("Items", []):
        sid = candidate.get("submissionId")
        if not isinstance(sid, str) or not sid or len(sid)>128 or sid in seen:
            continue
        seen.add(sid)
        row = view._read(submissions, "submissionId", sid)
        if row.get("flowCode") != code or row.get("submissionId") != sid:
            continue
        oid, number = row.get("orderId"), row.get("orderNumber")
        if not isinstance(oid, str) or not oid or not order_keys.is_public_order_number(number):
            continue
        mapped = view._read(keys, "orderId", order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
        if mapped != oid:
            continue
        order = view._read(orders, "orderId", oid)
        if order.get("orderNumber") != number:
            continue
        kind = _verified_request_kind(order, oid, row)
        if kind:
            rows.append(dict(reference=sid, service=kind[0], canRespond=kind[1],
                             order=number, customer=order.get("customerUuid") or order["customerId"],
                             status=str(row.get("status") or "")[:50], createdAt=view._timestamp(row.get("createdAt"))))
    last = page.get("LastEvaluatedKey")
    if last:
        require(last.get("flowCode") == code and isinstance(last.get("submissionId"), str))
        next_cursor = dict(index=index, submissionId=last["submissionId"])
    else:
        next_cursor = dict(index=index+1, submissionId="") if index+1 < len(codes) else None
    return dict(rows=rows, cursor=next_cursor, flow=code)


def _audit(row):
    from . import f004_customer_view as view
    result = []
    raw = row.get(view.UPDATE_FIELD)
    for update in reversed(raw if isinstance(raw, list) else []):
        if not isinstance(update, dict):
            continue
        stamp = view._timestamp(update.get("postedAt"))
        rid = update.get("id")
        if not stamp or not isinstance(rid, str) or not view._UPDATE_ID.fullmatch(rid):
            continue
        result.append(dict(response=rid, postedAt=stamp, actor=str(update.get("postedBy") or "Unknown")[:150],
                           forms=[f.get("version") for f in update.get("forms", []) if isinstance(f, dict) and isinstance(f.get("version"), str)],
                           files=view.attachment_ids(update)))
    return result


def execute(body, keys, orders, submissions, vault, *, actor=None, customer=None,
            attempts=None, invoices=None, documents=None, checkout=None):
    from . import f004_customer_view as view, order_keys
    require(isinstance(body, dict) and bool(actor) != bool(customer))
    op = body.get("op")
    if actor and op == "directory":
        require(set(body) <= {"action", "op", "cursor"})
        return request_directory(keys, orders, submissions, body.get("cursor"))
    if actor and op == "form-library":
        require(set(body) <= {"action", "op"})
        return template_library(keys)
    if actor and op == "save-form-template":
        require(set(body) <= {"action", "op", "form"})
        return save_template(keys, body.get("form"), actor)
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
    # Exact historical references remain usable beyond the recent-view limit.
    if actor and op == "read":
        selected = body.get("reference")
        if selected:
            require(isinstance(selected, str) and len(selected) <= 128)
            saved = view._read(submissions, "submissionId", selected)
            kind = _verified_request_kind(order, oid, saved)
            require(saved.get("submissionId") == selected and kind and kind[1])
            exact = view._public_request(saved, selected)
            exact["updates"] = view._public_updates(saved.get(view.UPDATE_FIELD), full=True)
            exact["audit"] = _audit(saved)
            history = {number: [exact]}
            payments = {number: view.f004_paid_activities.payments(order)}
        else:
            history, payments = view.history(keys, orders, submissions, owner, [number])
        for request in history[number]:
            saved = view._read(submissions, "submissionId", request["reference"])
            if (saved.get("applicationSnapshot") and saved.get("customerId") == owner
                    and saved.get("orderId") == oid and saved.get("paymentStatus") == "paid"):
                request["application"] = json.loads(saved["applicationSnapshot"])
        reference = order.get("referenceId")
        refs = [reference] + [p["referenceId"] for p in payments[number]]
        related_requests, related_payments, incomplete = _related_staff_records(
            orders, submissions, attempts, owner=owner, oid=oid, number=number)
        refs.extend(p["reference"] for p in related_payments)
        return dict(requests=history[number], invoices=payments[number], reference=reference,
                    customerReference=order.get("customerUuid") or owner,
                    relatedRequests=related_requests, relatedPayments=related_payments,
                    relatedIncomplete=incomplete,
                    details=invoice_details(keys, attempts, invoices, owner, refs))
    ref = body.get("reference")
    require(isinstance(ref, str) and len(ref) <= 128)
    row = view._read(submissions, "submissionId", ref)
    kind = _verified_request_kind(order, oid, row)
    require(row.get("submissionId") == ref and kind and kind[1])
    require(view._public_request(row, ref)["active"] or op in ("load", "status", "resume"))
    rid = body.get("response")
    require(isinstance(rid, str) and view._UPDATE_ID.fullmatch(rid))
    if actor:
        require(op == "publish")
        raw = body.get("forms", [])
        require(isinstance(raw, list) and len(raw) <= 3)
        forms = [publish(f) for f in raw]
        require(len(set(f["version"] for f in forms)) == len(forms))
        legacy = body.get("fileId") or ""
        file_ids = body.get("fileIds", [legacy] if legacy else [])
        require(not ("fileIds" in body and legacy) and isinstance(file_ids, list)
                and len(file_ids) <= 10)
        require(all(isinstance(x, str) and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", x) for x in file_ids)
                and len(set(file_ids)) == len(file_ids))
        for file_id in file_ids:
            file = vault.get_item(Key={"fileId": file_id}, ConsistentRead=True,
                                  ProjectionExpression="fileId, ownerCustomerId, #state, orderNumber, orderId",
                                  ExpressionAttributeNames={"#state": "status"}).get("Item") or {}
            require(file.get("fileId", file_id) == file_id
                    and file.get("ownerCustomerId") == owner and file.get("status") == "active"
                    and file.get("orderNumber", number) == number and file.get("orderId", oid) == oid)
        attachments = dict(forms=forms, fileId=file_ids[0] if file_ids else "")
        if len(file_ids)>1:
            attachments["fileIds"] = file_ids
        view.publish_update(submissions, row, dict(id=rid, text=body.get("text")),
                            int(time.time()), actor=actor, attachments=attachments)
        return {"published": True}
    require(op in ("load", "save", "quote", "pay", "status", "resume"))
    updates = row.get(view.UPDATE_FIELD) or []
    matches = [f for u in updates if isinstance(u, dict) and u.get("id") == rid
               for f in u.get("forms", []) if isinstance(f, dict) and f.get("version") == body.get("version")]
    require(len(matches) == 1)
    form = matches[0]
    require(publish(form) == form)
    key = "APPDRAFT#" + hashlib.sha256(json.dumps([owner, oid, ref, rid, form["version"]]).encode()).hexdigest()
    draft = view._read(keys, "orderId", key)
    revision = _whole(draft.get("revision", 0))
    require(0 <= revision < 2**53 - 1)
    request_key = hashlib.sha256(key.encode()).hexdigest()[:32]
    state, attempt, snapshot = payment_context(keys, attempts, submissions, owner, oid, number, request_key)
    if snapshot is not None:
        require(snapshot.get("reference") == ref and snapshot.get("response") == rid
                and snapshot.get("form") == form)
    if state:
        if op == "load" or state == "received":
            require(op in ("load", "status", "resume"))
            result = {"state": state, "revision": revision}
            if attempt:
                result["amountPaise"] = _whole(attempt["amountPaise"])
            return result
        require(op in ("status", "resume"))
        # The shared F004 rail has one current order pointer. Never inspect
        # or resume a newer unrelated request when this assignment is older.
        if not attempt:
            return {"state": state}
        from . import website_submit_request as rail
        pointer = rail._owned_pointer(keys, owner, oid, number)
        amount = _whole(attempt["amountPaise"])
        if (pointer.get("requestKey") != request_key
                or pointer.get("paymentAttemptId") != attempt.get("paymentAttemptId")):
            return {"state": state, "amountPaise": amount}
        # Recovery uses the frozen captured/attempt amount, not today's price;
        # also retain application receiver readiness during resume.
        return checkout(op, request_key, snapshot, amount)
    require(op in ("load", "save", "quote", "pay"))
    choices = {}
    if any(f["type"] == "document" for f in form["fields"]):
        from . import website_drop_docs_view
        docs = website_drop_docs_view.customer_history(keys, orders, attempts, documents, owner=owner, number=number)
        choices = {d["documentId"]: d["fileName"] for d in docs["documents"] if d["status"] == "approved"}
    now = int(time.time())
    pricing = quote()
    presented = current_quote(draft, key, pricing, now)
    if op == "load":
        return dict(revision=revision, answers=draft.get("answers"), documents=choices, state=None,
                    quote=presented)
    answers = body.get("answers")
    validate(form, answers, op in ("quote", "pay"))
    for field, answer in zip(form["fields"], answers):
        if field["type"] == "document" and answer:
            require(answer in choices)
    supplied = body.get("revision")
    require(type(supplied) is int and supplied >= 0)
    if op == "quote" and presented and draft.get("answers") == answers and supplied in (revision, revision-1):
        return dict(revision=revision, quote=presented)
    require(supplied == revision)
    if op == "pay":
        require(revision and draft.get("answers") == answers and presented
                and type(body.get("expectedTotalPaise")) is int
                and body["expectedTotalPaise"] == pricing["totalPaise"]
                and body.get("quoteId") in (None, presented["quoteId"]))
        snapshot = dict(reference=ref, response=rid, form=form, answers=answers, revision=revision,
                        order=number, quote=pricing, quoteId=presented["quoteId"],
                        pricingVersion=presented["pricingVersion"], quoteExpiresAt=presented["expiresAt"])
        return checkout(op, request_key, snapshot, pricing["totalPaise"])
    next_row = dict(orderId=key, revision=revision+1, answers=answers,
                    quote=pricing if op == "quote" else None,
                    expires=now+QUOTE_SECONDS if op == "quote" else 0, updatedAt=now)
    if op == "quote":
        next_row["quoteId"] = quote_identity(key, revision+1, answers, pricing, next_row["expires"])
    args = {} if not revision else {"ExpressionAttributeValues": {":rev": revision}}
    try:
        keys.put_item(Item=next_row,
                      ConditionExpression="revision = :rev" if revision else "attribute_not_exists(orderId)", **args)
    except Exception as exc:
        if not order_keys.is_conditional_failure(exc) or op != "quote":
            raise
        latest = view._read(keys, "orderId", key)
        require(latest.get("revision") == revision+1 and latest.get("answers") == answers)
        existing = current_quote(latest, key, pricing, now)
        require(existing)
        return dict(revision=revision+1, quote=existing)
    return dict(revision=revision+1, quote=current_quote(next_row, key, pricing, now) if op == "quote" else None)
