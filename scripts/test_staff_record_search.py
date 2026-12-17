"""Provider-free regression: bounded search, safe projection and continuation."""
import ast
import importlib.util
import re
import sys
from types import SimpleNamespace
from typing import Any, Dict
from unittest.mock import patch
from pathlib import Path
import unittest

SOURCE = Path(__file__).resolve().parents[1] / 'amplify/functions/shared/lambda_utils/staff_record_search.py'
spec = importlib.util.spec_from_file_location('staff_record_search', SOURCE)
search = importlib.util.module_from_spec(spec)
spec.loader.exec_module(search)


class Table:
    def __init__(self, rows, key, page_size=100):
        self.rows, self.key, self.page_size, self.calls = rows, key, page_size, []

    def scan(self, **args):
        self.calls.append(args)
        start = 0
        if 'ExclusiveStartKey' in args:
            value = args['ExclusiveStartKey'][self.key]
            start = next(i for i, row in enumerate(self.rows) if row[self.key] == value) + 1
        end = min(len(self.rows), start + min(args['Limit'], self.page_size))
        fields = args['ExpressionAttributeNames'].values()
        result = {'Items': [{k: row[k] for k in fields if k in row} for row in self.rows[start:end]]}
        if end < len(self.rows):
            result['LastEvaluatedKey'] = {self.key: self.rows[end-1][self.key]}
        return result


