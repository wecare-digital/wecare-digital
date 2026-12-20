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


@pytest.mark.parametrize('phone,waba,digits', [
    ('1016149501586345', '2094615664435155', '919330994400'),
    ('1055232054343117', '2513394156072604', '919903300044'),
])
def test_meta_sip_log_only(calls, phone, waba, digits):
    calls._auto_pickup_and_play = Mock()
    calls._queue_call_alert = Mock()
    for stage in ['call_created', 'terminate']:
        calls._handle_call_event(waba, dict(event=stage, id='wacid.test', to=digits,
                                            direction='USER_INITIATED', timestamp='1797737040'),
                                 dict(phone_number_id=phone), [], 'r')
    writes = calls.dynamodb.Table.return_value.update_item.call_args_list
    assert len(writes) == 2
    for write in writes:
        assert write.kwargs['Key'] == {'id': 'sip_wacid.test'}
        values = write.kwargs['ExpressionAttributeValues']
        assert values[':wabaId'] == waba and values[':phoneNumberId'] == phone
        assert values[':toNumber'] == '+' + digits
        assert '#sipRank < :sipRank' in write.kwargs['ConditionExpression']
    calls._auto_pickup_and_play.assert_not_called()
    calls._queue_call_alert.assert_not_called()


def test_wrong_line_is_rejected(calls):
    calls._handle_call_event(calls.WABA2_ID, dict(event='call_created', id='wacid.test'),
                             dict(phone_number_id=calls.PHONE1_META_ID), [], 'r')
    calls.dynamodb.Table.assert_not_called()


def test_meta_and_nano_replays(calls):
    moto = pytest.importorskip('moto')
    with moto.mock_aws():
        calls.dynamodb = calls.boto3.resource('dynamodb', region_name='us-east-1')
        table = calls.dynamodb.create_table(
            TableName=calls.CALL_LOG_TABLE, BillingMode='PAY_PER_REQUEST',
            KeySchema=[dict(AttributeName='id', KeyType='HASH')],
            AttributeDefinitions=[dict(AttributeName='id', AttributeType='S')])
        for num, (phone, (waba, digits)) in enumerate(calls._SIP_LINES.items()):
            cid = f'wacid.fixture{num}'
            stages = ['call_created', 'nano', 'terminate', 'terminate', 'nano', 'call_created']
            for stage in (stages if num == 0 else stages[::-1]):
                if stage == 'nano':
                    calls._handle_post_call_sip(dict(logSchema='nano-sip-v2', callerPhone='123',
                                                      phoneNumberId=phone, metaCallId=cid,
                                                      callId='local', duration=4), 'r')
                else:
                    calls._handle_call_event(waba, dict(event=stage, id=cid, duration=6,
                                                        status='COMPLETED', to=digits),
                                             dict(phone_number_id=phone), [], 'r')
        result = json.loads(calls._list_logs({}, 'test')['body'])
        assert table.scan()['Count'] == result['count'] == 2
        assert {x['phoneNumberId'] for x in result['logs']} == set(calls._SIP_LINES)
        assert all(x['status'] == 'completed' and x['duration'] == 6 for x in result['logs'])
