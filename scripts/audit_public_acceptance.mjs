#!/usr/bin/env node
/**
 * Read-only acceptance on a deployed public revision. Fresh anonymous contexts;
 * intercept every non-read HTTP method. No account, OTP, payment, or message send.
 * Lab timings in headless browsers are evidence, not field Core Web Vitals.
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { get as httpsGet } from 'node:https';
import * as playwright from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';

import { installHeroTrace, verifyHeroRotation } from './public_hero_audit.mjs';
import { canonicalOrigin, qaOrigin, pathOf, verifyAuthGate, verifyQaRevision, exactQaRedirectMatches } from './public_qa_origin.mjs';
import { CHECKOUT_RECOVERY } from '../src/lib/checkoutRoute.ts';

const {origin, snapshot} = qaOrigin();
const startRevision = await verifyQaRevision(origin);
const engine = process.env.PUBLIC_QA_ENGINE || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw new Error('Unsupported engine');
const profiles = {
  desktop: { width: 1440, height: 900, hasTouch: false },
  phone: { width: 390, height: 844, hasTouch: true },
  tablet: { width: 768, height: 1024, hasTouch: true },
  fold: { width: 280, height: 653, hasTouch: true },
  landscape: { width: 844, height: 390, hasTouch: true },
  stress: { width: 160, height: 640, hasTouch: true, reducedMotion: 'reduce' },
  wide: { width: 2560, height: 1440, hasTouch: false },
};
const profileName = process.env.PUBLIC_QA_PROFILE || 'desktop';
const profile = profiles[profileName];
if (!profile) throw new Error('Unknown viewport profile');
const out = process.env.PUBLIC_QA_OUTPUT || join(tmpdir(), 'wecare-public-acceptance');
await mkdir(out, { recursive: true });
const { pages } = JSON.parse(await readFile(new URL('../config/public-pages.json', import.meta.url), 'utf8'));
// Arogya Yatra is public since #2531 (sign-in is checked at submission), so it
// is audited as an indexable page; only Orders still redirects to sign-in.
const routes = pages.map(p => ({ path: pathOf(p.path), name: p.name, kind: pathOf(p.path) === '/orders/' ? 'gated' : 'indexable' }));
for (const path of ['/get-kosh/', '/udyam-bids/', '/auth/', '/checkout/', '/checkout/status/', '/checkout/success/']) {
  const legacyCheckout = path === '/checkout/status/' || path === '/checkout/success/';
  routes.push({ path, name: path, kind: 'noindex', ...(legacyCheckout ? { redirectTo: CHECKOUT_RECOVERY } : {}) });
}
const inventoryIssues = [];
// The fixed snapshot origin uses a self-signed local TLS certificate. Never
// disable TLS verification for the canonical live site, and never follow redirects.
async function readAcceptanceText(path, maxBytes = 16 * 1024 * 1024) {
  if (!['/', '/sitemap.xml', '/robots.txt'].includes(path)) throw new Error('Unexpected acceptance metadata path');
  return new Promise((resolve, reject) => {
    const request = httpsGet(new URL(path, origin), {
      rejectUnauthorized: !snapshot, timeout: 15000, headers: {'Cache-Control':'no-cache'}
    }, response => {
      if (response.statusCode !== 200) {
        response.resume(); reject(new Error(path + ' HTTP ' + response.statusCode)); return;
      }
      let bytes = 0;
      const chunks = [];
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > maxBytes) { reject(new Error('Acceptance metadata exceeds size limit')); response.destroy(); }
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('Acceptance metadata timed out')));
  });
}
// Hash Home's build identifier and asset references as an additional guard.
// The revision endpoint, when pinned, separately identifies the Git commit.
async function deploymentFingerprint() {
  const html = await readAcceptanceText('/');
  const data = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const buildId = data ? JSON.parse(data[1]).buildId : null;
  const assets = [...new Set([...html.matchAll(/(?:src|href)="([^"\s]*\/_next\/static\/[^"\s]+)"/g)].map(m => m[1]))].sort();
  if (!buildId || !assets.length) throw new Error('No Next build ID/assets in Home');
  return {buildId, hash: createHash('sha256').update(JSON.stringify(assets)).digest('hex')};
}
let startFingerprint = null;
try { startFingerprint = await deploymentFingerprint(); } catch (e) { inventoryIssues.push('Deployment fingerprint unavailable: ' + e.message); }
try {
  const xml = await readAcceptanceText('/sitemap.xml');
  // Accept only actual same-origin canonical content URLs, never a session
  // link or untrusted arbitrary destination. Representative template coverage.
  const urls = [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].flatMap(match => {
    try {
      const u = new URL(match[1].trim());
      return u.origin === canonicalOrigin.origin && !u.search && !u.hash ? [pathOf(u.pathname)] : [];
    } catch { return []; }
  });
  for (const [name, pattern] of [
    ['Blog article', /^\/post\/[^/]+\/$/],
    ['Shop detail', /^\/shop\/(?!page\/)[^/]+\/$/],
    ['Blog pagination', /^\/blog\/page\/[1-9]\d*\/$/],
    ['Shop pagination', /^\/shop\/page\/[1-9]\d*\/$/],
  ]) {
    const path = urls.find(p => pattern.test(p));
    if (path) routes.push({ path, name, kind: 'indexable', sample: true });
    else if (name === 'Blog article' || name === 'Shop detail') inventoryIssues.push(name + ': no sample found in sitemap');
  }
  for (const route of routes.filter(r => r.kind !== 'noindex' && !r.sample)) {
    if (!urls.includes(route.path)) inventoryIssues.push(route.path + ': missing from sitemap');
  }
} catch (error) { inventoryIssues.push('Sitemap could not be read: ' + error.message); }
try {
  if (!(await readAcceptanceText('/robots.txt')).includes('Sitemap:')) inventoryIssues.push('robots.txt has no Sitemap declaration');
} catch (error) { inventoryIssues.push('robots.txt could not be read: ' + error.message); }

let browser = await playwright[engine].launch({ headless: true });
const report = {
  origin: origin.origin, mode: snapshot ? 'immutable-export' : 'live-observation', engine, browser: browser.version(), profile: profileName, viewport: profile,
  revisionLabel: process.env.PUBLIC_QA_REVISION || null, startRevision, endRevision: null, startFingerprint, endFingerprint: null, inventoryIssues, results: [],
  limitations: ['Anonymous public HTML only; protected routes need authorized fixtures.',
    'Writes blocked, service workers disabled, no user transactions.',
    'Axe automated rules do not certify WCAG; keyboard, native devices and screen readers require manual evidence.',
    'Initial metrics are observed after load and font readiness, before scripted interaction; later observations are reported separately.',
    'Lab LCP and CLS are not field p75. Scripted event timing is not INP; field data is required for Core Web Vitals acceptance.',
    'Resource timing sums known sizes; zero transfer entries may be cached or restricted by Timing-Allow-Origin. Not a full wire-byte inventory.',
    'Immutable export mode blocks external resources; it does not measure production latency or verify live integrations.',
    'Dynamic URLs are representative sitemap samples, not an exhaustive article crawl.'],
};
async function save() {
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
await save();

try {
  for (const route of routes) {
    // The recurring Firefox fold crash has no browser-process evidence yet.
    // Run this one route in a fresh process, not a retry or a skipped check.
    // If it still crashes, the result stays failed and the exact stage is retained.
    const isolatedBrowser = engine === 'firefox' && profileName === 'fold' && route.path === '/atmos/nano-climate/';
    if (isolatedBrowser) {
      await browser.close();
      browser = await playwright[engine].launch({ headless: true });
    }
    const context = await browser.newContext({
      viewport: { width: profile.width, height: profile.height },
      hasTouch: profile.hasTouch, reducedMotion: profile.reducedMotion || 'no-preference',
      deviceScaleFactor: 1, serviceWorkers: 'block', ignoreHTTPSErrors: snapshot,
    });
    const page = await context.newPage();
    const result = { ...route, status: 'unverified', failures: [], notes: [], metrics: {}, words: [], samples: [], isolatedBrowser };
    let stage = 'setup';
    page.on('crash', () => {
      result.crashStage = stage;
      console.error(JSON.stringify({path: route.path, browserCrashStage: stage, isolatedBrowser}));
    });
    report.results.push(result);
    try {
      if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', socket => socket.close());
      const climateFixture = !snapshot && route.path === '/atmos/nano-climate/';
      if (climateFixture) result.notes.push('Climate current-reading layout uses isolated test-only responses; not live measurement validation.');
      await context.route('**/*', route => {
        const req = route.request(), url = new URL(req.url());
        // Fulfill ONLY the two climate reading POSTs locally in the test browser.
        // No POST is forwarded, and these test-only numbers never reach production.
        if (climateFixture && req.method() === 'POST' && url.pathname.endsWith('/vayulok/environment')) {
          let op;
          try { op = req.postDataJSON()?.operation; } catch { return route.abort(); }
          const dateTime = new Date(Date.now() - 3600000).toISOString();
          const sample = op === 'air_current' ? {
            dateTime, regionCode: 'IN',
            indexes: [{code:'ind_cpcb',displayName:'India AQI',aqi:321,category:'Very poor',dominantPollutant:'pm25'}, {code:'uaqi',displayName:'Universal AQI',aqi:24,category:'Low air quality',dominantPollutant:'pm25'}],
            pollutants: [{code:'pm25',displayName:'PM2.5',concentration:{value:120,units:'MICROGRAMS_PER_CUBIC_METER'}}]
          } : op === 'weather_current' ? {
            currentTime:dateTime, temperature:{degrees:23}, relativeHumidity:60,
            feelsLikeTemperature:{degrees:24}, weatherCondition:{description:{text:'Test conditions'}},
            currentConditionsHistory:{minTemperature:{degrees:18},maxTemperature:{degrees:25}},
            wind:{speed:{value:9,unit:'KILOMETERS_PER_HOUR'},direction:{degrees:90}}
          } : null;
          if (sample) return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':origin.origin},body:JSON.stringify(sample)});
          return route.abort();
        }
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.abort();
        if (snapshot && url.origin !== origin.origin) return route.abort();
        if (snapshot && url.pathname === '/auth/state') {
          return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
            phase:'phone',csrf:'qa-csrf',message:'',website:true,returnPath:url.searchParams.get('return')||'/',clientName:'WECARE.DIGITAL'
          })});
        }
        return route.continue();
      });
      await page.addInitScript(() => {
        const metrics = { lcpMs: null, cls: null, longTaskMs: null, longTaskCount: null, longTaskBlockingMs: null, scriptedInteractionCount: null, scriptedInteractionMaxMs: null };
        Object.defineProperty(window, '__wcPublicAuditMetrics', { value: metrics });
        const observe = (type, callback) => {
          if (!window.PerformanceObserver?.supportedEntryTypes?.includes(type)) return;
          const observer = new PerformanceObserver(list => list.getEntries().forEach(callback));
          observer.observe({ type, buffered: true });
        };
        observe('largest-contentful-paint', entry => { metrics.lcpMs = entry.startTime; });
        let session = 0, start = 0, last = 0, max = 0;
        observe('layout-shift', entry => {
          if (entry.hadRecentInput) return;
          if (entry.startTime - last > 1000 || entry.startTime - start > 5000) {
            session = 0;
            start = entry.startTime;
          }
          session += entry.value;
          last = entry.startTime;
          max = Math.max(max, session);
          metrics.cls = max;
        });
        if (window.PerformanceObserver?.supportedEntryTypes?.includes('layout-shift')) metrics.cls = 0;
        if (window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
          metrics.longTaskMs = 0; metrics.longTaskCount = 0; metrics.longTaskBlockingMs = 0;
        }
        observe('longtask', entry => {
          metrics.longTaskMs += entry.duration; metrics.longTaskCount++;
          metrics.longTaskBlockingMs += Math.max(0, entry.duration - 50);
        });
        if (window.PerformanceObserver?.supportedEntryTypes?.includes('event')) {
          metrics.scriptedInteractionCount = 0;
          const events = new Map();
          const eventObserver = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
              if (entry.interactionId > 0) events.set(entry.interactionId, Math.max(events.get(entry.interactionId) || 0, entry.duration));
            }
            metrics.scriptedInteractionCount = events.size;
            metrics.scriptedInteractionMaxMs = events.size ? Math.max(...events.values()) : null;
          });
          eventObserver.observe({type:'event', buffered:true, durationThreshold:16});
        }
      });
      await installHeroTrace(page);
      stage = 'navigation';
      const target = new URL(route.path, origin).href;
      // In the gated case hydration may replace the document before the
      // original navigation finishes. The expected URL is the evidence.
      if (route.kind === 'gated') {
        const signIn = verifyAuthGate(page, origin, route.path);
        const load = page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await Promise.all([signIn, load.catch(error => {
          if (!/ERR_ABORTED|NS_BINDING_ABORTED|interrupted by another navigation|frame was detached|cancelled/i.test(String(error.message))) throw error;
        })]);
        // Gate before evaluating the document; hydration intentionally changes
        // the execution context. Require the exact same-origin return path.
        result.status = 'gated';
        result.notes.push('Expected sign-in redirect verified; protected content requires authenticated fixtures.');
        await page.screenshot({path:join(out,route.path.replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'')+'-gate.png'),timeout:10000});
        continue;
      }
      if (route.redirectTo) {
        // Both historical checkout entry points intentionally replace the
        // document after hydration. Arm the exact destination assertion before
        // navigation so a destroyed source execution context cannot race it.
        // The static SEO job separately checks the source HTML/noindex.
        const destination = url => exactQaRedirectMatches(url, origin, route.redirectTo);
        await Promise.all([
          page.waitForURL(destination, { waitUntil: 'domcontentloaded', timeout: 30000 }),
          page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 }).then(response => {
            if (response && !response.ok()) throw new Error('HTTP ' + response.status());
          }).catch(error => {
            if (!/ERR_ABORTED|NS_BINDING_ABORTED|interrupted by another navigation|frame was detached|cancelled/i.test(String(error.message))) throw error;
          }),
        ]);
        if (!destination(new URL(page.url()))) throw new Error('Unexpected legacy checkout destination');
        result.notes.push('Expected legacy checkout redirect verified; full destination audit follows.');
      } else {
        const response = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        if (!response?.ok()) throw new Error('HTTP ' + (response?.status() || 'no response'));
      }
      // Checkout initially renders a plain, aria-busy SSR loading state until
      // router.isReady selects the real screen. DOMContentLoaded (including
      // after a legacy redirect) does not guarantee that state has resolved.
      // Wait for the actual shared hero, then run the original exact-count,
      // metadata, layout, rotation and accessibility assertions on it.
      stage = 'checkout-hydration';
      if (route.path === '/checkout/' || route.redirectTo === CHECKOUT_RECOVERY) {
        await page.locator('h1.home-head, h1.rh-head').first().waitFor({state: 'visible', timeout: 15000});
      }
      stage = 'load-and-fonts';
      await page.waitForLoadState('load', { timeout: 12000 }).catch(() => result.notes.push('load event timed out'));
      await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 5000))]));
      const actual = new URL(page.url());
      const routeMatches = route.redirectTo
        ? exactQaRedirectMatches(actual, origin, route.redirectTo)
        : actual.origin === origin.origin && pathOf(actual.pathname) === route.path;
      if (!routeMatches) throw new Error('Unexpected route redirect');
      stage = 'initial-performance-metrics';
      // Capture before hero rotation, scrolling, clicks, keyboard and axe.
      // This is a cold-context lab observation, not field Core Web Vitals.
      result.metrics = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const resources = {sameOrigin:{count:0,knownTransferBytes:0,encodedBodyBytes:0,zeroTransferEntries:0},crossOrigin:{count:0,knownTransferBytes:0,encodedBodyBytes:0,zeroTransferEntries:0}};
        const initiators = {};
        for (const entry of performance.getEntriesByType('resource')) {
          const side = new URL(entry.name, location.href).origin === location.origin ? 'sameOrigin' : 'crossOrigin';
          const group = resources[side];
          group.count++;
          group.knownTransferBytes += Math.max(0, entry.transferSize || 0);
          group.encodedBodyBytes += Math.max(0, entry.encodedBodySize || 0);
          if (!entry.transferSize) group.zeroTransferEntries++;
          const type = entry.initiatorType || 'other';
          initiators[type] = (initiators[type] || 0) + 1;
        }
        return {...window.__wcPublicAuditMetrics, observationMs:performance.now(),
          ttfbMs:nav?.responseStart || null, domContentLoadedMs:nav?.domContentLoadedEventEnd || null,
          loadEventEndMs:nav?.loadEventEnd || null,
          fcpMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
          navigationTransferBytes:nav?.transferSize || null, resources, initiators};
      });
      stage = 'metadata-and-overflow';
      const metadata = await page.evaluate(() => ({
        title: document.title, descriptions: [...document.querySelectorAll('meta[name="description"]')].map(el => el.content),
        canonicals: [...document.querySelectorAll('link[rel="canonical"]')].map(el => el.href),
        robots: [...document.querySelectorAll('meta[name="robots"]')].map(el => el.content),
        lang: document.documentElement.lang,
        mainCount: document.querySelectorAll('main').length,
        h1Count: document.querySelectorAll('h1').length,
        width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
        jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].map(el => {
          try { JSON.parse(el.textContent); return true; } catch { return false; }
        }),
      }));
      result.metadata = metadata;
      if (!metadata.title.trim() || !metadata.lang) result.failures.push('Missing title or document language');
      if (['/aastha/panchang/', '/atmos/nano-climate/'].includes(route.path) && metadata.title.length > 60) result.failures.push('Reviewed title exceeds 60 characters');
      if (['/anew/', '/atmos/mattercount/energy-calculator/', '/atmos/mattercount/cbam-supplier-pack/', '/atmos/mattercount/permit-tracker/', '/atmos/mattercount/scope-1-2-inventory/'].includes(route.path) && metadata.descriptions.some(value => value.length > 160)) result.failures.push('Reviewed description exceeds 160 characters');
      if (metadata.mainCount !== 1 || metadata.h1Count !== 1) result.failures.push('Expected one main and one h1');
      if (metadata.scrollWidth > metadata.width + 2) {
        result.failures.push('Horizontal page overflow');
        result.overflowTargets = await page.evaluate(() => [...document.querySelectorAll('body *')].flatMap(el => {
          const r = el.getBoundingClientRect(), style = getComputedStyle(el);
          if (!r.width || !r.height || style.visibility === 'hidden' || style.display === 'none') return [];
          if (r.right <= document.documentElement.clientWidth + 2 && r.left >= -2) return [];
          // Exclude intentional scrolling and decorative clips; record candidates
          // rather than asserting all candidates cause document overflow.
          if (el.closest('[aria-hidden="true"]')) return [];
          return [{tag: el.tagName.toLowerCase(), id: el.id || undefined,
            classes: typeof el.className === 'string' ? el.className.split(/\s+/).slice(0, 4) : [],
            left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width)}];
        }).sort((a,b) => b.right-a.right).slice(0,25));
      }
      if (metadata.jsonLd.some(valid => !valid)) result.failures.push('Invalid JSON-LD');
      const noindex = metadata.robots.some(value => /\bnoindex\b/i.test(value));
      if (route.kind === 'noindex') {
        if (!noindex) result.failures.push('Expected noindex');
      } else {
        if (noindex) result.failures.push('Unexpected noindex');
        if (metadata.descriptions.length !== 1 || !metadata.descriptions[0]?.trim()) result.failures.push('Missing or duplicate description');
        if (metadata.canonicals.length !== 1 || metadata.canonicals[0] !== new URL(route.path, canonicalOrigin).href) result.failures.push('Unexpected canonical');
      }
      stage = 'hero-layout';
      const hero = page.locator('h1.home-head, h1.rh-head');
      if (await hero.count() !== 1) throw new Error('Missing or duplicated shared hero');
      const pill = page.locator('h1.home-head .rp-mark, h1.rh-head .rp-mark, .rh-decoration .rp-mark');
      if (await pill.count() !== 1) throw new Error('Missing or duplicated shared hero pill');
      const words = pill.locator('.rp-cyc-word');
      result.words = (await words.allTextContents()).map(value => value.trim());
      result.frame = (await hero.locator('.home-head-line, .rh-head-line').allTextContents()).join(' ').trim() || (await hero.innerText()).trim();
      if (!result.frame || !result.words.length || result.words.some(word => !word) || new Set(result.words).size !== result.words.length) {
        result.failures.push('Missing or duplicated hero copy');
      }
      const frameFits = await hero.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent.trim() || node.parentElement?.closest('.rp-mark')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          if ([...range.getClientRects()].some(r => r.width > 0
            && (r.left < Math.max(bounds.left, 0) - 2
              || r.right > Math.min(bounds.right, document.documentElement.clientWidth) + 2))) return false;
        }
        return true;
      });
      if (!frameFits) result.failures.push('Clipped fixed hero headline');
      stage = 'hero-rotation';
      const rotation = await verifyHeroRotation(page, result.words, profile.reducedMotion === 'reduce');
      result.rotationTrace = rotation.trace;
      result.failures.push(...rotation.issues);
      // Every word shares one intrinsic grid cell, so even words no longer
      // active can be measured after fonts settle. Compensate for the inactive
      // word's decorative vertical transform without changing its styles.
      stage = 'hero-word-geometry';
      result.samples = await pill.evaluate(mark => {
        const cycle = mark.querySelector('.rp-cycle');
        const bounds = cycle.getBoundingClientRect(), markBounds = mark.getBoundingClientRect();
        return [...cycle.querySelectorAll('.rp-cyc-word')].map(word => {
          const range = document.createRange();
          range.selectNodeContents(word);
          const transform = getComputedStyle(word).transform;
          const shift = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
          const textFits = [...range.getClientRects()].filter(r => r.width > 0).every(r =>
            r.left >= Math.max(bounds.left, markBounds.left, 0) - 2
            && r.right <= Math.min(bounds.right, markBounds.right, document.documentElement.clientWidth) + 2
            && r.top - shift >= bounds.top - 1 && r.bottom - shift <= bounds.bottom + 1);
          const rects = [...range.getClientRects()].filter(r => r.width > 0);
          const clip = {
            left: Math.min(...rects.map(r => r.left - bounds.left)),
            right: Math.min(...rects.map(r => bounds.right - r.right)),
            top: Math.min(...rects.map(r => r.top - shift - bounds.top)),
            bottom: Math.min(...rects.map(r => bounds.bottom - r.bottom + shift)),
            overflowX: getComputedStyle(cycle).overflowX, overflowY: getComputedStyle(cycle).overflowY,
            lineHeight: getComputedStyle(word).lineHeight,
          };
          return {word: word.textContent.trim(), height: markBounds.height, textFits, clip};
        });
      });
      for (const sample of result.samples) {
        if (!sample.textFits) result.failures.push('Clipped hero word: ' + sample.word);
      }
      if (rotation.issues.some(issue => issue.includes('did not continue'))) result.notes.push('Headline rotation did not continue beyond its first cycle.');
      if (result.words.length > 1) result.notes.push('Visually review balanced wording and screen-reader behavior separately.');
      // The Home trace is real content in the static export. Measure the
      // compiled panel, not just the hero or document width.
      if (route.path === '/') {
        stage = 'home-runtime-visibility';
        const runtime = page.locator('.home-flow-panel .wt-window');
        await runtime.waitFor({state:'visible', timeout:10000});
        const measure = () => runtime.evaluate(windowEl => {
          const space = windowEl.querySelector('.wt-space');
          const bounds = windowEl.getBoundingClientRect();
          const style = space && getComputedStyle(space);
          const usableHeight = space && style
            ? space.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) : 0;
          const hidden = el => {
            for (let node = el; node; node = node.parentElement) {
              const css = getComputedStyle(node);
              if (css.display === 'none' || css.visibility === 'hidden' || Number(css.opacity) === 0) return true;
            }
            return false;
          };
          const rows = [...windowEl.querySelectorAll('.wt-step')];
          const area = space?.getBoundingClientRect();
          const foot = windowEl.querySelector('.wt-foot')?.getBoundingClientRect();
          const visibleRows = area ? rows.filter(row => {
            const rect = row.getBoundingClientRect();
            return rect.height > 0 && rect.width > 0 && rect.bottom > area.top
              && rect.top < area.bottom && !hidden(row);
          }).length : 0;
          return {width:bounds.width,height:bounds.height,usableHeight,rows:rows.length,visibleRows,
            hidden:!space || hidden(space),footerContained:!!(area && foot && area.bottom <= foot.top + 2 && foot.bottom <= bounds.bottom + 2),
            left:bounds.left,right:bounds.right,viewport:document.documentElement.clientWidth};
        });
        const check = (metrics, label) => {
          if (metrics.hidden || !metrics.footerContained || metrics.width <= 0 || metrics.height < 240 || metrics.usableHeight < 120
            || metrics.rows !== 21 || metrics.visibleRows < 1 || metrics.left < -2 || metrics.right > metrics.viewport + 2)
            result.failures.push('Home runtime is missing, clipped or unreadable (' + label + ')');
        };
        await page.waitForTimeout(400); // allow the static row entrance animation to settle
        result.runtime = {normal:await measure()};
        check(result.runtime.normal, 'normal viewport');
        // Exercise the deployed layout too, not only the immutable export.
        // The wrapped completion footer must never consume the readable trace.
        if (profile.width <= 767) {
          const original = page.viewportSize();
          try {
            for (const [key, width, height] of [
              ['compact', 320, 180], ['compactFold', 280, 180],
              ['compactStress', 160, 180], ['compactStressTall', 160, 480],
            ]) {
              await page.setViewportSize({width,height});
              result.runtime[key] = await measure();
              check(result.runtime[key], 'short embedded viewport ' + width + 'x' + height);
            }
          } finally { if (original) await page.setViewportSize(original); }
        }
      }
      // The merged map-free Nano Climate page replaces the globe with a clock,
      // a place combobox and Air/Weather tabs. Audit the actual compact controls;
      // no provider call or invented reading is needed in this static snapshot.
      // Exercise the compiled climate CSS with offline test-only rows even if no
      // provider data is available in the immutable export. Never call the API.
      if (snapshot && route.path === '/atmos/nano-climate/') {
        stage = 'climate-reading-reflow';
        const reflow = await page.evaluate(() => {
          const root = document.querySelector('.vl-live-clock-layout');
          const dataSurface = root?.querySelector('.vl-live-shell');
          const actualAmount = root?.querySelector('.vl-live-amount-line');
          if (!root || !dataSurface || !actualAmount) return { issues: ['Climate reading layout missing'], widths: [] };
          const scope = [...root.classList].filter(name => name.startsWith('jsx-'));
          const issues = [], widths = [];
          const create = (tag, cls, label) => {
            const node = document.createElement(tag);
            node.classList.add(cls, ...scope);
            if (label != null) node.textContent = label;
            return node;
          };
          const fixture = create('div', 'vl-live-wx-daily');
          const list = create('ul', 'vl-live-wx-daily-list');
          const scrollViewport = create('div', 'vl-live-reflow-fixture-scroll');
          scrollViewport.style.cssText = 'max-width:100%;overflow-x:auto;overflow-y:hidden';
          scrollViewport.append(list); fixture.append(scrollViewport);
          fixture.style.cssText = 'position:absolute;inset-inline-start:0;top:0;visibility:hidden;pointer-events:none;max-width:100%';
          for (let i = 0; i < 10; i++) {
            const li = create('li', 'vl-live-reflow-fixture-day');
            const button = create('button', 'vl-live-wx-daily-choice');
            button.type = 'button';
            const icon = create('span', 'vl-live-wx-daily-icon', '☀');
            const temps = create('span', 'vl-live-daily-temps');
            const high = create('strong', 'vl-live-reflow-fixture-high', '−24°');
            const low = create('small', 'vl-live-reflow-fixture-low', '−32°');
            const track = create('span', 'vl-live-daily-range');
            const band = create('span', 'vl-live-reflow-fixture-band');
            band.style.insetInlineStart = '10%'; band.style.width = '70%';
            track.append(band); temps.append(low, track, high);
            button.append(create('span', 'vl-live-wx-daily-day', 'Wednesday'), icon,
              create('span', 'vl-live-wx-daily-cond', 'Mostly cloudy'), temps,
              create('small', 'vl-live-wx-daily-rain-chance', 'Rain 100%'));
            li.append(button); list.append(li);
          }
          // The offline snapshot may have no provider readings. Exercise the
          // actual compiled, scoped forecast control rules without inventing data.
          const trend = create('div', 'vl-live-trend-grid');
          trend.style.cssText = fixture.style.cssText;
          const forecast = create('section', 'vl-live-section');
          forecast.setAttribute('aria-labelledby', 'vl-live-air-forecast-title');
          const heading = create('h3', 'vl-live-section-title', 'Forecast');
          heading.id = 'vl-live-air-forecast-title';
          const range = create('div', 'vl-live-air-range');
          const inactive = create('button', 'vl-ui-compact-pill', '48 hours');
          const active = create('button', 'vl-ui-compact-pill', '24 hours');
          active.classList.add('is-active');
          const metric = create('button', 'public-picker-trigger', 'India AQI');
          range.append(active, inactive);
          forecast.append(heading, range, metric);
          const history = create('section', 'vl-live-section');
          history.classList.add('vl-live-history-card');
          history.setAttribute('aria-labelledby', 'vl-live-air-history-title');
          history.append(create('h3','vl-live-section-title','History'));
          trend.append(forecast, history);
          dataSurface.append(fixture, trend);
          try {
            if (parseFloat(getComputedStyle(heading).borderInlineStartWidth) !== 0) issues.push('Air forecast heading still has a legacy accent border');
            if (getComputedStyle(heading).fontSize !== '22px') issues.push('Forecast heading still uses display typography');
            const inactiveStyle = getComputedStyle(inactive);
            if (inactiveStyle.backgroundColor !== 'rgb(255, 255, 255)' || parseFloat(inactiveStyle.borderTopLeftRadius) !== 0) issues.push('Forecast period control is not a plain text tab');
            const activeStyle = getComputedStyle(active);
            if (activeStyle.backgroundColor !== 'rgb(255, 255, 255)' || !activeStyle.boxShadow.includes('rgb(209, 244, 112)')) issues.push('Forecast active period lacks the lime underline');
            const historyStyle = getComputedStyle(history);
            if (historyStyle.backgroundColor !== 'rgb(255, 255, 255)' || [historyStyle.borderTopWidth, historyStyle.borderRightWidth, historyStyle.borderBottomWidth, historyStyle.borderLeftWidth].some(width => parseFloat(width) < 1) || parseFloat(historyStyle.borderTopLeftRadius) < 8) issues.push('History does not use a white bordered card');
            const metricStyle = getComputedStyle(metric);
            if (metricStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' || metricStyle.borderBottomColor !== 'rgb(209, 244, 112)' || parseFloat(metricStyle.borderBottomWidth) !== 2) issues.push('Timeline metric control does not use the shared search underline');
            // The currency amount is a real rendered control, not a fabricated rate.
            const code = actualAmount.querySelector('small');
            const input = actualAmount.querySelector('input');
            if (!code || !input) issues.push('Missing amount or currency code');
            else {
              const a = actualAmount.getBoundingClientRect(), c = code.getBoundingClientRect(), i = input.getBoundingClientRect();
              if (getComputedStyle(code).whiteSpace !== 'nowrap' || c.left < a.left - 1 || c.right > a.right + 1 || i.right > c.left + 1) issues.push('Currency code wraps or overlaps the amount');
            }
            for (const width of [160, 260, 320, 680, 1100, 1280]) {
              if (width > dataSurface.clientWidth) continue;
              fixture.style.width = width + 'px';
              const bounds = list.getBoundingClientRect();
              const scrolls = scrollViewport.scrollWidth > scrollViewport.clientWidth;
              const horizontal = getComputedStyle(list).display === 'flex' && getComputedStyle(list).flexDirection === 'row';
              widths.push({ width, horizontal, scrolls });
              if (!horizontal || scrollViewport.clientWidth > fixture.clientWidth + 2 || (width < 1000 && !scrolls)) issues.push('Daily forecast is not a contained horizontal rail at ' + width);
              for (const card of list.querySelectorAll('button')) {
                const r = card.getBoundingClientRect();
                if (r.left < bounds.left - 1 || r.right > bounds.right + 1 || card.scrollWidth > card.clientWidth + 2) issues.push('Daily forecast card clipped at ' + width);
                const track = card.querySelector('.vl-live-daily-range');
                const band = track?.firstElementChild;
                if (!track || !band || track.clientWidth < 2 || band.getBoundingClientRect().right > track.getBoundingClientRect().right + 1) issues.push('Daily temperature band clipped at ' + width);
              }
            }
          } finally { fixture.remove(); trend.remove(); }
          return { issues, widths };
        });
        result.climateReflow = reflow;
        result.failures.push(...reflow.issues);
      }
      if (route.path === '/atmos/nano-climate/') {
        stage = 'climate-connected-map';
        const map = page.getByRole('complementary', { name: 'Location map', exact: true });
        await map.waitFor({ state: 'visible', timeout: 10000 });
        const current = page.locator('.vl-live-current-slot');
        await current.waitFor({ state: 'visible', timeout: 10000 });
        const heroLayoutIssues = await page.locator('main.vl-page').evaluate(root => {
          const hero = root.querySelector('.rh-shell');
          const grid = root.querySelector('.vl-live-connected-workspace');
          const search = root.querySelector('.vl-live-map-search');
          const location = root.querySelector('.vl-live-workspace-location');
          const map = root.querySelector('.vl-live-side-map');
          const content = root.querySelector('.vl-live-shell');
          const clock = hero?.querySelector('.vl-clock-group');
          const readout = clock?.querySelector('.vl-clock-readout');
          const arch = clock?.querySelector('.vl-clock-arch');
          const issues = [];
          const rect = el => el.getBoundingClientRect();
          if (!hero || !grid || !search || !location || !map || !content || !clock || !readout || !arch) return ['Standalone hero or clock layout missing'];
          if (grid.contains(hero) || !hero.classList.contains('is-compact') || rect(hero).bottom > rect(search).top + 2 || rect(hero).bottom > rect(map).top + 2) issues.push('Hero shares the environmental grid or overlaps its controls');
          if (rect(map).bottom > rect(content).top + 2 || Math.abs(rect(location).width - rect(content).width) > 2) issues.push('Map restricts content beyond the current-reading row');
          const safe = arch.querySelector('.vl-clock-safe-zone');
          const embedded = clock.querySelector('.vl-clock-stage')?.classList.contains('is-embedded');
          const text = rect(readout);
          const zone = safe ? rect(safe) : null;
          const protectedText = embedded ? zone && text.left >= zone.left - 1 && text.right <= zone.right + 1 && text.top >= zone.top - 1 && text.bottom <= zone.bottom + 1 : text.top >= rect(arch).bottom - 1;
          const marker = arch.querySelector('.vl-clock-sun-marker');
          if (embedded && marker) {
            const m = rect(marker), x = (m.left + m.right)/2, y = (m.top + m.bottom)/2;
            if (Math.hypot(Math.max(text.left-x,x-text.right,0),Math.max(text.top-y,y-text.bottom,0)) < Math.max(m.width,m.height)/2) issues.push('Climate Clock sun enters the protected readout');
          }
          if (!protectedText || arch.querySelector('text') || readout.scrollWidth > readout.clientWidth + 2) issues.push('Climate Clock readout leaves its protected area or overflows');
          const bounds = arch.getBBox(), view = arch.viewBox.baseVal;
          if (bounds.x < view.x - 1 || bounds.y < view.y - 1 || bounds.x + bounds.width > view.x + view.width + 1 || bounds.y + bounds.height > view.y + view.height + 1) issues.push('Solar marker or arch exceeds its drawing bounds');
          return issues;
        });
        result.failures.push(...heroLayoutIssues);
        const verifyReadingScope = async mode => {
          if (!climateFixture) return;
          const grid = current.locator('.vl-live-current-grid');
          await grid.waitFor({state:'visible',timeout:20000});
          const issues = await grid.evaluate((node, mode) => {
            const root = node.closest('.vl-live-clock-layout');
            const scope = [...(root?.classList || [])].filter(cls => cls.startsWith('jsx-'));
            const gauge = node.querySelector('.vl-live-air-gauge-row');
            const number = node.querySelector('.vl-live-air-aqi-number');
            const list = node.querySelector(mode === 'air' ? '.vl-live-air-pollutant-list' : '.vl-live-wx-grid');
            const issues = [];
            for (const [name, el] of [['grid',node],['gauge',gauge],['number',number],['list',list],['row',list?.firstElementChild]]) {
              if (!el || !scope.some(cls => el.classList.contains(cls))) issues.push(mode + ' ' + name + ' lost its actual styled-jsx scope');
            }
            if (!gauge || getComputedStyle(gauge).display !== 'grid') issues.push(mode + ' gauge not styled as a grid');
            if (!list || getComputedStyle(list).display !== 'grid' || getComputedStyle(list).listStyleType !== 'none') issues.push(mode + ' metric list not styled');
            if (mode === 'air' && !node.querySelector('.vl-live-dominant-summary')) issues.push('Dominant pollutant label missing');
            if (mode === 'air') {
              if (node.querySelector('[aria-label="Air quality index scale"]') || /Universal AQI|India AQI|Local AQI|NAQI|UAQI/.test(node.textContent)) issues.push('Removed current index name or selector returned');
              const arc = node.querySelector('.vl-live-air-dial-arc');
              const marker = node.querySelector('.vl-live-air-dial-marker');
              const readout = node.querySelector('.vl-live-air-dial-readout');
              if (!arc || !marker || !readout) issues.push('Current air dial missing');
              else {
                const b = readout.getBoundingClientRect(), m = marker.getBoundingClientRect();
                const x = (m.left+m.right)/2, y = (m.top+m.bottom)/2;
                if (Math.hypot(Math.max(b.left-x,x-b.right,0),Math.max(b.top-y,y-b.bottom,0)) < Math.max(m.width,m.height)/2) issues.push('Air dial marker overlaps the readout');
              }
            } else {
              const range = node.querySelector('.vl-live-current-temp-range');
              if (!range || !range.textContent.includes('Past 24 hours') || !range.querySelector('.vl-live-current-temp-bar>span')) issues.push('Reported 24-hour temperature range or marker missing');
            }
            if (getComputedStyle(node).gridTemplateColumns.trim().split(/\s+/).length !== 1) issues.push('Current readings are split into another nested column');
            if (mode === 'weather' && node.clientWidth > 300 && list && getComputedStyle(list).gridTemplateColumns.trim().split(/\s+/).length !== 2) issues.push('Weather metrics are not a two-column grid');
            return issues;
          }, mode);
          result.failures.push(...issues);
        };
        await verifyReadingScope('air');
        {
          const a = await current.boundingBox(), b = await map.boundingBox();
          if (profile.width < 1101) {
            if (!a || !b || a.y + a.height > b.y + 2) result.failures.push('Current readings are not before the mobile map');
          } else if (!a || !b || Math.abs(a.width-b.width)>2) result.failures.push('Current readings and map are not balanced desktop columns');
        }
        if (await map.getByRole('heading', { name: 'Map view', exact: true }).count()) result.failures.push('Redundant map heading returned');
        const region = page.getByRole('region', { name: 'Nano Climate conditions', exact: true });
        const tabs = region.getByRole('tablist', { name: 'Air or weather details', exact: true });
        const air = tabs.getByRole('tab', { name: 'Air', exact: true });
        const weather = tabs.getByRole('tab', { name: 'Weather', exact: true });
        const verifyMode = async (selected, inactive, panel, heroWord) => {
          if (await selected.getAttribute('aria-selected') !== 'true' || await inactive.getAttribute('aria-selected') !== 'false') result.failures.push('Air/Weather selection is not synchronized');
          if (await selected.getAttribute('tabindex') !== '0' || await inactive.getAttribute('tabindex') !== '-1') result.failures.push('Air/Weather roving focus is incorrect');
          if (!(await region.locator(panel).isVisible())) result.failures.push('Selected mode panel is missing');
          await page.waitForFunction(word => document.querySelector('.vl-page .rh-head')?.textContent?.includes(word), heroWord);
          const fits = await tabs.evaluate(el => {
            const bounds = el.getBoundingClientRect();
            const buttons = [...el.querySelectorAll('[role="tab"]')];
            return buttons.length === 2 && buttons.every(button => {
              const rect = button.getBoundingClientRect();
              return rect.width >= 44 && rect.height >= 48 && button.textContent.trim() === button.getAttribute('aria-label') && Boolean(button.querySelector('svg')) && Boolean(button.getAttribute('aria-label')) && Boolean(button.getAttribute('title')) && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && button.scrollWidth <= button.clientWidth + 1 && button.scrollHeight <= button.clientHeight + 1;
            });
          });
          if (!fits) result.failures.push('Air/Weather toggle overflows or has undersized targets');
        };
        const share = region.getByRole('button',{name:'Copy location link',exact:true});
        if (await share.count() !== 1 || (await share.textContent())?.trim()) result.failures.push('Expected one icon-only location link control');
        if (await region.getByRole('button',{name:'Save location',exact:true}).count() || await region.locator('.nc-location-actions details').count()) result.failures.push('Retired location history controls returned');
        await weather.click();
        await verifyMode(weather,air,'#vl-live-weather-panel','Weather');
        await verifyReadingScope('weather');
        if (climateFixture) {
          const imperial = region.getByRole('button', {name:'°F — Imperial units (Fahrenheit)',exact:true});
          await imperial.click();
          if (await imperial.getAttribute('aria-pressed') !== 'true') result.failures.push('Imperial units not selected');
          if (!(await current.locator('.vl-live-air-aqi-unit').textContent()).includes('°F')) result.failures.push('Current weather unit did not update');
          if (!(await current.locator('.vl-live-air-aqi-number').textContent()).includes('73.4')) result.failures.push('Current temperature did not convert from 23 Celsius');
          await region.getByRole('button',{name:'°C — Metric units (Celsius)',exact:true}).click();
        }
        if (!(await map.locator('.vl-live-map-status').getByText('Standard map',{exact:true}).isVisible())) result.failures.push('Default India weather map is not the standard map');
        if (await map.getByRole('group',{name:'Weather map layer',exact:true}).count()) result.failures.push('Unsupported weather layer selector appeared in India');
        for (const name of ['Precipitation','Temperature','Cloud cover','Wind','Zoom in','Zoom out','Centre selected location','Toggle full screen map']) if (await map.getByRole('button',{name,exact:true}).count()) result.failures.push('Unsupported or retired map control: '+name);
        await air.click();
        await verifyMode(air,weather,'#vl-live-air-panel','Air');
        await air.focus();
        await air.press('End');
        await verifyMode(weather,air,'#vl-live-weather-panel','Weather');
        await weather.press('Home');
        await verifyMode(air,weather,'#vl-live-air-panel','Air');
        await verifyReadingScope('air');
        if (climateFixture) {
          const compare = region.locator('.nc-compare');
          await compare.locator('summary').click();
          await compare.getByLabel('Second location',{exact:true}).selectOption('city:London');
          await compare.getByRole('button',{name:'Compare now',exact:true}).click();
          const london = compare.getByRole('region',{name:'London comparison readings',exact:true});
          await london.waitFor({state:'visible',timeout:20000});
          if (!(await london.textContent()).includes('Universal AQI')) result.failures.push('Comparison is missing common-scale AQI');
          await compare.locator('summary').click();
        }
        if (!(await map.getByRole('group', { name: 'Air map layer' }).isVisible())) result.failures.push('Air mode has no matching map controls');
        if (await map.getByRole('button', { name: 'Load map', exact: true }).count()) result.failures.push('Manual map activation gate returned');
        if (await map.getByRole('button',{name:'Map',exact:true}).getAttribute('aria-pressed') !== 'true') result.failures.push('Standard map is not selected by default');
        if (await map.getByRole('button',{name:'PM2.5',exact:true}).count() !== 1) result.failures.push('PM2.5 layer missing');
        if (await map.getByRole('button',{name:'Universal AQI',exact:true}).count() || /Universal AQI|India AQI|UAQI|NAQI/.test(await map.textContent())) result.failures.push('Removed AQI layer or reading returned');
        if (await map.getByLabel('Heatmap opacity',{exact:true}).count()) result.failures.push('Heatmap opacity shown with no overlay selected');
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      if (route.path === '/atmos/nano-climate/' && profile.width <= 280) {
        stage = 'climate-compact-controls';
        const clock = page.getByRole('region', { name: 'Climate Clock', exact: true });
        await clock.waitFor({ state: 'visible', timeout: 10000 });
        if (await page.locator('iframe.vag-frame').count()) result.failures.push('Retired globe still rendered');
        const region = page.getByRole('region', { name: 'Nano Climate conditions', exact: true });
        const picker = region.getByRole('combobox', { name: 'Search a city or place', exact: true });
        const tabs = region.getByRole('tablist', { name: 'Air or weather details', exact: true });
        const air = tabs.getByRole('tab', { name: 'Air', exact: true });
        const weather = tabs.getByRole('tab', { name: 'Weather', exact: true });
        for (const control of [picker, air, weather]) {
          await control.waitFor({ state: 'visible', timeout: 10000 });
          await control.scrollIntoViewIfNeeded();
          const fits = await control.evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.left >= -1 && r.right <= window.innerWidth + 1;
          });
          if (!fits) result.failures.push('Compact Nano Climate control is clipped or smaller than 44px');
        }
        stage = 'climate-search-focus';
        await picker.focus();
        if (!(await picker.evaluate(el => el === document.activeElement))) result.failures.push('Compact place search is not keyboard focusable');
        stage = 'climate-weather-click';
        await weather.click();
        if (await weather.getAttribute('aria-selected') !== 'true' || await air.getAttribute('aria-selected') !== 'false') result.failures.push('Compact weather selection did not activate');
        stage = 'climate-tab-keyboard';
        await weather.press('ArrowLeft');
        if (await air.getAttribute('aria-selected') !== 'true' || !(await air.evaluate(el => el === document.activeElement))) result.failures.push('Compact Air/Weather keyboard navigation failed');
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      stage = 'accessibility';
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      if (route.path === '/atmos/nano-climate/') {
        // These Lighthouse findings also need axe best-practice checks, beyond the WCAG tag set.
        const focused = await new AxeBuilder({ page }).withRules(['heading-order', 'label-content-name-mismatch']).analyze();
        for (const violation of focused.violations) if (!axe.violations.some(item => item.id === violation.id)) axe.violations.push(violation);
        for (const item of focused.incomplete) if (!axe.incomplete.some(existing => existing.id === item.id)) axe.incomplete.push(item);
      }
      result.axe = {
        // Record selector targets, not HTML, inputs or customer data. The
        // anonymous context and blocked writes remain mandatory.
        violations: axe.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 30).map(n => n.target) })),
        incomplete: axe.incomplete.map(v => ({ id: v.id, nodes: v.nodes.length, targets: v.nodes.slice(0, 30).map(n => n.target) })),
      };
      if (axe.violations.length) result.failures.push('Automated accessibility violations: ' + axe.violations.map(v => v.id).join(', '));
      stage = 'performance-metrics';
      result.interactionObservation = await page.evaluate(() => ({ ...window.__wcPublicAuditMetrics, observationMs: performance.now() }));
      // Timing observations are not pass/fail field Core Web Vitals.
      const file = route.path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home';
      stage = 'screenshot';
      await page.screenshot({ path: join(out, file + '.png'), timeout: 10000 });
      result.status = result.failures.length ? 'fail' : 'automated-pass';
    } catch (error) {
      result.failureStage = stage;
      result.failures.push(String(error.message || error).slice(0, 500));
      result.status = 'fail';
    } finally {
      console.log(JSON.stringify({ path: route.path, status: result.status, failures: result.failures, failureStage: result.failureStage, crashStage: result.crashStage, isolatedBrowser, metrics: result.metrics, overflowTargets: result.overflowTargets, axeTargets: result.axe?.violations, clippedWords: result.samples.filter(s => !s.textFits) }));
      await context.close();
      await save();
    }
  }
} finally { await browser.close(); }
const signatures = new Map();
for (const result of report.results.filter(r => r.kind === 'indexable' && !r.sample && r.frame && r.words.length)) {
  const key = JSON.stringify([result.frame, result.words]);
  const previous = signatures.get(key);
  if (previous) {
    result.notes.push('Identical hero copy to ' + previous + '; editorial review needed');
  } else signatures.set(key, result.path);
}
try {
  report.endRevision = await verifyQaRevision(origin);
  if (report.endRevision !== startRevision) inventoryIssues.push('Revision changed during this run');
  report.endFingerprint = await deploymentFingerprint();
  if (JSON.stringify(startFingerprint) !== JSON.stringify(report.endFingerprint)) inventoryIssues.push('Deployment changed during this run; do not accept mixed revisions');
} catch (e) { inventoryIssues.push('Final deployment fingerprint unavailable: ' + e.message); }
await save();
const counts = report.results.reduce((all, result) => ({ ...all, [result.status]: (all[result.status] || 0) + 1 }), {});
console.log('Acceptance summary: ' + JSON.stringify({ counts, inventoryIssues, startFingerprint, endFingerprint: report.endFingerprint, revisionLabel: report.revisionLabel }));
if (inventoryIssues.length || report.results.some(result => result.status === 'fail')) process.exitCode = 1;
