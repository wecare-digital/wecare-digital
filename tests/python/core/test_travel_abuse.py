"""Offline tests for travel abuse protection: per-IP limiter, client IP derivation and WAF rule builders.
AWS is fully mocked. Plain unittest so scripts/check_travel_abuse_contracts.py can run it without pytest."""
import importlib.util
import os
import pathlib
import sys
import time
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


try:
    import boto3  # noqa: F401
except ImportError:  # the handler only needs the module to import; every client is mocked
    import types
    _stub = types.ModuleType("boto3")
    _stub.client = lambda *a, **k: mock.MagicMock()
    sys.modules["boto3"] = _stub
    _exc = types.ModuleType("botocore.exceptions")
    _exc.BotoCoreError = _exc.ClientError = Exception
    sys.modules["botocore"] = types.ModuleType("botocore")
    sys.modules["botocore.exceptions"] = _exc

with mock.patch.dict(os.environ, {"AWS_DEFAULT_REGION": "us-east-1"}):
    h = _load("travel_flights_under_test", "amplify/functions/core/travel-flights/handler.py")
waf = _load("provision_travel_waf_under_test", "scripts/provision_travel_waf.py")


def ev(ip="1.2.3.4", xff=None):
    headers = {"X-Forwarded-For": xff} if xff is not None else {}
    return {"requestContext": {"http": {"sourceIp": ip}}, "headers": headers}


