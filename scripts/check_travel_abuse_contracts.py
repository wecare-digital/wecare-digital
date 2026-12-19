#!/usr/bin/env python3
"""Provider-free gate for travel abuse protection (stdlib only; the CI image has no pytest).
Runs tests/python/core/test_travel_abuse.py and static contracts for the travel route."""
from __future__ import annotations
import pathlib
import re
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]


def main() -> int:
    handler = (ROOT / "amplify/functions/core/travel-flights/handler.py").read_text()
    deploy = (ROOT / "scripts/deploy_travel_flights.py").read_text()
    ui = (ROOT / "src/components/FlightSearch.tsx").read_text()
    assert "_enforce_ip_rate_limit(event)" in handler and "TRAVEL_IP_PER_MINUTE" in handler
    assert handler.index("_enforce_ip_rate_limit(event)") < handler.index("_enforce_daily_caps(event)\n    status")
    assert '"rate_limited"' in handler and "TRAVEL_TRUST_FORWARDED_FOR" in handler
    assert "TRAVEL_TRUST_FORWARDED_FOR" not in re.sub(r"#.*", "", deploy), "must stay opt-in, not set by deploy"
    assert "data-public-task-frame-exempt" in ui and "rate_limited" in ui and "daily_cap_exceeded" in ui
    suite = unittest.defaultTestLoader.discover(str(ROOT / "tests/python/core"), pattern="test_travel_abuse.py")
    result = unittest.TextTestRunner(verbosity=1).run(suite)
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main())
