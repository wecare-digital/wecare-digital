"""
System Cleanup Lambda Handler
Previews and clears a NARROW allow-list of cache/analytics tables.
GET previews item counts and mints a confirmation token; POST deletes the resources named
in `selected`, which must match that token's selection exactly.

What actually gates the delete, stated precisely
------------------------------------------------
Four things, all of which have to hold:

1. `require_auth(event, required_role='Admin')` - an Admin on a STAFF-pool token. The
   docstring here used to claim "the caller must be an authenticated admin" while the
   code passed no `required_role` at all, so **any** authenticated caller qualified, and
   before the staff-pool pin in `lambda_utils.middleware` that included a customer-pool
   token.
2. For POST, an enrolled second factor: `event['_auth']['mfaEnrolled'] is True`. Read off
   the auth result rather than off `ADMIN_MFA_REQUIRED`, which is NOT set on
   `wecare-system-cleanup` - so relying on the env var would have been a check that does
   nothing on the one function that needs it most.
3. A server-side confirmation token from `GET`, bound to the exact selection and
   single-use. The word "confirm" used to refer to a dialog in the admin UI, which is a
   client-side courtesy; a direct POST skipped it entirely. It is now a server fact.
4. An explicit `selected` list, every entry of which is on `CLEANUP_ALLOWLIST`. Nothing
   is deleted by default, there is no "all" shorthand, and an empty list deletes nothing.

And one thing that has to be recorded: a durable audit row, written BEFORE the first
delete, and failing CLOSED. `lambda_utils.audit.record_audit` fails open by design; for
an irreversible bulk delete that trade is wrong, so this handler checks the return value
and refuses 503 on `None`. `AuditLogsTable` is in `PROTECTED_TABLES` and matches the
keyword deny list, because an audit trail inside the deletable set is not an audit trail.

What is NO LONGER selectable, and why
-------------------------------------
Auto-discovery is gone. `_discover_tables()` merged every `stack-wecare-digital-*` table
not in a four-entry `PROTECTED_TABLES` into the registry, and `_discover_s3_prefixes()`
did the same for every folder three levels under `o/stack/`. So ContactsTable,
InvoicesTable, PaymentsTable, AuditLogsTable and every future table were selectable, and
a new table became selectable merely by existing. The curated registry was a hole too -
it named contacts, invoices, invoice_items, payments, razorpay_webhook_log, the commerce
key mapping and audit_logs outright.

The registry below is kept for DISPLAY, so an operator can still see what exists and how
much is in it, but every entry is now marked `selectable` or `protected` with a reason,
and only `CLEANUP_ALLOWLIST` is selectable. **All S3 prefixes and all SQS queues are
refused**: S3 under `o/stack/` and `secure/stack/` holds customer media, invoice
renditions and product images, and purging a DLQ or the bulk queue discards undelivered
customer work. Neither is a cache. Extending the allow-list is an owner decision, taken
one table at a time with a recorded reason.

No EventBridge rule targets this function, so nothing here runs on a schedule. The
similarly named `wecare-media-cleanup` IS scheduled daily, but it only expires
DynamoDB rows and never touches S3.

**The S3 prefixes below deleted nothing until 2026-09-28.** They all pointed at `stack/`
at the bucket root, which holds zero objects, so every sweep reported success having
removed nothing. Rooting them under `o/` made this path reach real data for the first
time - see lambda_utils/media_paths. Treat changes here as destructive, because now they
are.
"""

import os
import json
import time
import logging
import boto3
from typing import Dict, Any, List, Optional
from botocore.exceptions import ClientError

from lambda_utils.response import cors_response, cors_headers, options_response, extract_origin

from lambda_utils import destructive_confirm
from lambda_utils.audit import record_audit
from lambda_utils.logging import get_logger
from lambda_utils import media_paths  # one bucket, two roots: o/ public, secure/ gated
from lambda_utils import fresh_start

logger = get_logger(__name__)

REGION = os.environ.get('AWS_REGION', 'us-east-1')
BUCKET = os.environ.get('MEDIA_BUCKET', media_paths.BUCKET)
# Compatibility/source-of-truth alias: confirmation storage is owned by the shared helper.
# Tests and diagnostics read this name from the handler, while the value itself lives in one place.
SYSTEM_CONFIG_TABLE = destructive_confirm.SYSTEM_CONFIG_TABLE
#: Namespaces this route's confirmation tokens, so a token minted for a message wipe can
#: never be redeemed here and vice versa.
CONFIRM_SCOPE = 'cleanup'
#: How long a preview's token stays usable. Long enough to read the counts and decide,
#: short enough that a token left in a tab is not a standing authorisation.
CONFIRM_TOKEN_TTL_SECONDS = 15 * 60

dynamodb = boto3.resource('dynamodb', region_name=REGION)
dynamodb_client = boto3.client('dynamodb', region_name=REGION)
s3 = boto3.client('s3', region_name=REGION)
sqs = boto3.client('sqs', region_name=REGION)

# CORS headers provided by lambda_utils.response.cors_headers(origin)

