import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { wsPaymentHandoff, wsPaymentItemLocation } from '../src/lib/wsPaymentHandoff.ts';
import { getWsRouteAccess } from '../src/lib/wsStaffAccess.ts';
import { wsFlightSubmissionPath, recordPath, recordKey, rawRecordId } from '../src/lib/recordIdentity.ts';

const routes = readdirSync('src/pages/ws', {recursive: true})
  .filter(file => file.endsWith('.tsx'))
  .map(file => '/ws/' + file.replace(/\.tsx$/, '').replace(/(^|\/)index$/, ''))
  .map(path => path.replace(/\/$/, ''));

for (const role of ['Admin', 'Operator', 'Viewer', 'Partner', 'unknown', '']) {
  test('WS mount policy for ' + (role || 'missing role'), () => {
    for (const path of routes) {
      assert.equal(getWsRouteAccess(role, true, path), 'loading');
      const account = path === '/ws/account';
      const expected = !role || role === 'unknown' ? 'denied' :
        role === 'Partner' ? (account ? 'partner' : 'partner-redirect') : 'staff';
      assert.equal(getWsRouteAccess(role, false, path), expected, path);
    }
  });
}

test('PWA launch and identity', () => {
  const manifest = JSON.parse(readFileSync('public/manifest-workspace.json'));
  assert.equal(manifest.id, '/workspace/');
  assert.equal(manifest.start_url, '/ws/');
  assert.equal(manifest.scope, '/');
});

test('staff record isolation and encoded identity', () => {
  const id = 'A+B #/42?x=1&name=न';
  for (const type of ['contact', 'message', 'order', 'invoice', 'service', 'link']) {
    assert.equal(recordPath(type, id, 'customer'), null);
    assert.equal(recordPath(type, id, 'public'), null);
    assert.equal(rawRecordId(type, type + '-' + id), id);
    assert.equal(recordKey(type, id), type + ':' + id);
    const url = new URL(recordPath(type, id, 'staff'), 'https://example.invalid');
    if (type === 'message') {
      assert.equal(url.pathname, '/ws/inbox');
      assert.equal(url.searchParams.get('contactId'), id);
    } else if (type !== 'link') assert.equal(url.searchParams.get('contactId') ?? url.searchParams.get('contact') ?? url.searchParams.get('search'), id);
    assert.equal(url.hash, '');
  }
});

