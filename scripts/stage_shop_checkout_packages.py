"""Stage deterministic checkout Lambda zips; NEVER publish or move a live alias.

This is a narrowly scoped build helper. It packages the exact reviewed source
that Amplify already cloned and writes versioned checkout, invoice and staff
catalogue-admin binaries plus a candidate checksum manifest.
Only a separate explicit, revision-checked AWS release promotes any bundle.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import sys

# Direct execution sets sys.path to scripts/ instead of the checkout repo root.
# Add the root explicitly so the canonical packager is imported from THIS SHA.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts import deploy_all_lambdas as deploy

TARGETS = ("wecare-commerce", "wecare-checkout", "wecare-invoice-engine",
           "wecare-customer-invoice", "wecare-native-catalog-admin")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    parser.add_argument("--commit", required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.commit):
        raise SystemExit("Refusing artifact without a pinned 40-hex source commit")
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    specs = {s.name: s for s in deploy.SPECS if s.name in TARGETS}
    if set(specs) != set(TARGETS):
        raise SystemExit("Checkout package spec missing")
    summary = {"sourceCommit": args.commit, "packages": {}}
    for name in TARGETS:
        data, members = deploy.build_zip(specs[name])
        if name == "wecare-customer-invoice":
            required = {
                "handler.py",
                "lambda_utils/customer_auth.py",
                "lambda_utils/customer_session.py",
                "lambda_utils/rate_limit.py",
                "lambda_utils/receipt_links.py",
                "lambda_utils/ecommerce/customer_receipt.py",
                "lambda_utils/ecommerce/f004_paid_activities.py",
            }
            missing = required.difference(members)
            if missing:
                raise SystemExit(f"Customer invoice package missing: {', '.join(sorted(missing))}")
        elif "handler.py" not in members or not any(
                key.endswith("ecommerce/unified_pricing.py") for key in members):
            raise SystemExit("Checkout package missing handler/pricing module")
        if name in ("wecare-checkout", "wecare-commerce"):
            required_f003 = {"drop_docs_routes.py", "drop_docs_content.py",
                             "lambda_utils/ecommerce/website_drop_docs_api.py",
                             "lambda_utils/ecommerce/website_drop_docs_checkout.py",
                             "lambda_utils/ecommerce/website_drop_docs_paid.py",
                             "lambda_utils/ecommerce/website_drop_docs_invoice.py",
                             "lambda_utils/ecommerce/request_applications.py",
                             "lambda_utils/ecommerce/paid_subscribe.py"}
            if not required_f003 <= set(members):
                raise SystemExit("Native F003 upload module missing from staged package")
        if name == "wecare-native-catalog-admin":
            required_admin = {
                "handler.py",
                "lambda_utils/middleware.py",
                "lambda_utils/ecommerce/express_policy.py",
                "lambda_utils/ecommerce/unified_pricing.py",
                "lambda_utils/ecommerce/contribute_taxable.py",
                "lambda_utils/ecommerce/paid_subscribe.py",
            }
            if not required_admin <= set(members):
                raise SystemExit("Catalogue-admin package missing staff auth or pricing modules")
        digest = hashlib.sha256(data)
        sha = digest.hexdigest()
        path = out / (name + ".zip")
        path.write_bytes(data)
        summary["packages"][name] = {
            "file": path.name, "sha256": sha,
            "codeSha256": base64.b64encode(digest.digest()).decode("ascii"),
            "bytes": len(data), "members": len(members),
        }
    if summary["packages"]["wecare-commerce"]["sha256"] != (
            summary["packages"]["wecare-checkout"]["sha256"]):
        raise SystemExit("Commerce and checkout must be byte-identical")
    (out / "manifest.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
