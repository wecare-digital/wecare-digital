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


    def test_live_policy_shape(self):
        # Inline policy service-api-runtime on the live role (checked 18 Dec 2026): 17 statements, no sts/iam.
        sids = [rule['Sid'] for rule in proposal()['runtime']['Statement']]
        self.assertEqual(len(sids), len(set(sids)))
        self.assertEqual(len(sids), 17)
        self.assertFalse([a for rule in proposal()['runtime']['Statement'] for a in rule['Action']
                          if a.startswith(('sts:', 'iam:'))])

    def test_handler_call_coverage_grants(self):
        rules = {rule['Sid']: rule for rule in proposal()['runtime']['Statement']}
        self.assertEqual(rules['OrderBatchRead']['Action'], ['dynamodb:BatchGetItem'])
        self.assertTrue(rules['OrderBatchRead']['Resource'][0].endswith('table/stack-wecare-digital-OrderTable'))
        self.assertEqual(rules['FlowDropDocsRead']['Action'], ['s3:GetObject'])
        self.assertEqual(rules['FlowDropDocsRead']['Resource'], [MEDIA + 'drop-docs/flow/*'])


if __name__ == '__main__':
    unittest.main()
