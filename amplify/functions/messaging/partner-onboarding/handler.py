"""
Partner Onboarding Lambda  (Option B — Tech-Provider / Embedded Signup)

Completes the full WhatsApp Embedded Signup lifecycle for a business that
connects (onboards a new number) OR migrates an existing number to
WECARE.DIGITAL through Facebook Login for Business on /partners/ or the in-app
Connect WABA page.

Routes (HTTP API zllr9lrg7j, served through https://wecare.digital/api):
  POST   /partners/embedded-signup   public  — complete onboarding/migration
  GET    /partners/tenants           admin   — list connected accounts (+ live status)
  DELETE /partners/tenants           admin   — disconnect a tenant
  OPTIONS *                          CORS preflight

Doc-accurate onboarding/migration sequence (Meta Solution Partner guide):
  1. Exchange OAuth `code` -> business (system-user) access token   [server-side]
     then prove the body's ids: debug_token granular_scopes must list the WABA, and the
     phone must be one of that WABA's numbers. Nothing is stored or changed otherwise.
  2. Share credit line with the WABA        POST /{extended_credit_id}/whatsapp_credit_sharing_and_attach
  3. Subscribe our app to the WABA          POST /{waba_id}/subscribed_apps
  4. Register the number for Cloud API      POST /{phone_number_id}/register  { messaging_product, pin }
     (registration re-associates a migrated number to the destination WABA;
      the client must have disabled two-step verification first for migrations)
  5. Fetch WABA + phone details for the tenant record
  6. Persist tenant + store token in per-tenant secret (auto-refreshed daily).
     Create-only: an existing secret or tenant row is never overwritten from here.

The public route ignores `customerEmail`: it is unverified, so it creates, updates and
groups no Cognito user.

Refs:
  /whatsapp/embedded-signup  and  /solution-providers  (share credit line,
  manage webhooks, register phone numbers, migrate-phone-to-different-waba).
"""
import os
import json
import urllib.request
import urllib.parse
import urllib.error
from datetime import datetime, timezone

import boto3

from lambda_utils.response import cors_response, options_response, extract_origin
from lambda_utils.logging import get_logger
from lambda_utils.rate_limit import check_rate_limit
from lambda_utils.middleware import require_auth
from lambda_utils import partner_billing as billing
from lambda_utils import partner_tokens
from lambda_utils.meta_version import META_API_VERSION  # one source; validated at import
from lambda_utils.meta_result import mutation_succeeded
try:
    from lambda_utils.audit import record_audit
except Exception:  # noqa: BLE001
    def record_audit(**kwargs):  # type: ignore
        return None

logger = get_logger(__name__)

REGION = os.environ.get('AWS_REGION', 'us-east-1')
API_VERSION = META_API_VERSION
GRAPH_BASE = f'https://graph.facebook.com/{API_VERSION}'
APP_ID = os.environ.get('META_APP_ID', '2238810740192680')
TOKEN_SECRET = os.environ.get('META_TOKEN_SECRET', 'wecare/meta-system-user-token')
SYSTEM_CONFIG_TABLE = os.environ.get('SYSTEM_CONFIG_TABLE', 'stack-wecare-digital-SystemConfigTable')
REG_PIN = os.environ.get('WA_REG_PIN', '')                       # default 6-digit 2FA PIN
EXTENDED_CREDIT_ID = os.environ.get('META_EXTENDED_CREDIT_ID', '')  # solution-partner line of credit
USER_POOL_ID = os.environ.get('COGNITO_USER_POOL_ID', 'us-east-1_cSx0RHCIR')
PARTNER_GROUP = os.environ.get('PARTNER_GROUP', 'Partner')       # limited-access group for customers

_secrets = boto3.client('secretsmanager', region_name=REGION)
_ddb = boto3.resource('dynamodb', region_name=REGION)
_cognito = boto3.client('cognito-idp', region_name=REGION)
_cache = {}

# `_provision_customer_user` was removed: its only caller was the public signup route,
# which read `customerEmail` from the request body. Partner logins need an
# authenticated Admin step instead.


# ── secret / graph helpers ────────────────────────────────────────────────
def _app_secret() -> str:
    if 'app_secret' not in _cache:
        raw = _secrets.get_secret_value(SecretId=TOKEN_SECRET).get('SecretString', '') or '{}'
        try:
            _cache['app_secret'] = (json.loads(raw).get('app_secret') or '').strip()
        except json.JSONDecodeError:
            _cache['app_secret'] = ''
    return _cache['app_secret']


def _graph(method: str, path: str, token: str = '', params: dict = None, payload: dict = None) -> dict:
    url = f'{GRAPH_BASE}/{path}'
    if params:
        url += '?' + urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
    data = json.dumps(payload).encode('utf-8') if payload is not None else None
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read().decode('utf-8')
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8') if e.fp else str(e)
        try:
            return {'error': json.loads(body).get('error', {'message': body}), '_status': e.code}
        except json.JSONDecodeError:
            return {'error': {'message': body}, '_status': e.code}
    except Exception as e:  # noqa: BLE001
        return {'error': {'message': str(e)}}


def _exchange_code(code: str) -> dict:
    return _graph('GET', 'oauth/access_token', params={
        'client_id': APP_ID, 'client_secret': _app_secret(), 'code': code,
    })


