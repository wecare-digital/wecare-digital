"""Read-only AWS tools: schema validation, allow-list denial, secret non-disclosure, role denial, fail-closed AWS errors. No network."""
import datetime as dt
import json
import aw_aws_allowlist as allow
import aw_aws_tools as awt
import aw_exec as ex
import aw_policy as p
import aw_tools
import pytest
from botocore.exceptions import ClientError
LAMBDA = sorted(allow.LAMBDA_FUNCTIONS)[0]
TABLE = sorted(allow.DYNAMODB_TABLES)[0]
GROUP = sorted(allow.LOG_GROUPS)[0]
NOW = dt.datetime(2026, 12, 24, tzinfo=dt.timezone.utc)
def denied(op="Op"):
    return ClientError({"Error": {"Code": "AccessDeniedException", "Message": "role arn:aws:iam::123456789012:role/x not authorized"}}, op)
class Fake:
    """Records every call; any operation without a method raises AttributeError (so unexpected reads fail loudly)."""
    def __init__(self, **ops):
        self.calls = []
        for k, v in ops.items():
            setattr(self, k, self._wrap(k, v))
    def _wrap(self, k, v):
        def f(**kw):
            self.calls.append((k, kw))
            if isinstance(v, Exception):
                raise v
            return v(**kw) if callable(v) else v
        return f
SECRET = "sk_live_ABCDEFGHIJKLMNOP1234"
def make_clients(**over):
    c = {
        "lambda": Fake(list_functions={"Functions": [{"FunctionName": LAMBDA, "Runtime": "python3.12", "MemorySize": 256, "Timeout": 10},
                                                     {"FunctionName": "not-listed-fn", "Runtime": "x"}]},
                       get_function_configuration={"FunctionName": LAMBDA, "Runtime": "python3.12", "Role": "arn:aws:iam::123456789012:role/svc-role",
                                                   "Environment": {"Variables": {"STRIPE_TOKEN": SECRET, "TABLE": "tbl-value-xyz"}},
                                                   "Code": {"Location": "https://signed.example/code"}, "Layers": [{"Arn": "a"}]}),
        "dynamodb": Fake(list_tables={"TableNames": [TABLE, "other-table"]},
                         describe_table={"Table": {"TableName": TABLE, "TableStatus": "ACTIVE", "ItemCount": 5, "KeySchema": [{"AttributeName": "id", "KeyType": "HASH"}]}}),
        "s3": Fake(list_buckets={"Buckets": [{"Name": "wecare-digital-get"}, {"Name": "private-other"}]},
                   list_objects_v2={"Contents": [{"Key": "ops/a.json", "Size": 3, "LastModified": NOW}], "IsTruncated": False}),
        "scheduler": Fake(list_schedules={"Schedules": [{"Name": "s1"}]},
                          get_schedule={"State": "ENABLED", "ScheduleExpression": "rate(1 day)",
                                        "Target": {"Arn": "arn:aws:lambda:us-east-1:123456789012:function:f", "Input": json.dumps({"token": SECRET})}}),
        "events": Fake(list_event_buses={"EventBuses": [{"Name": "default"}, {"Name": "partner-bus"}]},
                       list_rules={"Rules": [{"Name": "r1", "State": "ENABLED", "EventPattern": SECRET}]}),
        "cloudwatch": Fake(describe_alarms={"MetricAlarms": [{"AlarmName": "wecare-x", "StateValue": "OK"}, {"AlarmName": "foreign-y", "StateValue": "OK"}]},
                           get_metric_statistics={"Datapoints": [{"Timestamp": NOW, "Sum": 4.0, "Unit": "Count"}]}),
        "glue": Fake(get_databases={"DatabaseList": [{"Name": "wecare_analytics"}, {"Name": "other_db"}]},
                     get_tables={"TableList": [{"Name": "t", "StorageDescriptor": {"Columns": [{"Name": "c", "Type": "string"}], "Location": "s3://x/secure"}, "PartitionKeys": [{"Name": "snapshot_date"}]}]}),
        "apigatewayv2": Fake(get_apis={"Items": [{"Name": "wecare-customer-web-auth", "ApiId": "abc", "ProtocolType": "HTTP"}]},
                             get_routes={"Items": [{"RouteKey": "GET /x", "AuthorizationType": "JWT"}]}, get_stages={"Items": [{"StageName": "$default"}]}),
        "apigateway": Fake(get_rest_apis={"items": [{"name": "wecare-digital-api", "id": "r1"}]},
                           get_resources={"items": [{"path": "/a", "resourceMethods": {"GET": {}, "POST": {}}}]}, get_stages={"item": [{"stageName": "prod"}]}),
        "logs": Fake(start_query={"queryId": "q1"}, get_query_results={"status": "Complete", "results": [[{"field": "@message", "value": "boom"}, {"field": "@ptr", "value": "z"}]]},
                     stop_query={}),
        "athena": Fake(get_work_group={"WorkGroup": {"Configuration": {"EnforceWorkGroupConfiguration": True, "BytesScannedCutoffPerQuery": 1073741824,
                                                                       "ManagedQueryResultsConfiguration": {"Enabled": True}}}},
                       start_query_execution={"QueryExecutionId": "e1"},
                       get_query_execution={"QueryExecution": {"Status": {"State": "SUCCEEDED"}, "Statistics": {"DataScannedInBytes": 10}}},
                       get_query_results={"ResultSet": {"Rows": [{"Data": [{"VarCharValue": "n"}]}, {"Data": [{"VarCharValue": "1"}]}]}}),
    }
    c.update(over)
    return c
