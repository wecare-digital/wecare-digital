import hashlib
import hmac
import ph_probes as pr
import ph_provider_probes as pp
import ph_registry as reg
import ph_google_auth as ga
from hub_fakes import FakeHttp

META = {"wecare/meta-system-user-token": {"access_token": "TOKSECRET", "app_secret": "APPSEC"},
        "wecare/meta/payments": {"waba_accounts": {"1111111111111111": {}, "_note": {}}}}


def ctx(secrets, routes=None, tokens=None, http=None):
    return pr.ProbeContext(lambda n: secrets.get(n), tokens, None, http or FakeHttp(routes or {}), now=7)


def _no_secret(ev, *values):
    text = repr([e.to_json() for e in ev])
    return all(v not in text for v in values)


def test_all_new_probes_are_registered_and_do_not_shadow_core_probes():
    assert set(pp.PROBES) <= set(reg.BY_ID)
    assert not set(pp.PROBES) & set(pr.PROBES)


def test_provider_probes_import_first_without_cycle():
    import subprocess, sys
    code = "import ph_provider_probes, ph_probes; print(len(ph_provider_probes.PROBES))"
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True,
                       env={"PYTHONPATH": "amplify/functions/integrations/platform-hub"})
    assert r.returncode == 0, r.stderr


def test_whatsapp_probe_reads_numbers_and_templates_with_appsecret_proof():
    proof = hmac.new(b"APPSEC", b"TOKSECRET", hashlib.sha256).hexdigest()
    http = FakeHttp({("GET", pp.GRAPH + "1111111111111111/phone_numbers"): (200, {"data": [{"status": "CONNECTED", "quality_rating": "GREEN"}]}),
                     ("GET", pp.GRAPH + "1111111111111111/message_templates"): (200, {"data": []})})
    ev = pp.PROBES["whatsapp-business"](ctx(META, http=http))
    assert {e.probe for e in ev if e.ok and e.stage == "tested"} == {"phone_numbers", "templates_read"}
    assert all("appsecret_proof=" + proof in c["url"] for c in http.calls)
    assert all(c["method"] == "GET" for c in http.calls)
    assert _no_secret(ev, "TOKSECRET", "APPSEC")


def test_meta_devtools_invalid_token_fails():
    http = FakeHttp({("GET", pp.GRAPH + "debug_token"): (200, {"data": {"is_valid": False}})})
    ev = pp.probe_meta_devtools(ctx(META, http=http))
    assert not any(e.ok for e in ev)


def test_plivo_and_amadeus_use_get_only_and_hide_keys():
    http = FakeHttp({("GET", "https://api.plivo.com/v1/Account/AID/Number/"): (200, {"objects": [{"number": "1"}], "meta": {}}),
                     ("GET", "https://api.plivo.com/v1/Account/AID/Call/"): (200, {"objects": [], "meta": {}}),
                     ("GET", "https://api.plivo.com/v1/Account/AID/Message/"): (200, {"objects": [], "meta": {}}),
                     ("GET", "https://api.plivo.com/v1/Account/AID/"): (200, {"account_type": "x"}),
                     ("GET", "https://api.amadeus.com/v1/reference-data/airlines"): (200, {"data": [{"iataCode": "AI"}]}),
                     ("GET", "https://api.amadeus.com/v1/reference-data/locations"): (200, {"data": [{"iataCode": "DEL"}]})})
    c = ctx({"wecare/plivo/api": {"auth_id": "AID", "auth_token": "PLIVOSECRET"}, "wecare/amadeus-travel-builder": {"_raw": "AMAKEY"}}, http=http)
    ev = pp.probe_plivo(c) + pp.probe_amadeus(c)
    assert sum(e.ok and e.stage == "authenticated" for e in ev) == 2
    assert {e.probe for e in ev if e.ok and e.stage == "tested"} == {"account_get", "numbers_list", "activity_counts", "reference_airlines", "place_search"}
    assert {c_["method"] for c_ in http.calls} == {"GET"}
    assert [c_ for c_ in http.calls if "amadeus" in c_["url"]][0]["headers"]["X-API-Key"] == "AMAKEY"
    assert _no_secret(ev, "PLIVOSECRET", "AMAKEY")
def test_ecourts_probe_uses_only_free_endpoints():
    from ph_business import ECOURTS_API
    http = FakeHttp({("GET", ECOURTS_API + "causelist/available-dates"): (200, {"data": ["2026-12-23"]}),
                     ("GET", ECOURTS_API + "v2/facets/search"): (200, {"groups": [{"n": 1}]})})
    ev = pp.probe_ecourts(ctx({"ecourts-india": {"_raw": "eci_live_KEYSECRET"}}, http=http))
    assert {e.probe for e in ev if e.ok and e.stage == "tested"} == {"available_dates", "facet_search"}
    assert any(e.stage == "authenticated" and e.ok for e in ev) and _no_secret(ev, "KEYSECRET")
    assert all(c["url"].startswith(ECOURTS_API + ("causelist/" if "causelist" in c["url"] else "v2/facets/")) for c in http.calls)
    assert not any(e.ok for e in pp.probe_ecourts(ctx({}, http=http)))
def test_google_probe_failure_records_http_status():
    http = FakeHttp({("GET", "https://merchantapi.googleapis.com/accounts/v1beta/accounts"): (404, None)})
    ev = pp.probe_merchant(ctx({}, tokens=ga.StaticTokenProvider("t"), http=http))
    assert len(ev) == 1 and not ev[0].ok and "404" in ev[0].detail


def test_google_probe_without_token_provider_fails_closed():
    ev = pp.probe_search_console(ctx({}))
    assert not ev[0].ok


def test_operator_secret_fn_always_returns_dicts():
    import importlib.util, pathlib, sys
    root = pathlib.Path(__file__).resolve().parents[3]
    spec = importlib.util.spec_from_file_location("platform_hub_cli", root / "scripts/platform_hub.py")
    cli = importlib.util.module_from_spec(spec); spec.loader.exec_module(cli)

    class SM:
        class exceptions:
            class ResourceNotFoundException(Exception):
                pass
        def __init__(self, values): self.values = values
        def get_secret_value(self, SecretId):
            if SecretId not in self.values:
                raise self.exceptions.ResourceNotFoundException()
            return {"SecretString": self.values[SecretId]}

    class Sess:
        def __init__(self, sm): self.sm = sm
        def client(self, name): return self.sm
    get = cli.secret_fn(Sess(SM({"bare": " KEY ", "json": '{"a": 1}', "list": "[1]", "empty": ""})))
    assert get("bare") == {"_raw": "KEY"} and get("json") == {"a": 1}
    assert get("list") == {} and get("empty") == {} and get("missing") is None
