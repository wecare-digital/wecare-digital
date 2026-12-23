"""Native read-only AWS tools: schemas, role/MFA, bounds, redaction, SELECT-only Athena, docs host allow-list, IAM statements."""
import json
import pathlib
import re
import aw_exec as ex
import aw_policy as p
import aw_tools
import aw_tools_aws as aws
import pytest
ROOT = pathlib.Path(__file__).resolve().parents[3]
ADMIN, OPER, VIEW = p.Principal("a", "Admin", mfa=True), p.Principal("o", "Operator", mfa=True), p.Principal("v", "Viewer", mfa=True)
class Fake:
    """Records every API call name so a test can prove nothing but List/Describe/Get ran."""
    def __init__(self, **handlers):
        self.calls, self.h = [], handlers
    def __getattr__(self, name):
        def call(**kw):
            self.calls.append((name, kw))
            return self.h[name](**kw) if callable(self.h.get(name)) else self.h.get(name, {})
        return call
def pipe(clients=None, http=None):
    tl = aws.tools(lambda n: clients[n], http)
    tools = {pol.name: ex.Tool(pol, sch, fn) for pol, sch, fn in tl}
    deps = ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", claim_idempotency=lambda k: True)
    return ex.Pipeline(tools, deps), tools
def run(pl, who, name, args=None):
    out = pl.execute(who, "direct", name, args or {})["result"]["data"]
    assert "[redacted]" not in json.dumps(out), "a result field name is masked by the pipeline redactor"
    return out
def test_registered_through_build_tools_and_all_read_only():
    t = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [])
    mine = {n: x for n, x in t.items() if n.startswith("aws.")}
    assert sorted(mine) == sorted(aws.TOOL_IDS) and len(mine) == 12
    assert {x.policy.risk for x in mine.values()} == {p.READ}
    assert all(not x.policy.approval_needed and x.schema["additionalProperties"] is False for x in mine.values())
    assert all(x.policy.roles <= {"Admin", "Operator"} for x in mine.values())          # never Viewer/Partner
    assert all(x.policy.mfa_needed for n, x in mine.items() if n != "aws.context_docs")
    assert mine["aws.athena_query"].policy.roles == {"Admin"} and mine["aws.athena_query"].policy.cost_class == "metered"
    assert mine["aws.athena_query"].policy.rate_per_minute <= 3 and not mine["aws.athena_query"].policy.ai_exposed
def test_role_mfa_denial_and_extra_args_rejected():
    pl, _ = pipe({"dynamodb": Fake(), "lambda": Fake()})
    with pytest.raises(ex.ExecError):
        pl.execute(VIEW, "direct", "aws.dynamodb_tables", {})
    with pytest.raises(ex.ExecError):
        pl.execute(p.Principal("o", "Operator", mfa=False), "direct", "aws.dynamodb_tables", {})
    with pytest.raises(ex.ExecError):
        pl.execute(OPER, "direct", "aws.athena_query", {"sql": "select 1"})                 # Admin only
    for name, bad in [("aws.dynamodb_tables", {"x": 1}), ("aws.lambda_functions", {"limit": 201}), ("aws.lambda_function", {"name": "other-fn"}),
                      ("aws.cloudwatch_log_errors", {"logGroup": "/aws/lambda/other"}), ("aws.cloudwatch_log_errors", {"logGroup": "/aws/lambda/wecare-x", "hours": 25}),
                      ("aws.glue_tables", {"database": "other"}), ("aws.cloudwatch_alarms", {"state": "BAD"}), ("aws.apigw_routes", {"limit": 501}),
                      ("aws.athena_query", {"sql": "select 1", "maxRows": 101}), ("aws.context_docs", {"query": "ab"})]:
        with pytest.raises(ex.ExecError):
            pl.execute(ADMIN, "direct", name, bad)
def test_visibility_by_role():
    pl, _ = pipe({})
    names = lambda who: {c["name"] for c in pl.catalog(who)}  # noqa: E731
    assert names(ADMIN) == set(aws.TOOL_IDS)
    assert names(OPER) == set(aws.TOOL_IDS) - {"aws.athena_query"}
    assert names(VIEW) == set()
def test_lambda_list_paginates_bounds_and_hides_environment():
    pages = {None: {"Functions": [{"FunctionName": "wecare-b", "Runtime": "python3.12", "LastModified": "t"}, {"FunctionName": "other", "Runtime": "x"}], "NextMarker": "m"},
             "m": {"Functions": [{"FunctionName": "wecare-a", "Runtime": "python3.12", "LastModified": "t2"}]}}
    lam = Fake(list_functions=lambda Marker=None: pages[Marker], get_alias=lambda FunctionName, Name: {"FunctionVersion": "7"})
    out = run(pipe({"lambda": lam})[0], ADMIN, "aws.lambda_functions", {"limit": 1})
    assert [f["name"] for f in out["functions"]] == ["wecare-a"] and out["matched"] == 2 and out["truncated"] is True and out["functions"][0]["liveAliasVersion"] == "7"
    assert {c[0] for c in lam.calls} <= {"list_functions", "get_alias"}