# All clearable resources grouped by category
CLEANUP_RESOURCES = {
    'whatsapp_inbox': {
        'label': 'WhatsApp Inbox (Inbound)',
        'category': 'Messages',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-WhatsAppInboundTable',
    },
    'whatsapp_outbox': {
        'label': 'WhatsApp Outbox (Outbound)',
        'category': 'Messages',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-WhatsAppOutboundTable',
    },
    'contacts': {
        'label': 'Contacts',
        'category': 'Contacts',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-ContactsTable',
    },
    'media_files': {
        'label': 'Media Files (DB records)',
        'category': 'Media',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-MediaFilesTable',
    },
    'whatsapp_calling': {
        'label': 'WhatsApp Call Logs',
        'category': 'Voice',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-WhatsAppCallingTable',
    },
    'voice_cdr': {
        'label': 'Voice CDR Records',
        'category': 'Voice',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-VoiceCDRTable',
    },
    'voice_aws': {
        'label': 'Voice (AWS End User Messaging)',
        'category': 'Voice',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-VoiceAwsTable',
    },
    'invoices': {
        'label': 'Invoices',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-InvoicesTable',
    },
    'invoice_items': {
        'label': 'Invoice Line Items',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-InvoiceItemsTable',
    },
    'invoice_assets': {
        'label': 'Invoice Assets (PDFs)',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-InvoiceAssetsTable',
    },
    'invoice_delivery_log': {
        'label': 'Invoice Delivery Log',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-InvoiceDeliveryLogTable',
    },
    'invoice_sequence': {
        'label': 'Invoice Sequence Counter',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-InvoiceSequenceTable',
    },
    'payments': {
        'label': 'Payments',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-PaymentsTable',
    },
    'razorpay_webhook_log': {
        'label': 'Razorpay Webhook Log',
        'category': 'Invoices & Payments',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-RazorpayWebhookLogTable',
    },
    'scheduled_messages': {
        'label': 'Scheduled Messages',
        'category': 'Messages',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-ScheduledMessagesTable',
    },
    'bulk_jobs': {
        'label': 'Bulk Jobs',
        'category': 'Bulk',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-BulkJobsTable',
    },
    'bulk_recipients': {
        'label': 'Bulk Recipients',
        'category': 'Bulk',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-BulkRecipientsTable',
    },
    'whatsapp_voice_log': {
        'label': 'WhatsApp Voice (TTS) Log',
        'category': 'Voice',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-WhatsAppVoiceTable',
    },
    's3_invoices': {
        'label': 'S3: Invoice Files',
        'category': 'S3 Storage',
        # `secure`, matching where invoice-engine and inbound-whatsapp-handler now write. A
        # rendered invoice carries customer PII, so it moved off the unauthenticated `o/` root.
        # This entry has to move with it or cleanup silently sweeps an empty prefix and the real
        # objects accumulate forever — a counter reading zero looks like success.
        'type': 's3',
        'prefix': media_paths.INVOICE_CUSTOMER_IMAGE_PREFIX,
    },
    's3_whatsapp_media': {
        'label': 'S3: WhatsApp Media',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/'),
    },
    's3_whatsapp_voice': {
        'label': 'S3: WhatsApp Voice (TTS)',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/voice/'),
    },
    # --- Additional resources (full factory reset coverage) ---
    'dlq_messages': {
        'label': 'DLQ Messages (Failed Retry Queue)',
        'category': 'Messages',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-DLQMessagesTable',
    },
    # The canonical store for every channel's messages (SMS, RCS, voice breadcrumbs and
    # the unified inbox mirror). Customer history, so the keyword guard protects it.
    'messages': {
        'label': 'Messages (All Channels)',
        'category': 'Messages',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-MessagesTable',
    },
    'dlt_templates': {
        'label': 'DLT Templates',
        'category': 'SMS',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-DLTTemplates',
    },
    'commerce_keys': {
        'label': 'Commerce Key Mapping',
        'category': 'Ecommerce',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-CommerceKeys',
    },
    'template_analytics': {
        'label': 'Template Analytics',
        'category': 'Analytics & Logs',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-TemplateAnalyticsTable',
    },
    # Every channel's flow responses (WhatsApp Flows, website, staff) and the folded review,
    # appointment, Rx slot, enterprise and amendment records live in this one table now. It
    # is customer data, so it stays outside CLEANUP_ALLOWLIST like the table it replaced.
    'submit_requests': {
        'label': 'Flow Submissions (all channels)',
        'category': 'Analytics & Logs',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-FlowSubmissionTable',
    },
    'audit_logs': {
        'label': 'Audit Logs',
        'category': 'Analytics & Logs',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-AuditLogsTable',
    },
    'rate_limit': {
        'label': 'Rate Limit Trackers',
        'category': 'System',
        'type': 'dynamodb',
        'table': 'stack-wecare-digital-RateLimitTable',
    },
    's3_whatsapp_media_incoming': {
        'label': 'S3: WhatsApp Media (Incoming)',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/incoming/'),
    },
    's3_whatsapp_media_outgoing': {
        'label': 'S3: WhatsApp Media (Outgoing)',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/outgoing/'),
    },
    's3_template_headers': {
        'label': 'S3: Template Headers',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/template-headers/'),
    },
    's3_product_images': {
        'label': 'S3: Product Images',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.CATALOG_GENERATED_MEDIA_PREFIX,
    },
    's3_reports': {
        'label': 'S3: Reports & Exports',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.PUBLIC_STREAM_MEDIA_REPORTS_PREFIX,
    },
    's3_whatsapp_calling_ai': {
        'label': 'S3: WhatsApp Calling AI Audio',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/calling-ai/'),
    },
    's3_whatsapp_downloads': {
        'label': 'S3: WhatsApp Media Downloads',
        'category': 'S3 Storage',
        'type': 's3',
        'prefix': media_paths.deliverable_public('whatsapp/downloads/'),
    },
    # SQS Queues
    'sqs_inbound_dlq': {
        'label': 'SQS: Inbound DLQ',
        'category': 'SQS Queues',
        'type': 'sqs',
        'queue': 'stack-wecare-digital-inbound-dlq',
    },
    'sqs_bulk_dlq': {
        'label': 'SQS: Bulk DLQ',
        'category': 'SQS Queues',
        'type': 'sqs',
        'queue': 'stack-wecare-digital-bulk-dlq',
    },
    'sqs_bulk_queue': {
        'label': 'SQS: Bulk Queue',
        'category': 'SQS Queues',
        'type': 'sqs',
        'queue': 'stack-wecare-digital-bulk-queue',
    },
    'sqs_outbound_dlq': {
        'label': 'SQS: Outbound DLQ',
        'category': 'SQS Queues',
        'type': 'sqs',
        'queue': 'stack-wecare-digital-outbound-dlq',
    },
}

