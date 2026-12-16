"""No AWS sessions. Exercise the deployed release guard against synthetic ECR responses."""
import ast
from pathlib import Path
import time
from types import SimpleNamespace
import unittest

source = Path(__file__).with_name("auto_release.py")
functions = [node for node in ast.parse(source.read_text()).body
             if isinstance(node, ast.FunctionDef) and node.name in ("docs_scan_counts", "docs_scan_rejection")]


class ScanTest(unittest.TestCase):
    def setUp(self):
        self.scope = {"time": time, "DOCS_REPO": "fixture"}
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(source), "exec"), self.scope)

    def scan(self, findings, digest="candidate"):
        def describe(**kwargs):
            self.assertEqual(kwargs["imageId"], {"imageDigest": "candidate"})
            return {"imageScanStatus": {"status": "COMPLETE"}, "imageId": {"imageDigest": digest},
                    "imageScanFindings": findings}
        client = SimpleNamespace(describe_image_scan_findings=describe)
        return self.scope["docs_scan_counts"](client, "candidate", 0)

    def test_missing_or_mismatched_counts(self):
        self.assertIsNone(self.scan({}))
        self.assertIsNone(self.scan({"findingSeverityCounts": {}}, "different"))
        for value in (-1, True, "0", None):
            self.assertIsNone(self.scan({"findingSeverityCounts": {"HIGH": value}}))

    def test_exact_scan(self):
        for counts in ({}, {"HIGH": 13, "MEDIUM": 27, "LOW": 1}):
            self.assertEqual(self.scan({"findingSeverityCounts": counts}), counts)

    def test_unverified_live_baseline_stops_before_update(self):
        for candidate, live, expected in [({}, None, None), (None, {}, None), ({"HIGH": 14}, {"HIGH": 13}, None),
                                           ({"CRITICAL": 1}, {"HIGH": 13}, None), ({}, {"HIGH": 13}, True)]:
            reason = self.scope["docs_scan_rejection"](candidate, live)
            self.assertEqual(reason is None, expected is True)


if __name__ == "__main__":
    unittest.main()
