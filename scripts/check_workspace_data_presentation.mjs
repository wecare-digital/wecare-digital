import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { staffReferralResponse } from '../src/lib/staffReferralResponse.ts';
import { staffWebsiteRequestDetail, staffWebsiteRequestKind } from '../src/lib/staffWebsiteRequest.ts';
import { workspacePagination as model } from '../src/lib/workspaceDataNavigation.ts';

import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
assert.deepEqual(model(1,3),{pages:3,page:1,first:null,previous:null,next:2,last:3});
assert.deepEqual(model(2,3),{pages:3,page:2,first:1,previous:1,next:3,last:3});
assert.deepEqual(model(3,3),{pages:3,page:3,first:1,previous:2,next:null,last:null});
assert.deepEqual(model(1,0),{pages:1,page:1,first:null,previous:null,next:null,last:null});
for (const n of [NaN,Infinity,-1,0,4,1.5]){
 const m=model(n,3);assert.equal(m.page,null);assert.equal(m.first,1);assert.equal(m.last,3);assert.equal(m.next,null);assert.equal(m.previous,null);
}
assert.equal(model(1,NaN).pages,1);
assert.equal(model(1,2.9).pages,2);
const require=createRequire(import.meta.url);
function component(name,folder='ui'){
 const code=buildSync({entryPoints:['src/components/'+folder+'/'+name+'.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic'}).outputFiles[0].text;
 const loaded={exports:{}};new Function('require','module','exports',code)(require,loaded,loaded.exports);return loaded.exports.default;
}
const Table=component('Table'), Pagination=component('Pagination'), Grid=component('WorkspaceMetricGrid');
const data=[{id:'a',amount:'123.45'},{id:'b',amount:'—'}], columns=[{key:'id',header:'ID'},{key:'amount',header:'Amount',align:'end'}];
const props={data,columns,keyField:'id',selectable:true,selectedIds:new Set(['a','outside']),onSelect(){},onSelectAll(){},ariaLabel:'Fixture records'};
const render=(C,p)=>renderToStaticMarkup(React.createElement(C,p));
const html=render(Table,props);
assert.match(html,/data-workspace-table-region=""[^>]*role="region"[^>]*aria-label="Fixture records"[^>]*tabindex="0"/i);
assert.match(html,/aria-checked="mixed"/);
assert.equal((html.match(/data-workspace-align="end"/g)||[]).length,3);
assert.match(html,/123\.45/);assert.match(html,/—/);
assert.doesNotMatch(html,/data-public-table/);
const pub=render(Table,{...props,appearance:'public'});
assert.match(pub,/data-public-table="standard"/);assert.doesNotMatch(pub,/data-workspace-table|data-workspace-align|aria-checked="mixed"/);
assert.match(render(Table,{...props,loading:true}),/aria-busy="true"/);
assert.match(render(Table,{...props,data:[]}),/aria-label="Select all rows"[^>]*disabled/);
let calls=0;const page=render(Pagination,{currentPage:1,totalPages:3,onPageChange(){calls++}});
assert.equal(calls,0);assert.equal((page.match(/type="button"/g)||[]).length,4);assert.equal((page.match(/disabled=""/g)||[]).length,2);
assert.match(page,/role="status"/);assert.match(page,/Page 1 of 3/);
assert.match(render(Pagination,{currentPage:99,totalPages:3,onPageChange(){calls++}}),/Page unavailable/);assert.equal(calls,0);
const cellPropsColumns=[{key:'id',header:'ID',rowHeader:true,cellClassName:'base-cell',cellProps:()=>({className:'extra-cell',style:{color:'purple'},'aria-label':'Row identity'})}];
const custom=render(Table,{...props,columns:cellPropsColumns});
assert.match(custom,/class="base-cell extra-cell"/);
assert.match(custom,/aria-label="Row identity"/);
assert.match(custom,/color:purple/);
assert.match(render(Table,{...props,appearance:'public',columns:cellPropsColumns}),/color:purple/);
const Badge=component('StatusBadge');
assert.match(render(Badge,{tone:'pending',children:'Pending'}),/data-status-tone="pending"/);
assert.match(render(Badge,{children:'Unknown'}),/data-status-tone="neutral"/);
const waCode=buildSync({entryPoints:['src/components/wa/badges.tsx'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic'}).outputFiles[0].text;
const wa={exports:{}};new Function('require','module','exports',waCode)(require,wa,wa.exports);
assert.match(render(wa.exports.RiskBadge,{}),/UNKNOWN risk/);
assert.match(render(wa.exports.RiskBadge,{level:'low'}),/LOW risk/);
assert.match(render(wa.exports.FeatureFlagBadge,{name:'Example'}),/UNKNOWN/);
const metrics=render(Grid,{ariaLabel:'Synthetic totals',metrics:[{label:'Billed',value:'123,456.78'},{label:'Tax',value:'—'}]});
assert.match(metrics,/<dl[^>]+aria-label="Synthetic totals"/);
assert.match(metrics,/<dt[^>]*>Billed<\/dt><dd[^>]*>123,456\.78<\/dd>/);
assert.match(metrics,/—/);
const read=p=>readFileSync(p,'utf8');
const css=read('src/styles/workspace-shell.css');
const gridSource=read('src/components/ui/WorkspaceMetricGrid.tsx');
assert.ok(has(gridSource,'[data-workspace-metric-grid]{')&&has(gridSource,'[data-workspace-metric-card]{')&&has(gridSource,'@media(max-width:480px)'),'Both staff shells use component-owned metric styling');
assert.ok(!css.includes('data-workspace-metric-grid'),'Metric styling must not depend on the removable Workspace-only sheet');
assert.ok(has(css, '[data-workspace-table-region] > table[data-workspace-table]'));
assert.ok(has(css, 'button[data-workspace-page-action][type=button][aria-label]'));
const {public:publicCss,workspace:staffCss}=require('./generate-global-css.cjs').assembleGlobalStyles(process.cwd());
assert.ok(!publicCss.includes('data-workspace-metric-grid')&&!staffCss.includes('data-workspace-metric-grid'),'Component-owned grid CSS stays out of global stylesheet variants');
for(const marker of ['data-workspace-table-frame','data-workspace-page-action']){
 assert.ok(!publicCss.includes(marker),'Workspace marker leaked into public CSS: '+marker);
 assert.ok(has(staffCss, marker),'Missing staff stylesheet marker: '+marker);
}
// Check actual JSX structure (not comments/string snippets) in the reviewed shared primitives.
const ts=require('typescript');
function jsxTags(path){
 const source=ts.createSourceFile(path,read(path),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const tags=[];
 function visit(node){
   if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)) tags.push(node.tagName.getText(source));
   ts.forEachChild(node,visit);
 }
 visit(source);return tags;
}
const tableTags=jsxTags('src/components/ui/Table.tsx');
assert.ok(tableTags.includes('Checkbox')&&!tableTags.includes('input'),'Table selection must use shared Checkbox');
const archTags=jsxTags('src/components/workspace/platform/SystemArchitecture.tsx');
assert.ok(archTags.includes('WorkspaceMetricGrid'),'Reference inventory metrics use the shared grid');
const customerTags=jsxTags('src/components/ws/customers/CustomerList.tsx');
assert.ok(customerTags.includes('WorkspaceMetricGrid'),'WS customer directory uses shared metric definitions');
const customerSource=read('src/components/ws/customers/CustomerList.tsx');
assert.ok(has(customerSource,'request !== loadRevision.current')&&has(customerSource,'request === loadRevision.current'),'Customer refresh discards stale results');
assert.match(render(Grid,{ariaLabel:'Coverage',metrics:[{label:'Loaded',value:0,detail:'Loaded records only'}]}),/data-workspace-metric-detail=""[^>]*>Loaded records only/);
const Service=component('ServiceDataState','service');
const noRows=render(Service,{loading:false,empty:true,partial:true,partialLabel:'Coverage not established',emptyLabel:'No reviews'});
assert.match(noRows,/Incomplete results/);assert.match(noRows,/Coverage not established/);assert.doesNotMatch(noRows,/No reviews/);
assert.match(render(Service,{loading:true,empty:false}),/aria-label="Loading records"/);
const Results=component('PublicDataResults','public');
const record={id:'fixture',title:'Synthetic record',fields:[{label:'Amount',value:'0'}],provenance:[]};
for(const state of ['partial','stale']){
 const empty=render(Results,{title:'Fixture',data:{state,records:[],message:'Coverage unknown'}});
 assert.match(empty,/Coverage unknown/);assert.doesNotMatch(empty,/No matching results/);
 const incomplete=render(Results,{title:'Fixture',data:{state,records:[record],message:'Coverage unknown'}});
 assert.match(incomplete,new RegExp('data-result-state="'+state+'"'));
 assert.match(incomplete,/1 record shown/);assert.match(incomplete,/Source information is unavailable/);
}
assert.match(render(Results,{title:'Fixture',data:{state:'unavailable',message:'Publisher unavailable'}}),/Publisher unavailable/);
assert.match(render(Results,{title:'Fixture',data:{state:'empty'}}),/No matching results/);
const many=Array.from({length:11},(_,i)=>({...record,id:'r'+i,provenance:[{label:'Publisher',value:'Synthetic publisher'},{label:'Reporting year',value:'2011'}]}));
const firstPage=render(Results,{title:'Fixture',data:{state:'ready',records:many}});
assert.match(firstPage,/Showing 1–10 of 11 loaded records/);
assert.match(firstPage,/<dl[^>]+aria-label="Source and coverage"/);assert.match(firstPage,/Synthetic publisher/);
const invoices=read('src/components/workspace/pay/InvoiceRecords.tsx');
for(const exact of ["value: group.count","value: money( group.billed, currency )","value: money( group.collected, currency )","value: money( group.tax, currency )","money( inv.total, inv.currency )","components/ui/Table","ariaLabel=\"Invoice records pagination\""])assert.ok(has(invoices, exact),exact);
assert.ok(!/api\.(?:cancelInvoice|deleteInvoice|updateInvoiceEngine|sendInvoiceWhatsApp|sendPaymentLink)\s*\(/.test(invoices),'Invoice records must remain read-only');
const logs=read('src/panels/workspace/engage/logs/index.tsx');
assert.ok(has(logs, '<Table<any> ariaLabel="Message logs"')&&has(logs, 'emptyMessage="No messages found"')&&has(logs, '...( lockedChannel ? [] :'));
const callsSrc=read('src/components/workspace/channels/VoiceIn.tsx');
assert.ok(has(callsSrc, "<Table<CDRRecord>")&&has(callsSrc, "key: 'duration', header: 'Duration', align: 'end'"));
console.log('Workspace data presentation passed: bounded page targets, rendered table/card/pagination semantics, read-only ledger and CSS isolation.');

// Canonical response records, not transport messages, are the source of truth.
const communications=read('src/panels/workspace/communications/index.tsx');
assert.ok(has(communications, "id: 'flow-responses', label: 'Flow responses'"));
assert.match(communications,/case 'flow-responses': return <FlowsPanel[^\n]*responsesOnly/);
const hub=read('src/components/workspace/whatsapp/flow-hub.tsx');
assert.ok(has(hub, "responsesOnly ? 'submissions' : 'registry'"));
assert.ok(has(hub, 'isOpen && internalStaff ? staffReferralResponse( s ) : null'));
assert.ok(has(hub, "allowReveal={ role === 'Admin' }"));
assert.ok(has(hub, '!responsesOnly && <Button variant="secondary" size="sm" onClick={ handleExportCsv }'));
assert.ok(has(hub, '!responsesOnly && <Button variant="secondary" size="sm" onClick={ handleSlaCheck }'));
const f008={referred_name:'Synthetic referral',referred_whatsapp:'+12025550123',referral_details:'Synthetic fixture only',permission_confirmed:true};
const response=(fields,flowCode='WD-F008-REFERRAL')=>staffReferralResponse({flowCode,formData:JSON.stringify(fields)});
assert.deepEqual(response(f008),{name:f008.referred_name,whatsapp:f008.referred_whatsapp,details:f008.referral_details,permissionConfirmed:true});
assert.equal(response(f008,'WD-F001'),null);
for(const fields of [null,[],{}, {...f008,permission_confirmed:false},{...f008,permission_confirmed:'true'},{...f008,referred_whatsapp:'invalid'},{...f008,referred_name:''},{...f008,referral_details:'x'.repeat(301)}])assert.equal(response(fields),null);
assert.equal(staffReferralResponse({flowCode:'WD-F008-REFERRAL',formData:'{' }),null);
assert.equal(staffReferralResponse({flowCode:'WD-F008-REFERRAL',formData:f008}),null);
console.log('Canonical read-only Flow responses and explicit F008 consent projection passed.');

const orderBase={channel:'website',orderId:'fixture-order',orderNumber:'WD-ORD-ABC12345',paymentAttemptId:'fixture-attempt',paymentStatus:'paid'};
const submit={...orderBase,flowToken:'website:f004:fixture-attempt',flowCode:'01.WD_SR',submissionId:'WD-SR-ABC12345',formData:JSON.stringify({note:'Fixture note',internalNote:'Do not render'})};
const amendment={...orderBase,flowToken:'website:f005:fixture-attempt',flowCode:'WD_AMEND',submissionId:'WD-AMD-ABC12345',formData:JSON.stringify({request_number:'fixture original',change_requested:'Fixture change'})};
const pickup={...orderBase,flowToken:'website:pickup:fixture-attempt',flowCode:'WD-PU',submissionId:'WD-PU-ABC12345',formData:JSON.stringify({pickup_address:'Synthetic address',preferred_date:'2026-12-07',pickup_window:'morning',package_description:'Fixture parcel'})};
const track={channel:'website',orderId:'fixture-order',orderNumber:'WD-ORD-ABC12345',flowToken:'website:F006-website-v1:'+'a'.repeat(64),flowCode:'shipments',submissionId:'WD-TRK-'+'A'.repeat(24),websiteNonpaymentService:'shipments-track',websiteNonpaymentFingerprint:'b'.repeat(64),paymentRequired:false,paymentStatus:'none',formData:JSON.stringify({note:'Fixture tracking question'})};
assert.deepEqual(staffWebsiteRequestDetail(submit),{kind:'Submit Request',fields:[{label:'Note',value:'Fixture note'}]});
assert.deepEqual(staffWebsiteRequestDetail(amendment).fields.map(f=>f.value),['fixture original','Fixture change']);
assert.equal(staffWebsiteRequestDetail(pickup).fields.length,4);
assert.deepEqual(staffWebsiteRequestDetail(track),{kind:'Track',fields:[{label:'Note',value:'Fixture tracking question'}]});
for(const row of [{...amendment,flowToken:submit.flowToken},{...track,channel:'whatsapp'},{...track,paymentRequired:true},{...track,submissionId:'WD-TRK-'+'B'.repeat(24)},{...pickup,orderId:''}])assert.equal(staffWebsiteRequestKind(row),null);
const ordersSource=read('src/components/workspace/commerce/Orders.tsx');
const detailSource=ordersSource.slice(ordersSource.indexOf('const OrderDetailPanel:'));
assert.ok(detailSource.startsWith('const OrderDetailPanel:'));
assert.match(detailSource,/const \{ role, loading: roleLoading \} = useUserRole\(\);/);
assert.match(detailSource,/const canReply = !roleLoading && \( role === 'Admin' \|\| role === 'Operator' \);/);
assert.match(detailSource,/canReply && staffWebsiteRequestKind\( sub \)/);
assert.doesNotMatch(ordersSource.slice(0,ordersSource.indexOf('const OrderDetailPanel:')), /useUserRole\(\)/, 'Do not put role hook inside mapped order rows');
assert.ok(has(hub, 'staffWebsiteRequestDetail( s )'));
console.log('Native paid and free website request details and posting controls validated.');

// Shared record presentation and truthful individual acceptance ledger.
const {recordCoverageState,loadedPageWindow,tableRowShortcut}=await import('../src/lib/recordPresentation.ts');
assert.equal(recordCoverageState(false,'partial'),'incomplete');
assert.equal(recordCoverageState(false,'stale'),'incomplete');
assert.equal(recordCoverageState(false,'complete'),'empty');
assert.equal(recordCoverageState(true,'complete'),'ready');
assert.deepEqual(loadedPageWindow(0,10,9),{pages:1,page:1,first:0,last:0});
assert.deepEqual(loadedPageWindow(21,10,99),{pages:3,page:3,first:21,last:21});
const target={closest:()=>null};const control={};const row={contains:n=>n===target||n===control,ownerDocument:{getSelection:()=>null}};
const click={defaultPrevented:false,button:0,altKey:false,ctrlKey:false,metaKey:false,shiftKey:false,target,currentTarget:row};
assert.equal(tableRowShortcut(click),true);target.closest=()=>control;assert.equal(tableRowShortcut(click),false);assert.equal(tableRowShortcut({...click,defaultPrevented:true}),false);
const ledger=JSON.parse(read('docs/continuity/PROJECT-ACCEPTANCE-20261215.json'));const productRegistry=JSON.parse(read('docs/continuity/PRODUCT-STATUS.json'));const projectRows=Array.isArray(productRegistry)?productRegistry:productRegistry.projects;
assert.equal(ledger.projects.length,33);assert.deepEqual(ledger.projects.map(p=>p.id),projectRows.map(p=>p.id));
for(const project of ledger.projects){assert.ok(project.requiredEvidence.length);if(project.certified)assert.ok(project.requiredEvidence.every(gate=>project.individualEvidence.some(e=>e.gate===gate&&e.result==='PASS'&&e.revision&&e.reference)));}