# The stack's table-name prefix. All that is left of the "dynamic discovery config" block:
# `S3_ROOT_PREFIX` and `S3_MAX_DEPTH` went with `_discover_s3_prefixes`, and
# `_discover_tables` went with them, because a registry that grows by itself is a
# destructive surface that grows by itself.
TABLE_PREFIX = 'stack-wecare-digital-'

# Tables that must NEVER be wiped by factory reset (config + durable assets).
# Short links are permanent by design — they are printed on materials, embedded in
# messages, and shared externally, so a factory reset must NEVER break them. They can
# only be removed manually via the URL-shortener DELETE.
#
# The same reasoning applies to the HOSTS they were issued under, not just the rows.
# New links are minted and resolved through wecare.digital/r. Legacy hostnames are not
# part of the active cleanup contract; durable codes remain in the canonical table.
# break links this comment already promises never to break.
PROTECTED_TABLES = {
    'stack-wecare-digital-SystemConfigTable',
    'stack-wecare-digital-SystemConfig',
    'stack-wecare-digital-ShortLinksTable',   # short links — manual-delete only
    'stack-wecare-digital-LinkClicksTable',   # short-link click analytics
    # The audit sink. It was the `audit_logs` registry entry below, i.e. this handler
    # could delete the record of its own deletions. An audit trail inside the deletable
    # set is not an audit trail.
    'stack-wecare-digital-AuditLogsTable',
    # The TRAI DLT template registry. Regulatory application data: each row records a
    # template approved on the DLT portal, which comms/dlt resolves before every India
    # SMS send. Nothing repopulates it, so it is never a cleanup target.
    'stack-wecare-digital-DLTTemplates',
}

# ── The allow-list. Nothing outside this is deletable, by anybody, ever. ──
#
# Two tables, each one a cache or a derived aggregate that rebuilds itself. The test for
# membership is not "is this low value" but "if this were empty in five minutes, would the
# system repopulate it without anyone intervening".
#
# This deliberately removes most of what "Factory Reset" used to do. That is the point:
# the previous registry named contacts, invoices, payments and audit_logs, and
# auto-discovery added every table that merely existed. Extending this is an owner
# decision, taken one table at a time, with the reason recorded in this comment block.
CLEANUP_ALLOWLIST = {
    # ephemeral throttle counters, rebuilt inside one rate-limit window
    'stack-wecare-digital-RateLimitTable',
    # derived analytics; re-fetchable from Meta's template insights API
    'stack-wecare-digital-TemplateAnalyticsTable',
}

#: Empty on purpose, and the reason is in `_protected_reason`: S3 under `o/stack/` and
#: `secure/stack/` holds customer media, invoice renditions and product images. None of it
#: is a cache. Kept as a set so a future narrowing is one line of data with a reason next
#: to it, in the same shape as CLEANUP_ALLOWLIST.
S3_PREFIX_ALLOWLIST: set = set()
#: Empty on purpose. Purging a DLQ or the bulk queue discards undelivered customer work.
SQS_QUEUE_ALLOWLIST: set = set()

# ── The independent second layer. ──
#
# Two layers because the registry and this guard fail differently: the allow-list protects
# against auto-discovery and a mis-typed id, and this keyword predicate protects against a
# future careless allow-list edit. A name that matches any of these can never be selected,
# even by an MFA'd Admin, even if someone adds it to CLEANUP_ALLOWLIST.
#
# Commerce/order/payment key material is protected because it anchors idempotency.
PROTECTED_NAME_KEYWORDS = (
    'contact', 'customer', 'order', 'commercekey', 'invoice', 'payment', 'paymentattempt',
    'servicerequest', 'document', 'securefile', 'downloadgrant', 'entitlement',
    'flowsubmission', 'submitrequest', 'message', 'inbound', 'outbound', 'audit',
    'conversation',
)


