"""
Bulk Worker Lambda Function
Purpose: Process bulk messaging jobs from SQS queue
Reads recipients from BulkRecipientsTable and sends approved WhatsApp templates
"""
import os
import json
import logging
import time
import uuid
import boto3
from typing import Dict, Any, Optional

from lambda_utils.response import cors_response, cors_headers, options_response, extract_origin
from lambda_utils.middleware import require_auth
from lambda_utils.privacy import mask_phone
from lambda_utils.rate_limit import check_rate_limit
from lambda_utils import bulk_jobs

from lambda_utils.logging import get_logger

logger = get_logger(__name__)

dynamodb = boto3.resource('dynamodb', region_name=os.environ.get('AWS_REGION', 'us-east-1'))
outcome_client = boto3.client('dynamodb', region_name=os.environ.get('AWS_REGION', 'us-east-1'))
claim_client = outcome_client
sqs = boto3.client('sqs', region_name=os.environ.get('AWS_REGION', 'us-east-1'))
secrets_client = boto3.client('secretsmanager', region_name=os.environ.get('AWS_REGION', 'us-east-1'))

BULK_JOBS_TABLE = os.environ.get('BULK_JOBS_TABLE', 'stack-wecare-digital-BulkJobsTable')
BULK_RECIPIENTS_TABLE = os.environ.get('BULK_RECIPIENTS_TABLE', 'stack-wecare-digital-BulkRecipientsTable')
CONTACTS_TABLE = os.environ.get('CONTACTS_TABLE', 'stack-wecare-digital-ContactsTable')
OUTBOUND_TABLE = os.environ.get('OUTBOUND_TABLE', 'stack-wecare-digital-WhatsAppOutboundTable')
SEND_MODE = os.environ.get('SEND_MODE', 'LIVE')
# Fail-closed dispatch gate: nothing is claimed or sent unless an owner explicitly sets
# BULK_DISPATCH_APPROVED=true. Unset or any other value keeps dispatch off.
BULK_DISPATCH_APPROVED = os.environ.get('BULK_DISPATCH_APPROVED', '').strip().lower() == 'true'
DEFAULT_PHONE_NUMBER_ID = os.environ.get('DEFAULT_PHONE_NUMBER_ID', 'phone-number-id-waba1-direct-1016149501586345')
RATE_LIMIT_PER_SECOND = int(os.environ.get('RATE_LIMIT_PER_SECOND', '80'))

# Direct API phone ID to Meta phone ID mapping
DIRECT_API_META_PHONE_MAP = bulk_jobs.SENDER_META_PHONE
from lambda_utils.meta_version import META_API_VERSION  # one source; validated at import
_direct_api_cache = {}

# CORS headers provided by lambda_utils.response.cors_headers(origin)

# Module-level origin for CORS (set per-invocation in handler)
origin = ''


def handler(event, context):
    """Process SQS messages for bulk sending."""
    request_id = context.aws_request_id if context else 'local'
    global origin
    origin = extract_origin(event)
    logger.info(f'[{request_id}] Bulk worker invoked')

    # Handle API Gateway HTTP requests (status check)
    if 'requestContext' in event and 'http' in event.get('requestContext', {}):
        # GET /bulk/worker was public with no handler check. It only reports
        # status, but SEND_MODE is operational detail that should not be readable
        # anonymously. SQS-driven and direct invokes carry no API Gateway context,
        # so require_auth passes them through and only the public route is gated.
        auth_failure = require_auth(event)
        if auth_failure is not None:
            return auth_failure
        return _response(200, {'status': 'bulk-worker-active', 'sendMode': SEND_MODE})

    # Handle SQS event
    records = event.get('Records', [])
    if not records:
        # Direct invocation with job details
        body = event if isinstance(event, dict) else json.loads(event)
        return _process_job(body, request_id)

    # The live mapping does not enable ReportBatchItemFailures. Raise on a failed
    # record so SQS retries/redrives the batch; an HTTP-shaped error would ACK it.
    # Recipient claims make successful chunks safe to replay. Never re-send rows
    # in the uncertain 'sending' state automatically.
    results = []
    for record in records:
        body = json.loads(record.get('body', '{}'))
        if not isinstance(body, dict) or not body.get('jobId'):
            raise ValueError('Invalid bulk queue record')
        result = _process_job(body, request_id)
        if result.get('error'):
            raise RuntimeError('Bulk queue record could not be processed')
        results.append(result)
    return {'processed': len(results), 'results': results}


