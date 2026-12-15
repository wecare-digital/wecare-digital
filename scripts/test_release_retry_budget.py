"""Offline regression tests for the Amplify retry ledger; no AWS calls."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify/infra/release-automation-trigger.py"
COMMIT = "a" * 40


class FakeClientError(Exception):
    def __init__(self, code):
        self.response = {"Error": {"Code": code}}


class FakeAWS:
    def __init__(self):
        self.claims = set()
        self.retries = []
        self.alerts = []
        self.latest = "1"
        self.reason = "internal server error"
        self.commit = COMMIT
        self.status = "FAILED"

    def list_jobs(self, **kw):
        return {"jobSummaries": [{"jobId": self.latest}]}

    def get_job(self, **kw):
        return {"job": {"summary": {"commitId": self.commit, "status": self.status},
                        "steps": [{"statusReason": self.reason}]}}

    def put_item(self, **kw):
        key = kw["Item"]["claim"]["S"]
        if key in self.claims:
            raise FakeClientError("ConditionalCheckFailedException")
        self.claims.add(key)

    def start_job(self, **kw):
        self.retries.append(kw)
        self.latest = str(int(self.latest) + 1)
        return {"jobSummary": {"jobId": self.latest}}

    def publish(self, **kw):
        self.alerts.append(kw)


class RetryTests(unittest.TestCase):
    def setUp(self):
        self.aws = FakeAWS()
        boto = types.ModuleType("boto3")
        boto.client = lambda _: self.aws
        botocore = types.ModuleType("botocore")
        errors = types.ModuleType("botocore.exceptions")
        errors.ClientError = FakeClientError
        env = {"APP_ID": "test", "BRANCH": "test", "PROJECT": "test", "TOPIC_ARN": "test", "RETRY_TABLE": "test"}
        spec = importlib.util.spec_from_file_location("trigger", SOURCE)
        self.trigger = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"boto3": boto, "botocore": botocore, "botocore.exceptions": errors}), patch.dict(os.environ, env):
            spec.loader.exec_module(self.trigger)

    def test_missing_job_type_cannot_repeat(self):
        self.trigger.maybe_retry("1")
        self.trigger.maybe_retry("1")
        self.trigger.maybe_retry("2")
        self.trigger.maybe_retry("2")
        self.assertEqual(len(self.aws.retries), 1)
        self.assertEqual(len(self.aws.alerts), 1)

    def test_deterministic_and_unknown_fail_closed(self):
        for reason in ("AssertionError: release contract failed", "", "internal server error: command failed"):
            self.aws.reason = reason
            self.trigger.maybe_retry("1")
        self.assertEqual(self.aws.retries, [])
        self.assertEqual(len(self.aws.alerts), 1)

    def test_new_commit_owns_new_budget(self):
        self.trigger.maybe_retry("1")
        self.aws.commit = "b" * 40
        self.trigger.maybe_retry("2")
        self.assertEqual(len(self.aws.retries), 2)

    def test_invalid_or_successful_job_not_retried(self):
        self.aws.commit = ""
        self.trigger.maybe_retry("1")
        self.aws.commit = COMMIT
        self.aws.status = "SUCCEED"
        self.trigger.maybe_retry("1")
        self.assertEqual(self.aws.retries, [])

    def test_ledger_failure_never_retries(self):
        with patch.object(self.aws, "put_item", side_effect=FakeClientError("AccessDeniedException")):
            with self.assertRaises(FakeClientError):
                self.trigger.maybe_retry("1")
        self.assertEqual(self.aws.retries, [])

    def test_ambiguous_start_consumes_claim(self):
        with patch.object(self.aws, "start_job", side_effect=RuntimeError("timeout")):
            with self.assertRaises(RuntimeError):
                self.trigger.maybe_retry("1")
        self.trigger.maybe_retry("1")
        self.assertEqual(self.aws.retries, [])
        self.assertEqual(len(self.aws.alerts), 1)

    def test_release_project_serializes_and_timeout_fails_closed(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        props = template["Resources"]["ReleaseProject"]["Properties"]
        self.assertEqual(props["ConcurrentBuildLimit"], 1)
        spec = props["Source"]["BuildSpec"]
        self.assertIn("release_slot_acquired=0", spec)
        self.assertIn('if [ -z "$older" ]; then release_slot_acquired=1; break; fi', spec)
        self.assertIn('if [ "$release_slot_acquired" != 1 ]; then', spec)
        self.assertLess(spec.index("RELEASE_LOCK_TIMEOUT"), spec.index("scripts/auto_release.py"))
        self.assertIn("exit 75", spec)

    def test_embedded_source_matches(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        self.assertEqual(template["Resources"]["TriggerFunction"]["Properties"]["Code"]["ZipFile"], SOURCE.read_text())


if __name__ == "__main__":
    unittest.main()
