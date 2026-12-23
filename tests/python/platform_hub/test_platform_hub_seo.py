import json
import pytest
import ph_probes as pr
import ph_seo
from ph_core import HubError
from hub_fakes import FakeHttp

ORG = {"@context": "https://schema.org", "@type": "Organization", "name": "W", "url": "https://wecare.digital/"}


def page(canonical="https://wecare.digital/", ld=True, extra=""):
    link = '<link rel="canonical" href="%s">' % canonical if canonical else ""
    block = '<script type="application/ld+json">%s</script>' % json.dumps(ORG) if ld else ""
    return "<html><head>%s%s%s</head></html>" % (link, block, extra)


ROBOTS = "User-agent: *\nAllow: /\nDisallow: /ws/\nSitemap: https://wecare.digital/sitemap.xml\n"


def sitemap(*paths):
    return '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">%s</urlset>' % "".join(
        "<url><loc>https://wecare.digital%s</loc><lastmod>2026-12-23T20:05:16Z</lastmod></url>" % p for p in paths)


def site(pages=None, robots=ROBOTS, sm=None):
    pages = pages if pages is not None else {"/": page(), "/a/": page("https://wecare.digital/a/"), "/b/": page(None, ld=False)}
    sm = sm if sm is not None else sitemap(*pages)
    calls = []

    def fetch(url):
        calls.append(url)
        path = url.replace("https://wecare.digital", "")
        if path == "/robots.txt":
            return 200, "text/plain", robots
        if path == "/sitemap.xml":
            return 200, "text/xml", sm
        if path in pages:
            return 200, "text/html", pages[path]
        return 404, "text/html", ""
    return ph_seo.SeoAdapter(fetch), calls


def codes(rep):
    return {f["code"] for f in rep["findings"]}


def test_robots_audit():
    assert ph_seo.audit_robots(200, "text/plain", ROBOTS)["findings"] == []
    r = ph_seo.audit_robots(200, "text/html", "User-agent: *\nDisallow: /\n")
    assert codes(r) == {"ROBOTS_CONTENT_TYPE", "ROBOTS_BLOCKS_ALL", "ROBOTS_NO_SITEMAP"}
    assert codes(ph_seo.audit_robots(404, "", "")) == {"ROBOTS_STATUS"}
    assert "ROBOTS_SITEMAP_HOST" in codes(ph_seo.audit_robots(200, "text/plain", "Sitemap: https://evil.example/s.xml"))
    # Disallow: / for a named bot is not a block-all
    assert "ROBOTS_BLOCKS_ALL" not in codes(ph_seo.audit_robots(200, "text/plain", "User-agent: BadBot\nDisallow: /\nUser-agent: *\nAllow: /\n"))


def test_sitemap_audit():
    ok = ph_seo.audit_sitemap(200, "text/xml", sitemap("/", "/a/"))
    assert ok["urlCount"] == 2 and ok["findings"] == []
    bad = ph_seo.audit_sitemap(200, "text/html", sitemap("/a/", "/a/") + "<url><loc>http://wecare.digital/x</loc></url>")
    assert {"SITEMAP_CONTENT_TYPE", "SITEMAP_DUPLICATES", "SITEMAP_FOREIGN_URL"} <= codes(bad)
    assert codes(ph_seo.audit_sitemap(200, "text/xml", "<html/>")) >= {"SITEMAP_FORMAT", "SITEMAP_EMPTY"}
    assert codes(ph_seo.audit_sitemap(503, "", "")) == {"SITEMAP_STATUS"}
    cdata = ph_seo.parse_sitemap("<urlset><url><loc><![CDATA[https://wecare.digital/c]]></loc></url></urlset>")
    assert cdata["locs"] == ["https://wecare.digital/c"]


def test_entity_declarations_are_never_expanded():
    xml = '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "AAAA">]><urlset><url><loc>https://wecare.digital/&a;</loc></url></urlset>'
    assert ph_seo.parse_sitemap(xml)["locs"] == ["https://wecare.digital/&a;"]


def test_canonical_audit():
    assert ph_seo.audit_canonical(page("https://wecare.digital/a/"), "https://wecare.digital/a")["findings"] == []  # slash-insensitive
    assert codes(ph_seo.audit_canonical(page(None), "https://wecare.digital/")) == {"CANONICAL_MISSING"}
    assert "CANONICAL_RELATIVE" in codes(ph_seo.audit_canonical(page("/a/"), "https://wecare.digital/a/"))
    assert "CANONICAL_HOST" in codes(ph_seo.audit_canonical(page("https://www.wecare.digital/"), "https://wecare.digital/"))
    assert "CANONICAL_MISMATCH" in codes(ph_seo.audit_canonical(page("https://wecare.digital/other/"), "https://wecare.digital/"))
    two = page("https://wecare.digital/", extra='<link rel="canonical" href="https://wecare.digital/z/">')
    assert {"CANONICAL_MULTIPLE", "CANONICAL_CONFLICT"} <= codes(ph_seo.audit_canonical(two, "https://wecare.digital/"))
    assert "NOINDEX" in codes(ph_seo.audit_canonical(page(extra='<meta name="robots" content="noindex,follow">'), "https://wecare.digital/"))
    assert codes(ph_seo.audit_canonical("", "https://wecare.digital/", 301)) == {"PAGE_STATUS"}


