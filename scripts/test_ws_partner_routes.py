"""Offline dispatch through real handler functions, without importing AWS clients."""
import ast
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import Mock

source = Path(__file__).resolve().parents[1] / 'amplify/functions/messaging/partner-onboarding/handler.py'
tree = ast.parse(source.read_text())
tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef)
             and n.name in ('handler', '_do_messages', '_auth_ctx')]


class PartnerRoutes(TestCase):
    def setUp(self):
        self.db = Mock()
        self.table = self.db.Table.return_value
        self.table.query.return_value = {'Items': [{'id': 'local'}]}
        self.env = dict(ADMIN_ROLES={'Admin', 'Operator'}, extract_origin=lambda _: '',
                        require_auth=Mock(return_value=None), _do_me=Mock(return_value='profile'),
                        _ddb=self.db, UNIFIED_MESSAGES_TABLE='fixture',
                        cors_response=lambda status, data, origin: (status, data))
        exec(compile(tree, str(source), 'exec'), self.env)

    def get(self, path, tenant='own', method='GET'):
        return self.env['handler']({
            'requestContext': {'http': {'method': method, 'path': path}},
            '_auth': {'role': 'Partner', 'attributes': {'custom:partner_waba_id': tenant}},
            'queryStringParameters': {'wabaId': 'other'},
        }, None)

    def test_read_routes_reject_writes(self):
        for path in ('/partners/me', '/stage/partners/messages/'):
            for method in ('POST', 'DELETE'):
                self.assertEqual(self.get(path, method=method)[0], 405)
        self.db.Table.assert_not_called()
        self.env['_do_me'].assert_not_called()

    def test_bad_suffix_cannot_fall_through_to_tenant_actions(self):
        for path in ('/partners/me/extra', '/stage/partners/messages/extra'):
            for method in ('GET', 'DELETE'):
                self.assertEqual(self.get(path, method=method)[0], 404)
        self.db.Table.assert_not_called()

    def test_profile(self):
        self.assertEqual(self.get('/partners/me/'), 'profile')
        self.db.Table.assert_not_called()

    def test_messages_ignore_foreign_selector(self):
        status, data = self.get('/stage/partners/messages/')
        self.assertEqual((status, data['wabaId'], data['messages'][0]['id']), (200, 'own', 'local'))
        self.assertEqual(self.table.query.call_args.kwargs['ExpressionAttributeValues'], {':w': 'own'})

    def test_missing_binding(self):
        self.assertEqual(self.get('/partners/messages', ''), (200, {'messages': [], 'wabaId': ''}))
        self.db.Table.assert_not_called()

    def test_fallback_preserves_tenant(self):
        self.table.query.side_effect = RuntimeError('index unavailable')
        self.table.scan.return_value = {'Items': []}
        self.get('/partners/messages')
        self.assertEqual(self.table.scan.call_args.kwargs['ExpressionAttributeValues'], {':w': 'own'})

    def test_denied_before_reads(self):
        self.env['require_auth'].return_value = 403
        for path in ('/partners/me', '/partners/messages'):
            self.assertEqual(self.get(path), 403)
        self.db.Table.assert_not_called()
        self.env['_do_me'].assert_not_called()


if __name__ == '__main__':
    main()