if (process.argv.includes('--export')) test('all WS pages exported and excluded from sitemap', () => {
  const sitemap = readFileSync('out/sitemap.xml', 'utf8');
  for (const path of routes) {
    const html = readFileSync('out' + path + '/index.html', 'utf8');
    assert.match(html, /name="robots" content="noindex/);
    assert.ok(html.includes('"page":"' + path + '"'), path);
    assert.ok(!sitemap.includes('.digital' + path + '/<'), path);
  }
});

test('retired URLs have no source page and every capability has a WS destination', () => {
  const map = JSON.parse(readFileSync('config/retired-workspace.json', 'utf8'));
  assert.equal(Object.keys(map).length, 20);
  assert.ok(!existsSync('src/pages/workspace'));
  for (const target of Object.values(map)) assert.ok(routes.includes(target), target);
  for (const name of ['vault', 'payments', 'collect', 'service', 'communications']) {
    assert.equal(map['/workspace/' + name], '/ws/operations/' + name);
  }
  if (process.argv.includes('--export')) {
    assert.ok(existsSync('out/404.html'));
    assert.ok(!existsSync('out/workspace'));
    assert.ok(!existsSync('out/workspace.html'));
  }
});

test('full panels preserve Admin gates and the retired namespace cannot open the native app', () => {
  const read = path => readFileSync(path, 'utf8');
  for (const name of ['platform', 'automation', 'content']) {
    const page = read('src/pages/ws/operations/' + name + '.tsx');
    assert.ok(page.includes('canAccessWsPlatform(role, loading) ? <Panel'), name);
  }
  const payment = read('src/panels/workspace/payments/index.tsx');
  assert.ok(payment.includes("showGst ? 'gst' : legacy === 'timing' ? 'timing'"));
  assert.ok(payment.includes('if (!canAccessWsCollectView(role, loading, view))'));
  const service = read('src/panels/workspace/service/index.tsx');
  assert.ok(service.includes('restricted && !canAccessWsRequestTools(role, loading)'));
  const apple = JSON.parse(read('public/.well-known/apple-app-site-association'));
  for (const app of apple.applinks.details) assert.ok(!app.paths.includes('/workspace/*'));
  assert.ok(!read('src/pages/_app.tsx').includes('import( \'../components/WorkspaceShell\' )'));
});


test('payment console stays reachable and explicit create shortcuts keep record context', () => {
  for (const query of [{}, {view:'ledger'}, {view:'timing'}, {view:'vault', panel:'gst'},
    {view:'collect', panel:'framework'}, {view:'vault', tab:'ledger'}, {view:'collect', item:'fixed-03'},
    {view:['vault','collect']}]) assert.equal(wsPaymentHandoff(query, '#draft'), null);
  for (const view of ['vault','collect']) {
    const context = {contactId:'a+b', tag:['one','two']};
    assert.deepEqual(wsPaymentHandoff({...context, view, tab:'create', item:view==='vault'?'fixed-27':undefined}, '#draft'),
      {pathname:'/ws/operations/'+view, query:context, hash:'#draft'});
  }
});

test('operation content leaves the main landmark to WsShell', () => {
  for (const file of ['components/workspace/pay/VaultWorkspace','components/workspace/pay/CollectWorkbench',
    'panels/workspace/communications/index']) assert.doesNotMatch(readFileSync('src/'+file+'.tsx','utf8'), /<main\b/);
});

test('Settings links every migrated operation and styles the rendered anchors', () => {
  const settings = readFileSync('src/pages/ws/settings/index.tsx', 'utf8');
  const operations = routes.filter(path => path.startsWith('/ws/operations/'));
  assert.equal(operations.length, 18);
  for (const path of operations) assert.ok(settings.includes('href="' + path + '"'), path);
  assert.match(settings, /:global\(a\.ws-settings-card\)\s*\{[^}]*min-height:\s*44px/);
  assert.match(settings, /:global\(a\.ws-settings-card:focus-visible\)/);
});

test('Payments return navigation does not invoke Collect and Vault timing links respect role policy', () => {
  const page = readFileSync('src/panels/workspace/payments/index.tsx', 'utf8');
  const framework = readFileSync('src/components/workspace/pay/PaymentFramework.tsx', 'utf8');
  const workspace = page.split('>Workspace</Link>')[0].split('<Link').pop();
  assert.ok(workspace.includes('pathname:router.pathname') && workspace.includes('router.query.item'));
  assert.doesNotMatch(workspace, /view:\s*['"]collect['"]/);
  assert.match(framework, /section === 'vault' && canAccessWsCollectView\(role, roleLoading, 'timing'\) && <Link href=\{timingHref\}/);
});

import { paymentCustomerId } from '../src/lib/wsContactRoute.ts';
test('payment bookmarks require an unambiguous contact ID', () => {
  assert.equal(paymentCustomerId({}), undefined);
  for (const key of ['customer', 'contactId']) {
    assert.equal(paymentCustomerId({[key]:'c+123'}), 'c+123');
    for (const value of ['', ['a','b'], '../a', 'a b']) assert.equal(paymentCustomerId({[key]:value}), null);
  }
  assert.equal(paymentCustomerId({customer:'A',contactId:'B'}), null);
  assert.equal(paymentCustomerId({customer:'A',contactId:'A'}), 'A');
});

test('both inboxes keep flight submission identity in the WS response viewer', () => {
  const submission = 'flight+A & B/42#ref';
  const url = new URL(wsFlightSubmissionPath(submission), 'https://example.invalid');
  assert.equal(url.pathname, '/ws/operations/communications');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    view:'manage', section:'whatsapp', tool:'flow-responses', flow:'F009', submission
  });
  const viewer = readFileSync('src/panels/workspace/communications/index.tsx', 'utf8');
  assert.ok(viewer.includes("case 'whatsapp': return renderWhatsApp()"));
  assert.ok(viewer.includes("case 'flow-responses': return <FlowsPanel"));
  for (const path of ['src/components/ws/inbox/InboxView.tsx','src/panels/workspace/engage/inbox/index.tsx']) {
    const source = readFileSync(path, 'utf8');
    assert.ok(source.includes("wsFlightSubmissionPath( m.flowSubmissionId )"), path);
    assert.ok(!source.includes("'/workspace/communications?"), path);
  }
});

import {isRetiredDestination, retiredDestinations} from './retired_destinations.mjs';

test('retirement is exact for public pages and covers the complete former staff namespace', () => {
  for (const path of retiredDestinations) assert.ok(isRetiredDestination(path + '/?tag=x#old'));
  assert.ok(isRetiredDestination('https://wecare.digital/workspace/anything/'));
  for (const path of ['/workspace/new/unlisted.html', '/%77orkspace/new/index.html',
                      '/shop/file-assist.html?old=1', '/relay%2Dos/index.html', '/growth.html']) {
    assert.ok(isRetiredDestination(path), path);
  }
  for (const path of ['https://example.org/workspace/', '/growth%ZZ/', '/ws/', '/vault/', '/shop/', '/niji-setu/khata/', '/niji-setu/parichay/',
                      '/elsewhere/flight/', '/bharat-search/ip/', '/hilos/', '/growth-plan/']) {
    assert.ok(!isRetiredDestination(path), path);
  }
});

if (process.argv.includes('--export')) test('no retired export, sitemap entry or page link', () => {
  for (const path of retiredDestinations) {
    for (const suffix of ['/index.html', '.html']) assert.ok(!existsSync('out' + path + suffix), path);
  }
  const urls = readFileSync('out/sitemap.xml','utf8').matchAll(/<loc>([^<]+)<\/loc>/g);
  for (const [, url] of urls) assert.ok(!isRetiredDestination(url), url);
  for (const file of readdirSync('out', {recursive:true}).filter(name => name.endsWith('.html'))) {
    const base = new URL(file, 'https://wecare.digital/');
    assert.ok(!isRetiredDestination(base), 'retired export: ' + file);
    const html = readFileSync('out/' + file, 'utf8');
    for (const [,link] of html.matchAll(/\s(?:href|src|action)\s*=\s*["']([^"']+)["']/gi)) {
      assert.ok(!isRetiredDestination(link, base), file + ' links to ' + link);
    }
  }
});

test('current route and product inventories match active templates and registrations', () => {
  const load = path => JSON.parse(readFileSync(path,'utf8'));
  const inventory = load('docs/continuity/PAGE-INVENTORY.json');
  const pages = load('config/public-pages.json').pages;
  const products = load('docs/continuity/PRODUCT-STATUS.json').publicPages;
  const list = rows => rows.map(({path}) => path.replace(/\/+$/, '') || '/').sort();
  assert.deepEqual(list(inventory.publicRegistration), list(pages));
  assert.deepEqual(list(products), list(pages));
  for (const {path} of pages) assert.ok(!isRetiredDestination(path), path);
  const files = readdirSync('src/pages',{recursive:true})
    .filter(name => name.endsWith('.tsx') && !name.startsWith('_'))
    .map(name => 'src/pages/' + name.replaceAll('\\', '/')).sort();
  assert.deepEqual(inventory.routeTemplates.map(row => row.source).sort(), files);
  for (const {route,source} of inventory.routeTemplates) {
    assert.ok(!isRetiredDestination(route), route);
    assert.equal(route, source.slice('src/pages'.length,-4).replace(/\/index$/, '') || '/');
  }
});

test('staff search leads to live Settings MFA and excludes retired destinations', async () => {
  const {getAllNavItems} = await import('../src/config/navigation.ts');
  const entries = getAllNavItems();
  for (const {path} of entries) assert.ok(!isRetiredDestination(path), path);
  const mfa = entries.filter(entry => entry.label === 'Sign-in & MFA');
  assert.equal(mfa.length, 1);
  assert.equal(mfa[0].path, '/ws/settings/#ws-settings-mfa-title');
  const settings = readFileSync('src/pages/ws/settings/index.tsx', 'utf8');
  assert.ok(settings.includes('id="ws-settings-mfa-title"') && settings.includes('<TotpSetup />'));
});

test('changing a payment item retains exact recipient, repeated filters and fragment', () => {
  const query = {view:'vault', tab:'display', item:'fixed-27', contactId:'a+b', tag:['a','b']};
  const target = wsPaymentItemLocation(query, 'fixed-03', '#draft');
  assert.deepEqual(target, {pathname:'/ws/operations/payments',
    query:{...query, view:'collect', tab:'create', item:'fixed-03'}, hash:'#draft'});
  assert.equal(wsPaymentHandoff(target.query, target.hash), null);
  assert.equal(paymentCustomerId(wsPaymentItemLocation({customer:['A','B']}, 'fixed-03', '').query), null);
});
