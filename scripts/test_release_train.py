"""Offline tests for the release switch, batch release train, post-deploy smoke and frontend rollback
in amplify/infra/release-automation-trigger.py. No AWS or GitHub calls; no network."""
import datetime
import importlib.util
import os
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify/infra/release-automation-trigger.py"
LIVE, A, B, C = "1" * 40, "a" * 40, "b" * 40, "c" * 40
NOW = datetime.datetime(2026, 12, 24, 12, 0, tzinfo=datetime.timezone.utc)
CHECKS = ("Public release regression checks", "Checkout browsers")


class FakeClientError(Exception):
    def __init__(self, code, message=""):
        super().__init__(code)
        self.response = {"Error": {"Code": code, "Message": message}}


class FakeAWS:
    def __init__(self):
        self.switch = "on"
        self.routing_mode = "AUTO_ROUTE_TO_LATEST"
        self.alias = "live-dep"
        self.deployments = [
            {"DeploymentId": "old-dep", "Status": "SUCCEEDED", "Commit": "0" * 40,
             "CreatedAt": NOW - datetime.timedelta(hours=5), "EndedAt": NOW - datetime.timedelta(hours=5)},
            {"DeploymentId": "live-dep", "Status": "SUCCEEDED", "Commit": LIVE,
             "CreatedAt": NOW - datetime.timedelta(hours=2), "EndedAt": NOW - datetime.timedelta(hours=2)},
        ]
        self.builds, self.claims, self.alerts, self.created, self.routed, self.modes = [], {}, [], [], [], []
        self.puts = []

    # SSM
    def get_parameter(self, **kw):
        if self.switch is None:
            raise FakeClientError("ParameterNotFound")
        return {"Parameter": {"Value": self.switch}}

    def put_parameter(self, **kw):
        self.puts.append(kw)
        self.switch = kw["Value"]

    # Amplify Gen 3
    def get_environment(self, **kw):
        return {"Web": {"EnvironmentAliasConfig": {"RoutingMode": self.routing_mode}}}

    def get_paginator(self, name):
        return self

    def paginate(self, **kw):
        yield {"Deployments": [dict(d) for d in self.deployments]}

    def get_alias(self, **kw):
        return {"RoutingConfig": [{"DeploymentId": self.alias, "Weight": 100}]}

    def get_deployment(self, **kw):
        d = next(x for x in self.deployments if x["DeploymentId"] == kw["DeploymentId"])
        return {**d, "SourceConfig": {"GitSource": {"CommitId": d["Commit"],
                                                    "RepositoryUrl": "https://github.com/wecare-digital/wecare-digital"}}}

    def create_deployment(self, **kw):
        self.created.append(kw)
        return {"DeploymentId": "new-dep"}

    def update_environment(self, **kw):
        self.modes.append(kw["Web"]["EnvironmentAliasConfig"]["RoutingMode"])
        self.routing_mode = self.modes[-1]

    def update_alias_routing(self, **kw):
        self.routed.append(kw["RoutingConfig"][0]["DeploymentId"])
        self.alias = self.routed[-1]

    # CodeBuild
    def list_builds_for_project(self, **kw):
        return {"ids": [b["id"] for b in self.builds]}

    def batch_get_builds(self, **kw):
        return {"builds": self.builds}

    # DynamoDB / SNS
    def put_item(self, **kw):
        key = kw["Item"]["claim"]["S"]
        if "ConditionExpression" in kw and key in self.claims:
            raise FakeClientError("ConditionalCheckFailedException")
        self.claims[key] = kw["Item"]

    def get_item(self, **kw):
        key = kw["Key"]["claim"]["S"]
        return {"Item": self.claims[key]} if key in self.claims else {}

    def update_item(self, **kw):
        key = kw["Key"]["claim"]["S"]
        count = self.claims.get(key, {}).get("n", 0)
        if count >= int(kw["ExpressionAttributeValues"].get(":max", {"N": "99"})["N"]):
            raise FakeClientError("ConditionalCheckFailedException")
        self.claims[key] = {"n": count + 1}

    def publish(self, **kw):
        self.alerts.append(kw)


