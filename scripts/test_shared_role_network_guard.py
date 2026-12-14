#!/usr/bin/env python3
"""Provider-free verification of exact shared-role network-guard scope."""
import copy
import unittest
from shared_role_secret_guard import (
    ACCOUNT, REGION, guard_document, network_guard_statement, network_guard_ok,
    NETWORK_MUTATION_ACTIONS,
)


class NetworkGuardContract(unittest.TestCase):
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
