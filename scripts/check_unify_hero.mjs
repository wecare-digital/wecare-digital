import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as rotation from '../src/lib/publicHeroRotation.ts';
import { nanoClimateHeroWords } from '../src/lib/nanoClimateHeroWords.ts';
import { shopHeroWords } from '../src/content/shopHeroWords.ts';

import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
const paint = [
  { tint:'#fef3c7', dot:'#f0a818' },
  { tint:'#ede9fe', dot:'#9849e8' },
  { tint:'#e0f7c8', dot:'#3da35a' },
  { tint:'#dbeafe', dot:'#2563eb' },
];
const colours = words => words.map(({ tint, dot }) => ({ tint, dot }));
const old = ['one','two','three','four'].map(word=>({word,tint:'#e5e7eb',dot:'#374151'}));
test('Home words keep their exact colours and order', () => {
  assert.equal(typeof rotation.homeHeroWords, 'function');
  const words=rotation.homeHeroWords(['consumers','enterprises','climate tech','frontier tech']);
  assert.deepEqual(words.map(w=>w.word),['consumers','enterprises','climate tech','frontier tech']);
  assert.deepEqual(colours(words),paint);
});
test('the render selector overrides legacy caller colours without changing words',()=>{
  assert.equal(typeof rotation.heroWordAt,'function');
  const actual=old.map((_,i)=>rotation.heroWordAt(old,i));
  assert.deepEqual(actual.map(w=>w.word),['one','two','three','four']);
  assert.deepEqual(colours(actual),paint);
  assert.equal(old[0].tint,'#e5e7eb');
});
test('every four-slot hero shares one 2400ms clock and resumes without replay', () => {
  const timers = new Map();
  let id=0, ticks=0;
  const clock=rotation.createHeroRotationClock((tick,interval)=>{
    assert.equal(interval,2400);
    timers.set(++id,tick); return id;
  }, timer=>timers.delete(timer), ()=>ticks++);
  assert.equal(rotation.HERO_ROTATION_INTERVAL_MS*paint.length,9600);
  clock.sync(true); clock.sync(true);
  assert.equal(timers.size,1);
  for(let i=0;i<8;i++) for(const tick of timers.values()) tick();
  assert.equal(ticks,8);
  clock.sync(false); assert.equal(timers.size,0); assert.equal(ticks,8);
  clock.sync(true); assert.equal(timers.size,1); assert.equal(ticks,8);
  for(const tick of timers.values()) tick();
  assert.equal(ticks,9);
  clock.stop(); assert.equal(timers.size,0);
});

test('static word retains its existing paint; an empty list stays empty',()=>{
  assert.equal(typeof rotation.heroWordAt,'function');
  assert.deepEqual(rotation.heroWordAt(old.slice(0,1),0),old[0]);
  assert.equal(rotation.heroWordAt([],0),undefined);
});
for(const [mode,first] of [['air','Air'],['weather','Weather']]) test(`${mode}: four actual capability words and the Home colour sequence`,()=>{
  const words=nanoClimateHeroWords(mode);
  assert.deepEqual(words.map(w=>w.word),[first,'Forecast','History','Daylight']);
  assert.deepEqual(colours(words),paint);
});
const shop={
  'grahak-os':['Channels','Workflow','Consultation','Automation'],
  'sehat':['Appointments','Booking','Coordination','Care'],
  'elsewhere-visa':['Preparation','Documents','Tracking','Requirements'],
  'elsewhere-trip':['Planning','Itinerary','Travel','Stays'],
  'expo-week':['Destinations','Discovery','Expo access','Experiences'],
  'dastavez-drafting':['Drafts','Documents','Preparation','Review'],
  'dastavez-registration':['Paperwork','Filing','Requirements','Status'],
  'dastavez-legal-reference':['Research','References','Context','Sources'],
  'guided-resolution':['Preparation','Guidance','Coordination','Support'],
  'file-assist':['Case materials','Organisation','Submission','Requirements'],
  'paperwork':['Documents','Preparation','Format','Delivery'],
  'anew':['Reflection','Perspective','Reading','Clarity'],
  'hunar-kaushal':['Skills','Learning','Practice','Progress'],
  'hunar-prastuti':['CV','Profile','Pitch deck','Experience'],
  'merchandise':['Merchandise','Fit','Delivery','Variants'],
  'kiosk':['Kiosk','Specifications','Delivery','Hardware'],
  'contribute':['Contribution','Review','Receipt','Editorial work'],
};
for(const [slug,expected] of Object.entries(shop)) test(`${slug}: four existing product cues`,()=>{
  const words=shopHeroWords(slug);
  assert.deepEqual(words.map(w=>w.word),expected);
  assert.deepEqual(colours(words),paint);
});
test('unmapped catalogue product uses truthful existing purchase-stage cues',()=>{
  const words=shopHeroWords('unknown');
  assert.deepEqual(words.map(w=>w.word),['Details','Price','Checkout','Review']);
  assert.deepEqual(colours(words),paint);
});


