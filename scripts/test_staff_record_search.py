"""Provider-free regression: bounded search, safe projection and continuation."""
import importlib.util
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
