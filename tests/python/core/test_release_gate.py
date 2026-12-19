"""Offline tests for scripts/require_release_ci.py. GitHub is replaced by a fake reader."""
import importlib.util
import pathlib
import pytest

SPEC = importlib.util.spec_from_file_location(
    "require_release_ci", pathlib.Path(__file__).resolve().parents[3] / "scripts/require_release_ci.py")
gate = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gate)

COMMIT = "a" * 40
HEAD = "b" * 40


def pr(**kw):
    base = {"number": 7, "merged_at": "2026-12-19T00:00:00Z", "merge_commit_sha": COMMIT,
            "base": {"ref": "wecare.digital", "repo": {"full_name": gate.REPO}},
            "head": {"sha": HEAD, "repo": {"full_name": gate.REPO}}}
    base.update(kw)
    return base


def run(status="completed", conclusion="success", **kw):
    base = {"id": 1, "name": gate.CHECK, "app": {"slug": "github-actions"}, "head_sha": HEAD,
            "status": status, "conclusion": conclusion}
    base.update(kw)
    return base


def reader(pulls, runs):
    def read(path, base=None):
        return pulls if "/pulls" in path else {"check_runs": runs}
    return read


def test_green_pr_head_is_accepted():
    evidence = gate.check_release(COMMIT, read=reader([pr()], [run()]))
    assert evidence["ci"] == "pull-request-check" and evidence["headSha"] == HEAD and evidence["pullRequest"] == 7


@pytest.mark.parametrize("commit", ["", "abc", "A" * 40, "g" * 40])
def test_malformed_commit_is_rejected(commit):
    with pytest.raises(gate.ReleaseGateError):
        gate.check_release(commit, read=reader([pr()], [run()]))


@pytest.mark.parametrize("pulls", [
    [], [pr(merged_at=None)], [pr(merge_commit_sha="c" * 40)], [pr(base={"ref": "other", "repo": {"full_name": gate.REPO}})],
    [pr(head={"sha": HEAD, "repo": {"full_name": "fork/repo"}})],
    [pr(), pr(number=8)], {"not": "a list"}, [pr(head={"sha": "bad"})],
])
def test_commit_without_exactly_one_merged_pr_is_blocked(pulls):
    with pytest.raises(gate.ReleaseGateError):
        gate.check_release(COMMIT, read=reader(pulls, [run()]))


@pytest.mark.parametrize("runs", [
    [], [run(conclusion="failure")], [run(status="in_progress", conclusion=None)],
    [run(), run(conclusion="failure", id=2)], [run(head_sha="c" * 40)],
    [run(app={"slug": "evil-app"})], [run(name="Another check")],
])
def test_missing_pending_failed_or_foreign_check_is_blocked(runs):
    with pytest.raises(gate.ReleaseGateError):
        gate.check_release(COMMIT, read=reader([pr()], runs))


def test_rate_limit_waits_then_succeeds():
    calls, slept = [], []
    good = reader([pr()], [run()])

    def read(path, base=None):
        calls.append(path)
        if len(calls) == 1:
            raise gate.RateLimitedError(5)
        return good(path)
    assert gate.wait_for_release(COMMIT, 60, read=read, sleep=slept.append)["pullRequest"] == 7
    assert slept == [5]


def test_rate_limit_beyond_budget_fails_closed():
    def read(path, base=None):
        raise gate.RateLimitedError(500)
    with pytest.raises(gate.RateLimitedError):
        gate.wait_for_release(COMMIT, 10, read=read, sleep=lambda s: None)


@pytest.mark.parametrize("case", ["replaced", "newer_cancel", "failure", "missing", "foreign",
                                  "pending", "other_branch", "truncated", "other_head", "other_workflow", "wrong_path", "limited"])
def test_only_superseded_ci_cancellation_can_be_ignored(case):
    branch = "fix/example"
    pull = pr(head={"sha": HEAD, "ref": branch, "repo": {"full_name": gate.REPO}})
    first = "failure" if case == "failure" else "cancelled"
    checks = [run(id=12, check_suite={"id": 102}),
              run(id=11, conclusion=first, check_suite={"id": 101})]
    common = dict(path=".github/workflows/ci.yml", event="pull_request", head_sha=HEAD, head_branch=branch, workflow_id=9,
                  head_repository={"full_name": gate.REPO}, status="completed")
    old = dict(common, check_suite_id=101, run_number=1, conclusion=first)
    new = dict(common, check_suite_id=102, run_number=2, conclusion="success")
    old.update({"wrong_path": {"path": ".github/workflows/other.yml"},
                "newer_cancel": {"run_number": 3}, "foreign": {"head_repository": {}},
                "other_branch": {"head_branch": "elsewhere"}, "other_head": {"head_sha": "d" * 40},
                "other_workflow": {"workflow_id": 8}}.get(case, {}))
    if case == "pending":
        new["status"] = "in_progress"

    def read(path, base):
        if path.startswith("/actions/runs?"):
            if case == "limited":
                raise gate.RateLimitedError()
            return {"workflow_runs": [new] if case == "missing" else [new, old], "total_count": 2}
        if "/pulls" in path:
            return [pull]
        return {"check_runs": checks, "total_count": 3 if case == "truncated" else 2}

    if case == "replaced":
        assert gate.check_release(COMMIT, read=read)["checkRunId"] == 12
    else:
        with pytest.raises(gate.ReleaseGateError):
            gate.check_release(COMMIT, read=read)
