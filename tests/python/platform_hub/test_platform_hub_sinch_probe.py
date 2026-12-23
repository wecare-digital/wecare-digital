import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts"))
import platform_hub_sinch as ps
import ph_probes as pr
import ph_registry as reg
from ph_core import HubError
from hub_fakes import FakeHttp
import pytest

SEC = {"wecare/sinch/rcs": {"username": "u", "password": "PWSECRET", "project_id": "p1", "bot_id": "b1"}}


def ctx(http, secrets=SEC):
    return pr.ProbeContext(lambda n: secrets.get(n), None, None, http, now=7)


def http_ok():
    return FakeHttp({("POST", ps.RCS_AUTH): (200, {"access_token": "TOKSECRET"}),
                     ("GET", ps.RCS_API + "p1/apps"): (200, {"apps": [{}]}),
                     ("GET", ps.RCS_TEMPLATES + "b1/templates"): (200, [{"name": "t", "standAlone": {"cardTitle": "BODYSECRET"}}])})


def test_probe_records_token_apps_and_templates_without_sending_or_leaking():
    http = http_ok()
    ev = ps.probe_sinch(ctx(http))
    assert [e.stage for e in ev if e.ok] == ["tested", "authenticated"] and "apps=1 templates=1" in ev[-1].detail
    assert not any("send" in c["url"] for c in http.calls)
    assert {c["method"] for c in http.calls} == {"GET", "POST"}
    text = repr([e.to_json() for e in ev])
    assert not any(v in text for v in ("PWSECRET", "TOKSECRET", "BODYSECRET"))


def test_templates_return_names_only_and_bad_credentials_are_reported():
    out = ps.SinchRcsAdapter(lambda: SEC["wecare/sinch/rcs"], http_ok()).templates({})
    assert out == {"count": 1, "templates": [{"name": "t", "type": None, "orientation": None}]}
    bad = ps.probe_sinch(ctx(FakeHttp({("POST", ps.RCS_AUTH): (401, None)})))
    assert not any(e.ok for e in bad) and "rejected" in bad[0].detail
    with pytest.raises(HubError, match="not configured"):
        ps.SinchRcsAdapter(lambda: {"username": "u"}, http_ok()).status({})


def test_sinch_probe_is_registered_for_a_known_service_and_not_shipped_in_the_hub_package():
    assert set(ps.PROBES) <= set(reg.BY_ID)
    hub = Path(__file__).resolve().parents[3] / "amplify/functions/integrations/platform-hub"
    assert not any("https://auth.aclwhatsapp" in f.read_text() or "https://convapi.aclwhatsapp" in f.read_text() for f in hub.glob("ph_*.py"))
