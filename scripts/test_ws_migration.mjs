import { wsOperationHref } from '../src/lib/wsOperationHref.ts';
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
    if (type !== 'link') assert.equal(url.searchParams.get('contact') ?? url.searchParams.get('search'), id);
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

test('operation links preserve raw record parameters and fragments only on reviewed routes', () => {
  const suffix = '?search=A%2BB%20%23&tag=a&tag=b#invoice';
  const source = '/ws/operations/service';
  for (const key of ['commerce', 'service', 'payments', 'communications', 'engage/channels']) {
    const dest = '/ws/operations/' + key.replace('/', '-');
    assert.ok(routes.includes(dest));
    const link = '/workspace/' + key + '/' + suffix;
    assert.equal(wsOperationHref(source, link), dest + suffix);
    assert.equal(wsOperationHref('/workspace/service', link), link);
  }
  for (const url of ['/workspace/payments/other', '/workspace/access', '/workspace/payments-old', 'https://example.invalid/workspace/service']) {
    assert.equal(wsOperationHref(source, url), url);
  }
});
