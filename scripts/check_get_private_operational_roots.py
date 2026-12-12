#!/usr/bin/env python3
"""Provider-free regression for private GET roots and the public report sample."""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

mp = load("media_paths_contract", "amplify/functions/shared/lambda_utils/media_paths.py")
edge = load("edge_contract", "amplify/functions/edge/get-miss-redirect/handler.py")
statement = json.loads((ROOT / "amplify/infra/get-private-operational-policy-statements.json").read_text())["Statement"][0]
assert statement["Effect"] == "Deny"
assert statement["Principal"] == {"Service": "cloudfront.amazonaws.com"}
assert set(statement["Action"]) == {"s3:GetObject", "s3:GetObjectVersion"}
expected = ["payflow/","analytics/","secure/d/internal/","secure/d/analytics/","secure/d/docs-scraper/","secure/u/"]
assert set(statement["Resource"]) == {"arn:aws:s3:::wecare-digital-get/" + p + "*" for p in expected}
for prefix in expected:
    key = prefix + "synthetic-regression-probe"
    assert edge._is_denied("/" + key), prefix
    assert mp.is_gated(key), prefix
    assert not mp.public_url(key), prefix
    assert mp.canonical(key) == key, prefix
for key in ["secure/d/public/nano-climate/historical-report-sample.html", "o/stream/media/m/brand.png"]:
    assert not edge._is_denied("/" + key), key
    assert not mp.is_gated(key), key
    assert mp.public_url(key), key
print("GET private operational roots and public sample contract passed.")
