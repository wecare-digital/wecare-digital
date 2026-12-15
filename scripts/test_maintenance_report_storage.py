"""Mocked maintenance upload regressions; no AWS calls."""
import base64
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import maintenance_report as report


class MaintenanceUploadTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.outdir = Path(tmp.name)
        for name in ("maintenance-report.txt", "maintenance-report.json"):
            (self.outdir / name).write_text("synthetic " + name)
        self.calls = []
        self.objects = {}

    def fake_aws(self, args):
        self.calls.append(args)
        if args[:2] == ["sts", "get-caller-identity"]:
            return {"Account": "775261844268"}
        self.assertEqual(args[args.index("--expected-bucket-owner") + 1], "775261844268")
        key = args[args.index("--key") + 1]
        if args[1] == "put-object":
            data = Path(args[args.index("--body") + 1]).read_bytes()
            digest = base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")
            self.assertEqual(args[args.index("--checksum-sha256") + 1], digest)
            self.assertEqual(args[args.index("--if-none-match") + 1], "*")
            self.objects[key] = {"VersionId": "test-version", "ContentLength": len(data),
                                 "ChecksumSHA256": digest, "ServerSideEncryption": "aws:kms"}
            return {"VersionId": "test-version"}
        self.assertEqual(args[args.index("--version-id") + 1], "test-version")
        return self.objects[key].copy()

    def run_upload(self, fake=None):
        with patch.object(report, "S3_BUCKET", "wecare-digital-get"):
            return report.upload_report_files(self.outdir, "20261212-120000Z", fake or self.fake_aws)

    def test_verified_versions(self):
        self.assertEqual(len(self.run_upload()), 2)
        self.assertEqual(len(self.calls), 5)

    def test_wrong_account(self):
        with self.assertRaisesRegex(ValueError, "Unexpected AWS account"):
            self.run_upload(lambda args: {"Account": "000000000000"})

    def test_checksum_mismatch(self):
        def fake(args):
            result = self.fake_aws(args)
            if args[1] == "head-object":
                result["ChecksumSHA256"] = "incorrect"
            return result
        with self.assertRaisesRegex(RuntimeError, "verification failed"):
            self.run_upload(fake)

    def test_missing_version(self):
        def fake(args):
            result = self.fake_aws(args)
            return {} if args[1] == "put-object" else result
        with self.assertRaisesRegex(RuntimeError, "Missing immutable"):
            self.run_upload(fake)

    def test_missing_second_file_prevents_any_aws_call(self):
        (self.outdir / "maintenance-report.json").unlink()
        with self.assertRaises(FileNotFoundError):
            self.run_upload()
        self.assertEqual(self.calls, [])

    def test_empty_second_file_prevents_any_aws_call(self):
        (self.outdir / "maintenance-report.json").write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "Empty maintenance report"):
            self.run_upload()
        self.assertEqual(self.calls, [])

    def test_readback_size_encryption_and_version_mismatch(self):
        for field, value in (("ContentLength", -1),
                             ("ServerSideEncryption", "AES256"),
                             ("VersionId", "wrong-version")):
            with self.subTest(field=field):
                def fake(args):
                    result = self.fake_aws(args)
                    if args[1] == "head-object":
                        result[field] = value
                    return result
                with self.assertRaisesRegex(RuntimeError, "verification failed"):
                    self.run_upload(fake)

    def test_same_timestamp_preserves_existing_local_archive(self):
        archive = self.outdir / "20261212-120000Z"
        archive.mkdir()
        existing = archive / "maintenance-report.txt"
        existing.write_text("preserved")
        with (patch.object(report, "REPORTS", self.outdir),
              patch.object(report, "datetime") as clock,
              patch.object(report, "collect_live", return_value={}),
              patch.object(report, "render_txt") as render,
              patch.object(report.sys, "argv", ["maintenance_report.py"])):
            clock.now.return_value.strftime.return_value = archive.name
            self.assertEqual(report.main(), 1)
            render.assert_not_called()
        self.assertEqual(existing.read_text(), "preserved")
        self.assertFalse((self.outdir / "LATEST-maintenance-report.txt").exists())

    def test_unapproved_bucket(self):
        # The retired dedicated bucket must also be refused after consolidation.
        with patch.object(report, "S3_BUCKET", "wecare-maintenance-reports-775261844268"):
            with self.assertRaisesRegex(ValueError, "Unapproved"):
                report.upload_report_files(self.outdir, "20261212-120000Z", self.fake_aws)
        self.assertEqual(self.calls, [])


if __name__ == "__main__":
    unittest.main()