def test_lambda_function_drops_environment_values_and_returns_last_ten_versions():
    cfg = {"FunctionName": "wecare-x", "Runtime": "python3.12", "Role": "arn:aws:iam::1:role/r1", "Environment": {"Variables": {"API_KEY": "TOPSECRETVALUE", "B": "v"}}}
    vers = {"Versions": [{"Version": "$LATEST"}] + [{"Version": str(i)} for i in range(1, 16)]}
    lam = Fake(get_function_configuration=cfg, list_aliases={"Aliases": [{"Name": "live", "FunctionVersion": "15"}]}, list_versions_by_function=vers)
    out = run(pipe({"lambda": lam})[0], ADMIN, "aws.lambda_function", {"name": "wecare-x"})
    blob = json.dumps(out)
    assert "TOPSECRETVALUE" not in blob and '"v"' not in blob and out["environmentVariableCount"] == 2
    assert [v["version"] for v in out["lastVersions"]] == [str(i) for i in range(6, 16)] and out["aliases"] == [{"name": "live", "version": "15"}]
    assert out["roleName"] == "r1"
def test_apigw_routes_resolve_targets_and_use_fixed_api():
    gw = Fake(get_routes={"Items": [{"RouteKey": "GET /a", "Target": "integrations/i1", "AuthorizationType": "JWT"}, {"RouteKey": "POST /b", "Target": "integrations/i2"}]},
              get_integrations={"Items": [{"IntegrationId": "i1", "IntegrationUri": "arn:lambda:one"}]})
    out = run(pipe({"apigatewayv2": gw})[0], ADMIN, "aws.apigw_routes", {"contains": "GET"})
    assert out["routes"] == [{"route": "GET /a", "target": "arn:lambda:one", "securityType": "JWT", "securityId": None}] and out["totalRoutes"] == 2
    assert all(kw["ApiId"] == "zllr9lrg7j" for _, kw in gw.calls)
def test_log_errors_redacts_and_caps_lines():
    msgs = ["[ERROR] user bob@example.com phone +91 98765 43210 arn:aws:lambda:us-east-1:775261844268:function:wecare-x token Bearer abcdefghijklmnop acct 775261844268 key AKIAABCDEFGHIJKLMNOP"] + ["Error %d" % i for i in range(40)]
    ev = [{"timestamp": 1000 + i, "message": m} for i, m in enumerate(msgs)]
    logs = Fake(filter_log_events={"events": ev})
    out = run(pipe({"logs": logs})[0], ADMIN, "aws.cloudwatch_log_errors", {"logGroup": "/aws/lambda/wecare-x", "hours": 2})
    assert out["matchedEvents"] == 41 and len(out["lines"]) == 20
    old = aws._sanitise_line(msgs[0])
    for leak in ("bob@example.com", "98765 43210", "775261844268", "abcdefghijklmnop", "AKIAABCDEFGHIJKLMNOP", "arn:aws"):
        assert leak not in old
    (name, kw), = logs.calls
    assert name == "filter_log_events" and kw["logGroupName"] == "/aws/lambda/wecare-x" and kw["endTime"] - kw["startTime"] == 2 * 3600 * 1000
def test_log_errors_pagination_is_bounded():
    logs = Fake(filter_log_events={"events": [{"timestamp": 1, "message": "Error"}], "nextToken": "n"})
    out = run(pipe({"logs": logs})[0], ADMIN, "aws.cloudwatch_log_errors", {"logGroup": "/aws/lambda/wecare-x"})
    assert len(logs.calls) == 10 and out["moreMayExist"] is True
def test_dynamodb_is_describe_only_and_filtered():
    ddb = Fake(list_tables={"TableNames": ["stack-wecare-digital-A", "unrelated", "wecare-b"]},
               describe_table={"Table": {"TableStatus": "ACTIVE", "ItemCount": 5, "GlobalSecondaryIndexes": [{"IndexName": "g", "IndexStatus": "ACTIVE"}]}})
    out = run(pipe({"dynamodb": ddb})[0], ADMIN, "aws.dynamodb_tables", {})
    assert [t["name"] for t in out["tables"]] == ["stack-wecare-digital-A", "wecare-b"] and out["tables"][0]["gsis"] == [{"name": "g", "status": "ACTIVE"}]
    assert {c[0] for c in ddb.calls} == {"list_tables", "describe_table"}
