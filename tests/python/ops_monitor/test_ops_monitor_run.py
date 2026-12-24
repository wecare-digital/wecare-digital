"""End-to-end run of the monitor with in-memory AWS fakes: results stored, alerts de-duplicated, nothing leaked."""
import datetime as dt
import importlib.util
import json
import logging
import pathlib
import sys

import pytest
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[3]
DIR = ROOT / "amplify/functions/core/ops-alerts"
sys.path.insert(0, str(DIR))
spec = importlib.util.spec_from_file_location("ops_monitor_under_test", DIR / "ops_monitor.py")
mon = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mon)

NOW = 1_800_000_000
TOKEN, APP_SECRET, RZP_SECRET = "TOKEN-SENTINEL-123", "APPSECRET-SENTINEL-456", "RZPSECRET-SENTINEL-789"


class Table:
    def __init__(self, store, name):
        self.store, self.name = store, name

    def get_item(self, Key, **kw):
        item = self.store.get((self.name, Key["id"]))
        return {"Item": item} if item else {}

    def put_item(self, Item, **kw):
        self.store[(self.name, Item["id"])] = Item

    def scan(self, **kw):
        return {"Items": [v for (n, _), v in self.store.items() if n == self.name]}

    query = scan


class Ddb:
    def __init__(self):
        self.store = {}

    def Table(self, name):
        return Table(self.store, name)


class Secrets:
    def get_secret_value(self, SecretId):
        if SecretId.endswith("meta-system-user-token"):
            return {"SecretString": json.dumps({"access_token": TOKEN, "app_secret": APP_SECRET})}
        return {"SecretString": json.dumps({"key_id": "rzp_live_x", "key_secret": RZP_SECRET})}

    def get_paginator(self, name):
        old = dt.datetime.fromtimestamp(NOW - 10 * 86400, dt.timezone.utc)
        return type("P", (), {"paginate": lambda s: [{"SecretList": [{"Name": "wecare/a", "LastChangedDate": old}]}]})()


class Cw:
    errors = 0
    invocations = 100

    def get_metric_data(self, MetricDataQueries, **kw):
        out = []
        for q in MetricDataQueries:
            metric = q["MetricStat"]["Metric"]["MetricName"]
            val = {"Invocations": self.invocations, "Count": 1000, "5xx": 0}.get(metric, self.errors)
            out.append({"Id": q["Id"], "Values": [val]})
        return {"MetricDataResults": out}


class Budgets:
    spent = "50.0"

    def get_paginator(self, name):
        b = {"BudgetName": "wecare-monthly-gross", "BudgetLimit": {"Amount": "200"},
             "CalculatedSpend": {"ActualSpend": {"Amount": self.spent}}}
        return type("P", (), {"paginate": lambda s, **kw: [{"Budgets": [b]}]})()


class Lam:
    def get_paginator(self, name):
        return type("P", (), {"paginate": lambda s: [{"Functions": [{"FunctionName": "wecare-x", "CodeSha256": "aa"}]}]})()

    def list_aliases(self, FunctionName):
        return {"Aliases": [{"Name": "live", "FunctionVersion": "3"}]}

    def get_function_configuration(self, FunctionName, Qualifier):
        return {"CodeSha256": "aa", "LastModified": "2026-12-01T00:00:00.000+0000"}


class Iam:
    def get_paginator(self, name):
        return type("P", (), {"paginate": lambda s: [{"Users": [{"UserName": "svc"}]}]})()

    def list_access_keys(self, UserName):
        return {"AccessKeyMetadata": [{"Status": "Active", "CreateDate": dt.datetime.fromtimestamp(NOW - 5 * 86400, dt.timezone.utc)}]}


class Codebuild:
    def list_builds_for_project(self, **kw):
        return {"ids": ["b1"]}

    def batch_get_builds(self, ids):
        return {"builds": [{"buildStatus": "SUCCEEDED", "endTime": dt.datetime.fromtimestamp(NOW, dt.timezone.utc),
                            "resolvedSourceVersion": "abc123def456"}]}


