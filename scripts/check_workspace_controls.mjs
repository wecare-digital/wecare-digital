import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workspaceResultIndex as step, workspaceSearchIsCurrent as current, workspacePopoverGeometry as geometry } from '../src/lib/workspaceControlContracts.ts';
for(const key of ['ArrowDown','ArrowUp']){
 assert.equal(step(key,0,0),-1);
 assert.equal(step(key,-1,3),key==='ArrowDown'?0:2);
}
assert.equal(step('ArrowDown',2,3),2);
assert.equal(step('ArrowUp',0,3),0);
assert.equal(step('ArrowDown',0,3),1);
assert.equal(step('Enter',0,3),null);
assert.equal(current(true,4,4),true);
assert.equal(current(false,4,4),false);
assert.equal(current(true,3,4),false);
assert.equal(current(true,5,4),false);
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
assert.ok(search.includes('if ( !isOpen || closingRef.current ) return;'));
assert.ok(search.includes('workspaceSearchIsCurrent( !closingRef.current, epoch, requestEpoch.current )'));
assert.ok(search.includes('previous?.isConnected'));
assert.ok(search.includes('aria-controls={ listId }'));
assert.ok(search.includes('id={ resultId( index ) }'));
assert.ok(search.includes('<SearchClearButton'));
assert.ok(search.includes('aria-label="Close search"'));
assert.ok(search.includes('Some search sources are unavailable.'));
for(const call of ['api.searchContacts( trimmed, 8 )','api.listOrders( { search: trimmed, limit: 25 } )','api.listInvoicesEngine( { limit: 500 } )','api.listFlowSubmissions( { limit: 250 } )']) assert.ok(search.includes(call));
assert.ok(portal.includes('data-workspace-popover={ pos.workspace }'));
assert.ok(portal.includes("!anchor.closest( '.public-form-select, [data-public-ui], [data-public-design-scope]' )"));
const added=css.slice(css.indexOf('/* Protected Workspace portals'));
assert.ok(added.startsWith('/* Protected Workspace portals'));
for(const line of added.split('\n').filter(l=>l.trim().startsWith('.'))) assert.ok(line.trim().startsWith('.ui-popover[data-workspace-popover'),line);
for(const [file,contract] of [['Select.tsx','onChange: ( value: string ) => void'],['DateField.tsx','YYYY-MM-DD'],['TimeField.tsx','HH:MM'],['DateTimeField.tsx','YYYY-MM-DDTHH:MM'],['ColorField.tsx','onChange']]) assert.ok(read('src/components/ui/'+file).includes(contract),file);
// Shared Workspace picker skin is deliberately bounded and absent from public CSS.
const shell=read('src/styles/workspace-shell.css');
const pickerStart=shell.indexOf('/* Phase 8.5b: shared staff picker field surfaces.');
const pickerEnd=shell.indexOf('/* Phase 8.2:',pickerStart);
assert.ok(pickerStart>=0&&pickerEnd>pickerStart);
const pickerSkin=shell.slice(pickerStart,pickerEnd);
for(const marker of ['.ui-date-input','.ui-select-trigger','[data-public-design-scope] *','.public-form-select *','[data-ui-raw] *','[data-public-ui] *',':not(:disabled):not([aria-invalid="true"])','background-color:var(--public-control-surface)!important','border:0!important','3px 16px','background-image:var(--control-arrow),linear-gradient','@media(forced-colors:active)','outline:2px solid Highlight!important'])assert.ok(pickerSkin.includes(marker),marker);
const {createRequire}=await import('node:module');
const {public:publicCss,workspace:staffCss}=createRequire(import.meta.url)('./generate-global-css.cjs').assembleGlobalStyles(process.cwd());
assert.ok(!publicCss.includes('Phase 8.5b: shared staff picker field surfaces.'));
assert.ok(staffCss.includes('Phase 8.5b: shared staff picker field surfaces.'));
const browserFixture=read('scripts/verify_workspace_controls.mjs');
assert.ok(browserFixture.includes('visible high-contrast outline'));
assert.ok(browserFixture.includes('focus geometry'));
console.log('Workspace control contracts passed: stale-search guards, keyboard, scoped picker geometry, and unchanged value signatures.');

// V4/V5 shared foundation: new coverage, no changes to value contracts.
assert.ok(read("src/components/ui/Select.tsx").includes("data-shared-field="),"src/components/ui/Select.tsx data-shared-field=");
assert.ok(read("src/components/ui/DateField.tsx").includes("data-shared-field="),"src/components/ui/DateField.tsx data-shared-field=");
assert.ok(read("src/components/ui/TimeField.tsx").includes("data-shared-field="),"src/components/ui/TimeField.tsx data-shared-field=");
assert.ok(read("src/components/ui/DateTimeField.tsx").includes("data-shared-field="),"src/components/ui/DateTimeField.tsx data-shared-field=");
assert.ok(read("src/components/ui/ColorField.tsx").includes("data-shared-field="),"src/components/ui/ColorField.tsx data-shared-field=");
assert.ok(read("src/components/ui/Select.tsx").includes("<PublicResultCheck selected="),"src/components/ui/Select.tsx <PublicResultCheck selected=");
assert.ok(read("src/components/SearchModal.tsx").includes("<PublicSearchLabel>"),"src/components/SearchModal.tsx <PublicSearchLabel>");
assert.ok(read("src/components/workspace/messaging/Search.tsx").includes("<PublicSearchLabel>"),"src/components/workspace/messaging/Search.tsx <PublicSearchLabel>");
assert.ok(read("src/styles/workspace-shell.css").includes("/* V4 labelled staff forms */"),"src/styles/workspace-shell.css /* V4 labelled staff forms */");
assert.ok(read("src/styles/public-commerce-foundation.css").includes("/* V4 shared picker foundation */"),"src/styles/public-commerce-foundation.css /* V4 shared picker foundation */");
assert.ok(read("src/components/workspace/platform/DesignReference.tsx").includes("<FieldFeedbackFrame"),"src/components/workspace/platform/DesignReference.tsx <FieldFeedbackFrame");

assert.ok(read("src/components/public/AppointmentPlanner.tsx").includes("preferredDateError"),"preferredDateError");
assert.ok(read("src/components/workspace/whatsapp/subscribe-settings.tsx").includes("messageFieldError"),"messageFieldError");
assert.ok(read("src/components/workspace/platform/CorsSettings.tsx").includes("originError"),"originError");
assert.ok(read("src/components/public/PublicNotice.tsx").includes("wc-notice-badge"),"wc-notice-badge");
assert.ok(read("scripts/verify_home_motion_replay.mjs").includes("await verifySharedV4Fields(browser)"),"await verifySharedV4Fields(browser)");
