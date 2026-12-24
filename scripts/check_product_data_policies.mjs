import assert from 'node:assert/strict';
import { policyForPublicPath } from './product_policy_expectations.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const policies = JSON.parse(read('src/content/productDataPolicies.json'));
const pageRoot = new URL('src/pages/', root);
const pagePath = fileURLToPath(pageRoot);
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
}
// /404 is an error document; /design-preview is the unlinked internal noindex design viewer.
const excluded = new Set(['/404', '/design-preview']);
const routes = walk(pagePath).filter(p => p.endsWith('.tsx')).map(p => '/' + relative(pagePath, p).split(sep).join('/').replace(/\.tsx$/, '').replace(/(^|\/)index$/, '')).map(p => p.replace(/\/$/, '') || '/').filter(p => !excluded.has(p) && !/^\/(?:_|api(?:\/|$)|workspace(?:\/|$)|ws(?:\/|$)|admin(?:\/|$))/.test(p));
assert.deepEqual(Object.keys(policies).sort(), [...new Set(routes)].sort(), 'Every applicable public page must have an explicit data-policy entry (or reviewed exception)');
const forbiddenLabels = ['Data and information sources', 'Licensing and intellectual property', 'Accuracy and freshness', 'Privacy and data handling', 'Corrections and removal'];
for (const [route, policy] of Object.entries(policies)) {
  assert.equal(typeof policy.commerce, 'boolean', route + ': explicit commerce decision');
  assert.ok(Array.isArray(policy.rows) && (policy.commerce || policy.rows.length > 0), route + ': substantive policy rows');
  assert.equal(new Set(policy.rows.map(row => row.label)).size, policy.rows.length, route + ': unique row headings');
  for (const row of policy.rows) {
    assert.ok(row.label.trim() && typeof row.text === 'string' && row.text.trim().length > 20, route + ': substantive row');
    assert.ok(!forbiddenLabels.includes(row.label), route + ': no compulsory generic headings');
    for (const link of row.links ?? []) assert.ok(link.label.trim() && /^(?:https:\/\/|mailto:one@wecare\.digital$|\/(?:terms|privacy)\/$)/.test(link.href), route + ': safe policy link');
  }
}
for (const route of ['/atmos/nano-climate','/auth','/contact','/privacy','/']) assert.equal(policies[route].commerce, false, route + ': no transaction placeholders');
// Owner decision 2026-12-18: the former drafts are live paid products, so each carries the canonical commerce policy.
const paidFormerDrafts = ['/atmos/mattercount','/get-kosh','/udyam-bids','/niji-setu/khata','/niji-setu/parichay','/elsewhere/flight','/elsewhere/rail','/elsewhere/cruise',...Object.keys(policies).filter(route => route.startsWith('/bharat-search/'))];
assert.equal(paidFormerDrafts.length, 16, 'sixteen former drafts');
for (const route of paidFormerDrafts) assert.ok(policies[route].commerce === true && policies[route].delivery?.trim().length > 20, route + ': paid product commerce policy with delivery terms');
assert.deepEqual(policies['/hilos'].rows.map(row => row.label), ['Third-party services'], 'Hilos consultation only');
assert.ok(policies['/hilos'].commerce && policies['/shop/[slug]'].commerce && !policies['/shop/[slug]'].rows.length, 'Retain product-specific commerce policies; do not add generic catalogue licence rows');
// No product policy promises permanently uncharged access or implies that unavailable services can be purchased.
const fixedFreeCopy = /\b(?:free of charge|without (?:charge|payment)|no payment is (?:required|offered|collected)|available free|reading articles is free|free use|free tool|free tracking|tracking itself is free)\b/i;
for (const [route, policy] of Object.entries(policies)) assert.doesNotMatch(JSON.stringify(policy), fixedFreeCopy, route + ': no blanket free-access wording');
for (const file of ['src/content/publicPolicyDetails.ts','src/content/productCommerce.ts']) assert.doesNotMatch(read(file), fixedFreeCopy, file + ': no legacy free-access policy copy');
const pricingDisclosure = /applicable charges (?:are|will be) disclosed before you authorise a purchase/i;
const offeringRoutes = ['/atmos/mattercount','/atmos/nano-climate','/aastha/panchang','/elsewhere/activities','/vault','/blog','/blog/topic/[topic]','/post/[slug]',...Object.keys(policies).filter(route => route.startsWith('/bharat-search/'))];
for (const route of offeringRoutes) assert.match(policies[route].rows.map(row => row.text).join(' '), pricingDisclosure, route + ': disclose charges before authorisation');
// The seven standalone former drafts are purchasable now: no route may still describe itself as unavailable or planned.
for (const route of ['/get-kosh','/udyam-bids','/niji-setu/khata','/niji-setu/parichay','/elsewhere/flight','/elsewhere/rail','/elsewhere/cruise']) assert.doesNotMatch(JSON.stringify(policies[route]), /not currently available|not yet available|draft until|until launch|planned|enquir/i, route + ': paid product copy must not describe an unavailable service');
for (const route of ['/elsewhere/flight','/elsewhere/rail','/elsewhere/cruise']) assert.match(JSON.stringify(policies[route]), /excludes (?:fares|tickets)/i, route + ': planning fee states what it excludes');
assert.match(policies['/get-kosh'].rows.map(row => row.text).join(' '), /not stored value or a card balance/i, 'GetKosh fee is not stored value');
assert.match(policies['/elsewhere/arogya-yatra'].rows[0].text, /does not confirm a hospital appointment or authorise a payment/i, 'Appointment enquiry does not authorise a charge');

