"""No AWS sessions. Exercise the deployed release guard against synthetic ECR responses."""
import ast
import json
import re
import tempfile
from pathlib import Path
import time
from types import SimpleNamespace
import unittest
import urllib.error
import urllib.parse
import urllib.request

source = Path(__file__).with_name("auto_release.py")
functions = [node for node in ast.parse(source.read_text()).body
             if isinstance(node, ast.FunctionDef) and node.name in ("docs_scan_counts", "docs_scan_findings", "docs_scan_rejection", "docs_scan_allowlist",
                                                                           "docs_base_image", "docs_base_ecosystem", "docs_osv_unfixed", "docs_osv_doc_unfixed")]


class ScanTest(unittest.TestCase):
    def setUp(self):
        self.scope = {"time": time, "re": re, "DOCS_DOCKERFILE": Path("/nonexistent"), "DOCS_REPO": "fixture", "json": json, "Path": Path, "urllib": urllib, "_OSV_CACHE": {},
                      "DOCS_SCAN_ALLOWLIST": Path("/nonexistent"),
                      "DOCS_GATED_SEVERITIES": ("CRITICAL", "HIGH"),
                      "DOCS_FIX_KEYS": ("fixedinversion", "fixed_in_version", "fixedversion",
                                        "fix_available", "fixavailable")}
        exec(compile(ast.Module(body=functions, type_ignores=[]), str(source), "exec"), self.scope)

    def scan_counts(self, findings, digest="candidate"):
        def describe(**kwargs):
            self.assertEqual(kwargs["imageId"], {"imageDigest": "candidate"})
            return {"imageScanStatus": {"status": "COMPLETE"}, "imageId": {"imageDigest": digest},
                    "imageScanFindings": findings}
        client = SimpleNamespace(describe_image_scan_findings=describe)
        return self.scope["docs_scan_counts"](client, "candidate", 0)

    def test_missing_or_mismatched_counts(self):
        self.assertIsNone(self.scan_counts({}))
        self.assertIsNone(self.scan_counts({"findingSeverityCounts": {}}, "different"))
        for value in (-1, True, "0", None):
            self.assertIsNone(self.scan_counts({"findingSeverityCounts": {"HIGH": value}}))

    def test_exact_scan(self):
        for counts in ({}, {"HIGH": 13, "MEDIUM": 27, "LOW": 1}):
            self.assertEqual(self.scan_counts({"findingSeverityCounts": counts}), counts)

    D1, D2 = "sha256:" + "1" * 64, "sha256:" + "2" * 64

    def finding(self, cve, package, severity="HIGH", **extra):
        attrs = [{"key": "package_name", "value": package}, {"key": "package_version", "value": "1.0"}]
        attrs += [{"key": k, "value": v} for k, v in extra.items()]
        return {"name": cve, "severity": severity, "attributes": attrs}

    def scan(self, findings, digest=None):
        return {"digest": digest or self.D1, "counts": {}, "findings": findings}

    def allow(self, cve, package, digest=None, expires="2999-01-01"):
        return {"cve": cve, "package": package, "digest": digest or self.D1, "expires": expires}

    def gate(self, findings, allowlist, digest=None):
        return self.scope["docs_scan_rejection"](self.scan(findings, digest), allowlist, "2026-12-17")

    def test_fixable_high_fails_even_when_allowlisted(self):
        f = self.finding("CVE-1", "krb5", fixedInVersion="1.2")
        self.assertIn("CVE-1/krb5 (fix available)", self.gate([f], []))
        self.assertIn("fix available", self.gate([f], [self.allow("CVE-1", "krb5")]))

    def test_fixable_critical_fails(self):
        f = self.finding("CVE-9", "openssl", "CRITICAL", fix_available="true")
        self.assertIsNotNone(self.gate([f], [self.allow("CVE-9", "openssl")]))

    def test_unfixable_allowlisted_passes(self):
        findings = [self.finding("CVE-1", "krb5"), self.finding("CVE-2", "sqlite3"),
                    self.finding("CVE-3", "zlib", "MEDIUM")]
        allow = [self.allow("CVE-1", "krb5"), self.allow("CVE-2", "sqlite3")]
        self.assertIsNone(self.gate(findings, allow))

    def test_unfixable_not_allowlisted_fails(self):
        findings = [self.finding("CVE-1", "krb5"), self.finding("CVE-2", "sqlite3")]
        reason = self.gate(findings, [self.allow("CVE-1", "krb5")])
        self.assertIn("CVE-2/sqlite3", reason)
        self.assertNotIn("CVE-1/", reason)
        self.assertIsNotNone(self.gate(findings[:1], [self.allow("CVE-1", "other-package")]))

    def test_allowlist_for_different_digest_fails(self):
        f = self.finding("CVE-1", "krb5")
        self.assertIsNotNone(self.gate([f], [self.allow("CVE-1", "krb5", self.D2)]))

    def test_expired_or_undated_entry_fails(self):
        f = self.finding("CVE-1", "krb5")
        self.assertIsNotNone(self.gate([f], [self.allow("CVE-1", "krb5", expires="2026-12-16")]))
        entry = self.allow("CVE-1", "krb5")
        del entry["expires"]
        self.assertIsNotNone(self.gate([f], [entry]))

    def test_no_scan_fails_and_clean_scan_passes(self):
        self.assertIsNotNone(self.scope["docs_scan_rejection"](None, []))
        self.assertIsNone(self.gate([self.finding("CVE-3", "zlib", "MEDIUM")], []))

    B1, B2 = "sha256:" + "a" * 64, "sha256:" + "b" * 64
    def base_entry(self, cve, package, base=None, expires="2999-01-01"):
        return {"cve": cve, "package": package, "base_image": base or self.B1, "expires": expires}
    def test_base_image_entry_covers_rebuilt_digest(self):
        f = self.finding("CVE-1", "krb5")
        gate = self.scope["docs_scan_rejection"]
        self.assertIsNone(gate(self.scan([f], self.D2), [self.base_entry("CVE-1", "krb5")], "2026-12-17", self.B1))
        # different pinned base, unknown base, expired entry or a fixable finding still fail
        self.assertIsNotNone(gate(self.scan([f], self.D2), [self.base_entry("CVE-1", "krb5")], "2026-12-17", self.B2))
        self.assertIsNotNone(gate(self.scan([f], self.D2), [self.base_entry("CVE-1", "krb5")], "2026-12-17", None))
        self.assertIsNotNone(gate(self.scan([f], self.D2),
                                  [self.base_entry("CVE-1", "krb5", expires="2026-12-16")], "2026-12-17", self.B1))
        fx = self.finding("CVE-1", "krb5", fixedInVersion="1.2")
        self.assertIn("fix available", gate(self.scan([fx]), [self.base_entry("CVE-1", "krb5")], "2026-12-17", self.B1))
    def test_base_image_requires_sha256_pin(self):
        read = self.scope["docs_base_image"]
        with tempfile.TemporaryDirectory() as d:
            pinned, loose = Path(d, "a"), Path(d, "b")
            pinned.write_text("# c\nFROM python:3.12-slim-bookworm@" + self.B1 + "\nFROM other@" + self.B2 + "\n")
            loose.write_text("FROM python:3.12-slim-bookworm\n")
            self.assertEqual(read(pinned), self.B1)
            self.assertIsNone(read(loose))
            self.assertIsNone(read(Path(d, "missing")))
    def test_committed_allowlist_matches_committed_base(self):
        root = source.parents[1] / "amplify/functions/operations/docs-scraper"
        base = self.scope["docs_base_image"](root / "Dockerfile")
        entries = self.scope["docs_scan_allowlist"](root / "scan-allowlist.json")
        self.assertIsNotNone(base)
        self.assertTrue(entries and all(e.get("base_image") == base for e in entries))
    def test_allowlist_file_is_fail_closed(self):
        load = self.scope["docs_scan_allowlist"]
        with tempfile.TemporaryDirectory() as d:
            good, bad = Path(d, "a.json"), Path(d, "b.json")
            good.write_text(json.dumps({"entries": [self.allow("CVE-1", "krb5")]}))
            bad.write_text("not json")
            self.assertEqual(len(load(good)), 1)
            self.assertEqual(load(bad), [])
            self.assertEqual(load(Path(d, "missing.json")), [])

    def test_findings_must_match_counts_and_pages(self):
        pages = [{"imageScanStatus": {"status": "COMPLETE"}, "imageId": {"imageDigest": "candidate"},
                  "imageScanFindings": {"findingSeverityCounts": {"HIGH": 2},
                                        "findings": [self.finding("CVE-1", "krb5")]}, "nextToken": "t"},
                 {"imageScanStatus": {"status": "COMPLETE"}, "imageId": {"imageDigest": "candidate"},
                  "imageScanFindings": {"findingSeverityCounts": {"HIGH": 2},
                                        "findings": [self.finding("CVE-2", "sqlite3")]}}]
        def run(pages):
            it = iter(pages)
            client = SimpleNamespace(describe_image_scan_findings=lambda **kw: next(it))
            return self.scope["docs_scan_findings"](client, "candidate", 0)
        # the first call is docs_scan_counts (page 1), then the paged walk
        result = run([pages[0]] + pages)
        self.assertEqual([f["name"] for f in result["findings"]], ["CVE-1", "CVE-2"])
        # counts say 2 HIGH but only 1 finding was returned: truncated list is refused
        self.assertIsNone(run([pages[0], dict(pages[0], nextToken=None)]))


    def osv_doc(self, ecosystem="Debian:12", name="sqlite3", events=({"introduced": "0"},)):
        return {"affected": [{"package": {"ecosystem": ecosystem, "name": name},
                              "ranges": [{"type": "ECOSYSTEM", "events": list(events)}]}]}
    def osv_gate(self, doc, severity="HIGH", ecosystem="Debian:12", base=None, tolerated=None, error=None):
        calls = []
        def fake(url):
            calls.append(url)
            if error:
                raise error
            return doc
        osv = lambda cve, pkg, eco: self.scope["docs_osv_unfixed"](cve, pkg, eco, fetch=fake)
        f = self.finding("CVE-2026-154739", "sqlite3", severity)
        r = self.scope["docs_scan_rejection"](self.scan([f]), [], "2026-12-17", base or self.B1, ecosystem, osv, tolerated)
        return r, calls
    def test_osv_unfixed_debian12_is_tolerated_and_reported(self):
        tolerated = []
        r, calls = self.osv_gate(self.osv_doc(), tolerated=tolerated)
        self.assertIsNone(r)
        self.assertEqual(tolerated, ["CVE-2026-154739/sqlite3"])
        self.assertEqual(calls, ["https://api.osv.dev/v1/vulns/DEBIAN-CVE-2026-154739"])
    def test_osv_blocks(self):
        fixed = self.osv_doc(events=({"introduced": "0"}, {"fixed": "3.40.1-2+deb12u3"}))
        for doc in (fixed, self.osv_doc(ecosystem="Debian:11"), self.osv_doc(name="sqlite"), {}, None):
            tolerated = []
            self.assertIsNotNone(self.osv_gate(doc, tolerated=tolerated)[0])
            self.assertEqual(tolerated, [])
        self.assertIsNotNone(self.osv_gate(None, error=urllib.error.URLError("down"))[0])
        err404 = urllib.error.HTTPError("u", 404, "nf", {}, None)
        self.assertIsNotNone(self.osv_gate(None, error=err404)[0])
    def test_osv_never_for_critical_unknown_base_or_other_ecosystem(self):
        self.assertIsNotNone(self.osv_gate(self.osv_doc(), severity="CRITICAL")[0])
        r, calls = self.osv_gate(self.osv_doc(), ecosystem=None)
        self.assertIsNotNone(r)
        self.assertEqual(calls, [])
        f = self.finding("CVE-2026-154739", "sqlite3")
        self.assertIsNotNone(self.scope["docs_scan_rejection"](self.scan([f]), [], "2026-12-17", None, "Debian:12",
                                                                lambda *a: True))
        fx = self.finding("CVE-2026-154739", "sqlite3", fixedInVersion="1")
        self.assertIn("fix available", self.scope["docs_scan_rejection"](self.scan([fx]), [], "2026-12-17", self.B1,
                                                                         "Debian:12", lambda *a: True))
    def test_base_ecosystem_from_dockerfile(self):
        eco = self.scope["docs_base_ecosystem"]
        with tempfile.TemporaryDirectory() as d:
            a, b = Path(d, "a"), Path(d, "b")
            a.write_text("FROM python:3.12-slim-bookworm@" + self.B1 + "\n")
            b.write_text("FROM python:3.12-alpine\n")
            self.assertEqual(eco(a), "Debian:12")
            self.assertIsNone(eco(b))
            self.assertIsNone(eco(Path(d, "missing")))
if __name__ == "__main__":
    unittest.main()
