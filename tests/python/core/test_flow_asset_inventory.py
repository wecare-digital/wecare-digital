"""The current inventory is independent of legacy launch contracts and history."""
import json
from pathlib import Path
from lambda_utils import flow_asset_inventory as inventory

ROOT = Path(__file__).resolve().parents[3]

def test_approved_inventory_mirror():
    assets = json.loads((ROOT / 'src/content/whatsappFlowAssets.json').read_text())
    current = assets['current']
    assert assets['wabaId'] == inventory.WABA_ID
    assert [item['number'] for item in current] == list(range(1, 58))
    assert len({item['flowId'] for item in current}) == len({item['flowName'] for item in current}) == 57
    assert all(item['flowName'].startswith(f"{item['number']}-WA-WD-") for item in current)
    assert current[0]['flowId'] == '1829483885020943' and current[0]['status'] == 'PUBLISHED'
    assert current[53]['flowId'] == '1646535770024206' and current[53]['status'] == 'PUBLISHED'
    assert all(item['status'] == 'DRAFT' for item in current[1:] if item['number'] != 54)
    assert inventory.CURRENT == {item['flowId']: (item['flowName'], item['status']) for item in current}
    retired_ids = ["39581903361452878","2988393421499259","2413873616105042","2684704509047883","1933489271340286","993516553092471","1701410018383986","993862443003108","1804165164183485","2408621596338289"]
    assert all(not inventory.is_current(flow_id) for flow_id in retired_ids)
