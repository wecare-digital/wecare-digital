// Exercise the actual render callback with synthetic hook results. No session or network.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { transformSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getWsRouteAccess, PARTNER_WS_HOME } from '../src/lib/wsStaffAccess.ts';

const shell = readFileSync('src/components/ws/WsAuthShell.tsx', 'utf8');
const start = shell.indexOf('function WsStaffAccessGate(');
const end = shell.indexOf('\n}', shell.indexOf('  return (', start));
assert.ok(start >= 0 && end > start);
const { code } = transformSync(shell.slice(start, end + 2), { loader: 'tsx', jsx: 'transform' });
let session, pathname;
const Gate = Function('useEffect', 'React', 'useUserRole', 'useRouter', 'Link', 'Button', 'WsNotionTheme',
  'getWsRouteAccess', 'PARTNER_WS_HOME', code + '\nreturn WsStaffAccessGate;')(
  React.useEffect, React, () => session, () => ({ pathname }), 'a', 'button', () => null,
  getWsRouteAccess, PARTNER_WS_HOME);
let cases = 0;
for (const file of readdirSync('src/pages/ws', { recursive: true }).filter(name => name.endsWith('.tsx'))) {
  pathname = ('/ws/' + file.replace(/\.tsx$/, '')).replace(/\/index$/, '');
  for (const role of ['Admin', 'Operator', 'Viewer', 'Partner', 'unknown', 'Guest']) {
    for (const loading of [true, false]) {
      session = { role, loading };
      let count = 0;
      const markup = renderToStaticMarkup(React.createElement(Gate, {
        signOut() {}, render() { count++; return 'protected'; },
      }));
      const account = pathname === '/ws/account';
      const allow = !loading && (account && role === 'Partner' || ['Admin','Operator','Viewer'].includes(role));
      assert.equal(count, Number(allow), JSON.stringify({ pathname, role, loading }));
      if (loading) assert.match(markup, /role="status"/);
      else if (role === 'Partner' && !account) assert.match(markup, /href="\/ws\/account\/"/);
      else if (role === 'unknown' || role === 'Guest') assert.match(markup, /role="alert"/);
      cases++;
    }
  }
}
console.log(cases + ' synthetic WS render decisions passed');
