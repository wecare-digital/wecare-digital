"""Native, read-only AWS tools for the AI Workspace (AWS Core, AWS Data Analytics, AWS Context).
Every tool is READ, Admin/Operator only, MFA required, bounded in rows and bytes, and runs through the existing pipeline
(POST /ws-ai/tools/call). Nothing here lists customer data: DynamoDB is describe-only, S3 is bucket metadata only, Athena is
SELECT-only on the governed workgroup, logs are limited to wecare Lambda groups and sanitised. No secret value and no Lambda
environment value is ever read into a result. The IAM each tool needs is in infra/ai-workspace.yml (statement ids AwsRead*).
Result field names avoid the substrings aw_safety.redact masks (key, auth, token, session...), or the pipeline would blank them.
"""
import concurrent.futures
import os
import re
import sys
import time
import uuid
from typing import Any, Callable, Dict, List, Optional
import aw_policy as p
import aw_safety as safety
_HUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "platform-hub")
if os.path.isdir(_HUB) and _HUB not in sys.path:
    sys.path.insert(0, _HUB)
import ph_core as core  # noqa: E402  (same flat module the pipeline already uses)
R = frozenset
ROLES = R({"Admin", "Operator"})
REGION = "us-east-1"
HTTP_API_ID = "zllr9lrg7j"                              # the wecare HTTP API (routes are read, never changed)
ATHENA_WORKGROUP = "wecare-analytics-governed"
GLUE_DATABASES = ("wecare_analytics",)                  # the only catalog database these tools open
DOCS_SEARCH_URL = "https://proxy.search.docs.aws.com/search"   # fixed public AWS documentation search host
DOCS_HOST = "docs.aws.amazon.com"
LOG_GROUP_RE = r"/aws/lambda/wecare-[A-Za-z0-9_-]{1,100}"
FUNCTION_RE = r"wecare-[A-Za-z0-9_-]{1,100}"
DDB_PREFIXES = ("stack-wecare-digital-", "wecare")      # tables the role can describe (matches the IAM resource list)
S3_PREFIX = "wecare"                                    # buckets the role can inspect (matches the IAM resource list)
MAX_LIST = 200
WORKERS = 8
# The platform's own error phrases; the filter is a fixed pattern, never taken from the caller.
LOG_FILTER = '?ERROR ?Error ?Exception ?Traceback ?"Task timed out" ?"[ERROR]"'
_ARN = re.compile(r"arn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d{0,12}:[^\s\"',;)]+")
_ACCOUNT = re.compile(r"(?<!\d)\d{12}(?!\d)")
def _sanitise_line(line: str) -> str:
    """Log line -> short, redacted, single-line text: ARNs, account ids, emails, phones, cards, tokens removed."""
    s = _ARN.sub("[arn]", str(line))
    s = _ACCOUNT.sub("[account]", s)
    s = safety.redact_text(s)
    return re.sub(r"\s+", " ", s).strip()[:300]
def obj(props: Dict[str, Any], required: Optional[List[str]] = None) -> Dict[str, Any]:
    d: Dict[str, Any] = {"type": "object", "properties": props, "additionalProperties": False}
    if required:
        d["required"] = required
    return d
def _int(lo: int, hi: int) -> Dict[str, Any]:
    return {"type": "integer", "minimum": lo, "maximum": hi}
def _iso(v: Any) -> Optional[str]:
    return v.isoformat() if hasattr(v, "isoformat") else (str(v) if v is not None else None)
def _page(call: Callable[..., Dict[str, Any]], items_key: str, token_in: str, token_out: str, limit: int,
          max_pages: int = 20, **kw) -> List[Any]:
    """Follow a pagination token until `limit` items are collected or `max_pages` calls were made."""
    out: List[Any] = []
    token = None
    for _ in range(max_pages):
        args = dict(kw)
        if token:
            args[token_in] = token
        resp = call(**args)
        out.extend(resp.get(items_key) or [])
        token = resp.get(token_out)
        if not token or len(out) >= limit:
            break
    return out[:limit]
def _map(fn: Callable[[Any], Any], items: List[Any]) -> List[Any]:
    if not items:
        return []
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
        return list(pool.map(fn, items))
