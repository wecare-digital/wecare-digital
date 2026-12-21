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


def test_unified_audit_snapshot():
    """The dated exports must agree even when later plans are appended."""
    import csv
    from collections import Counter
    from html import unescape

    folder = ROOT / "docs/whatsapp"
    audit = folder / "audit-2026-12-21"
    master = (folder / "WDF-UNIFIED.md").read_text()
    with (audit / "flows.csv").open(encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))
    cards = (audit / "register.html").read_text().split("<article ")[1:]
    table = [line for line in master.splitlines() if line.startswith("| WDF-")]
    assert len(rows) == len(cards) == len(table) == 52
    assert Counter(row["Plan stage"] for row in rows) == {
        "Published": 1, "Proposed": 39, "Migration review": 8, "Protected review": 4}
    assert sum(int(row["New Flow candidates"]) for row in rows) == 39
    assert len({row["Meta ID (text)"] for row in rows if row["Meta ID (text)"].isdigit()}) == 9
    for i, (row, card, line) in enumerate(zip(rows, cards, table), 1):
        assert row["Plan"] == f"WDF-{i}"
        assert [cell.strip() for cell in line.strip("|").split("|")] == [
            row[key] for key in ("Plan", "Product or service", "Plan stage", "New Flow candidates",
                                 "Keyword candidate only", "Recommendation")]
        content = unescape(card.split("</article>")[0])
        assert all(value in content for value in row.values())
    for name in ("README.md", "WDF-STANDARD.md"):
        assert "(WDF-UNIFIED.md)" in (folder / name).read_text()


def test_master_prompt_and_baseline_identities():
    import csv

    folder = ROOT / "docs/whatsapp"
    index = (folder / "README.md").read_text()
    master = (folder / "WDF-MASTER.md").read_text()
    starter = (folder / "WDF-STARTER.md").read_text()
    assert re.findall(r"^## (\d+)\. ", master, re.M) == [str(i) for i in range(1, 30)]
    for name in ("WDF-MASTER.md", "WDF-STARTER.md"):
        assert f"]({name})" in index
    for name in ("README.md", "WDF-MASTER.md", "WDF-UNIFIED.md", "WDF-STANDARD.md", "WDF-1.md"):
        assert f"docs/whatsapp/{name}" in starter and (folder / name).is_file()
    for doc in (master, starter, index):
        for target in re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", doc):
            if "://" not in target:
                assert (folder / target).is_file(), target

    # Preserve baseline identities while allowing status changes and additional plans.
    plans = index.split("## Scope and status", 1)[1]
    keys = {cells[0]: cells[2] for cells in
            ([s.strip() for s in line.strip("|").split("|")]
             for line in plans.splitlines() if line.startswith("| WDF-"))}
    with (folder / "audit-2026-12-21/flows.csv").open(encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            assert keys[row["Plan"]] == row["Source key"]
