"""Weekly cloud QA schedule: stack wecare-cloud-qa-operations (tools/cloud-qa/operations.json)."""
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
TEMPLATE = json.loads((ROOT / "tools/cloud-qa/operations.json").read_text())
RES = TEMPLATE["Resources"]


class CloudQaOperationsTests(unittest.TestCase):
    def test_schedule_is_weekly_monday_0900_ist_and_starts_the_qa_project(self):
        self.assertNotIn("DailyQa", RES)
        props = RES["WeeklyQa"]["Properties"]
        self.assertEqual(props["Name"], "wecare-cloud-qa-weekly")
        self.assertEqual(props["ScheduleExpression"], "cron(0 9 ? * MON *)")
        self.assertEqual(props["ScheduleExpressionTimezone"], "Asia/Kolkata")
        self.assertEqual(props["State"], "ENABLED")
        self.assertEqual(props["GroupName"], {"Ref": "QaScheduleGroup"})
        self.assertEqual(props["Target"]["Arn"]["Fn::Sub"].rsplit("/", 1)[-1], "wecare-cloud-qa")
        self.assertEqual(props["Target"]["RoleArn"], {"Fn::GetAtt": ["QaScheduleRole", "Arn"]})
        self.assertEqual(TEMPLATE["Outputs"]["ScheduleName"]["Value"], "wecare-cloud-qa-weekly")

    def test_alarms_stay_wired_to_the_schedule_group(self):
        # Scheduler metrics are per group, so the rename cannot orphan the delivery alarm.
        alarm = RES["QaSchedulerDeliveryFailed"]["Properties"]
        self.assertEqual(alarm["AlarmName"], "wecare-cloud-qa-scheduler-delivery-failed")
        for metric in alarm["Metrics"]:
            if "MetricStat" in metric:
                self.assertEqual(metric["MetricStat"]["Metric"]["Dimensions"],
                                 [{"Name": "ScheduleGroup", "Value": "wecare-cloud-qa"}])
        self.assertEqual(RES["QaScheduleGroup"]["Properties"]["Name"], "wecare-cloud-qa")
        rule = RES["QaScheduledBuildFailed"]["Properties"]["EventPattern"]["detail"]
        self.assertEqual(rule["additional-information"]["initiator"], [{"prefix": {"Fn::Sub": "${QaScheduleRole}/"}}])


if __name__ == "__main__":
    unittest.main()
