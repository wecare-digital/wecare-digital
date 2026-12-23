"""
Unified Contacts Lambda Function

Purpose: All contact CRUD + search in a single handler
Routes by HTTP method:
  GET    /contacts              → list all contacts
  GET    /contacts/{contactId}  → get single contact
  GET    /contacts/search?q=... → search contacts
  POST   /contacts              → create contact
  PUT    /contacts/{contactId}  → update contact
  DELETE /contacts/{contactId}  → refuse until audited, complete erasure is available

DynamoDB Table: stack-wecare-digital-ContactsTable
"""

import os
import json
import uuid
import time
import logging
import re
import base64
import boto3
from typing import Dict, Any, List, Optional
from decimal import Decimal
from boto3.dynamodb.conditions import Attr
from botocore.exceptions import ClientError

from lambda_utils.response import cors_response, options_response, extract_origin
from lambda_utils.logging import get_logger, log_event
from lambda_utils.audit import record_audit
# `normalize_phone` is deliberately NOT imported here. It strips non-digits BEFORE it looks for a
# country code, so a ten-digit foreign number arrives looking like an Indian mobile and gets +91
# prepended - measured, `+6591234567` became `+916591234567`. This surface uses
# `customer_identity.normalize_phone_preserving_country` instead; see `_e164_or_error`.
from lambda_utils.validation import sanitize_html, sanitize_dict
from lambda_utils import contact_key, contact_store, customer_auth, identity_claims  # canonical key + strong-identity registry
from lambda_utils.privacy import mask_phone, mask_contact_id  # sensitive identifiers are masked in logs
from lambda_utils.identity import customer as customer_identity
# The PUBLIC customer id. Deliberately not the row `id` - see the module docstring: that one is
# uuid5 of the Cognito sub when `auth/customer-profile` writes it, so publishing it on an invoice
# would publish a value derived from the Cognito subject.
from lambda_utils.identity import customer_uuid, subscriber_id
# `phone` is the routing key. A provider-VERIFIED number must not be silently overwritten by a
# lower-trust manual/import edit - that redirects a conversation to a different human being. The
# trust ladder and the "locked at VERIFIED needs review" rule live in `identity.provenance`; the
# CRM update path consults it before touching `phone` and routes a conflict to review instead of
# clobbering the verified routing identity. See `_primary_phone_review_refusal`.
from lambda_utils.identity import provenance
# Consent modelled as append-only EVIDENCE, never a boolean. An opt-in carries who/when/how/proof
# and OPTED_OUT is first-class; the CRM reads and appends through this, and a bulk import can
# import EXISTING evidence only - it can never manufacture an opt-in. See `_consent_*`.
from lambda_utils.identity import consent as consent_evidence
# A contact tied to money is the provenance record for that money, so it may be ARCHIVED and
# never hard-deleted. The policy lives in the shared module - two indexed queries, fail-closed -
# so the word `captured` never has to be compared in this handler.
from lambda_utils.ecommerce import contact_address, contact_lock, contact_payment_links
# Junk-contact cleanup. The classifier is read-only; the only action is the reversible Archive.
from lambda_utils import contact_cleanup, destructive_confirm

logger = get_logger(__name__)

dynamodb = boto3.resource('dynamodb', region_name=os.environ.get('AWS_REGION', 'us-east-1'))

CONTACTS_TABLE = os.environ.get('CONTACTS_TABLE', 'stack-wecare-digital-ContactsTable')

# READ-ONLY, on refused delete requests. These two tables answer "does this contact owe
# its existence to a payment", through `contact_payment_links`. The defaults match
# `config/lambda-env-manifest.json` exactly, so the recorded-but-not-yet-deployed variables are
# inert: whichever way round the deploy lands, the guard reads the same two tables.
INVOICES_TABLE = os.environ.get('INVOICES_TABLE', 'stack-wecare-digital-InvoicesTable')
ORDERS_TABLE = os.environ.get('ORDERS_TABLE', 'stack-wecare-digital-OrderTable')

# The function that ALREADY holds `cognito-idp:AdminCreateUser` on the customer pool
# `us-east-1_46ULYuukt` (`scripts/provision_secure_files_api.py`, Sid `CustomerPoolOnly`). The CRM
# asks IT to provision a login rather than gaining the grant itself - see
# `_provision_customer_login` for why that direction is the whole point.
CUSTOMER_LOGIN_FUNCTION = os.environ.get('CUSTOMER_LOGIN_FUNCTION', 'wecare-secure-files:live')

#: The copy a CRM operator sees when the dial code is missing. A refusal, not a default - see
#: `_e164_or_error`.
PHONE_COUNTRY_CODE_REQUIRED = 'Phone number must include a country code, e.g. +91'

#: A manual/import edit tried to change a phone that carries provider-VERIFIED provenance. The
#: routing identity is not overwritten; the conflict is routed to human review. Distinct on the
#: wire so the CRM can offer "review" rather than reporting a generic validation failure.
PRIMARY_PHONE_REVIEW_REQUIRED = 'PRIMARY_PHONE_REVIEW_REQUIRED'

# The error message for a number that carries a country code but still is not reachable. Kept as
# the pre-existing wording so no CRM UI string has to change.
PHONE_INVALID = 'Invalid phone number format'

_lambda_client = None  # built on first use only; see `_provision_customer_login`


# The checkout delivery address, READ-ONLY on this handler.
#
# `auth/customer-profile` writes `checkoutDeliveryAddress` (a Map) and
# `checkoutAddressUpdatedAt` (epoch seconds) via `lambda_utils.ecommerce.contact_address`, on the
# same ContactsTable row the CRM displays. The CRM renders `shippingAddress`, so an address a
# customer typed at checkout was invisible here - two vocabularies for one fact, and nothing
# reconciling them.
#
# The fix is for the CRM to READ the checkout attribute, not for checkout to write the CRM's
# fields: that keeps a checkout-captured address distinguishable from a hand-curated one, needs
# no migration, and removes the risk of a checkout save overwriting what a human typed.
#
# The RAW attribute is deliberately NOT in `ALLOWED_UPDATE_FIELDS`: there is no unvalidated path
# to it. But FEAT-003 lets the CRM WRITE it through the shared validator - `_create` and `_update`
# accept a top-level `address` dict, run `contact_address.normalize_for_storage` (structural,
# international), and write `ATTRIBUTE`/`UPDATED_ATTRIBUTE` on success or return 400 naming the
# field on `UnusableAddress`. Storage is structural only now, so a stored address is not
# guaranteed to be payable; the place-of-supply / payability question moved to `payment_address`
# and runs at pay time (an unpayable stored address becomes the recoverable
# `409 DELIVERY_DETAILS_REQUIRED` at checkout, via the shared gate). Two writers now - checkout and
# the CRM - but both go through the one validator, so a hand-curated address and a checkout-captured
# one are still structurally identical and still distinguishable by `checkoutAddressUpdatedAt`.
#
# THIS CONSTANT IS A TEST ANCHOR, NOT PROJECTION CONFIGURATION. No handler code reads it, and
# that is deliberate rather than an oversight: `_list_all`, `_read_one` and `_search` return the
# whole item through `_from_dynamo`, so the two attributes already reach the client and there is
# nothing for a list of names to switch on. Narrowing the reads to this tuple would be strictly
# worse - it would turn every attribute NOT named here into a silent omission.
#
# What it buys is a rename trip-wire. `test_crm_contact_claim_and_checkout_address.py` asserts
# this tuple equals `contact_address.ATTRIBUTE` / `UPDATED_ATTRIBUTE`, so renaming either on the
# write side fails a test instead of silently blanking a CRM column; a second test forbids a
# `ProjectionExpression` appearing on any of the three readers, which is the obvious next
# optimisation on a full-table scan and would drop both attributes without naming them.
CHECKOUT_ADDRESS_READ_FIELDS = ('checkoutDeliveryAddress', 'checkoutAddressUpdatedAt')

ALLOWED_UPDATE_FIELDS = {
    'name', 'phone', 'email', 'shippingAddress', 'billingAddress',
    'shippingAddressJson', 'billingAddressJson', 'gstin',
    'optInWhatsApp', 'optInSms', 'optInEmail',
    'allowlistWhatsApp', 'allowlistSms', 'allowlistEmail',
    'tags', 'bsuid', 'parentBsuid', 'username', 'profileUsername', 'contactBookName',
    'addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'pincode',
    'houseNumber', 'buildingName', 'towerNumber', 'floorNumber',
    'landmark', 'country', 'companyName', 'designation', 'preferredLanguage',
    'satisfactionScore', 'isPep', 'pepDetails', 'paidBy',
}
OPT_IN_FIELDS = {
    'optInWhatsApp', 'optInSms', 'optInEmail',
    'allowlistWhatsApp', 'allowlistSms', 'allowlistEmail',
}
CONSENT_FIELD_META = {
    'optInWhatsApp': ('whatsapp', 'consent'),
    'optInSms': ('sms', 'consent'),
    'optInEmail': ('email', 'consent'),
    'allowlistWhatsApp': ('whatsapp', 'allowlist'),
    'allowlistSms': ('sms', 'allowlist'),
    'allowlistEmail': ('email', 'allowlist'),
}
CONSENT_HISTORY_ATTRIBUTE = 'consentHistory'
ARCHIVED_AT_ATTRIBUTE = 'archivedAt'
ARCHIVED_BY_ATTRIBUTE = 'archivedBy'
ARCHIVED_REASON_ATTRIBUTE = 'archivedReason'

DEFAULT_SEARCH_LIMIT = 20
MAX_SEARCH_LIMIT = 100

# Fix #14: Simple in-memory rate limiting for create operations
# Note: In a multi-Lambda environment, consider using DynamoDB or ElastiCache for distributed rate limiting
_rate_limit_store: Dict[str, list] = {}
RATE_LIMIT_WINDOW = 60  # seconds
RATE_LIMIT_MAX_CREATES = 30  # max creates per window per IP


def _check_rate_limit(source_ip: str) -> bool:
    """Returns True if rate limit exceeded."""
    now = time.time()
    if source_ip not in _rate_limit_store:
        _rate_limit_store[source_ip] = []
    # Clean old entries
    _rate_limit_store[source_ip] = [t for t in _rate_limit_store[source_ip] if now - t < RATE_LIMIT_WINDOW]
    if len(_rate_limit_store[source_ip]) >= RATE_LIMIT_MAX_CREATES:
        return True
    _rate_limit_store[source_ip].append(now)
    return False


def _clean_consent_text(value: Any, field: str, *, required: bool = True,
                        max_length: int = 500) -> tuple:
    """Return a safe evidence string or a field-specific validation error."""
    text = str(value or '').strip()
    if required and not text:
        return '', f'CONSENT_EVIDENCE_{field.upper()}_REQUIRED'
    if len(text) > max_length or any(
        (ord(ch) < 32 and ch not in '\r\n\t') or ord(ch) == 127 for ch in text
    ):
        return '', f'CONSENT_EVIDENCE_{field.upper()}_INVALID'
    return text, ''


def _consent_events(current: Dict[str, Any], requested: Dict[str, Any],
                    evidence: Any, now: int) -> tuple:
    """Build immutable evidence events for consent/allowlist state changes.

    A boolean is the current routing state; it is not the evidence. Every ACTUAL change therefore
    requires source, purpose and a reference, and the resulting event is appended atomically in
    the same DynamoDB update as the boolean. Re-saving an unchanged form creates no duplicate
    evidence and requires no new proof.
    """
    changes = []
    for field in OPT_IN_FIELDS:
        if field not in requested:
            continue
        previous = bool(current.get(field, False))
        next_value = requested[field]
        if not isinstance(next_value, bool):
            return [], f'{field} must be a boolean value'
        if previous != next_value:
            changes.append((field, previous, next_value))
    if not changes:
        return [], ''

    if not isinstance(evidence, dict):
        return [], 'CONSENT_EVIDENCE_REQUIRED'
    source, error = _clean_consent_text(evidence.get('source'), 'source', max_length=200)
    if error:
        return [], error
    purpose, error = _clean_consent_text(evidence.get('purpose'), 'purpose', max_length=300)
    if error:
        return [], error
    reference, error = _clean_consent_text(evidence.get('reference'), 'reference', max_length=500)
    if error:
        return [], error
    occurred_at, error = _clean_consent_text(
        evidence.get('occurredAt'), 'occurred_at', required=False, max_length=100)
    if error:
        return [], error

    events = []
    for field, previous, next_value in changes:
        channel, scope = CONSENT_FIELD_META[field]
        events.append({
            'eventId': str(uuid.uuid4()),
            'field': field,
            'channel': channel,
            'scope': scope,
            'previousState': previous,
            'state': next_value,
            'status': (
                'OPTED_IN' if scope == 'consent' and next_value
                else 'OPTED_OUT' if scope == 'consent'
                else 'ALLOWED' if next_value
                else 'NOT_ALLOWED'
            ),
            'source': source,
            'purpose': purpose,
            'reference': reference,
            'occurredAt': occurred_at or str(now),
            'recordedAt': now,
        })
    return events, ''


# ─── Main Router ────────────────────────────────────────────────────────────

