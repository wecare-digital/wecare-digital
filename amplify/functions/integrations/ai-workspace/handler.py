"""wecare-ai-workspace: staff-only API behind the /ws AI Workspace. NOT DEPLOYED (needs owner approval).
Routes (HTTP API zllr9lrg7j, Cognito staff authorizer via lambda_utils.middleware.require_auth; exact routes):
  GET  /ws-ai/tools                 tools the caller may see: governance fields + JSON Schemas
  POST /ws-ai/tools/call            {"tool","arguments","approvalId"?} + Idempotency-Key. Runs in `direct` mode (the
                                    mode is chosen by the server). A non-read tool without approvalId files a pending
                                    approval and returns 202; it never runs on the first call.
  GET  /ws-ai/providers             verified provider status (credential metadata + live-probe evidence only)
  POST /ws-ai/providers/test        {"provider"} administrator test connection: one minimal real inference call, recorded in
                                    ai.providerProbes (Admin + MFA + recent sign-in, rate limited, allow-listed model only)
  GET  /ws-ai/models                provider/model allow-list from SystemConfig for the chat selector
  POST /ws-ai/chat                  starts one chat turn: records it (queued), invokes this same Lambda asynchronously
                                    (InvocationType=Event) and returns at once; {"async": false} runs the old one-shot path
  POST /ws-ai/chat/cancel           {"requestId"}   honoured between provider chunks
  GET  /ws-ai/chat/status           ?requestId=&offset=   state plus the text after offset (the turn's owner only)
  GET  /ws-ai/conversations         ?q=&limit=      the caller's own conversations; q searches title and messages
  GET  /ws-ai/conversation          ?id=
  GET  /ws-ai/approvals             inbox: own requests, plus pending ones for permitted approvers
  POST /ws-ai/approvals/decide      {"approvalId","decision":"approve"|"reject"}  (human Admin + MFA, not the requester)
  GET  /ws-ai/executions            the caller's own tool/chat execution history from the audit log
Third entry point, not HTTP: {"source":"wecare.ai-workspace.chat-turn","turnKey":"aiws#req#<40 hex>"} is the self-invoked
worker for a queued chat turn (the function's own role holds lambda:InvokeFunction on this function only).
Fourth entry point, not HTTP: an EventBridge rule or Scheduler target that invokes this function with
{"source":"wecare.ai-workspace.workflow","workflow":"<name>"} runs a workflow defined in SystemConfig `ai.workflows`
through the same pipeline in `workflow` mode as a service identity (read-only: a service has no MFA).
Fifth entry point, not HTTP: {"source":"wecare.ai-workspace.probe"} refreshes the live probes of the providers an administrator
listed in `ai.probes.scheduled` (default none) when their last probe is older than 20 h (healthy) or 1 h (failing).
Uses only existing resources: AuditLogs, RateLimit (rate limit + daily spend ledger), SystemConfig (read, ai.* keys),
AIInteractions (conversations, request/usage rows), AgentApprovals (approvals, idempotency claims). Secrets Manager:
DescribeSecret for status; GetSecretValue only inside the gateway for the two named provider API keys.
"""
import base64
import hashlib
import json
import os
import time
import boto3
from botocore.exceptions import ClientError
import aw_approvals as ap
import aw_chat
import aw_exec as ex
import aw_google
import aw_models as models
import aw_policy as policy
import aw_probes
import aw_providers
import aw_store as store
import aw_tools
import aw_tools_google
from lambda_utils import middleware
from lambda_utils.audit import record_audit
from lambda_utils.response import cors_response, extract_origin
REGION = os.environ.get("AWS_REGION", "us-east-1")
_ddb = boto3.resource("dynamodb", region_name=REGION)
_sm = boto3.client("secretsmanager", region_name=REGION)
_lambda = boto3.client("lambda", region_name=REGION)
CONFIG = os.environ.get("SYSTEM_CONFIG_TABLE", "stack-wecare-digital-SystemConfigTable")
AI_TABLE = os.environ.get("AI_INTERACTIONS_TABLE", "stack-wecare-digital-AIInteractionsTable")
AUDIT = os.environ.get("AUDIT_LOG_TABLE", "stack-wecare-digital-AuditLogsTable")
APPROVALS = os.environ.get("AGENT_APPROVALS_TABLE", "stack-wecare-digital-AgentApprovalsTable")
RATE = os.environ.get("RATE_LIMIT_TABLE", "stack-wecare-digital-RateLimitTable")
ENV = os.environ.get("WECARE_ENV", "prod")
MAX_BODY_BYTES = 64 * 1024
WORKFLOW_SOURCE = "wecare.ai-workspace.workflow"
CHAT_TURN_SOURCE = "wecare.ai-workspace.chat-turn"
PROBE_SOURCE = "wecare.ai-workspace.probe"
_self = {"arn": os.environ.get("AI_WORKSPACE_SELF_ARN", "")}
StoreUnavailable = store.StoreUnavailable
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
def _config_strict(key, default):
    """Like _config, but a read failure raises: restrictive settings (roles, caps) must never fall open."""
    if not key.startswith("ai."):
        raise ValueError("only ai.* settings are readable")
    try:
        item = _ddb.Table(CONFIG).get_item(Key={"id": key}, ConsistentRead=True).get("Item")
    except Exception as e:  # noqa: BLE001
        raise store.unavailable(e, "GetItem", CONFIG)
    try:
        return json.loads(item["value"]) if item and "value" in item else default
    except (ValueError, TypeError) as e:
        raise StoreUnavailable(type(e).__name__)