def _waba_phone_ids(waba_id: str, token: str):
    """Every phone-number id on the WABA, read with the new token; None if unreadable."""
    ids, after = set(), None
    for _ in range(10):
        params = {'fields': 'id', 'limit': 100}
        if after:
            params['after'] = after
        page = _graph('GET', f'{waba_id}/phone_numbers', token=token, params=params)
        if page.get('error'):
            return None
        for row in page.get('data') or []:
            if isinstance(row, dict) and row.get('id'):
                ids.add(str(row['id']))
        paging = page.get('paging') or {}
        after = (paging.get('cursors') or {}).get('after')
        if not paging.get('next') or not after:
            return ids
    return None


def _signup_scope_problem(token: str, waba_id: str, phone_number_id: str) -> str:
    """'' when the exchanged token covers `waba_id` and the phone belongs to it.

    The body's `wabaId` and `phoneNumberId` are claims. Meta's debug_token lists the
    WABAs the business granted to this app (granular_scopes target_ids); a token that
    does not list the WABA, or a phone the WABA does not own, is refused.
    """
    app_secret = _app_secret()
    if not app_secret:
        return 'app_secret_unavailable'
    info = _graph('GET', 'debug_token', token=f'{APP_ID}|{app_secret}',
                  params={'input_token': token})
    data = info.get('data') if isinstance(info.get('data'), dict) else {}
    if info.get('error') or not data:
        return 'debug_token_failed'
    if data.get('is_valid') is not True or str(data.get('app_id') or '') != str(APP_ID):
        return 'token_not_for_app'
    granted = set()
    for scope in data.get('granular_scopes') or []:
        if isinstance(scope, dict) and scope.get('scope') == 'whatsapp_business_management':
            granted.update(str(t) for t in (scope.get('target_ids') or []))
    if waba_id not in granted:
        return 'waba_not_granted'
    if phone_number_id:
        phones = _waba_phone_ids(waba_id, token)
        if phones is None:
            return 'phone_list_unavailable'
        if phone_number_id not in phones:
            return 'phone_not_in_waba'
    return ''


# ── onboarding steps ──────────────────────────────────────────────────────
def _share_credit_line(waba_id: str, token: str, currency: str) -> dict:
    """Step: share the solution-partner line of credit with the client WABA."""
    if not EXTENDED_CREDIT_ID:
        return {'step': 'share_credit_line', 'ok': None, 'detail': 'skipped (no line of credit configured)'}
    res = _graph('POST', f'{EXTENDED_CREDIT_ID}/whatsapp_credit_sharing_and_attach', token=token,
                 params={'waba_id': waba_id, 'waba_currency': currency or 'USD'})
    if res.get('error'):
        return {'step': 'share_credit_line', 'ok': False, 'detail': res['error'].get('message')}
    return {'step': 'share_credit_line', 'ok': True,
            'detail': res.get('allocation_config_id') or res.get('id') or 'shared'}


def _subscribe_app(waba_id: str, token: str) -> dict:
    res = _graph('POST', f'{waba_id}/subscribed_apps', token=token, payload={})
    if res.get('error'):
        return {'step': 'subscribe_app', 'ok': False, 'detail': res['error'].get('message')}
    return {'step': 'subscribe_app', 'ok': mutation_succeeded(res), 'detail': 'subscribed'}


def _register_phone(phone_number_id: str, token: str, pin: str) -> dict:
    """Register the number for Cloud API. For a migrated number this re-associates
    it with the destination WABA (client must have disabled 2FA first)."""
    if not pin:
        return {'step': 'register_phone', 'ok': None, 'detail': 'skipped (no PIN provided)'}
    res = _graph('POST', f'{phone_number_id}/register', token=token,
                 payload={'messaging_product': 'whatsapp', 'pin': pin})
    if res.get('error'):
        return {'step': 'register_phone', 'ok': False, 'detail': res['error'].get('message')}
    return {'step': 'register_phone', 'ok': mutation_succeeded(res), 'detail': 'registered'}


def _fetch_details(waba_id: str, phone_number_id: str, token: str) -> dict:
    out = {}
    if waba_id:
        w = _graph('GET', waba_id, token=token,
                   params={'fields': 'id,name,currency,account_review_status,timezone_id'})
        if not w.get('error'):
            out['waba'] = {'name': w.get('name'), 'currency': w.get('currency'),
                           'reviewStatus': w.get('account_review_status')}
    if phone_number_id:
        p = _graph('GET', phone_number_id, token=token,
                   params={'fields': 'id,display_phone_number,verified_name,quality_rating,'
                                     'code_verification_status,platform_type'})
        if not p.get('error'):
            out['phone'] = {'display': p.get('display_phone_number'), 'name': p.get('verified_name'),
                            'quality': p.get('quality_rating'),
                            'codeStatus': p.get('code_verification_status'),
                            'platform': p.get('platform_type')}
    return out


# ── persistence ───────────────────────────────────────────────────────────
def _store_token(waba_id: str, token: str, expires_in: int = 0) -> str:
    """Create the partner secret. 'created', 'exists' (left untouched) or 'error'."""
    now = datetime.now(timezone.utc)
    ttl = expires_in if expires_in and expires_in > 0 else 60 * 24 * 3600
    secret_name = f'wecare/partners/{waba_id}'
    payload = json.dumps({
        'access_token': token, 'wabaId': waba_id, 'updatedAt': now.isoformat(),
        'expiresAt': datetime.fromtimestamp(now.timestamp() + ttl, tz=timezone.utc).isoformat(),
    })
    try:
        _secrets.create_secret(Name=secret_name, SecretString=payload)
        return 'created'
    except _secrets.exceptions.ResourceExistsException:
        return 'exists'
    except Exception as e:  # noqa: BLE001
        logger.error(json.dumps({'event': 'partner_token_store_error', 'wabaId': waba_id,
                                 'error': type(e).__name__}))
        return 'error'


