#!/usr/bin/env python3
"""Provider-free verification of exact shared-role network-guard scope."""
import copy
import unittest
from deploy_site_language import role_policy, ROLE_NAME, ROLE_ARN, GOOGLE_SECRET_NAME
from shared_role_secret_guard import (
    ACCOUNT, REGION, guard_document, network_guard_statement, network_guard_ok,
    NETWORK_MUTATION_ACTIONS, audit_guard_statement, audit_guard_ok,
)


class NetworkGuardContract(unittest.TestCase):
    def test_audit_prefix_guard_preserves_exact_scope(self):
        statement = audit_guard_statement()
        self.assertEqual(statement["Effect"], "Deny")
        self.assertEqual(statement["Resource"],
                         "arn:aws:s3:::wecare-digital-get/secure/d/internal/audit/cloudtrail/*")
        self.assertEqual(set(statement["Action"]),
                         {"s3:GetObject*", "s3:PutObject*", "s3:DeleteObject*"})
        document = guard_document()
        self.assertFalse(audit_guard_ok(document))
        document["Statement"].append(statement)
        self.assertTrue(audit_guard_ok(document))
        wrong = copy.deepcopy(document)
        wrong["Statement"][-1]["Resource"] = "arn:aws:s3:::wecare-digital-get/*"
        self.assertFalse(audit_guard_ok(wrong))

    def test_site_language_isolated_role_policy(self):
        secret = f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:{GOOGLE_SECRET_NAME}-fixture"
        key = f"arn:aws:kms:{REGION}:{ACCOUNT}:key/fixture"
        self.assertEqual(ROLE_NAME, "wecare-site-language-scoped-role")
        self.assertTrue(ROLE_ARN.endswith("/" + ROLE_NAME))
        statements = role_policy(secret, key)["Statement"]
        actions = set()
        for statement in statements:
            entries = statement["Action"]
            actions.update(entries if isinstance(entries, list) else [entries])
            if statement["Resource"] == "*":
                self.assertTrue(all(x.startswith(("translate:", "comprehend:")) for x in entries))
        self.assertEqual(actions, {"translate:ListLanguages", "translate:TranslateText",
                                  "comprehend:DetectDominantLanguage", "dynamodb:GetItem",
                                  "dynamodb:PutItem", "dynamodb:UpdateItem", "secretsmanager:GetSecretValue",
                                  "kms:Decrypt", "logs:CreateLogGroup", "logs:CreateLogStream",
                                  "logs:PutLogEvents"})
        self.assertEqual(next(s for s in statements if s["Action"] == "secretsmanager:GetSecretValue")["Resource"], secret)
        decrypt = next(s for s in statements if s["Action"] == "kms:Decrypt")
        self.assertEqual(decrypt["Resource"], key)
        self.assertEqual(decrypt["Condition"]["StringEquals"]["kms:EncryptionContext:SecretARN"], secret)
        self.assertEqual(decrypt["Condition"]["StringEquals"]["kms:ViaService"], f"secretsmanager.{REGION}.amazonaws.com")
        with self.assertRaises(ValueError):
            role_policy(secret + "*", key)

    def test_scope_and_secret_guard_preserved(self):
        a = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:fixture-a"
        b = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:fixture-b"
        statement = network_guard_statement([b, a, a])
        self.assertEqual(statement["Condition"]["ArnEquals"]["lambda:SourceFunctionArn"], [a, b])
        self.assertEqual(statement["Action"], list(NETWORK_MUTATION_ACTIONS))
        self.assertEqual(statement["Effect"], "Deny")
        document = guard_document()
        document["Statement"].append(statement)
        self.assertTrue(network_guard_ok(document, [a, b]))
        self.assertFalse(network_guard_ok(document, [a]))
        altered = copy.deepcopy(document)
        altered["Statement"].pop(0)
        self.assertFalse(network_guard_ok(altered, [a, b]))

    def test_rejects_wildcard_qualified_or_foreign_source(self):
        prefix = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:"
        for arn in [prefix + "*", prefix + "fixture:live",
                    "arn:aws:lambda:us-east-1:123456789012:function:fixture"]:
            with self.subTest(arn=arn), self.assertRaises(ValueError):
                network_guard_statement([arn])


if __name__ == "__main__":
    unittest.main()
