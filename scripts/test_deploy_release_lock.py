"""Offline tests for the deploy_all_lambdas release lock; boto3 is mocked."""
import importlib.util
import os
from pathlib import Path
import unittest
from unittest.mock import MagicMock, patch

SOURCE = Path(__file__).resolve().parent / "deploy_all_lambdas.py"
spec = importlib.util.spec_from_file_location("deploy_all_lambdas_lock", SOURCE)
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


def client(statuses=None, error=None):
    cb = MagicMock()
    if error:
        cb.list_builds_for_project.side_effect = error
    else:
        ids = [f"p:{i}" for i in range(len(statuses or []))]
        cb.list_builds_for_project.return_value = {"ids": ids}
        cb.batch_get_builds.return_value = {"builds": [
            {"id": i, "buildStatus": s} for i, s in zip(ids, statuses or [])]}
    return cb


class ReleaseLockTests(unittest.TestCase):
    def setUp(self):
        patcher = patch.dict(os.environ)
        patcher.start()
        self.addCleanup(patcher.stop)
        os.environ.pop("CODEBUILD_BUILD_ID", None)

    def test_idle_project_allows_run(self):
        cb = client(["SUCCEEDED", "FAILED"])
        self.assertIsNone(deploy.release_lock_problem(False, cb))
        cb.list_builds_for_project.assert_called_once_with(
            projectName="wecare-release-automation", sortOrder="DESCENDING")

    def test_no_builds_allows_run(self):
        self.assertIsNone(deploy.release_lock_problem(False, client([])))

    def test_running_build_refuses(self):
        problem = deploy.release_lock_problem(False, client(["IN_PROGRESS", "SUCCEEDED"]))
        self.assertIn("REFUSING", problem)
        self.assertIn("p:0", problem)

    def test_status_error_refuses(self):
        problem = deploy.release_lock_problem(False, client(error=RuntimeError("denied")))
        self.assertIn("REFUSING", problem)
        self.assertIn("denied", problem)

    def test_dry_run_only_warns(self):
        self.assertIsNone(deploy.release_lock_problem(True, client(["IN_PROGRESS"])))
        self.assertIsNone(deploy.release_lock_problem(True, client(error=RuntimeError("x"))))

    def test_release_build_is_exempt(self):
        os.environ["CODEBUILD_BUILD_ID"] = "wecare-release-automation:abc"
        cb = client(["IN_PROGRESS"])
        self.assertIsNone(deploy.release_lock_problem(False, cb))
        cb.list_builds_for_project.assert_not_called()

    def test_only_read_calls_used(self):
        cb = client(["IN_PROGRESS"])
        deploy.release_lock_problem(False, cb)
        called = {c[0] for c in cb.method_calls}
        self.assertEqual(called, {"list_builds_for_project", "batch_get_builds"})

    def test_main_refuses_before_any_work(self):
        with patch.object(deploy, "release_lock_problem", return_value="REFUSING: busy"), \
             patch.object(deploy, "uncommitted_sources") as dirty, \
             patch("sys.argv", ["deploy_all_lambdas.py"]):
            self.assertEqual(deploy.main(), 1)
            dirty.assert_not_called()


class PaymentDryRunParityTests(unittest.TestCase):
    def test_rolled_back_live_alias_is_stale_even_when_latest_matches(self):
        lam = MagicMock()
        lam.get_function_configuration.return_value = {"Version": "533", "CodeSha256": "old"}
        self.assertFalse(deploy.dry_run_package_matches(lam, "wecare-whatsapp-business-api", "new", "new"))
        lam.get_function_configuration.assert_called_once_with(FunctionName="wecare-whatsapp-business-api", Qualifier="live")

    def test_matching_live_and_latest_is_current(self):
        lam = MagicMock()
        lam.get_function_configuration.return_value = {"Version": "534", "CodeSha256": "new"}
        self.assertTrue(deploy.dry_run_package_matches(lam, "wecare-whatsapp-business-api", "new", "new"))

    def test_payment_alias_unverifiable_fails_closed(self):
        lam = MagicMock()
        lam.get_function_configuration.return_value = {"Version": "$LATEST", "CodeSha256": "new"}
        with self.assertRaises(RuntimeError):
            deploy.dry_run_package_matches(lam, "wecare-whatsapp-business-api", "new", "new")

    def test_non_payment_dry_run_behavior_unchanged(self):
        lam = MagicMock()
        self.assertTrue(deploy.dry_run_package_matches(lam, "wecare-inbound-whatsapp", "new", "new"))
        lam.get_function_configuration.assert_not_called()


if __name__ == "__main__":
    unittest.main()
