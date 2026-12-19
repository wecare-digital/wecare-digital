#!/usr/bin/env node
/**
 * Browser acceptance for the nine routes that overflowed at high zoom.
 * Use Playwright with an approved built preview: PUBLIC_QA_BASE=https://...
 * node scripts/verify_public_reflow.mjs
 * PUBLIC_QA_NANO_CLIMATE_ONLY=1 limits the matrix to Nano Climate.
 * No WebFont, cross-origin network requests, sign-in, messages, or payments.
 */
import assert from 'node:assert/strict';

assert.ok(process.env.PUBLIC_QA_BASE, 'Set PUBLIC_QA_BASE to an approved preview or website URL');
const base = new URL(process.env.PUBLIC_QA_BASE);
const nanoOnly = process.env.PUBLIC_QA_NANO_CLIMATE_ONLY === '1';
const localSnapshot = process.env.PUBLIC_QA_SNAPSHOT === '1' && base.href === `https://127.0.0.1:${process.env.PUBLIC_QA_PORT || '4173'}/`;
assert.ok(['http:', 'https:'].includes(base.protocol), 'Expected an HTTP(S) preview');
const { chromium } = await import('playwright').catch(() => {
  throw new Error('Install Playwright and Chromium in the QA environment');
});

const productRoutes = [
  '/elsewhere/trip/', '/elsewhere/visa/',
  '/hunar/kaushal/', '/hunar/prastuti/', '/expo-week/', '/anew/',
];
// Enquiry-only product page: it never offers Checkout ("does not authorise a payment"), so it is
// checked for reflow on its hero, not for the Checkout action.
const enquiryRoutes = ['/elsewhere/arogya-yatra/'];
const routes = [
  ...productRoutes,
  ...enquiryRoutes,
  '/atmos/nano-climate/',
  '/checkout/',
  '/checkout/?test=WCTEST2R26', // allowlisted local cart prefill, no payment initiation
  '/checkout/?contribute=1', // selects one contribution without initiating payment
];

