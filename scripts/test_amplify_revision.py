#!/usr/bin/env python3
"""Provider-free regression tests for the Amplify revision and diagnostic gates."""
import os
import base64
import gzip
import hashlib
import json
import re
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


    def test_cloud_qa_identity_gate_and_embedded_runner(self):
        source = (ROOT / "tools/cloud-qa/run.sh").read_bytes()
        template = json.loads((ROOT / "tools/cloud-qa/cloudformation.json").read_text())
        spec = template["Resources"]["QaProject"]["Properties"]["Source"]["BuildSpec"]
        payload = re.search(r"printf '%s' '([A-Za-z0-9+/=]+)' \| base64 -d \| gzip -d", spec)
        digest = re.search(r"'([a-f0-9]{64})' /tmp/wecare-cloud-qa\.sh", spec)
        self.assertIsNotNone(payload)
        self.assertIsNotNone(digest)
        self.assertEqual(gzip.decompress(base64.b64decode(payload.group(1))), source)
        self.assertEqual(digest.group(1), hashlib.sha256(source).hexdigest())
        self.assertEqual(template["Outputs"]["ScriptSha256"]["Value"], digest.group(1))
        shell = source.decode()
        self.assertLess(shell.index("unset AWS_ACCESS_KEY_ID"), shell.index("QA_PREFLIGHT "))
        self.assertLess(shell.index("QA_PREFLIGHT "), shell.index("npm install"))
        self.assertIn("if(reason!=='MATCH')process.exitCode=1", shell)
        module = shell.split("<<'HOME_IDENTITY_JS'\n", 1)[1].split("\nHOME_IDENTITY_JS\n", 1)[0]
        fixtures = """
import assert from 'node:assert/strict';
const html = id => '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({buildId:id})+'</script>';
assert.equal(classifyHomeIdentity(html('wanted'),'wanted'),'MATCH');
assert.equal(classifyHomeIdentity(html('newer'),'wanted'),'HOME_BUILD_ID_MISMATCH');
assert.equal(classifyHomeIdentity('<html/>','wanted'),'HOME_BUILD_ID_MISSING_OR_DUPLICATE');
assert.equal(classifyHomeIdentity(html('wanted')+html('wanted'),'wanted'),'HOME_BUILD_ID_MISSING_OR_DUPLICATE');
assert.equal(classifyHomeIdentity('<script id="__NEXT_DATA__">{bad}</script>','wanted'),'HOME_BUILD_ID_INVALID');
"""
        run = subprocess.run(["node", "--input-type=module", "-e", module + "\n" + fixtures],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        subprocess.run(["bash", "-n", str(ROOT / "tools/cloud-qa/run.sh")], check=True)


if __name__ == "__main__":
    unittest.main()