def _existing_tenant(waba_id: str):
    """The stored tenant record for this WABA, or None. Read errors propagate."""
    item = _ddb.Table(SYSTEM_CONFIG_TABLE).get_item(
        Key={'id': f'partner_tenant_{waba_id}'}, ConsistentRead=True).get('Item')
    if not item:
        return None
    try:
        return json.loads(item.get('configValue') or '{}') or {}
    except json.JSONDecodeError:
        return {}


def _persist_tenant(record: dict) -> str:
    """Create the tenant row. 'created', 'exists' (left untouched) or 'error'."""
    try:
        _ddb.Table(SYSTEM_CONFIG_TABLE).put_item(Item={
            'id': f"partner_tenant_{record['wabaId']}",
            'configValue': json.dumps(record), 'updatedAt': record.get('connectedAt', ''),
        }, ConditionExpression='attribute_not_exists(id)')
        return 'created'
    except Exception as e:  # noqa: BLE001
        code = (getattr(e, 'response', None) or {}).get('Error', {}).get('Code', '')
        if code == 'ConditionalCheckFailedException':
            return 'exists'
        logger.error(json.dumps({'event': 'partner_tenant_persist_error', 'error': type(e).__name__}))
        return 'error'


def _list_tenants() -> list:
    tenants = []
    table = _ddb.Table(SYSTEM_CONFIG_TABLE)
    kwargs = {'FilterExpression': 'begins_with(id, :p)', 'ExpressionAttributeValues': {':p': 'partner_tenant_'}}
    while True:
        resp = table.scan(**kwargs)
        for item in resp.get('Items', []):
            try:
                tenants.append(json.loads(item.get('configValue', '{}')))
            except json.JSONDecodeError:
                continue
        lek = resp.get('LastEvaluatedKey')
        if not lek:
            break
        kwargs['ExclusiveStartKey'] = lek
    return tenants


# ── HTTP handlers ─────────────────────────────────────────────────────────
def _do_onboard(body: dict, origin: str, request_id: str):
    code = str(body.get('code') or '').strip()
    waba_id = str(body.get('wabaId') or '').strip()
    phone_number_id = str(body.get('phoneNumberId') or '').strip()
    business_id = str(body.get('businessId') or '').strip()
    mode = str(body.get('mode') or 'onboard').strip()          # 'onboard' | 'migrate'
    pin = str(body.get('pin') or REG_PIN or '').strip()
    currency = str(body.get('currency') or 'USD').strip()
    # `customerEmail` is not read: this route is public, so the value is unverified.

    if not code:
        return cors_response(400, {'error': 'Missing authorization code'}, origin)
    if mode not in ('onboard', 'migrate'):
        return cors_response(400, {'error': 'Invalid mode'}, origin)
    if not waba_id.isdigit() or (phone_number_id and not phone_number_id.isdigit()):
        return cors_response(400, {'error': 'wabaId and phoneNumberId must be Meta ids'}, origin)

    logger.info(json.dumps({'event': 'partner_onboarding_start', 'mode': mode, 'wabaId': waba_id,
                            'phoneNumberId': phone_number_id, 'requestId': request_id}))

    token_resp = _exchange_code(code)
    if token_resp.get('error') or not token_resp.get('access_token'):
        err = token_resp.get('error', {})
        return cors_response(400, {'success': False, 'error': err.get('message', 'Code exchange failed')}, origin)
    token = token_resp['access_token']
    expires_in = int(token_resp.get('expires_in') or 0)

    # Nothing below runs until Meta confirms the token covers this WABA and phone.
    problem = _signup_scope_problem(token, waba_id, phone_number_id)
    if problem:
        logger.warning(json.dumps({'event': 'partner_onboarding_unverified', 'reason': problem,
                                   'wabaId': waba_id, 'requestId': request_id}))
        return cors_response(403, {'success': False,
                                   'error': 'The signup did not grant access to this WhatsApp account.'}, origin)

    try:
        existing = _existing_tenant(waba_id)
    except Exception as e:  # noqa: BLE001 - an unreadable store is not "no tenant"
        logger.error(json.dumps({'event': 'partner_tenant_read_error', 'error': type(e).__name__,
                                 'requestId': request_id}))
        return cors_response(503, {'success': False, 'error': 'Please retry shortly.'}, origin)
    if existing is not None:
        if (existing.get('status') == 'CONNECTED'
                and str(existing.get('phoneNumberId') or '') == phone_number_id):
            # Same setup already connected: answer it, write nothing.
            return cors_response(200, {
                'success': True, 'alreadyConnected': True, 'mode': mode, 'wabaId': waba_id,
                'phoneNumberId': phone_number_id, 'connectedAt': existing.get('connectedAt', ''),
            }, origin)
        logger.warning(json.dumps({'event': 'partner_onboarding_conflict', 'wabaId': waba_id,
                                   'requestId': request_id}))
        return cors_response(409, {'success': False, 'error': (
            'This WhatsApp account is already registered with a different setup. '
            'Contact support.')}, origin)

    steps = [_share_credit_line(waba_id, token, currency), _subscribe_app(waba_id, token)]
    if phone_number_id:
        steps.append(_register_phone(phone_number_id, token, pin))
    details = _fetch_details(waba_id, phone_number_id, token)

    connected_at = datetime.now(timezone.utc).isoformat()
    stored = _store_token(waba_id, token, expires_in)
    if stored != 'created':
        logger.error(json.dumps({'event': 'partner_secret_not_created', 'alert': 'PARTNER_ONBOARDING_BLOCKED',
                                 'outcome': stored, 'wabaId': waba_id, 'requestId': request_id}))
        return cors_response(409 if stored == 'exists' else 502, {
            'success': False, 'error': 'This WhatsApp account could not be connected. Contact support.',
        }, origin)
    persisted = _persist_tenant({
        'wabaId': waba_id, 'phoneNumberId': phone_number_id, 'businessId': business_id,
        'mode': mode, 'connectedAt': connected_at,
        'status': 'CONNECTED', 'steps': steps, 'details': details, 'tokenStored': True,
    })
    if persisted != 'created':
        # The secret above was created but has no tenant row; an Admin must reconcile it.
        logger.error(json.dumps({'event': 'partner_tenant_not_created', 'alert': 'PARTNER_SECRET_ORPHANED',
                                 'outcome': persisted, 'wabaId': waba_id, 'requestId': request_id}))
        return cors_response(409 if persisted == 'exists' else 502, {
            'success': False, 'error': 'This WhatsApp account could not be connected. Contact support.',
        }, origin)

    record_audit(action=f'partner.{mode}', actor='self-serve',
                 resource_type='partner_waba', resource_id=waba_id,
                 details={'phoneNumberId': phone_number_id, 'steps': steps})
    logger.info(json.dumps({'event': 'partner_onboarding_done', 'mode': mode, 'wabaId': waba_id,
                            'steps': steps, 'requestId': request_id}))
    return cors_response(200, {
        'success': True, 'mode': mode, 'wabaId': waba_id, 'phoneNumberId': phone_number_id,
        'businessId': business_id, 'connectedAt': connected_at, 'steps': steps, 'details': details,
    }, origin)