def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Route by HTTP method to the appropriate action."""
    request_id = context.aws_request_id if context else 'local'
    origin = extract_origin(event)
    method = event.get('httpMethod', event.get('requestContext', {}).get('http', {}).get('method', 'GET')).upper()

    if method == 'OPTIONS':
        return options_response(origin)

    from lambda_utils.middleware import require_auth
    # Viewer is the read floor. Stated explicitly rather than left as None: `require_auth`
    # no longer defaults an ungrouped principal to Viewer, so a call with no
    # `required_role` has nothing to check. Every contact mutation re-gates at Operator.
    _auth = require_auth(event, required_role='Viewer')
    if _auth is not None:
        return _auth

    # Unlocking retention and customer merge are Admin + MFA capabilities, not generic edits.
    post_action = ''
    preauth_body: Dict[str, Any] = {}
    if method == 'POST':
        try:
            preauth_body = json.loads(event.get('body', '{}') or '{}')
        except (json.JSONDecodeError, TypeError, ValueError):
            preauth_body = {}
        post_action = str(preauth_body.get('_action') or '').strip().lower()
    merge_command = post_action == 'merge'

    if method == 'POST' and (
        str(event.get('rawPath') or '').rstrip('/').endswith('/unlock')
        or str(event.get('resource') or '').rstrip('/').endswith('/unlock')
        or merge_command
        or post_action == 'restore'
        or post_action == 'cleanup_archive'
        # The scan reads every contact, message and payment table and writes a token
        # row, so it is Admin too: Operators cannot start repeated full scans.
        or post_action == 'cleanup_scan'
        or post_action in ('erasure_prepare', 'erasure_approve')
    ):
        denied = require_auth(event, required_role='Admin')
        if denied is not None:
            return denied

    # Reading customer data is a Viewer capability; changing customer identity is not.
    # Keep this as one method-level floor so create, update, lock, unlock, soft delete,
    # and hard delete cannot drift into different role policies as routes evolve.
    if method in ('POST', 'PUT', 'DELETE'):
        denied = require_auth(event, required_role='Operator')
        if denied is not None:
            return denied

    path_params = event.get('pathParameters', {}) or {}
    query_params = event.get('queryStringParameters', {}) or {}
    contact_id = path_params.get('contactId') or path_params.get('proxy')
    resource = event.get('resource', event.get('rawPath', ''))

    try:
        # GET /contacts?erasurePreview=1 — new, read-only staff erasure inventory.
        # Exact private holds, message history and payment evidence are assessed
        # without unlocking, deleting, archiving or changing customer records.
        if method == 'GET' and query_params.get('erasurePreview') == '1':
            # A Viewer GET must not expose a cross-customer deletion manifest.
            # Require an actual authenticated Admin + enrolled MFA even for a
            # direct Lambda invoke whose middleware normally skips API auth.
            denied = require_auth(event, required_role='Admin')
            if denied is not None:
                return denied
            staff = event.get('_auth') or {}
            if staff.get('role') != 'Admin' or staff.get('mfaEnrolled') is not True:
                return cors_response(403, {
                    'error': 'Admin MFA required for erasure inventory',
                    'errorCode': 'ERASURE_PREVIEW_ADMIN_MFA_REQUIRED',
                }, origin)
            try:
                from lambda_utils.erasure.live_preview import inspect_tables
                prefix = 'stack-wecare-digital-'
                tables = {
                    'contacts': dynamodb.Table(CONTACTS_TABLE),
                    'conversation_meta': dynamodb.Table(
                        os.environ.get('CONVERSATION_META_TABLE', prefix + 'ConversationMetaTable')),
                    'message': dynamodb.Table(
                        os.environ.get('MESSAGES_TABLE', prefix + 'MessagesTable')),
                    'inbound': dynamodb.Table(
                        os.environ.get('INBOUND_TABLE', prefix + 'WhatsAppInboundTable')),
                    'outbound': dynamodb.Table(
                        os.environ.get('OUTBOUND_TABLE', prefix + 'WhatsAppOutboundTable')),
                    'payments': dynamodb.Table(
                        os.environ.get('PAYMENTS_TABLE', prefix + 'PaymentsTable')),
                    'attempts': dynamodb.Table(
                        os.environ.get('PAYMENT_ATTEMPTS_TABLE', prefix + 'PaymentAttemptsTable')),
                    'invoices': dynamodb.Table(INVOICES_TABLE),
                    'orders': dynamodb.Table(ORDERS_TABLE),
                }
                counts = inspect_tables(tables, required_protected_contacts=2)
                return cors_response(200, counts, origin)
            except Exception as exc:
                # Read access to an unknown dependency is not proof it is empty.
                # No raw provider error, customer ID or payment value on the wire.
                log_event(logger, 'contact_erasure_preview_unavailable',
                          errorType=type(exc).__name__, requestId=request_id)
                return cors_response(503, {
                    'error': 'Erasure dependency inventory incomplete. Nothing deleted.',
                    'errorCode': 'ERASURE_PREVIEW_UNAVAILABLE',
                }, origin)

        # GET /contacts?consent=<contactId> — the append-only consent evidence
        # ledger plus its derived per-channel summary. A Viewer read; the writes are POST actions.
        if method == 'GET' and query_params.get('consent'):
            return _consent_read(query_params.get('consent'), request_id, origin)

        # GET /contacts/search?q=...
        if method == 'GET' and ('search' in resource or query_params.get('q')):
            return _search(query_params, request_id, origin)

        # GET /contacts?stats=count — lightweight count-only (no full scan)
        if method == 'GET' and query_params.get('stats') == 'count':
            return _count_active(request_id, origin)

        # GET /contacts or GET /contacts/{id}
        if method == 'GET':
            if contact_id:
                return _read_one(contact_id, request_id, origin)
            return _list_all(query_params, request_id, origin)

        # POST .../{id}/lock and .../{id}/unlock — dedicated lock state, before generic create.
        # `locked` is NOT in ALLOWED_UPDATE_FIELDS, so these endpoints are the ONLY way to flip
        # it: a generic update can neither lock nor silently unlock a legally-retained contact.
        if method == 'POST' and resource.rstrip('/').endswith('/lock'):
            if not contact_id:
                return cors_response(400, {'error': 'contactId is required'}, origin)
            body = json.loads(event.get('body', '{}') or '{}')
            return _lock_contact(contact_id, body.get('reason', 'manual'), request_id, origin)
        if method == 'POST' and resource.rstrip('/').endswith('/unlock'):
            if not contact_id:
                return cors_response(400, {'error': 'contactId is required'}, origin)
            return _unlock_contact(contact_id, request_id, origin)

        # POST /contacts with an explicit customer-data action. These reuse the authenticated
        # collection route so no parallel customer API is introduced.
        if method == 'POST' and merge_command:
            return _merge_contacts(preauth_body, event.get('_auth') or {}, request_id, origin)
        if method == 'POST' and post_action == 'archive':
            return _archive_contact(preauth_body, event.get('_auth') or {}, request_id, origin)
        if method == 'POST' and post_action == 'restore':
            return _restore_contact(preauth_body, event.get('_auth') or {}, request_id, origin)
        if method == 'POST' and post_action == 'cleanup_scan':
            return _cleanup_scan(preauth_body, event.get('_auth') or {}, request_id, origin)
        if method == 'POST' and post_action == 'cleanup_archive':
            return _cleanup_archive(preauth_body, event.get('_auth') or {}, request_id, origin)
        if method == 'POST' and post_action in ('erasure_prepare', 'erasure_approve'):
            staff = event.get('_auth') or {}
            if staff.get('role') != 'Admin' or staff.get('mfaEnrolled') is not True:
                return cors_response(403, {'errorCode': 'ERASURE_ADMIN_MFA_REQUIRED',
                                           'error': 'Admin MFA is required.'}, origin)
            return _verified_erasure_prepare_or_approve(
                post_action, preauth_body, staff, request_id, origin)

        # Same Operator-gated route for repairing a retained partial create or legacy contact.
        if method == 'POST' and post_action == 'provision_customer_identity':
            identity_contact = str(preauth_body.get('contactId') or '').strip()
            if not identity_contact:
                return cors_response(400, {'error': 'contactId is required'}, origin)
            return _complete_customer_identity(identity_contact, request_id, origin,
                str((event.get('_auth') or {}).get('username') or (event.get('_auth') or {}).get('email') or 'staff'))

        # POST /contacts with _action=consent_append / consent_import — append-only consent
        # evidence. Operator capability (the method-level gate above already enforces it). The
        # append layers a record on top of history; the import ingests existing evidence only.
        if method == 'POST':
            try:
                consent_body = json.loads(event.get('body', '{}') or '{}')
            except (json.JSONDecodeError, TypeError, ValueError):
                consent_body = {}
            consent_action = str(consent_body.get('_action') or '').strip().lower()
            if consent_action in ('consent_append', 'consent_import'):
                consent_contact = str(consent_body.get('contactId') or contact_id or '').strip()
                if not consent_contact:
                    return cors_response(400, {'error': 'contactId is required'}, origin)
                if consent_action == 'consent_append':
                    return _consent_append(consent_contact, consent_body, request_id, origin)
                return _consent_import(consent_contact, consent_body, request_id, origin)

        # POST /contacts — Fix #14: rate limited
        if method == 'POST':
            source_ip = (event.get('requestContext', {}).get('identity', {}) or {}).get('sourceIp', 'unknown')
            if _check_rate_limit(source_ip):
                return cors_response(429, {'error': 'Too many requests. Please try again later.'}, origin)
            body = json.loads(event.get('body') or '{}')
            return _create(body, request_id, origin, actor=str((event.get('_auth') or {}).get('username') or (event.get('_auth') or {}).get('email') or 'staff'))

        # PUT /contacts/{id}
        if method == 'PUT':
            if not contact_id:
                return cors_response(400, {'error': 'contactId is required'}, origin)
            body = json.loads(event.get('body') or '{}')
            updated = _update(contact_id, body, request_id, origin)
            if updated.get('statusCode') == 200:
                _auth = event.get('_auth') or {}
                record_audit(
                    action='staff.contact.profile_updated',
                    actor=str(_auth.get('username') or _auth.get('email') or 'staff'),
                    resource_type='contact', resource_id=contact_id,
                    details={'fields': sorted(k for k in body if k in ALLOWED_UPDATE_FIELDS), 'source': 'workspace'})
            return updated

        # DELETE /contacts/{id}
        if method == 'DELETE':
            # Re-gated at Operator before any delete work. A Viewer can read a contact
            # and must not be able to remove one.
            #
            # A destructive request requires Admin+MFA. The actual erasure must
            # be delegated to an independently approved and audited coordinator;
            # no direct deletion, lock override or broad clear-all is permitted.
            denied = require_auth(event, required_role='Admin')
            if denied is not None:
                return denied
            staff = event.get('_auth') or {}
            if staff.get('role') != 'Admin' or staff.get('mfaEnrolled') is not True:
                return cors_response(403, {
                    'error': 'Admin MFA required for approved customer erasure',
                    'errorCode': 'ERASURE_ADMIN_MFA_REQUIRED',
                }, origin)
            if not contact_id:
                return cors_response(400, {'error': 'contactId is required'}, origin)
            hard = query_params.get('hard', 'false').lower() == 'true'
            return _delete(contact_id, hard, request_id, origin, event=event)

        return cors_response(405, {'error': f'Method {method} not allowed'}, origin)

    except json.JSONDecodeError:
        return cors_response(400, {'error': 'Invalid JSON in request body'}, origin)
    except Exception as e:
        log_event(logger, 'contacts_error', level='error', error=str(e), method=method, requestId=request_id)
        return cors_response(500, {'error': 'Internal server error'}, origin)



# ─── CUSTOMER MERGE ──────────────────────────────────────────────────────────

MERGE_CLAIMED = 'claimed'
MERGE_COMPLETE = 'merged'


def _merge_identity_evidence(source: Dict[str, Any], target: Dict[str, Any]) -> tuple:
    """Return exact shared identity evidence or a fail-closed merge error code.

    Display names never count. A source carrying a phone may only merge INTO the row that already
    carries that exact phone; this makes the operator choose the identity-rich row as canonical
    instead of transferring a verified routing identity on the strength of email alone.
    """
    source_phone = str(source.get('phone') or '').strip()
    target_phone = str(target.get('phone') or '').strip()
    source_email = str(source.get('email') or '').strip().lower()
    target_email = str(target.get('email') or '').strip().lower()
    source_bsuid = str(source.get('bsuid') or '').strip()
    target_bsuid = str(target.get('bsuid') or '').strip()
    source_owner = str(source.get('checkoutCustomerId') or '').strip()
    target_owner = str(target.get('checkoutCustomerId') or '').strip()

    shared = []
    if source_phone and target_phone and source_phone == target_phone:
        shared.append('phone')
    if source_email and target_email and source_email == target_email:
        shared.append('email')
    if not shared:
        return (), 'CUSTOMER_MERGE_EXACT_IDENTITY_REQUIRED'

    if source_phone and target_phone and source_phone != target_phone:
        return (), 'CUSTOMER_MERGE_IDENTITY_CONFLICT'
    if source_email and target_email and source_email != target_email:
        return (), 'CUSTOMER_MERGE_IDENTITY_CONFLICT'
    if source_phone and not target_phone:
        return (), 'CUSTOMER_MERGE_CANONICAL_PHONE_REQUIRED'
    if source_bsuid and target_bsuid and source_bsuid != target_bsuid:
        return (), 'CUSTOMER_MERGE_BSUID_CONFLICT'
    if source_owner and target_owner != source_owner:
        return (), ('CUSTOMER_MERGE_OWNER_CONFLICT'
                    if target_owner else 'CUSTOMER_MERGE_CANONICAL_OWNER_REQUIRED')
    return tuple(shared), ''


def _merge_stable_conditions(row: Dict[str, Any], prefix: str,
                             names: Dict[str, str], values: Dict[str, Any]) -> List[str]:
    """Conditions proving the identity fields used for the merge did not change after our read."""
    conditions: List[str] = []
    values.setdefault(':merge_nulltype', 'NULL')
    for field in ('phone', 'email', 'bsuid', 'checkoutCustomerId', customer_uuid.ATTRIBUTE):
        name_key = f'#merge_{prefix}_{field}'
        names[name_key] = field
        value = row.get(field)
        if value is None:
            conditions.append(
                f'(attribute_not_exists({name_key}) OR attribute_type({name_key}, :merge_nulltype))')
        else:
            value_key = f':merge_{prefix}_{field}'
            values[value_key] = value
            conditions.append(f'{name_key} = {value_key}')
    return conditions


def _merge_customer_uuid(row: Dict[str, Any], *, role: str) -> tuple:
    raw = str(row.get(customer_uuid.ATTRIBUTE) or '').strip()
    if not raw:
        return '', ''
    if not customer_uuid.is_customer_uuid(raw):
        return '', f'CUSTOMER_MERGE_{role.upper()}_CUSTOMER_ID_REVIEW_REQUIRED'
    return raw, ''


def _merge_contacts(body: Dict[str, Any], auth: Dict[str, Any],
                    request_id: str, origin: str = '') -> Dict[str, Any]:
    """Resumable alias merge that never rewrites financial or consent history.

    The canonical target is prepared first. Only after that write is durable does the source stop
    participating in phone/email/BSUID indexes. The source row itself is retained with its original
    customer UUID, consent flags and a snapshot of the removed index identities, so every historic
    order/invoice/message reference still points at a durable provenance record.

    No OrderTable, InvoicesTable, PaymentsTable, message table or consent field is updated here.
    """
    source_id = str(body.get('sourceContactId') or '').strip()
    target_id = str(body.get('targetContactId') or '').strip()
    reason = str(body.get('reason') or '').strip()
    actor = str((auth or {}).get('username') or (auth or {}).get('email') or '').strip()

    if not source_id or not target_id:
        return cors_response(400, {
            'error': 'sourceContactId and targetContactId are required',
            'errorCode': 'CUSTOMER_MERGE_IDS_REQUIRED',
        }, origin)
    if source_id == target_id:
        return cors_response(400, {
            'error': 'Source and target must be different contacts',
            'errorCode': 'CUSTOMER_MERGE_SAME_CONTACT',
        }, origin)
    if not actor:
        return cors_response(403, {
            'error': 'Authenticated Admin staff actor required',
            'errorCode': 'CUSTOMER_MERGE_ACTOR_REQUIRED',
        }, origin)
    if not reason:
        return cors_response(400, {
            'error': 'Merge reason is required',
            'errorCode': 'CUSTOMER_MERGE_REASON_REQUIRED',
        }, origin)
    if len(reason) > 500 or any(
        (ord(ch) < 32 and ch not in '\r\n\t') or ord(ch) == 127 for ch in reason
    ):
        return cors_response(400, {
            'error': 'Merge reason is invalid or overlong',
            'errorCode': 'CUSTOMER_MERGE_REASON_INVALID',
        }, origin)

    table = dynamodb.Table(CONTACTS_TABLE)
    source = table.get_item(Key=contact_key.key(source_id), ConsistentRead=True).get('Item')
    target = table.get_item(Key=contact_key.key(target_id), ConsistentRead=True).get('Item')
    if not source or not target:
        return cors_response(404, {'error': 'Source or target contact not found'}, origin)

    try:
        contact_key.assert_consistent(source)
        contact_key.assert_consistent(target)
    except contact_key.ContactKeyMismatch:
        return cors_response(409, {
            'error': 'Contact key integrity needs repair before merge',
            'errorCode': 'CUSTOMER_MERGE_KEY_REVIEW_REQUIRED',
        }, origin)

    existing_target = str(source.get('mergedIntoContactId') or '').strip()
    existing_state = str(source.get('mergeState') or '').strip().lower()
    if existing_target and existing_target != target_id:
        return cors_response(409, {
            'error': 'Source contact is already claimed by another merge target',
            'errorCode': 'CUSTOMER_MERGE_ALREADY_CLAIMED',
        }, origin)
    if existing_state == MERGE_COMPLETE and existing_target == target_id:
        return cors_response(200, {
            'merged': True, 'idempotent': True,
            'sourceContactId': source_id, 'targetContactId': target_id,
            'customerUuid': customer_uuid.from_contact(target),
            'preservedFinancialHistory': True,
        }, origin)

    if source.get('deletedAt') is not None:
        return cors_response(409, {
            'error': 'Deleted contacts cannot be used as a merge source',
            'errorCode': 'CUSTOMER_MERGE_SOURCE_NOT_ACTIVE',
        }, origin)
    if target.get('deletedAt') is not None or str(target.get('mergedIntoContactId') or '').strip():
        return cors_response(409, {
            'error': 'Target must be an active canonical contact',
            'errorCode': 'CUSTOMER_MERGE_TARGET_NOT_CANONICAL',
        }, origin)
    if contact_lock.is_locked(source) or contact_lock.is_locked(target):
        return cors_response(409, {
            'error': 'Locked contacts need legal review before identity merge',
            'errorCode': 'CUSTOMER_MERGE_CONTACT_LOCKED',
        }, origin)

    evidence, evidence_error = _merge_identity_evidence(source, target)
    if evidence_error:
        return cors_response(409, {
            'error': 'Contacts do not have unambiguous exact identity evidence',
            'errorCode': evidence_error,
        }, origin)

    source_uuid, source_uuid_error = _merge_customer_uuid(source, role='source')
    target_uuid, target_uuid_error = _merge_customer_uuid(target, role='target')
    uuid_error = source_uuid_error or target_uuid_error
    if uuid_error:
        return cors_response(409, {
            'error': 'Stored Customer ID needs review before merge',
            'errorCode': uuid_error,
        }, origin)
    canonical_uuid = target_uuid or source_uuid or customer_uuid.new_customer_uuid()

    now = Decimal(str(int(time.time())))

    # Step 1: claim source while it stays fully active. The condition repeats every identity field
    # used above, so a concurrent phone/email/owner edit cannot turn old evidence into a merge.
    if not existing_target:
        names: Dict[str, str] = {'#merge_state': 'mergeState'}
        values: Dict[str, Any] = {
            ':claimed': MERGE_CLAIMED, ':target': target_id, ':now': now,
            ':actor': actor, ':reason': reason,
        }
        conditions = [
            'attribute_exists(id)',
            'attribute_not_exists(mergedIntoContactId)',
            '(attribute_not_exists(deletedAt) OR attribute_type(deletedAt, :merge_nulltype))',
        ]
        conditions.extend(_merge_stable_conditions(source, 'source', names, values))
        try:
            table.update_item(
                Key=contact_key.key(source_id),
                UpdateExpression=(
                    'SET #merge_state = :claimed, mergedIntoContactId = :target, '
                    'mergeStartedAt = :now, mergeStartedBy = :actor, mergeReason = :reason, '
                    'updatedAt = :now'
                ),
                ConditionExpression=' AND '.join(conditions),
                ExpressionAttributeNames=names,
                ExpressionAttributeValues=values,
            )
        except ClientError as exc:
            if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
                return cors_response(409, {
                    'error': 'Source contact changed while merge was being claimed; reload and retry',
                    'errorCode': 'CUSTOMER_MERGE_STALE',
                }, origin)
            raise

    # Step 2: prepare the canonical target and durable alias lists. Nothing on the source has been
    # removed yet; a failure here leaves the same duplicate state staff started with.
    target_fresh = table.get_item(Key=contact_key.key(target_id), ConsistentRead=True).get('Item') or {}
    evidence_now, evidence_now_error = _merge_identity_evidence(source, target_fresh)
    if evidence_now_error or evidence_now != evidence:
        return cors_response(409, {
            'error': 'Canonical target identity changed; reload and retry',
            'errorCode': 'CUSTOMER_MERGE_TARGET_STALE',
            'retryable': True,
        }, origin)

    contact_aliases = target_fresh.get('mergedContactIds') or []
    uuid_aliases = target_fresh.get('mergedCustomerUuids') or []
    email_aliases = target_fresh.get('mergedEmailAliases') or []
    if not isinstance(contact_aliases, list) or not isinstance(uuid_aliases, list) or not isinstance(email_aliases, list):
        return cors_response(409, {
            'error': 'Canonical target alias metadata needs review',
            'errorCode': 'CUSTOMER_MERGE_ALIAS_REVIEW_REQUIRED',
        }, origin)

    source_email = str(source.get('email') or '').strip().lower()
    target_email = str(target_fresh.get('email') or '').strip().lower()
    source_bsuid = str(source.get('bsuid') or '').strip()
    target_bsuid = str(target_fresh.get('bsuid') or '').strip()

    sets = ['updatedAt = :now', 'mergeUpdatedAt = :now', f'{customer_uuid.ATTRIBUTE} = :canonical_uuid']
    names = {}
    values = {':now': now, ':canonical_uuid': canonical_uuid}

    if source_id not in contact_aliases:
        sets.append('mergedContactIds = list_append(if_not_exists(mergedContactIds, :empty), :contact_alias)')
        values[':empty'] = []
        values[':contact_alias'] = [source_id]
    if source_uuid and source_uuid != canonical_uuid and source_uuid not in uuid_aliases:
        sets.append('mergedCustomerUuids = list_append(if_not_exists(mergedCustomerUuids, :empty_uuid), :uuid_alias)')
        values[':empty_uuid'] = []
        values[':uuid_alias'] = [source_uuid]
    if source_email and source_email != target_email and source_email not in email_aliases:
        sets.append('mergedEmailAliases = list_append(if_not_exists(mergedEmailAliases, :empty_email), :email_alias)')
        values[':empty_email'] = []
        values[':email_alias'] = [source_email]
    if source_bsuid and not target_bsuid:
        sets.append('bsuid = :source_bsuid')
        values[':source_bsuid'] = source_bsuid

    conditions = [
        'attribute_exists(id)',
        'attribute_not_exists(mergedIntoContactId)',
        '(attribute_not_exists(deletedAt) OR attribute_type(deletedAt, :merge_nulltype))',
    ]
    conditions.extend(_merge_stable_conditions(target_fresh, 'target', names, values))
    try:
        table.update_item(
            Key=contact_key.key(target_id),
            UpdateExpression='SET ' + ', '.join(sets),
            ConditionExpression=' AND '.join(conditions),
            **({'ExpressionAttributeNames': names} if names else {}),
            ExpressionAttributeValues=values,
        )
    except ClientError as exc:
        if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
            return cors_response(409, {
                'error': 'Canonical target changed; source remains active and merge can be reviewed safely',
                'errorCode': 'CUSTOMER_MERGE_TARGET_STALE',
                'retryable': True,
            }, origin)
        raise

    # Step 3: convert the source into a retained alias row. Removing ONLY the three indexed
    # identities makes every phone/email/BSUID lookup converge on the canonical row without
    # deleting the source or rewriting any historical record. Their original values remain on the
    # alias under merge-specific snapshot names.
    source_phone = str(source.get('phone') or '').strip()
    source_email_raw = str(source.get('email') or '').strip()
    source_bsuid_raw = str(source.get('bsuid') or '').strip()
    try:
        table.update_item(
            Key=contact_key.key(source_id),
            UpdateExpression=(
                'SET mergeState = :merged, mergedAt = :now, mergedBy = :actor, '
                'mergedIntoCustomerUuid = :canonical_uuid, mergedSourcePhone = :source_phone, '
                'mergedSourceEmail = :source_email, mergedSourceBsuid = :source_bsuid, '
                'mergedSourceCustomerUuid = :source_uuid, updatedAt = :now '
                'REMOVE phone, email, bsuid'
            ),
            ConditionExpression='mergedIntoContactId = :target AND mergeState = :claimed',
            ExpressionAttributeValues={
                ':merged': MERGE_COMPLETE, ':claimed': MERGE_CLAIMED, ':target': target_id,
                ':now': now, ':actor': actor, ':canonical_uuid': canonical_uuid,
                ':source_phone': source_phone, ':source_email': source_email_raw,
                ':source_bsuid': source_bsuid_raw, ':source_uuid': source_uuid,
            },
        )
    except ClientError as exc:
        if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
            fresh = table.get_item(
                Key=contact_key.key(source_id), ConsistentRead=True).get('Item') or {}
            if not (
                str(fresh.get('mergeState') or '').strip().lower() == MERGE_COMPLETE
                and str(fresh.get('mergedIntoContactId') or '').strip() == target_id
            ):
                return cors_response(503, {
                    'error': 'Canonical target is prepared but source alias finalization needs a safe retry',
                    'errorCode': 'CUSTOMER_MERGE_FINALIZE_RETRY',
                    'retryable': True,
                }, origin)
        else:
            raise

    try:
        record_audit(
            action='customer.merge',
            actor=actor,
            resource_type='contact',
            resource_id=target_id,
            details={
                'sourceContactId': source_id,
                'evidence': list(evidence),
                'requestId': request_id,
            },
        )
    except Exception as exc:  # source row itself contains durable actor/reason/timestamps
        log_event(logger, 'customer_merge_secondary_audit_failed', level='warning',
                  targetContactId=target_id, error=type(exc).__name__, requestId=request_id)

    log_event(logger, 'customer_merged', sourceContactId=source_id,
              targetContactId=target_id, evidence=list(evidence), requestId=request_id)
    return cors_response(200, {
        'merged': True,
        'idempotent': False,
        'sourceContactId': source_id,
        'targetContactId': target_id,
        'customerUuid': canonical_uuid,
        'preservedFinancialHistory': True,
        'consentCopied': False,
    }, origin)


# ─── CREATE ─────────────────────────────────────────────────────────────────

def _create(body: Dict[str, Any], request_id: str, origin: str = '', actor: str = 'staff') -> Dict[str, Any]:
    # Sanitize user-provided string fields to prevent XSS
    body = sanitize_dict(body, ['name', 'shippingAddress', 'billingAddress'], max_length=500)

    phone = body.get('phone', '').strip() if body.get('phone') else None
    email = body.get('email', '').strip().lower() if body.get('email') else None

    # E.164 that honours the country code the operator actually typed - see `_e164_or_error`.
    if phone:
        phone, phone_error = _e164_or_error(phone)
        if phone_error:
            return cors_response(400, {'error': phone_error}, origin)

    if not phone and not email:
        return cors_response(400, {'error': 'At least one of phone or email is required'}, origin)
    # Belt only, and said so rather than left to be trusted: `_e164_or_error` already guarantees
    # `+` followed by 8-15 ASCII digits, which satisfies this regex by construction. It is kept
    # because it is the shape check this surface has always had, not because it is what makes the
    # stored number correct.
    if phone and not _validate_phone(phone):
        return cors_response(400, {'error': PHONE_INVALID}, origin)
    if email and not _validate_email(email):
        return cors_response(400, {'error': 'Invalid email format'}, origin)

    # Fix #4: Server-side duplicate detection
    dup = _check_duplicate(phone, email)
    if dup:
        return cors_response(
            409, _duplicate_conflict_payload(phone, email, dup), origin)

    contact_id = str(uuid.uuid4())
    now = int(time.time())

    for field in OPT_IN_FIELDS:
        if field in body and not isinstance(body.get(field), bool):
            return cors_response(400, {'error': f'{field} must be a boolean value'}, origin)

    requested_consent = {
        field: body.get(field, False)
        for field in OPT_IN_FIELDS
        if field in body
    }
    consent_events, consent_error = _consent_events(
        {}, requested_consent, body.get('consentEvidence'), now)
    if consent_error:
        return cors_response(400, {
            'error': 'Consent/allowlist changes require evidence',
            'errorCode': consent_error,
        }, origin)

    contact = {
        **contact_key.contact_item_keys(contact_id),
        **subscriber_id.new_contact_fields(now=now),
        # THE PUBLIC CUSTOMER ID, minted inline and never read back first. This IS the resolve
        # half of resolve-before-generate and it needs no extra read: `_check_duplicate` ran
        # above and returned `None`, so no live row exists on this phone or this email - there is
        # nothing to resolve TO. The update path cannot make that claim and so uses
        # `if_not_exists` instead.
        #
        # Taken from the body is exactly what it is NOT. The client never supplies this: it is
        # absent from `ALLOWED_UPDATE_FIELDS` and never read out of `body` here, so a request
        # carrying `customerUuid` is ignored rather than honoured. A customer-chosen public id
        # would let one customer claim another's identifier on an invoice.
        customer_uuid.ATTRIBUTE: customer_uuid.new_customer_uuid(),
        'name': body.get('name', '').strip(),
        'phone': phone,
        'email': email,
        'bsuid': body.get('bsuid', '').strip() if body.get('bsuid') else None,
        'parentBsuid': body.get('parentBsuid', '').strip() if body.get('parentBsuid') else None,
        'username': body.get('username', '').strip() if body.get('username') else None,
        # F001's customer-declared profile username is distinct from Meta's provider username.
        'profileUsername': body.get('profileUsername', '').strip() if body.get('profileUsername') else None,
        'contactBookName': body.get('contactBookName', '').strip() if body.get('contactBookName') else None,
        'shippingAddress': body.get('shippingAddress', '').strip() if body.get('shippingAddress') else None,
        'billingAddress': body.get('billingAddress', '').strip() if body.get('billingAddress') else None,
        'shippingAddressJson': body.get('shippingAddressJson', '').strip() if body.get('shippingAddressJson') else None,
        'billingAddressJson': body.get('billingAddressJson', '').strip() if body.get('billingAddressJson') else None,
        'gstin': body.get('gstin', '').strip() if body.get('gstin') else None,
        'addressLine1': body.get('addressLine1', '').strip() if body.get('addressLine1') else None,
        'addressLine2': body.get('addressLine2', '').strip() if body.get('addressLine2') else None,
        'city': body.get('city', '').strip() if body.get('city') else None,
        'state': body.get('state', '').strip() if body.get('state') else None,
        'postalCode': body.get('postalCode', '').strip() if body.get('postalCode') else None,
        'pincode': body.get('pincode', '').strip() if body.get('pincode') else body.get('postalCode', '').strip() if body.get('postalCode') else None,
        'houseNumber': body.get('houseNumber', '').strip() if body.get('houseNumber') else None,
        'buildingName': body.get('buildingName', '').strip() if body.get('buildingName') else None,
        'towerNumber': body.get('towerNumber', '').strip() if body.get('towerNumber') else None,
        'floorNumber': body.get('floorNumber', '').strip() if body.get('floorNumber') else None,
        'landmark': body.get('landmark', '').strip() if body.get('landmark') else None,
        'country': body.get('country', '').strip() if body.get('country') else 'IN',
        'companyName': body.get('companyName', '').strip() if body.get('companyName') else None,
        'designation': body.get('designation', '').strip() if body.get('designation') else None,
        'preferredLanguage': body.get('preferredLanguage', '').strip() if body.get('preferredLanguage') else None,
        # Staff creation NEVER manufactures consent. Missing values are false; any transition to
        # true above required explicit evidence and is preserved in consentHistory.
        'optInWhatsApp': body.get('optInWhatsApp', False),
        'optInSms': body.get('optInSms', False),
        'optInEmail': body.get('optInEmail', False),
        'allowlistWhatsApp': body.get('allowlistWhatsApp', False),
        'allowlistSms': body.get('allowlistSms', False),
        'allowlistEmail': body.get('allowlistEmail', False),
        CONSENT_HISTORY_ATTRIBUTE: consent_events or None,
        'lastInboundMessageAt': None,
        'tags': body.get('tags', []),
        'createdAt': now,
        'updatedAt': now,
        'deletedAt': None,
    }

    # FEAT-003: a validated structured address may be written through the shared validator. The
    # raw attribute is NOT in ALLOWED_UPDATE_FIELDS - this top-level `address` dict is the only
    # path, and it always goes through normalize_for_storage (structural, international). On a bad
    # address, refuse the whole create with 400 naming the field, writing nothing.
    address_in = body.get('address')
    if address_in is not None:
        try:
            stored_address = contact_address.normalize_for_storage(address_in)
        except contact_address.UnusableAddress as exc:
            return cors_response(400, {'error': 'Invalid address', 'code': exc.code,
                                       'field': exc.field}, origin)
        contact[contact_address.ATTRIBUTE] = stored_address
        contact[contact_address.UPDATED_ATTRIBUTE] = now

    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        identity_claims.claim_identities(
            dynamodb.Table(identity_claims.TABLE_NAME),
            contact_id=contact_id, phone=phone or '', email=email or '', now=now)
    except identity_claims.IdentityClaimConflict:
        return cors_response(
            409,
            _duplicate_conflict_payload(
                phone, email, 'A contact with this phone or email already exists'),
            origin,
        )
    table.put_item(Item=_to_dynamo(contact), ConditionExpression='attribute_not_exists(id)')

    # Retain the contact on a partial account failure. Success requires the account AND link;
    # the explicit repair action retries this id instead of creating another contact.
    log_event(logger, 'contact_created', contactId=contact_id, requestId=request_id)
    if phone:
        return _complete_customer_identity(contact_id, request_id, origin, actor, success_status=201)
    return cors_response(201, _from_dynamo(contact), origin)


# ─── READ ONE ───────────────────────────────────────────────────────────────

def _read_one(contact_id: str, request_id: str, origin: str = '') -> Dict[str, Any]:
    table = dynamodb.Table(CONTACTS_TABLE)
    item = table.get_item(
        Key=contact_key.key(contact_id), ConsistentRead=True).get('Item')

    if not item:
        return cors_response(404, {'error': 'Contact not found'}, origin)

    merged_target = str(item.get('mergedIntoContactId') or '').strip()
    merge_state = str(item.get('mergeState') or '').strip().lower()
    if merge_state == MERGE_COMPLETE and merged_target:
        target = table.get_item(
            Key=contact_key.key(merged_target), ConsistentRead=True).get('Item')
        if (
            not target
            or target.get('deletedAt') is not None
            or str(target.get('mergeState') or '').strip().lower() == MERGE_COMPLETE
        ):
            return cors_response(409, {
                'error': 'Merged customer target is unavailable',
                'errorCode': 'CUSTOMER_MERGE_TARGET_UNAVAILABLE',
            }, origin)
        resolved = _from_dynamo(target)
        resolved['resolvedFromMergedContactId'] = contact_id
        log_event(logger, 'contact_read_merged_alias', contactId=contact_id,
                  targetContactId=merged_target, requestId=request_id)
        return cors_response(200, resolved, origin)

    if item.get('deletedAt') is not None:
        return cors_response(404, {'error': 'Contact not found'}, origin)

    log_event(logger, 'contact_read', contactId=contact_id, requestId=request_id)
    return cors_response(200, _from_dynamo(item), origin)


def _identity_contact_filter():
    """Rows that still own an identity, including non-destructively archived customers."""
    return (
        (Attr('deletedAt').not_exists() | Attr('deletedAt').eq(None))
        & (Attr('mergeState').not_exists() | Attr('mergeState').ne(MERGE_COMPLETE))
    )


def _active_contact_filter():
    """Canonical customer rows visible in normal staff queues."""
    return (
        _identity_contact_filter()
        & (Attr(ARCHIVED_AT_ATTRIBUTE).not_exists() | Attr(ARCHIVED_AT_ATTRIBUTE).eq(None))
    )


# ─── COUNT (lightweight stats) ──────────────────────────────────────────────

def _count_active(request_id: str, origin: str = '') -> Dict[str, Any]:
    """Return active contact count using Select='COUNT' — no full scan."""
    table = dynamodb.Table(CONTACTS_TABLE)
    total = 0
    scan_kwargs: Dict[str, Any] = {
        'Select': 'COUNT',
        'FilterExpression': _active_contact_filter(),
    }
    while True:
        resp = table.scan(**scan_kwargs)
        total += resp.get('Count', 0)
        if 'LastEvaluatedKey' not in resp:
            break
        scan_kwargs['ExclusiveStartKey'] = resp['LastEvaluatedKey']

    log_event(logger, 'contacts_count', count=total, requestId=request_id)
    return cors_response(200, {'activeContacts': total}, origin)


# ─── LIST ALL ───────────────────────────────────────────────────────────────

def _list_all(params: Dict[str, str], request_id: str, origin: str = '') -> Dict[str, Any]:
    """Fix #2: Paginate through ALL DynamoDB results so the frontend gets the complete list."""
    table = dynamodb.Table(CONTACTS_TABLE)
    filt = _active_contact_filter()

    scan_kwargs: Dict[str, Any] = {'FilterExpression': filt}

    all_items: List[Dict] = []
    while True:
        resp = table.scan(**scan_kwargs)
        all_items.extend(resp.get('Items', []))
        if 'LastEvaluatedKey' not in resp:
            break
        scan_kwargs['ExclusiveStartKey'] = resp['LastEvaluatedKey']

    contacts = [_from_dynamo(i) for i in all_items]

    log_event(logger, 'contacts_list', count=len(contacts), requestId=request_id)
    # Removed Cache-Control: frontend calls loadContacts() after every mutation,
    # so caching could serve stale data. Let the browser/CDN handle caching naturally.
    return cors_response(200, {'contacts': contacts}, origin)