const ui = read('src/components/public/PolicyDetails.tsx');
assert.ok(ui.includes('productDataPolicyForRoute(pathname)') && ui.includes('const baseRows = commerce ?') && ui.includes('...contextualRows'), 'Shared row selection and conditional commerce');
assert.ok(!policies['/404'] && !policies['/design-preview'] && policies['/'].rows.some(row => row.label === 'Applicable policies'), 'Home policy and error-document 404 exception');
// Dedicated pages retain their specific policies. Canonical Shop-only pages use
// the dynamic commerce policy; no alternate URL mapping survives.
for (const route of ['/hilos','/elsewhere/visa','/elsewhere/trip','/expo-week',
  '/dastavez/registration',
  '/aastha/vidhi','/aastha/samagri','/anew','/hunar/kaushal','/hunar/prastuti',
  '/elsewhere/flight','/elsewhere/rail','/elsewhere/cruise','/niji-setu/parichay','/niji-setu/khata','/get-kosh','/udyam-bids']) {
  assert.ok(policies[route]?.commerce, route + ': canonical paid product policy');
  assert.deepEqual(policyForPublicPath(route), policies[route]);
}
assert.deepEqual(policyForPublicPath('/shop/guided-resolution/'), policies['/shop/[slug]']);
assert.deepEqual(policyForPublicPath('/blog/topic/example/'), policies['/blog/topic/[topic]']);
assert.deepEqual(policyForPublicPath('/post/example/'), policies['/post/[slug]']);
assert.deepEqual(policyForPublicPath('/'), policies['/'], 'Home uses the registered policy links');
assert.deepEqual(policyForPublicPath('/auth/'), policies['/auth']);
assert.deepEqual(policyForPublicPath('/vault/'), policies['/vault']);
assert.equal(policyForPublicPath('/404/'), undefined);
console.log('Product data policy coverage: ' + routes.length + ' public route templates');

const rights = JSON.parse(read('docs/execution/product-data-rights-review-20261212.json'));
assert.ok(rights.entries.length > 0 && new Set(rights.entries.map(entry => entry.id)).size === rights.entries.length, 'Unique source evidence entries');
for (const entry of rights.entries) {
  assert.ok(entry.evidence && read(entry.evidence).length > 0, 'Evidence reference: ' + entry.id);
  if (entry.permissionState !== 'APPROVED_FOR_SCOPED_PUBLICATION') assert.deepEqual(entry.approvedOperations, [], 'Unverified evidence cannot grant publication: ' + entry.id);
  else assert.ok(entry.agreementReference && entry.lastVerifiedAt && entry.approvedOperations.includes('display'), 'Approval must have written evidence and scope: ' + entry.id);
}
