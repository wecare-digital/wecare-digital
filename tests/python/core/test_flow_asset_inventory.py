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
    assert current[53]['flowId'] == '1703927017928832' and current[53]['status'] == 'PUBLISHED'
    assert all(item['status'] == 'DRAFT' for item in current[1:] if item['number'] != 54)
    assert inventory.CURRENT == {item['flowId']: (item['flowName'], item['status']) for item in current}
    retired_ids = ["1646535770024206","39581903361452878","2988393421499259","2413873616105042","2684704509047883","1933489271340286","993516553092471","1701410018383986","993862443003108","1804165164183485","2408621596338289"]
    assert all(not inventory.is_current(flow_id) for flow_id in retired_ids)

def test_draft_asset_policy_all_55():
    drafts = {key: name for key, (name, status) in inventory.CURRENT.items() if status == "DRAFT"}
    assert len(drafts) == 55
    for flow_id, name in drafts.items():
        meta = {"id": flow_id, "name": name, "status": "DRAFT",
                "whatsapp_business_account": {"id": inventory.WABA_ID},
                "application": {"id": "test-app"}}
        assert inventory.draft_name(flow_id) == name
        assert inventory.is_verified_draft(flow_id, meta, inventory.WABA_ID, "test-app")
        for key, bad_value in [
            ("id", "0"), ("name", "other"), ("status", "PUBLISHED"),
            ("status", "DEPRECATED"), ("whatsapp_business_account", {"id": "other"}),
            ("application", {"id": "other"}), ("application", None),
        ]:
            assert not inventory.is_verified_draft(flow_id, {**meta, key: bad_value}, inventory.WABA_ID, "test-app")
        unassociated = {**meta, "application": None}
        assert not inventory.is_verified_draft(flow_id, unassociated, inventory.WABA_ID, "test-app")
        assert inventory.is_verified_draft(flow_id, unassociated, inventory.WABA_ID, "test-app", waba_member=True)
        no_owner = {**unassociated, "whatsapp_business_account": None}
        assert inventory.is_verified_draft(flow_id, no_owner, inventory.WABA_ID, "test-app", waba_member=True)
        for bad in [
            {**unassociated, "whatsapp_business_account": {"id": "foreign"}},
            {**unassociated, "application": {"id": "foreign"}},
            {**unassociated, "status": "PUBLISHED"},
            {**unassociated, "name": "foreign"},
            {**unassociated, "id": "foreign"},
        ]:
            assert not inventory.is_verified_draft(flow_id, bad, inventory.WABA_ID, "test-app", waba_member=True)
        assert not inventory.is_verified_draft(flow_id, meta, "other", "test-app")
        assert not inventory.is_verified_draft(flow_id, meta, inventory.WABA_ID, "")
        assert not inventory.is_verified_draft(flow_id, None, inventory.WABA_ID, "test-app")
    assert not inventory.draft_name("1703927017928832")
    assert not inventory.draft_name("1646535770024206")
    assert not inventory.draft_name("1829483885020943")
    assert not inventory.draft_name("1933489271340286")
    assert not inventory.draft_name("unknown")