# ─── SEARCH ─────────────────────────────────────────────────────────────────

def _email_page(table, params, contract):
    """Use the email GSI for discovery only. Recheck current visibility on the base table."""
    if params.get('exact') != 'email':
        raise ValueError('Unsupported exact contact lookup')
    query, limit, _ = contract.contact_search_parameters(
        {k: v for k, v in params.items() if k not in ('exact', 'cursor')})
    if not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', query):
        raise ValueError('Expected a complete email')
    domain = 'contact:exact:email'
    args = dict(IndexName='email-index', Limit=limit, ProjectionExpression='#id',
                ExpressionAttributeNames={'#id': 'id', '#email': 'email'},
                KeyConditionExpression='#email = :email', ExpressionAttributeValues={':email': query})
    if 'cursor' in params:
        if not params['cursor']:
            raise ValueError('Invalid continuation')
        args['ExclusiveStartKey'] = {'id': contract._cursor(domain, query, raw=params['cursor']), 'email': query}
    page = table.query(**args)
    fields = contract.CONTACT_DISPLAY_FIELDS + ('deletedAt', 'mergeState', ARCHIVED_AT_ATTRIBUTE)
    names = {f'#f{i}': name for i, name in enumerate(fields)}
    records = []
    for candidate in page.get('Items', []):
        uid = candidate.get('id')
        if not isinstance(uid, str) or not uid:
            raise RuntimeError('Missing contact index key')
        row = table.get_item(Key={'id': uid}, ConsistentRead=True,
                             ExpressionAttributeNames=names, ProjectionExpression=', '.join(names)).get('Item')
        if (not row or row.get('id') != uid or row.get('email') != query
                or row.get('deletedAt') is not None or row.get(ARCHIVED_AT_ATTRIBUTE) is not None
                or row.get('mergeState') == MERGE_COMPLETE):
            continue
        records.extend(contract.contact_exact_result(row)['records'])
    cursor = None
    if page.get('LastEvaluatedKey'):
        key = page['LastEvaluatedKey']
        if key.get('email') != query or not isinstance(key.get('id'), str) or not key['id']:
            raise RuntimeError('Unexpected email index continuation')
        cursor = contract._cursor(domain, query, key=key['id'])
    return {'searchContract': contract.MODE, 'records': records, 'count': len(records),
            'coverage': 'partial' if cursor else 'complete', 'nextCursor': cursor}


