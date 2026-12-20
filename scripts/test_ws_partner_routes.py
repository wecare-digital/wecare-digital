"""Offline Partner dispatch and role decisions using synthetic Cognito and database responses."""
import ast
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import Mock, patch
import sys

source = Path(__file__).resolve().parents[1] / 'amplify/functions/messaging/partner-onboarding/handler.py'
tree = ast.parse(source.read_text())
tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef)
             and n.name in ('handler', '_do_messages', '_auth_ctx', '_do_me', '_owns_partner_message',
                           '_account_read', '_do_billing_get', '_do_analytics')]


class PartnerFixture(TestCase):
    def setUp(self):
        self.db = Mock()
        self.table = self.db.Table.return_value
        self.table.query.return_value = {'Items': [{'id': 'local', 'partnerWabaId': 'own'}]}
        self.env = dict(ADMIN_ROLES={'Admin', 'Operator'}, extract_origin=lambda _: '',
                        require_auth=Mock(return_value=None), _existing_tenant=Mock(side_effect=lambda tenant: {'wabaId': tenant}),
                        _ddb=self.db, UNIFIED_MESSAGES_TABLE='fixture',
                        cors_response=lambda status, data, origin: (status, data))
        exec(compile(tree, str(source), 'exec'), self.env)

    def get(self, path, tenant='own', method='GET'):
        return self.env['handler']({
            'requestContext': {'http': {'method': method, 'path': path}},
            '_auth': {'role': 'Viewer', 'attributes': {'custom:partner_waba_id': tenant}},
            'queryStringParameters': {'wabaId': 'other'},
        }, None)


class PartnerRoutes(PartnerFixture):
    def test_read_routes_reject_writes(self):
        for path in ('/partners/me', '/stage/partners/messages/'):
            for method in ('POST', 'DELETE'):
                self.assertEqual(self.get(path, method=method)[0], 405)
        self.db.Table.assert_not_called()
        self.env['_existing_tenant'].assert_not_called()

    def test_bad_suffix_cannot_fall_through_to_tenant_actions(self):
        for path in ('/partners/me/extra', '/stage/partners/messages/extra'):
            for method in ('GET', 'DELETE'):
                self.assertEqual(self.get(path, method=method)[0], 404)
        self.db.Table.assert_not_called()

    def test_profile(self):
        for tenant in ('own', 'other'):
            self.assertEqual(self.get('/partners/me/', tenant),
                             (200, {'tenant': {'wabaId': tenant}, 'linked': True}))
        self.assertEqual(self.get('/partners/me', ''), (200, {'tenant': None, 'linked': False}))
        self.db.Table.assert_not_called()

    def test_profile_reads_only_bound_key_and_rejects_mismatched_record(self):
        lookup = self.env['_existing_tenant']
        lookup.side_effect = lambda _: {'wabaId': 'other'}
        self.assertEqual(self.get('/partners/me'), (200, {'tenant': None, 'linked': False}))
        lookup.assert_called_once_with('own')
        lookup.side_effect = RuntimeError('internal key')
        self.assertEqual(self.get('/partners/me'), (500, {'error': 'Partner profile unavailable'}))

    def test_messages_ignore_foreign_selector(self):
        status, data = self.get('/stage/partners/messages/')
        self.assertEqual((status, data['wabaId'], data['messages'][0]['id']), (200, 'own', 'local'))
        self.assertEqual(self.table.query.call_args.kwargs['ExpressionAttributeValues'], {':w': 'own'})

    def test_tenant_boundary_on_index_and_fallback(self):
        for tenant, foreign in [('own', 'other'), ('other', 'own')]:
            rows = [
                {'id': 'bound', 'partnerWabaId': tenant},
                {'id': 'foreign', 'partnerWabaId': foreign, 'metaWabaIds': [tenant]},
                {'id': 'partial', 'metaWabaIds': tenant + '-extra'},
                {'id': 'multiple', 'metaWabaIds': [tenant, foreign]},
                {'id': 'legacy', 'metaWabaIds': [tenant]},
                {'id': 'missing'},
            ]
            for fallback in (False, True):
                with self.subTest(tenant=tenant, fallback=fallback):
                    self.table.query.side_effect = RuntimeError('no index') if fallback else None
                    self.table.query.return_value = self.table.scan.return_value = {'Items': rows}
                    status, data = self.get('/partners/messages', tenant)
                    self.assertEqual((status, data['wabaId']), (200, tenant))
                    self.assertEqual([m['id'] for m in data['messages']], ['bound', 'legacy'])

    def test_read_failure_does_not_return_provider_diagnostics(self):
        self.table.query.side_effect = RuntimeError('index unavailable')
        self.table.scan.side_effect = RuntimeError('internal table detail')
        status, data = self.get('/partners/messages')
        self.assertEqual(status, 500)
        self.assertNotIn('internal table detail', str(data))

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
        self.env['_existing_tenant'].assert_not_called()



