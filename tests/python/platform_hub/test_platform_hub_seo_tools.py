"""JSON-LD generator, sitemap/canonical/indexing audit and the Bing probes. Fake transports only."""
import json
import re
import pytest
import ph_bing
import ph_probes as pr
import ph_schema
import ph_seo_tools as seo
from ph_core import HubError
from hub_fakes import FakeHttp
# ---- JSON-LD generator -----------------------------------------------------------
def gen(**kw):
    return seo.generate_jsonld(kw)
def test_organization_is_valid_and_round_trips_through_the_auditor():
    r = gen(type="Organization", name="WECARE.DIGITAL", url="https://wecare.digital/", logo="https://wecare.digital/logo.png",
            same_as=["https://www.linkedin.com/company/wecare"], contact_points=[{"contact_type": "customer support", "telephone": "+911234567890", "email": "help@wecare.digital"}])
    assert r["valid"] and r["summary"]["error"] == 0 and r["summary"]["warning"] == 0
    assert r["jsonld"]["@context"] == "https://schema.org" and r["jsonld"]["contactPoint"][0]["@type"] == "ContactPoint"
    audit = ph_schema.audit_html(r["html"])
    assert audit["types"] == ["ContactPoint", "Organization"] and audit["summary"]["error"] == 0
def test_product_with_offer_and_breadcrumbs():
    r = gen(type="Product", name="Plan", description="d", image=["https://wecare.digital/p.png"], sku="S-1", brand="WECARE",
            offer={"price": 499.5, "price_currency": "INR", "availability": "InStock", "url": "https://wecare.digital/plan"})
    assert r["valid"] and r["jsonld"]["offers"]["price"] == "499.5" and r["jsonld"]["offers"]["availability"] == "https://schema.org/InStock"
    b = gen(type="BreadcrumbList", items=[{"name": "Home", "url": "https://wecare.digital/"}, {"name": "Plans", "url": "https://wecare.digital/plans"}])
    assert b["valid"] and [i["position"] for i in b["jsonld"]["itemListElement"]] == [1, 2]
def test_generator_rejects_bad_input():
    base = dict(type="Organization", name="N", url="https://wecare.digital/")
    cases = [dict(base, url="http://wecare.digital/"), dict(base, url="/relative"), dict(base, url="https://u:p@wecare.digital/"), dict(base, name=""),
             dict(base, name="x" * 121), dict(base, same_as=[]), dict(base, same_as=["https://a"] * 11), dict(base, logo="javascript:alert(1)"),
             dict(base, contact_points=[{"contact_type": "x", "telephone": "123"}]), dict(base, contact_points=[{"contact_type": "x", "email": "bad"}]),
             dict(base, extra=1), dict(type="Thing"), dict(), dict(type="Product", name="P", offer={"price": "free", "price_currency": "INR"}),
             dict(type="Product", name="P", offer={"price": 1, "price_currency": "inr"}), dict(type="Product", name="P", offer={"price": 1, "price_currency": "INR", "availability": "Maybe"}),
             dict(type="Product", name="P", offer={"price": -1, "price_currency": "INR"}), dict(type="BreadcrumbList", items=[]),
             dict(type="BreadcrumbList", items=[{"name": "a", "url": "http://x"}]), dict(type="BreadcrumbList", items=[{"name": "a"}]),
             dict(type="Organization", name="bad\x00name", url="https://wecare.digital/")]
    for c in cases:
        with pytest.raises(HubError):
            seo.generate_jsonld(c)
def test_embedded_html_cannot_break_out_of_the_script_element():
    r = gen(type="Organization", name="</script><script>alert(1)</script> & Co", url="https://wecare.digital/")
    html = r["html"]
    assert html.count("</script>") == 1 and "<script>alert" not in html and "\\u003c/script\\u003e" in html
    body = re.search(r">\n(.*)\n</script>", html, re.S).group(1)
    assert json.loads(body)["name"] == "</script><script>alert(1)</script> & Co"
# ---- site audit ----------------------------------------------------------------------
PAGE_OK = '<html><head><link rel="canonical" href="https://wecare.digital/a"><meta name="robots" content="index,follow"></head></html>'
def fetcher(table, log=None):
    def fetch(url):
        if log is not None:
            log.append(url)
        if url not in table:
            return 404, {}, ""
        v = table[url]
        return v if isinstance(v, tuple) else (200, {}, v)
    return fetch
