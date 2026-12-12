import assert from 'node:assert/strict';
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
const excluded = new Set(['/', '/404', '/terms', '/privacy']);
const routes = walk(pagePath).filter(p => p.endsWith('.tsx')).map(p => '/' + relative(pagePath, p).split(sep).join('/').replace(/\.tsx$/, '').replace(/(^|\/)index$/, '')).map(p => p.replace(/\/$/, '') || '/').filter(p => !excluded.has(p) && !/^\/(?:_|api(?:\/|$)|workspace(?:\/|$)|ws(?:\/|$)|admin(?:\/|$))/.test(p));
assert.deepEqual(Object.keys(policies).sort(), [...new Set(routes)].sort(), 'Every applicable public page must have an explicit data-policy entry (or reviewed exception)');
for (const [route, policy] of Object.entries(policies)) {
  for (const field of ['scope', 'rights', 'accuracy']) assert.ok(typeof policy[field] === 'string' && policy[field].trim().length > 20, route + ': missing ' + field);
  if ('privacy' in policy) assert.ok(typeof policy.privacy === 'string' && policy.privacy.trim().length > 20, route + ': invalid privacy notice');
}
const ui = read('src/components/public/PolicyDetails.tsx');
for (const label of ['Data and information sources', 'Licensing and intellectual property', 'Accuracy and freshness', 'Corrections and removal', 'Applicable policies']) assert.ok(ui.includes(label), 'Missing policy row: ' + label);
assert.ok(ui.includes('productDataPolicyForRoute(pathname)') && ui.includes('mailto:one@wecare.digital') && ui.includes('href="/terms/"') && ui.includes('href="/privacy/"'), 'Shared policy lookup and existing legal/contact routes');
assert.ok(!policies['/'] && !policies['/404'], 'Preserve existing Home/404 disclosure exceptions');
console.log('Product data policy coverage: ' + routes.length + ' public route templates');

const rights = JSON.parse(read('docs/execution/product-data-rights-review-20261212.json'));
assert.ok(rights.entries.length > 0 && new Set(rights.entries.map(entry => entry.id)).size === rights.entries.length, 'Unique source evidence entries');
for (const entry of rights.entries) {
  assert.ok(entry.evidence && read(entry.evidence).length > 0, 'Evidence reference: ' + entry.id);
  if (entry.permissionState !== 'APPROVED_FOR_SCOPED_PUBLICATION') assert.deepEqual(entry.approvedOperations, [], 'Unverified evidence cannot grant publication: ' + entry.id);
  else assert.ok(entry.agreementReference && entry.lastVerifiedAt && entry.approvedOperations.includes('display'), 'Approval must have written evidence and scope: ' + entry.id);
}
