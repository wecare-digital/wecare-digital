#!/usr/bin/env python3
"""Offline pins for Lambda auth hardening: require_auth role validation and the
WhatsApp Business API method normalisation. No AWS calls, no credentials."""
import ast
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FUNCS = ROOT / "amplify" / "functions"
sys.path.insert(0, str(FUNCS / "shared"))
from lambda_utils import middleware  # noqa: E402

VALID = set(middleware.ROLE_HIERARCHY)


def api_event(method="GET"):
    return {"requestContext": {"apiId": "x", "http": {"method": method, "path": "/p", "sourceIp": "1.1.1.1"}},
            "headers": {}}


def _calls():
    for path in sorted(FUNCS.rglob("*.py")):
        if path.name == "middleware.py":
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"), str(path))
        consts = {}
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        consts.setdefault(target.id, []).append(node.value)
        for node in ast.walk(tree):
            if (isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", "")) == "require_auth"):
                arg = None
                if len(node.args) > 1:
                    arg = node.args[1]
                for kw in node.keywords:
                    if kw.arg == "required_role":
                        arg = kw.value
                yield path, node.lineno, arg, consts


class RequireAuthRole(unittest.TestCase):
    def test_unknown_roles_fail_closed_before_token_work(self):
        for bad in ("admin", "ADMIN", "operator", "Owner", "", " Admin", "Partner", 3, ["Admin"]):
            with self.subTest(role=bad):
                res = middleware.require_auth(api_event(), required_role=bad)
                self.assertIsNotNone(res)
                self.assertEqual(res["statusCode"], 500)
                self.assertIn("misconfigured", res["body"])

    def test_valid_roles_and_none_still_reach_token_check(self):
        for ok in (None, "Viewer", "Operator", "Admin"):
            with self.subTest(role=ok):
                res = middleware.require_auth(api_event(), required_role=ok)
                self.assertEqual(res["statusCode"], 401)  # no token: normal refusal, not 500

    def test_options_and_internal_invokes_unchanged(self):
        self.assertIsNone(middleware.require_auth(api_event("OPTIONS"), required_role="Admin"))
        self.assertIsNone(middleware.require_auth({}, required_role="Admin"))

    def test_every_caller_passes_a_valid_role(self):
        seen = 0
        for path, line, arg, consts in _calls():
            seen += 1
            where = f"{path.relative_to(ROOT)}:{line}"
            if arg is None or (isinstance(arg, ast.Constant) and arg.value is None):
                continue
            values = self._values(arg, consts)
            self.assertIsNotNone(values, f"{where}: role is not statically resolvable")
            self.assertTrue(values <= (VALID | {None}), f"{where}: invalid role {values}")
        self.assertGreater(seen, 60)

    def _values(self, node, consts, depth=0):
        if isinstance(node, ast.Constant):
            return {node.value}
        if isinstance(node, ast.IfExp):
            a, b = self._values(node.body, consts, depth), self._values(node.orelse, consts, depth)
            return None if a is None or b is None else a | b
        if isinstance(node, ast.BoolOp):
            parts = [self._values(v, consts, depth) for v in node.values]
            return None if any(p is None for p in parts) else set().union(*parts)
        if isinstance(node, ast.Name) and node.id in consts and depth < 4:
            parts = [self._values(v, consts, depth + 1) for v in consts[node.id]]
            return None if any(p is None for p in parts) else set().union(*parts)
        return None


class WhatsAppBusinessMethod(unittest.TestCase):
    def test_method_normalised_once_and_shared_by_floor_and_dispatch(self):
        src = (FUNCS / "messaging" / "whatsapp-business-api" / "handler.py").read_text(encoding="utf-8")
        self.assertEqual(src.count("method = str(http.get('method', event.get('httpMethod', 'GET')) or 'GET').upper()"), 1)
        self.assertNotIn("method = http.get('method', event.get('httpMethod', 'GET'))\n", src)
        self.assertIn("floor_role = 'Viewer' if method == 'GET' else 'Operator'", src)
        self.assertIsNotNone(re.search(r"def _require_admin_write.*?\.upper\(\) == 'GET'", src, re.S))


if __name__ == "__main__":
    unittest.main()
