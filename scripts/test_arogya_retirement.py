"""Offline checks for historical records and retired intake paths."""
import json
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]


class RetirementTests(unittest.TestCase):
    def test_records_and_backup_protection_survive(self):
        resources = json.loads((ROOT / 'amplify/infra/arogya-booking.json').read_text())['Resources']
        self.assertEqual(set(resources), {'Bookings', 'Logs'})
        table = resources['Bookings']
        self.assertEqual(table['DeletionPolicy'], 'Retain')
        self.assertEqual(table['UpdateReplacePolicy'], 'Retain')
        properties = table['Properties']
        self.assertEqual(properties['TableName'], 'wecare-arogya-bookings')
        self.assertTrue(properties['DeletionProtectionEnabled'])
        self.assertTrue(properties['PointInTimeRecoverySpecification']['PointInTimeRecoveryEnabled'])

    def test_stale_forms_do_not_log_or_write(self):
        common = Mock()
        with patch.dict(sys.modules, {'flows.common': common}):
            route = runpy.run_path(str(ROOT / 'amplify/functions/messaging/whatsapp-business-api/flows/router.py'))['route_flow']
            for token in ('sehat_appointment-old-ph-test', 'rx_slot-old-ph-test', 'sehat-expired'):
                for screen in ('SLOT_FORM', 'REVIEW', 'CONFIRM'):
                    reply = route('data_exchange', screen, {'name': 'fixture'}, token, 'fixture')
                    self.assertEqual(reply, {'data': {'error': 'This form is no longer available.'}})
            common.log_flow_event.assert_not_called()
            common.get_phone_from_token.assert_not_called()


if __name__ == '__main__':
    unittest.main()