class CleanupRefused(Exception):
    """A destination the guard will not touch.

    Raised rather than returning 0, because "deleted 0 rows" and "refused to look" are
    different outcomes and a caller that cannot tell them apart will read a refusal as a
    finished sweep.
    """


def _matched_keyword(name: str) -> Optional[str]:
    """The first protected keyword `name` contains, or None. Case- and separator-blind."""
    flat = ''.join(ch for ch in (name or '').lower() if ch.isalnum())
    for keyword in PROTECTED_NAME_KEYWORDS:
        if keyword in flat:
            return keyword
    return None


def _table_protected_reason(table_name: str) -> Optional[str]:
    """Why `table_name` may not be wiped, or None if it may be. The single authority."""
    if table_name in PROTECTED_TABLES:
        return 'Protected: configuration, durable assets or the audit trail'
    keyword = _matched_keyword(table_name)
    if keyword:
        return f'Protected: customer, financial or message history (matched "{keyword}")'
    if table_name not in CLEANUP_ALLOWLIST:
        return 'Not on the cleanup allow-list'
    return None


def _protected_reason(res: Dict[str, Any]) -> Optional[str]:
    """Why this resource may not be selected, or None if it may be."""
    if res.get('type') == 'dynamodb':
        return _table_protected_reason(res.get('table', ''))
    if res.get('type') == 's3':
        return ('S3 is never cleared here: these prefixes hold customer media, invoice '
                'renditions and product images, none of which rebuild themselves')
    if res.get('type') == 'sqs':
        return ('SQS is never purged here: a DLQ or the bulk queue holds undelivered '
                'customer work, not cache')
    return 'Unknown resource type'


def _build_resources() -> Dict[str, Dict[str, Any]]:
    """
    Build the id -> resource map from the CURATED registry only, each entry marked
    `selectable` / `protected` / `protectedReason`.

    Auto-discovery is deliberately absent — see the module docstring. A new
    `stack-wecare-digital-*` table therefore does NOT become deletable by appearing in
    `list_tables`; it has to be added to CLEANUP_ALLOWLIST on purpose.

    Used by both preview (counts) and cleanup (delete) so ids always resolve consistently.
    """
    resources: Dict[str, Dict[str, Any]] = {}
    for key, value in CLEANUP_RESOURCES.items():
        entry = dict(value)
        reason = _protected_reason(entry)
        entry['protected'] = reason is not None
        entry['selectable'] = reason is None
        entry['protectedReason'] = reason or ''
        resources[key] = entry
    return resources


# Module-level origin for CORS (set per-invocation in handler)
origin = ''


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """System cleanup handler — preview counts or delete selected resources."""
    global origin
    origin = extract_origin(event)
    # Support both API Gateway v1 (REST) and v2 (HTTP) event formats
    rc = event.get('requestContext', {})
    method = rc.get('http', {}).get('method', event.get('httpMethod', 'GET')).upper()

    if method == 'OPTIONS':
        return options_response(origin)

    from lambda_utils.middleware import require_auth
    # Admin, and only from a STAFF-pool token. Passing `required_role` is also what makes
    # `require_auth` populate `_auth['mfaEnrolled']` - it only runs the enrolment lookup
    # when Admin is actually required.
    _auth = require_auth(event, required_role='Admin')
    if _auth is not None:
        return _auth

    if method == 'GET':
        if _mode(event) == FRESH_START_SCOPE:
            return _fresh_start_preview(event)
        return _preview(event)
    elif method == 'POST':
        # Fails CLOSED on an unknown answer: `mfaEnrolled` is True / False / None, and
        # None means the Cognito lookup could not answer. Read off the auth result rather
        # than off `ADMIN_MFA_REQUIRED`, which is not set on this function - deferring to
        # the env var would be a second factor that is not required on the one route that
        # can empty a table.
        if (event.get('_auth') or {}).get('mfaEnrolled') is not True:
            logger.warning(json.dumps({'event': 'cleanup_refused_no_mfa'}))
            return cors_response(403, {
                'error': 'MFA required',
                'detail': ('Deleting data requires a second factor. Enrol an '
                           'authenticator app in your account settings, sign in again, '
                           'and retry.'),
            }, origin)
        if _mode(event) == FRESH_START_SCOPE:
            return _fresh_start_apply(event, context)
        return _cleanup(event)
    else:
        return {'statusCode': 405, 'headers': cors_headers(origin), 'body': json.dumps({'error': 'Method not allowed'})}


# ─── Confirmation token (single-use, bound to one exact selection) ──────────
#
# The handshake itself lives in `lambda_utils.destructive_confirm`, shared with
# `messages/clear-all` and `invoices/clear-all`, which need exactly the same thing. See
# that module for why it is a SystemConfigTable row rather than an HMAC over an env secret.


def _actor(event: Dict[str, Any]) -> str:
    """The Cognito `sub` of the caller, falling back to the username. Never a body field."""
    auth = event.get('_auth') or {}
    return str((auth.get('attributes') or {}).get('sub') or auth.get('username') or 'unknown')


