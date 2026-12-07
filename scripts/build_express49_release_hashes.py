#!/usr/bin/env python3
"""Build independent candidate package hashes for the coordinated Express cutover.

Source-only: export the exact clean Git revision and use the production packager.
Never fetch a live alias hash as the expected package hash; never publish or write
catalogue rows. A candidate manifest is evidence for review, not approval.
"""
from __future__ import annotations

import argparse
import ast
import base64
import hashlib
import json
from pathlib import Path

import deploy_all_lambdas as deploy
from apply_express49_catalogue import TARGETS
from check_short_commerce_packages import verify_zip


def build_candidate(commit: str) -> dict:
    actual = deploy.clean_checkout_commit(deploy.ROOT)
    if commit != actual:
        raise ValueError("Requested revision is not the clean checked-out revision")
    by_name = {spec.name: spec for spec in deploy.SPECS}
    specs = tuple(by_name[name] for name in TARGETS)
    packages = deploy.build_commit_packages(deploy.ROOT, commit, specs)
    repeat = deploy.build_commit_packages(deploy.ROOT, commit, specs)
    hashes = {}
    policy = None
    for name in TARGETS:
        blob, members = packages[name]
        if repeat[name] != (blob, members):
            raise ValueError(f"{name}: package is not deterministic")
        verify_zip(blob, members, name=name)
        if "handler.py" not in members:
            raise ValueError(f"{name}: handler missing")
        current_policy = members.get("lambda_utils/ecommerce/express_policy.py")
        if not current_policy or (policy is not None and policy != current_policy):
            raise ValueError(f"{name}: shared Express policy missing or different")
        policy = current_policy
        for path, content in members.items():
            if path.endswith(".py"):
                ast.parse(content.decode("utf-8"), filename=path)
        hashes[name] = base64.b64encode(hashlib.sha256(blob).digest()).decode("ascii")
    if hashes["wecare-checkout"] != hashes["wecare-commerce"]:
        raise ValueError("Checkout and commerce package hashes differ")
    return {"sourceCommit": commit, "candidateOnly": True, "hashes": hashes}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--output", type=Path, help="Write candidate hashes for independent review")
    args = parser.parse_args()
    candidate = build_candidate(args.commit)
    if args.output is not None:
        # Never overwrite a previously reviewed manifest.
        with args.output.open("x", encoding="utf-8") as output:
            json.dump(candidate["hashes"], output, indent=2, sort_keys=True)
            output.write("\n")
    print(json.dumps(candidate, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
