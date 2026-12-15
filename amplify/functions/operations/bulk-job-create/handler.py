"""
Bulk Job Create Lambda Function

Purpose: Create and manage bulk messaging jobs
Supports: immediate approved WhatsApp template jobs
"""

import os
import json
import uuid
import time
import logging
import boto3
from typing import Dict, Any, List
from decimal import Decimal

# Configure logging
from lambda_utils.logging import get_logger
from lambda_utils.response import cors_response, cors_headers, options_response, extract_origin
from lambda_utils import contact_key, contact_store, direct_send, template_status
from lambda_utils import bulk_jobs
from lambda_utils.identity import consent
from lambda_utils.meta_client import MetaGraphClient

logger = get_logger(__name__)

# AWS clients
dynamodb = boto3.resource('dynamodb', region_name=os.environ.get('AWS_REGION', 'us-east-1'))
sqs = boto3.client('sqs', region_name=os.environ.get('AWS_REGION', 'us-east-1'))

# Environment variables
BULK_JOBS_TABLE = os.environ.get('BULK_JOBS_TABLE', 'stack-wecare-digital-BulkJobsTable')
BULK_RECIPIENTS_TABLE = os.environ.get('BULK_RECIPIENTS_TABLE', 'stack-wecare-digital-BulkRecipientsTable')
BULK_QUEUE_URL = os.environ.get('BULK_QUEUE_URL', '')
CHUNK_SIZE = bulk_jobs.CHUNK_SIZE  # recipients per SQS message; the worker derives row ids from it
# Same default sender as bulk-worker.
DEFAULT_PHONE_NUMBER_ID = os.environ.get('DEFAULT_PHONE_NUMBER_ID', 'phone-number-id-waba1-direct-1016149501586345')
# bulk-worker sends every template with language code 'en'.
TEMPLATE_LANGUAGE = 'en'
# Consent purpose per Meta template category, as outbound-whatsapp maps it.
_CATEGORY_PURPOSE = {
    'MARKETING': consent.MARKETING,
    'UTILITY': consent.TRANSACTIONAL,
    'AUTHENTICATION': consent.SERVICE,
}

_meta_client = None


class TemplateUnverifiable(RuntimeError):
    """Meta could not be read, so the template's approval is unknown."""


# Module-level origin for CORS (set per-invocation in handler)
origin = ''


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    """Handle bulk job creation and listing."""
    request_id = context.aws_request_id if context else 'local'
    global origin
    origin = extract_origin(event)

    from lambda_utils.middleware import require_auth
    _auth = require_auth(event, required_role='Admin')
    if _auth is not None:
        return _auth

    # Handle both HTTP API v2 and REST API event formats
    http_method = (
        event.get('requestContext', {}).get('http', {}).get('method') or
        event.get('httpMethod') or
        'GET'
    )
    path_params = event.get('pathParameters') or {}
    query_params = event.get('queryStringParameters') or {}
    
    logger.info(json.dumps({
        'event': 'bulk_job_handler',
        'method': http_method,
        'path_params': path_params,
        'requestId': request_id
    }))
    
    try:
        # GET /bulk/jobs - List jobs
        if http_method == 'GET' and not path_params.get('jobId'):
            return _list_jobs(query_params, request_id)
        
        # GET /bulk/jobs/{jobId} - Get single job
        if http_method == 'GET' and path_params.get('jobId'):
            return _get_job(path_params['jobId'], request_id)
        
        # POST /bulk/jobs - Create job
        if http_method == 'POST':
            body = json.loads(event.get('body', '{}'))
            return _create_job(body, request_id, _actor(event))
        
        return _response(405, {'error': 'Method not allowed'})
        
    except json.JSONDecodeError:
        return _response(400, {'error': 'Invalid JSON in request body'})
    except Exception as e:
        logger.error(json.dumps({
            'event': 'bulk_job_error',
            'error': str(e),
            'requestId': request_id
        }))
        return _response(500, {'error': 'Internal server error'})


def _list_jobs(params: Dict, request_id: str) -> Dict[str, Any]:
    """List bulk jobs with optional filters."""
    try:
        table = dynamodb.Table(BULK_JOBS_TABLE)
        
        scan_kwargs = {}
        filter_expressions = []
        
        from boto3.dynamodb.conditions import Attr
        
        if params.get('channel'):
            filter_expressions.append(Attr('channel').eq(params['channel'].upper()))
        if params.get('status'):
            filter_expressions.append(Attr('status').eq(params['status'].lower()))
        if params.get('createdBy'):
            filter_expressions.append(Attr('createdBy').eq(params['createdBy']))
        
        if filter_expressions:
            combined = filter_expressions[0]
            for expr in filter_expressions[1:]:
                combined = combined & expr
            scan_kwargs['FilterExpression'] = combined
        
        result = table.scan(**scan_kwargs)
        jobs = result.get('Items', [])
        # Paginate through all results
        while 'LastEvaluatedKey' in result:
            scan_kwargs['ExclusiveStartKey'] = result['LastEvaluatedKey']
            result = table.scan(**scan_kwargs)
            jobs.extend(result.get('Items', []))
        
        # Sort by createdAt descending
        jobs.sort(key=lambda x: float(x.get('createdAt', 0)), reverse=True)
        
        return _response(200, {
            'jobs': [_normalize_job(j) for j in jobs],
            'count': len(jobs)
        })
        
    except Exception as e:
        logger.error(f"List jobs error: {str(e)}")
        return _response(500, {'error': 'Internal server error'})


