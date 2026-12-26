"""Offline stdlib regression tests for scripts/require_release_ci.py (also runs on Amplify,
which has no pytest); no network, no AWS. Complements tests/python/core/test_release_gate.py."""
import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch, Mock
from urllib.error import HTTPError

SOURCE = Path(__file__).resolve().parent / "require_release_ci.py"
spec = importlib.util.spec_from_file_location("require_release_ci", SOURCE)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)

COMMIT = "a" * 40
HEAD = "b" * 40
REPO = gate.REPO


def pull(**over):
    record = {"number": 3596, "merged_at": "2026-12-19T03:23:26Z", "merge_commit_sha": COMMIT,
              "base": {"ref": "wecare.digital", "repo": {"full_name": REPO}},
              "head": {"sha": HEAD, "repo": {"full_name": REPO}}}
    record.update(over)
    return record


def check_run(**over):
    record = {"id": 7, "name": gate.CHECK, "head_sha": HEAD, "status": "completed",
              "conclusion": "success", "app": {"slug": "github-actions"}}
    record.update(over)
    return record


def reader(pulls=None, runs=None):
    pulls = [pull()] if pulls is None else pulls
    runs = [check_run()] if runs is None else runs

    def read(path, base=None):
        if path.startswith(f"/commits/{COMMIT}/pulls"):
            return pulls
        if path.startswith(f"/commits/{HEAD}/check-runs"):
            return {"check_runs": runs}
        raise AssertionError(path)
    return read


class CheckReleaseTests(unittest.TestCase):
    def test_success_returns_exact_evidence(self):
        evidence = gate.check_release(COMMIT, read=reader())
        self.assertEqual((evidence["commit"], evidence["pullRequest"], evidence["headSha"],
                          evidence["checkRunId"]), (COMMIT, 3596, HEAD, None))
        self.assertEqual(evidence["ci"], "not-required")
    def test_rejects_bad_sha_before_any_read(self):
        for bad in ("abc", COMMIT.upper(), "g" * 40, ""):
            with self.assertRaises(gate.ReleaseGateError):
                gate.check_release(bad, read=lambda path, base=None: self.fail("must not read"))
    def test_ci_checks_are_not_read(self):
        def read(path, base=None):
            if "check-runs" in path:
                self.fail("PR CI must not gate the release")
            return reader()(path, base)
        self.assertEqual(gate.check_release(COMMIT, read=read)["pullRequest"], 3596)
    def test_stale_or_unmerged_commits_block(self):
        cases = {
            "direct push, no PR": [],
            "merged PR produced a different commit": [pull(merge_commit_sha="d" * 40)],
            "not merged": [pull(merged_at=None)],
            "other base branch": [pull(base={"ref": "main", "repo": {"full_name": REPO}})],
            "other repository": [pull(base={"ref": "wecare.digital", "repo": {"full_name": "x/y"}})],
            "fork head": [pull(head={"sha": HEAD, "repo": {"full_name": "x/y"}})],
            "malformed head sha": [pull(head={"sha": "zz", "repo": {"full_name": REPO}})],
            "two PRs": [pull(), pull(number=1)],
        }
        for name, pulls in cases.items():
            with self.assertRaises(gate.ReleaseGateError, msg=name):
                gate.check_release(COMMIT, read=reader(pulls=pulls))

    def test_malformed_responses_block(self):
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=lambda path, base=None: {"message": "not a list"})

    def test_api_failure_propagates(self):
        def boom(path, base=None):
            raise gate.ReleaseGateError("GitHub API could not verify release (HTTP 500)")
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=boom)


class HttpTests(unittest.TestCase):
    def fake_open(self, error=None, body=b"[]"):
        class Opener:
            def open(self_inner, request, timeout):
                if error:
                    raise error
                self.request = request
                return io.BytesIO(body)
        return lambda *_handlers: Opener()

    def test_http_500_is_a_gate_error(self):
        err = HTTPError("u", 500, "x", {}, None)
        with patch.object(gate, "build_opener", self.fake_open(error=err)), \
                self.assertRaisesRegex(gate.ReleaseGateError, "HTTP 500"):
            gate._json("/x")

    def test_rate_limit_is_distinct(self):
        err = HTTPError("u", 403, "x", {"X-RateLimit-Remaining": "0", "Retry-After": "5"}, None)
        with patch.object(gate, "build_opener", self.fake_open(error=err)), \
                self.assertRaises(gate.RateLimitedError) as caught:
            gate._json("/x")
        self.assertEqual(caught.exception.retry_seconds, 5.0)

    def test_network_error_and_bad_json_block(self):
        for error in (OSError("down"), json.JSONDecodeError("bad", "", 0)):
            with patch.object(gate, "build_opener", self.fake_open(error=error)), \
                    self.assertRaises(gate.ReleaseGateError):
                gate._json("/x")

    def test_non_container_json_blocks(self):
        with patch.object(gate, "build_opener", self.fake_open(body=b'"text"')), \
                self.assertRaises(gate.ReleaseGateError):
            gate._json("/x")

    def test_token_is_sent_only_to_github_api(self):
        with patch.dict("os.environ", {"WECARE_GITHUB_ACTIONS_READ_TOKEN": "t"}), \
                patch.object(gate, "build_opener", self.fake_open()):
            gate._json("/x")
        self.assertTrue(self.request.full_url.startswith("https://api.github.com/repos/"))
        self.assertEqual(self.request.get_header("Authorization"), "Bearer t")
        self.assertIsNone(gate._NoRedirect().redirect_request())


