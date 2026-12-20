"""Offline tests for the ESLint warning cap in check_pr_contracts.py."""
import json
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_pr_contracts as pr  # noqa: E402


def report(errors, warnings, code=None):
    out = json.dumps([{"errorCount": errors, "warningCount": warnings}])
    return subprocess.CompletedProcess([], code if code is not None else int(bool(errors)), out, "")


class LintCapTests(unittest.TestCase):
    def lint(self, result, cap=10):
        with patch.object(pr.subprocess, "run", return_value=result):
            pr.lint_with_cap(cap)

    def test_clean_baseline(self):
        self.assertIsInstance(pr.LINT_WARNING_CAP, int)
        self.assertEqual(pr.LINT_WARNING_CAP, 0)

    def test_default_cap_rejects_first_warning(self):
        with patch.object(pr.subprocess, "run", return_value=report(0, 1)):
            with self.assertRaises(SystemExit):
                pr.lint_with_cap()

    def test_clean_report_passes_default_cap(self):
        with patch.object(pr.subprocess, "run", return_value=report(0, 0)):
            pr.lint_with_cap()

    def test_at_cap_passes(self):
        self.lint(report(0, 10))

    def test_below_cap_passes(self):
        self.lint(report(0, 3))

    def test_above_cap_fails(self):
        with self.assertRaises(SystemExit) as ctx:
            self.lint(report(0, 11))
        self.assertIn("above the cap", str(ctx.exception))

    def test_errors_fail(self):
        with self.assertRaises(SystemExit):
            self.lint(report(1, 0))

    def test_unreadable_report_fails(self):
        with self.assertRaises(SystemExit):
            self.lint(subprocess.CompletedProcess([], 2, "not json", "boom"))

    def test_crash_exit_fails(self):
        with self.assertRaises(SystemExit):
            self.lint(report(0, 0, code=2))


class BaseMovedTests(unittest.TestCase):
    BASE = "a" * 40

    def test_stale_base_fails_with_base_moved_message(self):
        with patch.object(pr.subprocess, "check_output", return_value="b" * 40 + "\n"):
            with self.assertRaises(ValueError) as ctx:
                pr.changes(self.BASE)
        self.assertIn("base moved", str(ctx.exception))

    def test_non_sha_base_is_rejected(self):
        with self.assertRaises(ValueError):
            pr.changes("main")

    def test_exact_parent_still_diffs(self):
        outputs = [self.BASE + "\n", b"a.txt\0b.txt\0"]
        with patch.object(pr.subprocess, "check_output", side_effect=outputs):
            self.assertEqual(pr.changes(self.BASE), ["a.txt", "b.txt"])


if __name__ == "__main__":
    unittest.main()
