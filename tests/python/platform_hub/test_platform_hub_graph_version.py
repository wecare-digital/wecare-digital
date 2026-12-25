import json
import pathlib
import ph_core as core
def test_hub_graph_version_matches_fleet_mirror():
    mirror = json.loads((pathlib.Path(__file__).resolve().parents[3] / "config" / "vendor-versions.json").read_text())
    assert core.META_GRAPH_VERSION == mirror["metaGraphApiVersion"]
    assert core.META_GRAPH_BASE == mirror["metaGraphApiBase"] + "/"
