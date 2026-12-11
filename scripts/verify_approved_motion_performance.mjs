#!/usr/bin/env node
// Revision-pinned loopback QA. No production requests, actual customer data or checkout activation.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {writeFile,readFile} from 'node:fs/promises';
import {verifyQaRevision,snapshotOrigin} from './public_qa_origin.mjs';
const mode=process.argv[2],output=process.argv[3];
if(mode==='compare'){
  const before=JSON.parse(await readFile(process.argv[3],'utf8')),after=JSON.parse(await readFile(process.argv[4],'utf8'));
  assert.equal(before.mode,'baseline');assert.equal(after.mode,'candidate');
  assert.equal(before.complete,true);assert.equal(after.complete,true);
  const med=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
  const summary=[];
  for(const device of ['desktop','mobile'])for(const path of ['/','/relay-os/']){
    const old=before.samples.filter(s=>s.device===device&&s.path===path),next=after.samples.filter(s=>s.device===device&&s.path===path);
    assert.equal(old.length,3);assert.equal(next.length,3);
    const fields=['fcpMs','lcpMs','cls','menuMs','localRequests','localTransferBytes','interStylesheetRequests'];
    const oldM=Object.fromEntries(fields.map(k=>[k,med(old.map(s=>s[k]))]));
    const newM=Object.fromEntries(fields.map(k=>[k,med(next.map(s=>s[k]))]));
    summary.push({device,path,baseline:oldM,candidate:newM,delta:Object.fromEntries(fields.map(k=>[k,newM[k]-oldM[k]]))});
    assert.ok(newM.lcpMs<=oldM.lcpMs+Math.max(400,oldM.lcpMs*.25),'Material lab LCP regression '+device+path);
    assert.ok(newM.cls<=Math.max(.1,oldM.cls+.03),'Material lab CLS regression '+device+path);
    assert.ok(newM.menuMs<=oldM.menuMs+Math.max(150,oldM.menuMs*.35),'Material lab menu interaction regression '+device+path);
    assert.equal(newM.interStylesheetRequests,0,'No separate pinned face stylesheet request');
    const oldLayout=before.layouts[device+path],newLayout=after.layouts[device+path];
    assert.deepEqual(Object.keys(newLayout),Object.keys(oldLayout));
    for(const key of Object.keys(oldLayout)){
      assert.equal(newLayout[key].text,oldLayout[key].text,device+path+' copy '+key);
      assert.equal(newLayout[key].color,oldLayout[key].color,device+path+' ink '+key);
      assert.equal(newLayout[key].background,oldLayout[key].background,device+path+' surface '+key);
      assert.equal(newLayout[key].font,oldLayout[key].font,device+path+' font '+key);
      for(const dim of ['width','height'])assert.ok(Math.abs(newLayout[key][dim]-oldLayout[key][dim])<=2,device+path+' settled '+key+' '+dim);
    }
  }
  assert.ok(after.warm.fontBytes===0,'Pinned font reused in warm browser');
  assert.ok(after.warm.cssBytes===0,'Content-addressed public CSS reused in warm browser');
  const result={baselineRevision:before.revision,candidateRevision:after.revision,method:'Loopback static exports; three cold Chromium samples per device/route; external requests blocked; fixed CDP throttling. Warm asset cache simulates exact revision public headers, not a CDN measurement. Menu duration is a lab interaction, not field INP.',summary,warm:{baseline:before.warm,candidate:after.warm},motion:after.motion};
  console.log('APPROVED_PERFORMANCE_COMPARISON '+JSON.stringify(result));
  await writeFile(process.argv[5],JSON.stringify(result,null,2));
  process.exit(0);
}
assert.ok(['baseline','candidate'].includes(mode));assert.ok(output);
const require=createRequire(import.meta.url);
const {chromium}=require(join(process.env.PUBLIC_MOTION_QA_DEPS,'node_modules/playwright'));
const origin=snapshotOrigin,revision=process.env.PUBLIC_QA_REVISION;
await verifyQaRevision(origin,revision);
// All external hosts fail locally, including the logo/provider URLs in the static HTML.
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
const samples=[],layouts={},motion=[];
const devices=[{name:'desktop',width:1440,height:900,hasTouch:false,rate:1,latency:20,down:2500000},{name:'mobile',width:390,height:844,hasTouch:true,rate:4,latency:80,down:500000}];
const contextFor=async(d,reduce='no-preference',noJS=false)=>browser.newContext({viewport:{width:d.width,height:d.height},hasTouch:d.hasTouch,deviceScaleFactor:1,reducedMotion:reduce,javaScriptEnabled:!noJS,ignoreHTTPSErrors:true,serviceWorkers:'block'});
const block=async context=>context.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url());
  return u.origin===origin.origin&&['GET','HEAD'].includes(r.method())?route.continue():route.abort();
});
async function install(page){
  await page.addInitScript(()=>{
    window.__approvedMotion=[];window.__lab={lcp:null,cls:0,windowScore:0,last:0,first:0};
    document.addEventListener('animationstart',e=>{
      const n=e.animationName,el=e.target;
      if(!/home-readable-rise|cb-eyebrow-enter|cb-home-rule-enter|cb-home-point-enter|cb-home-action-rise|cb-rule-enter|cb-point-enter|cb-action-rise|ps-eyebrow-enter|ps-icon-enter|rp-dot-enter|rp-shutter-enter/.test(n)||!(el instanceof HTMLElement))return;
      const s=getComputedStyle(el,e.pseudoElement||null);
      window.__approvedMotion.push({name:n,classes:el.className,delay:s.animationDelay,duration:s.animationDuration});
    },true);
    try{new PerformanceObserver(list=>{for(const e of list.getEntries())window.__lab.lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
    try{new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput){
      const m=window.__lab;
      if(!m.first||e.startTime-m.last>1000||e.startTime-m.first>5000){m.first=e.startTime;m.windowScore=0;}
      m.last=e.startTime;m.windowScore+=e.value;m.cls=Math.max(m.cls,m.windowScore);
    }}).observe({type:'layout-shift',buffered:true});}catch{}
  });
}
const settle=async page=>page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
async function assertMenu(page,device,checkAuth){
  const trigger=page.getByRole('button',{name:'Open navigation',exact:true});
  const start=await page.evaluate(()=>performance.now());
  await trigger.click();
  const nav=page.getByRole('navigation',{name:'Public navigation'});
  await nav.waitFor({state:'visible'});
  const search=nav.getByRole('searchbox',{name:'Search navigation'});
  await search.waitFor({state:'visible'});
  const elapsed=await page.evaluate(async start=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-start;},start);
  await search.fill('Visa');
  // The approved compact result includes contextual metadata; its canonical
  // destination and title, not the concatenated accessible row name, identify it.
  const visa=nav.locator('.nav-results a[href="/elsewhere/visa/"]');
  await visa.waitFor({state:'visible'});
  assert.equal(await visa.count(),1,'Unique Visa result');
  assert.equal((await visa.locator('.nav-result-title').textContent()).trim(),'Visa','Expected real search result');
  assert.equal(await visa.getAttribute('aria-labelledby'),await visa.locator('.nav-result-title').getAttribute('id'),'Accessible result title association');
  assert.ok(await nav.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+2;}),'Menu fits viewport '+device);
  if(checkAuth){
    await visa.click();
    await page.waitForURL(url=>url.pathname==='/auth/'&&url.searchParams.get('return')==='/'&&url.searchParams.get('menu')==='/elsewhere/visa/');
    assert.ok(await page.locator('#auth-phone').isVisible(),'Auth gate still present');
  }else await page.keyboard.press('Escape');
  return elapsed;
}
async function sample(device,path,run){
  const context=await contextFor(device);
  await block(context);
  try{
    const page=await context.newPage();await install(page);
    const cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:device.latency,downloadThroughput:device.down,uploadThroughput:device.down/2});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:device.rate});
    const response=await page.goto(new URL(path,origin).href,{waitUntil:'load',timeout:60000});
    assert.equal(response.status(),200);
    await settle(page);
    await page.waitForTimeout(1500);
    const measurements=await page.evaluate(()=>{
      const resources=performance.getEntriesByType('resource').filter(r=>new URL(r.name,location.href).origin===location.origin);
      return {fcpMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,lcpMs:window.__lab.lcp,cls:window.__lab.cls,
        localRequests:resources.length,localTransferBytes:resources.reduce((sum,r)=>sum+r.transferSize,0),interStylesheetRequests:resources.filter(r=>new URL(r.name).pathname==='/fonts/inter-4.1.css').length,
        fontLoaded:[...document.fonts].some(f=>f.family.replace(/["']/g,'').toLowerCase()==='inter'&&f.status==='loaded')};
    });
    assert.ok(measurements.fontLoaded&&Number.isFinite(measurements.lcpMs)&&Number.isFinite(measurements.fcpMs),'Real paint/font evidence required');
    if(run===0)layouts[device.name+path]=await page.evaluate(path=>{
      const selectors=path==='/'?['.home-head-line','.home-sub','.home-flow-list','.home-close .cb-eyebrow','.ps-kicker','.ps-contribute','.ps-subscribe','.ps-share-trigger']:['.rh-eyebrow .brand-badge','.rh-sub','.ps-kicker','.ps-contribute','.ps-subscribe','.ps-share-trigger'];
      return Object.fromEntries(selectors.map(sel=>{
        const el=document.querySelector(sel);if(!el)throw Error('Missing '+sel);
        const s=getComputedStyle(el);
        return [sel,{text:el.textContent.trim().replace(/\s+/g,' '),width:el.offsetWidth,height:el.offsetHeight,color:s.color,background:s.backgroundColor,font:s.fontFamily+'|'+s.fontSize+'|'+s.fontWeight}];
      }));
    },path);
    const menuMs=await assertMenu(page,device.name,false);
    const record={device:device.name,path,run,...measurements,menuMs};
    samples.push(record);console.log('APPROVED_PERF_SAMPLE '+JSON.stringify({mode,...record}));
    // Persist each successful sample; incomplete evidence never passes compare.
    await writeFile(output,JSON.stringify({mode,revision,samples,layouts,motion,warm:null,complete:false},null,2));
  }finally{await context.close();}
}
async function verifyMotion(d,reduce){
  const context=await contextFor(d,reduce);await block(context);
  try{
    const page=await context.newPage();await install(page);
    await page.goto(new URL('/',origin).href,{waitUntil:'load'});await settle(page);await page.waitForTimeout(850);
    const testAnim=async(selector,name,seconds,delay,expected=true)=>{
      const el=page.locator(selector);assert.equal(await el.count(),1,selector);
      if(reduce==='reduce'||!expected){assert.equal(await el.evaluate(e=>getComputedStyle(e).animationName),'none',selector+' no entrance');return;}
      const style=await el.evaluate(e=>{const s=getComputedStyle(e);return [s.animationName,s.animationDuration,s.animationDelay];});
      assert.ok(style[0].includes(name),selector+JSON.stringify(style));assert.equal(style[1],seconds);assert.equal(style[2],delay);
      await el.evaluate(async e=>{await Promise.all(e.getAnimations().map(a=>a.finished.catch(()=>{})));});
      assert.equal(await el.evaluate(e=>getComputedStyle(e).opacity),'1',selector+' settled visible');
    };
    assert.equal(await page.locator('.rh-eyebrow').count(),0);
    await testAnim('.home-head-line','home-readable-rise','0.48s','0s');
    await testAnim('.home-sub','home-readable-rise','0.45s','0.12s');
    const alreadyVisible=await page.locator('.home-flow-list').evaluate(el=>{const r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;});
    const arrive=async(selector,name,duration,delay)=>{
      const el=page.locator(selector);
      await el.evaluate(e=>window.scrollTo({top:Math.max(scrollY,Math.min(document.documentElement.scrollHeight-innerHeight,e.getBoundingClientRect().top+scrollY-innerHeight*.25)),behavior:'instant'}));
      if(reduce!=='reduce')await el.evaluate(e=>new Promise((resolve,reject)=>{if(e.hasAttribute('data-home-motion-in'))return resolve();const observer=new MutationObserver(()=>{if(e.hasAttribute('data-home-motion-in')){observer.disconnect();clearTimeout(timer);resolve();}});const timer=setTimeout(()=>{observer.disconnect();reject(new Error('Missing viewport entrance'));},5000);observer.observe(e,{attributes:true});}));
      await testAnim(selector,name,duration,delay);
    };
    for(let i=1;i<=3;i++)await arrive('.home-flow-list li:nth-child('+i+')','home-readable-rise','0.48s',['0s','0.12s','0.24s'][i-1]);
    await testAnim('.home-close .cb-title','','','',false);
    await testAnim('.home-close .cb-lead','','','',false);
    for(const [selector,name,duration,delay] of [
      ['.home-close .cb-eyebrow','cb-eyebrow-enter','0.48s','0s'],
      ['.home-close .cb-rule','cb-home-rule-enter','0.62s','0s'],
      ...[1,2,3].map((i)=>['.home-close .cb-points li:nth-child('+i+')','cb-home-point-enter','0.5s',['0.34s','0.43s','0.52s'][i-1]]),
      ['.home-close .cb-cta','cb-home-action-rise','0.24s','0.62s'],
    ])await arrive(selector,name,duration,delay);
    await arrive('.ps-kicker','ps-eyebrow-enter','0.48s','0s');
    for(const [selector,delay] of [['.ps-contribute','0.12s'],['.ps-subscribe','0.24s'],['.ps-share-trigger','0.36s']])await arrive(selector,'ps-icon-enter','0.45s',delay);
    const dock=page.locator('[data-public-dock-action]');
    assert.equal(await dock.count(),3);
    const approvedBorder=async()=>assert.ok((await dock.evaluateAll(nodes=>nodes.map(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth,s.boxShadow,s.outlineStyle,s.borderTopColor,s.borderTopStyle];}))).every(v=>v.slice(0,4).every(w=>w==='2px')&&v[4]==='none'&&v[5]==='none'&&v[6]==='rgb(26, 58, 42)'&&v[7]==='solid'),'Only dock circles have the approved forest border, without a shadow or second ring');
    await approvedBorder();
    const action=page.getByRole('button',{name:'Contribute',exact:true});
    await action.hover();await page.waitForTimeout(250);
    const lift=await action.evaluate(el=>getComputedStyle(el).translate);
    assert.equal(lift,reduce==='reduce'||d.hasTouch?'none':'0px -2px','Fine-pointer-only hover');
    await approvedBorder();
    await action.focus();
    const tip=page.locator('.ps-tip-slot .ps-tip');
    await tip.waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelector('.ps-tip')?.getAnimations().every(a=>a.playState!=='running'));
    const tooltip=await tip.evaluate(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect(),k=document.querySelector('.ps-kicker').getBoundingClientRect(),row=document.querySelector('.ps-row').getBoundingClientRect();return {background:s.backgroundColor,border:s.borderTopWidth,visible:s.visibility,text:e.textContent,inside:r.left>=-1&&r.right<=document.documentElement.clientWidth+1,clear:r.top>=row.bottom&&row.top>=k.bottom,gap:row.top-k.bottom};});
    assert.equal(tooltip.text,'Contribute');assert.ok(tooltip.inside&&tooltip.clear&&tooltip.gap<=20,'Bottom tooltip does not obstruct label or icons or create a heading gap');
    assert.equal(tooltip.background,'rgb(235, 245, 210)','Pale lime tooltip');
    assert.equal(tooltip.border,'0px','No dark tooltip border');
    await approvedBorder();
    await action.click();
    await approvedBorder();
    const dropdown=page.locator('#ps-contribute-menu');await dropdown.waitFor({state:'visible'});
    await tip.waitFor({state:'hidden'});
    assert.equal(await page.locator('.ps-subscribe').getAttribute('href'),'/orders/request/#action=subscribe','Subscribe opens customer form');
    assert.equal((await dropdown.locator('.contribute-label').innerText()).trim(),'Contribute');
    assert.equal(await dropdown.getByRole('link',{name:/Checkout/}).getAttribute('href'),'/checkout/?contribute=1');
    await page.keyboard.press('Escape');await dropdown.waitFor({state:'hidden'});
    const events=await page.evaluate(()=>window.__approvedMotion);
    if(reduce==='reduce')assert.equal(events.length,0,'All approved motion disabled');
    else{
      for(const name of ['home-readable-rise','cb-eyebrow-enter','cb-home-rule-enter','cb-home-point-enter','cb-home-action-rise','ps-eyebrow-enter','ps-icon-enter','rp-shutter-enter','rp-dot-enter'])assert.ok(events.some(e=>e.name.includes(name)),name+' actual animation start');
      assert.equal(events.filter(e=>e.name.includes('ps-icon-enter')).length,3,'Three icon starts once');
      assert.equal(events.filter(e=>e.name.includes('cb-eyebrow-enter')).length,1,'Original closing eyebrow starts once; title and lead static');
      assert.equal(events.filter(e=>e.name.includes('cb-home-point-enter')).length,3,'All three closing points start once');
      assert.equal(events.filter(e=>e.name.includes('cb-home-rule-enter')).length,1,'Divider starts once');
      assert.equal(events.filter(e=>e.name.includes('cb-home-action-rise')).length,1,'CTA starts once');
    }
    motion.push({device:d.name,width:d.width,height:d.height,reduce,events:events.map(e=>({name:e.name,duration:e.duration,delay:e.delay})),hover:lift,flowInitiallyVisible:alreadyVisible});
    console.log('APPROVED_MOTION '+JSON.stringify(motion.at(-1)));
    await page.evaluate(()=>scrollTo(0,0));
    await assertMenu(page,d.name,true);
  }finally{await context.close();}
}
async function warmCache(){
  // A real trusted TLS context, not an intercepted or certificate-error page.
  // Keep the same browser page for both ordinary navigations; no reload bypass.
  const context=await browser.newContext({viewport:{width:1440,height:900},ignoreHTTPSErrors:false,serviceWorkers:'block'});
  const cacheHeaders={};
  const assetKind=path=>(path==='/fonts/InterVariable-4.1.woff2'||path==='/fonts/InterVariable-4.1-public-latin-55f4af088839cc94.woff2')?'font':/^\/vendor\/global-public\.[a-f0-9]{64}\.css$/.test(path)?'css':null;
  try{
    const page=await context.newPage();
    const cdp=await context.newCDPSession(page);
    await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:false});
    const cached=new Set(),requests=new Map();
    cdp.on('Network.requestWillBeSent',e=>requests.set(e.requestId,e.request.url));
    cdp.on('Network.requestServedFromCache',e=>{if(requests.has(e.requestId))cached.add(requests.get(e.requestId));});
    page.on('response',response=>{
      const url=new URL(response.url()),kind=url.origin===origin.origin&&assetKind(url.pathname);
      if(kind&&!cacheHeaders[kind])cacheHeaders[kind]=response.headers()['cache-control']||'';
    });
    for(let i=0;i<2;i++){
      if(i===1)await page.goto(new URL('/revision.txt',origin).href,{waitUntil:'load'});
      await page.goto(new URL('/',origin).href,{waitUntil:'load'});await settle(page);
      const result=await page.evaluate(()=>{
        const entries=performance.getEntriesByType('resource');
        const font=entries.find(e=>new URL(e.name).origin===location.origin&&new URL(e.name).pathname==='/fonts/InterVariable-4.1-public-latin-55f4af088839cc94.woff2');
        const css=entries.find(e=>new URL(e.name).origin===location.origin&&/^\/vendor\/global-public\.[a-f0-9]{64}\.css$/.test(new URL(e.name).pathname));
        return {fontBytes:font?.transferSize??null,cssBytes:css?.transferSize??null};
      });
      assert.notEqual(result.fontBytes,null,'Actual font resource timing');assert.notEqual(result.cssBytes,null,'Actual hashed CSS resource timing');
      if(i===0){
        assert.ok(cacheHeaders.font&&cacheHeaders.css,'Observed both actual cache response headers');
        if(mode==='candidate'){
          assert.equal(cacheHeaders.font,'public, max-age=31536000, immutable','Exact versioned font cache header');
          assert.equal(cacheHeaders.css,'public, max-age=31536000, immutable','Exact hashed CSS cache header');
        }
        console.log('APPROVED_COLD_CACHE '+JSON.stringify({mode,...result,cacheHeaders}));
      }else return {...result,cacheHeaders,cachedAssets:[...cached].map(u=>new URL(u).pathname).filter(p=>assetKind(p))};
    }
  }finally{await context.close();}
}