class IpDerivation(unittest.TestCase):
    def test_default_ignores_forwarded_header(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(h._source_ip(ev("10.0.0.1", "9.9.9.9")), "10.0.0.1")

    def test_trusted_uses_rightmost_hop_not_client_supplied_left(self):
        env = {"TRAVEL_TRUST_FORWARDED_FOR": "true"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(h._source_ip(ev("10.0.0.1", "6.6.6.6, 203.0.113.9")), "203.0.113.9")

    def test_two_trusted_hops(self):
        env = {"TRAVEL_TRUST_FORWARDED_FOR": "true", "TRAVEL_TRUSTED_PROXY_HOPS": "2"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(h._source_ip(ev("10.0.0.1", "6.6.6.6, 203.0.113.9, 198.51.100.2")), "203.0.113.9")

    def test_falls_back_to_peer_when_header_missing_short_or_invalid(self):
        env = {"TRAVEL_TRUST_FORWARDED_FOR": "true", "TRAVEL_TRUSTED_PROXY_HOPS": "2"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertEqual(h._source_ip(ev("10.0.0.1")), "10.0.0.1")
            self.assertEqual(h._source_ip(ev("10.0.0.1", "203.0.113.9")), "10.0.0.1")
            self.assertEqual(h._source_ip(ev("10.0.0.1", "x, not-an-ip")), "10.0.0.1")

    def test_ipv6_normalised(self):
        with mock.patch.dict(os.environ, {"TRAVEL_TRUST_FORWARDED_FOR": "1"}, clear=True):
            self.assertEqual(h._source_ip(ev("10.0.0.1", "2001:DB8:0:0:0:0:0:1")), "2001:db8::1")

    def test_lowercase_header_name(self):
        e = {"requestContext": {"http": {"sourceIp": "10.0.0.1"}}, "headers": {"x-forwarded-for": "203.0.113.9"}}
        with mock.patch.dict(os.environ, {"TRAVEL_TRUST_FORWARDED_FOR": "true"}, clear=True):
            self.assertEqual(h._source_ip(e), "203.0.113.9")


class Limiter(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.counts = {}
        env = {"TRAVEL_DAILY_CAP_ENFORCE": "true", "TRAVEL_IP_PER_MINUTE": "3"}
        p = mock.patch.dict(os.environ, env, clear=True)
        p.start()
        self.addCleanup(p.stop)

        def bump(counter_id, now, ttl=h.COUNTER_TTL_SECONDS):
            self.calls.append((counter_id, ttl))
            self.counts[counter_id] = self.counts.get(counter_id, 0) + 1
            return self.counts[counter_id]
        b = mock.patch.object(h, "_bump", bump)
        b.start()
        self.addCleanup(b.stop)

    def test_allows_up_to_limit_then_rate_limited_with_retry_after(self):
        for _ in range(3):
            h._enforce_ip_rate_limit(ev())
        with self.assertRaises(h.RateLimited) as ctx:
            h._enforce_ip_rate_limit(ev())
        self.assertTrue(1 <= ctx.exception.retry_after <= 60)

    def test_buckets_are_per_ip_with_short_ttl(self):
        h._enforce_ip_rate_limit(ev("1.1.1.1"))
        h._enforce_ip_rate_limit(ev("2.2.2.2"))
        ids = [c for c, _ in self.calls]
        self.assertEqual(len(set(ids)), 2)
        self.assertTrue(all(":ipmin:" in i for i in ids))
        self.assertTrue(all(t == 600 for _, t in self.calls))

    def test_fail_closed_when_counter_unavailable(self):
        with mock.patch.object(h, "_bump", side_effect=RuntimeError("ddb down")):
            with self.assertRaises(h.SpendCapUnavailable):
                h._enforce_ip_rate_limit(ev())

    def test_disabled_without_enforce_flag_and_bad_env_uses_default(self):
        with mock.patch.dict(os.environ, {"TRAVEL_DAILY_CAP_ENFORCE": ""}, clear=True):
            h._enforce_ip_rate_limit(ev())
        self.assertEqual(self.calls, [])
        with mock.patch.dict(os.environ, {"TRAVEL_IP_PER_MINUTE": "0"}, clear=True):
            self.assertEqual(h._cap("TRAVEL_IP_PER_MINUTE", 20), 20)

    def test_flights_returns_rate_limited_429_before_daily_cap_and_upstream(self):
        day_calls = []
        orig = h._enforce_daily_caps
        with mock.patch.object(h, "_enforce_daily_caps", lambda e: day_calls.append(1) or orig(e)), \
                mock.patch.object(h, "_get", side_effect=AssertionError("upstream must not be called")):
            future = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 86400 * 30))
            event = ev()
            event.update({"rawPath": "/api/travel/flights",
                          "requestContext": {"http": {"sourceIp": "1.2.3.4", "method": "GET"}},
                          "headers": {"sec-fetch-site": "same-origin"},
                          "queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": future}})
            for _ in range(3):
                h._enforce_ip_rate_limit(event)
            day_calls.clear()
            reply = h.handler(event, None)
        self.assertEqual(reply["statusCode"], 429)
        self.assertIn('"rate_limited"', reply["body"])
        self.assertIn("retryAfterSeconds", reply["body"])
        self.assertIn("Retry-After", reply["headers"])
        self.assertEqual(day_calls, [])


class WafBuilders(unittest.TestCase):
    def test_rate_rule_scoped_to_travel_prefix_count_by_default(self):
        r = waf.build_rate_rule()
        stmt = r["Statement"]["RateBasedStatement"]
        self.assertEqual(stmt["Limit"], 100)
        self.assertEqual(stmt["EvaluationWindowSec"], 300)
        self.assertEqual(stmt["AggregateKeyType"], "IP")
        bm = stmt["ScopeDownStatement"]["ByteMatchStatement"]
        self.assertEqual((bm["SearchString"], bm["PositionalConstraint"]), (b"/api/travel/", "STARTS_WITH"))
        self.assertIn("Count", r["Action"])
        self.assertIn("Block", waf.build_rate_rule(block=True)["Action"])

    def test_rate_rule_rejects_tiny_limit(self):
        with self.assertRaises(ValueError):
            waf.build_rate_rule(5)

    def test_bot_rule_common_level_flights_only_count_by_default(self):
        r = waf.build_bot_rule()
        s = r["Statement"]["ManagedRuleGroupStatement"]
        self.assertEqual(s["Name"], "AWSManagedRulesBotControlRuleSet")
        self.assertEqual(s["ManagedRuleGroupConfigs"][0]["AWSManagedRulesBotControlRuleSet"]["InspectionLevel"], "COMMON")
        bm = s["ScopeDownStatement"]["ByteMatchStatement"]
        self.assertEqual((bm["SearchString"], bm["PositionalConstraint"]), (b"/api/travel/flights", "EXACTLY"))
        self.assertIn("Count", r["OverrideAction"])
        self.assertIn("None", waf.build_bot_rule(block=True)["OverrideAction"])

    def existing(self):
        return [{"Name": "rate-limit-per-ip", "Priority": 0}, {"Name": "AWSManagedRulesAmazonIpReputationList", "Priority": 1},
                {"Name": "AWSManagedRulesKnownBadInputsRuleSet", "Priority": 2},
                {"Name": "AWSManagedRulesCommonRuleSet", "Priority": 3}]

    def test_bot_rule_off_unless_flag(self):
        names = [r["Name"] for r in waf.desired_rules([], limit=100, mode=None, bot_control=False, bot_mode=None)]
        self.assertEqual(names, [waf.RATE_RULE])
        names = [r["Name"] for r in waf.desired_rules([], limit=100, mode=None, bot_control=True, bot_mode=None)]
        self.assertEqual(names, [waf.RATE_RULE, waf.BOT_RULE])

    def test_merge_preserves_existing_rules_and_is_idempotent(self):
        before = self.existing()
        once = waf.merge_rules(before, waf.desired_rules(before, limit=100, mode=None, bot_control=True, bot_mode=None))
        for r in before:
            self.assertIn(r, once)
        twice = waf.merge_rules(once, waf.desired_rules(once, limit=100, mode=None, bot_control=True, bot_mode=None))
        self.assertEqual(once, twice)
        self.assertEqual(waf.rule_diff(once, twice), [])

    def test_rerun_without_mode_keeps_block(self):
        blocking = [waf.build_rate_rule(block=True)]
        again = waf.desired_rules(blocking, limit=100, mode=None, bot_control=False, bot_mode=None)
        self.assertTrue(waf.rule_is_block(again[0]))
        back = waf.desired_rules(blocking, limit=100, mode="count", bot_control=False, bot_mode=None)
        self.assertFalse(waf.rule_is_block(back[0]))

    def test_rollback_removes_only_owned_rules(self):
        before = self.existing()
        merged = waf.merge_rules(before, waf.desired_rules(before, limit=100, mode=None, bot_control=True, bot_mode=None))
        self.assertEqual(waf.remove_rules(merged), before)

    def test_priorities_do_not_collide_with_provision_waf(self):
        pw = _load("provision_waf_under_test", "scripts/provision_waf.py")
        used = {r["Priority"] for r in pw.AMPLIFY_RULES}
        self.assertFalse(used & {waf.RATE_PRIORITY, waf.BOT_PRIORITY})

    def test_rule_names_unique_and_owned(self):
        self.assertEqual(set(waf.OWNED_RULES), {waf.RATE_RULE, waf.BOT_RULE})


if __name__ == "__main__":
    unittest.main()
