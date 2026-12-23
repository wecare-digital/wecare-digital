#!/usr/bin/env python3
"""Authorization register for every API Gateway route in the account (read-only).

    python scripts/audit_api_authorization_register.py generate [--probe]   # rewrite the JSON
    python scripts/audit_api_authorization_register.py verify               # exit 1 on any drift

`generate` reads the live HTTP APIs (apigatewayv2 GetApis/GetRoutes/GetIntegrations/
GetAuthorizers) and each target Lambda's AUTH_SKIP_PATHS through the AWS CLI, applies
the curated per-handler rules below, and resolves every evidence marker to a file and
line in this checkout. It refuses to write if a marker no longer matches the source,
so a recorded control cannot silently outlive the code that implemented it.

`verify` fails when the live route list (API, route key, Lambda target with alias,
gateway authorizer) differs from the register, when a Lambda's AUTH_SKIP_PATHS
differs from the recorded value, when JWT audience/issuer or authorization contracts drift,
or when an evidence marker is no longer in source.
It never calls a route.

Classes: PUBLIC, STAFF, CUSTOMER-OWNER, INTERNAL, PROVIDER-SIGNED. A route with no
control in source is flagged `gap: true`. INTERNAL means a route reachable only with an
internal token; no API route uses one (internal arms are direct-invoke only).
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import pathlib
import re
import subprocess
import sys
import urllib.error
import urllib.request

REGION = "us-east-1"
REPO = pathlib.Path(__file__).resolve().parents[1]
FUNCS = REPO / "amplify" / "functions"
OUT = REPO / "docs" / "continuity" / "API-AUTHORIZATION-REGISTER.json"
SCHEMA = 1
RANK = {"Viewer": 1, "Operator": 2, "Admin": 3}

# --------------------------------------------------------------------------- AWS


def aws(*args: str):
    r = subprocess.run(["aws", *args, "--region", REGION, "--output", "json"],
                       capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"aws {' '.join(args[:2])} failed: {r.stderr.strip()[:200]}")
    return json.loads(r.stdout or "null")


def live_routes() -> tuple[list[dict], dict]:
    rows, skips = [], {}
    for api in sorted(aws("apigatewayv2", "get-apis")["Items"], key=lambda a: a["ApiId"]):
        if api.get("ProtocolType") != "HTTP":
            continue
        aid = api["ApiId"]
        integ = {i["IntegrationId"]: i.get("IntegrationUri", "")
                 for i in aws("apigatewayv2", "get-integrations", "--api-id", aid)["Items"]}
        auths = {a["AuthorizerId"]: a for a in
                 aws("apigatewayv2", "get-authorizers", "--api-id", aid)["Items"]}
        for r in aws("apigatewayv2", "get-routes", "--api-id", aid)["Items"]:
            uri = integ.get((r.get("Target") or "").split("/")[-1], "")
            m = re.search(r"function:([\w\-]+)(?::([\w\-$]+))?$", uri)
            fn, alias = (m.group(1), m.group(2) or "$LATEST") if m else ("", "")
            a = auths.get(r.get("AuthorizerId") or "")
            rows.append({
                "api": aid, "apiName": api.get("Name", ""), "routeKey": r["RouteKey"],
                "routeId": r["RouteId"], "target": f"{fn}:{alias}" if fn else "",
                "function": fn, "gatewayAuth": r.get("AuthorizationType", "NONE"),
                "authorizer": a["Name"] if a else None,
                "authorizerAudience": (a or {}).get("JwtConfiguration", {}).get("Audience"),
                "authorizerIssuer": (a or {}).get("JwtConfiguration", {}).get("Issuer"),
            })
    def skip_paths(fn: str) -> str:
        try:
            cfg = aws("lambda", "get-function-configuration", "--function-name", f"{fn}:live") or {}
        except SystemExit:  # a function without a `live` alias (the inline Dastavez pilot): read $LATEST
            cfg = aws("lambda", "get-function-configuration", "--function-name", fn) or {}
        return (cfg.get("Environment", {}).get("Variables", {}) or {}).get("AUTH_SKIP_PATHS", "")

    names = sorted({r["function"] for r in rows if r["function"]})
    with ThreadPoolExecutor(max_workers=8) as pool:
        skips = dict(zip(names, pool.map(skip_paths, names)))
    rows.sort(key=lambda r: (r["api"], r["routeKey"]))
    return rows, skips


# ----------------------------------------------------------------------- evidence
def source_path(rel: str) -> pathlib.Path:
    """Evidence files are under amplify/functions, except repo-root paths such as scripts/..."""
    return REPO / rel if rel.startswith("scripts/") else FUNCS / rel
def line_of(rel: str, pattern: str) -> int:
    path = source_path(rel)
    text = path.read_text(errors="replace").splitlines()
    rx = re.compile(pattern)
    for i, line in enumerate(text, 1):
        if rx.search(line) and not line.lstrip().startswith("#"):
            return i
    for i, line in enumerate(text, 1):  # comments count only as a last resort
        if rx.search(line):
            return i
    raise LookupError(f"{rel}: no match for /{pattern}/")


def resolve(evs: list[tuple[str, str]]) -> list[dict]:
    return [{"file": f if f.startswith("scripts/") else f"amplify/functions/{f}",
             "line": line_of(f, p), "marker": p} for f, p in evs]


# ------------------------------------------------------------------------- rules
H = "core/{0}/handler.py"
STAFF, PUBLIC, CUSTOMER, PROVIDER = "STAFF", "PUBLIC", "CUSTOMER-OWNER", "PROVIDER-SIGNED"
REQ = r"require_auth\("


def res(cls, controls, evs, role=None, detail=None, replay=None, also=None, notes=None,
        gap=False):
    return {"class": cls, "minStaffRole": role, "roleDetail": detail, "controls": controls,
            "evs": evs, "replayProtection": replay, "alsoServes": also or [],
            "notes": notes, "gap": gap}


def staff(role, evs, detail=None, notes=None, also=None, mfa=False):
    c = ["Cognito staff-pool access token (GetUser + issuer pin + staff app client pin)",
         f"staff group >= {role}"]
    if mfa:
        c.append("Admin MFA enrolment re-checked in handler")
    return res(STAFF, c, evs, role, detail, notes=notes, also=also)


def verb_role(m, get="Viewer", write="Operator", delete=None):
    if m == "GET":
        return get
    if m == "DELETE" and delete:
        return delete
    return write


def rule_for(fn: str, method: str, path: str, rk: str) -> dict:  # noqa: C901
    m = method.upper()
    if m == "OPTIONS":
        main = MAIN.get(fn)
        return res(PUBLIC, ["CORS preflight answered before any auth or data access"],
                   [(main, r"""['"]OPTIONS['"]""")] if main else [],
                   notes="OPTIONS carries no data and cannot be authenticated by a browser.")
    f = fn
    if f == "stack-wecare-url-shortener":
        if path.startswith("/r/"):
            return res(PUBLIC, ["anonymous short-link redirect by design; read-only lookup"],
                       [(H.format("url-shortener"), r'"/r/" in path')])
        role = {"DELETE": "Admin", "POST": "Operator", "PUT": "Operator"}.get(m, "Viewer")
        return staff(role, [(H.format("url-shortener"),
                             r"require_auth\(event, required_role=required_role\)")])
    if f == "wecare-auth-middleware":
        return res(PUBLIC, ["token-introspection endpoint: the credential is the bearer token in the "
                            "request, validated by Cognito GetUser",
                            "staff-session actions require same-origin + X-Wecare-Staff-Session header, "
                            "sealed session cookie and staff access token"],
                   [(H.format("auth-middleware"), r"cognito\.get_user\(AccessToken=token\)"),
                    ("shared/lambda_utils/staff_session.py", r"STAFF_SESSION_ORIGIN_REQUIRED")],
                   notes="Validates a token from ANY Cognito pool (no issuer/client pin) and defaults "
                         "an ungrouped principal to role Viewer in its response body. It grants no "
                         "access itself; do not use its `role` answer as an authorization decision.")
    if f == "wecare-automation-rules":
        return staff(verb_role(m), [(H.format("automation-rules"),
                                     r"require_auth\(event, required_role='Viewer' if method == 'GET'")])
    if f == "wecare-billing":
        return staff("Admin", [("operations/billing/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-blog-public":
        return res(PUBLIC, ["anonymous read of published posts; GET only, slug regex, "
                            "fixed public field allowlist, read-only dedicated Lambda"],
                   [("operations/blog-public/handler.py", r"if method!='GET'"),
                    ("operations/blog-public/handler.py", r"published_only=True")])
    if f == "wecare-bulk-job-control":
        return staff("Admin", [("operations/bulk-job-control/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-bulk-job-create":
        return staff("Admin", [("operations/bulk-job-create/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-bulk-worker":
        return staff("Viewer", [("operations/bulk-worker/handler.py", r"auth_failure = require_auth\(event\)")],
                     detail="any staff group; route only reports status, SQS path has no API context")
    if f == "wecare-catalog-media":
        return res(PUBLIC, ["anonymous approved-artwork read; GET only, exact lowercase *-4096.png "
                            "filename, role limited to GetObject on one S3 prefix"],
                   [("ecommerce/catalog-media/handler.py", r"NAME\.fullmatch\(name\)"),
                    ("ecommerce/catalog-media/handler.py", r'if method != "GET"')])
    if f == "wecare-commerce":
        ck = "ecommerce/checkout/handler.py"
        if path.startswith("/invoices"):
            role = "Viewer" if m == "GET" else "Admin"
            return staff(role, [(ck, r"commerce_invoice_engine\.handler\(event, context\)"),
                                ("payments/invoice-engine/handler.py",
                                 r"required_role = 'Admin' if method in \('POST', 'PUT', 'DELETE'\) else 'Viewer'")],
                         notes="Invoice routes dispatch to the invoice engine before checkout's customer gate. "
                               "POST /invoices/from-payment is also invoked internally by the Razorpay webhook "
                               "(direct invoke, no API context); over HTTP it needs Admin.")
        if path == "/ecommerce/service-prices":
            return res(PUBLIC, ["anonymous price read; GET only, no path/query/body input, "
                                "integer-paise catalogue prices only, edge-cached 60s"],
                       [(ck, r"_service_prices\(origin\)")])
        return res(CUSTOMER, ["customer-pool access token via customer_auth.require_customer "
                              "(issuer-pinned); every action binds to identity.customer_id, never to a "
                              "body-supplied id or phone"],
                   [(ck, r"identity, denied = customer_auth\.require_customer\(event\)")],
                   also=[STAFF] if path == "/ecommerce/checkout" else [],
                   notes=("POST /ecommerce/checkout also serves staff actions (staff-request, "
                          "staff-contribution) behind require_auth Admin + same-route check."
                          if path == "/ecommerce/checkout" else None))
    if f == "wecare-contacts":
        role = "Admin" if m == "DELETE" else ("Operator" if m in ("POST", "PUT") else "Viewer")
        return staff(role, [(H.format("contacts"), r"_auth = require_auth\(event, required_role='Viewer'\)"),
                            (H.format("contacts"), r"denied = require_auth\(event, required_role='Operator'\)")],
                     detail="Viewer for reads; Operator for POST/PUT; Admin+MFA for DELETE, merge, restore, "
                            "unlock, cleanup and erasure actions",
                     mfa=(m == "DELETE"))
    if f == "wecare-conversation-meta":
        return staff(verb_role(m), [(H.format("conversation-meta"),
                                     r"require_auth\(event, required_role='Viewer' if method == 'GET'")])
    if f == "wecare-crm":
        return staff("Viewer" if m == "GET" else "Operator",
                     [(H.format("crm"), r"auth_failure = require_auth\(event\)"),
                      (H.format("crm"), r"require_auth\(event, required_role=WRITE_ROLE\)")])
    if f == "wecare-customer-invoice":
        return res(CUSTOMER, ["customer-pool token (require_customer); invoice lookup keyed on the "
                              "token's customer id; per-customer rate limit"],
                   [("ecommerce/customer-invoice/handler.py", r"customer_auth\.require_customer\(event\)"),
                    ("ecommerce/customer-invoice/handler.py", r"rate_limit\.check_rate_limit\(")])
    if f == "wecare-customer-orders":
        return res(CUSTOMER, ["customer-pool token (require_customer); query keyed on the token's "
                              "Cognito sub; per-customer rate limit"],
                   [("ecommerce/customer-orders/handler.py", r"customer_auth\.require_customer\(event\)"),
                    ("ecommerce/customer-orders/handler.py", r"rate_limit\.check_rate_limit\(")])
    if f == "wecare-customer-profile":
        return res(CUSTOMER, ["customer-pool token (require_customer); the verified session supplies "
                              "phone and owner, body cannot change identity"],
                   [("auth/customer-profile/handler.py", r"customer_auth\.require_customer\(event\)")])
    if f == "wecare-customer-registration":
        return res(PUBLIC, ["pre-session registration door: per-phone/per-IP fail-closed throttle, "
                            "HMAC-peppered OTP challenge with TTL and attempt cap"],
                   [("auth/customer-registration/handler.py", r"No JWT requirement, deliberately"),
                    ("auth/customer-registration/handler.py", r"registration\.begin\(")],
                   also=[CUSTOMER],
                   notes="The consent arm requires a customer-pool token (require_customer). Sends an OTP "
                         "to a caller-supplied phone, bounded only by the throttle.")
    if f == "wecare-customer-session":
        return res(CUSTOMER, ["exact Origin pin (https://wecare.digital)",
                              "refresh/logout need a well-formed session cookie; refresh token is "
                              "KMS-sealed server-side; exchange needs a valid customer access token "
                              "(customer_auth.authenticate)"],
                   [("ecommerce/customer-session/handler.py", r"if origin != ORIGIN"),
                    ("ecommerce/customer-session/handler.py", r"identity = customer_auth\.authenticate\(event\)")])
    if f == "wecare-customer-web-auth":
        return res(PUBLIC, ["pre-session website sign-in state machine: host-only HttpOnly cookie row, "
                            "CSRF token hash, OTP delegated to wecare-customer-registration "
                            "(throttled)", "only (GET /auth/state, POST /auth/step) are served; others 404"],
                   [("auth/customer-web-auth/index.py", r"ROUTES = "),
                    ("auth/customer-web-auth/customer_oauth_web.py", r"csrfHash")])
    if f == "wecare-dlq-replay":
        return staff("Admin" if m == "POST" else "Viewer",
                     [("operations/dlq-replay/handler.py", r"required_role='Admin' if http_method == 'POST'")])
    if f == "wecare-docs-scraper":
        return staff("Admin", [("operations/docs-scraper/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-email-verification":
        return res(PUBLIC, ["pre-session checkout door: per-email/per-IP fail-closed throttle, "
                            "HMAC-peppered OTP challenge, identical response for known/unknown address"],
                   [("auth/email-verification/handler.py", r"No JWT requirement here, deliberately"),
                    ("auth/email-verification/handler.py", r"otp_throttle\.check_and_consume")],
                   notes="Handler comment says the route is listed in AUTH_SKIP_PATHS; the live value is "
                         "empty and the handler never calls require_auth, so the comment is stale.")
    if f == "wecare-google-mcp":
        # Owner-only read-only Google connector with its own OAuth 2.1 server; NOT the
        # retired Workspace MCP. Gateway auth is NONE by design: the Lambda enforces it.
        gm = "integrations/google-mcp/"
        if path.endswith("/mcp"):
            return res(PUBLIC, ["self-authenticating MCP endpoint: opaque OAuth bearer token (sha256 lookup, "
                                "1h expiry) mapped to the owner; 401 + WWW-Authenticate resource_metadata otherwise",
                                "read-only tools only; Origin pinned to chatgpt.com / wecare.digital"],
                       [(gm + "gm_mcp.py", r"resource_metadata=")])
        if "/.well-known/" in path:
            return res(PUBLIC, ["static RFC 8414 / RFC 9728 discovery metadata; no caller data"],
                       [(gm + "gm_oauth.py", r"code_challenge_methods_supported")])
        if path.endswith("/oauth/callback"):
            return res(PUBLIC, ["Google redirect: one-use server state, PKCE, verified Google email must be in "
                                "OWNER_EMAILS and all required scopes granted, else 403 and nothing stored"],
                       [(gm + "gm_common.py", r"OWNER_EMAILS")],
                       replay="one-use state record deleted on first read")
        return res(PUBLIC, ["own OAuth 2.1 authorization server: client + redirect-URI allowlist, PKCE S256 "
                            "mandatory, one-use auth codes, rotating refresh tokens with family revocation"],
                   [(gm + "gm_oauth.py", r"code_challenge_method"),
                    (gm + "gm_oauth.py", r"hmac\.compare_digest\(_s256\(verifier\)")],
                   replay="one-use auth codes and pending state")
    if f == "wecare-ai-workspace":
        # Staff-only AI Workspace API. Gateway auth is NONE by design: the Lambda enforces the staff pool itself.
        aw = "integrations/ai-workspace/handler.py"
        if m == "OPTIONS":
            return res(PUBLIC, ["CORS preflight answered before any auth or data access"], [(aw, r"""method == ['"]OPTIONS['"]""")])
        return staff("Viewer", [(aw, r"middleware\.require_auth\(event, [\"']Viewer[\"']\)")],
                     detail="any staff group reaches the route; every tool is then authorised per role, MFA, "
                            "argument schema, rate limit and (non-read) a recorded approval by a different Admin",
                     notes="Partner and customer tokens are refused by the staff authorizer. The execution mode is chosen "
                           "by the server, never by the request body.", mfa=True)
    if f == "wecare-faq-handler":
        return staff("Viewer", [("core/faq-handler/handler.py", r"_auth = require_auth\(event\)")])
    if f == "wecare-inbound-whatsapp":
        return res(PROVIDER, ["Meta X-Hub-Signature-256 over the raw body, either WABA app secret; "
                              "fails closed when no secret is loaded"],
                   [("messaging/inbound-whatsapp-handler/handler.py",
                     r"meta_signature\.verify\(event, _meta_app_secrets\(\)\)"),
                    ("shared/lambda_utils/meta_signature.py", r"no_app_secret_configured")],
                   replay="per-message lease dedup (webhook_dedup via modules/message_dedup); no timestamp "
                          "window in Meta's scheme",
                   notes="The `action` arms (create_invoice etc.) are refused over HTTP.")
    if f == "wecare-marketing-ads":
        return staff("Admin", [("messaging/marketing-ads/handler.py", r'auth = require_auth\(event, required_role="Admin"\)')])
    if f == "wecare-mattercount":
        return res(CUSTOMER, ["gateway JWT (customer pool us-east-1_46ULYuukt, app client audience)",
                              "handler re-checks iss, client_id, token_use=access, UUID sub, route/API/stage "
                              "binding and Cognito GetUser sub match",
                              "all data keyed on hash(sub): owner partition"],
                   [("core/mattercount/index.mjs", r"claims\?\.iss===ISSUER && claims\.client_id===CLIENT"),
                    ("core/mattercount/index.mjs", r"return hash\(claims\.sub\)")])
    if f == "wecare-media-cleanup":
        return staff("Admin", [("messaging/media-cleanup/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-messages-delete":
        role = "Admin" if "clear-all" in path else "Operator"
        return staff(role, [("core/messages-delete/handler.py", REQ + r"event, required_role='Operator'\)"),
                            ("core/messages-delete/handler.py", REQ + r"event, required_role='Admin'\)")],
                     detail="Operator gate for one message; Admin+MFA, env flag, confirmation token and "
                            "audit row for clear-all and inbox/content-only deletes",
                     mfa=True)
    if f == "wecare-messages-read":
        return staff("Viewer", [("core/messages-read/handler.py", r"_auth = require_auth\(event\)")])
    if f == "wecare-native-catalog-admin":
        return staff("Viewer" if m == "GET" else "Admin",
                     [("ecommerce/native-catalog-admin/handler.py",
                       r'auth = require_auth\(event, required_role="Viewer" if method == "GET" else "Admin"\)')],
                     notes="GET /catalog/products is a staff read, not the public storefront.")
    if f == "wecare-outbound-email":
        return staff("Operator", [("messaging/outbound-email/handler.py",
                                   r"_auth = require_auth\(event, required_role='Operator'\)")],
                     detail="Operator; OPTIONS is answered before auth")
    if f == "wecare-outbound-sms":
        return staff("Operator", [("messaging/outbound-sms/handler.py", r"required_role='Operator'")])
    if f == "wecare-outbound-whatsapp":
        return staff("Operator", [("messaging/outbound-whatsapp/handler.py",
                                   r"auth_result = require_auth\(event, required_role=required_role\)")],
                     detail="Operator for sends; Admin for payment requests; any staff role for "
                            "the bare blockAction=list request (no other fields)")
    if f == "wecare-partner-onboarding":
        if path == "/partners/embedded-signup":
            return res(PROVIDER, ["Meta embedded-signup authorization code, exchanged with Meta using the "
                                  "app secret; Meta must confirm the token covers the submitted WABA and phone",
                                  "per-IP rate limit (2/s)", "existing tenant -> 200 unchanged or 409"],
                       [("messaging/partner-onboarding/handler.py", r"token_resp = _exchange_code\(code\)"),
                        ("messaging/partner-onboarding/handler.py", r"problem = _signup_scope_problem"),
                        ("messaging/partner-onboarding/handler.py", r"check_rate_limit\('partner-onboarding'")],
                       replay="Meta authorization codes are single-use; a repeat for a connected WABA "
                              "returns alreadyConnected and writes nothing",
                       notes="No caller identity: anyone holding a valid Meta code can onboard a WABA they "
                             "control. No staff or customer session is involved.")
        if m == "GET" and path in ("/partners/me", "/partners/messages",
                                    "/partners/billing", "/partners/billing/analytics"):
            return res(STAFF, ["Cognito staff-pool access token (GetUser + issuer pin + staff app client pin)",
                               "staff group >= Viewer or Partner only with matching active tenant assignment"],
                       [("messaging/partner-onboarding/handler.py", r"auth = require_auth\(event, partner_read=True\)"),
                        ("messaging/partner-onboarding/handler.py", r"tenant.get\('partnerSubject'\) != subject"),
                        ("shared/lambda_utils/middleware.py", r"groups == \['Partner'\]")],
                       role="Viewer", also=[CUSTOMER],
                       detail="Partner reads require CONNECTED tenant, matching Cognito sub and custom:partner_waba_id",
                       notes="Partner is not a staff role. Viewer and Partner ignore foreign WABA selectors.")
        role = ("Admin" if (m == "DELETE" or path.endswith("/settings") or
                            (path.endswith("/topup") and m == "POST")) else
                "Operator" if (m == "POST" and (path == "/partners/send" or path.endswith("/topup-order")))
                else "Viewer")
        return staff(role, [("messaging/partner-onboarding/handler.py", r"auth = require_auth\(event\)"),
                            ("messaging/partner-onboarding/handler.py", r"auth = require_auth\(event, required_role='Operator'\)"),
                            ("messaging/partner-onboarding/handler.py", r"auth = require_auth\(event, required_role='Admin'\)")],
                     detail=("Operator; " if role == "Operator" else "any staff group; ") +
                            "non-Admin/Operator callers are scoped to "
                            "custom:partner_waba_id", notes="require_auth refuses a Partner-only principal "
                     "(no staff group), so the tenant-scoped branch is reachable only by staff.")
    if f == "wecare-payments-read":
        return staff("Viewer", [("payments/payments-read/handler.py", REQ + r"event, required_role='Viewer'\)")],
                     detail="Viewer; searching by payer contact needs Operator")
    if f == "wecare-plivo-answer":
        if path in ("/plivo/hangup", "/plivo/events", "/plivo/dial-events", "/plivo/recording"):
            return res(PROVIDER, ["Plivo X-Plivo-Signature-V3 (HMAC-SHA256 over URL+nonce) required; "
                                  "fails closed"],
                       [("messaging/plivo-answer/handler.py", r"'/plivo/hangup':\s+\(_route_hangup,\s+True\)"),
                        ("messaging/plivo-answer/handler.py", r"signature_required_but_absent")],
                       replay="signed nonce, but no nonce store: a captured request can be replayed",
                       )
        return res(PROVIDER, ["Plivo V3 signature when present; otherwise an answer-token query "
                              "parameter (Plivo does not sign answer_url fetches)",
                              "with no token configured the route serves XML at trust NONE and "
                              "suppresses side effects"],
                   [("messaging/plivo-answer/handler.py", r"'/plivo/answer':\s+\(_route_answer,\s+False\)"),
                    ("messaging/plivo-answer/handler.py", r"TRUST_NONE, 'unverified_no_token_configured'")],
                   replay="none (no nonce store)",
                   notes="Weaker than the signed callbacks: unsigned fetch gated by a shared token only.")
    if f == "wecare-product-image-gen":
        return staff("Operator" if m == "POST" else "Viewer",
                     [("ecommerce/product-image-gen/handler.py",
                       r"required_role='Operator' if str\(http_method\)\.upper\(\) == 'POST' else 'Viewer'")])
    if f == "wecare-pstn-softphone":
        return staff("Viewer" if m == "GET" else "Operator",
                     [("messaging/pstn-softphone/handler.py", r"auth_failure = require_auth\(event\)"),
                      ("messaging/pstn-softphone/handler.py", REQ + r"event, required_role=WRITE_ROLE\)")])
    if f == "wecare-push-notifications":
        return staff("Admin", [("messaging/push-notifications/handler.py",
                                r'required_role = "Admin" if any\(segment in path')])
    if f == "wecare-razorpay-webhook":
        return res(PROVIDER, ["X-Razorpay-Signature HMAC over the raw body, compare_digest, fails closed "
                              "when absent or secret unreadable", "provider state is re-fetched from "
                              "Razorpay's API before an order is created"],
                   [("payments/razorpay-webhook/handler.py", r"if not _verify_signature\(body, signature\)"),
                    ("payments/razorpay-webhook/handler.py", r"hmac\.compare_digest\(expected, signature\)")],
                   replay="event-id lease dedup (webhook_dedup.claim_event_lease); no timestamp window",
                   notes="The handler's own comment records that the webhook signing secret is in the "
                         "repository's public git history, so a signature alone proves little; the "
                         "Razorpay API re-verification is the compensating control.")
    if f == "wecare-rcs-dlr":
        if m == "GET":
            return res(PUBLIC, ["health probe returns a fixed {status: ok} body; no data"],
                       [("messaging/rcs-dlr/handler.py", r"if http_method == 'GET'")])
        return res(PROVIDER, ["Sinch HMAC-SHA256 over body + nonce + timestamp with a bounded "
                              "timestamp window, enforced ONLY when wecare/sinch/rcs has a "
                              "webhook_secret (UNVERIFIED today: the key is absent)",
                              "without a secret: only MESSAGE_DELIVERY is processed, status "
                              "update on an existing row only, no contact writes, other event "
                              "types 503; RCS_DLR_REQUIRE_SIGNATURE=true makes it fail closed"],
                   [("messaging/rcs-dlr/handler.py", r"sinch_signature\.verify\(event, secret\)"),
                    ("shared/lambda_utils/sinch_signature.py", r"timestamp_outside_window")],
                   replay="timestamp window; no nonce store",
                   notes="WEAKENED: HMAC is NOT verifying anything today because the Sinch webhook "
                         "secret is not set (owner-accepted 2026-12-15). Unverified mode processes "
                         "MESSAGE_DELIVERY only (status on an existing row, no contact writes) and "
                         "emits WECARE/RcsDlr UnverifiedCallback metrics; every other type returns "
                         "503 (_UNVERIFIED_ALLOWED_EVENTS). After the owner sets webhook_secret, set "
                         "RCS_DLR_REQUIRE_SIGNATURE=true on wecare-rcs-dlr to fail closed.")
    if f == "wecare-rcs-send":
        return staff("Viewer" if m == "GET" else "Operator",
                     [("messaging/rcs-send/handler.py", REQ + r"event, required_role='Viewer'\)"),
                      ("messaging/rcs-send/handler.py", REQ + r"event, required_role='Operator'\)")],
                     detail="Viewer for GET and POST actions list/templates/diagnostics; Operator for "
                            "sends and template changes")
    if f == "wecare-scheduled-messages":
        return staff("Admin", [("messaging/scheduled-messages/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-secure-files":
        sf = "core/secure-files/handler.py"
        cust = (f"{m} {path}" in ("GET /secure-files/mine", "POST /secure-files/dropdocs/attach")
                or re.fullmatch(r"GET /secure-files/dropdocs/\{requestId\}/documents", f"{m} {path}")
                or f"{m} {path}" == "GET /secure-files/{fileId}/download")
        if cust:
            return res(CUSTOMER, ["customer-pool token (get_user + issuer pin to the customer pool)",
                                  "ownership: ownerPhone and customerId must match the token identity "
                                  "(_owned_active_file / _active_entitlement)"],
                       [(sf, r"identity = _customer_identity\(event\)"),
                        (sf, r"item = _owned_active_file\(file_id, identity\)")])
        return staff("Operator", [(sf, r'denied = require_auth\(event, "Operator"\)')],
                     also=[CUSTOMER] if path.endswith("/request-payment") else [],
                     notes=("A customer-pool token on this route is answered 410 (retired)."
                            if path.endswith("/request-payment") else None))
    if f == "wecare-seo-tools":
        return staff("Admin", [("operations/seo-tools/handler.py", REQ + r"event, required_role='Admin'\)")],
                     also=[PUBLIC],
                     notes="GET paths ending /blog-public or containing /blog-public/ are answered "
                           "anonymously by this handler before the Admin gate (published posts only; the "
                           "dedicated wecare-blog-public routes serve the same data and win by specificity).")
    if f == "wecare-service-api":
        return staff("Viewer" if m == "GET" else "Operator",
                     [("core/service-api/handler.py", r"_auth = require_auth\(event, required_role=required_role\)")],
                     detail="Viewer for GET; Operator for writes; Admin for an order cancel command")
    if f == "wecare-service-requests":
        return res(CUSTOMER, ["customer-pool token (require_customer); original-order lookup rejects "
                              "resources not owned by the token's customer id; per-customer rate limit"],
                   [("ecommerce/service-requests/handler.py", r"identity, denied = customer_auth\.require_customer\(event\)"),
                    ("ecommerce/service-requests/handler.py", r"resource does not exist or is not yours")],
                   notes="An INTERNAL activateServiceRequest arm exists but only for direct invokes "
                         "(no requestContext), so it is not reachable through a route.")
    if f == "wecare-site-language":
        return res(PUBLIC, ["anonymous public site translation / language list; request-size caps; "
                            "translate requires an allowlisted Origin header (not authentication)"],
                   [("core/site-language/handler.py", r"def _origin_allowed"),
                    ("core/site-language/handler.py", r"MAX_TOTAL_BYTES")],
                   notes="Provider-metered. The Origin check stops browsers on other sites, not scripts.")
    if f == "wecare-sms-aws":
        return staff({"GET": "Viewer", "DELETE": "Admin"}.get(m, "Operator"),
                     [("messaging/sms-aws/handler.py", r"_auth = require_auth\(event, required_role=required_role\)")])
    if f == "wecare-system-cleanup":
        return staff("Admin", [("operations/system-cleanup/handler.py", REQ + r"event, required_role='Admin'\)")],
                     detail="Admin; POST also needs enrolled MFA", mfa=(m == "POST"))
    if f == "wecare-template-analytics":
        return staff("Viewer", [("messaging/template-analytics/handler.py", r"_auth = require_auth\(event\)")])
    if f == "wecare-vayulok-environment":
        return res(PUBLIC, ["anonymous environmental read proxy; Origin allowlist, India bounds, fixed "
                            "operations, request/upstream byte caps, fail-closed per-IP and global daily request caps"],
                   [("core/vayulok-environment/handler.py", r"def _origin_allowed"),
                    ("core/vayulok-environment/handler.py", r"MAX_REQUEST_BYTES"),
                    ("core/vayulok-environment/handler.py", r"def _enforce_daily_caps")],
                   notes="Origin check is not authentication; upstream calls are provider-metered. Daily caps "
                         "(VAYULOK_DAILY_IP_CAP/VAYULOK_DAILY_GLOBAL_CAP, default 20/500) take effect on deploy.")
    if f == "wecare-voice-aws":
        return staff({"GET": "Viewer", "DELETE": "Admin"}.get(m, "Operator"),
                     [("messaging/voice-aws/handler.py", r"_auth = require_auth\(event, required_role=required_role\)")])
    if f == "wecare-voice-cdr-read":
        return staff("Admin" if m == "DELETE" else "Viewer",
                     [("messaging/voice-cdr-read/handler.py", r"required_role = 'Admin' if http_method in")])
    if f == "wecare-waba-management":
        return staff("Admin", [("messaging/waba-management/handler.py", REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-whatsapp-business-api":
        wb = "messaging/whatsapp-business-api/handler.py"
        if path == "/wa-business/flow-data":
            return res(PROVIDER, ["Meta X-Hub-Signature-256 over the raw body (HTTP 432 on failure, fails "
                                  "closed on verify error)", "AUTH_SKIP_PATHS exempts exactly this path",
                                  "payload is RSA+AES-GCM encrypted and bound to a server-issued flow "
                                  "session (flow_sessions)"],
                       [(wb, r"if not _flow_endpoint_signature_ok\(event, request_id\)"),
                        (wb, r"meta_signature\.verify\(")],
                       replay="flow-session binding; no timestamp or nonce check on the signature")
        role = "Viewer" if m in ("GET",) else "Operator"
        if m == "ANY":
            role, det = "Viewer", ("Viewer for GET; Operator for other methods; Operator on documents/"
                                   "flow-submissions/flow-logs/journey; Admin for writes on catalog, "
                                   "commerce, assigned-users, calling-settings, profile, username")
        else:
            det = None
            if any(x in path for x in ("/documents", "/flow-submissions", "/flow-customer-journey", "/flow-logs")):
                role = "Operator"
            if m != "GET" and any(x in path for x in ("/catalog-products", "/catalog-feed", "/commerce-settings",
                                                        "/assigned-users", "/calling-settings", "/profile", "/username")):
                role = "Admin"
            if "/flow-submissions/update-status" in path:
                det = "Operator; Admin for a returnStage transition"
        return staff(role, [(wb, r"auth_result = require_auth\("), (wb, r"def _require_admin_write"),
                            (wb, r"OPERATOR_PATH_FRAGMENTS = ")], detail=det)
    if f == "wecare-whatsapp-calling":
        wc = "messaging/whatsapp-calling/handler.py"
        if path == "/whatsapp" and m == "POST":
            return res(PROVIDER, ["Meta X-Hub-Signature-256 over the raw body, either app secret; "
                                  "fails closed when no secret is configured"],
                       [(wc, r"if not _verify_webhook_signature\(event, request_id\)"),
                        (wc, r"Never fail open")],
                       replay="per call-event claim (webhook_dedup, call:{callId}:{event})",
                       notes="The _verify_webhook_signature docstring says it fails open without a "
                             "secret; the code returns False. The docstring is stale.")
        if path == "/whatsapp" and m == "GET":
            return res(PROVIDER, ["Meta subscription handshake: hub.verify_token compared with "
                                  "hmac.compare_digest against a Secrets Manager value; fails closed if unset"],
                       [(wc, r"hmac\.compare_digest\(token, expected\)")],
                       replay="none (handshake echoes hub.challenge only)")
        return staff("Admin", [(wc, REQ + r"event, required_role='Admin'\)")])
    if f == "wecare-whatsapp-template-management":
        read = m == "GET" or (m == "POST" and ("/templates/validate" in path or path.rstrip("/").endswith("/refresh")))
        return staff("Viewer" if read else "Admin",
                     [("messaging/whatsapp-template-management/handler.py",
                       r"required_role=None if is_staff_read else 'Admin'")])
    if f == "wecare-whatsapp-voice":
        return staff("Viewer" if m == "GET" else "Admin",
                     [("messaging/whatsapp-voice/handler.py", r"required_role = 'Admin' if http_method in")])
    if f == "wecare-travel-flights":
        tf = "core/travel-flights/handler.py"
        origin = (tf, r"def _origin_allowed")
        if path in ("/travel/places", "/travel/nearest-airports"):
            return res(PUBLIC, ["anonymous read-only typeahead/lookup of Amadeus reference data; Origin "
                                "allowlist (or same-origin Sec-Fetch-Site) is a hotlink guard, not authentication",
                                "keyword ASCII-filtered and length-capped; API Gateway throttle is the backstop"
                                + ("; per-IP fixed-window limit and a daily cap, both fail closed"
                                   if path.endswith("airports") else "")],
                       [origin, (tf, r"return _nearest_airports\(event\)" if path.endswith("airports")
                                 else r"return _places\(event\)")],
                       notes="Upstream Amadeus calls are metered; the key stays in Secrets Manager.")
        if path == "/travel/intent":
            return res(PUBLIC, ["anonymous trip-description parser; Origin allowlist, body <= 1600 bytes, text "
                                "<= 200 chars, exactly one field",
                                "per-IP fixed-window limit and hashed daily AI budget, both fail closed"],
                       [origin, (tf, r'_enforce_ip_rate_limit\(event, "flight-intent"\)')],
                       notes="Spends Bedrock tokens per call; bounded only by the per-IP limit and daily budget.")
        if path == "/travel/click":
            return res(PUBLIC, ["anonymous deep-link click beacon; Origin allowlist, 1 KB body, strict field "
                                "validation, per-IP limit",
                                "stores nothing: one log line and a metric, no IP or user agent"],
                       [origin, (tf, r'_enforce_ip_rate_limit\(event, "travel-click"')])
        if path in ("/travel/staff-records", "/travel/staff-records/status"):
            return staff("Operator", [origin,
                                      (tf, r'require_auth\(event, required_role="Operator"\)'),
                                      (tf, r'in \("Admin", "Operator"\)')],
                         notes="Origin allowlist is checked first, then the staff token. Status changes are "
                               "audited by id, state and role only.")
        if path == "/travel/flights":
            return res(CUSTOMER, ["Origin allowlist (hotlink guard)",
                                  "customer-pool access token (customer_auth.authenticate); 401 "
                                  "VERIFICATION_REQUIRED without it",
                                  "per-IP limit and daily spend caps, fail closed"],
                       [origin, (tf, r"if not _customer_search_authenticated\(event\)"),
                        (tf, r"authenticate\(event\)\.customer_id")],
                       notes="The same Lambda is also invoked directly (IAM) by WhatsApp with an exact "
                             "{f009SenderDigest, queryStringParameters[, f009CheckoutOwner]} event; an HTTP "
                             "event always carries a request envelope, so it cannot take that path.")
        return res(CUSTOMER, ["Origin allowlist (hotlink guard)",
                              "customer-pool access token (customer_auth.authenticate); 401 "
                              "VERIFICATION_REQUIRED without it; records and bookings bind to "
                              "identity.customer_id, never to a body-supplied id"],
                   [origin, (tf, r"identity = authenticate\(event\)"),
                    (tf, r"customer_id=identity\.customer_id")],
                   notes="POST /travel/booking-request also has a per-IP limit; POST /travel/search spends "
                         "the same daily caps as GET /travel/flights.")
    if f == "wecare-travel-share":
        ts = "core/travel-share/handler.py"
        if m == "GET":
            return res(PUBLIC, ["Origin allowlist; returns only the feature flag, CRM flag and consent version"],
                       [(ts, r"return _status\(event\)")])
        return res(CUSTOMER, ["Origin allowlist; kill switch TRAVEL_SHARE_ENABLED",
                              "customer-pool access token checked with Cognito GetUser, then issuer, "
                              "token_use=access and customer app client pinned; the destination phone comes "
                              "from the account, never from the request",
                              "per-phone, per-IP and global daily caps and an idempotency claim, fail closed"],
                   [(ts, r"phone = verified_phone\(event\)"),
                    (ts, r'claims\.get\("client_id"\) != CUSTOMER_CLIENT_ID')])
    if f == "wecare-travel-activities":
        ta = "core/travel-activities/handler.py"
        if path in ("/travel/cities",) or path.startswith("/travel/activities/{"):
            return res(PUBLIC, ["anonymous read-only Amadeus reference/product lookup; Origin allowlist "
                                "(hotlink guard, not authentication)",
                                "daily spend caps, fail closed"],
                       [(ta, r"elif not _origin_allowed\(event\):"), (ta, r"_enforce_daily_caps\(event\)")],
                       notes="No customer check on these two reads; they spend the shared daily caps only.")
        return res(CUSTOMER, ["Origin allowlist (hotlink guard)",
                              "customer-pool access token (customer_auth.authenticate via _customer); 401 "
                              "VERIFICATION_REQUIRED without it",
                              "daily spend caps, fail closed"],
                   [(ta, r"elif not _origin_allowed\(event\):"), (ta, r"identity = _customer\(event\)")])
    if f == "wecare-travel-alerts-unsubscribe":
        ua = "core/travel-alerts-unsubscribe/handler.py"
        return res(PUBLIC, ["possession of the emailed token: <emailKey>.<alertId>.<mac>, mac is an HMAC "
                            "under wecare/travel-alerts-pepper, compared with hmac.compare_digest",
                            "POST refuses a foreign Origin; works regardless of the alerts feature flag so "
                            "consent withdrawal never depends on it"],
                   [(ua, r"if not token or not unsubscribe\(token\)"), (ua, r"hmac\.compare_digest\(mac")],
                   notes="A valid token can only remove the row's address, search and threshold.")
    if f == "wecare-razorpay-shipping-info":
        rs = "payments/razorpay-shipping-info/handler.py"
        return res(PUBLIC, ["anonymous Razorpay Magic Checkout callback with no signature scheme; stateless "
                            "and PII-free: nothing is stored, logs carry counts only",
                            "answer is fixed policy (shipping_fee 0, cod false) from a PIN pattern, so it "
                            "cannot change the amount charged; body <= 32 KB, <= 50 addresses"],
                   [(rs, r"MAX_BODY_BYTES = 32"), (rs, r"FREE_METHOD = ")])
    if f == "wecare-razorpay-abandoned-checkout":
        ra = "payments/razorpay-abandoned-checkout/handler.py"
        return res(PROVIDER, ["Razorpay X-Razorpay-Signature (HMAC-SHA256 over the raw body) is required: a missing "
                              "or wrong signature is 401, an unreadable or unset secret is 503 (fails closed)",
                              "informational only: never changes payment state; PII-safe summary, one "
                              "conditional PutItem per delivery, TTL, body <= 32 KB"],
                   [(ra, r'abandoned_signature_missing'), (ra, r'hmac\.compare_digest\(expected'),
                    (ra, r'ConditionExpression="attribute_not_exists\(eventId\)"')],
                   notes="Signature enforcement added in PR #4042 (previously tagged and never rejected).")
    if f.startswith("wecare-dastavez-sonnet-Draft-") and path == "/dastavez/legal/ai":
        dp = "scripts/dastavez_pilot/handler.py"
        return res(CUSTOMER, ["customer-pool access token (customer_auth.authenticate) whose subject is a "
                              "Cognito sub; 401 signin otherwise",
                              "explicit model consent string in the body; one atomic admission with a global "
                              "daily cap (100) and a per-customer cap (2), no refund on uncertain delivery"],
                   [(dp, r"identity = authenticate\(event\)"), (dp, r"is_cognito_subject\(identity\.subject\)"),
                    (dp, r"for label, maximum in")],
                   notes="Inline CloudFormation function from scripts/dastavez_pilot/stack.py; it has no "
                         "`live` alias, so the route targets $LATEST. Spends Bedrock Sonnet tokens.")
    raise KeyError(f"no authorization rule for {fn} ({rk})")


MAIN = {
    "stack-wecare-url-shortener": H.format("url-shortener"), "wecare-automation-rules": H.format("automation-rules"),
    "wecare-conversation-meta": H.format("conversation-meta"), "wecare-crm": H.format("crm"),
    "wecare-contacts": H.format("contacts"), "wecare-customer-profile": "auth/customer-profile/handler.py",
    "wecare-customer-registration": "auth/customer-registration/handler.py",
    "wecare-email-verification": "auth/email-verification/handler.py",
    "wecare-google-mcp": "integrations/google-mcp/handler.py",
    "wecare-ai-workspace": "integrations/ai-workspace/handler.py",
    "wecare-marketing-ads": "messaging/marketing-ads/handler.py",
    "wecare-partner-onboarding": "messaging/partner-onboarding/handler.py",
    "wecare-rcs-send": "messaging/rcs-send/handler.py", "wecare-site-language": "core/site-language/handler.py",
    "wecare-sms-aws": "messaging/sms-aws/handler.py", "wecare-system-cleanup": "operations/system-cleanup/handler.py",
    "wecare-vayulok-environment": "core/vayulok-environment/handler.py",
    "wecare-travel-flights": "core/travel-flights/handler.py",
}


def build() -> dict:
    rows, skips = live_routes()
    # Gateway-level sanity: a staff rule is only true if nothing is exempted from require_auth.
    allowed_skip = {"wecare-whatsapp-business-api": "/wa-business/flow-data"}
    for fn, v in skips.items():
        if (v or "") != allowed_skip.get(fn, ""):
            raise SystemExit(f"unexpected AUTH_SKIP_PATHS on {fn}: {v!r}; update the rules first")
    routes = []
    for r in rows:
        method, path = r["routeKey"].split(" ", 1)
        rule = rule_for(r["function"], method, path, r["routeKey"])
        if r["gatewayAuth"] == "JWT" and rule["class"] != CUSTOMER:
            raise SystemExit(f"JWT route without a rule that expects it: {r['routeKey']}")
        evidence = resolve(rule.pop("evs"))
        if not evidence and not rule["gap"]:
            raise SystemExit(f"no evidence for {r['routeKey']}")
        if rule["class"] == PUBLIC:
            rule["publicKind"] = "cors-preflight" if method == "OPTIONS" else "anonymous"
        routes.append({**r, "method": method, "path": path, **rule, "evidence": evidence})
    counts: dict[str, int] = {}
    for x in routes:
        counts[x["class"]] = counts.get(x["class"], 0) + 1
    return {
        "schemaVersion": SCHEMA, "region": REGION,
        "account": "775261844268",
        "summary": {
            "routes": len(routes),
            "byApi": {a: sum(1 for x in routes if x["api"] == a) for a in sorted({x["api"] for x in routes})},
            "byGatewayAuth": {k: sum(1 for x in routes if x["gatewayAuth"] == k)
                              for k in sorted({x["gatewayAuth"] for x in routes})},
            "byClass": {c: counts.get(c, 0) for c in (PUBLIC, STAFF, CUSTOMER, "INTERNAL", PROVIDER)},
            "publicBreakdown": {k: sum(1 for x in routes if x.get("publicKind") == k)
                                for k in ("cors-preflight", "anonymous")},
            "gaps": sum(1 for x in routes if x["gap"]),
            "gapRoutes": [f"{x['api']} {x['routeKey']}" for x in routes if x["gap"]],
        },
        "lambdaAuthSkipPaths": {k: v for k, v in sorted(skips.items())},
        "routes": routes,
    }


# ----------------------------------------------------------------------- probes
PROBES = [  # unauthenticated GET, side-effect free by construction: expect 401/403
    ("zllr9lrg7j", "/contacts"), ("zllr9lrg7j", "/messages"), ("zllr9lrg7j", "/payments"),
    ("zllr9lrg7j", "/crm/leads"), ("zllr9lrg7j", "/dlq"), ("zllr9lrg7j", "/bulk/jobs"),
    ("zllr9lrg7j", "/wa-business/profile"), ("zllr9lrg7j", "/wa-business/orders"),
    ("zllr9lrg7j", "/secure-files/mine"), ("zllr9lrg7j", "/invoices"),
    ("zllr9lrg7j", "/docs/sources"),
]


def probe() -> list[dict]:
    out = []
    for api, path in PROBES:
        url = f"https://{api}.execute-api.{REGION}.amazonaws.com/prod{path}"  # stage `prod`
        try:
            code = urllib.request.urlopen(urllib.request.Request(url), timeout=15).status
        except urllib.error.HTTPError as e:
            code = e.code
        except Exception as e:  # noqa: BLE001
            code = type(e).__name__
        out.append({"api": api, "request": f"GET {path}", "status": code,
                    "expected": "401 or 403", "ok": code in (401, 403)})
    return out


# -------------------------------------------------------------------------- main
# Security-sensitive properties that must not change unnoticed. Evidence line numbers
# may move without changing the authorization contract; the markers must still resolve.
CONTRACT_FIELDS = (
    "routeId", "target", "function", "gatewayAuth", "authorizer",
    "authorizerAudience", "authorizerIssuer", "class", "publicKind",
    "minStaffRole", "roleDetail", "controls", "replayProtection", "alsoServes", "gap",
)


def authorization_drift(recorded: dict, candidate: dict) -> list[str]:
    """Compare two registers without AWS calls or route invocations."""
    def index(reg, label):
        out = {}
        for row in reg["routes"]:
            key = (row["api"], row["routeKey"])
            if key in out:
                raise ValueError(f"duplicate {label} route: {key[0]} {key[1]}")
            out[key] = row
        return out

    have, live = index(recorded, "recorded"), index(candidate, "candidate")
    problems = []
    for k in sorted(set(live) - set(have)):
        problems.append(f"live route missing from register: {k[0]} {k[1]}")
    for k in sorted(set(have) - set(live)):
        problems.append(f"register route not live: {k[0]} {k[1]}")
    for k in sorted(set(live) & set(have)):
        for field in CONTRACT_FIELDS:
            old, new = have[k].get(field), live[k].get(field)
            if field in ("authorizerAudience", "alsoServes"):
                old = sorted(old) if isinstance(old, list) else old
                new = sorted(new) if isinstance(new, list) else new
            if old != new:
                problems.append(f"{k[0]} {k[1]}: {field} differs")
    if recorded["lambdaAuthSkipPaths"] != candidate["lambdaAuthSkipPaths"]:
        problems.append("AUTH_SKIP_PATHS differs from recorded baseline")
    return sorted(set(problems))


def verify() -> int:
    reg = json.loads(OUT.read_text())
    # Recompute the classifications and resolve source evidence, not merely the
    # route names. build() is read-only and never invokes an API route.
    try:
        candidate = build()
        problems = authorization_drift(reg, candidate)
    except (LookupError, OSError, ValueError, KeyError) as exc:
        print(f"DRIFT unable to establish current authorization contract: {exc}")
        return 1
    for r in reg["routes"]:
        for e in r["evidence"]:
            try:
                line_of(e["file"].removeprefix("amplify/functions/"), e["marker"])
            except (LookupError, OSError) as exc:
                problems.append(f"{r['api']} {r['routeKey']}: evidence gone: {exc}")
    problems = sorted(set(problems))
    for p in problems:
        print("DRIFT", p)
    print(f"{len(candidate['routes'])} live routes, {len(reg['routes'])} in register, {len(problems)} problem(s)")
    return 1 if problems else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=("generate", "verify"))
    ap.add_argument("--probe", action="store_true", help="also record unauthenticated GET probes")
    a = ap.parse_args()
    if a.cmd == "verify":
        return verify()
    reg = build()
    if a.probe:
        reg["negativeProbes"] = probe()
    elif OUT.exists():
        old = json.loads(OUT.read_text()).get("negativeProbes")
        if old:
            reg["negativeProbes"] = old
    OUT.write_text(json.dumps(reg, indent=1, sort_keys=False) + "\n")
    print(json.dumps(reg["summary"], indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