class AmplifyTests(unittest.TestCase):
    def api(self, deployments, commit=COMMIT, error=None):
        api = Mock()
        api.get_paginator.return_value.paginate.return_value = [{"Deployments": deployments}]
        if error:
            api.get_paginator.side_effect = error
        api.get_alias.return_value = {"RoutingConfig": [{"DeploymentId": "abc", "Weight": 100}]}
        api.get_deployment.return_value = {"DeploymentId": "abc", "Status": "SUCCEEDED",
            "SourceConfig": {"GitSource": {"CommitId": commit, "RepositoryUrl": "https://github.com/" + REPO}}}
        return api
    def dep(self, status="SUCCEEDED", hour=1):
        return {"DeploymentId": "abc", "Status": status, "CreatedAt": __import__("datetime").datetime(2026, 1, 1, hour)}
    def test_success(self):
        api = self.api([self.dep()])
        got = gate.check_amplify(COMMIT, gen3=api)
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_gen3(HEAD, api)
        api.get_alias.return_value["RoutingConfig"][0]["Weight"] = 50
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_gen3(COMMIT, api)
        api.get_alias.side_effect = RuntimeError
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_gen3(COMMIT, api)
        self.assertEqual(got, {"gen3DeploymentId": "abc"})
    def test_pending_and_missing_are_retryable(self):
        for deployments, commit in (([self.dep("RUNNING")], COMMIT), ([self.dep()], "c" * 40), ([], COMMIT)):
            with self.assertRaises(gate.PendingEvidenceError):
                gate.check_amplify(COMMIT, gen3=self.api(deployments, commit))
    def test_api_failure_and_malformed_block(self):
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_amplify(COMMIT, gen3=self.api([], error=RuntimeError("AccessDenied")))
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_amplify(COMMIT, gen3=self.api([{"Status": "SUCCEEDED"}]))
class WaitTests(unittest.TestCase):
    def setUp(self):
        self.now = 0.0
        self.sleeps = []
    def clock(self):
        return self.now
    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds
    def wait(self, read, wait_seconds, **kw):
        return gate.wait_for_release(COMMIT, wait_seconds, read=read, sleep=self.sleep, clock=self.clock, **kw)
    def sequence(self, *outcomes):
        """Reader whose pull-request answers follow `outcomes` (exception or None for the merged PR)."""
        steps = iter(outcomes)
        def read(path, base=None):
            outcome = next(steps)
            if isinstance(outcome, Exception):
                raise outcome
            return [pull()]
        return read
    def test_api_failure_is_not_retried(self):
        with self.assertRaises(gate.ReleaseGateError):
            self.wait(self.sequence(gate.ReleaseGateError("HTTP 500"), None), 300)
        self.assertEqual(self.sleeps, [])
    def test_rate_limit_waits_for_reset_when_budget_allows(self):
        got = self.wait(self.sequence(gate.RateLimitedError(40), None), 300)
        self.assertEqual(got["pullRequest"], 3596)
        self.assertEqual(self.sleeps, [40])
    def test_rate_limit_beyond_budget_fails_closed_without_sleeping(self):
        with self.assertRaises(gate.RateLimitedError):
            self.wait(self.sequence(gate.RateLimitedError(500)), 60)
        self.assertEqual(self.sleeps, [])
    def test_amplify_required_merges_evidence(self):
        got = self.wait(reader(), 0, require_amplify=True, amplify=lambda commit: {"gen3DeploymentId": "5"})
        self.assertEqual((got["pullRequest"], got["gen3DeploymentId"]), (3596, "5"))
    def test_amplify_pending_is_retried_within_budget(self):
        answers = iter([gate.PendingEvidenceError("running"), {"gen3DeploymentId": "6"}])
        def amplify(commit):
            answer = next(answers)
            if isinstance(answer, Exception):
                raise answer
            return answer
        got = self.wait(reader(), 300, require_amplify=True, amplify=amplify)
        self.assertEqual(got["gen3DeploymentId"], "6")
        self.assertEqual(self.sleeps, [30])
    def test_amplify_pending_or_failed_blocks(self):
        def pending(commit):
            raise gate.PendingEvidenceError("running")
        def failed(commit):
            raise gate.ReleaseGateError("Amplify job failed")
        for amplify in (pending, failed):
            with self.assertRaises(gate.ReleaseGateError):
                self.wait(reader(), 0, require_amplify=True, amplify=amplify)
    def test_amplify_not_consulted_unless_required(self):
        def forbidden(commit):
            self.fail("Amplify must not be read")
        self.wait(reader(), 0, amplify=forbidden)
    def ancestry_ok(self, commit, root):
        return {"commit": commit, "ci": "protected-branch-ancestry", "apiCheck": "rate-limited"}
    def test_rate_limit_falls_back_to_ancestry_only_when_root_given(self):
        got = self.wait(self.sequence(gate.RateLimitedError(3000)), 300, ancestry_root=Path("."),
                        ancestry=self.ancestry_ok)
        self.assertEqual(got["ci"], "protected-branch-ancestry")
        self.assertEqual(self.sleeps, [])
        with self.assertRaises(gate.RateLimitedError):
            self.wait(self.sequence(gate.RateLimitedError(3000)), 300, ancestry=self.ancestry_ok)
    def test_fallback_still_requires_amplify(self):
        def failed(commit):
            raise gate.ReleaseGateError("Amplify job failed")
        with self.assertRaises(gate.ReleaseGateError):
            self.wait(self.sequence(gate.RateLimitedError(3000)), 0, require_amplify=True, amplify=failed,
                      ancestry_root=Path("."), ancestry=self.ancestry_ok)
        got = self.wait(self.sequence(gate.RateLimitedError(3000)), 0, require_amplify=True,
                        amplify=lambda c: {"gen3DeploymentId": "9"}, ancestry_root=Path("."),
                        ancestry=self.ancestry_ok)
        self.assertEqual(got["gen3DeploymentId"], "9")
    def test_api_errors_never_fall_back(self):
        def forbidden(commit, root):
            self.fail("ancestry must only be used for rate limits")
        with self.assertRaises(gate.ReleaseGateError):
            self.wait(self.sequence(gate.ReleaseGateError("HTTP 500")), 300, ancestry_root=Path("."), ancestry=forbidden)