class AuthenticatedReads(PartnerFixture):
    """Exercise the real middleware decision with an offline Cognito boundary."""

    def test_assignment_required_for_every_partner_read(self):
        event = {'_auth': {'role': 'Partner', 'groups': ['Partner'],
                           'attributes': {'sub': 'a', 'custom:partner_waba_id': 'one'}}}
        valid = {'wabaId': 'one', 'status': 'CONNECTED', 'partnerSubject': 'a'}
        for row in (None, {}, {**valid, 'status': 'DISCONNECTED'}, {**valid, 'partnerSubject': 'b'},
                    {**valid, 'wabaId': 'two'}, {'status': 'CONNECTED', 'wabaId': 'one'}):
            self.env['_existing_tenant'].side_effect = lambda _: row
            for route in ('me', 'messages', 'billing', 'billing/analytics'):
                self.assertEqual(self.env['_account_read'](event, '', route)[0], 403)
        self.env['_existing_tenant'].side_effect = RuntimeError('private')
        self.assertEqual(self.env['_account_read'](event, '', 'me'),
                         (503, {'error': 'Partner account unavailable'}))

    def test_role_and_tenant_matrix(self):
        sys.path.insert(0, str(source.parents[2] / 'shared'))
        from lambda_utils import middleware
        self.env['require_auth'] = middleware.require_auth
        provider = Mock()
        self.env['_existing_tenant'].side_effect = lambda key: {
            'wabaId': key, 'partnerSubject': 'subject-' + key, 'status': 'CONNECTED'}
        self.env['billing'] = billing = Mock()
        with patch.multiple(middleware, cognito=provider,
                            _plausible_access_token=lambda _: True,
                            _unverified_issuer=lambda _: middleware.staff_pool_issuer(),
                            _unverified_clients=lambda _: {middleware.STAFF_APP_CLIENT_ID}):
            for group in ('Admin', 'Operator', 'Viewer', 'Partner', 'unknown'):
                for tenant, foreign in [('one', 'two'), ('two', 'one')]:
                    provider.get_user.return_value = {
                        'Username': 'fixture',
                        'UserAttributes': [{'Name': 'sub', 'Value': 'subject-' + tenant},
                                           {'Name': 'custom:partner_waba_id', 'Value': tenant}]}
                    provider.admin_list_groups_for_user.return_value = {'Groups': [{'GroupName': group}]}
                    self.table.query.return_value = {'Items': [
                        {'id': key, 'partnerWabaId': key} for key in (tenant, foreign)]}
                    for route in ('me', 'messages', 'billing', 'billing/analytics'):
                        billing.reset_mock()
                        with self.subTest(group=group, tenant=tenant, route=route):
                            self.db.reset_mock()
                            self.env['_existing_tenant'].reset_mock()
                            result = self.env['handler']({
                                'requestContext': {'apiId': 'fixture', 'http': {
                                    'method': 'GET', 'path': '/partners/' + route}},
                                'headers': {'authorization': 'Bearer offline-fixture'},
                                'queryStringParameters': {'wabaId': foreign},
                            }, None)
                            if group == 'unknown':
                                self.assertFalse(billing.mock_calls)
                                self.assertEqual(result['statusCode'], 403)
                                self.db.Table.assert_not_called()
                                self.env['_existing_tenant'].assert_not_called()
                                continue
                            status, data = result
                            self.assertEqual(status, 200)
                            scoped = group in ('Viewer', 'Partner')
                            expected = tenant if scoped else foreign
                            if scoped and route != 'me':
                                self.assertEqual(data['wabaId'], tenant)
                            if route == 'billing':
                                if scoped:
                                    billing.get_wallet.assert_called_once_with(tenant)
                                    billing.recent_ledger.assert_called_once_with(tenant, limit=20)
                                    billing.list_wallets.assert_not_called()
                                else:
                                    billing.list_wallets.assert_called_once_with()
                            elif route == 'billing/analytics':
                                billing.analytics.assert_called_once_with(expected, days=30)
                            elif route == 'me':
                                if scoped:
                                    self.assertEqual(data['tenant']['wabaId'], tenant)
                                    if group == 'Partner':
                                        self.assertTrue(data['readOnly'])
                                        self.assertNotIn('partnerSubject', data['tenant'])
                                else:
                                    self.assertTrue(data['isAdmin'])
                                    self.assertIsNone(data['tenant'])
                            else:
                                self.assertEqual([m['id'] for m in data['messages']], [expected])
                    if group == 'Partner':
                        for method, route in [('GET','tenants'), ('POST','send'), ('POST','billing/topup-order'),
                                              ('DELETE','tenants'), ('POST','billing/settings')]:
                            event = {'requestContext': {'apiId': 'fixture', 'http': {
                                'method': method, 'path': '/partners/' + route}},
                                'headers': {'authorization': 'Bearer offline-fixture'}}
                            self.assertEqual(self.env['handler'](event, None)['statusCode'], 403)
                        event = {'requestContext': {'apiId': 'fixture', 'stage': 'qa', 'http': {
                            'method': 'GET', 'path': '/qa/partners/me/'}},
                            'headers': {'authorization': 'Bearer offline-fixture'}}
                        self.assertEqual(middleware.require_auth(event)['statusCode'], 403)
                        self.assertEqual(middleware.require_auth(event, required_role='Viewer',
                                                                 partner_read=True)['statusCode'], 403)
                        self.assertEqual(self.env['handler'](event, None)[0], 200)
                        provider.admin_list_groups_for_user.return_value['NextToken'] = 'more'
                        self.assertEqual(self.env['handler'](event, None)['statusCode'], 403)
                        del provider.admin_list_groups_for_user.return_value['NextToken']
                        provider.get_user.return_value['UserAttributes'][1]['Value'] = foreign
                        for route in ('me', 'billing', 'billing/analytics', 'messages'):
                            billing.reset_mock()
                            self.db.reset_mock()
                            result = self.env['handler']({
                                'requestContext': {'apiId': 'fixture', 'http': {
                                    'method': 'GET', 'path': '/partners/' + route}},
                                'headers': {'authorization': 'Bearer offline-fixture'}}, None)
                            self.assertEqual(result[0], 403)
                            self.assertFalse(billing.mock_calls)
                            self.db.Table.assert_not_called()


if __name__ == '__main__':
    main()