class FakeGitHub:
    """Branch tip C; production LIVE; first-parent chain LIVE <- A <- B <- C, one PR each."""

    def __init__(self):
        self.tip = C
        self.status = "ahead"
        self.files = [{"filename": "src/pages/index.tsx"}]
        self.prs = {A: (11, "ha"), B: (12, "hb"), C: (13, "hc")}
        self.labels = {}
        self.conclusions = {}
        self.calls = []

    def __call__(self, path):
        self.calls.append(path)
        if path == "branches/wecare.digital":
            return {"commit": {"sha": self.tip}}
        if path.startswith("compare/"):
            chain = [(A, LIVE), (B, A), (C, B)]
            return {"status": self.status, "files": self.files,
                    "commits": [{"sha": s, "parents": [{"sha": p}]} for s, p in chain]}
        if path.endswith("/pulls"):
            sha = path.split("/")[1]
            if sha not in self.prs:
                return []
            number, head = self.prs[sha]
            return [{"number": number, "merge_commit_sha": sha, "merged_at": "2026-12-24T10:00:00Z",
                     "base": {"ref": "wecare.digital"},
                     "head": {"sha": head, "repo": {"full_name": "wecare-digital/wecare-digital"}},
                     "labels": [{"name": n} for n in self.labels.get(number, [])]}]
        if "/check-runs" in path:
            head = path.split("/")[1]
            return {"check_runs": [
                {"name": n, "app": {"slug": "github-actions"}, "status": "completed",
                 "conclusion": self.conclusions.get((head, n), "success"), "started_at": "2026-12-24T09:00:00Z"}
                for n in CHECKS]}
        raise AssertionError(path)