ADMIN_ROLES = {'Admin', 'Operator'}


def _auth_ctx(event: dict) -> dict:
    a = event.get('_auth') or {}
    attrs = a.get('attributes') or {}
    return {
        'role': a.get('role', 'Viewer'),
        'isAdmin': a.get('role') in ADMIN_ROLES,
        'wabaId': (attrs.get('custom:partner_waba_id') or '').strip(),
        'username': a.get('username', ''),
    }


def _do_list(event: dict, origin: str):
    """Admin/Operator → all tenants. Customer (Viewer) → only their own WABA
    (scoped by the custom:partner_waba_id Cognito attribute)."""
    ctx = _auth_ctx(event)
    tenants = _list_tenants()  # records contain no tokens/secrets
    for tenant in tenants:
        tenant.pop('partnerSubject', None)
    if not ctx['isAdmin']:
        tenants = [t for t in tenants if t.get('wabaId') and t.get('wabaId') == ctx['wabaId']]
    return cors_response(200, {'tenants': tenants, 'count': len(tenants), 'scope': ctx['role']}, origin)


def _account_read(event, origin, resource):
    """Partner is never staff. Require a matching server-managed assignment on each read."""
    if resource not in ('me', 'messages', 'billing', 'billing/analytics'):
        return cors_response(404, {'error': 'Not found'}, origin)
    auth = require_auth(event, partner_read=True)
    if auth is not None:
        return auth
    principal = event.get('_auth') or {}
    if principal.get('role') in ('Admin', 'Operator', 'Viewer'):
        return None
    attrs = principal.get('attributes') or {}
    subject = attrs.get('sub')
    waba = _auth_ctx(event)['wabaId']
    denied = cors_response(403, {'error': 'Partner account unavailable'}, origin)
    if (principal.get('role') != 'Partner' or not waba or not isinstance(subject, str)
            or not subject.strip() or principal.get('groups') != ['Partner']):
        return denied
    try:
        tenant = _existing_tenant(waba)
    except Exception:
        return cors_response(503, {'error': 'Partner account unavailable'}, origin)
    if (not isinstance(tenant, dict) or tenant.get('status') != 'CONNECTED'
            or tenant.get('wabaId') != waba or tenant.get('partnerSubject') != subject):
        return denied
    if resource == 'me':
        profile = {k: tenant[k] for k in ('wabaId', 'details', 'status', 'connectedAt') if k in tenant}
        return cors_response(200, {'tenant': profile, 'linked': True, 'readOnly': True}, origin)
    return None


def _do_me(event: dict, origin: str):
    """Customer self-view: return only the caller's own linked tenant."""
    ctx = _auth_ctx(event)
    if ctx['isAdmin']:
        # admins have no single 'own' tenant; direct them to the full list
        return cors_response(200, {'tenant': None, 'isAdmin': True}, origin)
    if not ctx['wabaId']:
        return cors_response(200, {'tenant': None, 'linked': False}, origin)
    try:
        tenant = _existing_tenant(ctx['wabaId'])
    except Exception:
        return cors_response(500, {'error': 'Partner profile unavailable'}, origin)
    if isinstance(tenant, dict) and tenant.get('wabaId') == ctx['wabaId']:
        tenant.pop('partnerSubject', None)
        return cors_response(200, {'tenant': tenant, 'linked': True}, origin)
    return cors_response(200, {'tenant': None, 'linked': False}, origin)


