import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { workspaceTabTarget as target } from '../src/lib/workspaceTabNavigation.ts';

import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
assert.equal(target('ArrowRight',0,3),1);
assert.equal(target('ArrowLeft',0,3),2);
assert.equal(target('ArrowRight',2,3),0);
assert.equal(target('ArrowRight',0,3,true),2);
assert.equal(target('ArrowLeft',2,3,true),0);
assert.equal(target('Home',2,3,true),0);
assert.equal(target('End',0,3),2);
for(const key of ['ArrowDown','ArrowUp','Tab','Enter',' ','Escape']) assert.equal(target(key,1,3),null,key);
assert.equal(target('Home',0,0),null);
assert.equal(target('ArrowLeft',-1,3),null);
assert.equal(target('ArrowRight',0,1),0);

// Render actual TSX through React, without a Next router or staff session.
const require=createRequire(import.meta.url);
const bundle=buildSync({entryPoints:['src/components/PageShell.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic'}).outputFiles[0].text;
const loaded={exports:{}};
new Function('require','module','exports',bundle)(require,loaded,loaded.exports);
const PageShell=loaded.exports.default;
const tabs=[{id:'a',label:'Overview'},{id:'b',label:'Records',icon:'R'},{id:'c',label:'History'}];
// children is PageShell's render-prop API, which createElement's third argument cannot override via spread props.
// eslint-disable-next-line react/no-children-prop
const make=(props={})=>React.createElement(PageShell,{title:'Fixture',tabs,children:id=>React.createElement('p',null,id),...props});
const html=renderToStaticMarkup(make({activeTab:'b'}));
assert.equal((html.match(/role="tablist"/g)||[]).length,1);
assert.equal((html.match(/role="tabpanel"/g)||[]).length,1);
assert.equal((html.match(/role="tab"/g)||[]).length,3);
assert.equal((html.match(/aria-selected="true"/g)||[]).length,1);
assert.equal((html.match(/tabindex="0"/gi)||[]).length,2);
const buttons=[...html.matchAll(/<button[^>]+role="tab"[^>]*>/g)].map(m=>m[0]);
assert.match(buttons[1],/aria-label="Records"/);
assert.match(buttons[1],/aria-selected="true"/);
assert.match(buttons[1],/tabindex="0"/i);
const panel=html.match(/<div[^>]+role="tabpanel"[^>]*>/)[0];
const id=panel.match(/ id="([^"]+)"/)[1];
assert.ok(buttons.every(b=>has(b, 'aria-controls="'+id+'"')));
assert.ok(has(panel, 'aria-labelledby="'+buttons[1].match(/ id="([^"]+)"/)[1]+'"'));
assert.ok(has(html, '<p>b</p>'));
for(const props of [{tabs:[]},{showChrome:false}]) {
  const plain=renderToStaticMarkup(make(props));
  assert.doesNotMatch(plain,/role="tab(?:list|panel)?"/);
  assert.doesNotMatch(plain,/aria-labelledby=/);
}
const two=renderToStaticMarkup(React.createElement(React.Fragment,null,make(),make()));
const ids=[...two.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
assert.equal(new Set(ids).size,ids.length,'Multiple shells cannot share IDs');
const gate=readFileSync('src/components/ws/WsAuthShell.tsx','utf8');
assert.ok(has(gate, "access === 'partner-redirect'") && has(gate, 'router.replace(PARTNER_WS_HOME)'));
assert.ok(has(readFileSync('src/lib/wsStaffAccess.ts','utf8'), "PARTNER_WS_HOME = '/ws/account/'"));
const ws=readFileSync('src/components/ws/WsShell.tsx','utf8');
assert.ok(!ws.includes('href="#ws-main"')&&has(ws, 'id="ws-main" tabIndex={ -1 }')&&has(ws, 'useMainContentShortcut();'),'Compact Workspace uses the same keyboard bypass');
const bypass=readFileSync('src/hooks/useMainContentShortcut.ts','utf8');
assert.ok(has(bypass, "aria-keyshortcuts', 'Alt+Shift+M'")&&has(bypass, "event.code !== 'KeyM'")&&has(bypass, 'main.focus( { preventScroll: true } )')&&has(bypass, "removeEventListener( 'keydown', focusMain )"),'Retain accessible main focus and clean up the keyboard listener');
assert.ok(has(ws, "aria-current={ isActive ? 'page' : undefined }"));
assert.ok(has(ws, '--ws-bottomnav-h:76px'),'Compact rail reserves enough vertical space');
assert.match(ws, /@media\s*\(max-width:767\.98px\)\s*\{\s*body\s*\{\s*--ws-bottomnav-h:76px;\s*\}\s*body \.wc-langbar\[role="complementary"\]\s*\{\s*bottom:calc\(var\(--ws-bottomnav-h\) \+ env\(safe-area-inset-bottom,0px\) \+ 12px\);/, 'Keep the widget above the mobile rail including the safe area');
assert.ok(has(ws, 'padding-bottom:calc(var(--ws-bottomnav-h) + env(safe-area-inset-bottom,0px) + 52px);'), 'Keep the last action scrollable above the pill');
const css=readFileSync('src/styles/workspace-shell.css','utf8');
assert.ok(has(css, '.workspace-shell .workspace-main .ps-tab{min-height:44px!important;min-width:44px!important}'));
console.log('Workspace navigation: keyboard, rendered tab semantics, unique IDs, embedded state, links and access-boundary contracts passed.');

// Both protected routes import one Request component. Preserve the role gate and
// authenticated staff API, rather than building another customer-data endpoint.
for (const path of ['src/pages/ws/request.tsx','src/panels/workspace/request.tsx']) {
  const page=readFileSync(path,'utf8');
  assert.ok(page.includes('components/workspace/service/RequestWorkspace'));
  assert.ok(page.includes('noindex'));
}
const request=readFileSync('src/components/workspace/service/RequestWorkspace.tsx','utf8');
assert.ok(request.includes("role === 'Admin'"));
assert.ok(request.includes("action: 'staff-request'"));
assert.ok(ws.includes("id: 'request', label: 'Request', href: '/ws/request'"));
const renewal=readFileSync('src/components/security/StaffSessionRenewal.tsx','utf8');
assert.ok(renewal.includes('fetchAuthSession({forceRefresh:true})'));
assert.ok(renewal.includes('window.clearInterval(timer)'));
assert.ok(renewal.includes("document.visibilityState !== 'visible'"));
assert.ok(!/localStorage\.(setItem|getItem)|\bsignOut\s*\(/.test(renewal));
for (const link of ['ws-brand-side','ws-nav-link','ws-bottom-link']) {
  assert.ok(ws.includes(':global(a.' + link + '){'), link + ' styles must reach the anchor rendered by Next Link');
}

// Both inboxes share one F009 target. Flow responses are nested in WhatsApp.
const { wsFlightSubmissionPath } = await import('../src/lib/recordIdentity.ts');
const communications = JSON.parse(readFileSync('config/retired-workspace.json', 'utf8'))['/workspace/communications'];
const submission = 'flight+42&view=inbox#ref';
const targetUrl = new URL(wsFlightSubmissionPath(submission), 'https://example.invalid');
assert.equal(targetUrl.pathname, communications);
assert.deepEqual(Object.fromEntries(targetUrl.searchParams), {
  view:'manage', section:'whatsapp', tool:'flow-responses', flow:'F009', submission
});
for (const path of ['src/components/ws/inbox/InboxView.tsx','src/panels/workspace/engage/inbox/index.tsx']) {
  assert.ok(readFileSync(path, 'utf8').includes('wsFlightSubmissionPath( m.flowSubmissionId )'), path);
}


// F009 operations use the same response queue from Request, service logs and both inboxes.
for (const path of ['src/pages/ws/request.tsx','src/components/workspace/whatsapp/flight-routing-status.tsx']) {
  assert.ok(readFileSync(path, 'utf8').includes("wsFlightSubmissionPath('')"), path);
}
const flightStatus = readFileSync('src/components/workspace/whatsapp/flight-routing-status.tsx','utf8');
assert.ok(flightStatus.includes('api.getFlowLaunchStatus(capability)'));
assert.ok(flightStatus.includes('routing.matchedKeywords') && flightStatus.includes('routing.configuredKeywords'));
assert.ok(flightStatus.includes("test_only: 'Restricted test only'"));
assert.ok(!/updateSystemConfig|testSenderSha256/.test(flightStatus), 'Flight Workspace status is read-only and does not expose the restricted grant');
assert.ok(readFileSync('src/components/workspace/service/WhatsAppServiceLogs.tsx','utf8').includes('wsFlightSubmissionPath(message.flowSubmissionId)'));