def _bsuid_page(table, params, contract):
    """Use the bsuid GSI for discovery only. Recheck current visibility on the base table.

    Meta business-scoped user ids are case-sensitive (for example `US.<digits>`), so the
    value is matched exactly as typed and is never lower-cased.
    """
    if params.get('exact') != 'bsuid':
        raise ValueError('Unsupported exact contact lookup')
    contract.contact_search_parameters({k: v for k, v in params.items() if k not in ('exact', 'cursor')})
    query = params['q'].strip()
    if not re.fullmatch(r'[A-Za-z]{2}\.[A-Za-z0-9_-]{6,100}', query):
        raise ValueError('Expected a complete BSUID')
    limit = int(params.get('limit', contract.MAX_RESULTS))
    domain = 'contact:exact:bsuid'
    args = dict(IndexName='bsuid-index', Limit=limit, ProjectionExpression='#id',
                ExpressionAttributeNames={'#id': 'id', '#bsuid': 'bsuid'},
                KeyConditionExpression='#bsuid = :bsuid', ExpressionAttributeValues={':bsuid': query})
    if 'cursor' in params:
        if not params['cursor']:
            raise ValueError('Invalid continuation')
        args['ExclusiveStartKey'] = {'id': contract._cursor(domain, query, raw=params['cursor']), 'bsuid': query}
    page = table.query(**args)
    fields = contract.CONTACT_DISPLAY_FIELDS + ('bsuid', 'deletedAt', 'mergeState', ARCHIVED_AT_ATTRIBUTE)
    names = {f'#f{i}': name for i, name in enumerate(dict.fromkeys(fields))}
    records = []
    for candidate in page.get('Items', []):
        uid = candidate.get('id')
        if not isinstance(uid, str) or not uid:
            raise RuntimeError('Missing contact index key')
        row = table.get_item(Key={'id': uid}, ConsistentRead=True,
                             ExpressionAttributeNames=names, ProjectionExpression=', '.join(names)).get('Item')
        if (not row or row.get('id') != uid or row.get('bsuid') != query
                or row.get('deletedAt') is not None or row.get(ARCHIVED_AT_ATTRIBUTE) is not None
                or row.get('mergeState') == MERGE_COMPLETE):
            continue
        records.extend(contract.contact_exact_result(row)['records'])
    cursor = None
    if page.get('LastEvaluatedKey'):
        key = page['LastEvaluatedKey']
        if key.get('bsuid') != query or not isinstance(key.get('id'), str) or not key['id']:
            raise RuntimeError('Unexpected bsuid index continuation')
        cursor = contract._cursor(domain, query, key=key['id'])
    return {'searchContract': contract.MODE, 'records': records, 'count': len(records),
            'coverage': 'partial' if cursor else 'complete', 'nextCursor': cursor}


def _search(params: Dict[str, str], request_id: str, origin: str = '') -> Dict[str, Any]:
    """Search contacts, with an indexed exact-phone fast path.

    Mobile lookup is the hot path in staff selectors. The old implementation scanned every
    ContactsTable page on every keypress, which made a simple number lookup slow and allowed
    stale responses to race in the UI. A complete phone-shaped query now goes through the
    existing phone-index resolver first. Name/email/tag search keeps the broader bounded result
    contract and the frontend still ignores stale requests.
    """
    bounded = 'searchMode' in params
    if bounded:
        from lambda_utils import staff_record_search
        try:
            if 'exact' in params:
                lookup = _bsuid_page if params.get('exact') == 'bsuid' else _email_page
                page = lookup(dynamodb.Table(CONTACTS_TABLE), params, staff_record_search)
                return cors_response(200, page, origin)
            _, limit, cursor = staff_record_search.contact_search_parameters(params)
        except ValueError:
            return cors_response(400, {'error': 'Invalid contact search parameters'}, origin)
    else:
        limit = min(int(params.get('limit', DEFAULT_SEARCH_LIMIT)), MAX_SEARCH_LIMIT)
        cursor = None
    query_raw = (params.get('q') or '').strip()
    query = query_raw.lower()
    table = dynamodb.Table(CONTACTS_TABLE)

    # Search-only phone detection. We never infer a country code here; a caller can paste the
    # stored E.164 number or any exact historical spelling and contact_store will query every
    # known spelling through phone-index. Keeping search country-neutral avoids linking a file
    # to the wrong customer merely because a national number happened to be 10 digits.
    digits_only = re.sub(r'\D+', '', query_raw)
    phone_shaped = bool(query_raw) and bool(re.fullmatch(r'[+0-9() .-]+', query_raw))
    if cursor is None and phone_shaped and 7 <= len(digits_only) <= 15:
        try:
            exact = contact_store.find_by_phone(table, query_raw)
        except contact_store.IdentityConflict:
            return cors_response(409, {
                'error': 'Multiple live contacts claim this phone number',
                'errorCode': 'CONTACT_IDENTITY_CONFLICT',
            }, origin)
        if exact:
            if bounded:
                return cors_response(200, staff_record_search.contact_exact_result(exact), origin)
            contact = _from_dynamo(exact)
            log_event(logger, 'contacts_search', query='phone_exact', count=1,
                      requestId=request_id)
            return cors_response(200, {
                'contacts': [contact],
                'count': 1,
                'matchMode': 'phone_exact',
            }, origin)
        # A country-coded full number that has no exact owner is a definitive miss. Do not
        # fall through to a full-table substring scan.
        if query_raw.startswith('+') or query_raw.startswith('00') or len(digits_only) >= 11:
            if bounded:
                return cors_response(200, staff_record_search.contact_exact_result(), origin)
            log_event(logger, 'contacts_search', query='phone_exact', count=0,
                      requestId=request_id)
            return cors_response(200, {
                'contacts': [],
                'count': 0,
                'matchMode': 'phone_exact',
            }, origin)

    if bounded:
        return cors_response(200, staff_record_search.contact_text_page(table, params, _active_contact_filter(), _matches), origin)

    filt = _active_contact_filter()
    scan_kwargs: Dict[str, Any] = {'FilterExpression': filt}

    all_items: List[Dict] = []
    while True:
        resp = table.scan(**scan_kwargs)
        all_items.extend(resp.get('Items', []))
        if 'LastEvaluatedKey' not in resp:
            break
        scan_kwargs['ExclusiveStartKey'] = resp['LastEvaluatedKey']

    if query:
        all_items = [i for i in all_items if _matches(i, query)]

    items = all_items[:limit]
    contacts = [_from_dynamo(i) for i in items]

    log_event(logger, 'contacts_search', query='broad', count=len(contacts), requestId=request_id)
    return cors_response(200, {
        'contacts': contacts,
        'count': len(contacts),
        'matchMode': 'broad',
    }, origin)


def _merged_alias_mutation_refusal(
    contact_id: str, origin: str = '', *, defer_unreadable: bool = False
) -> Optional[Dict[str, Any]]:
    """Completed merge aliases are immutable provenance; claimed rows stay operational.

    A hard delete has a later payment/provenance guard that already fails closed with the
    established 409 contract when the contact row cannot be read. In that one path, defer the
    unreadable-row decision to that stronger guard instead of changing the wire contract to 503.
    """
    try:
        row = dynamodb.Table(CONTACTS_TABLE).get_item(
            Key=contact_key.key(contact_id), ConsistentRead=True).get('Item') or {}
    except Exception as exc:  # noqa: BLE001 - cannot prove this is safe to mutate
        logger.warning(json.dumps({
            'event': 'contact_merge_state_unavailable',
            'contactId': mask_contact_id(contact_id),
            'error': type(exc).__name__,
        }))
        if defer_unreadable:
            return None
        return cors_response(503, {
            'error': 'Customer identity state is temporarily unavailable',
            'errorCode': 'CONTACT_IDENTITY_STATE_UNAVAILABLE',
            'retryable': True,
        }, origin)

    target_id = str(row.get('mergedIntoContactId') or '').strip()
    merge_state = str(row.get('mergeState') or '').strip().lower()
    if not target_id or merge_state != MERGE_COMPLETE:
        return None
    return cors_response(409, {
        'error': 'Merged customer aliases are immutable; edit the canonical customer instead',
        'errorCode': 'CONTACT_MERGED',
        'targetContactId': target_id,
    }, origin)


# ─── UPDATE ─────────────────────────────────────────────────────────────────

#: The sources a CRM/import write to this handler carries. A hand edit in the dashboard is
#: OPERATOR trust; a bulk CSV import is IMPORTED trust. Neither may silently overwrite a
#: VERIFIED phone - that is the whole point of the guard. The default is OPERATOR because the
#: common caller is a human editing a contact in the dashboard; `_update` lets an import mark
#: itself as `CSV_IMPORT` through the body so the trust ladder sees the weaker source.
_WRITE_SOURCE_DEFAULT = 'DASHBOARD'
_WRITE_SOURCE_IMPORT = 'CSV_IMPORT'


def _write_source(body: Dict[str, Any]) -> str:
    """The provenance source for THIS write, forced to a declared value.

    An import flags itself with `importSource: true` (or `source: 'import'`) in the body so the
    trust ladder sees `CSV_IMPORT` rather than the operator default. The client cannot name an
    arbitrary provenance source: anything other than the import flag is the dashboard operator,
    so a caller cannot claim `WHATSAPP_INBOUND` to mint a VERIFIED-trust write.
    """
    flagged = bool(body.get('importSource')) or str(body.get('source') or '').strip().lower() in (
        'import', 'csv', 'csv_import')
    return _WRITE_SOURCE_IMPORT if flagged else _WRITE_SOURCE_DEFAULT


