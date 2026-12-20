/** Provider-free browser check: production components, fake records and router only. */
import {tokenFontSize} from './qa_font_size.mjs';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { verifyWorkspaceDataRegion } from './verify_workspace_data_region.mjs';
const require=createRequire(import.meta.url);

export async function verifyWorkspaceControls({browser,root,output,AxeBuilder}) {
  const {workspace:css}=require('./generate-global-css.cjs').compileGlobalStyles(root);
  const code=(await build({absWorkingDir:root,stdin:{contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import SearchModal from './src/components/SearchModal';
import Select from './src/components/ui/Select';
import DateField from './src/components/ui/DateField';
import TimeField from './src/components/ui/TimeField';
import DateTimeField from './src/components/ui/DateTimeField';
window.__fixture={queries:[],paths:[],releaseOld:null,releaseSlow:null};
window.fetch=async (url)=>{ if(url!=='/api/links')throw Error('Unexpected fixture fetch'); return {ok:true,json:async()=>({links:[]})}; };
function Fixture(){
 const [open,setOpen]=useState(false),[choice,setChoice]=useState('a'),[date,setDate]=useState('2026-12-04'),[time,setTime]=useState('09:07'),[scheduled,setScheduled]=useState('2026-12-05T10:07');
 return <div className="layout workspace-shell"><main className="main-content workspace-main"><div className="inner-content-container">
 <h1>Workspace controls</h1>
 <button id="opener" type="button" onClick={()=>setOpen(true)}>Open search</button>
 <form id="fixture-form" onSubmit={e=>e.preventDefault()} style={{display:'grid',gap:12,maxWidth:360,marginInlineStart:'auto'}}>
  <Select name="filter" label="Filter" value={choice} onChange={setChoice} options={[{value:'a',label:'Alpha'},{value:'blocked',label:'Blocked',disabled:true},{value:'b',label:'Beta'}]}/>
  <DateField name="date" label="Date" value={date} onChange={setDate} min="2026-12-01" max="2026-12-31"/>
  <TimeField name="time" label="Time" value={time} onChange={setTime}/>
  <DateTimeField name="scheduled" label="Schedule" value={scheduled} onChange={setScheduled}/>
 </form>
 </div></main><SearchModal isOpen={open} onClose={()=>setOpen(false)}/></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{
    name:'workspace-fixture-boundary',
    setup(build){
      build.onResolve({filter:/^next\/router$/},()=>({path:'router',namespace:'fixture'}));
      build.onResolve({filter:/^\.\.\/api\/client$/},args=>args.importer.endsWith('/SearchModal.tsx')?({path:'api',namespace:'fixture'}):undefined);
      build.onLoad({filter:/^router$/,namespace:'fixture'},()=>({contents:'const router={push:async(path)=>{window.__fixture.paths.push(path);return true;},events:{on(){},off(){}}};export default router;export const useRouter=()=>router;'}));
      build.onLoad({filter:/^api$/,namespace:'fixture'},()=>({contents:`
export async function searchContactsResult(q){
 window.__fixture.queries.push(q);
 if(q==='older-fixture')return new Promise(resolve=>{window.__fixture.releaseOld=()=>resolve({ok:true,data:[{contactId:'old',name:'Old synthetic result'}]});});
 if(q==='newer-fixture')return {ok:true,data:[{contactId:'new',name:'New synthetic result'}]};
 if(q==='offline-fixture')return {ok:false,failure:{kind:'forbidden',status:403}};
 if(q==='progressive-fixture')return {ok:true,data:[{contactId:'early',name:'Early progressive fixture'}]};
 return {ok:true,data:[]};
}
export async function listOrdersResult(params){if(params?.search==='progressive-fixture')return new Promise(resolve=>{window.__fixture.releaseSlow=()=>resolve({ok:true,data:{orders:[{orderId:'later',orderNumber:'Later progressive fixture'}]}});});return {ok:true,data:{orders:[]}};}
export async function searchStaffRecordPage(domain,q,options){
 const envelope=(records,coverage='complete',nextCursor=null)=>({ok:true,data:{searchContract:'staff-record-v1',records,count:records.length,coverage,nextCursor}});
 if(q==='partial-fixture' && !options?.exact){
   if(options?.cursor==='fixture'){
     const records={invoice:[{invoiceId:'invoice-fixture',invoiceNumber:'Continued invoice fixture'}],submission:[{submissionId:'service-fixture',submissionNumber:'Continued service fixture'}],contact:[{id:'contact-fixture',name:'Continued contact fixture'}],order:[{orderId:'order-fixture',orderNumber:'Continued order fixture'}],link:[{shortCode:'link-fixture',title:'Continued link fixture'}]}[domain];
     return envelope(records);
   }
   return envelope([],'partial','fixture');
 }
 if(domain==='contact'){
   const result=await searchContactsResult(q);
   if(!result.ok)return result;
   return envelope(result.data.map(({contactId,...row})=>({id:contactId,...row})));
 }
 if(domain==='order'&&!options?.exact){
   const result=await listOrdersResult({search:q});
   return result.ok?envelope(result.data.orders):result;
 }
 return envelope([]);
}
`}));
    }
  }]})).outputFiles[0].text;
  const evidence=[];
  for(const scenario of [{name:'desktop',width:1440,height:900},{name:'phone',width:390,height:844},{name:'fold-rtl',width:280,height:653,rtl:true}]){
    const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height},reducedMotion:'reduce',serviceWorkers:'block'});
    const page=await context.newPage(),errors=[],requests=[];
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',r=>{requests.push(r.request().method()+' '+new URL(r.request().url()).origin);return r.abort();});
    if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
    try{
      await page.setContent('<!doctype html><html lang="en" dir="'+(scenario.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workspace controls fixture</title></head><body><div id="root"></div></body></html>');
      await page.addStyleTag({content:css});
      await page.addStyleTag({content:'html,body{margin:0} .workspace-shell{display:block;min-width:0;width:100%} .workspace-shell .workspace-main{width:100%;margin:0;box-sizing:border-box;padding:12px;height:auto;min-width:0;max-width:none;overflow:visible}'});
      await page.addScriptTag({content:code});
      const opener=page.getByRole('button',{name:'Open search',exact:true});
      await opener.click();
      const dialog=page.getByRole('dialog',{name:'Search workspace',exact:true});
      const search=dialog.getByRole('combobox',{name:'Search workspace records and pages'});
      const close=dialog.getByRole('button',{name:'Close modal'});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Search workspace records and pages');
      const focused=async(el)=>assert.equal(await el.evaluate(n=>n===document.activeElement),true);
      await search.press('Shift+Tab');await focused(close);
      await close.press('Tab');await focused(search);
      await search.fill('older-fixture');
      await page.waitForFunction(()=>typeof window.__fixture.releaseOld==='function');
      await search.fill('newer-fixture');
      const newOption=dialog.getByRole('option',{name:/New synthetic result/});
      await newOption.waitFor();
      const resultStyle=await newOption.evaluate(el=>{
        const title=getComputedStyle(el.querySelector('[data-public-search-result-title]')),root=getComputedStyle(document.documentElement);
        return {bg:getComputedStyle(el).backgroundColor,size:title.fontSize,weight:title.fontWeight,cardWeight:root.getPropertyValue('--public-card-weight').trim(),font:title.fontFamily};
      });
      assert.equal(resultStyle.size,await tokenFontSize(page,'--public-body-size'));assert.equal(resultStyle.weight,resultStyle.cardWeight);assert.match(resultStyle.font,/Inter/);
      assert.equal(resultStyle.bg,'rgb(254, 243, 199)','Selected workspace result uses first Shop tint');
      const compact=await newOption.evaluate(el=>{const arrow=el.querySelector('[data-public-search-result-arrow]'),line=getComputedStyle(el.querySelector('[data-public-search-result-title]'),'::after');return {arrow:arrow.getBoundingClientRect().width,accent:line.backgroundColor,stroke:line.height,detail:el.querySelectorAll('[data-public-search-result-detail]').length,animation:line.animationName};});
      assert.deepEqual(compact,{arrow:44,accent:'rgb(248, 212, 119)',stroke:'3px',detail:1,animation:'none'});
      await page.evaluate(()=>window.__fixture.releaseOld());
      await page.waitForFunction(()=>document.querySelector('[aria-activedescendant]')?.getAttribute('aria-activedescendant')===document.querySelector('.search-result-item[aria-selected=true]')?.id);
      assert.equal(await dialog.getByRole('option',{name:/Old synthetic result/}).count(),0);
      await search.press('Enter');
      await dialog.waitFor({state:'hidden'});
      await focused(opener);
      assert.deepEqual(await page.evaluate(()=>window.__fixture.paths),['/ws/customers?contact=new']);
      await opener.click();await search.waitFor();
      await search.fill('progressive-fixture');
      await dialog.getByRole('option',{name:/Early progressive fixture/}).waitFor();
      assert.equal(await dialog.getByRole('listbox').getAttribute('aria-busy'),'true');
      const selectedBefore=await search.getAttribute('aria-activedescendant');
      await page.evaluate(()=>window.__fixture.releaseSlow());
      await dialog.getByRole('option',{name:/Later progressive fixture/}).waitFor();
      assert.equal(await search.getAttribute('aria-activedescendant'),selectedBefore,'Slow source must not move selection');
      await search.fill('partial-fixture');
      await dialog.getByRole('status').filter({hasText:'No matches in this search page. More records may exist.'}).waitFor();
      assert.equal(await dialog.getByRole('list',{name:'Unavailable search sources'}).count(),0,'Successful partial coverage must not appear as a source failure');
      const more=dialog.getByRole('button',{name:'Search more records'});
      await more.click();
      await dialog.getByRole('option',{name:/Continued invoice fixture/}).waitFor();
      await dialog.getByRole('option',{name:/Continued service fixture/}).waitFor();
      await dialog.getByRole('option',{name:/Continued contact fixture/}).waitFor();
      await dialog.getByRole('option',{name:/Continued order fixture/}).waitFor();
      await dialog.getByRole('option',{name:/Continued link fixture/}).waitFor();
      await more.waitFor({state:'hidden'});
      assert.equal(await dialog.getByRole('list',{name:'Unavailable search sources'}).count(),0,'Continuation must preserve successful coverage');
      await search.fill('offline-fixture');
      await dialog.getByRole('status').filter({hasText:'Search incomplete. Some sources are unavailable.'}).waitFor();
      assert.equal(await search.getAttribute('aria-expanded'),'false');
      assert.equal(await search.getAttribute('aria-activedescendant'),null);
      await search.press('ArrowDown');
      await search.press('Enter');
      assert.equal(await dialog.isVisible(),true);
      await dialog.getByRole('button',{name:'Clear search'}).click();
      assert.equal(await search.inputValue(),'');
      await focused(search);
      await search.press('Escape');await dialog.waitFor({state:'hidden'});await focused(opener);

      const values=()=>page.locator('#fixture-form').evaluate(form=>Object.fromEntries(new FormData(form)));
      assert.deepEqual(await values(),{filter:'a',date:'2026-12-04',time:'09:07',scheduled:'2026-12-05T10:07'});
      const filter=page.getByRole('combobox',{name:'Filter',exact:true});
      // Shared field skin: current values remain unchanged. Actual controls,
      // both directions, pointer-independent focus and system high contrast.
      const standaloneDate=page.locator('#fixture-form > .ui-field').nth(1).locator('.ui-date-input');
      const fieldSkin=async(locator)=>locator.evaluate(el=>{
        const s=getComputedStyle(el),r=el.getBoundingClientRect();
        return {background:s.backgroundColor,border:s.borderTopWidth+' '+s.borderRightWidth+' '+s.borderBottomWidth+' '+s.borderLeftWidth,
          radius:s.borderTopLeftRadius,shadow:s.boxShadow,outline:s.outlineStyle,outlineWidth:s.outlineWidth,
          image:s.backgroundImage,position:s.backgroundPosition,size:s.backgroundSize,width:r.width,height:r.height};
      });
      const focusEvidence=[];
      await page.mouse.move(0,0);
      for(const [name,field] of [['select',filter],['date',standaloneDate]]){
        await field.waitFor();
        assert.equal(await field.evaluate(el=>getComputedStyle(el.closest('[data-shared-field]')).backgroundColor),'rgb(243, 249, 224)',name+' integrated resting surface');
        const rest=await fieldSkin(field);
        assert.equal(rest.background,'rgba(0, 0, 0, 0)',name+' transparent value surface inside V4 field');
        assert.equal(rest.radius,'13px',name+' resting radius');
        assert.equal(rest.border,'0px 0px 0px 0px',name+' resting border');
        await field.focus();await focused(field);
        const active=await fieldSkin(field);
        assert.equal(active.background,'rgba(0, 0, 0, 0)',name+' active value surface inside V4 field');
        assert.equal(active.border,'0px 0px 0px 0px',name+' focus border');
        assert.equal(active.shadow,'none',name+' no focus glow');
        assert.equal(active.outline,'none',name+' normal non-perimeter focus');
        assert.ok(active.image.includes('linear-gradient(rgb(26, 58, 42), rgb(26, 58, 42))'),name+' visible ink mark');
        assert.ok(active.size.includes('24px 2px'),name+' mark size');
        assert.ok(scenario.rtl ? /right 10px|calc\(100% - 10px\)/.test(active.position) : /(?:left )?10px/.test(active.position),name+' logical-start mark: '+active.position);
        if(name==='select')assert.equal(await field.locator('.public-lime-arrow').count(),1,name+' circular arrow');
        assert.ok(Math.abs(rest.width-active.width)<1&&Math.abs(rest.height-active.height)<1,name+' focus geometry');
        await opener.focus();
        assert.equal((await fieldSkin(field)).background,rest.background,name+' blur restores tint');
        focusEvidence.push({name,rest,active});
      }
      await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
      assert.equal(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches),true);
      // Exercise the native keyboard sequence as well as the computed focus ring.
      await opener.focus();
      for(const [name,field] of [['select',filter],['date',standaloneDate]]){
        await page.keyboard.press('Tab');await focused(field);
        const highContrast=await fieldSkin(field);
        assert.equal(highContrast.outline,'solid',name+' system focus');
        assert.equal(highContrast.outlineWidth,'2px',name+' visible high-contrast outline');
        focusEvidence.find(x=>x.name===name).highContrast=highContrast;
      }
      await opener.focus();
      await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});
      assert.deepEqual(await values(),{filter:'a',date:'2026-12-04',time:'09:07',scheduled:'2026-12-05T10:07'});
      await filter.click();
      const popup=page.locator('.ui-popover[data-workspace-popover=workspace]');
      await popup.waitFor();
      const geometry=async(el)=>{await page.waitForFunction(()=>{
        const n=document.querySelector('.ui-popover[data-workspace-popover=workspace]');if(!n)return false;
        const r=n.getBoundingClientRect();return r.left>=7&&r.right<=innerWidth-7&&r.top>=7&&r.bottom<=innerHeight-7;
      });return el.evaluate(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};});};
      const selectBounds=await geometry(popup);
      assert.equal(await popup.getByRole('option',{name:'Blocked'}).getAttribute('aria-disabled'),'true');
      await filter.press('ArrowDown');
      assert.equal(await popup.getByRole('option',{name:'Beta'}).getAttribute('data-active'),'true');
      await filter.press('Enter');await popup.waitFor({state:'hidden'});
      assert.equal((await values()).filter,'b');
      // Only the top-level date field (the datetime group has a second date).
      const standalone=page.locator('#fixture-form > .ui-field').nth(1);
      const dateText=standalone.locator('.ui-date-input');
      await dateText.fill('06/12/2026');await dateText.press('Enter');
      assert.equal((await values()).date,'2026-12-06');
      const trigger=standalone.getByRole('button',{name:'Choose date'});
      await trigger.click();await popup.waitFor();
      const dateBounds=await geometry(popup);
      await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});await focused(trigger);
      assert.equal((await values()).date,'2026-12-06');
      const time=page.getByRole('group',{name:'Time',exact:true}).first();
      const hours=time.getByRole('combobox',{name:'Hours',exact:true});
      await hours.click();await popup.waitFor();await hours.press('ArrowDown');await hours.press('Enter');
      assert.equal((await values()).time,'10:07');
      assert.equal((await values()).scheduled,'2026-12-05T10:07');
      const axe=await new AxeBuilder({page}).include('#fixture-form').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
      const violations=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
      await writeFile(join(output,'workspace-controls-'+scenario.name+'-accessibility.json'),JSON.stringify(violations,null,2));
      assert.deepEqual(violations,[],scenario.name+' field accessibility');
      assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
      await page.screenshot({path:join(output,'workspace-controls-'+scenario.name+'.png'),animations:'disabled'});
      evidence.push({...scenario,selectBounds,dateBounds,focusEvidence,violations,fixtureValues:await values()});
      console.log('Workspace controls '+scenario.name+': stale-result, focus, keyboard, option selection, picker bounds, string values and accessibility passed');
    }catch(error){await page.screenshot({path:join(output,'workspace-controls-'+scenario.name+'-failure.png'),fullPage:true}).catch(()=>{});throw error;}
    finally{await context.close();}
  }
  await writeFile(join(output,'workspace-controls.json'),JSON.stringify(evidence,null,2));
  await verifyWorkspaceDataRegion({browser,root,output,AxeBuilder});
  await verifyCatalogEditor({browser,root,output});
}