def _mint_confirmation(selectable_ids: List[str], counts: Dict[str, int],
                       actor: str) -> Optional[str]:
    """Token for this exact selection, or None if the store could not be written."""
    return destructive_confirm.mint(
        CONFIRM_SCOPE, selectable_ids, counts, actor,
        ttl_seconds=CONFIRM_TOKEN_TTL_SECONDS)


def _consume_confirmation(token: str, selection: List[str],
                          actor: Optional[str] = None) -> Dict[str, Any]:
    """Verify and consume the token. `{'ok': True, ...}` or `{'error': ..., 'status': ...}`."""
    return destructive_confirm.consume(CONFIRM_SCOPE, token, selection, actor=actor)



def _get_table_count(table_name: str) -> int:
    """Get actual item count for a DynamoDB table via scan."""
    try:
        table = dynamodb.Table(table_name)
        count = 0
        scan_kwargs = {'Select': 'COUNT'}
        while True:
            resp = table.scan(**scan_kwargs)
            count += resp.get('Count', 0)
            if 'LastEvaluatedKey' not in resp:
                break
            scan_kwargs['ExclusiveStartKey'] = resp['LastEvaluatedKey']
        return count
    except Exception as e:
        logger.warning(f'{{"event":"table_count_error","table":"{table_name}","error":"{e}"}}')
        return -1


def _get_s3_count(prefix: str) -> int:
    """Get content file count under an S3 prefix (excludes folder markers)."""
    try:
        count = 0
        paginator = s3.get_paginator('list_objects_v2')
        for page in paginator.paginate(Bucket=BUCKET, Prefix=prefix):
            for obj in page.get('Contents', []):
                if not obj['Key'].endswith('/'):
                    count += 1
        return count
    except Exception as e:
        logger.warning(f'{{"event":"s3_count_error","prefix":"{prefix}","error":"{e}"}}')
        return -1


def _get_sqs_count(queue_name: str) -> int:
    """Get approximate message count in an SQS queue."""
    try:
        url = sqs.get_queue_url(QueueName=queue_name)['QueueUrl']
        attrs = sqs.get_queue_attributes(QueueUrl=url, AttributeNames=['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible'])
        return int(attrs['Attributes'].get('ApproximateNumberOfMessages', 0)) + int(attrs['Attributes'].get('ApproximateNumberOfMessagesNotVisible', 0))
    except Exception as e:
        logger.warning(f'{{"event":"sqs_count_error","queue":"{queue_name}","error":"{e}"}}')
        return -1


def _preview(event: Dict[str, Any]) -> Dict[str, Any]:
    """Live counts for every registry resource, each marked selectable or protected.

    Protected rows are still listed WITH their counts. Hiding them would answer "what is
    in this system" with a lie, and the operator needs to see that ContactsTable has rows
    and that those rows are not reachable from here.

    Also mints the confirmation token POST requires, bound to the selectable ids and their
    counts at this moment.
    """
    resources = []
    selectable_ids: List[str] = []
    counts: Dict[str, int] = {}

    for key, res in _build_resources().items():
        entry = {
            'id': key,
            'label': res['label'],
            'category': res['category'],
            'type': res['type'],
            'selectable': bool(res.get('selectable')),
            'protected': bool(res.get('protected')),
            'protectedReason': res.get('protectedReason', ''),
        }
        if res['type'] == 'dynamodb':
            entry['table'] = res['table']
            entry['count'] = _get_table_count(res['table'])
        elif res['type'] == 's3':
            entry['prefix'] = res['prefix']
            entry['count'] = _get_s3_count(res['prefix'])
        elif res['type'] == 'sqs':
            entry['queue'] = res['queue']
            entry['count'] = _get_sqs_count(res['queue'])
        resources.append(entry)
        if entry['selectable']:
            selectable_ids.append(key)
            counts[key] = int(entry.get('count') or 0)

    token = _mint_confirmation(selectable_ids, counts, _actor(event))
    body: Dict[str, Any] = {
        'resources': resources,
        'selectableIds': selectable_ids,
        'confirmationToken': token or '',
    }
    if token is None:
        body['warning'] = ('Confirmation store unavailable — counts are live but nothing '
                           'can be deleted until it recovers.')

    return {
        'statusCode': 200,
        'headers': cors_headers(origin),
        'body': json.dumps(body),
    }


def _wipe_table(table_name: str) -> int:
    """Delete all items from an allow-listed DynamoDB table.

    The guard is re-asked here, not only in the registry, and it is the single authority
    `_table_protected_reason`. The previous version checked only the four-entry
    `PROTECTED_TABLES` and returned 0, which read as "nothing to delete".
    """
    reason = _table_protected_reason(table_name)
    if reason:
        logger.warning(json.dumps({
            'event': 'wipe_blocked_protected', 'table': table_name, 'reason': reason,
        }))
        raise CleanupRefused(reason)
    try:
        key_schema = dynamodb_client.describe_table(TableName=table_name)['Table']['KeySchema']
    except Exception as e:
        logger.warning(f"Cannot describe {table_name}: {e}")
        return 0

    key_names = [k['AttributeName'] for k in key_schema]
    table = dynamodb.Table(table_name)
    deleted = 0

    proj_aliases = {f'#k{i}': name for i, name in enumerate(key_names)}
    scan_kwargs = {
        'ProjectionExpression': ', '.join(proj_aliases.keys()),
        'ExpressionAttributeNames': proj_aliases,
    }

    while True:
        resp = table.scan(**scan_kwargs)
        items = resp.get('Items', [])
        if not items:
            break
        with table.batch_writer() as batch:
            for item in items:
                key = {k: item[k] for k in key_names}
                batch.delete_item(Key=key)
                deleted += 1
        if 'LastEvaluatedKey' not in resp:
            break
        scan_kwargs['ExclusiveStartKey'] = resp['LastEvaluatedKey']

    return deleted


