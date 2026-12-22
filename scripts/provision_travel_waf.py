#!/usr/bin/env python3
"""Add abuse-protection rules for /api/travel/* to the existing Amplify web ACL.

Why this is a separate script from provision_waf.py
---------------------------------------------------
scripts/provision_waf.py documents that AWS WAF cannot attach to the HTTP API `zllr9lrg7j`
(apigatewayv2). The only WAF in front of wecare.digital/api is the CLOUDFRONT-scope ACL
`wecare-amplify-waf`. It used to protect the retired classic Amplify app and has no association
until it is attached to the Gen 3 front door distribution (see AMPLIFY_RESOURCES in provision_waf.py).
That this ACL really sees `/api/travel/*` traffic (i.e. that wecare.digital/api is routed through the
CloudFront distribution it is associated with) is UNVERIFIED. Verify it from the WAF logs/metrics after applying: the COUNT rule's
`CountedRequests` metric must move when /api/travel/places is called. If it does not, the rules
here inspect nothing and the Lambda per-IP limiter is the only per-IP control.

This script only ever adds, updates or removes the rules it owns BY NAME. Every other rule, the
default action, logging and associations of the ACL are preserved untouched. It never creates or
deletes the ACL, and never changes provision_waf.py's rules.

Rules
-----
travel-rate-limit-per-ip   rate-based, per IP, over a 5 minute window, scoped to URI path starting
                           with /api/travel/. Default limit 100 per 5 minutes. COUNT first; switch
                           with --mode block once the counts have been read in the WAF logs.
                           CGNAT: Indian mobile carriers put many users behind one address, so the
                           limit is deliberately loose (the Lambda limiter, 20 per minute per IP, is
                           the tighter control and has the same CGNAT trade-off). Check the counted
                           traffic before blocking, and raise --limit rather than block real users.
travel-flights-bot-control AWSManagedRulesBotControlRuleSet at the COMMON inspection level, scoped to
                           the exact path /api/travel/flights only. OFF unless --bot-control is
                           given because Bot Control is a billed rule group (about $10/month plus
                           $1 per million requests inspected at COMMON level, check current pricing).
                           COUNT by default; --bot-mode block enforces.

Usage (nothing here runs against AWS unless you run it; --offline never calls AWS):
    python scripts/provision_travel_waf.py --offline                  # print the rules, no AWS call
    python scripts/provision_travel_waf.py --dry-run                  # read ACL, print the diff
    python scripts/provision_travel_waf.py --apply                    # converge, COUNT mode
    python scripts/provision_travel_waf.py --apply --mode block --limit 100
    python scripts/provision_travel_waf.py --apply --bot-control
    python scripts/provision_travel_waf.py --rollback --dry-run       # show what would be removed
    python scripts/provision_travel_waf.py --rollback --apply         # remove the rules by name

An omitted --mode / --bot-mode keeps whatever the rule currently uses (COUNT when new), so a re-run
without flags cannot silently turn a blocking rule back into COUNT.
"""
from __future__ import annotations

import argparse
import copy
import json
import sys
import time

REGION = "us-east-1"
ACL_NAME = "wecare-amplify-waf"
ACL_SCOPE = "CLOUDFRONT"

RATE_RULE = "travel-rate-limit-per-ip"
BOT_RULE = "travel-flights-bot-control"
OWNED_RULES = (RATE_RULE, BOT_RULE)
# provision_waf.py uses priorities 0..3. These must not collide with them.
RATE_PRIORITY = 10
BOT_PRIORITY = 11

TRAVEL_PREFIX = "/api/travel/"
FLIGHTS_PATH = "/api/travel/flights"
DEFAULT_LIMIT = 100
MIN_LIMIT = 10  # WAF's own minimum for a rate-based rule
WINDOW_SECONDS = 300


def _visibility(name: str) -> dict:
    return {"SampledRequestsEnabled": True, "CloudWatchMetricsEnabled": True, "MetricName": name}


def _path_match(search: str, position: str) -> dict:
    return {"ByteMatchStatement": {
        "SearchString": search.encode("ascii"),
        "FieldToMatch": {"UriPath": {}},
        "TextTransformations": [{"Priority": 0, "Type": "LOWERCASE"}],
        "PositionalConstraint": position,
    }}


