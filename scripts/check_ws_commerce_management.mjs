import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveWsCommerceView, canManageWsCatalog } from '../src/lib/wsCommerceView.ts';
let checked = 0;
for (const role of ['Admin','Operator','Viewer','Partner','unknown','']) for (const loading of [true,false]) {
  assert.equal(canManageWsCatalog(role, loading), !loading && role === 'Admin', role);
  checked++;
}
for (const [value,expected] of [['manage','manage'],['catalog','catalog'],['orders','orders'],[undefined,'orders'],[['manage'],'orders'],[['catalog','manage'],'orders'],['Manage','orders']]) {
  assert.equal(resolveWsCommerceView(value),expected);
  checked++;
}
const page = readFileSync('src/pages/ws/commerce/index.tsx','utf8');
assert.ok(page.includes("import('../../../components/workspace/commerce/Catalog')"));
assert.ok(page.includes('canManage ? <CatalogManager signOut={signOut} user={user} embedded />'));
assert.ok(page.includes('Catalog management is restricted to administrators.'));
assert.ok(page.includes('<PriceCatalog />') && page.includes('<Orders signOut={signOut} user={user} embedded />'));
const server = readFileSync('amplify/functions/ecommerce/native-catalog-admin/handler.py','utf8');
assert.ok(server.includes('required_role="Viewer" if method == "GET" else "Admin"'));
console.log('WS commerce management: ' + checked + ' policy/query cases and 5 source assertions passed.');