class Sns:
    def __init__(self):
        self.sent = []
        self.fail = False

    def publish(self, **kw):
        if self.fail:
            raise RuntimeError("sns down")
        self.sent.append(kw)


class Clients:
    def __init__(self):
        self.ddb, self.secrets, self.cloudwatch, self.budgets = Ddb(), Secrets(), Cw(), Budgets()
        self.lam, self.iam, self.codebuild, self.sns = Lam(), Iam(), Codebuild(), Sns()
        self.ddb.store[(mon.CONFIG_TABLE, "ai.budget")] = {"id": "ai.budget", "value": json.dumps({"dailyMicro": 2000000})}


def graph_ok(method, url, headers=None):
    assert url.startswith("https://")
    if urlparse(url).hostname == "api.razorpay.com":
        return 200, {"items": []}
    assert "appsecret_proof=" in url
    if "debug_token" in url:
        return 200, {"data": {"is_valid": True, "expires_at": 0, "scopes": ["whatsapp_business_management", "whatsapp_business_messaging"]}}
    if "phone_numbers" in url:
        return 200, {"data": [{"id": "1055232054343117", "status": "CONNECTED", "quality_rating": "GREEN", "messaging_limit_tier": "TIER_1K"}]}
    if "message_templates" in url:
        return 200, {"data": [{"name": "order_paid", "language": "en", "status": "APPROVED"}]}
    raise AssertionError(url)


def results(cl):
    return {r["id"]: r for r in json.loads(cl.ddb.store[(mon.CONFIG_TABLE, "ops.monitor.latest")]["value"])["results"]}


def test_full_run_records_every_check_and_sends_nothing_when_healthy():
    cl = Clients()
    out = mon.run_monitor(cl, graph_ok, NOW)
    res = results(cl)
    assert set(res) >= {"meta.token", "whatsapp.phone", "whatsapp.templates", "webhook.inbound_whatsapp", "webhook.razorpay",
                        "provider.errors", "razorpay.reconciliation", "ai.spend", "aws.cost", "lambda.drift", "credential.age"}
    assert res["meta.token"]["status"] == "ok" and res["aws.cost"]["status"] == "ok"
    assert res["ai.spend"]["status"] == "ok" and res["ai.spend"]["metrics"]["limit"] == 2.0
    assert out["alertsSent"] == 0 and cl.sns.sent == []
    assert (mon.CONFIG_TABLE, "ops.monitor.state") in cl.ddb.store


def test_thresholds_come_from_systemconfig():
    cl = Clients()
    cl.ddb.store[(mon.CONFIG_TABLE, "ops.monitor.thresholds")] = {"id": "ops.monitor.thresholds", "value": json.dumps({"costWarnPct": 0.2})}
    mon.run_monitor(cl, graph_ok, NOW)
    assert results(cl)["aws.cost"]["status"] == "warn"


def test_alert_sent_once_for_a_persistent_problem_then_recovery():
    cl = Clients()
    cl.budgets.spent = "250.0"
    first = mon.run_monitor(cl, graph_ok, NOW)
    assert first["alertsSent"] == 1
    subject = cl.sns.sent[0]["Subject"]
    assert "critical" in subject and "aws.cost" in subject
    again = mon.run_monitor(cl, graph_ok, NOW + 6 * 3600)
    assert again["alertsSent"] == 0, "same problem inside the reminder window must not alert again"
    cl.budgets.spent = "10.0"
    rec = mon.run_monitor(cl, graph_ok, NOW + 12 * 3600)
    assert rec["alertsSent"] == 1 and "RECOVERED" in cl.sns.sent[-1]["Subject"]


