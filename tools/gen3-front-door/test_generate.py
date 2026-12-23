#!/usr/bin/env python3
"""Offline tests for the Gen 3 front door template. Needs PyYAML and node (any version with `vm`).

    python3 tools/gen3-front-door/test_generate.py

Not part of the Amplify build contracts on purpose: it imports PyYAML, which the Amplify build image lacks.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import generate  # noqa: E402

TEMPLATE = json.loads(generate.OUT.read_text())
RES = TEMPLATE["Resources"]


def code(name: str, **subs: str) -> str:
    body = RES[name]["Properties"]["FunctionCode"]
    if isinstance(body, dict):
        body = body["Fn::Sub"]
        for k, v in subs.items():
            body = body.replace("${" + k + "}", v)
    return body


def run_js(source: str, event: dict) -> dict:
    harness = (
        "const vm=require('vm');const src=%s;const ev=%s;"
        "const ctx={};vm.createContext(ctx);vm.runInContext(src,ctx);"
        "console.log(JSON.stringify(vm.runInContext('handler('+JSON.stringify(ev)+')',ctx)));"
    ) % (json.dumps(source), json.dumps(event))
    return json.loads(subprocess.run(["node", "-e", harness], capture_output=True, text=True, check=True).stdout)


def request(uri: str, qs: dict | None = None, headers: dict | None = None) -> dict:
    return {"request": {"uri": uri, "querystring": qs or {}, "headers": headers or {}, "method": "GET"}}


def response(uri: str, status: int, headers: dict | None = None) -> dict:
    return {"request": {"uri": uri, "headers": {}}, "response": {"statusCode": status, "headers": headers or {}}}


class OauthDiscovery(unittest.TestCase):
    """Path-inserted OAuth/MCP discovery URLs reach the wecare-google-mcp well-known routes (no new API routes)."""
    def behaviors(self):
        return {b.get("PathPattern"): b for b in RES["Distribution"]["Properties"]["DistributionConfig"]["CacheBehaviors"]}
    def test_each_discovery_path_is_an_api_origin_behavior_before_the_site(self):
        for path in generate.OAUTH_DISCOVERY:
            b = self.behaviors()[path]
            self.assertEqual(b["TargetOriginId"], "api")
            self.assertEqual(b["FunctionAssociations"][0]["FunctionARN"], {"Fn::GetAtt": ["OauthDiscoveryFunction", "FunctionARN"]})
    def test_rewrites_to_the_lambda_routes(self):
        src = code("OauthDiscoveryFunction")
        for path, target in generate.OAUTH_DISCOVERY.items():
            self.assertEqual(run_js(src, request(path))["uri"], target)
    def test_only_get_and_head_and_only_exact_paths(self):
        src = code("OauthDiscoveryFunction")
        post = request("/.well-known/oauth-authorization-server/api/integrations/google")
        post["request"]["method"] = "POST"
        self.assertEqual(run_js(src, post)["statusCode"], 405)
        for bad in ("/.well-known/oauth-authorization-server/api/integrations/google/x", "/.well-known/oauth-authorization-server", "/.well-known/constructor"):
            self.assertEqual(run_js(src, request(bad))["statusCode"], 404)
    def test_targets_are_routes_the_lambda_actually_serves(self):
        """Every rewrite target must equal, character for character, a GET route the handler dispatches on (no substring match)."""
        handler = (HERE.parents[1] / "amplify/functions/integrations/google-mcp/handler.py").read_text()
        prefix = re.search(r'^PREFIX = "([^"]+)"', handler, re.M).group(1)
        served = {prefix + m for m in re.findall(r'PREFIX \+ "([^"]+)"', handler)}
        self.assertEqual(prefix, "/integrations/google")
        self.assertEqual(set(generate.OAUTH_DISCOVERY.values()), {
            "/integrations/google/.well-known/oauth-authorization-server",
            "/integrations/google/.well-known/openid-configuration",
            "/integrations/google/.well-known/oauth-protected-resource",
        })
        self.assertEqual(set(generate.OAUTH_DISCOVERY.values()) - served, set())
        self.assertEqual(set(generate.OAUTH_DISCOVERY), {
            "/.well-known/oauth-authorization-server/api/integrations/google",
            "/.well-known/openid-configuration/api/integrations/google",
            "/.well-known/oauth-protected-resource/api/integrations/google/mcp",
        })
    def test_served_route_set_is_exactly_the_documented_one(self):
        handler = (HERE.parents[1] / "amplify/functions/integrations/google-mcp/handler.py").read_text()
        served = set(re.findall(r'PREFIX \+ "([^"]+)"', handler))
        self.assertEqual(served, {"/mcp", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server",
                                  "/.well-known/openid-configuration", "/oauth/register", "/oauth/authorize",
                                  "/oauth/callback", "/oauth/token"})
    def test_behavior_count_within_cloudfront_default_limit(self):
        self.assertLessEqual(len(self.behaviors()), 25)
class WwwAndWaf(unittest.TestCase):
    def test_www_redirects_to_apex_keeping_path_and_query(self):
        src = code("SiteRequestFunction")
        r = run_js(src, request("/x", {"a": {"value": "1"}}, {"host": {"value": "www.wecare.digital"}}))
        self.assertEqual((r["statusCode"], r["headers"]["location"]["value"]), (301, "https://wecare.digital/x?a=1"))
        r = run_js(src, request("/", headers={"host": {"value": "www.wecare.digital"}}))
        self.assertEqual(r["headers"]["location"]["value"], "https://wecare.digital/")
    def test_apex_is_not_redirected_to_itself(self):
        r = run_js(code("SiteRequestFunction"), request("/auth/", headers={"host": {"value": "wecare.digital"}}))
        self.assertNotIn("statusCode", r)
    def test_www_alias_only_on_the_production_hostname(self):
        self.assertEqual(TEMPLATE["Conditions"]["AttachWww"]["Fn::And"][1], {"Fn::Equals": [{"Ref": "Hostname"}, "wecare.digital"]})
    def test_web_acl_is_optional_and_empty_by_default(self):
        self.assertEqual(TEMPLATE["Parameters"]["WebAclArn"]["Default"], "")
        cfg = RES["Distribution"]["Properties"]["DistributionConfig"]
        self.assertEqual(cfg["WebACLId"], {"Fn::If": ["HasWebAcl", {"Ref": "WebAclArn"}, {"Ref": "AWS::NoValue"}]})
        pattern = TEMPLATE["Parameters"]["WebAclArn"]["AllowedPattern"]
        self.assertIsNotNone(re.fullmatch(pattern, ""))
        self.assertIsNotNone(re.fullmatch(pattern, "arn:aws:wafv2:us-east-1:775261844268:global/webacl/wecare-front-door/0a1b2c3d-1111-2222-3333-444455556666"))
        self.assertIsNone(re.fullmatch(pattern, "arn:aws:wafv2:eu-west-1:775261844268:regional/webacl/x/1"))
class FrontDoor(unittest.TestCase):
    def test_only_our_gen3_site_origin(self):
        pattern = TEMPLATE["Parameters"]["SiteOriginDomain"]["AllowedPattern"]
        for host in ("wecare-digital.amplify.app", "preview-7dgj--wecare-digital.amplify.app"):
            self.assertIsNotNone(re.fullmatch(pattern, host))
        for host in ("other.amplify.app", "wecare-digital.amplify.app.example.com",
                     "wecare-digital.different.amplifyapp.com",
                     "wecare-digital.d22dm4b0jn71jw.amplifyapp.com"):
            self.assertIsNone(re.fullmatch(pattern, host))


    def test_committed_template_is_generator_output(self):
        self.assertEqual(generate.OUT.read_text(), json.dumps(generate.build(), indent=2, ensure_ascii=False) + "\n")

    def test_template_fits_cloudformation_template_url_limit(self):
        self.assertLess(len(generate.OUT.read_bytes()), 1_000_000)

    def test_functions_fit_cloudfront_limit(self):
        for name, res in RES.items():
            if res["Type"] == "AWS::CloudFront::Function":
                self.assertLess(len(code(name).encode()), 10_240, name)

    def test_price_class_and_hostname(self):
        cfg = RES["Distribution"]["Properties"]["DistributionConfig"]
        self.assertEqual(cfg["PriceClass"], "PriceClass_200")
        self.assertEqual(cfg["Aliases"], {"Fn::If": ["Attach", {"Fn::If": ["AttachWww", [{"Ref": "Hostname"}, "www.wecare.digital"], [{"Ref": "Hostname"}]]},
                                                      {"Ref": "AWS::NoValue"}]})
        self.assertEqual(cfg["DefaultCacheBehavior"]["AllowedMethods"], ["GET", "HEAD", "OPTIONS"])

    def test_proxy_behaviours_match_classic_rules(self):
        cfg = RES["Distribution"]["Properties"]["DistributionConfig"]
        origins = {o["Id"]: o for o in cfg["Origins"]}
        self.assertEqual(origins["api"]["DomainName"], "zllr9lrg7j.execute-api.us-east-1.amazonaws.com")
        self.assertEqual(origins["api"]["OriginPath"], "/prod")
        self.assertEqual(origins["auth"]["DomainName"], "rcjr7v32bd.execute-api.us-east-1.amazonaws.com")
        self.assertNotIn("OriginPath", origins["auth"])
        self.assertEqual(origins["get"]["DomainName"], "d1kf2rchz7yras.cloudfront.net")
        by_path = {b["PathPattern"]: b for b in cfg["CacheBehaviors"]}
        for path, origin in (("/api/*", "api"), ("/r/*", "api"), ("/auth/state", "auth"), ("/auth/step", "auth"),
                             ("/get/*", "get")):
            b = by_path[path]
            self.assertEqual(b["TargetOriginId"], origin, path)
            self.assertEqual(b["CachePolicyId"], "4135ea2d-6df8-44a3-9df3-4b5a84be39ad", path)  # CachingDisabled
            self.assertEqual(b["OriginRequestPolicyId"], "b689b0a8-53d0-40ab-baf2-68738e2966ac", path)
            self.assertEqual(sorted(b["AllowedMethods"]), sorted(["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]))

    def test_security_header_values_equal_customhttp(self):
        base = {k: v for k, v in generate.headers_of(generate.rules()[0]).items() if k in generate.SECURITY_KEYS}
        site = code("SiteResponseFunction")
        out = run_js(site, response("/shop/", 200))["headers"]
        self.assertEqual(out["content-security-policy"]["value"], base["Content-Security-Policy"])
        self.assertNotIn("content-security-policy-report-only", out)
        for key in ("x-frame-options", "x-content-type-options", "referrer-policy", "permissions-policy",
                    "strict-transport-security"):
            self.assertEqual(out[key]["value"], base[next(k for k in base if k.lower() == key)])

    def test_cache_control_by_path(self):
        site = code("SiteResponseFunction")
        expect = {
            "/": "public, max-age=0, must-revalidate, s-maxage=31536000",
            "/shop/": "public, max-age=0, must-revalidate, s-maxage=31536000",
            "/404.html": "no-store, max-age=0, must-revalidate",
            "/robots.txt": "no-store, max-age=0, must-revalidate",
            "/atmos/nano-climate/": "no-store, max-age=0, must-revalidate",
            "/nano-climate-globe.html": "no-store, max-age=0, must-revalidate",
            "/fonts/InterVariable-4.1.woff2": "public, max-age=31536000, immutable",
            "/_next/static/chunks/a.js": "public, max-age=31536000, immutable",
            "/images/a/b.png": "public, max-age=86400, stale-while-revalidate=604800",
            "/vendor/pdfjs/6.5.438/x.mjs": "public, max-age=31536000, immutable",
        }
        for uri, value in expect.items():
            got = run_js(site, response(uri, 200))["headers"]["cache-control"]["value"]
            self.assertEqual(got, value, uri)

    def test_no_cache_control_on_errors_and_redirects(self):
        site = code("SiteResponseFunction")
        for status in (301, 302, 404):
            self.assertNotIn("cache-control", run_js(site, response("/shop/", status))["headers"])

    def test_csp_variants(self):
        site = code("SiteResponseFunction")
        rules = generate.rules()
        short = generate.variant(rules, "/_next/static/**/*")["Content-Security-Policy"]
        nano = generate.variant(rules, "/atmos/nano-climate*")["Content-Security-Policy"]
        default = generate.headers_of(rules[0])["Content-Security-Policy"]
        csp = lambda uri: run_js(site, response(uri, 200))["headers"]["content-security-policy"]["value"]  # noqa: E731
        self.assertEqual(csp("/_next/static/chunks/a.js"), short)
        self.assertEqual(csp("/fonts/InterVariable-4.1.woff2"), short)
        self.assertEqual(csp("/vendor/global-public.abc.css"), short)
        self.assertEqual(csp("/nano-climate-globe.html"), nano)
        self.assertEqual(csp("/atmos/nano-climate"), nano)
        self.assertEqual(csp("/atmos/nano-climate/"), default)
        self.assertEqual(csp("/shop/"), default)

    def test_api_csp_comes_from_policy_not_function(self):
        """CloudFront Functions do not run on origin 4xx/5xx; a response headers policy does. Exactly one CSP source per behaviour."""
        default = generate.headers_of(generate.rules()[0])["Content-Security-Policy"]
        self.assertLessEqual(len(default.encode()), 4000)  # quota L-E9944CCE
        pol = RES["ApiSecurityHeaders"]["Properties"]["ResponseHeadersPolicyConfig"]["SecurityHeadersConfig"]
        self.assertEqual(pol["ContentSecurityPolicy"], {"ContentSecurityPolicy": default, "Override": True})
        site_pol = RES["SecurityHeaders"]["Properties"]["ResponseHeadersPolicyConfig"]
        self.assertNotIn("ContentSecurityPolicy", site_pol["SecurityHeadersConfig"])
        self.assertNotIn("ContentSecurityPolicyReportOnly", json.dumps(RES["ApiSecurityHeaders"]))
        # same other security headers in both policies
        api_cfg = RES["ApiSecurityHeaders"]["Properties"]["ResponseHeadersPolicyConfig"]
        self.assertEqual({k: v for k, v in pol.items() if k != "ContentSecurityPolicy"}, site_pol["SecurityHeadersConfig"])
        self.assertEqual(api_cfg["CustomHeadersConfig"], site_pol["CustomHeadersConfig"])
        cfg = RES["Distribution"]["Properties"]["DistributionConfig"]
        by_path = {b["PathPattern"]: b for b in cfg["CacheBehaviors"]}
        for path in ("/api/*", "/r/*", "/auth/state", "/auth/step", "/get/*"):
            self.assertEqual(by_path[path]["ResponseHeadersPolicyId"], {"Ref": "ApiSecurityHeaders"}, path)
            fn_name = "GetResponseFunction" if path == "/get/*" else "ApiResponseFunction"
            for status in (200, 404, 500):
                out = run_js(code(fn_name), response("/x", status))["headers"]
                self.assertNotIn("content-security-policy", out)  # the policy sets it, never a second one
        # origin CSP is overridden by the policy: Override True; a function-less response keeps other headers
        out = run_js(code("ApiResponseFunction"), response("/x", 200))["headers"]
        self.assertIn("x-frame-options", out)
        self.assertIn("cache-control", out)
        # site behaviours keep the function-set CSP (path variants) and the policy without CSP
        self.assertEqual(by_path["/_next/static/*"]["ResponseHeadersPolicyId"], {"Ref": "SecurityHeaders"})
        self.assertEqual(cfg["DefaultCacheBehavior"]["ResponseHeadersPolicyId"], {"Ref": "SecurityHeaders"})
        # /get/* serves the default CSP (no path variants), so it uses the policy too: origin 4xx/5xx carry it, one copy only
        self.assertEqual(by_path["/get/*"]["ResponseHeadersPolicyId"], {"Ref": "ApiSecurityHeaders"})
        self.assertNotIn("content-security-policy", run_js(code("GetResponseFunction"), response("/o/a.png", 200))["headers"])
        self.assertIn("cache-control", run_js(code("GetResponseFunction"), response("/o/a.png", 200))["headers"])
    def test_slash_redirect_and_retired_dastavez_paths(self):
        fn = code("SiteRequestFunction")
        r = run_js(fn, request("/shop", {"a": {"value": "1"}, "b": {"value": "2"}}))
        self.assertEqual((r["statusCode"], r["headers"]["location"]["value"]), (301, "/shop/?a=1&b=2"))
        self.assertIn("content-security-policy", r["headers"])
        for src in ("/dastavez/drafting/", "/dastavez/legal-reference/"):
            r = run_js(fn, request(src))
            self.assertEqual(r.get("uri"), src, src)
            self.assertNotIn("statusCode", r, src)
        for src in ("/dastavez/drafting", "/dastavez/legal-reference"):
            r = run_js(fn, request(src))
            self.assertEqual((r["statusCode"], r["headers"]["location"]["value"]), (301, src + "/"), src)
        for uri in ("/", "/shop/", "/x.js", "/_next/static/chunks/a.js", "/404.html"):
            self.assertEqual(run_js(fn, request(uri))["uri"], uri, uri)
        self.assertEqual(run_js(fn, request("/.well-known/other"))["statusCode"], 301)
        self.assertEqual(run_js(fn, request("/.well-known/assetlinks.json"))["uri"], "/.well-known/assetlinks.json")
    def test_well_known_json_content_type(self):
        site = code("SiteResponseFunction")
        for uri in ("/.well-known/assetlinks.json",):
            got = run_js(site, response(uri, 200, {"content-type": {"value": "application/octet-stream"}}))["headers"]
            self.assertEqual(got["content-type"]["value"], "application/json", uri)
        got = run_js(site, response("/robots.txt", 200, {"content-type": {"value": "text/plain"}}))["headers"]
        self.assertEqual(got["content-type"]["value"], "text/plain")
        got = run_js(site, response("/.well-known/assetlinks.json", 404, {"content-type": {"value": "text/html"}}))["headers"]
        self.assertEqual(got["content-type"]["value"], "text/html")

    def test_api_prefix_strip_and_origin_presentation(self):
        proxy = "ProxyRequestFunction"
        test = code(proxy, Hostname="test.wecare.digital", ViewerOriginRewrite="https://wecare.digital")
        hdrs = {"origin": {"value": "https://test.wecare.digital"}, "referer": {"value": "https://test.wecare.digital/auth/?x=1"}}
        r = run_js(test, request("/api/seo-tools/blog-public", headers=hdrs))
        self.assertEqual(r["uri"], "/seo-tools/blog-public")
        self.assertEqual(r["headers"]["origin"]["value"], "https://wecare.digital")
        self.assertEqual(r["headers"]["referer"]["value"], "https://wecare.digital/auth/?x=1")
        other = run_js(test, request("/auth/step", headers={"origin": {"value": "https://evil.example"}}))
        self.assertEqual(other["uri"], "/auth/step")
        self.assertEqual(other["headers"]["origin"]["value"], "https://evil.example")
        prod = code(proxy, Hostname="wecare.digital", ViewerOriginRewrite="")
        r = run_js(prod, request("/api/x", headers={"origin": {"value": "https://wecare.digital"}}))
        self.assertEqual((r["uri"], r["headers"]["origin"]["value"]), ("/x", "https://wecare.digital"))
        self.assertEqual(run_js(prod, request("/r/abc"))["uri"], "/r/abc")

    def test_get_prefix_strip_and_cache(self):
        self.assertEqual(run_js(code("GetStripFunction"), request("/get/o/a.png"))["uri"], "/o/a.png")
        fn = code("GetResponseFunction")
        self.assertEqual(run_js(fn, response("/o/a.png", 200))["headers"]["cache-control"]["value"],
                         "public, max-age=86400, stale-while-revalidate=604800")
        self.assertEqual(run_js(fn, response("/secure/x", 200))["headers"]["cache-control"]["value"],
                         "no-store, max-age=0, must-revalidate")


class GoogleTagGateway(unittest.TestCase):
    """/xnsn is the Google tag gateway measurement path, proxied to the container's fps.goog host."""
    CFG = RES["Distribution"]["Properties"]["DistributionConfig"]
    def test_origin_is_https_only_google_host_with_no_path(self):
        origin = next(o for o in self.CFG["Origins"] if o["Id"] == "gtmgateway")
        self.assertEqual(origin["DomainName"], "GTM-TXZ8JT78.fps.goog")
        self.assertNotIn("OriginPath", origin)
        self.assertEqual(origin["CustomOriginConfig"]["OriginProtocolPolicy"], "https-only")
        self.assertEqual(origin["CustomOriginConfig"]["OriginSSLProtocols"], ["TLSv1.2"])
    def test_exact_and_wildcard_behaviors_outrank_everything(self):
        paths = [b["PathPattern"] for b in self.CFG["CacheBehaviors"]]
        self.assertEqual(paths[:2], ["/xnsn", "/xnsn/*"])
        self.assertNotIn("/xnsn", [b.get("PathPattern") for b in [self.CFG["DefaultCacheBehavior"]]])
    def test_behavior_settings(self):
        for b in self.CFG["CacheBehaviors"][:2]:
            self.assertEqual(b["TargetOriginId"], "gtmgateway")
            self.assertIs(b["Compress"], False)
            self.assertEqual(b["ViewerProtocolPolicy"], "https-only")
            self.assertEqual(b["AllowedMethods"], ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"])
            self.assertEqual(b["CachePolicyId"], "4135ea2d-6df8-44a3-9df3-4b5a84be39ad")  # CachingDisabled
            self.assertEqual(b["OriginRequestPolicyId"], "b689b0a8-53d0-40ab-baf2-68738e2966ac")  # AllViewerExceptHostHeader
    def test_only_the_exact_path_has_a_function_and_it_is_gateway_only(self):
        exact, wild = self.CFG["CacheBehaviors"][:2]
        self.assertEqual([f["EventType"] for f in exact["FunctionAssociations"]], ["viewer-request"])
        self.assertEqual(exact["FunctionAssociations"][0]["FunctionARN"], {"Fn::GetAtt": ["GatewayRequestFunction", "FunctionARN"]})
        self.assertNotIn("FunctionAssociations", wild)
    def test_exact_path_gets_a_trailing_slash_and_nothing_else_changes(self):
        fn = code("GatewayRequestFunction")
        r = run_js(fn, request("/xnsn", {"id": {"value": "GTM-TXZ8JT78"}}))
        self.assertEqual(r["uri"], "/xnsn/")
        self.assertEqual(r["querystring"], {"id": {"value": "GTM-TXZ8JT78"}})
        self.assertEqual(run_js(fn, request("/xnsn/"))["uri"], "/xnsn/")
        self.assertEqual(run_js(fn, request("/xnsn/gtm.js"))["uri"], "/xnsn/gtm.js")
    def test_existing_functions_are_not_attached_to_the_gateway(self):
        gw = {"GatewayRequestFunction"}
        for name, r in RES.items():
            if name in gw or r["Type"] != "AWS::CloudFront::Function":
                continue
            for b in self.CFG["CacheBehaviors"][:2]:
                for f in b.get("FunctionAssociations", []):
                    self.assertNotEqual(f["FunctionARN"], {"Fn::GetAtt": [name, "FunctionARN"]})
    def test_site_request_function_would_redirect_so_the_gateway_must_not_use_it(self):
        # The site default behavior adds a trailing slash; the bare path must never reach it.
        r = run_js(code("SiteRequestFunction"), request("/xnsn", headers={"host": {"value": "wecare.digital"}}))
        self.assertEqual(r.get("statusCode"), 301)
        self.assertEqual(self.CFG["DefaultCacheBehavior"]["TargetOriginId"], "site")
if __name__ == "__main__":
    unittest.main(verbosity=2)
