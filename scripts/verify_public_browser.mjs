#!/usr/bin/env node
/**
 * Read-only public browser smoke: desktop, tablet, phone, and foldable-like
 * viewport sizes. Requires Playwright + Chromium in the QA environment.
 * Does not submit checkout, payment, login or WhatsApp forms.
 */
import { launchQaBrowser } from './launch_qa_browser.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { installHeroTrace, verifyHeroRotation, installHeroEntranceTrace, heroEntranceIssues } from './public_hero_audit.mjs';
import { snapshotOrigin, verifyQaRevision } from './public_qa_origin.mjs';

const base = process.env.PUBLIC_QA_BASE;
if (!base) throw new Error('Set PUBLIC_QA_BASE to an approved preview or public website URL.');
const origin = new URL(base);
const snapshot = process.env.PUBLIC_QA_SNAPSHOT === '1';
if (snapshot) assert.equal(origin.href, snapshotOrigin.href, 'Snapshot QA must use the fixed TLS loopback export');
if (process.env.PUBLIC_QA_REVISION) assert.equal(origin.protocol, 'https:', 'Pinned QA requires TLS');
const startRevision = await verifyQaRevision(origin);
import { policyForPublicPath } from './product_policy_expectations.mjs';
const shopDraftSkus = new Map(JSON.parse(await readFile(new URL('../src/content/cataloguePricing20261207.json',import.meta.url),'utf8')).filter(row=>row.status==='draft').map(row=>[row.slug,row.sku]));
for(const row of JSON.parse(await readFile(new URL('../src/content/bharatSearchCatalogue.json',import.meta.url),'utf8')))shopDraftSkus.set('bharat-search-'+row.pageId,row.sku);
const shopDisplayRows=new Map(JSON.parse(await readFile(new URL('../src/content/shopCatalogueDisplay.json',import.meta.url),'utf8')).map(row=>[row.slug,row]));
if (!['http:', 'https:'].includes(origin.protocol)) throw new Error('HTTP(S) base required');
const output = process.env.PUBLIC_QA_OUTPUT || join(tmpdir(), 'wecare-public-qa-' + Date.now());
await mkdir(output, {recursive: true});
const playwright = await import('playwright').catch(() => {
  throw new Error('Install Playwright and the requested browser engines in the QA environment; no production dependency is required.');
});
const engineNames = (process.env.PUBLIC_QA_ENGINES || 'chromium').split(',').map(name => name.trim()).filter(Boolean);
for (const engine of engineNames) assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), 'Unknown browser engine: ' + engine);
assert.ok(engineNames.length, 'Select at least one browser engine');
const menuOnly = process.env.PUBLIC_QA_MENU_ONLY === '1';
const baselineOnly = process.env.PUBLIC_QA_BASELINE_ONLY === '1';
const interactionsOnly = process.env.PUBLIC_QA_INTERACTIONS_ONLY === '1';
assert.ok([menuOnly, baselineOnly, interactionsOnly].filter(Boolean).length <= 1, 'Choose one focused QA mode');
const requestedRoute = process.env.PUBLIC_QA_ROUTE;
const normalizedRoute = requestedRoute ? new URL(requestedRoute, origin).pathname.replace(/\/+$/, '') || '/' : null;
if (requestedRoute) assert.equal(new URL(requestedRoute, origin).origin, origin.origin, 'QA route must use the approved origin');
const devices = [
  ['desktop', 1440, 900, false],
  ['tablet-portrait', 768, 1024, true],
  ['tablet-landscape', 1024, 768, true],
  ['mobile', 390, 844, true],
  ['fold-cover', 320, 800, true],
  ['fold-unfolded', 720, 900, true],
  ['mobile-reduced-motion', 390, 844, true, 'reduce'],
];
const routes = [
  {path: '/', name: 'home'},
  {path: '/shop/', name: 'shop', input: '#shop-q', query: 'visa'},
  {path: '/terms/', name: 'terms', input: 'input[aria-label="Search this page"]', query: 'refund'},
  {path: '/privacy/', name: 'privacy', input: 'input[aria-label="Search this page"]', query: 'personal data'},
  {path: '/blog/', name: 'blog', input: '#blog-q', query: 'integrity'},
  {path: '/anew/', name: 'anew', input: '#pbp-q', query: 'integrity'},
  {path: '/atmos/nano-climate/', name: 'atmos-nano-climate', input: 'input[type="search"][aria-label="Search places"]', query: 'Delhi'}, // shelf place search since #3261 (84bd0f466)
  {path: '/orders/', name: 'orders'},
];
// The generated public catalogue is the route inventory; every registered page
// is checked, not just the initial sample. Home deliberately avoids a brand-only
// duplicate of its header. Upcoming pages are not indexed, but are real routes.
const { pages: publicPages } = JSON.parse(await readFile(new URL('../config/public-pages.json', import.meta.url), 'utf8'));
const specialEyebrows = {
  '/': null,
  '/contact': 'Requests by WECARE.DIGITAL',
  '/blog': 'Blog by WECARE.DIGITAL',
  '/shop': 'Shop by WECARE.DIGITAL',
  // Signed-out visitors are redirected to /auth?return=/orders/ (F004, #2577).
  '/orders': 'Customer account by WECARE.DIGITAL',
  '/terms': 'Terms of Service by WECARE.DIGITAL',
  '/privacy': 'Privacy Policy by WECARE.DIGITAL',
};
const expected = new Map(publicPages.map(({ path, name }) => [
  path, Object.hasOwn(specialEyebrows, path) ? specialEyebrows[path] : name + ' by WECARE.DIGITAL',
]));
for (const [path, eyebrow] of [
  ['/get-kosh', 'GetKosh by WECARE.DIGITAL'],
  ['/udyam-bids', 'UdyamBids by WECARE.DIGITAL'],
  ['/auth', 'Customer account by WECARE.DIGITAL'],
  ['/checkout', 'Checkout by WECARE.DIGITAL'],
  ['/atmos/mattercount', 'MatterCount by WECARE.DIGITAL'],
]) expected.set(path, eyebrow);
for (const [path, eyebrow] of expected) {
  const url = path === '/' ? '/' : path + '/';
  const existing = routes.find(route => route.path === url);
  if (existing) existing.eyebrow = eyebrow;
  else routes.push({path: url, name: path.slice(1).replaceAll('/', '-'), eyebrow});
}
const selectedRoutes = normalizedRoute ? routes.filter(route => (route.path.replace(/\/+$/, '') || '/') === normalizedRoute)
  : menuOnly ? routes.filter(route => ['/', '/hilos/', '/shop/', '/terms/'].includes(route.path))
  : interactionsOnly ? routes.filter(route => route.path === '/' || route.path === '/shop/' || route.input) : routes;
assert.ok(selectedRoutes.length, 'No registered QA route matches ' + normalizedRoute);
const focusedDevices = [
  ['desktop-4k', 3840, 2160, false],
  ['desktop-2560', 2560, 1440, false], ['desktop-1920', 1920, 1080, false],
  ['laptop-1280', 1280, 800, false], ['desktop-short', 1280, 600, false],
  ['tablet-large', 834, 1194, true], ['phone-360', 360, 800, true],
  ['phone-375', 375, 812, true], ['phone-412', 412, 915, true],
  ['phone-430', 430, 932, true], ['phone-landscape', 844, 390, true],
  ['fold-280', 280, 653, true], ['reflow-stress-160', 160, 640, true, 'reduce'],
];
const matrix = process.env.PUBLIC_QA_STANDARD_MATRIX === '1' ? devices : normalizedRoute || menuOnly || baselineOnly || interactionsOnly ? [...devices, ...focusedDevices] : devices;
async function assertFlushSearchLabel(parent, name) {
  const bounds = await parent.evaluate(el => {
    const label = el.querySelector(':scope > [data-public-field-label-row] > [data-public-field-label]');
    if (!label) return null;
    const row=label.parentElement.getBoundingClientRect(), l=label.getBoundingClientRect(), r=el.getBoundingClientRect(), style=getComputedStyle(el);
    const controls=[...el.querySelectorAll(':scope > input,:scope > button.public-search-clear,:scope > button.voice-search-mic,:scope > .voice-search-status.is-active')].filter(node=>node.getClientRects().length).map(node=>node.getBoundingClientRect());
    return {top:l.top-r.top-parseFloat(style.borderTopWidth),
      start:style.direction==='rtl'?r.right-l.right-parseFloat(style.borderRightWidth):l.left-r.left-parseFloat(style.borderLeftWidth),
      below:row.bottom-l.bottom, radius:getComputedStyle(label).borderStartStartRadius,
      labelPadding:getComputedStyle(label).paddingBlockStart,
      inputMin:getComputedStyle(el.querySelector(':scope > input')).minBlockSize,
      controlMin:controls.every(c=>c.height>=43.5),
      overlaps:controls.some(c=>c.top<row.bottom-1)};
  });
  assert.ok(bounds,name+': permanent shared search tab exists');
  assert.ok(Math.abs(bounds.top)<=1&&Math.abs(bounds.start)<=1,name+': no gap to frame at top and logical start '+JSON.stringify(bounds));
  assert.ok(Math.abs(bounds.below)<=1&&!bounds.overlaps,name+': label row has no baseline gap or control overlap');
  assert.equal(bounds.radius,'11px',name+': tab follows the 13px shell inner corner');
  assert.equal(bounds.labelPadding,'2px',name+': compact label chrome');
  assert.equal(bounds.inputMin,'44px',name+': shared native input minimum');
  assert.ok(bounds.controlMin,name+': compact content and accessory targets remain at least 44px');
}
async function assertSharedSearchGeometry(field, name, withFeedback = false) {
  await assertFlushSearchLabel(field.locator('..'),name);
  const geometry = await field.evaluate(async (el, withFeedback) => {
    const parent = el.parentElement;
    // Sample settled shared-shell and control styles, not the retired input-only underline.
    await Promise.all([...el.getAnimations(), ...parent.getAnimations()].map(animation => animation.finished.catch(() => {})));
    const box = parent.getBoundingClientRect();
    const controls = [el, ...parent.querySelectorAll('button.public-search-clear, button.voice-search-mic')].filter(node => node.getClientRects().length);
    const feedback = withFeedback ? parent.querySelector('.voice-search-status.is-visible') : null;
    if (feedback) controls.push(feedback);
    const rects = controls.map(node => {const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,radius:getComputedStyle(node).borderRadius,mic:node.classList.contains('voice-search-mic'),bg:getComputedStyle(node).backgroundColor};});
    const style = getComputedStyle(el), shell = getComputedStyle(parent);
    const tokenColor=name=>{
      const sample=document.createElement('span');
      sample.style.cssText='display:none;color:var('+name+')';parent.appendChild(sample);
      const value=getComputedStyle(sample).color;sample.remove();return value;
    };
    return {box:{left:box.left,right:box.right,top:box.top,bottom:box.bottom},rects,hasFeedback:!!feedback,marked:parent.hasAttribute('data-public-search-field'),
      hasLeadingIcon:parent.hasAttribute('data-public-search-icon') || !!parent.querySelector('.public-search-icon'),
      startPadding:parseFloat(style.paddingInlineStart),
      nonHome:!!document.querySelector('[data-public-auth-button-theme="active"]'),
      focused:el === document.activeElement, forcedColors:matchMedia('(forced-colors: active)').matches,
      outlineStyle:style.outlineStyle, outlineWidth:style.outlineWidth, focusShadow:style.boxShadow, caretColor:style.caretColor,
      straightFocus:parent.matches('.nav-search-field,.lgd-search-field'),focusImage:style.backgroundImage,focusSize:style.backgroundSize,
      topColor:shell.borderTopColor, topWidth:shell.borderTopWidth, underlineWidth:shell.borderBottomWidth,
      shellBackground:shell.backgroundColor, shellImage:shell.backgroundImage, shellOutline:shell.outlineWidth, shellOutlineColor:shell.outlineColor, shellOutlineStyle:shell.outlineStyle, inputColor:style.color, contentWidth:parent.clientWidth-parseFloat(shell.paddingLeft)-parseFloat(shell.paddingRight),
      radius:style.borderRadius, shellRadius:shell.borderRadius, shellFocused:parent.matches(':focus-within'),focusVisible:el.matches(':focus-visible'),
      inputBackground:style.backgroundColor, inputUnderline:style.borderBottomColor, inputUnderlineWidth:style.borderBottomWidth,
      lime:tokenColor('--public-brand-lime'), focusInk:tokenColor('--public-search-focus-underline'),
      placeholderOpacity:getComputedStyle(el,'::placeholder').opacity, hasPlaceholder:el.hasAttribute('placeholder'),voicePrompt:!!parent.querySelector(':scope > button[data-voice-search-mic="true"]')&&!el.hasAttribute('data-public-selected-placeholder')};
  }, withFeedback);
  if (withFeedback) assert.ok(geometry.hasFeedback, name + ': failure did not render a visible status row');
  assert.ok(geometry.marked, name + ': missing shared search layout');
  assert.ok(!geometry.hasLeadingIcon, name + ': leading search icon must be absent');
  assert.ok(geometry.startPadding <= 12, name + ': reserved magnifier padding remains');
  assert.equal(geometry.radius, '10px', name + ': rounded search input');
  assert.equal(geometry.shellRadius, '13px', name + ': rounded search shell');
  assert.equal(geometry.underlineWidth, '2px', name + ': stable frame edge');
  assert.equal(geometry.topWidth,'2px',name+': stable top edge');
  if (geometry.hasPlaceholder && geometry.voicePrompt) assert.equal(geometry.placeholderOpacity,'1',name + ': shared voice-search prompt visible');
  else if (geometry.focused && geometry.hasPlaceholder) assert.equal(geometry.placeholderOpacity,'0',name + ': text-only or selected-location focused hint remains hidden');
  if (!geometry.forcedColors) {
    assert.equal(geometry.inputBackground,'rgba(0, 0, 0, 0)',name + ': input shares shell surface');
    assert.ok(parseFloat(geometry.inputUnderlineWidth)===0||geometry.inputUnderline==='rgba(0, 0, 0, 0)',name + ': no duplicate input underline');
    assert.equal(geometry.topColor,geometry.shellFocused?geometry.lime:'rgba(0, 0, 0, 0)',name+': stable transparent idle and lime active perimeter');
    assert.equal(geometry.shellBackground,geometry.shellFocused?'rgb(235, 245, 210)':'rgb(243, 249, 224)',name+': idle and active surfaces');
    assert.equal(geometry.shellImage,'none',name+': flat surface');
    assert.equal(geometry.inputColor,'rgb(26, 58, 42)',name+': forest text');
    assert.equal(geometry.shellOutlineStyle,'none',name+': no redundant search focus ring');
    if(geometry.focusVisible){
      assert.equal(geometry.focusShadow,'none',name+': no long input underline');assert.match(geometry.focusImage,/linear-gradient/);assert.equal(geometry.focusSize,'24px 2px',name+': short contrasting focus indicator');
    }
    if (geometry.focused) {
      assert.ok(geometry.outlineStyle === 'none' || parseFloat(geometry.outlineWidth) === 0, name + ': no redundant input focus box');
      if(!geometry.focusVisible)assert.equal(geometry.focusShadow,'none',name + ': no redundant pointer focus shadow');
      assert.equal(geometry.caretColor,'rgb(26, 58, 42)',name + ': visible forest typing caret');
    }
  } else if(geometry.focused) {
    assert.ok(parseFloat(geometry.outlineWidth)>=2 && geometry.outlineStyle!=='none',name + ': forced-colors input focus visible');
  }
  for (const [i, a] of geometry.rects.entries()) {
    assert.ok(a.left >= geometry.box.left - 2 && a.right <= geometry.box.right + 2 && a.top >= geometry.box.top - 2 && a.bottom <= geometry.box.bottom + 2, name + ': search control leaves row');
    if (withFeedback && i === geometry.rects.length - 1) {
      assert.ok(a.width >= geometry.contentWidth - 2 && a.height > 1, name + ': failure status does not fill its own row');
    } else if (i > 0) {
      assert.ok(a.width >= 44 && a.height >= 44, name + ': search action touch size');
      assert.equal(a.radius,'50%',name + ': search accessory geometry');
      if(a.mic&&!geometry.forcedColors)assert.equal(a.bg,'rgb(209, 244, 112)',name+': lime microphone');
    }
    for (const b of geometry.rects.slice(i+1)) {
      assert.ok(a.right <= b.left+1 || b.right <= a.left+1 || a.bottom <= b.top+1 || b.bottom <= a.top+1, name + ': search controls overlap');
    }
  }
}

