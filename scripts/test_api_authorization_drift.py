"""Offline authorization-register drift regressions (no AWS calls)."""
import copy
import unittest
from audit_api_authorization_register import authorization_drift


class AuthorizationDrift(unittest.TestCase):
    def setUp(self):
        self.reg = {
            "routes": [{"api": "test", "routeKey": "POST /example", "routeId": "r1",
                        "target": "example:live", "function": "example",
                        "gatewayAuth": "JWT", "authorizer": "staff",
                        "authorizerAudience": ["staff-app", "other-app"],
                        "authorizerIssuer": "https://issuer.example",
                        "class": "STAFF", "minStaffRole": "Admin", "gap": False,
                        "controls": ["staff token"], "alsoServes": []}],
            "lambdaAuthSkipPaths": {"example": ""},
        }

    def changed(self, **updates):
        candidate = copy.deepcopy(self.reg)
        candidate["routes"][0].update(updates)
        return authorization_drift(self.reg, candidate)

    def test_identical_and_audience_order(self):
        self.assertEqual(self.changed(), [])
        self.assertEqual(self.changed(authorizerAudience=["other-app", "staff-app"]), [])

    def test_security_changes_are_detected(self):
        changes = {"authorizerAudience": ["public-app"], "authorizerIssuer": "https://bad.example",
                   "gatewayAuth": "NONE", "class": "PUBLIC", "minStaffRole": "Viewer",
                   "controls": [], "gap": True, "target": "example:$LATEST",
                   "alsoServes": ["PUBLIC"], "publicKind": "anonymous"}
        for key, value in changes.items():
            with self.subTest(key=key):
                self.assertTrue(any(key in x for x in self.changed(**{key: value})))

    def test_added_removed_duplicate_and_skip(self):
        candidate = copy.deepcopy(self.reg)
        candidate["routes"].append(dict(candidate["routes"][0], routeKey="GET /new"))
        self.assertTrue(authorization_drift(self.reg, candidate))
        candidate["routes"] = []
        self.assertTrue(authorization_drift(self.reg, candidate))
        candidate = copy.deepcopy(self.reg)
        candidate["routes"].append(copy.deepcopy(candidate["routes"][0]))
        with self.assertRaises(ValueError):
            authorization_drift(self.reg, candidate)
        candidate = copy.deepcopy(self.reg)
        candidate["lambdaAuthSkipPaths"]["example"] = "/example"
        self.assertTrue(authorization_drift(self.reg, candidate))


if __name__ == "__main__":
    unittest.main()