class TrainTests(unittest.TestCase):
    def setUp(self):
        self.aws = FakeAWS()
        self.gh = FakeGitHub()
        boto = types.ModuleType("boto3")
        boto.client = lambda _: self.aws
        botocore = types.ModuleType("botocore")
        errors = types.ModuleType("botocore.exceptions")
        errors.ClientError = FakeClientError
        env = {"BRANCH": "wecare.digital", "PROJECT": "wecare-release-automation", "TOPIC_ARN": "t",
               "RETRY_TABLE": "t", "RELEASE_SWITCH": "/wecare/release/automatic", "BATCH_MINUTES": "60"}
        spec = importlib.util.spec_from_file_location("trigger_train", SOURCE)
        self.t = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"boto3": boto, "botocore": botocore, "botocore.exceptions": errors}), \
                patch.dict(os.environ, env):
            spec.loader.exec_module(self.t)
        self.t.github = self.gh
        self.t.time.sleep = lambda _s: None

    def train(self, **kw):
        return self.t.train(now=kw.pop("now", NOW), **kw)

    # Release switch
    def test_switch_off_or_missing_stops_everything(self):
        for value in ("off", "On", "", None):
            self.aws.switch = value
            self.assertFalse(self.t.releases_enabled())
            self.assertIsNone(self.train())
            with patch.object(self.t, "reconcile") as reconcile:
                self.t.handler({"source": "reconcile"}, None)
                reconcile.assert_not_called()
            with patch.object(self.t, "start_release") as start:
                self.t.handler({"source": "schedule"}, None)
                start.assert_not_called()
        self.assertEqual(self.aws.created, [])

    # One deployment per batch
    def test_batch_of_three_prs_creates_one_deployment_of_the_tip(self):
        self.assertEqual(self.train(), "new-dep")
        self.assertEqual(len(self.aws.created), 1)
        self.assertEqual(self.aws.created[0]["SourceConfig"], {"GitSource": {"GitRef": C}})
        self.assertIn("3 PR(s)", self.aws.created[0]["Description"])
        # Same tip again: claimed, no second deployment.
        self.aws.deployments[-1]["CreatedAt"] = NOW - datetime.timedelta(hours=3)
        self.assertIsNone(self.train())
        self.assertEqual(len(self.aws.created), 1)

    def test_batch_waits_for_window_then_ships_once(self):
        self.aws.deployments[-1]["CreatedAt"] = NOW - datetime.timedelta(minutes=20)
        self.assertIsNone(self.train())
        self.assertIsNone(self.train(now=NOW + datetime.timedelta(minutes=15)))
        self.assertEqual(self.train(now=NOW + datetime.timedelta(minutes=41)), "new-dep")
        self.assertEqual(len(self.aws.created), 1)

    def test_urgent_label_or_owner_invoke_skips_the_window_only(self):
        self.aws.deployments[-1]["CreatedAt"] = NOW - datetime.timedelta(minutes=5)
        self.gh.labels[12] = ["urgent-release"]
        self.assertEqual(self.train(), "new-dep")
        self.assertIn("urgent", self.aws.created[0]["Description"])

    def test_urgent_still_requires_green_checks(self):
        self.aws.deployments[-1]["CreatedAt"] = NOW - datetime.timedelta(minutes=5)
        self.gh.conclusions[("hb", "Checkout browsers")] = "failure"
        self.assertIsNone(self.train(urgent=True))
        self.assertEqual(self.aws.created, [])
        self.assertEqual(len(self.aws.alerts), 1)

    def test_any_red_or_pending_check_in_the_batch_refuses_and_alerts_once(self):
        for conclusion in ("failure", None, "cancelled", "skipped"):
            self.gh.conclusions[("ha", "Public release regression checks")] = conclusion
            self.assertIsNone(self.train())
        self.assertEqual(self.aws.created, [])
        self.assertEqual(len(self.aws.alerts), 1)

    def test_commit_without_a_merged_pr_is_refused(self):
        del self.gh.prs[B]
        self.assertIsNone(self.train())
        self.assertEqual(self.aws.created, [])

    def test_diverged_branch_is_refused(self):
        self.gh.status = "diverged"
        self.assertIsNone(self.train())
        self.assertEqual(self.aws.created, [])

    def test_docs_only_batch_is_not_deployed(self):
        self.gh.files = [{"filename": "docs/runbooks/ONCALL-RELEASE-RUNBOOK.md"}, {"filename": "README.md"}]
        self.assertIsNone(self.train())
        self.assertEqual(self.aws.created, [])

    def test_waits_while_deploying_releasing_or_rolled_back(self):
        self.aws.deployments.append({"DeploymentId": "x", "Status": "IN_PROGRESS", "Commit": C, "CreatedAt": NOW})
        self.assertIsNone(self.train())
        self.aws.deployments.pop()
        self.aws.builds = [{"id": "p:1", "buildStatus": "IN_PROGRESS"}]
        self.assertIsNone(self.train())
        self.aws.builds = []
        self.aws.routing_mode = "MANUAL"
        self.assertIsNone(self.train())
        self.assertEqual(self.aws.created, [])

    def test_tip_already_live_does_nothing(self):
        self.gh.tip = LIVE
        self.assertIsNone(self.train())
        self.assertEqual(self.aws.created, [])

    # Smoke and rollback
    def test_smoke_failure_pauses_rolls_back_and_skips_backend(self):
        self.aws.deployments.append({"DeploymentId": "new-dep", "Status": "SUCCEEDED", "Commit": C,
                                     "CreatedAt": NOW, "EndedAt": NOW + datetime.timedelta(minutes=5)})
        with patch.object(self.t, "smoke_once", return_value=["/auth/state -> 502"]), \
                patch.object(self.t, "start_release") as start:
            self.assertFalse(self.t.gate_frontend("new-dep"))
            start.assert_not_called()
        self.assertEqual(self.aws.switch, "off")
        self.assertEqual(self.aws.modes, ["MANUAL"])
        self.assertEqual(self.aws.routed, ["live-dep"])
        self.assertIn("rolled back", self.aws.alerts[-1]["Subject"])

    def test_smoke_pass_is_recorded_once(self):
        with patch.object(self.t, "smoke_once", return_value=[]) as once:
            self.assertTrue(self.t.gate_frontend("live-dep"))
            self.assertTrue(self.t.gate_frontend("live-dep"))
        self.assertEqual(once.call_count, 1)
        self.assertEqual(self.aws.routed, [])

    def test_backend_smoke_failure_pauses_and_alerts_without_alias_changes(self):
        with patch.object(self.t, "smoke_once", return_value=["/api/ecommerce/service-prices -> 500"]):
            self.t.handler({"source": "aws.codebuild", "detail": {"project-name": "wecare-release-automation",
                                                                  "build-status": "SUCCEEDED", "build-id": "x/1"}}, None)
        self.assertEqual(self.aws.switch, "off")
        self.assertEqual(self.aws.routed, [])
        self.assertIn("after backend release", self.aws.alerts[-1]["Subject"])

    def test_smoke_checks_home_build_sign_in_and_checkout_without_writes(self):
        seen = []
        build = '"buildId":"B1"'

        def fetch(url):
            seen.append(url)
            if url.endswith("/auth/state"):
                return 200, "application/json", '{"phase": "phone"}'
            if url.endswith("/api/ecommerce/service-prices"):
                return 200, "application/json", '{"prices": {}}'
            return 200, "text/html", build + " Sign in"

        with patch.object(self.t, "fetch", side_effect=fetch):
            self.assertEqual(self.t.smoke_once("dep1"), [])
        self.assertEqual(seen, ["https://wecare.digital/", "https://dep1--wecare-digital.amplify.app/",
                                "https://wecare.digital/auth/", "https://wecare.digital/auth/state",
                                "https://wecare.digital/checkout/?test=WCTEST1R26",
                                "https://wecare.digital/api/ecommerce/service-prices"])
        source = SOURCE.read_text()
        for forbidden in ("/auth/step", "method=\"POST\"", "data=", "razorpay.com"):
            self.assertNotIn(forbidden, source.split("def smoke_once")[1].split("def smoke(")[0])

    def test_home_serving_another_build_fails(self):
        def fetch(url):
            if "amplify.app" in url:
                return 200, "text/html", '"buildId":"NEW"'
            if url.endswith("/auth/state"):
                return 200, "application/json", '{"phase": "phone"}'
            if url.endswith("/service-prices"):
                return 200, "application/json", '{"prices": {}}'
            return 200, "text/html", '"buildId":"OLD" Sign in'

        with patch.object(self.t, "fetch", side_effect=fetch):
            self.assertEqual(self.t.smoke_once("dep1"), ["home does not serve deployment dep1"])

    def test_drill_rolls_back_then_restores_without_pausing(self):
        with patch.object(self.t, "smoke", return_value=[]):
            result = self.t.handler({"source": "drill", "action": "rollback", "target": "old-dep"}, None)
        self.assertEqual(self.aws.routed, ["old-dep", "live-dep"])
        self.assertEqual(self.aws.modes, ["MANUAL", "AUTO_ROUTE_TO_LATEST"])
        self.assertEqual(self.aws.switch, "on")
        self.assertEqual(self.aws.alerts, [])
        self.assertTrue(result["rolledBack"] and result["restored"])

    def test_drill_restores_even_when_the_check_raises(self):
        with patch.object(self.t, "smoke", side_effect=[RuntimeError("boom"), []]), self.assertRaises(RuntimeError):
            self.t.handler({"source": "drill", "action": "rollback", "target": "old-dep"}, None)
        self.assertEqual(self.aws.routed[-1], "live-dep")
        self.assertEqual(self.aws.routing_mode, "AUTO_ROUTE_TO_LATEST")


if __name__ == "__main__":
    unittest.main()