def _is_partner_login_for(username: str, waba_id: str) -> bool:
    """True only for a user whose sole group is Partner and whose partner WABA is this one."""
    try:
        user = _cognito.admin_get_user(UserPoolId=USER_POOL_ID, Username=username)
        groups = _cognito.admin_list_groups_for_user(UserPoolId=USER_POOL_ID, Username=username)
    except Exception as e:  # noqa: BLE001 - unknown means "do not disable"
        logger.warning(json.dumps({'event': 'partner_login_lookup_error', 'error': type(e).__name__}))
        return False
    if groups.get('NextToken'):
        return False
    names = {g.get('GroupName') for g in groups.get('Groups') or []}
    attrs = {a.get('Name'): a.get('Value') for a in user.get('UserAttributes') or []}
    return (names == {PARTNER_GROUP}
            and str(attrs.get('custom:partner_waba_id') or '').strip() == waba_id)


def _do_disconnect(event: dict, waba_id: str, origin: str):
    if not waba_id:
        return cors_response(400, {'error': 'wabaId required'}, origin)
    actor = (event.get('_auth') or {}).get('username', 'admin')
    cleanup = {'cognitoDisabled': None, 'walletSuspended': None}
    try:
        table = _ddb.Table(SYSTEM_CONFIG_TABLE)
        item = table.get_item(Key={'id': f'partner_tenant_{waba_id}'}).get('Item')
        rec = json.loads(item['configValue']) if item else {'wabaId': waba_id}

        # Disable the customer's Cognito login (best-effort), but only a Partner-only
        # login bound to this WABA: older records carry an unverified email.
        cust_email = rec.get('customerEmail')
        if cust_email:
            if not _is_partner_login_for(cust_email, waba_id):
                cleanup['cognitoDisabled'] = False
                logger.warning(json.dumps({'event': 'partner_cognito_disable_skipped',
                                           'reason': 'not_partner_only_for_waba', 'wabaId': waba_id}))
            else:
                try:
                    _cognito.admin_disable_user(UserPoolId=USER_POOL_ID, Username=cust_email)
                    cleanup['cognitoDisabled'] = True
                except Exception as e:  # noqa: BLE001
                    cleanup['cognitoDisabled'] = False
                    logger.warning(json.dumps({'event': 'partner_cognito_disable_error', 'error': str(e)}))

        # Suspend the wallet so no further sends/metering occur (best-effort)
        try:
            w = billing.get_wallet(waba_id)
            if w:
                billing._wallet_tbl().update_item(  # noqa: SLF001
                    Key={'wabaId': waba_id}, UpdateExpression='SET #s = :s',
                    ExpressionAttributeNames={'#s': 'status'}, ExpressionAttributeValues={':s': 'SUSPENDED'})
                cleanup['walletSuspended'] = True
        except Exception as e:  # noqa: BLE001
            logger.warning(json.dumps({'event': 'partner_wallet_suspend_error', 'error': str(e)}))

        rec['status'] = 'DISCONNECTED'
        rec['disconnectedAt'] = datetime.now(timezone.utc).isoformat()
        rec['disconnectedBy'] = actor
        table.put_item(Item={'id': f'partner_tenant_{waba_id}', 'configValue': json.dumps(rec),
                             'updatedAt': rec['disconnectedAt']})
    except Exception as e:  # noqa: BLE001
        return cors_response(500, {'error': str(e)}, origin)

    record_audit(action='partner.disconnect', actor=actor, resource_type='partner_waba',
                 resource_id=waba_id, details=cleanup)
    return cors_response(200, {'success': True, 'wabaId': waba_id, 'status': 'DISCONNECTED', 'cleanup': cleanup}, origin)


def _do_billing_get(event: dict, origin: str):
    """Admin → all wallets. Customer → own wallet + recent ledger."""
    ctx = _auth_ctx(event)
    if ctx['isAdmin']:
        return cors_response(200, {'wallets': billing.list_wallets(), 'rateCard': billing.RATE_CARD}, origin)
    if not ctx['wabaId']:
        return cors_response(200, {'wallet': None, 'ledger': []}, origin)
    return cors_response(200, {
        'wabaId': ctx['wabaId'],
        'wallet': billing.get_wallet(ctx['wabaId']) or None,
        'ledger': billing.recent_ledger(ctx['wabaId'], limit=20),
    }, origin)


def _do_analytics(event: dict, origin: str):
    ctx = _auth_ctx(event)
    qs = event.get('queryStringParameters') or {}
    waba_id = (qs.get('wabaId') or '').strip() if ctx['isAdmin'] else ctx['wabaId']
    try:
        days = int(qs.get('days') or 30)
    except (TypeError, ValueError):
        days = 30
    if not waba_id:
        return cors_response(200, {'analytics': None}, origin)
    return cors_response(200, {'wabaId': waba_id, 'analytics': billing.analytics(waba_id, days=days)}, origin)


def _do_settings(event: dict, body: dict, origin: str):
    waba_id = (body.get('wabaId') or '').strip()
    if not waba_id:
        return cors_response(400, {'error': 'wabaId required'}, origin)
    markup = body.get('markupPct')
    threshold = body.get('threshold')
    res = billing.set_settings(
        waba_id,
        currency=(body.get('currency') or None),
        markup_pct=float(markup) if markup is not None else None,
        threshold=float(threshold) if threshold is not None else None)
    actor = (event.get('_auth') or {}).get('username', 'admin')
    record_audit(action='partner.wallet_settings', actor=actor, resource_type='partner_wallet',
                 resource_id=waba_id, details={'currency': res.get('currency'),
                 'markupPct': res.get('markupPct'), 'threshold': res.get('threshold')})
    return cors_response(200, {'success': True, **res}, origin)


