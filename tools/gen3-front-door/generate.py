#!/usr/bin/env python3
"""Generate amplify/infra/gen3-front-door.json from customHttp.yml and the routing rules below.

The CloudFront front door in front of the Amplify Gen 3 site reproduces what the retired classic
Amplify Hosting app did with its customRules and customHttp.yml (the classic notes below are history):

  * /api/*  -> API Gateway zllr9lrg7j stage prod, `/api` stripped        (classic: /api/<*> -> /prod/<*>)
  * /r/*    -> API Gateway zllr9lrg7j stage prod, path kept              (classic: /r/<*>   -> /prod/r/<*>)
  * /auth/state and /auth/step -> API Gateway rcjr7v32bd ($default)      (classic: exact rewrites)
  * /get/*  -> CloudFront d1kf2rchz7yras, `/get` stripped                (classic: /get/<*> -> /<*>)
  * slash-less path -> 301 to the slash form, unknown path -> HTML 404 page
  * the security headers of customHttp.yml, per path

Usage: python3 tools/gen3-front-door/generate.py > amplify/infra/gen3-front-door.json
       python3 tools/gen3-front-door/generate.py --check   (fails when the committed template drifted)
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "amplify/infra/gen3-front-door.json"

# No path redirects: retired /dastavez/drafting and /dastavez/legal-reference answer with the origin 404.
REDIRECTS = {}
SECURITY_KEYS = ("X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy",
                 "Strict-Transport-Security", "Content-Security-Policy")
# assetlinks.json (Android) is JSON at the origin; it is listed so it stays application/json.
JSON_PATHS = ["/.well-known/assetlinks.json"]
API_STAGE = "/prod"
GTM_GATEWAY_PATH = "/xnsn"  # Measurement path; must match NEXT_PUBLIC_GTM_GATEWAY_PATH and the Google tag gateway setting.
GTM_GATEWAY_ORIGIN = "GTM-TXZ8JT78.fps.goog"


def rules() -> list[dict]:
    return yaml.safe_load((ROOT / "customHttp.yml").read_text())["customHeaders"]


def headers_of(rule: dict) -> dict[str, str]:
    return {h["key"]: h["value"] for h in rule["headers"]}


def glob_regex(pattern: str) -> str:
    """Amplify glob: `**/` any depth, `**` anything, `*` anything except `/`."""
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out += "(?:.*/)?"
            i += 3
        elif pattern.startswith("**", i):
            out += ".*"
            i += 2
        elif pattern[i] == "*":
            out += "[^/]*"
            i += 1
        else:
            out += re.escape(pattern[i])
            i += 1
    return "^" + out + "$"


def cache_rules(rs: list[dict]) -> list[list[str]]:
    """Ordered [regex, Cache-Control] pairs; the last match wins, as in customHttp.yml.

    Adjacent rules with the same value are merged into one alternation (the 25 page-section rules), which
    keeps the CloudFront Function under its 10 KB limit without changing which rule wins.
    """
    out: list[list[str]] = []
    for r in rs:
        h = headers_of(r)
        if "Cache-Control" not in h:
            continue
        rx = glob_regex(r["pattern"])
        if out and out[-1][1] == h["Cache-Control"]:
            out[-1][0] += "|" + rx
        else:
            out.append([rx, h["Cache-Control"]])
    return out


def variant(rs: list[dict], pattern: str) -> dict[str, str]:
    rule = next(r for r in rs if r["pattern"] == pattern)
    return {k: v for k, v in headers_of(rule).items() if k in SECURITY_KEYS}


def rhp(name: str, comment: str, h: dict[str, str], csp: str | None = None) -> dict:
    """Response headers policy with the security headers of customHttp.yml.
    HSTS is `max-age=N` with optional `; includeSubDomains`; never preload. With `csp` the policy also carries the
    Content-Security-Policy (Override, as the functions did). A viewer-response CloudFront Function does not run on origin
    4xx/5xx responses, a response headers policy does, so the proxied API behaviours (no path variants) take the CSP
    from the policy (ApiSecurityHeaders). The site behaviours have per-path CSP variants that one policy cannot express,
    so their CSP stays in the CloudFront Functions below (CSP_PRELUDE) and SecurityHeaders carries none: a response
    never gets two CSP headers. The CSP length quota (L-E9944CCE) is 4000.
    """
    if csp is not None:
        assert len(csp.encode()) <= 4000, "CSP exceeds response headers policy quota L-E9944CCE"
    m = re.fullmatch(r"max-age=(\d+)(; includeSubDomains)?", h["Strict-Transport-Security"])
    hsts, subdomains = int(m.group(1)), bool(m.group(2))
    security = {
                "ContentTypeOptions": {"Override": True},
                "FrameOptions": {"FrameOption": h["X-Frame-Options"], "Override": True},
                "ReferrerPolicy": {"ReferrerPolicy": h["Referrer-Policy"], "Override": True},
                "StrictTransportSecurity": {"AccessControlMaxAgeSec": hsts, "IncludeSubdomains": subdomains,
                                            "Preload": False, "Override": True},
    }
    if csp is not None:
        security["ContentSecurityPolicy"] = {"ContentSecurityPolicy": csp, "Override": True}
    return {
        "Type": "AWS::CloudFront::ResponseHeadersPolicy",
        "Properties": {"ResponseHeadersPolicyConfig": {
            "Name": {"Fn::Sub": "${AWS::StackName}-" + name}, "Comment": comment,
            "SecurityHeadersConfig": security,
            "CustomHeadersConfig": {"Items": [
                {"Header": "Permissions-Policy", "Value": h["Permissions-Policy"], "Override": True},
            ]},
        }},
    }


# Shared by the request function (generated redirects) and the response functions. %(...)s are JSON literals.
CSP_PRELUDE = r"""var CSP = %(csp)s;
var CSP_BY_NAME = %(by_name)s;
var CSP_VARIANTS = %(variants)s;
var PLAIN = %(plain)s;
function cspFor(uri) {
  for (var i = 0; i < CSP_VARIANTS.length; i++) { if (new RegExp(CSP_VARIANTS[i][0]).test(uri)) { return CSP_BY_NAME[CSP_VARIANTS[i][1]]; } }
  return CSP;
}
// Only the production host may be indexed; any other host name and any *.cloudfront.net name are copies.
function setSecurity(headers, uri, host) {
  if (host !== 'wecare.digital') { headers['x-robots-tag'] = { value: 'noindex, nofollow' }; }
  if (CSP !== null) { headers['content-security-policy'] = { value: cspFor(uri) }; }
  for (var k in PLAIN) { headers[k] = { value: PLAIN[k] }; }
}
"""


REQUEST_FUNCTION = r"""var REDIRECTS = %(redirects)s;
function qs(request) {
  var parts = [];
  for (var k in request.querystring) {
    var e = request.querystring[k];
    if (e.multiValue) { for (var i = 0; i < e.multiValue.length; i++) { parts.push(k + '=' + e.multiValue[i].value); } }
    else { parts.push(e.value === '' ? k : k + '=' + e.value); }
  }
  return parts.length ? '?' + parts.join('&') : '';
}
function redirect(location, json, uri, host) {
  var h = { location: { value: location } };
  setSecurity(h, uri, host);
  if (json) { h['content-type'] = { value: 'application/json' }; }
  return { statusCode: 301, statusDescription: 'Moved Permanently', headers: h };
}
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  var host = request.headers.host ? request.headers.host.value : '';
  if (host === 'www.wecare.digital') { return redirect('https://wecare.digital' + uri + qs(request), false, uri, host); }
  if (REDIRECTS[uri]) { return redirect(REDIRECTS[uri] + qs(request), false, uri, host); }
  if (uri.charAt(uri.length - 1) !== '/' && uri.substring(uri.lastIndexOf('/') + 1).indexOf('.') === -1) {
    return redirect(uri + '/' + qs(request), false, uri, host);
  }
  return request;
}
"""

# Proxied requests. Several Lambdas (website-auth, customer-web-auth, site-language, travel-*) accept only the Origin
# https://wecare.digital, which a test hostname cannot send. While Hostname differs from the production host, this
# function presents the production Origin/Referer to the API origin so the real handlers run unchanged. At cut-over
# (Hostname == wecare.digital) the parameter is empty and the function only strips the /api prefix.
PROXY_FUNCTION = r"""var VIEWER = '${Hostname}';
var PRESENT_AS = '${ViewerOriginRewrite}';
function handler(event) {
  var request = event.request;
  request.uri = request.uri.replace(/^\/api(\/|$)/, '/') || '/';
  if (PRESENT_AS) {
    var h = request.headers;
    if (h.origin && h.origin.value === 'https://' + VIEWER) { h.origin = { value: PRESENT_AS }; }
    if (h.referer && h.referer.value.indexOf('https://' + VIEWER) === 0) {
      h.referer = { value: PRESENT_AS + h.referer.value.substring(('https://' + VIEWER).length) };
    }
  }
  return request;
}
"""

# OAuth/MCP discovery for wecare-google-mcp. Clients that build the metadata URL by RFC 8414 / RFC 9728 path insertion
# ask the site root for /.well-known/<doc>/api/integrations/google..., which the site would 301 to an HTML 404.
# These exact paths go to the API origin instead, rewritten to the routes the Lambda already serves (no new routes).
OAUTH_DISCOVERY = {
    "/.well-known/oauth-authorization-server/api/integrations/google": "/integrations/google/.well-known/oauth-authorization-server",
    "/.well-known/openid-configuration/api/integrations/google": "/integrations/google/.well-known/openid-configuration",
    "/.well-known/oauth-protected-resource/api/integrations/google/mcp": "/integrations/google/.well-known/oauth-protected-resource",
}
DISCOVERY_FUNCTION = r"""var MAP = %(map)s;
function handler(event) {
  var request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return { statusCode: 405, statusDescription: 'Method Not Allowed', headers: { allow: { value: 'GET, HEAD' } } };
  }
  var target = Object.prototype.hasOwnProperty.call(MAP, request.uri) ? MAP[request.uri] : null;
  if (!target) { return { statusCode: 404, statusDescription: 'Not Found' }; }
  request.uri = target;
  return request;
}
"""
# Google answers /xnsn/ (and /xnsn/<file>) but 404s the bare /xnsn. A loader that requests the bare path with a
# query string (/xnsn?id=GTM-...) is sent on as /xnsn/?id=..., the query string is carried by CloudFront untouched.
# This function is attached only to the exact /xnsn behavior; it touches no other path.
GATEWAY_FUNCTION = r"""function handler(event) {
  var request = event.request;
  if (request.uri === '%(path)s') { request.uri = '%(path)s/'; }
  return request;
}
"""
STRIP_FUNCTION = r"""function handler(event) {
  var request = event.request;
  request.uri = request.uri.replace(/^\/%(prefix)s(\/|$)/, '/') || '/';
  return request;
}
"""

# The CSP goes on every response. Cache-Control exists only on 200 responses of existing files (404s and redirects carry none),
# and the last matching rule wins, as with the Amplify customHeaders it replaces.
RESPONSE_FUNCTION = r"""var RULES = %(rules)s;
var JSON_PATHS = %(json_paths)s;
function handler(event) {
  var response = event.response;
  setSecurity(response.headers, event.request.uri, event.request.headers.host ? event.request.headers.host.value : '');
  if (response.statusCode !== 200) { return response; }
  var uri = event.request.uri;
  if (JSON_PATHS.indexOf(uri) !== -1) { response.headers['content-type'] = { value: 'application/json' }; }
  var value = null;
  for (var i = 0; i < RULES.length; i++) {
    if (new RegExp(RULES[i][0]).test(uri)) { value = RULES[i][1]; }
  }
  if (value !== null) { response.headers['cache-control'] = { value: value }; }
  return response;
}
"""

NOT_FOUND_CODE = '''import os
import time
import urllib.request

ORIGIN = os.environ["SITE_ORIGIN"]
# CloudFront Functions do not run on origin 4xx responses, so this 404 carries the site's own headers.
HEADERS = %(headers)s
_cache = {"at": 0.0, "body": None}


def _page():
    now = time.time()
    if _cache["body"] is None or now - _cache["at"] > 60:
        request = urllib.request.Request("https://" + ORIGIN + "/404.html", headers={"User-Agent": "wecare-gen3-404/1"})
        with urllib.request.urlopen(request, timeout=5) as response:
            _cache["body"] = response.read().decode("utf-8")
        _cache["at"] = now
    return _cache["body"]


def handler(event, context):
    try:
        body = _page()
    except Exception:
        body = "<!DOCTYPE html><title>Not found</title><h1>Not found</h1>"
    return {"statusCode": 404, "headers": {"content-type": "text/html", **HEADERS}, "body": body}
'''


def build() -> dict:
    rs = rules()
    base = {k: v for k, v in headers_of(rs[0]).items() if k in SECURITY_KEYS}
    nano = variant(rs, "/atmos/nano-climate*")
    asset = variant(rs, "/_next/static/**/*")
    for pattern in ("/fonts/InterVariable-4.1.woff2", "/vendor/global-public.*.css"):
        assert variant(rs, pattern) == asset, pattern
    assert variant(rs, "/nano-climate-globe.html") == nano
    # Everything except the CSP must equal the base set for the variants to be a pure CSP swap.
    for v in (nano, asset):
        assert {k: x for k, x in v.items() if not k.startswith("Content-Security")} == \
               {k: x for k, x in base.items() if not k.startswith("Content-Security")}
    by_name = {"nano": nano["Content-Security-Policy"], "asset": asset["Content-Security-Policy"]}
    variants = [[glob_regex("/atmos/nano-climate*") + "|" + glob_regex("/nano-climate-globe.html"), "nano"],
                ["|".join(glob_regex(p) for p in (
                    "/_next/static/**/*", "/fonts/InterVariable-4.1.woff2",
                    "/fonts/MaterialSymbolsRounded-v392-95258bc5.woff2", "/vendor/global-public.*.css")), "asset"]]
    plain = {k.lower(): v for k, v in base.items() if not k.startswith("Content-Security")}
    # csp=False: the CSP comes from the response headers policy, the function must not set a second one.
    prelude = lambda v, csp=True: CSP_PRELUDE % {"csp": json.dumps(base["Content-Security-Policy"] if csp else None),  # noqa: E731
                                       "by_name": json.dumps({n: by_name[n] for _, n in v}),
                                       "variants": json.dumps(v), "plain": json.dumps(plain)}
    fn = lambda name, comment, code: {  # noqa: E731
        "Type": "AWS::CloudFront::Function",
        "Properties": {"Name": {"Fn::Sub": "${AWS::StackName}-" + name}, "AutoPublish": True,
                       "FunctionConfig": {"Comment": comment, "Runtime": "cloudfront-js-2.0"}, "FunctionCode": code}}
    response_rules = cache_rules(rs)
    get_rules = [[r"^(/get)?/o/(?:.*/)?[^/]*$", "public, max-age=86400, stale-while-revalidate=604800"]]
    default_cc = headers_of(rs[0])["Cache-Control"]
    get_rules.insert(0, [r"^.*$", default_cc])
    resources: dict = {
        "SecurityHeaders": rhp("security", "customHttp.yml XFO, XCTO, Referrer, Permissions, HSTS (CSP: CloudFront Functions, per-path variants)", base),
        "ApiSecurityHeaders": rhp("api-security", "customHttp.yml security headers incl. default CSP; applies to origin 4xx/5xx too",
                                  base, base["Content-Security-Policy"]),
        "HtmlCachePolicy": {"Type": "AWS::CloudFront::CachePolicy", "Properties": {"CachePolicyConfig": {
            "Name": {"Fn::Sub": "${AWS::StackName}-html"},
            "Comment": "Pages: at most 1 s at the edge so a Gen 3 deploy is visible at once; Gen 3 has its own CDN",
            "MinTTL": 0, "DefaultTTL": 0, "MaxTTL": 1,
            "ParametersInCacheKeyAndForwardedToOrigin": {"EnableAcceptEncodingGzip": True, "EnableAcceptEncodingBrotli": True,
                                     "HeadersConfig": {"HeaderBehavior": "none"},
                                     "CookiesConfig": {"CookieBehavior": "none"},
                                     "QueryStringsConfig": {"QueryStringBehavior": "none"}}}}},
        "StaticCachePolicy": {"Type": "AWS::CloudFront::CachePolicy", "Properties": {"CachePolicyConfig": {
            "Name": {"Fn::Sub": "${AWS::StackName}-static"},
            "Comment": "Content-hashed /_next/static files: cache for the life of the object",
            "MinTTL": 1, "DefaultTTL": 86400, "MaxTTL": 31536000,
            "ParametersInCacheKeyAndForwardedToOrigin": {"EnableAcceptEncodingGzip": True, "EnableAcceptEncodingBrotli": True,
                                     "HeadersConfig": {"HeaderBehavior": "none"},
                                     "CookiesConfig": {"CookieBehavior": "none"},
                                     "QueryStringsConfig": {"QueryStringBehavior": "none"}}}}},
        "SiteRequestFunction": fn("site-request", "Slash redirect",
                                  prelude(variants) + REQUEST_FUNCTION % {"redirects": json.dumps(REDIRECTS)}),
        "ProxyRequestFunction": {**fn("proxy-request", "Strip /api; test host presents the production Origin to the API", {"Fn::Sub": PROXY_FUNCTION})},
        "OauthDiscoveryFunction": fn("oauth-discovery", "Path-inserted OAuth/MCP discovery URLs -> wecare-google-mcp well-known routes",
                                     DISCOVERY_FUNCTION % {"map": json.dumps(OAUTH_DISCOVERY)}),
        "GatewayRequestFunction": fn("gtm-gateway", "Exact /xnsn -> /xnsn/ for the Google tag gateway origin only",
                                     GATEWAY_FUNCTION % {"path": GTM_GATEWAY_PATH}),
        "GetStripFunction": fn("get-strip", "/get/<*> -> /<*>", STRIP_FUNCTION % {"prefix": "get"}),
        "SiteResponseFunction": fn("site-response", "Per-path Cache-Control from customHttp.yml (200 only)",
                                  prelude(variants) + RESPONSE_FUNCTION % {"rules": json.dumps(response_rules), "json_paths": json.dumps(JSON_PATHS)}),
        "GetResponseFunction": fn("get-response", "Cache-Control for /get/* (200 only; CSP: ApiSecurityHeaders policy)",
                                  prelude([], csp=False) + RESPONSE_FUNCTION % {"rules": json.dumps(get_rules), "json_paths": "[]"}),
        "ApiResponseFunction": fn("api-response", "Default Cache-Control on proxied API responses (CSP: ApiSecurityHeaders policy)",
                                  prelude([], csp=False) + RESPONSE_FUNCTION % {"rules": json.dumps([[r"^.*$", default_cc]]), "json_paths": "[]"}),
        "NotFoundLogs": {"Type": "AWS::Logs::LogGroup", "Properties": {
            "LogGroupName": {"Fn::Sub": "/aws/lambda/${AWS::StackName}-not-found"}, "RetentionInDays": 14}},
        "NotFoundRole": {"Type": "AWS::IAM::Role", "Properties": {
            "AssumeRolePolicyDocument": {"Version": "2012-10-17", "Statement": [{
                "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]},
            "Policies": [{"PolicyName": "logs", "PolicyDocument": {"Version": "2012-10-17", "Statement": [{
                "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
                "Resource": {"Fn::Sub": "arn:${AWS::Partition}:logs:${AWS::Region}:${AWS::AccountId}:log-group:/aws/lambda/${AWS::StackName}-not-found:*"}}]}}]}},
        "NotFoundFunction": {"Type": "AWS::Lambda::Function", "DependsOn": ["NotFoundLogs"], "Properties": {
            "FunctionName": {"Fn::Sub": "${AWS::StackName}-not-found"},
            "Description": "Serves the site's own 404.html with status 404 and the site headers when the site origin has no such path",
            "Runtime": "python3.14", "Handler": "index.handler", "MemorySize": 128, "Timeout": 10,
            "Role": {"Fn::GetAtt": ["NotFoundRole", "Arn"]},
            "Environment": {"Variables": {"SITE_ORIGIN": {"Ref": "SiteOriginDomain"}}},
            "Code": {"ZipFile": NOT_FOUND_CODE % {"headers": json.dumps(
                {**plain, "content-security-policy": base["Content-Security-Policy"]}, indent=4)}}}},
        "NotFoundUrl": {"Type": "AWS::Lambda::Url", "Properties": {
            "TargetFunctionArn": {"Fn::GetAtt": ["NotFoundFunction", "Arn"]}, "AuthType": "AWS_IAM"}},
        "NotFoundAccessControl": {"Type": "AWS::CloudFront::OriginAccessControl", "Properties": {
            "OriginAccessControlConfig": {"Name": {"Fn::Sub": "${AWS::StackName}-not-found"},
                                          "OriginAccessControlOriginType": "lambda",
                                          "SigningBehavior": "always", "SigningProtocol": "sigv4"}}},
        "NotFoundInvokeUrl": {"Type": "AWS::Lambda::Permission", "Properties": {
            "FunctionName": {"Ref": "NotFoundFunction"}, "Action": "lambda:InvokeFunctionUrl",
            "Principal": "cloudfront.amazonaws.com", "FunctionUrlAuthType": "AWS_IAM",
            "SourceArn": {"Fn::Sub": "arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${Distribution}"}}},
        "NotFoundInvoke": {"Type": "AWS::Lambda::Permission", "Properties": {
            "FunctionName": {"Ref": "NotFoundFunction"}, "Action": "lambda:InvokeFunction",
            "Principal": "cloudfront.amazonaws.com",
            "SourceArn": {"Fn::Sub": "arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${Distribution}"}}},
    }

    # CloudFront rate-limits function creation: create them one at a time.
    chain = [k for k, v in resources.items() if v["Type"] == "AWS::CloudFront::Function"]
    for earlier, later in zip(chain, chain[1:]):
        resources[later]["DependsOn"] = [earlier]

    caching_disabled = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"  # Managed-CachingDisabled
    all_viewer_except_host = "b689b0a8-53d0-40ab-baf2-68738e2966ac"  # Managed-AllViewerExceptHostHeader
    all_methods = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    fn_assoc = lambda event, name: {"EventType": event, "FunctionARN": {"Fn::GetAtt": [name, "FunctionARN"]}}  # noqa: E731

    def proxy(path: str, origin: str, strip: str | None = None, response: str | None = None,
              headers: str = "SecurityHeaders") -> dict:
        associations = []
        if strip:
            associations.append(fn_assoc("viewer-request", strip))
        if response:
            associations.append(fn_assoc("viewer-response", response))
        b = {"PathPattern": path, "TargetOriginId": origin, "ViewerProtocolPolicy": "redirect-to-https",
             "AllowedMethods": all_methods, "CachedMethods": ["GET", "HEAD", "OPTIONS"], "Compress": True,
             "CachePolicyId": caching_disabled, "OriginRequestPolicyId": all_viewer_except_host,
             "ResponseHeadersPolicyId": {"Ref": headers}}
        if associations:
            b["FunctionAssociations"] = associations
        return b

    def site(path: str | None, headers: str, cache: str = "HtmlCachePolicy") -> dict:
        b = {"TargetOriginId": "site", "ViewerProtocolPolicy": "redirect-to-https",
             "AllowedMethods": ["GET", "HEAD", "OPTIONS"], "CachedMethods": ["GET", "HEAD"], "Compress": True,
             "CachePolicyId": {"Ref": cache}, "ResponseHeadersPolicyId": {"Ref": headers},
             "FunctionAssociations": [fn_assoc("viewer-request", "SiteRequestFunction"),
                                      fn_assoc("viewer-response", "SiteResponseFunction")]}
        if path:
            b["PathPattern"] = path
        return b

    # Google tag gateway: first-party measurement path proxied to the GTM container's fps.goog host.
    # Settings follow Google's CloudFront guide: uncompressed, HTTPS only, all methods, no caching,
    # AllViewerExceptHostHeader (forwards the CloudFront-Viewer-* geolocation headers Google validates).
    # No response function or headers policy: Google's origin answers directly. Both behaviors are listed before
    # every other pattern. Only the exact one carries a (gateway-only) request function.
    gtm_gateway = lambda path, assoc=None: {  # noqa: E731
        "PathPattern": path, "TargetOriginId": "gtmgateway",
        "ViewerProtocolPolicy": "https-only", "AllowedMethods": all_methods,
        "CachedMethods": ["GET", "HEAD", "OPTIONS"], "Compress": False,
        "CachePolicyId": caching_disabled, "OriginRequestPolicyId": all_viewer_except_host,
        **({"FunctionAssociations": [fn_assoc("viewer-request", assoc)]} if assoc else {})}
    behaviors = [
        gtm_gateway(GTM_GATEWAY_PATH, "GatewayRequestFunction"),  # exact path first: must outrank every other behavior
        gtm_gateway(GTM_GATEWAY_PATH + "/*"),
        *[proxy(path, "api", strip="OauthDiscoveryFunction", response="ApiResponseFunction", headers="ApiSecurityHeaders") for path in OAUTH_DISCOVERY],
        proxy("/api/*", "api", strip="ProxyRequestFunction", response="ApiResponseFunction", headers="ApiSecurityHeaders"),
        proxy("/r/*", "api", strip="ProxyRequestFunction", response="ApiResponseFunction", headers="ApiSecurityHeaders"),
        proxy("/auth/state", "auth", strip="ProxyRequestFunction", response="ApiResponseFunction", headers="ApiSecurityHeaders"),
        proxy("/auth/step", "auth", strip="ProxyRequestFunction", response="ApiResponseFunction", headers="ApiSecurityHeaders"),
        proxy("/get/*", "get", strip="GetStripFunction", response="GetResponseFunction", headers="ApiSecurityHeaders"),
        site("/_next/static/*", "SecurityHeaders", "StaticCachePolicy"),
    ]
    api_origin = lambda oid, domain, path="": {  # noqa: E731
        "Id": oid, "DomainName": domain, **({"OriginPath": path} if path else {}),
        "CustomOriginConfig": {"OriginProtocolPolicy": "https-only", "OriginSSLProtocols": ["TLSv1.2"],
                               "OriginReadTimeout": 30}}
    resources["Distribution"] = {"Type": "AWS::CloudFront::Distribution", "Properties": {"DistributionConfig": {
        "Enabled": True, "Comment": {"Fn::Sub": "WECARE.DIGITAL Gen 3 front door (${Hostname})"},
        "Aliases": {"Fn::If": ["Attach", {"Fn::If": ["AttachWww", [{"Ref": "Hostname"}, "www.wecare.digital"], [{"Ref": "Hostname"}]]},
                               {"Ref": "AWS::NoValue"}]},
        "WebACLId": {"Fn::If": ["HasWebAcl", {"Ref": "WebAclArn"}, {"Ref": "AWS::NoValue"}]}, "IPV6Enabled": True, "HttpVersion": "http2and3", "PriceClass": "PriceClass_200",
        "ViewerCertificate": {"Fn::If": ["Attach",
            {"AcmCertificateArn": {"Ref": "CertificateArn"}, "SslSupportMethod": "sni-only", "MinimumProtocolVersion": "TLSv1.2_2021"},
            {"CloudFrontDefaultCertificate": True}]},
        "Origins": [
            api_origin("gen3", {"Ref": "SiteOriginDomain"}),
            api_origin("api", "zllr9lrg7j.execute-api.us-east-1.amazonaws.com", API_STAGE),
            api_origin("auth", "rcjr7v32bd.execute-api.us-east-1.amazonaws.com"),
            api_origin("get", "d1kf2rchz7yras.cloudfront.net"),
            api_origin("gtmgateway", GTM_GATEWAY_ORIGIN),
            {"Id": "notfound", "DomainName": {"Fn::Select": [2, {"Fn::Split": ["/", {"Fn::GetAtt": ["NotFoundUrl", "FunctionUrl"]}]}]},
             "OriginAccessControlId": {"Fn::GetAtt": ["NotFoundAccessControl", "Id"]},
             "CustomOriginConfig": {"OriginProtocolPolicy": "https-only", "OriginSSLProtocols": ["TLSv1.2"]}},
        ],
        "OriginGroups": {"Quantity": 1, "Items": [{
            "Id": "site", "FailoverCriteria": {"StatusCodes": {"Quantity": 1, "Items": [404]}},
            "Members": {"Quantity": 2, "Items": [{"OriginId": "gen3"}, {"OriginId": "notfound"}]}}]},
        "DefaultCacheBehavior": site(None, "SecurityHeaders"),
        "CacheBehaviors": behaviors,
    }}}
    resources["Dns"] = {"Type": "AWS::Route53::RecordSetGroup", "Properties": {
        "HostedZoneId": {"Ref": "HostedZoneId"}, "RecordSets": [
            {"Name": {"Ref": "Hostname"}, "Type": t, "AliasTarget": {
                "HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": {"Fn::GetAtt": ["Distribution", "DomainName"]},
                "EvaluateTargetHealth": False}} for t in ("A", "AAAA")]}}
    resources["Dns"]["Condition"] = "CreateDns"

    return {
        "AWSTemplateFormatVersion": "2010-09-09",
        "Description": ("WECARE.DIGITAL Amplify Gen 3 front door: CloudFront in front of the Gen 3 site that proxies /api, /r, "
                        "/auth and /get (the routing classic Amplify Hosting used to do) and serves the customHttp.yml headers. "
                        "Generated by tools/gen3-front-door/generate.py; do not edit by hand."),
        "Parameters": {
            "Hostname": {"Type": "String", "Default": "wecare.digital",
                         "Description": "Viewer hostname. Production: wecare.digital. See docs/runbooks/gen3-cutover.md.",
                         "AllowedPattern": "^([a-z0-9-]+\\.)?wecare\\.digital$"},
            "SiteOriginDomain": {"Type": "String", "Default": "wecare-digital.amplify.app",
                                 "Description": ("Site origin host, no scheme. Production Gen 3 leader: wecare-digital.amplify.app; "
                                                 "a preview leader looks like preview-7dgj--wecare-digital.amplify.app."),
                                 "AllowedPattern": r"^([a-z0-9-]+--)?wecare-digital\.amplify\.app$"},
            "CertificateArn": {"Type": "String",
                               "Default": "arn:aws:acm:us-east-1:775261844268:certificate/f75d0db0-d476-443a-b787-96c4931862d2",
                               "Description": "Existing us-east-1 ACM certificate covering wecare.digital and *.wecare.digital (DNS validated in Route 53).",
                               "AllowedPattern": "^arn:aws:acm:us-east-1:[0-9]{12}:certificate/[0-9a-f-]+$"},
            "HostedZoneId": {"Type": "AWS::Route53::HostedZone::Id", "Default": "Z03939753QJGZ6ZD6BXO8",
                             "Description": "Public hosted zone for wecare.digital. Only the Hostname record is written."},
            "ViewerOriginRewrite": {"Type": "String", "Default": "https://wecare.digital",
                                    "Description": "Origin/Referer the proxied API sees. Empty at cut-over, when Hostname is wecare.digital itself."},
            "AttachAlias": {"Type": "String", "Default": "true", "AllowedValues": ["true", "false"],
                            "Description": "false builds the distribution without the alias or certificate, reachable on its *.cloudfront.net name. Use it to pre-stage the production hostname while classic Amplify still owns the alias."},
            "WebAclArn": {"Type": "String", "Default": "",
                          "Description": "CLOUDFRONT-scope WAFv2 web ACL ARN (stack wecare-front-door-waf, output WebAclArn). Empty: no web ACL attached.",
                          "AllowedPattern": "^(arn:aws:wafv2:us-east-1:[0-9]{12}:global/webacl/[A-Za-z0-9_-]+/[0-9a-f-]+)?$"},
            "CreateDnsRecord": {"Type": "String", "Default": "true", "AllowedValues": ["true", "false"],
                                "Description": "false: never write the Route 53 record (the apex already has one; the cut-over runbook UPSERTs it)."},
        },
        "Conditions": {
            "Attach": {"Fn::Equals": [{"Ref": "AttachAlias"}, "true"]},
            "AttachWww": {"Fn::And": [{"Fn::Equals": [{"Ref": "AttachAlias"}, "true"]},
                                      {"Fn::Equals": [{"Ref": "Hostname"}, "wecare.digital"]}]},
            "HasWebAcl": {"Fn::Not": [{"Fn::Equals": [{"Ref": "WebAclArn"}, ""]}]},
            "CreateDns": {"Fn::And": [{"Fn::Equals": [{"Ref": "CreateDnsRecord"}, "true"]},
                                      {"Fn::Equals": [{"Ref": "AttachAlias"}, "true"]}]},
        },
        "Resources": resources,
        "Outputs": {
            "DistributionId": {"Value": {"Ref": "Distribution"}},
            "DistributionDomain": {"Value": {"Fn::GetAtt": ["Distribution", "DomainName"]}},
            "TestUrl": {"Value": {"Fn::Sub": "https://${Hostname}/"}},
        },
    }


def main() -> int:
    text = json.dumps(build(), indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            print("amplify/infra/gen3-front-door.json differs from the generator output", file=sys.stderr)
            return 1
        print("gen3-front-door.json matches generator and customHttp.yml")
        return 0
    sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
