"""Provider-free checks for post-call storage and dashboard reads."""
import importlib.util
import json
from pathlib import Path
from unittest.mock import Mock

import pytest


@pytest.fixture
def calls(monkeypatch):
    monkeypatch.setenv('AWS_EC2_METADATA_DISABLED', 'true')
    monkeypatch.setenv('AWS_ACCESS_KEY_ID', 'local')
    monkeypatch.setenv('AWS_SECRET_ACCESS_KEY', 'local')
    path = Path(__file__).resolve().parents[3] / 'amplify/functions/messaging/whatsapp-calling/handler.py'
    spec = importlib.util.spec_from_file_location('sip_logs', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    mod.dynamodb = Mock()
    mod._lookup_contact_id_for_inbox = Mock(return_value='')
    mod.put_call_breadcrumb = Mock()
    return mod


@pytest.mark.parametrize('phone,waba', [
    ('1016149501586345', '2094615664435155'),
    ('1055232054343117', '2513394156072604'),
    ('unknown', None), ('', None),
])
def test_receiving_line(calls, phone, waba):
    event = dict(logSchema='nano-sip-v2', callerPhone='123', phoneNumberId=phone,
                 duration='4', callId='sipcall_test')
    calls._handle_post_call_sip(event, 'test')
    calls.dynamodb.Table.assert_called_once_with(calls.CALL_LOG_TABLE)
    write = calls.dynamodb.Table.return_value.put_item.call_args.kwargs
    assert write['ConditionExpression'] == 'attribute_not_exists(id)'
    row = write['Item']
    assert row.get('wabaId') == waba
    assert row.get('phoneNumberId') == (phone if waba else None)
    assert row['duration'] == 4 and row['status'] == 'completed'
    assert row['callId'] == calls.put_call_breadcrumb.call_args.kwargs['call_id']


def test_old_default_is_never_evidence(calls):
    calls._handle_post_call_sip(dict(callerPhone='123', phoneNumberId='1055232054343117'), 'r')
    row = calls.dynamodb.Table.return_value.put_item.call_args.kwargs['Item']
    assert row['attribution'] == 'unconfirmed' and 'wabaId' not in row


def test_recent_across_pages(calls):
    calls.dynamodb.Table.return_value.scan.side_effect = [
        {'Items': [{'createdAt': 1}], 'LastEvaluatedKey': {'id': 'x'}},
        {'Items': [{'createdAt': 3}, {'createdAt': 2}]},
    ]
    result = calls._list_logs({'limit': '2'}, 'r')
    assert [r['createdAt'] for r in json.loads(result['body'])['logs']] == [3, 2]