try{
  for(const device of devices)for(const path of ['/','/relay-os/'])for(let run=0;run<3;run++)await sample(device,path,run);
  if(mode==='candidate'){
    // Short desktop pane ensures the flow list is tested below the fold.
    await verifyMotion({...devices[0],name:'desktop-short',height:300},'no-preference');
    await verifyMotion(devices[0],'no-preference');
    await verifyMotion(devices[1],'no-preference');
    await verifyMotion(devices[1],'reduce');
    const staticContext=await contextFor(devices[1],'reduce',true);await block(staticContext);
    try{
      const p=await staticContext.newPage();await p.goto(new URL('/',origin).href,{waitUntil:'domcontentloaded'});
      for(const sel of ['.home-head-line','.home-sub','.home-flow-list','.home-close .cb-eyebrow','.ps-kicker','.ps-contribute','.ps-subscribe','.ps-share-trigger'])assert.ok(await p.locator(sel).isVisible(),sel+' visible with JS disabled');
    }finally{await staticContext.close();}
  }
  const warm=await warmCache();
  await verifyQaRevision(origin,revision);
  await writeFile(output,JSON.stringify({mode,revision,samples,layouts,motion,warm,complete:true},null,2));
  console.log('APPROVED_WARM_CACHE '+JSON.stringify({mode,...warm}));
}finally{await browser.close();}