def pipe(**over):
    clients = make_clients(**over)
    tools = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [], aws_clients=lambda s: clients[s])
    deps = ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", claim_idempotency=lambda k: True)
    return ex.Pipeline(tools, deps), clients
ADMIN = p.Principal("a", "Admin", mfa=True)
def run(name, args=None, principal=ADMIN, mode="direct", **over):
    pl, clients = pipe(**over)
    return pl.execute(principal, mode, name, args or {}), clients
def data(out):
    return out["result"]["data"]
def err(name, args, principal=ADMIN, mode="direct", **over):
    with pytest.raises(ex.ExecError) as e:
        run(name, args, principal, mode, **over)
    return e.value
AWS_TOOLS = sorted(n for n in pipe()[0].tools if n.startswith("ws.aws_"))
def test_registered_tools_are_read_only_aws_with_governance():
    assert len(AWS_TOOLS) == 17
    for n in AWS_TOOLS:
        pol = pipe()[0].tools[n].policy
        assert pol.risk == p.READ and pol.roles == {"Admin", "Operator"} and pol.provider == "aws" and pol.permission and 1 <= pol.rate_per_minute <= 30
        assert pipe()[0].tools[n].schema["additionalProperties"] is False
def test_not_registered_without_clients():
    assert not [n for n in aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: []) if n.startswith("ws.aws_")]
def test_sensitive_tools_need_mfa_and_logs_not_model_selectable():
    pl, _ = pipe()
    for n in ("ws.aws_lambda_get_config", "ws.aws_logs_insights", "ws.aws_s3_list_objects", "ws.aws_athena_run_named", "ws.aws_ddb_describe_table"):
        assert pl.tools[n].policy.requires_mfa is True
    assert pl.tools["ws.aws_logs_insights"].policy.ai_exposed is False
    assert err("ws.aws_lambda_get_config", {"function": LAMBDA}, p.Principal("a", "Admin", mfa=False)).code == "mfa_required"
    assert err("ws.aws_logs_insights", {"logGroup": GROUP, "query": "recent_errors"}, mode="ai").status == 403
def test_viewer_and_partner_denied_everywhere_and_hidden():
    pl, _ = pipe()
    for role in ("Viewer", "Partner"):
        pr = p.Principal("u", role, mfa=True, tenant="t" if role == "Partner" else None)
        assert not [t for t in pl.catalog(pr) if t["name"].startswith("ws.aws_")]
        for n in AWS_TOOLS:
            with pytest.raises(ex.ExecError) as e:
                pl.execute(pr, "direct", n, {"tenantId": "t"} if role == "Partner" else {})
            assert e.value.status == 403
    assert len([t for t in pl.catalog(p.Principal("o", "Operator", mfa=True)) if t["name"].startswith("ws.aws_")]) == 17
