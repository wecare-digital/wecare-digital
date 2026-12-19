#!/usr/bin/env python3
"""Tests for scripts/secrets_rotation_report.py; pure functions, no AWS, no network."""
import os
import re
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(__file__))
import secrets_rotation_report as m

NOW = datetime(2026, 12, 19, tzinfo=timezone.utc)


def secret(name, changed_days_ago=10, tags=None, **extra):
    base = {"owner": "wecare", "rotation-policy": "manual-provider-issued", "rotation-review-days": "90"}
    base.update(tags or {})
    out = {"Name": name, "LastChangedDate": NOW - timedelta(days=changed_days_ago),
           "Tags": [{"Key": k, "Value": v} for k, v in base.items()]}
    out.update(extra)
    return out


class ClassifyTest(unittest.TestCase):
    def test_current_provider_secret(self):
        r = m.classify(secret("wecare/razorpay/api"), NOW)
        self.assertEqual((r["strategy"], r["state"], r["problems"]), ("PROVIDER_MANUAL", "CURRENT", []))
        self.assertEqual(r["due"], "2027-03-09")

    def test_overdue_needs_exception_tag(self):
        r = m.classify(secret("wecare/otp/pepper", 120), NOW)
        self.assertEqual(r["state"], "OVERDUE")
        self.assertTrue(any("rotation-exception" in p for p in r["problems"]))
        ok = m.classify(secret("wecare/otp/pepper", 120, {"rotation-exception": "owner-approved"}), NOW)
        self.assertEqual(ok["problems"], [])

    def test_due_soon(self):
        self.assertEqual(m.classify(secret("wecare/sinch/sms", 80), NOW)["state"], "DUE_SOON")

    def test_missing_owner_and_interval_and_unknown_name(self):
        s = secret("wecare/new/thing", tags={"owner": "", "rotation-review-days": "abc"})
        r = m.classify(s, NOW)
        self.assertEqual(r["strategy"], "UNCLASSIFIED")
        self.assertEqual(r["owner"], "MISSING")
        self.assertEqual(r["state"], "UNKNOWN")
        self.assertEqual(len(m.strict_failures([r])), 3)

    def test_exposure_is_reported_but_not_a_strict_failure(self):
        r = m.classify(secret("wecare/plivo/api", tags={"ExposureStatus": "git-history"}), NOW)
        self.assertTrue(r["exposed"])
        self.assertTrue(r["problems"])
        self.assertEqual(m.strict_failures([r]), [])

    def test_native_rotation_is_recognised(self):
        r = m.classify(secret("wecare/x", RotationEnabled=True), NOW)
        self.assertEqual((r["strategy"], r["state"]), ("AWS_NATIVE", "ROTATING"))

    def test_scheduled_deletion_excluded(self):
        rows = m.build([secret("wecare/a"), secret("wecare/b", DeletedDate=NOW)], NOW)
        self.assertEqual([r["name"] for r in rows], ["wecare/a"])


class SafetyTest(unittest.TestCase):
    def test_source_never_reads_secret_values(self):
        src = open(os.path.join(os.path.dirname(__file__), "secrets_rotation_report.py"),
                   encoding="utf-8").read()
        code = "\n".join(l for l in src.splitlines() if not l.lstrip().startswith(("#", '"')))
        self.assertIsNone(re.search(r"\.(get_secret_value|batch_get_secret_value)\(", code))
        for call in re.findall(r"\.(put_|update_|delete_|rotate_|tag_|untag_|restore_)\w+\(", code):
            self.fail(f"mutating call {call}")

    def test_markdown_has_no_values_and_lists_every_secret(self):
        rows = m.build([secret("wecare/razorpay/api"), secret("wecare/otp/pepper")], NOW)
        md = m.to_markdown(rows, "now")
        self.assertIn("`wecare/razorpay/api`", md)
        self.assertIn("Active secrets: **2**", md)

    def test_every_policy_name_is_a_known_strategy(self):
        self.assertLessEqual(set(m.STRATEGY.values()), {"PROVIDER_MANUAL", "SELF_GENERATED", "AWS_NATIVE"})


if __name__ == "__main__":
    unittest.main()