def _do_topup(event: dict, body: dict, origin: str):
    waba_id = (body.get('wabaId') or '').strip()
    try:
        amount = float(body.get('amount') or 0)
    except (TypeError, ValueError):
        return cors_response(400, {'error': 'Invalid amount'}, origin)
    if not waba_id or amount <= 0:
        return cors_response(400, {'error': 'wabaId and positive amount required'}, origin)
    actor = (event.get('_auth') or {}).get('username', 'admin')
    res = billing.topup(waba_id, amount, note=(body.get('note') or ''), actor=actor,
                        currency=(body.get('currency') or None))
    record_audit(action='partner.topup', actor=actor, resource_type='partner_wallet',
                 resource_id=waba_id, details={'amount': amount, 'balance': res.get('balance')})
    return cors_response(200, {'success': True, **res}, origin)


def _tenant_phone(waba_id: str) -> str:
    try:
        item = _ddb.Table(SYSTEM_CONFIG_TABLE).get_item(Key={'id': f'partner_tenant_{waba_id}'}).get('Item')
        if item:
            return (json.loads(item['configValue']) or {}).get('phoneNumberId', '')
    except Exception:  # noqa: BLE001
        pass
    return ''


UNIFIED_MESSAGES_TABLE = os.environ.get('UNIFIED_MESSAGES_TABLE', 'stack-wecare-digital-MessagesTable')


def _owns_partner_message(item: dict, waba_id: str) -> bool:
    # The scalar owner wins. Legacy metadata is usable only when unambiguous.
    # DynamoDB contains() alone also matches substrings in string attributes.
    if 'partnerWabaId' in item:
        return item['partnerWabaId'] == waba_id
    legacy = item.get('metaWabaIds')
    return isinstance(legacy, (list, set)) and len(legacy) == 1 and waba_id in legacy


def _do_messages(event: dict, origin: str):
    """Tenant-scoped message list. Customer → own WABA only; admin → ?wabaId=.
    Bounded scan filtered by metaWabaIds (add a GSI for scale)."""
    ctx = _auth_ctx(event)
    qs = event.get('queryStringParameters') or {}
    waba_id = (qs.get('wabaId') or '').strip() if ctx['isAdmin'] else ctx['wabaId']
    if not waba_id:
        return cors_response(200, {'messages': [], 'wabaId': ''}, origin)
    table = _ddb.Table(UNIFIED_MESSAGES_TABLE)
    items = []
    # Prefer the partnerWabaId GSI (scales); fall back to a bounded scan until the
    # index finishes deploying via ampx.
    try:
        resp = table.query(
            IndexName='partnerWabaId-index',
            KeyConditionExpression='partnerWabaId = :w',
            ExpressionAttributeValues={':w': waba_id}, Limit=200)
        items = resp.get('Items', [])
    except Exception:  # noqa: BLE001 — index may not exist yet
        try:
            resp = table.scan(FilterExpression='partnerWabaId = :w OR (attribute_not_exists(partnerWabaId) AND contains(metaWabaIds, :w))',
                              ExpressionAttributeValues={':w': waba_id}, Limit=400)
            items = resp.get('Items', [])
        except Exception:
            return cors_response(500, {'error': 'Partner messages unavailable'}, origin)
    msgs = []
    for it in items:
        if not _owns_partner_message(it, waba_id):
            continue
        msgs.append({
            'id': it.get('id'), 'direction': it.get('direction'), 'content': it.get('content', ''),
            'status': it.get('status'), 'timestamp': int(it.get('timestamp', 0) or 0),
            'senderPhone': it.get('senderPhone', ''), 'messageType': it.get('messageType', ''),
        })
    msgs.sort(key=lambda m: m['timestamp'], reverse=True)
    return cors_response(200, {'messages': msgs[:100], 'wabaId': waba_id}, origin)


def _do_send(event: dict, body: dict, origin: str):
    """Send a WhatsApp message ON BEHALF of a partner, using THEIR token, gated by
    THEIR prepaid wallet. Admin can send for any WABA; a customer can only send
    from their own (custom:partner_waba_id). The charge is metered later from the
    status webhook (avoids double-charging)."""
    ctx = _auth_ctx(event)
    waba_id = (body.get('wabaId') or '').strip()
    if not ctx['isAdmin']:
        waba_id = ctx['wabaId']            # customers are locked to their own WABA
    if not waba_id:
        return cors_response(400, {'error': 'wabaId required'}, origin)

    token = partner_tokens.get_partner_token(waba_id)
    if not token:
        return cors_response(400, {'error': 'Not a connected partner WABA'}, origin)
    phone_id = _tenant_phone(waba_id)
    if not phone_id:
        return cors_response(400, {'error': 'No registered phone number for this WABA'}, origin)

    to = (body.get('to') or '').strip().lstrip('+')
    if not to:
        return cors_response(400, {'error': 'recipient (to) required, E.164 without +'}, origin)

    # Wallet gate: block if suspended or unable to afford at least one message.
    estimate = billing.rate_for('MARKETING', to_number=to)
    if not billing.is_sufficient(waba_id, estimate):
        return cors_response(402, {'success': False,
                                   'error': 'Insufficient wallet balance or wallet suspended. Please top up.'}, origin)

    msg_type = (body.get('type') or 'text').strip()
    if msg_type == 'template':
        name = (body.get('templateName') or '').strip()
        if not name:
            return cors_response(400, {'error': 'templateName required'}, origin)
        payload = {'messaging_product': 'whatsapp', 'to': to, 'type': 'template',
                   'template': {'name': name, 'language': {'code': (body.get('language') or 'en').strip()}}}
    else:
        text = (body.get('text') or '').strip()
        if not text:
            return cors_response(400, {'error': 'text required'}, origin)
        payload = {'messaging_product': 'whatsapp', 'to': to, 'type': 'text', 'text': {'body': text}}

    res = _graph('POST', f'{phone_id}/messages', token=token, payload=payload)
    if res.get('error'):
        status = res.get('_status') or 502
        return cors_response(int(status) if status in (400, 401, 403, 404, 429, 500, 502) else 502,
                             {'success': False, 'error': res['error'].get('message')}, origin)
    msg_id = ((res.get('messages') or [{}])[0] or {}).get('id', '')
    record_audit(action='partner.send', actor=ctx['username'], resource_type='partner_waba',
                 resource_id=waba_id, details={'to': (to[:4] + '****'), 'type': msg_type, 'messageId': msg_id})
    return cors_response(200, {'success': True, 'messageId': msg_id, 'wabaId': waba_id}, origin)


