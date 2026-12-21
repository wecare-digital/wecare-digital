"""Staff-reviewed fulfilment. One claim per paid order and SKU, including uncertain sends."""
import argparse
import base64
import hashlib
import subprocess
import json
import os
import re
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo
import requests
from catalog import PRODUCTS, table


def validate(order, case):
    p = next((r for r in PRODUCTS if r['sku'] == case['sku']), None)
    if not p or order.get('paymentStatus') != 'PAYMENT_PAID' or order.get('orderStatus') != 'processing':
        raise ValueError('Expected paid processing order')
    if order.get('orderId') != case['orderId'] or order.get('status') != 'processing' or order.get('refundStatus'):
        raise ValueError('Order unavailable')
    lines = [i for i in order['items'] if i.get('productId') == p['productId'] and i.get('sku') == p['sku']]
    if len(lines) != 1 or lines[0]['quantity'] != 1:
        raise ValueError('Expected one exact guide. Reconcile multiple travellers manually.')
    if not re.fullmatch(r'\+?[1-9]\d{7,14}', order['customerPhone']):
        raise ValueError('Missing verified order phone')
    today = datetime.now(ZoneInfo('Asia/Kolkata')).date()
    if case['checked'] != today.isoformat() or date.fromisoformat(case['expires']) < today:
        raise ValueError('Review fees today and supply an unexpired quote')
    for key in ('reviewer','route','passportCountry','residence','purpose','dates','fees','timing','filingScope','exclusions','quoteId'):
        if not isinstance(case[key],str) or not case[key].strip():
            raise ValueError(key)
    for key in ('documents','steps','sources'):
        if not isinstance(case[key],list) or not case[key] or not all(isinstance(s,str) and s.strip() for s in case[key]):
            raise ValueError(key)
    if any(urlsplit(url).scheme != 'https' or not urlsplit(url).hostname for url in case['sources']):
        raise ValueError('Official HTTPS sources required')
    if not case['quotePaise'] or not all(k.strip() and type(v) is int and v>=0 for k,v in case['quotePaise'].items()) or not sum(case['quotePaise'].values()):
        raise ValueError('Supply an itemised quote in integer paise')
    return p


def render(order, case):
    p = validate(order, case)
    sections = []

    def section(heading, lines, new_page=False):
        sections.append(dict(heading=heading, lines=lines if isinstance(lines, list) else [lines],
                             newPage=new_page))

    section('Trip details', [
        f"Order {order['orderId']} · {p['sku']} · Checked {case['checked']}",
        f"Passport country: {case['passportCountry']} · Residence: {case['residence']}",
        case['purpose']+' · '+case['dates']])
    section('Your route', case['route'])
    section('Documents to prepare', ['• '+v for v in case['documents']])
    section('How to apply', [f'{i}. {v}' for i, v in enumerate(case['steps'], 1)])
    section('Current fees', case['fees'])
    section('Processing estimate', case['timing'])
    section('Official sources', case['sources'])
    section('Optional assisted filing quote', [
        f"Quote {case['quoteId']} · Order {order['orderId']} · Valid through {case['expires']} IST"
    ], new_page=True)
    section('Included', case['filingScope'])
    section('Excluded', case['exclusions'])
    section('Itemised charges', [f"{label}   INR {Decimal(value)/100:,.2f}"
                                 for label, value in case['quotePaise'].items()])
    section(f"Total   INR {Decimal(sum(case['quotePaise'].values()))/100:,.2f}",
            'The DIY guide has already been paid for. No additional payment has been taken. '
            'Reply on WhatsApp to request assisted filing.')
    notice = 'Check for changes before submitting. The issuing authority controls approval and timing.'
    if case.get('sample'):
        notice = 'SAMPLE ONLY. Not valid for travel or payment. '+notice
    document = dict(title=p['name']+' DIY Visa Guide', category='VISA GUIDE', notice=notice, sections=sections)
    process = subprocess.run(
        ['node', str(Path(__file__).resolve().parents[1] / 'render-document.cjs')],
        input=json.dumps(document).encode(), stdout=subprocess.PIPE, check=True, timeout=90)
    if not process.stdout.startswith(b'%PDF-') or not process.stdout.rstrip().endswith(b'%%EOF'):
        raise ValueError('Incomplete document')
    return process.stdout


def dispatch(db, order, case, pdf, token):
    if case.get("sample") or not token or case.get('approved') is not True or case.get('whatsappRequested') is not True:
        raise ValueError('Staff authentication, approval and WhatsApp request required')
    key = {'orderId': order['orderId']}
    field = 'visaDelivery_' + case['sku']
    dedupe = hashlib.sha256((key['orderId']+':'+field).encode()).hexdigest()
    payload = dict(recipientPhone=order['customerPhone'],mediaFile=base64.b64encode(pdf).decode(),
                   mediaType='document',mediaFileName=case['sku']+'-guide-and-quote.pdf',
                   content='Your personalised DIY visa guide and optional assisted filing quote.',
                   idempotencyKey=dedupe,messagePurpose='SERVICE')
    db.update_item(Key=key,UpdateExpression='SET #d=:claim',
        ConditionExpression=('attribute_not_exists(#d) AND paymentStatus=:paid AND orderStatus=:open '
                             'AND #s=:open AND attribute_not_exists(refundStatus) AND customerPhone=:phone AND #i=:items'),
        ExpressionAttributeNames={'#d':field,'#i':'items','#s':'status'},
        ExpressionAttributeValues={':paid':'PAYMENT_PAID',':open':'processing',':phone':order['customerPhone'],
            ':items':order['items'],':claim':dict(state='sending',quote=case['quoteId'],reviewer=case['reviewer'],
             checked=case['checked'],sha256=hashlib.sha256(pdf).hexdigest())})
    response = requests.post('https://wecare.digital/api/whatsapp/send',headers={
        'Authorization':'Bearer '+token,'Idempotency-Key':dedupe},json=payload,timeout=45,allow_redirects=False)
    response.raise_for_status()
    result = response.json()
    if result.get('mode')!='LIVE' or result.get('status')!='sent' or not result.get('whatsappMessageId'):
        raise RuntimeError('Unconfirmed send. Reconcile with the messaging log before retrying.')
    db.update_item(Key=key,UpdateExpression='SET #d.#s=:sent, #d.messageId=:mid',
        ConditionExpression='#d.#s=:sending',ExpressionAttributeNames={'#d':field,'#s':'state'},
        ExpressionAttributeValues={':sending':'sending',':sent':'accepted',':mid':result['whatsappMessageId']})


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('case')
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--preview')
    group.add_argument('--send',action='store_true')
    args=parser.parse_args()
    case=json.loads(Path(args.case).read_text())
    db=table('OrderTable')
    order=db.get_item(Key={'orderId':case['orderId']},ConsistentRead=True)['Item']
    pdf=render(order,case)
    if args.preview:
        with open(os.open(args.preview,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),'wb') as out:
            out.write(pdf)
    else:
        dispatch(db,order,case,pdf,os.environ['WECARE_STAFF_TOKEN'])
