"""Platform monitor: read-only health checks run on a schedule by the existing wecare-ops-alerts Lambda.

Events handled by handler.py (IAM invoke or EventBridge only, never API Gateway):
  {"monitor": true}        run every check, store results, alert through the existing SNS topic
  {"weeklySummary": true}  send the weekly business summary through the same topic

Alerts go to SNS topic wecare-alarm-notifications, whose subscribers (this Lambda's WhatsApp path and the
email subscription) are the existing ops destinations. Nothing here messages a customer.

Every collector is read-only. Results and de-duplication state live in two SystemConfig items:
  ops.monitor.latest   what the dashboard shows (checks, summaries, counts)
  ops.monitor.state    per-check alert state and the last-seen WhatsApp number and template state
Thresholds are read from SystemConfig `ops.monitor.thresholds` (see lambda_utils/ops_monitor_core.py).
Exceptions are reduced to their type name before logging: messages can contain URLs and tokens.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any, Callable, Dict, List, Optional, Tuple

try:  # deployed zip: modules sit next to this file
    import ops_metrics as metrics
    import ops_monitor_core as core
except ImportError:  # tests and source tree
    from lambda_utils import ops_metrics as metrics
    from lambda_utils import ops_monitor_core as core

LOG = logging.getLogger()
LOG.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
PREFIX = os.environ.get("TABLE_PREFIX", "stack-wecare-digital-")
CONFIG_TABLE = os.environ.get("SYSTEM_CONFIG_TABLE", PREFIX + "SystemConfigTable")
EVENT_TABLE = os.environ.get("SYSTEM_EVENT_TABLE", PREFIX + "SystemEventTable")
RATE_TABLE = os.environ.get("RATE_LIMIT_TABLE", PREFIX + "RateLimitTable")
TOPIC_ARN = os.environ.get("OPS_MONITOR_TOPIC_ARN", "arn:aws:sns:us-east-1:775261844268:wecare-alarm-notifications")
META_SECRET = os.environ.get("META_TOKEN_SECRET", "wecare/meta-system-user-token")
RAZORPAY_SECRET = os.environ.get("RAZORPAY_API_SECRET", "wecare/razorpay/api")
GRAPH_VERSION = os.environ.get("META_API_VERSION", "v27.0")
WABA_IDS = [w.strip() for w in os.environ.get("MONITOR_WABA_IDS", "2094615664435155,2513394156072604").split(",") if w.strip().isdigit()]
BUDGET_NAME = os.environ.get("MONITOR_BUDGET_NAME", "wecare-monthly-gross")
API_ID = os.environ.get("MONITOR_API_ID", "zllr9lrg7j")
RELEASE_PROJECT = os.environ.get("MONITOR_RELEASE_PROJECT", "wecare-release-automation")
ACCOUNT_ID = os.environ.get("MONITOR_ACCOUNT_ID", "775261844268")
INBOUND_FUNCTIONS = ["wecare-inbound-whatsapp"]
RAZORPAY_FUNCTIONS = ["wecare-razorpay-webhook"]
PROVIDER_FUNCTIONS = ["wecare-outbound-whatsapp", "wecare-whatsapp-business-api", "wecare-outbound-sms",
                      "wecare-outbound-email", "wecare-invoice-engine", "wecare-commerce", "wecare-seo-tools",
                      "wecare-ai-workspace"]
MAX_ALERTS_PER_RUN = 8
HISTORY_TTL_DAYS = 90


class Clients:
    """Lazily built AWS clients. Tests pass fakes with the same attributes."""

    def __init__(self) -> None:
        self._c: Dict[str, Any] = {}

    def _get(self, name: str, kind: str = "client") -> Any:
        if name not in self._c:
            import boto3
            self._c[name] = (boto3.resource(name, region_name=REGION) if kind == "resource"
                             else boto3.client(name, region_name=REGION if name != "budgets" else "us-east-1"))
        return self._c[name]

    ddb = property(lambda self: self._get("dynamodb", "resource"))
    secrets = property(lambda self: self._get("secretsmanager"))
    cloudwatch = property(lambda self: self._get("cloudwatch"))
    budgets = property(lambda self: self._get("budgets"))
    lam = property(lambda self: self._get("lambda"))
    iam = property(lambda self: self._get("iam"))
    codebuild = property(lambda self: self._get("codebuild"))
    sns = property(lambda self: self._get("sns"))


def http_json(method: str, url: str, headers: Optional[Dict[str, str]] = None, timeout: int = 10) -> Tuple[int, Any]:
    """GET returning (status, parsed JSON or None). Redirects are not followed. The URL is never logged."""
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a: Any, **k: Any) -> None:  # noqa: D401
            return None
    if not url.startswith("https://"):
        raise ValueError("https only")
    req = urllib.request.Request(url, method=method, headers=headers or {})
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as resp:
            raw = resp.read(2_000_000)
            status = resp.status
    except urllib.error.HTTPError as e:
        raw, status = e.read(200_000), e.code
    try:
        return status, json.loads(raw.decode("utf-8")) if raw else None
    except ValueError:
        return status, None


# ---- config and state ---------------------------------------------------------------------

def _item_value(item: Optional[Dict[str, Any]]) -> Any:
    if not item:
        return None
    value = item.get("value", item.get("configValue"))
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return None
    return value


def load_item(cl: Clients, key: str) -> Any:
    return _item_value(cl.ddb.Table(CONFIG_TABLE).get_item(Key={"id": key}).get("Item"))


def store_item(cl: Clients, key: str, value: Any, now: int) -> None:
    cl.ddb.Table(CONFIG_TABLE).put_item(Item={"id": key, "value": json.dumps(value, separators=(",", ":"), default=str),
                                              "updatedAt": str(now)})


def secret_json(cl: Clients, name: str) -> Dict[str, Any]:
    raw = cl.secrets.get_secret_value(SecretId=name).get("SecretString") or "{}"
    data = json.loads(raw)
    return data if isinstance(data, dict) else {}


# ---- collectors (each returns a check, or raises to become `unknown`) ----------------------

def _meta_auth(cl: Clients) -> Tuple[str, str]:
    sec = secret_json(cl, META_SECRET)
    token, app_secret = sec.get("access_token", ""), sec.get("app_secret", "")
    if not token or not app_secret:
        raise LookupError("meta credentials missing")
    return token, hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()


def _graph(http: Callable, token: str, proof: str, path: str) -> Dict[str, Any]:
    sep = "&" if "?" in path else "?"
    status, body = http("GET", "https://graph.facebook.com/%s/%s%sappsecret_proof=%s" % (GRAPH_VERSION, path, sep, proof),
                        {"Authorization": "Bearer " + token})
    if status != 200 or not isinstance(body, dict):
        raise RuntimeError("graph http %s" % status)
    return body


def collect_token(cl: Clients, http: Callable, now: int, th: Dict[str, Any]) -> Dict[str, Any]:
    token, proof = _meta_auth(cl)
    data = _graph(http, token, proof, "debug_token?input_token=" + urllib.parse.quote(token)).get("data") or {}
    return core.eval_token(data, now, th)


def collect_phones(cl: Clients, http: Callable, previous: Optional[Dict[str, Any]]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    token, proof = _meta_auth(cl)
    rows: List[Dict[str, Any]] = []
    for waba in WABA_IDS:
        try:
            data = _graph(http, token, proof, waba + "/phone_numbers?fields=id,status,quality_rating,messaging_limit_tier").get("data", [])
        except RuntimeError:  # an older API version may not know the tier field
            data = _graph(http, token, proof, waba + "/phone_numbers?fields=id,status,quality_rating").get("data", [])
        rows += [{"id": p.get("id"), "status": p.get("status"), "quality": p.get("quality_rating"),
                  "tier": p.get("messaging_limit_tier")} for p in data if isinstance(p, dict)]
    return core.eval_phone_numbers(rows, previous)


def collect_templates(cl: Clients, http: Callable, previous: Optional[Dict[str, Any]], now: int,
                      th: Dict[str, Any]) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    token, proof = _meta_auth(cl)
    names: Dict[str, str] = {}
    for waba in WABA_IDS:
        path = waba + "/message_templates?fields=name,language,status&limit=200"
        for _ in range(5):
            body = _graph(http, token, proof, path)
            for t in body.get("data", []):
                if isinstance(t, dict) and t.get("name"):
                    names["%s/%s/%s" % (waba[-4:], t["name"], t.get("language", ""))] = str(t.get("status") or "")
            nxt = ((body.get("paging") or {}).get("next") or "")
            if not nxt.startswith("https://graph.facebook.com/"):
                break
            path = nxt.split("graph.facebook.com/", 1)[1].split("/", 1)[1]
            path = path.split("&appsecret_proof=")[0]
    return core.eval_templates(names, previous, now, th)


def lambda_metric_rows(cl: Clients, names: List[str], now: int, hours: int = 24, api_id: Optional[str] = None) -> List[Dict[str, Any]]:
    queries = []
    for i, fn in enumerate(names):
        for kind, metric in (("i", "Invocations"), ("e", "Errors")):
            queries.append({"Id": "%s%d" % (kind, i), "MetricStat": {"Metric": {"Namespace": "AWS/Lambda", "MetricName": metric,
                            "Dimensions": [{"Name": "FunctionName", "Value": fn}]}, "Period": hours * 3600, "Stat": "Sum"},
                            "ReturnData": True})
    if api_id:
        for kind, metric in (("ai", "Count"), ("ae", "5xx")):
            queries.append({"Id": kind, "MetricStat": {"Metric": {"Namespace": "AWS/ApiGateway", "MetricName": metric,
                            "Dimensions": [{"Name": "ApiId", "Value": api_id}]}, "Period": hours * 3600, "Stat": "Sum"},
                            "ReturnData": True})
    end = dt.datetime.fromtimestamp(now, dt.timezone.utc)
    got = cl.cloudwatch.get_metric_data(MetricDataQueries=queries, StartTime=end - dt.timedelta(hours=hours), EndTime=end,
                                        ScanBy="TimestampDescending")
    totals = {r["Id"]: sum(r.get("Values") or []) for r in got.get("MetricDataResults", [])}
    rows = [{"name": fn, "invocations": int(totals.get("i%d" % i, 0)), "errors": int(totals.get("e%d" % i, 0))} for i, fn in enumerate(names)]
    if api_id:
        rows.append({"name": "api-gateway (5xx)", "invocations": int(totals.get("ai", 0)), "errors": int(totals.get("ae", 0))})
    return rows


def collect_reconciliation(cl: Clients, http: Callable, now: int, th: Dict[str, Any]) -> Dict[str, Any]:
    hours, grace = int(th["reconWindowHours"]), int(th["reconGraceMinutes"]) * 60
    end = now - grace
    start = end - hours * 3600
    sec = secret_json(cl, RAZORPAY_SECRET)
    if not sec.get("key_id") or not sec.get("key_secret"):
        raise LookupError("razorpay credentials missing")
    import base64
    auth = "Basic " + base64.b64encode(("%s:%s" % (sec["key_id"], sec["key_secret"])).encode()).decode()
    count = paise = 0
    for page in range(6):
        status, body = http("GET", "https://api.razorpay.com/v1/payments?from=%d&to=%d&count=100&skip=%d" % (start, end, page * 100),
                            {"Authorization": auth})
        if status != 200 or not isinstance(body, dict):
            raise RuntimeError("razorpay http %s" % status)
        items = body.get("items") or []
        for p in items:
            if p.get("status") == "captured":
                count += 1
                paise += int(p.get("amount") or 0)
        if len(items) < 100:
            break
    else:
        return core.unknown("razorpay.reconciliation", "more than 600 payments in the window; narrow reconWindowHours")
    ledger_rows, _cut = metrics.read_payments(cl.ddb.Table(PREFIX + "PaymentsTable"), start, end)
    ledger = metrics.captured_in_window(ledger_rows, start, end)
    return core.eval_reconciliation({"count": count, "paise": paise},
                                    {"count": len(ledger), "paise": sum(metrics.payment_amount_paise(r) for r in ledger)}, hours)


def collect_ai_spend(cl: Clients, now: int, th: Dict[str, Any]) -> Dict[str, Any]:
    budget = load_item(cl, "ai.budget") or {}
    limit_micro = budget.get("dailyMicro") if isinstance(budget, dict) else None
    day = time.strftime("%Y%m%d", time.gmtime(now))
    item = cl.ddb.Table(RATE_TABLE).get_item(Key={"id": "aiws:budget:all:" + day}).get("Item") or {}
    spent = int(item.get("spentMicro") or 0) / 1_000_000
    limit = (int(limit_micro) / 1_000_000) if isinstance(limit_micro, (int, float)) and limit_micro > 0 else None
    return core.eval_budget("ai.spend", "AI spend today (UTC)", spent, limit, th["aiWarnPct"], th["aiCriticalPct"])


def collect_cost(cl: Clients, th: Dict[str, Any]) -> Dict[str, Any]:
    found = None
    for page in cl.budgets.get_paginator("describe_budgets").paginate(AccountId=ACCOUNT_ID):
        for b in page.get("Budgets", []):
            if b.get("BudgetName") == BUDGET_NAME:
                found = b
    if not found:
        return core.unknown("aws.cost", "budget %s not found" % BUDGET_NAME)
    calc = found.get("CalculatedSpend") or {}
    spent = float((calc.get("ActualSpend") or {}).get("Amount", "nan"))
    fc = (calc.get("ForecastedSpend") or {}).get("Amount")
    limit = float((found.get("BudgetLimit") or {}).get("Amount") or 0)
    if spent != spent:
        return core.unknown("aws.cost", "budget has no actual spend yet")
    return core.eval_budget("aws.cost", "AWS cost this month", spent, limit, th["costWarnPct"], th["costCriticalPct"],
                            forecast=float(fc) if fc is not None else None)


def _epoch(text: str) -> int:
    return int(dt.datetime.strptime(text[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=dt.timezone.utc).timestamp())


def collect_credentials(cl: Clients, now: int, th: Dict[str, Any]) -> Dict[str, Any]:
    items: List[Dict[str, Any]] = []
    for page in cl.iam.get_paginator("list_users").paginate():
        for user in page.get("Users", []):
            for key in cl.iam.list_access_keys(UserName=user["UserName"]).get("AccessKeyMetadata", []):
                if key.get("Status") == "Active":
                    items.append({"kind": "IAM key", "name": user["UserName"],
                                  "ageDays": int((now - key["CreateDate"].timestamp()) // 86400)})
    for page in cl.secrets.get_paginator("list_secrets").paginate():
        for sec in page.get("SecretList", []):
            changed = sec.get("LastChangedDate") or sec.get("CreatedDate")
            if changed:
                items.append({"kind": "secret", "name": sec["Name"], "ageDays": int((now - changed.timestamp()) // 86400)})
    return core.eval_credentials(items, th)


def collect_drift(cl: Clients, now: int, th: Dict[str, Any]) -> Dict[str, Any]:
    latest: Dict[str, str] = {}
    for page in cl.lam.get_paginator("list_functions").paginate():
        for f in page.get("Functions", []):
            if f["FunctionName"].startswith("wecare-"):
                latest[f["FunctionName"]] = f.get("CodeSha256", "")
    funcs: List[Dict[str, Any]] = []
    for name in sorted(latest):
        aliases = cl.lam.list_aliases(FunctionName=name).get("Aliases", [])
        live = next((a for a in aliases if a.get("Name") == "live"), None)
        if not live:
            continue
        conf = cl.lam.get_function_configuration(FunctionName=name, Qualifier=live["FunctionVersion"])
        funcs.append({"name": name, "aliasSha": conf.get("CodeSha256", ""), "latestSha": latest[name],
                      "aliasModified": _epoch(conf["LastModified"])})
    release = None
    ids = cl.codebuild.list_builds_for_project(projectName=RELEASE_PROJECT, sortOrder="DESCENDING").get("ids", [])[:25]
    if ids:
        for b in cl.codebuild.batch_get_builds(ids=ids).get("builds", []):
            if b.get("buildStatus") == "SUCCEEDED" and b.get("endTime"):
                env = {e["name"]: e.get("value") for e in (b.get("environment") or {}).get("environmentVariables", [])}
                release = {"sha": env.get("RELEASE_SHA") or b.get("resolvedSourceVersion") or "",
                           "finishedAt": int(b["endTime"].timestamp())}
                break
    return core.eval_drift(funcs, release, th)


# ---- orchestration ------------------------------------------------------------------------

def run_checks(cl: Clients, http: Callable, now: int, th: Dict[str, Any], state: Dict[str, Any]
               ) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Returns (results, extra state). One failing collector yields an `unknown` result, never an exception."""
    extra = dict(state.get("extra") or {})
    results: List[Dict[str, Any]] = []

    def guard(check_id: str, fn: Callable[[], Dict[str, Any]]) -> None:
        if check_id in th["disabledChecks"]:
            return
        try:
            results.append(fn())
        except Exception as exc:  # noqa: BLE001
            LOG.warning(json.dumps({"event": "monitor_check_failed", "check": check_id, "error": type(exc).__name__}))
            results.append(core.unknown(check_id, type(exc).__name__))

    guard("meta.token", lambda: collect_token(cl, http, now, th))

    def phones() -> Dict[str, Any]:
        res, new = collect_phones(cl, http, extra.get("phones"))
        extra["phones"] = new
        return res
    guard("whatsapp.phone", phones)

    def templates() -> Dict[str, Any]:
        res, new = collect_templates(cl, http, extra.get("templates"), now, th)
        extra["templates"] = new
        return res
    guard("whatsapp.templates", templates)
    guard("webhook.inbound_whatsapp", lambda: core.eval_error_rate(
        "webhook.inbound_whatsapp", lambda_metric_rows(cl, INBOUND_FUNCTIONS, now), th["webhookWarnErrorRate"],
        th["webhookCriticalErrorRate"], int(th["webhookMinInvocations"]), "Inbound WhatsApp webhook"))
    guard("webhook.razorpay", lambda: core.eval_error_rate(
        "webhook.razorpay", lambda_metric_rows(cl, RAZORPAY_FUNCTIONS, now), th["webhookWarnErrorRate"],
        th["webhookCriticalErrorRate"], int(th["webhookMinInvocations"]), "Razorpay webhook"))
    guard("provider.errors", lambda: core.eval_error_rate(
        "provider.errors", lambda_metric_rows(cl, PROVIDER_FUNCTIONS, now, api_id=API_ID), th["providerWarnErrorRate"],
        th["providerCriticalErrorRate"], int(th["providerMinInvocations"]), "Provider-facing functions"))
    guard("razorpay.reconciliation", lambda: collect_reconciliation(cl, http, now, th))
    guard("ai.spend", lambda: collect_ai_spend(cl, now, th))
    guard("aws.cost", lambda: collect_cost(cl, th))
    guard("lambda.drift", lambda: collect_drift(cl, now, th))
    guard("credential.age", lambda: collect_credentials(cl, now, th))
    return results, extra


