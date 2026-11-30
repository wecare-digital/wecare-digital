"""url-shortener: `*` CORS only on public redirects; staff JSON routes use the allowed origin."""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHARED = ROOT / "amplify" / "functions" / "shared"
if str(SHARED) not in sys.path:
    sys.path.insert(0, str(SHARED))

_spec = importlib.util.spec_from_file_location(
    "url_shortener_handler", ROOT / "amplify/functions/core/url-shortener/handler.py")
handler = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(handler)

ACAO = "Access-Control-Allow-Origin"


def _event(origin):
    return {"headers": {"origin": origin}} if origin else {"headers": {}}


def test_json_response_never_gets_wildcard_for_foreign_origin():
    out = handler._scope_cors(_event("https://evil.example"),
                              {"statusCode": 200, "headers": dict(handler.HEADERS), "body": "{}"})
    assert out["headers"][ACAO] == "https://wecare.digital"
    assert out["headers"]["Vary"] == "Origin"


def test_json_response_reflects_app_origin():
    out = handler._scope_cors(_event("https://wecare.digital"),
                              {"statusCode": 200, "headers": dict(handler.HEADERS), "body": "{}"})
    assert out["headers"][ACAO] == "https://wecare.digital"


def test_json_response_without_origin_header_is_not_wildcard():
    out = handler._scope_cors(_event(None), {"statusCode": 400, "headers": dict(handler.HEADERS)})
    assert out["headers"][ACAO] != "*"


def test_public_redirect_keeps_wildcard():
    redirect = {"statusCode": 302, "headers": {**handler.HEADERS, "Location": "https://wecare.digital"}}
    event = {**_event("https://evil.example"), "rawPath": "/prod/r/example",
             "requestContext": {"stage": "prod", "http": {"method": "GET"}}}
    assert handler._scope_cors(event, redirect) is redirect
    assert redirect["headers"][ACAO] == "*"


def test_staff_error_redirect_is_never_wildcard():
    event = {**_event("https://evil.example"), "rawPath": "/prod/links",
             "requestContext": {"stage": "prod", "http": {"method": "GET"}}}
    response = {"statusCode": 302, "headers": {**handler.HEADERS, "Location": "https://wecare.digital/"}}
    out = handler._scope_cors(event, response)
    assert out["headers"][ACAO] == "https://wecare.digital"
    assert out["headers"]["Vary"] == "Origin"


def test_staff_preflight_is_origin_scoped():
    event = {**_event("https://evil.example"), "rawPath": "/links", "httpMethod": "OPTIONS"}
    out = handler.handler(event, None)
    assert out["statusCode"] == 200
    assert out["headers"][ACAO] == "https://wecare.digital"
