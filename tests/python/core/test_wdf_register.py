"""Keep the planning register discoverable and aligned with the customer catalogue."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def test_wdf_register():
    doc = (ROOT / "docs/whatsapp/README.md").read_text()
    plans = doc.split("## Scope and status", 1)[1]
    rows = [[cell.strip() for cell in line.strip("|").split("|")]
            for line in plans.splitlines() if line.startswith("| WDF-")]
    assert all(len(row) == 6 and all(row) for row in rows)
    assert [row[0] for row in rows] == [f"WDF-{n}" for n in range(1, len(rows) + 1)]
    assert rows[0][2:] == ["elsewhere-flight", "FLIGHT", "Published", "flight_search"]
    for index in (2, 3):
        assert len({row[index].casefold() for row in rows}) == len(rows)
    keys = {row[2] for row in rows}
    catalogue = json.loads((ROOT / "src/content/shopCatalogueDisplay.json").read_text())
    assert {item["slug"] for item in catalogue} <= keys
    for file in ("content/shopProducts.ts", "config/whatsappServiceEntries.ts"):
        slugs = set(re.findall(r"""\bslug:\s*['"]([^'"]+)['"]""", (ROOT / "src" / file).read_text()))
        assert slugs and slugs <= keys
    assert {"referral", "contact", "track-request"} <= keys
    assert (ROOT / "docs/whatsapp/WDF-STANDARD.md").is_file()


def test_wdf_asset_identity():
    from lambda_utils.canonical_flows import CANONICAL_FLOWS

    snapshot, plans = (ROOT / "docs/whatsapp/README.md").read_text().split("## Scope and status", 1)
    def cells(section):
        return [[part.strip() for part in line.strip("|").split("|")]
                for line in section.splitlines() if line.startswith("| WDF-")]

    capabilities = {row[0]: row[-1] for row in cells(plans)}
    assets = cells(snapshot)
    assert len({row[0] for row in assets}) == len(assets)
    assert len({row[2] for row in assets}) == len(assets)
    assert {row[1] for row in assets} == {
        key for key, (_, status, _) in CANONICAL_FLOWS.items() if status == "PUBLISHED"}
    for plan, capability, flow_id, meta_status, _ in assets:
        assert capabilities[plan] == capability
        assert CANONICAL_FLOWS[capability][:2] == (flow_id, meta_status)
    assert "2684704509047883" not in {row[2] for row in assets}