def build_rate_rule(limit: int = DEFAULT_LIMIT, block: bool = False) -> dict:
    """Per-IP rate rule scoped to /api/travel/. Pure; no AWS calls."""
    if not isinstance(limit, int) or limit < MIN_LIMIT:
        raise ValueError(f"limit must be an integer >= {MIN_LIMIT}")
    action = {"Block": {"CustomResponse": {"ResponseCode": 429}}} if block else {"Count": {}}
    return {
        "Name": RATE_RULE,
        "Priority": RATE_PRIORITY,
        "Statement": {"RateBasedStatement": {
            "Limit": limit,
            "EvaluationWindowSec": WINDOW_SECONDS,
            "AggregateKeyType": "IP",
            "ScopeDownStatement": _path_match(TRAVEL_PREFIX, "STARTS_WITH"),
        }},
        "Action": action,
        "VisibilityConfig": _visibility(RATE_RULE),
    }


def build_bot_rule(block: bool = False) -> dict:
    """Bot Control (COMMON) scoped to exactly /api/travel/flights. Pure; no AWS calls."""
    return {
        "Name": BOT_RULE,
        "Priority": BOT_PRIORITY,
        "Statement": {"ManagedRuleGroupStatement": {
            "VendorName": "AWS",
            "Name": "AWSManagedRulesBotControlRuleSet",
            "ManagedRuleGroupConfigs": [{"AWSManagedRulesBotControlRuleSet": {"InspectionLevel": "COMMON"}}],
            "ScopeDownStatement": _path_match(FLIGHTS_PATH, "EXACTLY"),
        }},
        "OverrideAction": {"None": {}} if block else {"Count": {}},
        "VisibilityConfig": _visibility(BOT_RULE),
    }


def rule_is_block(rule: dict | None) -> bool | None:
    """True/False for BLOCK/COUNT, None when the rule is absent."""
    if rule is None:
        return None
    if "Action" in rule:
        return "Block" in rule["Action"]
    return "None" in (rule.get("OverrideAction") or {})


def _by_name(rules: list, name: str) -> dict | None:
    return next((r for r in rules if r.get("Name") == name), None)


def desired_rules(existing: list, *, limit: int, mode: str | None, bot_control: bool,
                  bot_mode: str | None) -> list:
    """The rules this script owns, given the ACL's current rules. Pure.

    mode/bot_mode None keep the current mode (COUNT for a new rule).
    A bot rule that already exists is kept when --bot-control is omitted (rollback removes it);
    it is only added when --bot-control is given.
    """
    current_rate = rule_is_block(_by_name(existing, RATE_RULE))
    block = (mode == "block") if mode else bool(current_rate)
    out = [build_rate_rule(limit, block)]
    current_bot_rule = _by_name(existing, BOT_RULE)
    if bot_control or current_bot_rule is not None:
        bot_block = (bot_mode == "block") if bot_mode else bool(rule_is_block(current_bot_rule))
        out.append(build_bot_rule(bot_block))
    return out


def merge_rules(existing: list, owned: list) -> list:
    """Existing rules with the owned ones replaced/added by name. Others are untouched. Pure."""
    names = {r["Name"] for r in owned}
    merged = [copy.deepcopy(r) for r in existing if r.get("Name") not in names]
    merged.extend(copy.deepcopy(owned))
    taken = {}
    for r in merged:
        if r["Priority"] in taken and taken[r["Priority"]] != r["Name"]:
            raise ValueError(f"priority {r['Priority']} collides: {taken[r['Priority']]} vs {r['Name']}")
        taken[r["Priority"]] = r["Name"]
    return merged


def remove_rules(existing: list, names=OWNED_RULES) -> list:
    """Existing rules minus the named ones. Pure."""
    return [copy.deepcopy(r) for r in existing if r.get("Name") not in set(names)]


def rule_diff(before: list, after: list) -> list:
    """Human-readable change lines between two rule lists. Pure."""
    lines = []
    b = {r["Name"]: r for r in before}
    a = {r["Name"]: r for r in after}
    for name in a:
        if name not in b:
            lines.append(f"add     {name} ({'BLOCK' if rule_is_block(a[name]) else 'COUNT'})")
        elif a[name] != b[name]:
            lines.append(f"update  {name} ({'BLOCK' if rule_is_block(a[name]) else 'COUNT'})")
    for name in b:
        if name not in a:
            lines.append(f"remove  {name}")
    return lines


ROLLBACK_STEPS = """Rollback (the ACL itself is never deleted):
  1. Fastest, one rule: flip it back to COUNT:
       python scripts/provision_travel_waf.py --apply --mode count            (rate rule)
       python scripts/provision_travel_waf.py --apply --bot-mode count        (bot rule)
  2. Remove both rules by name:
       python scripts/provision_travel_waf.py --rollback --dry-run
       python scripts/provision_travel_waf.py --rollback --apply
  3. By hand: WAF console > Web ACLs > Global (CloudFront) > wecare-amplify-waf > Rules >
     delete travel-rate-limit-per-ip and travel-flights-bot-control. Other rules are not touched.
  4. Confirm with: python scripts/provision_waf.py   (report; the four original rules are listed)."""


