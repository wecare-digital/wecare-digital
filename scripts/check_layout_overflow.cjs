#!/usr/bin/env node
/* Optional layout check (not part of the required CI job): renders pages in Chromium at several widths in LTR and RTL
 * and fails when the document scrolls horizontally or when an element is clipped by a non-scrolling ancestor.
 *
 *   node scripts/check_layout_overflow.cjs --base http://localhost:3000 [--routes /a,/b] [--shots docs/design/foundation/screenshots --prefix reference-specimens] [--selector "[data-reference-specimens]"]
 *
 * Needs the `playwright` package (set PLAYWRIGHT_MODULE to its path if it is not installed locally, CHROMIUM_PATH for a specific browser binary) and a running server,
 * for example `npx next dev --webpack`. Scroll regions (overflow auto/scroll) are allowed to scroll on purpose. */
const path = require('node:path');
const fs = require('node:fs');

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'playwright-core'].filter(Boolean);
  for (const name of candidates) { try { return require(name); } catch { /* try next */ } }
  console.error('playwright is not installed. Set PLAYWRIGHT_MODULE to its path.');
  process.exit(2);
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const base = arg('base', 'http://localhost:3000');
const routes = arg('routes', '/').split(',').filter(Boolean);
const shots = arg('shots', '');
const selector = arg('selector', '');
const prefix = arg('prefix', '');
const widths = (arg('widths', '280,320,360,390,600,768,1024')).split(',').map(Number);
const directions = ['ltr', 'rtl'];

/* Runs in the page. Returns offenders: elements whose box leaves the viewport inline range and that no
 * ancestor scrolls or clips on purpose, plus elements whose own content is wider than their box while overflow is hidden. */
function inspectPage(rootSelector) {
  const root = rootSelector ? document.querySelector(rootSelector) : document.body;
  const vw = document.documentElement.clientWidth;
  const out = [];
  const describe = el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const scrollsOnPurpose = el => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowX)) return true; } return false; };
  // An ancestor that clips (hidden/clip) inside the viewport, or the element being SVG text or visually hidden, is not a page overflow.
  const clippedInside = el => { for (let p = el; p && p !== document.body; p = p.parentElement) { if (p instanceof SVGElement) return true; const o = getComputedStyle(p); if (/(hidden|clip)/.test(o.overflowX)) { const b = p.getBoundingClientRect(); if (b.right <= vw + 1 && b.left >= -1) return true; } } return false; };
  if (document.documentElement.scrollWidth > vw + 1) out.push({ kind: 'document-scroll', detail: `${document.documentElement.scrollWidth} > ${vw}` });
  if (!root) { out.push({ kind: 'missing-root', detail: rootSelector }); return out; }
  for (const el of root.querySelectorAll('*')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if ((r.right > vw + 1 || r.left < -1) && !scrollsOnPurpose(el)) out.push({ kind: 'outside-viewport', detail: `${describe(el)} ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}` });
    else if (/(hidden|clip)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 2 && !/^(input|textarea|select|button)$/i.test(el.tagName) && !/(ellipsis)/.test(cs.textOverflow)) out.push({ kind: 'clipped-content', detail: `${describe(el)} scrollWidth ${el.scrollWidth} > ${el.clientWidth} (${(el.textContent || '').trim().slice(0, 30)})` });
  }
  // Text that paints outside the viewport even though its element box does not (for example nowrap text in a table cell).
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim() || !node.parentElement || scrollsOnPurpose(node.parentElement) || clippedInside(node.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const q of range.getClientRects()) {
      if (q.width && (q.right > vw + 1 || q.left < -1)) { out.push({ kind: 'text-outside-viewport', detail: `"${node.textContent.trim().slice(0, 40)}" ${Math.round(q.left)}..${Math.round(q.right)} of ${vw}` }); break; }
    }
  }
  return out.slice(0, 25);
}

(async () => {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  let failures = 0;
  for (const route of routes) {
    for (const dir of directions) {
      for (const width of widths) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, locale: dir === 'rtl' ? 'ar' : 'en' });
        const page = await context.newPage();
        await page.goto(base + route, { waitUntil: 'load', timeout: 90000 });
        await page.waitForTimeout(1200);
        await page.evaluate(d => { document.documentElement.dir = d; }, dir);
        await page.waitForTimeout(300);
        const offenders = await page.evaluate(inspectPage, selector);
        if (offenders.length) {
          failures += 1;
          console.error(`FAIL ${route} ${dir} ${width}px`);
          for (const o of offenders) console.error(`  ${o.kind}: ${o.detail}`);
        } else console.log(`ok   ${route} ${dir} ${width}px`);
        if (shots) {
          fs.mkdirSync(shots, { recursive: true });
          const name = `${prefix || route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}-${width}px-${dir}.png`;
          await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
          const target = selector ? await page.$(selector) : null;
          await (target || page).screenshot({ path: path.join(shots, name), ...(target ? {} : { fullPage: true }) });
        }
        await context.close();
      }
    }
  }
  await browser.close();
  if (failures) { console.error(`${failures} layout failure(s)`); process.exit(1); }
  console.log('No horizontal overflow or clipping found.');
})();