def test_failed_publish_is_retried_next_run():
    cl = Clients()
    cl.budgets.spent = "250.0"
    cl.sns.fail = True
    assert mon.run_monitor(cl, graph_ok, NOW)["alertsSent"] == 0
    cl.sns.fail = False
    assert mon.run_monitor(cl, graph_ok, NOW + 3600)["alertsSent"] == 1


def test_webhook_failure_rate_alerts():
    cl = Clients()
    cl.cloudwatch.errors = 30
    mon.run_monitor(cl, graph_ok, NOW)
    res = results(cl)
    assert res["webhook.razorpay"]["status"] == "critical" and res["webhook.inbound_whatsapp"]["status"] == "critical"
    assert any("webhook.razorpay" in m["Subject"] for m in cl.sns.sent)


def test_collector_failure_becomes_unknown_and_never_leaks(caplog):
    cl = Clients()

    def broken(method, url, headers=None):
        raise RuntimeError("secret in url %s %s" % (TOKEN, RZP_SECRET))
    with caplog.at_level(logging.INFO):
        mon.run_monitor(cl, broken, NOW)
    res = results(cl)
    assert res["meta.token"]["status"] == "unknown" and res["razorpay.reconciliation"]["status"] == "unknown"
    blob = caplog.text + json.dumps({str(k): v for k, v in cl.ddb.store.items()}, default=str)
    for secret in (TOKEN, APP_SECRET, RZP_SECRET):
        assert secret not in blob
    assert res["aws.cost"]["status"] == "ok", "one broken collector does not stop the others"


def test_reconciliation_mismatch_is_critical_end_to_end():
    cl = Clients()

    def http(method, url, headers=None):
        if urlparse(url).hostname == "api.razorpay.com":
            return 200, {"items": [{"status": "captured", "amount": 5000}, {"status": "failed", "amount": 9999}]}
        return graph_ok(method, url, headers)
    mon.run_monitor(cl, http, NOW)
    r = results(cl)["razorpay.reconciliation"]
    assert r["status"] == "critical" and r["metrics"]["razorpayCount"] == 1 and r["metrics"]["razorpayPaise"] == 5000
    assert r["metrics"]["ledgerCount"] == 0


def test_ai_spend_over_budget_is_critical_and_no_budget_is_unknown():
    cl = Clients()
    cl.ddb.store[(mon.RATE_TABLE, "aiws:budget:all:" + __import__("time").strftime("%Y%m%d", __import__("time").gmtime(NOW)))] = {"spentMicro": 2500000}
    mon.run_monitor(cl, graph_ok, NOW)
    assert results(cl)["ai.spend"]["status"] == "critical"
    cl2 = Clients()
    del cl2.ddb.store[(mon.CONFIG_TABLE, "ai.budget")]
    mon.run_monitor(cl2, graph_ok, NOW)
    assert results(cl2)["ai.spend"]["status"] == "unknown"


def test_disabled_check_is_skipped():
    cl = Clients()
    cl.ddb.store[(mon.CONFIG_TABLE, "ops.monitor.thresholds")] = {"id": "x", "value": json.dumps({"disabledChecks": ["aws.cost"]})}
    mon.run_monitor(cl, graph_ok, NOW)
    assert "aws.cost" not in results(cl)


def test_weekly_summary_published_with_headline_in_first_200_chars():
    cl = Clients()
    mon.run_monitor(cl, graph_ok, NOW)
    out = mon.run_weekly(cl, NOW)
    assert out["published"] and cl.sns.sent[-1]["Subject"] == "WECARE weekly business summary"
    msg = cl.sns.sent[-1]["Message"]
    assert msg[:200].startswith("Last 7 days:") and "captured payments only" in msg
    for needle in (TOKEN, APP_SECRET, RZP_SECRET):
        assert needle not in msg


def test_inr_formatting_uses_indian_grouping():
    assert mon.inr(123456789) == "Rs 12,34,567.89"
    assert mon.inr(0) == "Rs 0.00" and mon.inr(None) == "n/a" and mon.inr(-1050) == "-Rs 10.50"