def _primary_phone_review_refusal(
    current_row: Dict[str, Any], incoming_phone: Optional[str], source: str,
) -> Optional[Dict[str, Any]]:
    """`None` when the phone write may proceed; otherwise the 409 routing the change to review.

    A phone carrying provider-VERIFIED provenance is the routing key for every channel. A
    lower-trust manual or import edit that would CHANGE it is not applied - it is queued for a
    human, because two verified numbers mean two people or a number that genuinely changed, and
    both need a decision rather than a silent overwrite. `provenance.needs_review` encodes
    exactly that: a locked field whose VERIFIED value would change. The response names no stored
    value; it reports only that review is required.
    """
    if incoming_phone in (None, ''):
        return None
    if not provenance.needs_review(current_row, 'phone', source, incoming_value=incoming_phone):
        return None
    return {
        'error': 'This number is provider-verified; changing it needs review, not a direct edit',
        'errorCode': PRIMARY_PHONE_REVIEW_REQUIRED,
        'field': 'phone',
        'retryable': False,
    }


def _update(contact_id: str, body: Dict[str, Any], request_id: str, origin: str = '') -> Dict[str, Any]:
    merged_refusal = _merged_alias_mutation_refusal(contact_id, origin)
    if merged_refusal:
        return merged_refusal

    # Sanitize user-provided string fields
    body = sanitize_dict(body, ['name', 'shippingAddress', 'billingAddress'], max_length=500)

    updates = {k: v for k, v in body.items() if k in ALLOWED_UPDATE_FIELDS and k not in ('id', 'contactId')}
    if not updates:
        return cors_response(400, {'error': 'No valid fields to update'}, origin)

    for f in OPT_IN_FIELDS:
        if f in updates and not isinstance(updates[f], bool):
            return cors_response(400, {'error': f'{f} must be a boolean value'}, origin)

    if 'phone' in updates and updates['phone']:
        # The SAME normalisation as `_create`, deliberately: an update that re-wrote the number
        # in the old `'+' + digits` form would undo the link for a row that was created
        # correctly, which is the defect arriving through the back door.
        updates['phone'], phone_error = _e164_or_error(updates['phone'])
        if phone_error:
            return cors_response(400, {'error': phone_error}, origin)
        if not _validate_phone(updates['phone']):
            return cors_response(400, {'error': PHONE_INVALID}, origin)
    if 'email' in updates and updates['email']:
        updates['email'] = updates['email'].strip().lower()
        if not _validate_email(updates['email']):
            return cors_response(400, {'error': 'Invalid email format'}, origin)

    # Duplicate check on phone/email changes
    check_phone = updates.get('phone')
    check_email = updates.get('email')
    identity_before: Dict[str, Any] = {}
    if check_phone or check_email:
        dup = _check_duplicate(check_phone, check_email, exclude_id=contact_id)
        if dup:
            return cors_response(
                409,
                _duplicate_conflict_payload(
                    check_phone, check_email, dup, exclude_id=contact_id),
                origin,
            )
        identity_before = dynamodb.Table(CONTACTS_TABLE).get_item(
            Key=contact_key.key(contact_id), ConsistentRead=True).get('Item') or {}
        if not identity_before:
            return cors_response(404, {'error': 'Contact not found'}, origin)
        try:
            identity_claims.claim_identities(
                dynamodb.Table(identity_claims.TABLE_NAME),
                contact_id=contact_id,
                phone=updates.get('phone', identity_before.get('phone', '')),
                email=updates.get('email', identity_before.get('email', '')),
                now=int(time.time()))
        except identity_claims.IdentityClaimConflict:
            return cors_response(
                409,
                _duplicate_conflict_payload(
                    updates.get('phone', identity_before.get('phone', '')),
                    updates.get('email', identity_before.get('email', '')),
                    'A contact with this phone or email already exists',
                    exclude_id=contact_id,
                ),
                origin,
            )

    # Primary-phone protection. A provider-VERIFIED phone is the routing identity and must not be
    # silently overwritten by a lower-trust manual/import edit. Read the current row ONLY when the
    # write would change the phone, so the common no-phone-change update pays no extra read, and
    # route a conflicting change to review instead of clobbering it. On an allowed change, stamp
    # the write's provenance so the trust ladder stays honest: a future verified write beats this
    # operator edit, and a later import never silently overwrites it.
    phone_provenance_source: Optional[str] = None
    if 'phone' in updates and updates['phone']:
        write_source = _write_source(body)
        table = dynamodb.Table(CONTACTS_TABLE)
        current_row = table.get_item(
            Key={'id': contact_id}, ConsistentRead=True).get('Item') or {}
        refusal = _primary_phone_review_refusal(
            current_row, updates['phone'], write_source)
        if refusal is not None:
            log_event(logger, 'contact_primary_phone_review_required', contactId=contact_id,
                      requestId=request_id)
            return cors_response(409, refusal, origin)
        phone_provenance_source = provenance.normalize_source(write_source)

    # FEAT-003: a validated structured address, written through the shared validator only. The
    # raw attribute is not in ALLOWED_UPDATE_FIELDS, so `updates` never carries it from the client;
    # the top-level `address` dict is the one path and always goes through normalize_for_storage.
    address_in = body.get('address')
    if address_in is not None:
        try:
            stored_address = contact_address.normalize_for_storage(address_in)
        except contact_address.UnusableAddress as exc:
            return cors_response(400, {'error': 'Invalid address', 'code': exc.code,
                                       'field': exc.field}, origin)
        updates[contact_address.ATTRIBUTE] = stored_address
        updates[contact_address.UPDATED_ATTRIBUTE] = int(time.time())

    now = int(time.time())
    updates['updatedAt'] = now

    consent_events = []
    if any(field in updates for field in OPT_IN_FIELDS):
        table = dynamodb.Table(CONTACTS_TABLE)
        current = table.get_item(
            Key=contact_key.key(contact_id), ConsistentRead=True).get('Item') or {}
        if not current:
            return cors_response(404, {'error': 'Contact not found'}, origin)
        requested = {field: updates[field] for field in OPT_IN_FIELDS if field in updates}
        consent_events, consent_error = _consent_events(
            current, requested, body.get('consentEvidence'), now)
        if consent_error:
            return cors_response(400, {
                'error': 'Consent/allowlist changes require evidence',
                'errorCode': consent_error,
            }, origin)

    set_parts, names, values = [], {}, {}
    for i, (k, v) in enumerate(updates.items()):
        set_parts.append(f'#n{i} = :v{i}')
        names[f'#n{i}'] = k
        values[f':v{i}'] = Decimal(str(v)) if isinstance(v, (int, float)) and not isinstance(v, bool) else v

    # THE PUBLIC CUSTOMER ID, backfilled onto a hand-updated contact. This is the requirement's
    # "a manually updated contact becomes a real customer with an id we can print".
    #
    # Added AFTER the loop and through its own placeholder, deliberately NOT via
    # `ALLOWED_UPDATE_FIELDS`: that set is the list of fields the CLIENT may set, and this one it
    # may not. Routing the mint through `updates` would put a customer-supplied `customerUuid`
    # straight onto the row.
    #
    # `if_not_exists` rather than a read-then-write. A fresh uuid4 is minted locally on every
    # update and DISCARDED by DynamoDB whenever the row already has one - that costs no network
    # call, and it makes "an existing customer keeps its id" an atomic database guarantee instead
    # of a race window between the read and the write. Two concurrent updates therefore cannot
    # issue two ids for one customer.
    set_parts.append(
        f'{customer_uuid.ATTRIBUTE} = if_not_exists({customer_uuid.ATTRIBUTE}, :vcustuuid)')
    values[':vcustuuid'] = customer_uuid.new_customer_uuid()

    # Record the phone write's provenance so the primary-phone guard has something to protect on
    # the NEXT edit. Merged, never replaced, so other fields' provenance is untouched; this is a
    # whole-attribute SET of the merged map, read fresh above when the phone actually changed.
    if phone_provenance_source is not None:
        merged = provenance.merged_provenance(current_row, {'phone': phone_provenance_source})
        set_parts.append(f'{provenance.PROVENANCE_ATTRIBUTE} = :vfieldsources')
        values[':vfieldsources'] = merged

    # Append consent/allowlist changes to the append-only consent history. Never overwritten;
    # list_append onto an if_not_exists empty list so the first event seeds the attribute.
    if consent_events:
        names['#consent_history'] = CONSENT_HISTORY_ATTRIBUTE
        values[':empty_consent_history'] = []
        values[':consent_events'] = consent_events
        set_parts.append(
            '#consent_history = list_append(if_not_exists(#consent_history, :empty_consent_history), :consent_events)')

    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        resp = table.update_item(
            Key={'id': contact_id},
            UpdateExpression='SET ' + ', '.join(set_parts),
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
            ConditionExpression='attribute_exists(id)',
            ReturnValues='ALL_NEW',
        )
    except Exception as e:
        if 'ConditionalCheckFailedException' in str(e):
            return cors_response(404, {'error': 'Contact not found'}, origin)
        raise

    if identity_before:
        try:
            identity_claims.release_changed(
                dynamodb.Table(identity_claims.TABLE_NAME),
                contact_id=contact_id,
                old_phone=identity_before.get('phone', ''),
                new_phone=updates.get('phone', identity_before.get('phone', '')),
                old_email=identity_before.get('email', ''),
                new_email=updates.get('email', identity_before.get('email', '')))
        except Exception as exc:
            logger.warning(json.dumps({'event': 'identity_claim_release_failed',
                                       'error': type(exc).__name__}))
    log_event(logger, 'contact_updated', contactId=contact_id, fields=list(updates.keys()), requestId=request_id)
    return cors_response(200, _from_dynamo(resp.get('Attributes', {})), origin)


# ─── ARCHIVE / RESTORE ─────────────────────────────────────────────────────

def _archive_contact(body: Dict[str, Any], auth: Dict[str, Any],
                     request_id: str, origin: str = '') -> Dict[str, Any]:
    """Hide a canonical customer from daily queues without deleting identity or history."""
    contact_id = str(body.get('contactId') or '').strip()
    reason = str(body.get('reason') or '').strip()
    actor = str((auth or {}).get('username') or (auth or {}).get('email') or 'staff').strip()
    if not contact_id:
        return cors_response(400, {'error': 'contactId is required'}, origin)
    if not reason:
        return cors_response(400, {'error': 'Archive reason is required'}, origin)
    if len(reason) > 500:
        return cors_response(400, {'error': 'Archive reason is too long'}, origin)
    merged_refusal = _merged_alias_mutation_refusal(contact_id, origin)
    if merged_refusal:
        return merged_refusal

    now = int(time.time())
    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        resp = table.update_item(
            Key=contact_key.key(contact_id),
            UpdateExpression=(
                'SET #archived = if_not_exists(#archived, :now), '
                '#archived_by = if_not_exists(#archived_by, :actor), '
                '#archived_reason = :reason, #updated = :now'
            ),
            ExpressionAttributeNames={
                '#archived': ARCHIVED_AT_ATTRIBUTE,
                '#archived_by': ARCHIVED_BY_ATTRIBUTE,
                '#archived_reason': ARCHIVED_REASON_ATTRIBUTE,
                '#updated': 'updatedAt',
                '#deleted': 'deletedAt',
                '#merge_state': 'mergeState',
                '#locked': contact_lock.LOCKED_ATTRIBUTE,
            },
            ExpressionAttributeValues={
                ':now': now, ':actor': actor, ':reason': reason,
                ':merged': MERGE_COMPLETE, ':null_type': 'NULL', ':unlocked': False,
            },
            ConditionExpression=(
                'attribute_exists(id) '
                'AND (attribute_not_exists(#deleted) OR attribute_type(#deleted, :null_type)) '
                'AND (attribute_not_exists(#merge_state) OR #merge_state <> :merged) '
                # Atomic check: staff bulk cleanup cannot archive a contact locked since
                # the initial directory review. This matches the protected soft-delete path.
                'AND (attribute_not_exists(#locked) OR #locked = :unlocked)'
            ),
            ReturnValues='ALL_NEW',
        )
    except ClientError as exc:
        if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
            return cors_response(409, {
                'error': 'Customer cannot be archived in its current identity state',
                'errorCode': 'CUSTOMER_ARCHIVE_REFUSED',
            }, origin)
        raise
    log_event(logger, 'contact_archived', contactId=contact_id, requestId=request_id)
    return cors_response(200, _from_dynamo(resp.get('Attributes', {})), origin)


def _restore_contact(body: Dict[str, Any], auth: Dict[str, Any],
                     request_id: str, origin: str = '') -> Dict[str, Any]:
    """Restore a non-destructively archived canonical customer to daily queues."""
    contact_id = str(body.get('contactId') or '').strip()
    if not contact_id:
        return cors_response(400, {'error': 'contactId is required'}, origin)
    actor = str((auth or {}).get('username') or (auth or {}).get('email') or 'staff').strip()
    now = int(time.time())
    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        resp = table.update_item(
            Key=contact_key.key(contact_id),
            UpdateExpression=(
                'SET #updated = :now, #restored_by = :actor, #restored_at = :now '
                'REMOVE #archived, #archived_by, #archived_reason'
            ),
            ExpressionAttributeNames={
                '#updated': 'updatedAt',
                '#restored_by': 'restoredBy',
                '#restored_at': 'restoredAt',
                '#archived': ARCHIVED_AT_ATTRIBUTE,
                '#archived_by': ARCHIVED_BY_ATTRIBUTE,
                '#archived_reason': ARCHIVED_REASON_ATTRIBUTE,
            },
            ExpressionAttributeValues={':now': now, ':actor': actor},
            ConditionExpression='attribute_exists(id) AND attribute_exists(#archived)',
            ReturnValues='ALL_NEW',
        )
    except ClientError as exc:
        if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
            return cors_response(409, {
                'error': 'Customer is not restorable from the current state',
                'errorCode': 'CUSTOMER_RESTORE_REFUSED',
            }, origin)
        raise
    log_event(logger, 'contact_restored', contactId=contact_id, requestId=request_id)
    return cors_response(200, _from_dynamo(resp.get('Attributes', {})), origin)

# ─── JUNK CONTACT CLEANUP (scan + bulk Archive) ──────────────────────────────

CLEANUP_SCOPE = 'contact_cleanup'
CLEANUP_BATCH_MAX = 200
CLEANUP_KEEP_LIST_MAX = 500
CLEANUP_KEPT_PAGE_MAX = 200


def _cleanup_tables() -> Dict[str, Any]:
    """Read-capable tables for every store the classifier needs. Names come from the env."""
    names = contact_cleanup.table_names_from_env(os.environ)
    return {logical: dynamodb.Table(name) for logical, name in names.items()}


def _cleanup_selection(body: Dict[str, Any]) -> Any:
    """Operator hold list. Exact identifiers only: a name is never a selector."""
    for forbidden in ('names', 'keepNames', 'name'):
        if forbidden in body:
            raise ValueError('Names are not accepted. Use exact contact ids, phones or BSUIDs')
    lists = []
    for key in ('keepContactIds', 'keepPhones', 'keepBsuids'):
        value = body.get(key) or []
        if not isinstance(value, list) or len(value) > CLEANUP_KEEP_LIST_MAX:
            raise ValueError(f'{key} must be a list of at most {CLEANUP_KEEP_LIST_MAX} values')
        if any(not isinstance(v, (str, int)) for v in value):
            raise ValueError(f'{key} must contain only strings')
        lists.append(value)
    return contact_cleanup.Selection(*lists)


def _cleanup_int(value: Any, default: int, low: int, high: int) -> int:
    try:
        return max(low, min(high, int(value)))
    except (TypeError, ValueError):
        return default


def _cleanup_run(selection: Any) -> Dict[str, Any]:
    return contact_cleanup.scan_for_cleanup(_cleanup_tables(), selection)