const browser = await chromium.launch({headless: true});
const failures = [];
try {
  for (const width of [160, 320, 390, 768, 1024, 1440]) {
    for (const path of routes) {
      // Extend Nano Climate through normal phone, tablet and desktop sizes without
      // multiplying unrelated checkout/product stress scenarios.
      if ((nanoOnly || width > 320) && path !== '/atmos/nano-climate/') continue;
      // Fresh browser storage for each scenario; a test cart cannot leak.
      const context = await browser.newContext({
        viewport: {width, height: 640},
        hasTouch: width <= 1024,
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        ignoreHTTPSErrors: localSnapshot,
      });
      await context.route('**/*', route => {
        const request = route.request();
        if (new URL(request.url()).origin !== base.origin
          || request.method() !== 'GET'
          || request.resourceType() === 'font') return route.abort();
        return route.continue();
      });

      try {
        const page = await context.newPage();
        const name = `${width}px ${path}`;
        try {
          const target = new URL(path, base);
          const response = await page.goto(target.href, {waitUntil: 'domcontentloaded', timeout: 30000});
          assert.ok(response?.ok(), `${name}: non-success page response`);
          const selectedCheckout = target.searchParams.has('test') || target.searchParams.has('contribute');
          if (selectedCheckout) {
            await page.waitForURL(url=>url.pathname.replace(/\/$/,'')==='/auth'&&url.searchParams.get('return')==='/checkout/');
          } else assert.equal(new URL(page.url()).pathname, target.pathname, `${name}: wrong route`);
          const content = selectedCheckout ? '.auth-card'
            : target.pathname === '/atmos/nano-climate/' ? '.vl-live-air-context'
            : enquiryRoutes.includes(path) ? 'main h1'
            : productRoutes.includes(path) ? '.pbb .checkout-action' : '.cart-in';
          await page.locator(content).first().waitFor({state: 'visible'});
          const metrics = await page.evaluate(() => {
            const inside = (node, parent = node.parentElement) => {
              const a = node.getBoundingClientRect();
              const b = parent.getBoundingClientRect();
              return a.width > 0 && a.left >= b.left - 2 && a.right <= b.right + 2;
            };
            const climate = (() => {
              const root = document.querySelector('main.vl-page');
              if (!root) return null;
              const clock = root.querySelector('[aria-label="Climate Clock"]');
              const location = root.querySelector('.vl-live-reading-header .vl-live-air-context-item.is-location');
              const tabs = root.querySelector('.vl-live-air-toggle');
              const tabButtons = tabs ? [...tabs.querySelectorAll('[role="tab"]')] : [];
              const visible = node => node && node.getClientRects().length > 0;
              const overlaps = (a, b) => {
                const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
                return Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2
                  && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2;
              };
              const contained = (rect, box) => rect.left >= box.left - 2 && rect.right <= box.right + 2
                && rect.top >= box.top - 2 && rect.bottom <= box.bottom + 2;
              const textFits = node => {
                const box = node.getBoundingClientRect();
                const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
                while (walker.nextNode()) {
                  if (!walker.currentNode.textContent.trim()) continue;
                  const range = document.createRange();
                  range.selectNodeContents(walker.currentNode);
                  for (const rect of range.getClientRects()) if (!contained(rect, box)) return false;
                }
                return true;
              };
              const workspace = root.querySelector('.vl-live-connected-workspace');
              const map = root.querySelector('.vl-live-side-map');
              const readings = root.querySelector('.vl-live-shell');
              const current = root.querySelector('.vl-live-current-slot');
              const hero = root.querySelector('.rh-hero');
              const visual = root.querySelector('.vl-hero-visual');
              const mainInput = root.querySelector('#vl-live-search');
              const search = mainInput?.parentElement;
              const searchActions = search ? [...search.querySelectorAll('button.voice-search-mic,button.public-search-clear')].filter(visible) : [];
              const searchControls = mainInput ? [mainInput, ...searchActions] : [];
              const utilities = root.querySelector('.vl-live-integrated-utilities');
              const panels = utilities ? [...utilities.querySelectorAll(':scope > .vl-live-tool-panel')] : [];
              const clockEvents = clock ? [...clock.querySelectorAll('.vl-clock-events > div')] : [];
              const clockReadout = clock?.querySelector('.vl-clock-readout');
              const clockArch = clock?.querySelector('.vl-clock-arch');
              const clockSafe = clock?.querySelector('.vl-clock-safe-zone');
              const clockEmbedded = clock?.querySelector('.vl-clock-stage')?.classList.contains('is-embedded');
              const clockMarker = clock?.querySelector('.vl-clock-sun-marker');
              const safeClock = Boolean(clockReadout && clockArch && clockSafe && (
                clockEmbedded ? contained(clockReadout.getBoundingClientRect(),clockSafe.getBoundingClientRect()) : !overlaps(clockReadout,clockArch)
              ));
              const markerClear = !clockEmbedded || !clockMarker || (() => {
                const b = clockReadout.getBoundingClientRect(), m = clockMarker.getBoundingClientRect();
                const x = (m.left+m.right)/2, y = (m.top+m.bottom)/2;
                const distance = Math.hypot(Math.max(b.left-x,x-b.right,0),Math.max(b.top-y,y-b.bottom,0));
                return distance >= Math.max(m.width,m.height)/2;
              })();
              const heroBlock = hero?.closest('.rh-shell');
              const mapStage = map?.querySelector('.vl-live-side-map-stage');
              const locationBlock = root.querySelector('.vl-live-workspace-location');
              return {
                singleLandmarks: document.querySelectorAll('main').length === 1 && root.querySelectorAll('h1').length === 1,
                mapWorkspace: Boolean(workspace && map && readings && locationBlock && inside(map, workspace) && inside(readings, workspace) && !overlaps(map, readings) && locationBlock.getBoundingClientRect().bottom <= map.getBoundingClientRect().top + 2 && map.getBoundingClientRect().bottom <= readings.getBoundingClientRect().top + 2 && Math.abs(readings.getBoundingClientRect().width - locationBlock.getBoundingClientRect().width) <= 2),
                currentBeforeMap: Boolean(current && map && readings && inside(current, workspace) && !overlaps(current, map) && (window.innerWidth >= 1101 ? Math.abs(current.getBoundingClientRect().width-map.getBoundingClientRect().width) <= 2 : current.getBoundingClientRect().bottom <= map.getBoundingClientRect().top + 2)),
                compactType: Boolean(current && readings && parseFloat(getComputedStyle(current).getPropertyValue('--public-body-size')) === 15 && parseFloat(getComputedStyle(readings).getPropertyValue('--public-section-size')) === 22),
                mapViewport: Boolean(map && mapStage && inside(mapStage, map) && mapStage.getBoundingClientRect().height >= 238 && getComputedStyle(map).position !== 'sticky'),
                hero: Boolean(hero && visual && heroBlock && workspace && inside(hero, root) && inside(visual, root) && !overlaps(hero, visual) && !workspace.contains(heroBlock) && heroBlock.classList.contains('is-compact') && heroBlock.getBoundingClientRect().bottom <= workspace.getBoundingClientRect().top + 2),
                clock: Boolean(clock && clockReadout && clockArch && inside(clock, visual || root)
                  && inside(clockReadout, clock) && textFits(clockReadout) && inside(clockArch, clock) && safeClock && markerClear && !clockArch.querySelector('text') && clockEvents.length === 4
                  && clockEvents.every(event => inside(event) && textFits(event))),
                selectedLocation: Boolean(location && inside(location) && textFits(location)
                  && !root.querySelector('.vl-live-local-datetime')),
                tabs: Boolean(tabs && tabButtons.length === 2 && tabButtons.filter(button => button.getAttribute('aria-selected') === 'true').length === 1
                  && tabButtons.every(button => {
                    const rect = button.getBoundingClientRect();
                    return Math.abs(rect.width - 44) <= 1 && Math.abs(rect.height - 44) <= 1 && !button.textContent.trim() && Boolean(button.getAttribute('aria-label')) && Boolean(button.getAttribute('title')) && inside(button, tabs) && textFits(button)
                      && [...button.querySelectorAll('svg')].every(icon => inside(icon, button));
                  }) && !overlaps(tabButtons[0], tabButtons[1]) && location && !overlaps(location, tabs)),
                search: Boolean(search?.hasAttribute('data-public-search-field') && searchControls.length
                  && searchControls.every(control => inside(control, search))
                  && searchActions.every(button => button.getBoundingClientRect().width >= 44 && button.getBoundingClientRect().height >= 44)
                  && searchControls.every((control, i) => searchControls.slice(i + 1).every(other => !overlaps(control, other)))),
                utilities: Boolean(utilities && panels.length === 2 && panels.every(panel => inside(panel, utilities)) && !overlaps(panels[0], panels[1])),
              };
            })();
            return {
              documentWidth: document.documentElement.clientWidth,
              scrollWidth: document.documentElement.scrollWidth,
              icons: [...document.querySelectorAll('.pbb .checkout-action [data-wc-action-glyph]')].map(glyph => {
                const r = glyph.getBoundingClientRect(), button = glyph.closest('button');
                const svg = glyph.querySelector('svg');
                return Math.abs(r.width - 32) <= 1 && Math.abs(r.height - 32) <= 1
                  && Boolean(svg && inside(svg, glyph) && inside(glyph, button))
                  && getComputedStyle(glyph).borderRadius === '50%';
              }),
              checkoutFits: [...document.querySelectorAll('.cart-in')].some(el => inside(el)) && !document.querySelector('.cart-progress'),
              signedOutCheckoutFits: [...document.querySelectorAll('.auth-card')].some(el => inside(el))
                && !document.querySelector('.cart-in,.cart-review-grid,.cart-row,.cart-quote,.cart-pay-website'),
              climate,
            };
          });
          assert.equal(metrics.documentWidth, width, `${name}: viewport mismatch`);
          assert.ok(metrics.scrollWidth <= width + 2, `${name}: document is ${metrics.scrollWidth}px wide`);
          if (productRoutes.includes(path)) assert.ok(metrics.icons.length && metrics.icons.every(Boolean),
            `${name}: missing or out-of-bounds Checkout icon with fonts disabled`);
          if (path.startsWith('/checkout/') && !selectedCheckout) assert.ok(metrics.checkoutFits,
            `${name}: single-page checkout does not fit`);
          if (selectedCheckout) assert.ok(metrics.signedOutCheckoutFits,
            `${name}: signed-out checkout must redirect directly to the sign-in form`);
          if (path === '/atmos/nano-climate/') {
            assert.ok(metrics.climate, `${name}: Nano Climate layout missing`);
            // The legacy single-page layout (rollback flag) keeps its original checks. The default
            // layout is a four-tab shelf, so each panel is opened and measured on its own.
            if (await page.evaluate(() => Boolean(document.querySelector('.vl-live-legacy-workspace')))) {
              for (const [section, passed] of Object.entries(metrics.climate)) {
                assert.ok(passed, `${name}: Nano Climate ${section} failed containment or layout check`);
              }
            } else {
              for (const id of ['now', 'forecast', 'history', 'details']) {
                await page.locator(`#nc-tab-${id}`).click();
                await page.locator(`#nc-panel-${id}`).waitFor({state: 'visible'});
                const tab = await page.evaluate(tabId => {
                  const r = document.getElementById(tabId).getBoundingClientRect();
                  return {height: r.height, selected: document.getElementById(tabId).getAttribute('aria-selected')};
                }, `nc-tab-${id}`);
                assert.equal(tab.selected, 'true', `${name}: ${id} tab not selected`);
                assert.ok(tab.height >= 44, `${name}: ${id} tab is ${tab.height}px high`);
                const escaped = await page.evaluate(panelId => {
                  const panel = document.getElementById(panelId);
                  const vw = document.documentElement.clientWidth;
                  const scrolls = node => { for (let n = node.parentElement; n && n !== panel.parentElement; n = n.parentElement) {
                    if (/(auto|scroll)/.test(getComputedStyle(n).overflowX) && n.scrollWidth > n.clientWidth) return true; } return false; };
                  return [...panel.querySelectorAll('*')].filter(node => {
                    const r = node.getBoundingClientRect();
                    return r.width > 0 && (r.left < -2 || r.right > vw + 2) && !scrolls(node);
                  }).slice(0, 5).map(node => `${node.tagName.toLowerCase()}.${String(node.className).split(' ').pop()}`);
                }, `nc-panel-${id}`);
                assert.deepEqual(escaped, [], `${name}: Nano Climate ${id} panel content leaves the viewport`);
                assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2),
                  `${name}: Nano Climate ${id} panel widens the document`);
              }
            }
          }
          console.log(`PASS ${name}`);
        } catch (error) {
          failures.push(`${name}: ${error.message}`);
        }
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
assert.equal(failures.length, 0, failures.join('\n'));
