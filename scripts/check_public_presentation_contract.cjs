// Phase 2 source contract; does not replace compiled browser/visual checks.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const required = [
  ["src/components/ElsewhereTravelAssistant.tsx", ".eta-keyhint{margin-inline-end:4px;color:var(--public-muted);font-size:12px}"],
  ["src/components/BlogIndexView.tsx", ".meta{margin-top:auto;font-size:var(--public-meta-size);font-weight:600;line-height:1.4;color:var(--public-muted)}"],
  ["src/components/ShopListingView.tsx", ' + listing.name }>Open</Link>'],

  ["src/styles/tokens.css", "--public-muted: var(--text-secondary);"],
  ["src/components/orders/OrdersPage.tsx", ".ord-list{padding:0;border-radius:var(--public-card-radius)}"],
  ["scripts/verify_checkout_fixture.mjs", "assert.equal(tableFrame.radius,'16px'"],

  [
    "src/styles/tokens.css",
    "--public-card-radius: 16px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-feature-radius: 20px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-control-radius: var(--public-picker-option-radius);"
  ],
  [
    "src/styles/tokens.css",
    "--public-weather-surface: #edf5fc;"
  ],
  [
    "src/styles/tokens.css",
    "--public-progress-height: 8px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-progress-gap: 4px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-picker-radius: 8px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-picker-option-radius: 6px;"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state] > button:focus-visible"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state=\"error\"]"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state] { background: Canvas; color: CanvasText; border-color: CanvasText; }"
  ],
  [
    "src/styles/public-button-theme.css",
    ":root:has([data-public-auth-button-theme=\"active\"])"
  ],
  [
    "src/styles/public-button-theme.css",
    "--public-action-radius: var(--public-control-radius);"
  ],
  [
    "src/components/BlogIndexView.tsx",
    "background:var(--public-card-surface);border:1px solid var(--public-card-hairline)"
  ],
  [
    "src/components/BlogIndexView.tsx",
    "data-public-state={ searching && indexState === 'loading' ? 'loading' : 'empty' }"
  ],
  [
    "src/components/BlogIndexView.tsx",
    "aria-current=\"page\""
  ],
  [
    "src/components/BlogIndexView.tsx",
    "onClick={ () => { requested.current = false; setAttempt( n => n + 1 ); } }"
  ],
  [
    "src/components/ShopListingView.tsx",
    "data-public-state=\"empty\""
  ],
  [
    "src/components/ShopListingView.tsx",
    "background:var(--shop-card-fill,var(--public-home-surface))"
  ],
  [
    "src/components/ShopListingView.tsx",
    "href={ listing.href } prefetch={ false }"
  ],
  [
    "src/components/ProductBlogPanel.tsx",
    "data-public-state={ failed ? 'error' : undefined }"
  ],
  [
    "src/components/ProductBlogPanel.tsx",
    "onClick={ () => setAttempt( value => value + 1 ) }"
  ],
  [
    "src/components/RssIcon.tsx",
    "width:var(--tap-min);height:var(--tap-min);border-radius:var(--public-control-radius)"
  ],
  [
    "src/components/VayuLokUiPrimitives.tsx",
    ".vl-ui-compact-pill:focus-visible,.vl-ui-data-card:focus-visible,.vl-ui-icon-action:focus-visible"
  ],
  [
    "src/pages/atmos/nano-climate.tsx",
    "--nc-card-radius:var(--public-card-radius)"
  ],
  [
    "src/pages/atmos/nano-climate.tsx",
    "--nc-weather-surface:var(--public-weather-surface)"
  ],
  [
    "src/components/VayuLokLive.tsx",
    "font-size:var(--public-reading-size);font-variant-numeric:tabular-nums"
  ],
  [
    "src/components/VayuLokLive.tsx",
    "data-public-state=\"loading\""
  ],
  [
    "src/components/VayuLokLive.tsx",
    "background:var(--public-skeleton-surface)"
  ],
  [
    "src/components/VayuLokLive.tsx",
    "airDial.segments[i].color"
  ],
  [
    "src/components/VayuLokLive.tsx",
    "#6ba557 0 20%,#d4cc48 20% 40%"
  ],
  [
    "src/components/VayuLokCompare.tsx",
    "var(--public-measure-large-size)"
  ],
  [
    "src/components/VayuLokClimateClock.tsx",
    "border-radius:var(--public-feature-radius)"
  ],
  [
    "src/components/VayuLokReferenceTimeline.tsx",
    "button[aria-pressed=true]{background:var(--public-brand-lime);border:1px solid var(--public-brand-green);box-shadow:none}"
  ],
  [
    "src/components/public/PublicNotice.tsx",
    "role={ role }"
  ],
  [
    "src/components/public/PublicNotice.tsx",
    "aria-atomic=\"true\""
  ]
];
const forbidden = [
  ["src/components/orders/OrdersPage.tsx", ".ord-list{padding:0;border-radius:14px}"],

  [
    "src/components/BlogIndexView.tsx",
    ".post-card:hover{border-color:"
  ],
  [
    "src/components/ShopListingView.tsx",
    "border-color:var(--public-brand-lime);transform:translateY(-2px);box-shadow:"
  ],
  [
    "src/pages/atmos/nano-climate.tsx",
    "--nc-card-radius:19px"
  ],
  [
    "src/components/VayuLokLive.tsx",
    "background:linear-gradient(145deg,#fff,#fbfcf6)"
  ]
];
const sources = new Map();
function read(path) {
  if (!sources.has(path)) sources.set(path, readFileSync(path, 'utf8'));
  return sources.get(path);
}
for (const [path, needle] of required) assert.ok(read(path).includes(needle), path + ': missing ' + needle);
for (const [path, needle] of forbidden) assert.ok(!read(path).includes(needle), path + ': obsolete ' + needle);
const shop = read('src/components/ShopListingView.tsx');
assert.ok(shop.includes('data-shop-sku={ listing.displaySku || listing.sku }'), 'Shop search keeps catalogue identity');
assert.ok(shop.includes('data-shop-display-sku={ catalogueDisplaySku(listing) }') && shop.includes('<strong>{ catalogueDisplaySku(listing) }</strong>') && shop.includes("'SKU (reference): '"), 'Every card has a display code; browse references are visibly distinct from commerce SKUs');
assert.ok(shop.includes('cataloguePaletteBySlug( shelfListings, SHOP_CARD_PALETTE )'), 'Palette reflows against the complete current shelf');
for (const retired of ['<CheckoutAction','fetchShopCataloguePrices','className="shop-card-price"','className="shop-card-category"']) assert.ok(!shop.includes(retired), 'Shop browse shelf must not restore '+retired);
const orders = read('src/components/orders/OrdersPage.tsx');
const historyStart = orders.indexOf('<section className="ord-list"');
const historyEnd = orders.indexOf('</section>', historyStart);
assert.ok(historyStart >= 0 && historyEnd > historyStart, 'Orders history must render');
const requestPage = read('src/pages/orders/request.tsx');
for (const selector of ['<OrderServiceForm ', '<OrderInvoiceChooser ', '<OrderDueChooser ', '<SubmitRequestJourney ']) {
  assert.ok(!orders.includes(selector), 'Orders history must not render ' + selector);
  assert.ok(requestPage.includes(selector), 'Request page must render ' + selector);
}
assert.ok(!requestPage.includes('className="ord-table"'), 'No history table in Request');
console.log('Public presentation source contract passed (' + (required.length + forbidden.length) + ' assertions).');

// Product price presentation must use a live, exact SKU result.
const buyBox=read('src/components/ProductBuyBox.tsx');
const livePrice=read('src/lib/useLiveShopPrice.ts');
assert.ok(buyBox.includes('useLiveShopPrice( slug, line?.variantId') && !buyBox.includes('rupeesFromFormattedPrice( line.formattedPrice )') && buyBox.includes('Price at checkout'), 'Product detail cannot display snapshot prices');
assert.ok(livePrice.includes('row.sku !== sku') && livePrice.includes('row.breakdown?.itemSubtotalPaise !== row.paise'), 'Live price must match the exact variant and reconciled base');
assert.ok(read('src/pages/shop/[slug].tsx').includes('useLiveShopPrice('), 'Shop detail shares live product pricing');
assert.ok(read('src/components/ProductPage.tsx').includes('const checkoutNode = belowCta ??'), 'Registered ProductPage routes share one checkout entry');
assert.ok(read('src/components/orders/SubmitRequestForm.tsx').includes('requestSignInHref( { action: service, order: orderNumber } )'), 'Request profile correction returns to its own order');