// The legal sidebar is narrower than the global menu, but its real controls
// must share a row at supported viewport widths. Voice feedback can still use
// a separate row; check the full-width toolbar, always-available list and stable number accents.
async function assertLegalSearchToolbar(field, name) {
  const geometry = await field.evaluate(el => {
    const shell = el.parentElement;
    const panel = el.closest('.lgd-toc');
    const toolbar = panel.querySelector('.lgd-toc-search');
    const toggle = panel.querySelector('.lgd-toc-summary,.lgd-toc-show,.lgd-toc-hide,[aria-label="Toggle legal section list"]');
    const list = panel.querySelector('.lgd-toc-list');
    const rect = node => node?.getBoundingClientRect();
    const input = rect(el), frame = rect(shell), header = rect(toolbar), contents = rect(list);
    const accessories = [...shell.querySelectorAll('button.public-search-clear,button.voice-search-mic')]
      .filter(node => node.getClientRects().length).map(rect);
    const centerY = r => (r.top + r.bottom) / 2;
    const palette = ['#f8d477','#d8b8f7','#acdf9e','#93c5fd','#d1f470'];
    const numbered = [...(list?.querySelectorAll(':scope > li') || [])]
      .map(row => row.querySelector('.lgd-toc-num')).filter(Boolean);
    return {
      noLeadingIcon: toolbar.children.length === 1 && toolbar.firstElementChild === shell,
      row: input.width > 0 && accessories.every(r => Math.abs(centerY(r) - centerY(input)) <= 2),
      fullWidth: Math.abs(frame.left - header.left) <= 1 && Math.abs(frame.right - header.right) <= 1,
      noContentsToggle: !toggle,
      contentsBelow: !!contents?.height && contents.top >= frame.bottom - 1,
      scrollableList: !!list && getComputedStyle(list).overflowY === 'auto'
        && Number.isFinite(parseFloat(getComputedStyle(list).maxHeight))
        && (innerWidth >= 1100 || contents.height <= 322),
      palette: numbered.every(node => {
        const number = Number(node.textContent.trim().split('.')[0]);
        return getComputedStyle(node).getPropertyValue('--lgd-index-accent').trim().toLowerCase()
          === palette[(number - 1) % palette.length];
      }),
    };
  });
  for (const [check, passed] of Object.entries(geometry)) {
    assert.ok(passed, name + ': legal search toolbar ' + check + ' ' + JSON.stringify(geometry));
  }
}

async function verifyMenu(page, name, width, height, touch) {
  const trigger = page.getByRole('button', {name: 'Open navigation', exact: true});
  const nav = page.getByRole('navigation', {name: 'Public navigation'});
  const field = nav.getByRole('searchbox', {name: 'Search navigation'});
  const assertBounds = async () => {
    await page.waitForFunction(() => {
      const el = document.getElementById('public-navigation-menu');
      if (!el || !el.classList.contains('open')) return false;
      const box = el.getBoundingClientRect();
      const v = window.visualViewport;
      const x = v?.offsetLeft || 0, y = v?.offsetTop || 0;
      return box.width > 0 && box.height > 0 && box.left >= x - 2 && box.top >= y - 2
        && box.right <= x + (v?.width || document.documentElement.clientWidth) + 2
        && box.bottom <= y + (v?.height || window.innerHeight) + 2;
    }, null, {timeout: 5000});
  };
  const triggerBox = await trigger.boundingBox();
  const cartBox = await page.locator('.hdr-cart').boundingBox();
  assert.ok(triggerBox && triggerBox.width >= 44 && triggerBox.height >= 44, name + ': menu tap target');
  assert.ok(cartBox && cartBox.width >= 44 && cartBox.height >= 44, name + ': cart tap target');
  assert.ok(triggerBox.x + triggerBox.width <= cartBox.x + 1 || cartBox.x + cartBox.width <= triggerBox.x + 1, name + ': overlapping header controls');
  await trigger.click();
  await nav.waitFor({state: 'visible'});
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  const arrowColor = await trigger.locator('.nav-trigger-icon').evaluate(el => getComputedStyle(el).fill);
  assert.equal(arrowColor, 'rgb(26, 58, 42)', name + ': navigation trigger arrow color');
  const chevrons = await nav.locator('.nav-row-chevron:visible').evaluateAll(els => els.map(el => getComputedStyle(el).fill));
  assert.ok(chevrons.every(color => color === arrowColor), name + ': inconsistent navigation chevron color');
  await assertBounds();
  await page.screenshot({path: join(output, name + '-menu.png')});
  const row = nav.locator('.nav-item:visible').first();
  const rowBox = await row.boundingBox();
  assert.ok(rowBox && rowBox.height >= 44 && rowBox.width >= 44, name + ': navigation row target');
  assert.ok(await row.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 18), name + ': navigation text too small');
  const family = nav.locator('.nav-family-label').filter({hasText: 'Elsewhere'}).first();
  if (await family.count()) {
    const before = await family.getAttribute('aria-expanded');
    await family.click();
    assert.notEqual(await family.getAttribute('aria-expanded'), before, name + ': submenu did not toggle');
  }
  if (width === 844 && height === 390) {
    // A landscape rail can show fewer than two complete rows. Direct pointer
    // coordinates (not locator.click's automatic reveal) reproduce the reported
    // scroll jump, including native focus and a closing sibling above the target.
    const rail = nav.locator('.nav-products-scroll');
    await page.waitForTimeout(400);
    for (const [label, tap] of [['Dastavez', touch], ['Elsewhere', false]]) {
      const target = rail.getByRole('button', {name: label, exact: true});
      await target.evaluate(el => {
        const rail = el.closest('.nav-products-scroll');
        const content = rail.closest('.nav-content');
        content.scrollTop += rail.getBoundingClientRect().top - content.getBoundingClientRect().top - 12;
        const row = el.getBoundingClientRect(), box = rail.getBoundingClientRect();
        rail.scrollTop += row.top + row.height / 2 - box.top - box.height / 2;
      });
      await page.waitForTimeout(100);
      const before = await target.evaluate(el => {
        const box = el.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        return {x, y, top: box.top, hit: document.elementFromPoint(x, y)?.closest('button') === el};
      });
      assert.ok(before.hit, name + ': landscape product row must be tappable: ' + label);
      if (tap) await page.touchscreen.tap(before.x, before.y);
      else await page.mouse.click(before.x, before.y);
      await target.waitFor({state: 'visible'});
      await page.waitForTimeout(450);
      const after = await target.evaluate(el => el.getBoundingClientRect().top);
      assert.ok(Math.abs(after - before.top) <= 1.5, name + ': landscape disclosure moved ' + (after - before.top) + 'px: ' + label);
      assert.equal(await target.getAttribute('aria-expanded'), 'true');
      assert.equal(await rail.locator(':scope > .nav-tree-item > button[aria-expanded="true"]').count(), 1);
    }
  }
  await field.fill('Drafting');
  await nav.getByRole('link', {name: /Drafting/i}).first().waitFor({state: 'visible'});
  await assertBounds();
  const clear = nav.getByRole('button', {name: 'Clear search', exact: true});
  const clearBox = await clear.boundingBox();
  assert.ok(clearBox && clearBox.width >= 44 && clearBox.height >= 44, name + ': clear target');
  await assertSharedSearchGeometry(field, name);
  await clear.click();
  assert.equal(await field.inputValue(), '', name + ': clear query');
  assert.ok(await field.evaluate(el => el === document.activeElement), name + ': clear focus');
  await field.fill('zzzzzzzzzzzzzzzz');
  await nav.getByText('No matching page.', {exact: false}).waitFor({state: 'visible'});
  assert.equal(await nav.locator('.nav-empty button').count(), 0, name + ': no canned example searches in an empty menu');
  if (touch && height >= 390) {
    // Resized viewport is a keyboard-size stress approximation, not native IME testing.
    await page.setViewportSize({width, height: Math.max(220, Math.floor(height * .6))});
    try { await assertBounds(); }
    finally { await page.setViewportSize({width, height}); }
  }
  await field.press('Escape');
  assert.equal(await field.inputValue(), '', name + ': Escape clears query');
  await field.press('Escape');
  await nav.waitFor({state: 'hidden'});
  assert.ok(await trigger.evaluate(el => el === document.activeElement), name + ': navigation focus recovery');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  await trigger.click();
  await field.focus();
  await page.locator('.hdr-cart').focus();
  await nav.waitFor({state: 'hidden'});
  assert.ok(await page.locator('.hdr-cart').evaluate(el => el === document.activeElement), name + ': outside focus was stolen');
}

