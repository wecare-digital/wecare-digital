"""Offline contract tests. No network, customer, payment or messaging access."""
import ast
import json
import re
import time
import unittest
from pathlib import Path
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[2]


def load_function(path, name, env):
    tree = ast.parse((ROOT/'amplify/functions'/path/'handler.py').read_text())
    tree.body = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name]
    exec(compile(tree, path, 'exec'), env)
    return env[name]


class VisaDelivery(unittest.TestCase):
    def test_catalog(self):
        label = load_function('ecommerce/checkout', '_visa_guide_label', {'re':re})
        rows = json.loads((ROOT/'src/content/visaProducts.json').read_text())
        self.assertEqual(len(rows),250)
        for row in rows:
            original = {'productId':row['productId'],'variantId':row['sku'],'quantity':1,
                        'unitPricePaise':89900,'name':row['name']+' DIY Visa Guide'}
            for purpose in ('Work','Tourist','unsupported',None):
                ref = {'catalogItemId':row['productId'],'options':{'variantId':row['sku'],'visaType':purpose}}
                spec = {'lines':[original], 'totalPaise':113710}
                result = label(spec,[{'catalogReference':ref}])
                self.assertEqual(result['totalPaise'],spec['totalPaise'])
                if purpose in ('Work','Tourist'):
                    self.assertEqual(result['lines'][0],dict(original,name=original['name']+' · '+purpose))
                else:
                    self.assertIs(result,spec)
                ref['catalogItemId']='other'
                self.assertIs(label(spec,[{'catalogReference':ref}]),spec)

    def test_cart_purpose(self):
        purpose = load_function('ecommerce/checkout', '_visa_cart_purpose', {'re':re})
        options = {'variantId':'EVD1F093'}
        line = {'catalogReference':{'catalogItemId':'product','options':options}, 'quantity':1}
        self.assertEqual(purpose([line]), '')
        for value in ('Tourist','Work','other',None):
            options['visaType'] = value
            self.assertEqual(purpose([line]), value if value in ('Tourist','Work') else '')
        self.assertEqual(purpose([{'variantId':'EVD1F093','quantity':1}]), '')
        self.assertIsNone(purpose([{'variantId':'OTHER','quantity':1}]))

    def test_staff_claim(self):
        db = Mock()
        claim = load_function('messaging/whatsapp-business-api','_claim_visa_guide',
                              {'dynamodb':db,'ORDERS_TABLE':'test','re':re,'time':time})
        table = db.Table.return_value
        event = dict(internalAction='approveVisaGuide',orderId='order',fileId='file',
                     sku='EVD1F093',owner='buyer',purpose='Work',actor='staff')
        table.get_item.return_value={'Item':dict(orderId='order',customerId='buyer',amountPaise=113710,
            currency='INR',providerPaymentId='provider',items=[dict(productId='product',sku='EVD1F093',
            name='Singapore DIY Visa Guide · Work',quantity=1)])}
        row = table.get_item.return_value['Item']
        self.assertIn('error',claim(event))
        row['finalizationStage']='INTERNAL_ORDER_CREATED'
        self.assertIn('error',claim(event))
        row['finalizationStage']='ORDER_FINALIZED'
        for change in (dict(owner='other'),dict(purpose='Tourist'),dict(sku='EV123456'),dict(requestContext='http')):
            self.assertIn('error',claim({**event,**change}))
        table.update_item.assert_not_called()
        self.assertTrue(claim(event)['approved'])
        condition = table.update_item.call_args.kwargs['ConditionExpression']
        for token in ('finalizationStage=:final','amountPaise=:amount','currency=:currency','paymentStatus=:paid','attribute_not_exists(refundStatus)','attribute_not_exists(visaGuideFile)','customerId=:owner'):
            self.assertIn(token,condition)
        table.update_item.side_effect=RuntimeError('condition failed')
        self.assertIn('error',claim(event))


if __name__=='__main__':
    unittest.main()
