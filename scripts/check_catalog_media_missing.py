#!/usr/bin/env python3
"""Provider-free exact-key media regression: missing, denied, and valid images."""
import ast
import base64
import io
import re
from pathlib import Path
# Use the narrow error interface consumed by the extracted handler. This test
# runs before Amplify installs boto3 in its staging phase.
class ClientError(Exception):
    def __init__(self, response, operation):
        self.response = response
        super().__init__(operation)
p = Path(__file__).resolve().parents[1] / "amplify/functions/ecommerce/catalog-media/handler.py"
tree = ast.parse(p.read_text())
import os, time  # noqa: E401  (used by the extracted per-client cap helpers)
def _wanted(n):
    if isinstance(n, ast.FunctionDef):
        return n.name in {"_response", "handler", "_cap_limit", "_over_cap"}
    if isinstance(n, ast.Assign):
        return any(isinstance(t, ast.Name) and t.id.lower().startswith("_cap") for t in n.targets)
    return False
# Order is preserved so _cap_limit is defined before the _CAP_* constants that call it.
nodes = [n for n in tree.body if _wanted(n)]
PREFIX = "secure/d/public/catalog-deploy/catalog/products/"
BUCKET = "wecare-digital-get"
NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*-4096[.]png$")
class FakeS3:
    def __init__(self, mode): self.mode, self.probes = mode, []
    def get_object(self, **kw):
        if self.mode == "valid": return {"Body": io.BytesIO(b"png"), "ETag": '"sample"'}
        code = {"missing": "AccessDenied", "denied": "AccessDenied", "probe-fails": "AccessDenied", "not-found": "NoSuchKey", "outage": "InternalError"}[self.mode]
        raise ClientError({"Error": {"Code": code}}, "GetObject")
    def list_objects_v2(self, **kw):
        self.probes.append(kw)
        if self.mode == "probe-fails": raise ClientError({"Error": {"Code": "AccessDenied"}}, "ListObjectsV2")
        return {"Contents": [{"Key": PREFIX + "known-4096.png"}] if self.mode == "denied" else []}
exec(compile(ast.Module(body=nodes, type_ignores=[]), str(p), "exec"), globals())
event = {"rawPath": "/catalog-media/known-4096.png", "requestContext": {"http": {"method": "GET"}}}
for mode, code in [("valid",200),("missing",404),("denied",503),("probe-fails",503),("not-found",404),("outage",503)]:
    S3 = FakeS3(mode)
    response = handler(event, None)
    assert response["statusCode"] == code, (mode, response["statusCode"])
    if mode in {"missing","denied","probe-fails"}:
        assert S3.probes == [{"Bucket": BUCKET, "Prefix": PREFIX + "known-4096.png", "MaxKeys": 1}]
    else:
        assert S3.probes == []
S3 = FakeS3("valid")
assert handler(dict(event, rawPath="/catalog-media/../secret.png"), None)["statusCode"] == 404
print("PASS: valid image, absent key, denied existing key, denied probe, genuine S3 failure and invalid paths")
