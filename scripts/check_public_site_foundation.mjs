import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(path, 'utf8');

test('ordinary public and owner-verified Vault share route-lifetime typography and rail styling', () => {
  const foundation = read('src/components/public/PublicPageFoundation.tsx');
  const app = read('src/pages/_app.tsx');
  const vault = read('src/components/public/CustomerVaultChrome.tsx');
  assert.ok(app.includes('<PublicPageFoundation />'));
  assert.ok(vault.includes('<PublicPageFoundation />'));
  assert.ok(foundation.includes('--public-body-size:var(--public-enlarged-body-size)'));
  assert.ok(foundation.includes(':is(.public-action-tail,.vault-public-action-tail)'));
  assert.ok(vault.includes('url={ SAFE_VAULT_SHARE_URL }'));
  assert.ok(vault.includes('/orders/'));
  assert.ok(!vault.includes('<PublicToastProvider'));
});

test('all existing continuous shelves use the common controller and Home feature heading role', () => {
  for (const name of ['ShopListingView','BlogIndexView','ProductBlogPanel']) {
    const source = read('src/components/'+name+'.tsx');
    assert.ok(source.includes('usePublicShelf<'), name);
    assert.ok(source.includes('data-public-shelf-track=""'), name);
    assert.ok(source.includes('data-public-shelf-card=""'), name);
    assert.ok(source.includes('data-public-shelf-progress=""'), name);
    assert.ok(source.includes('font-size:var(--public-feature-heading-size)'), name);
    assert.ok(!source.includes('new ResizeObserver( measureShelf )'), name);
    assert.ok(!source.includes('el.scrollWidth - el.clientWidth'), name);
  }
  const hook = read('src/components/public/usePublicShelf.ts');
  assert.ok(hook.includes('shelfGeometry('));
  assert.ok(hook.includes('shelfOffset('));
  assert.ok(hook.includes("child.getAttribute('data-post-slug') === anchorSlug"));
  assert.ok(hook.includes('observer?.disconnect()'));
});

test('calculator, appointment and Vault equivalent headings and controls use public roles', () => {
  const calculator = read('src/components/greenLedger/GreenLedgerStyles.tsx');
  const planner = read('src/components/public/AppointmentPlanner.module.css');
  const vault = read('src/components/get/GetPage.tsx');
  assert.ok(calculator.includes('padding:calc(var(--public-hero-section-gap) - var(--public-page-bottom)) var(--public-responsive-gutter) var(--public-page-bottom)'));
  assert.ok(calculator.includes(':focus-visible:not([data-public-form-field])'));
  assert.ok(!calculator.includes('.gl-field.has-error .gl-input{outline:'));
  assert.ok(planner.includes('font-size:var(--public-mobile-form-font-size)'));
  assert.ok(vault.includes('.sf-card-title{margin:0;font-size:var(--public-feature-heading-size)'));
});

test('public product, legal, travel, appointment knowledge and receipt presentation use shared roles', () => {
  const product = read('src/components/ProductPage.tsx');
  const legal = read('src/components/LegalDocument.tsx');
  const travel = read('src/components/ElsewhereTravelAssistant.tsx');
  const knowledge = read('src/components/public/HospitalAssistanceKnowledge.module.css');
  const receipt = read('src/components/cart/CheckoutReceipt.tsx');
  const policy = read('src/components/public/PublicPolicyDetails.tsx');
  assert.ok(product.includes('max-width:min(var(--public-reading-max),100%)'));
  assert.ok(product.includes('.pdp-detail-tools{margin-top:var(--public-hero-section-gap)'));
  assert.ok(legal.includes('.lgd-h3{margin:0 0 10px;font-size:var(--public-feature-heading-size)'));
  assert.ok(travel.includes('.eta-panel{min-width:0;padding:var(--public-card-padding)}'));
  assert.ok(knowledge.includes('.knowledge h2{font-size:var(--public-feature-heading-size)'));
  assert.ok(receipt.includes('.receipt-items strong{font-size:var(--public-supporting-size)'));
  assert.ok(policy.includes('padding:0 var(--public-responsive-gutter) var(--public-page-bottom)'));
});

test('shared shelf has no retired closures and narrative and map roles stay aligned', () => {
  for (const name of ['ShopListingView','BlogIndexView','ProductBlogPanel']) {
    const source=read('src/components/'+name+'.tsx');
    assert.equal((source.match(/= usePublicShelf</g)||[]).length,1,name);
    assert.ok(!source.includes('const scrollShelf ='),name);
    assert.ok(!source.includes('observer?.disconnect(); window.removeEventListener'),name);
  }
  assert.ok(read('src/components/ShopListingView.tsx').includes('.shop-card-tag{margin:0;font-size:var(--public-body-size)'));
  assert.ok(!read('src/pages/shop/[slug].tsx').includes('.shopd-p{font-size:18px}'));
  assert.ok(read('scripts/audit_public_acceptance.mjs').includes('expectedHeight:Math.max(360,Math.min(400,innerWidth*.92))'));
  assert.ok(read('src/components/ContactLocation.tsx').includes('height:clamp(360px,92vw,400px)'));
});
