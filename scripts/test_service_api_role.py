"""Offline checks for the proposed Service API IAM review document."""
from fnmatch import fnmatchcase
import unittest
from plan_service_api_role import MEDIA, NEW, POLICY, SIGNER, SOURCE, TABLE, proposal


class RoleTest(unittest.TestCase):
    def test_scope(self):
        plan = proposal()
        self.assertTrue(plan['reviewOnly'])
        self.assertEqual(NEW.split('/')[-1], 'wecare-service-api-scoped-role')
        self.assertTrue(POLICY.endswith('/F003ServiceApiAssumeDownloadSigner'))
        self.assertTrue(SIGNER.endswith('/wecare-f003-staff-download-signer'))
        self.assertTrue(SOURCE.endswith(':function:wecare-service-api'))
        self.assertEqual(plan['trust']['Statement'][0]['Principal'], {'Service': 'lambda.amazonaws.com'})
        for rule in plan['runtime']['Statement']:
            self.assertTrue(all('*' not in a and not a.startswith(('sts:', 'iam:')) for a in rule['Action']))
            if '*' in rule['Resource']:
                self.assertEqual(set(rule['Action']), {'xray:PutTraceSegments', 'xray:PutTelemetryRecords'})

    def test_direct_document_access(self):
        def actions(obj):
            return {action for rule in proposal()['runtime']['Statement']
                    if any(fnmatchcase(MEDIA + obj, resource) for resource in rule['Resource'])
                    for action in rule['Action'] if action.startswith('s3:')}
        self.assertEqual(actions('drop-docs/manual/test'), {'s3:PutObject', 's3:GetObject'})
        self.assertEqual(actions('whatsapp/incoming/test'), {'s3:GetObject'})
        self.assertEqual(actions('drop-docs/flow/test'), {'s3:GetObject'})
        self.assertFalse(actions('drop-docs/flows/test'))
        self.assertFalse(actions('drop-docs/WD-ORD-12345678/test'))
        self.assertFalse(actions('drop-docs/123456789012/test'))

    def test_order_batch_read_exact_table(self):
        grants = [(rule['Action'], rule['Resource']) for rule in proposal()['runtime']['Statement']
                  if 'dynamodb:BatchGetItem' in rule['Action']]
        self.assertEqual(grants, [(['dynamodb:BatchGetItem'], [TABLE + 'OrderTable'])])


if __name__ == '__main__':
    unittest.main()