// Fixtures deliberately replace permission and language catalogue calls. No
// microphone is accessed, no translation POST is permitted, and no contact,
// order, login or payment control is activated.
async function installInteractionFixtures(page) {
  let translationAttempted = false;
  await page.route('**/site-language/languages', route => route.fulfill({
    json: {languages: [
      {code:'en',name:'English'}, {code:'ar',name:'Arabic'},
      {code:'bn',name:'Bengali'}, {code:'hi',name:'Hindi'},
      {code:'mr',name:'Marathi'}, {code:'ta',name:'Tamil'},
    ]},
    headers: {'access-control-allow-origin':'*'},
  }));
  await page.route('**/site-language/translate*', route => {
    translationAttempted = true;
    return route.abort();
  });
  await page.addInitScript(() => {
    class DeniedSpeechRecognition {
      start() { queueMicrotask(() => {
        if (window.__publicVoiceAcceptFixture === true) this.onstart?.();
        else { this.onerror?.({error:'not-allowed'}); this.onend?.(); }
      }); }
      stop() { queueMicrotask(() => this.onend?.()); }
      abort() { queueMicrotask(() => this.onend?.()); }
    }
    Object.defineProperty(window, 'SpeechRecognition', {value:DeniedSpeechRecognition, configurable:true});
  });
  return () => assert.equal(translationAttempted, false, 'QA must not request translation');
}

async function assertSharedAccessoryPaint(parent, name) {
  for(const action of await parent.locator('button.public-search-clear:visible,button.voice-search-mic:visible').all()){
    const paint=()=>action.evaluate(el=>{const s=getComputedStyle(el);return {bg:s.backgroundColor,ink:s.color,clip:s.backgroundClip,padding:s.padding,width:s.inlineSize,height:s.blockSize,forced:matchMedia('(forced-colors: active)').matches,disabled:el.matches(':disabled,[aria-disabled="true"]')};});
    const idle=await paint();
    if(idle.forced)continue;
    assert.equal(idle.bg,'rgb(209, 244, 112)',name+': lime accessory disc');
    assert.equal(idle.ink,'rgb(26, 58, 42)',name+': original forest glyph');
    assert.equal(idle.clip,'content-box',name+': inset circle');
    assert.equal(idle.padding,'6px',name+': approved 32px inset');
    assert.equal(idle.width,'44px',name+': retained tap target width');
    assert.equal(idle.height,'44px',name+': retained tap target height');
    if(!idle.disabled){await action.hover();assert.deepEqual(await paint(),idle,name+': stable accessory paint and geometry on hover');}
  }
}

async function assertApprovedVoiceWaveform(parent, name) {
  const wave = parent.locator('.voice-search-status.is-active .voice-search-waves');
  await wave.waitFor({state:'visible'});
  assert.equal(await wave.getAttribute('aria-hidden'),'true',name+': decorative waveform is hidden from assistive technology');
  const bars=await wave.locator('i').evaluateAll(elements=>elements.map(el=>{
    const s=getComputedStyle(el);
    return {color:s.backgroundColor,width:s.inlineSize,height:s.blockSize,radius:s.borderRadius,animation:s.animationName,forced:matchMedia('(forced-colors: active)').matches,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
  }));
  assert.equal(bars.length,3,name+': three original waveform bars');
  assert.deepEqual(bars.map(b=>b.height),['16px','22px','16px'],name+': unchanged waveform heights');
  for(const b of bars){
    assert.equal(b.width,'4px',name+': unchanged waveform width');
    assert.equal(b.radius,'4px',name+': unchanged rounded waveform');
    if(!b.forced)assert.equal(b.color,'rgb(178, 217, 76)',name+': approved Option B lime waveform');
    assert.equal(b.animation,b.reduced?'none':'public-voice-wave',name+': waveform respects reduced motion');
  }
}

async function verifyVoiceFallback(page, route, name) {
  let field;
  if (route.input) field = page.locator(route.input);
  else {
    await page.getByRole('button', {name:'Open navigation',exact:true}).click();
    field = page.getByRole('navigation', {name:'Public navigation'}).getByRole('searchbox', {name:'Search navigation'});
  }
  const parent = route.input ? field.locator('..') : page.locator('.nav-search-field');
  await field.fill(route.query || 'Drafting');
  const value = await field.inputValue();
  await assertFlushSearchLabel(parent,name+' typing');
  await assertSharedAccessoryPaint(parent,name);
  // Exercise the real component's recognition state machine, using the
  // test-only recognition double so no actual microphone is activated.
  const voice=parent.locator('button.voice-search-mic');
  await voice.waitFor({state:'visible'});
  const voiceSkin=()=>voice.evaluate(async el=>{await Promise.all(el.getAnimations().filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{})));const s=getComputedStyle(el);return {bg:s.backgroundColor,color:s.color,forced:matchMedia('(forced-colors: active)').matches};});
  const microphoneSize=()=>voice.locator('svg').evaluate(el=>{const s=getComputedStyle(el);return [s.inlineSize,s.blockSize];});
  const idle=await voiceSkin();
  assert.deepEqual(await microphoneSize(),['24px','24px'],name+': original microphone SVG size');
  if(!idle.forced){assert.equal(idle.bg,'rgb(209, 244, 112)',name+': microphone uses approved lime fill');assert.equal(idle.color,'rgb(26, 58, 42)',name+': contrasting microphone glyph');}
  await voice.hover();
  if(!idle.forced)assert.deepEqual(await voiceSkin(),idle,name+': microphone stays lime on hover');
  await page.evaluate(()=>{window.__publicVoiceAcceptFixture=true;});
  try{
    await voice.click();
    await parent.getByText('Listening…',{exact:true}).waitFor({state:'visible'});
    assert.equal(await field.isVisible(),false,name+': inline listening state replaces only visual input');
    assert.equal(await parent.locator('.voice-search-status.is-active').count(),1,name+': a single inline status');
    await assertApprovedVoiceWaveform(parent,name);
    await assertFlushSearchLabel(parent,name+' listening');
    assert.equal(await voice.getAttribute('aria-pressed'),'true',name+': microphone listening state');
    assert.equal(await voice.locator('svg rect.voice-search-mic-glyph').count(),1,name+': real Stop glyph');
    const stopGlyph=await voice.locator('svg rect.voice-search-mic-glyph').evaluate(el=>({x:el.getAttribute('x'),y:el.getAttribute('y'),width:el.getAttribute('width'),height:el.getAttribute('height'),rx:el.getAttribute('rx')}));
    assert.deepEqual(stopGlyph,{x:'280',y:'-680',width:'400',height:'400',rx:'24'},name+': original Stop geometry unchanged');
    await assertSharedAccessoryPaint(parent,name+' listening');
    const listening=await voiceSkin();
    if(!idle.forced)assert.deepEqual(listening,idle,name+': identical idle and listening colour');
    await voice.click();
    await page.waitForFunction(el=>el.getAttribute('aria-pressed')==='false',await voice.elementHandle());
    assert.equal(await voice.locator('svg path.voice-search-mic-glyph').count(),1,name+': microphone glyph restored');
    assert.deepEqual(await microphoneSize(),['24px','24px'],name+': original mic size restored after stopping');
    if(!idle.forced)assert.deepEqual(await voiceSkin(),idle,name+': lime microphone restored after stopping');
    assert.equal(await field.inputValue(),value,name+': cancellation preserves query');
  }finally{await page.evaluate(()=>{window.__publicVoiceAcceptFixture=false;});}
  await voice.click();
  const feedback = parent.locator('.voice-search-status.is-visible');
  await feedback.waitFor({state:'visible'});
  assert.equal(await feedback.innerText(), 'Microphone access is unavailable. Check your permissions or type your search.', name + ': permission-specific fallback');
  assert.equal(await feedback.getAttribute('role'), 'status', name + ': missing voice status semantics');
  assert.equal(await feedback.getAttribute('aria-atomic'), 'true', name + ': incomplete announcement');
  const mic = parent.locator('button.voice-search-mic');
  const statusId = await feedback.getAttribute('id');
  assert.ok(statusId, name + ': status has no id');
  assert.equal(await mic.getAttribute('aria-describedby'), statusId, name + ': microphone status not linked');
  assert.equal(await mic.getAttribute('aria-pressed'), 'false', name + ': microphone remains active after denial');
  assert.equal(await field.inputValue(), value, name + ': permission denial changed query');
  if(!idle.forced)assert.deepEqual(await voiceSkin(),idle,name+': microphone stays lime after permission denial');
  await assertSharedSearchGeometry(field, name, true);
  await parent.getByRole('button', {name:'Clear search',exact:true}).click();
  assert.equal(await field.inputValue(), '', name + ': typed fallback clear');
  assert.ok(await field.evaluate(el => el === document.activeElement), name + ': typed fallback focus');
  if (!route.input) await field.press('Escape');
}

