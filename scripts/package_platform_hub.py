#!/usr/bin/env python3
"""Build the wecare-google-mcp deployment zip with the repo's one packager (deploy_all_lambdas.build_zip).

Usage: package_platform_hub.py <out.zip>. The zip holds the Google MCP modules, gm_hub.py and the platform
hub modules flat, plus the lambda_utils closure the code imports. Nothing is uploaded.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import deploy_all_lambdas as deploy  # noqa: E402

FUNCTION = "wecare-google-mcp"


def build(out: Path) -> int:
    spec = next((s for s in deploy.SPECS if s.name == FUNCTION), None)
    if spec is None:
        sys.exit("no Spec for %s in scripts/deploy_all_lambdas.py" % FUNCTION)
    payload, members = deploy.build_zip(spec)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(payload)
    return len(members)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print("packaged %d files" % build(Path(sys.argv[1])))
