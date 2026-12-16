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
# Existing partition and GSI keys verified using DynamoDB DescribeTable.
EXACT = {'order': {'orderId': None, 'shortId': 'shortId', 'customerPhone': 'customerPhone'},
         'link': {'shortCode': None},
         'invoice': {'invoiceId': None, 'referenceId': 'referenceId-index'},
         'submission': {'submissionId': None, 'submissionNumber': 'submissionNumber',
                        'orderId': 'orderId', 'phone': 'phone'}}
FIELDS = {
    'order': ('orderId', ('orderId', 'orderNumber', 'shortId', 'customerName', 'customerPhone'),
              ('orderId', 'orderNumber', 'shortId', 'customerName', 'customerPhone', 'paymentStatus', 'source')),
    'link': ('shortCode', ('shortCode', 'shortUrl', 'originalUrl', 'title'),
             ('shortCode', 'shortUrl', 'originalUrl', 'title')),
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
    if set(params) - {'searchMode', 'q', 'cursor', 'limit', 'exact'} or params.get('searchMode') != MODE:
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
    if 'cursor' in params and not params['cursor']:
        raise ValueError('Invalid continuation')
    if 'exact' in params:
        return _exact_page(table, domain, params, raw_query.strip(), limit)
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


def _exact_page(table, domain, params, query, limit):
    """Explicit case-sensitive lookup on an approved key; never falls back to Scan."""
    key_name, _, display_fields = FIELDS[domain]
    field = params['exact']
    if not isinstance(field, str) or field not in EXACT[domain] or not 2 <= len(query) <= 120:
        raise ValueError('Unsupported exact lookup')
    index = EXACT[domain][field]
    names = {'#f' + str(i): name for i, name in enumerate(dict.fromkeys((key_name, field) + display_fields))}
    args = {'ProjectionExpression': ', '.join(names), 'ExpressionAttributeNames': names}
    next_key = None
    cursor_domain = domain + ':exact:' + field
    if index is None:
        if params.get('cursor'):
            raise ValueError('Primary key lookup has no continuation')
        item = table.get_item(Key={key_name: query}, **args).get('Item')
        items = [item] if item else []
    else:
        alias = next(a for a, name in names.items() if name == field)
        args.update(IndexName=index, KeyConditionExpression=alias+' = :value',
                    ExpressionAttributeValues={':value': query}, Limit=limit)
        if params.get('cursor'):
            args['ExclusiveStartKey'] = {key_name: _cursor(cursor_domain, query, raw=params['cursor']), field: query}
        page = table.query(**args)
        items = page.get('Items', [])
        if page.get('LastEvaluatedKey'):
            next_key = page['LastEvaluatedKey'].get(key_name)
            if not isinstance(next_key, str) or not next_key:
                raise RuntimeError('Unsupported continuation key')
    records = []
    for item in items:
        if item.get(field) != query or not isinstance(item.get(key_name), str) or not item[key_name]:
            raise RuntimeError('Unexpected exact search projection')
        records.append({name: item[name] for name in display_fields
                        if isinstance(item.get(name), str) and item[name]})
    return {'searchContract': MODE, 'records': records, 'count': len(records),
            'coverage': 'partial' if next_key else 'complete',
            'nextCursor': _cursor(cursor_domain, query, key=next_key) if next_key else None}

# Contact discovery uses its existing canonical-phone resolver and active-contact
# policy. The bounded text page must never return the full customer row.
CONTACT_MATCH_FIELDS = ('id', 'name', 'phone', 'email', 'customerUuid', 'bsuid',
                        'username', 'contactBookName', 'tags', 'deletedAt', 'mergeState', 'archivedAt')
CONTACT_DISPLAY_FIELDS = ('id', 'name', 'phone', 'email', 'customerUuid')

def contact_search_parameters(params):
    if set(params) - {'searchMode', 'q', 'cursor', 'limit'} or params.get('searchMode') != MODE:
        raise ValueError('Invalid contact search parameters')
    raw = params.get('q')
    if not isinstance(raw, str) or any(ord(c) < 32 for c in raw):
        raise ValueError('Invalid contact search query')
    query = raw.strip().lower()
    limit = str(params.get('limit', MAX_RESULTS))
    if not 2 <= len(query) <= 120 or not re.fullmatch(r'[0-9]{1,2}', limit) or not 1 <= int(limit) <= MAX_RESULTS:
        raise ValueError('Invalid contact search query or limit')
    cursor = None
    if 'cursor' in params:
        if not params['cursor']:
            raise ValueError('Invalid continuation')
        cursor = _cursor('contact', query, raw=params['cursor'])
    return query, int(limit), cursor


def _contact_projection(row):
    if not isinstance(row.get('id'), str) or not row['id']:
        raise RuntimeError('Missing contact record key')
    return {field: row[field] for field in CONTACT_DISPLAY_FIELDS
            if isinstance(row.get(field), str) and row[field]}


def contact_exact_result(row=None):
    records = [_contact_projection(row)] if row else []
    return {'searchContract': MODE, 'records': records, 'count': len(records),
            'coverage': 'complete', 'nextCursor': None}


def contact_text_page(table, params, active_filter, matches):
    """Read a single bounded, active-only contact page; preserve the legacy matcher."""
    query, limit, cursor = contact_search_parameters(params)
    names = {'#f' + str(i): field for i, field in enumerate(CONTACT_MATCH_FIELDS)}
    args = {'Limit': PAGE_SCAN_LIMIT, 'ProjectionExpression': ', '.join(names),
            'ExpressionAttributeNames': names, 'FilterExpression': active_filter}
    if cursor:
        args['ExclusiveStartKey'] = {'id': cursor}
    page = table.scan(**args)
    items = page.get('Items', [])
    next_key = (page.get('LastEvaluatedKey') or {}).get('id')
    if page.get('LastEvaluatedKey') and (not isinstance(next_key, str) or not next_key):
        raise RuntimeError('Unsupported contact continuation key')
    records = []
    for index, row in enumerate(items):
        # Defense in depth retains the same visibility predicate as the handler.
        if row.get('deletedAt') is not None or row.get('archivedAt') is not None or row.get('mergeState') == 'merged':
            continue
        if not matches(row, query):
            continue
        records.append(_contact_projection(row))
        if len(records) == limit:
            if index + 1 < len(items):
                next_key = records[-1]['id']
            break
    return {'searchContract': MODE, 'records': records, 'count': len(records),
            'coverage': 'partial' if next_key else 'complete',
            'nextCursor': _cursor('contact', query, key=next_key) if next_key else None}
