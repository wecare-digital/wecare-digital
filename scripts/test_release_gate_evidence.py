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
                          evidence["checkRunId"]), (COMMIT, 3596, HEAD, 7))
        self.assertEqual(evidence["ci"], "pull-request-check")

    def test_rejects_bad_sha_before_any_read(self):
        for bad in ("abc", COMMIT.upper(), "g" * 40, ""):
            with self.assertRaises(gate.ReleaseGateError):
                gate.check_release(bad, read=lambda path, base=None: self.fail("must not read"))

    def test_failed_check_blocks(self):
        for conclusion in ("failure", "cancelled", "timed_out", "neutral", "skipped", None):
            with self.assertRaises(gate.ReleaseGateError, msg=conclusion):
                gate.check_release(COMMIT, read=reader(runs=[check_run(conclusion=conclusion)]))

    def test_pending_check_is_retryable_not_success(self):
        for status in ("queued", "in_progress", "waiting", "pending"):
            with self.assertRaises(gate.PendingEvidenceError, msg=status):
                gate.check_release(COMMIT, read=reader(runs=[check_run(status=status, conclusion=None)]))

    def test_missing_check_evidence_is_retryable_not_success(self):
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_release(COMMIT, read=reader(runs=[]))

    def test_check_query_asks_for_latest_run_of_the_required_check(self):
        seen = []
        inner = reader()
        gate.check_release(COMMIT, read=lambda path, base=None: seen.append(path) or inner(path))
        self.assertIn("filter=latest", seen[1])
        self.assertIn("check_name=Public+release+regression+checks", seen[1])

    def test_check_from_other_app_or_name_or_sha_is_ignored(self):
        for run in (check_run(app={"slug": "evil"}), check_run(app=None), check_run(name="CodeQL"),
                    check_run(head_sha="c" * 40)):
            with self.assertRaises(gate.PendingEvidenceError, msg=run):
                gate.check_release(COMMIT, read=reader(runs=[run]))

    def test_any_failed_run_returned_for_the_head_blocks(self):
        runs = [check_run(id=9), check_run(id=10, conclusion="failure")]
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=reader(runs=runs))

    def test_cancelled_run_superseded_by_later_success_is_ignored(self):
        runs = [check_run(id=1, conclusion="cancelled", started_at="2026-12-19T13:19:05Z"),
                check_run(id=2, started_at="2026-12-19T13:21:27Z")]
        self.assertEqual(gate.check_release(COMMIT, read=reader(runs=runs))["checkRunId"], 2)

    def test_cancelled_run_without_later_success_still_blocks(self):
        for runs in (
            [check_run(id=1, conclusion="cancelled", started_at="2026-12-19T13:19:05Z")],
            [check_run(id=1, started_at="2026-12-19T13:19:05Z"),
             check_run(id=2, conclusion="cancelled", started_at="2026-12-19T13:21:27Z")],
            [check_run(id=1, conclusion="cancelled", started_at="2026-12-19T13:19:05Z"),
             check_run(id=2, status="in_progress", conclusion=None, started_at="2026-12-19T13:21:27Z")],
        ):
            with self.assertRaises((gate.ReleaseGateError, gate.PendingEvidenceError)):
                gate.check_release(COMMIT, read=reader(runs=runs))

    def test_failure_is_never_superseded_by_a_later_success(self):
        runs = [check_run(id=1, conclusion="failure", started_at="2026-12-19T13:19:05Z"),
                check_run(id=2, started_at="2026-12-19T13:21:27Z")]
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=reader(runs=runs))

    def test_only_approval_failure_can_be_superseded(self):
        previous = check_run(id=1, conclusion="failure", started_at="2026-12-19T13:19:05Z",
                             details_url=f"https://github.com/{REPO}/actions/runs/123/job/1")
        later = check_run(id=2, started_at="2026-12-19T13:21:27Z")

        def read(path, base=None):
            if path == "/actions/jobs/1":
                return {"id": 1, "head_sha": HEAD, "conclusion": "failure", "steps": [
                    {"name": "Run PR checks", "conclusion": "success"},
                    {"name": "Check production QA approval", "conclusion": "failure"},
                ]}
            return reader(runs=[previous, later])(path, base)

        self.assertEqual(gate.check_release(COMMIT, read=read)["checkRunId"], 2)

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
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=lambda path, base=None: [pull()] if "pulls" in path else [])
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=lambda path, base=None: [pull()] if "pulls" in path else {"check_runs": None})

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
    class Client:
        def __init__(self, jobs=None, error=None):
            self.jobs, self.error = jobs, error

        def list_jobs(self, **kw):
            assert kw["appId"] == gate.AMPLIFY_APP_ID and kw["branchName"] == "wecare.digital"
            if self.error:
                raise self.error
            return {"jobSummaries": self.jobs}

    def job(self, jobid, status, commit=COMMIT):
        return {"jobId": str(jobid), "status": status, "commitId": commit}

    def test_success(self):
        api = Mock()
        api.get_alias.return_value = {"RoutingConfig": [{"DeploymentId": "abc", "Weight": 100}]}
        api.get_deployment.return_value = {"DeploymentId": "abc", "Status": "SUCCEEDED",
            "SourceConfig": {"GitSource": {"CommitId": COMMIT, "RepositoryUrl": "https://github.com/" + REPO}}}
        got = gate.check_amplify(COMMIT, client=self.Client([self.job(5, "SUCCEED")]), gen3=api)
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_gen3(HEAD, api)
        api.get_alias.return_value["RoutingConfig"][0]["Weight"] = 50
        with self.assertRaises(gate.PendingEvidenceError):
            gate.check_gen3(COMMIT, api)
        api.get_alias.side_effect = RuntimeError
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_gen3(COMMIT, api)
        self.assertEqual(got, {"amplifyJobId": "5", "amplifyStatus": "SUCCEED", "gen3DeploymentId": "abc"})

    def test_failed_and_cancelled_block(self):
        for status in ("FAILED", "CANCELLED"):
            with self.assertRaises(gate.ReleaseGateError):
                gate.check_amplify(COMMIT, client=self.Client([self.job(5, status)]))

    def test_pending_and_missing_are_retryable(self):
        for jobs in ([self.job(5, "RUNNING")], [self.job(5, "SUCCEED", "c" * 40)], []):
            with self.assertRaises(gate.PendingEvidenceError):
                gate.check_amplify(COMMIT, client=self.Client(jobs))

    def test_newest_job_for_commit_wins(self):
        jobs = [self.job(5, "SUCCEED"), self.job(6, "FAILED")]
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_amplify(COMMIT, client=self.Client(jobs))

    def test_api_failure_and_malformed_block(self):
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_amplify(COMMIT, client=self.Client(error=RuntimeError("AccessDenied")))
        with self.assertRaises(gate.ReleaseGateError):
            gate.check_amplify(COMMIT, client=self.Client(jobs=None))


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
        """Reader whose check-run answers follow `outcomes` (exception or run list)."""
        steps = iter(outcomes)
        inner = reader()

        def read(path, base=None):
            if "check-runs" not in path:
                return inner(path)
            outcome = next(steps)
            if isinstance(outcome, Exception):
                raise outcome
            return {"check_runs": outcome}
        return read

    def test_pending_with_no_budget_blocks(self):
        with self.assertRaises(gate.PendingEvidenceError):
            self.wait(self.sequence([]), 0)
        self.assertEqual(self.sleeps, [])

    def test_pending_then_ready_within_budget(self):
        running = [check_run(status="in_progress", conclusion=None)]
        got = self.wait(self.sequence(running, [], [check_run()]), 300)
        self.assertEqual(got["pullRequest"], 3596)
        self.assertEqual(self.sleeps, [30, 30])

    def test_never_ready_stops_at_budget(self):
        with self.assertRaises(gate.PendingEvidenceError):
            self.wait(self.sequence(*[[]] * 10), 45)
        self.assertEqual(self.sleeps, [30])

    def test_failure_is_not_retried(self):
        calls = []
        read = self.sequence([check_run(conclusion="failure")], [check_run()])
        with self.assertRaises(gate.ReleaseGateError):
            self.wait(lambda path, base=None: calls.append(path) or read(path), 300)
        self.assertEqual(self.sleeps, [])
        self.assertEqual(len(calls), 2)

    def test_api_failure_is_not_retried(self):
        with self.assertRaises(gate.ReleaseGateError):
            self.wait(self.sequence(gate.ReleaseGateError("HTTP 500"), [check_run()]), 300)
        self.assertEqual(self.sleeps, [])

    def test_rate_limit_waits_for_reset_when_budget_allows(self):
        got = self.wait(self.sequence(gate.RateLimitedError(40), [check_run()]), 300)
        self.assertEqual(got["checkRunId"], 7)
        self.assertEqual(self.sleeps, [40])

    def test_rate_limit_beyond_budget_fails_closed_without_sleeping(self):
        with self.assertRaises(gate.RateLimitedError):
            self.wait(self.sequence(gate.RateLimitedError(500)), 60)
        self.assertEqual(self.sleeps, [])

    def test_amplify_required_merges_evidence(self):
        got = self.wait(reader(), 0, require_amplify=True, amplify=lambda commit: {"amplifyJobId": "5"})
        self.assertEqual((got["pullRequest"], got["amplifyJobId"]), (3596, "5"))

    def test_amplify_pending_or_failed_blocks(self):
        def pending(commit):
            raise gate.PendingEvidenceError("running")

        def failed(commit):
            raise gate.ReleaseGateError("Amplify job failed")
        for amplify in (pending, failed):
            with self.assertRaises(gate.ReleaseGateError):
                self.wait(reader(), 0, require_amplify=True, amplify=amplify)

    def test_amplify_not_consulted_unless_required_or_ci_failed(self):
        def forbidden(commit):
            self.fail("Amplify must not be read")
        self.wait(reader(), 0, amplify=forbidden)
        with self.assertRaises(gate.ReleaseGateError):
            self.wait(reader(runs=[check_run(conclusion="failure")]), 0, require_amplify=True, amplify=forbidden)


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
                        amplify=lambda c: {"amplifyJobId": "9"}, ancestry_root=Path("."),
                        ancestry=self.ancestry_ok)
        self.assertEqual(got["amplifyJobId"], "9")
    def test_failed_pending_and_api_errors_never_fall_back(self):
        def forbidden(commit, root):
            self.fail("ancestry must only be used for rate limits")
        for outcome, wait in (([check_run(conclusion="failure")], 300), (gate.ReleaseGateError("HTTP 500"), 300),
                              ([], 0)):
            with self.assertRaises(gate.ReleaseGateError):
                self.wait(self.sequence(outcome), wait, ancestry_root=Path("."), ancestry=forbidden)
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