class StaffSearchTests(unittest.TestCase):
    def test_match_limit_and_continuation_preserve_records(self):
        table = Table([{'invoiceId': str(i), 'invoiceNumber': 'INV-' + str(i),
                        'customerEmail': 'synthetic@example.invalid', 'billingAddress': 'private'}
                       for i in range(5)], 'invoiceId')
        params = {'searchMode': search.MODE, 'q': 'inv-', 'limit': '2'}
        first = search.search_page(table, 'invoice', params)
        self.assertEqual([r['invoiceId'] for r in first['records']], ['0', '1'])
        self.assertEqual(first['coverage'], 'partial')
        self.assertEqual(table.calls[0]['Limit'], 100)
        self.assertNotIn('billingAddress', table.calls[0]['ExpressionAttributeNames'].values())
        self.assertNotIn('customerEmail', first['records'][0])
        second = search.search_page(table, 'invoice', {**params, 'cursor': first['nextCursor']})
        third = search.search_page(table, 'invoice', {**params, 'cursor': second['nextCursor']})
        self.assertEqual([r['invoiceId'] for r in second['records']], ['2', '3'])
        self.assertEqual([r['invoiceId'] for r in third['records']], ['4'])
        self.assertEqual(third['coverage'], 'complete')
        self.assertIsNone(third['nextCursor'])
        self.assertEqual(len(table.calls), 3)

    def test_zero_page_is_not_complete_while_more_records_exist(self):
        table = Table([{'submissionId': 'a', 'subject': 'Other', 'formData': 'private'},
                       {'submissionId': 'b', 'subject': 'Visa request', 'flowToken': 'private'}],
                      'submissionId', page_size=1)
        params = {'searchMode': search.MODE, 'q': 'visa'}
        first = search.search_page(table, 'submission', params)
        self.assertEqual(first['records'], [])
        self.assertEqual(first['coverage'], 'partial')
        second = search.search_page(table, 'submission', {**params, 'cursor': first['nextCursor']})
        self.assertEqual(second['records'], [{'submissionId': 'b', 'subject': 'Visa request'}])
        self.assertEqual(second['coverage'], 'complete')
        self.assertNotIn('formData', table.calls[0]['ExpressionAttributeNames'].values())
        self.assertNotIn('flowToken', table.calls[0]['ExpressionAttributeNames'].values())

    def test_exact_lookup_never_scans(self):
        class ExactTable:
            def __init__(self): self.calls=[]
            def get_item(self, **args):
                self.calls.append(('get',args)); return {'Item':{'invoiceId':'INV-X','customerName':'Synthetic'}}
            def query(self, **args):
                self.calls.append(('query',args)); return {'Items':[{'submissionId':'S1','submissionNumber':'REQ-X'}]}
        table=ExactTable()
        first=search.search_page(table,'invoice',{'searchMode':search.MODE,'q':'INV-X','exact':'invoiceId'})
        self.assertEqual(first['records'],[{'invoiceId':'INV-X','customerName':'Synthetic'}])
        self.assertEqual(table.calls[0][1]['Key'],{'invoiceId':'INV-X'})
        result=search.search_page(table,'submission',{'searchMode':search.MODE,'q':'REQ-X','exact':'submissionNumber'})
        self.assertEqual(result['records'][0]['submissionId'],'S1')
        self.assertEqual(table.calls[1][1]['IndexName'],'submissionNumber')
        self.assertEqual(table.calls[1][1]['ExpressionAttributeValues'],{':value':'REQ-X'})
        with self.assertRaises(ValueError):
            search.search_page(table,'invoice',{'searchMode':search.MODE,'q':'INV-X','exact':'customerEmail'})
        self.assertEqual([x[0] for x in table.calls],['get','query'])

    def test_order_and_link_search_project_and_continue(self):
        for domain, key, field in [('order','orderId','orderNumber'),('link','shortCode','title')]:
            table = Table([{key:str(i),field:'test', 'customerEmail':'private', 'recentClicks':'private'}
                           for i in range(3)], key, page_size=1)
            params = {'searchMode':search.MODE,'q':'test','limit':'1'}
            records=[]
            while True:
                result=search.search_page(table,domain,params)
                records.extend(result['records'])
                if not result['nextCursor']: break
                params={**params,'cursor':result['nextCursor']}
            self.assertEqual([r[key] for r in records],['0','1','2'])
            self.assertTrue(all('customerEmail' not in r and 'recentClicks' not in r for r in records))
            self.assertEqual(len(table.calls),3)
        class IndexedOrder:
            def query(self,**args):
                self.args=args
                return {'Items':[{'orderId':'O1','customerPhone':'+12345678901'}]}
        order=IndexedOrder()
        result=search.search_page(order,'order',{'searchMode':search.MODE,'q':'+12345678901','exact':'customerPhone'})
        self.assertEqual(order.args['IndexName'],'customerPhone')
        self.assertEqual(result['records'][0]['orderId'],'O1')
        class ExactLink:
            def get_item(self,**args):
                self.args=args
                return {'Item':{'shortCode':'test','title':'Synthetic'}}
        link=ExactLink()
        self.assertEqual(search.search_page(link,'link',{'searchMode':search.MODE,'q':'test','exact':'shortCode'})['records'],[{'shortCode':'test','title':'Synthetic'}])
        self.assertEqual(link.args['Key'],{'shortCode':'test'})

    def test_contact_text_page_preserves_active_projection_and_cursor(self):
        rows = [{'id': str(i), 'name': 'Synthetic match', 'phone': str(i), 'tags': ['fixture'],
                 'billingAddress': 'private'} for i in range(6)]
        rows[1]['archivedAt'] = 'old'
        rows[3]['mergeState'] = 'merged'
        rows[4]['deletedAt'] = 'deleted'
        table = Table(rows, 'id', page_size=2)
        params = {'searchMode': search.MODE, 'q': 'synthetic', 'limit': '1'}
        filt = object()
        matcher = lambda row, q: q in row.get('name', '').lower()
        got = []
        while True:
            page = search.contact_text_page(table, params, filt, matcher)
            got.extend(page['records'])
            if not page['nextCursor']:
                self.assertEqual(page['coverage'], 'complete')
                break
            params = {**params, 'cursor': page['nextCursor']}
        self.assertEqual([r['id'] for r in got], ['0', '2', '5'])
        self.assertTrue(all(set(r) <= set(search.CONTACT_DISPLAY_FIELDS) for r in got))
        self.assertTrue(all(c['Limit'] == 100 and c['FilterExpression'] is filt for c in table.calls))
        self.assertNotIn('billingAddress', table.calls[0]['ExpressionAttributeNames'].values())
        self.assertNotIn('tags', got[0])
        self.assertEqual(search.contact_exact_result(rows[0])['records'], [got[0]])
        self.assertEqual(search.contact_exact_result()['records'], [])

    def test_indexed_contact_email_rechecks_visibility_and_cursor(self):
        source = SOURCE.parents[2] / 'core' / 'contacts' / 'handler.py'
        fn = next(n for n in ast.parse(source.read_text()).body if isinstance(n, ast.FunctionDef) and n.name == '_email_page')
        namespace = {'re': re, 'MERGE_COMPLETE': 'merged', 'ARCHIVED_AT_ATTRIBUTE': 'archivedAt'}
        exec(compile(ast.Module(body=[fn], type_ignores=[]), str(source), 'exec'), namespace)
        run = namespace['_email_page']
        email = 'fixture@example.invalid'
        params = {'q': email.upper(), 'searchMode': search.MODE, 'exact': 'email', 'limit': '6'}
        calls = []
        stale = [{'deletedAt': 'old'}, {'archivedAt': 'old'}, {'mergeState': 'merged'},
                 {'email': 'other@example.invalid'}, {}, {}]

        def query(**args):
            calls.append(args)
            if 'ExclusiveStartKey' in args:
                return {'Items': []}
            return {'Items': [{'id': str(i)} for i in range(6)],
                    'LastEvaluatedKey': {'id': '5', 'email': email}}

        def get_item(**args):
            self.assertTrue(args['ConsistentRead'])
            uid = args['Key']['id']
            if uid == '4':
                return {}
            return {'Item': {'id': uid, 'email': email, 'billingAddress': 'private', **stale[int(uid)]}}

        table = SimpleNamespace(query=query, get_item=get_item)
        page = run(table, params, search)
        self.assertEqual(page['records'], [{'id': '5', 'email': email}])
        self.assertEqual(calls[0]['IndexName'], 'email-index')
        self.assertEqual(calls[0]['Limit'], 6)
        self.assertEqual(calls[0]['ExpressionAttributeValues'], {':email': email})
        more = dict(params, cursor=page['nextCursor'])
        self.assertEqual(run(table, more, search)['coverage'], 'complete')
        self.assertEqual(calls[-1]['ExclusiveStartKey'], {'id': '5', 'email': email})
        for bad in [dict(more, q='other@example.invalid'), dict(more, exact='tags'),
                    dict(more, cursor=''), dict(params, q='incomplete@')]:
            with self.assertRaises(ValueError):
                run(table, bad, search)
        self.assertEqual(len(calls), 2)

    def test_bounded_handler_keeps_indexed_phone_conflict_and_legacy_gate(self):
        source = SOURCE.parents[2] / 'core' / 'contacts' / 'handler.py'
        tree = ast.parse(source.read_text())
        fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == '_search')
        table = Table([{'id': 't1', 'name': 'Synthetic', 'tags': ['fixture']}], 'id')
        class Conflict(Exception): pass
        def lookup(_table, phone):
            if phone == '+12345678901': raise Conflict()
            if phone == '+12345678902': return {'id': 'exact-contact', 'name': 'Exact', 'billingAddress': 'private'}
            return None
        namespace = {'Dict': Dict, 'Any': Any, 're': re,
                     'dynamodb': SimpleNamespace(Table=lambda _:table), 'CONTACTS_TABLE':'fixture',
                     'contact_store':SimpleNamespace(IdentityConflict=Conflict, find_by_phone=lookup),
                     'cors_response':lambda status,body,origin:(status,body),
                     '_active_contact_filter':lambda:object(),
                     '_matches':lambda row,query:query in row.get('name','').lower()}
        exec(compile(ast.Module(body=[fn],type_ignores=[]),str(source),'exec'),namespace)
        with patch.dict(sys.modules, {'lambda_utils':SimpleNamespace(staff_record_search=search)}):
            run = namespace['_search']
            params = {'searchMode': search.MODE}
            self.assertEqual(run({**params,'q':'x'},'fixture')[0],400)
            self.assertEqual(run({**params,'q':'+12345678901'},'fixture')[0],409)
            _, found = run({**params,'q':'+12345678902'},'fixture')
            self.assertEqual(found['records'],[{'id':'exact-contact','name':'Exact'}])
            _, absent = run({**params,'q':'+12345678903'},'fixture')
            self.assertEqual(absent['coverage'],'complete')
            self.assertEqual(absent['records'],[])
            self.assertEqual(table.calls,[])
            _, broad = run({**params,'q':'synthetic'},'fixture')
            self.assertEqual(broad['records'],[{'id':'t1','name':'Synthetic'}])
            self.assertEqual(len(table.calls),1)

    def test_contact_cursor_and_scope_fail_before_read(self):
        table = Table([], 'id')
        params = {'searchMode': search.MODE, 'q': 'test'}
        for invalid in [{'q': 'x'}, {'limit': '21'}, {'q': 'ab\ncd'}, {'cursor': ''},
                        {'cursor': search._cursor('invoice', 'test', key='x')},
                        {'cursor': search._cursor('contact', 'other', key='x')}, {'exact': 'phone'}]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                search.contact_text_page(table, {**params, **invalid}, object(), lambda *_:True)
        self.assertEqual(table.calls, [])

    def test_invalid_scope_query_limit_cursor_never_reads(self):
        table = Table([], 'invoiceId')
        params = {'searchMode': search.MODE, 'q': 'test'}
        invalid = [{'q': ''}, {'q': 'x'}, {'q': 'x'*121}, {'q': 'ab\ncd'},
                   {'limit': '0'}, {'limit': '21'}, {'limit': '1.5'}, {'scope': 'collect'},
                   {'searchMode': 'wrong'}, {'cursor': '!!!'},
                   {'cursor': search._cursor('submission', 'test', key='x')},
                   {'cursor': search._cursor('invoice', 'other', key='x')}]
        for overrides in invalid:
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                search.search_page(table, 'invoice', {**params, **overrides})
        self.assertEqual(table.calls, [])


if __name__ == '__main__':
    unittest.main()
