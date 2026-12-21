"""Staff-reviewed fulfilment. One claim per paid order and SKU, including uncertain sends."""
import argparse
import base64
import hashlib
import io
import json
import os
import re
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo
from xml.sax.saxutils import escape
import requests
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from fontTools.ttLib import TTFont as VariableFont
from fontTools.varLib.instancer import instantiateVariableFont
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak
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
    buf = io.BytesIO()
    styles = getSampleStyleSheet()
    assets = json.loads((Path(__file__).resolve().parents[2] / 'src/components/documents/brand.json').read_text())
    lime, ink = HexColor(assets['lime']), HexColor(assets['ink'])
    stamp = datetime.now(ZoneInfo('Asia/Kolkata'))
    def png(key):
        return ImageReader(io.BytesIO(base64.b64decode(assets[key].split(',', 1)[1])))
    public = Path(__file__).resolve().parents[2] / 'public'
    logo = ImageReader(str(public / assets['header'].lstrip('/')))
    qr = png('websiteQr')
    for weight in (400, 700):
        name = f'Inter{weight}'
        if name not in pdfmetrics.getRegisteredFontNames():
            font = VariableFont(public / 'fonts/InterVariable-4.1.woff2')
            instantiateVariableFont(font, {'wght':weight, 'opsz':14}, inplace=True, updateFontNames=True)
            font.flavor = None
            data = io.BytesIO()
            font.save(data)
            data.seek(0)
            pdfmetrics.registerFont(TTFont(name, data))
    styles['BodyText'].fontName = 'Inter400'
    styles['Heading1'].fontName = styles['Heading2'].fontName = 'Inter700'
    for style in ('BodyText','Heading1','Heading2'):
        styles[style].textColor = ink
    styles['BodyText'].fontSize = 10.5
    styles['BodyText'].leading = 14
    styles['BodyText'].spaceBefore = 3
    styles['Heading1'].fontSize = 21
    styles['Heading1'].leading = 24
    styles['Heading1'].spaceBefore = 6
    styles['Heading2'].fontSize = 13
    styles['Heading2'].leading = 16
    styles['Heading2'].spaceBefore = 10
    styles['Heading2'].spaceAfter = 4
    styles['Heading2'].leftIndent = 34

    class SectionTitle(Paragraph):
        def draw(self):
            self.canv.setFillColor(lime)
            self.canv.rect(0, 0, 4, self.height, fill=1, stroke=0)
            if hasattr(self,'number'):
                self.canv.setFillColor(HexColor(assets['numberFills'][(self.number-1)%5]))
                self.canv.roundRect(9,0,19,16,4,fill=1,stroke=0)
                self.canv.setFillColor(ink)
                self.canv.setFont('Inter700',9)
                self.canv.drawCentredString(18.5,4,str(self.number))
            super().draw()

    def frame(canvas,doc):
        canvas.saveState()
        left, right, top = 52, A4[0]-52, A4[1]-34
        canvas.setFillColor(ink)
        canvas.drawImage(logo,left,top-90,160,90,preserveAspectRatio=True)
        canvas.linkURL(assets['website'],(left,top-90,left+160,top))
        canvas.setFont('Inter700',11)
        canvas.drawString(left+184,top-23,'VISA GUIDE   /   '+p['sku'])
        canvas.setFont('Inter700',10)
        canvas.drawString(left+184,top-44,stamp.strftime('%d %B %Y'))
        canvas.setFont('Inter400',10)
        canvas.drawString(left+184,top-58,stamp.strftime('%I:%M %p IST'))
        canvas.setFont('Inter700',8)
        if case.get('sample'):
            canvas.drawString(left+184,top-79,'SAMPLE ONLY    /    NOT VALID FOR TRAVEL OR PAYMENT')
        canvas.setStrokeColor(lime)
        canvas.setLineWidth(2)
        canvas.line(left,top-99,right,top-99)
        canvas.line(left,102,right,102)
        canvas.drawImage(qr,right-67,32,67,67)
        canvas.linkURL(assets['website'],(right-69,20,right,99))
        canvas.drawCentredString(right-33.5,23,'wecare.digital')
        canvas.drawString(left,73,'WECARE.DIGITAL   /   '+p['sku'])
        for label,key,x in [('Terms of Service','terms',left),('Privacy Policy','privacy',left+101)]:
            canvas.drawString(x,54,label)
            canvas.linkURL(assets[key],(x,49,x+86,66))
        canvas.drawString(left,33,f"Page {doc.page}")
        canvas.restoreState()
    body = []
    def line(text, style='BodyText'):
        factory = SectionTitle if style=='Heading2' else Paragraph
        body.append(factory(escape(str(text)).replace('₹','INR ').replace('\n','<br/>'),styles[style]))
    section_number = 0
    def section(title, text):
        nonlocal section_number
        section_number += 1
        line(title,'Heading2')
        body[-1].number = section_number
        for s in text if isinstance(text,list) else [text]:
            line(s)
    line(p['name']+' DIY Visa Guide','Heading1')
    line('Order '+order['orderId']+'  |  Checked '+case['checked'])
    line('Passport country: '+case['passportCountry']+'  /  Residence: '+case['residence'])
    line(case['purpose']+'  /  '+case['dates'])
    section('Your route',case['route'])
    section('Documents to prepare',['• '+v for v in case['documents']])
    section('How to apply',[f'{i}. {s}' for i,s in enumerate(case['steps'],1)])
    section('Current fees',case['fees'])
    section('Processing estimate',case['timing'])
    section('Official sources',case['sources'])
    line('Check for changes before submitting. The issuing authority controls approval and timing.')
    body.append(PageBreak())
    line('WECARE.DIGITAL   /   '+p['name']+'   /   '+p['sku'])
    line('Optional assisted filing quote','Heading1')
    line('Quote '+case['quoteId']+'  |  Order '+order['orderId']+'  |  Valid through '+case['expires']+' IST')
    section('Included',case['filingScope'])
    section('Excluded',case['exclusions'])
    section('Itemised charges',[])
    for label,paise in case['quotePaise'].items():
        line(f'{label}   INR {Decimal(paise)/100:,.2f}')
    body.append(Spacer(1,10))
    line(f"Total   INR {Decimal(sum(case['quotePaise'].values()))/100:,.2f}",'Heading2')
    line('The DIY guide has already been paid for. No additional payment has been taken. Reply on WhatsApp to request assisted filing.')
    SimpleDocTemplate(buf,pagesize=A4,leftMargin=52,rightMargin=52,topMargin=143,bottomMargin=112,title=p['name']+' DIY Visa Guide',author='WECARE.DIGITAL').build(body,onFirstPage=frame,onLaterPages=frame)
    return buf.getvalue()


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
