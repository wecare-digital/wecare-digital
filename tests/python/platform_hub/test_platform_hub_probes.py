import ph_probes as pr
import ph_capability as cap
import ph_registry as reg
import ph_google_auth as ga
from hub_fakes import FakeHttp


def ctx(secrets, routes=None, tokens=None):
    return pr.ProbeContext(lambda n: secrets.get(n), tokens, None, FakeHttp(routes or {}), now=1_000_000, gh_token_fn=lambda: "")


def test_configured_probe_reports_names_never_values():
    d = reg.BY_ID["razorpay"]
    ok = pr.probe_configured(d, ctx({"wecare/razorpay/api": {"key_id": "A", "key_secret": "B"}}))
    assert ok.ok
    bad = pr.probe_configured(d, ctx({"wecare/razorpay/api": {"key_id": "A", "key_secret": ""}}))
    assert not bad.ok and "key_secret (empty)" in bad.detail
    gone = pr.probe_configured(reg.BY_ID["openai-ads"], ctx({}))
    assert not gone.ok and "absent" in gone.detail


def test_identity_based_services_have_no_configured_probe():
    assert pr.probe_configured(reg.BY_ID["aws-core"], ctx({})) is None


def test_openai_probe_without_key_cannot_authenticate():
    ev = pr.probe_openai(ctx({}))
    stages = {(e.stage, e.probe): e.ok for e in ev}
    assert stages[("tested", "capi_validate_only")] is False and ("authenticated", "") not in stages


def test_openai_probe_with_key_authenticates_via_validate_only():
    c = ctx({"wecare/openai-conversions-api": {"api_key": "K"}}, {("POST", "https://bzr.openai.com/v1/events"): (200, {})})
    c.now = int(__import__("time").time())  # the documented 7-day timestamp window applies to the probe event
    ev = pr.probe_openai(c)
    assert any(e.stage == "authenticated" and e.ok for e in ev)
    sent = c.http.calls[0]["json"]
    assert sent["validate_only"] is True and sent["events"][0]["id"].startswith("probe:hubprobe-") and sent["events"][0]["type"] == "page_viewed"


def test_razorpay_probe_success_and_failure():
    good = ctx({"wecare/razorpay/api": {"key_id": "a", "key_secret": "b"}},
               {("GET", "https://api.razorpay.com/v1/payments"): (200, {"items": []}), ("GET", "https://api.razorpay.com/v1/settlements"): (200, {"items": []})})
    ev = pr.probe_razorpay(good)
    assert all(e.ok for e in ev) and {e.stage for e in ev} == {"tested", "authenticated"}
    bad = ctx({"wecare/razorpay/api": {"key_id": "a", "key_secret": "b"}}, {("GET", "https://api.razorpay.com/v1/"): (401, None)})
    assert not any(e.ok for e in pr.probe_razorpay(bad))


def test_gtm_probe_end_to_end_with_fake_service():
    web = "accounts/6372080304/containers/261596462"
    routes = {("GET", "https://tagmanager.googleapis.com/tagmanager/v2/accounts/6372080304/containers"): (200, {"container": [
                {"path": web, "publicId": "GTM-A", "usageContext": ["web"]}, {"path": "accounts/6372080304/containers/266564216", "publicId": "GTM-B", "usageContext": ["server"]}]}),
              ("GET", "https://tagmanager.googleapis.com/tagmanager/v2/%s/versions:live" % web): (200, {"containerVersionId": "1", "container": {"publicId": "GTM-A"}, "tag": []})}
    c = ctx({}, routes, ga.StaticTokenProvider("t"))
    monkey = pr.ph_gtm.GtmAdapter._fetch_site
    pr.ph_gtm.GtmAdapter._fetch_site = lambda self, url: "GTM-A"
    try:
        ev = pr.probe_gtm(c)
    finally:
        pr.ph_gtm.GtmAdapter._fetch_site = monkey
    ok = {e.probe for e in ev if e.ok and e.stage == "tested"}
    assert ok == {"list_containers", "live_version", "audit_tracking"}
    d = reg.BY_ID["google-tag-manager"]
    assert cap.derive_stage(d, ev, 1_000_000)[0] == "tested"  # operator-path evidence cannot make the hub operational


def test_probe_failure_is_recorded_not_raised():
    ev = pr.probe_gtm(ctx({}, {}, ga.StaticTokenProvider("t")))
    assert ev and not ev[0].ok and ev[0].probe == "list_containers"


def test_every_probe_target_exists_in_registry():
    assert set(pr.PROBES) <= set(reg.BY_ID)
    for d in reg.DESCRIPTORS:
        assert d.id and d.next_step or d.implemented


def test_meta_probe_signs_with_appsecret_proof_and_requires_ads_read():
    import hashlib, hmac
    sec = {"wecare/meta-system-user-token": {"access_token": "TOK", "app_secret": "APPSEC"}}
    routes = {("GET", "https://graph.facebook.com/v21.0/me/permissions"): (200, {"data": [{"permission": "ads_read", "status": "granted"}]}),
              ("GET", "https://graph.facebook.com/v21.0/me/adaccounts"): (200, {"data": [{"id": "act_1"}]})}
    c = ctx(sec, routes)
    ev = pr.probe_meta(c)
    assert {(e.stage, e.probe) for e in ev if e.ok} == {("tested", "permissions"), ("authenticated", ""), ("tested", "ad_accounts")}
    proof = hmac.new(b"APPSEC", b"TOK", hashlib.sha256).hexdigest()
    assert all("appsecret_proof=" + proof in call["url"] for call in c.http.calls)
    assert all("TOK" not in call["url"] for call in c.http.calls)
    no_ads = ctx(sec, {("GET", "https://graph.facebook.com/v21.0/me/permissions"): (200, {"data": [{"permission": "public_profile", "status": "granted"}]})})
    assert not [e for e in pr.probe_meta(no_ads) if e.stage == "authenticated"]
    assert not any(e.ok for e in pr.probe_meta(ctx({})))
