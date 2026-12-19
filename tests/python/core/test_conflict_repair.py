import importlib.util
import pathlib

import pytest

_SPEC = importlib.util.spec_from_file_location(
    "pr_conflict_repair",
    pathlib.Path(__file__).resolve().parents[3] / "scripts" / "pr_conflict_repair.py",
)
cr = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(cr)

PR = {"headRefOid": "h1", "headRefName": "feature/x", "labels": [], "isCrossRepository": False}
FILES = ["src/app/page.tsx"]


def run(pr=PR, comments=(), files=FILES, live="h1", now=1000):
    return cr.decide(pr, list(comments), "b1", live, files, now)


def test_conflict_repair_fingerprint_stable():
    a = cr.fingerprint("b", "h", ["x", "y"])
    assert a == cr.fingerprint("b", "h", ["y", "x", "x"])
    assert a != cr.fingerprint("b", "h2", ["x", "y"])
    assert a != cr.fingerprint("b2", "h", ["x", "y"])


def test_conflict_repair_exhausts_after_three_attempts():
    fp = cr.fingerprint("b1", "h1", FILES)
    first = run()
    assert first["action"] == "repair" and first["attempt"] == 1
    comments = [cr.marker(fp, 3, 0)]
    out = run(comments=comments)
    assert out["action"] == "escalate" and "attempts" in out["reason"]
    assert run(comments=[cr.marker(fp, 2, 0)])["attempt"] == 3


def test_conflict_repair_new_defect_resets_attempts():
    old = cr.fingerprint("b1", "h0", FILES)
    assert run(comments=[cr.marker(old, 3, 0)])["action"] == "repair"


def test_conflict_repair_lock_contention():
    fp = cr.fingerprint("b1", "h1", FILES)
    assert run(comments=[cr.marker(fp, 1, 2000)], now=1000)["action"] == "wait"
    assert run(comments=[cr.marker(fp, 1, 500)], now=1000)["action"] == "repair"


def test_conflict_repair_owner_hold_skips():
    pr = dict(PR, labels=["Do-Not-Merge"])
    assert run(pr=pr)["action"] == "skip"
    assert run(pr=dict(PR, labels=[cr.ESCALATION_LABEL]))["action"] == "skip"


def test_conflict_repair_skips_forks_and_qa():
    assert run(pr=dict(PR, isCrossRepository=True))["action"] == "skip"
    assert run(pr=dict(PR, headRefName="qa/foo"))["action"] == "skip"


@pytest.mark.parametrize("path", [
    "amplify/functions/payments/razorpay/index.py",
    "amplify/iam-policies.ts",
    "amplify/infra/checkout.json",
    ".github/workflows/ci.yml",
    "src/app/privacy/page.tsx",
    "docs/legal/terms.md",
    "package-lock.json",
])
def test_conflict_repair_sensitive_path_escalates(path):
    out = run(files=FILES + [path])
    assert out["action"] == "escalate"
    assert path in out["files"]
    assert "src/app/page.tsx" not in out["files"]


def test_conflict_repair_stale_head_aborts():
    out = run(live="h2")
    assert out["action"] == "skip" and "stale" in out["reason"]


def test_conflict_repair_refuses_blanket_strategies():
    for s in ("ours", "THEIRS"):
        with pytest.raises(ValueError):
            cr.check_strategy(s)
    cr.check_strategy(None)


def test_conflict_repair_ignores_garbage_markers():
    assert cr.parse_state(["<!-- conflict-repair: {bad} -->", "hello"]) == []


def test_conflict_repair_more_sensitive_paths_escalate():
    for path in ("package.json", "customHttp.yml", "_routes.json",
                 "amplify/functions/edge/handler.ts", "amplify/functions/shared/util.ts"):
        assert run(files=[path])["action"] == "escalate", path


def test_conflict_repair_directory_money_paths_escalate():
    for path in ("src/pages/checkout/status.tsx", "src/lib/refund/x.ts",
                 "src/pages/payments/x.tsx", "app/billing/a.ts"):
        assert run(files=[path])["action"] == "escalate", path


def test_conflict_repair_total_cap_across_fingerprints():
    comments = [cr.marker(cr.fingerprint("b", f"h{i}", FILES), 1, 0) for i in range(cr.MAX_TOTAL_ATTEMPTS)]
    out = run(comments=comments)
    assert out["action"] == "escalate" and "total" in out["reason"]
    assert run(comments=comments[:-1])["action"] == "repair"


def _git_repo(tmp_path, conflict):
    import subprocess

    def g(*a):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a],
                       cwd=tmp_path, check=True, capture_output=True)
    g("init", "-q", "-b", "main")
    (tmp_path / "a.txt").write_text("base\n")
    g("add", "."); g("commit", "-qm", "base")
    g("checkout", "-qb", "feature")
    (tmp_path / "a.txt").write_text("feature\n")
    g("commit", "-qam", "feature")
    g("checkout", "-q", "main")
    if conflict:
        (tmp_path / "a.txt").write_text("main\n")
        g("commit", "-qam", "main")
    else:
        (tmp_path / "b.txt").write_text("b\n")
        g("add", "."); g("commit", "-qm", "main")


def test_conflicted_files_and_merge_base_in_real_repo(tmp_path, monkeypatch):
    _git_repo(tmp_path, conflict=True)
    monkeypatch.chdir(tmp_path)
    assert cr.conflicted_files("main", "feature") == ["a.txt"]
    assert len(cr.merge_base("main", "feature")) == 40


def test_conflicted_files_clean_merge(tmp_path, monkeypatch):
    _git_repo(tmp_path, conflict=False)
    monkeypatch.chdir(tmp_path)
    assert cr.conflicted_files("main", "feature") == []


def test_conflict_repair_forbidden_strategy_rejected_by_main():
    argv = ["--pr-json", "{}", "--comments-json", "[]", "--base-ref", "m", "--head-ref", "h",
            "--live-head-sha", "h", "--strategy", "theirs"]
    assert cr.main(argv) == 2

