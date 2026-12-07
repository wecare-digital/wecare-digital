// One-off anonymous live observation; no real user, session, provider or payment operations.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {canonicalOrigin as origin,verifyQaRevision} from './public_qa_origin.mjs';
const revision=process.env.PUBLIC_QA_REVISION,out=process.env.PUBLIC_QA_OUTPUT;
assert.match(revision||'',/^[a-f0-9]{40}$/);assert.ok(out);await mkdir(out,{recursive:true});
await verifyQaRevision(origin,revision);console.log('LIVE_REVISION_CONFIRMED '+revision);
const headers={};
const check=async path=>{
  const r=await fetch(new URL(path,origin),{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200,path);headers[path]=Object.fromEntries(['cache-control','age','etag','content-length','last-modified','x-cache','via'].map(k=>[k,r.headers.get(k)]));
  console.log('LIVE_CDN_HEADER '+JSON.stringify({path,...headers[path]}));return r;
};
const home=await fetch(origin,{redirect:'error',signal:AbortSignal.timeout(15000)});assert.equal(home.status,200);
const html=await home.text();const css=[...new Set(html.match(/\/vendor\/global-public\.[a-f0-9]{64}\.css/g)||[])];assert.equal(css.length,1,'Exact content-addressed stylesheet');
await check('/');for(const path of ['/fonts/InterVariable-4.1.woff2',...css])await check(path);
await writeFile(join(out,'live-headers.json'),JSON.stringify({revision,headers},null,2));
for(const path of ['/fonts/InterVariable-4.1.woff2',...css]){const value=headers[path]['cache-control']||'';assert.match(value,/\bpublic\b/);assert.match(value,/\bmax-age=31536000\b/);assert.match(value,/\bimmutable\b/);}
const browser=await chromium.launch({headless:true,args:['--disable-background-networking']});
const motion=[];
const contextFor=(d,reduce)=>browser.newContext({viewport:{width:d.width,height:d.height},hasTouch:d.hasTouch,deviceScaleFactor:1,reducedMotion:reduce,serviceWorkers:'block'});
const block=async context=>{
 await context.route('**/*',route=>{
   const r=route.request(),u=new URL(r.url());
   const asset=/^\/(?:_next\/(?:static|data)\/|vendor\/|fonts\/|images\/|get\/o\/)/.test(u.pathname)||/\.(?:svg|png|ico|woff2|css|js)$/.test(u.pathname);
   return u.origin===origin.origin&&['GET','HEAD'].includes(r.method())&&(!u.search||u.pathname.startsWith('/_next/'))&&(u.pathname==='/'||asset)?route.continue():route.abort();
 });
 if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',socket=>socket.close());
};
async function install(page){
  await page.addInitScript(()=>{
    window.__approvedMotion=[];window.__lab={lcp:null,cls:0,windowScore:0,last:0,first:0};
    document.addEventListener('animationstart',e=>{
      const n=e.animationName,el=e.target;
      if(!/home-readable-rise|cb-eyebrow-enter|ps-eyebrow-enter|ps-icon-enter|rp-dot-enter|rp-shutter-enter/.test(n)||!(el instanceof HTMLElement))return;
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
    const points=page.locator('.home-flow-list');
    const alreadyVisible=await points.evaluate(el=>{const r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;});
    await points.scrollIntoViewIfNeeded();
    if(reduce!=='reduce'&&!alreadyVisible)await page.waitForFunction(()=>document.querySelector('.home-flow-list')?.hasAttribute('data-public-motion-in'));
    for(let i=1;i<=3;i++)await testAnim('.home-flow-list li:nth-child('+i+')','home-readable-rise','0.48s',['0s','0.12s','0.24s'][i-1],!alreadyVisible||await points.evaluate(el=>el.hasAttribute('data-public-motion-in')));
    await page.locator('.home-close .cb-eyebrow').scrollIntoViewIfNeeded();
    if(reduce!=='reduce')await page.waitForFunction(()=>document.querySelector('.home-close')?.classList.contains('is-in'));
    await testAnim('.home-close .cb-eyebrow','cb-eyebrow-enter','0.48s','0s');
    await page.locator('.ps-kicker').scrollIntoViewIfNeeded();
    if(reduce!=='reduce')await page.waitForFunction(()=>document.querySelector('.public-share')?.hasAttribute('data-public-motion-in'));
    await testAnim('.ps-kicker','ps-eyebrow-enter','0.48s','0s');
    for(const [selector,delay] of [['.ps-contribute','0.2s'],['.ps-subscribe','0.32s'],['.ps-share-trigger','0.44s']])await testAnim(selector,'ps-icon-enter','0.45s',delay);
    const action=page.getByRole('button',{name:'Contribute',exact:true});
    await action.hover();await page.waitForTimeout(250);
    const lift=await action.evaluate(el=>getComputedStyle(el).translate);
    assert.equal(lift,reduce==='reduce'||d.hasTouch?'none':'0px -2px','Fine-pointer-only hover');
    await action.click();
    const dropdown=page.locator('#ps-contribute-menu');await dropdown.waitFor({state:'visible'});
    assert.equal((await dropdown.locator('.contribute-label').innerText()).trim(),'Contribute');
    assert.equal(await dropdown.getByRole('link',{name:/Checkout/}).getAttribute('href'),'/checkout/?contribute=1');
    await page.keyboard.press('Escape');await dropdown.waitFor({state:'hidden'});
    const events=await page.evaluate(()=>window.__approvedMotion);
    if(reduce==='reduce')assert.equal(events.length,0,'All approved motion disabled');
    else{
      for(const name of ['home-readable-rise','cb-eyebrow-enter','ps-eyebrow-enter','ps-icon-enter','rp-shutter-enter','rp-dot-enter'])assert.ok(events.some(e=>e.name.includes(name)),name+' actual animation start');
      assert.equal(events.filter(e=>e.name.includes('ps-icon-enter')).length,3,'Three icon starts once');
    }
    motion.push({device:d.name,width:d.width,height:d.height,reduce,events:events.map(e=>({name:e.name,duration:e.duration,delay:e.delay})),hover:lift,flowInitiallyVisible:alreadyVisible});
    console.log('APPROVED_MOTION '+JSON.stringify(motion.at(-1)));
    await page.screenshot({path:join(out,d.name+'-'+reduce+'.png'),fullPage:true,animations:'allow'});
  }finally{await context.close();}
}

let complete=false;
try{
 for(const [device,reduce] of [
   [{name:'desktop-short',width:1440,height:300,hasTouch:false},'no-preference'],
   [{name:'desktop',width:1440,height:900,hasTouch:false},'no-preference'],
   [{name:'mobile',width:390,height:844,hasTouch:true},'no-preference'],
   [{name:'mobile',width:390,height:844,hasTouch:true},'reduce']
 ])await verifyMotion(device,reduce);
 await verifyQaRevision(origin,revision);complete=true;
 console.log('LIVE_MOTION_COMPLETE '+revision);
}finally{
 await browser.close();await writeFile(join(out,'live-motion.json'),JSON.stringify({revision,motion,complete},null,2));
}
