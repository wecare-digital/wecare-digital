#!/usr/bin/env python3
"""Provider-free tests for primary backup verification."""
import copy
import datetime as dt
import json
from pathlib import Path
import unittest
from provision_aws_backup import (
    ARN_SELECTION, BACKUP_TAG_KEY, BACKUP_TAG_VALUE, DDB_PREFIX_ARN,
    PLAN_RULES, SELECTION, EXTRA_SELECTION, EXTRA_DDB_ARNS, ROLE_ARN,
    primary_configuration_ok, primary_coverage, primary_health, s3_recovery_ok,
    NOTIFICATION_PUBLISH_STATEMENT, NOTIFICATION_EVENTS, backup_notification_policy,
)

NOW = dt.datetime(2026, 12, 11, tzinfo=dt.timezone.utc)


def job(resource, hours=0, state="COMPLETED", plan="plan", point="recovery"):
    return {"ResourceArn": resource, "CreationDate": NOW + dt.timedelta(hours=hours),
            "State": state, "RecoveryPointArn": point, "CreatedBy": {"BackupPlanId": plan}}


class PrimaryVerification(unittest.TestCase):
    def test_cloudformation_retains_live_table_protection(self):
        root = Path(__file__).resolve().parents[1]
        for path, logical_id in (
            ("amplify/infra/arogya-booking.json", "Bookings"),
            ("amplify/infra/release-automation.json", "RetryLedger"),
            ("amplify/infra/mattercount-private-drafts.json", "Index"),
        ):
            with self.subTest(path=path):
                table = json.loads((root / path).read_text())["Resources"][logical_id]
                self.assertEqual(table["DeletionPolicy"], "Retain")
                self.assertIs(table["Properties"]["DeletionProtectionEnabled"], True)
                self.assertIs(table["Properties"]["PointInTimeRecoverySpecification"]["PointInTimeRecoveryEnabled"], True)

    def test_missing_resource_fails(self):
        states = primary_coverage(["a", "b"], [job("a")], "plan")
        self.assertEqual(states, {"a": "COMPLETED", "b": "MISSING"})
        self.assertFalse(primary_health(True, states))
        self.assertTrue(primary_health(True, primary_coverage(["a", "b"], [job("a"), job("b")], "plan")))

    def test_newest_noncompleted_job_not_hidden_by_old_success(self):
        states = primary_coverage(["a"], [job("a", -24), job("a", state="FAILED")], "plan")
        self.assertFalse(primary_health(True, states))

    def test_other_plan_missing_point_empty_scope(self):
        self.assertFalse(primary_health(True, primary_coverage(["a"], [job("a", plan="other")], "plan")))
        self.assertFalse(primary_health(True, primary_coverage(["a"], [job("a", point=None)], "plan")))
        self.assertFalse(primary_health(True, {}))

    def test_configuration(self):
        selections = {
            SELECTION: {"ListOfTags": [{"ConditionType": "STRINGEQUALS",
                       "ConditionKey": BACKUP_TAG_KEY, "ConditionValue": BACKUP_TAG_VALUE}]},
            ARN_SELECTION: {"Resources": [DDB_PREFIX_ARN]},
            EXTRA_SELECTION: {"Resources": sorted(EXTRA_DDB_ARNS), "IamRoleArn": ROLE_ARN},
        }
        self.assertTrue(primary_configuration_ok(PLAN_RULES, selections, {"Locked": True}))
        self.assertFalse(primary_configuration_ok(PLAN_RULES, selections, {"Locked": False}))
        self.assertFalse(primary_configuration_ok(PLAN_RULES, {SELECTION: selections[SELECTION]}, {"Locked": True}))
        bad_plan = copy.deepcopy(PLAN_RULES)
        bad_plan["Rules"][0]["Lifecycle"]["DeleteAfterDays"] = 1
        self.assertFalse(primary_configuration_ok(bad_plan, selections, {"Locked": True}))
        self.assertFalse(primary_health(False, {"a": "COMPLETED"}))
        missing = dict(selections)
        del missing[EXTRA_SELECTION]
        self.assertFalse(primary_configuration_ok(PLAN_RULES, missing, {"Locked": True}))

    def test_notification_policy_preserves_existing_publishers(self):
        other = {"Sid": "Existing", "Effect": "Allow", "Action": "sns:Publish"}
        before = {"Version": "2012-10-17", "Statement": [other]}
        after = backup_notification_policy(before)
        self.assertEqual(before["Statement"], [other])
        self.assertEqual(after["Statement"], [other, NOTIFICATION_PUBLISH_STATEMENT])
        self.assertEqual(backup_notification_policy(after), after)
        drift = copy.deepcopy(after)
        drift["Statement"][1]["Resource"] = "*"
        with self.assertRaises(RuntimeError):
            backup_notification_policy(drift)
        self.assertIn("BACKUP_JOB_EXPIRED", NOTIFICATION_EVENTS)
        self.assertFalse(any("OBJECT" in event for event in NOTIFICATION_EVENTS))

    def test_s3_partial_backup_fails(self):
        points = [{"RecoveryPointArn": "p", "Status": "COMPLETED"}]
        good = job("s3", point="p")
        self.assertTrue(s3_recovery_ok(True, "Enabled", True, points, [good]))
        partial = dict(good, StatusMessage="One or more objects failed")
        self.assertFalse(s3_recovery_ok(True, "Enabled", True, points, [partial]))
        self.assertFalse(s3_recovery_ok(True, "Enabled", False, points, [good]))
        self.assertFalse(s3_recovery_ok(True, "Enabled", True, [], [good]))


if __name__ == "__main__":
    unittest.main()
