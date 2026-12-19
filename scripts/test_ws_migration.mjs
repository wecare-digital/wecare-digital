import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { getWsRouteAccess } from '../src/lib/wsStaffAccess.ts';
import { recordPath, recordKey, rawRecordId } from '../src/lib/recordIdentity.ts';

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
    if (type !== 'link') assert.equal(url.searchParams.get('contactId') ?? url.searchParams.get('contact') ?? url.searchParams.get('search'), id);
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
