import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getWsStaffAccess, getWsRouteAccess, PARTNER_WS_HOME } from '../src/lib/wsStaffAccess.ts';

for (const role of ['Admin', 'Operator', 'Viewer', 'Partner', 'unknown', '', 'admin']) {
  assert.equal(getWsStaffAccess(role, true), 'loading', role);
}
for (const role of ['Admin', 'Operator', 'Viewer']) {
  assert.equal(getWsStaffAccess(role, false), 'staff', role);
}
assert.equal(getWsStaffAccess('Partner', false), 'partner');
for (const role of ['unknown', '', 'admin', 'Guest']) {
  assert.equal(getWsStaffAccess(role, false), 'denied', role);
}
assert.equal(PARTNER_WS_HOME, '/ws/account/');

await import('./check_ws_commerce_management.mjs');

// Regression: the outer auth gate and inner shell must agree on the new account.
const routes = readdirSync('src/pages/ws', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.tsx'))
  .map(entry => (entry.parentPath + '/' + entry.name)
    .replace(/^src\/pages/, '').replace(/\/index\.tsx$/, '').replace(/\.tsx$/, ''));
assert.ok(routes.includes('/ws/account'), 'Canonical Partner route must exist');
routes.push('/ws/account/', '/ws/account/extra', '/workspace/engage/whatsapp/my-account', '/ws/account?next=/ws');
for (const route of routes) {
  for (const role of ['Admin', 'Operator', 'Viewer', 'Partner', 'unknown']) {
    assert.equal(getWsRouteAccess(role, true, route), 'loading', role + ' ' + route);
    const expected = role === 'unknown' ? 'denied' : role !== 'Partner' ? 'staff' : ['/ws/account', '/ws/account/'].includes(route) ? 'partner' : 'partner-redirect';
    assert.equal(getWsRouteAccess(role, false, route), expected, role + ' ' + route);
  }
}

await import('./check_ws_inbox_light.mjs');
await import('./check_ws_platform_views.mjs');

const shell = readFileSync('src/components/ws/WsAuthShell.tsx', 'utf8');
assert.ok(shell.includes("if (access === 'staff' || access === 'partner') return <>{render()}</>"));
assert.ok(shell.includes('getWsRouteAccess(role, loading, router.pathname)'));
assert.ok(shell.includes('router.replace(PARTNER_WS_HOME)'));
assert.ok(shell.includes('render={() => children({ signOut: handleSignOut, user })}'));
assert.ok(shell.includes('href={PARTNER_WS_HOME}'));
const inner = readFileSync('src/components/ws/WsShell.tsx', 'utf8');
assert.ok(inner.includes('getWsRouteAccess(role, roleLoading, router.pathname)'));
assert.ok(inner.includes("( gate === 'staff' || gate === 'partner' ) && children"));
assert.ok(inner.includes("const navItems = gate === 'staff' ? NAV_ITEMS"));
const account = readFileSync('src/pages/ws/account.tsx', 'utf8');
assert.ok(account.includes('<MyAccount embedded />'));
assert.ok(account.includes('onClick={() => signOut?.()}'));
assert.ok(shell.includes('<StaffSessionRenewal />'));
assert.ok(shell.includes('logoutStaffSession(signOut)'));
assert.ok(shell.includes('<Fragment key={user?.userId}>'));
const android = readFileSync('native/public/MainActivity.java.in', 'utf8');
const ios = readFileSync('native/public/SceneDelegate.swift.in', 'utf8');
assert.ok(android.includes('!p.equals("/ws") && !p.startsWith("/ws/")'));
assert.ok(ios.includes('p != "/ws" && !p.hasPrefix("/ws/")'));
// Every committed legacy route is represented in the acceptance register.
const root = 'src/pages/workspace';
const legacy = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.tsx'))
  .map(entry => (entry.parentPath + '/' + entry.name)
    .replace(/^src\/pages/, '').replace(/\/index\.tsx$/, '').replace(/\.tsx$/, ''))
  .sort();
const register = readFileSync('docs/continuity/WS-MIGRATION-ACCEPTANCE-20261219.md', 'utf8');
const documented = [...register.matchAll(/^\| `(\/workspace(?:\/[^ `]+)?)` \|/gm)].map(match => match[1]).sort();
assert.deepEqual(documented, legacy, 'Update the route census for every committed legacy route');
console.log('WS staff access policy: ' + (16 + routes.length * 10) + ' policy cases, 16 source guard assertions and ' + legacy.length + ' legacy routes reconciled.');


// Run the independent exact contact navigation regression through the existing release contract.
await import('./check_ws_contact_links.mjs');

await import('./check_ws_collect_views.mjs');