def _process_job(body: Dict, request_id: str) -> Dict:
    """Send one SQS chunk of a bulk job.

    Only the recipients this message names are touched (a message without a
    recipient list, such as a DLQ replay of an old message, falls back to the job's
    pending rows). Every row is claimed `pending -> sending` before the send, so a
    redelivered or duplicated chunk, or a resume, never sends twice.
    """
    job_id = body.get('jobId')
    if not job_id:
        return {'error': 'jobId required'}

    jobs_table = dynamodb.Table(BULK_JOBS_TABLE)
    recipients_table = dynamodb.Table(BULK_RECIPIENTS_TABLE)
    contacts_table = dynamodb.Table(CONTACTS_TABLE)

    job = jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True).get('Item')
    if not job:
        return {'error': f'Job {job_id} not found'}
    status = bulk_jobs.norm(job.get('status'))
    if status not in bulk_jobs.JOB_RUNNABLE:
        return {'jobId': job_id, 'status': 'skipped', 'reason': f'job is {status or "unknown"}'}
    # Queue messages select rows, not content, channel, sender or template.
    channel = str(job.get('channel') or '').upper()
    template_name = str(job.get('templateName') or '').strip()
    template_params = job.get('templateParams') or []
    content = job.get('content') or ''
    phone_number_id = job.get('phoneNumberId') or DEFAULT_PHONE_NUMBER_ID
    if channel != 'WHATSAPP' or not template_name or content or not isinstance(template_params, list):
        return {'error': 'Bulk job is not an approved-template job'}
    if SEND_MODE != 'LIVE' or not BULK_DISPATCH_APPROVED:
        return {'error': 'Bulk delivery disabled; no recipients claimed'}
    ids = bulk_jobs.chunk_recipient_ids(job_id, body)
    if status == bulk_jobs.JOB_PENDING and not bulk_jobs.mark_job(
            jobs_table, job_id, bulk_jobs.JOB_IN_PROGRESS, int(time.time()), bulk_jobs.JOB_RUNNABLE):
        return {'jobId': job_id, 'status': 'skipped', 'reason': 'job left the runnable state'}

    if ids is None:
        ids = [r['id'] for r in bulk_jobs.query_job_recipients(recipients_table, job_id)
               if bulk_jobs.norm(r.get('status')) == bulk_jobs.R_PENDING]

    sent = failed = skipped = 0
    halted = ''
    latest = job
    for rid in ids:
        current = bulk_jobs.norm(jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True).get('Item', {}).get('status'))
        if current not in bulk_jobs.JOB_RUNNABLE:
            halted = current
            break
        # A denied/unavailable limiter must not strand a recipient claim.
        for _retry in range(3):
            if check_rate_limit('whatsapp', phone_number_id, max_per_second=RATE_LIMIT_PER_SECOND,
                                fail_closed=True):
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("Bulk rate limit unavailable or exhausted")
        row = bulk_jobs.claim_recipient(claim_client, BULK_JOBS_TABLE, recipients_table,
                                        job_id, rid, int(time.time()))
        if row is None:
            latest = jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True).get('Item', {})
            current = bulk_jobs.norm(latest.get('status'))
            if current not in bulk_jobs.JOB_RUNNABLE:
                halted = current
                break
            skipped += 1  # already sent, failed, cancelled or claimed by another delivery
            continue
        contact_id = row.get('contactId')
        try:
            contact = contacts_table.get_item(Key={'id': contact_id}).get('Item', {}) if contact_id else {}
            phone = contact.get('phone', '')
            if not phone:
                raise ValueError('No phone number')
            _send_whatsapp(phone, phone_number_id, template_name, template_params, content, contact_id, request_id)
            ok, error = True, ''
        except DeliveryUncertain:
            logger.error("Bulk delivery uncertain; recipient requires reconciliation")
            raise
        except Exception as e:
            logger.error("Bulk delivery failed: %s", type(e).__name__)
            ok, error = False, str(e)
        now = int(time.time())
        bulk_jobs.record_outcome(outcome_client, BULK_JOBS_TABLE, BULK_RECIPIENTS_TABLE,
                                 job_id, rid, ok, now, error)
        latest = jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True).get('Item', {})
        sent, failed = sent + ok, failed + (not ok)
        time.sleep(1.0 / RATE_LIMIT_PER_SECOND)

    final = bulk_jobs.norm(latest.get('status')) or status
    if not halted and bulk_jobs.is_finished(latest) and bulk_jobs.mark_job(
            jobs_table, job_id, bulk_jobs.JOB_COMPLETED, int(time.time()), bulk_jobs.JOB_RUNNABLE):
        final = bulk_jobs.JOB_COMPLETED
    result = {'jobId': job_id, 'status': halted or final, 'sent': sent, 'failed': failed, 'skipped': skipped}
    logger.info(json.dumps({'event': 'bulk_chunk_processed', 'chunkIndex': body.get('chunkIndex'), **result}))
    return result