def _razorpay_creds():
    """Razorpay API key pair, read at request time from Secrets Manager.

    Reads `wecare/razorpay/api`, NOT `wecare/razorpay-webhook`. Those are two
    different credentials and conflating them is what broke customer-service top-up:

      wecare/razorpay/api       key_id + key_secret   API auth (this function)
      wecare/razorpay-webhook   webhook_secret        signature verification
                                                      (wecare-razorpay-webhook)

    This previously read the API pair out of `wecare/razorpay-webhook`, which only
    ever contained `webhook_secret`, so `key_id`/`key_secret` were always empty and
    every top-up returned 501. Verified 2026-09-19: `wecare/razorpay-webhook` holds
    exactly one field, `webhook_secret`.

    `wecare/razorpay/api` even records `webhook_secret_location` pointing back at
    the other secret, so one credential keeps one home rather than being copied
    into two places.

    API credentials have one canonical location; webhook signing is separate.
    """
    for secret_id in ('wecare/razorpay/api',):
        try:
            raw = _secrets.get_secret_value(SecretId=secret_id).get('SecretString', '') or '{}'
            d = json.loads(raw)
            key_id = (d.get('key_id') or '').strip()
            key_secret = (d.get('key_secret') or '').strip()
            if key_id and key_secret:
                return key_id, key_secret
        except Exception:  # noqa: BLE001
            continue
    return '', ''


