import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = read('src/styles/public-button-theme.css');
const gate = ':root:has([data-public-auth-button-theme="active"])';

test('Auth button theme is scoped to non-Home public pages, including verified Vault', () => {
  const app = read('src/pages/_app.tsx');
  assert.ok(app.includes("import '../styles/public-button-theme.css';"));
  assert.ok(app.includes("data-public-auth-button-theme={ router.pathname === '/' ? undefined : 'active' }"));
  assert.equal(app.match(/data-public-auth-button-theme=/g)?.length, 1);
  assert.ok(read('src/components/public/CustomerVaultChrome.tsx').includes('data-public-auth-button-theme="active"'));
  assert.ok(!read('src/pages/index.tsx').includes('data-public-auth-button-theme'));
  // Each style rule starts with the route gate; commas inside :is/:where are not separate selectors.
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split(/[{}]/).map(s => s.trim());
  const selectors = rules.filter(s => s.startsWith(':'));
  assert.ok(selectors.length >= 12);
  for (const selector of selectors) {
    assert.ok(selector.startsWith(gate), selector);
    // All top-level selector branches in grouped rules must have the same gate.
    let depth = 0, start = 0;
    for (let i = 0; i < selector.length; i++) {
      if (selector[i] === '(') depth++;
      if (selector[i] === ')') depth--;
      if (selector[i] === ',' && depth === 0) {
        assert.ok(selector.slice(start, i).trim().startsWith(gate));
        start = i + 1;
      }
    }
    assert.ok(selector.slice(start).trim().startsWith(gate));
  }
  assert.match(read('src/components/public/ClosingBand.tsx'), /\.cb-cta\{[^}]*background:var\(--public-brand-lime\)/);
  assert.match(read('src/components/PublicShare.tsx'), /\.ps-action\{[^}]*border-radius:50%/);
});

test('explicit labelled actions retain the Auth visual contract',()=>{
  const baseline=read('src/styles/public-interactions.css');
  for(const token of ['var(--public-hover-radius)','var(--public-lime-tint)','var(--public-brand-green)','var(--public-button-hover)','min-height: 52px','font: 700 var(--public-responsive-cta-size)/1.35 var(--font-sans)','text-decoration: underline']){
    assert.ok(css.includes(token),token);
    assert.ok(baseline.includes(token),token);
  }
  for(const [path,selector] of [
    ['src/components/public/ClosingBand.tsx','cb-cta'],
    ['src/components/ProductPage.tsx','pdp-cta'],
    ['src/components/ContactLocation.tsx','cl-cta'],
    ['src/components/ShopListingView.tsx','shop-card-action'],
    ['src/pages/post/[slug].tsx','post-related-all'],
    ['src/pages/relay-os/index.tsx','api-wa-link'],
    ['src/components/orders/OrdersPage.tsx','ord-quiet'],
    ['src/components/cart/CartPage.tsx','cart-quiet-refresh'],
    ['src/components/orders/SubmitRequestForm.tsx','sr-action'],
  ]){
    assert.ok(read(path).includes(selector),path);
    assert.ok(css.includes('.'+selector),selector);
  }
  for(const token of ['[aria-disabled="true"]','prefers-reduced-motion: reduce','forced-colors: active',':focus-visible'])assert.ok(css.includes(token),token);
  assert.match(read('src/components/cart/CartPage.tsx'),/\.cart-quiet-refresh\{[^}]*background:var\(--public-bg\);color:var\(--public-brand-green\)/);
});
test('no wildcard can recolour component-owned controls or override cards',()=>{
  assert.doesNotMatch(css,/button:not\(|--public-card-radius\s*:|--public-hover-radius:\s*6px/);
  assert.doesNotMatch(css,/\.wc-wa\b|\.wc-chip\b|\.ps-action\b|\.pager-arrow\b|\.pp-tab\b|\.vl-ui-icon-action\b|\.eta-send\b/);
  assert.doesNotMatch(css,/\.hdr-cart\b|\.nav-trigger\b/);
  const cart=read('src/components/HeaderCart.tsx');
  const menu=read('src/components/Header.tsx');
  assert.match(cart,/background:none;border:0;border-radius:10px/);
  assert.match(cart,/@media \(hover:hover\) and \(pointer:fine\)\{\s*\.hdr-cart:hover\{background:var\(--public-brand-lime\);border-radius:var\(--public-hover-radius\)\}/);
  assert.match(menu,/@media \(hover:hover\) and \(pointer:fine\)\{\s*\.nav-trigger:hover\{background:var\(--public-brand-lime\);border-radius:var\(--public-hover-radius\)\}/);
  const support=read('src/components/SupportWidget.tsx');
  assert.match(support,/\.wc-chip\{[^}]*border-radius:9999px;background:transparent/);
  assert.match(support,/\.wc-wa\{[^}]*border-radius:50%/);
  assert.match(read('src/components/Pager.tsx'),/border-radius:50%;background:#fff/);
  assert.ok(read('src/pages/relay-os/index.tsx').includes('className={`pp-tab '));
});

test('header Cart shares the exact Shop icon with navigation and retains the live count',()=>{
  const cart=read('src/components/HeaderCart.tsx');
  const icons=read('src/lib/publicNavigationIcons.ts');
  const asset=read('public/icons/shopping-bag.svg');
  const shop=[...icons.matchAll(/^\s*Shop: '([^']+)',/gm)].map(match=>match[1]);
  assert.equal(shop.length,2);
  assert.ok(cart.includes("import { NAV_ICON_PATHS, navIconViewBox } from '../lib/publicNavigationIcons';"));
  assert.ok(cart.includes("viewBox={ navIconViewBox( 'Shop' ) }"));
  assert.ok(cart.includes('<path d={ NAV_ICON_PATHS.Shop } />'));
  assert.ok(asset.includes('viewBox="'+shop[1]+'"'));
  assert.ok(asset.includes('d="'+shop[0]+'"'));
  assert.match(cart,/\.hdr-cart-glyph svg\{inline-size:36px;block-size:36px;display:block;fill:currentColor\}/);
  assert.match(cart,/<svg viewBox=\{ navIconViewBox\( 'Shop' \) \}[^>]*>\s*<path d=\{ NAV_ICON_PATHS.Shop \} \/>\s*<\/svg>/);
  assert.match(cart,/\{ badge && \(\s*<span className="hdr-cart-n" aria-hidden="true" dir="ltr"\s+data-wc-no-translate="true">\{ badge \}<\/span>/);
  assert.match(cart,/\.hdr-cart\{[^}]*position:relative;[^}]*inline-size:44px;min-height:44px/);
  assert.match(cart,/\.hdr-cart-n\{[^}]*position:absolute;right:0;bottom:0;[^}]*block-size:18px;[^}]*background:var\(--public-brand-lime\);color:var\(--public-brand-green\);[^}]*font-size:12px;[^}]*white-space:nowrap;[^}]*pointer-events:none;direction:ltr/);
  assert.doesNotMatch(cart,/<text[\s\S]*?className="hdr-cart-n"/);
  assert.ok(cart.includes("window.addEventListener( 'storage', sync )"));
  assert.ok(cart.includes("window.addEventListener( CART_CHANGED_EVENT, sync )"));
  assert.ok(cart.includes('cartCount()'));
  assert.ok(cart.includes("href=\"/checkout/\""));
  assert.ok(cart.includes('aria-label={ accessibleName }'));
  assert.ok(cart.includes('data-wc-no-translate="true"'));
  assert.ok(cart.includes('const BADGE_CEILING = 99;'));
});
