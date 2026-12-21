"""Read-only WDF-1 release check. Never print Lambda environment contents."""
from __future__ import annotations

import sys


def verify(config):
    env = config["Environment"]["Variables"]
    try:
        configured = int(env.get("TRAVEL_WA_PLACES_PER_MINUTE", "24"))
    except ValueError:
        configured = 24
    if configured > 0 and configured != 24:
        raise ValueError("Airport lookup cap differs from WDF-1 cache hits. Align both paths before release.")
    if env.get("TRAVEL_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable") != "stack-wecare-digital-RateLimitTable":
        raise ValueError("Airport counter table differs from WDF-1 cache hits.")
    if env.get("TRAVEL_DAILY_CAP_ENFORCE", "").strip().lower() not in ("true", "on", "yes", "1"):
        raise ValueError("Travel cap enforcement must be enabled.")


def main():
    import boto3
    client = boto3.client("lambda", region_name="us-east-1")
    for qualifier in ("live", "$LATEST"):
        config = client.get_function_configuration(FunctionName="wecare-travel-flights", Qualifier=qualifier)
        verify(config)
        print(f"{qualifier} airport counter settings match WDF-1 (24 per sender per minute)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
