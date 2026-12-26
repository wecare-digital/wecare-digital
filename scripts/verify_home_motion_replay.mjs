#!/usr/bin/env node
// Actual browser regression against the built static export. No remote requests.
import assert from 'node:assert/strict';
import { verifyAuthLegalControls } from './verify_auth_legal_controls.mjs';
import { verifySharedV4Fields } from './verify_shared_v4_fields.mjs';
import {createServer} from 'node:http';
import {readFile,stat,realpath} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.HOME_QA_PLAYWRIGHT);
const root=await realpath(resolve('out'));
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff'};
const server=createServer(async(req,res)=>{
  try{
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
    const url=new URL(req.url,'http://127.0.0.1');
    let file=resolve(root,'.'+decodeURIComponent(url.pathname));
    if((await stat(file)).isDirectory())file=resolve(file,'index.html');
    file=await realpath(file);
    assert(file.startsWith(root+sep));
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(req.method==='HEAD'?undefined:bytes);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
const origin='http://127.0.0.1:'+server.address().port;
const profiles=[{name:'desktop',width:1440,height:900,touch:false,body:23.76,code:16},{name:'mobile',width:390,height:844,touch:true,body:22,code:18},{name:'fold',width:280,height:653,touch:true,body:20,code:18},{name:'desktop-short',width:1440,height:420,touch:false,body:23.76,code:16}];
const roles=['headline','description','flow-title','flow-lead','feature1','feature2','feature3','closing-eyebrow','closing-rule','closing1','closing2','closing3','closing-cta','dock-label','dock1','dock2','dock3','dock4','footer-sweep'];
const timings=[[480,0],[450,120],[480,0],[450,120],[480,0],[480,120],[480,240],[480,0],[620,0],[500,180],[500,250],[500,320],[240,380],[480,0],[450,120],[450,240],[450,360],[450,480],[1150,420]];
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.HOME_QA_CHROME,args:['--disable-background-networking']});
  const contextFor=async(d,reducedMotion='no-preference',javaScriptEnabled=true)=>{
    const context=await browser.newContext({viewport:{width:d.width,height:d.height},hasTouch:d.touch,deviceScaleFactor:1,reducedMotion,javaScriptEnabled,serviceWorkers:'block'});
    await context.route('**/*',r=>r.request().url().startsWith(origin+'/')&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort());
    return context;
  };
  const install=page=>page.addInitScript(()=>{
    window.__homeMotionEvents=[];
    const selectors=['.home-head-line','.home-sub','.home-flow-title','.home-flow-lead','.home-flow-list > li:nth-child(1)','.home-flow-list > li:nth-child(2)','.home-flow-list > li:nth-child(3)','.home-close .cb-eyebrow','.home-close .cb-rule','.home-close .cb-points > li:nth-child(1)','.home-close .cb-points > li:nth-child(2)','.home-close .cb-points > li:nth-child(3)','.home-close .cb-cta','.ps-kicker','.ps-contribute','.ps-subscribe','.ps-review','.ps-share-trigger','.ft-tagline'];
    const names=['headline','description','flow-title','flow-lead','feature1','feature2','feature3','closing-eyebrow','closing-rule','closing1','closing2','closing3','closing-cta','dock-label','dock1','dock2','dock3','dock4','footer-sweep'];
    document.addEventListener('animationstart',e=>{
      if(!(e.target instanceof HTMLElement)||!(/home-readable-rise|home-section-rise|cb-eyebrow-enter|cb-home-rule-enter|cb-home-point-enter|cb-home-action-rise|ps-eyebrow-enter|ps-icon-enter|ft-run/.test(e.animationName)))return;
      const i=selectors.findIndex(s=>e.target.matches(s));
      if(i<0)return;
      const anim=e.target.getAnimations().find(a=>a.animationName===e.animationName);
      const frames=anim?.effect?.getKeyframes()||[];
      const timing=anim?.effect?.getTiming();
      const rect=e.target.getBoundingClientRect();
      const closingStyles=names[i]==='closing-eyebrow' ? Array.from(document.querySelectorAll('.home-close .cb-title, .home-close .cb-lead'),node=>{
        const style=getComputedStyle(node);
        return [style.animationName,style.animationDuration,style.animationDelay];
      }) : undefined;
      window.__homeMotionEvents.push({closingStyles,role:names[i],name:e.animationName,duration:timing?.duration,delay:timing?.delay,from:frames[0],to:frames.at(-1),visible:rect.bottom>0&&rect.top<innerHeight});
    },true);
  });
  const count=async page=>page.evaluate(()=>window.__homeMotionEvents.length);
  const waitRoles=async(page,expected,subset=roles)=>{
    await page.waitForFunction(({expected,subset})=>subset.every(role=>window.__homeMotionEvents.filter(x=>x.role===role).length>=expected),{expected,subset},{timeout:15000});
  };
  const scroll=async(page,selector)=>page.locator(selector).evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  const arrivals=[
    ['.home-flow-title','flow-title'],['.home-flow-lead','flow-lead'],
    ...[1,2,3].map(i=>['.home-flow-list > li:nth-child('+i+')','feature'+i]),
    ['.home-close .cb-eyebrow','closing-eyebrow'],['.home-close .cb-rule','closing-rule'],
    ...[1,2,3].map(i=>['.home-close .cb-points > li:nth-child('+i+')','closing'+i]),
    ['.home-close .cb-cta','closing-cta'],['.ps-kicker','dock-label'],['.ps-contribute','dock1'],['.ps-subscribe','dock2'],['.ps-review','dock3'],['.ps-share-trigger','dock4'],['.ft-tagline','footer-sweep']
  ];
  const pass=async(page,n)=>{
    for(const [selector,role] of arrivals){
      const seen=await page.evaluate(({role,n})=>window.__homeMotionEvents.filter(e=>e.role===role).length>=n,{role,n});
      if(!seen){
        await page.locator(selector).evaluate(el=>{
          const r=el.getBoundingClientRect();
          const max=document.documentElement.scrollHeight-innerHeight;
          window.scrollTo({top:Math.max(scrollY,Math.min(max,r.top+scrollY-innerHeight*.25)),behavior:'instant'});
        });
        await waitRoles(page,n,[role]);
      }
    }
    await page.waitForTimeout(1300);
  };
  const inspectFooter=async(page,d)=>{
    const m=await page.evaluate(()=>{
      const q=s=>document.querySelector(s),rect=s=>q(s).getBoundingClientRect(),style=s=>getComputedStyle(q(s)),num=v=>parseFloat(v);
      const tag=q('.ft-tagline'),clone=tag.cloneNode(true);
      clone.className=tag.className;
      clone.classList.remove('is-armed','is-in');
      Object.assign(clone.style,{position:'absolute',visibility:'hidden',whiteSpace:'nowrap',width:'max-content',maxWidth:'none',transform:'none',animation:'none'});
      tag.parentElement.append(clone);
      const natural=clone.getBoundingClientRect().width;
      clone.remove();
      const inner=q('.ft-in'),innerStyle=getComputedStyle(inner);
      const available=inner.clientWidth-num(innerStyle.paddingLeft)-num(innerStyle.paddingRight);
      const row=rect('.ps-row'),tagRect=rect('.ft-tagline'),tagStyle=style('.ft-tagline'),home=rect('.ft-home');
      return {natural,available,tagWidth:tagRect.width,tagLines:Math.round(tagRect.height/num(tagStyle.lineHeight)),tagSize:num(tagStyle.fontSize),tagMax:tagStyle.maxWidth,
        kickerSize:num(style('.ps-kicker').fontSize),wordmarkSize:num(style('.ft-home .brand-copy > span').fontSize),markHeight:rect('.ft-home img').height,
        beforeDock:rect('.ps-kicker').top-rect('.home-close').bottom,afterDock:home.top-row.bottom,
        tailPadding:num(style('.public-action-tail').paddingBottom),dockMargin:num(style('.public-share').marginTop),
        tipHeight:rect('.ps-tip-slot').height,iconSizes:Array.from(document.querySelectorAll('.ps-row [data-public-dock-action]'),e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return [r.width,r.height,num(s.borderTopWidth)]}),
        alignment:[rect('.ps-kicker').left,row.left,home.left,tagRect.left,rect('.ft-dash').left],
        fit:document.documentElement.scrollWidth<=document.documentElement.clientWidth+2};
    });
    const mobile=d.width<=767,near=(a,b,label)=>assert.ok(Math.abs(a-b)<=2,label+': '+a+' vs '+b);
    assert.equal(m.tagSize,mobile&&d.width<360?20:22);assert.equal(m.kickerSize,mobile?19:17);
    assert.equal(m.wordmarkSize,mobile?19:20);near(m.markHeight,mobile?52:50,'Approved mobile mark; unchanged desktop');
    assert.equal(m.tailPadding,mobile?16:24);assert.equal(m.dockMargin,mobile?14:32);
    near(m.beforeDock,mobile?64:92,'Closing-band to dock spacing');
    near(m.afterDock,mobile?89:113,'Dock to footer spacing');
    assert.ok(m.tipHeight>=32,'Keep reserved tooltip line');
    assert.equal(m.iconSizes.length,4);
    assert.deepEqual(await page.locator('.ps-row [data-public-dock-action]').evaluateAll(nodes=>nodes.map(node=>node.dataset.publicDockAction)),['contribute','subscribe','review','share']);
    assert.equal(await page.locator('.ps-review').getAttribute('href'),'/orders/request/#action=leave-review');
    await page.locator('.ps-review').focus();
    assert.equal(await page.locator('.ps-tip').innerText(),'Review');
    await page.locator('.ps-review').blur();
    for(const [w,h,border] of m.iconSizes){near(w,48,'Icon width');near(h,48,'Icon height');assert.equal(border,2);}
    for(const left of m.alignment)near(left,m.alignment[0],'Shared start alignment');
    assert.ok(m.fit&&m.tagWidth<=m.available+2,'No footer overflow');
    if(mobile){
      assert.equal(m.tagMax,'100%','Mobile width cap removed');
      if(m.natural<=m.available-1)assert.equal(m.tagLines,1,'Use the full available mobile line when text fits');
    }else assert.ok(m.tagWidth<=340+1,'Desktop width cap retained');
    console.log('HOME_FOOTER_LAYOUT_PASS '+JSON.stringify({device:d.name,width:d.width,...m}));
  };
  const verifyDockDismissal=async(page,d)=>{
    const root=page.locator('.public-share');
    const contribute=page.locator('.ps-contribute'),share=page.locator('.ps-share-trigger');
    const contributePanel=page.locator('#ps-contribute-menu'),sharePanel=page.locator('#ps-share-menu');
    const act=async(locator)=>{if(d.touch)await locator.tap();else await locator.click();};
    const verifyOpen=async(trigger,panel,other)=>{
      await panel.waitFor({state:'visible'});
      await other.waitFor({state:'hidden'});
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
      assert.equal(await root.getAttribute('data-dock-menu-open'),'true');
      assert.equal(await page.locator('.ps-tip-slot').isVisible(),false,'Tooltip hidden while menu open');
      assert.equal(await page.locator('.public-action-tail').evaluate(e=>parseFloat(getComputedStyle(e).paddingBottom)),d.width<=767?40:48,'Preserved original menu-open clearance');
    };
    const verifyClosed=async()=>{
      await contributePanel.waitFor({state:'hidden'});await sharePanel.waitFor({state:'hidden'});
      for(const trigger of [contribute,share])assert.equal(await trigger.getAttribute('aria-expanded'),'false');
      assert.equal(await root.getAttribute('data-dock-menu-open'),'false');
      assert.equal(await page.locator('.ps-tip-slot').isVisible(),true,'Tooltip space restored');
      assert.equal(await page.locator('.public-action-tail').evaluate(e=>parseFloat(getComputedStyle(e).paddingBottom)),d.width<=767?16:24,'Approved closed-menu spacing');
    };
    // Both menu interiors remain interactive; the surrounding dock is outside.
    for(const [trigger,panel,other] of [[contribute,contributePanel,sharePanel],[share,sharePanel,contributePanel]]){
      await act(trigger);await verifyOpen(trigger,panel,other);
      await act(panel.locator('.ps-menu-title'));await verifyOpen(trigger,panel,other);
      await act(page.locator('.ps-kicker'));await verifyClosed();
      await act(trigger);await verifyOpen(trigger,panel,other);
      // Genuine outside page click/tap, not just a synthetic event.
      await act(page.locator('.home-close .cb-title'));await verifyClosed();
      await act(trigger);await verifyOpen(trigger,panel,other);
      await act(trigger);await verifyClosed();
    }
    await act(contribute);await verifyOpen(contribute,contributePanel,sharePanel);
    await act(share);await verifyOpen(share,sharePanel,contributePanel);
    await act(contribute);await verifyOpen(contribute,contributePanel,sharePanel);
    await page.keyboard.press('Escape');await verifyClosed();
    assert.equal(await contribute.evaluate(e=>document.activeElement===e),true,'Escape returns focus to trigger');
    // Tap/click an actual blank point inside the wide dock, outside panel and buttons.
    await act(share);await verifyOpen(share,sharePanel,contributePanel);
    await page.locator('.ps-kicker').scrollIntoViewIfNeeded();
    const blank=await root.evaluate(e=>{
      const r=e.getBoundingClientRect(),k=e.querySelector('.ps-kicker').getBoundingClientRect();
      const x=Math.min(innerWidth-8,r.right-8),y=k.top+k.height/2;
      const hit=document.elementFromPoint(x,y);
      return hit&&e.contains(hit)&&!hit.closest('.ps-menu,.ps-action,.ps-kicker')?{x,y}:null;
    });
    assert.ok(blank,'Reachable blank dock area');
    if(d.touch)await page.touchscreen.tap(blank.x,blank.y);else await page.mouse.click(blank.x,blank.y);
    await verifyClosed();
    console.log('HOME_DOCK_DISMISSAL_PASS '+JSON.stringify({device:d.name,touch:d.touch,inside:true,outsideDock:true,outsidePage:true,blankDock:true,toggle:true,switch:true,escape:true}));
  };
  const inspect=async(page,d)=>{
    const m=await page.evaluate(()=>{
      const q=s=>document.querySelector(s);
      const size=s=>parseFloat(getComputedStyle(q(s)).fontSize);
      const bar=q('.wt-bar').getBoundingClientRect(),play=q('.wt-play').getBoundingClientRect();
      const centered=Math.abs((play.top+play.bottom)-(bar.top+bar.bottom))<=2&&play.right<=bar.right-4&&play.width>=44&&play.height>=44;
      const sameSectionType=size('.home-flow-title')===size('.home-close .cb-title')&&getComputedStyle(q('.home-flow-title')).textWrapStyle==='balance';
      return {centered,sameSectionType,title:q('.wt-bar-title').textContent.trim(),body:size('.home-sub'),flow:size('.home-flow-lead'),closing:size('.home-close .cb-lead'),code:size('.wt-call-text'),time:size('.wt-time'),count:size('.wt-foot-right'),status:size('.wt-foot-left'),fit:document.documentElement.scrollWidth<=document.documentElement.clientWidth+2,heroControls:!!q('.rp-toggle'),terminalControls:!!q('.wt-play'),closingTitleAnimation:getComputedStyle(q('.home-close .cb-title')).animationName,closingLeadAnimation:getComputedStyle(q('.home-close .cb-lead')).animationName};
    });
    assert.equal(m.title,'platform');assert.ok(Math.abs(m.body-d.body)<.15);assert.equal(m.flow,m.body);assert.equal(m.closing,m.body);
    for(const k of ['code','time','count','status'])assert.equal(m[k],d.code);
    assert(m.fit&&m.heroControls&&m.terminalControls);
    assert(m.centered,'Terminal playback target centred inside the title bar');
    assert(m.sameSectionType,'Home section headings share type scale and balanced wrapping');
    return m;
  };
  for(const d of profiles){
    const context=await contextFor(d);
    try{
      const page=await context.newPage();await install(page);
      await page.goto(origin+'/',{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
      await waitRoles(page,1,['headline','description']);
      await pass(page,1);
      const before=await count(page);
      assert.equal(before,roles.length);
      // A small reversal never replays a section.
      await page.evaluate(()=>window.scrollBy({top:-60,behavior:'instant'}));
      await page.waitForTimeout(250);
      await page.evaluate(()=>window.scrollBy({top:60,behavior:'instant'}));
      await page.waitForTimeout(700);
      assert.equal(await count(page),before,'Small reverse scroll must not rearm');
      for(const n of [2,3]){
        await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
        await waitRoles(page,n,['headline','description']);
        await pass(page,n);
        assert.equal(await count(page),roles.length*n,'Each entrance exactly once per full pass');
      }
      const events=await page.evaluate(()=>window.__homeMotionEvents);
      for(const [i,role] of roles.entries()){
        const matching=events.filter(e=>e.role===role);assert.equal(matching.length,3,role);
        for(const event of matching){
          if(role==='closing-eyebrow')assert.deepEqual(event.closingStyles,[
            ['home-readable-rise','0.48s','0.07s'],['home-readable-rise','0.48s','0.13s']
          ]);
          assert.equal(event.duration,timings[i][0],role+' duration');
          assert.equal(event.delay,timings[i][1],role+' delay');
          if(i>=2)assert.equal(event.visible,true,role+' must start in viewport');
          if(i<7){assert.equal(Number(event.from.opacity),.75,role+' starts at 75%');assert.equal(Number(event.to.opacity),1,role+' settles at 100%');assert.match(event.from.transform,/translateY\(10px\)/,role+' rises 10px');}
        }
      }
      const layout=await inspect(page,d);
      await inspectFooter(page,d);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForFunction(()=>document.querySelector('.home-shell')?.hasAttribute('data-home-motion-static'));
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await scroll(page,'.home-close');
      await page.waitForTimeout(1100);
      assert.equal(await count(page),roles.length*3,'Reduced motion stops future entrances');
      assert.equal(await page.locator('[data-home-motion-in], footer[data-home-footer-wait]').count(),0);
      assert.deepEqual(await page.locator('.home-close .cb-title, .home-close .cb-lead').evaluateAll(nodes=>
        nodes.map(node=>getComputedStyle(node).animationName)),['none','none']);
      console.log('HOME_MOTION_PASS '+JSON.stringify({device:d.name,width:d.width,height:d.height,passes:3,events:events.length,layout}));
    }finally{await context.close();}
  }
  for(const d of profiles.slice(0,2)){
    const fast=await contextFor(d);
    try{
      const page=await fast.newPage();await install(page);await page.goto(origin+'/',{waitUntil:'load'});
      await waitRoles(page,1,['headline','description']);
      await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
      await waitRoles(page,1,['footer-sweep']);
      await page.waitForTimeout(1400);
      const before=await count(page);
      // Reverse through skipped sections, without returning to the top.
      for(const [selector] of [...arrivals].reverse()){
        await page.locator(selector).evaluate(el=>{
          const top=el.getBoundingClientRect().top+scrollY-innerHeight*.25;
          window.scrollTo({top:Math.max(8,Math.min(scrollY,top)),behavior:'instant'});
        });
        await page.waitForTimeout(90);
      }
      await page.waitForTimeout(1100);
      assert.equal(await count(page),before,'Upward travel must not animate skipped sections');
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await waitRoles(page,2,['headline','description']);
      await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
      await waitRoles(page,2,['footer-sweep']);
      await page.waitForTimeout(1400);
      const sweepCount=await page.evaluate(()=>window.__homeMotionEvents.filter(e=>e.role==='footer-sweep').length);
      await page.locator('.ft-tagline').click();
      await waitRoles(page,sweepCount+1,['footer-sweep']);
      const pointer=await page.evaluate(()=>window.__homeMotionEvents.filter(e=>e.role==='footer-sweep').at(-1));
      assert.equal(pointer.duration,1150);assert.equal(pointer.delay,0,'Explicit footer gesture retains zero delay');
      console.log('HOME_MOTION_FAST_UPWARD_POINTER_PASS '+d.name);
    }finally{await fast.close();}
    const context=await contextFor(d,'reduce');
    try{
      const page=await context.newPage();await install(page);await page.goto(origin+'/',{waitUntil:'load'});
      await scroll(page,'.home-close');await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await scroll(page,'.home-close');
      await page.waitForTimeout(1100);
      assert.equal(await count(page),0,'Reduced-motion visit is static');
      assert.equal(await page.locator('[data-home-motion-in], footer[data-home-footer-wait]').count(),0);
      console.log('HOME_MOTION_REDUCED_PASS '+d.name);
      await verifyDockDismissal(page,d);
    }finally{await context.close();}
    const noJS=await contextFor(d,'reduce',false);
    try{
      const page=await noJS.newPage();await page.goto(origin+'/',{waitUntil:'load'});
      for(const s of ['.home-head-line','.home-sub','.home-flow-title','.home-flow-list','.home-close .cb-cta'])assert(await page.locator(s).isVisible(),s+' visible without JS');
      console.log('HOME_MOTION_NO_JS_PASS '+d.name);
    }finally{await noJS.close();}
  }
  console.log('PASS: Full Home viewport-aware motion, footer and dock replay, fast/upward scroll, reduced motion, typography and controls.');
  await verifyAuthLegalControls(contextFor, origin);
  await verifySharedV4Fields(browser);
}finally{await browser?.close();await new Promise(r=>server.close(r));}

