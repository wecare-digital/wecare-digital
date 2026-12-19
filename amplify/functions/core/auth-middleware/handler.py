"""
Auth Middleware Lambda Function
Purpose: Validate Cognito JWT tokens and check user roles/permissions
Used as a Lambda authorizer or direct auth check endpoint

Migrated to use shared lambda_utils for CORS, logging, and validation.
"""
import os
import json
import boto3
from typing import Dict, Any

from lambda_utils.response import cors_response, options_response
from lambda_utils.logging import get_logger, log_event
from lambda_utils.validation import validate_body
from lambda_utils import staff_session
from lambda_utils.local_client_cap import LocalClientCap, limit_from_env

logger = get_logger(__name__)

cognito = boto3.client('cognito-idp', region_name=os.environ.get('AWS_REGION', 'us-east-1'))

USER_POOL_ID = os.environ.get('COGNITO_USER_POOL_ID', 'us-east-1_cSx0RHCIR')

#: Per-client, per-container cap on /auth/validate (requests per minute) and the largest body accepted.
VALIDATE_PER_MINUTE = limit_from_env('AUTH_VALIDATE_PER_MINUTE', 120)
MAX_BODY_BYTES = 16 * 1024
_validate_cap = LocalClientCap(VALIDATE_PER_MINUTE)
ROLE_HIERARCHY = {'Admin': 3, 'Operator': 2, 'Viewer': 1}


def handler(event, context):
    """Validate auth token and return user info with role."""
    request_id = context.aws_request_id if context else 'local'
    origin = event.get('headers', {}).get('origin', '')

    # Handle OPTIONS
    if event.get('requestContext', {}).get('http', {}).get('method') == 'OPTIONS':
        return options_response(origin)

    # POST /auth/validate is anonymous at the gateway and each valid-looking call costs a Cognito
    # GetUser, which shares an account-level quota with staff sign-in. Cap per client and bound the
    # body before parsing it. Both refusals use new error codes; existing responses are unchanged.
    allowed, retry_after = _validate_cap.allow_event(event)
    if not allowed:
        resp = cors_response(429, {'error': 'RATE_LIMITED', 'retryAfterSeconds': retry_after}, origin)
        resp.setdefault('headers', {})['Retry-After'] = str(retry_after)
        return resp
    if len((event.get('body') or '').encode('utf-8')) > MAX_BODY_BYTES:
        return cors_response(413, {'error': 'PAYLOAD_TOO_LARGE'}, origin)
    # Exact, isolated session operation on the existing auth endpoint. All
    # ordinary role-validation callers retain their existing response contract.
    try:
        body = json.loads(event.get("body") or "{}")
    except (TypeError, ValueError):
        body = {}
    if isinstance(body, dict) and isinstance(body.get("action"), str) and body["action"] in staff_session.ACTIONS:
        rc = event.get("requestContext", {})
        if rc.get("routeKey") == "POST /auth/validate" or event.get("routeKey") == "POST /auth/validate":
            return staff_session.handle(event, body, staff_session.live_custody)
        return cors_response(403, {"error": "STAFF_SESSION_ROUTE_REQUIRED"}, origin)

    try:
        # Extract token from Authorization header
        headers = event.get('headers', {})
        auth_header = headers.get('authorization', headers.get('Authorization', ''))
        token = auth_header.replace('Bearer ', '') if auth_header else ''

        if not token:
            return cors_response(401, {'error': 'No authorization token provided'}, origin)

        # Validate token with Cognito
        try:
            user_info = cognito.get_user(AccessToken=token)
        except cognito.exceptions.NotAuthorizedException:
            return cors_response(401, {'error': 'Invalid or expired token'}, origin)
        except Exception as e:
            log_event(logger, 'token_validation_error', level='error', request_id=request_id, error=str(e))
            return cors_response(401, {'error': 'Token validation failed'}, origin)

        username = user_info.get('Username', '')
        attributes = {attr['Name']: attr['Value'] for attr in user_info.get('UserAttributes', [])}
        email = attributes.get('email', '')

        # Get user groups (roles)
        try:
            groups_response = cognito.admin_list_groups_for_user(
                Username=username,
                UserPoolId=USER_POOL_ID
            )
            groups = [g['GroupName'] for g in groups_response.get('Groups', [])]
        except Exception as e:
            log_event(logger, 'groups_fetch_error', level='warning', request_id=request_id, username=username, error=str(e))
            groups = []

        # Determine highest role
        role = 'Viewer'
        for group in groups:
            if ROLE_HIERARCHY.get(group, 0) > ROLE_HIERARCHY.get(role, 0):
                role = group

        # Check required role if specified
        body = validate_body(event)
        required_role = body.get('requiredRole') or (event.get('queryStringParameters') or {}).get('requiredRole')

        if required_role and ROLE_HIERARCHY.get(role, 0) < ROLE_HIERARCHY.get(required_role, 0):
            log_event(logger, 'insufficient_permissions', request_id=request_id, username=username, required=required_role, current=role)
            return cors_response(403, {
                'error': 'Insufficient permissions',
                'requiredRole': required_role,
                'currentRole': role
            }, origin)

        log_event(logger, 'auth_success', request_id=request_id, username=username, role=role)
        return cors_response(200, {
            'authenticated': True,
            'username': username,
            'email': email,
            'role': role,
            'groups': groups,
            'attributes': attributes
        }, origin)

    except Exception as e:
        log_event(logger, 'auth_error', level='error', request_id=request_id, error=str(e))
        return cors_response(500, {'error': 'Internal auth error'}, origin)