def test_schema_rejects_unknown_fields_wrong_types_and_bounds():
    assert err("ws.aws_lambda_list", {"limit": 101}).status == 400
    assert err("ws.aws_lambda_list", {"limit": 0}).status == 400
    assert err("ws.aws_lambda_list", {"limit": "5"}).status == 400
    assert err("ws.aws_lambda_list", {"extra": 1}).status == 400
    assert err("ws.aws_cw_alarms", {"state": "BROKEN"}).status == 400
    assert err("ws.aws_cw_metric_stats", {"namespace": "AWS/Lambda", "metric": "Errors"}).status == 400      # resource required
    assert err("ws.aws_cw_metric_stats", {"namespace": "AWS/EC2", "metric": "Errors", "resource": "x"}).status == 400
    assert err("ws.aws_cw_metric_stats", {"namespace": "AWS/Lambda", "metric": "Errors", "resource": LAMBDA, "hours": 73}).status == 400
    assert err("ws.aws_logs_insights", {"logGroup": GROUP, "query": "fields @message | limit 1"}).status == 400   # no free-form query
    assert err("ws.aws_s3_list_objects", {"bucket": "wecare-digital-get", "prefix": "ops/a b"}).status == 400
def test_allow_list_denial_and_no_aws_call():
    for name, args in (("ws.aws_lambda_get_config", {"function": "some-other-function"}), ("ws.aws_ddb_describe_table", {"table": "unlisted"}),
                       ("ws.aws_logs_insights", {"logGroup": "/aws/lambda/unlisted", "query": "recent_errors"}),
                       ("ws.aws_glue_tables", {"database": "other_db"}), ("ws.aws_events_rules", {"bus": "partner-bus"}),
                       ("ws.aws_scheduler_schedules", {"group": "nope"}), ("ws.aws_apigw_describe", {"api": "nope"}),
                       ("ws.aws_s3_list_objects", {"bucket": "private-other", "prefix": "ops/"}), ("ws.aws_athena_run_named", {"query": "select * from t"})):
        pl, clients = pipe()
        with pytest.raises(ex.ExecError) as e:
            pl.execute(ADMIN, "direct", name, args)
        assert e.value.status == 400 and not any(c.calls for c in clients.values()), name
def test_s3_prefix_must_be_allow_listed_and_never_reads_bodies():
    for bad in ("secure/", "secure/d/analytics/", "o/", "x", "ops/../secure/"):
        e = err("ws.aws_s3_list_objects", {"bucket": "wecare-digital-get", "prefix": bad})
        assert e.status == 403 and e.code == "not_allow_listed"
    out, clients = run("ws.aws_s3_list_objects", {"bucket": "wecare-digital-get", "prefix": "ops/", "limit": 5})
    assert data(out)["objects"][0]["objectPath"] == "ops/a.json"
    assert clients["s3"].calls == [("list_objects_v2", {"Bucket": "wecare-digital-get", "Prefix": "ops/", "MaxKeys": 5})]
    assert [b["bucket"] for b in data(run("ws.aws_s3_list_buckets")[0])["buckets"]] == ["wecare-digital-get"]
def test_lambda_env_values_never_returned_only_names():
    out, _ = run("ws.aws_lambda_get_config", {"function": LAMBDA})
    blob = json.dumps(out)
    assert SECRET not in blob and "tbl-value-xyz" not in blob and "signed.example" not in blob and "123456789012" not in blob
    d = data(out)
    assert d["environmentVariableNames"] == ["STRIPE_TOKEN", "TABLE"] and d["roleName"] == "svc-role" and d["layerCount"] == 1
def test_lambda_list_filters_to_allow_list():
    assert [f["name"] for f in data(run("ws.aws_lambda_list")[0])["functions"]] == [LAMBDA]
def test_scheduler_and_events_do_not_leak_payloads():
    out, _ = run("ws.aws_scheduler_schedules", {"group": "default"})
    assert SECRET not in json.dumps(out) and data(out)["schedules"][0]["target"] == "lambda:function:f"
    out, _ = run("ws.aws_events_rules", {})
    assert SECRET not in json.dumps(out) and [r["name"] for r in data(out)["rules"]] == ["r1"]
    assert [b for b in data(run("ws.aws_events_buses")[0])["buses"]] == ["default"]
