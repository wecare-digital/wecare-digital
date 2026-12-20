import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wsOrderRecordPath, recordPath } from '../src/lib/recordIdentity.ts';

for (const ref of ['ORD-001', 'order / café & #42', 'x?next=/workspace', '注文-12']) {
  const path = wsOrderRecordPath(ref);
  const url = new URL(path, 'https://wecare.digital');
  assert.equal(url.pathname, '/ws/commerce');
  assert.deepEqual([...url.searchParams], [['view', 'orders'], ['search', ref]]);
  assert.equal(url.hash, '');
}
for (const invalid of ['', '  ', null, undefined]) assert.equal(wsOrderRecordPath(invalid), null);
// Staff orders and WS callers share the reviewed Orders target.
assert.equal(recordPath('order', 'ORD-001', 'staff'), '/ws/commerce?view=orders&search=ORD-001');
assert.equal(recordPath('order', 'ORD-001', 'customer'), null);
const ws = readFileSync('src/pages/ws/commerce/index.tsx', 'utf8');
const legacy = readFileSync('src/panels/workspace/commerce/index.tsx', 'utf8');
for (const page of [ws, legacy]) assert.ok(page.includes('components/workspace/commerce/Orders'));
const orders = readFileSync('src/components/workspace/commerce/Orders.tsx', 'utf8');
assert.ok(orders.includes('router.query.search'));
assert.ok(orders.includes('setSearch( value ); setPage( 1 );'));
for (const path of ['src/components/ws/collect/CollectLogPanel.tsx', 'src/components/ws/collect/VaultPanel.tsx']) {
  const source = readFileSync(path, 'utf8');
  assert.ok(source.includes('wsOrderRecordPath(order?.orderNumber)'));
  assert.ok(source.includes('orderHref && <Link'));
  assert.ok(!source.includes('/workspace/commerce?view=orders&search='));
}
console.log('WS order deep links: 18 path/audience assertions and 10 source assertions passed.');
