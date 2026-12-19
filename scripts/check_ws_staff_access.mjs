import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getWsStaffAccess, LEGACY_PARTNER_ACCOUNT_PATH } from '../src/lib/wsStaffAccess.ts';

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
assert.equal(LEGACY_PARTNER_ACCOUNT_PATH, '/workspace/engage/whatsapp/my-account');

const shell = readFileSync('src/components/ws/WsAuthShell.tsx', 'utf8');
assert.ok(shell.includes("if (access === 'staff') return <>{render()}</>"));
assert.ok(shell.includes('render={() => children({ signOut: handleSignOut, user })}'));
assert.ok(shell.includes('href={LEGACY_PARTNER_ACCOUNT_PATH}'));
assert.ok(shell.includes('<StaffSessionRenewal />'));
assert.ok(shell.includes('logoutStaffSession(signOut)'));
assert.ok(shell.includes('<Fragment key={user?.userId}>'));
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
console.log('WS staff access policy: 16 role/path cases, 6 source guard assertions and ' + legacy.length + ' legacy routes reconciled.');

