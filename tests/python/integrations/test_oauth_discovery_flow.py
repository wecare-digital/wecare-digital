"""The acceptance script run against the real handler behind an emulation of the CloudFront front door.

This is the ChatGPT discovery path end to end, offline: front-door rewrite (the generated rules, not a copy),
API Gateway event shape, Lambda handler, in-memory DynamoDB/KMS. Google itself is only stubbed in the token flow tests.
"""
import importlib.util
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

import pytest

import handler
from conftest import call, full_flow, rpc

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "gen3-front-door"))
SPEC = importlib.util.spec_from_file_location("acc", ROOT / "scripts" / "google_mcp_acceptance.py")
acc = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(acc)
BASE = "https://wecare.digital/api/integrations/google"


def load_discovery_map():
    spec = importlib.util.spec_from_file_location("gen", ROOT / "tools/gen3-front-door/generate.py")
    src = (ROOT / "tools/gen3-front-door/generate.py").read_text()
    start = src.index("OAUTH_DISCOVERY = {")
    return eval(src[start + len("OAUTH_DISCOVERY = "): src.index("}\n", start) + 1])  # noqa: S307 - literal dict from our own file


DISCOVERY = load_discovery_map()


def front_door(strip_discovery=True):
    """fetch() that behaves like CloudFront + API Gateway in front of the Lambda."""
    def fetch(method, url, headers=None, body=None):
        u = urlparse(url)
        path = u.path
        if path in DISCOVERY and strip_discovery:
            path = DISCOVERY[path]
        elif path.startswith("/api/"):
            path = path[4:]
        else:
            return 404, {"content-type": "text/html"}, b"<html>404</html>"   # site 404 (the pre-fix behaviour)
        q = {k: v[0] for k, v in __import__("urllib.parse", fromlist=["parse_qs"]).parse_qs(u.query).items()} or None
        ev = {"rawPath": path, "routeKey": "%s %s" % (method, path), "headers": headers or {}, "queryStringParameters": q,
              "body": body.decode() if body else None, "requestContext": {"http": {"method": method}}}
        r = handler.lambda_handler(ev, None)
        return r["statusCode"], {k.lower(): v for k, v in r["headers"].items()}, (r.get("body") or "").encode()
    return fetch


def test_every_discovery_url_a_client_may_try_works_with_the_front_door_rules(table):
    removed, shortened = [], []
    res = acc.run_checks(front_door(), BASE, register=True, client_hooks=(lambda cid, ttl: shortened.append((cid, ttl)), removed.append))
    assert len(removed) == 1 and shortened == [(removed[0], acc.TEST_CLIENT_TTL)]  # test client capped and deleted
    failed = [r for r in res if not r[1]]
    assert not failed, failed
    assert len(res) >= 20


def test_without_the_front_door_change_path_insertion_probes_fail_but_append_still_works(table):
    res = {n: ok for n, ok, _ in acc.run_checks(front_door(strip_discovery=False), BASE)}
    assert res["AS metadata (RFC 8414 path insertion)"] is False and res["AS metadata (OIDC path insertion)"] is False
    assert res["protected-resource (from challenge)"] and res["AS metadata (OIDC path append)"]  # the fallback the doc relied on


def test_register_without_cleanup_hooks_is_a_failed_check(table):
    res = acc.run_checks(front_door(), BASE, register=True)
    assert [n for n, ok, _ in res if not ok and "removed" in n]
def test_acceptance_detects_a_broken_server(table, monkeypatch):
    import gm_oauth
    real = gm_oauth.authorization_server_metadata
    def bad():
        r = real()
        d = json.loads(r["body"]); d["code_challenge_methods_supported"] = ["plain", "S256"]; d["issuer"] = "https://other"
        r["body"] = json.dumps(d); return r
    monkeypatch.setattr(gm_oauth, "authorization_server_metadata", bad)
    assert [r for r in acc.run_checks(front_door(), BASE) if not r[1]]


def test_discovery_then_full_login_then_mcp_calls_work_in_one_session(net, table):
    """Discovery -> DCR -> authorize -> Google callback -> token -> MCP -> refresh, with ChatGPT's redirect and PKCE."""
    cid, tok = full_flow(net)
    out = json.loads(rpc(tok["access_token"], "tools/list")["body"])["result"]["tools"]
    assert any(t["name"] == "gtm_list_containers" for t in out)
    r = call("POST", "/integrations/google/oauth/token", form={"grant_type": "refresh_token", "client_id": cid, "refresh_token": tok["refresh_token"]})
    assert r["statusCode"] == 200 and json.loads(r["body"])["access_token"] != tok["access_token"]
