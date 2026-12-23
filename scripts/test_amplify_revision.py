#!/usr/bin/env python3
"""Provider-free regression tests for classic rollback, Gen 3 wiring and the cloud QA runner."""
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


if __package__:
    from .check_amplify_revision import is_pinned_revision
else:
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
        current = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "HEAD"],
                                 capture_output=True, text=True).stdout.strip() if (ROOT / ".git").exists() else "a" * 40
        cases = [(None, 1), ("HEAD", 1), (current, 0)]
        if (ROOT / ".git").exists():
            cases.append(("b" * 40, 1))
        for value, expected in cases:
            with self.subTest(value=value):
                env = os.environ.copy()
                env.pop("AWS_COMMIT_ID", None)
                if value is not None:
                    env["AWS_COMMIT_ID"] = value
                run = subprocess.run([sys.executable, str(script)], env=env, capture_output=True, text=True)
                self.assertEqual(run.returncode, expected, run.stderr)

    def test_amplify_checks_before_expensive_work(self):
        spec = (ROOT / "amplify.yml").read_text()
        check = spec.index("python3 scripts/check_amplify_revision.py")
        for step in ("nvm install", "npm ci --cache", "npm run build"):
            self.assertLess(check, spec.index(step))
        self.assertIn('failures/${AWS_COMMIT_ID:-unknown}/${AWS_JOB_ID:-unknown}', spec)
        for name in ("revision", "npm-ci", "release-contracts", "site-build"):
            self.assertIn(f'$BUILD_FAILURE_DIAGNOSTICS/{name}-failure.log', spec)


    def test_site_build_does_not_stage_backend_packages(self):
        spec = (ROOT / "scripts/gen3_build.sh").read_text()
        classic = (ROOT / "amplify.yml").read_text()
        for gone in ("stage_shop_checkout_packages", "stage_customer_auth_package", "stage_nano_climate_package",
                     "stage_security_runtime_packages", "build_arogya_booking", "SHOP_RELEASE_COMMIT"):
            self.assertNotIn(gone, spec)
            self.assertNotIn(gone, classic)
        self.assertNotIn("tools/customer-commerce/validate_pipeline.py", classic)
        release = (ROOT / "scripts/auto_release.py").read_text()
        self.assertIn("scripts/stage_backend_packages.py", release)
        stager = (ROOT / "scripts/stage_backend_packages.py").read_text()
        for script in ("stage_shop_checkout_packages.py", "build_arogya_booking.py", "stage_customer_auth_package.py",
                       "stage_nano_climate_package.py", "stage_security_runtime_packages.py"):
            self.assertIn(script, stager)
        for prefix in ("shop-checkout-release", "arogya-booking-release", "customer-auth-release",
                       "nano-climate-release", "security-runtime-release"):
            self.assertIn(prefix, stager)

    def test_cloud_qa_waits_for_stable_deployment(self):
        shell = (ROOT / "tools/cloud-qa/run.sh").read_text()
        selector = shell.split("<<'QA_JOB_PY'\n", 1)[1].split("\nQA_JOB_PY\n", 1)[0]
        definitions = selector.split('if __name__ == "__main__":', 1)[0]
        fixtures = """
import json
B = "b" * 40
def state(statuses, commit=B, weight=100, dep="depl0002", repo="https://github.com/wecare-digital/wecare-digital", active_status="SUCCEEDED"):
    return {"deployments": [{"DeploymentId": f"depl000{i}", "Status": s} for i, s in enumerate(statuses)],
            "routes": [{"DeploymentId": dep, "Weight": weight}],
            "active": {"DeploymentId": dep, "Status": active_status,
                       "SourceConfig": {"GitSource": {"CommitId": commit, "RepositoryUrl": repo}}}}
assert select_ready_deployment(state(["SUCCEEDED", "FAILED", "SUCCEEDED"])) == "depl0002 " + B
for busy in ("QUEUED", "IN_PROGRESS"):
    assert select_ready_deployment(state(["SUCCEEDED", busy, "SUCCEEDED"])) is None
for bad in (state(["SUCCEEDED"], weight=50), state(["SUCCEEDED"], commit="HEAD"), state(["SUCCEEDED"], repo="https://github.com/x/y"),
            state(["SUCCEEDED"], active_status="FAILED"), state(["WEIRD"])):
    try:
        select_ready_deployment(bad)
    except AssertionError:
        continue
    raise SystemExit("accepted " + json.dumps(bad))
page = lambda i: '<script id="__NEXT_DATA__" type="application/json">' + json.dumps({"buildId": i}) + '</script>'
assert home_build_id(page("abc_-1")) == "abc_-1"
for html in ("<html/>", page("a") + page("a"), page("bad id")):
    try:
        home_build_id(html)
    except AssertionError:
        continue
    raise SystemExit("accepted bad page")
"""
        run = subprocess.run([sys.executable, "-c", definitions + "\n" + fixtures],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertLess(shell.index("qa_recheck=$(python3"), shell.index("unset AWS_ACCESS_KEY_ID"))
        self.assertIn("QA_NOT_CERTIFIED reason=REVISION_SUPERSEDED_BEFORE_PREFLIGHT", shell)
        classic = (ROOT / "amplify.yml").read_text()
        for gone in ("d22dm4b0jn71jw", "aws amplify ", "classic", "build-evidence.json", "qa_bucket"):
            self.assertNotIn(gone, shell)
        self.assertLess(shell.index("deployment-build-id"), shell.index("PUBLIC_QA_EVIDENCE_JSON="))
        template = json.loads((ROOT / "tools/cloud-qa/cloudformation.json").read_text())
        policy = next(p for p in template["Resources"]["QaRole"]["Properties"]["Policies"] if p["PolicyName"] == "qa-private-build-evidence-read")
        gen3 = next(s for s in policy["PolicyDocument"]["Statement"] if s["Sid"] == "Gen3ProductionRead")
        self.assertEqual(sorted(gen3["Action"]), ["amplifygen3:GetAlias", "amplifygen3:GetDeployment", "amplifygen3:ListDeploymentsForEnvironment"])
        self.assertTrue(all("app/wecare-digital/environment/production" in r for r in gen3["Resource"]))
        self.assertEqual([s["Sid"] for s in policy["PolicyDocument"]["Statement"]], ["Gen3ProductionRead"])
        self.assertNotIn("d22dm4b0jn71jw", json.dumps(template))

    def test_cloud_qa_high_or_critical_findings_fail(self):
        shell = (ROOT / "tools/cloud-qa/run.sh").read_text()
        gate = shell.split("console.log('QA_DEPENDENCY_FINDINGS '+JSON.stringify(counts));", 1)[1].split("return {revision,scope:", 1)[0]
        self.assertIn("assert.equal(counts.HIGH+counts.CRITICAL,0", gate)
        for high, critical in ((0, 0), (1, 0), (0, 1), (1, 1)):
            script = "import assert from 'node:assert/strict'; const counts = " + json.dumps({"HIGH": high, "CRITICAL": critical}) + ";" + gate
            run = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True)
            self.assertEqual(run.returncode == 0, high == 0 and critical == 0)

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