class DeliveryUncertain(RuntimeError):
    """Provider acceptance is unknown; never retry the send automatically."""


def _send_whatsapp(phone: str, phone_number_id: str, template_name: str,
                   template_params: list, content: str, contact_id: str, request_id: str):
    """Send WhatsApp message via Direct Meta API."""
    import hmac as _hmac, hashlib as _hashlib, urllib.request, urllib.error

    formatted_phone = phone.replace('+', '').replace(' ', '').replace('-', '')
    if not formatted_phone.startswith('91') and len(formatted_phone) == 10:
        formatted_phone = '91' + formatted_phone

    if not template_name or content:
        raise ValueError("Approved WhatsApp template required")
    message_payload = {
        'type': 'template',
        'template': {'name': template_name, 'language': {'code': 'en'},
                     'components': [{'type': 'body', 'parameters': [{'type': 'text', 'text': p}
                                     for p in template_params]}] if template_params else []}
    }

    meta_payload = json.dumps({
        'messaging_product': 'whatsapp',
        'to': formatted_phone,
        **message_payload
    })

    meta_phone_id = DIRECT_API_META_PHONE_MAP.get(phone_number_id) or (
        phone_number_id if phone_number_id in DIRECT_API_META_PHONE_MAP.values() else '')
    if not meta_phone_id:
        raise ValueError("Unknown WhatsApp sender")

    if 'token' not in _direct_api_cache:
        resp = secrets_client.get_secret_value(SecretId='wecare/meta-system-user-token')
        data = json.loads(resp['SecretString'])
        _direct_api_cache['token'] = (data.get('access_token') or '').strip()
        _direct_api_cache['app_secret'] = (data.get('app_secret') or '').strip()
        _direct_api_cache['token2'] = (data.get('access_token_waba2') or data.get('access_token') or '').strip()
        _direct_api_cache['app_secret2'] = (data.get('app_secret_waba2') or data.get('app_secret') or '').strip()

    waba2 = meta_phone_id == DIRECT_API_META_PHONE_MAP['phone-number-id-waba-t-direct-1055232054343117']
    token = _direct_api_cache['token2'] if waba2 else _direct_api_cache['token']
    app_secret = _direct_api_cache['app_secret2'] if waba2 else _direct_api_cache['app_secret']
    if not token:
        raise ValueError("No configured token for the approved sender")

    url = f"https://graph.facebook.com/{META_API_VERSION}/{meta_phone_id}/messages"
    if app_secret:
        proof = _hmac.new(app_secret.encode(), token.encode(), _hashlib.sha256).hexdigest()
        url = f"{url}?appsecret_proof={proof}"

    req = urllib.request.Request(url, data=meta_payload.encode('utf-8'), headers={
        'Authorization': f'Bearer {token}',
        'Content-Type': 'application/json'
    }, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            result = json.loads(r.read().decode())
        messages = result.get('messages') if isinstance(result, dict) else None
        msg_id = (messages[0].get('id') if isinstance(messages, list) and messages
                  and isinstance(messages[0], dict) else '')
        if not msg_id:
            raise DeliveryUncertain("Provider did not return a message id")
    except urllib.error.HTTPError as exc:
        if exc.code >= 500 or exc.code == 408:
            raise DeliveryUncertain("Provider response did not prove non-delivery") from None
        raise ValueError(f"Provider rejected request ({exc.code})") from None
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, UnicodeError):
        raise DeliveryUncertain("Provider request outcome unknown") from None
    logger.info(f'[{request_id}] Sent to {mask_phone(formatted_phone or "")}: {msg_id}')


def _response(status_code: int, body: Dict, resp_origin: str = '') -> Dict[str, Any]:
    return {'statusCode': status_code, 'headers': cors_headers(resp_origin or origin), 'body': json.dumps(body, default=str)}
