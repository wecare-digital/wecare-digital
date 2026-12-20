#!/usr/bin/env python3
"""Provider-free tests: releases use an exact SHA and need Amplify and CodeBuild success for it."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest

import release_exact_commit as rel

SHA = "a" * 40
OTHER = "b" * 40


class FakeAmplify:
    def __init__(self, jobs=(), final="SUCCEED", built=SHA):
        self.jobs, self.final, self.built, self.started = list(jobs), final, built, []

    def list_jobs(self, **kw):
        return {"jobSummaries": self.jobs}

    def start_job(self, **kw):
        self.started.append(kw)
        return {"jobSummary": {"jobId": "9"}}

    def get_job(self, **kw):
        return {"job": {"summary": {"commitId": self.built, "status": self.final}}}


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
        self.assertEqual(amplify.started[0]["commitId"], SHA)
        self.assertEqual(amplify.started[0]["jobType"], "RELEASE")
        env = {e["name"]: e["value"] for e in codebuild.started[0]["environmentVariablesOverride"]}
        self.assertEqual(env["RELEASE_SHA"], SHA)
        self.assertEqual(out["commit"], SHA)

    def test_existing_successful_amplify_job_is_reused(self):
        amplify = FakeAmplify(jobs=[{"jobId": "5", "commitId": SHA, "status": "SUCCEED"}])
        rel.release(amplify, FakeCodeBuild(), SHA, **FAST)
        self.assertEqual(amplify.started, [])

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


    def test_verify_requires_current_deployment_and_exact_log_marker(self):
        end = datetime(2026, 1, 1, tzinfo=timezone.utc)
        job = {"jobId": "5", "commitId": SHA, "status": "SUCCEED", "endTime": end}
        amplify = FakeAmplify(jobs=[job])
        amplify.get_job = lambda **kw: {"job": {"summary": job}}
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
        build["startTime"] = end - timedelta(minutes=5)
        self.assertIsNone(rel.verify(amplify, codebuild, logs, SHA))


if __name__ == "__main__":
    unittest.main()
