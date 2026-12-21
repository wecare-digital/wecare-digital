"""Offline checks with the real pricing resolver and mocked WhatsApp transport."""
import unittest
from datetime import datetime
from zoneinfo import ZoneInfo
from unittest.mock import Mock, patch
from lambda_utils.ecommerce import native_checkout, native_shipping, unified_pricing
from lambda_utils.ecommerce.finalization import _workspace_order_fields
from catalog import PRODUCTS, row, check
from fulfil import render, dispatch
from lambda_utils.ecommerce.service_pricing_native import resolve_shop_rows


class VisaTests(unittest.TestCase):
    def setUp(self):
        self.p = next(p for p in PRODUCTS if p['code']=='AE')
        self.order=dict(orderId='example',paymentStatus='PAYMENT_PAID',orderStatus='processing',
            status='processing',customerPhone='+12025550101',**_workspace_order_fields(dict(invoiceLines=dict(
                lines=[dict(productId=self.p['productId'],name='Guide',variantId=self.p['sku'],
                            quantity=1,unitPricePaise=89900)],totalPaise=113710))))
        today=datetime.now(ZoneInfo('Asia/Kolkata')).date().isoformat()
        self.case=dict(sku=self.p['sku'],orderId='example',checked=today,expires=today,
            reviewer='Test',route='Example only',passportCountry='India',residence='India',
            purpose='Example',dates='Example',fees='Example only',timing='Test',
            documents=['Test document'],steps=['Test step'],sources=['https://example.org/'],
            quoteId='TEST',filingScope='Test',exclusions='Third-party fees',
            quotePaise={'Test charge':100},approved=True,whatsappRequested=True)

    @patch('fulfil.document_layout.render', return_value=b'shared-pdf')
    def test_shared_renderer(self, renderer):
        self.assertEqual(render(self.order, self.case), b'shared-pdf')
        renderer.assert_called_once()
        document = renderer.call_args.args[0]
        self.assertEqual(document['category'], 'VISA GUIDE')
        self.assertTrue(any(s['newPage'] for s in document['sections']))
        self.assertNotIn(self.order['customerPhone'], str(document))

    def test_mapping(self):
        drafts=check([])
        self.assertEqual(check(drafts),[])
        self.assertEqual(resolve_shop_rows(drafts),{})
        prices=resolve_shop_rows([dict(d,status='active',websiteEnabled=True) for d in drafts])
        self.assertEqual(len(prices),250)
        for p in PRODUCTS:
            self.assertEqual(prices[p['slug']]['sku'],p['sku'])
            self.assertEqual(prices[p['slug']]['paise'],89900)
        with self.assertRaises(ValueError):
            check([dict(drafts[0],id='collision')])

    def test_base_plus_charges(self):
        for product in PRODUCTS:
            with self.subTest(sku=product['sku']):
                draft = row(product)
                self.assertFalse(draft['websiteEnabled'])
                self.assertEqual(draft['status'], 'draft')
                active = dict(draft, status='active', websiteEnabled=True)
                variant = active['variants'][0]
                line = dict(productId=active['id'], variantId=variant['sku'],
                            quantity=1, unitPricePaise=variant['priceMinor'], requiresDelivery=False)
                cart = dict(cartId='test', updatedAt=1, lineItems=[line])
                base = native_checkout.quote_native_cart(
                    cart, product_reader={active['id']:active}.get, customer_id='test',
                    created_at=1700000000, ttl_seconds=900,
                    shipping_policy=native_shipping.ShippingPolicy(), gst_bps=0)
                quote = unified_pricing.quote_from_base_snapshot(base)
                price = resolve_shop_rows([active])[active['slug']]['breakdown']
                self.assertEqual(price['itemSubtotalPaise'], 89900)
                self.assertEqual(price['totalPayablePaise'], 113710)
                self.assertEqual(quote.quote.total_payable_paise, price['totalPayablePaise'])

    def test_fail_closed(self):
        for change in [dict(paymentStatus='pending'),dict(items=[]),dict(refundStatus='pending'),dict(status='cancelled')]:
            with self.assertRaises(ValueError):
                render(dict(self.order,**change),self.case)
        for change in [dict(sku='wrong'),dict(expires='2000-01-01'),dict(quotePaise={}),dict(sources=[])]:
            with self.assertRaises(ValueError):
                render(self.order,dict(self.case,**change))

    @patch('fulfil.requests.post')
    def test_send(self,post):
        db=Mock()
        pdf=render(self.order,self.case)
        self.assertTrue(pdf.startswith(b'%PDF'))
        with self.assertRaises(ValueError):
            dispatch(db,self.order,dict(self.case,approved=False),pdf,'test')
        post.assert_not_called()
        post.return_value.json.return_value=dict(status='sent',mode='LIVE',whatsappMessageId='test')
        dispatch(db,self.order,self.case,pdf,'test')
        self.assertEqual(post.call_args.kwargs['json']['recipientPhone'],self.order['customerPhone'])
        self.assertEqual(db.update_item.call_count,2)
        db.update_item.side_effect=RuntimeError('duplicate')
        with self.assertRaises(RuntimeError):
            dispatch(db,self.order,self.case,pdf,'test')
        post.assert_called_once()


if __name__=='__main__':
    unittest.main()