def run_monitor(cl: Optional[Clients] = None, http: Callable = http_json, now: Optional[int] = None,
                publish: bool = True) -> Dict[str, Any]:
    cl = cl or Clients()
    now = int(now if now is not None else time.time())
    started = time.time()
    th = core.resolve_thresholds(load_item(cl, "ops.monitor.thresholds"))
    state = load_item(cl, "ops.monitor.state") or {}
    results, extra = run_checks(cl, http, now, th, state)
    new_checks, outgoing = core.apply_decisions(results, state.get("checks") or {}, now, th)
    # A check removed via disabledChecks drops out of the stored state.
    sent = 0
    if publish:
        for kind, result in outgoing[:MAX_ALERTS_PER_RUN]:
            subject, message = core.format_alert(result, kind)
            try:
                cl.sns.publish(TopicArn=TOPIC_ARN, Subject=subject, Message=message)
                sent += 1
                record_history(cl, result, kind, now)
            except Exception as exc:  # noqa: BLE001
                # Not sent: let the next run alert again instead of marking it as alerted.
                new_checks[result["id"]]["lastAlertAt"] = (state.get("checks") or {}).get(result["id"], {}).get("lastAlertAt")
                # The check id is not logged (CodeQL: derived from secret-backed results); the alert is retried next run.
                LOG.error(json.dumps({"event": "monitor_publish_failed", "error": type(exc).__name__}))
        for kind, result in outgoing[MAX_ALERTS_PER_RUN:]:
            new_checks[result["id"]]["lastAlertAt"] = (state.get("checks") or {}).get(result["id"], {}).get("lastAlertAt")
    latest = {"at": now, "durationMs": int((time.time() - started) * 1000), "results": results,
              "since": {k: v.get("since") for k, v in new_checks.items()}}
    store_item(cl, "ops.monitor.state", {"checks": new_checks, "extra": extra, "lastRunAt": now}, now)
    store_item(cl, "ops.monitor.latest", latest, now)
    counts: Dict[str, int] = {}
    for r in results:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    LOG.info(json.dumps({"event": "monitor_done", "checks": len(results), "counts": counts, "alertsSent": sent,
                         "alertsDue": len(outgoing)}))
    return {"checks": len(results), "counts": counts, "alertsSent": sent}


