import json
from pathlib import Path
import tempfile
import unittest
import yaml

from prepare import ROOT, MOCK_REWRITES, next_source, prepare, translate


class PreviewTests(unittest.TestCase):
    def test_full_live_header_source_preserved_in_order(self):
        source = yaml.safe_load((ROOT / "customHttp.yml").read_text())["customHeaders"]
        translated = translate({"customHeaders": source})
        self.assertEqual(len(translated), len(source))
        self.assertEqual([r["headers"] for r in translated], [r["headers"] for r in source])
        self.assertEqual(translated[0]["source"], "/:path*")
        self.assertIn("no-store", translated[0]["headers"][0]["value"])

    def test_unknown_glob_fails_closed(self):
        with self.assertRaises(ValueError):
            next_source("/**/arbitrary*")
        self.assertEqual(next_source("/_next/static/**/*"), "/_next/static/:path*")

    def test_private_path_public_override_rejected(self):
        source = yaml.safe_load((ROOT / "customHttp.yml").read_text())
        source["customHeaders"].append({"pattern": "/api/**", "headers": [
            {"key": "Cache-Control", "value": "public"}]})
        with self.assertRaises(ValueError):
            translate(source)

    def test_fixture_only_uses_local_rewrites_and_pinned_dependencies(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "fixture"
            result = prepare(ROOT, output)
            self.assertEqual(result["mock_rewrites"], 5)
            self.assertTrue(all(r["destination"].startswith("/gen3-mock/") for r in MOCK_REWRITES))
            lock = json.loads((ROOT / "package-lock.json").read_text())
            deps = json.loads((output / "package.json").read_text())["dependencies"]
            for name, version in deps.items():
                self.assertEqual(version, lock["packages"][f"node_modules/{name}"]["version"])
            with self.assertRaises(FileExistsError):
                prepare(ROOT, output)


if __name__ == "__main__":
    unittest.main()
