"""Provisioner behaviour with fake API Gateway / Lambda clients (no AWS calls)."""
import sys
from pathlib import Path

import pytest

pytest.importorskip("botocore")
from botocore.exceptions import ClientError  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
from scripts import provision_google_mcp as prov  # noqa: E402


class FakeGw:
    def __init__(self, integrations=(), routes=(), stage_settings=None, page=2):
        self.integrations, self.routes, self.page = list(integrations), list(routes), page
        self.stage_settings = stage_settings or {}
        self.created, self.updated = [], []

    def _page(self, items, kw):
        start = int(kw.get("NextToken") or 0)
        chunk = items[start:start + self.page]
        out = {"Items": chunk}
        if start + self.page < len(items):
            out["NextToken"] = str(start + self.page)
        return out

    def get_integrations(self, **kw):
        return self._page(self.integrations, kw)

    def get_routes(self, **kw):
        return self._page(self.routes, kw)

    def create_integration(self, **kw):
        self.created.append(("integration", kw))
        return {"IntegrationId": "new1"}

    def create_route(self, **kw):
        self.created.append(("route", kw["RouteKey"]))

    def get_stage(self, **kw):
        return {"RouteSettings": self.stage_settings}

    def update_stage(self, **kw):
        self.updated.append(kw)


class FakeLam:
    def __init__(self, cfg=None, concurrency=None):
        self.cfg, self.concurrency, self.put = cfg, concurrency, []

    def get_function_configuration(self, FunctionName):
        if self.cfg is None:
            raise ClientError({"Error": {"Code": "ResourceNotFoundException"}}, "GetFunctionConfiguration")
        return self.cfg

    def get_function_concurrency(self, FunctionName):
        return {"ReservedConcurrentExecutions": self.concurrency} if self.concurrency else {}

    def put_function_concurrency(self, **kw):
        self.put.append(kw)


GOOD_CFG = {"Role": prov.ROLE_ARN, "Handler": prov.HANDLER, "Runtime": prov.RUNTIME}


def _integration():
    return {"IntegrationId": "int1", "IntegrationUri": prov.ALIAS_ARN}


def test_routes_found_beyond_first_page_are_not_recreated():
    # Our integration and all our routes sit after several unrelated rows (page size 2).
    noise = [{"IntegrationId": f"x{i}", "IntegrationUri": "arn:other"} for i in range(5)]
    routes = [{"RouteKey": f"GET /other/{i}", "Target": "integrations/x0"} for i in range(5)]
    routes += [{"RouteKey": r, "Target": "integrations/int1"} for r in prov.ROUTES]
    gw = FakeGw(noise + [_integration()], routes)
    assert prov.ensure_routes(gw, prov.Plan(apply=True), target_exists=True) == 0
    assert gw.created == []


def test_route_with_other_target_is_conflict_and_nothing_is_created():
    routes = [{"RouteKey": prov.ROUTES[0], "Target": "integrations/someone-else"}]
    gw = FakeGw([_integration()], routes)
    assert prov.ensure_routes(gw, prov.Plan(apply=True), target_exists=True) == 1
    assert gw.created == []


def test_main_exits_nonzero_and_never_prints_done_on_conflict(monkeypatch, capsys):
    gw = FakeGw([_integration()], [{"RouteKey": prov.ROUTES[0], "Target": "integrations/other"}])

    class Sess:
        def __init__(self, **kw):
            pass

        def client(self, name):
            if name == "sts":
                return type("S", (), {"get_caller_identity": lambda self: {
                    "Arn": "arn:aws:sts::%s:assumed-role/x/y" % prov.ACCOUNT, "Account": prov.ACCOUNT}})()
            if name == "lambda":
                return FakeLam(GOOD_CFG, prov.RESERVED_CONCURRENCY)
            if name == "apigatewayv2":
                return gw
            return object()
    import boto3
    monkeypatch.setattr(boto3, "Session", Sess)
    monkeypatch.setattr(prov, "verify_stack", lambda cfn, plan: {})
    monkeypatch.setattr(prov, "ensure_alias", lambda lam, plan, exists: True)
    monkeypatch.setattr(prov, "ensure_permissions", lambda lam, plan, can_read: None)
    assert prov.main(["--apply", "--owner-email", "o@example.com"]) == 1
    out = capsys.readouterr()
    assert "Done" not in out.out and "Done" not in out.err
    assert gw.updated == [] and gw.created == []


