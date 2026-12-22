#!/usr/bin/env python3
"""Provider-free tests: releases use an exact SHA and need Amplify and CodeBuild success for it."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest

import release_exact_commit as rel

SHA = "a" * 40
OTHER = "b" * 40


END = datetime(2026, 1, 1, tzinfo=timezone.utc)
class FakeGen3:
    """deployments: {id: (commit, status)}; `live` is the deployment id the production alias serves."""
    def __init__(self, deployments=None, live="d1", weight=100, repo=rel.REPO_URL):
        self.deployments = deployments if deployments is not None else {"d1": (SHA, "SUCCEEDED")}
        self.live, self.weight, self.repo = live, weight, repo
    def get_alias(self, **kw):
        return {"RoutingConfig": [{"DeploymentId": self.live, "Weight": self.weight}]}
    def get_deployment(self, **kw):
        commit, status = self.deployments[kw["DeploymentId"]]
        return {"DeploymentId": kw["DeploymentId"], "Status": status, "EndedAt": END,
                "SourceConfig": {"GitSource": {"CommitId": commit, "RepositoryUrl": self.repo}}}
    def get_paginator(self, name):
        outer = self
        return SimpleNamespace(paginate=lambda **kw: [{"Deployments": [
            {"DeploymentId": k, "Status": v[1], "CreatedAt": END} for k, v in outer.deployments.items()]}])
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
                                "startTime": END, "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": self.sha},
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

    def test_release_build_is_started_with_the_full_sha_for_the_live_deployment(self):
        codebuild = FakeCodeBuild()
        out = rel.release(FakeGen3(), codebuild, SHA, **FAST)
        env = {e["name"]: e["value"] for e in codebuild.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env["RELEASE_SHA"], SHA)
        self.assertEqual((out["commit"], out["deployment"]), (SHA, "d1"))
    def test_production_must_serve_exactly_the_commit(self):
        for gen3 in (FakeGen3(deployments={"d1": (OTHER, "SUCCEEDED")}),
                     FakeGen3(weight=50),
                     FakeGen3(repo="https://github.com/someone/else"),
                     FakeGen3(deployments={"d1": (SHA, "FAILED")})):
            codebuild = FakeCodeBuild()
            with self.subTest(gen3=vars(gen3)), self.assertRaises(rel.ReleaseError):
                rel.release(gen3, codebuild, SHA, **FAST)
            self.assertEqual(codebuild.started, [])
    def test_built_but_not_live_names_the_promote_command(self):
        gen3 = FakeGen3(deployments={"d1": (OTHER, "SUCCEEDED"), "d0": (SHA, "SUCCEEDED")})
        with self.assertRaisesRegex(rel.ReleaseError, "deployment promote .* --id d0"):
            rel.release(gen3, FakeCodeBuild(), SHA, **FAST)
    def test_not_deployed_at_all_asks_for_a_merge(self):
        with self.assertRaisesRegex(rel.ReleaseError, "no Gen 3 production deployment"):
            rel.release(FakeGen3(deployments={"d1": (OTHER, "SUCCEEDED")}), FakeCodeBuild(), SHA, **FAST)
    def test_in_progress_deployment_is_waited_for(self):
        gen3 = FakeGen3(deployments={"d1": (OTHER, "SUCCEEDED"), "d2": (SHA, "IN_PROGRESS")}, live="d1")
        def finish(_):
            gen3.deployments["d2"] = (SHA, "SUCCEEDED")
            gen3.live = "d2"
        self.assertEqual(rel.wait_production(gen3, SHA, timeout=10, interval=0, sleep=finish), "d2")
        stuck = FakeGen3(deployments={"d2": (SHA, "IN_PROGRESS")}, live="d2")
        clock = iter(range(100))
        with self.assertRaisesRegex(rel.ReleaseError, "did not finish"):
            rel.wait_production(stuck, SHA, timeout=3, interval=0, clock=lambda: next(clock), sleep=lambda _: None)
    def test_codebuild_failure_or_wrong_commit_fails(self):
        with self.assertRaises(rel.ReleaseError):
            rel.release(FakeGen3(), FakeCodeBuild(final="FAILED"), SHA, **FAST)
        with self.assertRaises(rel.ReleaseError):
            rel.release(FakeGen3(), FakeCodeBuild(sha=OTHER), SHA, **FAST)

    def test_build_for_a_different_sha_does_not_count(self):
        old = {"id": "old", "buildStatus": "SUCCEEDED",
               "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": OTHER}]}}
        codebuild = FakeCodeBuild(builds=[old])
        rel.release(FakeGen3(), codebuild, SHA, **FAST)
        self.assertEqual(len(codebuild.started), 1)


    def test_legacy_project_blocks_before_anything_starts(self):
        codebuild = FakeCodeBuild()
        codebuild.batch_get_projects = lambda **kw: {"projects": [{"environment": {}}]}
        with self.assertRaisesRegex(rel.ReleaseError, "release stack must be applied"):
            rel.release(FakeGen3(), codebuild, SHA, **FAST)
        self.assertEqual(codebuild.started, [])
    def test_legacy_or_dry_run_success_does_not_count(self):
        for extra in ([], [{"name": "RELEASE_CONTRACT", "value": rel.RELEASE_CONTRACT},
                           {"name": "DRY_RUN", "value": "1"}]):
            with self.subTest(extra=extra):
                old = {"id": "old", "buildStatus": "SUCCEEDED",
                       "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": SHA}, *extra]}}
                codebuild = FakeCodeBuild(builds=[old])
                rel.release(FakeGen3(), codebuild, SHA, **FAST)
                self.assertEqual(len(codebuild.started), 1)


    def test_verify_requires_live_deployment_and_exact_log_marker(self):
        gen3 = FakeGen3()
        build = {"id": "current", "buildStatus": "SUCCEEDED", "startTime": END,
                 "logs": {"groupName": "test", "streamName": "current"},
                 "environment": {"environmentVariables": [
                     {"name": "RELEASE_SHA", "value": SHA},
                     {"name": "RELEASE_CONTRACT", "value": rel.RELEASE_CONTRACT}]}}
        codebuild = FakeCodeBuild(builds=[build])
        logs = SimpleNamespace(filter_log_events=lambda **kw: {"events": [{"message": f"RELEASED_SHA={OTHER}"}]})
        self.assertIsNone(rel.verify(gen3, codebuild, logs, SHA))
        logs.filter_log_events = lambda **kw: {"events": [{"message": f"RELEASED_SHA={SHA}"}]}
        out = rel.verify(gen3, codebuild, logs, SHA)
        self.assertEqual((out["codebuild"], out["deployment"]), ("current", "d1"))
        build["startTime"] = END - timedelta(minutes=5)
        self.assertIsNone(rel.verify(gen3, codebuild, logs, SHA))
        build["startTime"] = END
        with self.assertRaises(rel.ReleaseError):
            rel.verify(FakeGen3(deployments={"d1": (OTHER, "SUCCEEDED")}), codebuild, logs, SHA)
if __name__ == "__main__":
    unittest.main()