def _scan(table, limit, fields):
    """Projected scan: only the named attributes ever leave DynamoDB. An error is raised, never shown as zero rows."""
    names = {"#f%d" % i: f for i, f in enumerate(fields)}
    try:
        return _ddb.Table(table).scan(Limit=int(limit), ProjectionExpression=",".join(names),
                                      ExpressionAttributeNames=names).get("Items", [])
    except Exception as e:  # noqa: BLE001
        raise store.unavailable(e, "Scan", table)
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
STEP_UP_DEFAULT_SECONDS = 900
STEP_UP_MIN_SECONDS, STEP_UP_MAX_SECONDS = 60, 3600
def _token_auth_time(event):
    """Epoch seconds of the sign-in that produced the caller's access token: `auth_time`, else `iat`. The token was already
    verified by require_auth (Cognito GetUser, pool and client pin), so its payload is read here WITHOUT re-verifying the
    signature and is used only to age the sign-in. Returns None when absent or unreadable (callers treat that as stale)."""
    raw = _hdr(event, "authorization") or ""
    token = raw[7:] if raw[:7].lower() == "bearer " else raw
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        claims = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except (ValueError, TypeError):
        return None
    if not isinstance(claims, dict):
        return None
    for k in ("auth_time", "iat"):
        v = claims.get(k)
        if isinstance(v, int) and not isinstance(v, bool) and v > 0:
            return v
    return None
