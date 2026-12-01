"""Native F003 upload and Standard Checkout eligibility.

Source supports the reviewed F003 contract. Runtime activation remains
explicit, version-scoped and contingent on the scanner/parser and publication
configuration; no separate merchant, secret or payment infrastructure.
"""
from __future__ import annotations

import os

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

import drop_docs_content
from lambda_utils import media_paths
from lambda_utils.ecommerce import website_drop_docs as upload
from lambda_utils.ecommerce import website_drop_docs_api as api
from lambda_utils.ecommerce import website_drop_docs_paid as paid

UPLOAD_RELEASED = True
PAYMENT_RELEASED = True

ACTIONS = {
    "drop-docs-web-readiness": {"action"},
    "drop-docs-web-reserve": {"action", "orderNumber", "clickKey", "note", "files"},
    "drop-docs-web-upload-status": {"action", "orderNumber", "clickKey"},
    "drop-docs-web-sign-file": {"action", "orderNumber", "clickKey", "documentId"},
    "drop-docs-web-verify-file": {"action", "orderNumber", "clickKey", "documentId"},
    "drop-docs-web-quote": {"action", "orderNumber", "clickKey"},
}


def ready():
    if not UPLOAD_RELEASED or os.environ.get("WEBSITE_F003_UPLOAD_ENABLED") != paid.VERSION:
        return False
    plan_id = os.environ.get("WEBSITE_F003_SCAN_PLAN_ID", "")
    if not plan_id or not drop_docs_content.parser_available():
        return False
    try:
        plan = boto3.client("guardduty").get_malware_protection_plan(MalwareProtectionPlanId=plan_id)
        bucket = plan.get("ProtectedResource", {}).get("S3Bucket", {})
        return (plan.get("Status") == "ACTIVE"
                and plan.get("Actions", {}).get("Tagging", {}).get("Status") == "ENABLED"
                and bucket.get("BucketName") == media_paths.BUCKET
                and bucket.get("ObjectPrefixes") == [upload.STAGING_PREFIX])
    except Exception:
        return False


def payment_ready():
    # Independent explicit release attestation. Never use the browser readiness
    # response as authority to initiate a payment.
    return (PAYMENT_RELEASED and os.environ.get("WEBSITE_F003_PAYMENT_ENABLED") == paid.VERSION
            and os.environ.get("WEBSITE_F003_PUBLICATION_ENABLED") == paid.VERSION
            and ready())


def dispatch(body, *, owner, keys, orders, s3_factory=None, quote_review=None, now=None):
    """Called ONLY after the checkout's customer auth and exact method/path checks.

    Returns (status, safe JSON body). Do not return S3 URLs except for the exact
    owner-scoped sign-file request, or expose raw manifest/payment identifiers.
    """
    action = body.get("action")
    if not isinstance(action, str) or action not in ACTIONS or set(body) != ACTIONS[action]:
        return 400, {"error": "INVALID_DROP_DOCS_FIELDS"}
    if not isinstance(owner, str) or not owner:
        return 403, {"error": "CUSTOMER_AUTH_REQUIRED"}
    available = ready()
    if action == "drop-docs-web-readiness":
        return 200, {"contract": paid.VERSION, "available": available,
                     "maxFiles": upload.MAX_FILES, "maxFileBytes": upload.MAX_FILE_BYTES,
                     "maxTotalBytes": upload.MAX_TOTAL_BYTES}
    if not available:
        return 503, {"error": "DROP_DOCS_UPLOAD_UNAVAILABLE"}
    number = body.get("orderNumber")
    click = body.get("clickKey")
    try:
        # Exact fields validated above; never accept an S3 key, version, owner,
        # MIME override or malware result from an API client.
        api.take_request_budget(keys, owner, action, now=now)
        if action == "drop-docs-web-reserve":
            manifest = api.reserve(keys, orders, owner=owner, number=number,
                                   click_key=click, note=body["note"], files=body["files"], now=now)
            return 200, {"contract": paid.VERSION, **api.public_status(manifest, now=now)}
        manifest = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click)
        if action == "drop-docs-web-upload-status":
            return 200, {"contract": paid.VERSION, **api.public_status(manifest, now=now)}
        if action == "drop-docs-web-quote":
            api.reviewable(manifest, now=now)
            if not callable(quote_review):
                return 503, {"error": "QUOTE_UNAVAILABLE"}
            quote = quote_review(manifest)
            if not isinstance(quote, dict) or quote.get("orderNumber") != number:
                return 503, {"error": "QUOTE_UNAVAILABLE"}
            # Quote only. Never return options or initiate a provider order.
            return 200, {"contract": paid.VERSION, "quote": quote, "paymentAvailable": payment_ready()}
        doc_id = body.get("documentId")
        if not isinstance(doc_id, str) or not upload._HEX32.fullmatch(doc_id):
            return 400, {"error": "INVALID_DOCUMENT_ID"}
        s3 = (s3_factory() if s3_factory else
              boto3.client("s3", config=Config(signature_version="s3v4")))
        if action == "drop-docs-web-sign-file":
            result = api.sign_file(s3, manifest, doc_id, now=now)
        else:
            result = api.verify_file(keys, orders, s3, owner=owner, number=number, click_key=click,
                                     document_id=doc_id, validate_content=drop_docs_content.validate_content, now=now)
        return 200, {"contract": paid.VERSION, **result}
    except upload.UploadRejected as exc:
        reason = str(exc)
        if reason in {"ORDER_UNAVAILABLE", "UPLOAD_UNAVAILABLE", "DOCUMENT_UNAVAILABLE"}:
            return 404, {"error": "DROP_DOCS_UPLOAD_UNAVAILABLE"}
        if reason in {"UPLOAD_RATE_LIMIT", "DAILY_UPLOAD_LIMIT"}:
            return 429, {"error": reason}
        if reason in {"MALWARE_SCAN_NOT_CLEAN", "ACTIVE_UPLOAD_EXISTS", "UPLOAD_EXPIRED",
                      "UPLOAD_MANIFEST_CONFLICT", "DOCUMENT_ALREADY_VERIFIED",
                      "UPLOAD_VERIFICATION_RETRY", "DOCUMENTS_NOT_VERIFIED", "UPLOAD_ALREADY_BOUND"}:
            return 409, {"error": reason}
        if reason in {"UPLOAD_QUOTA_UNAVAILABLE", "UPLOAD_RATE_UNAVAILABLE", "UPLOAD_SIGNING_UNAVAILABLE",
                      "UPLOAD_VERIFICATION_UNAVAILABLE", "CONTENT_VALIDATOR_UNAVAILABLE",
                      "INVALID_STORED_PATH", "STORAGE_NOT_PRIVATE"}:
            return 503, {"error": "DROP_DOCS_UPLOAD_UNAVAILABLE"}
        return 400, {"error": reason}
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code")
        # The deployed bucket policy intentionally denies HEAD/GET before a
        # clean scan. AccessDenied is NOT evidence of a clean or absent object.
        # Give the owner an opaque retry state without disclosing scan details.
        if action == "drop-docs-web-verify-file" and code in {"403", "AccessDenied", "Forbidden"}:
            return 409, {"error": "DOCUMENT_SCAN_PENDING_OR_UNAVAILABLE"}
        if code in {"404", "NoSuchKey", "NotFound"}:
            return 409, {"error": "DOCUMENT_NOT_UPLOADED"}
        return 503, {"error": "DROP_DOCS_UPLOAD_UNAVAILABLE"}
    except Exception:
        return 503, {"error": "DROP_DOCS_UPLOAD_UNAVAILABLE"}
