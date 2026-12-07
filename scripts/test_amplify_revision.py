#!/usr/bin/env python3
"""Provider-free regression tests for the Amplify revision and diagnostic gates."""
import os
from pathlib import Path
import subprocess
import sys
import unittest

from check_amplify_revision import is_pinned_revision

ROOT = Path(__file__).resolve().parents[1]


class AmplifyRevisionTests(unittest.TestCase):
    def test_exact_sha_only(self):
        self.assertTrue(is_pinned_revision("0123456789abcdef" * 2 + "01234567"))
        for bad in ("", "HEAD", "main", "a" * 39, "a" * 41, "g" * 40, "A" * 40, "a" * 40 + "\n"):
            with self.subTest(value=bad):
                self.assertFalse(is_pinned_revision(bad))

    def test_cli_rejects_symbolic_or_absent_revision(self):
        script = ROOT / "scripts/check_amplify_revision.py"
        for value in (None, "HEAD", "a" * 40):
            with self.subTest(value=value):
                env = os.environ.copy()
                env.pop("AWS_COMMIT_ID", None)
                if value is not None:
                    env["AWS_COMMIT_ID"] = value
                run = subprocess.run([sys.executable, str(script)], env=env, capture_output=True, text=True)
                self.assertEqual(run.returncode, 0 if value == "a" * 40 else 1)

    def test_amplify_checks_before_expensive_work(self):
        spec = (ROOT / "amplify.yml").read_text()
        check = spec.index("python3 scripts/check_amplify_revision.py")
        for step in ("nvm install", "npm ci --cache", "npm run build", "python3 scripts/stage_shop_checkout_packages.py"):
            self.assertLess(check, spec.index(step))
        self.assertIn('failures/${AWS_COMMIT_ID:-unknown}/${AWS_JOB_ID:-unknown}', spec)
        for name in ("revision", "npm-ci", "release-contracts", "site-build", "shop-stage"):
            self.assertIn(f'$BUILD_FAILURE_DIAGNOSTICS/{name}-failure.log', spec)


if __name__ == "__main__":
    unittest.main()
