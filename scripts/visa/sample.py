"""Generate a fictional, non-sendable layout example. No customer data or service calls."""
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import sys
from fulfil import render
from catalog import PRODUCTS

p = next(item for item in PRODUCTS if item['code']=='AE')
today = datetime.now(ZoneInfo('Asia/Kolkata')).date()
order=dict(orderId='DEMO-001',customerPhone='+12025550101',paymentStatus='PAYMENT_PAID',
           status='processing',orderStatus='processing',
           items=[dict(productId=p['productId'],sku=p['sku'],quantity=1)])
case=dict(sample=True,orderId=order['orderId'],sku=p['sku'],reviewer='Preview',
          checked=today.isoformat(),expires=(today+timedelta(days=7)).isoformat(),
          passportCountry='India',residence='India',purpose='Holiday in Dubai',dates='Example seven-day trip',
          route='This example shows how we organise your guide. Your final copy will identify the route for your passport, travel dates and point of entry.',
          documents=['Passport details for the traveller','Proposed arrival and return dates','Accommodation or host details for the stay'],
          steps=['Check that your name and travel dates match your booking details.',
                 'Review the requirements for your journey using the official link below.',
                 'Follow the filing instructions in your verified guide and save your application reference.'],
          fees='The final guide lists each verified fee, its currency and who collects it. This sample contains no government fee estimate.',
          timing='The final guide distinguishes processing time from any appointment wait. No decision date is guaranteed.',
          sources=['https://u.ae/en/information-and-services/visa-and-emirates-id'],
          quoteId='DEMO-Q1',filingScope='Illustrative only. Form preparation and one document review for one traveller. We send the draft to you for confirmation.',
          exclusions='Government fees, appointment charges, courier costs and submission. The figures below illustrate the layout only.',
          quotePaise={'Form preparation (example, tax included)':60000,'Document review (example, tax included)':30000})
with Path(sys.argv[1]).open('xb') as file:
    file.write(render(order,case))