async function verifySupport(page, name, width, height) {
  const dock = page.locator('.wc-langbar');
  const chip = dock.locator('.wc-chip');
  const panel = dock.locator('.wc-panel');
  const field = dock.getByRole('combobox', {name:'Search language'});
  const assertBounds = async () => {
    await page.waitForFunction(() => {
      const el = document.querySelector('.wc-langbar');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const v = window.visualViewport;
      const x = v?.offsetLeft || 0, y = v?.offsetTop || 0;
      return r.width > 0 && r.height > 0 && r.left >= x-2 && r.top >= y-2
        && r.right <= x+(v?.width || document.documentElement.clientWidth)+2
        && r.bottom <= y+(v?.height || document.documentElement.clientHeight)+2;
    }, null, {timeout:5000});
  };
  await chip.waitFor({state:'visible'});
  await chip.click();
  await field.waitFor({state:'visible'});
  await assertBounds();
  // Language widget uses the same real recognition lifecycle and picker skin.
  // A test-only double avoids opening a microphone or sending provider requests.
  const search=panel.locator('.wc-search');
  await assertFlushSearchLabel(search,name+' language picker opening');
  const voice=search.locator('button.voice-search-mic');
  await voice.waitFor({state:'visible'});
  await page.evaluate(()=>{window.__publicVoiceAcceptFixture=true;});
  try{
    await voice.click();
    await search.getByText('Listening…',{exact:true}).waitFor({state:'visible'});
    await assertApprovedVoiceWaveform(search,name+' language picker');
    await assertFlushSearchLabel(search,name+' language picker listening');
    await assertSharedAccessoryPaint(search,name+' language picker listening');
    assert.equal(await voice.getAttribute('aria-pressed'),'true',name+': language picker listening');
    await voice.click();
    await page.waitForFunction(el=>el.getAttribute('aria-pressed')==='false',await voice.elementHandle());
    await field.waitFor({state:'visible'});
    assert.equal(await field.inputValue(),'',name+': stopping voice preserves language query');
    await field.focus();
  }finally{await page.evaluate(()=>{window.__publicVoiceAcceptFixture=false;});}
  await field.fill('zzzzzzzz');
  await dock.getByText('No language matches that.', {exact:true}).waitFor({state:'visible'});
  await assertFlushSearchLabel(search,name+' language picker typing');
  await assertSharedAccessoryPaint(search,name+' language picker typing');
  await dock.getByRole('button', {name:'Clear search',exact:true}).click();
  assert.equal(await field.inputValue(), '', name + ': language query clear');
  assert.ok(await field.evaluate(el => el === document.activeElement), name + ': language clear focus');
  await field.press('ArrowDown');
  assert.ok(await field.evaluate(el => !!document.getElementById(el.getAttribute('aria-activedescendant') || '')), name + ': missing active language');
  // The picker retains its recessed surface and caret without a dark perimeter.
  const underline = await field.evaluate(async el => {
    const wrap = el.closest('.wc-search');
    await Promise.all(wrap.getAnimations().map(animation => animation.finished.catch(() => {})));
    const style = getComputedStyle(wrap);
    return {
      color: style.outlineColor,
      outline:style.outlineWidth,outlineStyle:style.outlineStyle,caretColor:getComputedStyle(el).caretColor,
      bg:style.backgroundColor,borderColor:style.borderTopColor,focusVisible:el.matches(':focus-visible'),inputShadow:getComputedStyle(el).boxShadow,focusSize:getComputedStyle(el).backgroundSize,focusImage:getComputedStyle(el).backgroundImage,
      widths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
      shadow: style.boxShadow,
      forced: matchMedia('(forced-colors: active)').matches,
    };
  });
  if (!underline.forced) {
    assert.equal(underline.outlineStyle,'none');
    if(underline.focusVisible){assert.equal(underline.inputShadow,'none');assert.equal(underline.focusSize,'24px 2px');assert.match(underline.focusImage,/linear-gradient/);}
    assert.equal(underline.bg,'rgb(235, 245, 210)');
    assert.equal(underline.borderColor,'rgb(209, 244, 112)');
    assert.equal(underline.caretColor,'rgb(26, 58, 42)',name + ': visible language search caret');
    assert.equal(await field.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'1',name + ': approved language search prompt visible when focused');
    assert.deepEqual(underline.widths, ['2px', '2px', '2px', '2px'], name + ': stable picker perimeter');
    assert.equal(underline.shadow,'none', name + ': flat language search');
  }
  if (height >= 390) {
    // Resizing is only a keyboard-size approximation; no native IME claim.
    await page.setViewportSize({width,height:Math.max(220,Math.floor(height*.6))});
    try { await assertBounds(); }
    finally { await page.setViewportSize({width,height}); }
  }
  await page.evaluate(() => { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; });
  try {
    await assertBounds();
    await assertFlushSearchLabel(search,name+' language picker RTL');
    await page.waitForFunction(() => {
      const r = document.querySelector('.wc-langbar')?.getBoundingClientRect();
      const v = window.visualViewport;
      return !!r && r.left - (v?.offsetLeft || 0) <= 22;
    }, null, {timeout:5000});
  } finally { await page.evaluate(() => { document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; }); }
  await field.press('Escape');
  await panel.waitFor({state:'hidden'});
  assert.ok(await chip.evaluate(el => el === document.activeElement), name + ': language Escape focus');
  await chip.click();
  await field.fill('en');
  // A synthesized click tests the activation path used by assistive
  // technologies. English is a local reset, not a translation request.
  await dock.getByRole('option', {name:/English/}).evaluate(el => el.click());
  await panel.waitFor({state:'hidden'});
  assert.ok(await chip.evaluate(el => el === document.activeElement), name + ': language activation focus');
  await page.evaluate(() => window.scrollTo(0,document.documentElement.scrollHeight));
  await assertBounds();
  if (width <= 767) {
    await page.waitForFunction(() => {
      const pill = document.querySelector('.wc-pill')?.getBoundingClientRect();
      const footer = document.querySelector('footer.ft-footer')?.getBoundingClientRect();
      const header = document.querySelector('header.hdr')?.getBoundingClientRect();
      if (!pill || !footer || !header) return false;
      // A tall footer and short visible viewport can make both clearances
      // impossible. Require footer clearance whenever there is room for it.
      return footer.top < header.bottom + 12 + pill.height + 16 || pill.bottom <= footer.top - 14;
    }, null, {timeout:5000});
  }
  await page.screenshot({path:join(output,name+'-support.png')});
}

// Footer reveal must start at full visibility and rearm only on complete exit.
async function verifyFooterReveal(page, name) {
  const tag = page.locator('.ft-tagline');
  const dash = page.locator('.ft-dash');
  const bothIn = () => page.evaluate(() => ['.ft-tagline', '.ft-dash'].every(s => document.querySelector(s)?.classList.contains('is-in')));
  const scroll = top => page.evaluate(top => window.scrollTo({top, behavior:'instant'}), top);
  const bottom = () => page.evaluate(() => window.scrollTo({top:document.documentElement.scrollHeight, behavior:'instant'}));
  const partial = async () => {
    const top = await tag.evaluate(el => {
      const box = el.getBoundingClientRect();
      return window.scrollY + box.top - window.innerHeight + box.height / 2;
    });
    await scroll(top);
    // Allow the existing 560/620ms transitions and observer notifications to settle.
    await page.waitForTimeout(750);
    const box = await tag.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(box && viewport && box.y < viewport.height && box.y + box.height > viewport.height,
      name + ': tagline must be partly visible at the viewport bottom');
  };
  await page.waitForFunction(() => document.querySelector('.ft-tagline')?.classList.contains('is-armed'));
  await bottom();
  await page.waitForFunction(() => ['.ft-tagline', '.ft-dash'].every(s => document.querySelector(s)?.classList.contains('is-in')));
  await page.waitForTimeout(750);
  await partial();
  assert.ok(await bothIn(), name + ': partial exit must not reset footer reveal');
  await scroll(0);
  await page.waitForFunction(() => ['.ft-tagline', '.ft-dash'].every(s => !document.querySelector(s)?.classList.contains('is-in')));
  await page.waitForTimeout(750);
  await partial();
  assert.equal(await bothIn(), false, name + ': partial entry must not start footer reveal');
  assert.ok(!(await tag.getAttribute('class')).split(/\s+/).includes('is-in') &&
    !(await dash.getAttribute('class')).split(/\s+/).includes('is-in'), name + ': both nodes must remain armed but unrevealed');
  await bottom();
  await page.waitForFunction(() => ['.ft-tagline', '.ft-dash'].every(s => document.querySelector(s)?.classList.contains('is-in')));
  await scroll(0);
}