def test_dynamodb_is_metadata_only():
    out, clients = run("ws.aws_ddb_describe_table", {"table": TABLE})
    assert "Metadata only" in data(out)["note"] and [c[0] for c in clients["dynamodb"].calls] == ["describe_table"]
    assert data(run("ws.aws_ddb_list_tables")[0])["tables"] == [TABLE]
    client = awt.ReadOnlyClient(Fake(get_item={}, scan={}, query={}, describe_table={}), "dynamodb")
    for op in ("get_item", "scan", "query", "batch_get_item", "export_table_to_point_in_time"):
        with pytest.raises(ex.ExecError) as e:
            getattr(client, op)
        assert e.value.code == "operation_not_allowed"
def test_read_only_wrapper_blocks_data_reads_on_every_service():
    forbidden = {"s3": "get_object", "lambda": "invoke", "athena": "create_work_group", "logs": "get_log_events", "scheduler": "delete_schedule",
                 "events": "put_events", "glue": "delete_table", "cloudwatch": "put_metric_data"}
    assert set(forbidden) <= set(awt.OPS)
    for svc, op in forbidden.items():
        with pytest.raises(ex.ExecError):
            getattr(awt.ReadOnlyClient(Fake(**{op: {}}), svc), op)
    for svc, ops in awt.OPS.items():
        assert not [o for o in ops if o.startswith(("put_", "delete_", "create_", "update_", "invoke", "get_object", "get_item", "scan", "query"))], svc
def test_metric_stats_bounds_and_allow_list():
    out, clients = run("ws.aws_cw_metric_stats", {"namespace": "AWS/Lambda", "metric": "Errors", "resource": LAMBDA, "hours": 2, "periodSeconds": 60})
    assert data(out)["datapoints"][0]["value"] == 4.0
    assert clients["cloudwatch"].calls[0][1]["Dimensions"] == [{"Name": "FunctionName", "Value": LAMBDA}]
    assert err("ws.aws_cw_metric_stats", {"namespace": "AWS/Lambda", "metric": "Errors", "resource": "unlisted"}).code == "not_allow_listed"
    assert err("ws.aws_cw_metric_stats", {"namespace": "AWS/Lambda", "metric": "Count", "resource": LAMBDA}).code == "not_allow_listed"
    assert err("ws.aws_cw_metric_stats", {"namespace": "AWS/Lambda", "metric": "Errors", "resource": LAMBDA, "hours": 72, "periodSeconds": 60}).status == 400
def test_alarms_filtered_by_prefix():
    assert [a["name"] for a in data(run("ws.aws_cw_alarms")[0])["alarms"]] == ["wecare-x"]
def test_logs_insights_uses_fixed_query_and_bounded_limit():
    out, clients = run("ws.aws_logs_insights", {"logGroup": GROUP, "query": "recent_errors", "limit": 7, "hours": 2})
    call = clients["logs"].calls[0][1]
    assert call["logGroupName"] == GROUP and call["queryString"].endswith("limit 7") and call["limit"] == 7
    assert data(out)["rows"] == [{"@message": "boom"}]
def test_logs_insights_timeout_cancels_query():
    t = [0.0]
    pending = Fake(start_query={"queryId": "q"}, get_query_results={"status": "Running"}, stop_query={})
    clients = make_clients(logs=pending)
    tools = {x[0].name: x for x in awt.build(lambda s: clients[s], sleep=lambda s: t.__setitem__(0, t[0] + 10), now=lambda: t[0])}
    with pytest.raises(ex.ExecError) as e:
        tools["ws.aws_logs_insights"][2](ADMIN, {"logGroup": GROUP, "query": "recent_errors"})
    assert e.value.code == "query_timeout" and ("stop_query", {"queryId": "q"}) in pending.calls
