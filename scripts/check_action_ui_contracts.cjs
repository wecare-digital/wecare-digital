const { has } = require('./lib/source_match.cjs');
/**
 * Offline, fail-closed UI regression gate. Runs after npm ci and before tsc.
 * No network, credentials, browser session, payment or WhatsApp side effects.
 * esbuild transpilation checks real runtime imports (including dynamic imports),
 * and tsc validates type-only imports later in this pipeline.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
// TypeScript 7 no longer provides the old ScriptTarget/transpileModule JS API.
// esbuild is already a direct, locked devDependency and supports TS + TSX here.
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// Source-read dependencies are operational consumers too. Inspect the scripts
// invoked by the production pipeline, so an unmounted component cannot be
// deleted while a release gate still reads it.
const packageScripts = Object.values(JSON.parse(read('package.json')).scripts).join('\n');
const gen3BuildCommands = read('scripts/gen3_build.sh').split('\n')
  .filter(line => !/^\s*#/.test(line)).join('\n');
const productionScripts = new Set(
  [...(packageScripts + '\n' + gen3BuildCommands).matchAll(/\bnode\s+(scripts\/[A-Za-z0-9_./-]+\.(?:cjs|mjs|js))\b/g)]
    .map(match => match[1])
);
for (const script of productionScripts) {
  const compiled = esbuild.transformSync(read(script), {
    // .mjs operational scripts may use top-level await and import.meta. This
    // scan only examines literal read() dependencies; it never executes the result.
    loader: 'js', format: script.endsWith('.mjs') ? 'esm' : 'cjs', target: 'es2022', legalComments: 'none',
  }).code;
  for (const match of compiled.matchAll(/\bread\(\s*(['"])(src\/[^'"]+)\1\s*\)/g)) {
    assert.ok(fs.existsSync(path.join(ROOT, match[2])),
      'Deleted production gate dependency: ' + script + ' reads ' + match[2]);
  }
}

const watched = [
  'src/pages/_app.tsx',
  'src/pages/orders.tsx',
  'src/components/orders/OrdersPage.tsx',
  'src/pages/checkout/index.tsx',
  'src/pages/checkout/status.tsx',
  'src/panels/workspace/payments/index.tsx',
  'src/panels/workspace/service/index.tsx',
  'src/panels/workspace/content/index.tsx',
  'src/components/get/GetPage.tsx',
  'src/components/public/CustomerVaultChrome.tsx',
  'src/components/workspace/commerce/Orders.tsx',
  'src/components/workspace/whatsapp/groups.tsx',
  'src/components/workspace/whatsapp/calling.tsx',
];
const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css', '.scss', '.svg'];

function existsModule(from, specifier) {
  const base = path.resolve(path.dirname(path.join(ROOT, from)), specifier.split(/[?#]/, 1)[0]);
  const names = extensions.flatMap(ext => [base + ext, path.join(base, 'index' + ext)]);
  // TypeScript understands explicit .js imports that point to .ts files.
  if (/\.[mc]?jsx?$/.test(base)) names.push(base.replace(/\.[mc]?jsx?$/, '.ts'), base.replace(/\.[mc]?jsx?$/, '.tsx'));
  return names.some(file => fs.existsSync(file) && fs.statSync(file).isFile());
}

function collectLocalImports(file) {
  // Transform only: this never executes the page. esbuild removes comments,
  // rewrites static imports/exports and dynamic import() as CJS require calls.
  // It is intentionally fail-closed if the TS/TSX source cannot be transformed.
  const code = esbuild.transformSync(read(file), {
    loader: file.endsWith('.tsx') ? 'tsx' : 'ts',
    format: 'cjs',
    target: 'es2022',
    legalComments: 'none',
  }).code;
  return [...code.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)]
    .map(match => match[1])
    .filter(spec => spec.startsWith('.'));
}

for (const file of watched) {
  assert.ok(fs.existsSync(path.join(ROOT, file)), 'Missing protected UI entrypoint: ' + file);
  for (const spec of collectLocalImports(file)) {
    assert.ok(existsModule(file, spec), 'Deleted or unresolved module: ' + file + ' imports ' + spec);
  }
}

const orders = read('src/components/orders/OrdersPage.tsx');
const orderActions = read('src/components/orders/OrderActionsMenu.tsx');
const tokens = read('src/styles/tokens.css');
const css = read('src/styles/inner-ux.css');
const app = read('src/pages/_app.tsx');
const provider = read('src/contexts/ActionNotificationProvider.tsx');
const copyHook = read('src/hooks/useActionCopy.ts');
const staffOrders = read('src/components/workspace/commerce/Orders.tsx');
for (const route of [
  'src/components/workspace/commerce/Orders.tsx',
  'src/components/workspace/whatsapp/groups.tsx',
  'src/components/workspace/whatsapp/calling.tsx',
]) {
  const source = read(route);
  assert.match(source, /useActionCopy/, 'Staff Copy must await the validated clipboard helper: ' + route);
  assert.doesNotMatch(source, /navigator\.clipboard\.writeText/, 'Forbidden fire-and-forget Copy: ' + route);
}
assert.match(staffOrders, /event\.stopPropagation\(\)/, 'Copy must not navigate to an order detail');
assert.match(staffOrders, /aria-label=\{ `Copy full order ID/, 'Staff Copy must be keyboard accessible');

for (const [name, pattern] of Object.entries({
  'Orders 8px Copy gap': /\.ord-id-line\s*\{[^}]*\bgap:\s*8px\b/,
  'Orders 44px Copy target': /\.ord-copy\{[^}]*inline-size:44px;min-inline-size:44px/,

  'Orders action cell shares row alignment': /cellClassName: 'ord-td ord-invoice-cell'/,
  'Orders table uses shared Table and Pagination': /<Table<TableRow>[\s\S]*appearance="public"[\s\S]*<Pagination currentPage=/,
  'Orders table keeps four columns': /header: 'Order #'[\s\S]*header: 'Amount'[\s\S]*header: 'Status'[\s\S]*header: 'Actions'/,
  'Orders search is labelled': /(?:>Search orders<\/label>|<WorkspaceSearchField[^>]*\blabel="Search(?: loaded orders| orders)?")/,
  'Orders heading': />Your orders<\/h2>/,
  'Orders row contents are vertically centered': /(?::global\(\.ord-td\)|\.ord-td)\s*\{[^}]*\bvertical-align:\s*middle\b/,
  'Orders named Copy action': /(?:aria-label|ariaLabel)=\{[^}]*Copy order ID/,
  'Orders focusable Copy button': /<IconButton[^>]*className="ord-copy"/,
  'Orders keyboard fallback': /selectText\( document\.getElementById/,
  'Orders stale clipboard suppression': /requestId !== copyRequestId\.current/,
})) {
  assert.match(orders, pattern, 'Missing contract: ' + name);
}
assert.match(orderActions, /\.orm-more\{[^}]*inline-size:44px;min-inline-size:44px;[\s\S]*?block-size:44px;min-block-size:44px/, 'Orders action menu preserves 44px target');
assert.doesNotMatch(orders, /className="ord-inv"/, 'Invoice downloads belong inside Actions');
assert.match(orders, /onInvoiceDownload=/, 'Order-owned invoice callback remains wired');
assert.doesNotMatch(orderActions, /<span>(?:Request|Actions)<\/span>/, 'One continuous order menu without section labels');
assert.match(orderActions, /aria-label="Receipts"/, 'Receipt downloads use the nested receipt family');
assert.match(orders, /background:var\(--public-brand-lime\);/, 'Default Orders header uses brand accent');
assert.match(css, /\[data-wc-unified-action-notice-host\]\s*\{[^}]*position:static/, 'Action feedback must be in-flow');
assert.doesNotMatch(css, /\.wc-action-toast-host\s*\{/, 'No floating toast host');
assert.ok(has(provider, 'createPortal(notice, target.node)') && has(read('src/components/ui/ActionFeedbackNotice.tsx'), '<ContextualFeedback') && has(read('src/components/ui/ContextualFeedback.tsx'), 'FieldGlyph'), 'Shared feedback slot and glyph');
for (const route of ['src/pages/_app.tsx','src/components/ws/WsShell.tsx','src/components/AuthShell.tsx','src/components/ws/WsAuthShell.tsx','src/components/ui/Modal.tsx']) assert.match(read(route), /<ActionFeedbackSlot\b/, 'Missing in-flow feedback outlet: ' + route);
assert.doesNotMatch(app, /<(?:PublicToastProvider|ToastProvider)\b/, 'No toast provider is mounted');
assert.equal((provider.match(/data-wc-unified-action-notice-host="true"/g) || []).length, 1, 'Expected one toast host');

// /vault/?file=<id> is an exact-file private flow, not a public toast surface.
// _app renders this route before the global public page tree.
// Vault uses actions and accessible control labels instead of inline notices.
const vaultRoute = read('src/pages/vault.tsx');
const vaultPage = read('src/components/get/GetPage.tsx');
const vaultEarlyExit = app.match(
  /if\s*\(\s*router\.pathname === '\/404' \|\| router\.pathname === '\/vault'\s*\)[\s\S]*?\n  \}/
);
assert.ok(vaultEarlyExit, 'Vault must bypass the global public toast provider');
assert.ok(app.indexOf(vaultEarlyExit[0]) < app.indexOf('// Public page'),
  'Vault no-toast branch must be evaluated before the public page mount');
// Permit only the route-conditional stylesheet in Head; the actual page
// remains a direct child of ErrorBoundary and /404 still gets no stylesheet.
const vaultHead = /\{\s*router\.pathname === '\/vault'\s*&&\s*\(\s*<Head>\s*(?:\{\/\*[^]*?\*\/\}\s*)?<link\s+rel="stylesheet"\s+href=\{\s*GLOBAL_PUBLIC_STYLESHEET\s*\}\s+key="global-css"\s*\/>\s*<\/Head>\s*\)\s*\}/;
assert.match(vaultEarlyExit[0], vaultHead,
  'Vault must load exactly the public stylesheet, only on the exact-file route');
assert.match(app, /const GLOBAL_PUBLIC_STYLESHEET = process\.env\.NEXT_PUBLIC_GLOBAL_PUBLIC_CSS \|\| '\/vendor\/global-public\.css';/);
assert.match(vaultEarlyExit[0].replace(vaultHead, ''),
  /return\s*\(\s*<ErrorBoundary>\s*<Component\s*\{\s*\.\.\.pageProps\s*\}\s*\/>\s*<\/ErrorBoundary>\s*\)/,
  'Vault must mount directly without any toast-provider wrapper');
assert.doesNotMatch(vaultEarlyExit[0],
  /<(?:PublicToastProvider|ToastProvider|ActionNotificationProvider)\b/,
  'Vault route must not mount a floating notification provider');
assert.match(vaultRoute, /fileParam\s*=\s*router\.query\.file/,
  'The exact-file Vault route must keep the file query parameter');
assert.match(vaultRoute, /return\s*<GetPage\s+targetFileId=\{\s*targetFileId\s*\}\s*\/>/,
  'Vault must continue rendering the owner-scoped file page');
assert.doesNotMatch(vaultPage,
  /\b(?:usePublicToast|useActionNotification|showToast|PublicToastProvider|ActionNotificationProvider|wc-action-toast)\b|<PublicNotice\b[^>]*\bmode=["']toast["']/,
  'No floating toast calls or toast-mode notices are allowed on the Vault page');
assert.doesNotMatch(vaultPage, /\bPublicNotice\b|<[^>]+\brole=["'](?:status|alert)["']|\baria-live\s*=/,
  'Use only the shared V7 feedback or V11 loading primitives; do not restore legacy inline notices or custom live regions');
assert.match(vaultPage, /<ContextualFeedback kind="retry" type="error" title=\{ error \}/, 'A failed lookup exposes the safe retry reason');
assert.match(vaultPage, /feedback\?\.kind === 'error' && working !== file\.fileId[\s\S]*?<ContextualFeedback kind="retry" type="error"[\s\S]*?title=\{ feedback\.message \}/, 'Owner-verified failed actions expose their existing safe messages visibly');
for (const retiredSelector of [
  'sf-state-note', 'sf-confirming-note', 'sf-payment-note', 'sf-file-status-row',
  'sf-status-chip', 'sf-file-error',
]) {
  assert.ok(!vaultPage.includes(retiredSelector),
    'Vault must not restore inline notification styling: ' + retiredSelector);
}
assert.match(vaultPage, /sf-load-error[\s\S]*?window\.location\.reload\(\)/,
  'A failed file lookup must retain its retry control');
// The website no longer initiates native payments; the paid-access guard below
// is still required, including for captures originating outside the website.
assert.doesNotMatch(vaultPage, /\bhandleVaultPayment\b|\brequestVaultPayment\b|Pay on WhatsApp instead|WhatsApp Review &amp; Pay/,
  'Vault must not restore the retired website WhatsApp payment action');
assert.match(vaultPage, /state === 'UNPAID'[\s\S]*?handleWebsiteCheckout/,
  'Only an unpaid file may enter website checkout');
assert.match(vaultPage, /state === 'PAID_UNVERIFIED' \? \([\s\S]*?disabled aria-label="Payment recorded\. Confirming access\. No additional payment is needed\."[\s\S]*?state === 'UNPAID'/,
  'Pending paid access presents only shared progress, not a payment action');
assert.match(vaultPage, /fileStatusLabel\( state \)/,
  'Vault must preserve a factual paid/unpaid state in control labels');
assert.match(vaultPage, /source: 'download'/,
  'Vault must preserve failed-download recovery through the action label');

// Vault hero rotates like Home. Only its keywords change; retain the fixed
// explanation and card heading without repeating a second security subtitle.
assert.match(vaultPage, /const GET_WORDS: CycleWord\[\] = homeHeroWords\( \['document', 'file', 'download', 'access'\] \);/,
  'Vault must use the shared four-slot painter with its existing ordered keywords');
assert.match(vaultPage, /sub="Check the status and choose your next step\."/,
  'Vault subtitle must explain the task without repeating the file heading');
assert.match(vaultPage, /<p className="sf-card-kicker">PRIVATE VAULT<\/p>/,
  'Vault card label must remain unchanged');
assert.match(vaultPage, /<h2 className="sf-card-title">Shared with you<\/h2>/,
  'Vault card heading must use the approved customer wording');
assert.doesNotMatch(vaultPage, /Protected by your verified account\./,
  'Remove the redundant Vault card security subtitle');

assert.match(vaultPage, /case 'UNPAID': return 'Payment required';/,
  'Unpaid customer file must identify payment required rather than a blocked action');
assert.match(vaultPage, /case 'READY': return 'Payment verified';/,
  'Verified payment must remain distinct from an unverified payment');
assert.match(vaultPage, /case 'PAID_UNVERIFIED': return 'Confirming paid access';/,
  'Payment-recorded files must not claim download authorization before verification');
assert.match(vaultPage, /Your 24-hour access begins with your first download\./,
  'Paid access must explain that its clock starts with the first download');
assert.match(vaultPage, /Payment recorded\. Confirming access\. No additional payment is needed\./,
  'Pending access must never invite double payment');
assert.match(vaultPage, /<h3 className="sf-file-name">\{ file\.displayName \}<\/h3>/,
  'Vault must preserve the existing file-name display per customer request');
assert.ok(has(vaultPage, 'className="sf-card public-auth-task-container"'), 'Vault shares the unboxed customer task layout');
assert.doesNotMatch(vaultPage, /\.sf-card\s*\{/, 'Vault must not restore an independent outer card');


// The fresh /ws Collect screen must use the same GSTIN-from-saved-customer
// contract as the established Workspace Collect flow. No second input, and no
// obsolete four-argument serializer call that fails TypeScript and production.
const wsCollectCreate = read('src/components/ws/collect/CollectCreatePanel.tsx');
assert.match(wsCollectCreate, /collectDraft\(\s*customer,\s*lines,\s*express\s*\)/,
  'New WS Collect must use the current three-argument invoice draft serializer');
assert.doesNotMatch(wsCollectCreate, /setGstin|cc-gstin|Customer GST number \(GSTIN\)/,
  'New WS Collect must not restore the retired editable buyer GSTIN field');

// The exact-file Vault alone renders shared public chrome after the owner-scoped
// fetch settles. Preserve the silent redirect and no-floating-toast contracts.
const vaultChrome = read('src/components/public/CustomerVaultChrome.tsx');
assert.match(vaultPage, /if \( stage === 'loading' && !error \) return null;/,
  'Vault identity restoration, ownership lookup and redirects must remain silent');
assert.match(vaultPage, /stage !== 'files' \) return;\s*let active = true;\s*void fetchServicePrices/, 'Price lookup follows owner verification');
assert.doesNotMatch(vaultPage, /Checking current price|Checking price/, 'No added price-loading wording');
assert.match(vaultPage, /disabled=\{ pricingLoading \|\| vaultLinePrice === null \}/, 'Never offer checkout before verified pricing is available');
assert.match(vaultPage, /<CustomerVaultChrome>[\s\S]*<RotatingHero/,
  'Vault customer UI must reuse the isolated shared chrome');
assert.match(vaultPage, /data-wc-no-translate="true"/,
  'Private file details must be excluded from automatic translation requests');
for (const component of ['Header', 'PublicPolicyDetails', 'PublicShare', 'Footer', 'SupportWidget']) {
  assert.match(vaultChrome, new RegExp('<' + component + '\\b'),
    'Vault shell missing shared public component: ' + component);
}
assert.doesNotMatch(vaultChrome, /(?:ToastProvider|ActionNotificationProvider|showToast|usePublicToast)/,
  'Vault shell must not add floating notifications');
assert.match(vaultChrome, /SAFE_VAULT_SHARE_URL\s*=\s*.+SITE_ORIGIN.+\/orders\//,
  'Vault sharing must use the safe Orders URL, not an exact-file link');
assert.match(vaultChrome, /url=\{\s*SAFE_VAULT_SHARE_URL\s*\}/,
  'PublicShare must receive an explicit non-file URL');
assert.doesNotMatch(vaultChrome, /(?:targetFileId|router\.query|fileParam|window\.location\.href)/,
  'Shared public actions must not read or publish private file identifiers');

assert.match(copyHook, /await navigator\.clipboard\.writeText\( ?value ?\)/, 'Copy success must await the clipboard');
assert.doesNotMatch(copyHook, /useOptionalPublicToast|useOptionalToastContext|showToast/, 'Copy feedback is contextual, never a floating toast');
assert.match(provider, /const duration = \(type === 'error' \|\| type === 'warning'\) \? 0/, 'Errors and warnings must be persistent');

// Execute the ACTUAL shipped TypeScript policies in isolation. Not a duplicate
// hand-written approximation; this catches unsafe text and vocabulary drift.
function loadTypeScript(file, mockRequire) {
  const output = esbuild.transformSync(read(file), {
    loader: file.endsWith('.tsx') ? 'tsx' : 'ts',
    format: 'cjs',
    target: 'es2022',
    jsx: 'automatic',
  }).code;
  const loadedModule = { exports: {} };
  const sandbox = { module: loadedModule, exports: loadedModule.exports, require: mockRequire };
  vm.runInNewContext(output, sandbox, { timeout: 4000, filename: file });
  return loadedModule.exports;
}
const publicNotices = loadTypeScript('src/lib/publicActionNotices.ts', name => { throw Error('Unexpected public notice import: ' + name); });
const vaultPolicies = loadTypeScript('src/content/publicPolicyDetails.ts',
  name => { throw Error('Unexpected Vault policy import: ' + name); });
assert.ok(vaultPolicies.publicPolicyDetailsForRoute('/vault'),
  'Exact-file Vault must have a shared policy disclosure');
assert.equal(vaultPolicies.publicPolicyDetailsForRoute('/'), null, 'Home only excludes the shared policy tail');
for (const route of ['/checkout', '/orders', '/orders/request']) {
  assert.ok(vaultPolicies.publicPolicyDetailsForRoute(route), route + ' receives the shared policy disclosure');
}
assert.ok(vaultPolicies.publicPolicyDetailsForRoute('/auth'), 'Auth retains its policy disclosure');
assert.ok(vaultPolicies.publicPolicyDetailsForRoute('/contact'), 'Contact retains its policy disclosure');
assert.equal(vaultPolicies.publicPolicyDetailsForRoute('/404'), null,
  'Redirect-only 404 must remain free of public disclosures');
const copy = {
  processing: 'Processing…',
  success: 'Done.',
  failure: "Couldn't complete. Try again.",
  blocked: 'This action is unavailable right now.',
  whatsappAccepted: 'Sent to WhatsApp.',
  whatsappFailed: "Couldn't confirm. Check WhatsApp.",
};
for (const [key, expected] of Object.entries(copy)) {
  assert.equal(publicNotices.publicActionText(key), expected, 'Public notice changed: ' + key);
}
assert.equal(Object.keys(publicNotices.PUBLIC_ACTION_TEXT).length, 6, 'Exactly six canonical public notices');
for (const status of [403, 404, 409, 423, 429, 501, 503]) assert.equal(publicNotices.publicApiFailureKind(status), 'blocked');
for (const status of [400, 401, 500, undefined]) assert.equal(publicNotices.publicApiFailureKind(status), 'failure');

const react = { createContext: () => ({}), useCallback: fn => fn, useMemo: fn => fn(), useContext: () => null };
const actionText = loadTypeScript('src/lib/actionNotificationText.ts', name => {
  if (name === './publicActionNotices') return publicNotices;
  throw Error('Unexpected normalization import: ' + name);
});
const notifications = loadTypeScript('src/contexts/ActionNotificationProvider.tsx', name => {
  if (name === 'react') return react;
  if (name === 'next/router') return { useRouter: () => ({}) };
  if (name === 'react/jsx-runtime') return { jsx() {}, jsxs() {} };
  if (name === 'react-dom') return { createPortal() {} };
  if (name === './ActionFeedbackSlot') return { ActionFeedbackSlots: {} };
  if (name === '../components/ui/ActionFeedbackNotice') return { default() {} };
  if (name === '../lib/actionNotificationText') return actionText;
  if (name === '../lib/publicActionNotices') return publicNotices;
  throw Error('Unexpected action notification import: ' + name);
});
const normalize = notifications.normalizeActionNotification;
assert.equal(normalize('  Ready  ', 'success'), 'Ready');
assert.equal(normalize(undefined, 'success'), null, 'Undefined may not report success');
assert.equal(normalize({}, 'success'), null, 'Objects may not report success');
assert.equal(normalize('undefined', 'error'), copy.failure);
assert.equal(normalize('  ', 'warning'), copy.blocked);
assert.equal(normalize('<html>error</html>', 'error'), copy.failure);
assert.equal(normalize('Bearer abcdefghijklmnop', 'error'), copy.failure);
assert.equal(normalize('a'.repeat(321), 'error'), copy.failure);
assert.equal(normalize('Saved changes', 'success'), 'Saved changes');

// Prevent reintroduction of the explicitly retired customer-facing messages.
// Compile TSX without executing it: the transform strips non-rendered comments.
const publicScreens = [
  'src/components/ProductBlogPanel.tsx',
  'src/components/ElsewhereTravelAssistant.tsx',
  'src/components/ProductBuyBox.tsx',
  'src/components/NanoClimateLive.tsx',
  'src/components/SupportWidget.tsx',
  'src/lib/whatsappBasket.ts',
  'src/lib/serviceRequests.ts',
  'src/lib/orderStatusLabels.ts',
  'src/components/orders/OrdersPage.tsx',
  'src/pages/auth.tsx',
  'src/components/cart/CartPage.tsx',
  'src/pages/checkout/status.tsx',
  'src/components/CheckoutProfile.tsx',
  'src/components/AddressFields.tsx',
  'src/components/get/GetPage.tsx',
];
const retiredPublicCopy = [
  "No posts match that search.",
  "Place not found.",
  "Search unavailable.",
  "Route unavailable.",
  "Number verified",
  "No booking or payment started.",
  "Checkout not ready. Payment unavailable.",
  "Item price unavailable. Review cart.",
  "Choose product options to see total.",
  "Choose a quantity from 1 to 99.",
  "Review the quantities in your cart.",
  "Some items are no longer available. Please review your cart.",
  "Secure checkout is being prepared. No payment has been started.",
  "We could not open the payment. No charge was made - please try again.",
  "Verify and save your checkout details again.",
  "Confirm your delivery address to continue.",
  // "Verifying payment" is the approved verification headline (owner payment redesign, 19 Dec 2026).
  "Access locked",
  "The secure file link is invalid. Please try downloading again.",
  "This cart link is no longer available.",
  "This service is not offered yet. Nothing has been charged.",
  "The price of this service has changed. Nothing has been charged.",
  "Air quality unavailable.",
  "Weather unavailable.",
  "Alerts unavailable.",
  "Currency unavailable.",
  "English restored.",
  "Translation unavailable.",
  "Translating to",
  "Translated to",
  "Checkout could not start. No charge made. Try again.",
  "Calculating your total securely…",
  'Selected. Copy with keyboard.',
  'Checking orders…',
  'Requests are unavailable right now.',
  'Enter your WhatsApp number.',
  'Enter a valid number.',
  'Couldn’t send a code. Check your number.',
  'Check your code.',
  'Code expired. Send a new one.',
  'Wait before trying again.',
  'Enter the 6-digit code.',
  'Check the number and try again.',
  'Checking prices…',
  'Verified price unavailable. Payment disabled.',
  'Price service unavailable. Payment disabled.',
  'Sign in to view final price.',
  'Confirm address to view final price.',
  'Payment window closed. Your cart is unchanged.',
  'Payment was not completed. Check your orders before trying again.',
  'We could not start this order. No charge was made. Please try again shortly.',
  'Secure payment could not open. Your cart is unchanged.',
  'We could not confirm checkout. Check your orders before trying again.',
  'Confirming payment…',
  'Payment received',
  'Payment incomplete',
  'Status unavailable',
  'Do not pay again.',
  'Enter your full name.',
  'Please check your delivery address.',
  'Enter a valid 6-digit PIN.',
  'Paid Vault access is not ready for this file yet.',
  'This file is not registered to your verified number.',
  'The download URL was not returned. Please try again.',
  'Payment recorded. Confirming access. Do not pay again.',
  'Payment verified. Your 24-hour access begins on your first authenticated download.',
  'Access expired',
];
for (const file of publicScreens) {
  const compiled = esbuild.transformSync(read(file), {
    loader: 'tsx', format: 'cjs', target: 'es2022', legalComments: 'none',
  }).code;
  for (const message of retiredPublicCopy) {
    assert.ok(!compiled.includes(message),
      'Retired public notification copy still rendered in ' + file + ': ' + message);
  }
}
assert.ok(!fs.existsSync(path.join(ROOT, 'src/lib/signInMessages.ts')),
  'Retired sign-in notification vocabulary must not be restored');

// The new retirements are checked across all reachable public-facing source
// directories, not merely the screens currently known to emit the words.
// Staff Workspace is intentionally exempt from this customer wording contract.
const newlyRetiredPublicCopy = [
  "No posts match that search.",
  "Place not found.",
  "Search unavailable.",
  "Route unavailable.",
  "Number verified",
  "No booking or payment started."
];
const publicSourceFiles = [];
function walkPublicSource(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const relative = path.relative(ROOT, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (/^src\/(?:components|pages)\/(?:workspace|dashboard)(?:\/|$)/.test(relative)) continue;
      walkPublicSource(full);
    } else if (entry.isFile() && /\.(?:tsx?|jsx?)$/.test(entry.name)) {
      publicSourceFiles.push(relative);
    }
  }
}
for (const root of ['src/components', 'src/pages', 'src/lib', 'src/content']) {
  walkPublicSource(path.join(ROOT, root));
}
for (const file of publicSourceFiles) {
  const loader = /\.tsx$/.test(file) ? 'tsx' : /\.jsx$/.test(file) ? 'jsx'
    : /\.ts$/.test(file) ? 'ts' : 'js';
  const compiled = esbuild.transformSync(read(file), {
    loader, format: 'cjs', target: 'es2022', legalComments: 'none',
  }).code;
  for (const message of newlyRetiredPublicCopy) {
    assert.ok(!compiled.includes(message),
      'Retired extra customer copy returned in ' + file + ': ' + message);
  }
}
// Search found no matches is a factual empty result, not a system failure.
// The status must continue to distinguish zero results from unavailable service.
assert.match(read('src/components/ProductBlogPanel.tsx'), /filtered\.length === 0[\s\S]*?No matching posts\./,
  'Blog no-results feedback must remain factual rather than reporting a failed request');
assert.match(read('src/components/NanoClimateLive.tsx'), /searchStatus === 'no-results'[^\n]*0 results/,
  'Place search must keep no-results distinct from service unavailability');
assert.match(read('src/components/NanoClimateLive.tsx'), /searchStatus === 'unavailable'[^\n]*publicActionText\( 'blocked' \)/,
  'Unavailable search must use the shared blocked notice');
assert.doesNotMatch(read('src/components/NanoClimateLive.tsx'), /className="vl-live-route-unavailable"|const checkRoute =/,
  'Retired route tool must not render or make requests');


const customerPayments = loadTypeScript('src/lib/orderStatusLabels.ts', name => {
  throw Error('Unexpected payment-label import: ' + name);
}).PAYMENT_STATUS_LABEL;
assert.deepEqual(
  Object.keys(customerPayments).sort(),
  ['authorized', 'captured', 'created', 'disputed', 'failed', 'pending', 'refunded'],
  'Every payment outcome must still have a visible, truthful label',
);
for (const [state, oldText] of Object.entries({
  captured: 'Paid',
  pending: 'Payment confirming',
  failed: 'Not paid',
  refunded: 'Refunded',
  disputed: 'Under review',
})) {
  assert.notEqual(customerPayments[state], oldText,
    'Retired payment state copy must not return: ' + state);
}
assert.equal(new Set(Object.values(customerPayments)).size, Object.keys(customerPayments).length,
  'Paid, unpaid, pending, refund and dispute states must stay distinguishable');
const refusalSource = read('src/lib/serviceRequests.ts');
assert.equal((refusalSource.match(/SERVICE_[A-Z_]+: publicActionText\(/g) || []).length, 11,
  'Every public service refusal should use the shared action vocabulary');


const cartFeedback = read('src/components/cart/CartPage.tsx');
assert.match(cartFeedback, /railTerminalRef\.current = true;\s+setRailTerminal\( true \);\s+setNotice\( \{ kind: 'error', message: publicActionText\( 'blocked' \) \} \)/,
  'Unknown payment outcomes must disarm checkout before showing a generic notice');
assert.match(cartFeedback, /quoteSignInRequired && \(/,
  'Retiring old sign-in copy must preserve a sign-in action');
const statusScreen = read('src/pages/checkout/status.tsx');
assert.match(statusScreen, /const payable = state === 'RETRY_ALLOWED' && resumeAvailable && !!receipt;/,
  'A payable action may exist only for a server-confirmed RETRY_ALLOWED state, never while finalizing or verifying');
assert.match(statusScreen, /usePaymentVerification/, 'Payment status must verify automatically');

// Fail closed if any retired mock or synthetic catalog data is reintroduced into live pages.
for (const [path, forbidden] of [
  ['src/components/ElsewhereTravelAssistant.tsx', /demoResponse\s*\(|eta-demo-checkout/],
  ['src/components/workspace/whatsapp/templates.tsx', /totalTemplatesSent: templates\.length \* 50/],
  ['src/components/workspace/channels/RcsSend.tsx', /FALLBACK_TEMPLATE_OPTIONS|useState\( 'test16' \)/],
  ['src/config/services.ts', /TEST_SERVICE_CHOICES/],
  ['src/config/contribution.ts', /TEST_CONTRIBUTION_CHOICES/],
  ['src/content/catalogSnapshot.ts', /TEST_PRODUCTS|synthetic-test-catalog/],
]) {
  assert.doesNotMatch(read(path), forbidden, 'Production mock data must not be restored: ' + path);
}
assert.match(read('src/components/ElsewhereTravelAssistant.tsx'),
  /Live travel search is unavailable/, 'Travel search must refuse invented provider results');
assert.match(read('src/components/workspace/channels/RcsSend.tsx'),
  /Select a confirmed RCS template before sending/, 'RCS must refuse an unverified template');

console.log('Action UI gate passed: imports, Orders targets, six public notices, retired copy, payment guardrails.');

// V6 compact actions must preserve the approved minimum touch target.
const v6ActionCss = read('src/styles/public-button-theme.css');
assert.match(v6ActionCss, /\[data-wc-action-size="sm"\]:not\(\[data-wc-action="icon"\]\)\s*\{[^}]*min-block-size:44px!important/);
assert.match(v6ActionCss, /\[data-wc-action="icon"\]\[data-wc-action-size="sm"\]\s*\{[^}]*min-inline-size:44px!important[^}]*min-block-size:44px!important/);

assert.doesNotMatch(orders, /<PolicyDetails\b/, 'Orders must not duplicate the shared disclosure');
assert.equal(vaultPolicies.publicPolicyDetailsForRoute('/orders'), vaultPolicies.ORDERS_POLICY_DETAILS, 'Orders uses canonical policy copy');
assert.match(read('src/components/CheckoutAction.tsx'), /<Button variant="primary" className="checkout-action"[\s\S]*loading=\{ busy \}/, 'Checkout uses shared V6 action');
assert.doesNotMatch(read('src/components/CheckoutAction.tsx'), /checkout-action-icon/, 'No legacy leading checkout glyph');
assert.doesNotMatch(read('src/pages/checkout/status.tsx'), /@keyframes co-spin/, 'Checkout uses shared progress');

// Shared foundations must own all known public audit surfaces, not just their CSS.
const contact = read('src/components/ContactLocation.tsx');
assert.match(contact, /<ContextualFeedback kind="processing" title="Loading map…" \/>/, 'Map loading uses shared feedback');
assert.match(contact, /<ContextualFeedback kind="info" title="Map could not load\. Trying the basic map\." \/>/, 'Map fallback uses shared feedback with the original message');
const greenFields = read('src/components/mattercount/FormFields.tsx');
assert.equal((greenFields.match(/<ActionDisclosure className="gl-help" summary="Why do we need this\?" size="sm">/g)||[]).length, 2, 'Green Ledger help uses compact shared disclosure');
for (const path of ['src/components/mattercount/FormFields.tsx','src/components/public/AppointmentPlanner.tsx','src/components/orders/WebsiteNonpaymentJourney.tsx']) {
  assert.match(read(path), /<(Checkbox|ConsentField)\b/, 'Shared native checkbox: '+path);
}
const actionTypeCss = read('src/styles/public-button-theme.css');
assert.match(actionTypeCss, /--wc-action-type:var\(--public-cta-font-size\)/, 'Default action typography inherits the public role token');
assert.match(actionTypeCss, /--wc-action-type:var\(--public-mobile-cta-font-size\)/, 'Mobile actions inherit the responsive role token');
// Added-wording audit (docs/audit/2026-12-added-wording-audit.md): migrated surfaces keep original
// messages; shared feedback adds glyph and state only.
for (const [file, banned] of [
  ['src/components/ui/ContextualFeedback.tsx', /Saved successfully|Processing request|Retry request|Action required|Copy order number|Dismiss action feedback|'Copy failed'/],
  ['src/components/orders/OrdersPage.tsx', /Search loaded orders|loaded orders/],
  ['src/components/ContactLocation.tsx', /Interactive map unavailable|You can retry the interactive map/],
  ['src/components/BlogIndexView.tsx', /subtitle=/],
  ['src/hooks/useContextualFeedback.ts', /Request sent|Verification pending|Correction required/],
  ['src/hooks/useInlineNotice.tsx', /Check and retry|Action required/],
]) assert.doesNotMatch(read(file), banned, 'Added wording must stay removed: ' + file);

// Shared foundation components (docs/design/foundation/component-inventory.md). Each one adds no
// visible copy of its own and every listed owner renders it instead of a local copy.
const uiIndex = read('src/components/ui/index.ts');
const locationField = read('src/components/ui/SearchableLocationField.tsx');
assert.match(uiIndex, /export \{ default as SearchableLocationField \} from '\.\/SearchableLocationField'/, 'SearchableLocationField is exported from ui');
assert.match(locationField, /role="combobox"/, 'Location search is a combobox');
assert.match(locationField, /aria-controls=\{ expanded \? listId : undefined \}/, 'aria-controls only while the list is shown');
assert.match(locationField, /role="listbox"/, 'Suggestions are a listbox');
assert.match(locationField, /<PublicSearchLabel>\{ label \}<\/PublicSearchLabel>/, 'Integrated label');
assert.match(locationField, /<PublicSearchAccessories /, 'Shared clear and voice accessories');
assert.doesNotMatch(locationField, /<style jsx/, 'Location field styles live in form-controls.css, not a scoped block');
assert.match(read('src/styles/form-controls.css'), /:where\(\.ui-location-panel\)/, 'Location field base styles are global and zero-specificity');
const climateLive = read('src/components/NanoClimateLive.tsx');
assert.equal((climateLive.match(/<SearchableLocationField\b/g) || []).length, 0, 'World time From and To fields are retired; Nano Climate has one location search');
assert.doesNotMatch(climateLive, /className="vl-live-utility-results"/, 'No local copy of the location suggestion list');
const sharedSwitchSource = read('src/components/ui/Switch.tsx');
assert.match(uiIndex, /export \{ default as Switch \} from '\.\/Switch'/, 'Switch is the ui implementation, not a re-export');
assert.match(sharedSwitchSource, /role="switch" aria-checked=\{ checked \}/, 'Switch semantics');
for (const file of ['src/components/PublicSelectionControls.tsx', 'src/components/workspace/pay/VaultWorkbench.tsx']) {
  assert.doesNotMatch(read(file), /role="switch"/, 'No local switch implementation: ' + file);
}
const policyTable = read('src/components/ui/PolicyTable.tsx');
assert.match(uiIndex, /export \{ default as PolicyTable \} from '\.\/PolicyTable'/, 'PolicyTable is exported from ui');
assert.match(policyTable, /@media\(max-width:767px\)\{\.wc-policy-table,[^}]*display:block/, 'Policy rows stack on phones');
assert.match(policyTable, /font-size:var\(--public-body-size\)/, 'Policy rows keep Home body typography');
assert.match(read('src/components/public/PolicyDetails.tsx'), /<PolicyTable\b/, 'PolicyDetails uses the shared PolicyTable');
assert.doesNotMatch(read('src/components/public/PolicyDetails.tsx'), /<table\b/, 'No local policy table markup');
for (const file of ['src/components/public/ClosingBand.tsx', 'src/components/orders/CustomerAccountActions.tsx']) {
  const source = read(file);
  assert.match(source, /<ActionLink\b/, 'Links use the shared ActionLink: ' + file);
  assert.doesNotMatch(source, /<a\s[^>]*data-wc-action=/, 'No local V6 anchor: ' + file);
}

// Consolidation: known ordinary V6 consumers must use the real component, not a local native copy.
for (const file of ["src/components/mattercount/CbamPack.tsx","src/components/mattercount/EnergyCalculator.tsx","src/components/mattercount/PermitTracker.tsx","src/components/mattercount/Scope12Inventory.tsx","src/pages/auth.tsx","src/pages/orders/request.tsx","src/components/cart/CheckoutDue.tsx","src/components/orders/OrderInvoiceChooser.tsx","src/components/orders/SubmitRequestForm.tsx","src/components/orders/OrderServiceForm.tsx"]) {
  const source = read(file);
  assert.match(source, /<Button\b/, 'Shared ordinary actions: '+file);
  assert.doesNotMatch(source, /<button(?=\s)(?:(?!<\/button>)[\s\S])*?data-wc-action="(?:primary|secondary|quiet|danger)"\s+data-wc-action-arrow=""/, 'No ordinary local V6 action: '+file);
}
assert.match(read('src/components/PillButton.tsx'), /<Button variant="primary"/, 'Legacy pill adapter delegates operations');
assert.match(read('src/components/PillButton.tsx'), /<ActionLink variant="primary"/, 'Legacy pill adapter delegates navigation');

// Checkout retains the native button ref and payment eligibility guards when adopting V6.
assert.match(read('src/components/ui/Button.tsx'), /React\.forwardRef<HTMLButtonElement, ButtonProps>/, 'Shared Button forwards native focus ref');
assert.match(read('src/components/cart/CartPage.tsx'), /<Button\s+className="cart-auth-action cart-auth-primary cart-pay-website" variant="primary"\s+ref=\{ checkoutButton \}/, 'Cart checkout shares Button and preserves focus target');
assert.match(read('src/components/cart/CartPage.tsx'), /<IconButton\s+className="cart-remove"\s+icon="delete"\s+variant="danger"/, 'Cart remove uses the shared neutral destructive icon');

// Copy buttons keep their original label; state is a glyph, never swapped wording.
for (const file of [
  'src/components/ContactCardBubble.tsx',
  'src/components/PublicShare.tsx',
  'src/components/security/TotpSetup.tsx',
  'src/components/workspace/messaging/Links.tsx',
  'src/components/workspace/whatsapp/calling.tsx',
  'src/components/workspace/whatsapp/groups.tsx',
  'src/components/workspace/pay/PayFlow.tsx',
]) {
  const source = read(file);
  assert.doesNotMatch(source, /'Done\.'|"Done\."/, 'No added "Done." copy wording: ' + file);
  assert.doesNotMatch(source, /Couldn't complete\. Try again\./, 'No added failure copy wording: ' + file);
}
for (const file of [
  'src/components/ContactCardBubble.tsx',
  'src/components/security/TotpSetup.tsx',
  'src/components/workspace/whatsapp/calling.tsx',
  'src/components/workspace/whatsapp/groups.tsx',
]) {
  assert.match(read(file), /status=\{[^}]*'done'/, 'Copy button shows state with the shared glyph: ' + file);
  assert.match(read(file), /<CopyAnnouncer\b/, 'Copy result is announced: ' + file);
}

// Reconfirmed references 1–5: one shared action, feedback and selection foundation.
const sharedActionGlyph = read('src/components/ui/ActionGlyph.tsx');
const sharedActionIcons = read('src/components/ui/IconButton.tsx');
const selectionCss = read('src/styles/form-controls.css');
for(const token of ['--public-selection-group-radius: 10px;', '--public-selection-segment-radius: 8px;', '--public-selection-checkbox-radius: 6px;', '--public-switch-track-width: 50px;', '--public-switch-track-height: 28px;', '--public-switch-thumb-size: 22px;', '--public-feedback-radius: 10px;']) assert.ok(has(tokens,token),'Approved reference token '+token);
assert.ok(has(sharedActionGlyph,'data-wc-action-progress=""') && has(sharedActionGlyph,'<circle cx="12" cy="12" r="9" />'),'Processing arc has its own track');
assert.ok(has(sharedActionIcons,"import { Icons } from './Button';") && has(sharedActionIcons,"const EditIcon = sharedIcon('edit');"),'Labelled and standalone actions share glyphs');
assert.ok(has(v6ActionCss,'.tabs[data-wc-tabs] > .tab-btn.active, .layout .main-content .tabs[data-wc-tabs] > .tab-btn.active,\n[data-public-choice-group="segments"] > [data-public-choice="segment"]:is([aria-current="page"],[aria-pressed="true"]) { background:var(--public-brand-lime,#d1f470)!important; border-radius:var(--public-selection-segment-radius)!important; font-weight:700!important; box-shadow:none!important; }'),'Selected segments keep their approved corners and fill above legacy Workspace button rules');
assert.ok(has(selectionCss,'border-radius: var(--public-selection-checkbox-radius) !important;') && has(selectionCss,'background-image: var(--control-dot) !important;\n  background-size: 24px !important;'),'Approved checkbox corner and radio dot');
assert.ok(has(css,'border-radius:var(--public-feedback-radius);') && has(css,'color:var(--public-field-placeholder-ink);'),'Reference feedback geometry and subtitle ink');
