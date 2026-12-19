"""Offline tests for the per-client caps on anonymous short-link redirects and /auth/validate."""
import importlib.util
import json
import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[3]
FUNCTIONS = ROOT / "amplify/functions"


def _load(name, rel):
    spec = importlib.util.spec_from_file_location(name, FUNCTIONS / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _event(ip="203.0.113.7", **extra):
    ev = {"requestContext": {"http": {"sourceIp": ip, "method": "GET"}}, "headers": {}}
    ev.update(extra)
    return ev


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def test_local_cap_blocks_after_limit_and_resets_with_window():
    from lambda_utils.local_client_cap import LocalClientCap

    clock = Clock()
    cap = LocalClientCap(3, 60, clock=clock)
    assert [cap.allow("a")[0] for _ in range(3)] == [True, True, True]
    allowed, retry = cap.allow("a")
    assert allowed is False and 1 <= retry <= 61
    assert cap.allow("b")[0] is True  # another client is unaffected
    clock.now += 61
    assert cap.allow("a")[0] is True


def test_local_cap_memory_is_bounded(monkeypatch):
    from lambda_utils import local_client_cap as m

    monkeypatch.setattr(m, "MAX_TRACKED_CLIENTS", 8)
    cap = m.LocalClientCap(5, 60, clock=Clock())
    for i in range(100):
        assert cap.allow(f"ip-{i}")[0] is True
    assert len(cap._slots) <= 8


def test_limit_from_env_never_unlimited(monkeypatch):
    from lambda_utils.local_client_cap import limit_from_env

    for bad in ("", "abc", "0", "-5"):
        monkeypatch.setenv("X_CAP", bad)
        assert limit_from_env("X_CAP", 77) == 77
    monkeypatch.setenv("X_CAP", "12")
    assert limit_from_env("X_CAP", 77) == 12


def test_local_cap_fails_open_on_internal_error():
    from lambda_utils.local_client_cap import LocalClientCap

    def boom():
        raise RuntimeError("clock")

    assert LocalClientCap(1, 60, clock=boom).allow("a") == (True, 0)


@pytest.fixture
def shortener(monkeypatch):
    monkeypatch.setenv("SHORTENER_REDIRECT_PER_MINUTE", "3")
    mod = _load("shortener_under_test", "core/url-shortener/handler.py")
    calls = []
    mod.redirect = lambda code, event: calls.append(code) or {"statusCode": 302, "headers": {"Location": "https://wecare.digital/x"}, "body": ""}
    mod.calls = calls
    return mod


def _r_event(ip, code="abc"):
    return _event(ip, rawPath=f"/r/{code}", path=f"/r/{code}", httpMethod="GET")


def test_redirect_is_capped_per_client_and_keeps_contract_under_cap(shortener):
    for _ in range(3):
        resp = shortener.handler(_r_event("198.51.100.1"), None)
        assert resp["statusCode"] == 302 and resp["headers"]["Location"] == "https://wecare.digital/x"
    resp = shortener.handler(_r_event("198.51.100.1"), None)
    assert resp["statusCode"] == 429 and int(resp["headers"]["Retry-After"]) >= 1
    assert resp["headers"]["Cache-Control"] == "no-store"
    assert len(shortener.calls) == 3  # the over-cap request never reached the lookup
    assert shortener.handler(_r_event("198.51.100.2"), None)["statusCode"] == 302


def test_redirect_cap_does_not_touch_options(shortener):
    ev = _event("198.51.100.9", rawPath="/r/abc", path="/r/abc", httpMethod="OPTIONS")
    for _ in range(10):
        assert shortener.handler(ev, None)["statusCode"] == 200


@pytest.fixture
def validate(monkeypatch):
    monkeypatch.setenv("AUTH_VALIDATE_PER_MINUTE", "2")
    mod = _load("auth_middleware_under_test", "core/auth-middleware/handler.py")
    return mod


def _v_event(ip, body="", headers=None):
    ev = _event(ip, body=body, headers=headers or {})
    ev["requestContext"]["http"]["method"] = "POST"
    return ev


def test_validate_missing_token_contract_unchanged_under_cap(validate):
    resp = validate.handler(_v_event("192.0.2.1"), None)
    assert resp["statusCode"] == 401
    assert json.loads(resp["body"]) == {"error": "No authorization token provided"}


def test_validate_is_capped_before_cognito_is_called(validate):
    class Cognito:
        calls = 0

        class exceptions:
            class NotAuthorizedException(Exception):
                pass

        def get_user(self, **kw):
            Cognito.calls += 1
            raise Cognito.exceptions.NotAuthorizedException()

    validate.cognito = Cognito()
    hdr = {"authorization": "Bearer junk"}
    codes = [validate.handler(_v_event("192.0.2.2", headers=hdr), None)["statusCode"] for _ in range(4)]
    assert codes == [401, 401, 429, 429]
    assert Cognito.calls == 2
    blocked = validate.handler(_v_event("192.0.2.2", headers=hdr), None)
    assert json.loads(blocked["body"])["error"] == "RATE_LIMITED"
    assert int(blocked["headers"]["Retry-After"]) >= 1


def test_validate_rejects_oversized_body_without_parsing(validate):
    resp = validate.handler(_v_event("192.0.2.3", body="x" * (validate.MAX_BODY_BYTES + 1)), None)
    assert resp["statusCode"] == 413
    assert json.loads(resp["body"]) == {"error": "PAYLOAD_TOO_LARGE"}
