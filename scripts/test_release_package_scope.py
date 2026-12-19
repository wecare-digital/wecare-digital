"""Offline tests: a shared-file edit only changes the packages that can import it."""
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
try:
    import boto3  # noqa: F401
except ImportError:  # packaging is offline; the AWS clients are never used here
    import types
    boto3_stub, botocore_stub = types.ModuleType("boto3"), types.ModuleType("botocore")
    exceptions_stub = types.ModuleType("botocore.exceptions")
    exceptions_stub.ClientError = type("ClientError", (Exception,), {})
    sys.modules.update({"boto3": boto3_stub, "botocore": botocore_stub,
                        "botocore.exceptions": exceptions_stub})
SPEC = importlib.util.spec_from_file_location("deploy_all_lambdas_scope", ROOT / "scripts/deploy_all_lambdas.py")
dal = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(dal)

PAYMENT = {
    "wecare-checkout", "wecare-commerce", "wecare-razorpay-webhook", "wecare-invoice-engine",
    "wecare-payments-read", "wecare-secure-files", "wecare-whatsapp-business-api",
    "wecare-customer-invoice", "wecare-billing",
}
RECEIVER = "wecare-inbound-whatsapp"  # short-commerce receiver, packaged whole


def sha(spec, root):
    return hashlib.sha256(dal.build_zip(spec, functions_root=root)[0]).hexdigest()


def shared(files, own):
    """Run shared_closure on in-memory sources; returns the kept arcnames."""
    return set(dal.shared_closure(
        {k: textwrap.dedent(v).encode() for k, v in own.items()},
        {k: textwrap.dedent(v).encode() for k, v in files.items()}, None))


class SharedClosure(unittest.TestCase):
    FILES = {
        "lambda_utils/__init__.py": "from lambda_utils.response import x\n",
        "lambda_utils/response.py": "",
        "lambda_utils/a.py": "from lambda_utils import b\n",
        "lambda_utils/b.py": "import lambda_utils.c\n",
        "lambda_utils/c.py": "",
        "lambda_utils/unused.py": "",
        "lambda_utils/pkg/__init__.py": "from .inner import y\n",
        "lambda_utils/pkg/inner.py": "",
        "lambda_utils/pkg/other.py": "",
    }

    def test_follows_transitive_and_lazy_imports_only(self):
        kept = shared(self.FILES, {"handler.py": "def f():\n    from lambda_utils.a import z\n"})
        self.assertEqual(kept, {"lambda_utils/__init__.py", "lambda_utils/response.py", "lambda_utils/a.py",
                                "lambda_utils/b.py", "lambda_utils/c.py"})

    def test_package_import_brings_its_init_dependencies(self):
        kept = shared(self.FILES, {"handler.py": "from lambda_utils.pkg import y\n"})
        self.assertIn("lambda_utils/pkg/__init__.py", kept)
        self.assertIn("lambda_utils/pkg/inner.py", kept)
        self.assertNotIn("lambda_utils/pkg/other.py", kept)

    def test_dynamic_import_keeps_everything(self):
        for code in ("import importlib\nimportlib.import_module(name)\n", "__import__(name)\n",
                     "NAME = 'lambda_utils.unused'\n"):
            self.assertEqual(shared(self.FILES, {"handler.py": code}), set(self.FILES), code)

    def test_unparseable_source_keeps_everything(self):
        self.assertEqual(shared(self.FILES, {"handler.py": "def (:\n"}), set(self.FILES))


