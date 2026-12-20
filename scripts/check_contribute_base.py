"""Exercise the checkout handler offline against the shop, staff and invoice contracts."""
import ast
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'amplify/functions/shared'))
from lambda_utils.ecommerce import (
    blog_contribution, checkout_pricing, contribute_taxable, express_policy, native_checkout,
    native_shipping, service_pricing_native, service_requests, staff_contribution,
)

product = express_policy.CONTRIBUTE_PRODUCT_ID
sku = express_policy.CONTRIBUTE_VARIANT_ID
record = dict(id=product, status='active', websiteEnabled=True, currency='INR',
              name='Contribute', slug='contribute', priceMinor=30000,
              variants=[dict(id=sku, sku=sku, priceMinor=30000, expressPaise=4900)])
reader = {product: record}.get
namespace = dict(globals(), CONTRIBUTION_PRODUCT_ID=product,
                 CONTRIBUTION_PRODUCT_IDS=blog_contribution.CONTRIBUTION_PRODUCT_IDS,
                 CONTRIBUTION_CHOICES_PAISE=blog_contribution.CONTRIBUTION_CHOICES_PAISE,
                 ContributionRejected=blog_contribution.ContributionRejected,
                 WEBSITE_SNAPSHOT_TTL_SECONDS=900, _native_product_reader=lambda: reader,
                 _staff_contribution_catalog_is_current=lambda pid, vid:
                 staff_contribution.valid_staff_contribution_catalog_record(
                     reader(pid), product_id=pid, variant_id=vid),
                 cors_response=lambda status, body, origin: body)
# Load the real handler functions without initialising any of its AWS clients.
handler = ROOT / 'amplify/functions/ecommerce/checkout/handler.py'
tree = ast.parse(handler.read_text())
for fn in tree.body:
    if isinstance(fn, ast.FunctionDef) and fn.name in {
        '_contribution_quote', '_native_invoice_lines', '_staff_contribution_readiness'
    }:
        exec('from __future__ import annotations\n' + ast.unparse(fn), namespace)

line = dict(productId=product, variantId=sku, quantity=1, unitPricePaise=30000, requiresDelivery=False)
cart = dict(cartId='fixture', updatedAt=1, lineItems=[line])
snapshot = namespace['_contribution_quote'](
    SimpleNamespace(customer_id='fixture'),cart,reader,1700000000,[(product,sku,1)])
assert staff_contribution.valid_staff_contribution_snapshot(snapshot,product_id=product,variant_id=sku)
prices = service_pricing_native.resolve_shop_rows([record])['contribute']
assert prices['paise'] == 30000 and prices['breakdown']['totalPayablePaise'] == 41307
assert snapshot.quote.total_payable_paise == 41307
ready = namespace['_staff_contribution_readiness']('local')
assert ready['sendEnabled'] and ready['amountPaise'] == 41307
invoice = namespace['_native_invoice_lines'](snapshot)
assert invoice['lines'][0]['unitPricePaise'] == 30000
assert invoice['totalPaise'] == (30000 + invoice['supplyGstPaise'] - invoice['discountPaise']
    + invoice['deliveryPaise'] + invoice['convenienceFeePaise'] + invoice['convenienceGstPaise']) == 41307
record['variants'][0]['priceMinor'] = 20645
assert not namespace['_staff_contribution_readiness']('local')['sendEnabled']
# Checkout readiness, editor preview and the final payment guard must agree.
config = (ROOT / 'src/config/contribution.ts').read_text()
cart = (ROOT / 'src/components/cart/CartPage.tsx').read_text()
assert f"CONTRIBUTION_PAYABLE_PAISE = {invoice['totalPaise']};" in config
assert 'CONTRIBUTION_CHOICES[0]?.paise' not in cart
for guard in ('quote.charges.totalPaise !==', 'previewQuote.quote.charges.totalPaise ===', 'expectedTotalPaise !=='):
    assert f'{guard} CONTRIBUTION_PAYABLE_PAISE' in cart
print('PASS Contribute INR 300.00 base and INR 413.07 total match shop, checkout, staff and invoice')
