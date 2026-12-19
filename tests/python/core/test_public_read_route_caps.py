"""Offline tests for the per-client caps on the anonymous blog-public and catalog-media reads."""
import importlib.util
import json
import pathlib
import sys

import pytest

FUNCTIONS = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions"


def _load(name, rel, extra_path=None):
    if extra_path:
        sys.path.insert(0, str(FUNCTIONS / extra_path))
    try:
        spec = importlib.util.spec_from_file_location(name, FUNCTIONS / rel)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    finally:
        if extra_path:
            sys.path.remove(str(FUNCTIONS / extra_path))
    return mod


def _event(ip, path, method="GET"):
    return {"rawPath": path, "requestContext": {"http": {"method": method, "sourceIp": ip}}, "headers": {}}


@pytest.fixture
def blog(monkeypatch):
    monkeypatch.setenv("BLOG_PUBLIC_IP_PER_MINUTE", "3")
    for name in ("storage", "faq"):
        sys.modules.pop(name, None)
    sys.modules["storage"] = type(sys)("storage")
    sys.modules["faq"] = type(sys)("faq")
    sys.modules["storage"].list_blog_posts = lambda **kw: [{"slug": "a", "title": "A", "secret": "x"}]
    mod = _load("blog_public_under_test", "operations/blog-public/handler.py")
    yield mod
    sys.modules.pop("storage", None)
    sys.modules.pop("faq", None)


def test_blog_list_unchanged_under_cap_then_429(blog):
    for _ in range(3):
        resp = blog.handler(_event("203.0.113.5", "/seo-tools/blog-public"), None)
        assert resp["statusCode"] == 200
        assert json.loads(resp["body"]) == {"ok": True, "posts": [{"slug": "a", "title": "A"}], "total": 1}
    resp = blog.handler(_event("203.0.113.5", "/seo-tools/blog-public"), None)
    assert resp["statusCode"] == 429
    assert json.loads(resp["body"]) == {"ok": False, "error": "Too many requests"}
    assert int(resp["headers"]["Retry-After"]) >= 1 and resp["headers"]["Cache-Control"] == "no-store"
    assert blog.handler(_event("203.0.113.6", "/seo-tools/blog-public"), None)["statusCode"] == 200


def test_blog_non_get_still_405_and_not_counted(blog):
    for _ in range(10):
        assert blog.handler(_event("203.0.113.7", "/seo-tools/blog-public", "POST"), None)["statusCode"] == 405
    assert blog.handler(_event("203.0.113.7", "/seo-tools/blog-public"), None)["statusCode"] == 200


def test_blog_cap_memory_bounded_and_fail_open(blog, monkeypatch):
    monkeypatch.setattr(blog, "_CAP_MAX_CLIENTS", 8)
    for i in range(50):
        blog._over_cap(_event(f"10.0.0.{i}", "/"))
    assert len(blog._cap_slots) <= 8
    assert blog._over_cap(None) == (False, 0)  # malformed event never raises


class _S3Body:
    def read(self):
        return b"png"


@pytest.fixture
def media(monkeypatch):
    monkeypatch.setenv("CATALOG_MEDIA_IP_PER_MINUTE", "2")
    mod = _load("catalog_media_under_test", "ecommerce/catalog-media/handler.py")
    mod.S3 = type("S3", (), {"get_object": lambda self, **kw: {"Body": _S3Body(), "ETag": '"e"'}})()
    return mod


def test_catalog_media_capped_per_client_contract_unchanged(media):
    path = "/catalog-media/thing-4096.png"
    for _ in range(2):
        resp = media.handler(_event("198.51.100.1", path), None)
        assert resp["statusCode"] == 200 and resp["isBase64Encoded"] is True
        assert resp["headers"]["Content-Type"] == "image/png"
    resp = media.handler(_event("198.51.100.1", path), None)
    assert resp["statusCode"] == 429 and resp["body"] == "RATE_LIMITED"
    assert resp["headers"]["Cache-Control"] == "no-store" and int(resp["headers"]["Retry-After"]) >= 1
    assert media.handler(_event("198.51.100.2", path), None)["statusCode"] == 200


def test_catalog_media_invalid_names_do_not_consume_budget(media):
    for _ in range(5):
        assert media.handler(_event("198.51.100.3", "/catalog-media/bad.png"), None)["statusCode"] == 404
    assert media.handler(_event("198.51.100.3", "/catalog-media/thing-4096.png"), None)["statusCode"] == 200


def test_limits_never_unlimited(monkeypatch):
    monkeypatch.setenv("CATALOG_MEDIA_IP_PER_MINUTE", "0")
    assert _load("cm0", "ecommerce/catalog-media/handler.py")._CAP_PER_MINUTE == 120