class RealFleet(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.repo = Path(cls.tmp.name) / "base"
        cls.base = cls.repo / "amplify" / "functions"
        shutil.copytree(dal.FUNCTIONS, cls.base, ignore=shutil.ignore_patterns("__pycache__", "node_modules"))
        (cls.repo / "src" / "content").mkdir(parents=True)  # external_files reach ../../src/content
        shutil.copy(ROOT / "src/content/invoicePresets.json", cls.repo / "src/content")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def edited(self, relative):
        repo = Path(self.tmp.name) / "edited"
        shutil.rmtree(repo, ignore_errors=True)
        shutil.copytree(self.repo, repo)
        target = repo / "amplify" / "functions" / relative
        target.write_text(target.read_text() + "\n# release efficiency probe\n")
        return repo / "amplify" / "functions"

    def changed(self, root):
        return {spec.name for spec in dal.SPECS if sha(spec, root) != sha(spec, self.base)}

    def test_payment_group_is_the_declared_full_tree_set(self):
        self.assertEqual(set(dal.FULL_SHARED_FUNCTIONS), PAYMENT | {RECEIVER})
        by_name = {spec.name: spec for spec in dal.SPECS}
        for name in PAYMENT | {RECEIVER}:
            members = dal.build_zip(by_name[name], functions_root=self.base)[1]
            shipped = {k for k in members if k.startswith("lambda_utils/")}
            on_disk = {f"lambda_utils/{p.relative_to(dal.LAMBDA_UTILS).as_posix()}"
                       for p in dal._iter_dir(dal.LAMBDA_UTILS) if p.suffix == ".py"}
            self.assertEqual(shipped, on_disk, name)

    def test_unimported_shared_edit_changes_no_non_payment_package(self):
        name = next(n for n in self.imported_by_none())
        changed = self.changed(self.edited(f"shared/lambda_utils/{name}"))
        self.assertEqual(changed - PAYMENT - {RECEIVER}, set())
        self.assertEqual(changed & PAYMENT, PAYMENT)

    def imported_by_none(self):
        """lambda_utils modules that no non-payment package ships."""
        shipped = set()
        for spec in dal.SPECS:
            if spec.name not in PAYMENT | {RECEIVER}:
                shipped.update(k for k in dal.build_zip(spec, functions_root=self.base)[1]
                               if k.startswith("lambda_utils/"))
        for path in sorted(dal.LAMBDA_UTILS.glob("*.py")):
            if f"lambda_utils/{path.name}" not in shipped:
                yield path.name

    def test_shared_dependency_edit_still_fans_out_to_importers(self):
        root = self.edited("shared/lambda_utils/response.py")
        changed = self.changed(root)
        expected = {spec.name for spec in dal.SPECS if not spec.standalone}
        self.assertEqual(changed, expected)

    def test_narrow_dependency_reaches_only_its_importers(self):
        root = self.edited("shared/lambda_utils/otp_challenge.py")
        changed = self.changed(root)
        importers = {spec.name for spec in dal.SPECS
                     if "lambda_utils/otp_challenge.py" in dal.build_zip(spec, functions_root=self.base)[1]}
        self.assertEqual(changed, importers)
        self.assertLess(len(changed - PAYMENT - {RECEIVER}), 10)

    def test_every_package_still_validates(self):
        for spec in dal.SPECS:
            members = dal.build_zip(spec, functions_root=self.base)[1]
            errors, _ = dal.validate(spec, members, frozenset())
            errors = [e for e in errors if "not in package or layers" not in e]
            self.assertEqual(errors, [], spec.name)


class BuildspecRoundLoop(unittest.TestCase):
    def spec(self):
        template = json.loads((ROOT / "amplify/infra/release-automation.json").read_text())
        return template["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]

    def test_later_clean_round_clears_failure_and_last_round_decides(self):
        spec = self.spec()
        self.assertNotIn("|| rc=1", spec)
        self.assertIn("if (cd \"$dir\" && /tmp/venv/bin/python scripts/auto_release.py", spec)
        self.assertIn("rc=0", spec)
        self.assertIn("exit $rc", spec)

    def test_round_loop_exit_code_in_bash(self):
        spec = self.spec()
        start = spec.index("        last=\"\"; rc=0")
        loop = textwrap.dedent(spec[start:spec.index("        exit $rc")])
        loop = loop.replace('git clone --quiet --filter=blob:none --no-checkout https://github.com/wecare-digital/wecare-digital.git "$dir"', "true")
        loop = loop.replace('git -C "$dir" checkout --quiet --detach "$commit"', "true")
        loop = loop.replace('test "$(git -C "$dir" rev-parse HEAD)" = "$commit"', "true")
        loop = loop.replace('(cd "$dir" && /tmp/venv/bin/python scripts/auto_release.py --commit "$commit" --reason "$reason" ${DRY_RUN:+--dry-run})', "fake_release")
        loop = loop.replace('commit=$(aws amplify list-jobs --app-id d22dm4b0jn71jw --branch-name wecare.digital --max-results 20 --query "jobSummaries[?status==\'SUCCEED\'] | [0].commitId" --output text)', "commit=$(next_commit)")
        self.assertIn("fake_release", loop)
        self.assertIn("next_commit", loop)

        def run(commits, outcomes):
            script = textwrap.dedent("""\
                set -euo pipefail
                reason=x; DRY_RUN=""
                commits=({commits}); outcomes=({outcomes}); j=0
                counter=$(mktemp); echo 0 > "$counter"
                next_commit() {{ i=$(cat "$counter"); echo $((i+1)) > "$counter"; echo "${{commits[$i]:-${{commits[$((${{#commits[@]}}-1))]}}}}"; }}
                fake_release() {{ r=${{outcomes[$j]}}; j=$((j+1)); return $r; }}
                """).format(commits=" ".join(commits), outcomes=" ".join(map(str, outcomes)))
            result = subprocess.run(["bash", "-c", script + loop + "\nexit $rc\n"],
                                    capture_output=True, text=True)
            return result.returncode

        a, b = "a" * 40, "b" * 40
        self.assertEqual(run([a, b], [1, 0]), 0)   # failed round 1, newer commit released cleanly
        self.assertEqual(run([a, b], [0, 1]), 1)   # final commit failed: still fails closed
        self.assertEqual(run([a], [1]), 1)         # same commit again is not retried and stays failed
        self.assertEqual(run([a, b], [1, 1]), 1)


class BuildspecGateToken(unittest.TestCase):
    SECRET_ID = "wecare/github/actions-read"

    def template(self):
        return json.loads((ROOT / "amplify/infra/release-automation.json").read_text())

    def snippet(self):
        spec = self.template()["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]
        start = spec.index("        gh_secret=$(")
        end = spec.index("        unset gh_secret\n") + len("        unset gh_secret\n")
        return textwrap.dedent(spec[start:end]).replace("/tmp/venv/bin/python", "python3")

    def run_snippet(self, aws_body):
        script = (
            "set -euo pipefail\n"
            "aws() { " + aws_body + " }\n"
            + self.snippet()
            + 'echo "after: ${WECARE_GITHUB_ACTIONS_READ_TOKEN:-<unset>}" | sed "s/s3cr3t-token/<TOKEN>/"\n'
            + 'echo "child: $(bash -c \'printf %s "${WECARE_GITHUB_ACTIONS_READ_TOKEN:-}"\' | wc -c | tr -d " ")"\n'
        )
        return subprocess.run(["bash", "-c", script], capture_output=True, text=True)

    def test_plain_string_secret(self):
        r = self.run_snippet("echo s3cr3t-token;")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("GitHub gate token: configured", r.stdout)
        self.assertIn("after: <TOKEN>", r.stdout)
        self.assertIn("child: 12", r.stdout)
        self.assertNotIn("s3cr3t-token", r.stdout.replace("<TOKEN>", "").replace("after: ", ""))
        self.assertNotIn("s3cr3t-token", r.stderr)

    def test_json_secret(self):
        r = self.run_snippet("echo '{\"token\": \"s3cr3t-token\"}';")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("GitHub gate token: configured", r.stdout)
        self.assertIn("after: <TOKEN>", r.stdout)

    def test_json_without_token_is_unauthenticated(self):
        r = self.run_snippet("echo '{\"other\": \"x\"}';")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("GitHub gate token: unauthenticated", r.stdout)
        self.assertIn("after: <unset>", r.stdout)

    def test_access_denied_or_missing_continues_unauthenticated(self):
        for body in ("echo AccessDeniedException >&2; return 254;",
                     "echo ResourceNotFoundException >&2; return 254;",
                     "echo None;", "echo;"):
            r = self.run_snippet(body)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertIn("GitHub gate token: unauthenticated", r.stdout)
            self.assertIn("after: <unset>", r.stdout)

    def test_secret_lookup_uses_expected_id_and_no_trace_or_url(self):
        spec = self.template()["Resources"]["ReleaseProject"]["Properties"]["Source"]["BuildSpec"]
        self.assertIn("--secret-id " + self.SECRET_ID + " ", spec)
        self.assertNotIn("set -x", spec)
        self.assertNotIn("set -euxo", spec)
        self.assertNotIn("echo \"$gh_secret\"", spec)
        clone = [l for l in spec.splitlines() if "git clone" in l]
        self.assertTrue(clone)
        for line in clone:
            self.assertNotIn("WECARE_GITHUB_ACTIONS_READ_TOKEN", line)
            self.assertNotIn("@github.com", line)

    def test_iam_statement_is_scoped_to_one_secret_and_one_action(self):
        policies = self.template()["Resources"]["ReleaseRole"]["Properties"]["Policies"]
        statements = [s for p in policies if p["PolicyName"] == "release"
                      for s in p["PolicyDocument"]["Statement"]]
        match = [s for s in statements if s.get("Sid") == "GithubGateTokenRead"]
        self.assertEqual(len(match), 1)
        self.assertEqual(match[0]["Effect"], "Allow")
        self.assertEqual(match[0]["Action"], "secretsmanager:GetSecretValue")
        self.assertEqual(match[0]["Resource"],
                         "arn:aws:secretsmanager:us-east-1:775261844268:secret:wecare/github/actions-read-*")
        self.assertNotIn("Condition", match[0])
        self.assertFalse([s for s in statements if "kms:Decrypt" in json.dumps(s.get("Action"))
                          and "secretsmanager" in json.dumps(s.get("Resource"))])


if __name__ == "__main__":
    unittest.main()
