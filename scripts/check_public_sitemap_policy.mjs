import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ORIGIN, isPublicRoute, isIndexableHtml } from './public-sitemap-policy.mjs';
const registered = new Set(['/', '/contact', '/orders', '/shop', '/blog', '/udyam-bids', '/get-kosh', '/workspace', '/ws', '/checkout', '/orders/request']);
let count = 0;
for (const route of ['/', '/contact', '/orders', '/shop', '/blog', '/udyam-bids', '/get-kosh', '/post/current-article', '/blog/topic/gastronomy', '/shop/current-product']) { assert.ok(isPublicRoute(route, registered), route); count++; }
for (const route of ['/unregistered', '/workspace', '/workspace/settings', '/ws', '/ws/request', '/api/test', '/auth', '/checkout', '/vault', '/get/file', '/r/code', '/404', '/orders/request', '/post/article/extra', '/blog/page/1', '/blog/page/2', '/blog/topic/gastronomy/page/0', '/blog/topic/gastronomy/page/10', '/shop/page/2', '/shop/page/01', '/shop/item/extra']) { assert.equal(isPublicRoute(route, registered), false, route); count++; }
const link = href => `<link href="${href}" rel="canonical">`;
const html = markup => `<html><head>${markup}</head><body>Example</body></html>`;
const current = link(ORIGIN + '/contact/');
for (const [markup, route] of [[current, '/contact'], [link(ORIGIN + '/'), '/'], [current + '<meta content="index, follow" name="robots">', '/contact']]) { assert.ok(isIndexableHtml(html(markup), route)); count++; }
for (const markup of ['', link('https://www.wecare.digital/contact/'), link('https://example.com/contact/'), link('/contact/'), link(ORIGIN + '/contact'), link(ORIGIN + '/contact/?source=old'), link(ORIGIN + '/other/'), current + current, current + '<meta content="noindex, follow" name="robots">', current + "<meta name='googlebot' content='none'>", current + '<meta name="bingbot" content="noindex">', current + '<meta content="0;url=/" http-equiv="refresh">', '<!--' + current + '-->', '<script>const fake = ' + JSON.stringify(current) + ';</script>']) { assert.equal(isIndexableHtml(html(markup), '/contact'), false, markup); count++; }
console.log(`Public sitemap policy: ${count} fixtures passed.`);

// One default crawler group prevents a named agent bypassing private namespaces.
const rules=readFileSync(new URL('../public/robots.txt',import.meta.url),'utf8').split(/\r?\n/).map(line=>line.trim()).filter(line=>line&&!line.startsWith('#'));
assert.deepEqual(rules,['User-agent: *','Allow: /','Disallow: /api/','Allow: /api/catalog-media/','Disallow: /ws/','Disallow: /workspace/','Sitemap: https://wecare.digital/sitemap.xml']);
console.log('Current robots policy: one default group and public sitemap only.');