def _get_job(job_id: str, request_id: str) -> Dict[str, Any]:
    """Get a single bulk job with recipient stats."""
    try:
        table = dynamodb.Table(BULK_JOBS_TABLE)
        result = table.get_item(Key={'id': job_id})
        job = result.get('Item')
        
        if job:
            # Get recipient stats
            stats = _get_recipient_stats(job_id)
            job_data = _normalize_job(job)
            job_data.update(stats)
            return _response(200, {'job': job_data})
        
        return _response(404, {'error': 'Job not found'})
        
    except Exception as e:
        logger.error(f"Get job error: {str(e)}")
        return _response(500, {'error': 'Internal server error'})


def _create_job(body: Dict, request_id: str, created_by: str) -> Dict[str, Any]:
    """Create a new bulk job. `created_by` comes from the verified token, never the body."""
    if not isinstance(body, dict):
        return _response(400, {'error': 'JSON object required'})
    # ScheduledMessagesTable has a dispatcher; BulkJobsTable does not. Never create
    # an apparently successful bulk job that will remain scheduled forever.
    if body.get('scheduledAt') is not None:
        return _response(400, {'error': 'Scheduled bulk jobs are not supported. Use the scheduled message feature.'})
    channel = str(body.get('channel', 'WHATSAPP')).upper()
    recipients = body.get('recipients', [])
    content = body.get('content', '')
    template_name = str(body.get('templateName') or '').strip()
    template_params = body.get('templateParams', [])
    phone_number_id = body.get('phoneNumberId') or DEFAULT_PHONE_NUMBER_ID
    
    if not recipients or not isinstance(recipients, list):
        return _response(400, {'error': 'recipients array is required'})
    
    # Approved WhatsApp templates only. SMS and EMAIL bulk jobs carry free text.
    if channel != 'WHATSAPP':
        return _response(400, {'error': 'Bulk jobs send approved WhatsApp templates only'})

    if content or not template_name:
        return _response(400, {'error': 'templateName is required; free-text content is not accepted'})
    if not isinstance(template_params, list) or any(not isinstance(value, str) for value in template_params):
        return _response(400, {'error': 'templateParams must be an array of strings'})
    
    waba_id = _sender_waba(phone_number_id)
    if not waba_id:
        return _response(400, {'error': 'phoneNumberId is not a known WhatsApp sender'})
    try:
        template = _approved_template(template_name, waba_id)
    except TemplateUnverifiable:
        return _response(503, {'error': 'Template approval could not be verified. Nothing was created.'})
    if not template:
        return _response(400, {'error': f"Template '{template_name}' ({TEMPLATE_LANGUAGE}) is not "
                                        'APPROVED for this sender'})

    purpose = _CATEGORY_PURPOSE.get(template['category'], consent.MARKETING)
    recipients, dropped = _eligible_recipients(recipients, channel, purpose)
    if not recipients:
        return _response(400, {'error': 'No eligible recipients', **dropped})
    
    if not BULK_QUEUE_URL:
        return _response(503, {'error': 'Bulk queue is not configured. Nothing was created.'})

    # Generate job ID
    job_id = str(uuid.uuid4())
    now = int(time.time())
    
    # Create job record
    job = {
        'id': job_id,
        'jobId': job_id,
        'channel': channel,
        'totalRecipients': len(recipients),
        'sentCount': 0,
        'failedCount': 0,
        'status': 'pending',
        'content': content,
        'templateName': template_name,
        'templateCategory': template['category'],
        'templateLanguage': TEMPLATE_LANGUAGE,
        'templateParams': template_params,
        'phoneNumberId': phone_number_id,
        'createdBy': created_by,
        'createdAt': Decimal(str(now)),
        'updatedAt': Decimal(str(now)),
    }
    
    # Store job
    jobs_table = dynamodb.Table(BULK_JOBS_TABLE)
    jobs_table.put_item(Item=job)
    
    # Store recipients
    try:
        _store_recipients(job_id, recipients)
    except Exception:
        jobs_table.update_item(
            Key={'id': job_id},
            UpdateExpression='SET #status = :status, updatedAt = :now',
            ExpressionAttributeNames={'#status': 'status'},
            ExpressionAttributeValues={':status': bulk_jobs.JOB_FAILED, ':now': Decimal(str(int(time.time())))},
        )
        return _response(500, {'error': 'Recipients could not be stored. Nothing was sent.', 'jobId': job_id})
    
    # Queue failures must preserve the original job as the recovery handle.
    try:
        _enqueue_job(job_id, channel, content, template_name, template_params,
                     phone_number_id, recipients)
    except Exception:
        logger.exception("Bulk create enqueue incomplete")
        bulk_jobs.mark_job(jobs_table, job_id, bulk_jobs.JOB_PAUSED, int(time.time()),
                           bulk_jobs.JOB_RUNNABLE)
        state = jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True).get('Item', {})
        return _response(503, {'error': 'Queueing incomplete. Reload the existing job; resume if paused.',
                               'jobId': job_id, 'status': state.get('status', 'unknown')})
    state = jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True).get('Item', {})
    job['status'] = state.get('status', 'unknown')

    logger.info(json.dumps({
        'event': 'bulk_job_created',
        'jobId': job_id,
        'channel': channel,
        'totalRecipients': len(recipients),
        **dropped,
        'scheduled': False,
        'createdBy': created_by,
        'requestId': request_id
    }))
    
    return _response(201, {
        'jobId': job_id,
        'status': job['status'],
        'totalRecipients': len(recipients),
        **dropped,
        'message': 'Job created successfully'
    })