ROBOTS = "User-agent: *\nAllow: /\nSitemap: https://wecare.digital/sitemap.xml\n"
SITEMAP = '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">%s</urlset>'
def urls(*u):
    return SITEMAP % "".join("<url><loc>%s</loc></url>" % x for x in u)
def codes(r):
    return [f["code"] for f in r["findings"]]
def test_clean_site_has_no_findings_and_only_allowlisted_fetches():
    log = []
    f = fetcher({"https://wecare.digital/robots.txt": ROBOTS, "https://wecare.digital/sitemap.xml": urls("https://wecare.digital/a"),
                 "https://wecare.digital/a": PAGE_OK}, log)
    r = seo.SeoAuditAdapter(f).audit_site({})
    assert r["findings"] == [] and r["urlCount"] == 1 and r["sampled"] == 1 and r["pages"][0]["canonical"] == "https://wecare.digital/a"
    assert all(u.startswith("https://wecare.digital/") for u in log)
def test_findings_for_status_redirect_noindex_canonical_and_duplicates():
    f = fetcher({
        "https://wecare.digital/robots.txt": ROBOTS,
        "https://wecare.digital/sitemap.xml": urls("https://wecare.digital/ok", "https://wecare.digital/gone", "https://wecare.digital/moved",
                                                  "https://wecare.digital/noidx", "https://wecare.digital/nocanon", "https://wecare.digital/offsite",
                                                  "https://wecare.digital/diff", "https://wecare.digital/ok", "http://wecare.digital/insecure", "https://evil.example/x"),
        "https://wecare.digital/ok": '<link rel="canonical" href="https://wecare.digital/ok">',
        "https://wecare.digital/gone": (404, {}, ""), "https://wecare.digital/moved": (301, {"location": "https://wecare.digital/new"}, ""),
        "https://wecare.digital/noidx": '<link rel="canonical" href="https://wecare.digital/noidx"><meta name="robots" content="noindex">',
        "https://wecare.digital/nocanon": "<html></html>",
        "https://wecare.digital/offsite": '<link rel="canonical" href="https://evil.example/offsite">',
        "https://wecare.digital/diff": '<link rel="canonical" href="https://wecare.digital/other">'})
    r = seo.SeoAuditAdapter(f).audit_site({"sample": 20})
    got = set(codes(r))
    assert {"SITEMAP_URL_STATUS", "SITEMAP_URL_REDIRECTS", "NOINDEX_IN_SITEMAP", "CANONICAL_MISSING", "CANONICAL_OFF_SITE", "CANONICAL_DIFFERS",
            "SITEMAP_DUPLICATES", "SITEMAP_URL_NOT_ALLOWED"} <= got
    assert r["summary"]["error"] >= 4 and r["sampled"] == 7  # insecure and off-site URLs are listed as findings, never fetched
def test_x_robots_header_noindex_is_detected():
    f = fetcher({"https://wecare.digital/robots.txt": ROBOTS, "https://wecare.digital/sitemap.xml": urls("https://wecare.digital/a"),
                 "https://wecare.digital/a": (200, {"x-robots-tag": "noindex, nofollow"}, '<link rel="canonical" href="https://wecare.digital/a">')})
    assert "NOINDEX_IN_SITEMAP" in codes(seo.SeoAuditAdapter(f).audit_site({}))
def test_sitemap_index_is_followed_one_level_and_off_site_children_refused():
    log = []
    f = fetcher({"https://wecare.digital/robots.txt": ROBOTS,
                 "https://wecare.digital/sitemap.xml": '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://wecare.digital/p.xml</loc></sitemap><sitemap><loc>https://evil.example/e.xml</loc></sitemap></sitemapindex>',
                 "https://wecare.digital/p.xml": urls("https://wecare.digital/a"), "https://wecare.digital/a": PAGE_OK}, log)
    r = seo.SeoAuditAdapter(f).audit_site({})
    assert r["urlCount"] == 1 and not [u for u in log if "evil" in u]