def _wipe_s3_prefix(prefix: str) -> int:
    """Delete content files under an allow-listed S3 prefix. The allow-list is EMPTY.

    Folder markers (0-byte keys ending with /) are preserved by the filter below, which
    `scripts/create_s3_prefix.py` and `tests/test_create_s3_prefix.py` both depend on.

    Had no guard at all until now, while `_wipe_table` did. Expressed as an empty
    allow-list rather than an unconditional `raise` so that narrowing the refusal to one
    specific prefix later is a data change with a recorded reason, in the same shape as
    `CLEANUP_ALLOWLIST`, rather than a rewrite of this function.
    """
    if prefix not in S3_PREFIX_ALLOWLIST:
        logger.warning(json.dumps({'event': 'wipe_blocked_s3', 'prefix': prefix}))
        raise CleanupRefused(
            'S3 is never cleared here: these prefixes hold customer media, invoice '
            'renditions and product images, none of which rebuild themselves')

    deleted = 0
    paginator = s3.get_paginator('list_objects_v2')
    for page in paginator.paginate(Bucket=BUCKET, Prefix=prefix):
        objects = page.get('Contents', [])
        if not objects:
            continue
        # Only delete actual files — skip folder markers (keys ending with "/" and size <= 3)
        delete_keys = [{'Key': obj['Key']} for obj in objects if not obj['Key'].endswith('/')]
        if not delete_keys:
            continue
        for i in range(0, len(delete_keys), 1000):
            batch = delete_keys[i:i + 1000]
            s3.delete_objects(Bucket=BUCKET, Delete={'Objects': batch})
            deleted += len(batch)
    return deleted


def _purge_sqs_queue(queue_name: str) -> int:
    """Purge an allow-listed SQS queue. The allow-list is EMPTY. See `_wipe_s3_prefix`."""
    if queue_name not in SQS_QUEUE_ALLOWLIST:
        logger.warning(json.dumps({'event': 'purge_blocked_sqs', 'queue': queue_name}))
        raise CleanupRefused(
            'SQS is never purged here: a DLQ or the bulk queue holds undelivered '
            'customer work, not cache')
    try:
        url = sqs.get_queue_url(QueueName=queue_name)['QueueUrl']
        attrs = sqs.get_queue_attributes(QueueUrl=url, AttributeNames=['ApproximateNumberOfMessages'])
        count = int(attrs['Attributes'].get('ApproximateNumberOfMessages', 0))
        sqs.purge_queue(QueueUrl=url)
        return count
    except Exception as e:
        logger.warning(f"Cannot purge SQS queue {queue_name}: {e}")
        return 0


