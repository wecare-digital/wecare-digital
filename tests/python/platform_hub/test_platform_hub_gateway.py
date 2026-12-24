"""Consent, conversion and Google tag gateway diagnostics (read-only GTM tools)."""
import pytest
import ph_core as core
import ph_gtm
import ph_tracking_audit as audit
from ph_core import HubError
from hub_fakes import FakeHttp
from test_platform_hub_gtm import Tokens, WEB, SRV

HTML = ("<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}"
        "gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500});</script>"
        "<script>(function(w,d){function go(){(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});"
        "var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';"
        "j.async=true;j.src='/xnsn/?id='+i+dl;"
        "j.onerror=function(){j.onerror=null;var k=d.createElement(s);k.async=true;k.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(k,f);};"
        "f.parentNode.insertBefore(j,f);})(w,d,'script','dataLayer','GTM-TXZ8JT78');}})(window,document);</script>")


def tag(tid, typ, params=None, consent=None, paused=False, triggers=("2",), name=None):
    t = {"tagId": tid, "name": name or "t" + tid, "type": typ, "firingTriggerId": list(triggers),
         "parameter": [{"key": k, "type": "template", "value": v} for k, v in (params or {}).items()]}
    if consent:
        t["consentSettings"] = {"consentStatus": consent, "consentType": {"type": "list", "list": [{"type": "template", "value": "ad_storage"}]}}
    if paused:
        t["paused"] = True
    return t


def codes(findings):
    return {f["code"] for f in findings}


# -- consent -----------------------------------------------------------------------------------------------------------
def test_consent_signals_default_denied_before_loader():
    s = audit.extract_consent_signals(HTML)
    assert s["default_declared"] and s["default_before_loader"]
    assert s["default"] == {"ad_storage": "denied", "ad_user_data": "denied", "ad_personalization": "denied", "analytics_storage": "denied"}
    assert "SITE_CONSENT_DEFAULT_GRANTED" not in codes(audit.analyze_consent({}, s))


def test_consent_default_granted_or_after_loader_is_an_error():
    granted = HTML.replace("ad_storage:'denied'", "ad_storage:'granted'")
    assert "SITE_CONSENT_DEFAULT_GRANTED" in codes(audit.analyze_consent({}, audit.extract_consent_signals(granted)))
    after = HTML.split("<script>(function(w,d)")[1]
    late = "<script>(function(w,d)" + after + HTML.split("<script>(function(w,d)")[0]
    assert "SITE_CONSENT_DEFAULT_AFTER_LOADER" in codes(audit.analyze_consent({}, audit.extract_consent_signals(late)))
    assert "SITE_CONSENT_DEFAULT_MISSING" in codes(audit.analyze_consent({}, audit.extract_consent_signals("<html></html>")))


def test_custom_pixel_tags_need_a_consent_check_and_notneeded_is_an_error():
    v = {"tag": [tag("1", "html", {"html": "fbq('init','1234567890')"}),
                 tag("2", "html", {"html": "oaiq('init',{pixelId:'x'})"}, consent="needed"),
                 tag("3", "html", {"html": "uetq.push('pageLoad')"}, consent="notNeeded"),
                 tag("4", "awct", {"conversionId": "1", "conversionLabel": "a"}),
                 tag("5", "html", {"html": "fbq('init','1')"}, paused=True)]}
    f = audit.analyze_consent(v)
    by = {x["refs"][0]: x["code"] for x in f if x["refs"]}
    assert by["tag 1 (t1)"] == "CUSTOM_PIXEL_WITHOUT_CONSENT_CHECK"
    assert "tag 2 (t2)" not in by
    assert by["tag 3 (t3)"] == "CONSENT_NOT_NEEDED_ON_MARKETING"
    assert by["tag 4 (t4)"] == "GOOGLE_TAG_BUILT_IN_CONSENT"
    assert "tag 5 (t5)" not in by  # paused tags do not fire


# -- conversions -------------------------------------------------------------------------------------------------------
def test_duplicate_conversions_and_missing_linker_and_event_id():
    v = {"tag": [tag("1", "awct", {"conversionId": "18396505964", "conversionLabel": "L"}),
                 tag("2", "awct", {"conversionId": "18396505964", "conversionLabel": "L"}),
                 tag("3", "gaawe", {"measurementId": "G-6GW8JXKKT7", "eventName": "purchase"}, triggers=("9",)),
                 tag("4", "gaawe", {"measurementId": "G-6GW8JXKKT7", "eventName": "purchase"}, triggers=("9",)),
                 tag("5", "html", {"html": "fbq('init','1234567890');fbq('track','Purchase',{value:1})"}),
                 tag("6", "html", {"html": "fbq('init','1234567890');"}),
                 tag("7", "html", {"html": "uetq.push('event','purchase')"}),
                 tag("8", "html", {"html": "window.uetq=window.uetq||[]"})]}
    c = codes(audit.analyze_conversions(v))
    assert {"ADS_CONVERSION_DUPLICATE", "GA4_EVENT_DUPLICATE", "META_DUPLICATE_INIT", "META_PURCHASE_WITHOUT_EVENT_ID",
            "UET_DUPLICATE", "CONVERSION_LINKER_MISSING"} <= c


def test_clean_container_has_no_errors_and_event_id_is_accepted():
    v = {"tag": [tag("1", "awct", {"conversionId": "1", "conversionLabel": "L"}), tag("2", "gclidw"),
                 tag("3", "html", {"html": "fbq('track','Purchase',{value:1},{eventID:'purchase:abc'})"})]}
    f = audit.analyze_conversions(v)
    assert not [x for x in f if x["severity"] in ("error", "warning")]
    assert "UET_NOT_CONFIGURED" in codes(f)