def _cleanup_scan(body: Dict[str, Any], auth: Dict[str, Any],
                  request_id: str, origin: str = '') -> Dict[str, Any]:
    """Read-only scan. Returns counts, a capped page of junk candidates and a confirmation token."""
    actor = str((auth or {}).get('username') or (auth or {}).get('email') or 'staff').strip()
    try:
        selection = _cleanup_selection(body)
    except ValueError as exc:
        return cors_response(400, {'error': str(exc)}, origin)
    limit = _cleanup_int(body.get('limit'), 100, 1, CLEANUP_BATCH_MAX)
    offset = _cleanup_int(body.get('offset'), 0, 0, 10_000_000)
    kept_limit = _cleanup_int(body.get('keptLimit'), 50, 0, CLEANUP_KEPT_PAGE_MAX)
    kept_offset = _cleanup_int(body.get('keptOffset'), 0, 0, 10_000_000)

    report = _cleanup_run(selection)
    complete = report.get('status') == 'OK'
    eligible_all = sorted(report.get('eligible') or [], key=lambda e: str(e['contactId']))
    page = eligible_all[offset:offset + limit]
    kept = [c for c in report.get('contacts') or []
            if c.get('classification') != contact_cleanup.ELIGIBLE and not c.get('alreadyArchived')]
    kept_page = kept[kept_offset:kept_offset + kept_limit]

    totals = report.get('totals') or {}
    counts = {
        'scanned': int(totals.get('contactsScanned') or 0),
        'eligible': len(eligible_all),
        'alreadyArchived': int(totals.get('contactsAlreadyArchived') or 0),
        **{k: int(v) for k, v in (totals.get('byClassification') or {}).items()},
    }
    token = None
    if complete and page:
        # Bound to exactly this page of ids, so cleanup_archive must name the same set.
        token = destructive_confirm.mint(
            scope=CLEANUP_SCOPE, selection=[e['contactId'] for e in page],
            counts={'eligible': len(page)}, actor=actor)
    ttl = report.get('ttl') or {}
    log_event(logger, 'contact_cleanup_scan', status=report.get('status'),
              eligible=len(eligible_all), requestId=request_id)
    return cors_response(200, {
        'status': report.get('status'),
        'problems': report.get('problems') or [],
        'counts': counts,
        'eligible': [{'contactId': e['contactId'], 'maskedPhone': e['maskedPhone'],
                      'messageTotal': e['messageTotal']} for e in page],
        'eligibleOffset': offset,
        'eligibleNextOffset': offset + len(page) if offset + len(page) < len(eligible_all) else None,
        'kept': [{'label': c['label'], 'maskedPhone': c['maskedPhone'],
                  'classification': c['classification'],
                  'keepReasons': contact_cleanup.keep_reasons(c),
                  'messageTotal': c.get('messageTotal', 0)} for c in kept_page],
        'keptTotal': len(kept),
        'keptNextOffset': kept_offset + len(kept_page) if kept_offset + len(kept_page) < len(kept) else None,
        'ttlGap': {
            'perTable': ttl.get('perTable') or {},
            'note': ttl.get('remediation') or '',
            'checked': False,
        },
        'confirmationToken': token,
        'batchMax': CLEANUP_BATCH_MAX,
        'action': 'archive',
        'note': 'Cleanup is a reversible Archive. Restore brings a contact back. Nothing is deleted.',
    }, origin)


def _cleanup_archive(body: Dict[str, Any], auth: Dict[str, Any],
                     request_id: str, origin: str = '') -> Dict[str, Any]:
    """Archive the confirmed junk candidates. Admin + MFA. Never deletes a ContactsTable row."""
    actor = str((auth or {}).get('username') or (auth or {}).get('email') or 'staff').strip()
    reason = str(body.get('reason') or '').strip()
    if not reason:
        return cors_response(400, {'error': 'Archive reason is required'}, origin)
    if len(reason) > 500:
        return cors_response(400, {'error': 'Archive reason is too long'}, origin)
    raw_ids = body.get('contactIds')
    if not isinstance(raw_ids, list) or not raw_ids or any(not isinstance(i, str) for i in raw_ids):
        return cors_response(400, {'error': 'contactIds must be a non-empty list of ids'}, origin)
    contact_ids = sorted({i.strip() for i in raw_ids if i.strip()})
    if not contact_ids:
        return cors_response(400, {'error': 'contactIds must be a non-empty list of ids'}, origin)
    if len(contact_ids) > CLEANUP_BATCH_MAX:
        return cors_response(400, {'error': f'At most {CLEANUP_BATCH_MAX} contacts per request'}, origin)
    try:
        selection = _cleanup_selection(body)
    except ValueError as exc:
        return cors_response(400, {'error': str(exc)}, origin)

    confirmed = destructive_confirm.consume(
        CLEANUP_SCOPE, str(body.get('confirmationToken') or ''), contact_ids, actor=actor)
    if not confirmed.get('ok'):
        return cors_response(int(confirmed.get('status') or 409),
                             {'error': confirmed.get('error') or 'Confirmation refused'}, origin)

    # Re-run the scan now. Evidence may have arrived since the preview.
    report = _cleanup_run(selection)
    current = {c['contactId']: c for c in report.get('contacts') or [] if c.get('contactId')}
    eligible_now = {e['contactId'] for e in report.get('eligible') or []}
    refused = {}
    for cid in contact_ids:
        if cid in eligible_now:
            continue
        row = current.get(cid)
        if report.get('status') != 'OK':
            why = 'Inventory could not be fully read: ' + '; '.join(report.get('problems') or [])
        elif row is None:
            why = 'Contact not found'
        elif row.get('alreadyArchived'):
            why = 'Already archived'
        else:
            why = '; '.join(contact_cleanup.keep_reasons(row))
        refused[cid] = why
    if refused:
        log_event(logger, 'contact_cleanup_refused', refused=len(refused), requestId=request_id)
        return cors_response(409, {
            'error': 'Some contacts are no longer eligible. Nothing was archived. Scan again.',
            'errorCode': 'CLEANUP_NOT_ELIGIBLE',
            'refused': refused,
        }, origin)

    results = []
    for cid in contact_ids:
        resp = _archive_contact({'contactId': cid, 'reason': f'cleanup: {reason}'[:500]},
                                auth, request_id, origin)
        ok = int(resp.get('statusCode') or 500) == 200
        results.append({'contactId': cid, 'result': 'archived' if ok else 'refused',
                        'status': int(resp.get('statusCode') or 500)})
    archived = sum(1 for r in results if r['result'] == 'archived')
    record_audit(
        action='contact_cleanup_archive', actor=actor, resource_type='contact', resource_id='bulk',
        details={'requested': len(contact_ids), 'archived': archived,
                 'refused': len(results) - archived, 'reason': reason,
                 'contacts': [mask_contact_id(c) for c in contact_ids]})
    log_event(logger, 'contact_cleanup_archived', archived=archived,
              refused=len(results) - archived, requestId=request_id)
    return cors_response(200, {'archived': archived, 'refused': len(results) - archived,
                               'results': results, 'reversible': True}, origin)



# ─── VERIFIED LOCAL CONTACT / IDENTITY REMOVAL ────────────────────────────────

def _verified_erasure_tables():
    prefix = os.environ.get('DYNAMODB_TABLE_PREFIX', 'stack-wecare-digital-')
    from lambda_utils.erasure.verified_identity import DEPENDENCY_TABLES
    names = set(DEPENDENCY_TABLES) | {
        'ContactsTable', 'IdentityClaimsTable',
        'ConversationMetaTable', 'SystemConfigTable',
    }
    return {name: dynamodb.Table(prefix + name) for name in names}


def _verified_erasure_actor(staff):
    return str((staff.get('attributes') or {}).get('sub')
               or staff.get('username') or '').strip()


def _verified_erasure_error(exc, origin):
    from lambda_utils.erasure.verified_identity import Refused
    if isinstance(exc, Refused):
        status = 404 if exc.code == 'CONTACT_NOT_FOUND' else (
            503 if exc.code in ('ERASURE_INVENTORY_INCOMPLETE',
                                'ERASURE_AUDIT_UNAVAILABLE',
                                'ERASURE_RECONCILIATION_REQUIRED') else 409)
        return cors_response(status, {
            'errorCode': exc.code, 'error': exc.reason,
            'erasureComplete': False,
        }, origin)
    logger.warning('verified_erasure_refused', extra={'errorType': type(exc).__name__})
    return cors_response(503, {
        'errorCode': 'ERASURE_INVENTORY_INCOMPLETE',
        'error': 'The contact or dependency review failed. No successful deletion was confirmed.',
        'erasureComplete': False,
    }, origin)


def _verified_erasure_prepare_or_approve(action, body, staff, request_id, origin):
    from lambda_utils.erasure import verified_identity
    actor = _verified_erasure_actor(staff)
    if not actor:
        return cors_response(403, {'errorCode': 'ERASURE_ACTOR_UNVERIFIED'}, origin)
    try:
        tables = _verified_erasure_tables()
        if action == 'erasure_prepare':
            result = verified_identity.prepare(
                contact_id=str(body.get('contactId') or '').strip(),
                actor=actor, tables=tables, audit=record_audit)
        else:
            result = verified_identity.approve(
                case_id=str(body.get('caseId') or '').strip(),
                expected_contact_id=str(body.get('contactId') or '').strip(),
                actor=actor, tables=tables, audit=record_audit)
        return cors_response(200, result, origin)
    except Exception as exc:
        return _verified_erasure_error(exc, origin)


def _verified_erasure_execute_local(contact_id, body, actor, request_id, origin):
    from lambda_utils.erasure import verified_identity
    try:
        tables = _verified_erasure_tables()
        result = verified_identity.execute(
            contact_id=contact_id,
            case_id=str(body.get('caseId') or '').strip(),
            manifest_sha256=str(body.get('manifestSha256') or '').strip(),
            approval_token=str(body.get('approvalToken') or '').strip(),
            actor=actor, tables=tables,
            transact_write=lambda ops: dynamodb.meta.client.transact_write_items(
                TransactItems=ops),
            audit=record_audit)
        return cors_response(200, {
            'success': True,
            'erasureComplete': result['erasureComplete'],
            'identityClaimsReleased': result['identityClaimsReleased'],
            'contactRecreatable': result['contactRecreatable'],
            'auditId': result['auditId'],
            'localOnly': True,
            'auditRecordsPreserved': True,
            'providerCopiesErased': False,
        }, origin)
    except Exception as exc:
        return _verified_erasure_error(exc, origin)


# ─── DELETE (soft / hard) ───────────────────────────────────────────────────

#: The two refusals, distinct on the wire so the UI can say WHICH happened rather than offering
#: one vague "could not delete". Both carry `archiveInstead: True`, because the soft delete is
#: always still available and is what the operator actually wants.
HARD_DELETE_REFUSED_PAYMENTS = 'CONTACT_HAS_PAYMENTS'
HARD_DELETE_REFUSED_UNKNOWN = 'PAYMENT_LINKAGE_UNKNOWN'
#: A LOCKED contact is legally retained: it refuses BOTH hard and soft delete. Unlike the
#: payment guard (which blocks hard delete but still offers archive), a lock blocks archive too,
#: so `archiveInstead` is False here — the record is kept, not archivable.
DELETE_REFUSED_LOCKED = 'CONTACT_LOCKED'