def _require_recent_sign_in(event):
    """Step-up for deciding approvals: the sign-in must be at most `ai.approvals.stepUpSeconds` old (default 900 s;
    values outside 60..3600 use the default). A store failure raises (503), never lets the decision through."""
    window = _config_strict("ai.approvals.stepUpSeconds", STEP_UP_DEFAULT_SECONDS)
    if not isinstance(window, int) or isinstance(window, bool) or not STEP_UP_MIN_SECONDS <= window <= STEP_UP_MAX_SECONDS:
        window = STEP_UP_DEFAULT_SECONDS
    at, now = _token_auth_time(event), int(time.time())
    if at is None or at > now + 60 or now - at > window:
        raise ex.ExecError("step_up_required", "Sign in again to approve or reject: this action needs a sign-in from the last %d minutes." % max(1, window // 60), 401)
READ_ROUTES = ("/ws-ai/executions", "/ws-ai/approvals", "/ws-ai/conversations", "/ws-ai/conversation", "/ws-ai/models")
READ_PER_MINUTE = 60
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
def _counter(key):
    try:
        item = _ddb.Table(RATE).get_item(Key={"id": key}, ConsistentRead=True).get("Item") or {}
    except Exception as e:  # noqa: BLE001
        raise store.unavailable(e, "GetItem", RATE)
    return int(item.get("spentMicro", 0) or 0)
def _budget_view(subject, is_admin):
    """Spend counters the Ledger enforces (aiws:budget:*) with the configured limits. Global day/month totals only for administrators."""
    cfg = _config_strict("ai.budget", {}) or {}
    day = time.strftime("%Y%m%d", time.gmtime())
    who = hashlib.sha256(subject.encode()).hexdigest()[:24]
    out = {"day": day, "month": day[:6], "currency": "micro-USD",
           "own": {"spentToday": _counter("aiws:budget:u:%s:%s" % (who, day)), "dailyLimit": cfg.get("perUserDailyMicro")}}
    if is_admin:
        out["global"] = {"spentToday": _counter("aiws:budget:all:" + day), "dailyLimit": cfg.get("dailyMicro"),
                         "spentThisMonth": _counter("aiws:budget:month:" + day[:6]), "monthlyLimit": cfg.get("monthlyMicro")}
    return out
HEALTH_TTL_SECONDS = 90 * 86400
def _health_record(tool, ok):
    """Per-tool health on the existing RateLimit table (aiws: prefix grant): one row per tool, so the catalog reads N bounded items
    instead of scanning the audit log. Best effort; the pipeline ignores a failure here."""
    now = int(time.time())
    at = "lastSuccessAt" if ok else "lastErrorAt"
    cnt = "okCount" if ok else "errorCount"
    _ddb.Table(RATE).update_item(Key={"id": "aiws:toolhealth:" + tool}, UpdateExpression="ADD %s :one SET %s = :t, lastUpdatedAt = :ttl" % (cnt, at),
                                 ExpressionAttributeValues={":one": 1, ":t": now, ":ttl": now + HEALTH_TTL_SECONDS})
def _health_read(tool):
    item = _ddb.Table(RATE).get_item(Key={"id": "aiws:toolhealth:" + tool}).get("Item")
    return {k: int(item[k]) for k in ("lastSuccessAt", "lastErrorAt", "okCount", "errorCount") if k in item} if item else None
def _approvals():
    approvers = lambda: set(x for x in _config("ai.approvers", []) if isinstance(x, str))  # noqa: E731
    return ap.ApprovalService(store.ApprovalStore(_ddb.Table(APPROVALS)), lambda subject: subject in approvers())
def _pipeline():
    tools = aw_tools.build_tools(
        _secret_exists, lambda: _config("ai.providerSecrets", {}), lambda: _config("ai.providerProbes", {}),
        lambda: _config("ai.providersEnabled", {}),
        lambda n: _scan(AI_TABLE, n, ("model", "costMicroUsd", "kind", "userId")),
        lambda n: _scan(AUDIT, n, ("timestamp", "action", "userId", "resourceType", "resourceId")), budget_view=_budget_view,
        google=aw_tools_google.GoogleContext(_google_api_key, lambda: _google()))
    deps = ex.Deps(rate_ok=_rate_ok, audit=_audit, claim_idempotency=lambda k: _claim("aiidem#", k, 86400),
                   approvals=_approvals(), env=ENV, health_record=_health_record, health_read=_health_read)
    return ex.Pipeline(tools, deps)
# ---- model gateway wiring ----------------------------------------------------------------------------------
def _verified():
    """Per provider: True only when a fresh (<24 h) successful live probe exists AND, for key-based providers, the registered
    credential's secret exists (metadata check). Uses the real credential registry, never a dummy checker."""
    probes = _config("ai.providerProbes", {})
    registry = _config("ai.providerSecrets", {})
    rows = aw_providers.provider_status(_secret_exists, probes if isinstance(probes, dict) else {}, {},
                                        None, registry if isinstance(registry, dict) else {})
    return {r["id"]: r["status"] == "connected" for r in rows}
def _gateway_config():
    return models.config_from_settings(_config("ai.models", {}), _config("ai.prices", {}), _config_strict("ai.budget", {}),
                                       _config("ai.providersEnabled", {}), _verified())
# Field names the platform hub already reads from these secrets (ph_registry.py), so one secret serves both.
_SECRET_FIELDS = {"openai": ("OPENAI_API_KEY", "api_key"), "anthropic": ("ANTHROPIC_API_KEY", "api_key")}
def _secret_key(provider, raw):
    """The API key from a secret string: plain text, or the JSON object the hub uses ({"OPENAI_API_KEY": ...}). Errors never
    include the secret text."""
    text = raw.strip() if isinstance(raw, str) else ""
    if text[:1] not in ("{", "["):
        if text:
            return text
        raise LookupError("credential is empty")
    try:
        obj = json.loads(text)
    except ValueError:
        raise LookupError("credential is malformed")
    for field in _SECRET_FIELDS.get(provider, ("api_key",)):
        v = obj.get(field) if isinstance(obj, dict) else None
        if isinstance(v, str) and v.strip():
            return v.strip()
    raise LookupError("credential has no usable key field")
def _api_key(provider):
    def get():
        sid = (_config("ai.providerSecrets", {}) or {}).get(provider)
        if not isinstance(sid, str) or not (sid == "wecare/ai/" + provider or sid.startswith("wecare/ai/" + provider + "-")):
            raise LookupError("no credential registered")
        return _secret_key(provider, _sm.get_secret_value(SecretId=sid)["SecretString"])
    return get
def _google_api_key(secret_id):
    """Restricted Google API key for the Maps/PageSpeed tools. Only the two secrets aw_tools_google names can be read here."""
    if secret_id not in aw_tools_google.SECRET_IDS:
        raise LookupError("credential not allowed")
    try:
        return _secret_key("google", _sm.get_secret_value(SecretId=secret_id)["SecretString"])
    except ClientError:
        raise LookupError("credential unreadable")
# Vertex AI / Gemini token: AWS role -> Google Workload Identity Federation -> service-account impersonation (aw_google).
# No Google key exists anywhere; a failure raises LookupError and the reason is in _google.last_error and the log.
_google = aw_google.GoogleTokenSource(lambda: _config_strict("ai.google", {}), region=REGION)
def _google_token():
    return _google()
def _invoke_turn(turn_key):
    """Fire-and-forget the worker for a queued turn on this same function (alias included). Raises on failure."""
    arn = _self["arn"] or os.environ.get("AWS_LAMBDA_FUNCTION_NAME", "")
    if not arn:
        raise RuntimeError("no function to invoke")
    _lambda.invoke(FunctionName=arn, InvocationType="Event", Payload=json.dumps({"source": CHAT_TURN_SOURCE, "turnKey": turn_key}).encode())
def _adapters():
    google = _config("ai.google", {}) or {}
    bedrock = {}
    adapters = {
        "bedrock": models.bedrock_adapter(lambda: bedrock.setdefault("c", boto3.client("bedrock-runtime", region_name=REGION))),
        "openai": models.openai_adapter(_api_key("openai")),
        "anthropic": models.anthropic_adapter(_api_key("anthropic")),
    }
    vertex = models.vertex_adapter(_google_token, str(google.get("project", "")), str(google.get("location", "")))
    adapters["vertex"] = adapters["gemini"] = vertex   # both ids are the Vertex AI endpoint; there is no Gemini Developer API path
    return adapters, bedrock
def _gateway(per_user_limit, monthly_limit=None):
    adapters, bedrock = _adapters()
    streams = {
        "bedrock": models.bedrock_stream_adapter(lambda: bedrock.setdefault("c", boto3.client("bedrock-runtime", region_name=REGION))),
        "openai": models.openai_stream_adapter(_api_key("openai")),
        "anthropic": models.anthropic_stream_adapter(_api_key("anthropic")),
    }   # Vertex and Gemini have no streaming adapter: the gateway delivers its whole reply as one chunk
    return models.Gateway(adapters, _gateway_config, store.Ledger(_ddb.Table(RATE), per_user_limit, monthly_limit_micro=monthly_limit), streams)
# ---- live provider probes (evidence behind ai.providerProbes) --------------------------------------------------
def _probe_one(provider, model, adapters):
    _google.last_error = None
    result = aw_probes.run_probe(provider, model, adapters[provider], reason=lambda: _google.last_error if provider in ("vertex", "gemini") else None)
    aw_probes.record(_ddb.Table(CONFIG), provider, result)
    print(json.dumps({"event": "ai_workspace_probe", "provider": provider, "ok": result["ok"], "model": model,
                      "latencyMs": result["latencyMs"], "detail": result["detail"]}))
    return result
def _test_provider(principal, event):
    """Administrator-triggered test connection: one minimal real inference call, recorded as evidence. Admin + MFA + a recent
    sign-in, rate limited, one call per provider per minute, allow-listed model only, audit intent recorded first."""
    if not principal.valid() or principal.role != "Admin" or not principal.mfa:
        raise ex.ExecError("forbidden", "an administrator with MFA is required", 403)
    _require_recent_sign_in(event)
    body = _json_body(event)
    provider = body.get("provider")
    if provider not in models.SUPPORTED:
        raise ex.ExecError("bad_request", "provider must be one of: " + ", ".join(models.SUPPORTED), 400)
    if not _rate_ok("probe", principal.subject, 3):
        raise ex.ExecError("rate_limited", "too many test connections; wait a minute", 429)
    try:
        model = aw_probes.pick_model(_gateway_config(), provider, body.get("model"))
    except aw_probes.ProbeError as e:
        raise ex.ExecError(e.code, e.message, e.status)
    probes = _config_strict("ai.providerProbes", {})
    now = int(time.time())
    if aw_probes.too_soon(provider, probes if isinstance(probes, dict) else {}, now):
        raise ex.ExecError("rate_limited", "this provider was tested less than a minute ago", 429)
    if not _audit({"action": "ai_workspace.provider_test", "actor": principal.subject, "tool": "provider_test", "provider": provider,
                   "model": model, "mode": "direct", "outcome": "pending"}):
        raise ex.ExecError("audit_unavailable", "audit log unavailable; refusing to run a paid test", 503)
    adapters, _ = _adapters()
    try:
        result = _probe_one(provider, model, adapters)
    except RuntimeError:
        raise ex.ExecError("store_unavailable", "the test ran but its result could not be recorded; the provider stays unverified", 503)
    _audit({"action": "ai_workspace.provider_test", "actor": principal.subject, "tool": "provider_test", "provider": provider,
            "model": model, "mode": "direct", "outcome": "ok" if result["ok"] else "failed"})
    return {"provider": provider, "probe": result, "recorded": True}
def run_probes(event, config=_config_strict):
    """Non-HTTP entry (EventBridge Scheduler): refreshes the probes of providers listed in `ai.probes.scheduled` (empty by
    default, so no scheduled spend until an administrator opts in). Authorization is the Lambda resource policy; an
    HTTP-shaped event can never take this path."""
    if event.get("source") != PROBE_SOURCE or "requestContext" in event or "headers" in event:
        return None
    if event.get("action") == "identity":   # direct invoke only: does the runtime role session equal the exact subject Google trusts?
        try:
            return {"ok": True, **aw_google.runtime_identity(boto3.client("sts", region_name=REGION))}
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": type(e).__name__}
    try:
        wanted = aw_probes.scheduled_providers(config("ai.probes", {}))
        if isinstance(event.get("providers"), list):   # operator-invoked one-off: an explicit subset, run now instead of waiting for freshness
            wanted = [p for p in event["providers"] if p in models.SUPPORTED]
        force = event.get("force") is True
        probes = config("ai.providerProbes", {})
        probes = probes if isinstance(probes, dict) else {}
        cfg, adapters, now, out = _gateway_config(), _adapters()[0], int(time.time()), {}
        for provider in wanted:
            if not force and not aw_probes.due(provider, probes, now):
                out[provider] = "fresh"
                continue
            try:
                out[provider] = "ok" if _probe_one(provider, aw_probes.pick_model(cfg, provider), adapters)["ok"] else "failed"
            except aw_probes.ProbeError as e:
                out[provider] = e.code
            except RuntimeError:
                out[provider] = "not_recorded"
        return {"ok": True, "providers": out}
    except Exception as e:  # noqa: BLE001 - never raise: Lambda would retry an async invocation
        print(json.dumps({"event": "ai_workspace_probe_error", "type": type(e).__name__}))
        return {"ok": False, "error": type(e).__name__}
def _chat_service(pipe):
    chat_cfg = _config_strict("ai.chat", {}) or {}
    if not isinstance(chat_cfg, dict):
        raise StoreUnavailable("ai.chat malformed")
    roles = [r for r in chat_cfg.get("roles", ["Admin", "Operator"]) if r in ("Admin", "Operator")] if isinstance(chat_cfg.get("roles", []), list) else ["Admin"]
    rpm = chat_cfg.get("ratePerMinute", 10)
    rpm = rpm if isinstance(rpm, int) and 1 <= rpm <= 60 else 10
    budget_cfg = _config_strict("ai.budget", {}) or {}
    per_user = budget_cfg.get("perUserDailyMicro") if isinstance(budget_cfg, dict) else None
    per_user = per_user if isinstance(per_user, int) and not isinstance(per_user, bool) and per_user >= 0 else None
    monthly = budget_cfg.get("monthlyMicro") if isinstance(budget_cfg, dict) else None
    monthly = monthly if isinstance(monthly, int) and not isinstance(monthly, bool) and monthly >= 0 else None
    return aw_chat.ChatService(_gateway(per_user, monthly), store.DynStore(_ddb.Table(AI_TABLE), "id", ""), pipe, _rate_ok, _audit, roles, rpm,
                               invoke=_invoke_turn)
def _model_catalog(principal):
    cfg = _gateway_config()
    probes = _config("ai.providerProbes", {})
    rows = aw_providers.provider_status(_secret_exists, probes if isinstance(probes, dict) else {}, cfg.enabled, None, _config("ai.providerSecrets", {}))
    out = []
    for r in rows:
        usable = r["id"] in models.SUPPORTED and cfg.enabled.get(r["id"], False) and (
            r["id"] not in models.REQUIRES_VERIFICATION or (cfg.verified or {}).get(r["id"], False))
        out.append({"id": r["id"], "name": r["name"], "status": r["status"], "detail": r["detail"], "enabled": r["enabled"],
                    "selectable": bool(usable), "models": cfg.allow.get(r["id"], []) if usable else [],
                    "dataClasses": cfg.data_classes.get(r["id"], []) if usable else []})
    return {"providers": out, "dailyLimitConfigured": cfg.daily_limit_micro is not None}
def _executions(principal, limit=50):
    """The caller's own tool and chat runs, from the audit log (never other users' rows)."""
    names = {"#u": "userId", "#t": "resourceType", "#ts": "timestamp", "#d": "details", "#r": "resourceId"}
    base = {"FilterExpression": "#t = :t", "ProjectionExpression": "#ts,#d,#r", "ExpressionAttributeNames": names}
    def run(op, kw):
        out = []
        for _ in range(10):
            page = op(**kw)
            out.extend(page.get("Items", []))
            if len(out) >= 500 or "LastEvaluatedKey" not in page:
                break
            kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]
        return out
    table = _ddb.Table(AUDIT)
    try:
        try:   # the caller's own rows straight from the userId-timestamp index (owner-created, see the deploy runbook)
            items = run(table.query, {**base, "IndexName": store.INDEX_AUDIT_USER, "KeyConditionExpression": "#u = :u",
                                      "ScanIndexForward": False, "ExpressionAttributeValues": {":u": principal.subject, ":t": "ai_tool"}})
        except Exception as e:  # noqa: BLE001 - no index yet (or Query denied): log why, then a bounded filtered Scan
            store.unavailable(e, "Query", AUDIT, store.INDEX_AUDIT_USER)
            try:
                items = run(table.scan, {**base, "FilterExpression": "#u = :u AND #t = :t",
                                         "ExpressionAttributeValues": {":u": principal.subject, ":t": "ai_tool"}})
            except Exception as e2:  # noqa: BLE001
                raise store.unavailable(e2, "Scan", AUDIT)
    except StoreUnavailable:
        raise
    except Exception as e:  # noqa: BLE001
        raise store.unavailable(e, "Query", AUDIT)
    rows = []
    for it in items:
        try:
            d = json.loads(it.get("details") or "{}")
        except ValueError:
            d = {}
        if d.get("decision") == "intent":
            continue
        rows.append({"at": it.get("timestamp"), "tool": it.get("resourceId"), "mode": d.get("mode"), "decision": d.get("decision"),
                     "outcome": d.get("outcome"), "risk": d.get("risk"), "correlationId": d.get("correlationId"),
                     "requestId": d.get("requestId"), "costMicroUsd": d.get("costMicroUsd")})
    return sorted(rows, key=lambda r: str(r["at"]), reverse=True)[:limit]
# ---- request plumbing ----------------------------------------------------------------------------------------
def _principal(event):
    a = event.get("_auth") or {}
    role = a.get("role")
    mfa = a.get("mfaEnrolled")
    if role in ("Admin", "Operator") and mfa is None:
        mfa = middleware._has_enrolled_mfa(a.get("username", ""))  # noqa: SLF001
    return policy.Principal(a.get("username", ""), role or "", mfa is True, None, None)
def _hdr(event, name):
    return next((v for k, v in (event.get("headers") or {}).items() if k.lower() == name), None)
def _out(status, body, origin):
    r = cors_response(status, body, origin)
    r["headers"] = {**r.get("headers", {}), "Cache-Control": "no-store", "Pragma": "no-cache"}  # never cacheable by a browser or proxy
    return r
def _json_body(event):
    raw = event.get("body") or ""
    if len(raw.encode("utf-8")) > MAX_BODY_BYTES:
        raise ex.ExecError("too_large", "request too large", 413)
    try:
        body = json.loads(raw or "{}")
    except json.JSONDecodeError:
        raise ex.ExecError("invalid_json", "invalid JSON", 400)
    if not isinstance(body, dict):
        raise ex.ExecError("bad_request", "JSON object required", 400)
    return body
def run_workflow(event, pipe=None, config=_config):
    """Non-HTTP entry (EventBridge/Scheduler). Authorization is the Lambda resource policy (who may invoke) PLUS the
    allow-list in `ai.workflows`; an HTTP-shaped event can never take this path."""
    if event.get("source") != WORKFLOW_SOURCE or "requestContext" in event or "headers" in event:
        return None
    name = event.get("workflow")
    d = (config("ai.workflows", {}) or {}).get(name) if isinstance(name, str) else None
    if not isinstance(d, dict) or d.get("enabled") is not True or not isinstance(d.get("tool"), str) or not isinstance(d.get("arguments", {}), dict):
        return {"ok": False, "error": "unknown_or_disabled_workflow"}
    role = d.get("asRole") if d.get("asRole") in ("Viewer", "Operator") else "Viewer"
    key = event.get("idempotencyKey") or "wf-%s-%s" % (name, event.get("time", ""))
    principal = policy.Principal("svc:" + name, role, False, None, None)
    try:
        out = (pipe or _pipeline()).execute(principal, "workflow", d["tool"], d.get("arguments", {}), event.get("approvalId"),
                                           key if isinstance(key, str) and 8 <= len(key) <= 128 else None, None)
        return {"ok": True, "status": out.get("status", "completed"), "correlationId": out["correlationId"]}
    except ex.ExecError as e:
        return {"ok": False, "error": e.code}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": type(e).__name__}
def run_chat_turn(event, make_service=None):
    """Non-HTTP entry: the self-invoked Event for a queued chat turn. An HTTP-shaped event can never take this path, and
    the turn runs only if its stored record is queued (so a duplicate delivery or a forged key does nothing)."""
    if event.get("source") != CHAT_TURN_SOURCE or "requestContext" in event or "headers" in event:
        return None
    try:
        svc = make_service() if make_service else _chat_service(_pipeline())
        return svc.run_turn(event.get("turnKey"))
    except Exception as e:  # noqa: BLE001 - never raise: Lambda would retry an async invocation
        return {"ok": False, "error": type(e).__name__}
def lambda_handler(event, context):
    arn = getattr(context, "invoked_function_arn", None)
    if isinstance(arn, str) and arn.startswith("arn:"):
        _self["arn"] = arn
    turn = run_chat_turn(event)
    if turn is not None:
        return turn
    wf = run_workflow(event)
    if wf is not None:
        return wf
    pr = run_probes(event)
    if pr is not None:
        return pr
    # Identity only ever comes from require_auth below. A caller-supplied `_auth` (possible on a direct Lambda
    # invoke) is discarded, and an event without an API Gateway context is refused: require_auth skips such
    # events as "internal", which would otherwise let a forged principal through.
    event.pop("_auth", None)
    origin = extract_origin(event)
    if not (event.get("requestContext") or {}).get("apiId"):
        return cors_response(401, {"error": "unauthorized"}, origin)
    http = (event.get("requestContext") or {}).get("http") or {}
    method, path = http.get("method", "").upper(), (http.get("path") or "").rstrip("/")
    if method == "OPTIONS":
        return cors_response(204, {}, origin)
    denied = middleware.require_auth(event, "Viewer")
    if denied is not None:
        return denied
    if not isinstance(event.get("_auth"), dict):
        return cors_response(401, {"error": "unauthorized"}, origin)
    principal = _principal(event)
    route = path[path.rfind("/ws-ai/"):] if "/ws-ai/" in path else ""
    if method == "GET" and route in READ_ROUTES and not _rate_ok("read", principal.subject, READ_PER_MINUTE):
        return _out(429, {"error": "rate_limited"}, origin)
    qs = event.get("queryStringParameters") or {}
    cid = _hdr(event, "x-correlation-id")
    try:
        pipe = _pipeline()
        if (method, route) == ("GET", "/ws-ai/tools"):
            return _out(200, {"tools": pipe.catalog(principal)}, origin)
        if (method, route) == ("GET", "/ws-ai/providers"):
            return _out(200, pipe.execute(principal, "direct", "ws.providers_status", {}), origin)
        if (method, route) == ("POST", "/ws-ai/providers/test"):
            return _out(200, _test_provider(principal, event), origin)
        if (method, route) == ("POST", "/ws-ai/tools/call"):
            body = _json_body(event)
            if not isinstance(body.get("tool"), str):
                return _out(400, {"error": "tool required"}, origin)
            out = pipe.execute(principal, "direct", body["tool"], body.get("arguments"), body.get("approvalId"),
                               _hdr(event, "idempotency-key"), cid)
            return _out(202 if out.get("status") == "approval_pending" else 200, out, origin)
        if (method, route) == ("GET", "/ws-ai/models"):
            if not principal.valid() or principal.role not in ("Admin", "Operator"):
                return _out(403, {"error": "forbidden"}, origin)
            return _out(200, _model_catalog(principal), origin)
        if route.startswith("/ws-ai/chat") or route.startswith("/ws-ai/conversation"):
            chat = _chat_service(pipe)
            if (method, route) == ("POST", "/ws-ai/chat"):
                body = _json_body(event)
                if body.get("async") is False:
                    return _out(200, chat.chat(principal, body, cid), origin)
                return _out(202, chat.start(principal, body, cid), origin)
            if (method, route) == ("POST", "/ws-ai/chat/cancel"):
                return _out(200, chat.cancel(principal, _json_body(event).get("requestId")), origin)
            if (method, route) == ("GET", "/ws-ai/chat/status"):
                return _out(200, chat.status(principal, qs.get("requestId"), int(qs["offset"]) if str(qs.get("offset", "")).isdigit() else 0), origin)
            if (method, route) == ("GET", "/ws-ai/conversations"):
                limit = int(qs["limit"]) if str(qs.get("limit", "")).isdigit() else 50
                return _out(200, {"conversations": chat.list_conversations(principal, qs.get("q"), limit)}, origin)
            if (method, route) == ("GET", "/ws-ai/conversation"):
                return _out(200, chat.get_conversation(principal, qs.get("id")), origin)
        if (method, route) == ("GET", "/ws-ai/approvals"):
            if not principal.valid():
                return _out(401, {"error": "unauthenticated"}, origin)
            return _out(200, {"approvals": pipe.deps.approvals.inbox(principal)}, origin)
        if (method, route) == ("POST", "/ws-ai/approvals/decide"):
            body = _json_body(event)
            if principal.valid() and principal.role == "Admin":   # other roles get the normal 403 from decide()
                _require_recent_sign_in(event)
            # Record the intent first: a decision is never applied when the audit store cannot take the record.
            if not _audit({"action": "ai_workspace.approval", "actor": principal.subject, "tool": "approval", "approvalId": str(body.get("approvalId"))[:80],
                           "decision": str(body.get("decision"))[:16], "mode": "direct", "outcome": "pending"}):
                raise ex.ExecError("audit_unavailable", "audit log unavailable; refusing to record a decision", 503)
            rec = pipe.deps.approvals.decide(principal, body.get("approvalId"), body.get("decision"))
            _audit({"action": "ai_workspace.approval", "actor": principal.subject, "tool": rec.get("tool", ""), "approvalId": rec.get("id"),
                    "decision": body.get("decision"), "requester": rec.get("requester"), "mode": "direct", "outcome": rec.get("status")})
            return _out(200, {"approval": rec}, origin)
        if (method, route) == ("GET", "/ws-ai/executions"):
            if not principal.valid():
                return _out(401, {"error": "unauthenticated"}, origin)
            return _out(200, {"executions": _executions(principal)}, origin)
        return _out(404, {"error": "not_found"}, origin)
    except ex.ExecError as e:
        return _out(e.status, {"error": e.code, "message": e.message}, origin)
    except (aw_chat.ChatError, ap.ApprovalError) as e:
        return _out(e.status, {"error": e.code, "message": e.message}, origin)
    except StoreUnavailable as e:
        reason = str(e)[:80] or "unknown"
        print(json.dumps({"event": "ai_workspace_store_unavailable", "route": route, "method": method, "reason": reason}))
        return _out(503, {"error": "store_unavailable",
                          "message": "Workspace storage could not be read or written (%s). Nothing was changed; try again." % reason}, origin)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"event": "ai_workspace_server_error", "route": route, "method": method, "type": type(e).__name__}))
        return _out(500, {"error": "server_error", "message": "Unexpected server error (%s)." % type(e).__name__}, origin)