def test_meta_pixel_in_site_and_gtm_is_flagged():
    v = {"tag": [tag("1", "html", {"html": "fbq('init','1234567890')"})]}
    f = audit.analyze_conversions(v, {"meta_pixels": ["1234567890"], "openai_pixels": []})
    assert "META_SITE_AND_GTM_BOTH" in codes(f)


# -- gateway page analysis and probes ----------------------------------------------------------------------------------
def test_gateway_html_has_one_loader_through_xnsn_with_a_fallback():
    a = audit.analyze_gateway_html(HTML, "GTM-TXZ8JT78")
    assert a["loader_snippets"] == 1 and a["gateway_loader"] and a["canonical_fallback"] and not a["canonical_primary"]
    assert a["container_referenced"] and a["consent_before_loader"] and a["findings"] == []


def test_gateway_html_flags_canonical_loader_and_second_loader():
    canonical = HTML.replace("j.src='/xnsn/?id='", "j.src='https://www.googletagmanager.com/gtm.js?id='")
    assert "GATEWAY_NOT_IN_LOADER" in codes(audit.analyze_gateway_html(canonical, "GTM-TXZ8JT78")["findings"])
    assert "GTM_LOADER_COUNT" in codes(audit.analyze_gateway_html(HTML + HTML.split("</script>")[1], "GTM-TXZ8JT78")["findings"])
    assert "GTM_CONTAINER_NOT_SERVED" in codes(audit.analyze_gateway_html(HTML, "GTM-OTHER1")["findings"])


def test_probe_evaluation():
    assert audit.evaluate_probe("geo_health", 200, "text/html", "ok")["ok"]
    assert not audit.evaluate_probe("geo_health", 500, "text/html", "")["ok"]
    js = "(function(){w.google_tag_manager=1})"
    assert audit.evaluate_probe("loader_slash", 200, "application/javascript; charset=UTF-8", js)["ok"]
    assert not audit.evaluate_probe("loader_exact", 404, "text/html", "<html>")["ok"]
    assert not audit.evaluate_probe("loader_exact", 200, "text/html", js)["ok"]


# -- the MCP tools -----------------------------------------------------------------------------------------------------
LIVE = {"containerVersionId": "14", "container": {"publicId": "GTM-TXZ8JT78"},
        "tag": [tag("3", "googtag", {"tagId": "AW-18396505964"}), tag("4", "gclidw")], "trigger": []}


def reader(site=HTML, probes=None, routes=None):
    r = {("GET", ph_gtm.BASE + WEB + "/versions:live"): (200, LIVE),
         ("GET", ph_gtm.BASE + WEB): (200, {"path": WEB, "publicId": "GTM-TXZ8JT78", "usageContext": ["web"]}),
         ("GET", ph_gtm.BASE + SRV): (200, {"path": SRV, "publicId": "GTM-NPR6TB98", "usageContext": ["server"]})}
    r.update(routes or {})
    rd = ph_gtm.GtmReader(Tokens(), FakeHttp(r), site_fetch=lambda url: site)
    seen = []
    def probe(url):
        seen.append(url)
        return (probes or {}).get(url.split("wecare.digital")[1], (404, "text/html", ""))
    rd._probe = probe
    return rd, seen


def test_new_tools_are_registered_read_only_and_not_deploy_class():
    names = {t.name: t for t in reader()[0].tools()}
    for n in ("gtm_audit_consent", "gtm_diagnose_conversions", "gtm_gateway_status", "gtm_gateway_health"):
        assert names[n].risk == core.READ


def test_audit_consent_tool_reads_live_version_and_site():
    rd, _ = reader()
    out = rd.audit_consent({"container_path": WEB, "site_url": "https://wecare.digital/"})
    assert out["siteConsent"]["default_before_loader"] and out["summary"]["error"] == 0
    with pytest.raises(HubError):
        rd.audit_consent({"container_path": WEB, "site_url": "https://evil.example/"})
    with pytest.raises(HubError):
        rd.audit_consent({"container_path": "accounts/6372080304/containers/42"})


def test_gateway_status_reports_loader_and_cannot_read_cloudfront():
    out = reader()[0].gateway_status({"container_path": WEB})
    assert out["measurementPath"] == "/xnsn" and out["origin"] == "GTM-TXZ8JT78.fps.goog"
    assert out["page"]["gateway_loader"] and "cannot read CloudFront" in out["edge"]


def test_gateway_health_runs_three_fixed_probes_against_an_allowed_host_only():
    js = (200, "application/javascript; charset=UTF-8", "w.google_tag_manager=1")
    rd, seen = reader(probes={"/xnsn/?validate_geo=healthy": (200, "text/html", "ok"),
                              "/xnsn/?id=GTM-TXZ8JT78": js, "/xnsn?id=GTM-TXZ8JT78": js})
    out = rd.gateway_health({"container_path": WEB})
    assert out["healthy"] is True and len(out["checks"]) == 3
    assert seen == ["https://wecare.digital/xnsn/?validate_geo=healthy", "https://wecare.digital/xnsn/?id=GTM-TXZ8JT78",
                    "https://wecare.digital/xnsn?id=GTM-TXZ8JT78"]
    assert reader()[0].gateway_health({"container_path": WEB})["healthy"] is False
    with pytest.raises(HubError):
        rd.gateway_health({"container_path": WEB, "host": "evil.example"})
    with pytest.raises(HubError):  # server containers are not served through the gateway
        rd.gateway_health({"container_path": SRV})
