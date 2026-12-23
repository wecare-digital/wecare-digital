#!/usr/bin/env python3
"""Provider-free gate for the travel share feature (stdlib only; the CI image has no pytest).
Runs tests/python/core/test_travel_share*.py and static contracts: flag on by default (explicit false kills it), no secrets,
no template invented, no CRM write, and the page gated by the Lambda's status route."""
from __future__ import annotations

import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main() -> int:
    handler = (ROOT / "amplify/functions/core/travel-share/handler.py").read_text()
    deploy = (ROOT / "scripts/deploy_travel_share.py").read_text()
    component = (ROOT / "src/components/flight/ShareToWhatsApp.tsx").read_text()
    code = re.sub(r"(?m)^\s*#.*$", "", handler)
    assert 'os.environ.get("TRAVEL_SHARE_ENABLED")' in handler and 'return True  # live by default' in handler, "flag defaults to on"
    assert 'os.environ.get("TRAVEL_SHARE_TEMPLATE", "")' in handler, "template name comes from env, default empty"
    assert "CRM_WIRED = False" in handler, "no CRM write until the internal path exists"
    assert "secretsmanager" not in code and "SECRET" not in deploy.replace("no secret", ""), "no secrets involved"
    assert "--dry-run" in deploy and "update-alias" in deploy and "--disable" in deploy
    assert "/travel/share/status" in component and "parseShareStatus" in component
    assert "ShareToWhatsApp" in (ROOT / "src/components/FlightSearch.tsx").read_text()
    for banned in ("razorpay", "checkout", "legal_acceptance", "wecare-crm", "secretsmanager"):
        assert banned not in code.lower() and banned not in deploy.lower().replace("secretsmanager", "", 0), banned
    suite = unittest.defaultTestLoader.discover(str(ROOT / "tests/python/core"), pattern="test_travel_share*.py")
    result = unittest.TextTestRunner(verbosity=1).run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