def _delete(contact_id: str, hard: bool, request_id: str, origin: str = '',
            *, event: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    merged_refusal = _merged_alias_mutation_refusal(
        contact_id, origin, defer_unreadable=hard)
    if merged_refusal:
        return merged_refusal

    # A lock blocks EVERY delete, hard or soft, before anything else.
    lock_refusal = _locked_delete_refusal(contact_id, hard, request_id, origin)
    if lock_refusal is not None:
        # The default creation lock is not a legal/financial retention hold.
        # Its release requires the full two-Admin approved identity workflow.
        locked_payload = json.loads(lock_refusal.get('body') or '{}')
        if not (hard and locked_payload.get('error') == DELETE_REFUSED_LOCKED
                and locked_payload.get('lockedReason') == 'created'):
            return lock_refusal
    # Payment/order provenance must survive archiving as well as permanent deletion.
    # Otherwise re-adding the phone creates a new identity and strands the old links.
    refusal = _hard_delete_refusal(contact_id, request_id, origin)
    if refusal is not None:
        payload = json.loads(refusal['body'])
        payload['archiveInstead'] = False
        payload['reason'] = 'Payment or order history must be retained. ' + payload.get('reason', '')
        refusal['body'] = json.dumps(payload)
        return refusal
    # The legacy unconditional refusal is removed. A "soft delete" tombstone
    # is not erasure: callers must opt into an approved, fully reconciled
    # permanent-erasure workflow. Ordinary directory cleanup uses Archive.
    if not hard:
        return cors_response(400, {
            'error': 'Use Archive for reversible cleanup or request an approved permanent erasure',
            'errorCode': 'ERASURE_EXPLICIT_HARD_REQUEST_REQUIRED',
            'archiveInstead': True,
        }, origin)

    staff = (event or {}).get('_auth') or {}
    if staff.get('role') != 'Admin' or staff.get('mfaEnrolled') is not True:
        return cors_response(403, {
            'error': 'A verified Admin with enrolled MFA is required',
            'errorCode': 'ERASURE_ADMIN_MFA_REQUIRED',
        }, origin)

    try:
        body = json.loads((event or {}).get('body') or '{}')
        if not isinstance(body, dict):
            raise ValueError('request body must be an object')
    except (ValueError, TypeError):
        return cors_response(400, {
            'error': 'Invalid approved erasure request',
            'errorCode': 'ERASURE_REQUEST_INVALID',
        }, origin)

    from lambda_utils.erasure.dispatch import dispatch_approved_erasure
    actor = str((staff.get('attributes') or {}).get('sub') or staff.get('username') or '')
    # With no external coordinator configured, the internally reviewed,
    # dependency-free local identity-removal path is available. It cannot
    # remove message, provider, financial or S3 data, and will refuse any
    # contact with such dependencies.
    if not os.environ.get('ERASURE_COORDINATOR_FUNCTION', '').strip():
        return _verified_erasure_execute_local(
            contact_id, body, actor, request_id, origin)
    outcome = dispatch_approved_erasure(
        coordinator_function=os.environ.get('ERASURE_COORDINATOR_FUNCTION', '').strip(),
        contact_id=contact_id,
        actor=actor,
        case_id=str(body.get('caseId') or '').strip(),
        approval_token=str(body.get('approvalToken') or '').strip(),
        manifest_sha256=str(body.get('manifestSha256') or '').strip(),
        request_id=request_id,
        invoke=boto3.client('lambda', region_name=os.environ.get('AWS_REGION', 'us-east-1')).invoke,
    )
    # Never record the opaque approval token or customer identifiers in error logs.
    log_event(logger, 'contact_erasure_coordinator_result',
              errorCode=outcome.payload.get('errorCode', ''),
              statusCode=outcome.status, requestId=request_id)
    return cors_response(outcome.status, outcome.payload, origin)


def _lock_contact(contact_id: str, reason: str, request_id: str, origin: str = '') -> Dict[str, Any]:
    """Lock a contact for legal retention. Operator-driven; auto-lock-on-pay uses contact_lock.

    Idempotent: locking an already-locked contact succeeds and refreshes the reason/timestamp.
    """
    merged_refusal = _merged_alias_mutation_refusal(contact_id, origin)
    if merged_refusal:
        return merged_refusal
    reason = (str(reason or 'manual').strip().lower() or 'manual')[:40]
    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        resp = table.update_item(
            Key={'id': contact_id},
            UpdateExpression='SET #locked = :t, #reason = :r, #at = :ts, #u = :ts',
            ExpressionAttributeNames={
                '#locked': contact_lock.LOCKED_ATTRIBUTE,
                '#reason': contact_lock.LOCKED_REASON_ATTRIBUTE,
                '#at': contact_lock.LOCKED_AT_ATTRIBUTE,
                '#u': 'updatedAt',
            },
            ExpressionAttributeValues={':t': True, ':r': reason, ':ts': int(time.time())},
            ConditionExpression='attribute_exists(id)',
            ReturnValues='ALL_NEW',
        )
    except Exception as e:  # noqa: BLE001
        if 'ConditionalCheckFailedException' in str(e):
            return cors_response(404, {'error': 'Contact not found'}, origin)
        raise
    log_event(logger, 'contact_locked', contactId=contact_id, reason=reason, requestId=request_id)
    return cors_response(200, _from_dynamo(resp.get('Attributes', {})), origin)


def _unlock_contact(contact_id: str, request_id: str, origin: str = '') -> Dict[str, Any]:
    """Unlock a contact. Staff may unlock even a 'paid' auto-lock, but the paid-contact
    hard-delete guard still prevents destroying a record with payments, so legal retention
    survives an unlock. The unlock is logged with the prior reason for the audit trail.
    """
    merged_refusal = _merged_alias_mutation_refusal(contact_id, origin)
    if merged_refusal:
        return merged_refusal
    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        resp = table.update_item(
            Key={'id': contact_id},
            UpdateExpression='SET #locked = :f, #u = :ts REMOVE #reason, #at',
            ExpressionAttributeNames={
                '#locked': contact_lock.LOCKED_ATTRIBUTE,
                '#reason': contact_lock.LOCKED_REASON_ATTRIBUTE,
                '#at': contact_lock.LOCKED_AT_ATTRIBUTE,
                '#u': 'updatedAt',
            },
            ExpressionAttributeValues={':f': False, ':ts': int(time.time())},
            ConditionExpression='attribute_exists(id)',
            ReturnValues='ALL_OLD',
        )
    except Exception as e:  # noqa: BLE001
        if 'ConditionalCheckFailedException' in str(e):
            return cors_response(404, {'error': 'Contact not found'}, origin)
        raise
    prior = resp.get('Attributes', {})
    log_event(logger, 'contact_unlocked', contactId=contact_id,
              priorReason=str(prior.get(contact_lock.LOCKED_REASON_ATTRIBUTE) or ''),
              requestId=request_id)
    return cors_response(200, {'id': contact_id, 'locked': False}, origin)


def _locked_delete_refusal(contact_id: str, hard: bool, request_id: str, origin: str = '') -> Optional[Dict[str, Any]]:
    """`None` when the contact is not locked (delete may proceed); otherwise the 409 to return.

    A locked contact is retained for legal records and refuses both hard and soft delete.

    On an UNREADABLE row the behaviour differs by delete kind, deliberately, so this guard does
    not change an existing tested contract: for a HARD delete, return None and let
    `_hard_delete_refusal` (which runs next and already fail-closes on an unreadable row with
    `PAYMENT_LINKAGE_UNKNOWN`) own that refusal. For a SOFT delete there is no later guard, so an
    unreadable row fail-closes HERE with `CONTACT_LOCKED`. A missing row returns None so the
    delete paths own their own 404.
    """
    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        row = table.get_item(Key={'id': contact_id}).get('Item')
    except Exception as exc:  # noqa: BLE001 - cannot read, so cannot prove unlocked
        if hard:
            return None  # the payment guard below owns the unreadable-row refusal for hard delete
        return cors_response(409, {
            'error': DELETE_REFUSED_LOCKED, 'archiveInstead': False,
            'reason': f'the contact row could not be read to check its lock: {type(exc).__name__}',
        }, origin)
    if not row:
        return None
    if contact_lock.is_locked(row):
        return cors_response(409, {
            'error': DELETE_REFUSED_LOCKED, 'archiveInstead': False,
            'lockedReason': str(row.get(contact_lock.LOCKED_REASON_ATTRIBUTE) or ''),
            'reason': 'this contact is locked for legal records and cannot be deleted or archived',
        }, origin)
    return None


def _hard_delete_refusal(contact_id: str, request_id: str, origin: str = '') -> Optional[Dict[str, Any]]:
    """`None` when the hard delete may proceed; otherwise the 409 response to return.

    Runs BEFORE `_hard_delete`, which is the only ordering that helps: `_hard_delete` deletes
    every message and every S3 object first and the contact row last, so a check made partway
    through would already have destroyed the history the guard exists to protect.

    Fail-closed in three places, not one. An unreadable contact row, an unreadable index, and a
    row with no usable key all refuse, because none of them is evidence of "no payments".
    """
    table = dynamodb.Table(CONTACTS_TABLE)
    try:
        row = table.get_item(Key={'id': contact_id}).get('Item') or {}
    except Exception as exc:  # noqa: BLE001 - cannot read the row, so cannot read its linkage
        log_event(logger, 'contact_hard_delete_linkage_unknown', contactId=contact_id,
                  reason=f'contact row unreadable: {type(exc).__name__}', requestId=request_id)
        return cors_response(409, {
            'error': HARD_DELETE_REFUSED_UNKNOWN, 'archiveInstead': True,
            'reason': f'the contact row could not be read: {type(exc).__name__}',
        }, origin)

    if not row:
        # Not a refusal. `_hard_delete` owns the 404 and already answers it, and duplicating
        # that answer here would be two places deciding what "not found" looks like.
        return None

    try:
        linkage = contact_payment_links.has_payment_links(
            invoices_table=dynamodb.Table(INVOICES_TABLE),
            orders_table=dynamodb.Table(ORDERS_TABLE),
            contact_row=row,
        )
    except contact_payment_links.PaymentLinkageUnknown as exc:
        # `str(exc)` is safe HERE and only here: the module builds that message itself from a
        # fixed phrase plus `type(exc).__name__`, so it carries no provider text.
        log_event(logger, 'contact_hard_delete_linkage_unknown', contactId=contact_id,
                  reason=str(exc), requestId=request_id)
        return cors_response(409, {
            'error': HARD_DELETE_REFUSED_UNKNOWN, 'archiveInstead': True, 'reason': str(exc),
        }, origin)

    # `contactId` and the signal names are the whole log line. The phone is deliberately absent
    # rather than masked: nothing here needs it, and the contact id is the correlation key.
    if linkage.blocked:
        log_event(logger, 'contact_hard_delete_refused', contactId=contact_id,
                  signals=list(linkage.signals), reason=linkage.reason, requestId=request_id)
        return cors_response(409, {
            'error': HARD_DELETE_REFUSED_PAYMENTS, 'archiveInstead': True,
            'reason': linkage.reason, 'signals': list(linkage.signals),
        }, origin)

    log_event(logger, 'contact_hard_delete_allowed', contactId=contact_id,
              signals=list(linkage.signals), requestId=request_id)
    return None


# Direct contact deletion is intentionally unavailable. Do not reintroduce a
# partial _soft_delete or a "best-effort" _hard_delete here. Previous code tombstoned
# the row but left IdentityClaimsTable, flow submissions, messages, S3 object versions,
# sessions and service/commerce references; the hard-delete branch only visited two
# message tables and could delete adjacent S3 prefixes. An erasure operation must be
# an independently reviewed, audited, idempotent dependency-coordinated workflow.


# ─── CONSENT EVIDENCE ─────────────────────────────────────────────────────────
#
# Consent is an append-only ledger of EVIDENCE records on the contact row (see
# `identity.consent`), not the legacy opt-in booleans. A read derives the current per-channel
# state from the ledger; an append layers a new record on top and NEVER rewrites a prior one;
# an import ingests EXISTING evidence only and can never manufacture an opt-in. The legacy
# opt-in booleans still exist for old readers, but they are no longer the truth and an import
# cannot flip them into permission.


def _consent_read(contact_id: str, request_id: str, origin: str = '') -> Dict[str, Any]:
    """The full consent ledger plus the derived per-channel summary for one contact.

    Read-floor capability (a Viewer may look). Resolves a completed merge alias to its canonical
    customer so consent history is read from the one surviving row.
    """
    table = dynamodb.Table(CONTACTS_TABLE)
    item = table.get_item(Key=contact_key.key(contact_id), ConsistentRead=True).get('Item')
    if not item:
        return cors_response(404, {'error': 'Contact not found'}, origin)

    merged_target = str(item.get('mergedIntoContactId') or '').strip()
    if str(item.get('mergeState') or '').strip().lower() == MERGE_COMPLETE and merged_target:
        item = table.get_item(
            Key=contact_key.key(merged_target), ConsistentRead=True).get('Item') or item

    now = int(time.time())
    return cors_response(200, {
        'contactId': contact_id,
        'ledger': consent_evidence.ledger_of(item),
        'summary': consent_evidence.summarize(item, now=now),
    }, origin)


def _consent_append(contact_id: str, body: Dict[str, Any], request_id: str,
                    origin: str = '') -> Dict[str, Any]:
    """Append one consent evidence record. Operator capability. Never overwrites history.

    Staff cannot flip consent as a casual boolean: the record must name a channel, a state
    (OPTED_IN / OPTED_OUT / PENDING), a source and a purpose, and the append is layered onto the
    ledger so prior evidence survives. A bulk/import caller cannot reach this with a manufactured
    opt-in - that path is `_consent_import`, which enforces the existing-evidence rule.
    """
    merged_refusal = _merged_alias_mutation_refusal(contact_id, origin)
    if merged_refusal:
        return merged_refusal

    table = dynamodb.Table(CONTACTS_TABLE)
    item = table.get_item(Key=contact_key.key(contact_id), ConsistentRead=True).get('Item')
    if not item:
        return cors_response(404, {'error': 'Contact not found'}, origin)

    now = int(time.time())
    try:
        record = consent_evidence.build_record(
            channel=body.get('channel'),
            state=body.get('state'),
            source=body.get('source') or 'DASHBOARD',
            at=now,
            purpose=body.get('purpose'),
            reference=body.get('reference'),
            expiry=body.get('expiry'),
        )
        new_ledger = consent_evidence.append(item, record)
    except consent_evidence.InvalidConsentRecord as exc:
        return cors_response(400, {'error': 'Invalid consent record',
                                   'detail': str(exc)}, origin)

    try:
        table.update_item(
            Key={'id': contact_id},
            UpdateExpression='SET #ledger = :ledger, updatedAt = :now',
            ExpressionAttributeNames={'#ledger': consent_evidence.ATTRIBUTE},
            ExpressionAttributeValues={':ledger': new_ledger,
                                       ':now': Decimal(str(now))},
            ConditionExpression='attribute_exists(id)',
        )
    except ClientError as exc:
        if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
            return cors_response(404, {'error': 'Contact not found'}, origin)
        raise

    log_event(logger, 'contact_consent_appended', contactId=contact_id,
              channel=record['channel'], state=record['state'], requestId=request_id)
    return cors_response(200, {
        'contactId': contact_id,
        'ledger': new_ledger,
        'summary': consent_evidence.summarize({consent_evidence.ATTRIBUTE: new_ledger}, now=now),
    }, origin)


def _consent_import(contact_id: str, body: Dict[str, Any], request_id: str,
                    origin: str = '') -> Dict[str, Any]:
    """Import EXISTING consent evidence onto a contact. Operator capability.

    The rule the whole surface exists to enforce: a bulk import carries evidence of a consent
    that happened ELSEWHERE, with its own source, timestamp and reference - it can never
    manufacture an opt-in for an address book. A row that claims OPTED_IN without naming the
    originating source and an evidence reference is refused; an OPTED_OUT is always accepted
    because honouring a prior unsubscribe cannot over-permission anyone.
    """
    merged_refusal = _merged_alias_mutation_refusal(contact_id, origin)
    if merged_refusal:
        return merged_refusal

    table = dynamodb.Table(CONTACTS_TABLE)
    item = table.get_item(Key=contact_key.key(contact_id), ConsistentRead=True).get('Item')
    if not item:
        return cors_response(404, {'error': 'Contact not found'}, origin)

    rows = body.get('records')
    if not isinstance(rows, list) or not rows:
        return cors_response(400, {'error': 'records must be a non-empty list'}, origin)

    now = int(time.time())
    ledger = consent_evidence.ledger_of(item)
    appended = 0
    refused: List[Dict[str, Any]] = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            refused.append({'index': index, 'reason': 'not an object'})
            continue
        try:
            record = consent_evidence.record_from_import(row, now=now)
        except (consent_evidence.ConsentImportRefused,
                consent_evidence.InvalidConsentRecord) as exc:
            refused.append({'index': index, 'reason': str(exc)})
            continue
        ledger = consent_evidence.append({consent_evidence.ATTRIBUTE: ledger}, record)
        appended += 1

    if appended:
        try:
            table.update_item(
                Key={'id': contact_id},
                UpdateExpression='SET #ledger = :ledger, updatedAt = :now',
                ExpressionAttributeNames={'#ledger': consent_evidence.ATTRIBUTE},
                ExpressionAttributeValues={':ledger': ledger,
                                           ':now': Decimal(str(now))},
                ConditionExpression='attribute_exists(id)',
            )
        except ClientError as exc:
            if exc.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException':
                return cors_response(404, {'error': 'Contact not found'}, origin)
            raise

    log_event(logger, 'contact_consent_imported', contactId=contact_id,
              appended=appended, refused=len(refused), requestId=request_id)
    return cors_response(200, {
        'contactId': contact_id,
        'imported': appended,
        'refused': refused,
        'ledger': ledger,
        'summary': consent_evidence.summarize({consent_evidence.ATTRIBUTE: ledger}, now=now),
    }, origin)


# ─── Helpers ────────────────────────────────────────────────────────────────

def _e164_or_error(raw: str) -> tuple:
    """`(e164, None)` or `(None, message)`. The CRM's single phone-entry contract.

    THIS IS THE FIX THAT MAKES A CRM ROW VISIBLE TO THE WEBSITE AND TO WHATSAPP. One contact row
    is reached from three directions and the only key all three share is the E.164 phone:
    `phone-index` on `+91...` for a signed-in website session (`auth/customer-profile`,
    `ecommerce/checkout`, `ecommerce/customer-orders`), the same index for an inbound WhatsApp
    `wa_id`, and the Cognito `Username`. Measured before this changed: an operator typing
    `9876543210` produced the stored value `+9876543210`, so the website looked up
    `+919876543210` and WhatsApp looked up `919876543210` and NEITHER found the row. The CRM
    customer was pushed through the entire first-time flow despite already existing.

    A MISSING COUNTRY CODE IS REFUSED, NOT GUESSED. `normalize_phone_preserving_country` raises
    `MissingCountryCode` for input carrying neither `+` nor `00`, and that rejection is carried
    straight through to a 400 here rather than softened. Refusing is correct rather than
    inconvenient on this surface: the CRM form supplies a dial code explicitly, so no real UI
    state produces a bare national number - only a direct API caller does - and the alternative
    is the defect wearing a wrapper. Guessing `+91` for a ten-digit foreign number sends the OTP
    to an unrelated Indian subscriber AND reserves the wrong identity permanently, because
    uniqueness is enforced on the normalised value.

    The duplicate check downstream therefore compares normalised values on both sides, which is
    the second half of the same property: two spellings of one number must collapse to one string
    BEFORE `_check_duplicate` queries `phone-index`, or the same person gets two rows.
    """
    try:
        return customer_identity.normalize_phone_preserving_country(raw), None
    except customer_identity.MissingCountryCode:
        return None, PHONE_COUNTRY_CODE_REQUIRED
    except customer_identity.InvalidPhoneNumber:
        return None, PHONE_INVALID


def _provision_customer_login(phone: str, request_id: str, *,
                              contact_id: str, actor: str) -> Dict[str, Any]:
    """Finish the staff-authorized account attachment before reporting success.

    Cognito provisioning stays in secure-files, which already has the pool-scoped grant.
    Contacts owns the conditional contact write. No invite, customer session, consent or
    inbound-verification evidence is manufactured by this staff operation.
    """
    if not actor or not contact_id:
        raise ValueError('CUSTOMER_IDENTITY_NOT_READY')
    table = dynamodb.Table(CONTACTS_TABLE)
    contact = table.get_item(Key=contact_key.key(contact_id), ConsistentRead=True).get('Item') or {}
    if (not contact or contact.get('phone') != phone or contact.get('deletedAt') is not None
            or contact.get('isDeleted') or contact.get('mergedIntoContactId')):
        raise ValueError('CUSTOMER_IDENTITY_CONFLICT')
    global _lambda_client
    if _lambda_client is None:
        from botocore.config import Config
        _lambda_client = boto3.client('lambda', region_name=os.environ.get('AWS_REGION', 'us-east-1'),
            config=Config(connect_timeout=5, read_timeout=20,
                          retries={'total_max_attempts': 1, 'mode': 'standard'}))
    response = _lambda_client.invoke(
        FunctionName=CUSTOMER_LOGIN_FUNCTION, InvocationType='RequestResponse',
        Payload=json.dumps({'internalAction': 'provisionCustomerIdentity', 'phone': phone}).encode())
    raw = response['Payload'].read()
    try:
        answer = json.loads(raw or '{}')
    except (ValueError, TypeError):
        raise ValueError('CUSTOMER_IDENTITY_NOT_READY') from None
    if (response.get('FunctionError') or not isinstance(answer, dict)
            or answer.get('outcome') != 'CUSTOMER_IDENTITY_READY'
            or answer.get('phone') != phone
            or not customer_auth.is_cognito_subject(str(answer.get('customerId') or ''))):
        raise ValueError('CUSTOMER_IDENTITY_NOT_READY')
    subject = answer['customerId']
    if contact.get('checkoutCustomerId') not in (None, '', subject):
        raise ValueError('CUSTOMER_IDENTITY_CONFLICT')
    now = int(time.time())
    result = table.update_item(
        Key=contact_key.key(contact_id),
        UpdateExpression=('SET checkoutCustomerId=:sub, identityProvisionedAt=:now, '
                          'identityProvisionedBy=:actor, identityProvisionRequestId=:request, '
                          'identityProvisionSource=:source, updatedAt=:now'),
        ConditionExpression=('attribute_exists(id) AND phone=:phone '
            'AND (attribute_not_exists(deletedAt) OR attribute_type(deletedAt,:null)) '
            'AND (attribute_not_exists(isDeleted) OR isDeleted=:false) '
            'AND attribute_not_exists(mergedIntoContactId) '
            'AND (attribute_not_exists(checkoutCustomerId) OR checkoutCustomerId=:empty '
            'OR checkoutCustomerId=:sub)'),
        ExpressionAttributeValues={':sub': subject, ':now': now, ':actor': actor,
            ':request': request_id, ':source': 'STAFF_WORKSPACE', ':phone': phone,
            ':empty': '', ':false': False, ':null': 'NULL'}, ReturnValues='ALL_NEW')
    linked = result.get('Attributes') or {}
    if linked.get('checkoutCustomerId') != subject:
        raise ValueError('CUSTOMER_IDENTITY_NOT_READY')
    log_event(logger, 'staff_customer_identity_ready', contactId=contact_id, requestId=request_id)
    return linked


def _complete_customer_identity(contact_id: str, request_id: str, origin: str,
                                actor: str, *, success_status: int = 200) -> Dict[str, Any]:
    """Retry the same retained contact safely; never create a duplicate after partial failure."""
    contact = dynamodb.Table(CONTACTS_TABLE).get_item(
        Key=contact_key.key(contact_id), ConsistentRead=True).get('Item') or {}
    if not contact:
        return cors_response(404, {'error': 'Contact not found'}, origin)
    phone = str(contact.get('phone') or '')
    normalized, error = _e164_or_error(phone)
    if error or normalized != phone:
        return cors_response(409, {'error': 'Customer needs a valid international phone number',
                                  'errorCode': 'CUSTOMER_IDENTITY_PHONE_REQUIRED'}, origin)
    duplicate = _check_duplicate(phone, None, exclude_id=contact_id)
    if duplicate:
        return cors_response(409, {'error': 'Phone identity needs review',
                                  'errorCode': 'CUSTOMER_IDENTITY_CONFLICT'}, origin)
    try:
        linked = _provision_customer_login(phone, request_id, contact_id=contact_id, actor=actor)
    except Exception as exc:
        code = ('CUSTOMER_IDENTITY_CONFLICT' if isinstance(exc, ValueError)
                and str(exc) == 'CUSTOMER_IDENTITY_CONFLICT' else 'CUSTOMER_IDENTITY_NOT_READY')
        log_event(logger, 'staff_customer_identity_incomplete', level='warning',
                  contactId=contact_id, error=type(exc).__name__, requestId=request_id)
        return cors_response(409 if code.endswith('CONFLICT') else 503, {
            'error': 'Contact saved, but customer account setup is incomplete. Retry setup for this contact; do not create another record.',
            'errorCode': code, 'contactId': contact_id, 'contactCreated': True,
            'retryAction': 'provision_customer_identity'}, origin)
    return cors_response(success_status, _from_dynamo(linked), origin)


def _validate_phone(phone: str) -> bool:
    pattern = r'^[\+]?[(]?[0-9]{1,4}[)]?[-\s\.]?[(]?[0-9]{1,4}[)]?[-\s\.]?[0-9]{1,9}[-\s\.]?[0-9]{0,9}$'
    return bool(re.match(pattern, phone.replace(' ', '')))


def _validate_email(email: str) -> bool:
    pattern = r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
    return bool(re.match(pattern, email))


def _duplicate_owner_row(
    phone: Optional[str],
    email: Optional[str],
    exclude_id: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Resolve the canonical row that currently owns a conflicting strong identity.

    Normal Customers list/search deliberately hides archived rows, while archived rows keep their
    phone/email ownership. A create conflict therefore cannot be resolved reliably by asking the
    normal search endpoint to rediscover the row. Prefer the strongly-consistent identity-claims
    registry, then fall back to the Contacts GSIs/scan for older rows whose claims are still being
    reconciled. This helper is used only on a 409 path, never on the hot list/search path.
    """
    table = dynamodb.Table(CONTACTS_TABLE)

    def usable(row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        if not row or row.get('deletedAt') is not None:
            return None
        merge_state = str(row.get('mergeState') or '').strip().lower()
        if merge_state == MERGE_COMPLETE:
            target_id = str(row.get('mergedIntoContactId') or '').strip()
            if not target_id or target_id == exclude_id:
                return None
            row = table.get_item(
                Key=contact_key.key(target_id), ConsistentRead=True).get('Item') or {}
            if (
                not row
                or row.get('deletedAt') is not None
                or str(row.get('mergeState') or '').strip().lower() == MERGE_COMPLETE
            ):
                return None
        row_id = contact_key.resolve(row)
        if exclude_id and row_id == exclude_id:
            return None
        return row

    claims_table = dynamodb.Table(identity_claims.TABLE_NAME)
    for kind, value in (('PHONE', phone), ('EMAIL', email)):
        if not value:
            continue
        try:
            owner_id = identity_claims.owner(claims_table, kind, value)
            if owner_id and owner_id != exclude_id:
                row = usable(table.get_item(
                    Key=contact_key.key(owner_id), ConsistentRead=True).get('Item') or {})
                if row:
                    return row
        except Exception as exc:  # a rare 409 path may still use the legacy indexes below
            logger.warning(json.dumps({
                'event': 'contact_duplicate_owner_claim_lookup_failed',
                'identityType': kind,
                'error': type(exc).__name__,
            }))

    for index_name, field_name, value in (
        ('phone-index', 'phone', phone),
        ('email-index', 'email', email.lower() if email else None),
    ):
        if not value:
            continue
        try:
            response = table.query(
                IndexName=index_name,
                KeyConditionExpression=f'{field_name} = :value',
                ExpressionAttributeValues={':value': value},
                Limit=5,
            )
        except Exception:
            continue
        for item in response.get('Items', []):
            row = usable(item)
            if row:
                return row

    # Last-resort compatibility path for a legacy table/index mismatch. This is intentionally
    # bounded to the conflict path and preserves the same identity filter as duplicate detection.
    scan_kwargs: Dict[str, Any] = {'FilterExpression': _identity_contact_filter()}
    while True:
        response = table.scan(**scan_kwargs)
        for item in response.get('Items', []):
            row = usable(item)
            if not row:
                continue
            if phone and row.get('phone') == phone:
                return row
            if email and str(row.get('email') or '').strip().lower() == email.strip().lower():
                return row
        if 'LastEvaluatedKey' not in response:
            break
        scan_kwargs['ExclusiveStartKey'] = response['LastEvaluatedKey']
    return None


def _duplicate_conflict_payload(
    phone: Optional[str],
    email: Optional[str],
    error: str,
    exclude_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Return a PII-safe duplicate refusal that still lets authenticated staff resolve the row."""
    payload: Dict[str, Any] = {
        'error': error,
        'errorCode': 'CONTACT_ALREADY_EXISTS',
    }
    try:
        existing = _duplicate_owner_row(phone, email, exclude_id=exclude_id)
    except Exception as exc:
        logger.warning(json.dumps({
            'event': 'contact_duplicate_owner_resolution_failed',
            'error': type(exc).__name__,
        }))
        existing = None
    if existing:
        existing_id = contact_key.resolve(existing)
        if existing_id:
            payload['existingContactId'] = existing_id
            payload['existingArchived'] = (
                existing.get(ARCHIVED_AT_ATTRIBUTE) is not None
            )
    else:
        # A claimed phone without a usable ContactsTable owner is NOT an existing customer
        # that staff can select. This is a data-reconciliation failure, not permission to
        # release the claim or invent a new ID. Return a distinct, PII-safe refusal.
        #
        # An inbound, outbound, F001 or registration writer may have claimed an identity
        # before its conditional contact put, so this check must remain read-only/fail-closed.
        # The registry may also intentionally retain a deleted customer identity.
        try:
            claims_table = dynamodb.Table(identity_claims.TABLE_NAME)
            contacts_table = dynamodb.Table(CONTACTS_TABLE)
            for kind, value in (('PHONE', phone), ('EMAIL', email)):
                if not value:
                    continue
                owner_id = identity_claims.owner(claims_table, kind, value)
                if not owner_id or owner_id == exclude_id:
                    continue
                row = contacts_table.get_item(
                    Key=contact_key.key(owner_id), ConsistentRead=True).get('Item') or {}
                unusable = (
                    not row or row.get('deletedAt') is not None
                    or bool(row.get('isDeleted'))
                    or str(row.get('mergeState') or '').strip().lower() == MERGE_COMPLETE
                )
                if unusable:
                    payload['errorCode'] = 'CONTACT_IDENTITY_RECONCILIATION_REQUIRED'
                    payload['error'] = (
                        'This identity is reserved but its customer record is unavailable. '
                        'Ask an administrator to reconcile ownership before creating a customer.'
                    )
                    payload['reconciliationRequired'] = True
                    payload['identityType'] = kind
                    logger.warning(json.dumps({
                        'event': 'contact_identity_reconciliation_required',
                        'identityType': kind,
                    }))
                    break
        except Exception as exc:
            # No read access is NOT proof that a claim is orphaned. Keep the safe 409.
            logger.warning(json.dumps({
                'event': 'contact_identity_reconciliation_check_failed',
                'error': type(exc).__name__,
            }))
    return payload


def _check_duplicate(phone: Optional[str], email: Optional[str], exclude_id: Optional[str] = None) -> Optional[str]:
    """Server-side duplicate detection by phone or email.
    Uses GSIs on phone and email for efficient O(1) lookups.
    """
    if not phone and not email:
        return None
    table = dynamodb.Table(CONTACTS_TABLE)
    
    # Check phone duplicate using GSI
    if phone:
        try:
            resp = table.query(
                IndexName='phone-index',
                KeyConditionExpression='phone = :ph',
                ExpressionAttributeValues={':ph': phone},
                Limit=5,
            )
            for item in resp.get('Items', []):
                item_id = item.get('id') or item.get('contactId')
                if exclude_id and item_id == exclude_id:
                    continue
                if item.get('deletedAt') is not None:
                    continue
                if str(item.get('mergeState') or '').strip().lower() == MERGE_COMPLETE:
                    continue
                return "A contact with this phone number already exists"
        except Exception as e:
            # GSI may not exist yet — fall through to scan
            logger.warning(f"Phone GSI query failed, falling back to scan: {e}")
            return _check_duplicate_scan(phone, email, exclude_id)
    
    # Check email duplicate using GSI
    if email:
        try:
            resp = table.query(
                IndexName='email-index',
                KeyConditionExpression='email = :em',
                ExpressionAttributeValues={':em': email.lower()},
                Limit=5,
            )
            for item in resp.get('Items', []):
                item_id = item.get('id') or item.get('contactId')
                if exclude_id and item_id == exclude_id:
                    continue
                if item.get('deletedAt') is not None:
                    continue
                if str(item.get('mergeState') or '').strip().lower() == MERGE_COMPLETE:
                    continue
                return "A contact with this email address already exists"
        except Exception as e:
            logger.warning(f"Email GSI query failed, falling back to scan: {e}")
            return _check_duplicate_scan(phone, email, exclude_id)
    
    return None


def _check_duplicate_scan(phone: Optional[str], email: Optional[str], exclude_id: Optional[str] = None) -> Optional[str]:
    """Fallback duplicate detection using scan (for when GSIs are not available)."""
    if not phone and not email:
        return None
    table = dynamodb.Table(CONTACTS_TABLE)
    filt = _identity_contact_filter()
    scan_kwargs: Dict[str, Any] = {
        'FilterExpression': filt,
        'ProjectionExpression': '#id, #cid, #ph, #em, #ms',
        'ExpressionAttributeNames': {
            '#id': 'id', '#cid': 'contactId', '#ph': 'phone', '#em': 'email',
            '#ms': 'mergeState',
        },
    }
    all_items: List[Dict] = []
    while True:
        resp = table.scan(**scan_kwargs)
        all_items.extend(resp.get('Items', []))
        if 'LastEvaluatedKey' not in resp:
            break
        scan_kwargs['ExclusiveStartKey'] = resp['LastEvaluatedKey']
    for item in all_items:
        item_id = item.get('id') or item.get('contactId')
        if exclude_id and item_id == exclude_id:
            continue
        if str(item.get('mergeState') or '').strip().lower() == MERGE_COMPLETE:
            continue
        if phone and item.get('phone') == phone:
            return "A contact with this phone number already exists"
        if email and item.get('email', '').lower() == email.lower():
            return "A contact with this email address already exists"
    return None


def _matches(item: Dict[str, Any], query: str) -> bool:
    name = str(item.get('name', '')).lower()
    phone = str(item.get('phone', '')).lower()
    email = str(item.get('email', '')).lower()
    bsuid = str(item.get('bsuid', '')).lower()
    username = str(item.get('username', '')).lower()
    contact_book_name = str(item.get('contactBookName', '')).lower()
    customer_display_id = customer_uuid.display_code(item).lower()
    tags = [str(t).lower() for t in (item.get('tags') or [])]
    clean_q = query.lstrip('+')
    clean_p = phone.lstrip('+')
    return (query in name or query in phone or query in email or clean_q in clean_p
            or query in customer_display_id
            or query in bsuid or query in username or query in contact_book_name
            or any(query in t for t in tags))



def _to_dynamo(item: Dict[str, Any]) -> Dict[str, Any]:
    return {k: (Decimal(str(v)) if isinstance(v, (int, float)) and not isinstance(v, bool) else v)
            for k, v in item.items() if v is not None}


def _from_dynamo(item: Dict[str, Any]) -> Dict[str, Any]:
    result = {k: (int(v) if isinstance(v, Decimal) and v % 1 == 0 else float(v) if isinstance(v, Decimal) else v)
            for k, v in item.items()}
    result['customerDisplayId'] = customer_uuid.display_code(item)
    # Purpose-specific, ledger-derived UI summary consumed by Broadcast audience eligibility.
    # Legacy optInWhatsApp / allowlistWhatsApp booleans remain on old rows for compatibility
    # but are never the authority for WhatsApp marketing.
    result['whatsappMarketingConsent'] = consent_evidence.current_state(
        item, 'WHATSAPP', now=int(time.time()), purpose=consent_evidence.MARKETING)
    return result