def _actor(event: Dict[str, Any]) -> str:
    """The caller's username (else Cognito sub) from the verified token; 'internal' without one."""
    auth = event.get('_auth') or {}
    return str(auth.get('username') or (auth.get('attributes') or {}).get('sub') or 'internal')


def _sender_waba(phone_number_id: str) -> str:
    """The WABA that owns our sender id, or '' when it cannot be resolved. Never guesses."""
    value = str(phone_number_id or '').strip()
    if value not in bulk_jobs.SENDER_META_PHONE and value not in bulk_jobs.SENDER_META_PHONE.values():
        return ''  # the worker would fail every recipient of a job with any other sender id
    meta_phone_id = value.rsplit('-direct-', 1)[-1] if '-direct-' in value else value
    return direct_send.waba_for_meta_phone(meta_phone_id) if meta_phone_id.isdigit() else ''


def _approved_template(template_name: str, waba_id: str) -> Dict[str, str]:
    """{'category'} of the WABA's APPROVED template in TEMPLATE_LANGUAGE, or {} when there is none.

    Raises TemplateUnverifiable when Meta cannot be read: approval is never assumed.
    """
    global _meta_client
    try:
        if _meta_client is None:
            _meta_client = MetaGraphClient()
        result = _meta_client.get(
            f'{waba_id}/message_templates',
            params={'name': template_name, 'fields': 'name,status,category,language', 'limit': 100},
            token_context={'waba_id': waba_id})
    except Exception:  # noqa: BLE001 - e.g. the token secret could not be read
        result = None
    rows = result.get('data') if isinstance(result, dict) else None
    if MetaGraphClient.is_error(result) or not isinstance(rows, list):
        logger.warning(json.dumps({'event': 'bulk_template_read_failed', 'wabaId': waba_id}))
        raise TemplateUnverifiable(template_name)
    for row in rows:
        if (isinstance(row, dict) and row.get('name') == template_name
                and row.get('language') == TEMPLATE_LANGUAGE
                and template_status.is_sendable(row.get('status'))):
            return {'category': str(row.get('category') or '').upper()}
    return {}


def _eligible_recipients(recipients: List[Any], channel: str, purpose: str):
    """Recipients that resolve to a live contact. Returns (kept, dropped counts).

    Opt-in/opt-out removed (owner, 1 Dec 2026): opted-out contacts are kept;
    droppedOptedOut stays in the response and is always 0.
    """
    table = dynamodb.Table(contact_store.table_name())
    kept: List[Dict] = []
    opted_out = unknown = duplicate = 0
    seen = set()
    for recipient in recipients:
        contact_id = str(recipient.get('contactId') or '').strip() if isinstance(recipient, dict) else ''
        contact = contact_store.lookup(table, contact_id=contact_id) if contact_id else None
        if not contact:
            unknown += 1
            continue
        # Opt-in/opt-out removed (owner, 1 Dec 2026): every number is opted in. Opted-out contacts are no longer dropped.
        canonical_id = contact_key.resolve(contact)
        if not canonical_id:
            unknown += 1
            continue
        if canonical_id in seen:
            duplicate += 1
            continue
        seen.add(canonical_id)
        kept.append({**recipient, 'contactId': canonical_id})
    return kept, {'droppedOptedOut': opted_out, 'droppedUnknownContacts': unknown,
                  'droppedDuplicateContacts': duplicate}


