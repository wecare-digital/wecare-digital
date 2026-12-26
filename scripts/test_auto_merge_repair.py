#!/usr/bin/env python3
"""Tests for scripts/auto_merge_repair.py using throwaway git repositories; no network."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import auto_merge_repair as r


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


class DecideTest(unittest.TestCase):
    def test_no_conflicts(self):
        self.assertEqual(r.decide(1, [], [])["action"], "none")

    def test_ordinary_files_repair(self):
        d = r.decide(1, ["src/components/Foo.tsx", "docs/a.md"], [])
        self.assertEqual(d["action"], "repair")

    def test_protected_paths_escalate(self):
        for f in ["amplify/functions/ecommerce/checkout/handler.py", "src/lib/paymentState.ts",
                  ".github/workflows/ci.yml", "package-lock.json", "scripts/check_ci_minimal.cjs",
                  "src/lib/razorpayWebhook.ts", "src/pages/checkout/status.tsx", "amplify.jsonc", "scripts/gen3_build.sh"]:
            self.assertEqual(r.decide(1, [f], [])["action"], "escalate", f)

    def test_attempt_budget_is_per_fingerprint(self):
        files = ["src/a.ts"]
        fp = r.fingerprint(7, files)
        marks = [{"body": f"x {r.MARKER}{fp} attempt=1-->", "authorAssociation": "OWNER"}] * 3
        self.assertEqual(r.decide(7, files, marks)["action"], "escalate")
        self.assertEqual(r.decide(7, files, marks[:2])["action"], "repair")
        other = [{"body": f"x {r.MARKER}{r.fingerprint(7, ['src/b.ts'])} attempt=1-->", "authorAssociation": "OWNER"}] * 3
        self.assertEqual(r.decide(7, files, other)["action"], "repair")

    def test_fingerprint_ignores_order_but_not_pr(self):
        self.assertEqual(r.fingerprint(1, ["b", "a"]), r.fingerprint(1, ["a", "b"]))
        self.assertNotEqual(r.fingerprint(1, ["a"]), r.fingerprint(2, ["a"]))


class ResetAndPathsTest(unittest.TestCase):
    def test_more_protected_paths(self):
        for f in ["amplify/functions/payouts/handler.py", "src/lib/refundPolicy.ts", "src/components/WhatsAppInbox.tsx",
                  "ops/runbook.py", "lambda/x.py", "docs/runbooks/ONCALL-RELEASE-RUNBOOK.md", "template.yaml",
                  "src/lib/messaging.ts", "scripts/deploy_stack.py"]:
            self.assertEqual(r.decide(1, [f], [])["action"], "escalate", f)
        for f in ["src/components/Footer.tsx", "docs/continuity/CANARY-REPAIR.md", "src/pages/shop/index.tsx"]:
            self.assertEqual(r.decide(1, [f], [])["action"], "repair", f)

    def test_supply_chain_security_and_infra_paths_escalate(self):
        for f in ["CODEOWNERS", "Dockerfile", "docker/Dockerfile.build", "buildspec.yml", "pnpm-lock.yaml", "yarn.lock",
                  ".npmrc", ".husky/pre-commit", ".kiro/hooks/a.json", ".kiro/settings/mcp.json", "pyproject.toml",
                  "next.config.js", "public/_headers", "scripts/athena_guard.py", "config/workgroup.json"]:
            self.assertEqual(r.decide(1, [f], [])["action"], "escalate", f)
        for f in ["src/components/Hero.tsx", "docs/continuity/NOTE.md", "public/images/a.svg"]:
            self.assertEqual(r.decide(1, [f], [])["action"], "repair", f)

    def test_escalation_wins_over_a_clean_attempt_budget_and_mixed_sets(self):
        d = r.decide(2, ["src/components/Hero.tsx", "src/lib/paymentState.ts"], [])
        self.assertEqual(d["action"], "escalate")
        self.assertIn("src/lib/paymentState.ts", d["reason"])
        self.assertNotIn("Hero", d["reason"])

    def test_trusted_reset_restores_budget(self):
        files = ["src/a.ts"]
        fp = r.fingerprint(3, files)
        att = {"body": f"{r.MARKER}{fp} attempt=1-->", "authorAssociation": "OWNER"}
        reset = {"body": "/auto-repair-reset", "authorAssociation": "OWNER"}
        self.assertEqual(r.decide(3, files, [att, att, att])["action"], "escalate")
        self.assertEqual(r.decide(3, files, [att, att, att, reset])["action"], "repair")
        self.assertEqual(r.decide(3, files, [att, att, att, reset])["attempts"], 0)
        self.assertEqual(r.decide(3, files, [att, att, att, reset, att, att, att])["action"], "escalate")

    def test_untrusted_reset_is_ignored(self):
        files = ["src/a.ts"]
        fp = r.fingerprint(3, files)
        att = {"body": f"{r.MARKER}{fp} attempt=1-->", "authorAssociation": "OWNER"}
        fake = {"body": "/auto-repair-reset", "authorAssociation": "NONE"}
        self.assertEqual(r.decide(3, files, [att, att, att, fake])["action"], "escalate")

    def test_escalation_comment_is_once_per_reset_window(self):
        fp = r.fingerprint(3, ["package.json"])
        esc = {"body": f"x <!-- auto-escalated:{fp} -->", "authorAssociation": "OWNER"}
        reset = {"body": "/auto-repair-reset", "authorAssociation": "MEMBER"}
        self.assertTrue(r.decide(3, ["package.json"], [esc])["escalated"])
        self.assertFalse(r.decide(3, ["package.json"], [esc, reset])["escalated"])


    def test_untrusted_markers_cannot_exhaust_or_suppress(self):
        files = ["src/a.ts"]
        fp = r.fingerprint(3, files)
        forged = {"body": f"{r.MARKER}{fp} attempt=1-->", "authorAssociation": "NONE"}
        self.assertEqual(r.decide(3, files, [forged] * 5)["action"], "repair")
        self.assertEqual(r.decide(3, files, [forged] * 5)["attempts"], 0)
        efp = r.fingerprint(3, ["package.json"])
        fake_esc = {"body": f"<!-- auto-escalated:{efp} -->", "authorAssociation": "CONTRIBUTOR"}
        self.assertFalse(r.decide(3, ["package.json"], [fake_esc])["escalated"])
        self.assertEqual(r.decide(3, files, [f"{r.MARKER}{fp} attempt=1-->"] * 3)["action"], "repair")


class StageTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = os.getcwd()
        self.src = os.path.join(self.tmp.name, "src")
        self.wt = os.path.join(self.tmp.name, "wt")
        os.makedirs(os.path.join(self.src, "d"))
        os.makedirs(os.path.join(self.wt, "d"))
        open(os.path.join(self.wt, "d", "a.txt"), "w").write("conflicted\n")
        open(os.path.join(self.src, "d", "a.txt"), "w").write("resolved\n")
        os.chdir(self.wt)

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def test_exact_set_is_copied(self):
        self.assertEqual(r.stage(["d/a.txt"], self.src), [])
        self.assertEqual(open("d/a.txt").read(), "resolved\n")

    def test_extra_file_is_refused_and_nothing_copied(self):
        open(os.path.join(self.src, ".git_hooks_pre-commit"), "w").write("x\n")
        self.assertTrue(any("outside the conflict set" in p for p in r.stage(["d/a.txt"], self.src)))
        self.assertEqual(open("d/a.txt").read(), "conflicted\n")

    def test_symlink_is_refused(self):
        os.remove(os.path.join(self.src, "d", "a.txt"))
        os.symlink("/etc/passwd", os.path.join(self.src, "d", "a.txt"))
        self.assertTrue(any("symlink" in p for p in r.stage(["d/a.txt"], self.src)))

    def test_missing_and_unsafe_paths(self):
        self.assertTrue(any("missing" in p for p in r.stage(["d/a.txt", "d/b.txt"], self.src)))
        for bad in ["../x", "/etc/x", ".git/config"]:
            self.assertTrue(r.stage([bad], self.src), bad)


class VerifyTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = self.tmp.name
        self.old = os.getcwd()
        git(self.d, "init", "-q", "-b", "main")
        git(self.d, "config", "user.email", "t@t")
        git(self.d, "config", "user.name", "t")
        open(os.path.join(self.d, "a.txt"), "w").write("base\n")
        open(os.path.join(self.d, "b.txt"), "w").write("keep\n")
        git(self.d, "add", ".")
        git(self.d, "commit", "-qm", "base")
        git(self.d, "checkout", "-qb", "pr")
        open(os.path.join(self.d, "a.txt"), "w").write("pr side\n")
        git(self.d, "commit", "-qam", "pr")
        git(self.d, "checkout", "-q", "main")
        open(os.path.join(self.d, "a.txt"), "w").write("main side\n")
        git(self.d, "commit", "-qam", "main")
        git(self.d, "checkout", "-q", "pr")
        subprocess.run(["git", "merge", "--no-commit", "main"], cwd=self.d, capture_output=True)
        os.chdir(self.d)

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def test_conflict_is_detected_and_markers_fail(self):
        self.assertEqual(r.unmerged(), ["a.txt"])
        self.assertTrue(any("conflict markers" in p for p in r.verify(["a.txt"])))

    def test_clean_resolution_passes(self):
        open("a.txt", "w").write("pr side and main side\n")
        self.assertEqual(r.verify(["a.txt"]), [])

    def test_edit_outside_conflict_set_fails(self):
        open("a.txt", "w").write("resolved\n")
        open("b.txt", "w").write("tampered\n")
        self.assertTrue(any("b.txt" in p for p in r.verify(["a.txt"])))

    def test_new_untracked_file_fails(self):
        open("a.txt", "w").write("resolved\n")
        open("evil.sh", "w").write("x\n")
        self.assertTrue(any("evil.sh" in p for p in r.verify(["a.txt"])))


    def test_setext_underline_in_resolved_markdown_passes(self):
        open("a.txt", "w").write("Title\n=======\n\nbody\n")
        self.assertEqual(r.verify(["a.txt"]), [])

    def test_leftover_markers_still_fail(self):
        for text in ("<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> main\n", "a\n<<<<<<< HEAD\nx\n", "x\n>>>>>>> main\n"):
            open("a.txt", "w").write(text)
            self.assertTrue(any("conflict markers" in p for p in r.verify(["a.txt"])), text)


class GuardSelfProtectTest(unittest.TestCase):
    def test_guard_files_escalate(self):
        for f in ("scripts/auto_merge_repair.py", "scripts/test_auto_merge_repair.py"):
            self.assertTrue(r.ESCALATE.search(f), f)

    def test_merge_policy_regex_lists_guard_files(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        text = open(os.path.join(root, ".github", "workflows", "auto-merge.yml"), encoding="utf-8").read()
        self.assertIn("auto_merge_repair\\.py", text)
        self.assertIn("test_auto_merge_repair\\.py", text)

    def test_release_and_infra_paths_are_manual_merge(self):
        import re
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        text = open(os.path.join(root, ".github", "workflows", "auto-merge.yml"), encoding="utf-8").read()
        m = re.search(r"grep -Eq '([^']+)' /tmp/files\.txt", text)
        self.assertIsNotNone(m)
        policy = re.compile(m.group(1))
        for f in (".github/workflows/ci.yml", "amplify/infra/release-automation.json",
                  "amplify/infra/release-automation-trigger.py", "amplify.jsonc", "scripts/gen3_build.sh", "buildspec.yml",
                  "amplify/infra/buildspec-release.yml", "scripts/auto_release.py",
                  "scripts/require_release_ci.py", "scripts/checkout_release_check.py",
                  "scripts/deploy_all_lambdas.py", "scripts/post_deploy_health.py",
                  "scripts/commerce_release_audit.py", "scripts/check_release_contracts.py",
                  "scripts/check_payflow_release_safety.cjs", "scripts/ship_release.sh"):
            self.assertTrue(policy.search(f), f)
        for f in ("src/app/page.tsx", "docs/notes.md", "scripts/test_pr_lint_cap.py",
                  "amplify/functions/foo/handler.ts", "amplify/backend.ts", "docs/buildspec-notes.md"):
            self.assertFalse(policy.search(f), f)


class UnicodePathTest(unittest.TestCase):
    """git quotes non-ASCII paths in plain --name-only output; the guard must see the real names."""
    def test_non_ascii_and_spaced_conflict_paths_are_real_names(self):
        with tempfile.TemporaryDirectory() as d:
            git(d, "init", "-q", "-b", "main")
            git(d, "config", "user.email", "t@t")
            git(d, "config", "user.name", "t")
            names = ["docs/caf\u00e9.md", "docs/my file.md"]
            def write(text):
                for n in names:
                    os.makedirs(os.path.dirname(os.path.join(d, n)), exist_ok=True)
                    open(os.path.join(d, n), "w", encoding="utf-8").write(text)
            write("base\n")
            git(d, "add", "."); git(d, "commit", "-qm", "base")
            git(d, "checkout", "-qb", "pr"); write("pr\n"); git(d, "commit", "-qam", "pr")
            git(d, "checkout", "-q", "main"); write("main\n"); git(d, "commit", "-qam", "main")
            git(d, "checkout", "-q", "pr")
            subprocess.run(["git", "merge", "--no-commit", "main"], cwd=d, capture_output=True)
            old = os.getcwd()
            os.chdir(d)
            try:
                self.assertEqual(sorted(r.unmerged()), sorted(names))
                self.assertTrue(all("conflict markers" in p for p in r.verify(names)))
                write("merged\n")
                self.assertEqual(r.verify(names), [])
            finally:
                os.chdir(old)
class WorkflowShapeTest(unittest.TestCase):
    """Regression guards on auto-merge.yml text (no YAML parser in stdlib)."""
    def setUp(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        workflows = os.path.join(root, ".github", "workflows")
        with open(os.path.join(workflows, "auto-merge.yml"), encoding="utf-8") as file:
            self.merge_workflow = file.read()
        with open(os.path.join(workflows, "auto-merge-repair.yml"), encoding="utf-8") as file:
            self.repair_workflow = file.read()
        self.text = self.merge_workflow + self.repair_workflow
    def test_candidate_list_is_not_capped(self):
        # A cap on planned PRs lets permanently escalated PRs starve eligible ones behind them.
        self.assertNotIn(".[:20]", self.text)
    def test_attempt_marker_failure_skips_to_next_candidate(self):
        self.assertIn("attempt marker not written", self.text)
    def test_push_is_never_forced(self):
        pushes = [l for l in self.text.splitlines() if " push " in l and "git" in l and not l.lstrip().startswith("#")]
        self.assertEqual(len(pushes), 1)
        for bad in ("--force", " -f ", "+HEAD", "--mirror", "--delete"):
            self.assertNotIn(bad, pushes[0])
    def test_ci_tests_current_merge_without_restarts(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        ci = open(os.path.join(root, ".github", "workflows", "ci.yml"), encoding="utf-8").read()
        self.assertIn('test "$(git rev-parse HEAD^2)" = "$HEAD_SHA"', ci)
        self.assertIn('TESTED_BASE=$(git rev-parse HEAD^1)', ci)
        self.assertNotIn("base moved", ci)
        self.assertNotIn("gh pr reopen", self.text)
        self.assertNotIn("update-branch", self.text)
        self.assertIn('test "$(git rev-parse HEAD^2)" = "$BASE"', self.text)
        self.assertNotIn("continue-on-error", ci)
    def test_merges_exact_head_without_waiting_for_ci(self):
        self.assertIn("types: [requested, completed]", self.merge_workflow)
        self.assertNotIn("actions/checkout", self.merge_workflow)
        self.assertIn(' --match-head-commit "$head"', self.merge_workflow)
        self.assertNotIn('commits/$head/check-runs', self.merge_workflow)
        self.assertNotIn("gh pr ready", self.merge_workflow)
        self.assertNotIn("--admin", self.merge_workflow)
        self.assertNotIn("workflow_run:", self.repair_workflow)
        self.assertNotIn("needs.repair.outputs.head", self.merge_workflow)

    def test_payment_and_sign_in_paths_are_owner_merges(self):
        import re
        m = re.findall(r"grep -Eq '([^']+)' /tmp/files\.txt", self.merge_workflow)
        self.assertEqual(len(m), 2)
        policy = re.compile(m[1])
        for f in ("amplify/functions/payments/razorpay-webhook/handler.py",
                  "amplify/functions/auth/customer-web-auth/handler.py",
                  "amplify/functions/ecommerce/checkout/handler.py",
                  "amplify/functions/shared/lambda_utils/ecommerce/express_policy.py",
                  "amplify/functions/shared/lambda_utils/customer_session_store.py",
                  "amplify/functions/shared/lambda_utils/otp_challenge.py",
                  "src/pages/auth.tsx", "src/pages/checkout/index.tsx", "src/components/cart/CartPage.tsx",
                  "src/lib/razorpayCheckout.ts", "src/lib/customerAuth.ts", "src/config/productCheckout.ts"):
            self.assertTrue(policy.search(f), f)
        for f in ("src/pages/shop.tsx", "src/components/public/HomeHero.tsx", "docs/notes.md",
                  "amplify/functions/messaging/inbound-whatsapp/handler.py"):
            self.assertFalse(policy.search(f), f)

class RepairHarnessTest(unittest.TestCase):
    """End to end harness: a temporary bare repository as origin, real merge conflicts, the real guard CLI.

    STUB AGENT, NOT LIVE KIRO EVIDENCE. stub_agent() stands in for `kiro-cli chat` only to exercise the
    orchestration around it (plan, stage, verify, commit, plain push). No GitHub or deployment credential
    is used or needed; the guard CLI is run with a scrubbed environment."""
    GUARD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "auto_merge_repair.py")

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.tmp.name
        self.origin = os.path.join(t, "origin.git")
        git(t, "init", "-q", "--bare", "-b", "wecare.digital", self.origin)
        self.work = os.path.join(t, "work")
        git(t, "clone", "-q", self.origin, self.work)
        for k, v in (("user.email", "t@t"), ("user.name", "t")):
            git(self.work, "config", k, v)
        self.write(self.work, "docs/a.md", "base\n")
        self.write(self.work, "src/lib/paymentState.ts", "base\n")
        self.write(self.work, "keep.txt", "keep\n")
        git(self.work, "add", "."); git(self.work, "commit", "-qm", "base"); git(self.work, "push", "-q", "origin", "wecare.digital")
        git(self.work, "checkout", "-qb", "feature")
        self.write(self.work, "docs/a.md", "pr side\n")
        self.write(self.work, "src/lib/paymentState.ts", "pr side\n")
        git(self.work, "commit", "-qam", "pr"); git(self.work, "push", "-q", "origin", "feature")
        self.head = git(self.work, "rev-parse", "HEAD").strip()
        git(self.work, "checkout", "-q", "wecare.digital")
        self.write(self.work, "docs/a.md", "main side\n")
        self.write(self.work, "src/lib/paymentState.ts", "main side\n")
        git(self.work, "commit", "-qam", "main"); git(self.work, "push", "-q", "origin", "wecare.digital")
        self.base = git(self.work, "rev-parse", "HEAD").strip()
        git(self.work, "checkout", "-q", "--detach", self.head)

    def tearDown(self):
        self.tmp.cleanup()

    @staticmethod
    def write(root, rel, text):
        full = os.path.join(root, rel)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as fh:
            fh.write(text)

    def guard(self, *args, cwd=None):
        env = {"PATH": os.environ["PATH"], "HOME": self.tmp.name, "AUTOMERGE_TOKEN": "SENTINEL-NOT-A-SECRET"}
        return subprocess.run([sys.executable, self.GUARD, *args], cwd=cwd or self.work, env=env, capture_output=True, text=True)

    def trial_merge(self, cwd=None):
        subprocess.run(["git", "merge", "--no-commit", "--no-ff", self.base], cwd=cwd or self.work, capture_output=True)

    def plan(self, comments=None, pr=9):
        cj = os.path.join(self.tmp.name, "comments.json")
        with open(cj, "w") as fh:
            json.dump(comments or [], fh)
        res = self.guard("plan", "--pr", str(pr), "--comments", cj)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertNotIn("SENTINEL", res.stdout + res.stderr)
        return json.loads(res.stdout)

    def stub_agent(self, files, text="merged\n", extra=None):
        out = os.path.join(self.tmp.name, "resolved")
        shutil.rmtree(out, ignore_errors=True)
        for f in files:
            self.write(out, f, text)
        for f in extra or []:
            self.write(out, f, "extra\n")
        fj = os.path.join(self.tmp.name, "files.json")
        with open(fj, "w") as fh:
            json.dump(files, fh)
        return fj, out

    def test_detect_repair_and_plain_push(self):
        # Make the PR side identical to main for the protected file, so only docs/a.md conflicts.
        git(self.work, "checkout", "-q", "-B", "t", self.head)
        git(self.work, "rm", "-q", "-f", "src/lib/paymentState.ts"); git(self.work, "commit", "-qm", "drop")
        git(self.work, "checkout", "-q", self.base, "--", "src/lib/paymentState.ts"); git(self.work, "commit", "-qm", "same as main")
        head = git(self.work, "rev-parse", "HEAD").strip()
        self.trial_merge()
        plan = self.plan()
        self.assertEqual((plan["action"], plan["files"]), ("repair", ["docs/a.md"]))
        fj, out = self.stub_agent(plan["files"], "pr side and main side\n")
        self.assertEqual(self.guard("stage", "--files-json", fj, "--src", out).returncode, 0)
        self.assertEqual(self.guard("verify", "--files-json", fj).returncode, 0)
        git(self.work, "add", "--", "docs/a.md")
        git(self.work, "-c", "core.hooksPath=/dev/null", "commit", "--no-verify", "-qm", "repair")
        self.assertEqual(git(self.work, "rev-parse", "HEAD^1").strip(), head)
        self.assertEqual(git(self.work, "rev-parse", "HEAD^2").strip(), self.base)
        git(self.work, "push", "-q", "origin", "HEAD:refs/heads/feature")
        self.assertEqual(git(self.origin, "rev-parse", "feature").strip(), git(self.work, "rev-parse", "HEAD").strip())
        self.assertEqual(git(self.origin, "rev-parse", "wecare.digital").strip(), self.base)

    def test_protected_conflict_escalates_and_agent_is_not_run(self):
        self.trial_merge()
        plan = self.plan()
        self.assertEqual(sorted(plan["files"]), ["docs/a.md", "src/lib/paymentState.ts"])
        self.assertEqual(plan["action"], "escalate")
        self.assertIn("paymentState", plan["reason"])

    def test_retry_exhaustion_uses_durable_markers(self):
        fp = r.fingerprint(9, ["docs/a.md"])
        marks = [{"body": f"Auto-merge: attempt {i} {r.MARKER}{fp} attempt={i}-->", "authorAssociation": "OWNER"} for i in (1, 2, 3)]
        git(self.work, "checkout", "-q", "-B", "t", self.head)
        git(self.work, "checkout", "-q", self.base, "--", "src/lib/paymentState.ts"); git(self.work, "commit", "-qm", "same")
        self.trial_merge()
        self.assertEqual(self.plan(marks[:2])["action"], "repair")
        self.assertEqual(self.plan(marks)["action"], "escalate")
        self.assertEqual(self.plan(marks)["attempts"], 3)

    def test_agent_output_failures_are_rejected(self):
        self.trial_merge()
        files = ["docs/a.md", "src/lib/paymentState.ts"]
        # malformed: markers left in place
        fj, out = self.stub_agent(files, "<<<<<<< HEAD\na\n=======\nb\n>>>>>>> x\n")
        self.assertEqual(self.guard("stage", "--files-json", fj, "--src", out).returncode, 0)
        res = self.guard("verify", "--files-json", fj)
        self.assertEqual(res.returncode, 1)
        self.assertIn("conflict markers remain", res.stderr)
        # agent failure: produced nothing
        fj, out = self.stub_agent([])
        with open(fj, "w") as fh:
            json.dump(files, fh)
        res = self.guard("stage", "--files-json", fj, "--src", out)
        self.assertEqual(res.returncode, 1)
        self.assertIn("missing", res.stderr)
        # unrelated file in the artifact
        fj, out = self.stub_agent(files, extra=["keep.txt"])
        res = self.guard("stage", "--files-json", fj, "--src", out)
        self.assertEqual(res.returncode, 1)
        self.assertIn("outside the conflict set", res.stderr)
        # unrelated file edited in the worktree
        self.write(self.work, "keep.txt", "tampered\n")
        res = self.guard("verify", "--files-json", fj)
        self.assertIn("keep.txt", res.stderr)

    def test_timeout_fails_the_step_without_artifact(self):
        res = subprocess.run(["bash", "-c", "set -euo pipefail; timeout 1 sleep 5; echo reached"], capture_output=True, text=True)
        self.assertEqual(res.returncode, 124)
        self.assertNotIn("reached", res.stdout)

    def test_stale_head_and_concurrent_update_are_never_forced(self):
        other = os.path.join(self.tmp.name, "other")
        git(self.tmp.name, "clone", "-q", "-b", "feature", self.origin, other)
        for k, v in (("user.email", "t@t"), ("user.name", "t")):
            git(other, "config", k, v)
        self.write(other, "docs/b.md", "someone else\n")
        git(other, "add", "."); git(other, "commit", "-qm", "concurrent"); git(other, "push", "-q", "origin", "feature")
        concurrent = git(self.origin, "rev-parse", "feature").strip()
        self.trial_merge()
        self.write(self.work, "docs/a.md", "m\n"); self.write(self.work, "src/lib/paymentState.ts", "m\n")
        git(self.work, "add", "."); git(self.work, "commit", "-qm", "repair")
        res = subprocess.run(["git", "push", "origin", "HEAD:refs/heads/feature"], cwd=self.work, capture_output=True, text=True)
        self.assertNotEqual(res.returncode, 0)
        self.assertEqual(git(self.origin, "rev-parse", "feature").strip(), concurrent)

    def test_agent_job_never_holds_the_push_token(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        text = open(os.path.join(root, ".github", "workflows", "auto-merge-repair.yml"), encoding="utf-8").read()
        agent = text.split("  repair-agent:")[1].split("  repair-push:")[0]
        self.assertNotIn("AUTOMERGE_TOKEN", agent)
        self.assertNotIn("GITHUB_TOKEN", agent)
        self.assertIn("persist-credentials: false", agent)
        self.assertIn("timeout 20m kiro-cli", agent)
        push = text.split("  repair-push:")[1]
        self.assertIn("Auto-merge will pick up the updated branch.", push)


if __name__ == "__main__":
    unittest.main()
