#!/usr/bin/env python3
"""Provider-free tests: releases use an exact SHA and need Amplify and CodeBuild success for it."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest

import release_exact_commit as rel

SHA = "a" * 40
OTHER = "b" * 40


REPO = "https://github.com/wecare-digital/wecare-digital"
class FakeAmplify:
    """Fake amplifygen3 client. `jobs` are existing deployments: {"DeploymentId", "Status", "commit", "EndedAt"}."""
    def __init__(self, jobs=(), final="SUCCEEDED", built=SHA, live=None):
        self.deps = {j["DeploymentId"]: dict(j) for j in jobs}
        self.final, self.built, self.started, self.live = final, built, [], live
    def get_paginator(self, name):
        assert name == "list_deployments_for_environment"
        return SimpleNamespace(paginate=lambda **kw: [{"Deployments": [
            {"DeploymentId": i, "Status": d["Status"], "CreatedAt": d.get("EndedAt") or 0, "EndedAt": d.get("EndedAt")}
            for i, d in self.deps.items()]}])
    def create_deployment(self, **kw):
        self.started.append(kw)
        self.deps["9"] = {"DeploymentId": "9", "Status": self.final, "commit": self.built, "EndedAt": 1}
        return {"DeploymentId": "9", "Status": "QUEUED"}
    def get_deployment(self, **kw):
        d = self.deps[kw["DeploymentId"]]
        return {"DeploymentId": d["DeploymentId"], "Status": d["Status"], "EndedAt": d.get("EndedAt"),
                "SourceConfig": {"GitSource": {"CommitId": d["commit"], "RepositoryUrl": REPO}}}
    def get_alias(self, **kw):
        return {"RoutingConfig": [{"DeploymentId": self.live or next(reversed(self.deps)), "Weight": 100}]}
class FakeCodeBuild:
    def __init__(self, builds=(), final="SUCCEEDED", sha=SHA):
        self.builds, self.final, self.sha, self.started = list(builds), final, sha, []

    def batch_get_projects(self, **kw):
        return {"projects": [{"environment": {"environmentVariables": [
            {"name": "RELEASE_CONTRACT", "value": rel.RELEASE_CONTRACT}]}}]}

    def list_builds_for_project(self, **kw):
        return {"ids": [b["id"] for b in self.builds]}

    def batch_get_builds(self, ids):
        if ids == ["new"]:
            return {"builds": [{"id": "new", "buildStatus": self.final,
                                "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": self.sha},
                                                                         {"name": "RELEASE_CONTRACT", "value": rel.RELEASE_CONTRACT}]}}]}
        return {"builds": [b for b in self.builds if b["id"] in ids]}

    def start_build(self, **kw):
        self.started.append(kw)
        return {"build": {"id": "new"}}


FAST = dict(timeout=10, interval=0, sleep=lambda _: None)


class ExactCommitRelease(unittest.TestCase):
    def test_symbolic_revisions_are_refused(self):
        for bad in ("", "HEAD", "wecare.digital", "a" * 39, "A" * 40, "a" * 40 + "\n"):
            with self.subTest(bad=bad), self.assertRaises(rel.ReleaseError):
                rel.require_sha(bad)

    def test_amplify_job_is_started_with_the_full_sha(self):
        amplify, codebuild = FakeAmplify(), FakeCodeBuild()
        out = rel.release(amplify, codebuild, SHA, **FAST)
        self.assertEqual(amplify.started[0]["SourceConfig"], {"GitSource": {"GitRef": SHA}})
        self.assertEqual((amplify.started[0]["AppName"], amplify.started[0]["EnvironmentName"]),
                         ("wecare-digital", "production"))
        env = {e["name"]: e["value"] for e in codebuild.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env["RELEASE_SHA"], SHA)
        self.assertEqual(out["commit"], SHA)

    def test_existing_successful_amplify_job_is_reused(self):
        amplify = FakeAmplify(jobs=[{"DeploymentId": "5", "commit": SHA, "Status": "SUCCEEDED", "EndedAt": 1}])
        rel.release(amplify, FakeCodeBuild(), SHA, **FAST)
        self.assertEqual(amplify.started, [])

    def test_noncurrent_deployment_blocks_before_backend_start(self):
        service = FakeAmplify(jobs=[{"DeploymentId": n, "commit": SHA,
                                    "Status": "SUCCEEDED", "EndedAt": int(n)}
                                   for n in ("5", "6")], live="5")
        for routes in (None, [], [{"DeploymentId": "6", "Weight": 90},
                                  {"DeploymentId": "5", "Weight": 10}]):
            codebuild = FakeCodeBuild()
            if routes is not None:
                service.get_alias = lambda **kw: {"RoutingConfig": routes}
            with self.assertRaisesRegex(rel.ReleaseError, "fully routed"):
                rel.release(service, codebuild, SHA, **FAST)
            self.assertEqual(codebuild.started, [])

    def test_amplify_failure_blocks_codebuild(self):
        codebuild = FakeCodeBuild()
        with self.assertRaises(rel.ReleaseError):
            rel.release(FakeAmplify(final="FAILED"), codebuild, SHA, **FAST)
        self.assertEqual(codebuild.started, [])

    def test_amplify_job_for_another_commit_is_rejected(self):
        with self.assertRaises(rel.ReleaseError):
            rel.release(FakeAmplify(built=OTHER), FakeCodeBuild(), SHA, **FAST)

    def test_codebuild_failure_or_wrong_commit_fails(self):
        with self.assertRaises(rel.ReleaseError):
            rel.release(FakeAmplify(), FakeCodeBuild(final="FAILED"), SHA, **FAST)
        with self.assertRaises(rel.ReleaseError):
            rel.release(FakeAmplify(), FakeCodeBuild(sha=OTHER), SHA, **FAST)

    def test_build_for_a_different_sha_does_not_count(self):
        old = {"id": "old", "buildStatus": "SUCCEEDED",
               "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": OTHER}]}}
        codebuild = FakeCodeBuild(builds=[old])
        rel.release(FakeAmplify(), codebuild, SHA, **FAST)
        self.assertEqual(len(codebuild.started), 1)


    def test_legacy_project_blocks_before_amplify_start(self):
        amplify, codebuild = FakeAmplify(), FakeCodeBuild()
        codebuild.batch_get_projects = lambda **kw: {"projects": [{"environment": {}}]}
        with self.assertRaisesRegex(rel.ReleaseError, "release stack must be applied"):
            rel.release(amplify, codebuild, SHA, **FAST)
        self.assertEqual(amplify.started, [])

    def test_legacy_or_dry_run_success_does_not_count(self):
        for extra in ([], [{"name": "RELEASE_CONTRACT", "value": rel.RELEASE_CONTRACT},
                           {"name": "DRY_RUN", "value": "1"}]):
            with self.subTest(extra=extra):
                old = {"id": "old", "buildStatus": "SUCCEEDED",
                       "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": SHA}, *extra]}}
                codebuild = FakeCodeBuild(builds=[old])
                rel.release(FakeAmplify(), codebuild, SHA, **FAST)
                self.assertEqual(len(codebuild.started), 1)


    def test_failed_or_cancelled_gen3_deployment_is_started_again(self):
        for status in ("FAILED", "CANCELLED", "EXPIRED"):
            with self.subTest(status=status):
                amplify = FakeAmplify(jobs=[{"DeploymentId": "5", "commit": SHA, "Status": status, "EndedAt": 1}])
                rel.release(amplify, FakeCodeBuild(), SHA, **FAST)
                self.assertEqual(len(amplify.started), 1)
    def test_verify_requires_current_deployment_and_exact_log_marker(self):
        end = datetime(2026, 1, 1, tzinfo=timezone.utc)
        job = {"DeploymentId": "5", "commit": SHA, "Status": "SUCCEEDED", "EndedAt": end}
        amplify = FakeAmplify(jobs=[job], live="5")
        build = {"id": "current", "buildStatus": "SUCCEEDED", "startTime": end,
                 "logs": {"groupName": "test", "streamName": "current"},
                 "environment": {"environmentVariables": [
                     {"name": "RELEASE_SHA", "value": SHA},
                     {"name": "RELEASE_CONTRACT", "value": rel.RELEASE_CONTRACT}]}}
        codebuild = FakeCodeBuild(builds=[build])
        logs = SimpleNamespace(filter_log_events=lambda **kw: {"events": [{"message": f"RELEASED_SHA={OTHER}"}]})
        self.assertIsNone(rel.verify(amplify, codebuild, logs, SHA))
        logs.filter_log_events = lambda **kw: {"events": [{"message": f"RELEASED_SHA={SHA}"}]}
        self.assertEqual(rel.verify(amplify, codebuild, logs, SHA)["codebuild"], "current")
        self.assertEqual(rel.verify(amplify, codebuild, logs, SHA)["gen3Deployment"], "5")
        amplify.deps["6"] = {"DeploymentId": "6", "commit": OTHER, "Status": "SUCCEEDED", "EndedAt": end}
        amplify.live = "6"  # production no longer routes to the deployment of this commit
        self.assertIsNone(rel.verify(amplify, codebuild, logs, SHA))
        amplify.live = "5"
        build["startTime"] = end - timedelta(minutes=5)
        self.assertIsNone(rel.verify(amplify, codebuild, logs, SHA))
if __name__ == "__main__":
    unittest.main()