def _store_recipients(job_id: str, recipients: List[Dict]) -> None:
    """Store recipient records in DynamoDB."""
    try:
        table = dynamodb.Table(BULK_RECIPIENTS_TABLE)
        now = Decimal(str(int(time.time())))
        
        with table.batch_writer() as batch:
            for idx, recipient in enumerate(recipients):
                item = {
                    'id': bulk_jobs.recipient_id(job_id, idx),
                    'jobId': job_id,
                    'recipientId': bulk_jobs.recipient_id(job_id, idx),
                    'contactId': recipient.get('contactId', ''),
                    'phone': recipient.get('phone', ''),
                    'email': recipient.get('email', ''),
                    'name': recipient.get('name', ''),
                    'status': bulk_jobs.R_PENDING,
                    'createdAt': now,
                    'updatedAt': now,
                }
                batch.put_item(Item=item)
                
    except Exception as e:
        # Re-raised: the worker only sends rows that exist, so enqueueing after a failed
        # store would leave the job in_progress with nothing to send.
        logger.error(f"Store recipients error: {str(e)}")
        raise


def _enqueue_job(job_id: str, channel: str, content: str, template_name: str,
                 template_params: List, phone_number_id: str, recipients: List[Dict]) -> None:
    """Enqueue every chunk or raise; a late enqueue never reopens a halted job."""
    if not BULK_QUEUE_URL:
        raise RuntimeError("Bulk queue is not configured")
    jobs_table = dynamodb.Table(BULK_JOBS_TABLE)
    chunks = [recipients[i:i+CHUNK_SIZE] for i in range(0, len(recipients), CHUNK_SIZE)]
    for chunk_idx, chunk in enumerate(chunks):
        state = bulk_jobs.norm(jobs_table.get_item(Key={'id': job_id}, ConsistentRead=True)
                               .get('Item', {}).get('status'))
        if state not in bulk_jobs.JOB_RUNNABLE:
            raise RuntimeError("Job left runnable state while enqueueing")
        message = {
            'jobId': job_id, 'chunkIndex': chunk_idx,
            'recipients': [{'recipientId': bulk_jobs.recipient_id(job_id, chunk_idx * CHUNK_SIZE + offset)}
                           for offset in range(len(chunk))],
        }
        send_kwargs = {'QueueUrl': BULK_QUEUE_URL, 'MessageBody': json.dumps(message)}
        if '.fifo' in BULK_QUEUE_URL:
            send_kwargs['MessageGroupId'] = job_id
        sqs.send_message(**send_kwargs)
    bulk_jobs.mark_job(jobs_table, job_id, bulk_jobs.JOB_IN_PROGRESS, int(time.time()), {bulk_jobs.JOB_PENDING})


def _get_recipient_stats(job_id: str) -> Dict[str, int]:
    """Recipient counts for a job, read through the `jobId-index` GSI (no table scan)."""
    try:
        rows = bulk_jobs.query_job_recipients(dynamodb.Table(BULK_RECIPIENTS_TABLE), job_id)
    except Exception as e:
        logger.warning(f"Recipient stats unavailable for {job_id}: {e}")
        return {}
    counts = bulk_jobs.counts_by_status(rows)
    return {
        'pendingCount': counts.get(bulk_jobs.R_PENDING, 0),
        'sendingCount': counts.get(bulk_jobs.R_SENDING, 0),
        'sentCount': counts.get(bulk_jobs.R_SENT, 0),
        'failedCount': counts.get(bulk_jobs.R_FAILED, 0),
        'cancelledCount': counts.get(bulk_jobs.R_CANCELLED, 0),
        'deliveredCount': counts.get('delivered', 0),
    }


def _normalize_job(item: Dict) -> Dict:
    """Normalize job record for API response."""
    return {
        'id': item.get('jobId', ''),
        'jobId': item.get('jobId', ''),
        'channel': item.get('channel', 'WHATSAPP'),
        'status': item.get('status', 'pending').upper(),
        'totalRecipients': int(item.get('totalRecipients', 0)),
        'sentCount': int(item.get('sentCount', 0)),
        'failedCount': int(item.get('failedCount', 0)),
        'content': item.get('content', ''),
        'templateName': item.get('templateName'),
        'createdBy': item.get('createdBy', ''),
        'createdAt': str(item.get('createdAt', '')),
        'updatedAt': str(item.get('updatedAt', '')),
        'scheduledAt': str(item.get('scheduledAt', '')) if item.get('scheduledAt') else None,
    }


def _response(status_code: int, body: Dict) -> Dict[str, Any]:
    """Return HTTP response with CORS headers."""
    return {
        'statusCode': status_code,
        'headers': cors_headers(origin),
        'body': json.dumps(body, default=str)
    }
