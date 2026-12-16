"""Provider-free trust delta and drift checks."""
import copy
import unittest

from plan_f003_signer_trust import BASE, NEW, OLD, SIGNER, proposal


class SignerPlan(unittest.TestCase):
    def setUp(self):
        self.role = {"Arn": SIGNER, "AssumeRolePolicyDocument": copy.deepcopy(BASE)}

    def test_only_role_list_changes(self):
        plan = proposal({"Role": self.role})
        trust = plan["proposedTrust"]
        condition = trust["Statement"][0]["Condition"]["ArnEquals"]
        self.assertEqual(condition["aws:PrincipalArn"], [OLD, NEW])
        self.assertTrue(NEW.endswith(":role/wecare-service-api-scoped-role"))
        condition["aws:PrincipalArn"] = OLD
        self.assertEqual(trust, self.role["AssumeRolePolicyDocument"])
        self.assertEqual(plan["rollbackTrust"], trust)

    def test_drift(self):
        for edit in [{"Principal": "*"}, {"Condition": {}}, {"Action": "sts:*"}]:
            role = copy.deepcopy(self.role)
            role["AssumeRolePolicyDocument"]["Statement"][0].update(edit)
            with self.assertRaises(ValueError):
                proposal({"Role": role})
        self.role["Arn"] = NEW
        with self.assertRaises(ValueError):
            proposal({"Role": self.role})


if __name__ == "__main__":
    unittest.main()
