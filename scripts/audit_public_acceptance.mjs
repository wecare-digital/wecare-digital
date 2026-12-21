#!/usr/bin/env node
/**
 * Read-only acceptance on a deployed public revision. Fresh anonymous contexts;
 * block writes. The only forwarded POST is the bounded Maps viewport read.
 * No account, OTP, payment, or message send.
 * Lab timings in headless browsers are evidence, not field Core Web Vitals.
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { policyForPublicPath } from './product_policy_expectations.mjs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { get as httpsGet } from 'node:https';
import * as playwright from 'playwright';
import { launchQaBrowser } from './launch_qa_browser.mjs';
import { AxeBuilder } from '@axe-core/playwright';

import { installHeroTrace, verifyHeroRotation, installHeroEntranceTrace, heroEntranceIssues } from './public_hero_audit.mjs';
import { capturePublicInitialMetrics } from './public_initial_metrics.mjs';
import { installPublicLayoutShiftTrace } from './public_layout_shift_trace.mjs';
import { canonicalOrigin, qaOrigin, pathOf, verifyAuthGate, verifyQaRevision } from './public_qa_origin.mjs';
import { legacyRecoveryMatches, climateReadingFixture, missingPublicPaths, mapProviderHost, mapProviderErrorCodes, climateMapRequestClass, isClimateViewportRead } from './public_acceptance_contracts.mjs';
import { verifyMissingHome } from './public_missing_url_audit.mjs';
import { auditNanoClimate } from './audit_nano_climate.mjs';
import { inspectPostTypography } from './public_article_typography.mjs';
import { inspectMapProviderPresentation } from './public_provider_presentation_audit.mjs';
// Map lifecycle acceptance remains revision-pinned and read-only.

const {origin, snapshot} = qaOrigin();
const startRevision = await verifyQaRevision(origin);
const catalogue = JSON.parse(await readFile(new URL('../src/content/cataloguePricing20261207.json',import.meta.url),'utf8'));
const shopDraftSkus = new Map(catalogue.filter(row=>row.status==='draft').map(row=>[row.slug,row.sku]));
shopDraftSkus.set('browse:/orders/#service=subscribe','SUB7Q4M2');
const engine = process.env.PUBLIC_QA_ENGINE || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw new Error('Unsupported engine');
const profiles = {
  desktop: { width: 1440, height: 900, hasTouch: false },
  phone: { width: 390, height: 844, hasTouch: true },
  tablet: { width: 768, height: 1024, hasTouch: true },
  fold: { width: 280, height: 653, hasTouch: true },
  'fold-unfolded': { width: 720, height: 900, hasTouch: true },
  'fold-hinge': { width: 720, height: 900, hasTouch: true, hinge: {offset:350, maskLength:20} },
  landscape: { width: 844, height: 390, hasTouch: true },
  stress: { width: 160, height: 640, hasTouch: true, reducedMotion: 'reduce' },
  wide: { width: 2560, height: 1440, hasTouch: false },
};
const profileName = process.env.PUBLIC_QA_PROFILE || 'desktop';
const profile = profiles[profileName];
if (!profile) throw new Error('Unknown viewport profile');
if (profile.hinge && engine !== 'chromium') throw new Error('Hinge posture requires Chromium CDP');
const out = process.env.PUBLIC_QA_OUTPUT || join(tmpdir(), 'wecare-public-acceptance');
await mkdir(out, { recursive: true });
const { pages } = JSON.parse(await readFile(new URL('../config/public-pages.json', import.meta.url), 'utf8'));
// Arogya Yatra is public since #2531 (sign-in is checked at submission), so it
// is audited as an indexable page; only Orders still redirects to sign-in.
const routes = pages.map(p => ({ path: pathOf(p.path), name: p.name, kind: pathOf(p.path) === '/orders/' ? 'gated' : 'indexable' }));
for (const path of ['/auth/', '/checkout/', '/checkout/status/', '/checkout/success/']) {
  const legacyCheckout = path === '/checkout/status/' || path === '/checkout/success/';
  routes.push({ path, name: path, kind: 'noindex', ...(legacyCheckout ? { redirectTo: '/checkout/' } : {}) });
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
// Private build evidence, when pinned, separately identifies the Git commit.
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
    // Reproduce the reported article when it is still published; other
    // revisions may retire it, in which case keep a real sitemap sample.
    const reportedArticle = '/post/independence-can-be-a-success-that-feels-like-loss/';
    const path = name === 'Blog article' && urls.includes(reportedArticle)
      ? reportedArticle : urls.find(p => pattern.test(p));
    if (path) routes.push({ path, name, kind: 'indexable', sample: true });
    else if (name === 'Blog article' || name === 'Shop detail') inventoryIssues.push(name + ': no sample found in sitemap');
  }
  const unbrokenPost = '/post/stimulating-risk-is-inseparable-from-living/';
  if (urls.includes(unbrokenPost) && !routes.some(route=>route.path===unbrokenPost)) {
    routes.push({path:unbrokenPost,name:'Reported unbroken Blog prose',kind:'indexable',sample:true});
  }
  for (const route of routes.filter(r => r.kind !== 'noindex' && !r.sample)) {
    if (!urls.includes(route.path)) inventoryIssues.push(route.path + ': missing from sitemap');
  }
} catch (error) { inventoryIssues.push('Sitemap could not be read: ' + error.message); }
try {
  if (!(await readAcceptanceText('/robots.txt')).includes('Sitemap:')) inventoryIssues.push('robots.txt has no Sitemap declaration');
} catch (error) { inventoryIssues.push('robots.txt could not be read: ' + error.message); }

// The immutable export's loopback server does not implement Amplify rewrites.
// Exercise hosting-level 404 and Home handoff only on the pinned live origin.
if (!snapshot) routes.unshift(...missingPublicPaths(origin, randomUUID(), ['/elsewhere/air/', ...process.argv.slice(2)])
  .map(path => ({path, name:'Missing public URL', kind:'missing'})));
else if (process.argv.length > 2) throw new Error('Historical URL probes require live observation');
// Isolated QA branch only: retain the complete sitemap inventory validation,
 // while bounding the number of live browser route visits and provider traffic.
 const qaSubset = process.env.PUBLIC_QA_ROUTE_SUBSET === 'critical';
 if (qaSubset) {
   const selected = new Set(['/','/terms/','/privacy/','/shop/','/blog/','/contact/','/auth/','/checkout/','/orders/']);
   const samples = routes.filter(r => r.sample && r.name === 'Blog article').slice(0,1);
   const missing = engine === 'chromium' && profileName === 'desktop' ? routes.filter(r => r.kind === 'missing').slice(0,1) : [];
   const bounded = [...missing,...routes.filter(r=>selected.has(r.path)),...samples];
   routes.splice(0,routes.length,...bounded);
 }
let browser = await launchQaBrowser(playwright[engine], { headless: true });
const report = {
  origin: origin.origin, mode: snapshot ? 'immutable-export' : 'live-observation', engine, browser: browser.version(), profile: profileName, viewport: profile,
  revisionLabel: process.env.PUBLIC_QA_REVISION || null, startRevision, endRevision: null, startFingerprint, endFingerprint: null, inventoryIssues, results: [],
  limitations: ['Anonymous public HTML only; protected routes need authorized fixtures.',
    ...(qaSubset?['Critical-route sample; external providers and unapproved API reads blocked. Lab timings are restricted-network observations.']:[]),
    'Writes blocked, service workers disabled, no user transactions. Live Nano Climate permits only the observed Maps viewport metadata POST, with a per-page cap and no redirects.',
    'Axe automated rules do not certify WCAG; keyboard, native devices and screen readers require manual evidence.',
    'Initial metrics are observed after load and font readiness, before scripted interaction; later observations are reported separately.',
    'Lab LCP and CLS are not field p75. Scripted event timing is not INP; field data is required for Core Web Vitals acceptance.',
    'Resource timing sums known sizes; zero transfer entries may be cached or restricted by Timing-Allow-Origin. Not a full wire-byte inventory. Resource types use browser initiator, exposed MIME and recognizable URL suffixes; unknown entries remain other, and font/media totals are observed lower bounds.',
    'Immutable export mode blocks external resources; it does not measure production latency or verify live integrations.',
    'Dynamic URLs are representative sitemap samples, not an exhaustive article crawl.',
    'Fold hinge and landscape profiles are Chromium emulations, not physical hardware or sensor-angle validation.'],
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
      browser = await launchQaBrowser(playwright[engine], { headless: true });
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
      if (profile.hinge) {
        const cdp = await context.newCDPSession(page);
        // Chromium 144 accepts setDisplayFeaturesOverride without exposing
        // two CSS viewport segments in a headless context. Couple the display
        // feature to the device metrics; the media-query check below must
        // still prove the actual hinge, never a width-only approximation.
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width:profile.width, height:profile.height, deviceScaleFactor:1, mobile:false,
          screenWidth:profile.width, screenHeight:profile.height,
          displayFeature:{orientation:'vertical', ...profile.hinge}
        });
        await cdp.send('Emulation.setDevicePostureOverride', {posture:{type:'folded'}});
      }
      if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', socket => socket.close());
      const climateFixture = !snapshot && route.path === '/atmos/nano-climate/';
      if (climateFixture) result.notes.push('Climate reading and forecast layouts use isolated test-only responses; not live measurement validation.');
      // Distinguish read-only policy blocks from upstream HTTP/auth failures.
      // Keep all writes blocked and provider diagnostics free of credentials.
      // The observed Maps viewport metadata read uses a POST transport.
      let viewportReads = 0;
      const mapDiagnostics = climateFixture ? {blockedNonRead:{}, failedRequests:{}, httpErrors:{}, sdkErrorCodes:[], network:{}} : null;
      const recordMapNetwork = (req, outcome) => {
        if (!mapDiagnostics) return;
        const kind = climateMapRequestClass(req.url());
        if (!kind) return;
        const method = ['GET','POST','HEAD','OPTIONS'].includes(req.method()) ? req.method() : 'other';
        const key = method + ' ' + kind + ' ' + outcome;
        const counts = mapDiagnostics.network;
        if (!(key in counts) && Object.keys(counts).length >= 128) return;
        counts[key] = (counts[key] || 0) + 1;
      };
      if (mapDiagnostics) {
        result.mapProviderDiagnostics = mapDiagnostics;
        const count = (target, key) => { target[key] = (target[key] || 0) + 1; };
        page.on('requestfailed', req => {
          const host = mapProviderHost(req.url());
          if (host) count(mapDiagnostics.failedRequests, host);
          recordMapNetwork(req, 'request-failed');
        });
        page.on('response', res => {
          const host = mapProviderHost(res.url());
          if (host && res.status() >= 400) count(mapDiagnostics.httpErrors, host + ':' + res.status());
          recordMapNetwork(res.request(), 'http-' + res.status());
        });
        page.on('console', msg => {
          if (!['warning','error'].includes(msg.type())) return;
          for (const code of mapProviderErrorCodes(msg.text())) {
            if (!mapDiagnostics.sdkErrorCodes.includes(code)) mapDiagnostics.sdkErrorCodes.push(code);
          }
        });
      }
      await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url());
        // Fulfill only known reading operations locally. The single bounded
        // Maps viewport read below is the only forwarded POST; no writes.
        if (climateFixture && url.origin === origin.origin && req.method() === 'POST' && url.pathname.endsWith('/vayulok/environment')) {
          let payload;
          try { payload = req.postDataJSON(); } catch { return route.abort(); }
          const sample = climateReadingFixture(payload);
          if (sample) return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':origin.origin},body:JSON.stringify(sample)});
          return route.abort();
        }
        if (climateFixture && req.method() === 'POST' && viewportReads < 8) {
          let frameUrl = '';
          try { frameUrl = req.frame().url(); } catch { /* fail closed */ }
          if (isClimateViewportRead({liveClimate:true,url:req.url(),method:req.method(),resourceType:req.resourceType(),frameUrl,bodyBytes:req.postDataBuffer()?.length || 0})) {
            viewportReads++;
            recordMapNetwork(req, 'forwarded-viewport-read');
            // Forward the SDK's original request, not a synthetic response.
            // Disable redirects so a permitted POST cannot reach any other endpoint.
            let response;
            try {
              response = await route.fetch({maxRedirects:0,maxRetries:0,timeout:15000});
              if (response.status() >= 300 && response.status() < 400) {
                recordMapNetwork(req, 'redirect-blocked');
                return await route.abort();
              }
              return await route.fulfill({response});
            } catch {
              recordMapNetwork(req, 'viewport-read-failed');
              return await route.abort().catch(() => {});
            } finally {
              await response?.dispose().catch(() => {});
            }
          }
        }
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method())) {
          const host = mapDiagnostics && mapProviderHost(req.url());
          if (host) mapDiagnostics.blockedNonRead[host] = (mapDiagnostics.blockedNonRead[host] || 0) + 1;
          recordMapNetwork(req, 'blocked-by-read-only-audit');
          return route.abort();
        }
        // The language chip needs its catalogue to mount. Supply only the exact
        // read-only Home catalogue in immutable snapshots; no translation writes.
        if (snapshot && result.path === '/' && req.method() === 'GET'
          && (url.origin === origin.origin || url.origin === canonicalOrigin.origin)
          && url.pathname === '/api/site-language/languages' && !url.search) {
          return route.fulfill({status:200,contentType:'application/json',
            headers:{'access-control-allow-origin':origin.origin,'cache-control':'no-store'},
            body:JSON.stringify({languages:[{code:'en',name:'English'},{code:'hi',name:'Hindi'},{code:'ar',name:'Arabic'}]})});
        }
        if ((snapshot || qaSubset) && url.origin !== origin.origin) return route.abort();
        if (qaSubset && /(?:analytics|telemetry|beacon|pixel)(?:\/|$)/i.test(url.pathname)) return route.abort();
        if (qaSubset && url.pathname.startsWith('/api/') && !['/api/site-language/languages','/api/ecommerce/service-prices'].includes(url.pathname)) return route.abort();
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
      await page.addInitScript(installPublicLayoutShiftTrace);
      await installHeroTrace(page);
      if (snapshot) await installHeroEntranceTrace(page);
      stage = 'navigation';
      const target = new URL(route.path, origin).href;
      if (route.kind === 'missing') {
        stage = 'missing-url-home-handoff';
        result.handoff = await verifyMissingHome({page, context, origin, path:route.path});
        // Pin this short hosting check individually as well as the whole run.
        result.handoff.revision = await verifyQaRevision(origin);
        result.status = 'automated-pass';
        result.notes.push('Real HTTP 404, noindex and exact browser Home handoff; no server redirect.');
        continue;
      }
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
        const destination = url => legacyRecoveryMatches(url, origin);
        await Promise.all([
          page.waitForURL(destination, { waitUntil: 'domcontentloaded', timeout: 30000 }),
          page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 }).then(response => {
            if (response && !response.ok()) throw new Error('HTTP ' + response.status());
          }).catch(error => {
            if (!/ERR_ABORTED|NS_BINDING_ABORTED|interrupted by another navigation|frame was detached|cancelled/i.test(String(error.message))) throw error;
          }),
        ]);
        // Recovery is transient. Anonymous users must then reach sign-in with
        // exactly the checkout return path and the active-recovery fragment.
        const signedOut = url => url.origin === origin.origin && pathOf(url.pathname) === '/auth/' &&
          url.search === '?return=/checkout/' && url.hash === '#active=1';
        await page.waitForURL(signedOut, {waitUntil:'domcontentloaded',timeout:15000});
        if (!signedOut(new URL(page.url()))) throw new Error('Unexpected checkout sign-in handoff');
        result.handoff = {recovery:true, signedOut:true};
        result.status = 'gated';
        result.notes.push('Verified checkout recovery and signed-out return target. Authenticated recovery requires a session.');
        continue;
      } else {
        const response = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
        if (!response?.ok()) throw new Error('HTTP ' + (response?.status() || 'no response'));
      }
      // The static checkout loading shell now has the same shared hero family.
      // A visible heading alone is no longer evidence of route resolution.
      // Wait for the loading marker to be removed, then run the original exact-count,
      // metadata, layout, rotation and accessibility assertions on it.
      stage = 'checkout-hydration';
      if (route.path === '/checkout/' || route.redirectTo === '/checkout/') {
        await page.locator('[data-checkout-route-loading]').waitFor({state: 'detached', timeout: 15000});
        await page.locator('h1.home-head, h1.rh-head, .rh-head[data-public-hero-visual-heading="true"]').first().waitFor({state: 'visible', timeout: 15000});
      }
      stage = 'load-and-fonts';
      await page.waitForLoadState('load', { timeout: 12000 }).catch(() => result.notes.push('load event timed out'));
      await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 5000))]));
      const actual = new URL(page.url());
      if (actual.origin !== origin.origin || pathOf(actual.pathname) !== (route.redirectTo || route.path) || (route.redirectTo && !legacyRecoveryMatches(actual,origin))) throw new Error('Unexpected route redirect');
      stage = 'initial-performance-metrics';
      // Capture before hero rotation, scrolling, clicks, keyboard and axe.
      // This is a cold-context lab observation, not field Core Web Vitals.
      result.metrics = await page.evaluate(capturePublicInitialMetrics);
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
      if (['/anew/', '/atmos/mattercount/'].includes(route.path) && metadata.descriptions.some(value => value.length > 160)) result.failures.push('Reviewed description exceeds 160 characters');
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
      stage = 'policy-disclosure-surface';
      result.policySurfaces = await page.locator('details.wc-policy > summary').evaluateAll(nodes=>nodes.map(el=>{
        const style=getComputedStyle(el);
        const glyph=getComputedStyle(el,'::after');
        return {background:style.backgroundColor,glyphBackground:glyph.backgroundColor,ink:style.color,borders:[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth],forcedColors:matchMedia('(forced-colors: active)').matches};
      }));
      if (result.policySurfaces.some(s=>!s.forcedColors&&(s.background!=='rgb(232, 245, 189)'||s.glyphBackground!=='rgb(209, 244, 112)'||s.ink!=='rgb(26, 58, 42)'||s.borders.some(width=>width!=='0px'))))
        result.failures.push('Policy details reversed Checkout colour mismatch: '+JSON.stringify(result.policySurfaces));
      const reachedPath = new URL(page.url()).pathname;
      const policyForReachedPath = policyForPublicPath(reachedPath);
      if (reachedPath === '/') {
        if (await page.locator('details.wc-policy,.public-policy-tail').count()) result.failures.push('Unexpected Home policy disclosure');
      } else if (policyForReachedPath) {
        const details = page.locator('details.wc-policy');
        const count = await details.count();
        if (count !== 1) result.failures.push('Expected exactly one legal/service Policy details disclosure, found '+count);
        else {
          const labels = await details.locator('.wc-policy-table tbody th[scope="row"]').allTextContents();
          const dataPolicy = policyForReachedPath;
          const commerce = dataPolicy?.commerce ?? true;
          const expected = [...(commerce ? ['Delivery and fulfilment', 'Returns', 'Refunds and cancellations'] : []), ...(dataPolicy?.rows ?? []).map(row => row.label)];
          if (JSON.stringify(labels) !== JSON.stringify(expected)) result.failures.push('Missing or duplicate policy concepts: '+JSON.stringify(labels));
          const needsFooter = commerce || Boolean(dataPolicy?.footer);
          const footer = details.locator('.wc-policy-table tfoot td');
          if (await footer.count() !== (needsFooter ? 1 : 0) || (needsFooter && !(await footer.textContent())?.trim())) result.failures.push('Incorrect applicable disclaimer copy');
          const copy = (await details.locator('.wc-policy-body').textContent()) || '';
          const pricingDisclosure = /applicable charges (?:are|will be) disclosed before you authorise a purchase/i;
          if (/^(?:\/atmos\/(?:mattercount|nano-climate)|\/bharat-search\/[^/]+)\/?$/.test(reachedPath) && !pricingDisclosure.test(copy)) result.failures.push('Tool or search policy must disclose applicable charges before authorisation');
          if (/\b(?:free of charge|without (?:charge|payment)|no payment is (?:required|offered|collected)|available free|free use)\b/i.test(copy)) result.failures.push('Unexpected blanket free-access policy wording');
          if (['/elsewhere/flight/', '/elsewhere/rail/', '/elsewhere/cruise/', '/niji-setu/parichay/', '/niji-setu/khata/', '/udyam-bids/', '/get-kosh/'].includes(route.path)) {
            const slug = route.path.slice(1,-1).replaceAll('/', '-');
            const product = catalogue.find(item => item.slug === slug);
            const availability = product?.status === 'registered'
              ? /service availability depends on the scope of your request/i
              : /not currently available/i;
            if (!product || !availability.test(copy) || !pricingDisclosure.test(copy))
              result.failures.push('Service policy must match catalogue availability and disclose charges before purchase');
          }
        }
      }
      if (snapshot) {
        stage = 'shared-public-shelf';
        const shelves = await page.evaluate(() => [...document.querySelectorAll('[data-public-shelf-track]')].map(track => {
          const style = getComputedStyle(track);
          const cards = [...track.querySelectorAll(':scope > [data-public-shelf-card]')];
          const cardStyles = cards.map(card => {
            const cs = getComputedStyle(card), rect = card.getBoundingClientRect();
            return {radius:cs.borderTopLeftRadius, minHeight:cs.minHeight, width:rect.width, flexBasis:cs.flexBasis};
          });
          return {display:style.display, wrap:style.flexWrap, gap:style.columnGap, overflow:style.overflowX,
            width:track.clientWidth, compact:track.hasAttribute("data-public-reading-shelf"), cards:cardStyles};
        }));
        result.sharedShelves=shelves.map(s=>({cards:s.cards.length,width:s.width,wrap:s.wrap,gap:s.gap}));
        const shelfExpected=route.path==='/shop/'||route.path==='/blog/'||route.path.startsWith('/blog/topic/');
        if(shelfExpected && !shelves.length) result.failures.push('Expected shared catalogue/editorial shelf is missing');
        for(const shelf of shelves){
          if(shelf.display!=='flex'||shelf.wrap!=='nowrap'||shelf.gap!=='16px'||shelf.overflow!=='auto') result.failures.push('Common shelf track geometry mismatch');
          if(!shelf.cards.length||shelf.cards.some(c=>c.radius!=='13px'||c.minHeight!==(shelf.compact?'0px':'274px')||c.width>shelf.width+2||(shelf.compact&&c.width>302))) result.failures.push('Common shelf card geometry mismatch');
        }
      }
      if (route.path === '/shop/') {
        stage = 'shop-menu-and-sku';
        const shop=await page.evaluate(()=>{
          const cards=[...document.querySelectorAll('.shop-grid .shop-card')].map(el=>({
            href:el.querySelector('.shop-card-action')?.getAttribute('href')||null,
            slug:el.getAttribute('data-shop-slug'),sku:el.getAttribute('data-shop-sku'),displaySku:el.getAttribute('data-shop-display-sku'),visibleSku:el.querySelector('.shop-card-sku strong')?.textContent||null,
            fill:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopColor,
            titleAccent:el.querySelector('.shop-card-name')?getComputedStyle(el.querySelector('.shop-card-name'),'::after').backgroundColor:null,
            discovery:el.getAttribute('data-shop-discovery'),reference:el.getAttribute('data-shop-reference'),visibleReference:el.querySelector('.shop-card-sku[data-wc-no-translate] span')?.textContent||null,actionDisabled:!!el.querySelector('.shop-card-action:disabled'),
            actionFill:el.querySelector('.shop-card-action')?getComputedStyle(el.querySelector('.shop-card-action')).backgroundColor:null,
            actionGlyph:el.querySelector('.shop-card-action')?getComputedStyle(el.querySelector('.shop-card-action'),'::after').backgroundColor:null,
          }));
          const menu=[...document.querySelectorAll('.nav-group')].flatMap(group=>{
            const heading=group.querySelector(':scope > .nav-group-label')?.textContent?.trim();
            if(!['Products','Request','Refer & Earn'].includes(heading))return [];
            return [...group.querySelectorAll('a.nav-item')].filter(a=>a.querySelector('.nav-item-label')?.textContent?.trim()!=='Contribute').map(a=>a.getAttribute('href')).filter(href=>href?.startsWith('/')&&!href.startsWith('//')&&href!=='/shop/contribute/');
          });
          return {cards,menu:[...new Set(menu)]};
        });
        const fills=['rgb(254, 243, 199)','rgb(237, 233, 254)','rgb(224, 247, 200)','rgb(219, 234, 254)','rgba(209, 244, 112, 0.22)'];
        // Restore the approved five matching card/border/title/Open colour pairs.
        const borders=['rgb(248, 212, 119)','rgb(216, 184, 247)','rgb(172, 223, 158)','rgb(147, 197, 253)','rgb(209, 244, 112)'];
        const glyphs=[...fills.slice(0,4),'rgb(232, 245, 189)'];
        result.shopCatalogue={count:shop.cards.length,menuCount:shop.menu.length,skuCount:shop.cards.filter(c=>c.displaySku).length,commerceSkuCount:shop.cards.filter(c=>c.sku).length};
        if (!shop.menu.length||JSON.stringify(shop.cards.filter(c=>c.href&&c.href!=='/shop/contribute/').map(c=>c.href))!==JSON.stringify(shop.menu))result.failures.push('Shop differs from product/request/partner menu order');
        if (shop.cards.at(-1)?.href!=='/shop/contribute/'||shop.cards.filter(c=>c.href==='/shop/contribute/').length!==1)result.failures.push('Contribute must be unique and last');
        if(shop.cards.filter(c=>c.href==='/atmos/mattercount/').length!==1||shop.cards.some(c=>c.href?.startsWith('/atmos/mattercount/')&&c.href!=='/atmos/mattercount/'))result.failures.push('MatterCount must be one parent card, not separate tool cards');
        if(shop.cards.some((c,i)=>c.fill!==fills[i%5]||c.border!==borders[i%5]))result.failures.push('Shop five-colour fill/border sequence is interrupted');
        if(shop.cards.some((c,i)=>c.titleAccent!==borders[i%5]||(c.href&&(c.actionFill!==borders[i%5]||c.actionGlyph!==glyphs[i%5]))))result.failures.push('Shop heading, Open or glyph differs from its five-colour pair');
        const shownSkus=shop.cards.map(c=>c.displaySku).filter(Boolean);
        if(shop.cards.some(c=>{const expected=c.sku||shopDraftSkus.get(c.slug)||null;return c.visibleSku!==expected||c.displaySku!==expected||(expected&&!/^[A-Y0-9][A-Z0-9]{7}$/.test(expected));})||new Set(shownSkus).size!==shownSkus.length)result.failures.push('Shop visible SKU differs from registered product code');
        if(shop.cards.some(c=>c.displaySku ? c.reference : !/^Z[A-Z0-9]{7}$/.test(c.reference||'')||c.reference!==c.visibleReference)||new Set(shop.cards.map(c=>c.displaySku||c.reference)).size!==shop.cards.length)result.failures.push('Shop display reference is missing, duplicated or confused with a canonical SKU');
        if(shop.cards.some(c=>c.discovery==='Coming soon' ? c.href||!c.actionDisabled : !c.href))result.failures.push('Pending Shop services must be disabled and real destinations must remain linked');
        if(shop.cards.findIndex(c=>c.href==='/elsewhere/flight/')!==shop.cards.findIndex(c=>c.href==='/elsewhere/trip/')+1)result.failures.push('Flight must immediately follow Trip');
      }
      if(route.path==='/atmos/mattercount/'){
        // Detail pages migrated to addressable tabs. Exercise all five
        // original destinations and restore the overview before layout checks.
        for (const id of ['energy-calculator','permit-tracker','scope-1-2-inventory','cbam-supplier-pack','cases','overview']) {
          const tab=page.locator('#mc-tab-'+id+'[role=tab]');
          await tab.click({timeout:5000});
          const panel=page.locator('#mc-panel-'+id+'[role=tabpanel]');
          await panel.waitFor({state:'visible',timeout:5000});
          const url=new URL(page.url());
          if (url.origin!==origin.origin || pathOf(url.pathname)!==route.path ||
              url.search!==(id==='overview'?'':'?tool='+id) || url.hash ||
              await tab.getAttribute('aria-selected')!=='true' ||
              await tab.getAttribute('aria-controls')!=='mc-panel-'+id ||
              await panel.getAttribute('aria-labelledby')!=='mc-tab-'+id)
            result.failures.push('MatterCount tool destination mismatch: '+id);
        }
      }
      stage = 'hero-layout';
      if (profile.hinge) {
        result.hinge = await page.evaluate(() => ({segments:matchMedia('(horizontal-viewport-segments: 2)').matches, width:innerWidth}));
        if (!result.hinge.segments || result.hinge.width !== profile.width) throw new Error('Fold hinge emulation did not activate; no width-only substitute');
      }
      // The live Visa directory uses a fixed destination question and shared search (#3784).
      // Keep immutable candidate rotation gates unchanged.
      const visaDirectory = !snapshot && route.path === '/elsewhere/visa/';
      const headingSelector = visaDirectory ? 'main > h1' : 'h1.home-head, h1.rh-head, .rh-head[data-public-hero-visual-heading="true"]';
      const hero = page.locator(headingSelector);
      if (visaDirectory) {
        if (await page.locator('h1').count() !== 1 || !(await hero.isVisible()) ||
            (await hero.innerText()).trim() !== 'Where are you travelling?' ||
            (await hero.locator('mark').innerText()).trim() !== 'travelling?' ||
            !(await page.locator('#visa-search').isVisible())) throw new Error('Visa destination heading or search missing');
      }
      if (await hero.count() !== 1) throw new Error('Missing or duplicated shared hero');
      const pill = page.locator('h1.home-head .rp-mark, h1.rh-head .rp-mark, .rh-head[data-public-hero-visual-heading="true"] .rp-mark, .rh-decoration .rp-mark');
      const simpleRoute = /^(?:\/auth|\/orders|\/checkout(?:\/(?:status|success))?|\/shop(?:\/page\/\d+)?)(?:\/)?$/.test(new URL(page.url()).pathname);
      const staticHeading = visaDirectory || (await hero.getAttribute('data-public-static-heading')) === 'true';
      if (staticHeading && (snapshot || (!simpleRoute && !visaDirectory))) throw new Error('Unexpected static public heading; all candidate customer-facing heroes must rotate');
      if (await pill.count() !== (staticHeading ? 0 : 1)) throw new Error('Missing or duplicated shared hero pill');
      const words = pill.locator('.rp-cyc-word');
      result.words = staticHeading ? [] : (await words.allTextContents()).map(value => value.trim());
      // Ordinary review retains its exact copy. Status and recovery keep their fixed
      // authoritative headings with four supporting words; no outcome is implied by rotation.
      const checkoutReview = snapshot && /^\/checkout\/?$/.test(actual.pathname) && await page.locator('.cart-in').count() === 1;
      if (checkoutReview && (staticHeading || JSON.stringify(result.words) !== JSON.stringify(['review','confirm','pay','continue']) || await hero.locator('.rh-head-line').first().textContent() !== 'Your order, ready to' || await page.locator('.rh-eyebrow').count() !== 1 || await page.locator('.rh-sub').textContent() !== 'Clear pricing, secure payments.')) result.failures.push('Checkout review must retain the concise Home-style rotating hero');
      result.frame = (await hero.locator('.home-head-line, .rh-head-line').allTextContents()).join(' ').trim() || (await hero.innerText()).trim();
      const climateWords = route.path === '/atmos/nano-climate/' ? ['Air','Weather','Forecast','History','Daylight'] : null;
      const expectedSlots = climateWords?.length ?? 4;
      if (climateWords && JSON.stringify(result.words) !== JSON.stringify(climateWords)) result.failures.push('Unexpected combined climate headline sequence');
      if (!result.frame || (snapshot && result.words.length !== expectedSlots) || (!staticHeading && !result.words.length) || result.words.some(word => !word) || new Set(result.words).size !== result.words.length) {
        result.failures.push('Missing or duplicated hero copy');
      }
      result.heroGeometry = await hero.evaluate(el => {
        const root = el.closest('.home-shell,.rh-shell');
        const layout = root?.querySelector('.home-layout,.rh-layout');
        const copy = root?.querySelector('.home-hero,.rh-hero');
        const sub = root?.querySelector('.home-sub,.rh-sub');
        const header = document.querySelector('.hdr-in');
        const h = getComputedStyle(el);
        const l = layout && getComputedStyle(layout);
        const box = copy?.getBoundingClientRect();
        const climateHost = root?.closest('.nc-v13-hero-copy');
        const climateHostBox = climateHost?.getBoundingClientRect();
        const layoutBox = layout?.getBoundingClientRect();
        const span = rect => rect ? {left:rect.left,right:rect.right,width:rect.width} : null;
        const hdr = header?.getBoundingClientRect();
        const first = layout?.firstElementChild;
        const second = first?.nextElementSibling;
        const firstBox = first?.getBoundingClientRect(), secondBox = second?.getBoundingClientRect();
        return {desktopHero:matchMedia('(min-width:1025px) and (pointer:fine)').matches,
          size:h.fontSize,weight:h.fontWeight,leading:h.lineHeight,tracking:h.letterSpacing,font:h.fontFamily,
          headerHeight:hdr?.height,topClearance:box && hdr ? box.top+scrollY-hdr.bottom : null,
          descriptionGap:sub ? parseFloat(getComputedStyle(sub).marginTop) : null,
          sectionGap:l ? parseFloat(l.rowGap) : null,
          actualNextGap:firstBox && secondBox && getComputedStyle(second).position !== 'absolute' ? secondBox.top-firstBox.bottom : null,
          pageBottom:l ? parseFloat(l.paddingBottom) : null,
          compact:root?.classList.contains('is-compact') || false,
          embeddedClimate:!!climateHost,
          climateHost:span(climateHostBox),climateLayout:span(layoutBox),
          heroLeft:box?.left,heroRight:box?.right,
        };
      });
      if (snapshot) {
        const g=result.heroGeometry, mobile=profile.width<768;
        const close=(actual,expected)=>Number.isFinite(actual)&&Math.abs(actual-expected)<=1.5;
        if (!close(g.headerHeight,mobile?96:108)) result.failures.push('Home header height mismatch');
        if (!close(g.topClearance,mobile||g.desktopHero?48:80)) result.failures.push('Home hero top clearance mismatch: '+g.topClearance);
        if (g.descriptionGap!==null&&!close(g.descriptionGap,24)) result.failures.push('Home hero description gap mismatch');
        if (!g.embeddedClimate) {
          if (!close(g.sectionGap,mobile||(g.desktopHero&&route.path==='/atmos/mattercount/')?64:96)) result.failures.push('Home hero section gap mismatch');
          if (g.actualNextGap!==null&&!close(g.actualNextGap,mobile||g.desktopHero?64:96)) result.failures.push('Home actual next section gap mismatch: '+g.actualNextGap);
          // MatterCount embeds its heading above the workspace privacy notice.
          // The layout terminates at a section gap, not the page footer.
          if (route.path === '/atmos/mattercount/') {
            const gap=await page.locator('.mc-hero .rh-layout').evaluate(layout=>
              document.querySelector('.mc-privacy').getBoundingClientRect().top-layout.lastElementChild.getBoundingClientRect().bottom);
            if (!close(g.pageBottom,mobile||g.desktopHero?64:96) || !close(gap,mobile||g.desktopHero?64:96)) result.failures.push('MatterCount workspace gap mismatch');
          } else if (g.desktopHero && route.path==='/hilos/') {
            const gap=await page.locator('.rh-split').evaluate(hero=>
              document.querySelector('#touchpoint > :first-child').getBoundingClientRect().top-hero.getBoundingClientRect().bottom);
            if (!close(gap,64)) result.failures.push('Hilos hero gap mismatch: '+gap);
          } else if (!close(g.pageBottom,mobile?40:48)) result.failures.push('Home bottom padding mismatch');
        }
        if (g.weight!=='600'||!g.font.toLowerCase().includes('inter')) result.failures.push('Home hero font role mismatch');
        result.unifiedTypography = await hero.evaluate(el=>{
          const root=el.closest('.home-shell,.rh-shell'),sub=root?.querySelector('.home-sub,.rh-sub');
          const applies=el.matches('.home-head')||!!root?.classList.contains('uses-mobile-foundation');
          const touch=matchMedia('(min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2)').matches;
          return {applies,touch,width:innerWidth,hinge:matchMedia('(horizontal-viewport-segments:2)').matches,
            marker:!!document.querySelector('[data-public-type-scale="unified-v2"]'),
            headline:parseFloat(getComputedStyle(el).fontSize),narrative:sub?parseFloat(getComputedStyle(sub).fontSize):null};
        });
        const t=result.unifiedTypography;
        if(t.applies&&!t.marker)result.failures.push('Missing unified public typography marker');
        if(t.applies&&t.touch){
          const expected=t.hinge?34:Math.min(44,Math.max(30,t.width*.103));
          if(Math.abs(t.headline-expected)>.06)result.failures.push('Unified hero font size mismatch: '+JSON.stringify(t));
          if(t.narrative!==null&&t.narrative!==22)result.failures.push('Unified narrative font size mismatch: '+JSON.stringify(t));
        }
        if (profile.hinge && !(g.heroRight<=profile.hinge.offset+2 || g.heroLeft>=profile.hinge.offset+profile.hinge.maskLength-2)) result.failures.push('Hero copy crosses the simulated hinge');
        if (profile.hinge && g.embeddedClimate) {
          // The nested hero must fit its padded host, not merely the physical
          // viewport segment. This also catches a doubled RTL pane offset.
          const host=g.climateHost, layout=g.climateLayout;
          const inPane=host && (host.right<=profile.hinge.offset+2 || host.left>=profile.hinge.offset+profile.hinge.maskLength-2);
          if (!inPane || !layout || host.width<=0 || layout.width<=0 ||
            !close(layout.left,host.left) || !close(layout.right,host.right) ||
            g.heroLeft<host.left-2 || g.heroRight>host.right+2)
            result.failures.push('Embedded climate hero escapes its pane host: '+JSON.stringify({host,layout,copy:[g.heroLeft,g.heroRight]}));
        }
      }
      if (snapshot && /^\/(?:blog(?:\/.*)?|post\/[^/]+)\/$/.test(route.path)) {
        stage = 'common-blog-masthead';
        const editorial = await page.evaluate(() => {
          const head=document.querySelector('.rh-hero .rh-head');
          const texts=['.rh-head','.rh-sub','.rh-eyebrow .brand-badge-label'].map(sel=>document.querySelector(sel)).filter(Boolean);
          const ink=texts.map(el=>getComputedStyle(el).color);
          return {frame:head?.querySelector('.rh-head-line')?.textContent?.trim(),badge:document.querySelector('.rh-eyebrow .brand-badge-label')?.textContent?.trim(),description:document.querySelector('.rh-sub')?.textContent?.trim(),words:[...document.querySelectorAll('.rh-hero .rp-cyc-word')].map(el=>el.textContent.trim()),ink,h1Count:document.querySelectorAll('h1').length,articleHeading:document.querySelector('article.article-shell > header > h1.post-title')?.textContent?.trim(),authorInk:[...document.querySelectorAll('.post-card .meta,.article-shell .byline,.article-shell .tags a')].map(el=>getComputedStyle(el).color)};
        });
        result.editorialHero=editorial;
        if(editorial.frame!=='Notes on'||editorial.badge!=='Blog by WECARE.DIGITAL'||Boolean(editorial.description)||JSON.stringify(editorial.words)!==JSON.stringify(['clarity','practice','meaning','change']))result.failures.push('Blog and post must use the identical common masthead');
        if(editorial.h1Count!==1||(/^\/post\//.test(route.path)&&!editorial.articleHeading))result.failures.push('Article identity must be the single h1 inside the reading column');
        if([...editorial.ink,...editorial.authorInk].some(ink=>ink!=='rgb(26, 58, 42)'))result.failures.push('Blog editorial text must use forest green');
      }
      if (snapshot && /^\/post\/[^/]+\/$/.test(route.path)) {
        stage = 'post-home-typography';
        const articleType = await page.evaluate(inspectPostTypography);
        result.postTypography=articleType;
        result.failures.push(...articleType.issues);
        if(profile.hinge&&articleType.rect&&!(articleType.rect.right<=profile.hinge.offset+2||articleType.rect.left>=profile.hinge.offset+profile.hinge.maskLength-2))result.failures.push('Article reading column crosses simulated fold hinge');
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
      const rotation = staticHeading ? {trace:[],issues:[]} : await verifyHeroRotation(page, result.words, profile.reducedMotion === 'reduce');
      result.rotationTrace = rotation.trace;
      if (snapshot) result.failures.push(...await heroEntranceIssues(page));
      result.failures.push(...rotation.issues);
      // Immutable candidate evidence must enforce the new Home standard.
      // Live observation during a PR still observes its older deployed base.
      if (snapshot && result.words.length > 1) {
        const paint = [
          ['rgb(254, 243, 199)', 'rgb(240, 168, 24)'],
          ['rgb(237, 233, 254)', 'rgb(152, 73, 232)'],
          ['rgb(224, 247, 200)', 'rgb(61, 163, 90)'],
          ['rgb(219, 234, 254)', 'rgb(37, 99, 235)'],
        ];
        if (result.words.length !== expectedSlots) result.failures.push('Incorrect rotating hero slot count');
        if (rotation.trace.some(entry => {
          const expected = paint[result.words.indexOf(entry.word) % paint.length];
          return !expected || entry.tint !== expected[0] || entry.dot !== expected[1];
        })) result.failures.push('Rotating hero does not use the Home colour sequence');
      }
      // Every word shares one intrinsic grid cell, so even words no longer
      // active can be measured after fonts settle. Compensate for the inactive
      // word's decorative vertical transform without changing its styles.
      stage = 'hero-word-geometry';
      result.samples = staticHeading ? [] : await pill.evaluate(mark => {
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
          const blocks = [...windowEl.querySelectorAll('.wt-code,.wt-request,.wt-lanes,.wt-lane')];
          const overflowBlocks = blocks.filter(block => block.scrollWidth > block.clientWidth + 2).length;
          const clippedRuns = area ? [...windowEl.querySelectorAll('.wt-line,.wt-request,.wt-lane-name,.wt-lane-detail')].filter(el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return [...range.getClientRects()].some(rect => rect.width > 0
              && (rect.left < area.left - 2 || rect.right > area.right + 2));
          }) : [];
          const clippedText = area ? clippedRuns.length : 1;
          // Static demo text only. Keep the exact failing runs in the report
          // and verify the double-space separators were not deleted to fit.
          const traceText = [...windowEl.querySelectorAll('.wt-line-text')].map(el=>el.textContent);
          const separatorsPreserved = ['first_response 46ms  target 5m  ·  within SLA','source=ads  campaign=cat_4471  click=2h ago','opened=whatsapp  ctr=logged'].every(line=>traceText.includes(line));
          return {width:bounds.width,height:bounds.height,usableHeight,rows:rows.length,visibleRows,
            overflowBlocks,clippedText,clippedTextSamples:clippedRuns.slice(0,5).map(el=>el.textContent.slice(0,160)),separatorsPreserved,activeSteps:windowEl.querySelectorAll('.wt-step.is-running').length,
            barTitle:windowEl.querySelector('.wt-bar-title')?.textContent?.trim(),
            barStateText:windowEl.querySelector('.wt-bar-state')?.textContent?.trim(),
            hasStateDot:!!windowEl.querySelector('.wt-bar-state .wt-state-dot'),
            productWording:traceText.includes('item resolved · available') && !traceText.some(line=>line.includes('demo_product')),
            callSize:getComputedStyle(windowEl.querySelector('.wt-call-text')).fontSize,
            timeSize:getComputedStyle(windowEl.querySelector('.wt-time')).fontSize,
            statusSize:getComputedStyle(windowEl.querySelector('.wt-foot-left')).fontSize,
            countSize:getComputedStyle(windowEl.querySelector('.wt-foot-right')).fontSize,
            hasProgress:!!windowEl.querySelector('.wt-foot-progress .wt-foot-fill'),
            hidden:!space || hidden(space),footerContained:!!(area && foot && area.bottom <= foot.top + 2 && foot.bottom <= bounds.bottom + 2),
            left:bounds.left,right:bounds.right,viewport:document.documentElement.clientWidth};
        });
        const check = (metrics, label) => {
          if (metrics.hidden || !metrics.footerContained || metrics.width <= 0 || metrics.height < 240 || metrics.usableHeight < 120
            || metrics.rows !== 21 || metrics.visibleRows < 1 || metrics.left < -2 || metrics.right > metrics.viewport + 2)
            result.failures.push('Home runtime is missing, clipped or unreadable (' + label + ')');
          // Live observations may target the pre-change base; enforce reflow on the candidate export.
          if (snapshot && (metrics.overflowBlocks || metrics.clippedText || !metrics.separatorsPreserved || metrics.activeSteps > 1 || metrics.barTitle !== 'platform' || metrics.barStateText !== '' || !metrics.hasStateDot || !metrics.productWording || metrics.timeSize !== metrics.callSize || metrics.statusSize !== metrics.callSize || metrics.countSize !== metrics.callSize || !metrics.hasProgress))
            result.failures.push('Home runtime code reflow, title, wording, typography, focus or progress failed (' + label + ')');
        };
        await page.waitForTimeout(400); // allow the static row entrance animation to settle
        result.runtime = {normal:await measure()};
        check(result.runtime.normal, 'normal viewport');
        if (snapshot && profile.width <= 767 && profile.height > 480
          && Math.abs(result.runtime.normal.height-Math.max(480,Math.min(620,profile.height*.72)))>4)
          result.failures.push('Portrait phone runtime does not use the refined 480-620px window');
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
      if (route.path === '/contact/' && snapshot && profile.width <= 767) {
        stage = 'contact-phone-map-geometry';
        const frame = page.locator('.cl-map[data-contact-map-phase]');
        await frame.waitFor({state:'visible',timeout:10000});
        const geometry = await frame.evaluate(el => {
          const {height,width,left,right} = el.getBoundingClientRect();
          return {height,width,left,right,viewport:document.documentElement.clientWidth,
            expectedHeight:Math.max(360,Math.min(400,innerWidth*.92))};
        });
        result.contactPhoneGeometry = geometry;
        if (Math.abs(geometry.height-geometry.expectedHeight)>2 || geometry.width<=0
          || geometry.left < -2 || geometry.right > geometry.viewport+2)
          result.failures.push('Phone Contact map geometry differs from the approved 360–400px responsive height or overflows');
      }
      if (route.path === '/contact/' && !snapshot) {
        stage = 'contact-provider-presentation';
        const frame=page.locator('.cl-map[data-contact-map-phase]');
        await frame.scrollIntoViewIfNeeded();
        try {
          await page.waitForFunction(()=>['ready','failed','basic'].includes(document.querySelector('.cl-map')?.getAttribute('data-contact-map-phase')),undefined,{timeout:24000});
        } catch {
          result.notes.push('Contact provider map did not settle; presentation remains unverified.');
        }
        const phase=await frame.getAttribute('data-contact-map-phase');
        const observed=await frame.evaluate(inspectMapProviderPresentation);
        result.contactProviderPresentation={phase,...observed};
        if(phase==='ready'){
          if(observed.exemption){
            if(!observed.logoRecognized||observed.logoVisible)result.failures.push('Contact exempt logo presentation not verified after tile readiness');
            if(observed.legalVisible)result.failures.push('Exempt Contact map still shows Google copyright/legal strip');
          }else if(!observed.visible)result.failures.push('Tile-ready Contact map lacks recognized visible SDK attribution; review provider standard');
        }
        if(phase!=='ready'||!observed.recognized||observed.crossOriginFrame)result.notes.push('Contact SDK/fallback provider presentation is not certified; inspect actual rendered map.');
        await page.evaluate(()=>window.scrollTo(0,0));
      }
      if (route.path === '/atmos/nano-climate/') {
        stage = 'climate-reference-layout';
        await auditNanoClimate({page,profile,climateFixture,result});
      }
      if (route.path === '/atmos/nano-climate/' && profile.width <= 280) {
        stage = 'climate-compact-controls';
        const clock = page.getByRole('region', { name: 'Climate Clock', exact: true });
        await clock.waitFor({ state: 'visible', timeout: 10000 });
        if (await page.locator('iframe.vag-frame').count()) result.failures.push('Retired globe still rendered');
        const region = page.getByRole('region', { name: 'Nano Climate conditions', exact: true });
        const picker = region.locator('.nc-tabs-bar [role=combobox]');
        const now = region.locator('#nc-tab-now'), forecast = region.locator('#nc-tab-forecast');
        for (const control of [picker, now, forecast, region.locator('#nc-tab-history'), region.locator('#nc-tab-details')]) {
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
        await forecast.click();
        if (await forecast.getAttribute('aria-selected') !== 'true' || await now.getAttribute('aria-selected') !== 'false') result.failures.push('Forecast selection failed');
        await forecast.press('Home');
        if (await now.getAttribute('aria-selected') !== 'true' || !(await now.evaluate(el => el === document.activeElement))) result.failures.push('Climate keyboard navigation failed');
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      // Check the actual linked bytes and loaded face, not just the configured
      // family name. The same-origin Inter font must load even in isolated QA.
      if (route.path === '/' || route.path === '/contact/') {
        stage = 'global-styles-and-font';
        result.styleDelivery = await page.evaluate(() => {
          const links=[...document.querySelectorAll('link[rel="stylesheet"]')].map(el=>({
            path:new URL(el.href,location.href).pathname,
            local:new URL(el.href,location.href).origin===location.origin,
            loaded:!!el.sheet&&!el.disabled
          }));
          return {links,inlineInter:document.getElementById('wc-inter-font-face')?.textContent || '',interFaces:[...document.fonts].filter(f=>f.family.replace(/["']/g,'').toLowerCase()==='inter')
            .map(f=>({weight:f.weight,status:f.status}))};
        });
        const delivery=result.styleDelivery;
        const globals=delivery.links.filter(l=>/^\/vendor\/global-(public|workspace)(?:\.[a-f0-9]{64})?\.css$/.test(l.path));
        const font=delivery.inlineInter.includes("font-family: 'Inter'")&&delivery.inlineInter.includes("url('/fonts/InterVariable-4.1.woff2')")&&delivery.inlineInter.includes('font-display: swap');
        const global=globals.length===1&&globals[0].local&&globals[0].loaded&&globals[0].path.match(/^\/vendor\/global-public\.([a-f0-9]{64})\.css$/);
        if (global) {
          const response=await page.request.get(new URL(globals[0].path,origin).href,{maxRedirects:0});
          delivery.hashMatches=response.ok()&&createHash('sha256').update(await response.body()).digest('hex')===global[1];
          await response.dispose();
        }
        if (snapshot && (!global||!delivery.hashMatches||!font||!delivery.interFaces.some(f=>f.status==='loaded')))
          result.failures.push('Versioned public CSS or same-origin Inter font did not load from the exact export');
        if (!snapshot && (!global||!delivery.hashMatches||!font||!delivery.interFaces.some(f=>f.status==='loaded')))
          result.notes.push('Live CSS/font delivery requires review; exact hash or loaded Inter face not confirmed.');
      }
      if (['/','/shop/','/contact/'].includes(route.path) && (profile.width <= 767 || (profile.hasTouch && profile.width <= 1024) || profile.hinge)) {
        stage = 'mobile-navigation-typography';
        const homeRoute=route.path==='/';
        const unified=await page.locator('.nav-menu[data-public-nav-scale="unified-v1"]').count()===1;
        if(snapshot&&!unified)result.failures.push('Shared public navigation scale marker missing');
        const pilot = await page.locator('main.home-shell[data-home-mobile-pilot="v1"]').count() === 1;
        const larger = profile.width >= 280;
        if (snapshot && homeRoute!==pilot) result.failures.push('Home content pilot boundary mismatch');
        if (pilot && larger) {
          // Wait for the actual catalogue-dependent chip, not a pre-hydration
          // snapshot. Live observations continue to use real read-only data.
          const languageChip=page.locator('.wc-langbar .wc-chip');
          await languageChip.waitFor({state:'visible',timeout:15000});
          result.homePilotType = await page.evaluate(() => {
            const size = selector => { const node = document.querySelector(selector); return node ? parseFloat(getComputedStyle(node).fontSize) : null; };
            return {hero:size('.home-head'),section:size('.home-flow-title'),feature:size('.home-flow-list strong'),
              body:size('.home-sub'),flowBody:size('.home-flow-list span'),closing:size('.home-close-title'),
              closingBody:size('.home-close-lead'),cta:size('.home-close-cta'),runtime:size('.wt-call-text'),
              footer:size('.ft-tagline'),stayConnected:size('.ps-kicker'),language:size('.wc-chip')};
          });
          const t=result.homePilotType;
          if (!(t.hero>=30&&t.hero<=44&&t.section>=30&&t.section<=36&&t.closing===t.section&&t.feature>=24&&t.feature<=26
              &&t.body===22&&t.flowBody===22&&t.closingBody===22&&t.cta===18&&t.runtime===18&&t.footer===20&&t.stayConnected===19&&t.language===18))
            result.failures.push('Home pilot typography mismatch: '+JSON.stringify(t));
          await languageChip.click();
          const languagePanel=page.locator('.wc-langbar .wc-panel');
          try {
            const search=languagePanel.locator('.wc-search input');
            await search.waitFor({state:'visible',timeout:10000});
            await languagePanel.locator('.wc-row').first().waitFor({state:'visible',timeout:10000});
            result.homeLanguageType=await languagePanel.evaluate(el=>({
              search:getComputedStyle(el.querySelector('.wc-search input')).fontSize,
              row:getComputedStyle(el.querySelector('.wc-row')).fontSize
            }));
            if(result.homeLanguageType.search!=='18px'||result.homeLanguageType.row!=='18px')
              result.failures.push('Home language panel typography mismatch: '+JSON.stringify(result.homeLanguageType));
            await page.screenshot({path:join(out,'home-mobile-language.png'),timeout:10000});
          } finally {
            if(await languagePanel.isVisible()) {
              await languagePanel.locator('.wc-search input').press('Escape');
              await languagePanel.waitFor({state:'hidden',timeout:10000});
            }
          }
        }
        const trigger = page.locator('.nav-trigger');
        await trigger.click();
        const menu = page.locator('.nav-menu.open');
        await menu.waitFor({state:'visible',timeout:10000});
        try {
          result.mobileNavigation = await menu.evaluate(el => {
            const sample = node => {
              if (!node) return null;
              const s = getComputedStyle(node);
              return {font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,color:s.color};
            };
            const bounds=el.getBoundingClientRect();
            const root=getComputedStyle(document.documentElement);
            const faces=[...document.fonts].filter(face=>face.family.replace(/["']/g,'').toLowerCase()==='inter');
            return {menu:sample(el.querySelector('.nav-item:not(.active)')),
              active:sample(el.querySelector('.nav-item.active')),
              group:sample(el.querySelector('.nav-group-label')),
              rows:[...el.querySelectorAll('.nav-cols a,.nav-cols button:not(.nav-products-more)')].map(n=>({label:n.textContent.trim(),row:n.classList.contains('nav-item'),active:n.classList.contains('active'),case:getComputedStyle(n).textTransform,...sample(n)})),
              brandDot:sample(document.querySelector('.brand-dot')),
              search:sample(el.querySelector('.nav-search')),
              interFaces:faces.map(face=>({weight:face.weight,status:face.status})),
              interLoaded:faces.some(face=>face.status==='loaded'),
              brandInk:root.getPropertyValue('--public-brand-green').trim(),
              left:bounds.left,right:bounds.right,viewport:document.documentElement.clientWidth};
          });
          const nav=result.mobileNavigation;
          if (!nav.interLoaded) result.notes.push('Inter font download not verified; configured Inter may use a fallback.');
          if ((snapshot || unified || pilot) && (!nav.interLoaded || !nav.menu || (homeRoute&&!nav.active) || !nav.group
              || nav.menu.color!=='rgb(26, 58, 42)' || nav.group.color!=='rgb(26, 58, 42)'
              || (nav.active&&nav.active.color!=='rgb(26, 58, 42)') || nav.brandDot?.color!=='rgb(26, 58, 42)'
              || nav.menu.weight!=='600' || nav.menu.size!==(larger?(profile.width<=340?'20px':'22px'):(profile.width<=340?'18px':'19px'))
               || (larger && (nav.group.size!=='17px' || nav.search?.size!=='18px'))
              || !nav.menu.font.includes('Inter') || nav.left < -2 || nav.right > nav.viewport+2))
            result.failures.push('Mobile navigation font, earlier forest ink or menu containment mismatch');
          if (unified || pilot) {
            const expectedSize=larger?(profile.width<=340?'20px':'22px'):(profile.width<=340?'18px':'19px');
            const mismatches=nav.rows.filter(r=>!r.row||r.size!==expectedSize||r.weight!==(r.active?'800':'600')||r.case!=='none'||!r.font.includes('Inter'));
            if(nav.rows.length<61||mismatches.length)result.failures.push('Menu/submenu row typography mismatch: '+JSON.stringify({count:nav.rows.length,mismatches}));
            if (profile.hinge && !(nav.right<=profile.hinge.offset+2 || nav.left>=profile.hinge.offset+profile.hinge.maskLength-2))
              result.failures.push('Public menu crosses the simulated fold hinge');
            const scroll=menu.locator('.nav-products-scroll');
            const hasOverflow=await scroll.evaluate(el=>el.scrollHeight>el.clientHeight+2);
            if(hasOverflow){
              const cue=menu.locator('.nav-products-more');
              await cue.waitFor({state:'visible',timeout:5000});
              const target=await cue.boundingBox();
              if(!target||target.width<44||target.height<44)result.failures.push('Products continuation target below 44px');
              await scroll.evaluate(el=>{el.scrollTop=el.scrollHeight;});
              await menu.locator('.nav-products-cue-row.is-hidden').waitFor({state:'attached',timeout:5000});
            }
            result.homeMenuSpacing=await menu.evaluate(el=>{
              const columns=[...el.querySelectorAll('.nav-col')];
              const row=el.querySelector('.nav-products-cue-row.is-hidden');
              const gaps=[];
              for(let i=1;i<columns.length;i++){
                const a=columns[i-1].getBoundingClientRect(),b=columns[i].getBoundingClientRect();
                if(Math.abs(a.left-b.left)<2&&b.top>=a.bottom-1)gaps.push(b.top-a.bottom);
              }
              return {hiddenCueHeight:row?.getBoundingClientRect().height||0,rowGap:parseFloat(getComputedStyle(el.querySelector('.nav-cols')).rowGap),
                columnGaps:columns.map(c=>parseFloat(getComputedStyle(c).rowGap)),verticalGaps:gaps};
            });
            const gaps=result.homeMenuSpacing;
            if(gaps.hiddenCueHeight!==0||gaps.rowGap!==4||gaps.columnGaps.some(g=>g!==4)||gaps.verticalGaps.some(g=>Math.abs(g-4)>1))
              result.failures.push('Public menu retains dead Products/Request spacing: '+JSON.stringify(gaps));
            if(hasOverflow){
              await scroll.evaluate(el=>{el.scrollTop=0;});
              await menu.locator('.nav-products-more').waitFor({state:'visible',timeout:5000});
            }
          }
          await page.screenshot({path:join(out,(homeRoute?'home':route.path.replace(/\//g,''))+'-mobile-menu.png'),timeout:10000});
        } finally {
          await trigger.click();
          await menu.waitFor({state:'hidden',timeout:10000});
        }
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
      // Extend the existing desktop runner with a 4K reflow check on every
      // tested, ungated page. This is an emulated viewport, not a native device.
      if (profileName === 'desktop') {
        stage = 'uhd-reflow';
        const original = page.viewportSize(), beforeUrl = page.url();
        try {
          await page.setViewportSize({width:3840,height:2160});
          result.uhd = await page.evaluate(async selector => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            await Promise.race([document.fonts.ready,new Promise(resolve => setTimeout(resolve,2000))]);
            const width = document.documentElement.clientWidth;
            const within = el => {
              if (!el) return false;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && r.left >= -2 && r.right <= width + 2;
            };
            return {viewport:[window.innerWidth,window.innerHeight],width,
              scrollWidth:document.documentElement.scrollWidth,
              mainFits:within(document.querySelector('main')),
              heroFits:within(document.querySelector(selector))};
          }, headingSelector);
          if (result.uhd.viewport[0] !== 3840 || result.uhd.viewport[1] !== 2160 ||
              result.uhd.scrollWidth > result.uhd.width + 2 || !result.uhd.mainFits ||
              !result.uhd.heroFits || page.url() !== beforeUrl) result.failures.push('4K reflow failed: ' + JSON.stringify(result.uhd));
          if (['/','/atmos/nano-climate/'].includes(route.path) || result.failures.some(s => s.startsWith('4K reflow failed'))) {
            await page.screenshot({path:join(out,file+'-4k.png'),timeout:10000});
          }
        } finally { if (original) await page.setViewportSize(original); }
      }
      stage = 'screenshot';
      await page.screenshot({ path: join(out, file + '.png'), timeout: 10000 });
      result.status = result.failures.length ? 'fail' : 'automated-pass';
    } catch (error) {
      result.failureStage = stage;
      result.failures.push(String(error.message || error).slice(0, 500));
      result.status = 'fail';
    } finally {
      console.log(JSON.stringify({ path: route.path, status: result.status, failures: result.failures, failureStage: result.failureStage, crashStage: result.crashStage, isolatedBrowser, mapProviderDiagnostics: result.mapProviderDiagnostics, climateMap: result.climateReference?.map, climateMapRetried: result.climateReference?.mapRetried, metrics: result.metrics, handoff: result.handoff, uhd: result.uhd, overflowTargets: result.overflowTargets, axeTargets: result.axe?.violations, clippedWords: result.samples.filter(s => !s.textFits) }));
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
