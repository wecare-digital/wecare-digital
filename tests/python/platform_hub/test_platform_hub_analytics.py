import pytest
import ph_analytics as an
import ph_probes as pr
from ph_core import HubError
from hub_fakes import FakeHttp


class FakeAthena:
    def __init__(self, cfg=None, state="SUCCEEDED", data_rows=1, never_finish=False):
        self.data_rows, self.never_finish = data_rows, never_finish
        self.cfg = cfg or {"EnforceWorkGroupConfiguration": True, "BytesScannedCutoffPerQuery": 1073741824,
                           "ManagedQueryResultsConfiguration": {"Enabled": True}}
        self.state, self.sql, self.workgroup, self.stopped = state, None, None, False

    def get_work_group(self, WorkGroup):
        return {"WorkGroup": {"Configuration": self.cfg}}

    def start_query_execution(self, QueryString, WorkGroup, QueryExecutionContext):
        self.sql, self.workgroup = QueryString, WorkGroup
        return {"QueryExecutionId": "q1"}

    def get_query_execution(self, QueryExecutionId):
        if self.never_finish:
            return {"QueryExecution": {"Status": {"State": "RUNNING"}}}
        return {"QueryExecution": {"Status": {"State": self.state}, "Statistics": {"DataScannedInBytes": 1234}}}

    def stop_query_execution(self, QueryExecutionId):
        self.stopped = True

    def get_query_results(self, QueryExecutionId, MaxResults):
        header = {"Data": [{"VarCharValue": "payment_status"}, {"VarCharValue": "orders"}]}
        body = [{"Data": [{"VarCharValue": "PAID"}, {"VarCharValue": str(i + 3)}]} for i in range(self.data_rows)]
        return {"ResultSet": {"Rows": ([header] + body)[:MaxResults]}}


class FakeGlue:
    def get_tables(self, DatabaseName):
        return {"TableList": [{"Name": "t", "StorageDescriptor": {"Columns": [{}, {}]}, "PartitionKeys": [{"Name": "snapshot_date"}]}]}


def adapter(**kw):
    return an.AnalyticsAdapter(FakeAthena(**kw), FakeGlue(), sleep=lambda s: None)


def test_runs_only_in_governed_workgroup_and_returns_rows():
    a = adapter()
    out = a.run_named("whatsapp_orders_payment_daily", 7)
    assert a.athena.workgroup == "wecare-analytics-governed"
    assert out["rows"] == [{"payment_status": "PAID", "orders": "3"}] and out["bytesScanned"] == 1234
    assert "snapshot_date >=" in a.athena.sql


def test_unknown_query_and_bad_days_are_rejected():
    a = adapter()
    for q, d in (("DROP TABLE x", 7), ("whatsapp_orders_payment_daily", 0), ("whatsapp_orders_payment_daily", 91),
                 ("whatsapp_orders_payment_daily", "7; DROP"), ("whatsapp_orders_payment_daily", True)):
        with pytest.raises(HubError):
            a.run_named(q, d)
    assert a.athena.sql is None


def test_refuses_ungoverned_workgroup():
    for cfg in ({"EnforceWorkGroupConfiguration": False, "BytesScannedCutoffPerQuery": 1, "ManagedQueryResultsConfiguration": {"Enabled": True}},
                {"EnforceWorkGroupConfiguration": True, "ManagedQueryResultsConfiguration": {"Enabled": True}},
                {"EnforceWorkGroupConfiguration": True, "BytesScannedCutoffPerQuery": 10 ** 13, "ManagedQueryResultsConfiguration": {"Enabled": True}},
                {"EnforceWorkGroupConfiguration": True, "BytesScannedCutoffPerQuery": 1}):
        a = adapter(cfg=cfg)
        with pytest.raises(HubError):
            a.run_named("whatsapp_orders_payment_daily", 7)
        assert a.athena.sql is None


def test_no_named_query_selects_identifiers_or_free_text():
    banned = ("whatsapp_message_id", "phone_number_id", "payment_reference_id", "record_id", "order_id", "short_id",
              "submission_id", "reference_id", "event_id", "SELECT *")
    for name, (_, sql) in an.NAMED_QUERIES.items():
        assert "GROUP BY" in sql and "snapshot_date >=" in sql, name
        select = sql.split("FROM")[0]
        assert not any(b in select for b in banned), name


def test_failed_query_is_reported_without_rows():
    with pytest.raises(HubError):
        adapter(state="FAILED").run_named("whatsapp_orders_payment_daily", 7)


def test_tools_are_read_only_and_listed():
    names = {t.name: t for t in adapter().tools()}
    assert set(names) == {"analytics_describe", "analytics_run_named_query"}
    assert all(t.risk == "read" for t in names.values())
    assert adapter().tools()[0].handler({})["governance"]["problems"] == []


def test_ai_key_probe_records_no_secret():
    secrets = {"wecare/ai/openai": {"OPENAI_API_KEY": "sk-SECRETVALUE"}}
    http = FakeHttp({("GET", "https://api.openai.com/v1/models"): (200, {"data": [{"id": "m"}]})})
    c = pr.ProbeContext(lambda n: secrets.get(n), None, None, http, now=1)
    ev = pr.probe_openai_platform(c)
    assert {e.probe for e in ev if e.ok} >= {"list_models"} and any(e.stage == "authenticated" and e.ok for e in ev)
    assert "SECRETVALUE" not in repr([e.to_json() for e in ev])
    assert http.calls[0]["headers"]["Authorization"].startswith("Bearer ")


def test_ai_key_probe_rejected_key_fails():
    http = FakeHttp({("GET", "https://api.anthropic.com/v1/models"): (401, {})})
    c = pr.ProbeContext(lambda n: {"api_key": "x"}, None, None, http, now=1)
    assert not any(e.ok for e in pr.probe_anthropic(c))


def test_truncation_is_reported_when_more_than_max_rows():
    out = adapter(data_rows=an.MAX_ROWS + 5).run_named("whatsapp_orders_payment_daily", 7)
    assert out["truncated"] is True and len(out["rows"]) == an.MAX_ROWS
    exact = adapter(data_rows=an.MAX_ROWS).run_named("whatsapp_orders_payment_daily", 7)
    assert exact["truncated"] is False and len(exact["rows"]) == an.MAX_ROWS


def test_query_timeout_stops_the_query(monkeypatch):
    a = adapter(never_finish=True)
    clock = iter(range(0, 1000, 10))
    monkeypatch.setattr(an.time, "time", lambda: next(clock))
    with pytest.raises(HubError):
        a.run_named("whatsapp_orders_payment_daily", 7)
    assert a.athena.stopped
