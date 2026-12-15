#!/usr/bin/env python3
"""Provider-free route classifier regression contracts."""
import unittest
from audit_route_auth import (
    classify, audit_exit_code, EXPECTED_PUBLIC_ROUTES, PUBLIC_ROUTE_TARGETS,
    STRONG_MARKERS,
)


def route(key, auth="NONE"):
    return {"RouteKey": key, "Target": "integrations/target",
            "AuthorizationType": auth}


def audit(key, fn, auth="NONE", live=None, source=""):
    return classify(
        [route(key, auth)],
        {"target": "arn:aws:lambda:us-east-1:123456789012:function:" + fn + ":live"},
        {fn: source}, {fn} if live is None else live, STRONG_MARKERS,
    )


class RouteAuditContract(unittest.TestCase):
    def test_public_allowlist_bound_to_handler(self):
        self.assertEqual(set(EXPECTED_PUBLIC_ROUTES), set(PUBLIC_ROUTE_TARGETS))
        key = "GET /seo-tools/blog-public"
        self.assertEqual(len(audit(key, "wecare-blog-public")[-1]), 1)
        wrong = audit(key, "different-handler", source="def handler(event): return {}")
        self.assertEqual(wrong[2], [(key, "different-handler")])
        self.assertEqual(wrong[-1], [])

    def test_dangling_cannot_be_hidden_by_gateway_or_preflight(self):
        for key, auth in (("GET /private", "JWT"), ("OPTIONS /any", "NONE"),
                          ("GET /seo-tools/blog-public", "NONE")):
            with self.subTest(key=key):
                found = audit(key, "wecare-blog-public", auth=auth, live=set())
                self.assertEqual(found[3], [(key, "wecare-blog-public")])

    def test_public_translation_is_explicit_and_target_bound(self):
        for key in ("GET /site-language/languages", "POST /site-language/translate"):
            with self.subTest(key=key):
                self.assertEqual(len(audit(key, "wecare-site-language")[-1]), 1)
                self.assertEqual(audit(key, "different-handler", source="def handler(event): return {}")[-1], [])
        self.assertNotIn("POST /site-language/tts", EXPECTED_PUBLIC_ROUTES)

    def test_provider_signature_is_not_anonymous_allowlist(self):
        key = "POST /webhook/sinch-rcs"
        self.assertNotIn(key, EXPECTED_PUBLIC_ROUTES)
        self.assertEqual(len(audit(key, "wecare-rcs-dlr",
                                  source="sinch_signature.verify(event, secret)")[1]), 1)
        self.assertEqual(len(audit(key, "wecare-rcs-dlr", source="return {}")[2]), 1)

    def test_gate_requires_real_coverage(self):
        self.assertEqual(audit_exit_code([], ["dangling"], [], True, False), 1)
        self.assertEqual(audit_exit_code([], [], ["unresolved"], True, False), 0)
        self.assertEqual(audit_exit_code([], [], ["unresolved"], False, True), 1)
        self.assertEqual(audit_exit_code(["open"], [], [], False, True), 1)
        self.assertEqual(audit_exit_code([], [], [], True, True), 0)


if __name__ == "__main__":
    unittest.main()
