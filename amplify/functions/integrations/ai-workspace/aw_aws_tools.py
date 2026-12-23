"""Read-only AWS tools for the AI Workspace (Lambda, API Gateway, CloudWatch, DynamoDB, S3, Athena, Glue, EventBridge, Scheduler).
Design rules, all enforced in code and covered by tests:
  * Every AWS client is wrapped in ReadOnlyClient, which only exposes an enumerated list of describe/list/get operations. An
    operation that could read data (dynamodb get_item/scan/query, s3 get_object, lambda get_function with code URL) is not on
    the list, so it cannot be called even by a bug in a handler.
  * Every resource is checked against the enumerated allow-lists in aw_aws_allowlist. No wildcard, no free-form SQL, no free-form
    Logs Insights query. Athena runs only the named queries of ph_analytics on the governed workgroup.
  * Lambda environment variable VALUES, schedule/target inputs and event targets are never copied into a result. Output is also
    passed through safety.envelope by the pipeline.
  * An AWS denial or outage fails closed with a readable ExecError (403 access denied, 503 unavailable). Only the sanitised AWS
    error code is reported, never the AWS message (it carries role ARNs and account ids).
Required IAM is a template in infra/ai-workspace-aws-tools.policy.json; nothing here applies it.
"""
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from botocore.exceptions import BotoCoreError, ClientError
import aw_aws_allowlist as allow
import aw_exec as ex
import aw_policy as p
import aw_store as store
R = frozenset
ROLES = R({"Admin", "Operator"})
MAX_LIST = 100
_DENIED = {"AccessDenied", "AccessDeniedException", "UnauthorizedOperation", "UnrecognizedClientException", "ExpiredToken",
           "ExpiredTokenException", "InvalidClientTokenId", "AuthorizationError", "NotAuthorized"}
# service -> operations a handler may call. Anything else raises before reaching AWS.
OPS: Dict[str, Tuple[str, ...]] = {
    "lambda": ("list_functions", "get_function_configuration"),
    "apigateway": ("get_rest_apis", "get_resources", "get_stages"),
    "apigatewayv2": ("get_apis", "get_routes", "get_stages"),
    "cloudwatch": ("describe_alarms", "get_metric_statistics"),
    "logs": ("start_query", "get_query_results", "stop_query"),
    "dynamodb": ("list_tables", "describe_table"),
    "s3": ("list_buckets", "list_objects_v2"),
    "athena": ("get_work_group", "start_query_execution", "get_query_execution", "get_query_results", "stop_query_execution"),
    "glue": ("get_databases", "get_tables"),
    "events": ("list_event_buses", "list_rules"),
    "scheduler": ("list_schedules", "get_schedule"),
}
class ReadOnlyClient:
    def __init__(self, client: Any, service: str):
        self._c, self._service, self._ops = client, service, frozenset(OPS[service])
    def __getattr__(self, op: str):
        if op not in self._ops:
            raise ex.ExecError("operation_not_allowed", "AWS operation %s.%s is not permitted for this tool" % (self._service, op), 403)
        return getattr(self._c, op)
def _guard(fn: Callable[[Any, Dict[str, Any]], Any]) -> Callable[[Any, Dict[str, Any]], Any]:
    """Translate AWS failures into readable, fail-closed errors."""
    def run(principal, args):
        try:
            return fn(principal, args)
        except ex.ExecError:
            raise
        except ClientError as e:
            code = store.error_code(e)
            if code in _DENIED:
                raise ex.ExecError("aws_access_denied", "AWS denied this read-only call (%s). The AI Workspace role has not been granted "
                                   "this permission; see docs/platform-hub/AI-WORKSPACE-AWS-TOOLS.md. Nothing was changed." % code, 403)
            raise ex.ExecError("aws_unavailable", "AWS could not complete the read (%s). Nothing was changed; try again." % code, 503)
        except BotoCoreError as e:
            raise ex.ExecError("aws_unavailable", "AWS could not be reached (%s). Nothing was changed; try again." % type(e).__name__, 503)
    return run
