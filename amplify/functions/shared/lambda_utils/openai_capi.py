"""Server-side OpenAI Conversions API sender (purchase events).

Best effort and inert until the owner creates the Secrets Manager secret
`wecare/openai-conversions-api` with JSON `{"api_key": "..."}`. Every failure is swallowed:
payment processing must never depend on this module. The key is never logged.

The event id is `purchase:<paymentAttemptId>`, the same id the browser Pixel uses, so OpenAI
deduplicates on pixel id + event type + id.
Docs: https://developers.openai.com/ads/conversions-api
"""
import hashlib
import json
import os
import re
import time
import urllib.request
from typing import Any, Dict, List, Optional

from lambda_utils.logging import get_logger

logger = get_logger(__name__)

SECRET_ID = 'wecare/openai-conversions-api'
SECRET_KEY = 'api_key'
PIXEL_ID = 'SeJnm9pfoyex1LyNkDzsbM'
ENDPOINT = 'https://bzr.openai.com/v1/events'
SOURCE_URL = 'https://wecare.digital/checkout/status/'
TIMEOUT_SECONDS = 2

_UNSET = object()
_api_key_cache: Any = _UNSET  # per execution environment; '' means "no key, skip"


def _load_api_key() -> str:
    """Return the API key, or '' when absent/unreadable. Cached per container, never logged."""
    global _api_key_cache
    if _api_key_cache is not _UNSET:
        return _api_key_cache
    key = ''
    try:
        import boto3
        sm = boto3.client('secretsmanager', region_name=os.environ.get('AWS_REGION', 'us-east-1'))
        raw = sm.get_secret_value(SecretId=SECRET_ID).get('SecretString') or ''
        key = str(json.loads(raw).get(SECRET_KEY) or '').strip()
    except Exception as e:  # noqa: BLE001 - AccessDenied / ResourceNotFound / malformed JSON
        logger.info(json.dumps({'event': 'openai_capi_skipped', 'reason': 'secret_unavailable',
                                'errorType': type(e).__name__}))
        _api_key_cache = ''
        return ''
    if not key:
        logger.info(json.dumps({'event': 'openai_capi_skipped', 'reason': 'secret_empty'}))
    _api_key_cache = key
    return key


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def hash_email(email: Any) -> str:
    value = str(email or '').strip().lower()
    return _sha256(value) if value and '@' in value else ''


def hash_phone(phone: Any) -> str:
    """Digits only, no leading '+' or zeroes; must be 8-15 digits (docs: normalize before hashing)."""
    digits = re.sub(r'[\s().\-]', '', str(phone or ''))
    digits = digits.lstrip('+').lstrip('0')
    if not re.fullmatch(r'\d{8,15}', digits):
        return ''
    return _sha256(digits)


def build_event(attempt_id: str, amount_paise: int, currency: str = 'INR',
                contents: Optional[List[Dict[str, Any]]] = None, email: Any = None,
                phone: Any = None, timestamp_ms: Optional[int] = None) -> Dict[str, Any]:
    data: Dict[str, Any] = {'type': 'contents', 'amount': int(amount_paise),
                            'currency': (currency or 'INR').upper()}
    if contents:
        data['contents'] = contents
    event: Dict[str, Any] = {
        'id': f'purchase:{attempt_id}',
        'type': 'order_created',
        'timestamp_ms': int(timestamp_ms if timestamp_ms is not None else time.time() * 1000),
        'action_source': 'web',
        'source_url': SOURCE_URL,
        'data': data,
    }
    user: Dict[str, Any] = {}
    email_hash, phone_hash = hash_email(email), hash_phone(phone)
    if email_hash:
        user['emails_sha256'] = [email_hash]
    if phone_hash:
        user['phone_numbers_sha256'] = [phone_hash]
    if user:
        event['user'] = user
    return event


def send_purchase(attempt_id: str, amount_paise: Any, currency: str = 'INR',
                  contents: Optional[List[Dict[str, Any]]] = None, email: Any = None,
                  phone: Any = None) -> bool:
    """POST one order_created event. Returns True on a 2xx. Never raises."""
    try:
        attempt_id = str(attempt_id or '').strip()
        if not attempt_id:
            return False
        if isinstance(amount_paise, bool) or not isinstance(amount_paise, int) or amount_paise <= 0:
            return False
        api_key = _load_api_key()
        if not api_key:
            return False
        body = json.dumps({'events': [build_event(attempt_id, amount_paise, currency, contents,
                                                  email, phone)]}).encode('utf-8')
        request = urllib.request.Request(
            f'{ENDPOINT}?pid={PIXEL_ID}', data=body, method='POST',
            headers={'Authorization': f'Bearer {api_key}', 'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            status = getattr(response, 'status', 200)
        ok = 200 <= int(status) < 300
        logger.info(json.dumps({'event': 'openai_capi_sent' if ok else 'openai_capi_failed',
                                'status': int(status), 'eventId': f'purchase:{attempt_id}'}))
        return ok
    except Exception as e:  # noqa: BLE001 - includes HTTPError; the key is never in the message
        logger.warning(json.dumps({'event': 'openai_capi_failed', 'errorType': type(e).__name__,
                                   'status': getattr(e, 'code', None)}))
        return False