test('Home and shared heroes use approved common mobile roles with preserved fallback tokens', () => {
  const tokens = readFileSync('src/styles/tokens.css', 'utf8');
  const home = readFileSync('src/pages/index.tsx', 'utf8');
  const hero = readFileSync('src/components/RotatingHero.tsx', 'utf8');
  assert.match(tokens, /--public-narrow-hero-size:\s*clamp\(27px,9\.4vw,32px\);/);
  assert.match(home, /\.home-head\{font-size:var\(--public-narrow-hero-size\)\}/);
  assert.match(hero, /\.rh-shell\.uses-mobile-foundation \.rh-head\{font-size:var\(--public-narrow-hero-size\)\}/);
  assert.match(home, /@media\(min-width:280px\) and \(max-width:399px\)/);
  assert.match(hero, /@media\(min-width:280px\) and \(max-width:399px\)/);
  assert.match(hero, /@media\(max-width:279px\)/);
  assert.ok(has(home, '<HomeMobilePilotStyles />'),'Home explicitly mounts its layout styles');
  const app=readFileSync('src/pages/_app.tsx','utf8');
  const pilot=readFileSync('src/components/public/HomeMobilePilotStyles.tsx','utf8');
  const foundation=readFileSync('src/components/public/PublicPageFoundation.tsx','utf8');
  const vault=readFileSync('src/components/public/CustomerVaultChrome.tsx','utf8');
  assert.ok(has(app, '<PublicPageFoundation />'));
  assert.ok(has(vault, '<PublicPageFoundation />'));
  assert.ok(has(foundation, 'data-public-type-scale="unified-v2"'));
  assert.ok(has(hero, 'enlargedMobileType = true'));
  for(const role of ['--public-enlarged-hero-size','--public-enlarged-body-size']){
    assert.ok(has(tokens, role));assert.ok(has(tokens, 'var('+role+')'));assert.ok(!foundation.includes('--public-body-size:'));if(has(role, 'hero'))assert.ok(has(pilot, 'var('+role+')'));
  }
});
test('Nano Climate uses the shared hero typography without local overrides', () => {
  const page = readFileSync('src/pages/atmos/nano-climate.tsx', 'utf8');
  assert.doesNotMatch(page, /\.nc-v13-hero-copy \.rh-(?:head|sub|eyebrow)[\w-]*\s*\{/);
  assert.match(page, /<RotatingHero insideMain mobileFoundation compact pillAfterFrame/);
  assert.match(page, /\.vl-live-clock-layout\{padding-top:calc\(var\(--public-shell-header-height\) \+ var\(--public-hero-top\)\)/);
  assert.match(page, /padding-block-end:var\(--public-hero-section-gap\)/);
});
test('all rotating pills retain Home timing and the same paint boundary', () => {
  const pill = readFileSync('src/components/RotatingPill.tsx', 'utf8');
  assert.equal(rotation.HERO_ROTATION_INTERVAL_MS, 2400);
  assert.match(pill, /transition:background-color \.52s cubic-bezier\(\.16,1,\.3,1\)/);
  assert.match(pill, /transition:opacity \.42s cubic-bezier\(\.16,1,\.3,1\),transform \.42s/);
  assert.match(pill, /animation:rp-shutter-enter \.78s cubic-bezier\(\.16,1,\.3,1\) \.18s backwards/);
  assert.match(pill, /animation:rp-dot-enter \.5s cubic-bezier\(\.34,1\.56,\.64,1\) \.72s backwards/);
  assert.doesNotMatch(pill, /setPhase|is-armed|is-shown/, 'No post-hydration entrance reset');
  assert.match(pill, /width:\.33em;height:\.33em;flex:0 0 \.33em/);
  assert.match(pill, /heroWordAt\(/);
});


test('Home and standard heroes consume the same top, bottom and section spacing', () => {
  const tokens = readFileSync('src/styles/tokens.css','utf8');
  const home = readFileSync('src/pages/index.tsx','utf8');
  const hero = readFileSync('src/components/RotatingHero.tsx','utf8');
  for(const source of [home,hero]) {
    assert.match(source,/padding-top:var\(--public-shell-header-height\)/);
    assert.match(source,/padding:var\(--public-hero-top\)[^;]*var\(--public-page-bottom\)/);
    assert.match(source,/gap:var\(--public-hero-section-gap\)/);
    assert.match(source,/margin:var\(--public-hero-description-gap\) 0 0/);
  }
  for(const value of ['--public-shell-header-height: 108px;','--public-shell-header-height: 96px;',
    '--public-hero-top: 80px;','--public-hero-top: var(--public-mobile-hero-top);',
    '--public-page-bottom: 48px;','--public-page-bottom: 40px;',
    '--public-hero-description-gap: 24px;']) assert.ok(has(tokens, value),value);
});
// The Public acceptance audit workflow was removed on 7 Dec 2026 (owner: no slow PR
// browser audits; it starved runners for the required release check). The audit
// script stays runnable locally, so its hinge emulation contract is still checked.
test('acceptance audit script keeps actual hinge emulation',()=>{
  const audit=readFileSync('scripts/audit_public_acceptance.mjs','utf8');
  assert.match(audit,/Emulation\.setDeviceMetricsOverride/);
  assert.match(audit,/displayFeature:\{orientation:'vertical', \.\.\.profile\.hinge\}/);
  assert.match(audit,/horizontal-viewport-segments: 2/);
  assert.match(audit,/Emulation\.setDevicePostureOverride/);
  assert.match(audit,/Fold hinge emulation did not activate/);
  assert.match(audit,/Home actual next section gap mismatch/);
});

const taskLabels = {
  auth: ['verify', 'review', 'update', 'continue'],
  shop: ['products', 'services', 'requests', 'contributions'],
  orders: ['orders', 'payments', 'invoices', 'purchases'],
  paymentStatus: ['status', 'verification', 'details', 'next steps'],
  paymentRecovery: ['payment status', 'verification', 'details', 'next steps'],
  invoice: ['invoice', 'amount', 'details', 'review'],
  '/udyam-bids/': ['Tender discovery', 'Tender tracking', 'Availability', 'Not launched'],
  '/get-kosh/': ['Prepaid cards', 'Service information', 'Availability', 'Not launched'],
};
for (const [surface, labels] of Object.entries(taskLabels)) test(`${surface} has exactly four truthful Home-colour cues`, () => {
  const words = rotation.PUBLIC_TASK_HERO_WORDS?.[surface];
  assert.ok(words, `Missing rotating vocabulary: ${surface}`);
  assert.deepEqual(words.map(w => w.word), labels);
  assert.equal(new Set(labels).size, 4);
  assert.deepEqual(colours(words.map((_, i) => rotation.heroWordAt(words, i))), paint);
  assert.equal(words.length * rotation.HERO_ROTATION_INTERVAL_MS, 9600);
});

test('customer task and holding routes bind the shared four-slot vocabulary without losing fixed state headings', () => {
  const surfaces = {
    'src/pages/auth.tsx': 'auth',
    'src/components/ShopListingView.tsx': 'shop',
    'src/components/orders/OrdersPage.tsx': 'orders',
    'src/pages/checkout/status.tsx': 'paymentStatus',
    'src/components/cart/CheckoutActive.tsx': 'paymentRecovery',
    'src/components/cart/CheckoutDue.tsx': 'invoice',
  };
  for (const [path, key] of Object.entries(surfaces)) {
    const source = readFileSync(path, 'utf8');
    assert.ok(has(source, 'PUBLIC_TASK_HERO_WORDS.' + key), path);
    assert.doesNotMatch(source, /words\s*[:=]\s*(?:\{\s*)?\[\s*\]/, path);
    assert.ok(has(source, 'decorativeRotation'), path);
  }
  const upcoming = readFileSync('src/components/public/UpcomingProductPage.tsx', 'utf8');
  assert.ok(has(upcoming, 'PUBLIC_TASK_HERO_WORDS[path]'));
  assert.ok(has(upcoming, 'Not launched') && has(upcoming, 'decorativeRotation'));
  assert.ok(readFileSync('src/pages/auth.tsx','utf8').includes("review ? 'Customer details' : 'Sign in'"));
  assert.ok(readFileSync('src/pages/checkout/status.tsx','utf8').includes('frame={ copy.title }'));
  assert.ok(readFileSync('src/pages/checkout/success.tsx','utf8').includes("export { default } from './status'"));
  assert.ok(readFileSync('src/components/RotatingHero.tsx','utf8').includes('homeRhythm = true'));
  assert.doesNotMatch(readFileSync('src/pages/404.tsx','utf8'), /Rotating(?:Hero|Pill)/);
});