def test_s3_reports_public_access_block_without_listing_objects():
    s3 = Fake(list_buckets={"Buckets": [{"Name": "wecare-x"}, {"Name": "cdk-assets"}]}, get_bucket_location={"LocationConstraint": None},
              get_public_access_block={"PublicAccessBlockConfiguration": {"BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True}})
    out = run(pipe({"s3": s3})[0], ADMIN, "aws.s3_buckets", {})
    assert out["buckets"][0]["name"] == "wecare-x" and out["buckets"][0]["region"] == "us-east-1" and out["buckets"][0]["allBlocked"] is True and out["count"] == 1
    assert not any("list_objects" in c[0] or "get_object" in c[0] for c in s3.calls)
@pytest.mark.parametrize("sql", ["delete from t", "insert into t select 1", "drop table t", "create table x as select 1", "select 1; select 2", "select 1 -- x",
                                 "select /* c */ 1", "show tables", "describe t", "unload (select 1) to 's3://b'", "select * from information_schema.tables", "with a as (select 1) insert into t select * from a",
                                 "", "   ", "select 1 into x"])
def test_athena_rejects_non_select(sql):
    with pytest.raises(ValueError):
        aws.validate_select(sql)
@pytest.mark.parametrize("sql", ["select * from whatsapp_orders limit 5", "SELECT count(*) FROM wecare_analytics.whatsapp_orders;", "with a as (select 1 x) select * from a"])
def test_athena_accepts_select(sql):
    assert aws.validate_select(sql)
def test_athena_runs_in_governed_workgroup_only_and_caps_rows():
    rows = [{"Data": [{"VarCharValue": "n"}]}] + [{"Data": [{"VarCharValue": str(i)}]} for i in range(101)]
    ath = Fake(start_query_execution={"QueryExecutionId": "q1"},
               get_query_execution={"QueryExecution": {"Status": {"State": "SUCCEEDED"}, "Statistics": {"DataScannedInBytes": 10}}},
               get_query_results={"ResultSet": {"Rows": rows, "ResultSetMetadata": {"ColumnInfo": [{"Label": "n"}]}}})
    pl, _ = pipe({"athena": ath})
    out = run(pl, ADMIN, "aws.athena_query", {"sql": "select n from t", "maxRows": 100})
    assert out["rowCount"] == 100 and out["moreRows"] is True and out["columns"] == ["n"] and out["dataScannedBytes"] == 10
    start = next(kw for n, kw in ath.calls if n == "start_query_execution")
    assert start["WorkGroup"] == "wecare-analytics-governed" and next(kw for n, kw in ath.calls if n == "get_query_results")["MaxResults"] == 101
    with pytest.raises(ex.ExecError):
        pl.execute(ADMIN, "direct", "aws.athena_query", {"sql": "drop table t"})
    assert sum(1 for n, _ in ath.calls if n == "start_query_execution") == 1                  # the rejected statement never reached Athena
def test_athena_timeout_stops_the_query():
    t = [0.0]
    ath = Fake(start_query_execution={"QueryExecutionId": "q2"}, get_query_execution={"QueryExecution": {"Status": {"State": "RUNNING"}}})
    a = aws.AwsTools(lambda n: ath, now=lambda: t.__setitem__(0, t[0] + 10) or t[0], sleep=lambda s: None)
    out = a.athena_query(ADMIN, {"sql": "select 1"})
    assert out["state"] == "TIMED_OUT_AND_STOPPED" and any(n == "stop_query_execution" for n, _ in ath.calls)
def test_glue_only_opens_the_analytics_database():
    glue = Fake(get_database={"Database": {"Name": "wecare_analytics"}}, get_tables={"TableList": [{"Name": "t", "StorageDescriptor": {"Location": "s3://b/p/", "Columns": [{"Name": "c", "Type": "string"}]}}]})
    out = run(pipe({"glue": glue})[0], ADMIN, "aws.glue_tables", {})
    assert out["tables"][0]["columns"] == [{"name": "c", "type": "string"}] and glue.calls[0][1] == {"Name": "wecare_analytics"}
def test_eventbridge_and_scheduler_return_targets_not_payloads():
    ev = Fake(list_rules={"Rules": [{"Name": "r", "State": "ENABLED", "ScheduleExpression": "rate(1 day)"}]},
              list_targets_by_rule={"Targets": [{"Arn": "arn:t", "Input": "{\"secret\":\"S3CRET\"}"}]})
    sc = Fake(list_schedules={"Schedules": [{"GroupName": "g", "Name": "s", "State": "ENABLED", "Target": {"Arn": "arn:s"}}]},
              get_schedule={"ScheduleExpression": "cron(0 1 * * ? *)", "Target": {"Input": "S3CRET"}})
    pl, _ = pipe({"events": ev, "scheduler": sc})
    a, b = run(pl, ADMIN, "aws.eventbridge_rules"), run(pl, ADMIN, "aws.scheduler_schedules")
    assert a["rules"][0]["targetArns"] == ["arn:t"] and b["schedules"][0]["schedule"] == "cron(0 1 * * ? *)" and "S3CRET" not in json.dumps([a, b])
def test_alarms_state_filter_and_pagination_bound():
    cw = Fake(describe_alarms={"MetricAlarms": [{"AlarmName": "x", "StateValue": "ALARM", "MetricName": "Errors"}], "NextToken": "n"})
    out = run(pipe({"cloudwatch": cw})[0], ADMIN, "aws.cloudwatch_alarms", {"state": "ALARM", "limit": 3})
    assert out["count"] == 3 and all(kw["StateValue"] == "ALARM" for _, kw in cw.calls)
class FakeHttp:
    def __init__(self, body, status=200):
        self.body, self.status, self.calls = body, status, []
    def request(self, method, url, **kw):
        self.calls.append((method, url, kw))
        return self.status, self.body
def test_context_docs_uses_fixed_https_host_and_filters_foreign_links():
    body = {"suggestions": [{"textExcerptSuggestion": {"link": "https://docs.aws.amazon.com/lambda/x.html?a=1#h", "title": "T", "summary": "S"}},
                            {"textExcerptSuggestion": {"link": "https://evil.example.com/p", "title": "E"}},
                            {"textExcerptSuggestion": {"link": "https://docs.aws.amazon.com.evil.com/p", "title": "E2"}}]}
    h = FakeHttp(body)
    out = run(pipe({}, h)[0], OPER, "aws.context_docs", {"query": "lambda concurrency"})
    assert [r["url"] for r in out["results"]] == ["https://docs.aws.amazon.com/lambda/x.html"]
    (m, url, kw), = h.calls
    assert m == "POST" and url.startswith("https://proxy.search.docs.aws.com/search?session=") and "lambda concurrency" in json.dumps(kw["json_body"])
    with pytest.raises(ex.ExecError):
        run(pipe({}, FakeHttp(None, 500))[0], OPER, "aws.context_docs", {"query": "lambda concurrency"})
def test_module_makes_no_mutating_or_data_plane_calls():
    src = (ROOT / "amplify/functions/integrations/ai-workspace/aw_tools_aws.py").read_text()
    code = "\n".join(l for l in src.splitlines() if not l.lstrip().startswith("#"))
    for banned in (".scan(", ".query(", ".get_item(", ".put_", ".delete_", ".update_", ".create_", ".invoke(", "get_secret_value", ".list_objects", ".get_object(",
                   ".put_item(", "start_query(", "os.environ"):
        assert banned not in code, banned
    assert len(re.findall(r"https://", code)) == 2        # docs search URL + docs link pattern; no other host
# ---- IAM statements -------------------------------------------------------------------------------------------
def _yml():
    return (ROOT / "infra" / "ai-workspace.yml").read_text()
def _stmt(sid):
    t = _yml()
    s = t.index("- Sid: " + sid)
    n = t.find("\n              - Sid:", s + 10)
    e = t.find("\nOutputs:", s)
    return t[s: min(x for x in (n, e) if x != -1)]
def test_aws_iam_statements_are_read_only_and_resource_scoped():
    sids = re.findall(r"- Sid: (Aws\w+)", _yml())
    assert len(sids) == 12
    for sid in sids:
        b = _stmt(sid)
        acts = re.findall(r"\b(?:lambda|dynamodb|s3|cloudwatch|scheduler|apigateway|logs|athena|glue|events):[A-Za-z*]+", b)
        assert acts and not any("*" in a for a in acts), sid
        assert not re.search(r":(Put|Delete|Update|Create|Invoke|Scan|Query|GetItem|BatchGet|Send|Tag|Start(?!QueryExecution))", " ".join(acts)), (sid, acts)
        if "Resource: '*'" in b:
            assert sid == "AwsReadListOnly" and all(re.search(r":(List|Describe)", a) for a in acts), sid
    assert "athena:StartQueryExecution" in _stmt("AwsAthenaGovernedWorkgroupOnly") and "workgroup/wecare-analytics-governed" in _stmt("AwsAthenaGovernedWorkgroupOnly")
    assert "aws:CalledVia" in _stmt("AwsAthenaReadsAnalyticsPrefixViaAthenaOnly") and "secure/d/analytics/whatsapp/operational/" in _stmt("AwsAthenaReadsAnalyticsPrefixViaAthenaOnly")
    assert "/aws/lambda/wecare-" in _stmt("AwsReadWecareLambdaLogsOnly") and "zllr9lrg7j" in _stmt("AwsReadHttpApiRoutes")