def _acl(client):
    token = None
    while True:
        kw = {"Scope": ACL_SCOPE, "Limit": 100}
        if token:
            kw["NextMarker"] = token
        page = client.list_web_acls(**kw)
        for acl in page.get("WebACLs", []):
            if acl["Name"] == ACL_NAME:
                return client.get_web_acl(Name=ACL_NAME, Scope=ACL_SCOPE, Id=acl["Id"])
        token = page.get("NextMarker")
        if not token or not page.get("WebACLs"):
            raise SystemExit(f"web ACL {ACL_NAME} not found; run scripts/provision_waf.py --apply first")


UPDATE_KEYS = ("DefaultAction", "Description", "VisibilityConfig", "CustomResponseBodies",
               "CaptchaConfig", "ChallengeConfig", "TokenDomains", "AssociationConfig")


def update_acl(client, got: dict, rules: list) -> None:
    acl = got["WebACL"]
    kwargs = {k: acl[k] for k in UPDATE_KEYS if k in acl}
    client.update_web_acl(Name=ACL_NAME, Scope=ACL_SCOPE, Id=acl["Id"], LockToken=got["LockToken"],
                          Rules=rules, **kwargs)


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--apply", action="store_true", help="write the change (default is read-only)")
    p.add_argument("--dry-run", action="store_true", help="read the ACL and print the diff; never writes")
    p.add_argument("--offline", action="store_true", help="no AWS calls at all; print the rule JSON")
    p.add_argument("--rollback", action="store_true", help="remove the owned rules by name")
    p.add_argument("--limit", type=int, default=DEFAULT_LIMIT, help="requests per IP per 5 minutes")
    p.add_argument("--mode", choices=("count", "block"), help="rate rule action (default: keep, else count)")
    p.add_argument("--bot-control", action="store_true", help="add Bot Control on /api/travel/flights (billed)")
    p.add_argument("--bot-mode", choices=("count", "block"), help="bot rule action (default: keep, else count)")
    args = p.parse_args(argv)
    if args.apply and (args.dry_run or args.offline):
        p.error("--apply cannot be combined with --dry-run or --offline")

    if args.offline:
        existing: list = []
        owned = [] if args.rollback else desired_rules(
            existing, limit=args.limit, mode=args.mode, bot_control=args.bot_control, bot_mode=args.bot_mode)
        print(json.dumps(owned, indent=2, default=lambda b: b.decode("ascii")))
        if args.rollback:
            print(ROLLBACK_STEPS)
        return 0

    import boto3
    from botocore.exceptions import BotoCoreError, ClientError
    client = boto3.client("wafv2", region_name=REGION)
    for attempt in range(3):
        try:
            got = _acl(client)
            before = got["WebACL"]["Rules"]
            if args.rollback:
                after = remove_rules(before)
            else:
                after = merge_rules(before, desired_rules(
                    before, limit=args.limit, mode=args.mode,
                    bot_control=args.bot_control, bot_mode=args.bot_mode))
            diff = rule_diff(before, after)
            kept = [r["Name"] for r in after if r["Name"] not in OWNED_RULES]
            print(f"{ACL_NAME} ({ACL_SCOPE}); untouched rules: {kept}")
            if not diff:
                print("nothing to do")
                print(ROLLBACK_STEPS)
                return 0
            for line in diff:
                print("  " + line)
            if not args.apply:
                print("\n[dry-run] no change made; re-run with --apply to converge")
                print(ROLLBACK_STEPS)
                return 0
            update_acl(client, got, after)
            print("applied")
            print(ROLLBACK_STEPS)
            print("\nVerify the rules see /api/travel traffic: CloudWatch AWS/WAFV2 metric "
                  f"CountedRequests for rule {RATE_RULE} (Region Global/us-east-1, WebACL {ACL_NAME}) "
                  "must move after calling /api/travel/places. If it stays 0, wecare.digital/api "
                  "does not pass through this ACL.")
            return 0
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code")
            if code == "WAFOptimisticLockException" and attempt < 2:
                time.sleep(2)
                continue
            print(f"WAF call failed: {code}", file=sys.stderr)
            return 2
        except BotoCoreError as exc:
            print(f"could not reach WAF: {type(exc).__name__}", file=sys.stderr)
            return 2
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
