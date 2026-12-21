"""Read-only customer release gate. No OTP sends, payment requests or authenticated reads.

Run source guards with --source-only, after a build with --export-dir out,
or against production with --live.
Checks real rendered anchors rather than occurrences in serialized JavaScript.
The live route matrix separately checks canonical and wildcard hosts.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import hashlib
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
# '/shop/' was removed on 2026-10-04: the owner withdrew the catalogue index, so there is no
# out/shop/index.html to read and a probe for one raises, which `main()` turns into a failure row
# and exits 1 - AFTER `next build` has already succeeded, failing the Amplify build for a page that
# was deliberately deleted. NOTE `paths()` BELOW UNIONS TWO SOURCES: this tuple and
# config/public-pages.json, whose own '/shop' entry is turned straight back into '/shop/' by the
# rstrip-then-append. Cleaning only one of the two leaves the page in the probe set, so both were
# cleaned together.
# /auth is intentionally NOT a static-export page. Amplify rewrites it to the
# customer-commerce authorization backend, and scripts/probe_url_host_matrix.py
# owns its live contract. Requiring out/auth/index.html would make every valid
# static production build fail.
CUSTOMER_PAGES = ('/checkout/', '/orders/', '/orders/request/',
                  '/checkout/status/', '/checkout/success/', '/vault/')


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags = set()
        self.links = []
        self.anchors = []
        self.header_depth = 0
        self.stylesheets = []
        self.checkout_loading_shells = 0
        self.public_theme_markers = 0
        self.classes = set()

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag)
        if tag == 'header':
            self.header_depth += 1
        attributes = dict(attrs)
        self.classes.update((attributes.get('class') or '').split())
        if attributes.get('data-public-auth-button-theme') == 'active':
            self.public_theme_markers += 1
        if 'data-checkout-route-loading' in attributes and attributes.get('aria-busy') == 'true':
            self.checkout_loading_shells += 1
        if tag == 'a':
            self.links.append(attributes.get('href', ''))
            self.anchors.append((attributes, self.header_depth > 0))
        if tag == 'link' and 'stylesheet' in (attributes.get('rel') or '').lower().split():
            self.stylesheets.append(attributes.get('href', ''))

    def handle_endtag(self, tag):
        if tag == 'header':
            self.header_depth = max(0, self.header_depth - 1)


class ShopCards(HTMLParser):
    """Inspect actual server-rendered cards, not serialized React props."""
    def __init__(self):
        super().__init__()
        self.cards = []
        self.card = None
        self.article_depth = 0
        self.in_description = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = (attrs.get('class') or '').split()
        if tag == 'article':
            if self.card is not None:
                self.article_depth += 1
            elif 'shop-card' in classes:
                self.card = {
                    'slug': attrs.get('data-shop-slug'),
                    'discovery': attrs.get('data-shop-discovery'),
                    'links': [],
                    'actions': [],
                    'descriptions': [],
                }
                self.article_depth = 1
        if self.card is None:
            return
        if tag == 'p' and 'shop-card-tag' in classes:
            self.card['descriptions'].append('')
            self.in_description = True
        if tag == 'button' and 'shop-card-action' in classes:
            self.card['actions'].append('disabled' in attrs)
        if tag == 'a':
            self.card['links'].append((attrs.get('href') or '', 'shop-card-action' in classes))

    def handle_data(self, data):
        if self.card is not None and self.in_description:
            self.card['descriptions'][-1] += data

    def handle_endtag(self, tag):
        if self.card is None:
            return
        if tag == 'p':
            self.in_description = False
        if tag == 'article':
            self.article_depth -= 1
            if self.article_depth == 0:
                self.cards.append(self.card)
                self.card = None
                self.in_description = False


def retired_shop_slugs():
    # The historical pricing register explicitly identifies retired products;
    # also honor archived/retired statuses in the current display projection.
    slugs = set()
    for filename in ('cataloguePricing20261207.json', 'shopCatalogueDisplay.json'):
        rows = json.loads((ROOT / 'src/content' / filename).read_text(encoding='utf-8'))
        slugs.update(row['slug'] for row in rows
                     if row.get('status') in ('retired', 'archived'))
    return slugs


def check_shop_cards(html, retired_slugs):
    parser = ShopCards()
    parser.feed(html)
    failures = []
    if not parser.cards:
        failures.append('/shop/: no rendered product cards')
    if parser.card is not None:
        failures.append('/shop/: unclosed product card')
    seen = set()
    for card in parser.cards:
        slug = card['slug']
        prefix = f'/shop/: card {slug}'
        if not slug or slug in seen:
            failures.append(f'{prefix}: missing or duplicate identity')
        seen.add(slug)
        if slug in retired_slugs:
            failures.append(f'{prefix}: retired or archived product rendered')
        descriptions = card['descriptions']
        if (len(descriptions) != 1 or not descriptions[0].strip()
                or len(descriptions[0].strip().encode('utf-16-le')) // 2 > 50):
            failures.append(f'{prefix}: expected one description of 1-50 characters')
        links = card['links']
        pending_id = bool(slug and slug.startswith('pending:/'))
        pending_status = card['discovery'] == 'Coming soon'
        if pending_id or pending_status:
            if not (pending_id and pending_status and not links and card['actions'] == [True]):
                failures.append(f'{prefix}: pending card requires exactly one disabled action and no links')
            continue
        if len(links) != 1 or not links[0][1] or card['actions']:
            failures.append(f'{prefix}: expected exactly one Open link')
            continue
        href = links[0][0]
        parsed = urlsplit(href)
        if (not href.startswith('/') or href.startswith('//') or parsed.netloc
                or parsed.scheme or parsed.path.rstrip('/') in ('', '/shop')):
            failures.append(f'{prefix}: not a real Shop destination: {href}')
    return failures


def check_shop_card_contract():
    """Exercise the generic release gate without a build or AWS credentials."""
    def card(slug='product', description='Short description', href='/product/', extra='', discovery=''):
        link = '' if href is None else f'<a class="shop-card-action" href="{href}">Open</a>'
        return (f'<article class="shop-card" data-shop-slug="{slug}" data-shop-discovery="{discovery}">'
                f'<h2>Product</h2><p class="shop-card-tag">{description}</p>{link}{extra}</article>')

    pending = dict(slug='pending:/rail/', href=None, discovery='Coming soon')
    disabled = '<button class="shop-card-action" disabled>Coming soon</button>'
    cases = [
        ('pending card', card(**pending, extra=disabled), None),
        ('pending with active button', card(**pending, extra=disabled.replace(' disabled', '')),
         'requires exactly one disabled action and no links'),
        ('pending with a link', card(**pending, extra=disabled + '<a href="/rail/">Open</a>'),
         'requires exactly one disabled action and no links'),
        ('active identity with pending status', card(href=None, discovery='Coming soon', extra=disabled),
         'requires exactly one disabled action and no links'),
        ('valid', card(description='x' * 50), None),
        ('planned page', card(slug='draft', href='/draft/'), None),
        ('Orders action', card(href='/orders/#request=submit-request'), None),
        ('no shelf', '<main></main>', 'no rendered product cards'),
        ('retired placeholder', card(slug='retired', href=None), 'retired or archived product'),
        ('retired even with a link', card(slug='retired'), 'retired or archived product'),
        ('unlinked card', card(href=None), 'exactly one Open link'),
        ('duplicate links', card(extra='<a href="/other/">Other</a>'), 'exactly one Open link'),
        ('self link', card(href='/shop/'), 'not a real Shop destination'),
        ('home link', card(href='/'), 'not a real Shop destination'),
        ('external link', card(href='https://example.com/'), 'not a real Shop destination'),
        ('overlong copy', card(description='x' * 51), '1-50 characters'),
        ('empty copy', card(description=''), '1-50 characters'),
        ('duplicate identity', card() + card(), 'missing or duplicate identity'),
    ]
    failures = []
    for label, html, expected in cases:
        actual = check_shop_cards(html, {'retired'})
        if (expected is None and actual) or (expected is not None and not any(expected in item for item in actual)):
            failures.append(f'Shop card fixture {label}: {actual}')
    return failures


def check_html(path, html, export_dir=None):
    page = Page()
    page.feed(html)
    # The exact-file Vault route is a private, intentionally blank static shell.
    # A path-only export serves its authenticated ?file= handoff as well.
    if path == '/vault/':
        sheets = [href for href in page.stylesheets if re.fullmatch(r'/vendor/global-public\.[a-f0-9]{64}\.css', href)]
        failures = []
        if len(sheets) != 1 or '/vendor/global-public.css' in page.stylesheets:
            failures.append(f'{path}: expected exactly one content-versioned public stylesheet')
        if any(href.startswith('/vendor/global-workspace') for href in page.stylesheets):
            failures.append(f'{path}: must not load the staff stylesheet')
        if export_dir is not None and len(sheets) == 1:
            file = export_dir / sheets[0].lstrip('/')
            if not file.is_file() or hashlib.sha256(file.read_bytes()).hexdigest() != sheets[0].split('.')[1]:
                failures.append(f'{path}: missing or mismatched exported public stylesheet')
        return failures
    # Transactions share the footer but keep the floating widget disabled.
    focused_checkout = path in ('/checkout/', '/orders/', '/orders/request/')
    required_tags = ('header', 'footer', 'h1', 'main')
    failures = [f'{path}: missing {tag}' for tag in required_tags if tag not in page.tags]
    if path == '/shop/':
        failures.extend(check_shop_cards(html, retired_shop_slugs()))
    if focused_checkout:
        if path == '/checkout/' and page.checkout_loading_shells != 1:
            failures.append(f'{path}: expected one static busy checkout shell')
        if page.public_theme_markers != 1:
            failures.append(f'{path}: expected exactly one active public theme marker')
        if not {'ft-footer', 'public-action-tail', 'public-share', 'wc-policy'} <= page.classes:
            failures.append(f'{path}: missing shared footer sections')
        if 'wc-langbar' in page.classes:
            failures.append(f'{path}: unexpected floating language bar')
        for href in ('/contact/', '/terms/', '/privacy/'):
            if href not in page.links:
                failures.append(f'{path}: required legal/support destination missing: {href}')
    for href in page.links:
        parsed = urlsplit(href)
        if (parsed.hostname in (None, 'wecare.digital')
                and (parsed.path.startswith('/workspace') or parsed.path.rstrip('/') == '/access')):
            failures.append(f'{path}: public staff link {href}')
    if '/checkout/' not in page.links:
        failures.append(f'{path}: Checkout destination missing')
    # Validate all same-origin page and asset links against the actual export.
    # Service passthroughs are deliberately not files in the static export.
    if export_dir is not None:
        root = export_dir.resolve()
        for href in page.links:
            parsed = urlsplit(urljoin('https://wecare.digital' + path, href))
            if parsed.scheme != 'https' or parsed.netloc != 'wecare.digital':
                continue
            destination = unquote(parsed.path)
            if (any(destination == stem or destination.startswith(stem + '/')
                    for stem in ('/api', '/get', '/r'))
                    or destination.rstrip('/') in ('/auth/state', '/auth/step')):
                continue
            target = (root / destination.lstrip('/')).resolve()
            if (target != root and root not in target.parents):
                failures.append(f'{path}: invalid same-origin link {href}')
            elif not (target.is_file() or (target / 'index.html').is_file()
                      or target.with_suffix('.html').is_file()):
                failures.append(f'{path}: missing exported destination {href}')
    # The AI menu may link to the same support chat, even on focused pages.
    # Distinguish the actual floating widget from that explicit header child.
    support_url = 'https://wa.me/message/APDM5HUWH26SG1'
    widget_present = any('wc-wa' in (attrs.get('class') or '').split()
                         and attrs.get('href') == support_url and not in_header
                         for attrs, in_header in page.anchors)
    unexpected_support = any(
        'wc-wa' in (attrs.get('class') or '').split()
        or (attrs.get('href') == support_url
            and not (in_header and {'nav-item', 'nav-child'} <= set((attrs.get('class') or '').split())))
        for attrs, in_header in page.anchors)
    if focused_checkout and unexpected_support:
        failures.append(f'{path}: unexpected default WhatsApp widget')
    if not focused_checkout and not widget_present:
        failures.append(f'{path}: default WhatsApp widget missing')
    return failures


def check_focused_checkout_contract():
    """Positive and negative fixtures exercise the actual exported-HTML parser."""
    header = '<header><a href="/checkout/">Checkout</a><a href="/contact/">Contact</a><a href="/terms/">Terms</a><a href="/privacy/">Privacy</a></header>'
    marker = '<span hidden data-public-auth-button-theme="active"></span>'
    main = '<main data-checkout-route-loading="" aria-busy="true"><h1>Checkout</h1></main>'
    tail = '<footer><a class="wc-wa" href="https://wa.me/message/APDM5HUWH26SG1">Support</a></footer>'
    ai_header = header.replace('</header>', '<nav><a class="nav-item nav-child" href="https://wa.me/message/APDM5HUWH26SG1">WhatsApp</a></nav></header>')
    shared = '<details class="wc-policy"></details><div class="public-action-tail"><div class="public-share"></div></div><footer class="ft-footer"></footer>'
    focused = header + marker + main + shared
    cases = [
        ('focused checkout', '/checkout/', focused, None),
        ('focused checkout with AI menu link', '/checkout/', ai_header + marker + main + shared, None),
        ('focused orders with AI menu link', '/orders/', ai_header + marker + main + shared, None),
        ('menu link does not stand in for actual widget', '/checkout/status/', ai_header + main + '<footer></footer>', 'default WhatsApp widget missing'),
        ('menu and widget coexist', '/checkout/status/', ai_header + main + tail, None),
        ('non-menu support link outside header', '/checkout/', focused + '<a class="nav-item nav-child" href="https://wa.me/message/APDM5HUWH26SG1">Support</a>', 'unexpected default WhatsApp widget'),
        ('floating widget wrong URL', '/checkout/', focused + '<a class="wc-wa" href="https://wa.me/message/OTHER">Support</a>', 'unexpected default WhatsApp widget'),
        ('missing theme', '/checkout/', header + main, 'expected exactly one active public theme marker'),
        ('duplicate theme', '/checkout/', focused + marker, 'expected exactly one active public theme marker'),
        ('footer missing', '/checkout/', header + marker + main, 'missing shared footer sections'),
        ('floating widget returned', '/checkout/', focused + '<a href="https://wa.me/message/APDM5HUWH26SG1">Support</a>', 'unexpected default WhatsApp widget'),
        ('missing terms', '/checkout/', focused.replace('href="/terms/"', 'href="/other/"'), 'required legal/support destination missing: /terms/'),
        ('missing busy state', '/checkout/', focused.replace('aria-busy="true"', 'aria-busy="false"'), 'expected one static busy checkout shell'),
        ('focused orders', '/orders/', header + marker + '<main><h1>Orders</h1></main>' + shared, None),
        ('orders footer missing', '/orders/', header + marker + main, 'missing shared footer sections'),
        ('orders missing theme', '/orders/', header + main, 'expected exactly one active public theme marker'),
        ('focused request', '/orders/request/', focused, None),
        ('legacy checkout keeps chrome', '/checkout/status/', header + main + tail, None),
        ('legacy missing footer', '/checkout/success/', header + main, 'missing footer'),
        ('request footer missing', '/orders/request/', header + marker + main, 'missing shared footer sections'),
    ]
    failures = []
    for label, path, html, expected in cases:
        actual = check_html(path, html)
        if (expected is None and actual) or (expected is not None and not any(expected in item for item in actual)):
            failures.append(f'focused checkout fixture {label}: {actual}')
    return failures


def check_checkout_basket_source():
    """Canonical checkout must keep the owner-scoped one-shot basket handoff."""
    failures = []
    body = (ROOT / 'src/components/cart/CartPage.tsx').read_text(encoding='utf-8')
    if ('basketTokenFromUrl()' not in body
            or 'rememberBasketToken( token );' not in body
            or 'claimBasket( session.accessToken, token )' not in body
            or "const SIGN_IN_PATH = '/auth?return=/checkout/';" not in body):
        failures.append('checkout: secure basket claim/sign-in handoff was lost')
    # One website checkout rail. Native WhatsApp/staff routes remain independent.
    backend = (ROOT / 'amplify/functions/ecommerce/checkout/handler.py').read_text(encoding='utf-8')
    quote = (ROOT / 'src/lib/checkoutQuote.ts').read_text(encoding='utf-8')
    if (any(marker in body for marker in ('WHATSAPP_CHECKOUT_URL', 'isWhatsApp',
                                          'cart-pay-whatsapp', 'Pay on WhatsApp'))
            or 'fetch( PREPARE_CHECKOUT_URL' not in body
            or "action: 'prepare'" not in body
            or "void proceed( 'website' )" not in body
            or 'expectedTotalPaise' not in body):
        failures.append('checkout: website must offer only the reviewed Razorpay payment rail')
    public_create = backend.partition('        if action == "create":')[2].partition(
        '        # Unknown operations must never fall through')[0]
    if ('WEBSITE_WHATSAPP_PAYMENT_RETIRED' not in public_create
            or 'return _create(' in public_create):
        failures.append('checkout: retired public WhatsApp action must not create a payment')
    if ('if "expectedTotalPaise" in body:' not in backend
            or 'if reviewed_paise != amount_paise:' not in backend
            or 'if sent != SEND_SENT:' not in backend
            or 'whatsapp_templates.PAY.name' not in backend):
        failures.append('checkout: native WhatsApp pricing, sender, or review guard missing')
    if ("deliveryLabel?: 'Delivery' | 'Express'" not in quote):
        failures.append('checkout: quote parser must retain server-owned Express label')
    # The cart uses the invoice-aligned compact view. The detailed receipt retains
    # its itemised tax fields, and the rendered summary test verifies reconciliation.
    receipt_path = ROOT / 'src/components/cart/CheckoutReceipt.tsx'
    receipt = receipt_path.read_text(encoding='utf-8') if receipt_path.exists() else ''
    required_price_labels = (
        "Items subtotal", "Supply GST (18%)", "Delight (0.5%)",
        "Convenience fee (2.5%)", "GST on convenience fee (18%)", "Amount payable",
    )
    if ("<CheckoutReceipt quote={ quote } invoiceSummary />" not in body
            or any(label not in receipt for label in required_price_labels)
            or any(label not in receipt for label in ("Items Subtotal", "Convenience Fee", "GST", "Express"))):
        failures.append('checkout: complete server-quoted price breakdown missing')
    return failures


def check_orders_history_source():
    """Production export invariant: no customer expandable order receipts.

    This is part of the existing release checker, not a revived offline test
    runner or CI workflow. It reads source only; no customer or AWS calls.
    Staff Orders detail screens and internal invoice records are unaffected.
    """
    failures = []

    def source(relative):
        try:
            return (ROOT / relative).read_text(encoding='utf-8')
        except OSError:
            failures.append('orders: missing source ' + relative)
            return ''

    orders = source('src/components/orders/OrdersPage.tsx')
    route = source('src/pages/orders.tsx')
    page_path = source('src/lib/orderPage.ts')
    checkout_status = source('src/pages/checkout/status.tsx')
    actions = source('src/components/orders/OrderActionsMenu.tsx')
    checkout_backend = source('amplify/functions/ecommerce/checkout/handler.py')

    component_dir = ROOT / 'src/components/orders'
    # All order actions share one private request route; no order-detail pages.
    request_dir = ROOT / 'src/pages/orders'
    request_files = {p.relative_to(request_dir).as_posix()
                     for p in request_dir.rglob('*') if p.is_file()}
    if request_files != {'request.tsx'}:
        failures.append('orders: only the unified Request route is permitted')
    request_page = source('src/pages/orders/request.tsx')
    if ('noindex' not in request_page or 'parseRequestSelection' not in request_page
            or 'requestSignInHref' not in request_page or '<SubmitRequestJourney' not in request_page
            or '<OrderServiceForm' not in request_page or '<CheckoutDue' not in request_page
            or '<OrderInvoiceChooser' not in request_page or '<OrderDueChooser' not in request_page
            or 'accessToken={ token }' not in request_page
            or any(tag in orders for tag in ('<SubmitRequestJourney', '<OrderServiceForm', '<OrderInvoiceChooser', '<OrderDueChooser'))
            or '<table' in request_page):
        failures.append('orders: all authenticated action forms must render only on Request, not in history')
    if component_dir.exists():
        old_details = [p.name for p in component_dir.iterdir()
                       if p.name.lower().startswith(('orderdetail', 'orderreceipt'))]
        if old_details:
            failures.append('orders: deleted order-detail component returned: ' +
                            ', '.join(sorted(old_details)))

    jsx = orders.split('<style jsx>{`')[0]
    thead = re.search(r'<thead>[\s\S]*?</thead>', jsx)
    headings = re.findall(r'<th\b[^>]*>([^<]*)</th>', thead.group(0)) if thead else []
    # Shared Table: the four columns are declared as `header: '...'` entries.
    table_form = '<Table<TableRow>' in jsx
    if not headings and table_form:
        headings = re.findall(r"\{\s*key:\s*'[a-z]+',\s*header:\s*'([^']*)'", jsx)
    if [x.strip() for x in headings] != ['Order #', 'Amount', 'Status', 'Actions']:
        failures.append('orders: history must have Order #, Amount, Status and Actions columns')
    if not re.search(
        r'<span className="ord-id-text">\s*<span className="ord-ordno"[^>]*>[^<]*</span>'
        r'\s*<span className="ord-subdate">\{ date \}</span>\s*</span>',
        re.sub(r"\{\s*/\*[\s\S]*?\*/\s*\}", "", jsx),
    ):
        failures.append('orders: date must appear under the order reference')
    legacy_rows = (re.search(r'<React\.Fragment\s+key=\{\s*rowId\s*\}>\s*<tr\s+className="ord-tr"\s*>', jsx)
                   and '<tr key={ paid.referenceId } className="ord-tr ord-service-row">' in jsx)
    table_rows = (table_form and "kind: 'order'" in jsx and "kind: 'service', order, index, paid" in jsx
                  and "row.kind === 'service' ? 'ord-tr ord-service-row'" in jsx)
    if not (legacy_rows or table_rows) or '<OrderInvoiceChooser' not in request_page:
        failures.append('orders: static original and paid request rows plus invoice selection are required')
    if not re.search(r'<span\s+className="ord-ordno"(?=\s|>)', jsx):
        failures.append('orders: static order-number label is missing')
    if '<OrderActionsMenu' not in jsx or 'fetchInvoiceUrl' not in request_page or 'MY_INVOICE_URL' not in source('src/lib/customerInvoice.ts'):
        failures.append('orders: invoice download and More actions must remain available')

    # The only invoice number shown in history is the authenticated unpaid
    # invoice projection, in its dedicated payable row. Other order-detail
    # fields and invoice numbers remain forbidden in this component.
    legacy_due = ("requestHref( { action: 'review-pay', invoice: due.invoiceId } )" in jsx and
                  'dues.rows.map( due => (' in jsx and '{ due.invoiceNumber }' in jsx)
    table_due = (table_form and "requestHref( { action: 'review-pay', invoice: row.due.invoiceId } )" in jsx and
                 "pageRows.push( { key: 'due:' + due.invoiceId, kind: 'due', due } )" in jsx and
                 '{ row.due.invoiceNumber }' in jsx)
    if not (legacy_due or table_due):
        failures.append('orders: verified unpaid invoice row and review link required')
    detail_guard_jsx = jsx.replace('{ due.invoiceNumber }', '', 1).replace('orderNumber={ due.invoiceNumber }', '', 1)
    if table_form:
        # The unpaid-invoice projection (type, search filter, label, review menu) is the only allowed use.
        for allowed in ('due?: { invoiceId: string; invoiceNumber: string;', 'String( row.invoiceNumber )',
                        '{ row.due.invoiceNumber }', 'orderNumber={ row.due.invoiceNumber }'):
            detail_guard_jsx = detail_guard_jsx.replace(allowed, '', 1)

    forbidden = (
        ('detail component or expand state',
         r'\b(?:OrderDetail|OrderReceipt|expandedOrder|setExpandedOrder|selectedOrder|setSelectedOrder|setExpanded|openOrderDetails|toggleOrderDetails)\b'),
        ('itemized/order-detail data in customer history',
         r'\b(?:lineItems|deliveryAddress|paymentReference|invoiceNumber|gstAmount)\b'),
        ('click handler on order table row or cell', r'<(?:tr|th|td)\b[^>]*\bonClick\s*='),
        ('inline expandable receipt or dialog', r'<(?:details|dialog)\b|\baria-expanded\s*='),
        ('retired order-detail checkout action', r'\baction\s*:\s*[\'"]order[\'"]'),
    )
    for label, pattern in forbidden:
        if re.search(pattern, detail_guard_jsx, flags=re.IGNORECASE if label == 'inline expandable receipt or dialog' else 0):
            failures.append('orders: forbidden ' + label)

    if ("params.has( 'o' )" not in jsx or
            "window.history.replaceState( window.history.state, '', '/orders/' )" not in jsx or
            "sessionStorage.removeItem( 'wecare.pendingOrderView' )" not in jsx):
        failures.append('orders: stale ?o= links and old selectors must be discarded')
    if ("import OrdersPage from '../components/orders/OrdersPage'" not in route or
            'export default OrdersPage;' not in route):
        failures.append('orders: /orders must use the single history component')

    helper = re.search(r'export function orderPagePath\s*\([^)]*\)\s*:\s*string\s*\{([^}]*)\}', page_path)
    if not helper or not re.fullmatch(r"\s*return\s+['\"]/orders/['\"];\s*", helper.group(1)):
        failures.append('orders: links must resolve only to /orders/')
    if (re.search(r'router\.replace\(\s*orderPagePath\(', checkout_status) or
            '<CheckoutStatus' not in source('src/pages/checkout/index.tsx') or
            re.search(r'View orders|Check payment status|Continue existing payment|Check again|orderPagePath', checkout_status) or
            re.search(r"sessionStorage\.setItem\(\s*['\"]wecare\.pendingOrderView", checkout_status) or
            re.search(r'[?&]o=', checkout_status)):
        failures.append('orders: payment status must not select an order or offer manual recovery or history actions')
    if re.search(r'\bOrderDetail\b|/orders/\$\{|[?&]o=', actions):
        failures.append('orders: More actions must not open individual-order details')

    retired = checkout_backend.find('if action == "order":')
    refused = checkout_backend.find(
        'return _hardened(cors_response(410, {"error": "ORDER_DETAILS_RETIRED"}, origin))',
        retired)
    creates = checkout_backend.find('if action == "create":', retired)
    if (retired < 0 or refused < retired or creates <= refused or
            re.search(r'^\s*def _order_(?:detail|view|lines)\b', checkout_backend, re.MULTILINE)):
        failures.append('orders: retired backend action must return 410 before payment create')

    return failures


def paths():
    catalogue = json.loads((ROOT / 'config/public-pages.json').read_text())
    public = [entry['path'].rstrip('/') + '/' for entry in catalogue['pages']
              if not entry['path'].startswith('/blog/')]
    return sorted(set(public + list(CUSTOMER_PAGES)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--source-only', action='store_true')
    group.add_argument('--live', action='store_true')
    group.add_argument('--export-dir', type=Path)
    args = parser.parse_args()

    def check(path):
        try:
            if args.live:
                request = Request('https://wecare.digital' + path,
                                  headers={'User-Agent': 'WECARE-customer-release-check/1'})
                with urlopen(request, timeout=30) as response:
                    if response.status != 200:
                        return [f'{path}: HTTP {response.status}']
                    html = response.read().decode('utf-8')
            else:
                html = (args.export_dir / path.lstrip('/') / 'index.html').read_text()
            return check_html(path, html, args.export_dir)
        except Exception as error:
            return [f'{path}: {type(error).__name__}']

    # Run the same source checks in GitHub Verify and before Amplify deploy.
    # --live validates public HTML only and cannot attest an authenticated UI.
    failures = [] if args.live else check_focused_checkout_contract() + check_shop_card_contract() + check_orders_history_source() + check_checkout_basket_source()
    checked_paths = [] if args.source_only else paths()
    if checked_paths:
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            failures.extend(failure for result in pool.map(check, checked_paths) for failure in result)
    print(json.dumps({'pages': len(checked_paths), 'failures': failures}, indent=2))
    return bool(failures)


if __name__ == '__main__':
    raise SystemExit(main())
