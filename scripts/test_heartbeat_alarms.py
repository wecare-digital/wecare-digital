"""Offline tests for scripts/provision_heartbeat_alarms.py; boto3 is mocked, no AWS calls."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import MagicMock, patch

SCRIPT = Path(__file__).resolve().parent / "provision_heartbeat_alarms.py"
spec = importlib.util.spec_from_file_location("provision_heartbeat_alarms", SCRIPT)
hb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hb)


def fake_boto(cw, events=None, scheduler=None):
    sts = MagicMock()
    sts.get_caller_identity.return_value = {"Account": hb.ACCOUNT}
    clients = {"sts": sts, "cloudwatch": cw, "events": events or MagicMock(), "scheduler": scheduler or MagicMock()}
    return lambda name, **kw: clients[name]


class HeartbeatAlarmTests(unittest.TestCase):
    def test_every_alarm_is_a_heartbeat(self):
        alarms = hb.planned_alarms()
        self.assertEqual(len(alarms), 13)
        names = [a["AlarmName"] for a in alarms]
        self.assertEqual(len(names), len(set(names)))
        for a in alarms:
            self.assertTrue(a["AlarmName"].startswith("wecare-heartbeat-"))
            self.assertEqual(a["TreatMissingData"], "breaching")
            self.assertEqual(a["ComparisonOperator"], "LessThanThreshold")
            self.assertEqual(a["Threshold"], 1.0)
            self.assertEqual(a["Statistic"], "Sum")
            self.assertEqual(a["DatapointsToAlarm"], a["EvaluationPeriods"])
            self.assertEqual(a["AlarmActions"], [hb.SNS_ARN])

    def test_window_is_just_over_interval(self):
        for interval in (300, 600, 900, 3600, 86400):
            period, evals = hb.window(interval)
            total = period * evals
            self.assertGreater(total, interval)
            self.assertLessEqual(total, interval + max(interval // 4, period) + period)
            if period >= 3600:
                self.assertLessEqual(total, 7 * 86400)
        self.assertEqual(hb.window(900), (300, 4))
        self.assertEqual(hb.window(86400), (3600, 26))

    def test_metric_per_target_type(self):
        by = {a["AlarmName"]: a for a in hb.planned_alarms()}
        r = by["wecare-heartbeat-release-automation-reconcile"]
        self.assertEqual((r["Namespace"], r["MetricName"]), ("AWS/Events", "Invocations"))
        self.assertEqual(r["Dimensions"], [{"Name": "RuleName", "Value": "wecare-release-automation-reconcile"}])
        q = by["wecare-heartbeat-cloud-qa-daily"]
        self.assertEqual((q["Namespace"], q["MetricName"]), ("AWS/CodeBuild", "Builds"))
        self.assertEqual(q["Dimensions"], [{"Name": "ProjectName", "Value": "wecare-cloud-qa"}])
        s = by["wecare-heartbeat-seo-freshness-daily"]
        self.assertEqual((s["Namespace"], s["MetricName"]), ("AWS/Scheduler", "InvocationAttemptCount"))
        ret = by["wecare-heartbeat-cloudwatch-retention-enforcer"]
        self.assertTrue(ret["Dimensions"][0]["Value"].startswith("wecare-cloudwatch-retention-enfor-"))

    def test_dry_run_default_writes_nothing(self):
        cw = MagicMock()
        with patch.object(hb.boto3, "client", fake_boto(cw)):
            self.assertEqual(hb.main([]), 0)
        cw.put_metric_alarm.assert_not_called()

    def test_apply_upserts_every_alarm(self):
        cw = MagicMock()
        with patch.object(hb.boto3, "client", fake_boto(cw)):
            self.assertEqual(hb.main(["--apply"]), 0)
        self.assertEqual([c.kwargs for c in cw.put_metric_alarm.call_args_list], hb.planned_alarms())

    def test_apply_stops_on_client_error(self):
        cw = MagicMock()
        cw.put_metric_alarm.side_effect = hb.ClientError({"Error": {"Code": "AccessDenied"}}, "PutMetricAlarm")
        with patch.object(hb.boto3, "client", fake_boto(cw)):
            self.assertEqual(hb.main(["--apply"]), 2)

    def test_account_mismatch_refuses(self):
        sts = MagicMock()
        sts.get_caller_identity.return_value = {"Account": "000000000000"}
        cw = MagicMock()
        with patch.object(hb.boto3, "client", lambda n, **kw: sts if n == "sts" else cw):
            with self.assertRaises(SystemExit):
                hb.main(["--apply"])
        cw.put_metric_alarm.assert_not_called()

    def test_unmonitored_schedule_detected(self):
        events, scheduler = MagicMock(), MagicMock()
        events.get_paginator.return_value.paginate.return_value = [{"Rules": [
            {"Name": "wecare-new-job", "State": "ENABLED", "ScheduleExpression": "rate(1 day)"},
            {"Name": "managed", "State": "ENABLED", "ScheduleExpression": "rate(1 day)", "ManagedBy": "x"},
            {"Name": "wecare-media-cleanup-daily", "State": "ENABLED", "ScheduleExpression": "rate(1 day)"},
            {"Name": "pattern-only", "State": "ENABLED"}]}]
        scheduler.get_paginator.return_value.paginate.return_value = [{"Schedules": [
            {"Name": "wecare-seo-freshness-daily", "GroupName": "default", "State": "ENABLED"},
            {"Name": "other", "GroupName": "default", "State": "ENABLED"}]}]
        found = hb.unmonitored_schedules(events, scheduler)
        self.assertIn("rule wecare-new-job (rate(1 day))", found)
        self.assertIn("schedule default/other", found)
        self.assertTrue(any("group default has 2 schedules" in f for f in found))
        self.assertEqual(len(found), 3)


if __name__ == "__main__":
    unittest.main()
