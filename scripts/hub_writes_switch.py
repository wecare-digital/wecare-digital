#!/usr/bin/env python3
"""Turn the platform hub's GTM write tools on or off for wecare-google-mcp (merges one environment variable).

  hub_writes_switch.py status
  hub_writes_switch.py enable  [--apply]     # dry run unless --apply
  hub_writes_switch.py disable [--apply]
Only PLATFORM_HUB_WRITES changes; every other variable is carried over. Write tools still need a signed approval per call.
"""
import argparse
import sys

FUNCTION = "wecare-google-mcp"
KEY = "PLATFORM_HUB_WRITES"


def merged_env(current: dict, mode: str) -> dict:
    env = dict(current)
    env[KEY] = "enabled" if mode == "enable" else "disabled"
    return env


def main(argv=None, client=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("mode", choices=("status", "enable", "disable"))
    p.add_argument("--apply", action="store_true")
    p.add_argument("--profile")
    a = p.parse_args(argv)
    if client is None:
        import boto3
        client = boto3.Session(profile_name=a.profile, region_name="us-east-1").client("lambda")
    cfg = client.get_function_configuration(FunctionName=FUNCTION)
    cur = (cfg.get("Environment") or {}).get("Variables") or {}
    print("%s = %s" % (KEY, cur.get(KEY, "(unset, disabled)")))
    if a.mode == "status":
        return 0
    new = merged_env(cur, a.mode)
    changed = sorted(k for k in set(cur) | set(new) if cur.get(k) != new.get(k))
    print("change:", changed or "none")
    if not a.apply:
        print("dry run; pass --apply to update", FUNCTION)
        return 0
    client.update_function_configuration(FunctionName=FUNCTION, Environment={"Variables": new})
    print("updated")
    return 0


if __name__ == "__main__":
    sys.exit(main())