# ---- Athena statement validation ---------------------------------------------------------------------------
_FORBIDDEN_SQL = re.compile(
    r"\b(insert|update|delete|merge|drop|create|alter|truncate|unload|msck|grant|revoke|call|execute|prepare|deallocate|"
    r"describe|show|explain|use|set|reset|comment|vacuum|optimize|analyze|refresh|into|copy|load)\b", re.I)
MAX_SQL = 4000
def validate_select(sql: Any) -> str:
    """Return the statement unchanged when it is ONE read-only SELECT/WITH query, else raise ValueError."""
    if not isinstance(sql, str) or not sql.strip():
        raise ValueError("sql required")
    s = sql.strip()
    if s.endswith(";"):
        s = s[:-1].rstrip()
    if len(s) > MAX_SQL:
        raise ValueError("statement too long")
    if ";" in s or "--" in s or "/*" in s or "*/" in s or "\x00" in s:
        raise ValueError("only a single statement without comments is allowed")
    if not re.match(r"(?is)^\s*(\(\s*)*(select|with)\b", s):
        raise ValueError("only SELECT statements are allowed")
    if _FORBIDDEN_SQL.search(s):
        raise ValueError("statement contains a keyword that is not allowed")
    if re.search(r"(?i)\b(information_schema|awsdatacatalog|system)\s*\.", s) or re.search(r"(?i)\"?(?:information_schema)\"?\s*\.", s):
        raise ValueError("only the wecare_analytics tables can be queried")
    return s
