import hashlib
import hmac
import json

import pytest

import ph_bing
import ph_meta
import ph_schema as sc
from ph_core import HubError
from hub_fakes import FakeHttp


def ld(*objs):
    return "<html><head>" + "".join('<script type="application/ld+json">%s</script>' % json.dumps(o) for o in objs) + "</head></html>"


ORG = {"@context": "https://schema.org", "@type": "Organization", "name": "WECARE.DIGITAL", "url": "https://wecare.digital/", "logo": "https://wecare.digital/logo.png"}


def codes(r):
    return [f["code"] for f in r["findings"]]


# ---- schema.org -------------------------------------------------------------
def test_valid_organization_has_no_errors_or_warnings():
    r = sc.audit_html(ld(ORG))
    assert r["types"] == ["Organization"] and r["summary"]["error"] == 0 and r["summary"]["warning"] == 0


def test_graph_nested_types_are_checked():
    g = {"@context": "https://schema.org", "@graph": [ORG, {"@type": "Product", "name": "P", "offers": {"@type": "Offer", "price": "10.50", "priceCurrency": "inr"}}]}
    r = sc.audit_html(ld(g))
    assert "CURRENCY_FORMAT" in codes(r) and set(r["types"]) == {"Organization", "Product", "Offer"}


def test_missing_required_and_bad_context_and_invalid_json():
    r = sc.audit_html(ld({"@context": "http://example.org", "@type": "Product"}))
    assert {"BAD_CONTEXT", "MISSING_REQUIRED"} <= set(codes(r))
    broken = '<script type="application/ld+json">{"@type": </script>'
    assert "INVALID_JSON" in codes(sc.audit_html(broken))
    assert codes(sc.audit_html("<html></html>")) == ["NO_JSONLD"]


def test_relative_and_http_urls_duplicates_and_price_format():
    bad = dict(ORG, url="/home", logo="http://wecare.digital/l.png")
    r = sc.audit_html(ld(bad, ORG))
    assert {"RELATIVE_URL", "NON_HTTPS_URL", "DUPLICATE_TYPE"} <= set(codes(r))
    off = {"@context": "https://schema.org", "@type": "Offer", "price": "Rs 10", "priceCurrency": "INR"}
    assert "PRICE_FORMAT" in codes(sc.audit_html(ld(off)))


def test_duplicate_ids_flagged():
    a = {"@context": "https://schema.org", "@type": "WebSite", "@id": "https://wecare.digital/#site", "name": "n", "url": "https://wecare.digital/"}
    r = sc.audit_html(ld(a, dict(a, name="other")))
    assert "DUPLICATE_ID" in codes(r)


def test_audit_url_allowlists_host_and_hides_fetch_errors():
    a = sc.SchemaAdapter(lambda url: ld(ORG))
    assert a.audit_url({"url": "https://wecare.digital/"})["blocks"] == 1
    for bad in ("http://wecare.digital/", "https://evil.example/", "https://wecare.digital@evil.example/", "https://user:pw@wecare.digital/"):
        with pytest.raises(HubError):
            a.audit_url({"url": bad})

    def boom(url):
        raise RuntimeError("secret internal detail")
    with pytest.raises(HubError) as ei:
        sc.SchemaAdapter(boom).audit_url({"url": "https://wecare.digital/"})
    assert "secret" not in str(ei.value)


# ---- Bing / IndexNow ----------------------------------------------------------
def bing(routes=None, key="BINGKEY"):
    http = FakeHttp(routes or {})
    # the key-file check is stubbed: it must never reach the real site from a unit test
    return ph_bing.BingAdapter(lambda: key, lambda: "abcdef1234567890", http, key_fetch=lambda url: (200, "abcdef1234567890\n")), http


def test_bing_reads_use_key_in_query_only_and_errors_hide_it():
    a, http = bing({("GET", ph_bing.WMT + "GetUserSites"): (200, {"d": [{"Url": "https://www.wecare.digital/", "IsVerified": True}]}),
                    ("GET", ph_bing.WMT + "GetCrawlStats"): (200, {"d": [{"CrawledPages": 5}]})})
    assert a.sites({}) == [{"url": "https://www.wecare.digital/", "verified": True}]
    assert a.crawl_stats({"site_url": "https://wecare.digital/"})[0]["CrawledPages"] == 5
    # apex requested, Bing only knows the www form: the API's spelling is used
    assert "siteUrl=https%3A%2F%2Fwww.wecare.digital%2F" in http.calls[-1]["url"]
    a, _ = bing({("GET", ph_bing.WMT): (403, None)})
    with pytest.raises(HubError) as ei:
        a.sites({})
    assert "BINGKEY" not in str(ei.value)
    with pytest.raises(HubError):
        bing(key="")[0].sites({})
    with pytest.raises(HubError, match="site_url"):
        a.crawl_stats({"site_url": "https://evil.example/"})


def test_site_host_normalises_scheme_www_slash_case():
    for v in ("wecare.digital", "WWW.wecare.digital/", "http://wecare.digital", "https://www.wecare.digital/x", "sc-domain:wecare.digital"):
        assert ph_bing.site_host(v) == "wecare.digital"
    for v in ("", None, "https://evil.example/", "https://wecare.digital.evil.example/", 5):
        assert ph_bing.site_host(v) is None
