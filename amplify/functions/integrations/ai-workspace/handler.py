"""wecare-ai-workspace: staff-only API behind the /ws AI Workspace.

Routes (Cognito staff authorizer via lambda_utils.middleware.require_auth):
  GET  /ws-ai/tools        tools the caller may see, with permission text and JSON Schemas
  POST /ws-ai/tools/call   {"tool", "arguments", "approval"?} + Idempotency-Key. Always runs in `direct` mode:
                           the execution mode is chosen by the server, never by the request body.
  GET  /ws-ai/providers    model-provider status (credential metadata + live-probe evidence only)

Uses only existing resources: AuditLogs (put + projected scan), RateLimit, SystemConfig (read, ai.* keys),
AIInteractions (projected scan) and AgentApprovals (one-use approval nonces and idempotency claims, keys
prefixed ainonce# / aiidem#). Secrets Manager is touched only with DescribeSecret (metadata).
Partners are refused by the staff authorizer, so Partner tools stay unreachable.
"""
import hashlib
import json
import os
import time

import boto3
from botocore.exceptions import ClientError

import aw_exec as ex
import aw_policy as policy
import aw_tools
from lambda_utils import middleware
from lambda_utils.audit import record_audit
from lambda_utils.response import cors_response, extract_origin

REGION = os.environ.get("AWS_REGION", "us-east-1")
_ddb = boto3.resource("dynamodb", region_name=REGION)
_sm = boto3.client("secretsmanager", region_name=REGION)
CONFIG = os.environ.get("SYSTEM_CONFIG_TABLE", "stack-wecare-digital-SystemConfigTable")
AI_TABLE = os.environ.get("AI_INTERACTIONS_TABLE", "stack-wecare-digital-AIInteractionsTable")
AUDIT = os.environ.get("AUDIT_LOG_TABLE", "stack-wecare-digital-AuditLogsTable")
APPROVALS = os.environ.get("AGENT_APPROVALS_TABLE", "stack-wecare-digital-AgentApprovalsTable")
RATE = os.environ.get("RATE_LIMIT_TABLE", "stack-wecare-digital-RateLimitTable")
ENV = os.environ.get("WECARE_ENV", "prod")
APPROVAL_SECRET = os.environ.get("AI_APPROVAL_SECRET_ID", "")  # unset => approvals unavailable => no mutation can run
MAX_BODY_BYTES = 64 * 1024


class StoreUnavailable(Exception):
    pass


def _secret_exists(name):
    try:
        _sm.describe_secret(SecretId=name)  # metadata only
        return True
    except ClientError as e:
        return False if e.response["Error"]["Code"] == "ResourceNotFoundException" else None


def _config(key, default):
    """Read an `ai.*` setting. Unreadable or malformed settings use the default (the safe, empty one)."""
    if not key.startswith("ai."):
        raise ValueError("only ai.* settings are readable")
    try:
        item = _ddb.Table(CONFIG).get_item(Key={"id": key}, ConsistentRead=True).get("Item")
        return json.loads(item["value"]) if item and "value" in item else default
    except Exception:  # noqa: BLE001
        return default


def _scan(table, limit, fields):
    """Projected scan: only the named attributes ever leave DynamoDB. An error is raised, never shown as zero rows."""
    names = {"#f%d" % i: f for i, f in enumerate(fields)}
    try:
        return _ddb.Table(table).scan(Limit=int(limit), ProjectionExpression=",".join(names),
                                      ExpressionAttributeNames=names).get("Items", [])
    except Exception as e:  # noqa: BLE001
        raise StoreUnavailable(type(e).__name__)


def _digest(prefix, key):
    return prefix + hashlib.sha256(key.encode()).hexdigest()


def _claim(prefix, key, ttl):
    """Conditional put on AgentApprovals. True only for the first claimant; any store failure fails closed."""
    try:
        _ddb.Table(APPROVALS).put_item(Item={"planHash": _digest(prefix, key), "expiresAt": int(time.time()) + ttl},
                                       ConditionExpression="attribute_not_exists(planHash)")
        return True
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return False
        raise ex.ExecError("store_unavailable", "approval store unavailable", 503)
    except Exception:  # noqa: BLE001
        raise ex.ExecError("store_unavailable", "approval store unavailable", 503)


class DynamoNonces:
    """Cross-invocation one-use approvals (the in-memory store resets on every request)."""
    def consume(self, nonce, expires_at):
        return _claim("ainonce#", str(nonce), max(60, int(expires_at) - int(time.time()) + 3600))


def _rate_ok(bucket, subject, per_minute):
    """Atomic per-minute counter on the existing RateLimit table. Fails closed."""
    now = int(time.time())
    try:
        out = _ddb.Table(RATE).update_item(
            Key={"id": "aiws:%s:%s:%d" % (bucket, hashlib.sha256(subject.encode()).hexdigest()[:24], now // 60)},
            UpdateExpression="ADD messageCount :one SET lastUpdatedAt = :ttl",
            ExpressionAttributeValues={":one": 1, ":ttl": now + 3600}, ReturnValues="UPDATED_NEW")
        return int(out["Attributes"]["messageCount"]) <= per_minute
    except Exception:  # noqa: BLE001
        return False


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
    tools = aw_tools.build_tools(
        _secret_exists, lambda: _config("ai.providerSecrets", {}), lambda: _config("ai.providerProbes", {}),
        lambda: _config("ai.providersEnabled", {}),
        lambda n: _scan(AI_TABLE, n, ("model", "costMicroUsd")),
        lambda n: _scan(AUDIT, n, ("timestamp", "action", "userId", "resourceType", "resourceId")))
    deps = ex.Deps(rate_ok=_rate_ok, audit=_audit, nonces=DynamoNonces(),
                   claim_idempotency=lambda k: _claim("aiidem#", k, 86400),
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
        return cors_response(204, {}, origin)
    denied = middleware.require_auth(event, "Viewer")
    if denied is not None:
        return denied
    principal = _principal(event)
    try:
        pipe = _pipeline()
        if method == "GET" and path.endswith("/ws-ai/tools"):
            return cors_response(200, {"tools": pipe.catalog(principal)}, origin)
        if method == "GET" and path.endswith("/ws-ai/providers"):
            return cors_response(200, pipe.execute(principal, "direct", "ws.providers_status", {}), origin)
        if method == "POST" and path.endswith("/ws-ai/tools/call"):
            raw = event.get("body") or ""
            if len(raw.encode("utf-8")) > MAX_BODY_BYTES:
                return cors_response(413, {"error": "request too large"}, origin)
            try:
                body = json.loads(raw or "{}")
            except json.JSONDecodeError:
                return cors_response(400, {"error": "invalid_json"}, origin)
            if not isinstance(body, dict) or not isinstance(body.get("tool"), str):
                return cors_response(400, {"error": "tool required"}, origin)
            out = pipe.execute(principal, "direct", body["tool"], body.get("arguments"),
                               body.get("approval"), _hdr(event, "idempotency-key"), _hdr(event, "x-correlation-id"))
            return cors_response(200, out, origin)
        return cors_response(404, {"error": "not_found"}, origin)
    except ex.ExecError as e:
        return cors_response(e.status, {"error": e.code, "message": e.message}, origin)
    except StoreUnavailable:
        return cors_response(503, {"error": "store_unavailable"}, origin)
    except Exception:  # noqa: BLE001
        return cors_response(500, {"error": "server_error"}, origin)