/** Real embedded catalogue editor: synthetic reads only, all write stubs fail. */
async function verifyCatalogEditor({browser,root,output}){
  const {workspace:css}=require('./generate-global-css.cjs').compileGlobalStyles(root);
  const stubs={
    '../../../components/Layout':'export default function Layout(){throw Error("Unexpected shell mount");}',
    '../../../components/SEO':'export default function SEO(){return null;}',
    '../../../contexts/ConfirmContext':'export const useConfirm=()=>()=>{throw Error("Unexpected confirmation");};',
    '../../../lib/canonicalFlows':'export const publishedFlowById=()=>undefined;',
    '../../../lib/metaPixel':'export const metaRetailerId=()=>"";',
    '../../../config/analytics':'export const META={catalogId:"synthetic-catalog"};',
    '../../../api/client':'const forbidden=()=>{window.__catalogWrites++;throw Error("Forbidden fixture write");}; export const listCatalogProductsAdmin=async(id)=>{window.__catalogReads.push(["provider",id]);return [{id:"synthetic-item",retailerId:"QA-RETAILER",name:"Synthetic product",price:"₹1,234.50",description:"Synthetic description",imageUrl:"https://example.invalid/art.png",url:"https://example.invalid/product",availability:"in stock"}];}; export const authFetch=async(url)=>{window.__catalogReads.push(["master",url]);if(url!=="https://example.invalid/api/native-catalog/products")throw Error("Unexpected master fixture endpoint");return {ok:true,json:async()=>({source:"AWS_PRODUCTS_TABLE",total:0,products:[]})};}; export const createCatalogProduct=forbidden,updateCatalogProduct=forbidden,deleteCatalogProduct=forbidden; export const getCatalogProducts=async()=>[],listFlows=async()=>[];'
  };
  const code=(await build({absWorkingDir:root,stdin:{contents:[
    "import React from 'react';",
    "import {createRoot} from 'react-dom/client';",
    "import CatalogBuilderPage from './src/components/workspace/whatsapp/catalog-builder';",
    "window.__catalogWrites=0;window.__catalogReads=[];",
    "createRoot(document.getElementById('root')).render(<div className='layout workspace-shell'><main className='main-content workspace-main'><CatalogBuilderPage embedded/></main></div>);"
  ].join('\n'),resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',// Next normally substitutes this public environment value at compile time.
  // The standalone browser bundle must supply its own non-routable fixture value.
  define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_API_BASE':'"https://example.invalid/api"'},plugins:[{
    name:'catalog-fixture-boundary',setup(b){
      // The real Select -> Popover uses the Next router singleton. Keep the
      // browser bundle free of Next server modules while testing its lifecycle.
      b.onResolve({filter:/^next\/router$/},()=>({path:'router',namespace:'catalog-fixture-router'}));
      b.onLoad({filter:/^router$/,namespace:'catalog-fixture-router'},()=>({contents:`
const listeners=new Set();
window.__catalogRouteListeners=listeners;
window.__catalogRouteStart=()=>{for(const listener of [...listeners])listener('/workspace/orders',{shallow:false});};
export default {asPath:'/workspace/commerce',events:{on(name,fn){if(name!=='routeChangeStart')throw Error('Unexpected route event');listeners.add(fn);},off(name,fn){if(name!=='routeChangeStart')throw Error('Unexpected route event');listeners.delete(fn);}}};
`}));
      b.onResolve({filter:/^\.\.\/\.\.\/\.\.\//},args=>args.importer.endsWith('/catalog-builder.tsx')&&Object.hasOwn(stubs,args.path)?{path:args.path,namespace:'catalog-fixture'}:undefined);
      b.onLoad({filter:/.*/,namespace:'catalog-fixture'},args=>({contents:stubs[args.path]}));
    }
  }]})).outputFiles[0].text;
  const evidence=[];
  for(const scenario of [{name:'desktop',width:1440,height:900},{name:'phone',width:390,height:844},{name:'fold-rtl',width:280,height:653,rtl:true}]){
    const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height},reducedMotion:'reduce',serviceWorkers:'block'});
    const page=await context.newPage(),requests=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',r=>{requests.push(r.request().method());return r.abort();});
    if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
    try{
      await page.setContent('<!doctype html><html lang="en" dir="'+(scenario.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Catalogue fixture</title></head><body><div id="root"></div></body></html>');
      await page.addStyleTag({content:css});
      await page.addStyleTag({content:'html,body{margin:0} .workspace-shell{display:block;min-width:0;width:100%} .workspace-shell .workspace-main{width:100%;margin:0;box-sizing:border-box;padding:0;height:auto;min-width:0;max-width:none;overflow:visible}'});
      await page.addScriptTag({content:code});
      const editor=page.locator('[data-workspace-catalog-editor]');
      const label=name=>editor.getByLabel(name,{exact:true});
      await editor.getByRole('heading',{name:'New product'}).waitFor();
      await page.getByRole('heading',{name:'Products in catalog (1)',exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.__catalogReads),[['provider','synthetic-catalog'],['master','https://example.invalid/api/native-catalog/products']]);
      assert.deepEqual(errors,[],'Catalogue fixture initialization');
      for(const name of ['SKU / Retailer ID *','Name *','Price (₹) *','Brand','Image URL (public https)','Product link','Description']){
        const field=label(name);await field.waitFor();
        assert.equal(await field.evaluate(el=>el.labels?.length),1,name+' native label association');
      }
      await editor.locator('label').filter({hasText:'Description'}).click();
      assert.equal(await label('Description').evaluate(el=>el===document.activeElement),true);
      await label('Name *').fill('Local draft');
      assert.equal(await label('Name *').inputValue(),'Local draft');
      assert.equal(await editor.getByRole('button',{name:'Create product'}).isDisabled(),true);
      await page.getByRole('button',{name:'Edit',exact:true}).click();
      await editor.getByRole('heading',{name:'Edit product'}).waitFor();
      assert.equal(await label('SKU / Retailer ID *').inputValue(),'QA-RETAILER');
      assert.equal(await label('SKU / Retailer ID *').isDisabled(),true);
      assert.equal(await label('Name *').inputValue(),'Synthetic product');
      assert.equal(await label('Price (₹) — sent only if you change it').inputValue(),'1234.5');
      assert.equal(await label('Description').inputValue(),'Synthetic description');
      assert.equal(await label('Brand').count(),0);
      const geometry=await editor.evaluate(el=>{const outer=el.getBoundingClientRect();return [...el.querySelectorAll('input')].filter(i=>i.type!=='hidden').map(i=>{const r=i.getBoundingClientRect();return {left:r.left,right:r.right,contained:r.left>=outer.left-1&&r.right<=outer.right+1};});});
      assert.ok(geometry.length>=6&&geometry.every(g=>g.contained),JSON.stringify(geometry));
      // Exercise the actual portalled picker and its route-change cleanup;
      // no route navigation or provider operation is needed in this fixture.
      const availability=editor.getByRole('combobox',{name:'Availability',exact:true});
      assert.equal(await availability.innerText(),'In stock');
      await availability.click();
      const listbox=page.getByRole('listbox',{name:'Availability',exact:true});
      await listbox.waitFor();
      assert.equal(await listbox.getByRole('option',{name:'In stock',exact:true}).getAttribute('aria-selected'),'true');
      await page.waitForFunction(()=>window.__catalogRouteListeners.size===1);
      await page.evaluate(()=>window.__catalogRouteStart());
      await listbox.waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>window.__catalogRouteListeners.size),1,'shared router subscription remains singular');
      await availability.click();await listbox.waitFor();
      await listbox.getByRole('option',{name:'Out of stock',exact:true}).click();
      await listbox.waitFor({state:'hidden'});
      assert.equal(await availability.innerText(),'Out of stock');
      assert.equal(await page.evaluate(()=>window.__catalogRouteListeners.size),1,'shared router subscription remains singular');
      await editor.getByRole('button',{name:'Cancel edit'}).click();
      await editor.getByRole('heading',{name:'New product'}).waitFor();
      assert.equal(await label('Name *').inputValue(),'');
      assert.equal(await label('Brand').inputValue(),'WECARE.DIGITAL');
      assert.equal(await page.evaluate(()=>window.__catalogWrites),0);
      assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
      assert.deepEqual(await page.evaluate(()=>window.__catalogReads),[['provider','synthetic-catalog'],['master','https://example.invalid/api/native-catalog/products']]);
      evidence.push({...scenario,geometry,syntheticOnly:true,nativeLabels:true,writes:0});
    }catch(error){
      await page.screenshot({path:join(output,'workspace-catalog-'+scenario.name+'-failure.png'),fullPage:true}).catch(()=>{});
      console.error('Catalogue fixture failure '+scenario.name+': '+JSON.stringify({errors,requests}));
      throw error;
    }finally{await context.close();}
  }
  await writeFile(join(output,'workspace-catalog-editor.json'),JSON.stringify(evidence,null,2));
}
