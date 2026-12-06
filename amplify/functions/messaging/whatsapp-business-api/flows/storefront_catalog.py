"""Explicit, single-item WhatsApp publication from the authoritative AWS catalogue.
No automatic sync, catalogue replacement, deletion, price override or customer send.
"""
from decimal import Decimal, InvalidOperation
import re
from lambda_utils.ecommerce import meta_catalog_sync
from flows import catalog_lifecycle

CATALOG_ID = '1352302853646323'
IMAGE_PREFIX = 'secure/d/public/catalog-deploy/catalog/products/'
IMAGE_BASE = 'https://wecare.digital/api/catalog-media/'
IMAGE_NAME = re.compile(r'[a-z0-9]+(?:-[a-z0-9]+)*-4096[.]png')
MAX_PRICE_MINOR = 100_000_000

class PublicationRefused(ValueError):
    pass

def exact_minor(value):
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise PublicationRefused('INVALID_PRICE')
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or not 0 < amount <= MAX_PRICE_MINOR:
            raise PublicationRefused('INVALID_PRICE')
        minor = amount * 100
        if minor != minor.to_integral_value() or minor > MAX_PRICE_MINOR:
            raise PublicationRefused('INVALID_PRICE')
        return int(minor)
    except (InvalidOperation, ArithmeticError, TypeError, ValueError) as error:
        raise PublicationRefused('INVALID_PRICE') from error

def master_variant(table, retailer_id):
    pair = meta_catalog_sync.parse_retailer_id(retailer_id)
    if not pair:
        raise PublicationRefused('MASTER_ID_REQUIRED')
    try:
        if meta_catalog_sync.retailer_id(*pair) != retailer_id:
            raise PublicationRefused('MASTER_ID_REQUIRED')
    except meta_catalog_sync.RetailerIdError as error:
        raise PublicationRefused('MASTER_ID_REQUIRED') from error
    product_id, sku = pair
    if product_id.startswith('native:commerce-test-'):
        raise PublicationRefused('INTERNAL_TEST_PRODUCT')
    product = table.get_item(Key={'id': product_id}, ConsistentRead=True).get('Item') or {}
    if product.get('id') != product_id or product.get('status') != 'active' or product.get('metaEnabled') is not True:
        raise PublicationRefused('WHATSAPP_PUBLICATION_NOT_ENABLED')
    if product.get('currency') != 'INR':
        raise PublicationRefused('MASTER_CURRENCY_INVALID')
    variants = product.get('variants')
    if not isinstance(variants, list):
        raise PublicationRefused('MASTER_VARIANT_INVALID')
    matches = [v for v in variants if isinstance(v, dict) and str(v.get('sku') or v.get('id') or '') == sku]
    if len(matches) != 1:
        raise PublicationRefused('MASTER_VARIANT_INVALID')
    price = matches[0].get('priceMinor')
    if isinstance(price, bool) or not isinstance(price, (int, Decimal)):
        raise PublicationRefused('MASTER_PRICE_INVALID')
    if not Decimal(price).is_finite() or not 0 < price <= MAX_PRICE_MINOR or int(price) != price:
        raise PublicationRefused('MASTER_PRICE_INVALID')
    key = product.get('catalogImageKey')
    if not isinstance(key, str) or not key.startswith(IMAGE_PREFIX):
        raise PublicationRefused('APPROVED_IMAGE_REQUIRED')
    filename = key[len(IMAGE_PREFIX):]
    if not IMAGE_NAME.fullmatch(filename):
        raise PublicationRefused('APPROVED_IMAGE_REQUIRED')
    return int(price), IMAGE_BASE + filename

def linked_items(graph):
    linked = catalog_lifecycle.collection(graph, catalog_lifecycle.WABA_EDGE, 'id')
    if 'error' in linked or [str(x.get('id')) for x in linked.get('data', [])] != [CATALOG_ID]:
        raise PublicationRefused('CATALOG_CONNECTION_NOT_VERIFIED')
    inventory = catalog_lifecycle.collection(graph, CATALOG_ID + '/products', 'id,retailer_id')
    if 'error' in inventory:
        raise PublicationRefused('CATALOG_INVENTORY_NOT_VERIFIED')
    items = inventory['data']
    ids = [str(x.get('id')) for x in items]
    if len(ids) != len(set(ids)) or any(not isinstance(x.get('retailer_id'), str) or not x['retailer_id'] for x in items):
        raise PublicationRefused('CATALOG_INVENTORY_NOT_VERIFIED')
    return items

def prepare_create(body, table, graph):
    """Validate the exact linked asset and current master immediately before one provider write."""
    catalog_id = body.get('catalogId') or body.get('catalog_id')
    if catalog_id != CATALOG_ID:
        raise PublicationRefused('WRONG_CATALOG')
    retailer_id = body.get('retailerId') or body.get('retailer_id')
    if not isinstance(retailer_id, str) or not retailer_id or len(retailer_id) > 100:
        raise PublicationRefused('MASTER_ID_REQUIRED')
    if body.get('currency', 'INR') != 'INR' or body.get('salePrice') not in (None, ''):
        raise PublicationRefused('INDEPENDENT_PRICE_NOT_ALLOWED')
    # Inventory is re-read immediately before the consistent master read, not trusted from UI.
    items = linked_items(graph)
    if any(x['retailer_id'] == retailer_id or meta_catalog_sync.parse_retailer_id(x['retailer_id']) == meta_catalog_sync.parse_retailer_id(retailer_id) for x in items):
        raise PublicationRefused('CATALOG_ITEM_ALREADY_EXISTS')
    price, image_url = master_variant(table, retailer_id)
    if exact_minor(body.get('price')) != price:
        raise PublicationRefused('MASTER_PRICE_CHANGED')
    requested_image = body.get('imageUrl') or body.get('image_url')
    if requested_image and requested_image != image_url:
        raise PublicationRefused('APPROVED_IMAGE_REQUIRED')
    return catalog_id, retailer_id, price, image_url

def prepare_update(product_id, body, table, graph):
    """Prevent cross-catalogue edits; any new price/image must match current master."""
    matches = [x for x in linked_items(graph) if str(x.get('id')) == product_id]
    if len(matches) != 1:
        raise PublicationRefused('CATALOG_ITEM_NOT_VERIFIED')
    if body.get('salePrice') not in (None, '') or body.get('currency', 'INR') not in ('INR', None):
        raise PublicationRefused('INDEPENDENT_PRICE_NOT_ALLOWED')
    image = body.get('imageUrl') or body.get('image_url')
    if body.get('price') not in (None, '') or image or body.get('availability') == 'in stock':
        price, approved_image = master_variant(table, matches[0]['retailer_id'])
        if body.get('price') not in (None, '') and exact_minor(body['price']) != price:
            raise PublicationRefused('MASTER_PRICE_CHANGED')
        if image and image != approved_image:
            raise PublicationRefused('APPROVED_IMAGE_REQUIRED')
    return matches[0]
