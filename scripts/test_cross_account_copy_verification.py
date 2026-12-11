#!/usr/bin/env python3
"""Provider-free regression checks for cross-account copy verification."""
import datetime as dt
import unittest

from provision_cross_account_backup import copy_coverage, copy_health

PLAN = "source-plan"
NOW = dt.datetime(2026, 12, 11, tzinfo=dt.timezone.utc)


def source(resource, point, age=0, state="COMPLETED", rule="daily", plan=PLAN):
    return {"ResourceArn": resource, "RecoveryPointArn": point,
            "CreationDate": NOW + dt.timedelta(hours=age), "State": state,
            "CreatedBy": {"BackupPlanId": plan, "BackupRuleId": rule}}


def copy(point, age=0, state="COMPLETED"):
    return {"SourceRecoveryPointArn": point, "CreationDate": NOW + dt.timedelta(hours=age),
            "State": state}


class CopyVerification(unittest.TestCase):
    def covered(self, sources, copies):
        states, _ = copy_coverage(sources, copies, PLAN)
        return states, copy_health(True, True, True, states)

    def test_every_source_needs_exact_completed_copy(self):
        sources = [source("a", "a-new"), source("b", "b-new")]
        states, ok = self.covered(sources, [copy("a-new")])
        self.assertFalse(ok)
        self.assertEqual(states[("b", "daily")], "MISSING_COPY")
        self.assertTrue(self.covered(sources, [copy("a-new"), copy("b-new")])[1])

    def test_old_copy_cannot_cover_new_backup(self):
        sources = [source("a", "old", -24), source("a", "new")]
        self.assertFalse(self.covered(sources, [copy("old")])[1])
        self.assertTrue(self.covered(sources, [copy("new")])[1])

    def test_all_noncomplete_states_fail(self):
        for state in ("CREATED", "RUNNING", "FAILED", "PARTIAL", "ABORTED", "UNKNOWN"):
            with self.subTest(state=state):
                self.assertFalse(self.covered([source("a", "x")], [copy("x", state=state)])[1])

    def test_latest_attempt_and_rule_coverage(self):
        sources = [source("a", "daily"), source("a", "monthly", rule="monthly")]
        self.assertFalse(self.covered(sources, [copy("daily")])[1])
        self.assertFalse(self.covered(sources, [copy("daily"), copy("monthly"),
                                              copy("monthly", 1, "FAILED")])[1])
        self.assertTrue(self.covered(sources, [copy("daily"), copy("monthly", -1, "FAILED"),
                                             copy("monthly")])[1])

    def test_missing_metadata_or_source_failure_fails(self):
        invalid = source("a", "x")
        del invalid["CreatedBy"]["BackupRuleId"]
        for sources in ([invalid], [source("a", None)], [source("a", "x", state="FAILED")], []):
            self.assertFalse(self.covered(sources, [copy("x")])[1])

    def test_no_unrelated_plan_or_membership_false_pass(self):
        self.assertFalse(self.covered([source("a", "x", plan="other")], [copy("x")])[1])
        states, ok = self.covered([source("a", "x")], [copy("x")])
        self.assertTrue(ok)
        for controls in ((False, True, True), (True, False, True), (True, True, False)):
            self.assertFalse(copy_health(*controls, states))


if __name__ == "__main__":
    unittest.main()