def _cleanup(event: Dict[str, Any]) -> Dict[str, Any]:
    """Delete selected resources. Admin + MFA is already proven by `handler`.

    Order matters and is the whole design:

      parse -> require a token -> consume the token -> partition selectable/protected
            -> write the audit record (fail CLOSED) -> delete -> report

    The token is consumed before anything is deleted, so a concurrent or replayed POST is
    refused rather than deleting twice. The audit row is written before the first delete,
    so there is no window in which data is gone and nothing says who did it.
    """
    try:
        body = json.loads(event.get('body', '{}'))
    except Exception:
        return {'statusCode': 400, 'headers': cors_headers(origin), 'body': json.dumps({'error': 'Invalid JSON body'})}

    selected = [str(s) for s in (body.get('selected') or [])]
    if not selected:
        return {'statusCode': 400, 'headers': cors_headers(origin), 'body': json.dumps({'error': 'No resources selected'})}

    token = str(body.get('confirmationToken') or '').strip()
    if not token:
        # This is the UI-bypass case: a direct POST that never called GET has no token and
        # therefore cannot delete, whatever it names in `selected`.
        logger.warning(json.dumps({'event': 'cleanup_refused_no_token'}))
        return {'statusCode': 400, 'headers': cors_headers(origin), 'body': json.dumps({
            'error': 'confirmationToken required — call GET /system-cleanup first',
        })}

    consumed = _consume_confirmation(token, selected, actor=_actor(event))
    if not consumed.get('ok'):
        return {'statusCode': consumed.get('status', 409), 'headers': cors_headers(origin),
                'body': json.dumps({'error': consumed.get('error', 'Confirmation failed')})}

    all_resources = _build_resources()
    results: List[Dict[str, Any]] = []
    deletable: List[str] = []
    protected_count = 0

    # Partition first, so the audit record states exactly what was about to be deleted and
    # what was refused — not what a second pass later decided.
    for key in selected:
        res = all_resources.get(key)
        if not res:
            results.append({'id': key, 'error': 'Unknown resource', 'deleted': 0})
            continue
        if res.get('protected'):
            protected_count += 1
            results.append({'id': key, 'label': res['label'], 'deleted': 0,
                            'protected': True, 'protectedReason': res.get('protectedReason', '')})
            continue
        deletable.append(key)

    actor = _actor(event)
    if deletable:
        log_id = record_audit(
            action='system.cleanup',
            actor=actor,
            resource_type='system-cleanup',
            resource_id=','.join(sorted(deletable))[:256],
            details={
                'selection': sorted(deletable),
                'requested': sorted(selected),
                'protected': sorted(k for k in selected if (all_resources.get(k) or {}).get('protected')),
                'previewCounts': consumed.get('counts', {}),
                'previewActor': consumed.get('actor', ''),
            },
        )
        if not log_id:
            # `record_audit` fails open by design. For an irreversible bulk delete that
            # trade is wrong: if we cannot record who did it, we do not do it.
            logger.error(json.dumps({'event': 'cleanup_refused_audit_unavailable', 'actor': actor}))
            return {'statusCode': 503, 'headers': cors_headers(origin), 'body': json.dumps({
                'error': 'Audit log unavailable — nothing was deleted',
            })}

    total_deleted = 0
    for key in deletable:
        res = all_resources[key]
        t0 = time.time()
        try:
            if res['type'] == 'dynamodb':
                count = _wipe_table(res['table'])
            elif res['type'] == 's3':
                count = _wipe_s3_prefix(res['prefix'])
            elif res['type'] == 'sqs':
                count = _purge_sqs_queue(res['queue'])
            else:
                raise CleanupRefused('Unknown resource type')
            elapsed = round(time.time() - t0, 1)
            results.append({'id': key, 'label': res['label'], 'deleted': count, 'elapsed': elapsed})
            total_deleted += count
        except CleanupRefused as refusal:
            # The second layer caught something the registry let through. Reported as
            # protected, not as an error: refusing is the correct outcome.
            protected_count += 1
            results.append({'id': key, 'label': res['label'], 'deleted': 0,
                            'protected': True, 'protectedReason': str(refusal)})
        except Exception as e:
            logger.error(f"Cleanup error for {key}: {e}")
            results.append({'id': key, 'label': res['label'], 'error': str(e), 'deleted': 0})

    logger.info(json.dumps({'event': 'system_cleanup', 'actor': actor, 'selected': selected,
                            'deleted': sorted(deletable), 'protected': protected_count,
                            'totalDeleted': total_deleted}))

    return {
        'statusCode': 200,
        'headers': cors_headers(origin),
        'body': json.dumps({
            'success': True,
            'results': results,
            'totalDeleted': total_deleted,
            'protected': protected_count,
            'skipped': len(selected) - len(deletable),
        }),
    }


# ─── Fresh start (mode=fresh-start): keep paid customers, delete the rest ────
#
# A separate, owner-approved path (29 Nov 2026), NOT an extension of CLEANUP_ALLOWLIST: it
# deletes customer, conversation and order rows, which the allow-list above deliberately
# refuses. What it protects is decided by `lambda_utils.fresh_start` (shared with
# scripts/fresh_start_keep_paid.py): every paid customer, their invoices, orders, payments,
# Vault files and conversation, settlements, and invoice/order number reservations.
#
# Apply gates: Admin on a staff token and an enrolled second factor (handler),
# a single-use token from GET ?mode=fresh-start bound to this actor, the typed phrase
# DELETE, a re-plan at apply time that may not protect FEWER customers than the preview
# showed, and a durable audit row written before the first delete (fails CLOSED).
# Recovery is point-in-time recovery on every target table and versioning on the media
# bucket; the audit row records the restore point. No copy of the deleted data is written
# anywhere, because every other S3 prefix in this bucket is readable through the CDN.

FRESH_START_SCOPE = 'fresh-start'
FRESH_START_PHRASE = 'DELETE'


def _mode(event: Dict[str, Any]) -> str:
    qs = event.get('queryStringParameters') or {}
    if qs.get('mode'):
        return str(qs.get('mode'))
    try:
        body = json.loads(event.get('body') or '{}')
    except Exception:
        return ''
    return str(body.get('mode') or '') if isinstance(body, dict) else ''


def _fresh_start_store() -> 'fresh_start.Boto3Store':
    return fresh_start.Boto3Store(dynamodb_client, s3, BUCKET)


def _protected_hash(summary: Dict[str, Any]) -> int:
    """Stable int fingerprint of the protected contact ids (token counts store ints only)."""
    import hashlib
    ids = ','.join(sorted(c['contactId'] for c in summary['protectedCustomers']))
    return int(hashlib.sha256(ids.encode()).hexdigest()[:12], 16) or 1


def _commerce_delete_total(summary: Dict[str, Any]) -> int:
    rows = sum(int((summary['tables'].get(t) or {}).get('delete', 0)) for t in fresh_start.COMMERCE_TABLES
               if t not in fresh_start.DELETABLE_COMMERCE_TABLES)
    files = sum(int(v.get('delete', 0)) for p, v in summary['prefixes'].items()
                if p not in fresh_start.DELETABLE_MEDIA_PREFIXES)
    return rows + files