const results = [];
for (const engine of engineNames) {
const browser = await launchQaBrowser(playwright[engine], {headless: true, ...(engine === 'chromium' && process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE } : {})});
try {
  for (const [device, width, height, touch, reducedMotion = 'no-preference'] of matrix) {
    const context = await browser.newContext({viewport: {width, height}, hasTouch: touch, deviceScaleFactor: 1, reducedMotion, ...((interactionsOnly || snapshot) ? {serviceWorkers:'block'} : {}), ignoreHTTPSErrors: snapshot});
    try {
      if (snapshot) {
        // Local export only: never forward a provider request, write, auth or payment call.
        await context.route('**/*', route => {
          const req = route.request(), url = new URL(req.url());
          if (url.pathname.endsWith('/site-language/languages') && req.method() === 'GET') return route.fulfill({json:{languages:[{code:'en',name:'English'},{code:'hi',name:'Hindi'},{code:'ar',name:'Arabic'}]},headers:{'access-control-allow-origin':'*'}});
          if (url.origin !== origin.origin || !['GET','HEAD'].includes(req.method()) || /^\/(api\/|auth\/(state|step)|site-language\/)/.test(url.pathname)) return route.abort();
          return route.continue();
        });
        if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', socket => socket.close());
      }
      for (const route of selectedRoutes) {
        const page = await context.newPage();
        const name = engine + '-' + device + '-' + route.name;
        try {
          const assertNoTranslation = interactionsOnly ? await installInteractionFixtures(page) : null;
          if (snapshot) await installHeroEntranceTrace(page);
          if (route.path === '/' && normalizedRoute && !menuOnly && !baselineOnly && !interactionsOnly) await installHeroTrace(page);
          const response = await page.goto(new URL(route.path, origin).href, {waitUntil: 'domcontentloaded', timeout: 30000});
          assert.ok(response && response.ok(), name + ': non-success response');
          // Signed-out /orders/ redirects client-side; settle it before reading the page.
          if (route.path === '/orders/') await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/auth' && url.searchParams.get('return') === '/orders/', {timeout: 15000});
          await page.locator('h1').first().waitFor({state: 'attached'});
          await page.evaluate(() => document.fonts.ready);
          // Test every pinned ligature (including ones not visible on this route).
          // The 24px glyph advance distinguishes icons from literal fallback text.
          if (route.path === '/' && await page.locator('#wc-material-symbols').count()) {
            const icons = ["arrow_forward","arrow_upward","assignment","check","chevron_right","close","currency_rupee","description","diamond","directions_bus","directions_car","electric_bolt","flight","folder_open","group","hotel","inbox","inventory_2","ios_share","link","local_activity","lock","login","neurology","notifications_active","receipt_long","redeem","share","shopping_bag","shopping_cart_checkout","train"];
            const widths = await page.evaluate(async (icons) => {
              const loaded = await document.fonts.load('400 24px "Material Symbols Rounded"');
              if (!loaded.some(face => face.status === 'loaded')) throw new Error('Pinned Material Symbols face did not load');
              const probe = document.createElement('div');
              probe.style.cssText = 'position:fixed;visibility:hidden;inset:0 auto auto 0;pointer-events:none';
              document.body.append(probe);
              try {
                return icons.map(icon => {
                  const span = document.createElement('span');
                  span.className = 'material-symbols-rounded';
                  span.style.cssText = 'font-size:24px;font-variation-settings:"FILL" 0,"wght" 400,"opsz" 24,"GRAD" 0';
                  span.textContent = icon;
                  probe.append(span);
                  return span.getBoundingClientRect().width;
                });
              } finally { probe.remove(); }
            }, icons);
            assert.ok(widths.every(width => Math.abs(width - 24) < 0.1), name + ': Material Symbols ligature regression ' + JSON.stringify(widths));
          }
          const dimensions = await page.evaluate(() => ({
            scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth,
          }));
          assert.ok(dimensions.scroll <= dimensions.width + 2, name + ': horizontal page overflow ' + JSON.stringify(dimensions));

          // The owner explicitly protects Home buttons from non-Home request styling.
          if (route.path === '/') {
            assert.equal(await page.locator('[data-public-auth-button-theme="active"]').count(), 0, name + ': Home activated non-Home action theme');
            const closingAction = page.locator('.cb.home-close .home-close-cta');
            assert.equal(await closingAction.count(), 1, name + ': Home closing action missing');
            const homeActionStyle = await closingAction.evaluate(el => {
              const s = getComputedStyle(el);
              return { background: s.backgroundColor, radius: s.borderTopLeftRadius, decoration: s.textDecorationLine };
            });
            assert.equal(homeActionStyle.background, 'rgb(209, 244, 112)', name + ': protected Home action fill');
            assert.equal(homeActionStyle.radius, '13px', name + ': protected Home action radius');
            assert.equal(homeActionStyle.decoration, 'none', name + ': protected Home action decoration');
          }

          if (route.path === '/shop/') {
            const grid=page.locator('.shop-grid');
            assert.equal(await grid.count(),1,name+': catalogue row');
            const rail=await grid.evaluate(el=>({display:getComputedStyle(el).display,wrap:getComputedStyle(el).flexWrap,
              overflow:getComputedStyle(el).overflowX,travel:el.scrollWidth-el.clientWidth,width:el.clientWidth,
              left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right}));
            assert.ok(rail.display==='flex'&&rail.wrap==='nowrap'&&rail.overflow==='auto'&&rail.travel>1&&rail.left>=-2&&rail.right<=dimensions.width+2,name+': bounded horizontal catalogue row');
            const cards=await grid.locator('.shop-card').evaluateAll(nodes=>nodes.map(el=>{
              const link=el.querySelector('.shop-card-action'),rect=el.getBoundingClientRect(),style=getComputedStyle(el);
              return {top:rect.top,width:rect.width,height:rect.height,contentFits:el.scrollWidth<=el.clientWidth+2,
                name:el.querySelector('.shop-card-name')?.textContent,
                text:el.querySelector('.shop-card-tag')?.textContent,
                slug:el.getAttribute('data-shop-slug'),sku:el.getAttribute('data-shop-sku'),displaySku:el.getAttribute('data-shop-display-sku'),visibleSku:el.querySelector('.shop-card-sku strong')?.textContent || null,
                verticalFits:el.scrollHeight<=el.clientHeight+2,descriptionSize:parseFloat(getComputedStyle(el.querySelector('.shop-card-tag')).fontSize),
                logo:el.querySelector('.shop-card-mark .brand-lockup img')?.getAttribute('src'),
                logoDecorative:el.querySelector('.shop-card-mark')?.getAttribute('aria-hidden'),
                logoBackground:el.querySelector('.shop-card-mark')&&getComputedStyle(el.querySelector('.shop-card-mark')).backgroundColor,
                logoImageBackground:el.querySelector('.shop-card-mark img')&&getComputedStyle(el.querySelector('.shop-card-mark img')).backgroundColor,
                logoWordmark:!!el.querySelector('.shop-card-mark .brand-copy'),
                titleAccent:getComputedStyle(el.querySelector('.shop-card-name'),'::after').backgroundColor,
                label:link?.textContent,href:link?.getAttribute('href'),
                actionWidth:link?.getBoundingClientRect().width,actionHeight:link?.getBoundingClientRect().height,actionsWidth:el.querySelector('.shop-card-actions')?.clientWidth,
                actionFill:link&&getComputedStyle(link).backgroundColor,actionGlyph:link&&getComputedStyle(link,'::after').backgroundColor,actionInk:link&&getComputedStyle(link).color,actionRadius:link&&getComputedStyle(link).borderTopLeftRadius,actionDecoration:link&&getComputedStyle(link).textDecorationLine,
                fill:style.backgroundColor,border:style.borderTopColor,radius:style.borderTopLeftRadius,
                discovery:el.getAttribute('data-shop-discovery'),reference:el.getAttribute('data-shop-reference'),visibleReference:el.querySelector('.shop-card-sku[data-wc-no-translate] span')?.textContent||null,actionDisabled:link?.matches('button:disabled'),
                price:el.querySelector('.shop-card-price')?.textContent || null,
                clutter:!!el.querySelector('.shop-card-category,.shop-card-foot,.checkout-action,.shop-card-actions small'),
                interactive:el.querySelectorAll('a,button,input').length,
                ink:getComputedStyle(el.querySelector('.shop-card-name')).color,descriptionInk:getComputedStyle(el.querySelector('.shop-card-tag')).color};
            }));
            assert.ok(cards.length>1&&cards.every(c=>Math.abs(c.top-cards[0].top)<=1&&Math.abs(c.width-Math.min(224,rail.width-8))<=2&&c.height>=273&&Math.abs(c.height-cards[0].height)<=1&&c.contentFits&&c.verticalFits&&c.text&&c.radius==='13px'),name+': single row, full card content and approved card geometry');
            const cataloguePaint=['rgb(254, 243, 199)','rgb(237, 233, 254)','rgb(224, 247, 200)','rgb(219, 234, 254)','rgba(209, 244, 112, 0.22)'];
            assert.deepEqual(cards.map(c=>c.fill),cards.map((_,i)=>cataloguePaint[i%cataloguePaint.length]),name+': exact hero fills and pale lime in catalogue order');
            const actionPaint=['rgb(248, 212, 119)','rgb(216, 184, 247)','rgb(172, 223, 158)','rgb(147, 197, 253)','rgb(209, 244, 112)'];
            const glyphPaint=[...cataloguePaint.slice(0,4),'rgb(232, 245, 189)'];
            assert.ok(cards.every(c=>c.text.trim().length<=50),name+': short, crisp product card descriptions');
            assert.equal(await grid.locator('table').count(),0,name+': catalogue remains a product card shelf, not a table');
            // Price and draft availability remain visible; keep uniform, bounded, unclipped cards.
            if(width>=390&&cards.every(c=>c.descriptionSize<=16)) assert.ok(cards.every(c=>c.height<=480),name+': Shop shelf fits catalogue metadata at ordinary text sizes');
            const logoUrls=['https://wecare.digital/get/o/stream/media/m/wecaredigital-192-v1.svg','https://wecare.digital/get/o/stream/media/m/wecaredigital.png'];
            const headerMark=await page.locator('.brand-lockup.public-header img').getAttribute('src');
            assert.ok(logoUrls.includes(headerMark),name+': canonical Header mark');
            assert.ok(cards.every((c,i)=>logoUrls.includes(c.logo)&&c.logoDecorative==='true'&&!c.logoWordmark&&c.logoBackground==='rgba(0, 0, 0, 0)'&&c.logoImageBackground==='rgba(0, 0, 0, 0)'&&c.border===actionPaint[i%5]&&c.titleAccent===actionPaint[i%5]&&(!c.href||(c.actionFill===actionPaint[i%5]&&c.actionGlyph===glyphPaint[i%5]))),name+': shared Header mark and five matching card, title, V6 action and glyph colour pairs');
            assert.ok(cards.every(c=>!c.clutter),name+': clean browse cards have no category filler or Checkout controls');
            for(const c of cards){
              const row=shopDisplayRows.get(c.slug);
              let expected=null;
              if(row&&c.displaySku){
                const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(row.priceMinor/100);
                const label=row.status==='draft'?'Draft price':c.slug==='atmos-nano-climate'?'Report price':c.slug==='contribute'?'Total':'Price';
                expected=row.priceMinor===0?'Free':label+': '+money+(row.status==='draft'?' · Not for sale':'');
              }
              assert.equal(c.price,expected,name+': correct display-only catalogue price for '+c.slug);
            }
            assert.ok(!cards.some(c=>c.slug==='niji-setu'||c.href==='/niji-setu/'||c.href==='/shop/'),name+': retired Niji Setu master has no public Shop card');
            for(const href of ['/niji-setu/parichay/','/niji-setu/khata/']) assert.equal(cards.filter(c=>c.href===href).length,1,name+': retain the real child destination '+href);
            assert.ok(cards.every(c=>(c.discovery==='Coming soon' ? !c.href&&c.label==='Coming soon'&&c.actionDisabled : c.href&&c.label==='Open')&&c.interactive===1&&Math.abs(c.actionWidth-c.actionsWidth)<=2&&c.actionHeight>=54&&c.actionRadius==='13px'&&c.actionInk==='rgb(26, 58, 42)'&&c.actionDecoration==='none'),name+': one full-width Open link per real destination');
            assert.equal(await page.locator('.shop-pager,.shop-arrow').count(),0,name+': no redundant catalogue controls');
            assert.ok(cards.every(c=>c.ink==='rgb(26, 58, 42)'&&c.descriptionInk==='rgb(26, 58, 42)'),name+': restored public forest ink');
            // Read the actual Header menu, including its collapsed family rows.
            // New or removed destinations need no hard-coded QA order update.
            const requiredOrder=await page.locator('.nav-group').evaluateAll(groups=>groups.flatMap(group=>{
              const heading=group.querySelector(':scope > .nav-group-label')?.textContent?.trim();
              if(!['Products','Request','Refer & Earn'].includes(heading))return [];
              return [...group.querySelectorAll('a.nav-item')].filter(a=>a.querySelector('.nav-item-label')?.textContent?.trim()!=='Contribute').map(a=>a.getAttribute('href')).filter(href=>href?.startsWith('/')&&!href.startsWith('//')&&href!=='/shop/contribute/');
            }));
            assert.ok(requiredOrder.length>0,name+': actual product menu destinations');
            assert.equal(cards.at(-1).href,'/shop/contribute/',name+': Contribute is the final card');
            assert.equal(cards.filter(c=>c.href==='/shop/contribute/').length,1,name+': one Contribute card');
            let previous=-1;
            for(const href of new Set(requiredOrder)){const index=cards.findIndex(c=>c.href===href);assert.ok(index>previous,name+': missing or out-of-order catalogue destination '+href);previous=index;}
            assert.deepEqual(cards.filter(c=>c.href&&c.href!=='/shop/contribute/').map(c=>c.href),[...new Set(requiredOrder)],name+': Shop exactly follows actual menu destinations');
            assert.equal(cards.filter(c=>c.href==='/atmos/mattercount/').length,1,name+': one MatterCount card');
            assert.ok(!cards.some(c=>c.href?.startsWith('/atmos/mattercount/')&&c.href!=='/atmos/mattercount/'),name+': no separate MatterCount tool cards');
            assert.ok(cards.every(c=>{const expected=c.displaySku&&c.sku&&c.sku.length!==8?c.displaySku:c.sku||shopDraftSkus.get(c.slug)||null;return c.visibleSku===expected&&c.displaySku===expected&&(!expected||/^[A-Y0-9][A-Z0-9]{7}$/.test(expected));}),name+': registered SKU is distinct from display reference');
            assert.ok(cards.every(c=>c.displaySku ? !c.reference : /^Z[A-Z0-9]{7}$/.test(c.reference||'')&&c.reference===c.visibleReference),name+': non-commerce references are separate and visible');
            assert.equal(new Set(cards.map(c=>c.displaySku||c.reference)).size,cards.length,name+': catalogue codes are unique');
            const shownSkus=cards.map(c=>c.displaySku).filter(Boolean);
            assert.equal(new Set(shownSkus).size,shownSkus.length,name+': registered card display codes unique');
            assert.equal(cards.findIndex(c=>c.href==='/elsewhere/flight/'),cards.findIndex(c=>c.href==='/elsewhere/trip/')+1,name+': Flight immediately follows Trip');
            const pricedCards=cards.filter(c=>!c.discovery);
            assert.ok(pricedCards.every(c=>c.sku&&c.displaySku&&/^[A-Y0-9][A-Z0-9]{7}$/.test(c.displaySku)),name+': commerce SKU identity remains available for search');
            assert.equal(new Set(pricedCards.map(c=>c.sku)).size,pricedCards.length,name+': catalogue SKUs are unique');
            assert.ok(cards.filter(c=>c.discovery).every(c=>!c.sku&&!c.clutter&&['Pricing not listed','Free tool','Sign-in required','Coming soon'].includes(c.discovery)),name+': browse-only routes do not enter checkout');
            assert.equal(await grid.getByRole('button',{name:/Checkout/}).count(),0,name+': all purchases start on the detail page');
            assert.equal(await grid.getByRole('button',{name:/Checkout (Nano Climate|Activities|Panchang|Arogya Yatra|Partner)/}).count(),0,name+': specialist selection retained');
            const progress=page.getByRole('slider',{name:'Scroll product catalogue',exact:true});
            await progress.waitFor({state:'visible'});
            assert.ok(await progress.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('.shop-grid').getBoundingClientRect().bottom-2),name+': progress directly follows product row');
            assert.equal(await progress.evaluate(el=>getComputedStyle(el.parentElement.querySelector('.public-progress-after')).height),'6px',name+': approved progress height');
            await progress.press('End');
            await page.waitForFunction(()=>{const el=document.querySelector('.shop-grid'), slider=document.querySelector('.shop-progress input');return Math.abs(Math.abs(el.scrollLeft)-(el.scrollWidth-el.clientWidth))<=2&&Number(slider?.value)===100;});
            await progress.press('Home');
            await page.waitForFunction(()=>{const el=document.querySelector('.shop-grid'), slider=document.querySelector('.shop-progress input');return Math.abs(el.scrollLeft)<=2&&Number(slider?.value)===0;});
            await grid.evaluate(el=>{el.scrollLeft=(getComputedStyle(el).direction==='rtl'?-1:1)*(el.scrollWidth-el.clientWidth)/2;});
            await page.waitForFunction(()=>Math.abs(Number(document.querySelector('.shop-progress input')?.value)-50)<=1);
            const draft=cards.find(c=>c.discovery&&c.displaySku&&!c.sku);
            if(draft){await page.locator('#shop-q').fill(draft.displaySku);await page.waitForFunction(sku=>document.querySelectorAll('.shop-card').length===1&&document.querySelector('.shop-card')?.getAttribute('data-shop-display-sku')===sku,draft.displaySku);}
            const first=cards.find((c,i)=>i>0&&c.sku); // A non-first commerce slot retains its colour when filtered.
            assert.ok(first,name+': non-first SKU available for search test');
            const search=page.locator('#shop-q');
            await search.fill(first.sku);
            await page.waitForFunction(sku=>document.querySelectorAll('.shop-card').length===1&&document.querySelector('.shop-card')?.getAttribute('data-shop-sku')===sku,first.sku);
            await progress.waitFor({state:'detached'});
            assert.equal(await grid.locator('.shop-card').evaluate(el=>getComputedStyle(el).backgroundColor),first.fill,name+': search keeps the original product colour');
            assert.equal(await grid.locator('.shop-card-action').evaluate(el=>getComputedStyle(el).backgroundColor),first.actionFill,name+': search retains the matching button colour');
            assert.ok(await grid.evaluate(el=>el.scrollWidth<=el.clientWidth+2),name+': one result needs no horizontal progress');
            const browse=cards.find(c=>c.discovery&&c.href&&c.name&&!c.name.startsWith('Request'));
            if(browse){await search.fill(browse.name.split(' · ').at(-1));const match=grid.locator('.shop-card-action').filter({hasText:'Open'});await match.first().waitFor({state:'visible'});assert.equal(await grid.locator('.shop-card-action').evaluateAll((links,href)=>links.filter(a=>a.getAttribute('href')===href).length,browse.href),1,name+': unpriced destination is searchable without duplicates');}
            await search.fill('zzzz-no-catalogue-match-9372');
            await page.locator('.shop-empty').waitFor({state:'visible'});
            assert.equal(await progress.count(),0,name+': empty results have no progress slider');
            await search.fill('');
            await page.waitForFunction(n=>document.querySelectorAll('.shop-card').length===n,cards.length);
            assert.deepEqual(await grid.locator('.shop-card').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor)),cards.map(c=>c.fill),name+': clear restores original palette order');
            assert.deepEqual(await grid.locator('.shop-card-action').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor)),cards.filter(c=>c.href).map(c=>c.actionFill),name+': clear restores matching action colours');
            await progress.waitFor({state:'visible'});
            await page.waitForFunction(()=>Math.abs(document.querySelector('.shop-grid').scrollLeft)<=2&&Number(document.querySelector('.shop-progress input')?.value)===0);
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),name+': no document overflow after catalogue navigation');
          }
          if (interactionsOnly) {
            await verifyVoiceFallback(page, route, name);
            if (route.path === '/' || route.path === '/shop/') await verifySupport(page, name, width, height);
            assertNoTranslation();
            if (snapshot) assert.deepEqual(await heroEntranceIssues(page), [], name + ': finite approved entrance');
            results.push({engine, device, width, height, reducedMotion, path: route.path, status: 'pass'});
            continue;
          }

          if (baselineOnly) {
            const meta = page.locator('meta[name="viewport"]');
            assert.equal(await meta.count(), 1, name + ': viewport meta count');
            const viewport = (await meta.getAttribute('content')) || '';
            assert.match(viewport, /viewport-fit=cover/, name + ': missing safe-area viewport');
            assert.doesNotMatch(viewport, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:[.,\s]|$)/i, name + ': zoom disabled');
            assert.equal(await page.locator('header.hdr').count(), 1, name + ': shared header');
            const focusedCheckout = ['/checkout','/orders','/orders/request'].includes(new URL(page.url()).pathname.replace(/\/$/, ''));
            assert.equal(await page.locator('footer.ft-footer').count(), 1, name + ': shared footer');
            assert.equal(await page.locator('.public-share').count(), 1, name + ': shared action rail');
            assert.equal(await page.locator('details.wc-policy').count(), 1, name + ': policy count');
            {
              const chrome = await page.evaluate(() => ({
                insets: [...document.querySelectorAll('.public-action-tail,.ft-in')].map(el => [getComputedStyle(el).paddingLeft,getComputedStyle(el).paddingRight]),
                tagline: getComputedStyle(document.querySelector('.ft-tagline')).fontSize,
              }));
              assert.equal(chrome.tagline, route.path === '/' && width>=280 && (width<768 || (touch && width<=1024)) ? '20px' : width < 768 ? '18px' : '16px', name + ': footer typography');
              assert.ok(chrome.insets.length >= 2, name + ': missing shared gutter');
              for (const [left,right] of chrome.insets) assert.ok(parseFloat(left) >= (width < 768 ? 16 : 24) && parseFloat(right) >= (width < 768 ? 16 : 24), name + ': shared gutter');
            }
            if (focusedCheckout) {
              assert.equal(await page.locator('.wc-langbar').count(),0,name + ': focused checkout dock');
            }
            await page.screenshot({path: join(output, name + '-baseline.png')});
            if (snapshot) assert.deepEqual(await heroEntranceIssues(page), [], name + ': finite approved entrance');
            results.push({engine, device, width, height, reducedMotion, path: route.path, status: 'pass'});
            continue;
          }
          if (menuOnly) {
            await verifyMenu(page, name, width, height, touch);
            if (snapshot) assert.deepEqual(await heroEntranceIssues(page), [], name + ': finite approved entrance');
            results.push({engine, device, width, height, reducedMotion, path: route.path, status: 'pass'});
            continue;
          }

          // Home is the reference. Check actual text bounds, not just document
          // scrollWidth, since overflow clipping can hide otherwise unreadable text.
          if (route.path === '/') {
            assert.equal(await page.locator('main.home-shell').count(), 1, name + ': Home landmark');
            assert.equal(await page.locator('h1').count(), 1, name + ': Home h1 count');
            const frame = page.locator('.home-head-line');
            assert.match(await frame.innerText(), /Everyday\s+AI,\s+built\s+for/, name + ': hero copy');
            const textFits = async locator => locator.evaluate(el => {
              const container = el.closest('.home-hero, .cb-panel') || el;
              const bounds = container.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(el);
              return [...range.getClientRects()].filter(rect => rect.width > 0).every(rect =>
                rect.left >= bounds.left - 2 && rect.right <= bounds.right + 2
                && rect.left >= -2 && rect.right <= document.documentElement.clientWidth + 2);
            });
            assert.ok(await textFits(frame), name + ': clipped hero frame');
            const active = page.locator('.home-head .rp-cyc-word.on');
            await active.waitFor({state: 'visible'});
            const assertActiveFits = async () => {
              await active.evaluate(async el => {
                const cycle = el.closest('.rp-cycle');
                if (cycle) await Promise.all(cycle.getAnimations().map(animation => animation.finished.catch(() => undefined)));
              });
              assert.ok(await textFits(active), name + ': clipped rotating word');
            };
            await assertActiveFits();
            if (normalizedRoute) {
              const words = (await page.locator('.home-head .rp-cyc-word').allTextContents()).map(word => word.trim());
              assert.equal(words.length, 4, name + ': Home word inventory');
              const rotation = await verifyHeroRotation(page, words, reducedMotion === 'reduce');
              assert.deepEqual(rotation.issues, [], name + ': continuous headline rotation');
              const geometry = await page.locator('.home-head .rp-cyc-word').evaluateAll(nodes => nodes.map(node => {
                const bounds = node.closest('.rp-cycle').getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(node);
                return [...range.getClientRects()].filter(rect => rect.width > 0).every(rect =>
                  rect.left >= Math.max(bounds.left, 0) - 2 && rect.right <= Math.min(bounds.right, document.documentElement.clientWidth) + 2);
              }));
              assert.ok(geometry.every(Boolean), name + ': clipped rotating word');
            }
            const cta = page.locator('.home-close-cta');
            await cta.scrollIntoViewIfNeeded();
            assert.equal(await cta.getAttribute('href'), '/contact/', name + ': closing destination');
            assert.ok(await textFits(cta), name + ': clipped closing action');
            const ctaBox = await cta.boundingBox();
            assert.ok(ctaBox && ctaBox.height >= 44 && ctaBox.width >= 44, name + ': closing touch target');
            // Read-only navigation and illustration interactions, no account,
            // checkout, contribution or WhatsApp submissions.
            if (width >= 280) {
              await verifyMenu(page, name, width, height, touch);
              const playback = page.locator('.wt-play');
              await playback.waitFor({state: 'visible'});
              const playbackSkin = () => playback.evaluate(el => {
                const style=getComputedStyle(el), glyph=el.querySelector('[data-wc-action-glyph]'), svg=el.querySelector('.wt-play-icon'), rect=el.getBoundingClientRect();
                return {background:style.backgroundColor,glyphBackground:glyph&&getComputedStyle(glyph).backgroundColor,ink:svg&&getComputedStyle(svg).fill,width:rect.width,height:rect.height,forced:matchMedia('(forced-colors: active)').matches};
              });
              const checkPlaybackSkin = async () => {
                // The control eases colour over 200ms; read the settled skin, not a mid-transition frame.
                await playback.evaluate(async el => { await Promise.all(el.getAnimations({subtree:true}).map(a => a.finished.catch(() => undefined))); });
                const skin=await playbackSkin();
                assert.ok(skin.width>=44&&skin.height>=44,name+': playback hit target');
                if(!skin.forced){
                  assert.equal(skin.background,'rgba(0, 0, 0, 0)',name+': transparent playback control');
                  assert.equal(skin.glyphBackground,'rgba(0, 0, 0, 0)',name+': transparent playback glyph disc');
                  assert.ok(['rgb(240, 168, 24)','rgb(61, 163, 90)','rgb(209, 244, 112)'].includes(skin.ink),name+': contrasting playback glyph');
                }
              };
              await checkPlaybackSkin();
              const before = await playback.getAttribute('aria-label');
              await playback.click();
              await page.waitForFunction(previous => document.querySelector('.wt-play')?.getAttribute('aria-label') !== previous, before);
              await page.mouse.move(0, 0); // a tap leaves :hover on the control; check the resting skin
              await checkPlaybackSkin();
              if (reducedMotion === 'reduce') await playback.click(); // restore paused preference
            }
            await page.evaluate(() => window.scrollTo(0, 0));
          }

          // Verify the actual rendered eyebrow, not only source prop text.
          if (route.path === '/orders/') await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/auth' && url.searchParams.get('return') === '/orders/', {timeout: 15000});
          const eyebrow = page.locator('.rh-eyebrow .brand-badge');
          if (route.eyebrow === null) {
            assert.equal(await eyebrow.count(), 0, name + ': redundant hero badge');
          } else {
            await eyebrow.waitFor({state: 'visible'});
            assert.equal(await eyebrow.count(), 1, name + ': expected one hero eyebrow');
            assert.equal((await eyebrow.innerText()).replace(/\s+/g, ' ').trim(), route.eyebrow,
              name + ': incorrect eyebrow identity');
            await eyebrow.evaluate(async el => { await Promise.all(el.getAnimations({subtree:true}).map(a => a.finished.catch(()=>{}))); });
            const layout = await eyebrow.evaluate(el => {
              const style = getComputedStyle(el);
              const box = el.getBoundingClientRect();
              const label = el.querySelector('.brand-badge-label');
              const mark = el.querySelector('svg');
              const parent = el.parentElement.getBoundingClientRect();
              const labelBox = label?.getBoundingClientRect();
              const markBox = mark?.getBoundingClientRect();
              const labelStyle = label && getComputedStyle(label);
              return {
                background: style.backgroundColor, ink: style.color,
                fontSize: labelStyle?.fontSize, lineHeight: labelStyle?.lineHeight,
                weight: labelStyle?.fontWeight,
                markHeight: markBox?.height,
                centerOffset: labelBox && markBox ? Math.abs((labelBox.top + labelBox.bottom - markBox.top - markBox.bottom) / 2) : Infinity,
                leftInset: markBox && labelBox ? Math.min(markBox.left, labelBox.left) - box.left : Infinity,
                rightInset: markBox && labelBox ? box.right - Math.max(markBox.right, labelBox.right) : Infinity,
                topInset: markBox && labelBox ? Math.min(markBox.top, labelBox.top) - box.top : Infinity,
                bottomInset: markBox && labelBox ? box.bottom - Math.max(markBox.bottom, labelBox.bottom) : Infinity,
                fits: box.left >= -1 && box.right <= document.documentElement.clientWidth + 1
                  && box.width <= parent.width + 1 && !!label && label.scrollWidth <= label.clientWidth + 1,
                mark: !!mark && mark.getBoundingClientRect().width > 0,
              };
            });
            assert.equal(layout.background, 'rgb(209, 244, 112)', name + ': eyebrow fill');
            assert.equal(layout.ink, 'rgb(26, 58, 42)', name + ': eyebrow ink');
            assert.ok(layout.fits && layout.mark, name + ': eyebrow reflow ' + JSON.stringify(layout));
            assert.equal(layout.fontSize, width >= 768 ? '18px' : '17px', name + ': eyebrow text too small');
            assert.equal(layout.weight, '650', name + ': eyebrow font weight');
            assert.ok(Math.abs(layout.markHeight - parseFloat(layout.lineHeight)) <= 1, name + ': logo must track text line height');
            assert.ok(layout.centerOffset <= 1, name + ': logo/text vertical alignment ' + JSON.stringify(layout));
            assert.ok(Math.abs(layout.leftInset - 10) <= 1 && Math.abs(layout.rightInset - 10) <= 1
              && Math.abs(layout.topInset - 5) <= 1 && Math.abs(layout.bottomInset - 5) <= 1,
              name + ': unequal or excessive eyebrow padding ' + JSON.stringify(layout));
            const motion = await eyebrow.evaluate(el => {
              const stationary=[el.parentElement,el,el.querySelector('.brand-badge-label')].map(node=>{const s=getComputedStyle(node);return [s.animationName,s.opacity,s.transform];});
              const s=getComputedStyle(el.querySelector('.brand-mark'));
              return {name:s.animationName,opacity:s.opacity,transform:s.transform,duration:s.animationDuration,iterations:s.animationIterationCount,stationary,forced:matchMedia('(forced-colors: active)').matches};
            });
            assert.deepEqual(motion.stationary,Array.from({length:3},()=>['none','1','none']),name+': eyebrow wrapper, pill and label remain static');
            if (reducedMotion === 'reduce'||motion.forced) assert.equal(motion.name,'none',name+': reduced-motion or forced-color logo');
            else if (snapshot) { assert.match(motion.name,/brand-mark-reveal/,name+': logo-only reveal'); assert.equal(motion.duration,'0.48s',name+': approved 480ms logo reveal');assert.equal(motion.iterations,'1'); }
            assert.equal(motion.opacity,'1',name+': visible settled brand mark');
            assert.ok(['none','matrix(1, 0, 0, 1, 0, 0)'].includes(motion.transform),name+': settled brand mark geometry (identity transform), got '+motion.transform);
          }

          if (['/checkout','/orders','/orders/request'].includes(new URL(page.url()).pathname.replace(/\/$/, ''))) {
            assert.equal(await page.locator('.wc-langbar').count(),0,name + ': focused checkout dock');
          }
          {
            const policies = page.locator('details.wc-policy');
            assert.equal(await policies.count(), route.path === '/' ? 0 : 1, name + ': Home-only policy exclusion');
            assert.equal(await page.locator('.public-share').count(), 1, name + ': shared action rail');
            if (route.path !== '/') {
              assert.equal((await policies.locator('summary').innerText()).trim(), 'Policy details',
                name + ': incorrect policy summary');
              const policySummary=policies.locator('summary');
              assert.ok(await policySummary.evaluate(el=>el.getBoundingClientRect().height>=44),name+': policy tap target');
              if (!await page.evaluate(()=>matchMedia('(forced-colors: active)').matches)) {
                const skin=await policySummary.evaluate(el=>{
                  const s=getComputedStyle(el), glyph=getComputedStyle(el,'::after');
                  const reference=document.createElement('button');
                  reference.type='button';
                  reference.dataset.wcAction='primary';
                  reference.dataset.wcActionArrow='';
                  reference.setAttribute('aria-hidden','true');
                  reference.tabIndex=-1;
                  reference.style.cssText='position:fixed;top:0;left:0;visibility:hidden;pointer-events:none';
                  const secondary=reference.cloneNode();
                  secondary.dataset.wcAction='secondary';
                  el.parentElement.before(reference,secondary);
                  try {
                    const action=getComputedStyle(reference), actionGlyph=getComputedStyle(reference,'::after');
                    const secondaryAction=getComputedStyle(secondary), secondaryGlyph=getComputedStyle(secondary,'::after');
                    return {
                      same:s.borderRadius===action.borderRadius&&s.color===action.color&&s.fontSize===action.fontSize&&s.fontWeight===action.fontWeight&&s.minBlockSize===action.minBlockSize&&glyph.inlineSize===actionGlyph.inlineSize&&glyph.blockSize===actionGlyph.blockSize,
                      background:s.backgroundColor,glyphBackground:glyph.backgroundColor,ink:s.color,
                      primaryBackground:action.backgroundColor,primaryGlyph:actionGlyph.backgroundColor,
                      secondaryBackground:secondaryAction.backgroundColor,secondaryGlyph:secondaryGlyph.backgroundColor,
                      sameHover:s.getPropertyValue('--wc-action-hover').trim()===secondaryAction.getPropertyValue('--wc-action-hover').trim(),
                      borders:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth]
                    };
                  } finally { reference.remove(); secondary.remove(); }
                });
                assert.deepEqual(skin,{same:true,background:'rgb(232, 245, 189)',glyphBackground:'rgb(209, 244, 112)',ink:'rgb(26, 58, 42)',primaryBackground:'rgb(209, 244, 112)',primaryGlyph:'rgb(232, 245, 189)',secondaryBackground:'rgb(243, 249, 224)',secondaryGlyph:'rgb(209, 244, 112)',sameHover:true,borders:['0px','0px','0px','0px']},name+': Policy details reverses the shared Checkout colours without changing ordinary secondary actions');
              }
              if ([390,1440].includes(width)) {
                const previousY=await page.evaluate(()=>scrollY);
                const closedChevron=await policySummary.evaluate(el=>getComputedStyle(el,'::after').transform);
                await policySummary.press('Enter');
                await page.waitForFunction(()=>document.querySelector('details.wc-policy')?.open===true);
                await page.waitForFunction(({closedChevron})=>{const el=document.querySelector('details.wc-policy[open] summary');return el&&getComputedStyle(el,'::after').transform!==closedChevron;},{closedChevron});
                const policyBody=policies.locator('.wc-policy-body');
                await policyBody.waitFor({state:'visible'});
                const openSkin=await policySummary.evaluate(el=>({background:getComputedStyle(el).backgroundColor,glyphBackground:getComputedStyle(el,'::after').backgroundColor,hovered:el.matches(':hover'),forced:matchMedia('(forced-colors: active)').matches}));
                if(!openSkin.forced&&!openSkin.hovered) assert.deepEqual([openSkin.background,openSkin.glyphBackground],['rgb(232, 245, 189)','rgb(209, 244, 112)'],name+': open Policy details retains the reversed resting colours');
                const bodySkin=await policyBody.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {background:s.backgroundColor,edge:s.borderTopColor,ink:getComputedStyle(el.querySelector('td')).color,inside:r.left>=-1&&r.right<=document.documentElement.clientWidth+1,forced:matchMedia('(forced-colors: active)').matches};});
                assert.ok(bodySkin.inside,name+': policy body fits viewport');
                if(!bodySkin.forced){assert.equal(bodySkin.background,'rgb(255, 255, 255)');assert.equal(bodySkin.edge,'rgb(209, 244, 112)');assert.equal(bodySkin.ink,'rgb(26, 58, 42)');}
                const labels=await policyBody.locator('tbody th[scope="row"]').allTextContents();
                const dataPolicy=policyForPublicPath(new URL(page.url()).pathname);
                assert.ok(dataPolicy,name+': registered policy for reached route');
                const commerce=dataPolicy.commerce;
                const baseLabels=commerce?['Delivery and fulfilment','Returns','Refunds and cancellations']:[];
                const extraLabels=(dataPolicy?.rows ?? []).map(row=>row.label);
                const expectedLabels=[...baseLabels,...extraLabels];
                assert.deepEqual(labels,expectedLabels,name+': customer-facing policy topics');
                const needsFooter=commerce || Boolean(dataPolicy?.footer);
                const footer=policyBody.locator('tfoot td');
                assert.equal(await footer.count(),needsFooter?1:0,name+': applicable disclaimer');
                if(needsFooter) assert.ok((await footer.textContent())?.trim(),name+': retained disclaimer copy');
                const policyRows=await policyBody.locator('tbody th[scope="row"]').evaluateAll(nodes=>nodes.map(el=>{const s=getComputedStyle(el);return {bg:s.backgroundColor,accent:s.borderInlineStartColor,font:s.fontFamily};}));
                if(!bodySkin.forced){
                  const accents=['rgb(61, 163, 90)','rgb(37, 99, 235)','rgb(152, 73, 232)'];
                  const tints=['rgb(224, 247, 200)','rgb(219, 234, 254)','rgb(237, 233, 254)'];
                  assert.deepEqual(policyRows.map(row=>row.bg),expectedLabels.map((_,i)=>tints[i] ?? 'rgb(243, 245, 240)'));
                  assert.deepEqual(policyRows.map(row=>row.accent),expectedLabels.map((_,i)=>accents[i] ?? 'rgb(229, 232, 221)'));
                  assert.ok(policyRows.every(row=>row.font.includes('Inter')),name+': shared Home typography');
                  if(needsFooter) assert.equal(await footer.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(243, 245, 240)',name+': neutral final policy note');
                }
                await policySummary.press('Enter');
                await policyBody.waitFor({state:'hidden'});
                await policySummary.evaluate(el=>el.blur());
                await page.evaluate(y=>window.scrollTo({top:y,behavior:'instant'}),previousY);
              }
            }
  
            const tagline = page.locator('.ft-tagline');
            assert.equal(await tagline.count(), 1, name + ': missing or duplicated footer tagline');
            const footerType = await tagline.evaluate(el => {
              const style = getComputedStyle(el);
              const box = el.getBoundingClientRect();
              return {
                fontSize: style.fontSize,
                fits: box.left >= -1 && box.right <= document.documentElement.clientWidth + 1
                  && el.scrollWidth <= el.clientWidth + 1,
              };
            });
            assert.equal(footerType.fontSize, route.path === '/' && width>=280 && (width<768 || (touch && width<=1024)) ? '20px' : width < 768 ? '18px' : '16px', name + ': footer tagline size');
            assert.ok(footerType.fits, name + ': footer tagline overflow');
            if (route.path === '/anew/' && [390, 1440].includes(width) && reducedMotion === 'no-preference') {
              await verifyFooterReveal(page, name);
            }
          }

          if (route.name === 'terms' || route.name === 'privacy') {
            const headings = await page.locator('.lgd-h2, .lgd-h3').evaluateAll(elements => elements.map(heading => {
              const number = heading.querySelector('.lgd-num');
              const title = heading.querySelector('.lgd-heading-text');
              if (!number || !title) return {ok: false, text: heading.textContent};
              const n = number.getBoundingClientRect();
              const t = title.getBoundingClientRect();
              const style = getComputedStyle(heading);
              return {
                text: heading.textContent,
                ok: t.left - n.right >= 7 && style.fontStyle === 'normal'
                  && getComputedStyle(title).fontStyle === 'normal'
                  && style.transform === 'none'
                  && heading.textContent.startsWith(number.textContent + ' ')
                  && number.scrollWidth <= number.clientWidth + 1,
                titleOffset: t.left - heading.getBoundingClientRect().left,
              };
            }));
            assert.equal(headings.length, route.name === 'terms' ? 66 : 40, name + ': missing legal headings');
            for (const heading of headings) {
              assert.ok(heading.ok, name + ': number spacing or heading style ' + JSON.stringify(heading));
              assert.ok(Math.abs(heading.titleOffset - headings[0].titleOffset) <= 1,
                name + ': inconsistent title column ' + JSON.stringify(heading));
            }
            // Reading index shortcut is fixed on desktop and mobile, and targets the single real index.
            if ([390, 1440].includes(width)) {
              const section = page.locator('.lgd-section').nth(8);
              await section.evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}));
              const shortcut = page.getByRole('button',{name:'Open page contents',exact:true});
              await shortcut.waitFor({state:'visible'});
              const skin = await shortcut.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {position:s.position,color:s.color,background:s.backgroundColor,width:r.width,height:r.height,inside:r.left>=0&&r.bottom<=innerHeight+1,forced:matchMedia('(forced-colors: active)').matches,target:!!document.getElementById(el.getAttribute('aria-controls'))};});
              assert.equal(skin.position,'fixed',name+': floating legal index');
              assert.ok(skin.width>=44&&skin.height>=44&&skin.inside&&skin.target,name+': reachable index shortcut');
              if(!skin.forced){assert.equal(skin.color,'rgb(26, 58, 42)');assert.equal(skin.background,'rgb(209, 244, 112)');}
              const readingY=await page.evaluate(()=>scrollY);
              await shortcut.click();
              const popup=page.getByRole('dialog',{name:'Page contents',exact:true});
              await popup.waitFor({state:'visible'});
              const search = popup.getByRole('searchbox',{name:'Search this page'});
              await search.waitFor({state:'visible'});
              assert.ok(await search.evaluate(el=>el===document.activeElement),name+': shortcut focuses actual search');
              assert.equal(await page.locator('.lgd-toc').count(),1,name+': no duplicated contents');
              await page.waitForFunction(()=>{const el=document.querySelector('.lgd-contents-dialog[open]');return !!el && el.getAnimations().every(a=>a.playState!=='running');});
              const panel=await popup.evaluate(el=>{const r=el.getBoundingClientRect();return {inside:r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1,bottom:r.bottom,width:r.width,vw:innerWidth,vh:innerHeight};});
              assert.ok(panel.inside,name+': contents dialog fits viewport');
              if(width===390)assert.ok(Math.abs(panel.bottom-panel.vh)<=2&&Math.abs(panel.width-panel.vw)<=2,name+': mobile bottom sheet');
              await popup.getByRole('button',{name:'Close',exact:true}).click();
              await popup.waitFor({state:'hidden'});
              await page.waitForFunction(()=>document.activeElement?.classList.contains('lgd-return-to-contents'));
              assert.ok(Math.abs(await page.evaluate(()=>scrollY)-readingY)<=3,name+': dismissal retains reading position');
              await shortcut.click();
              await popup.waitFor({state:'visible'});
              await popup.getByRole('searchbox',{name:'Search this page'}).fill('1');
              const link=popup.getByRole('list',{name:'Search results'}).getByRole('link').first();
              const hash=await link.getAttribute('href');
              await link.click();
              await popup.waitFor({state:'hidden'});
              await page.waitForFunction(expected=>location.hash===expected,hash);
              await page.evaluate(()=>{history.replaceState(null,'',location.pathname+location.search);window.scrollTo({top:0,behavior:'instant'});});
              await page.getByRole('searchbox',{name:'Search this page'}).fill('');
              await page.getByRole('searchbox',{name:'Search this page'}).evaluate(el=>el.blur());
              await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
            }
          }
          await page.screenshot({path: join(output, name + '.png')});
          if (route.input) {
            const field = page.locator(route.input);
            const clear = field.locator('..').getByRole('button', {name: 'Clear search', exact: true});
            const legalRoute = route.name === 'terms' || route.name === 'privacy';
            if (legalRoute) {
              await assertLegalSearchToolbar(field, name + '-idle');
              await field.focus();
              await assertSharedSearchGeometry(field, name + '-empty-focus');
              await page.locator('.lgd-toc-list').evaluate(list => { list.scrollTop = list.scrollHeight; });
            }
            await field.fill(route.query);
            await clear.waitFor({state: 'visible', timeout: 10000});
            if (legalRoute) {
              await page.getByRole('list', {name: 'Search results'}).getByRole('link').first().waitFor({state: 'visible'});
              await assertLegalSearchToolbar(field, name + '-populated');
              await page.waitForFunction(() => document.querySelector('.lgd-toc-list')?.scrollTop === 0);
            }
            await page.screenshot({path: join(output, name + '-search.png')});
            const inputBox = await field.boundingBox();
            const clearBox = await clear.boundingBox();
            assert.ok(inputBox && clearBox && clearBox.width >= 44 && clearBox.height >= 44,
              name + ': missing or undersized clear target');
            await assertSharedSearchGeometry(field, name);
            await clear.click();
            assert.equal(await field.inputValue(), '');
            assert.ok(await field.evaluate(el => el === document.activeElement), name + ': focus not restored');
            if (legalRoute) {
              await assertLegalSearchToolbar(field, name + '-cleared');
              await page.waitForFunction(() => document.querySelector('.lgd-toc-list')?.scrollTop === 0);
            }
            await field.fill(route.query);
            await field.press('Escape');
            assert.equal(await field.inputValue(), '');
            await clear.waitFor({state: 'hidden'});
            if (route.name === 'blog') {
              const response = await page.request.get(new URL('/blog/search-index.json', page.url()).href);
              assert.ok(response.ok(), name + ': exported archive index is available');
              const archive = await response.json();
              const cards = archive.posts.filter(card => /^[a-z0-9-]+$/i.test(card.slug) && typeof card.title === 'string' && card.title.length > 4 && card.title.length <= 120);
              const currentCategory = (await page.getByRole('navigation', {name: 'Blog categories'}).locator('[aria-current="page"]').textContent())?.trim();
              const target = cards.find(card => card.category && card.category !== currentCategory);
              const source = cards.find(card => card.category === currentCategory && card.slug !== target?.slug);
              assert.ok(target && source, name + ': real cross-category blog fixtures');
              await field.fill(target.title);
              await page.getByRole('region', {name: 'Matching posts'}).locator('a[href="/post/' + target.slug + '/"]').first().waitFor({state: 'visible', timeout: 15000});
              await clear.click();
              const articlePage = await page.context().newPage();
              try {
                await articlePage.goto(new URL('/post/' + source.slug + '/', page.url()).href, {waitUntil:'domcontentloaded'});
                const postInput = articlePage.locator('#post-q');
                const articleUrl = articlePage.url();
                await postInput.fill(target.title);
                const results = articlePage.getByRole('region', {name: 'Matching posts'});
                await results.locator('a[href="/post/' + target.slug + '/"]').first().waitFor({state:'visible', timeout:15000});
                assert.equal(articlePage.url(), articleUrl, name + ': typing must not navigate away from an article');
                await postInput.fill('zzzzzzzzzzzzzzzzzzzzzzzz');
                await results.getByText('No matching posts.', {exact:true}).waitFor({state:'visible'});
                await articlePage.locator('.post-search').getByRole('button', {name:'Clear search',exact:true}).click();
                assert.equal(await postInput.inputValue(), '');
                await results.waitFor({state:'hidden'});
              } finally { await articlePage.close(); }
            }
          }
          if (route.name === 'atmos-nano-climate') {
            const climate = page.getByRole('region',{name:'Nano Climate conditions',exact:true});
            const current = climate.locator('#vl-live-current-readings');
            const tablists = climate.getByRole('tablist');
            assert.equal(await tablists.count(), 1, name + ': exactly one readings tablist, no Air/Weather mode selector');
            const tabs = climate.getByRole('tablist',{name:'Climate readings',exact:true});
            const tab = label => tabs.getByRole('tab',{name:label,exact:true});
            const now = tab('Now'), forecast = tab('Forecast'), history = tab('History'), details = tab('Details');
            const panel = id => climate.locator('#nc-panel-' + id);
            await now.waitFor({state:'visible'});
            assert.equal(await now.getAttribute('aria-selected'),'true',name+': default Now tab');
            for (const [label, id] of [['Now','now'],['Forecast','forecast'],['History','history'],['Details','details']]) {
              assert.equal(await tab(label).getAttribute('aria-controls'),'nc-panel-' + id,name+': ' + label + ' aria-controls names a real panel');
              assert.equal(await panel(id).count(),1,name+': panel ' + id + ' exists');
            }
            assert.ok(await current.locator('.nc-current-air').isVisible()&&await current.locator('.nc-current-weather').isVisible(),name+': air and weather shown together on Now');
            assert.ok(await panel('now').isVisible()&&!(await panel('forecast').isVisible())&&!(await panel('history').isVisible())&&!(await panel('details').isVisible()),name+': only Now visible by default');
            await now.focus();
            await now.press('ArrowRight');
            assert.equal(await forecast.getAttribute('aria-selected'),'true',name+': keyboard selects Forecast');
            assert.ok(await panel('forecast').getByRole('heading',{name:'Air forecast',exact:true}).isVisible()&&await panel('forecast').getByRole('heading',{name:'Weather forecast',exact:true}).isVisible(),name+': both forecast domains');
            await forecast.press('ArrowRight');
            assert.equal(await history.getAttribute('aria-selected'),'true',name+': keyboard selects History');
            assert.ok(await panel('history').getByRole('heading',{name:'Air history',exact:true}).isVisible()&&await panel('history').getByRole('heading',{name:'Weather history',exact:true}).isVisible(),name+': both history domains');
            await history.press('ArrowRight');
            assert.equal(await details.getAttribute('aria-selected'),'true',name+': keyboard selects Details');
            assert.ok(await panel('details').locator('.vl-live-side-map').isVisible(),name+': Details holds the map');
            await details.press('Home');
            assert.equal(await now.getAttribute('aria-selected'),'true',name+': keyboard restores Now');
            const geometry=await climate.evaluate(root=>{
              const tabsBar=root.querySelector('.nc-tabs-bar'),current=root.querySelector('#vl-live-current-readings');
              const r=el=>el.getBoundingClientRect();
              return Boolean(tabsBar&&current&&r(tabsBar).bottom<=r(current).top+2&&[tabsBar,current,root].every(el=>el.scrollWidth<=el.clientWidth+2));
            });
            assert.ok(geometry,name+': tabs above readings without horizontal overflow');
            assert.equal(await page.locator('#vl-live-world-from, #vl-live-world-to').count(), 0, name + ': World time is removed');
          }
          if (snapshot) assert.deepEqual(await heroEntranceIssues(page), [], name + ': finite approved entrance');
            results.push({engine, device, width, height, reducedMotion, path: route.path, status: 'pass'});
        } catch (error) {
          results.push({engine, device, width, height, reducedMotion, path: route.path, status: 'fail', error: String(error)});
          await page.screenshot({path: join(output, name + '-failure.png')}).catch(() => {});
        } finally {
          await page.close();
        }
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
}
const endRevision = await verifyQaRevision(origin);
assert.equal(endRevision, startRevision, 'Deployment changed during public browser QA');
const report = {origin: origin.origin, revision: startRevision, snapshot, route: normalizedRoute, engines: engineNames, output, results};
await writeFile(join(output, 'public-browser.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (results.some(result => result.status !== 'pass')) process.exitCode = 1;
