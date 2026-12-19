import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workspaceResultIndex as step, workspaceSearchIsCurrent as current, workspacePopoverGeometry as geometry, mergeWorkspaceMatches, rankWorkspaceMatches } from '../src/lib/workspaceControlContracts.ts';
import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
for(const key of ['ArrowDown','ArrowUp']){
 assert.equal(step(key,0,0),-1);
 assert.equal(step(key,-1,3),key==='ArrowDown'?0:2);
}
assert.equal(step('ArrowDown',2,3),2);
assert.equal(step('ArrowUp',0,3),0);
assert.equal(step('ArrowDown',0,3),1);
assert.equal(step('Enter',0,3),null);
assert.equal(step('Home',2,3),0);assert.equal(step('End',0,3),2);assert.equal(step('Home',0,0),-1);assert.equal(step('End',-1,0),-1);
assert.equal(step('Home',2,3,true),null);assert.equal(step('End',0,3,true),null);
assert.equal(current(true,4,4),true);
assert.equal(current(false,4,4),false);
assert.equal(current(true,3,4),false);
assert.equal(current(true,5,4),false);
const local=[{type:'page',id:'nav',title:'Page'},{type:'contact',id:'contact-local-c1',title:'Local'}];
const merged=mergeWorkspaceMatches(local,[{type:'contact',id:'contact-c1',title:'Canonical'},{type:'order',id:'order-o1',title:'Order'}]);
assert.deepEqual(merged.map(x=>x.id),['nav','contact-c1','order-o1']);assert.equal(merged[1].title,'Canonical');
assert.deepEqual(mergeWorkspaceMatches(merged,[{type:'contact',id:'contact-local-c1',title:'Old'},{type:'order',id:'order-o1',title:'Duplicate'}]),merged);
// Ranking is across loaded pages and sources, with stable ties and no hidden-field assumptions.
const ranked = [
 {type:'page',id:'nav-invoices',title:'Invoices archive'},
 {type:'contact',id:'contact-c1',title:'Synthetic',subtitle:'INV-001'},
 {type:'order',id:'order-other',title:'Archived INV-001 item'},
 {type:'invoice',id:'invoice-INV-001',title:'Invoice record'},
 {type:'service',id:'service-s1',title:'Projected record'},
];
assert.deepEqual(rankWorkspaceMatches(ranked,'inv-001').map(x=>x.id),
 ['invoice-INV-001','contact-c1','order-other','nav-invoices','service-s1']);