def _obj(props: Dict[str, Any], required: Tuple[str, ...] = ()) -> Dict[str, Any]:
    d: Dict[str, Any] = {"type": "object", "properties": props, "additionalProperties": False}
    if required:
        d["required"] = list(required)
    return d
def _limit(hi: int = MAX_LIST) -> Dict[str, Any]:
    return {"type": "integer", "minimum": 1, "maximum": hi}
def _enum(values) -> Dict[str, Any]:
    return {"type": "string", "enum": sorted(values)}
def _iso(v: Any) -> Optional[str]:
    return v.isoformat() if hasattr(v, "isoformat") else (str(v) if v is not None else None)
def _short_arn(arn: Any) -> Optional[str]:
    """service:resource only; the partition, region and account id are dropped."""
    parts = str(arn or "").split(":", 5)
    return "%s:%s" % (parts[2], parts[5]) if len(parts) == 6 else None
def _role_name(arn: Any) -> Optional[str]:
    return str(arn).rsplit("/", 1)[-1] if arn else None
def _need(value: str, allowed, what: str) -> str:
    if value not in allowed:        # defence in depth: the schema enum already rejects it
        raise ex.ExecError("not_allow_listed", "%s is not on the allow-list" % what, 403)
    return value
def build(clients: Callable[[str], Any], sleep: Callable[[float], None] = time.sleep,
          now: Callable[[], float] = time.time) -> List[Tuple[p.ToolPolicy, Dict[str, Any], Callable]]:
    """clients(service) returns a boto3 client. Returns (policy, schema, handler) triples for aw_tools.build_tools."""
    cache: Dict[str, ReadOnlyClient] = {}
    def c(service: str) -> ReadOnlyClient:
        if service not in cache:
            cache[service] = ReadOnlyClient(clients(service), service)
        return cache[service]
    # ---- Lambda -------------------------------------------------------------------------------------------------
    def lambda_list(principal, args):
        items, more = _lambda_pages(args.get("limit", 50))
        return {"functions": items, "returned": len(items), "moreAvailable": more}
    def _lambda_pages(limit):
        out, token = [], None
        for _ in range(20):
            resp = c("lambda").list_functions(MaxItems=50, **({"Marker": token} if token else {}))
            for f in resp.get("Functions", []):
                if f.get("FunctionName") in allow.LAMBDA_FUNCTIONS:
                    out.append({"name": f["FunctionName"], "runtime": f.get("Runtime"), "memoryMb": f.get("MemorySize"),
                                "timeoutSeconds": f.get("Timeout"), "lastModified": f.get("LastModified"),
                                "architectures": f.get("Architectures")})
                    if len(out) >= limit:
                        return out, True
            token = resp.get("NextMarker")
            if not token:
                return out, False
        return out, True
    def lambda_get(principal, args):
        name = _need(args["function"], allow.LAMBDA_FUNCTIONS, "function")
        f = c("lambda").get_function_configuration(FunctionName=name)      # configuration only; get_function (code URL) is not callable
        env = ((f.get("Environment") or {}).get("Variables")) or {}
        return {"name": f.get("FunctionName"), "runtime": f.get("Runtime"), "handler": f.get("Handler"), "memoryMb": f.get("MemorySize"),
                "timeoutSeconds": f.get("Timeout"), "ephemeralStorageMb": (f.get("EphemeralStorage") or {}).get("Size"),
                "architectures": f.get("Architectures"), "packageType": f.get("PackageType"), "codeSizeBytes": f.get("CodeSize"),
                "lastModified": f.get("LastModified"), "state": f.get("State"), "lastUpdateStatus": f.get("LastUpdateStatus"),
                "version": f.get("Version"), "roleName": _role_name(f.get("Role")), "tracing": (f.get("TracingConfig") or {}).get("Mode"),
                "layerCount": len(f.get("Layers") or []), "inVpc": bool((f.get("VpcConfig") or {}).get("VpcId")),
                "deadLetterConfigured": bool((f.get("DeadLetterConfig") or {}).get("TargetArn")),
                "environmentVariableNames": sorted(env)[:200], "environmentVariableCount": len(env),
                "note": "Environment variable values, code and code location are never returned."}
    # ---- API Gateway --------------------------------------------------------------------------------------------
    def apigw_describe(principal, args):
        name = _need(args["api"], allow.API_NAMES, "api")
        limit = args.get("limit", 100)
        for api in c("apigatewayv2").get_apis(MaxResults="100").get("Items", []):
            if api.get("Name") == name:
                routes = c("apigatewayv2").get_routes(ApiId=api["ApiId"], MaxResults=str(limit)).get("Items", [])
                stages = c("apigatewayv2").get_stages(ApiId=api["ApiId"], MaxResults="50").get("Items", [])
                return {"api": name, "type": "http", "protocol": api.get("ProtocolType"),
                        "routes": [{"route": r.get("RouteKey"), "access": r.get("AuthorizationType", "NONE")} for r in routes][:limit],
                        "stages": [{"stage": s.get("StageName"), "autoDeploy": s.get("AutoDeploy"),
                                    "throttle": (s.get("DefaultRouteSettings") or {}).get("ThrottlingRateLimit")} for s in stages]}
        for api in c("apigateway").get_rest_apis(limit=500).get("items", []):
            if api.get("name") == name:
                res = c("apigateway").get_resources(restApiId=api["id"], limit=limit).get("items", [])
                stages = c("apigateway").get_stages(restApiId=api["id"]).get("item", [])
                return {"api": name, "type": "rest",
                        "routes": [{"route": r.get("path"), "methods": sorted((r.get("resourceMethods") or {}).keys())} for r in res][:limit],
                        "stages": [{"stage": s.get("stageName"), "deployed": _iso(s.get("lastUpdatedDate")),
                                    "tracing": s.get("tracingEnabled"), "caching": s.get("cacheClusterEnabled")} for s in stages]}
        raise ex.ExecError("not_found", "no API with that name exists in this account", 404)
    # ---- CloudWatch ---------------------------------------------------------------------------------------------
    def cw_alarms(principal, args):
        state = args.get("state")
        limit = args.get("limit", 50)
        kw: Dict[str, Any] = {"MaxRecords": 100, "AlarmTypes": ["MetricAlarm"]}
        if state:
            kw["StateValue"] = state
        out, token = [], None
        for _ in range(10):
            resp = c("cloudwatch").describe_alarms(**kw, **({"NextToken": token} if token else {}))
            for a in resp.get("MetricAlarms", []):
                if str(a.get("AlarmName", "")).startswith(allow.ALARM_PREFIXES):
                    out.append({"name": a["AlarmName"], "state": a.get("StateValue"), "metric": a.get("MetricName"),
                                "namespace": a.get("Namespace"), "threshold": a.get("Threshold"), "operator": a.get("ComparisonOperator"),
                                "periodSeconds": a.get("Period"), "evaluationPeriods": a.get("EvaluationPeriods"),
                                "stateUpdated": _iso(a.get("StateUpdatedTimestamp")), "actionsEnabled": a.get("ActionsEnabled")})
            token = resp.get("NextToken")
            if len(out) >= limit or not token:
                break
        return {"alarms": out[:limit], "returned": min(len(out), limit)}
    metric_catalog = {
        "AWS/Lambda": ("FunctionName", allow.LAMBDA_FUNCTIONS, ("Invocations", "Errors", "Throttles", "Duration", "ConcurrentExecutions")),
        "AWS/DynamoDB": ("TableName", allow.DYNAMODB_TABLES, ("ConsumedReadCapacityUnits", "ConsumedWriteCapacityUnits", "ThrottledRequests", "SystemErrors", "UserErrors")),
        "AWS/ApiGateway": ("ApiName", allow.API_NAMES, ("Count", "4XXError", "5XXError", "Latency", "IntegrationLatency")),
    }
    all_metrics = sorted({m for v in metric_catalog.values() for m in v[2]})
    def cw_metric(principal, args):
        ns = args["namespace"]
        dim_name, values, metrics = metric_catalog[ns]
        if args["metric"] not in metrics:
            raise ex.ExecError("not_allow_listed", "metric is not allowed for that namespace", 403)
        _need(args["resource"], values, "resource")
        period, hours = args.get("periodSeconds", 3600), args.get("hours", 24)
        if hours * 3600 // period > 1440:
            raise ex.ExecError("invalid_arguments", "hours/periodSeconds would return more than 1440 datapoints", 400)
        end = now()
        stat = args.get("statistic", "Sum")
        resp = c("cloudwatch").get_metric_statistics(
            Namespace=ns, MetricName=args["metric"], Dimensions=[{"Name": dim_name, "Value": args["resource"]}],
            StartTime=end - hours * 3600, EndTime=end, Period=period, Statistics=[stat])
        pts = sorted(({"time": _iso(d.get("Timestamp")), "value": d.get(stat), "unit": d.get("Unit")} for d in resp.get("Datapoints", [])),
                     key=lambda d: d["time"] or "")
        return {"namespace": ns, "metric": args["metric"], "dimension": {dim_name: args["resource"]}, "statistic": stat,
                "periodSeconds": period, "datapoints": pts}
    queries = {
        "recent_errors": "fields @timestamp, @message | filter @message like /(?i)(error|exception|timed out|traceback)/ | sort @timestamp desc | limit %d",
        "errors_per_hour": "filter @message like /(?i)(error|exception|timed out|traceback)/ | stats count(*) as errors by bin(1h) | sort errors desc | limit %d",
        "lambda_report_hourly": "filter @type = \"REPORT\" | stats count(*) as invocations, avg(@duration) as avgMs, max(@duration) as maxMs, "
                                "max(@maxMemoryUsed/1000000) as maxMemMb by bin(1h) | sort invocations desc | limit %d",
    }
    def logs_insights(principal, args):
        group = _need(args["logGroup"], allow.LOG_GROUPS, "log group")
        text = queries[args["query"]] % args.get("limit", 20)             # the only interpolated value is a bounded integer
        end = int(now())
        qid = c("logs").start_query(logGroupName=group, startTime=end - args.get("hours", 3) * 3600, endTime=end, queryString=text,
                                    limit=args.get("limit", 20))["queryId"]
        deadline = now() + 15
        while True:
            r = c("logs").get_query_results(queryId=qid)
            if r.get("status") in ("Complete", "Failed", "Cancelled", "Timeout"):
                break
            if now() > deadline:
                c("logs").stop_query(queryId=qid)
                raise ex.ExecError("query_timeout", "Logs Insights query exceeded 15 s and was cancelled", 504)
            sleep(1)
        if r.get("status") != "Complete":
            raise ex.ExecError("query_failed", "Logs Insights query %s" % str(r.get("status")).lower(), 502)
        rows = [{f["field"]: str(f.get("value", ""))[:500] for f in row if f.get("field") != "@ptr"} for row in r.get("results", [])]
        return {"logGroup": group, "query": args["query"], "rows": rows[:args.get("limit", 20)],
                "bytesScanned": (r.get("statistics") or {}).get("bytesScanned"),
                "note": "Log lines may contain customer data; output is redacted and size-capped."}
    # ---- DynamoDB (metadata only) -------------------------------------------------------------------------------
    def ddb_list(principal, args):
        names, token = [], None
        for _ in range(10):
            resp = c("dynamodb").list_tables(Limit=100, **({"ExclusiveStartTableName": token} if token else {}))
            names += [n for n in resp.get("TableNames", []) if n in allow.DYNAMODB_TABLES]
            token = resp.get("LastEvaluatedTableName")
            if not token:
                break
        names = sorted(names)[:args.get("limit", 100)]
        return {"tables": names, "returned": len(names)}
    def ddb_describe(principal, args):
        t = c("dynamodb").describe_table(TableName=_need(args["table"], allow.DYNAMODB_TABLES, "table"))["Table"]
        return {"table": t.get("TableName"), "status": t.get("TableStatus"), "primaryIndex": [{"attribute": k["AttributeName"], "role": k["KeyType"]} for k in t.get("KeySchema", [])],
                "billingMode": (t.get("BillingModeSummary") or {}).get("BillingMode", "PROVISIONED"), "approximateItemCount": t.get("ItemCount"),
                "sizeBytes": t.get("TableSizeBytes"), "streamEnabled": bool((t.get("StreamSpecification") or {}).get("StreamEnabled")),
                "indexes": [{"name": i["IndexName"], "attributes": [k["AttributeName"] for k in i.get("KeySchema", [])], "status": i.get("IndexStatus")}
                            for i in t.get("GlobalSecondaryIndexes", [])],
                "created": _iso(t.get("CreationDateTime")), "note": "Metadata only. Items are never read."}
    # ---- S3 (metadata only) -------------------------------------------------------------------------------------
    def s3_buckets(principal, args):
        found = {b["Name"] for b in c("s3").list_buckets().get("Buckets", [])}
        return {"buckets": [{"bucket": b, "allowedPrefixes": list(allow.S3_PREFIXES[b])} for b in sorted(allow.S3_PREFIXES) if b in found]}
    def s3_objects(principal, args):
        bucket = _need(args["bucket"], allow.S3_PREFIXES, "bucket")
        prefix = args["prefix"]
        if ".." in prefix or not prefix.startswith(allow.S3_PREFIXES[bucket]):
            raise ex.ExecError("not_allow_listed", "prefix is not on the allow-list for that bucket", 403)
        limit = args.get("limit", 50)
        resp = c("s3").list_objects_v2(Bucket=bucket, Prefix=prefix, MaxKeys=limit)
        objs = [{"objectPath": o["Key"], "sizeBytes": o.get("Size"), "lastModified": _iso(o.get("LastModified")), "storageClass": o.get("StorageClass")}
                for o in resp.get("Contents", [])[:limit]]
        return {"bucket": bucket, "prefix": prefix, "objects": objs, "returned": len(objs), "truncated": bool(resp.get("IsTruncated")),
                "note": "Metadata only. Object bodies are never read."}
    # ---- Athena / Glue ------------------------------------------------------------------------------------------
    def analytics():
        import ph_analytics as pa
        return pa, pa.AnalyticsAdapter(c("athena"), c("glue"), sleep)
    def athena_describe(principal, args):
        pa, ad = analytics()
        return {"database": pa.DATABASE, "workgroup": pa.WORKGROUP, "governance": ad.governance(),
                "queries": {k: v[0] for k, v in pa.NAMED_QUERIES.items()}, "maxDays": pa.MAX_DAYS, "maxRows": pa.MAX_ROWS}
    def athena_run(principal, args):
        pa, ad = analytics()
        try:
            return ad.run_named(_need(args["query"], pa.NAMED_QUERIES, "query"), args.get("days", 7))
        except pa.HubError as e:
            raise ex.ExecError("tool_error", str(e)[:200], 502)
    def glue_dbs(principal, args):
        dbs = [d["Name"] for d in c("glue").get_databases(MaxResults=100).get("DatabaseList", []) if d.get("Name") in allow.GLUE_DATABASES]
        return {"databases": sorted(dbs)}
    def glue_tables(principal, args):
        db = _need(args["database"], allow.GLUE_DATABASES, "database")
        out, token = [], None
        for _ in range(10):
            resp = c("glue").get_tables(DatabaseName=db, MaxResults=100, **({"NextToken": token} if token else {}))
            for t in resp.get("TableList", []):
                sd = t.get("StorageDescriptor") or {}
                out.append({"table": t["Name"], "columns": [{"name": x.get("Name"), "type": x.get("Type")} for x in sd.get("Columns", [])][:200],
                            "partitionColumns": [x.get("Name") for x in t.get("PartitionKeys", [])], "updated": _iso(t.get("UpdateTime"))})
            token = resp.get("NextToken")
            if not token:
                break
        return {"database": db, "tables": out[:args.get("limit", 50)]}
    # ---- EventBridge / Scheduler --------------------------------------------------------------------------------
    def ev_buses(principal, args):
        return {"buses": sorted(b["Name"] for b in c("events").list_event_buses().get("EventBuses", []) if b.get("Name") in allow.EVENT_BUSES)}
    def ev_rules(principal, args):
        bus = _need(args.get("bus", "default"), allow.EVENT_BUSES, "bus")
        limit = args.get("limit", 100)
        out, token = [], None
        for _ in range(10):
            resp = c("events").list_rules(EventBusName=bus, Limit=100, **({"NextToken": token} if token else {}))
            for r in resp.get("Rules", []):     # event patterns and targets are not returned
                out.append({"name": r["Name"], "state": r.get("State"), "schedule": r.get("ScheduleExpression"),
                            "managedBy": r.get("ManagedBy"), "description": str(r.get("Description", ""))[:200]})
            token = resp.get("NextToken")
            if len(out) >= limit or not token:
                break
        return {"bus": bus, "rules": out[:limit]}
    def sched_list(principal, args):
        group = _need(args["group"], allow.SCHEDULE_GROUPS, "schedule group")
        limit = args.get("limit", 25)
        resp = c("scheduler").list_schedules(GroupName=group, MaxResults=limit)
        out = []
        for s in resp.get("Schedules", [])[:limit]:
            g = c("scheduler").get_schedule(GroupName=group, Name=s["Name"])
            # Target.Input (an arbitrary payload) is deliberately never copied.
            out.append({"name": s["Name"], "state": g.get("State"), "expression": g.get("ScheduleExpression"), "timezone": g.get("ScheduleExpressionTimezone"),
                        "target": _short_arn((g.get("Target") or {}).get("Arn")), "flexibleWindow": (g.get("FlexibleTimeWindow") or {}).get("Mode")})
        return {"group": group, "schedules": out, "moreAvailable": bool(resp.get("NextToken"))}
    # ---- registration -------------------------------------------------------------------------------------------
    def pol(name, desc, perm, mfa=False, rate=20, sens="internal", ai=True, cost="free", timeout=10):
        return p.ToolPolicy(name, p.READ, ROLES, ai_exposed=ai, provider="aws", requires_mfa=mfa, rate_per_minute=rate, description=desc,
                            permission=perm, sensitivity=sens, cost_class=cost, timeout_s=timeout)
    ns_enum = sorted(metric_catalog)
    tools = [
        (pol("ws.aws_lambda_list", "List allow-listed Lambda functions", "Reads lambda:ListFunctions. Names, runtime, memory, timeout only."),
         _obj({"limit": _limit()}), lambda_list),
        (pol("ws.aws_lambda_get_config", "Describe one Lambda function's configuration",
             "Reads lambda:GetFunctionConfiguration. Environment variable NAMES only; values, code and code location are never returned.", mfa=True),
         _obj({"function": _enum(allow.LAMBDA_FUNCTIONS)}, ("function",)), lambda_get),
        (pol("ws.aws_apigw_describe", "API Gateway routes and stages", "Reads apigateway GET on an allow-listed API: routes, methods, stages. No keys or authorizer secrets."),
         _obj({"api": _enum(allow.API_NAMES), "limit": _limit()}, ("api",)), apigw_describe),
        (pol("ws.aws_cw_alarms", "CloudWatch alarms and their state", "Reads cloudwatch:DescribeAlarms for alarms with an allow-listed name prefix.", rate=30),
         _obj({"state": _enum(("OK", "ALARM", "INSUFFICIENT_DATA")), "limit": _limit()}), cw_alarms),
        (pol("ws.aws_cw_metric_stats", "CloudWatch metric statistics for an allow-listed resource",
             "Reads cloudwatch:GetMetricStatistics for enumerated namespaces, metrics and resources (max 1440 datapoints).", rate=30),
         _obj({"namespace": _enum(ns_enum), "metric": _enum(all_metrics), "resource": {"type": "string", "minLength": 1, "maxLength": 128},
               "statistic": _enum(("Sum", "Average", "Maximum", "Minimum", "SampleCount")),
               "periodSeconds": {"type": "integer", "enum": [60, 300, 3600, 86400]}, "hours": _limit(72)},
              ("namespace", "metric", "resource")), cw_metric),
        (pol("ws.aws_logs_insights", "Named Logs Insights query on an allow-listed log group",
             "Reads logs:StartQuery/GetQueryResults with one of three fixed queries. Log lines can hold customer data, so MFA is required "
             "and the tool is not selectable by a model.", mfa=True, rate=5, sens="customer", ai=False, cost="metered", timeout=20),
         _obj({"logGroup": _enum(allow.LOG_GROUPS), "query": _enum(queries), "hours": _limit(24), "limit": _limit(50)}, ("logGroup", "query")), logs_insights),
        (pol("ws.aws_ddb_list_tables", "List allow-listed DynamoDB tables", "Reads dynamodb:ListTables. Names only."),
         _obj({"limit": _limit()}), ddb_list),
        (pol("ws.aws_ddb_describe_table", "DynamoDB table metadata (keys, indexes, size)", "Reads dynamodb:DescribeTable. Never reads items.", mfa=True),
         _obj({"table": _enum(allow.DYNAMODB_TABLES)}, ("table",)), ddb_describe),
        (pol("ws.aws_s3_list_buckets", "Allow-listed S3 buckets and prefixes", "Reads s3:ListAllMyBuckets, filtered to the allow-list."),
         _obj({}), s3_buckets),
        (pol("ws.aws_s3_list_objects", "List object metadata under an allow-listed prefix",
             "Reads s3:ListBucket under an allow-listed prefix. Size, date and class only; object bodies are never read.", mfa=True, sens="customer", rate=10),
         _obj({"bucket": _enum(allow.S3_PREFIXES), "prefix": {"type": "string", "minLength": 1, "maxLength": 200, "pattern": r"[A-Za-z0-9._/=-]+"},
               "limit": _limit(200)}, ("bucket", "prefix")), s3_objects),
        (pol("ws.aws_athena_describe", "Governed Athena workgroup limits and named queries",
             "Reads athena:GetWorkGroup on wecare-analytics-governed. No query is run.", mfa=True),
         _obj({}), athena_describe),
        (pol("ws.aws_athena_run_named", "Run one named aggregate Athena query",
             "Runs a fixed aggregate query on the governed workgroup (scan cutoff enforced). Counts and totals only; no free-form SQL.",
             mfa=True, rate=5, cost="metered", sens="customer", timeout=25),
         _obj({"query": _enum(_named_queries()), "days": _limit(90)}, ("query",)), athena_run),
        (pol("ws.aws_glue_databases", "Allow-listed Glue databases", "Reads glue:GetDatabases, filtered to the allow-list."),
         _obj({}), glue_dbs),
        (pol("ws.aws_glue_tables", "Glue tables, columns and partitions", "Reads glue:GetTables on an allow-listed database. Schema only."),
         _obj({"database": _enum(allow.GLUE_DATABASES), "limit": _limit()}, ("database",)), glue_tables),
        (pol("ws.aws_events_buses", "Allow-listed EventBridge buses", "Reads events:ListEventBuses, filtered to the allow-list."),
         _obj({}), ev_buses),
        (pol("ws.aws_events_rules", "EventBridge rules (state and schedule)", "Reads events:ListRules. Event patterns and targets are not returned."),
         _obj({"bus": _enum(allow.EVENT_BUSES), "limit": _limit()}), ev_rules),
        (pol("ws.aws_scheduler_schedules", "EventBridge Scheduler schedules", "Reads scheduler:ListSchedules and GetSchedule. Target payloads are never returned."),
         _obj({"group": _enum(allow.SCHEDULE_GROUPS), "limit": _limit(50)}, ("group",)), sched_list),
    ]
    return [(pl, sc, _guard(fn)) for pl, sc, fn in tools]
def _named_queries():
    import ph_analytics as pa
    return pa.NAMED_QUERIES
def tool_names() -> List[str]:
    return [pl.name for pl, _, _ in build(lambda s: None)]
