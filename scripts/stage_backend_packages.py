#!/usr/bin/env python3
"""Stage the reviewed backend Lambda packages for one exact commit.

This used to run inside the Amplify frontend build (amplify.yml). It now runs
from the wecare-release-automation CodeBuild flow (scripts/auto_release.py), so
the site build (classic or Amplify Gen 3) only builds the site.

Staging never publishes, moves an alias, or changes IAM, stacks or providers. It
builds each package with its existing deterministic stager and uploads it to the
same private, content-addressed prefixes the Amplify build used:

  customer-commerce/shop-checkout-release/<sha>/        *.zip, manifest.json
  customer-commerce/arogya-booking-release/<sha>/       arogya-booking.zip, arogya-booking.json, manifest.json
  customer-commerce/customer-auth-release/<sha>/        wecare-customer-whatsapp-auth.zip, manifest.json
  customer-commerce/nano-climate-release/<sha>/         wecare-vayulok-environment.zip, manifest.json
  customer-commerce/security-runtime-release/<sha>/     *.zip, manifest.json

Usage: python scripts/stage_backend_packages.py --commit <sha> [--dry-run]
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGION = "us-east-1"
ACCOUNT = "775261844268"
BUCKET = f"cdk-hnb659fds-assets-{ACCOUNT}-{REGION}"
PREFIX = "customer-commerce"

# (S3 prefix, builder script, files to upload; None = every *.zip plus manifest.json)
PACKAGES = (
    ("shop-checkout-release", "stage_shop_checkout_packages.py", None),
    ("arogya-booking-release", "build_arogya_booking.py", ("arogya-booking.zip", "arogya-booking.json", "manifest.json")),
    ("customer-auth-release", "stage_customer_auth_package.py", ("wecare-customer-whatsapp-auth.zip", "manifest.json")),
    ("nano-climate-release", "stage_nano_climate_package.py", ("wecare-vayulok-environment.zip", "manifest.json")),
    ("security-runtime-release", "stage_security_runtime_packages.py", None),
)


def build(script: str, commit: str, out: Path) -> None:
    args = [sys.executable, str(ROOT / "scripts" / script), "--output", str(out)]
    if script != "build_arogya_booking.py":
        args += ["--commit", commit]
    subprocess.run(args, cwd=ROOT, check=True)
    if script == "build_arogya_booking.py":
        subprocess.run(args + ["--verify"], cwd=ROOT, check=True)


def files_for(out: Path, names: tuple[str, ...] | None) -> list[Path]:
    files = [out / n for n in names] if names else sorted(out.glob("*.zip")) + [out / "manifest.json"]
    missing = [f.name for f in files if not f.is_file()]
    if missing or not any(f.suffix == ".zip" for f in files):
        raise SystemExit(f"staged output incomplete in {out}: missing {missing or 'zip'}")
    return files


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--dry-run", action="store_true", help="build and verify, upload nothing")
    args = ap.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.commit):
        raise SystemExit("Expected a pinned 40-hex source revision")
    head = subprocess.check_output(["git", "-C", str(ROOT), "rev-parse", "HEAD"], text=True).strip()
    if head != args.commit:
        raise SystemExit(f"Checkout is at {head}, not {args.commit}")
    s3 = None
    if not args.dry_run:
        import boto3
        s3 = boto3.session.Session(region_name=REGION).client("s3")
    for prefix, script, names in PACKAGES:
        with tempfile.TemporaryDirectory(prefix=f"stage-{prefix}-") as tmp:
            out = Path(tmp)
            build(script, args.commit, out)
            for f in files_for(out, names):
                key = f"{PREFIX}/{prefix}/{args.commit}/{f.name}"
                if s3 is None:
                    print(f"dry-run: would stage s3://{BUCKET}/{key}")
                else:
                    s3.upload_file(str(f), BUCKET, key)
                    print(f"staged s3://{BUCKET}/{key}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
