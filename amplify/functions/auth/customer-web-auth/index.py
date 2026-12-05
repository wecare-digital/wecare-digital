"""Website customer sign-in: GET /auth/state and POST /auth/step only.

Restored 2026-12-06 after #2569 deleted wecare-customer-commerce-mcp, which also
served these two website routes (Amplify rewrites /auth/state and /auth/step here).
The protocol modules are byte-identical to that function's last deployed package.
No MCP, OAuth-client or catalog route is served: CUSTOMER_OAUTH_CLIENTS is "[]", so
any non-website (OAuth) request fails closed with 400 invalid_request.
"""
from __future__ import annotations

import customer_oauth
from customer_oauth_config import response

ROUTES = {('GET', '/auth/state'), ('POST', '/auth/step')}


def handler(event: dict, context) -> dict:
    path = str(event.get('rawPath') or '')
    method = str(((event.get('requestContext') or {}).get('http') or {}).get('method') or '').upper()
    if (method, path) not in ROUTES:
        return response(404, {'error': 'not_found'})
    result = customer_oauth.route(event)
    return result if result is not None else response(404, {'error': 'not_found'})