def _fresh_start_preview(event: Dict[str, Any]) -> Dict[str, Any]:
    try:
        plan = fresh_start.build_plan(_fresh_start_store())
    except fresh_start.PlanIncomplete as exc:
        logger.warning(json.dumps({'event': 'fresh_start_preview_incomplete', 'error': str(exc)}))
        return cors_response(503, {'error': 'Could not read every table, so nothing can be deleted. Try again.',
                                   'detail': str(exc)}, origin)
    summary = plan.summary()
    if _commerce_delete_total(summary):
        return cors_response(200, {**summary, 'confirmationToken': '', 'confirmPhrase': '',
                                   'warning': fresh_start.FRESH_START_BLOCK_REASON}, origin)
    counts = {'deleteRows': summary['deleteRowTotal'], 'deleteObjects': summary['deleteObjectTotal'],
              'protectedCustomers': summary['protectedCustomerCount'],
              'protectedSetHash': _protected_hash(summary)}
    token = destructive_confirm.mint(FRESH_START_SCOPE, [FRESH_START_SCOPE], counts, _actor(event),
                                     ttl_seconds=CONFIRM_TOKEN_TTL_SECONDS)
    body: Dict[str, Any] = {**summary, 'confirmationToken': token or '', 'confirmPhrase': FRESH_START_PHRASE}
    if token is None:
        body['warning'] = 'Confirmation store unavailable. Counts are live but nothing can be deleted.'
    return cors_response(200, body, origin)


def _fresh_start_apply(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    try:
        body = json.loads(event.get('body') or '{}')
    except Exception:
        return cors_response(400, {'error': 'Invalid JSON body'}, origin)
    if str(body.get('confirmPhrase') or '') != FRESH_START_PHRASE:
        return cors_response(400, {'error': f'Type {FRESH_START_PHRASE} to confirm'}, origin)
    token = str(body.get('confirmationToken') or '').strip()
    if not token:
        return cors_response(400, {'error': 'confirmationToken required. Load the preview first.'}, origin)
    actor = _actor(event)
    consumed = destructive_confirm.consume(FRESH_START_SCOPE, token, [FRESH_START_SCOPE], actor=actor)
    if not consumed.get('ok'):
        return cors_response(consumed.get('status', 409), {'error': consumed.get('error', 'Confirmation failed')}, origin)
    preview = consumed.get('counts') or {}

    store = _fresh_start_store()
    try:
        plan = fresh_start.build_plan(store)
    except fresh_start.PlanIncomplete as exc:
        return cors_response(503, {'error': 'Could not read every table. Nothing was deleted.', 'detail': str(exc)}, origin)
    summary = plan.summary()
    if _commerce_delete_total(summary):
        return cors_response(409, {'error': fresh_start.FRESH_START_BLOCK_REASON}, origin)
    if summary['protectedCustomerCount'] < int(preview.get('protectedCustomers') or 0) or (
            int(preview.get('protectedSetHash') or 0) and
            int(preview.get('protectedSetHash') or 0) != _protected_hash(summary)):
        logger.error(json.dumps({'event': 'fresh_start_refused_protection_shrank', 'preview': preview,
                                 'now': summary['protectedCustomerCount']}))
        return cors_response(409, {'error': ('The protected paid customers changed since the preview. '
                                             'Nothing was deleted. Load the preview again.')}, origin)

    restore_point = int(time.time())
    log_id = record_audit(
        action='system.fresh_start', actor=actor, resource_type='system-cleanup',
        resource_id=FRESH_START_SCOPE,
        details={'restorePointEpoch': restore_point, 'previewCounts': preview,
                 'previewActor': consumed.get('actor', ''),
                 'protectedCustomers': [c['contactId'] for c in summary['protectedCustomers']],
                 'paidReferences': summary['paidReferences'],
                 'tables': summary['tables'], 'prefixes': summary['prefixes']},
    )
    if not log_id:
        logger.error(json.dumps({'event': 'fresh_start_refused_audit_unavailable', 'actor': actor}))
        return cors_response(503, {'error': 'Audit log unavailable. Nothing was deleted.'}, origin)

    time_left = None
    if context is not None and hasattr(context, 'get_remaining_time_in_millis'):
        time_left = lambda: context.get_remaining_time_in_millis() / 1000.0  # noqa: E731
    result = fresh_start.apply_plan(store, plan, time_left=time_left)
    logger.info(json.dumps({'event': 'system_fresh_start', 'actor': actor, 'auditId': log_id,
                            'deletedRows': result.deleted_rows, 'deletedObjects': result.deleted_objects,
                            'errors': len(result.errors), 'complete': result.complete}))
    return cors_response(200, {
        'success': not result.errors,
        'complete': result.complete,
        'deletedRows': result.deleted_rows,
        'deletedObjects': result.deleted_objects,
        'deletedRowTotal': sum(result.deleted_rows.values()),
        'deletedObjectTotal': sum(result.deleted_objects.values()),
        'errors': result.errors[:20],
        'protectedCustomers': summary['protectedCustomers'],
        'restorePointEpoch': restore_point,
        'auditId': log_id,
    }, origin)
