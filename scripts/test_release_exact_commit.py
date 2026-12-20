#!/usr/bin/env python3
"""Provider-free tests: releases use an exact SHA and need Amplify and CodeBuild success for it."""
import json
import subprocess
import unittest
from pathlib import Path

import release_exact_commit as rel

ROOT = Path(__file__).resolve().parents[1]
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

    def list_builds_for_project(self, **kw):
        return {"ids": [b["id"] for b in self.builds]}

    def batch_get_builds(self, ids):
        if ids == ["new"]:
            return {"builds": [{"id": "new", "buildStatus": self.final,
                                "environment": {"environmentVariables": [{"name": "RELEASE_SHA", "value": self.sha}]}}]}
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


class BuildspecPin(unittest.TestCase):
    def spec(self):
        t = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        return t["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]

    def test_pinned_build_releases_only_release_sha(self):
        spec = self.spec()
        self.assertIn('commit="$RELEASE_SHA"; pinned=1', spec)
        self.assertIn("refusing to release a different commit", spec)
        self.assertIn('if [ "$pinned" = 1 ]; then break; fi', spec)

    def test_pin_block_in_bash(self):
        spec = self.spec()
        start = spec.index('          pinned=0')
        block = spec[start:spec.index('          if ! [[ "$commit" =~', start)]
        def run(sha, aws_out):
            script = f'set -euo pipefail\naws() {{ echo "{aws_out}"; }}\ncommit=""\nfor round in 1; do\n{block}\necho "$commit"\ndone\n'
            return subprocess.run(["bash", "-c", script], capture_output=True, text=True, env={"RELEASE_SHA": sha, "PATH": "/usr/bin:/bin"})
        self.assertEqual(run(SHA, "7").stdout.strip(), SHA)
        self.assertNotEqual(run("HEAD", "7").returncode, 0)
        self.assertNotEqual(run(SHA, "None").returncode, 0)


if __name__ == "__main__":
    unittest.main()
