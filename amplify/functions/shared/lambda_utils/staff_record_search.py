"""Bounded, projection-only search for existing authorized staff read handlers.

No authentication, provider calls, writes, new permissions or customer-facing routes.
Handlers MUST enforce their existing staff roles before calling this helper.
The cursor is a query-bound continuation, not an authorization credential or a
snapshot. A DynamoDB scan consumes capacity; callers request one page explicitly.
"""
import base64
import hashlib
import json
import re

MODE = 'staff-record-v1'
PAGE_SCAN_LIMIT = 100
MAX_RESULTS = 20
FIELDS = {
    'invoice': (
        'invoiceId',
        ('invoiceId', 'invoiceNumber', 'orderId', 'customerName', 'customerPhone',
         'customerEmail', 'paymentId', 'referenceId'),
        ('invoiceId', 'invoiceNumber', 'orderId', 'customerName', 'paymentStatus'),
    ),
    'submission': (
        'submissionId',
        ('submissionId', 'submissionNumber', 'requestId', 'referenceId', 'orderId',
         'orderNumber', 'invoiceId', 'customerUuid', 'senderName', 'customerName',
         'phone', 'subject'),
        ('submissionId', 'submissionNumber', 'requestId', 'referenceId', 'subject',
         'customerName', 'senderName', 'status'),
    ),
}


def _cursor(domain, query, key=None, raw=None):
    fingerprint = hashlib.sha256((domain + '\n' + query).encode()).hexdigest()
    if raw is None:
        payload = json.dumps({'v': 1, 'q': fingerprint, 'key': key},
                             separators=(',', ':'), sort_keys=True).encode()
        return base64.urlsafe_b64encode(payload).decode().rstrip('=')
    if not isinstance(raw, str) or len(raw) > 2048 or not re.fullmatch(r'[A-Za-z0-9_-]+', raw):
        raise ValueError('Invalid continuation')
    try:
        payload = json.loads(base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4)))
        value = payload['key']
        if (set(payload) != {'v', 'q', 'key'} or payload['v'] != 1
                or payload['q'] != fingerprint or not isinstance(value, str)
                or not value or len(value) > 1024):
            raise ValueError('Invalid continuation')
        return value
    except (ValueError, TypeError, KeyError, UnicodeError):
        raise ValueError('Invalid continuation') from None


def search_page(table, domain, params):
    """Return only allowed display fields; never emit scanned non-matching records."""
    key_name, match_fields, display_fields = FIELDS[domain]
    if set(params) - {'searchMode', 'q', 'cursor', 'limit'} or params.get('searchMode') != MODE:
        raise ValueError('Invalid search parameters')
    raw_query = params.get('q')
    if not isinstance(raw_query, str) or any(ord(c) < 32 for c in raw_query):
        raise ValueError('Invalid search query')
    query = raw_query.strip().casefold()
    if not 2 <= len(query) <= 120:
        raise ValueError('Invalid search query')
    limit_raw = str(params.get('limit', MAX_RESULTS))
    if not re.fullmatch(r'[0-9]{1,2}', limit_raw) or not 1 <= int(limit_raw) <= MAX_RESULTS:
        raise ValueError('Invalid search limit')
    limit = int(limit_raw)
    fields = list(dict.fromkeys((key_name,) + match_fields + display_fields))
    names = {'#f' + str(i): field for i, field in enumerate(fields)}
    args = {'Limit': PAGE_SCAN_LIMIT,
            'ProjectionExpression': ', '.join(names),
            'ExpressionAttributeNames': names}
    if params.get('cursor'):
        args['ExclusiveStartKey'] = {key_name: _cursor(domain, query, raw=params['cursor'])}
    page = table.scan(**args)
    items = page.get('Items', [])
    next_key = (page.get('LastEvaluatedKey') or {}).get(key_name)
    if page.get('LastEvaluatedKey') and not isinstance(next_key, str):
        raise RuntimeError('Unsupported continuation key')
    matches = []
    for index, item in enumerate(items):
        item_key = item.get(key_name)
        if not isinstance(item_key, str) or not item_key:
            raise RuntimeError('Missing record key')
        if not any(isinstance(item.get(field), str) and query in item[field].casefold()
                   for field in match_fields):
            continue
        matches.append({field: item[field] for field in display_fields
                        if isinstance(item.get(field), str) and item[field]})
        if len(matches) == limit:
            if index + 1 < len(items):
                next_key = item_key
            break
    return {'searchContract': MODE, 'records': matches, 'count': len(matches),
            'coverage': 'partial' if next_key else 'complete',
            'nextCursor': _cursor(domain, query, key=next_key) if next_key else None}
