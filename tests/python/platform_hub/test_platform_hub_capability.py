import ph_capability as cap
from ph_capability import Descriptor, Evidence

NOW = 1_000_000
D = Descriptor("svc", "Svc", "G", 1, "x", implemented=True, required_tests=("a", "b"))


def ev(stage, ok=True, probe="", at=NOW, kind="live", svc="svc"):
    return Evidence(svc, stage, ok, at, kind, probe)


def stage(d, evs, now=NOW):
    return cap.derive_stage(d, evs, now)[0]


def test_no_evidence_is_registered():
    assert stage(D, []) == "registered"


def test_offline_evidence_never_counts():
    evs = [ev("configured", kind="offline"), ev("authenticated", kind="offline"), ev("tested", probe="a", kind="offline"), ev("tested", probe="b", kind="offline")]
    assert stage(D, evs) == "registered"


def test_configured_authenticated_progression():
    assert stage(D, [ev("configured")]) == "configured"
    assert stage(D, [ev("configured"), ev("authenticated")]) == "authenticated"


def test_tested_needs_every_required_probe():
    evs = [ev("configured"), ev("authenticated"), ev("tested", probe="a")]
    s, why = cap.derive_stage(D, evs, NOW)
    assert s == "authenticated" and "b" in why[-1]
    assert stage(D, evs + [ev("tested", probe="b")]) == "operational"


def test_failed_probe_blocks_operational():
    evs = [ev("authenticated"), ev("tested", probe="a"), ev("tested", probe="b"), ev("tested", ok=False, probe="c")]
    assert stage(D, evs) == "tested"


def test_stale_evidence_drops_from_operational():
    evs = [ev("authenticated"), ev("tested", probe="a"), ev("tested", probe="b")]
    assert stage(D, evs, NOW + 8 * 86400) == "tested"


def test_unimplemented_adapter_caps_at_tested():
    d = Descriptor("svc", "Svc", "G", 3, "x", implemented=False, required_tests=("a",))
    assert stage(d, [ev("authenticated"), ev("tested", probe="a")]) == "tested"


def test_latest_failure_resets_probe():
    evs = [ev("tested", probe="a", at=NOW - 10), ev("tested", ok=False, probe="a", at=NOW)]
    assert stage(D, evs) == "registered"


def test_service_without_probes_cannot_be_tested():
    d = Descriptor("svc", "Svc", "G", 3, "x")
    assert stage(d, [ev("configured"), ev("authenticated")]) == "authenticated"


def test_matrix_rows_sorted_and_rendered():
    rows = cap.build_matrix([D, Descriptor("z", "Z", "G", 3, "m")], [ev("configured")], {"svc": "pass (3 offline)"}, NOW)
    assert [r["id"] for r in rows] == ["svc", "z"]
    assert rows[0]["flags"] == {"registered": True, "configured": True, "authenticated": False, "tested": False, "operational": False}
    md = cap.render_markdown(rows, NOW)
    assert "| 1 | Svc | yes | yes | - | - | - | pass (3 offline) |" in md


def test_production_path_services_stop_at_tested_until_deployed_hub_is_probed():
    d = Descriptor("svc", "Svc", "G", 1, "x", implemented=True, required_tests=("a",), operational_path="production")
    op = [ev("authenticated"), ev("tested", probe="a")]
    s, why = cap.derive_stage(d, op, NOW)
    assert s == "tested" and "production path" in " ".join(why)
    prod = [ev("authenticated"), Evidence("svc", "tested", True, NOW, "live", "a", path="production")]
    assert stage(d, prod) == "operational"
