#!/usr/bin/env node
/**
 * Cookie-consent contracts. Static checks always run; when a built export exists (out/), the inline
 * tracker scripts of the real exported HTML are executed in a fake browser to prove the behaviour:
 *   fresh visitor        Consent Mode defaults denied, no update, Meta and OpenAI pixels never load
 *   returning, all       update granted on load, both pixels load once
 *   returning, rejected  update denied, no pixel
 *   later grant          pixels load exactly once, even if the grant is signalled twice
 * Usage: node scripts/check_consent_contracts.cjs [exportDir]
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

const doc = read('src/pages/_document.tsx');
const lib = read('src/lib/consent.ts');
const banner = read('src/components/CookieConsent.tsx');
const app = read('src/pages/_app.tsx');

// Static: gating, ordering, single install.
assert.match(lib, /UNTRACKED_ROUTE_PREFIXES = \[ '\/workspace', '\/ws', '\/auth', '\/vault' \]/, 'untracked route list keeps workspace, ws, auth, vault');
assert.match(doc, /isUntrackedRoute \} from '\.\.\/lib\/consent'/, '_document uses the shared untracked-route list');
assert.match(doc, /const pixelBootstrap = `\nwcAds\(function\(\)\{/, 'Meta Pixel snippet runs inside wcAds (advertising consent)');
assert.match(doc, /const openaiPixelBootstrap = `[\s\S]*?wcAds\(function\(\)\{/, 'OpenAI pixel snippet runs inside wcAds (advertising consent)');
assert.equal((doc.match(/fbq\('init'/g) || []).length, 1, 'one Meta init');
assert.equal((doc.match(/oaiq\("init"/g) || []).length, 1, 'one OpenAI init');
assert.ok(doc.indexOf('__html: consentCore') < doc.indexOf('__html: consentBootstrap'), 'consent core precedes Consent Mode defaults');
assert.ok(doc.indexOf('__html: consentBootstrap') < doc.indexOf('__html: gtmLoader'), 'Consent Mode defaults precede the GTM loader');
assert.ok(doc.indexOf('__html: gtmLoader') < doc.indexOf('__html: pixelBootstrap'), 'GTM precedes the Meta pixel');
assert.doesNotMatch(doc, /facebook\.com\/tr\?id=/, 'no <noscript> Meta image: nothing may load without consent');
assert.doesNotMatch(doc, /ns\.html\?id=/, 'no <noscript> GTM iframe: no Consent Mode default without JavaScript');
assert.match(doc, /ad_storage: '\$\{CONSENT_DEFAULT\}'[\s\S]*?analytics_storage: '\$\{CONSENT_DEFAULT\}'/, 'defaults cover all signals');
assert.match(lib, /ad_storage[\s\S]*ad_user_data[\s\S]*ad_personalization[\s\S]*analytics_storage|analytics_storage[\s\S]*ad_storage[\s\S]*ad_user_data[\s\S]*ad_personalization/, 'update maps all four Consent Mode v2 signals');
assert.match(lib, /fbq\( 'consent', 'revoke' \)/, 'Meta consent revoke');
assert.match(lib, /oaiq\( 'consent', false \)/, 'OpenAI consent revoke');
assert.match(banner, /import Button from '\.\/ui\/Button'/, 'banner reuses the shared Button');
assert.match(banner, /Accept all/); assert.match(banner, /Reject non-essential/); assert.match(banner, /Preferences/);
assert.match(banner, /role="dialog"[\s\S]*aria-modal="false"[\s\S]*aria-labelledby/, 'non-modal labelled dialog');
assert.match(banner, /isUntrackedRoute\( router\.pathname \)/, 'banner never shows on staff or sign-in routes');
assert.match(banner, /position:fixed/, 'banner is an overlay: no layout shift');
assert.match(app, /<CookieConsent \/>/, '_app mounts the banner');
assert.match(read('src/pages/privacy.tsx'), /CONSENT_OPEN_EVENT[\s\S]*Cookie settings/, 'privacy page re-opens the banner');
assert.doesNotMatch(read('src/components/Footer.tsx'), /[Cc]ookie|consent/, 'footer stays minimal on owner instruction');
assert.doesNotMatch(read('src/components/CookieConsent.tsx'), /fetch\(|sendBeacon|XMLHttpRequest/, 'consent is first-party only; no server call');

// Runtime: the real exported HTML.
const out = path.resolve(root, process.argv[2] || 'out');
const pages = ['index.html', 'contact/index.html'].map((f) => path.join(out, f)).filter(fs.existsSync);
const inlineHead = (html) => [...html.slice(0, html.indexOf('</head>')).matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1]).filter((s) => /wcAds|fbq|oaiq|consent|gtm\.start/.test(s) && !/ld\+json/.test(s));

function visit(html, stored) {
  const inserted = [];
  const timers = [];
  const calls = { fbq: [], oaiq: [] };
  const storage = new Map(stored ? [['wc-consent', JSON.stringify(stored)]] : []);
  const el = () => ({ set src(v) { this._s = v; }, get src() { return this._s; }, parentNode: { insertBefore: (n) => { inserted.push(n.src); } } });
  const listeners = {};
  const win = {
    dataLayer: undefined,
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null) },
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener() {},
    setTimeout: (f) => { timers.push(f); },
    location: { origin: 'https://wecare.digital' },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  win.window = win;
  win.document = { readyState: 'complete', createElement: el, getElementsByTagName: () => [el()] };
  const ctx = vm.createContext(Object.assign(win, { setTimeout: win.setTimeout, Date, JSON, Array, Object, Function, console }));
  for (const code of inlineHead(html)) vm.runInContext(code, ctx);
  const drain = () => { let n = 0; while (timers.length && n++ < 50) timers.shift()(); };
  drain();
  return { ctx, inserted, drain, dl: () => Array.from(ctx.dataLayer || [], (a) => Array.from(a)) };
}
const adsLoaded = (v) => v.inserted.filter((u) => /fbevents\.js|oaiq\.min\.js/.test(u));
const consentCalls = (v, kind) => v.dl().filter((a) => a[0] === 'consent' && a[1] === kind);

for (const file of pages) {
  const html = fs.readFileSync(file, 'utf8');
  const name = path.relative(out, file);
  const fresh = visit(html, null);
  const def = consentCalls(fresh, 'default');
  assert.equal(def.length, 1, name + ': one Consent Mode default');
  for (const k of ['ad_storage', 'ad_user_data', 'ad_personalization', 'analytics_storage']) assert.equal(def[0][2][k], 'denied', name + ': default denied ' + k);
  assert.equal(consentCalls(fresh, 'update').length, 0, name + ': no update for a fresh visitor');
  assert.equal(adsLoaded(fresh).length, 0, name + ': no Meta/OpenAI loader before consent');
  assert.equal(typeof fresh.ctx.fbq, 'undefined', name + ': fbq not defined before consent');
  assert.equal(fresh.ctx.oaiq && fresh.ctx.oaiq.__wcStub, 1, name + ': oaiq is a no-op stub before consent');
  assert.doesNotThrow(() => fresh.ctx.oaiq('track', 'x'), name + ': a GTM tag calling oaiq before consent cannot throw');
  fresh.ctx.wcGrantAds(); fresh.ctx.wcGrantAds(); fresh.drain();
  assert.equal(adsLoaded(fresh).filter((u) => /fbevents/.test(u)).length, 1, name + ': Meta loads once after grant');
  assert.equal(adsLoaded(fresh).filter((u) => /oaiq\.min/.test(u)).length, 1, name + ': OpenAI loads once after grant');
  assert.equal(typeof fresh.ctx.fbq, 'function', name + ': fbq exists after grant');
  assert.notEqual(fresh.ctx.oaiq.__wcStub, 1, name + ': stub replaced by the real loader after grant');

  const all = visit(html, { v: 1, t: '2026-12-24T00:00:00.000Z', analytics: true, advertising: true });
  const up = consentCalls(all, 'update');
  assert.equal(up.length, 1, name + ': returning visitor updates once on load');
  assert.deepEqual(Object.values(up[0][2]), ['granted', 'granted', 'granted', 'granted'], name + ': all signals granted');
  assert.equal(adsLoaded(all).length, 2, name + ': returning visitor with advertising consent loads both pixels once');

  const rej = visit(html, { v: 1, t: '2026-12-24T00:00:00.000Z', analytics: false, advertising: false });
  assert.deepEqual(Object.values(consentCalls(rej, 'update')[0][2]), ['denied', 'denied', 'denied', 'denied'], name + ': rejected stays denied');
  assert.equal(adsLoaded(rej).length, 0, name + ': rejected visitor loads no pixel');

  const old = visit(html, { v: 0, t: 'x', analytics: true, advertising: true });
  assert.equal(consentCalls(old, 'update').length, 0, name + ': an older record version is ignored');
  assert.equal(adsLoaded(old).length, 0, name + ': an older record version loads no pixel');
}
for (const f of ['ws/index.html', 'workspace/index.html', 'auth/index.html', 'vault/index.html']) {
  const p = path.join(out, f);
  if (fs.existsSync(p)) assert.doesNotMatch(fs.readFileSync(p, 'utf8'), /wcAds|fbevents|oaiq|googletagmanager|wc-consent/, f + ': untracked route carries no tracker or consent code');
}
console.log('Consent contracts passed' + (pages.length ? ' (static + ' + pages.length + ' exported pages executed).' : ' (static only; no export found).'));
