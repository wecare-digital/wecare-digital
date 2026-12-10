#!/usr/bin/env node
// Exact immutable export; only synthetic catalogue reads and local static GETs.
// Never click Checkout, create a real cart, sign in, or contact a provider.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { canonicalOrigin, snapshotOrigin, verifyQaRevision } from './public_qa_origin.mjs';
const require=createRequire(import.meta.url);
const {chromium}=process.env.PUBLIC_MOTION_QA_DEPS
  ? require(join(process.env.PUBLIC_MOTION_QA_DEPS,'node_modules/playwright'))
  : await import('playwright');
const revision=process.env.PUBLIC_QA_REVISION;
assert.match(revision||'',/^[a-f0-9]{40}$/);
await verifyQaRevision(snapshotOrigin,revision);
const output=process.env.PUBLIC_QA_OUTPUT;
if(output)await mkdir(output,{recursive:true});
const products=[
  ['/relay-os/','grahak-os','GOS7K4M2'],
  ['/elsewhere/visa/','elsewhere-visa','EVS9P4L7'],
  ['/elsewhere/trip/','elsewhere-trip','ETR6M3K8'],
  ['/expo-week/','expo-week','EXP4Q7N5'],
  ['/dastavez/drafting/','dastavez-drafting','DDF8K5P2'],
  ['/dastavez/registration/','dastavez-registration','DRG7M4Q9'],
  ['/dastavez/legal-reference/','dastavez-legal-reference','DLR5P8K3'],
  ['/aastha/vidhi/','ritual-guru-puja-guidance','RPG8N4K6'],
  ['/aastha/samagri/','ritual-guru-diy-puja-kit','RDK6P3M9'],
  ['/anew/','anew','ANW7Q5K2'],
  ['/hunar/kaushal/','hunar-kaushal','KSL9M2Q4'],
  ['/hunar/prastuti/','hunar-prastuti','PST7K4N2'],
];
const row=sku=>({available:true,sku,paise:10000,breakdown:{
  itemSubtotalPaise:10000,supplyGstPaise:1800,supplyGstBps:1800,
  delightPaise:0,expressPaise:4900,collectionBeforeConveniencePaise:16700,
  convenienceFeePaise:0,convenienceGstPaise:0,convenienceGstBps:1800,totalPayablePaise:16700,
}});
const shopPrices=Object.fromEntries(products.map(([,slug,sku])=>[slug,row(sku)]));
const browser=await chromium.launch({headless:true});
const results=[];
const profiles=[[1440,'ltr'],[390,'ltr'],[280,'rtl']];
async function inspect(path,width,dir,check,unavailable=false){
  const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<768,ignoreHTTPSErrors:true,reducedMotion:'reduce',serviceWorkers:'block'});
  const label=width+' '+dir+' '+path+(unavailable?' unavailable':'');
  let page;
  try{
    if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',socket=>socket.close());
    await context.addInitScript(direction=>document.addEventListener('DOMContentLoaded',()=>{document.documentElement.dir=direction;}),dir);
    await context.route('**/*',route=>{
      const request=route.request(),url=new URL(request.url());
      if([canonicalOrigin.origin,snapshotOrigin.origin].includes(url.origin)&&url.pathname==='/api/ecommerce/service-prices'&&request.method()==='GET')
        return route.fulfill({status:200,headers:{'access-control-allow-origin':snapshotOrigin.origin,'cache-control':'no-store'},json:{currency:'INR',prices:{},shopPrices:unavailable?{}:shopPrices}});
      return url.origin===snapshotOrigin.origin&&['GET','HEAD'].includes(request.method())&&!url.pathname.startsWith('/api/')?route.continue():route.abort();
    });
    page=await context.newPage();
    page.setDefaultTimeout(15000);
    const res=await page.goto(new URL(path,snapshotOrigin).href,{waitUntil:'domcontentloaded'});
    assert.ok(res?.ok(),path+' static HTTP response');
    await page.evaluate(async direction=>{document.documentElement.dir=direction;await document.fonts.ready;},dir);
    await check(page);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+2);
    assert.equal(overflow,false,path+' document overflow');
    if(output)await page.screenshot({path:join(output,'adoption-'+label.replace(/[^a-z0-9]+/gi,'-')+'.png'),fullPage:true});
    results.push({path,width,dir,unavailable,result:'PASS'});
    console.log('PASS',label);
  }catch(error){
    const message=String(error?.stack||error);
    results.push({path,width,dir,unavailable,result:'FAIL',error:message});
    console.error('FAIL',label,message);
    if(output&&page)await page.screenshot({path:join(output,'failed-'+label.replace(/[^a-z0-9]+/gi,'-')+'.png'),fullPage:true}).catch(e=>console.error('Failure screenshot:',String(e)));
  }finally{await context.close();}
}
async function checkout(page,enabled=true){
  const action=page.locator('.pbb button.checkout-action');
  await action.waitFor({state:'visible'});
  assert.equal(await action.count(),1,'one product Checkout');
  assert.equal(await action.getAttribute('data-wc-action'),'primary','primary purchase action');
  if(enabled)await page.waitForFunction(()=>document.querySelector('.pbb button.checkout-action')?.disabled===false);
  else {
    await page.getByText('Price unavailable',{exact:true}).first().waitFor({state:'visible'});
    assert.ok(await action.isDisabled(),'unavailable price must not enable Checkout');
  }
  const style=await action.evaluate(el=>{
    const s=getComputedStyle(el),g=el.querySelector('[data-wc-action-glyph]'),r=el.getBoundingClientRect();
    return {radius:s.borderTopLeftRadius,height:r.height,background:s.backgroundColor,glyph:g?getComputedStyle(g).borderRadius:null, glyphWidth:g?.getBoundingClientRect().width};
  });
  assert.equal(style.radius,'13px');
  assert.ok(style.height>=53.5);
  assert.equal(style.background,enabled?'rgb(209, 244, 112)':'rgb(241, 243, 239)');
  assert.equal(style.glyph,'50%');
  assert.ok(Math.abs(style.glyphWidth-32)<.6);
}
async function shelf(page,role){
  const cards=page.locator('[data-public-shelf-card][data-public-shelf-palette="'+role+'"]');
  await cards.first().waitFor({state:'visible'});
  const measured=await cards.evaluateAll((nodes,palette)=>{
    const probe=document.createElement('span');
    probe.style.cssText='all:initial!important;position:absolute!important;visibility:hidden!important;pointer-events:none!important;transition:none!important;';
    const prefix=palette==='commerce'?'--shop-card-':'--blog-card-';
    // Resolve the original assigned palette value in its actual card context.
    // Text-color rules and out-of-scope variables on a body-level probe must
    // not influence comparisons of background and border colors.
    function color(el,value){
      if(!value||!CSS.supports('background-color',value))return null;
      el.appendChild(probe);
      try{
        probe.style.setProperty('background-color',value,'important');
        const resolved=getComputedStyle(probe).backgroundColor;
        return resolved==='rgba(0, 0, 0, 0)'?null:resolved;
      }finally{probe.remove();}
    }
    return nodes.map(el=>{
      const s=getComputedStyle(el);
      const fill=s.backgroundColor,edge=s.borderTopColor,width=s.borderTopWidth,radius=s.borderTopLeftRadius;
      const assignedFill=el.style.getPropertyValue(prefix+'fill').trim();
      const assignedEdge=el.style.getPropertyValue(prefix+'accent').trim();
      return {fill,edge,width,radius,assignedFill,assignedEdge,expectedFill:color(el,assignedFill),expectedEdge:color(el,assignedEdge)};
    });
  },role);
  assert.ok(measured.length>0,'real shelf cards');
  for(const card of measured){
    assert.ok(card.expectedFill&&card.expectedEdge,'existing assigned palette pair '+JSON.stringify(card));
    assert.equal(card.fill,card.expectedFill,'shared palette background '+JSON.stringify(card));
    assert.equal(card.edge,card.expectedEdge,'shared palette border '+JSON.stringify(card));
    assert.equal(card.width,'1px','shared border width');
    assert.equal(card.radius,'13px','shared shelf radius');
  }
}
async function categories(page,kind){
  const group=kind==='blog'?page.getByRole('navigation',{name:'Blog categories'}):page.getByRole('group',{name:'Filter posts by category'});
  await group.waitFor({state:'visible'});
  assert.equal(await group.getAttribute('data-public-choice-group'),'segments');
  const children=group.locator('[data-public-choice="segment"]');
  assert.ok(await children.count()>=2,'at least two real categories in the export');
  const selected=group.locator('[aria-current="page"],[aria-pressed="true"]');
  assert.equal(await selected.count(),1);
  const states=await children.evaluateAll(nodes=>nodes.map(el=>({tag:el.tagName,selected:el.matches('[aria-current="page"],[aria-pressed="true"]'),radius:getComputedStyle(el).borderTopLeftRadius,height:el.getBoundingClientRect().height,fill:getComputedStyle(el).backgroundColor,edge:getComputedStyle(el).boxShadow})));
  for(const state of states){
    assert.equal(state.radius,'8px');
    assert.ok(state.height>=43.5);
    if(state.selected){assert.equal(state.fill,'rgb(209, 244, 112)');assert.equal(state.edge,'none','selected segment has the approved clean fill');}
    if(kind==='blog'&&!state.selected)assert.equal(state.tag,'A','URL categories remain links');
    if(kind==='anew')assert.equal(state.tag,'BUTTON');
  }
  if(kind==='anew'){
    // Resolve the clicked category by stable name, not its changing pressed state.
    const oldName=(await group.getByRole('button',{pressed:true}).innerText()).trim();
    const newName=(await group.getByRole('button',{pressed:false}).first().innerText()).trim();
    assert.notEqual(oldName,newName,'distinct category names');
    const old=group.getByRole('button',{name:oldName,exact:true});
    const other=group.getByRole('button',{name:newName,exact:true});
    assert.equal(await old.count(),1);
    assert.equal(await other.count(),1);
    await other.click();
    await group.getByRole('button',{name:newName,exact:true,pressed:true}).waitFor({state:'visible'});
    assert.equal(await other.getAttribute('aria-pressed'),'true');
    assert.equal(await old.getAttribute('aria-pressed'),'false');
    assert.equal(await group.locator('[aria-pressed="true"]').count(),1);
  }
}
try{
  for(const [width,dir] of profiles){
    for(const [path] of products)await inspect(path,width,dir,page=>checkout(page));
    let articlePath;
    await inspect('/blog/',width,dir,async page=>{
      articlePath=await page.locator('[data-post-slug] h2 a').first().getAttribute('href');
      assert.match(articlePath||'',/^\/post\/[^/]+\/$/,'real local article link');
      await shelf(page,'editorial');
      await categories(page,'blog');
    });
    await inspect('/anew/',width,dir,async page=>{await shelf(page,'editorial');await categories(page,'anew');});
    await inspect('/shop/',width,dir,page=>shelf(page,'commerce'));
    if(articlePath&&/^\/post\/[^/]+\/$/.test(articlePath)){
      await inspect(articlePath,width,dir,page=>shelf(page,'editorial'));
    }else{
      const path='related article from Blog';
      results.push({path,width,dir,result:'FAIL',error:'No valid article link in the static Blog export'});
      console.error('FAIL',width,dir,path,'No valid article link in the static Blog export');
    }
  }
  await inspect('/elsewhere/visa/',390,'ltr',page=>checkout(page,false),true);
}finally{
  await browser.close();
  if(output)await writeFile(join(output,'foundation-adoption.json'),JSON.stringify({revision,results},null,2)+'\n');
}
await verifyQaRevision(snapshotOrigin,revision);
assert.equal(results.length,49,'all cases executed');
assert.equal(results.filter(r=>r.result==='PASS').length,49,'all adoption cases must pass');