def test_athena_only_named_queries_on_governed_workgroup():
    out, clients = run("ws.aws_athena_run_named", {"query": "whatsapp_delivery_status_daily", "days": 3})
    assert data(out)["rows"] == [{"n": "1"}]
    kw = clients["athena"].calls[1][1]
    assert kw["WorkGroup"] == "wecare-analytics-governed" and kw["QueryExecutionContext"] == {"Database": "wecare_analytics"}
    assert "snapshot_date >=" in kw["QueryString"]
    d = data(run("ws.aws_athena_describe")[0])
    assert d["workgroup"] == "wecare-analytics-governed" and d["governance"]["problems"] == []
def test_athena_refuses_ungoverned_workgroup():
    loose = Fake(get_work_group={"WorkGroup": {"Configuration": {"EnforceWorkGroupConfiguration": False}}})
    e = err("ws.aws_athena_run_named", {"query": "whatsapp_orders_by_channel"}, athena=loose)
    assert e.status == 502 and "refused" in e.message
def test_glue_apigw():
    assert data(run("ws.aws_glue_databases")[0])["databases"] == ["wecare_analytics"]
    t = data(run("ws.aws_glue_tables", {"database": "wecare_analytics"})[0])["tables"][0]
    assert t["columns"] == [{"name": "c", "type": "string"}] and t["partitionColumns"] == ["snapshot_date"] and "s3://" not in json.dumps(t)
    assert data(run("ws.aws_apigw_describe", {"api": "wecare-customer-web-auth"})[0])["type"] == "http"
    rest = data(run("ws.aws_apigw_describe", {"api": "wecare-digital-api"}, apigatewayv2=Fake(get_apis={"Items": []}))[0])
    assert rest["type"] == "rest" and rest["routes"][0]["methods"] == ["GET", "POST"]
def test_aws_denial_fails_closed_with_403_and_no_aws_message():
    e = err("ws.aws_lambda_list", {}, **{"lambda": Fake(list_functions=denied())})
    assert e.status == 403 and e.code == "aws_access_denied" and "123456789012" not in e.message and "AccessDeniedException" in e.message
    e = err("ws.aws_ddb_list_tables", {}, dynamodb=Fake(list_tables=denied()))
    assert e.status == 403
def test_aws_outage_is_503():
    boom = ClientError({"Error": {"Code": "ServiceUnavailable", "Message": "m"}}, "Op")
    e = err("ws.aws_glue_databases", {}, glue=Fake(get_databases=boom))
    assert e.status == 503 and e.code == "aws_unavailable"
    from botocore.exceptions import EndpointConnectionError
    assert err("ws.aws_cw_alarms", {}, cloudwatch=Fake(describe_alarms=EndpointConnectionError(endpoint_url="https://x"))).status == 503
def test_catalog_lists_every_aws_tool():
    cat = aw_tools.INTEGRATIONS
    row = [i for i in cat if i["id"] == "aws-read"][0]
    assert sorted(row["tools"]) == AWS_TOOLS and row["servedBy"] == "ai-workspace"
def test_policy_template_is_least_privilege():
    import pathlib
    doc = json.loads((pathlib.Path(__file__).resolve().parents[3] / "infra" / "ai-workspace-aws-tools.policy.json").read_text())
    acts = [a for s in doc["Statement"] for a in s["Action"]]
    assert all(s["Effect"] == "Allow" for s in doc["Statement"])
    bad = ("PutItem", "DeleteItem", "UpdateItem", "GetItem", "Scan", "Query", "InvokeFunction", "GetFunction", "PutObject", "DeleteObject", "*")
    assert not [a for a in acts if a.split(":")[1] in bad or a.endswith(":*")]
    assert "s3:GetObject" in acts and next(s for s in doc["Statement"] if "s3:GetObject" in s["Action"])["Resource"].endswith("/operational/*")
def test_output_field_names_survive_redaction():
    # safety.redact blanks any key containing words like key/auth/token; metadata fields must not be silently blanked.
    out, _ = run("ws.aws_ddb_describe_table", {"table": TABLE})
    assert data(out)["primaryIndex"] == [{"attribute": "id", "role": "HASH"}]
    assert "[redacted]" not in json.dumps(data(run("ws.aws_apigw_describe", {"api": "wecare-customer-web-auth"})[0]))