def record_history(cl: Clients, result: Dict[str, Any], kind: str, now: int) -> None:
    try:
        cl.ddb.Table(EVENT_TABLE).put_item(Item={
            "id": "opsmon#%s" % uuid.uuid4().hex, "eventType": "ops_monitor_alert", "severity": result["status"],
            "createdAt": now, "ttl": now + HISTORY_TTL_DAYS * 86400, "acknowledged": False, "wabaId": "-",
            "eventData": json.dumps({"check": result["id"], "kind": kind, "summary": result["summary"][:300]})})
    except Exception as exc:  # noqa: BLE001 - history is best effort; the alert itself already went out
        LOG.warning(json.dumps({"event": "monitor_history_failed", "error": type(exc).__name__}))


# ---- weekly summary -----------------------------------------------------------------------

def inr(paise: Optional[int]) -> str:
    if paise is None:
        return "n/a"
    sign = "-" if paise < 0 else ""
    rupees, p = divmod(abs(int(paise)), 100)
    text = "%d" % rupees
    if len(text) > 3:  # Indian digit grouping
        head, tail = text[:-3], text[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        text = ",".join(([head] if head else []) + groups + [tail])
    return "%sRs %s.%02d" % (sign, text, p)


def pct(value: Optional[float]) -> str:
    return "n/a" if value is None else "%.0f%%" % (value * 100)


def weekly_text(summary: Dict[str, Any], latest: Optional[Dict[str, Any]]) -> Tuple[str, str]:
    rev, wa, cov = summary["revenue"], summary["whatsapp"], summary["coverage"]
    results = (latest or {}).get("results") or []
    bad = [r for r in results if r["status"] in (core.WARN, core.CRITICAL)]
    head = "Last 7 days: %s orders, net %s, payment success %s, WhatsApp delivered %s. %d check(s) need attention." % (
        "n/a" if rev["capturedCount"] is None else rev["capturedCount"], inr(rev["netPaise"]), pct(rev["successRate"]),
        pct(wa["deliveryRate"]), len(bad))
    lines = [head, "",
             "Revenue (captured payments only)",
             "  Gross %s, refunds %s (%s), net %s" % (inr(rev["grossPaise"]), inr(rev["refundPaise"]), rev["refundCount"], inr(rev["netPaise"])),
             "  Average order value %s; orders created %s" % (inr(rev["aovPaise"]), rev["ordersCount"]),
             "  Payment attempts %s, paid %s, success rate %s" % (rev["attempts"], rev["paidAttempts"], pct(rev["successRate"])),
             "WhatsApp",
             "  Conversations %s, outbound %s, delivery %s, read %s (lower bound), failed %s" % (
                 wa["conversations"], wa["outbound"], pct(wa["deliveryRate"]), pct(wa["readRate"]), wa["failed"])]
    for t in (wa["templates"] or [])[:5]:
        lines.append("  Template %s: sent %d, delivered %s, read %s" % (t["name"], t["sent"], pct(t["deliveryRate"]), pct(t["readRate"])))
    by_id = {r["id"]: r for r in results}
    for cid in ("ai.spend", "aws.cost"):
        if cid in by_id:
            lines.append("%s: %s" % (by_id[cid]["label"], by_id[cid]["summary"]))
    lines.append("")
    lines.append("Provider and platform checks")
    for r in results:
        lines.append("  [%s] %s: %s" % (r["status"].upper(), r["label"], r["summary"]))
    if not results:
        lines.append("  No monitor results yet.")
    lines += ["", "Gaps: " + " ".join(cov["notes"])]
    if cov["missing"]:
        lines.append("Unreadable sources this run: " + ", ".join(cov["missing"]))
    if cov["truncated"]:
        lines.append("Sources cut at the read limit (figures are lower bounds): " + ", ".join(cov["truncated"]))
    return "WECARE weekly business summary", "\n".join(lines)


def run_weekly(cl: Optional[Clients] = None, now: Optional[int] = None, publish: bool = True) -> Dict[str, Any]:
    cl = cl or Clients()
    now = int(now if now is not None else time.time())
    tables = {"payments": cl.ddb.Table(PREFIX + "PaymentsTable"), "orders": cl.ddb.Table(PREFIX + "OrderTable"),
              "attempts": cl.ddb.Table(PREFIX + "PaymentAttemptsTable"), "webhooks": cl.ddb.Table(PREFIX + "RazorpayWebhookLogTable"),
              "messages": cl.ddb.Table(PREFIX + "MessagesTable")}
    summary = metrics.business_summary(tables, 7, now)
    subject, message = weekly_text(summary, load_item(cl, "ops.monitor.latest"))
    if publish:
        cl.sns.publish(TopicArn=TOPIC_ARN, Subject=subject, Message=message[:250000])
    LOG.info(json.dumps({"event": "weekly_summary_done", "published": publish, "missing": summary["coverage"]["missing"]}))
    return {"published": publish, "missing": summary["coverage"]["missing"]}