@pytest.mark.parametrize("field,value", [("Role", "arn:aws:iam::1:role/other"), ("Handler", "x.y"), ("Runtime", "python3.12")])
def test_existing_function_with_different_config_exits(field, value):
    cfg = dict(GOOD_CFG, **{field: value})
    with pytest.raises(SystemExit) as e:
        prov.ensure_function(FakeLam(cfg), prov.Plan(apply=True), "o@example.com")
    assert e.value.code not in (0, None) and field in str(e.value.code)


def test_existing_function_ok_sets_reserved_concurrency():
    lam = FakeLam(GOOD_CFG)
    assert prov.ensure_function(lam, prov.Plan(apply=True), "o@example.com") is True
    assert lam.put == [{"FunctionName": prov.FUNCTION_NAME, "ReservedConcurrentExecutions": 5}]
    lam = FakeLam(GOOD_CFG, concurrency=5)
    prov.ensure_function(lam, prov.Plan(apply=True), "o@example.com")
    assert lam.put == []


def test_dry_run_does_not_set_concurrency_or_stage():
    lam, gw = FakeLam(GOOD_CFG), FakeGw()
    prov.ensure_function(lam, prov.Plan(apply=False), "o@example.com")
    prov.ensure_throttling(gw, prov.Plan(apply=False))
    assert lam.put == [] and gw.updated == []


def test_throttling_preserves_existing_keys_and_only_adds_ours():
    existing = {"GET /travel/places": {"DetailedMetricsEnabled": True, "ThrottlingRateLimit": 10.0, "ThrottlingBurstLimit": 20},
                "POST /auth/validate": {"ThrottlingRateLimit": 10.0, "ThrottlingBurstLimit": 20}}
    gw = FakeGw(stage_settings=existing)
    prov.ensure_throttling(gw, prov.Plan(apply=True))
    (call,) = gw.updated
    assert call["StageName"] == prov.STAGE and set(call) == {"ApiId", "StageName", "RouteSettings"}
    rs = call["RouteSettings"]
    for k, v in existing.items():
        assert rs[k] == v
    assert set(rs) - set(existing) == set(prov.ROUTE_THROTTLES)
    assert rs["POST /integrations/google/oauth/register"] == {"ThrottlingRateLimit": 1.0, "ThrottlingBurstLimit": 2}
    for k in ("GET /integrations/google/oauth/authorize", "GET /integrations/google/oauth/callback",
              "POST /integrations/google/oauth/token"):
        assert rs[k] == {"ThrottlingRateLimit": 2.0, "ThrottlingBurstLimit": 5}
    assert rs["POST /integrations/google/mcp"] == {"ThrottlingRateLimit": 10.0, "ThrottlingBurstLimit": 20}


def test_throttling_idempotent():
    gw = FakeGw(stage_settings=prov.merged_route_settings({}))
    prov.ensure_throttling(gw, prov.Plan(apply=True))
    assert gw.updated == []


def test_every_route_has_a_throttle():
    assert set(prov.ROUTE_THROTTLES) == set(prov.ROUTES)


def test_default_redirect_env_matches_handler_default():
    sys.path.insert(0, str(ROOT / "amplify" / "functions" / "integrations" / "google-mcp"))
    import gm_common
    assert prov.static_env("o@example.com")["ALLOWED_CLIENT_REDIRECTS"] == gm_common.DEFAULT_REDIRECTS
