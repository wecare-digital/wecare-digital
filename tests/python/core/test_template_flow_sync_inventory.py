"""Offline: template-to-Flow sync must track the canonical PUBLISHED Flow set, not a fixed count."""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "amplify/functions/messaging/whatsapp-business-api"))
from flows import template_flow_sync as sync  # noqa: E402
from lambda_utils import canonical_flows  # noqa: E402

PUBLISHED = [row[0] for row in canonical_flows.CANONICAL_FLOWS.values() if row[0] and row[1] == "PUBLISHED"]


def _graph(flow_ids):
    template = {"id": "1", "name": "t", "status": "APPROVED", "category": "UTILITY",
                "components": [{"type": "BUTTONS", "buttons": [
                    {"type": "FLOW", "flow_id": PUBLISHED[0], "flow_action": "NAVIGATE", "text": "Open"}]}]}
    flows = [{"id": fid, "name": fid, "status": "PUBLISHED", "validation_errors": [],
              "health_status": {"can_send_message": "AVAILABLE"}} for fid in flow_ids]

    def get(edge, params):
        return {"data": [template] if edge.endswith("message_templates") else flows}
    return get


def retained(fid):
    return bool(canonical_flows.published_flow_by_id(fid))


def test_expected_count_matches_canonical_published_set():
    assert sync._expected_retained_flow_count() == len(PUBLISHED) >= 8
    # Subscribe v2 (2413873616105042) is retired and v3 is DRAFT, so Subscribe is not PUBLISHED.
    assert canonical_flows.CANONICAL_FLOWS["subscribe"][1] == "DRAFT"
    assert "4476960405769910" not in PUBLISHED and "2413873616105042" not in PUBLISHED


def test_snapshot_accepts_full_canonical_published_inventory():
    links, meta = sync.snapshot(_graph(PUBLISHED + ["999"]), "123", retained)
    assert meta["retainedFlowCount"] == len(PUBLISHED) and links


def test_snapshot_refuses_when_a_published_flow_is_missing():
    with pytest.raises(ValueError, match="inventory changed"):
        sync.snapshot(_graph(PUBLISHED[:-1]), "123", retained)


def _graph_health(flow_ids, blocked):
    template = {"id": "1", "name": "t", "status": "APPROVED", "category": "UTILITY",
                "components": [{"type": "BUTTONS", "buttons": [
                    {"type": "FLOW", "flow_id": PUBLISHED[0], "flow_action": "NAVIGATE", "text": "Open"}]}]}
    flows = [{"id": fid, "name": fid,
              "status": "DEPRECATED" if fid in blocked else "PUBLISHED", "validation_errors": [],
              "health_status": {"can_send_message": "BLOCKED" if fid in blocked else "AVAILABLE"}}
             for fid in flow_ids]

    def get(edge, params):
        return {"data": [template] if edge.endswith("message_templates") else flows}
    return get


class _Table:
    def __init__(self, items):
        self.items = items

    def scan(self, **_):
        return {"Items": list(self.items)}


class _Resource:
    def __init__(self, items):
        self.table = _Table(items)

    def Table(self, _name):
        return self.table


class _Client:
    def __init__(self):
        self.calls = []

    def transact_write_items(self, **kwargs):
        self.calls.append(kwargs)


def test_snapshot_skips_template_on_blocked_flow_and_reports_it():
    links, meta = sync.snapshot(_graph_health(PUBLISHED, {PUBLISHED[0]}), "123", retained)
    assert links == {}
    assert meta["unavailableFlowTemplates"] == [{
        "flowId": PUBLISHED[0], "templateId": "1", "status": "DEPRECATED",
        "canSendMessage": "BLOCKED", "validationErrors": 0}]


def test_reconcile_is_a_no_op_when_only_blocked_flows_and_nothing_stored():
    client = _Client()
    result = sync.reconcile(_graph_health(PUBLISHED, {PUBLISHED[0]}), _Resource([]), client,
                            "123", "tbl", retained, "biz", now=100)
    assert result["success"] and result["mappedTemplates"] == 0
    assert result["unavailableFlowTemplates"][0]["flowId"] == PUBLISHED[0]
    assert client.calls == []


def test_reconcile_refuses_to_wipe_stored_mappings_when_flows_become_blocked():
    stored = [{"flowId": PUBLISHED[0], "templateId": "1", "lastVerifiedAt": 50}]
    client = _Client()
    with pytest.raises(ValueError, match="disappeared"):
        sync.reconcile(_graph_health(PUBLISHED, {PUBLISHED[0]}), _Resource(stored), client,
                       "123", "tbl", retained, "biz", now=100)
    assert client.calls == []


@pytest.mark.parametrize('account,tid,name,fid', sorted(sync._RETIRED_SUBSCRIBE))
def test_retired_subscribe_is_reported_but_never_mapped(account, tid, name, fid):
    graph = _graph(PUBLISHED)
    template = graph('message_templates', {})['data'][0]
    template.update(id=tid, name=name)
    button = template['components'][0]['buttons'][0]
    button['flow_id'] = fid
    client = _Client()
    result = sync.reconcile(graph, _Resource([]), client, account, 'tbl', retained, 'biz', now=100)
    assert result['mappedTemplates'] == 0 and not client.calls
    assert result['unavailableFlowTemplates'][0]['status'] == 'RETIRED'
    with pytest.raises(ValueError, match='unregistered'):
        sync.snapshot(graph, '123', retained)
    template['id'] = '123'
    with pytest.raises(ValueError, match='unregistered'):
        sync.snapshot(graph, account, retained)
    template['id'] = tid
    button['flow_id'] = '999'
    with pytest.raises(ValueError, match='unregistered'):
        sync.snapshot(graph, account, retained)
