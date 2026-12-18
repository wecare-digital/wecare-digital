"""Offline regression tests for the Amplify retry ledger; no AWS calls."""
import importlib.util
import datetime as real
import json
import os
from pathlib import Path
import re
import sys
import threading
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
        self.lock = threading.Lock()
        self.claims = set()
        self.counters = {}
        self.builds = []
        self.started = []
        self.start_error = None
        self.done = None
        self.retries = []
        self.alerts = []
        self.latest = "1"
        self.reason = "internal server error"
        self.commit = COMMIT
        self.status = "FAILED"

    def list_jobs(self, **kw):
        if self.done is not None:
            return {"jobSummaries": [self.done]}
        return {"jobSummaries": [{"jobId": self.latest}]}
    def update_item(self, **kw):
        key = kw["Key"]["claim"]["S"]
        with self.lock:  # DynamoDB evaluates the condition and the write atomically
            if self.counters.get(key, 0) >= int(kw["ExpressionAttributeValues"][":max"]["N"]):
                raise FakeClientError("ConditionalCheckFailedException")
            self.counters[key] = self.counters.get(key, 0) + 1
    def list_builds_for_project(self, **kw):
        return {"ids": [b["id"] for b in self.builds]}
    def batch_get_builds(self, **kw):
        return {"builds": self.builds}
    def start_build(self, **kw):
        if self.start_error:
            raise FakeClientError(self.start_error)
        self.started.append(kw)
        return {"build": {"id": "p:1"}}

    def get_job(self, **kw):
        return {"job": {"summary": {"commitId": self.commit, "status": self.status},
                        "steps": [{"statusReason": self.reason}]}}

    def put_item(self, **kw):
        key = kw["Item"]["claim"]["S"]
        with self.lock:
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

    def test_new_commit_does_not_reset_identical_failure_budget(self):
        for i in range(5):
            self.aws.commit = f"{i:040x}"
            self.trigger.maybe_retry(self.aws.latest)
        self.assertEqual(len(self.aws.retries), 3)
        self.assertGreaterEqual(len(self.aws.alerts), 2)
    def test_different_failure_fingerprint_has_own_budget(self):
        for i in range(3):
            self.aws.commit = f"{i:040x}"
            self.trigger.maybe_retry(self.aws.latest)
        self.aws.reason = "throttlingexception"
        self.aws.commit = "f" * 40
        self.trigger.maybe_retry(self.aws.latest)
        self.assertEqual(len(self.aws.retries), 4)
    def test_budget_survives_utc_midnight_and_keys_carry_no_date(self):
        import datetime as real
        class Day2(real.datetime):
            @classmethod
            def now(cls, tz=None):
                return real.datetime(2030, 1, 2, 0, 5, tzinfo=real.timezone.utc)
        for i in range(3):
            self.aws.commit = f"{i:040x}"
            self.trigger.maybe_retry(self.aws.latest)
        fake = types.SimpleNamespace(datetime=Day2, timezone=real.timezone)
        with patch.object(self.trigger, "datetime", fake):
            self.aws.commit = "e" * 40
            self.trigger.maybe_retry(self.aws.latest)
        self.assertEqual(len(self.aws.retries), 3)
        import re
        self.assertFalse([k for k in self.aws.counters if re.search(r"\d{4}-\d{2}-\d{2}", k)])
    def test_circuit_alert_once_per_incident_not_per_day(self):
        failed = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        for _ in range(4):
            self._reconcile(failed)
        self.assertEqual(len(self.aws.alerts), 1)
        self._reconcile([{"id": "p:9", "buildStatus": "FAILED"}] + failed[:2])
        self.assertEqual(len(self.aws.alerts), 2)
    @staticmethod
    def _ok(build_id, commit=None, end="2026-01-01T03:00:00"):
        env = {"environmentVariables": [{"name": "RELEASE_COMMIT", "value": commit}]} if commit else {}
        return {"id": build_id, "buildStatus": "SUCCEEDED", "endTime": end, "environment": env}

    @staticmethod
    def _failed(build_id, message="Error while executing command: npm run build. Reason: exit status 1"):
        return {"id": build_id, "buildStatus": "FAILED", "phases": [
            {"phaseType": "BUILD", "phaseStatus": "FAILED",
             "contexts": [{"statusCode": "COMMAND_EXECUTION_ERROR", "message": message}]},
            {"phaseType": "COMPLETED"}]}

    def _day(self, year_day):
        class Day(real.datetime):
            @classmethod
            def now(cls, tz=None):
                return real.datetime(2030, 1, year_day, 0, 5, tzinfo=real.timezone.utc)
        return patch.object(self.trigger, "datetime", types.SimpleNamespace(datetime=Day, timezone=real.timezone))

    def _reconcile(self, builds, end_job="2026-01-01T02:00:00"):
        self.aws.done = {"jobId": "7", "status": "SUCCEED", "commitId": COMMIT, "endTime": end_job}
        self.aws.builds = builds
        self.trigger.handler({"source": "reconcile"}, None)
    def test_reconcile_starts_missed_release_once_per_budget(self):
        old = [{"id": "p:a", "buildStatus": "SUCCEEDED", "endTime": "2026-01-01T01:00:00"}]
        for _ in range(6):
            self._reconcile(old)
        self.assertEqual(len(self.aws.started), 3)
    def test_reconcile_skips_released_running_and_open_circuit(self):
        self._reconcile([self._ok("p:a", COMMIT, "2026-01-01T03:00:00")])
        self._reconcile([{"id": "p:b", "buildStatus": "IN_PROGRESS"}])
        failed = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self._reconcile(failed)
        self._reconcile(failed)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(len(self.aws.alerts), 1)
    def test_build_limit_error_is_absorbed_not_raised(self):
        self.aws.start_error = "AccountLimitExceededException"
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
        self.aws.start_error = "AccessDeniedException"
        with self.assertRaises(FakeClientError):
            self.trigger.handler({"source": "schedule"}, None)
    def test_cross_midnight_reconcile_budget_and_circuit_alert_do_not_reset(self):
        unresolved = [self._failed("p:2"), self._failed("p:1"), self._ok("p:0", "b" * 40)]
        with self._day(1):
            for _ in range(3):
                self._reconcile(unresolved)
            failed = [self._failed(f"p:{i}") for i in range(3)]
            self._reconcile(failed)
        with self._day(2):
            self._reconcile(unresolved)
            self._reconcile(failed)
        self.assertEqual(len(self.aws.started), 3)
        self.assertEqual(len(self.aws.alerts), 1)
        self.assertFalse([k for k in self.aws.counters if re.search(r"\d{4}-\d{2}-\d{2}", k)])

    def test_same_failure_new_sha_keeps_reconcile_budget(self):
        builds = [self._failed("p:2"), self._failed("p:1"), self._ok("p:0", "b" * 40)]
        for i in range(6):
            self.aws.done = {"jobId": str(10 + i), "status": "SUCCEED", "commitId": f"{i + 1:040x}",
                             "endTime": "2026-01-01T02:00:00"}
            self.aws.builds = builds
            self.trigger.handler({"source": "reconcile"}, None)
        self.assertEqual(len(self.aws.started), 3)

    def test_failure_budget_is_not_keyed_by_job_id_and_differs_by_failure(self):
        same = [self._failed("p:2", "Reason: exit status 1 build 41 abcdef123456"), self._ok("p:0", "b" * 40)]
        for job in range(4):
            self._reconcile(same)
            self.aws.done["jobId"] = str(100 + job)
            self.trigger.handler({"source": "reconcile"}, None)
        self.assertEqual(len(self.aws.started), 3)
        self.assertFalse([k for k in self.aws.counters if "reconcile-1" in k or "/reconcile-job" in k])
        other = [self._failed("p:3", "AccessDenied: s3 put denied"), self._ok("p:0", "b" * 40)]
        self._reconcile(other)
        self.assertEqual(len(self.aws.started), 4)
        self.assertEqual(len([k for k in self.aws.counters if "/reconcile-fail-" in k]), 2)

    def test_without_failure_evidence_budget_is_per_exact_commit(self):
        for i in range(3):
            self.aws.commit = f"{i + 1:040x}"
            self.aws.done = {"jobId": str(i), "status": "SUCCEED", "commitId": self.aws.commit, "endTime": "2026-01-01T02:00:00"}
            self.aws.builds = [self._ok("p:0", "b" * 40)]
            for _ in range(4):
                self.trigger.handler({"source": "reconcile"}, None)
        self.assertEqual(len(self.aws.started), 9)

    def test_circuit_guard_covers_daily_and_amplify_success_paths(self):
        failed = [self._failed(f"p:{i}") for i in range(3)]
        self.aws.done = {"jobId": "7", "status": "SUCCEED", "commitId": COMMIT, "endTime": "2026-01-01T02:00:00"}
        self.aws.builds = failed
        amplify_event = {"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                             "jobStatus": "SUCCEED", "jobId": "7"}}
        for event in ({"source": "schedule"}, amplify_event, {"source": "reconcile"}, amplify_event, {"source": "schedule"}):
            self.trigger.handler(event, None)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(len(self.aws.alerts), 1)
        self.aws.builds = [self._ok("p:9", COMMIT)] + failed[:2]
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(len(self.aws.started), 1)

    def test_start_records_target_commit_for_every_path(self):
        self.aws.done = {"jobId": "7", "status": "SUCCEED", "commitId": COMMIT}
        self.trigger.handler({"source": "schedule"}, None)
        names = {v["name"]: v["value"] for v in self.aws.started[0]["environmentVariablesOverride"]}
        self.assertEqual(names, {"RELEASE_REASON": "daily", "RELEASE_COMMIT": COMMIT})

    def test_coverage_requires_exact_revision_not_timestamp(self):
        later = "2026-01-02T00:00:00"
        for build in (self._ok("p:a", None, later), self._ok("p:a", "c" * 40, later)):
            self.aws.started.clear()
            self._reconcile([build], end_job="2026-01-01T02:00:00")
            self.assertEqual(len(self.aws.started), 1)
        self.aws.started.clear()
        self._reconcile([self._ok("p:a", COMMIT, "2025-12-31T00:00:00")])
        self.assertEqual(self.aws.started, [])

    def test_alert_wording_says_permanent_budget_never_today(self):
        for i in range(4):
            self.aws.commit = f"{i:040x}"
            self.trigger.maybe_retry(self.aws.latest)
        self._reconcile([self._failed(f"p:{i}") for i in range(3)])
        text = " ".join(a["Message"] for a in self.aws.alerts)
        self.assertIn("permanent", text)
        self.assertIn("RetryLedger", text)
        self.assertNotIn("today", text.lower())
        self.assertNotIn("today", SOURCE.read_text().lower().split('"""', 2)[2])

    def test_concurrent_invocations_cannot_exceed_budget_or_double_alert(self):
        unresolved = [self._failed("p:2"), self._ok("p:0", "b" * 40)]
        self.aws.done = {"jobId": "7", "status": "SUCCEED", "commitId": COMMIT, "endTime": "2026-01-01T02:00:00"}
        failed = [self._failed(f"p:{i}") for i in range(3)]
        gate = threading.Barrier(12)
        def run(builds):
            gate.wait()
            with patch.object(self.aws, "batch_get_builds", return_value={"builds": builds}):
                self.trigger.reconcile()
        threads = [threading.Thread(target=run, args=(unresolved if i % 2 else failed,)) for i in range(12)]
        with patch.object(self.aws, "list_builds_for_project", return_value={"ids": ["p:2", "p:1", "p:0"]}):
            for t in threads:
                t.start()
            for t in threads:
                t.join()
        self.assertEqual(len(self.aws.started), 3)
        self.assertEqual(len(self.aws.alerts), 1)

    def test_template_embeds_trigger_and_schedules_reconcile(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        res = template["Resources"]
        self.assertEqual(res["TriggerFunction"]["Properties"]["Code"]["ZipFile"], SOURCE.read_text())
        self.assertEqual(res["ReconcileRule"]["Properties"]["ScheduleExpression"], "rate(15 minutes)")
        self.assertEqual(res["DailyRule"]["Properties"]["ScheduleExpression"], "cron(30 3 * * ? *)")
        self.assertEqual(res["ReconcilePermission"]["Properties"]["SourceArn"], {"Fn::GetAtt": ["ReconcileRule", "Arn"]})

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