def test_site_resolves_to_verified_api_spelling_and_stale_secret_value_still_works():
    sites = {"d": [{"Url": "https://wecare.digital/", "IsVerified": False}, {"Url": "https://www.wecare.digital", "IsVerified": True}]}
    http = FakeHttp({("GET", ph_bing.WMT + "GetUserSites"): (200, sites), ("GET", ph_bing.WMT + "GetFeeds"): (200, {"d": []})})
    a = ph_bing.BingAdapter(lambda: "BINGKEY", None, http, lambda: "http://WWW.wecare.digital/")  # stale stored value
    a.sitemaps({})
    assert "siteUrl=https%3A%2F%2Fwww.wecare.digital" in http.calls[-1]["url"] and "%2F&" not in http.calls[-1]["url"]
    a.sitemaps({"site_url": "wecare.digital"}); a.sitemaps({"site_url": "wecare.digital"})
    assert sum("GetUserSites" in c["url"] for c in http.calls) == 1  # resolved once, cached
def test_site_falls_back_to_canonical_when_api_has_no_match_or_lookup_fails():
    http = FakeHttp({("GET", ph_bing.WMT + "GetUserSites"): (500, None), ("GET", ph_bing.WMT + "GetFeeds"): (200, {"d": []})})
    ph_bing.BingAdapter(lambda: "k", None, http).sitemaps({"site_url": "www.wecare.digital"})
    assert "siteUrl=https%3A%2F%2Fwecare.digital%2F" in http.calls[-1]["url"]
def test_indexnow_is_dry_run_by_default_allowlisted_and_write_risk():
    a, http = bing({("POST", ph_bing.INDEXNOW): (200, None)})
    assert a.indexnow_submit({"urls": ["https://wecare.digital/a"]})["dryRun"] is True and http.calls == []
    for bad in (["http://wecare.digital/a"], ["https://evil.example/a"], [], ["https://wecare.digital/a"] * 101):
        with pytest.raises(HubError):
            a.indexnow_submit({"urls": bad, "dry_run": False})
    out = a.indexnow_submit({"urls": ["https://wecare.digital/a"], "dry_run": False})
    assert out["submitted"] == 1 and http.calls[0]["json"]["keyLocation"] == "https://wecare.digital/abcdef1234567890.txt"
    assert {t.name: t.risk for t in a.tools()}["indexnow_submit"] == "write"
    with pytest.raises(HubError, match="not configured"):
        ph_bing.BingAdapter(lambda: "k", lambda: "", FakeHttp()).indexnow_submit({"urls": ["https://wecare.digital/a"], "dry_run": False})
def test_indexnow_submit_refuses_when_key_file_is_missing_or_wrong_and_verify_tool_reports_it():
    for fetched in ((404, ""), (200, "someotherkey123456"), (200, "<html>soft 404</html>")):
        http = FakeHttp({("POST", ph_bing.INDEXNOW): (200, None)})
        a = ph_bing.BingAdapter(lambda: "k", lambda: "abcdef1234567890", http, key_fetch=lambda url, f=fetched: f)
        with pytest.raises(HubError, match="key file check failed"):
            a.indexnow_submit({"urls": ["https://wecare.digital/a"], "dry_run": False})
        assert http.calls == []  # nothing is submitted
        res = a.indexnow_verify_key({})
        assert res["keyConfigured"] and res["hosted"] is False and "abcdef1234567890" not in str(res)
    seen = []
    ok = ph_bing.BingAdapter(lambda: "k", lambda: "abcdef1234567890", FakeHttp(), key_fetch=lambda url: seen.append(url) or (200, "abcdef1234567890"))
    assert ok.indexnow_verify_key({}) == {"keyConfigured": True, "hosted": True, "problem": ""}
    assert seen == ["https://wecare.digital/abcdef1234567890.txt"]
    assert ph_bing.BingAdapter(lambda: "k", lambda: "", FakeHttp()).indexnow_verify_key({})["keyConfigured"] is False
    assert {t.name: t.risk for t in ok.tools()}["indexnow_verify_key"] == "read"


# ---- Meta ---------------------------------------------------------------------
def meta(routes):
    http = FakeHttp(routes)
    return ph_meta.MetaAdsAdapter(lambda: {"access_token": "TOK", "app_secret": "APPSEC"}, http), http


def test_meta_reads_sign_with_appsecret_proof_and_validate_inputs():
    a, http = meta({("GET", ph_meta.GRAPH + "me/adaccounts"): (200, {"data": [{"id": "act_1234567", "name": "W", "currency": "INR", "account_status": 1}]}),
                    ("GET", ph_meta.GRAPH + "act_1234567/insights"): (200, {"data": [{"spend": "10", "purchase_roas": [{"value": "3"}]}]})})
    assert a.ad_accounts({})[0]["currency"] == "INR"
    out = a.insights({"ad_account_id": "act_1234567", "since": "2026-12-01", "until": "2026-12-07"})
    assert out["count"] == 1
    proof = hmac.new(b"APPSEC", b"TOK", hashlib.sha256).hexdigest()
    assert all("appsecret_proof=" + proof in c["url"] and "TOK" not in c["url"] for c in http.calls)
    assert "time_range=%7B%22since%22" in http.calls[1]["url"]
    for bad in ({"ad_account_id": "123", "since": "2026-12-01", "until": "2026-12-07"}, {"ad_account_id": "act_1234567", "since": "2026-12-08", "until": "2026-12-07"},
                {"ad_account_id": "act_1234567", "since": "x", "until": "y"}, {"ad_account_id": "act_1234567", "since": "2026-12-01", "until": "2026-12-07", "level": "bogus"}):
        with pytest.raises(HubError):
            a.insights(bad)


def test_meta_has_only_read_tools_and_handles_token_errors():
    a, _ = meta({("GET", ph_meta.GRAPH): (400, {"error": {"code": 190}})})
    assert {t.risk for t in a.tools()} == {"read"}
    with pytest.raises(HubError, match="rejected") as ei:
        a.ad_accounts({})
    assert "TOK" not in str(ei.value)
    with pytest.raises(HubError, match="not configured"):
        ph_meta.MetaAdsAdapter(lambda: {}, FakeHttp()).ad_accounts({})
