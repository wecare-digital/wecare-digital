// Route registration and regression guard: the calculator is registered everywhere a public route
// must be, and the entries for the existing Green Ledger and Nano Climate pages are untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const ROUTE = '/atmos/green-ledger/energy-calculator';
const read = (p: string): string => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('calculator route is in the _app.tsx allowlist, the page generator, the sitemap and public-pages.json', () => {
  assert.ok(read('src/pages/_app.tsx').includes(`'${ROUTE}': {`));
  assert.ok(read('scripts/generate-public-pages.js').includes(`path: '${ROUTE}'`));
  assert.ok(read('scripts/generate-sitemap.js').includes(`'${ROUTE}',`));
  const catalog = JSON.parse(read('config/public-pages.json')) as { pages: { path: string; group: string }[] };
  const entry = catalog.pages.find((p) => p.path === ROUTE);
  assert.ok(entry, 'missing from config/public-pages.json');
  assert.equal(entry.group, 'platform');
  assert.ok(existsSync(new URL('../../src/pages/atmos/green-ledger/energy-calculator.tsx', import.meta.url)));
});

test('existing public routes stay registered', () => {
  const app = read('src/pages/_app.tsx');
  const sitemap = read('scripts/generate-sitemap.js');
  const catalog = JSON.parse(read('config/public-pages.json')) as { pages: { path: string }[] };
  for (const route of ['/atmos/green-ledger', '/atmos/nano-climate', '/relay-os', '/contact', '/shop']) {
    assert.ok(catalog.pages.some((p) => p.path === route), `${route} missing from config/public-pages.json`);
  }
  for (const route of ['/atmos/green-ledger', '/atmos/nano-climate', '/relay-os', '/contact']) {
    assert.ok(app.includes(`'${route}': {`), `${route} missing from _app.tsx`);
    assert.ok(sitemap.includes(`'${route}',`), `${route} missing from the sitemap list`);
  }
});

test('the route is registered once per file', () => {
  for (const file of ['src/pages/_app.tsx', 'scripts/generate-public-pages.js', 'scripts/generate-sitemap.js', 'src/content/breadcrumbTrails.ts']) {
    assert.equal(read(file).split(`'${ROUTE}'`).length - 1, 1, file);
  }
});

const CBAM_ROUTE = '/atmos/green-ledger/cbam-supplier-pack';

test('CBAM supplier pack route is registered in every public route file, once', () => {
  assert.ok(read('src/pages/_app.tsx').includes(`'${CBAM_ROUTE}': {`));
  assert.ok(read('scripts/generate-public-pages.js').includes(`path: '${CBAM_ROUTE}'`));
  assert.ok(read('scripts/generate-sitemap.js').includes(`'${CBAM_ROUTE}',`));
  const catalog = JSON.parse(read('config/public-pages.json')) as { pages: { path: string; group: string }[] };
  assert.equal(catalog.pages.find((p) => p.path === CBAM_ROUTE)?.group, 'platform');
  assert.ok(existsSync(new URL('../../src/pages/atmos/green-ledger/cbam-supplier-pack.tsx', import.meta.url)));
  for (const file of ['src/pages/_app.tsx', 'scripts/generate-public-pages.js', 'scripts/generate-sitemap.js', 'src/content/breadcrumbTrails.ts']) {
    assert.equal(read(file).split(`'${CBAM_ROUTE}'`).length - 1, 1, file);
  }
});
