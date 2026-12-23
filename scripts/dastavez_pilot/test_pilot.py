"""Run with python -m unittest from this directory. No network or customer data."""
import json
import unittest
from unittest.mock import Mock, patch
import stack


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.module = {}
        exec(stack.code(), self.module)
        self.body = dict(action='summary', text='A fictional document.', choices=[],
                         requestId='00000000-0000-4000-a000-000000000001', consent='us-sonnet-4-6-v1')

    def test_untrusted(self):
        event = {'requestContext':{'http':{'method':'POST'}}, 'body':json.dumps(self.body)}
        self.assertEqual(self.module['handler'](event,None)['statusCode'],401)
        for extra in [dict(text='₹'*2400),dict(consent=False),dict(choices=['Payment terms']),
                      dict(action='clauses'),dict(subject='override'),dict(requestId='bad'),
                      dict(action='clauses',choices=['custom'])]:
            with self.assertRaises(ValueError):
                self.module['prepare']({**self.body,**extra})

    def test_atomic_limits_and_review(self):
        db = Mock()
        self.module['reserve'](db,'T','account','day','id','clauses','private summary','1234')
        items=db.transact_write_items.call_args.kwargs['TransactItems']
        self.assertEqual(len(items),4)
        self.assertNotIn('private summary',str(items))
        check = items[0]['ConditionCheck']
        self.assertEqual(check['Key']['pk']['S'],'account:summary:'+self.module['fingerprint']('private summary'))
        for item,bucket,limit in zip(items[1:3],('day:all','day:account'),('100','2')):
            update=item['Update']
            self.assertEqual(update['Key']['pk']['S'],bucket)
            self.assertEqual(update['ExpressionAttributeValues'][':cap']['N'],limit)
            self.assertIn('#c < :cap',update['ConditionExpression'])
        self.assertEqual(items[-1]['Put']['ConditionExpression'],'attribute_not_exists(pk)')

    def test_server_reference(self):
        db, bedrock = Mock(), Mock()
        bedrock.converse.return_value={'output':{'message':{'content':[{'text':'ok'}]}},'stopReason':'end_turn',
                                       'usage':{'inputTokens':1,'outputTokens':2}}
        with patch.dict('os.environ',USAGE_TABLE='T'), patch('boto3.client',side_effect=lambda n,**k:db if n=='dynamodb' else bedrock):
            first=json.loads(self.module['process'](self.body,'customer')['body'])
            again=json.loads(self.module['process'](self.body,'customer')['body'])
            other=json.loads(self.module['process'](self.body,'someone')['body'])
        self.assertTrue(self.module['valid_uuid'](first['reference']))
        self.assertNotEqual(first['reference'],self.body['requestId'])
        self.assertEqual(first['reference'],again['reference'])
        self.assertNotEqual(first['reference'],other['reference'])
        with self.assertRaises(ValueError):
            self.module['prepare']({**self.body,'requestId':self.body['requestId'].upper()})
    def test_no_model_on_refusal(self):
        db = Mock()
        db.transact_write_items.side_effect=self.module['ClientError'](
            {'Error':{'Code':'TransactionCanceledException'}},'TransactWriteItems')
        with patch.dict('os.environ',USAGE_TABLE='T'), patch('boto3.client',return_value=db) as client:
            self.assertEqual(self.module['process'](self.body,'customer')['statusCode'],409)
            self.assertEqual(client.call_count,1)
            db.converse.assert_not_called()