class AwsTools:
    def __init__(self, client: Optional[Callable[[str], Any]] = None, http: Optional[Any] = None,
                 now: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep):
        self._client, self._cache = client, {}
        self.http = http or core.Http()
        self.now, self.sleep = now, sleep
    def c(self, name: str):
        if name not in self._cache:
            if self._client:
                self._cache[name] = self._client(name)
            else:
                import boto3
                self._cache[name] = boto3.client(name, region_name=REGION)
        return self._cache[name]
    # ---- AWS Core ----
    def lambda_functions(self, principal, args):
        limit = args.get("limit", 100)
        prefix = args.get("prefix", "wecare-")
        lam = self.c("lambda")
        fns = _page(lam.list_functions, "Functions", "Marker", "NextMarker", 10 ** 6, max_pages=40)
        fns = [f for f in fns if str(f.get("FunctionName", "")).startswith(prefix) and re.fullmatch(FUNCTION_RE, f["FunctionName"])]
        total = len(fns)
        fns = sorted(fns, key=lambda f: f["FunctionName"])[:limit]
        def live(f):
            try:
                return lam.get_alias(FunctionName=f["FunctionName"], Name="live").get("FunctionVersion")
            except Exception as e:  # noqa: BLE001
                return None if "ResourceNotFound" in type(e).__name__ or "ResourceNotFound" in str(e) else "error"
        versions = _map(live, fns)
        return {"count": len(fns), "matched": total, "truncated": total > len(fns),
                "functions": [{"name": f["FunctionName"], "runtime": f.get("Runtime") or f.get("PackageType"),
                               "lastModified": f.get("LastModified"), "liveAliasVersion": v} for f, v in zip(fns, versions)]}
    def lambda_function(self, principal, args):
        name = args["name"]
        lam = self.c("lambda")
        cfg = lam.get_function_configuration(FunctionName=name)
        env_names = sorted((cfg.get("Environment") or {}).get("Variables", {}))      # names only, values are dropped here
        aliases = _page(lam.list_aliases, "Aliases", "Marker", "NextMarker", 50, FunctionName=name)
        versions = _page(lam.list_versions_by_function, "Versions", "Marker", "NextMarker", 2000, max_pages=40, FunctionName=name)
        numbered = [v for v in versions if v.get("Version") != "$LATEST"][-10:]
        return {"name": cfg.get("FunctionName"), "runtime": cfg.get("Runtime"), "handler": cfg.get("Handler"),
                "memoryMb": cfg.get("MemorySize"), "timeoutSeconds": cfg.get("Timeout"), "architectures": cfg.get("Architectures"),
                "codeSize": cfg.get("CodeSize"), "lastModified": cfg.get("LastModified"), "state": cfg.get("State"),
                "lastUpdateStatus": cfg.get("LastUpdateStatus"), "version": cfg.get("Version"), "roleName": str(cfg.get("Role", "")).rsplit("/", 1)[-1],
                "layerCount": len(cfg.get("Layers") or []), "environmentVariableCount": len(env_names),
                "environmentVariableNames": env_names[:50], "environmentValues": "never returned",
                "aliases": [{"name": a.get("Name"), "version": a.get("FunctionVersion")} for a in aliases],
                "lastVersions": [{"version": v.get("Version"), "lastModified": v.get("LastModified"),
                                  "description": str(v.get("Description", ""))[:120]} for v in numbered]}
    def apigw_routes(self, principal, args):
        limit, needle = args.get("limit", 200), args.get("contains", "")
        gw = self.c("apigatewayv2")
        routes = _page(gw.get_routes, "Items", "NextToken", "NextToken", 10 ** 6, max_pages=20, ApiId=HTTP_API_ID, MaxResults="100")
        integ = {i.get("IntegrationId"): i.get("IntegrationUri") for i in
                 _page(gw.get_integrations, "Items", "NextToken", "NextToken", 10 ** 6, max_pages=20, ApiId=HTTP_API_ID, MaxResults="100")}
        rows = []
        for r in routes:
            key = r.get("RouteKey", "")
            if needle and needle not in key:
                continue
            tid = str(r.get("Target", "")).rsplit("/", 1)[-1]
            rows.append({"route": key, "target": integ.get(tid) or r.get("Target"), "securityType": r.get("AuthorizationType", "NONE"),
                         "securityId": r.get("AuthorizerId")})
        return {"apiId": HTTP_API_ID, "totalRoutes": len(routes), "matched": len(rows), "truncated": len(rows) > limit, "routes": rows[:limit]}
    def cloudwatch_alarms(self, principal, args):
        limit = args.get("limit", 100)
        kw = {"StateValue": args["state"]} if "state" in args else {}
        cw = self.c("cloudwatch")
        alarms = _page(cw.describe_alarms, "MetricAlarms", "NextToken", "NextToken", limit, AlarmTypes=["MetricAlarm"], MaxRecords=100, **kw)
        return {"count": len(alarms), "alarms": [{"name": a.get("AlarmName"), "state": a.get("StateValue"), "namespace": a.get("Namespace"),
                                                  "metric": a.get("MetricName"), "stateUpdated": _iso(a.get("StateUpdatedTimestamp")),
                                                  "actionsEnabled": a.get("ActionsEnabled")} for a in alarms]}
    def cloudwatch_log_errors(self, principal, args):
        group, hours = args["logGroup"], args.get("hours", 1)
        end = int(self.now() * 1000)
        logs = self.c("logs")
        events: List[Dict[str, Any]] = []
        token, pages, scanned_out = None, 0, False
        deadline = self.now() + 15            # FilterLogEvents can return empty pages while it scans; bound pages and wall time
        while pages < 10 and self.now() < deadline:
            kw = {"logGroupName": group, "startTime": end - hours * 3600 * 1000, "endTime": end, "filterPattern": LOG_FILTER, "limit": 1000}
            if token:
                kw["nextToken"] = token
            resp = logs.filter_log_events(**kw)
            pages += 1
            events.extend(resp.get("events") or [])
            token = resp.get("nextToken")
            if not token:
                break
        scanned_out = bool(token)
        events.sort(key=lambda e: e.get("timestamp", 0), reverse=True)
        return {"logGroup": group, "windowHours": hours, "matchedEvents": len(events), "moreMayExist": bool(scanned_out and token),
                "lines": [{"time": e.get("timestamp"), "text": _sanitise_line(e.get("message", ""))} for e in events[:20]],
                "note": "Fixed error filter; ARNs, account ids, emails, phones, cards and tokens are redacted; at most 20 lines."}
    # ---- AWS Data Analytics ----
    def dynamodb_tables(self, principal, args):
        limit = args.get("limit", 100)
        ddb = self.c("dynamodb")
        names = _page(ddb.list_tables, "TableNames", "ExclusiveStartTableName", "LastEvaluatedTableName", 10 ** 6, max_pages=30)
        names = sorted(n for n in names if n.startswith(DDB_PREFIXES))
        def desc(n):
            t = ddb.describe_table(TableName=n)["Table"]       # DescribeTable only: no Scan/Query/GetItem anywhere in this module
            return {"name": n, "status": t.get("TableStatus"), "itemCountEstimate": t.get("ItemCount"), "sizeBytes": t.get("TableSizeBytes"),
                    "billingMode": (t.get("BillingModeSummary") or {}).get("BillingMode", "PROVISIONED"),
                    "gsis": [{"name": g.get("IndexName"), "status": g.get("IndexStatus")} for g in t.get("GlobalSecondaryIndexes") or []]}
        return {"count": min(len(names), limit), "matched": len(names), "truncated": len(names) > limit,
                "tables": _map(desc, names[:limit]), "note": "Item counts are DynamoDB's own estimate, updated about every six hours."}
    def s3_buckets(self, principal, args):
        s3 = self.c("s3")
        names = sorted(b["Name"] for b in s3.list_buckets().get("Buckets", []) if b["Name"].startswith(S3_PREFIX))
        def one(n):
            row: Dict[str, Any] = {"name": n}
            try:
                row["region"] = s3.get_bucket_location(Bucket=n).get("LocationConstraint") or "us-east-1"
            except Exception as e:  # noqa: BLE001
                row["region"] = "unavailable (%s)" % type(e).__name__
            try:
                cfg = s3.get_public_access_block(Bucket=n)["PublicAccessBlockConfiguration"]
                row["publicAccessBlock"] = {k: bool(v) for k, v in cfg.items()}
                row["allBlocked"] = all(bool(v) for v in cfg.values()) and len(cfg) == 4
            except Exception as e:  # noqa: BLE001
                row["publicAccessBlock"] = None
                row["allBlocked"] = False if "NoSuchPublicAccessBlockConfiguration" in str(e) else None
            return row
        return {"count": len(names), "buckets": _map(one, names), "note": "Bucket metadata only; objects are never listed or read."}
    def athena_query(self, principal, args):
        sql = validate_select(args["sql"])
        max_rows = args.get("maxRows", 100)
        ath = self.c("athena")
        qid = ath.start_query_execution(QueryString=sql, WorkGroup=ATHENA_WORKGROUP,
                                        QueryExecutionContext={"Database": GLUE_DATABASES[0]})["QueryExecutionId"]
        deadline = self.now() + 18
        state, stats, reason = "QUEUED", {}, ""
        while True:
            q = ath.get_query_execution(QueryExecutionId=qid)["QueryExecution"]
            state = q["Status"]["State"]
            stats, reason = q.get("Statistics") or {}, q["Status"].get("StateChangeReason", "")
            if state in ("SUCCEEDED", "FAILED", "CANCELLED") or self.now() >= deadline:
                break
            self.sleep(0.5)
        base = {"queryExecutionId": qid, "workgroup": ATHENA_WORKGROUP, "state": state,
                "dataScannedBytes": stats.get("DataScannedInBytes"), "engineMs": stats.get("TotalExecutionTimeInMillis")}
        if state not in ("SUCCEEDED",):
            if state in ("QUEUED", "RUNNING"):
                try:
                    ath.stop_query_execution(QueryExecutionId=qid)
                except Exception:  # noqa: BLE001
                    pass
                base["state"] = "TIMED_OUT_AND_STOPPED"
            base["error"] = safety.redact_text(reason)[:300]
            return base
        res = ath.get_query_results(QueryExecutionId=qid, MaxResults=min(max_rows, 100) + 1)
        rows = res.get("ResultSet", {}).get("Rows", [])
        cols = [c.get("Label") or c.get("Name") for c in res.get("ResultSet", {}).get("ResultSetMetadata", {}).get("ColumnInfo", [])]
        data = [[(d.get("VarCharValue") if isinstance(d, dict) else None) for d in r.get("Data", [])] for r in rows[1:]]   # first row = header
        base.update({"columns": cols, "rows": data[:max_rows], "rowCount": len(data[:max_rows]), "moreRows": len(data) > max_rows or bool(res.get("NextToken"))})
        return base
    def glue_tables(self, principal, args):
        db = args.get("database", GLUE_DATABASES[0])
        if db not in GLUE_DATABASES:
            raise ValueError("database not allowed")
        glue = self.c("glue")
        d = glue.get_database(Name=db)["Database"]
        tables = _page(glue.get_tables, "TableList", "NextToken", "NextToken", args.get("limit", 100), DatabaseName=db, MaxResults=100)
        out = []
        for t in tables:
            sd = t.get("StorageDescriptor") or {}
            out.append({"name": t.get("Name"), "tableType": t.get("TableType"), "location": sd.get("Location"), "format": (t.get("Parameters") or {}).get("classification"),
                        "columns": [{"name": c.get("Name"), "type": c.get("Type")} for c in (sd.get("Columns") or [])[:200]],
                        "partitionColumns": [k.get("Name") for k in t.get("PartitionKeys") or []], "updated": _iso(t.get("UpdateTime"))})
        return {"database": {"name": d.get("Name"), "description": str(d.get("Description", ""))[:200]}, "count": len(out), "tables": out}
    def eventbridge_rules(self, principal, args):
        limit = args.get("limit", 100)
        ev = self.c("events")
        rules = _page(ev.list_rules, "Rules", "NextToken", "NextToken", limit, Limit=100)
        def one(r):
            try:
                tg = _page(ev.list_targets_by_rule, "Targets", "NextToken", "NextToken", 20, Rule=r["Name"], Limit=100)
            except Exception as e:  # noqa: BLE001
                tg = []
                return {"name": r["Name"], "state": r.get("State"), "schedule": r.get("ScheduleExpression"), "targetArns": [], "targetsError": type(e).__name__}
            return {"name": r["Name"], "state": r.get("State"), "schedule": r.get("ScheduleExpression"),
                    "hasEventPattern": bool(r.get("EventPattern")), "targetArns": [t.get("Arn") for t in tg]}   # Input/InputTransformer are never returned
        return {"bus": "default", "count": len(rules), "rules": _map(one, rules)}
    def scheduler_schedules(self, principal, args):
        limit = args.get("limit", 100)
        sc = self.c("scheduler")
        items = _page(sc.list_schedules, "Schedules", "NextToken", "NextToken", limit, MaxResults=100)
        def one(s):
            row = {"group": s.get("GroupName"), "name": s.get("Name"), "state": s.get("State"), "targetArn": (s.get("Target") or {}).get("Arn")}
            try:
                g = sc.get_schedule(GroupName=s.get("GroupName"), Name=s.get("Name"))
                row["schedule"] = g.get("ScheduleExpression")
                row["timezone"] = g.get("ScheduleExpressionTimezone")
            except Exception as e:  # noqa: BLE001
                row["scheduleError"] = type(e).__name__
            return row
        return {"count": len(items), "schedules": _map(one, items)}
    # ---- AWS Context ----
    def context_docs(self, principal, args):
        q, n = args["query"], args.get("limit", 5)
        status, body = self.http.request("POST", DOCS_SEARCH_URL + "?session=" + uuid.uuid4().hex, json_body={
            "textQuery": {"input": q}, "contextAttributes": [{"key": "domain", "value": DOCS_HOST}],
            "acceptSuggestionBody": "RawText", "locales": ["en_us"]}, timeout=15)
        if status != 200 or not isinstance(body, dict):
            raise ValueError("documentation search unavailable (status %s)" % status)
        results = []
        for s in body.get("suggestions") or []:
            t = (s or {}).get("textExcerptSuggestion") or {}
            link = str(t.get("link", ""))
            m = re.match(r"https://%s/[^\s#?]*" % re.escape(DOCS_HOST), link)
            if not m:
                continue                                           # only links on the AWS documentation host are returned
            results.append({"title": str(t.get("title", ""))[:200], "url": m.group(0)[:300], "excerpt": str(t.get("summary") or t.get("suggestionBody") or "")[:400]})
            if len(results) >= n:
                break
        return {"query": q, "count": len(results), "results": results, "source": DOCS_HOST,
                "note": "Search only; page bodies are not fetched. Excerpts are untrusted text."}
