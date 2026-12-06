"""Bounded IAM-only catalogue inventory, preparation and non-replacing WABA1 connection."""
import re
BUSINESS_ID = '382642103987922'
WABA_ID = '2094615664435155'
WABA_EDGE = WABA_ID + '/product_catalogs'
GRAPH_ID = re.compile(r'[0-9]{1,32}')
FRESH_NAME = 'WECARE.DIGITAL Catalog'
FIELDS = 'id,name,product_count,business,vertical'


def collection(graph, endpoint, fields):
    rows, after = [], None
    seen = set()
    for _ in range(50):
        params = {'fields': fields, 'limit': 100}
        if after:
            params['after'] = after
        result = graph(endpoint, params=params)
        if not isinstance(result, dict):
            return {'error': {'message': 'Invalid catalog inventory'}}
        if 'error' in result:
            return {'error': result['error']}
        if not isinstance(result.get('data'), list) or any(not isinstance(x, dict) or not x.get('id') for x in result['data']):
            return {'error': {'message': 'Invalid catalog inventory'}}
        rows.extend(result['data'])
        paging = result.get('paging') or {}
        if not isinstance(paging, dict):
            return {'error': {'message': 'Invalid catalog pagination'}}
        cursors = paging.get('cursors') or {}
        next_cursor = cursors.get('after') if isinstance(cursors, dict) else None
        if not paging.get('next'):
            return {'data': rows}
        if not isinstance(next_cursor, str) or not next_cursor or next_cursor in seen or not result['data']:
            return {'error': {'message': 'Incomplete catalog pagination'}}
        seen.add(next_cursor)
        after = next_cursor
    return {'error': {'message': 'Catalog pagination limit exceeded'}}


def connect(event, graph, owned):
    """Only attach the verified fresh business-owned asset to WABA1 if no other link exists."""
    if set(event) != {'internalAction', 'action', 'catalogId'} or event.get('internalAction') != 'catalogLifecycle':
        return {'error': {'message': 'Exact connection arguments required'}}
    target = event.get('catalogId')
    if not isinstance(target, str) or not GRAPH_ID.fullmatch(target):
        return {'error': {'message': 'Invalid catalog ID'}}
    matches = [x for x in owned['data'] if x.get('name') == FRESH_NAME and x.get('vertical') == 'commerce']
    if len(matches) != 1 or str(matches[0].get('id')) != target:
        return {'error': {'message': 'Unique business-owned commerce catalogue not verified'}}
    current = collection(graph, WABA_EDGE, 'id,name,product_count')
    if 'error' in current:
        return current
    ids = [str(x.get('id')) for x in current['data']]
    if ids == [target]:
        return {'catalogId': target, 'wabaId': WABA_ID, 'connected': True, 'changed': False}
    if ids:
        return {'error': {'message': 'WABA already has a different or ambiguous catalogue; no replacement made'}}
    # Meta WABA product_catalogs POST accepts catalog_id. No disconnect, replacement,
    # publication, message, payment or WABA2 action is available from this helper.
    result = graph(WABA_EDGE, method='POST', payload={'catalog_id': target}, waba_id=WABA_ID)
    if not isinstance(result, dict) or result.get('success') is not True:
        return {'error': {'message': 'Meta catalogue connection not confirmed'}, 'provider': result}
    readback = collection(graph, WABA_EDGE, 'id,name,product_count')
    if 'error' in readback or [str(x.get('id')) for x in readback['data']] != [target]:
        return {'catalogId': target, 'wabaId': WABA_ID, 'connected': False, 'changed': True, 'verificationPending': True}
    return {'catalogId': target, 'wabaId': WABA_ID, 'connected': True, 'changed': True}


def handle(event, graph):
    if any(event.get(k) for k in ('requestContext', 'rawPath', 'path', 'httpMethod')):
        return {'statusCode': 403, 'error': 'Internal invocation required'}
    owned = collection(graph, BUSINESS_ID + '/owned_product_catalogs', FIELDS)
    if 'error' in owned:
        return owned
    if event.get('action', 'inspect') == 'inspect':
        shared = collection(graph, BUSINESS_ID + '/client_product_catalogs', FIELDS)
        return {'owned': owned, 'shared': shared, 'linkedWaba1': collection(graph, WABA_EDGE, 'id,name,product_count'), 'readOnly': True}
    if event.get('action') == 'connect':
        return connect(event, graph, owned)
    if event.get('action') == 'prepare':
        matches = [x for x in owned['data'] if x.get('name') == FRESH_NAME]
        if len(matches) > 1:
            return {'error': {'message': 'Ambiguous fresh catalog identity'}}
        if matches:
            return {'catalog': matches[0], 'created': False}
        result = graph(BUSINESS_ID + '/owned_product_catalogs', method='POST',
                       payload={'name': FRESH_NAME, 'vertical': 'commerce'})
        if 'error' in result:
            return result
        if not result.get('id'):
            return {'error': {'message': 'Catalog creation not confirmed'}}
        return {'catalog': {'id': result['id'], 'name': FRESH_NAME}, 'created': True}
    return {'error': {'message': 'Unsupported catalog lifecycle action'}}
