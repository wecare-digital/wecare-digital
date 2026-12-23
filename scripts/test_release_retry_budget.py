"""Offline regression tests for the Gen 3 release automation trigger and its retry ledger; no AWS calls."""
import base64
import gzip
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
        self.alerts = []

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


    def put_item(self, **kw):
        key = kw["Item"]["claim"]["S"]
        if key in self.claims:
            raise FakeClientError("ConditionalCheckFailedException")
        self.claims.add(key)


    def publish(self, **kw):
        self.alerts.append(kw)
    def get_parameter(self, **kw):
        return {"Parameter": {"Value": "on"}}


class RetryTests(unittest.TestCase):
    def setUp(self):
        self.aws = FakeAWS()
        boto = types.ModuleType("boto3")
        boto.client = lambda _: self.aws
        botocore = types.ModuleType("botocore")
        errors = types.ModuleType("botocore.exceptions")
        errors.ClientError = FakeClientError
        env = {"BRANCH": "test", "PROJECT": "test", "TOPIC_ARN": "test", "RETRY_TABLE": "test", "RELEASE_SWITCH": "/test/switch"}
        spec = importlib.util.spec_from_file_location("trigger", SOURCE)
        self.trigger = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"boto3": boto, "botocore": botocore, "botocore.exceptions": errors}), patch.dict(os.environ, env):
            spec.loader.exec_module(self.trigger)
        # The release train and the post-promote smoke are covered by test_release_train.py.
        self.trigger.train = lambda **kw: None
        self.trigger.gate_frontend = lambda deployment_id: True
        self.trigger.github = MagicMock(side_effect=OSError("offline"))  # backend_unchanged fails closed: build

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
    def test_reconcile_and_daily_use_gen3_commit(self):
        self.aws.done = {"jobId": "7", "commitId": COMMIT, "endTime": "2026-01-01T02:00:00"}
        self.trigger.handler({"source": "reconcile"}, None)
        self.trigger.handler({"source": "schedule"}, None)
        reasons = [{e["name"]: e["value"] for e in k["environmentVariablesOverride"]}["RELEASE_REASON"] for k in self.aws.started]
        self.assertEqual(reasons, ["reconcile deployment 7", "daily"])
    def test_split_gen3_alias_blocks_daily_release(self):
        with patch.object(self.aws, "get_alias", return_value={"RoutingConfig": []}):
            self.trigger.handler({"source": "schedule"}, None)
            self.assertEqual(self.aws.started, [])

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
    def test_open_circuit_blocks_daily_and_reconcile_alert_once(self):
        self.aws.builds = [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self.trigger.handler({"source": "schedule"}, None)
        self.trigger.handler({"source": "reconcile"}, None)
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
    def test_symbolic_revision_cannot_launch_backend(self):
        self.aws.done["commitId"] = "HEAD"
        self.trigger.handler({"source": "schedule"}, None)
        self.trigger.handler({"source": "reconcile"}, None)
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
        self.assertIn("r.newest_gen3_deployment(", spec)  # Gen 3 gate on the exact SHA
        self.assertNotIn("aws amplify list-jobs", spec)
        self.assertIn("RELEASE_SKIPPED_SUPERSEDED", spec)
        self.assertNotIn("RELEASE_SUPERSEDED", spec)  # the old failing marker is gone
        self.assertNotIn("commit=$(aws amplify", spec)  # the commit never comes from "the newest job"
        self.assertNotIn("for round", spec)
        for marker in ("RELEASE_SHA_REQUIRED", "RELEASE_SKIPPED_SUPERSEDED", 'test "$(git -C "$dir" rev-parse HEAD)" = "$commit"'):
            self.assertLess(spec.index(marker), spec.index("scripts/auto_release.py"))

    def test_superseded_release_is_skipped_not_failed(self):
        """A superseded SHA ends SUCCEEDED with one log line and publishes nothing; real failures still exit non-zero."""
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        spec = template["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]
        self.assertIn("exported-variables:\n    - RELEASE_OUTCOME", spec)
        self.assertIn('echo "RELEASE_SKIPPED_SUPERSEDED $commit newer=$live"', spec)
        skip = spec[spec.index('elif [ "$live" != "$commit" ]; then'):spec.index("\n        else\n")]
        self.assertNotIn("exit", skip)  # skip path falls through to a SUCCEEDED build
        self.assertNotIn("auto_release.py", skip)
        self.assertIn("export RELEASE_OUTCOME=skipped", skip)
        # an unreadable/absent live deployment is not "superseded": it stays a failure
        self.assertIn("RELEASE_NO_LIVE_DEPLOYMENT", spec)
        self.assertIn("exit 1", spec[spec.index("RELEASE_NO_LIVE_DEPLOYMENT"):spec.index("elif")])
        self.assertEqual(spec.count("scripts/auto_release.py"), 1)  # the only publication sits in the matching branch
        self.assertGreater(spec.index("scripts/auto_release.py"), spec.index("RELEASE_SKIPPED_SUPERSEDED"))
        self.assertNotIn("RELEASE_SKIPPED", spec[spec.index("scripts/auto_release.py"):])
    def test_skipped_build_never_counts_as_release_or_closes_circuit(self):
        skip_env = {"environment": {"environmentVariables": [
            {"name": "RELEASE_SHA", "value": COMMIT}, {"name": "RELEASE_CONTRACT", "value": "exact-sha-v1"}]},
            "exportedEnvironmentVariables": [{"name": "RELEASE_OUTCOME", "value": "skipped"}]}
        # a skipped SUCCEEDED build is not coverage even for its own SHA: the newest SHA is released by its own start
        self._reconcile([dict(skip_env, id="p:s", buildStatus="SUCCEEDED", startTime="2026-01-01T02:30:00")])
        self.assertEqual(len(self.aws.started), 1)
        # it does not close a circuit opened by real failures
        self.aws.started.clear()
        self.aws.builds = [dict(skip_env, id="p:s", buildStatus="SUCCEEDED")] + [{"id": f"p:{i}", "buildStatus": "FAILED"} for i in range(3)]
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
        self.assertEqual(len(self.aws.alerts), 1)
        # a released build is not skipped
        self.assertFalse(self.trigger.skipped({"id": "p:r", "buildStatus": "SUCCEEDED", "exportedEnvironmentVariables": [
            {"name": "RELEASE_OUTCOME", "value": "released"}]}))
        self.assertFalse(self.trigger.skipped({"id": "p:old", "buildStatus": "SUCCEEDED"}))
    def test_every_start_carries_exact_sha(self):
        self.trigger.handler({"source": "schedule"}, None)
        env = {e["name"]: e["value"] for e in self.aws.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env, {"RELEASE_REASON": "daily", "RELEASE_SHA": COMMIT})
        self.aws.builds = []
        self.trigger.handler({"source": "reconcile"}, None)
        env = {e["name"]: e["value"] for e in self.aws.started[1]["environmentVariablesOverride"]}
        self.assertEqual(env, {"RELEASE_REASON": "reconcile deployment 5", "RELEASE_SHA": COMMIT})
    def test_no_exact_commit_never_starts_a_build(self):
        self.aws.done = {"jobId": "3", "status": "SUCCEED", "commitId": "HEAD"}
        self.trigger.handler({"source": "schedule"}, None)
        self.assertEqual(self.aws.started, [])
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
        client = types.SimpleNamespace()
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
    def test_no_classic_amplify_dependency_remains(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        res = template["Resources"]
        for gone in ("AmplifyRule", "AmplifyPermission"):
            self.assertNotIn(gone, res)
        text = json.dumps(template)
        for gone in ("d22dm4b0jn71jw", "aws.amplify", "amplify:", "APP_ID"):
            self.assertNotIn(gone, text)
        self.assertNotIn("amplify", {v.split("-")[-1] for v in
                                    (r["Properties"].get("Name", "") for r in res.values() if r["Type"] == "AWS::Events::Rule")})
        source = SOURCE.read_text()
        for gone in ("boto3.client(\"amplify\")", "list_jobs", "start_job", "maybe_retry", "d22dm4b0jn71jw"):
            self.assertNotIn(gone, source)
        # An event from the retired classic source is ignored without any AWS call.
        self.aws.builds = []
        self.trigger.handler({"source": "aws.amplify", "detail": {"jobStatus": "SUCCEED", "jobId": "5"}}, None)
        self.assertEqual((self.aws.started, self.aws.claims, self.aws.alerts), ([], set(), []))
    def _promote(self, stream="5", group="/aws/amplifygen3/wecare-digital/build", kind="DATA_MESSAGE"):
        body = json.dumps({"messageType": kind, "logGroup": group, "logStream": stream,
                           "logEvents": [{"message": "GEN3 GATES PASSED"}]}).encode()
        return {"awslogs": {"data": base64.b64encode(gzip.compress(body)).decode()}}
    def test_gen3_promote_log_event_starts_release_once_with_reconcile_after(self):
        self.aws.builds = []
        with patch.object(self.trigger.time, "sleep"):
            self.trigger.handler(self._promote("5"), None)
        self.assertEqual(len(self.aws.started), 1)
        env = {e["name"]: e["value"] for e in self.aws.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env, {"RELEASE_REASON": "gen3-promote deployment 5", "RELEASE_SHA": COMMIT})
        # The release the promote event started is running, so reconcile starts nothing more.
        self.aws.builds = [{"id": "p:1", "buildStatus": "IN_PROGRESS"}]
        self.trigger.handler({"source": "reconcile"}, None)
        self.trigger.handler(self._promote("5"), None)
        self.assertEqual(len(self.aws.started), 1)
    def test_gen3_promote_waits_for_alias_then_gives_up_to_reconcile(self):
        self.aws.builds = []
        self.aws.done = {"jobId": "4", "commitId": COMMIT}  # alias still serves the older deployment
        with patch.object(self.trigger.time, "sleep") as sleep, patch.object(self.trigger, "PROMOTE_WAIT_SECONDS", 0):
            self.trigger.handler(self._promote("5"), None)
        self.assertEqual(self.aws.started, [])
        sleep.assert_not_called()
    def test_gen3_promote_ignores_other_groups_unknown_deployments_and_control_messages(self):
        self.aws.builds = []
        with patch.object(self.trigger.time, "sleep"):
            self.trigger.handler(self._promote("5", group="/aws/lambda/other"), None)
            self.trigger.handler(self._promote("5", kind="CONTROL_MESSAGE"), None)
            with patch.object(self.aws, "get_deployment", side_effect=FakeClientError("ResourceNotFoundException")):
                self.trigger.handler(self._promote("preview1"), None)
        self.assertEqual(self.aws.started, [])
    def test_template_subscribes_trigger_to_gen3_build_log_marker(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        res = template["Resources"]
        sub = res["Gen3PromoteSubscription"]["Properties"]
        self.assertEqual(sub["LogGroupName"], "/aws/amplifygen3/wecare-digital/build")
        self.assertEqual(sub["FilterPattern"], '"GEN3 GATES PASSED"')
        self.assertEqual(sub["DestinationArn"], {"Fn::GetAtt": ["TriggerFunction", "Arn"]})
        self.assertEqual(res["Gen3PromoteSubscription"]["DependsOn"], "Gen3PromotePermission")
        perm = res["Gen3PromotePermission"]["Properties"]
        self.assertEqual(perm["Principal"], "logs.amazonaws.com")
        self.assertTrue(perm["SourceArn"].startswith("arn:aws:logs:us-east-1:775261844268:log-group:" + sub["LogGroupName"]))
        self.assertGreater(res["TriggerFunction"]["Properties"]["Timeout"], self.trigger.PROMOTE_WAIT_SECONDS + 30)
        self.assertEqual(res["TriggerFunction"]["Properties"]["ReservedConcurrentExecutions"], 1)
        marker = (ROOT / "scripts/gen3_build.sh").read_text().rstrip().splitlines()[-1]
        self.assertIn("GEN3 GATES PASSED", marker)  # the last line of the Gen 3 build
    def test_embedded_source_matches(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        self.assertEqual(template["Resources"]["TriggerFunction"]["Properties"]["Code"]["ZipFile"], SOURCE.read_text())


if __name__ == "__main__":
    unittest.main()