def test_site_audit_end_to_end_flags_page_without_canonical():
    a, calls = site()
    rep = a.site_audit({"canonical_sample": 5})
    assert rep["sitemap"]["urlCount"] == 3 and "urls" not in rep["sitemap"] and rep["robots"]["status"] == 200
    assert [c["page"] for c in rep["canonical"]] == ["https://wecare.digital/", "https://wecare.digital/a/", "https://wecare.digital/b/"]
    assert rep["summary"]["error"] == 1  # /b/ has no canonical
    assert calls.count("https://wecare.digital/") == 1  # home not fetched twice


def test_site_audit_argument_and_host_guards():
    a, _ = site()
    for bad in ({"canonical_sample": 11}, {"canonical_sample": -1}, {"canonical_sample": True}, {"x": 1}):
        with pytest.raises(HubError):
            a.site_audit(bad)
    with pytest.raises(HubError):
        a._get("https://evil.example/")
    with pytest.raises(HubError):
        a._get("http://wecare.digital/")
    with pytest.raises(HubError) as ei:
        ph_seo.SeoAdapter(lambda u: (_ for _ in ()).throw(RuntimeError("internal secret"))).site_audit({})
    assert "secret" not in str(ei.value)


def test_jsonld_audit_is_bounded_and_per_page():
    paths = ["/"] + ["/p%d/" % i for i in range(40)]
    a, calls = site({p: page() for p in paths})
    rep = a.jsonld_sitemap({"limit": 25})
    assert rep["audited"] == 25 and rep["sitemapUrlCount"] == 41 and rep["pagesWithJsonLd"] == 25
    assert len([c for c in calls if c not in ("https://wecare.digital/sitemap.xml",)]) == 25
    assert len(a.jsonld_sitemap({})["pages"]) == 10
    for bad in ({"limit": 26}, {"limit": 0}, {"limit": "5"}, {"limit": True}, {"u": 1}):
        with pytest.raises(HubError):
            a.jsonld_sitemap(bad)


def test_jsonld_audit_reports_errors_missing_blocks_and_http_failures():
    broken = '<script type="application/ld+json">{nope</script>'
    a, _ = site({"/": page(ld=False, extra=broken)}, sm=sitemap("/", "/gone/"))
    rep = a.jsonld_sitemap({"limit": 5})
    by = {p["page"]: p for p in rep["pages"]}
    assert "INVALID_JSON" in codes(by["https://wecare.digital/"]) and "PAGE_STATUS" in codes(by["https://wecare.digital/gone/"])
    assert rep["summary"]["error"] >= 2 and rep["pagesWithJsonLd"] == 1


def test_sitemap_index_follows_one_child_on_our_host():
    idx = '<sitemapindex><sitemap><loc>https://wecare.digital/s1.xml</loc></sitemap></sitemapindex>'
    pages = {"/": page(), "/s1.xml": sitemap("/", "/a/"), "/a/": page("https://wecare.digital/a/")}
    a, _ = site(pages, sm=idx)
    assert a.jsonld_sitemap({"limit": 5})["audited"] == 2


def test_tools_are_read_with_strict_schemas():
    for t in ph_seo.SeoAdapter().tools():
        assert t.risk == "read" and t.input_schema["additionalProperties"] is False


# ---- probes -------------------------------------------------------------------
WMT = "https://ssl.bing.com/webmaster/api.svc/json/"


def ctx(routes, fetch=None):
    c = pr.ProbeContext(lambda n: {"wecare/bing/api": {"api_key": "BINGKEY"}}.get(n), None, None, FakeHttp(routes), now=1, gh_token_fn=lambda: "")
    c.site_fetch = fetch
    return c


def test_bing_probe_runs_quota_and_sitemaps_with_the_api_spelling_of_the_site():
    http_routes = {("GET", WMT + "GetUserSites"): (200, {"d": [{"Url": "https://wecare.digital/", "IsVerified": True}]}),
                   ("GET", WMT + "GetUrlSubmissionQuota"): (200, {"d": {"DailyQuota": 100, "MonthlyQuota": 900}}),
                   ("GET", WMT + "GetFeeds"): (200, {"d": [{"Url": "https://wecare.digital/sitemap.xml"}]})}
    c = ctx(http_routes)
    ev = pr.probe_bing(c)
    got = {e.probe: e.ok for e in ev if e.stage == "tested"}
    assert got == {"get_user_sites": True, "verified_site": True, "url_submission_quota": True, "sitemaps": True}
    assert any("siteUrl=https%3A%2F%2Fwecare.digital%2F" in x["url"] for x in c.http.calls)
    assert "BINGKEY" not in " ".join(e.detail for e in ev)


def test_bing_probe_records_quota_failure_without_raising():
    c = ctx({("GET", WMT + "GetUserSites"): (200, {"d": [{"Url": "https://wecare.digital/", "IsVerified": True}]}),
             ("GET", WMT + "GetUrlSubmissionQuota"): (400, None), ("GET", WMT + "GetFeeds"): (200, {"d": []})})
    got = {e.probe: e.ok for e in pr.probe_bing(c) if e.stage == "tested"}
    assert got["url_submission_quota"] is False and got["sitemaps"] is True


def test_schema_probe_passes_and_fails_on_errors():
    ev = pr.probe_schema(ctx({}, lambda u: (200, "text/html", page())))
    assert {e.probe: e.ok for e in ev} == {"audit_home": True, "no_schema_errors_home": True}
    bad = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization"}</script>'
    ev = pr.probe_schema(ctx({}, lambda u: (200, "text/html", bad)))
    assert {e.probe: e.ok for e in ev}["no_schema_errors_home"] is False
    assert pr.probe_schema(ctx({}, lambda u: (503, "", "")))[0].ok is False