def _do_topup_order(event: dict, body: dict, origin: str):
    """Self-service wallet top-up: create a Razorpay payment link tagged with the
    tenant's WABA. On payment, the Razorpay webhook credits the wallet."""
    import base64
    ctx = _auth_ctx(event)
    waba_id = (body.get('wabaId') or '').strip()
    if not ctx['isAdmin']:
        waba_id = ctx['wabaId']
    if not waba_id:
        return cors_response(400, {'error': 'wabaId required'}, origin)
    try:
        amount = float(body.get('amount') or 0)
    except (TypeError, ValueError):
        return cors_response(400, {'error': 'Invalid amount'}, origin)
    if amount <= 0:
        return cors_response(400, {'error': 'positive amount required'}, origin)

    key_id, key_secret = _razorpay_creds()
    if not key_id or not key_secret:
        return cors_response(501, {'error': 'Razorpay API keys not configured. Add key_id/key_secret to wecare/razorpay/api to enable customer-service top-up.'}, origin)

    # Reserve a durable top-up INTENT before the payment link exists. The Razorpay webhook binds
    # the eventual capture to this stored intent (customer WABA + exact amount) and refuses to
    # credit anything it cannot bind - so the event body's notes are never the authority for who
    # is credited or how much. See razorpay-webhook._handle_wallet_topup_captured.
    from lambda_utils.ecommerce import order_keys
    amount_paise = int(round(amount * 100))
    try:
        keys_table = boto3.resource('dynamodb', region_name=REGION).Table(
            order_keys.commerce_keys_table_name())
        reference_id = order_keys.allocate_payment_reference(
            keys_table, payment_attempt_id=order_keys.new_payment_attempt_id(),
            extra={'kind': 'TOPUP_PAYREF', 'wabaId': waba_id})
        order_keys.reserve_topup_intent(
            keys_table, reference_id=reference_id, waba_id=waba_id,
            amount_paise=amount_paise, currency='INR')
    except Exception as e:  # noqa: BLE001
        logger.error(json.dumps({'event': 'partner_topup_intent_error',
                                 'error': type(e).__name__, 'wabaId': waba_id}))
        return cors_response(502, {'success': False,
                                   'error': 'Could not reserve a top-up intent'}, origin)

    payload = {
        'amount': amount_paise, 'currency': 'INR', 'accept_partial': False,
        'description': f'WECARE wallet top-up ({waba_id})',
        'notes': {'purpose': 'wallet_topup', 'wabaId': waba_id, 'referenceId': reference_id},
        'reminder_enable': True,
    }
    auth = base64.b64encode(f'{key_id}:{key_secret}'.encode()).decode()
    req = urllib.request.Request('https://api.razorpay.com/v1/payment_links',
                                 data=json.dumps(payload).encode('utf-8'), method='POST',
                                 headers={'Authorization': f'Basic {auth}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        return cors_response(502, {'success': False, 'error': (e.read().decode()[:200] if e.fp else str(e))}, origin)
    except Exception as e:  # noqa: BLE001
        return cors_response(502, {'success': False, 'error': str(e)}, origin)
    # The webhook credits only a capture Razorpay lists under THIS link, so the link id goes on
    # the intent before anyone is handed the URL. An unbound link could never be credited.
    link_id = str(data.get('id') or '')
    try:
        if not link_id or not order_keys.bind_topup_payment_link(
                keys_table, reference_id=reference_id, payment_link_id=link_id):
            raise ValueError('payment link not bound to the intent')
    except Exception as e:  # noqa: BLE001
        logger.error(json.dumps({'event': 'partner_topup_link_bind_failed',
                                 'alert': 'TOPUP_LINK_UNBOUND', 'error': type(e).__name__,
                                 'wabaId': waba_id}))
        return cors_response(502, {'success': False,
                                   'error': 'Could not record the top-up payment link'}, origin)
    return cors_response(200, {'success': True, 'shortUrl': data.get('short_url'), 'id': link_id}, origin)


def handler(event, context):
    request_id = getattr(context, 'aws_request_id', 'local')
    origin = extract_origin(event)

    # Internal Lambda-to-Lambda metering: {action:'charge', wabaId, category, messageId, amount?}
    if event.get('action') == 'charge' and not event.get('requestContext'):
        return billing.charge(event.get('wabaId', ''), amount=event.get('amount'),
                              category=event.get('category', ''), message_id=event.get('messageId', ''),
                              note=event.get('note', ''))

    rc = event.get('requestContext', {})
    method = rc.get('http', {}).get('method') or event.get('httpMethod', 'POST')
    path = rc.get('http', {}).get('path') or event.get('rawPath', '') or event.get('path', '')
    source_ip = (rc.get('http', {}) or {}).get('sourceIp') or rc.get('identity', {}).get('sourceIp', 'unknown')
    qs = event.get('queryStringParameters') or {}

    if method == 'OPTIONS':
        return options_response(origin)

    # Keep profile and messages distinct, including stage-prefixed requests.
    # Invalid subpaths must not reach the generic tenant GET/DELETE fallback.
    _, marker, resource = path.rstrip('/').partition('/partners/')
    if marker and resource.split('/', 1)[0] in ('me', 'messages'):
        if resource not in ('me', 'messages'):
            return cors_response(404, {'error': 'Not found'}, origin)
        if method != 'GET':
            return cors_response(405, {'error': 'Method not allowed'}, origin)
        auth = _account_read(event, origin, resource)
        if auth is not None:
            return auth
        if resource == 'me':
            return _do_me(event, origin)
        return _do_messages(event, origin)

    # Partner send (auth): admin=any WABA, customer=own WABA. Wallet-gated.
    if '/partners/send' in path:
        if method != 'POST':
            return cors_response(405, {'error': 'Method not allowed'}, origin)
        auth = require_auth(event, required_role='Operator')
        if auth is not None:
            return auth
        try:
            body = json.loads(event.get('body') or '{}')
        except json.JSONDecodeError:
            return cors_response(400, {'error': 'Invalid JSON body'}, origin)
        return _do_send(event, body, origin)

    # Billing: analytics / settings / top-up / customer-service order / view wallets
    if '/partners/billing' in path:
        if method == 'GET' and resource not in ('billing', 'billing/analytics'):
            return cors_response(404, {'error': 'Not found'}, origin)
        if '/analytics' in path and method == 'GET':
            auth = _account_read(event, origin, resource)
            if auth is not None:
                return auth
            return _do_analytics(event, origin)
        if '/settings' in path and method == 'POST':
            auth = require_auth(event, required_role='Admin')
            if auth is not None:
                return auth
            try:
                body = json.loads(event.get('body') or '{}')
            except json.JSONDecodeError:
                return cors_response(400, {'error': 'Invalid JSON body'}, origin)
            return _do_settings(event, body, origin)
        if '/topup-order' in path and method == 'POST':
            auth = require_auth(event, required_role='Operator')
            if auth is not None:
                return auth
            try:
                body = json.loads(event.get('body') or '{}')
            except json.JSONDecodeError:
                return cors_response(400, {'error': 'Invalid JSON body'}, origin)
            return _do_topup_order(event, body, origin)
        if '/topup' in path and method == 'POST':
            auth = require_auth(event, required_role='Admin')
            if auth is not None:
                return auth
            try:
                body = json.loads(event.get('body') or '{}')
            except json.JSONDecodeError:
                return cors_response(400, {'error': 'Invalid JSON body'}, origin)
            return _do_topup(event, body, origin)
        if method == 'GET':
            auth = _account_read(event, origin, resource)
            if auth is not None:
                return auth
            return _do_billing_get(event, origin)
        return cors_response(405, {'error': 'Method not allowed'}, origin)

    # Tenant management: GET (role-scoped list) / DELETE (Admin-only)
    if '/partners/tenants' in path or method in ('GET', 'DELETE'):
        if method == 'DELETE':
            auth = require_auth(event, required_role='Admin')
            if auth is not None:
                return auth
            return _do_disconnect(event, (qs.get('wabaId') or '').strip(), origin)
        if method == 'GET':
            auth = require_auth(event)
            if auth is not None:
                return auth
            return _do_list(event, origin)
        return cors_response(405, {'error': 'Method not allowed'}, origin)

    # Public onboarding endpoint
    if method != 'POST':
        return cors_response(405, {'error': 'Method not allowed'}, origin)
    if not check_rate_limit('partner-onboarding', source_ip, max_per_second=2):
        return cors_response(429, {'error': 'Too many requests. Please retry shortly.'}, origin)
    try:
        body = json.loads(event.get('body') or '{}')
    except json.JSONDecodeError:
        return cors_response(400, {'error': 'Invalid JSON body'}, origin)
    return _do_onboard(body, origin, request_id)