class AncestryTests(unittest.TestCase):
    """Real Git against throwaway local repositories; the remote URL is redirected to a local bare repo."""
    def setUp(self):
        import subprocess, tempfile
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.remote, self.work = base / "remote.git", base / "work"
        def g(*a, cwd=None):
            return subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()
        self.g = g
        g("init", "-q", "--bare", str(self.remote))
        g("init", "-q", "-b", gate.BRANCH, str(self.work))
        for k, v in (("user.email", "t@example.invalid"), ("user.name", "t"), ("commit.gpgsign", "false")):
            g("config", k, v, cwd=self.work)
        g("config", f"url.{self.remote.as_uri()}.insteadOf", f"https://github.com/{gate.REPO}.git", cwd=self.work)
        g("commit", "-q", "--allow-empty", "-m", "on branch", cwd=self.work)
        self.on_branch = g("rev-parse", "HEAD", cwd=self.work)
        g("push", "-q", str(self.remote), f"HEAD:refs/heads/{gate.BRANCH}", cwd=self.work)
        g("checkout", "-q", "-b", "side", cwd=self.work)
        g("commit", "-q", "--allow-empty", "-m", "unmerged", cwd=self.work)
        self.off_branch = g("rev-parse", "HEAD", cwd=self.work)
    def tearDown(self):
        self.tmp.cleanup()
    def test_commit_on_protected_branch_is_accepted(self):
        got = gate.check_protected_ancestry(self.on_branch, self.work)
        self.assertEqual((got["ci"], got["branchTip"]), ("protected-branch-ancestry", self.on_branch))
    def test_commit_off_protected_branch_is_blocked(self):
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_protected_ancestry(self.off_branch, self.work)
    def test_fetch_failure_and_bad_sha_block(self):
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_protected_ancestry("A" * 40, self.work)
        self.g("config", f"url.{(self.remote.parent / 'missing.git').as_uri()}.insteadOf",
               f"https://github.com/{gate.REPO}.git", cwd=self.work)
        self.g("config", "--unset", f"url.{self.remote.as_uri()}.insteadOf", cwd=self.work)
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_protected_ancestry(self.on_branch, self.work)
class ShallowAndCliTests(unittest.TestCase):
    """The docs-scraper image build runs the CLI from a --depth=1 clone inside CodeBuild."""
    def setUp(self):
        import subprocess, tempfile
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        src, self.remote, self.shallow = base / "src", base / "remote.git", base / "shallow"
        def g(*a, cwd=None):
            return subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()
        g("init", "-q", "-b", gate.BRANCH, str(src))
        for k, v in (("user.email", "t@example.invalid"), ("user.name", "t"), ("commit.gpgsign", "false")):
            g("config", k, v, cwd=src)
        for n in range(3):
            g("commit", "-q", "--allow-empty", "-m", f"c{n}", cwd=src)
        self.mid = g("rev-parse", "HEAD~1", cwd=src)
        g("clone", "-q", "--bare", str(src), str(self.remote))
        g("config", "uploadpack.allowFilter", "true", cwd=self.remote)
        g("config", "uploadpack.allowAnySHA1InWant", "true", cwd=self.remote)
        g("init", "-q", str(self.shallow))
        g("config", f"url.{self.remote.as_uri()}.insteadOf", f"https://github.com/{gate.REPO}.git", cwd=self.shallow)
        g("fetch", "-q", "--depth=1", self.remote.as_uri(), self.mid, cwd=self.shallow)
        g("checkout", "-q", "--detach", "FETCH_HEAD", cwd=self.shallow)
        self.g = g
    def tearDown(self):
        self.tmp.cleanup()
    def test_depth_one_clone_proves_ancestry(self):
        self.assertEqual(self.g("rev-parse", "--is-shallow-repository", cwd=self.shallow), "true")
        got = gate.check_protected_ancestry(self.mid, self.shallow)
        self.assertEqual(got["ci"], "protected-branch-ancestry")
    def run_cli(self, env, commit=None):
        import os, subprocess, sys
        full = {k: v for k, v in os.environ.items() if k not in ("CODEBUILD_BUILD_ID", "WECARE_GITHUB_ACTIONS_READ_TOKEN")}
        full.update(env)
        return subprocess.run([sys.executable, str(SOURCE), "--commit", commit or self.mid, "--wait-seconds", "0"],
                              cwd=self.shallow, env=full, capture_output=True, text=True)
    def test_cli_in_codebuild_rejects_checkout_that_is_not_the_commit(self):
        out = self.run_cli({"CODEBUILD_BUILD_ID": "x:1"}, commit="f" * 40)
        self.assertEqual(out.returncode, 1)
        self.assertIn("Checkout HEAD is not the commit", out.stderr)
    def test_cli_rate_limited_in_codebuild_falls_back_from_shallow_clone(self):
        import subprocess, sys
        code = ("import sys, runpy; sys.path.insert(0, %r); import require_release_ci as g\n"
                "def limited(*a, **k): raise g.RateLimitedError(9999)\n"
                "g._json = limited\n"
                "g.wait_for_release.__kwdefaults__['read'] = limited\n"
                "sys.argv = ['gate', '--commit', %r, '--wait-seconds', '0']\n"
                "raise SystemExit(g.main())\n") % (str(SOURCE.parent), self.mid)
        import os
        env = {k: v for k, v in os.environ.items() if k != "WECARE_GITHUB_ACTIONS_READ_TOKEN"}
        env["CODEBUILD_BUILD_ID"] = "x:1"
        out = subprocess.run([sys.executable, "-c", code], cwd=self.shallow, env=env, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertIn('"ci": "protected-branch-ancestry"', out.stdout)
        env.pop("CODEBUILD_BUILD_ID")
        out = subprocess.run([sys.executable, "-c", code], cwd=self.shallow, env=env, capture_output=True, text=True)
        self.assertEqual(out.returncode, 1)
        self.assertIn("rate limited", out.stderr)
class ContractTests(unittest.TestCase):
    def test_no_stub_success_path_remains(self):
        text = SOURCE.read_text()
        self.assertNotIn('"ci": "removed"', text)
        self.assertNotIn("del wait_seconds", text)
        self.assertNotIn("actions/workflows", text)

    def test_required_check_name_matches_ci_workflow(self):
        workflow = (SOURCE.parent.parent / ".github/workflows/ci.yml").read_text()
        self.assertIn(f"name: {gate.CHECK}", workflow)

    def test_deploy_script_requires_amplify_evidence(self):
        deploy = (SOURCE.parent / "deploy_all_lambdas.py").read_text()
        self.assertIn("wait_for_release(commit, gate_wait, require_amplify=True,", deploy)
        self.assertIn("ancestry_root=ROOT if in_codebuild else None)", deploy)
        self.assertIn('in_codebuild = bool(os.environ.get("CODEBUILD_BUILD_ID"))', deploy)
        self.assertIn("gate_wait = 300 if in_codebuild else 0", deploy)


if __name__ == "__main__":
    unittest.main()