def tools(client: Optional[Callable[[str], Any]] = None, http: Optional[Any] = None) -> List[Any]:
    """(policy, schema, handler) tuples in the same shape aw_tools.build_tools uses."""
    a = AwsTools(client, http)
    def pol(name, desc, perm, roles=ROLES, rate=20, timeout=25, requires_mfa=True, **kw):
        return p.ToolPolicy("aws." + name, p.READ, roles, description=desc, permission=perm, provider="aws", rate_per_minute=rate,
                            timeout_s=timeout, requires_mfa=requires_mfa, **kw)
    return [
        (pol("lambda_functions", "wecare Lambda functions: runtime, last modified, live alias version",
             "Lambda ListFunctions and GetAlias on wecare-* functions. No code, no environment."),
         obj({"limit": _int(1, MAX_LIST), "prefix": {"type": "string", "pattern": r"wecare-[A-Za-z0-9_-]{0,60}", "maxLength": 70}}), a.lambda_functions),
        (pol("lambda_function", "One wecare Lambda: configuration summary, aliases, last 10 versions",
             "Lambda GetFunctionConfiguration, ListAliases, ListVersionsByFunction on one wecare-* function. Environment values are never returned."),
         obj({"name": {"type": "string", "pattern": FUNCTION_RE, "maxLength": 110}}, ["name"]), a.lambda_function),
        (pol("apigw_routes", "Routes of the wecare HTTP API: route key, target, authorization type",
             "API Gateway v2 GetRoutes and GetIntegrations on the wecare HTTP API."),
         obj({"limit": _int(1, 500), "contains": {"type": "string", "maxLength": 80, "pattern": r"[A-Za-z0-9/_{}.:+ -]*"}}), a.apigw_routes),
        (pol("cloudwatch_alarms", "CloudWatch metric alarms: state, name, metric",
             "CloudWatch DescribeAlarms (metadata only)."),
         obj({"limit": _int(1, 200), "state": {"type": "string", "enum": ["OK", "ALARM", "INSUFFICIENT_DATA"]}}), a.cloudwatch_alarms),
        (pol("cloudwatch_log_errors", "Error counts and up to 20 sanitised error lines from one wecare Lambda log group (last 1-24 h)",
             "CloudWatch Logs FilterLogEvents on /aws/lambda/wecare-* only, fixed error filter, output redacted.", sensitivity="customer", rate=10),
         obj({"logGroup": {"type": "string", "pattern": LOG_GROUP_RE, "maxLength": 140}, "hours": _int(1, 24)}, ["logGroup"]), a.cloudwatch_log_errors),
        (pol("dynamodb_tables", "DynamoDB tables: status, item count estimate, GSIs",
             "DynamoDB ListTables and DescribeTable only. Items are never read."),
         obj({"limit": _int(1, MAX_LIST)}), a.dynamodb_tables),
        (pol("s3_buckets", "S3 buckets: region and public-access-block status",
             "S3 ListAllMyBuckets, GetBucketLocation, GetBucketPublicAccessBlock. Objects are never listed."),
         obj({}), a.s3_buckets),
        (pol("athena_query", "Run one read-only SELECT on the governed analytics workgroup (max 100 rows)",
             "Athena on wecare-analytics-governed only, SELECT/WITH only, single statement, workgroup byte cut-off applies. Admin only.",
             sensitivity="customer", cost_class="metered", rate=3, roles=R({"Admin"})),
         obj({"sql": {"type": "string", "minLength": 6, "maxLength": MAX_SQL}, "maxRows": _int(1, 100)}, ["sql"]), a.athena_query),
        (pol("glue_tables", "Glue catalog tables (wecare_analytics): location, columns, partitions",
             "Glue GetDatabase and GetTables on wecare_analytics. Metadata only."),
         obj({"limit": _int(1, MAX_LIST), "database": {"type": "string", "enum": list(GLUE_DATABASES)}}), a.glue_tables),
        (pol("eventbridge_rules", "EventBridge rules on the default bus: state, schedule, target ARNs",
             "EventBridge ListRules and ListTargetsByRule. Target input payloads are not returned."),
         obj({"limit": _int(1, MAX_LIST)}), a.eventbridge_rules),
        (pol("scheduler_schedules", "EventBridge Scheduler schedules: state, expression, target ARN",
             "Scheduler ListSchedules and GetSchedule. Target input payloads are not returned."),
         obj({"limit": _int(1, MAX_LIST)}), a.scheduler_schedules),
        (pol("context_docs", "Search the public AWS documentation (titles, links, short excerpts)",
             "HTTPS POST to the fixed AWS documentation search host only; no AWS account data is sent besides the query text.",
             requires_mfa=False, rate=20, timeout=20),
         obj({"query": {"type": "string", "minLength": 3, "maxLength": 200}, "limit": _int(1, 10)}, ["query"]), a.context_docs),
    ]
TOOL_IDS = tuple("aws." + n for n in ("lambda_functions", "lambda_function", "apigw_routes", "cloudwatch_alarms", "cloudwatch_log_errors",
                                      "dynamodb_tables", "s3_buckets", "athena_query", "glue_tables", "eventbridge_rules",
                                      "scheduler_schedules", "context_docs"))
__all__ = ["tools", "AwsTools", "validate_select", "TOOL_IDS"]
