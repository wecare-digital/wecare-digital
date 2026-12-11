#!/usr/bin/env python3
"""Offline provisioning tests: no AWS API call or credential lookup."""
import json
import unittest
from unittest.mock import Mock, patch
from botocore.exceptions import ClientError
import provision_cognito_custom_message as p

ARN = "arn:aws:iam::123456789012:role/" + p.ROLE_NAME
GROUP = "arn:aws:logs:us-east-1:123456789012:log-group:/aws/lambda/" + p.FUNCTION_NAME

class LogPolicyTest(unittest.TestCase):
    def test_scope(self):
        self.assertEqual(p.scoped_log_policy(ARN), {
            "Version": "2012-10-17", "Statement": [
                {"Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": GROUP},
                {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": GROUP + ":*"},
            ]})
        for arn in ("bad", ARN.replace("123456789012", "*"), ARN.replace(p.ROLE_NAME, "wrong")):
            with self.assertRaises(ValueError):
                p.scoped_log_policy(arn)

    def client(self, attached, inline):
        c = Mock()
        c.get_role.return_value = {"Role": {"Arn": ARN}}
        c.list_attached_role_policies.return_value = {"AttachedPolicies": [{"PolicyArn": a} for a in attached]}
        c.list_role_policies.return_value = {"PolicyNames": inline}
        return c

    def test_create_scoped(self):
        c = self.client([], [])
        c.get_role.side_effect = ClientError({"Error": {"Code": "NoSuchEntity"}}, "GetRole")
        c.create_role.return_value = {"Role": {"Arn": ARN}}
        with patch.object(p, "iam", return_value=c):
            self.assertIn("would create", p.ensure_role(True))
            c.create_role.assert_not_called()
            self.assertIn("created", p.ensure_role(False))
            self.assertEqual(json.loads(c.put_role_policy.call_args.kwargs["PolicyDocument"]), p.scoped_log_policy(ARN))
            c.attach_role_policy.assert_not_called()

    def test_existing_legacy_preserved(self):
        c = self.client([p.LEGACY_LOG_POLICY_ARN], [])
        with patch.object(p, "iam", return_value=c):
            self.assertIn("legacy", p.ensure_role(False))
        c.put_role_policy.assert_not_called()
        c.detach_role_policy.assert_not_called()

    def test_existing_scoped_and_fail_closed(self):
        c = self.client([], [p.LOG_POLICY_NAME])
        c.get_role_policy.return_value = {"PolicyDocument": p.scoped_log_policy(ARN)}
        with patch.object(p, "iam", return_value=c):
            self.assertEqual(p.role_logging_mode(ARN), "scoped")
            c.get_role_policy.return_value = {"PolicyDocument": {"Statement": []}}
            with self.assertRaises(ValueError):
                p.role_logging_mode(ARN)
        c = self.client([p.LEGACY_LOG_POLICY_ARN], ["unexpected"])
        with patch.object(p, "iam", return_value=c):
            with self.assertRaises(ValueError):
                p.ensure_role(False)
        c.put_role_policy.assert_not_called()

    def test_replacement_role_scoped_only(self):
        new_arn = ARN.replace(p.ROLE_NAME, p.SCOPED_ROLE_NAME)
        self.assertEqual(p.scoped_log_policy(new_arn), p.scoped_log_policy(ARN))
        c = self.client([], [p.LOG_POLICY_NAME])
        c.get_role_policy.return_value = {"PolicyDocument": p.scoped_log_policy(new_arn)}
        with patch.object(p, "iam", return_value=c):
            self.assertEqual(p.role_logging_mode(new_arn), "scoped")
            c.list_attached_role_policies.assert_called_once_with(RoleName=p.SCOPED_ROLE_NAME)
            c.list_role_policies.assert_called_once_with(RoleName=p.SCOPED_ROLE_NAME)
            c.get_role_policy.assert_called_once_with(RoleName=p.SCOPED_ROLE_NAME, PolicyName=p.LOG_POLICY_NAME)
        c = self.client([p.LEGACY_LOG_POLICY_ARN], [])
        with patch.object(p, "iam", return_value=c):
            with self.assertRaises(ValueError):
                p.role_logging_mode(new_arn)

    def test_mfa_preflight_fails_before_any_provisioning_write(self):
        mfa = {"MfaConfiguration": "OPTIONAL",
               "SoftwareTokenMfaConfiguration": {"Enabled": True},
               "SmsMfaConfiguration": {"SmsAuthenticationMessage": "code"}}
        client = Mock()
        client.describe_user_pool.return_value = {"UserPool": {"EmailConfiguration": {"EmailSendingAccount": "DEVELOPER"}}}
        client.get_user_pool_mfa_config.return_value = mfa
        with patch.object(p, "cognito", return_value=client), patch.object(p, "ensure_role") as mutate:
            self.assertEqual(p.main([]), 1)
            self.assertEqual(p.main(["--dry-run"]), 1)
            mutate.assert_not_called()
            client.update_user_pool.assert_not_called()
            client.set_user_pool_mfa_config.assert_not_called()
            self.assertIn("EmailMfaConfiguration", p.provisioning_preflight()[0])
            mfa["EmailMfaConfiguration"] = {"Subject": "Code", "Message": "Code {####}"}
            self.assertEqual(p.provisioning_preflight(), [])

if __name__ == "__main__":
    unittest.main()
