"""Keep the planning register discoverable and aligned with the customer catalogue."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def test_wdf_register():
    doc = (ROOT / "docs/whatsapp/README.md").read_text()
    rows = [[cell.strip() for cell in line.strip("|").split("|")]
            for line in doc.splitlines() if line.startswith("| WDF-")]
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
