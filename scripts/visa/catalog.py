"""Validate the release manifest. Default is read-only. Stage inactive products only."""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
import boto3

ROOT = Path(__file__).resolve().parents[2]
PRODUCTS = json.loads((ROOT / 'src/content/visaProducts.json').read_text())


def row(p):
    name = p['name'] + ' DIY Visa Guide'
    return dict(id=p['productId'], slug=p['slug'], name=name, title=name,
                canonicalPath=p['path'], status='draft', currency='INR',
                priceMinor=89900, websiteEnabled=False, metaEnabled=False,
                tagline=p['meta'], descriptionHtml=p['description'],
                variants=[dict(id=p['sku'], sku=p['sku'], label='Standard',
                               priceMinor=89900, expressPaise=4900, inventory=0,
                               inventoryVerified=True, trackInventory=False)])


def table(name):
    region = 'us-east-1'
    if boto3.client('sts', region_name=region).get_caller_identity()['Account'] != '775261844268':
        raise RuntimeError('Unexpected AWS account')
    return boto3.resource('dynamodb', region_name=region).Table('stack-wecare-digital-' + name)


def check(existing):
    if len(PRODUCTS) != 250:
        raise ValueError('Unexpected count')
    additions = []
    seen = set()
    for p in PRODUCTS:
        item = row(p)
        keys = {p[k] for k in ('productId','slug','sku','path')}
        if seen & keys:
            raise ValueError('Duplicate identity')
        seen.update(keys)
        found = False
        for other in existing:
            if all(other.get(k) == value for k,value in item.items()):
                found = True
                continue
            ids = {other.get(k) for k in ('id','slug','canonicalPath','sku','displaySku')}
            for variant in other.get('variants', []):
                ids.update(variant.get(k) for k in ('id','sku','displaySku'))
            if ids & keys:
                raise ValueError('Conflicting record for ' + p['sku'])
        if not found:
            additions.append(item)
    return additions


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--stage-disabled', action='store_true')
    args = parser.parse_args()
    db = table('ProductsTable')
    existing = []
    options = dict(ConsistentRead=True)
    while True:
        result = db.scan(**options)
        existing.extend(result['Items'])
        if 'LastEvaluatedKey' not in result:
            break
        options['ExclusiveStartKey'] = result['LastEvaluatedKey']
    pending = check(existing)
    print(len(existing), 'existing rows,', len(pending), 'new draft identities')
    if args.stage_disabled:
        for item in pending:
            now = datetime.now(timezone.utc).isoformat()
            db.put_item(Item=dict(item, createdAt=now, updatedAt=now),
                        ConditionExpression='attribute_not_exists(id)')
            saved = db.get_item(Key={'id':item['id']}, ConsistentRead=True)['Item']
            if any(saved[k] != v for k,v in item.items()):
                raise RuntimeError('Draft verification failed')
