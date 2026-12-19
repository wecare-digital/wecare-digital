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

    def test_baseline_is_positive_int(self):
        self.assertIsInstance(pr.LINT_WARNING_CAP, int)
        self.assertGreater(pr.LINT_WARNING_CAP, 0)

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


if __name__ == "__main__":
    unittest.main()
