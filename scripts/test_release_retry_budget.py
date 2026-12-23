"""Offline regression tests for the Amplify retry ledger; no AWS calls."""
import importlib.util
import json
import os
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify/infra/release-automation-trigger.py"
COMMIT = "a" * 40


class FakeClientError(Exception):
    def __init__(self, code, message=""):
        self.response = {"Error": {"Code": code, "Message": message}}


class FakeAWS:
    def __init__(self):
        self.claims = set()
        self.counters = {}
        self.builds = []
        self.started = []
        self.start_error = None
        self.done = {"jobId": "5", "status": "SUCCEED", "commitId": COMMIT}
        self.retries = []
        self.alerts = []
        self.latest = "1"
        self.reason = "internal server error"
        self.commit = COMMIT
        self.status = "FAILED"

    def get_alias(self, **kw):
        return {"RoutingConfig": [{"DeploymentId": "active", "Weight": 100}]}

    def get_deployment(self, **kw):
        return {"DeploymentId": kw["DeploymentId"], "Status": "SUCCEEDED",
                "SourceConfig": {"GitSource": {"CommitId": self.done["commitId"],
                    "RepositoryUrl": "https://github.com/wecare-digital/wecare-digital"}}}

    def get_paginator(self, name):
        return self

    def paginate(self, **kw):
        import datetime
        newest = []
        if self.done is not None:
            ended = self.done.get("endTime")
            newest = [{"DeploymentId": str(self.done["jobId"]), "Status": "SUCCEEDED",
                       "CreatedAt": datetime.datetime(2026, 1, 1),
                       "EndedAt": datetime.datetime.fromisoformat(ended) if ended else datetime.datetime(2026, 1, 1)}]
        yield {"Deployments": getattr(self, "deployments", []) + newest}

    def get_item(self, **kw):
        return {"Item": kw["Key"]} if kw["Key"]["claim"]["S"] in self.claims else {}

    def list_jobs(self, **kw):
        if kw.get("maxResults") != 1 and self.done is not None:
            return {"jobSummaries": [self.done]}
        return {"jobSummaries": [{"jobId": self.latest, "status": "SUCCEED", "commitId": COMMIT}]}
    def update_item(self, **kw):
        key = kw["Key"]["claim"]["S"]
        values = kw["ExpressionAttributeValues"]
        if ":neg" in values:
            if self.counters.get(key, 0) <= 0:
                raise FakeClientError("ConditionalCheckFailedException")
            self.counters[key] -= 1
            return
        if self.counters.get(key, 0) >= int(values[":max"]["N"]):
            raise FakeClientError("ConditionalCheckFailedException")
        self.counters[key] = self.counters.get(key, 0) + 1
    def list_builds_for_project(self, **kw):
        return {"ids": [b["id"] for b in self.builds]}
    def batch_get_builds(self, **kw):
        return {"builds": self.builds}
    def start_build(self, **kw):
        if self.start_error:
            code, _, message = self.start_error.partition("|")
            raise FakeClientError(code, message)
        self.started.append(kw)
        return {"build": {"id": "p:1"}}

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

    def test_gen3_failed_delivery_retries_then_deduplicates(self):
        import datetime
        self.aws.deployments = [{"DeploymentId": "abc", "Status": "FAILED",
                                 "CreatedAt": datetime.datetime.now(datetime.timezone.utc)}]
        with patch.object(self.aws, "publish", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            self.trigger.monitor_gen3(self.aws)
        self.trigger.monitor_gen3(self.aws)
        self.trigger.monitor_gen3(self.aws)
        self.assertEqual(len(self.aws.alerts), 1)

    def test_gen3_monitor_error_does_not_stop_reconcile(self):
        with patch.object(self.trigger, "monitor_gen3", side_effect=RuntimeError("sns down")), \
                patch.object(self.trigger, "reconcile") as reconcile:
            self.trigger.handler({"source": "reconcile"}, None)
        reconcile.assert_called_once()
    def _metrics(self, event, function="wecare-release-automation-trigger"):
        import contextlib, io
        out = io.StringIO()
        env = {"AWS_LAMBDA_FUNCTION_NAME": function} if function else {}
        with patch.dict(os.environ, env), contextlib.redirect_stdout(out):
            if not function:
                os.environ.pop("AWS_LAMBDA_FUNCTION_NAME", None)
            self.trigger.handler(event, None)
        lines = [json.loads(l) for l in out.getvalue().splitlines() if l.startswith('{"_aws"')]
        return [m["Name"] for l in lines for m in l["_aws"]["CloudWatchMetrics"][0]["Metrics"]], lines
    def test_gen3_monitor_failure_emits_error_metric_and_reconcile_still_runs(self):
        with patch.object(self.trigger, "monitor_gen3", side_effect=RuntimeError("UnknownServiceError")), \
                patch.object(self.trigger, "reconcile") as reconcile:
            names, lines = self._metrics({"source": "reconcile"})
        self.assertEqual(names, ["Gen3MonitorErrors"])
        self.assertEqual(lines[0]["Gen3MonitorErrors"], 1)
        self.assertEqual(lines[0]["_aws"]["CloudWatchMetrics"][0]["Namespace"], "Wecare/Release")
        self.assertEqual(lines[0]["_aws"]["CloudWatchMetrics"][0]["Dimensions"], [["Function"]])
        self.assertEqual(lines[0]["Function"], "wecare-release-automation-trigger")
        reconcile.assert_called_once()
    def test_no_emf_outside_lambda_so_build_logs_cannot_trip_alarms(self):
        # The Gen 3 build runs these tests; CloudWatch Logs extracts EMF from any log group.
        with patch.object(self.trigger, "monitor_gen3", side_effect=RuntimeError("x")), \
                patch.object(self.trigger, "reconcile") as reconcile:
            names, lines = self._metrics({"source": "reconcile"}, function=None)
        self.assertEqual((names, lines), ([], []))
        reconcile.assert_called_once()
        with patch.object(self.trigger, "monitor_gen3"), patch.object(self.trigger, "reconcile"):
            self.assertEqual(self._metrics({"source": "reconcile"}, function=None), ([], []))
    def test_gen3_monitor_success_emits_run_metric_only(self):
        with patch.object(self.trigger, "monitor_gen3"), patch.object(self.trigger, "reconcile"):
            names, _ = self._metrics({"source": "reconcile"})
        self.assertEqual(names, ["Gen3MonitorRuns"])
    def test_template_alarms_on_gen3_monitor_errors_and_missing_runs(self):
        res = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())["Resources"]
        topic = "arn:aws:sns:us-east-1:775261844268:wecare-alarm-notifications"
        err, miss = (res[k]["Properties"] for k in ("Gen3MonitorErrorsAlarm", "Gen3MonitorMissingAlarm"))
        self.assertEqual((err["Namespace"], err["MetricName"], err["Period"], err["Threshold"], err["ComparisonOperator"]),
                         ("Wecare/Release", "Gen3MonitorErrors", 900, 1, "GreaterThanOrEqualToThreshold"))
        self.assertEqual((miss["MetricName"], miss["Period"], miss["ComparisonOperator"], miss["TreatMissingData"]),
                         ("Gen3MonitorRuns", 3600, "LessThanThreshold", "breaching"))
        for alarm in (err, miss):
            self.assertEqual(alarm["AlarmActions"], [topic])
            self.assertEqual(alarm["Dimensions"], [{"Name": "Function", "Value": {"Ref": "TriggerFunction"}}])
    def test_gen3_failed_alert_tolerates_concurrent_claim(self):
        import datetime
        self.aws.deployments = [{"DeploymentId": "race", "Status": "FAILED",
                                 "CreatedAt": datetime.datetime.now(datetime.timezone.utc)}]
        self.aws.claims.add("gen3/production/failed/race")
        self.aws.get_item = lambda **kw: {}
        self.trigger.monitor_gen3(self.aws)
    def test_gen3_old_failed_deployment_sends_no_email(self):
        import datetime
        old = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=25)
        self.aws.deployments = [{"DeploymentId": "old", "Status": "FAILED", "CreatedAt": old},
                                {"DeploymentId": "old2", "Status": "FAILED", "CreatedAt": old, "EndedAt": old}]
        self.trigger.monitor_gen3(self.aws)
        self.assertEqual(self.aws.alerts, [])
    def test_latest_job_is_newest_succeeded_gen3_deployment_gated_by_alias(self):
        import datetime
        early, late = datetime.datetime(2026, 1, 1), datetime.datetime(2026, 1, 2)
        self.aws.deployments = [{"DeploymentId": "new-failed", "Status": "FAILED", "CreatedAt": late},
                                {"DeploymentId": "running", "Status": "RUNNING", "CreatedAt": late}]
        self.aws.done = {"jobId": "9", "commitId": COMMIT, "endTime": "2026-01-01T05:00:00"}
        got = self.trigger.latest_successful_job()
        self.assertEqual((got["deploymentId"], got["commitId"]), ("9", COMMIT))
        self.assertEqual(self.trigger.job_commit("9"), COMMIT)
        with patch.object(self.aws, "get_alias", return_value={"RoutingConfig": [
                {"DeploymentId": "a", "Weight": 50}, {"DeploymentId": "b", "Weight": 50}]}):
            self.assertEqual(self.trigger.latest_successful_job(), {})
        self.aws.done = None
        self.assertEqual(self.trigger.latest_successful_job(), {})
    def test_reconcile_and_daily_use_gen3_commit_not_classic(self):
        self.aws.done = {"jobId": "7", "commitId": COMMIT, "endTime": "2026-01-01T02:00:00"}
        self.aws.list_jobs = lambda **kw: self.fail("classic list_jobs must not be read")
        self.trigger.handler({"source": "reconcile"}, None)
        self.trigger.handler({"source": "schedule"}, None)
        reasons = [{e["name"]: e["value"] for e in k["environmentVariablesOverride"]}["RELEASE_REASON"] for k in self.aws.started]
        self.assertEqual(reasons, ["reconcile deployment 7", "daily"])
    def test_same_sha_redeploy_releases_again_and_duplicate_delivery_once(self):
        self.aws.status = "SUCCEED"
        event = {"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                      "jobStatus": "SUCCEED", "jobId": "5"}}
        for _ in range(3):  # duplicate delivery of one deployment
            self.trigger.handler(event, None)
        self.assertEqual(len(self.aws.started), 1)
        self.assertEqual(self.aws.claims, {f"test/test/{COMMIT}/release-gen3-5"})
        self.aws.done["jobId"] = "6"  # redeploy of the same SHA: new Gen 3 deployment id
        event["detail"]["jobId"] = "6"
        self.trigger.handler(event, None)
        self.trigger.handler(event, None)
        self.assertEqual(len(self.aws.started), 2)
        self.assertEqual(self.aws.claims, {f"test/test/{COMMIT}/release-gen3-{i}" for i in (5, 6)})
    def test_classic_event_waits_for_gen3_deployment_of_the_same_commit(self):
        self.aws.status = "SUCCEED"
        with patch.object(self.trigger, "latest_successful_job", return_value={"deploymentId": "1", "commitId": "b" * 40}):
            self.trigger.handler({"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                                      "jobStatus": "SUCCEED", "jobId": "5"}}, None)
        self.assertEqual((self.aws.started, self.aws.claims), ([], set()))
    def test_classic_success_cannot_override_split_gen3(self):
        with patch.object(self.aws, "get_alias", return_value={"RoutingConfig": []}):
            self.trigger.handler({"source": "schedule"}, None)
            self.assertEqual(self.aws.started, [])

    def test_missing_job_type_cannot_repeat(self):
        self.trigger.maybe_retry("1")
        self.trigger.maybe_retry("1")
        self.trigger.maybe_retry("2")
        self.trigger.maybe_retry("2")
        self.assertEqual(len(self.aws.retries), 1)
        self.assertEqual(self.aws.retries[0]["jobType"], "RELEASE")
        self.assertEqual(self.aws.retries[0]["commitId"], COMMIT)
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
    def _reconcile(self, builds, end_job="2026-01-01T02:00:00"):
        self.aws.done = {"jobId": "7", "status": "SUCCEED", "commitId": COMMIT, "endTime": end_job}
        self.aws.builds = builds
        self.trigger.handler({"source": "reconcile"}, None)
    def test_reconcile_starts_missed_release_once_per_budget(self):
        old = [{"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T00:50:00", "endTime": "2026-01-01T01:00:00"}]
        for _ in range(6):
            self._reconcile(old)
        self.assertEqual(len(self.aws.started), 3)
    def test_reconcile_refunds_budget_when_no_build_started(self):
        old = [{"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T00:50:00", "endTime": "2026-01-01T01:00:00"}]
        self.aws.start_error = "AccountLimitExceededException"
        for _ in range(3):
            self._reconcile(old)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(sum(self.aws.counters.values()), 0)
        self.aws.start_error = None
        self._reconcile(old)
        self.assertEqual(len(self.aws.started), 1)
        self.assertEqual(sum(self.aws.counters.values()), 1)
    def test_reconcile_refunds_when_two_builds_queued_never_below_zero(self):
        self.aws.done = {"jobId": "7", "status": "SUCCEED", "commitId": COMMIT, "endTime": "2026-01-01T02:00:00"}
        self.aws.builds = [{"id": "p:a", "buildStatus": "SUCCEEDED"}]
        with patch.object(self.trigger, "recent_builds", side_effect=[self.aws.builds, [{"buildStatus": "IN_PROGRESS"}] * 2]):
            self.trigger.handler({"source": "reconcile"}, None)
        self.assertEqual(sum(self.aws.counters.values()), 0)
        self.trigger.refund("anything", "start")
    def test_reconcile_skips_released_running_and_open_circuit(self):
        self._reconcile([{"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T02:30:00", "endTime": "2026-01-01T03:00:00",
                          "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": COMMIT},
                                                                {"name": "RELEASE_CONTRACT", "value": "exact-sha-v1"}]}}])
        self._reconcile([{"id": "p:b", "buildStatus": "IN_PROGRESS"}])
        failed = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self._reconcile(failed)
        self._reconcile(failed)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(len(self.aws.alerts), 1)
    def test_new_job_id_does_not_reset_reconcile_budget(self):
        old = [{"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T00:50:00",
                "endTime": "2026-01-01T01:00:00"}]
        for n in range(6):
            self.aws.done = {"jobId": str(n), "status": "SUCCEED", "commitId": f"{n:040x}", "endTime": "2026-01-01T02:00:00"}
            self.aws.builds = old
            self.trigger.handler({"source": "reconcile"}, None)
        self.assertEqual(len(self.aws.started), 3)
    def test_build_started_before_job_end_does_not_cover_it(self):
        self._reconcile([{"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T01:30:00",
                          "endTime": "2026-01-01T03:00:00"}])
        self.assertEqual(len(self.aws.started), 1)
    def test_open_circuit_blocks_daily_and_amplify_success_once_alert(self):
        self.aws.builds = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self.trigger.handler({"source": "schedule"}, None)
        self.trigger.handler({"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                                  "jobStatus": "SUCCEED", "jobId": "9"}}, None)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(len(self.aws.alerts), 1)
    def test_timestamp_only_success_does_not_cover_exact_sha(self):
        later = {"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T02:30:00", "endTime": "2026-01-01T03:00:00"}
        other = dict(later, environment={"environmentVariables": [{"name": "RELEASE_SHA", "value": "b" * 40}]})
        self._reconcile([later])
        self._reconcile([other])
        self.assertEqual(len(self.aws.started), 2)
        env = {e["name"]: e["value"] for e in self.aws.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env["RELEASE_SHA"], COMMIT)
    def test_amplify_success_start_records_exact_sha(self):
        self.aws.status = "SUCCEED"
        self.trigger.handler({"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                                  "jobStatus": "SUCCEED", "jobId": "5"}}, None)
        env = {e["name"]: e["value"] for e in self.aws.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env, {"RELEASE_REASON": "amplify job 5", "RELEASE_SHA": COMMIT})
    def test_duplicate_success_event_claimed_once_even_without_build_history(self):
        self.aws.status = "SUCCEED"
        event = {"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                      "jobStatus": "SUCCEED", "jobId": "5"}}
        self.trigger.handler(event, None)
        self.trigger.handler(event, None)
        self.assertEqual(len(self.aws.started), 1)
        self.assertEqual(len(self.aws.claims), 1)
        # Same SHA, different actual deployment: not a duplicate.
        self.aws.done["jobId"] = "6"
        self.trigger.handler(event, None)
        self.assertEqual(len(self.aws.started), 1)
        event["detail"]["jobId"] = "6"
        self.trigger.handler(event, None)
        self.assertEqual(len(self.aws.started), 2)

    def test_existing_exact_job_build_across_trigger_upgrade_is_not_requeued(self):
        self.aws.status = "SUCCEED"
        event = {"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                      "jobStatus": "SUCCEED", "jobId": "5"}}
        env = {"environmentVariables": [
            {"name": "RELEASE_SHA", "value": COMMIT},
            {"name": "RELEASE_CONTRACT", "value": "exact-sha-v1"},
            {"name": "RELEASE_REASON", "value": "amplify job 5"}]}
        for reason in ("amplify job 5", "reconcile job 5"):
            env["environmentVariables"][-1]["value"] = reason
            for state in ("IN_PROGRESS", "SUCCEEDED"):
                self.aws.builds = [{"id": "p:existing", "buildStatus": state, "environment": env}]
                self.trigger.handler(event, None)
        self.assertEqual(self.aws.started, [])

    def test_claimed_event_blocked_by_limit_can_be_reconciled(self):
        self.aws.status = "SUCCEED"
        self.aws.start_error = "AccountLimitExceededException"
        event = {"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                      "jobStatus": "SUCCEED", "jobId": "5"}}
        self.trigger.handler(event, None)
        self.assertEqual(self.aws.started, [])
        self.aws.start_error = None
        self.trigger.handler(event, None)
        self.assertEqual(self.aws.started, [])
        self._reconcile([])
        self.assertEqual(len(self.aws.started), 1)

    def test_symbolic_revision_cannot_launch_backend(self):
        self.aws.commit = "HEAD"
        self.aws.status = "SUCCEED"
        self.aws.done["commitId"] = "HEAD"
        self.trigger.handler({"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                                  "jobStatus": "SUCCEED", "jobId": "5"}}, None)
        self.trigger.handler({"source": "schedule"}, None)
        self.trigger.handler({"source": "reconcile"}, None)
        self.assertEqual(self.aws.started, [])

    def test_late_event_for_superseded_commit_does_not_start_release(self):
        self.aws.status = "SUCCEED"
        self.aws.done["commitId"] = "b" * 40
        self.trigger.handler({"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                                  "jobStatus": "SUCCEED", "jobId": "5"}}, None)
        self.assertEqual(self.aws.started, [])

    def test_legacy_build_is_not_release_coverage(self):
        self._reconcile([{"id": "p:legacy", "buildStatus": "SUCCEEDED", "environment": {"environmentVariables": [
            {"name": "RELEASE_SHA", "value": COMMIT}]}}])
        self.assertEqual(len(self.aws.started), 1)

    def test_dry_run_is_not_release_coverage(self):
        self._reconcile([{"id": "p:d", "buildStatus": "SUCCEEDED", "environment": {"environmentVariables": [
            {"name": "RELEASE_SHA", "value": COMMIT}, {"name": "RELEASE_CONTRACT", "value": "exact-sha-v1"},
            {"name": "DRY_RUN", "value": "1"}]}}])
        self.assertEqual(len(self.aws.started), 1)

    def test_concurrent_invocations_claim_once(self):
        import threading
        barrier, lock = threading.Barrier(2), threading.Lock()
        real_get_job, real_put = self.aws.get_job, self.aws.put_item
        def get_job(**kw):
            out = real_get_job(**kw)
            barrier.wait(timeout=5)  # both invocations pass every check before either claims
            return out
        def put_item(**kw):
            with lock:
                return real_put(**kw)
        self.aws.get_job, self.aws.put_item = get_job, put_item
        threads = [threading.Thread(target=self.trigger.maybe_retry, args=("1",)) for _ in range(2)]
        for th in threads: th.start()
        for th in threads: th.join()
        self.assertEqual(len(self.aws.retries), 1)
        self.assertEqual(len(self.aws.alerts), 1)
    def test_running_recovery_does_not_close_open_circuit(self):
        failed = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self.aws.builds = [{"id": "p:run", "buildStatus": "IN_PROGRESS"}] + failed
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(len(self.aws.alerts), 1)
    def test_batch_response_order_cannot_hide_failed_history(self):
        failed = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self.aws.builds = failed + [{"id": "p:old", "buildStatus": "SUCCEEDED"}]
        self.aws.batch_get_builds = lambda **kw: {"builds": list(reversed(self.aws.builds))}
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
    def test_incomplete_build_history_fails_closed(self):
        self.aws.builds = [{"id": f"p:{i}", "buildStatus": "SUCCEEDED"} for i in range(3)]
        self.aws.batch_get_builds = lambda **kw: {"builds": self.aws.builds[1:]}
        with self.assertRaises(RuntimeError):
            self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
    def test_build_limit_error_is_absorbed_not_raised(self):
        self.aws.start_error = "AccountLimitExceededException"
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
        self.aws.start_error = "AccessDeniedException"
        with self.assertRaises(FakeClientError):
            self.trigger.handler({"source": "schedule"}, None)
    def test_concurrent_build_limit_message_is_absorbed_under_any_code(self):
        self.aws.start_error = "ResourceLimitExceeded|Concurrent build limit exceeded for project"
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
        self.aws.start_error = "ResourceLimitExceeded|Something else"
        with self.assertRaises(FakeClientError):
            self.trigger.handler({"source": "schedule"}, None)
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
    def test_release_build_deploys_only_the_exact_release_sha(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        spec = template["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]
        self.assertIn('commit="${RELEASE_SHA:-}"', spec)
        self.assertIn("RELEASE_SHA_REQUIRED", spec)
        self.assertIn('if [ "$live" != "$commit" ]; then', spec)
        self.assertIn("r.newest_gen3_deployment(", spec)  # Gen 3 gate on the exact SHA, not classic list-jobs
        self.assertNotIn("aws amplify list-jobs", spec)
        self.assertIn("RELEASE_SUPERSEDED", spec)
        self.assertNotIn("commit=$(aws amplify", spec)  # the commit never comes from "the newest job"
        self.assertNotIn("for round", spec)
        for marker in ("RELEASE_SHA_REQUIRED", "RELEASE_SUPERSEDED", 'test "$(git -C "$dir" rev-parse HEAD)" = "$commit"'):
            self.assertLess(spec.index(marker), spec.index("scripts/auto_release.py"))

    def test_every_start_carries_exact_sha(self):
        self.trigger.handler({"source": "schedule"}, None)
        env = {e["name"]: e["value"] for e in self.aws.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env, {"RELEASE_REASON": "daily", "RELEASE_SHA": COMMIT})
        self.aws.status = "SUCCEED"
        self.trigger.handler({"source": "aws.amplify", "detail": {"appId": "test", "branchName": "test",
                                                                  "jobStatus": "SUCCEED", "jobId": "5"}}, None)
        env = {e["name"]: e["value"] for e in self.aws.started[1]["environmentVariablesOverride"]}
        self.assertEqual(env["RELEASE_SHA"], COMMIT)
    def test_no_exact_commit_never_starts_a_build(self):
        self.aws.done = {"jobId": "3", "status": "SUCCEED", "commitId": "HEAD"}
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
    def test_symbolic_head_failure_alerts_once_and_never_retries(self):
        self.aws.commit = "HEAD"
        for _ in range(2):
            self.trigger.maybe_retry("1")
        self.assertEqual(self.aws.retries, [])
        self.assertEqual(len(self.aws.alerts), 1)
        self.assertIn("release_exact_commit.py", self.aws.alerts[0]["Message"])
    def test_old_build_for_same_sha_does_not_cover_a_later_redeploy(self):
        env = {"environmentVariables": [{"name": "RELEASE_SHA", "value": COMMIT},
                                        {"name": "RELEASE_CONTRACT", "value": "exact-sha-v1"}]}
        self._reconcile([{"id": "p:a", "buildStatus": "SUCCEEDED", "startTime": "2026-01-01T01:00:00",
                          "endTime": "2026-01-01T01:10:00", "environment": env}])
        self.assertEqual(len(self.aws.started), 1)
    def _scripts(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        self.addCleanup(sys.path.remove, str(ROOT / "scripts"))
        import require_release_ci as gate
        fake_boto = MagicMock()
        with patch.dict(sys.modules, {"boto3": fake_boto}):
            sys.modules.pop("auto_release", None)
            import auto_release
        self.addCleanup(sys.modules.pop, "auto_release", None)
        return gate, auto_release
    def test_gate_scripts_compare_with_gen3_deployment_commit(self):
        gate, auto = self._scripts()
        other = "b" * 40
        client = types.SimpleNamespace(list_jobs=lambda **kw: self.fail("classic list_jobs must not be read"))
        for name in ("get_paginator", "paginate", "get_alias", "get_deployment"):
            setattr(client, name, getattr(self.aws, name))
        self.aws.done = {"jobId": "5", "commitId": COMMIT}
        self.assertEqual(gate.check_amplify(COMMIT, gen3=client), {"gen3DeploymentId": "active"})
        auto.check_live_commit(COMMIT, client)
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_amplify(other, gen3=client)
        with self.assertRaises(auto.ReleaseGateError):
            auto.check_live_commit(other, client)
        self.aws.done = None
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_amplify(COMMIT, gen3=client)
        with self.assertRaises(auto.ReleaseGateError):
            auto.check_live_commit(COMMIT, client)
    def test_embedded_source_matches(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        self.assertEqual(template["Resources"]["TriggerFunction"]["Properties"]["Code"]["ZipFile"], SOURCE.read_text())


if __name__ == "__main__":
    unittest.main()
