"""wecare-ai-workspace: staff-only API behind the /ws AI Workspace. NOT DEPLOYED (needs owner approval).

Routes (all POST/GET under /ws-ai, Cognito staff authorizer via lambda_utils.middleware.require_auth):
  GET  /ws-ai/tools        tools the caller may see, with permission text and JSON Schemas
  POST /ws-ai/tools/call   {"tool", "arguments", "mode": "direct"|"ai"|"workflow", "approval"?}  + Idempotency-Key
  GET  /ws-ai/providers    model-provider status (credential metadata + live-probe evidence only)

Uses only existing resources: AuditLogs, RateLimit, SystemConfig and AIInteractions tables; Secrets
Manager metadata (DescribeSecret). Partners are refused by the staff authorizer, so Partner tools stay
unreachable until a separate partner route and authorizer are added and approved.
"""
import json
import os
import time

import boto3
from boto3.dynamodb.conditions import Attr  # noqa: F401  (kept for scan filters when needed)
from botocore.exceptions import ClientError

import aw_exec as ex
import aw_policy as policy
import aw_tools
from lambda_utils import middleware
from lambda_utils.audit import record_audit
from lambda_utils.rate_limit import check_rate_limit
from lambda_utils.response import cors_response, extract_origin

REGION = os.environ.get("AWS_REGION", "us-east-1")
_ddb = boto3.resource("dynamodb", region_name=REGION)
_sm = boto3.client("secretsmanager", region_name=REGION)
CONFIG = os.environ.get("SYSTEM_CONFIG_TABLE", "stack-wecare-digital-SystemConfigTable")
AI_TABLE = os.environ.get("AI_INTERACTIONS_TABLE", "stack-wecare-digital-AIInteractionsTable")
AUDIT = os.environ.get("AUDIT_LOG_TABLE", "stack-wecare-digital-AuditLogsTable")
ENV = os.environ.get("WECARE_ENV", "prod")
APPROVAL_SECRET = os.environ.get("AI_APPROVAL_SECRET_ID", "")  # unset => approvals unavailable => no mutation can run


def _secret_exists(name):
    try:
        _sm.describe_secret(SecretId=name)  # metadata only
        return True
    except ClientError as e:
        return False if e.response["Error"]["Code"] == "ResourceNotFoundException" else None


def _config(key, default):
    try:
        item = _ddb.Table(CONFIG).get_item(Key={"id": key}, ConsistentRead=True).get("Item")
        return json.loads(item["value"]) if item and "value" in item else default
    except Exception:  # noqa: BLE001
        return default


def _scan(table, limit):
    try:
        return _ddb.Table(table).scan(Limit=int(limit)).get("Items", [])
    except Exception:  # noqa: BLE001
        return []


class _DynamoClaims:
    def __call__(self, key):
        import hashlib
        try:
            _ddb.Table(CONFIG).put_item(
                Item={"id": "aiidem#" + hashlib.sha256(key.encode()).hexdigest(), "expiresAt": int(time.time()) + 86400},
                ConditionExpression="attribute_not_exists(id)")
            return True
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise


def _audit(row):
    return record_audit(row["action"], actor=row["actor"], resource_type="ai_tool", resource_id=row["tool"], details=row)


def _approval_key():
    if not APPROVAL_SECRET:
        return None
    try:
        return _sm.get_secret_value(SecretId=APPROVAL_SECRET)["SecretString"].encode()
    except Exception:  # noqa: BLE001
        return None


def _pipeline():
    import ph_core
    tools = aw_tools.build_tools(
        _secret_exists, lambda: _config("ai.providerSecrets", {}), lambda: _config("ai.providerProbes", {}), lambda: _config("ai.providersEnabled", {}),
        lambda n: _scan(AI_TABLE, n), lambda n: _scan(AUDIT, n))
    deps = ex.Deps(rate_ok=lambda b, s, n: check_rate_limit("aiws:" + b, s, n, fail_closed=True),
                   audit=_audit, nonces=ph_core.NonceStore(), claim_idempotency=_DynamoClaims(),
                   approval_key=_approval_key(),
                   approver_ok=lambda approver, principal: approver in set(_config("ai.approvers", [])), env=ENV)
    return ex.Pipeline(tools, deps)


def _principal(event):
    a = event.get("_auth") or {}
    role = a.get("role")
    mfa = a.get("mfaEnrolled")
    if role == "Admin" and mfa is None:
        mfa = middleware._has_enrolled_mfa(a.get("username", ""))  # noqa: SLF001
    return policy.Principal(a.get("username", ""), role or "", mfa is True, None, None)


def _hdr(event, name):
    return next((v for k, v in (event.get("headers") or {}).items() if k.lower() == name), None)


def lambda_handler(event, context):
    origin = extract_origin(event)
    http = (event.get("requestContext") or {}).get("http") or {}
    method, path = http.get("method", "").upper(), (http.get("path") or "").rstrip("/")
    if method == "OPTIONS":
        return cors_response(204, None, origin)
    denied = middleware.require_auth(event, "Viewer")
    if denied is not None:
        return denied
    principal = _principal(event)
    try:
        pipe = _pipeline()
        if method == "GET" and path.endswith("/ws-ai/tools"):
            return cors_response(200, {"tools": pipe.catalog(principal)}, origin)
        if method == "GET" and path.endswith("/ws-ai/providers"):
            out = pipe.execute(principal, "direct", "ws.providers_status", {})
            return cors_response(200, out, origin)
        if method == "POST" and path.endswith("/ws-ai/tools/call"):
            raw = event.get("body") or ""
            if len(raw) > 64 * 1024:
                return cors_response(413, {"error": "request too large"}, origin)
            body = json.loads(raw or "{}")
            if not isinstance(body, dict) or not isinstance(body.get("tool"), str):
                return cors_response(400, {"error": "tool required"}, origin)
            out = pipe.execute(principal, body.get("mode", "direct"), body["tool"], body.get("arguments"),
                               body.get("approval"), _hdr(event, "idempotency-key"), _hdr(event, "x-correlation-id"))
            return cors_response(200, out, origin)
        return cors_response(404, {"error": "not_found"}, origin)
    except ex.ExecError as e:
        return cors_response(e.status, {"error": e.code, "message": e.message}, origin)
    except ValueError:
        return cors_response(400, {"error": "invalid_json"}, origin)
    except Exception:  # noqa: BLE001
        return cors_response(500, {"error": "server_error"}, origin)
