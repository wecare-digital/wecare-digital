'use strict';

/**
 * Validate current public route registration, protected namespaces and commerce contracts.
 * No historical public URL registry is needed.
 *
 * Customer functions (Orders, WhatsApp, paid service records, and the exact-file
 * /vault/?file= link) remain supported. This guards only obsolete public pages
 * and unused page-specific assets. It runs as an npm prebuild check.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const deadModules = [
  'src/components/WorkspaceShell.tsx',
  'src/components/SettingsGear.tsx',
  'src/content/customerservice.ts',
  'src/content/shipments.ts',
  'src/components/ServiceBuyBox.tsx',
];
const deadDesignDir = 'docs/whatsapp/catalog-design';

const exists = (relative) => fs.existsSync(path.join(root, relative));
const failures = [];

const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'config/public-pages.json'), 'utf8'));
const catalogueRoutes = new Set((catalogue.pages || []).map(page => page.path.replace(/\/$/, '') || '/'));
const approvedPublicRoutes = new Set();
const sitemapSource = fs.readFileSync(path.join(root, 'scripts/generate-sitemap.js'), 'utf8');
const block = sitemapSource.match(/const PUBLIC_EXACT\s*=\s*new Set\s*\(\s*\[([\s\S]*?)\]\s*\)/);
if (!block) {
  failures.push('Cannot verify the sitemap PUBLIC_EXACT allowlist');
} else {
  const withoutComments = block[1].split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  for (const match of withoutComments.matchAll(/['"]((?:\/)[a-z0-9/-]*)['"]/g)) {
    approvedPublicRoutes.add(match[1]);
  }
}

// Current registration is the only public-page authority. Missing names are
// free for reuse; infrastructure and authenticated namespaces are not.
const reserved = route => ['/get', '/api', '/r', '/workspace', '/ws'].some(
  prefix => route === prefix || route.startsWith(prefix + '/'))
  || ['/auth/state', '/auth/step'].includes(route);
for (const route of approvedPublicRoutes) {
  if (reserved(route)) failures.push('Infrastructure or authenticated route advertised as public: ' + route);
  if (!catalogueRoutes.has(route)) failures.push('Crawl route missing from public catalogue: ' + route);
}
for (const route of catalogueRoutes) {
  if (!approvedPublicRoutes.has(route)) failures.push('Public catalogue route missing from crawl registry: ' + route);
}

// Every registered static public page must be reachable in the public menu.
const publicMenu = fs.readFileSync(path.join(root, 'src/lib/publicNavigation.ts'), 'utf8');
const publicMenuRoutes = new Set([...publicMenu.matchAll(/href:\s*['"](\/[^'"]*)['"]/g)]
  .map(match => match[1].replace(/\/$/, '') || '/'));
for (const route of catalogueRoutes) {
  if (!publicMenuRoutes.has(route)) failures.push('Registered public page missing from menu: ' + route);
}

for (const relative of deadModules) {
  if (exists(relative)) failures.push('Retired page-only module reappeared: ' + relative);
}
if (exists(deadDesignDir)) {
  failures.push('Retired page design assets reappeared: ' + deadDesignDir);
}

// Every standalone public page must either appear on the approved crawl list or
// be an explicitly documented non-indexable flow. This closes a loophole where
// someone could add src/pages/old-page.tsx without putting it in the sitemap:
// Next would still export a public HTML page, but the old guard would not notice.
// Workspace/admin pages and API handlers are authenticated operational routes,
// not orphaned public pages; they are intentionally audited separately.
const ALLOWED_NONINDEXABLE_PAGES = new Set([
  '/_app', '/_document', '/404', '/auth', '/vault',
  '/checkout', '/checkout/status', '/checkout/success', '/orders/request',
  '/blog/topic/[topic]',
  // Hidden noindex internal design preview (docs/design/design-preview.md); never in sitemap or nav.
  '/design-preview',
  '/elsewhere/visa/[country]', '/post/[slug]', '/shop/[slug]',
  // The /ws workspace is an authenticated, non-indexable staff surface (its own
  // login skin + scoped shell), not a public marketing page. Registered here so
  // the orphaned-page guard does not reject it; it is intentionally never in the
  // sitemap PUBLIC_EXACT crawl allowlist.
  '/ws', '/ws/collect', '/ws/commerce', '/ws/customers', '/ws/inbox', '/ws/request', '/ws/ai', '/ws/settings', '/ws/design-reference', '/ws/account',
  '/ws/operations/communications',
  '/ws/operations/customers',
  '/ws/operations/commerce',
  '/ws/operations/payments',
  '/ws/operations/collect',
  '/ws/operations/vault',
  '/ws/operations/service',
  '/ws/operations/task',
  '/ws/operations/content',
  '/ws/operations/overview', '/ws/operations/request',
  '/ws/operations/automation',
  '/ws/operations/platform',
  '/ws/operations/engage-inbox',
  '/ws/operations/engage-channels',
  '/ws/operations/engage-broadcast',
  '/ws/operations/engage-logs',
  '/ws/operations/engage-settings',
]);

// /ws is the new authenticated operator workspace, NOT a public marketing
// surface. Keep this narrow, explicit list separate from the crawl allowlist:
// an unknown /ws route must still fail the orphan-page guard until reviewed.
const AUTHENTICATED_WS_ROUTES = new Set([
  '/ws', '/ws/collect', '/ws/commerce', '/ws/customers',
  '/ws/inbox', '/ws/request', '/ws/ai', '/ws/settings', '/ws/design-reference', '/ws/account',
  '/ws/operations/communications',
  '/ws/operations/customers',
  '/ws/operations/commerce',
  '/ws/operations/payments',
  '/ws/operations/collect',
  '/ws/operations/vault',
  '/ws/operations/service',
  '/ws/operations/task',
  '/ws/operations/content',
  '/ws/operations/overview', '/ws/operations/request',
  '/ws/operations/automation',
  '/ws/operations/platform',
  '/ws/operations/engage-inbox',
  '/ws/operations/engage-channels',
  '/ws/operations/engage-broadcast',
  '/ws/operations/engage-logs',
  '/ws/operations/engage-settings',
]);
const appSource = fs.readFileSync(path.join(root, 'src/pages/_app.tsx'), 'utf8');
if (!/router\.pathname\.startsWith\(\s*'\/ws'\s*\)\s*\?\s*WsAuthShell\s*:\s*AuthShell/.test(appSource)) {
  failures.push('Authenticated /ws route selection in _app is missing');
}

function listFiles (directory) {
  if (!exists(directory)) return [];
  const visit = relative => fs.readdirSync(path.join(root, relative), { withFileTypes: true })
    .flatMap(entry => {
      const next = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) return visit(next);
      return entry.isFile() ? [ next ] : [];
    });
  return visit(directory);
}

function nextPageRoute (file) {
  const relative = file.slice('src/pages/'.length)
    .replace(/\.(tsx|ts|jsx|js)$/, '')
    .replace(/(^|\/)index$/, '')
    .replace(/\/$/, '');
  return '/' + relative;
}

const publicPageFiles = listFiles('src/pages')
  .filter(file => /\.(tsx|ts|jsx|js)$/.test(file))
  .filter(file => !file.startsWith('src/pages/api/'));
const publicFileRoutes = new Set(publicPageFiles.map(nextPageRoute));
for (const route of catalogueRoutes) {
  if (!publicFileRoutes.has(route)) failures.push('Registered public page has no source: ' + route);
}
for (const file of publicPageFiles) {
  const route = nextPageRoute(file);
  if (AUTHENTICATED_WS_ROUTES.has(route)) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    if (!/<SEO\b[^>]*\bnoindex\b/.test(source)) {
      failures.push('Authenticated /ws page must retain explicit noindex: ' + file);
    }
    if (approvedPublicRoutes.has(route)) {
      failures.push('Authenticated /ws page must not be included in public sitemap: ' + route);
    }
  }
  if (reserved(route) && !AUTHENTICATED_WS_ROUTES.has(route)) {
    failures.push('Public page source shadows infrastructure: ' + file);
  }
  if (!approvedPublicRoutes.has(route)
      && !ALLOWED_NONINDEXABLE_PAGES.has(route)
      && !AUTHENTICATED_WS_ROUTES.has(route)) {
    failures.push('Unregistered/orphaned public page: ' + file + ' (' + route + ')');
  }
}

// Unlike Next page source, public/*.html is served directly even if nothing
// links to it. Only the existing verification and embedded Nano Climate page are
// permitted. A new HTML file needs an explicit review/exception.
const ALLOWED_PUBLIC_HTML = new Set([
  'public/google907ae7b9233a31c5.html',
  'public/nano-climate-globe.html',
]);
for (const file of listFiles('public').filter(file => /\.html?$/i.test(file))) {
  if (!ALLOWED_PUBLIC_HTML.has(file)) {
    failures.push('Unregistered standalone public HTML file: ' + file);
  }
}

// The dynamic /shop/[slug] route emits one public page per SHOP_DETAIL_PRODUCTS row.
// A catalog payment SKU is not authorization to recreate a former public page.
// Guard the filtered projection, every retired slug and the generated shelf URLs.
const RETIRED_SHOP_SLUGS = new Set([
  'bharat-rx', 'submit-request', 'request-amendment', 'drop-docs', 'vault',
  'shipments-track', 'request-pickup', 'leave-review', 'subscribe', 'get',
  'request-services', 'niji-setu', 'file-assist',
]);
const ACTIVE_ORDER_SERVICE_SLUGS = new Set([
  'submit-request', 'request-amendment', 'drop-docs', 'vault',
  'shipments-track', 'request-pickup',
]);
const shopSource = fs.readFileSync(path.join(root, 'src/content/shop.ts'), 'utf8');
const excluded = shopSource.match(/const ORDER_HUB_SERVICE_SLUGS\s*=\s*new Set\s*\(\s*\[([\s\S]*?)\]\s*\)/);
if (!excluded) {
  failures.push('Dynamic Shop retired-slug exclusion is missing');
} else {
  const blocked = new Set([...excluded[1].matchAll(/'([a-z0-9-]+)'/g)].map(match => match[1]));
  for (const slug of RETIRED_SHOP_SLUGS) {
    if (!blocked.has(slug)) {
      failures.push('Dynamic Shop may republish retired slug: ' + slug);
    }
  }
}
if (!shopSource.includes('.filter( raw => !isServicesRow( raw ) )')) {
  failures.push('SHOP_PRODUCTS must exclude Orders/service payment vehicles');
}
const shopDetails = fs.readFileSync(path.join(root, 'src/pages/shop/[slug].tsx'), 'utf8');
if (!shopDetails.includes('paths: SHOP_DETAIL_PRODUCTS.map(')
    || !shopSource.includes('SHOP_DETAIL_PRODUCTS = SHOP_PRODUCTS.filter(')
    || !shopSource.includes("product.canonicalPath === '/shop/' + product.slug + '/'")
    || !shopDetails.includes('SHOP_DETAIL_PRODUCTS.find(')) {
  failures.push('Dynamic Shop page generation must use the filtered SHOP_DETAIL_PRODUCTS');
}
// This enforces canonical-only exports for every catalogue refresh, not an
// incomplete list of previous aliases. Product rows remain available for orders.
if (exists('src/content/shopProductDataPolicyRoutes.json')) {
  failures.push('Retired Shop alias policy mapping has reappeared');
}
const listingGenerator = fs.readFileSync(path.join(root, 'scripts/generate_shop_listings.py'), 'utf8');
if (!listingGenerator.includes('"/orders/" if slug in ORDER_HUB_SERVICE_SLUGS')) {
  failures.push('Generated service catalogue links must use the Orders hub');
}
const listingSource = fs.readFileSync(path.join(root, 'src/content/shopProducts.ts'), 'utf8');
for (const line of listingSource.split('\n')) {
  const slug = line.match(/\bslug:\s*'([^']+)'/);
  if (slug && RETIRED_SHOP_SLUGS.has(slug[1])) {
    failures.push('Retired service must not appear on the public Shop shelf: ' + slug[1]);
  }
}

// Keep the six Orders payment products in the native catalog, but without
// public storefront channels or retired canonical page URLs. Exact Vault file
// links are different from the payment product's landing URL.
const catalogSnapshot = fs.readFileSync(path.join(root, 'src/content/catalogSnapshot.ts'), 'utf8');
const liveSnapshot = catalogSnapshot.split('const LIVE_PRODUCTS: CatalogSnapshotProduct[] = [')[1] || '';
for (const slug of ACTIVE_ORDER_SERVICE_SLUGS) {
  const marker = `slug:'${slug}'`;
  const position = liveSnapshot.indexOf(marker);
  const row = position < 0 ? '' : liveSnapshot.slice(position, position + 400);
  if (!/websiteEnabled:false, metaEnabled:false, canonicalPath:'\/orders\/'/.test(row)) {
    failures.push('Retired service public-channel snapshot not disabled: ' + slug);
  }
}

const serviceConfig = fs.readFileSync(path.join(root, 'src/config/services.ts'), 'utf8');
if (/path:'\/(?:submit-request|request-amendment|drop-docs|request-pickup|vault)\/'/.test(serviceConfig)) {
  failures.push('Staff service navigation still references retired public routes');
}
if (!listingGenerator.includes('if r.get("slug") in ORDER_HUB_SERVICE_SLUGS') || !listingGenerator.includes('Orders-only services cannot enter public publication')) {
  failures.push('Orders-only services require a fail-closed publication guard independent of snapshot order');
}
const shelfOrder = listingGenerator.split('SHELF_ORDER: tuple[str, ...] = (')[1]
  ?.split('OFF_SHELF_SLUGS:')[0] || '';
for (const slug of ACTIVE_ORDER_SERVICE_SLUGS) {
  if (shelfOrder.includes(`"${slug}"`)) {
    failures.push('Service product returned to public Shop generator: ' + slug);
  }
}

// One handoff for every missing document, including all former exceptions.
const notFoundSource = fs.readFileSync(path.join(root, 'src/pages/404.tsx'), 'utf8');
if (!notFoundSource.includes('noindex, follow') || !notFoundSource.includes('location.replace')
    || !notFoundSource.includes('href="/"') || /Page not found|<h1/.test(notFoundSource)) {
  failures.push('Missing URLs must go directly Home without an error screen');
}
// Retired web request forms are not public documents, including their legacy
// aliases. Keep the actual shared private path for payment recovery/Vault.
const retiredRequestForms = ['submit-request','request-amendment','drop-docs','shipments-track',
  'request-pickup','leave-review','subscribe','referral'];
for (const slug of retiredRequestForms) {
  for (const route of ['/' + slug, '/orders/' + slug, '/shop/' + slug]) {
    if (catalogueRoutes.has(route) || approvedPublicRoutes.has(route) || publicFileRoutes.has(route))
      failures.push('Retired request form reappeared: ' + route);
  }
}
if (catalogueRoutes.has('/orders/request') || approvedPublicRoutes.has('/orders/request'))
  failures.push('Private order request recovery must not appear in the sitemap');
const cutover = fs.readFileSync(path.join(root, 'src/lib/websiteRequestCutover.ts'), 'utf8');
const blocked = new Set([...((cutover.split('WHATSAPP_ONLY_REQUESTS = [')[1] || '').split('] as const')[0]).matchAll(/'([a-z-]+)'/g)].map(m => m[1]));
if (blocked.size !== retiredRequestForms.length || retiredRequestForms.some(slug => !blocked.has(slug)))
  failures.push('Website request retirement list differs from the approved eight forms');
const retiredComponent = fs.readFileSync(path.join(root, 'src/components/orders/RetiredRequestNotFound.tsx'), 'utf8');
if (!retiredComponent.includes("../../pages/404"))
  failures.push('Retired form links must use the normal 404 behavior');
const retiredFlightPath = '/elsewhere/air';
const flightPath = '/elsewhere/flight';
if (catalogueRoutes.has(retiredFlightPath) || approvedPublicRoutes.has(retiredFlightPath)
    || publicFileRoutes.has(retiredFlightPath) || publicMenuRoutes.has(retiredFlightPath)
    || !catalogueRoutes.has(flightPath)) {
  failures.push('Flight must be the only registered Elsewhere flight-planning route');
}
const vaultPage = fs.readFileSync(path.join(root, 'src/pages/vault.tsx'), 'utf8');
const vaultView = fs.readFileSync(path.join(root, 'src/components/get/GetPage.tsx'), 'utf8');
const shell = fs.readFileSync(path.join(root, 'src/pages/_app.tsx'), 'utf8');
if (/Opening your account|Go to Home/.test(vaultPage)) {
  failures.push('Vault redirect renders an obsolete loading waypoint');
}
if (/Opening your Vault|Checking your verified customer session|sf-loading-mark/.test(vaultView)) {
  failures.push('Private Vault preflight renders an obsolete loading waypoint');
}
if (!vaultView.includes("if ( stage === 'loading' && !error ) return null;")) {
  failures.push('Vault preflight must remain silent until owner-scoped verification');
}
// Inspect the immediate private-route render, not fragile route-order substrings.
// Additional or retired redirect-only routes must not break this release check.
const handoffSource = shell.split('// Redirect-only and private handoff routes must never render public chrome,')[1]
  ?.split('// Public page')[0] || '';
const handoffBranch = handoffSource.match(
  // Allows only the Vault-only <Head> that loads the public stylesheet (#2828) before the page.
  /if\s*\(([^)]*)\)\s*\{\s*return\s*\(\s*<ErrorBoundary>\s*(?:\{\s*router\.pathname === '\/vault' && \(\s*<Head>(?:(?!<\/Head>)[\s\S])*?<link rel="stylesheet" href=\{ GLOBAL_PUBLIC_STYLESHEET \}[^>]*\/>\s*<\/Head>\s*\)\s*\}\s*)?<Component\s*\{\s*\.\.\.pageProps\s*\}\s*\/>/
);
const handoffCondition = handoffBranch?.[1]?.trim() || '';
const singleRoute = "router\\.pathname\\s*===\\s*'([^']+)'";
const routeCondition = new RegExp('^' + singleRoute + '(?:\\s*\\|\\|\\s*' + singleRoute + ')*$');
const actualBypassRoutes = new Set(
  [...handoffCondition.matchAll(/router\.pathname\s*===\s*'([^']+)'/g)].map(m => m[1])
);
if (!routeCondition.test(handoffCondition)
    || !actualBypassRoutes.has('/404') || !actualBypassRoutes.has('/vault')) {
  failures.push('404 and private Vault routes must bypass public chrome and translation');
}

// /vault/?file=ID is not a retired marketing page. Keep the protected entry.
// The CloudFront /get/<*> media rewrite is also intentionally out of scope.
if (!exists('src/pages/vault.tsx')) failures.push('Protected exact-file Vault route is missing');
if (!exists('src/pages/orders.tsx')) failures.push('Customer Orders route is missing');
// These two are real payment state views (the success path aliases status),
// not legacy redirects. Removing them could misreport paid orders.
if (!exists('src/pages/checkout/status.tsx')
    || !exists('src/pages/checkout/success.tsx')) {
  failures.push('Verified checkout payment return routes are missing');
}

// Current controls must point at concrete WS pages in the static export.
const WORKSPACE_LINK_SOURCES = [
  'src/panels/workspace/engage/settings/index.tsx',
  'src/hooks/useKeyboardShortcuts.ts',
  'src/components/workspace/messaging/Content.tsx',
  'src/panels/workspace/index.tsx',
  'src/panels/workspace/payments/index.tsx',
  'src/panels/workspace/engage/inbox/index.tsx',
  'src/components/ws/WsShell.tsx',
  'src/pages/ws/settings/index.tsx',
  'src/components/SearchModal.tsx',
  'src/lib/recordIdentity.ts',
  ...listFiles('src/panels/workspace').filter(file => file.endsWith('.tsx')),
  'src/lib/capacitor.ts',
];

const workspaceRouteExists = (value) => {
  const route = value.split(/[?#]/)[0].replace(/\/$/, '');
  if (route.startsWith('/workspace')) return false;
  if (!route.startsWith('/ws')) return true;
  const base = 'src/pages' + route;
  return [base + '.tsx', base + '.ts', base + '/index.tsx', base + '/index.ts']
    .some(exists);
};

for (const filename of WORKSPACE_LINK_SOURCES) {
  const body = fs.readFileSync(path.join(root, filename), 'utf8');
  // JSX href, object-based href/cfg/reply/create, and direct router/navigation calls.
  const activeLinks = /(?:\bhref\s*[=:]\s*|\b(?:cfg|reply|create)\s*:\s*|\b(?:router\.(?:push|replace)|navigate)\(\s*)['"`](\/(?:ws|workspace)\/[^'"`\s]*)/g;
  for (const match of body.matchAll(activeLinks)) {
    if (!workspaceRouteExists(match[1])) {
      failures.push('Broken Workspace UI destination: ' + filename + ' -> ' + match[1]);
    }
  }
}

// Every declared Workspace menu entry must resolve to a real page. Route
// aliases are not allowed to creep back into navigation as broken links.
const navigationSource = fs.readFileSync(path.join(root, 'src/config/navigation.ts'), 'utf8');
for (const match of navigationSource.matchAll(/\bpath:\s*'(\/(?:ws|workspace)[^']*)'/g)) {
  if (!workspaceRouteExists(match[1])) {
    failures.push('Broken Workspace navigation item: ' + match[1]);
  }
}

// The architecture view is an inventory of current frontend destinations,
// not a history of deleted pages. Every listed Workspace route must resolve.
const architectureSource = fs.readFileSync(
  path.join(root, 'src/components/workspace/platform/SystemArchitecture.tsx'), 'utf8');
const architectureRoutes = architectureSource
  .split('const FRONTEND_ROUTES: FrontendRoute[] = [')[1]?.split('];')[0] || '';
if (!architectureRoutes) {
  failures.push('Workspace architecture route inventory is missing');
} else {
  for (const match of architectureRoutes.matchAll(/\bpath:\s*'(\/(?:ws|workspace)[^']*)'/g)) {
    if (!workspaceRouteExists(match[1])) {
      failures.push('Obsolete Workspace architecture route: ' + match[1]);
    }
  }
}

// Partners must have an actual tenant-scoped page. Never "repair" this by
// allowing them into the staff-wide Communications shell.
if (exists('src/pages/workspace') || exists('src/pages/workspace.tsx')) {
  failures.push('Retired workspace routes must use the static 404 document');
}
if (!workspaceRouteExists('/ws/account') || !appSource.includes('WsAuthShell')) {
  failures.push('Missing protected WS account route');
}

// Arogya Yatra's legacy product slug must not be reintroduced; its public URL stays /elsewhere/arogya-yatra.
for (const file of ['src/content/catalogSnapshot.ts', 'src/content/shopProducts.ts', 'src/content/productCommerce.ts', 'src/content/shopCardCopy.ts',
  'src/content/shopHeroWords.ts', 'src/content/shopCatalogueDisplay.json', 'src/content/cataloguePricing20261207.json',
  'scripts/native_catalog_seed_products.json', 'scripts/shop_express_register_20261207.json', 'src/pages/elsewhere/arogya-yatra.tsx']) {
  if (/['"]sehat['"]/i.test(fs.readFileSync(path.join(root, file), 'utf8'))) failures.push('Legacy Arogya Yatra slug "sehat" reintroduced in ' + file);
}
if (!catalogueRoutes.has('/elsewhere/arogya-yatra')) failures.push('Arogya Yatra public route /elsewhere/arogya-yatra must stay registered');
if (failures.length) {
  console.error('Retired public page guard FAILED:\n' + failures.map(x => ' - ' + x).join('\n'));
  process.exit(1);
}
require('node:child_process').execFileSync(process.execPath, ['--test', path.join(root, 'scripts/test_website_request_cutover.mjs')], { cwd: root, stdio: 'inherit' });
console.log('Retired public page guard passed: no standalone pages or obsolete designs');
