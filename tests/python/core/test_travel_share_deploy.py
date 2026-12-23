"""Offline tests for scripts/deploy_travel_share.py: scoped IAM, flag handling, and a dry run that touches no AWS."""
import importlib.util
import io
import json
import os
import pathlib
import subprocess
import sys
import unittest
from contextlib import redirect_stdout
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("deploy_travel_share_under_test", ROOT / "scripts/deploy_travel_share.py")
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)


class DeployTravelShareTest(unittest.TestCase):
    def test_policy_is_scoped_to_named_resources_and_has_no_secrets_or_wildcards(self):
        statements = d.role_policy()["Statement"]
        for statement in statements:
            resources = statement["Resource"] if isinstance(statement["Resource"], list) else [statement["Resource"]]
            for resource in resources:
                self.assertNotEqual(resource, "*")
                self.assertTrue(resource.startswith("arn:aws:"))
        actions = {a for s in statements for a in ([s["Action"]] if isinstance(s["Action"], str) else s["Action"])}
        self.assertEqual(actions, {"logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents", "dynamodb:UpdateItem",
                                   "dynamodb:PutItem", "dynamodb:DeleteItem", "lambda:InvokeFunction"})
        invoke = next(s for s in statements if s["Action"] == "lambda:InvokeFunction")
        self.assertTrue(invoke["Resource"].endswith(":function:wecare-whatsapp-business-api:live"))
        counters = next(s for s in statements if s.get("Sid") == "DailyCapCounters")
        self.assertEqual(counters["Action"], "dynamodb:UpdateItem")

    def test_first_deploy_is_on_with_no_template_and_no_secret_values(self):
        env = d.desired_env(None, None)
        self.assertEqual((env["TRAVEL_SHARE_ENABLED"], env["TRAVEL_SHARE_TEMPLATE"]), ("true", ""))
        self.assertEqual((env["TRAVEL_SHARE_IP_DAILY_CAP"], env["TRAVEL_SHARE_PHONE_DAILY_CAP"],
                          env["TRAVEL_SHARE_GLOBAL_DAILY_CAP"]), ("3", "2", "300"))
        self.assertNotRegex(json.dumps(env).lower(), r"secret|token|password|key")

    def test_redeploy_keeps_live_flag_and_template(self):
        live = {"TRAVEL_SHARE_ENABLED": "true", "TRAVEL_SHARE_TEMPLATE": "owner_tpl"}
        env = d.desired_env(live, None)
        self.assertEqual((env["TRAVEL_SHARE_ENABLED"], env["TRAVEL_SHARE_TEMPLATE"]), ("true", "owner_tpl"))
        self.assertEqual(d.desired_env(live, False)["TRAVEL_SHARE_ENABLED"], "false")
        off = {"TRAVEL_SHARE_ENABLED": "false", "TRAVEL_SHARE_TEMPLATE": "owner_tpl"}
        self.assertEqual(d.desired_env(off, None)["TRAVEL_SHARE_ENABLED"], "false")  # never silently flips

    def test_enable_needs_a_template(self):
        with self.assertRaises(ValueError):
            d.desired_env(None, True)
        self.assertEqual(d.desired_env(None, True, "owner_tpl")["TRAVEL_SHARE_ENABLED"], "true")
        with self.assertRaises(ValueError):
            d.requested_enable(["--enable", "--disable"])

    def test_dry_run_makes_no_aws_call(self):
        script = ROOT / "scripts/deploy_travel_share.py"
        guard = ("import sys,types,runpy;m=types.ModuleType('boto3');"
                 "m.client=lambda *a,**k:(_ for _ in ()).throw(SystemExit('AWS CALL'));"
                 "sys.modules['boto3']=m;sys.argv=[%r,'--dry-run'];runpy.run_path(%r,run_name='__main__')" % (str(script), str(script)))
        result = subprocess.run([sys.executable, "-c", guard], cwd=ROOT, capture_output=True, text=True,
                                env={**os.environ, "AWS_ACCESS_KEY_ID": "", "TRAVEL_SHARE_TEMPLATE": ""})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("no AWS call is made", result.stdout)
        self.assertNotIn("AWS CALL", result.stdout + result.stderr)

    def test_dry_run_redacts_template_name(self):
        output = io.StringIO()
        with mock.patch.dict(os.environ, {"TRAVEL_SHARE_TEMPLATE": "private_template_name"}), redirect_stdout(output):
            d.print_plan(None)
        self.assertNotIn("private_template_name", output.getvalue())
        self.assertIn("TRAVEL_SHARE_TEMPLATE", output.getvalue())

    def test_rerun_does_not_re_enable_ttl_that_is_already_on(self):
        ddb = mock.MagicMock()
        ddb.describe_time_to_live.return_value = {"TimeToLiveDescription": {
            "TimeToLiveStatus": "ENABLED", "AttributeName": "expiresAt"}}
        with redirect_stdout(io.StringIO()):
            d.ensure_table(ddb)
        ddb.update_time_to_live.assert_not_called()
        ddb.describe_time_to_live.return_value = {"TimeToLiveDescription": {"TimeToLiveStatus": "DISABLED"}}
        with redirect_stdout(io.StringIO()):
            d.ensure_table(ddb)
        ddb.update_time_to_live.assert_called_once()

    def test_rollback_is_documented_in_the_script(self):
        text = (ROOT / "scripts/deploy_travel_share.py").read_text()
        for needle in ("--disable", "update-alias", "--dry-run", "rollback"):
            self.assertIn(needle, text)

    def test_package_holds_only_the_handler(self):
        import zipfile
        with mock.patch.object(d, "HANDLER", pathlib.Path("amplify/functions/core/travel-share/handler.py")):
            cwd = os.getcwd()
            os.chdir(ROOT)
            try:
                data = d.package()
            finally:
                os.chdir(cwd)
        self.assertEqual(zipfile.ZipFile(io.BytesIO(data)).namelist(), ["handler.py"])


if __name__ == "__main__":
    unittest.main()