def test_robots_off_site_sitemap_missing_robots_and_hostile_xml():
    f = fetcher({"https://wecare.digital/robots.txt": "Sitemap: https://evil.example/s.xml\n", "https://wecare.digital/sitemap.xml": urls()})
    assert "SITEMAP_OFF_SITE" in codes(seo.SeoAuditAdapter(f).audit_site({}))
    r = seo.SeoAuditAdapter(fetcher({"https://wecare.digital/sitemap.xml": urls()})).audit_site({})
    assert "ROBOTS_MISSING" in codes(r)
    bomb = '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaa">]><urlset><url><loc>&a;</loc></url></urlset>'
    with pytest.raises(HubError, match="DTD"):
        seo.SeoAuditAdapter(fetcher({"https://wecare.digital/robots.txt": ROBOTS, "https://wecare.digital/sitemap.xml": bomb})).audit_site({})
    with pytest.raises(HubError, match="well-formed"):
        seo.SeoAuditAdapter(fetcher({"https://wecare.digital/robots.txt": ROBOTS, "https://wecare.digital/sitemap.xml": "<urlset>"})).audit_site({})
def test_audit_arguments_and_default_fetch_enforce_host_and_https():
    a = seo.SeoAuditAdapter(fetcher({}))
    for bad in ({"host": "evil.example"}, {"host": "wecare.digital.evil.example"}, {"sample": 21}, {"sample": -1}, {"sample": True}, {"url": "x"}):
        with pytest.raises(HubError):
            a.audit_site(bad)
    for url in ("http://wecare.digital/", "https://evil.example/", "https://wecare.digital@evil.example/", "https://u:p@wecare.digital/"):
        with pytest.raises(HubError):
            seo.default_fetch(url)
    assert {t.name: t.risk for t in a.tools()} == {"schema_generate_jsonld": "read", "seo_audit_site": "read"}
# ---- Bing probes -----------------------------------------------------------------------
class Ctx(pr.ProbeContext):
    pass
def probe_ctx(http):
    return Ctx(lambda n: {"api_key": "BINGKEY"} if n == "wecare/bing/api" else None, http=http, now=1)
def test_bing_probe_runs_sites_quota_and_sitemaps_with_the_exact_site_url():
    W = ph_bing.WMT
    http = FakeHttp({("GET", W + "GetUserSites"): (200, {"d": [{"Url": "https://wecare.digital/", "IsVerified": True}]}),
                     ("GET", W + "GetUrlSubmissionQuota"): (200, {"d": {"DailyQuota": 100, "MonthlyQuota": 900}}),
                     ("GET", W + "GetFeeds"): (200, {"d": [{"Url": "https://www.wecare.digital/pages-sitemap.xml", "Status": "Success"}]})})
    ev = pr.probe_bing(probe_ctx(http))
    tested = {e.probe: e.ok for e in ev if e.stage == "tested"}
    assert tested == {"get_user_sites": True, "url_submission_quota": True, "sitemaps": True}
    assert any(e.stage == "authenticated" and e.ok for e in ev)
    quota = [c for c in http.calls if "GetUrlSubmissionQuota" in c["url"]][0]["url"]
    assert "siteUrl=https%3A%2F%2Fwecare.digital%2F" in quota and {c["method"] for c in http.calls} == {"GET"}
    assert "BINGKEY" not in json.dumps([e.to_json() for e in ev])
def test_bing_probe_reports_each_failure_separately_and_without_the_key():
    W = ph_bing.WMT
    http = FakeHttp({("GET", W + "GetUserSites"): (200, {"d": [{"Url": "https://wecare.digital/", "IsVerified": True}]}),
                     ("GET", W + "GetUrlSubmissionQuota"): (400, None), ("GET", W + "GetFeeds"): (200, {"d": {"oops": 1}})})
    ev = pr.probe_bing(probe_ctx(http))
    tested = {e.probe: e for e in ev if e.stage == "tested"}
    assert tested["get_user_sites"].ok and not tested["url_submission_quota"].ok and not tested["sitemaps"].ok
    assert "400" in tested["url_submission_quota"].detail and "BINGKEY" not in json.dumps([e.to_json() for e in ev])
    assert [e.ok for e in pr.probe_bing(Ctx(lambda n: {}, http=http, now=1))] == [False]