assert.deepEqual(rankWorkspaceMatches(ranked,'').map(x=>x.id),ranked.map(x=>x.id));
assert.deepEqual(rankWorkspaceMatches(ranked,'invoices').map(x=>x.id).slice(0,1),['nav-invoices']);
const late = rankWorkspaceMatches(ranked.slice(0,3),'INV-001');
const next = rankWorkspaceMatches([...late,ranked[3]],'INV-001');
assert.equal(next[0].id,'invoice-INV-001');
assert.equal(next.find(x=>x.id===late[0].id),late[0],'late exact hit retains the selected record identity');
assert.deepEqual(rankWorkspaceMatches([{type:'page',id:'p1',title:'Cafe\u0301'},{type:'page',id:'p2',title:'Café archive'}],'CAFÉ').map(x=>x.id),['p1','p2']);
assert.ok(!readFileSync('src/components/SearchModal.tsx','utf8').includes('Promise.allSettled'),'Slow sources must not block fast matches');
for(const vw of [280,320,390,768,1440,3840]) for(const vh of [300,653,900]) for(const rtl of [false,true]) for(const match of [false,true]){
 const width=Math.min(200,vw-16),a={left:vw-width-8,right:vw-8,top:vh-55,bottom:vh-11,width};
 const measured=Math.min(vw-16,260),height=Math.min(vh-16,320);
 const p=geometry(a,vw,vh,measured,height,match,400,rtl);
 const actual=match?p.width:measured;
 assert.ok(p.left>=8&&p.left+actual<=vw-8+0.01,JSON.stringify({vw,vh,rtl,match,p}));
 assert.ok(p.top>=8&&p.top+height<=vh-8+0.01);
 assert.equal(p.placement,'top');
}
const a={left:20,right:320,top:30,bottom:74,width:300};
const p=geometry(a,280,653,300,200,true,320,false);
assert.equal(p.width,264);assert.equal(p.left,8);assert.equal(p.placement,'bottom');
const read=p=>readFileSync(p,'utf8'),search=read('src/components/SearchModal.tsx'),portal=read('src/components/ui/Popover.tsx'),css=read('src/styles/form-controls.css');
assert.ok(has(search, 'if ( !isOpen || closingRef.current || !active )'));
assert.ok(has(search,'rankWorkspaceMatches( merged, trimmed )') && has(search,'snapshot.query === trimmed'), 'rank current query only');
assert.ok(has(search,"source.id === 'contacts' && source.status === 'restricted'") && has(search,"local.filter( result => result.type !== 'contact' )"), 'refused contacts cannot survive via the local fast path');
assert.ok(has(search, 'coordinator.start( trimmed )')&&has(search, 'coordinator.cancel();'),'Obsolete requests are cancelled by the shared coordinator');
assert.ok(has(search, '<Modal isOpen={ isOpen } onClose={ dismiss } title="Search workspace"'));
assert.ok(has(search, 'aria-controls={ listId }'));
assert.ok(!/\.shortcuts-(overlay|modal|header|close)\s*[{,:\s]/.test(read('src/styles/inner-ux.css').replace(/\/\*[\s\S]*?\*\//g,'')),'Retired shortcuts dialog rules stay removed');
assert.ok(has(search, 'event.currentTarget.value.length > 0')&&has(search, 'event.shiftKey || event.ctrlKey || event.metaKey || event.altKey'),'Home/End keep text editing and modified keys');
assert.ok(has(search, 'id={ resultId( index ) }'));
assert.ok(has(search, '<SearchClearButton'));
assert.ok(has(search, 'Some search sources are unavailable.'));
for(const call of ["'contact', query, continuation, signal, REMOTE_LIMIT","'order', query, continuation, signal, REMOTE_LIMIT","'link', query, continuation, signal, REMOTE_LIMIT","'invoice', query, continuation, signal, REMOTE_LIMIT","'submission', query, continuation, signal, REMOTE_LIMIT",'api.searchStaffRecordPage( domain, q, options )']) assert.ok(has(search, call),call);
assert.ok(!search.includes('listInvoicesEngineResult')&&!search.includes('listFlowSubmissionsResult'),'No broad list fallback in quick search');
const quickSearch=read('src/lib/staffQuickSearch.ts');
assert.ok(has(quickSearch,'if (!result.ok) throw new SearchSourceError')&&has(search,'api.searchStaffRecordPage( domain, q, options )'),'Source errors must remain incomplete, never a successful empty search');
assert.ok(has(portal, 'data-workspace-popover={ pos.workspace }'));
assert.ok(has(portal, "!anchor.closest( '.public-form-select, [data-public-design-scope]' )"));
const added=css.slice(css.indexOf('/* Protected Workspace portals'));
assert.ok(added.startsWith('/* Protected Workspace portals'));
for(const line of added.split('\n').filter(l=>l.trim().startsWith('.'))) assert.ok(line.trim().startsWith('.ui-popover[data-workspace-popover'),line);
for(const [file,contract] of [['Select.tsx','onChange: ( value: string ) => void'],['DateField.tsx','YYYY-MM-DD'],['TimeField.tsx','HH:MM'],['DateTimeField.tsx','YYYY-MM-DDTHH:MM'],['ColorField.tsx','onChange']]) assert.ok(read('src/components/ui/'+file).includes(contract),file);
// Canonical native staff skin is shared across /workspace and /ws while
// excluding public, composite, raw and provider-managed controls.
const shell=read('src/styles/workspace-shell.css');
const nativeStart=css.indexOf('/* Shared native staff fields:');
assert.ok(nativeStart>=0);
const nativeSkin=css.slice(nativeStart);
for(const marker of ['.workspace-shell .workspace-main','.ws-shell .ws-main','[data-shared-field] *','[data-public-integrated-field] *','[data-public-search-field] *','[data-ui-raw] *','[data-public-ui] *','.amplify-input','var(--public-search-shell-radius)','var(--public-form-rest-surface)','var(--public-form-active-surface)','var(--public-field-label-padding)','var(--public-field-placeholder-ink)','[readonly]','border-style:dashed!important','@media(forced-colors:active)','outline:2px solid Highlight!important'])assert.ok(has(nativeSkin,marker),marker);
assert.ok(has(portal, "!anchor.parentElement?.closest( '[data-public-ui]' )"),'Public ancestor scope retains its portal contract');
for(const file of ['Select.tsx','DateField.tsx','ColorField.tsx','Switch.tsx','FieldFeedback.tsx'])assert.ok(has(read('src/components/ui/'+file),'data-public-ui=""'),file+' owns its control skin');
const {createRequire}=await import('node:module');
const {public:publicCss,workspace:staffCss}=createRequire(import.meta.url)('./generate-global-css.cjs').assembleGlobalStyles(process.cwd());
assert.ok(has(publicCss,'/* Shared native staff fields:')&&has(staffCss,'/* Shared native staff fields:'),'Both variants contain the context-scoped native contract');
const browserFixture=read('scripts/verify_workspace_controls.mjs');
assert.ok(has(browserFixture, 'visible high-contrast outline'));
assert.ok(has(browserFixture, 'focus geometry'));
console.log('Workspace control contracts passed: stale-search guards, keyboard, scoped picker geometry, and unchanged value signatures.');

// V4/V5 shared foundation: new coverage, no changes to value contracts.
assert.ok(has(read("src/components/ui/Select.tsx"), "data-shared-field="),"src/components/ui/Select.tsx data-shared-field=");
assert.ok(has(read("src/components/ui/DateField.tsx"), "data-shared-field="),"src/components/ui/DateField.tsx data-shared-field=");
assert.ok(has(read("src/components/ui/TimeField.tsx"), "data-shared-field="),"src/components/ui/TimeField.tsx data-shared-field=");
assert.ok(has(read("src/components/ui/DateTimeField.tsx"), "data-shared-field="),"src/components/ui/DateTimeField.tsx data-shared-field=");
assert.ok(has(read("src/components/ui/ColorField.tsx"), "data-shared-field="),"src/components/ui/ColorField.tsx data-shared-field=");
assert.ok(has(read("src/components/ui/Select.tsx"), "<PublicResultCheck selected="),"src/components/ui/Select.tsx <PublicResultCheck selected=");
assert.ok(has(read("src/components/SearchModal.tsx"), "<PublicSearchLabel>"),"src/components/SearchModal.tsx <PublicSearchLabel>");
assert.ok(has(read("src/components/workspace/messaging/Search.tsx"), "<PublicSearchLabel>"),"src/components/workspace/messaging/Search.tsx <PublicSearchLabel>");
assert.ok(has(css, "/* V4 labelled staff forms:"),"Native staff labels share the field contract");
assert.ok(has(read("src/styles/public-commerce-foundation.css"), "/* V4 shared picker foundation */"),"src/styles/public-commerce-foundation.css /* V4 shared picker foundation */");
assert.ok(has(read("src/components/workspace/platform/DesignReference.tsx"), "<FieldFeedbackFrame"),"src/components/workspace/platform/DesignReference.tsx <FieldFeedbackFrame");

assert.ok(has(read("src/components/public/AppointmentPlanner.tsx"), "preferredDateError"),"preferredDateError");
assert.ok(has(read("src/components/workspace/whatsapp/subscribe-settings.tsx"), "messageFieldError"),"messageFieldError");
assert.ok(has(read("src/components/workspace/platform/CorsSettings.tsx"), "originError"),"originError");
assert.ok(has(read("src/components/public/PublicNotice.tsx"), "wc-notice-badge"),"wc-notice-badge");
assert.ok(has(read("scripts/verify_home_motion_replay.mjs"), "await verifySharedV4Fields(browser)"),"await verifySharedV4Fields(browser)");
{
  const touch = /@media \(pointer: coarse\), \(max-width: 767px\) \{[^@]*\.btn-sm[^@]*min-height: var\(--tap-min\);[^@]*\.btn-icon-only\.btn-sm[^@]*min-width: var\(--tap-min\);/;
  for (const file of ['src/styles/button.css', 'src/styles/inner-ux.css']) assert.match(read(file), touch, file + ': small buttons reach the touch target on coarse pointers and phones');
  assert.ok(has(read('src/styles/workspace-shell.css'), '.workspace-shell .workspace-main .btn{min-height:var(--tap-min)!important}'), 'workspace buttons keep the touch target on phones');
}
// Raw select/radio/checkbox/date/time/color controls stay inside src/components/ui (see the guard for exemptions).
await import('./check_form_consolidation.mjs');
