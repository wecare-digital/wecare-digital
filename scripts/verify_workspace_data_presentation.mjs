/** Actual staff components in an isolated synthetic fixture; no provider or staff session. */
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);

export async function verifyWorkspaceDataPresentation({browser,root,output,AxeBuilder}){
 const {workspace:css}=require('./generate-global-css.cjs').compileGlobalStyles(root);
 const code=buildSync({absWorkingDir:root,stdin:{contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import Table from './src/components/ui/Table';
import Pagination from './src/components/ui/Pagination';
import WorkspaceMetricGrid from './src/components/ui/WorkspaceMetricGrid';
const records=[
 {id:'a',name:'Synthetic A',status:'Recorded',amount:'123,456.78'},
 {id:'b',name:'Synthetic B',status:'Pending',amount:'42.00'},
 {id:'c',name:'Synthetic C',status:'Unavailable',amount:'—'},
 {id:'d',name:'Synthetic D',status:'Recorded',amount:'1,000.00'},
];
function Fixture(){
 const [page,setPage]=useState(1),[selected,setSelected]=useState(new Set(['a','outside'])),[changes,setChanges]=useState(0),[submits,setSubmits]=useState(0),[loading,setLoading]=useState(false),[empty,setEmpty]=useState(false);
 const rows=empty?[]:records.slice((page-1)*2,page*2);
 return <div className="layout workspace-shell"><main className="main-content workspace-main"><div className="inner-content-container">
  <h1>Workspace data fixture</h1>
  <WorkspaceMetricGrid ariaLabel="Synthetic invoice totals" metrics={[{label:'Billed',value:'INR 123,456,789.00'},{label:'Collected',value:'INR 9,876.54'},{label:'Tax',value:'—'},{label:'Invoices',value:0}]}/>
  <form id="fixture-form" onSubmit={event=>{event.preventDefault();setSubmits(n=>n+1);}}>
  <Table ariaLabel="Synthetic records" columns={[{key:'id',header:'ID'},{key:'name',header:'Name'},{key:'status',header:'Status'},{key:'amount',header:'Amount',align:'end'}]} data={rows} keyField="id" selectable selectedIds={selected} loading={loading} emptyMessage="No synthetic records" onSelect={id=>setSelected(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;})} onSelectAll={checked=>setSelected(old=>{const next=new Set(old);for(const row of rows){if(checked)next.add(row.id);else next.delete(row.id);}return next;})}/>
  <Pagination ariaLabel="Synthetic pagination" currentPage={page} totalPages={2} onPageChange={next=>{setPage(next);setChanges(n=>n+1);}}/>
  <button type="button" onClick={()=>setLoading(v=>!v)}>Toggle loading</button>
  <button type="button" onClick={()=>setEmpty(v=>!v)}>Toggle empty</button>
  </form>
  <p id="selected">{[...selected].sort().join(',')}</p><p id="changes">{changes}</p><p id="submits">{submits}</p>
 </div></main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}}).outputFiles[0].text;
 const evidence=[];
 for(const scenario of [{name:'fold',width:280,height:653},{name:'phone',width:390,height:844},{name:'tablet',width:768,height:1024},{name:'touch-tablet',width:720,height:900},{name:'touch-landscape',width:844,height:390},{name:'desktop',width:1440,height:900},{name:'4k',width:3840,height:2160},{name:'rtl',width:390,height:844,rtl:true},{name:'forced-colors',width:390,height:844,forcedColors:'active'}]){
  const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height},hasTouch:scenario.width<=1024,reducedMotion:'reduce',forcedColors:scenario.forcedColors||'none',serviceWorkers:'block'});
  const page=await context.newPage(),requests=[],errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>{requests.push(route.request().method()+' '+new URL(route.request().url()).origin);return route.abort();});
  if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
  try{
   await page.setContent('<!doctype html><html lang="en" dir="'+(scenario.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workspace data fixture</title></head><body><div id="root"></div></body></html>');
   await page.addStyleTag({content:css});
   await page.addStyleTag({content:'html,body{margin:0} .workspace-shell{display:block;min-width:0;width:100%} .workspace-shell .workspace-main{width:100%;margin:0;box-sizing:border-box;padding:12px;height:auto;min-width:0;max-width:none;overflow:visible} .workspace-shell .inner-content-container{min-width:0}'});
   await page.addScriptTag({content:code});
   const rail=page.getByRole('region',{name:'Synthetic records',exact:true}),table=rail.getByRole('table',{name:'Synthetic records',exact:true});
   const all=table.getByRole('checkbox',{name:'Select all rows'}),b=table.getByRole('checkbox',{name:'Select row b'});
   const nav=page.getByRole('navigation',{name:'Synthetic pagination'});
   const first=nav.getByRole('button',{name:'First page'}),prev=nav.getByRole('button',{name:'Previous page'}),next=nav.getByRole('button',{name:'Next page'}),last=nav.getByRole('button',{name:'Last page'});
   await table.waitFor();
   assert.equal(await all.evaluate(el=>el.indeterminate),true);
   assert.equal(await all.getAttribute('aria-checked'),'mixed');
   assert.equal(await first.isDisabled(),true);assert.equal(await prev.isDisabled(),true);
   await b.check();assert.equal(await all.isChecked(),true);assert.equal(await all.evaluate(el=>el.indeterminate),false);
   await all.uncheck();assert.equal(await page.locator('#selected').innerText(),'outside');
   await all.check();assert.equal(await page.locator('#selected').innerText(),'a,b,outside');
   const type=await table.evaluate(el=>({head:[...el.querySelectorAll('thead th')].map(n=>parseFloat(getComputedStyle(n).fontSize)),body:[...el.querySelectorAll('tbody tr :is(th,td)')].map(n=>parseFloat(getComputedStyle(n).fontSize))}));
    if(scenario.width>=280&&scenario.width<=1024){assert.ok(type.head.length&&type.head.every(n=>n===16),scenario.name+' table heading '+JSON.stringify(type));assert.ok(type.body.length&&type.body.every(n=>n===18),scenario.name+' table data '+JSON.stringify(type));}
    await rail.focus();assert.equal(await rail.evaluate(el=>el===document.activeElement),true);
   if(scenario.width<=390){
    assert.ok(await rail.evaluate(el=>el.scrollWidth>el.clientWidth),'Expected intentional local horizontal rail');
    await rail.evaluate(el=>el.scrollLeft=0);
    await rail.press(scenario.rtl?'ArrowLeft':'ArrowRight');
    await page.waitForFunction(()=>Math.abs(document.querySelector('[data-workspace-table-region]').scrollLeft)>0);
   }
   await next.click();
   await table.getByRole('checkbox',{name:'Select row c'}).waitFor();
   assert.equal(await nav.getByRole('status').innerText(),'Page 2 of 2');
   assert.equal(await next.isDisabled(),true);assert.equal(await last.isDisabled(),true);
   assert.equal(await all.isChecked(),false);assert.equal(await all.evaluate(el=>el.indeterminate),false);
   await all.check();assert.equal(await page.locator('#selected').innerText(),'a,b,c,d,outside');
   await first.click();await b.waitFor();
   assert.equal(await all.isChecked(),true);assert.equal(await page.locator('#changes').innerText(),'2');
   assert.equal(await page.locator('#submits').innerText(),'0','Pager must not submit containing form');
   await page.getByRole('button',{name:'Toggle loading'}).click();
   assert.equal(await table.getAttribute('aria-busy'),'true');assert.equal(await all.isDisabled(),true);
   await page.getByRole('button',{name:'Toggle loading'}).click();
   await page.getByRole('button',{name:'Toggle empty'}).click();
   await table.getByText('No synthetic records',{exact:true}).waitFor();assert.equal(await all.isDisabled(),true);
   await page.getByRole('button',{name:'Toggle empty'}).click();await b.waitFor();
   const geometry=await page.evaluate(()=>{
    const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height}};
    const rail=document.querySelector('[data-workspace-table-region]'), grid=document.querySelector('[data-workspace-metric-grid]');
    return {pageWidth:document.documentElement.clientWidth,pageScroll:document.documentElement.scrollWidth,rail:rect(rail),railWidth:rail.clientWidth,railScroll:rail.scrollWidth,grid:rect(grid),cards:[...grid.children].map(c=>({...rect(c),fits:c.scrollWidth<=c.clientWidth+2,radius:getComputedStyle(c).borderTopLeftRadius})),buttons:[...document.querySelectorAll('[data-workspace-page-action]')].map(rect),numeric:[...document.querySelectorAll('[data-workspace-align=end]')].map(c=>({align:getComputedStyle(c).textAlign,digits:getComputedStyle(c).fontVariantNumeric})),values:[...document.querySelectorAll('[data-workspace-metric-value]')].map(c=>c.textContent)};
   });
   assert.ok(geometry.pageScroll<=geometry.pageWidth+2,scenario.name+' document overflow '+JSON.stringify(geometry));
   assert.ok(geometry.rail.left>=-2&&geometry.rail.right<=geometry.pageWidth+2);
   assert.ok(geometry.cards.every(c=>c.fits&&c.left>=geometry.grid.left-2&&c.right<=geometry.grid.right+2&&c.radius==='16px'),scenario.name+' metric containment');
   assert.ok(geometry.buttons.every(c=>c.width>=43.5&&c.height>=43.5),scenario.name+' pagination targets');
   assert.ok(geometry.numeric.every(c=>c.align==='end'&&c.digits.includes('tabular-nums')),scenario.name+' logical numeric alignment');
   assert.deepEqual(geometry.values,['INR 123,456,789.00','INR 9,876.54','—','0']);
   const axe=await new AxeBuilder({page}).include('#root').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
   const violations=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
   await writeFile(join(output,'workspace-data-'+scenario.name+'-accessibility.json'),JSON.stringify(violations,null,2));
   assert.deepEqual(violations,[],scenario.name+' data presentation accessibility');
   assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
   await page.screenshot({path:join(output,'workspace-data-'+scenario.name+'.png'),animations:'disabled'});
   evidence.push({...scenario,geometry,type,violations,selectionPreserved:true,formSubmissions:0});
   console.log('Workspace data '+scenario.name+': scroll containment, mixed selection, pagination, unchanged values, card geometry and accessibility passed');
  }catch(error){await page.screenshot({path:join(output,'workspace-data-'+scenario.name+'-failure.png'),fullPage:true}).catch(()=>{});throw error;}
  finally{await context.close();}
 }
 await writeFile(join(output,'workspace-data-presentation.json'),JSON.stringify(evidence,null,2));
}
