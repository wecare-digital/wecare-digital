#!/usr/bin/env node
/**
 * Mount the actual Clock React component in an isolated browser with synthetic
 * snapshots and the site's tokens. Exercise its real measurement and resize
 * behavior. This is component-layout evidence, not a live Next page.
 */
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const requireQA = createRequire(process.env.NANO_QA_PACKAGE_JSON || import.meta.url);
const { chromium } = requireQA('playwright');
const cwd = process.cwd();
const out = process.env.NANO_QA_OUTPUT || 'nano-block01-qa';
const scratch = await mkdtemp(join(cwd,'.nano-clock-browser-'));
await mkdir(out,{recursive:true});
const report={revision:process.env.GITHUB_SHA || null,scope:'client-mounted React clock, real ResizeObserver, synthetic snapshots',limitations:['No full Next page, live API, or actual site webfont verification.'],cases:[]};
let browser;
try {
  const outfile=join(scratch,'fixture.js');
  await build({
    stdin:{resolveDir:cwd,loader:'tsx',contents:`
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import Clock from './src/components/VayuLokClimateClock';
      const root=createRoot(document.getElementById('fixture'));
      window.mountClock = data => root.render(React.createElement(Clock,{data}));
    `},
    outfile,bundle:true,platform:'browser',format:'iife',
    define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_GOOGLE_BROWSER_KEY':'""','process.env.NEXT_PUBLIC_VAYULOK_ROUTE_ENABLED':'"false"'},
    logLevel:'warning'
  });
  const bundle=await readFile(outfile,'utf8');
  const tokens=await readFile(join(cwd,'src/styles/tokens.css'),'utf8');
  const base={
    now:Date.parse('2026-12-01T06:40:00Z'),timeZoneId:'Asia/Kolkata',zoneLabel:'IST',
    placeName:'New Delhi',sunrise:'2026-12-01T01:27:00Z',sunset:'2026-12-01T11:54:00Z',
    nextSunrise:'2026-12-02T01:28:00Z',moonPhase:'LAST_QUARTER'
  };
  const night={...base,now:Date.parse('2026-12-01T16:00:00Z')};
  const long={...base,placeName:'A very long selected location with multiple neighbourhood and district names'};
  const scenarios=[
    ['desktop-day',1440,900,460,base,1],
    ['desktop-night',1440,900,460,night,1],
    ['desktop-night-before-sunrise',1440,900,460,{...base,now:Date.parse('2026-12-01T00:15:00Z')},1],
    ['small-desktop-day',1025,768,420,base,1],
    ['tablet-day',768,1024,460,base,1],
    ['phone-day',390,844,350,base,1],
    ['phone-night',390,844,350,night,1],
    ['fold-long-location',280,653,240,long,1],
    ['fold-unavailable',280,653,240,null,1],
    ['phone-partial-data',390,844,350,{...base,sunrise:undefined},1],
    ['landscape-day',844,390,460,base,1],
    ['phone-200-percent-text',390,844,350,long,2],
    ['sunrise-boundary',390,844,350,{...base,now:Date.parse(base.sunrise)},1],
    ['sunset-boundary',390,844,350,{...base,now:Date.parse(base.sunset)},1],
  ];
  const executablePath=process.env.NANO_QA_CHROMIUM_PATH;
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  report.browser={version:browser.version(),source:executablePath?'runner-installed Chrome/Chromium':'Playwright headless shell'};
  for(const [name,width,height,measure,data,textScale] of scenarios){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
    const row={name,width,height,measure,textScale,failures:[]};
    report.cases.push(row);
    try {
      await page.route('**/*',route=>route.abort());
      await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+tokens+'</style><style>*{box-sizing:border-box}body{margin:0;background:var(--public-bg);font-family:var(--font-sans);color:var(--public-heading)}main{width:min(calc(100% - 32px),'+measure+'px);margin:24px auto;min-width:0}</style></head><body><main id="fixture"></main></body></html>',{waitUntil:'domcontentloaded'});
      await page.addScriptTag({content:bundle});
      await page.evaluate(snapshot=>window.mountClock(snapshot),data);
      await page.locator('.vl-clock-group').waitFor({state:'visible'});
      if(textScale>1) await page.evaluate(scale=>{
        const nodes=[...document.querySelectorAll('.vl-clock-readout *, .vl-clock-events dt, .vl-clock-events dd')].filter(el=>!el.closest('svg')&&el.tagName!=='svg');
        const sizes=nodes.map(el=>parseFloat(getComputedStyle(el).fontSize));
        nodes.forEach((el,i)=>{el.style.fontSize=sizes[i]*scale+'px'});
      },textScale);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
      const state=await page.locator('.vl-clock-group').evaluate(root=>{
        const failures=[];
        const r=el=>el.getBoundingClientRect();
        const readout=root.querySelector('.vl-clock-readout'), stage=root.querySelector('.vl-clock-stage'), arch=root.querySelector('.vl-clock-arch'), events=root.querySelector('.vl-clock-events'), countdown=root.querySelector('.vl-clock-countdown'), extra=root.querySelector('.vl-clock-extra'),safe=arch?.querySelector('.vl-clock-safe-zone');
        if(!readout||!stage||!arch||!events||!countdown||!extra||!safe)return {failures:['Missing clock layout']};
        const embedded=stage.classList.contains('is-embedded'), text=r(readout), zone=r(safe);
        const track=arch.querySelector('.vl-clock-track');
        const night=stage.classList.contains('is-night');
        if(!track||((getComputedStyle(track).strokeDasharray==='none')!==night))failures.push('Day/night track treatment is incorrect');
        if(night&&arch.querySelector('.vl-clock-progress'))failures.push('Night track incorrectly shows daylight progress');
        if(r(root).width>=320){
          const ar=r(arch),left=ar.left+ar.width*26/360,right=ar.left+ar.width*334/360;
          for(const row of [events,extra]){
            if(Math.abs(r(row.firstElementChild).left-left)>1.5||Math.abs(r(row.lastElementChild).right-right)>1.5)failures.push('Solar metrics are not aligned with arch endpoints');
          }
        }
        if(embedded){
          if(text.left<zone.left-1||text.right>zone.right+1||text.top<zone.top-1||text.bottom>zone.bottom+1)failures.push('Readout outside protected zone');
          const marker=arch.querySelector('.vl-clock-sun-marker');
          if(marker){const m=r(marker),x=(m.left+m.right)/2,y=(m.top+m.bottom)/2;if(Math.hypot(Math.max(text.left-x,x-text.right,0),Math.max(text.top-y,y-text.bottom,0))<Math.max(m.width,m.height)/2)failures.push('Sun intersects embedded readout');}
        }else if(text.top<r(arch).bottom-1)failures.push('Fallback readout overlaps arch');
        if(r(stage).bottom>r(events).top+1||r(events).bottom>r(extra).top+1)failures.push('Solar event rows overlap');
        for(const el of [root,stage,readout,events,extra,...root.querySelectorAll('time,dt,dd,.vl-clock-place,.vl-clock-countdown')])if(el.scrollWidth>el.clientWidth+2)failures.push('Horizontal overflow: '+el.className+' '+el.tagName);
        if(document.documentElement.scrollWidth>window.innerWidth+2)failures.push('Page horizontal overflow');
        const box=arch.getBBox(),view=arch.viewBox.baseVal;
        if(box.x<view.x-1||box.y<view.y-1||box.x+box.width>view.x+view.width+1||box.y+box.height>view.y+view.height+1)failures.push('Drawing outside SVG');
        if(arch.querySelector('text'))failures.push('Readout text inside SVG');
        return {failures,embedded,time:root.querySelector('.vl-clock-time').textContent,countdown:countdown.textContent,marker:!!arch.querySelector('.vl-clock-sun-marker'),moon:!!arch.querySelector('.vl-clock-night-symbol'),timeFont:parseFloat(getComputedStyle(root.querySelector('.vl-clock-time')).fontSize),renderWidth:r(root).width};
      });
      Object.assign(row,state);
      if(name.startsWith('desktop-')&&(!state.embedded||state.timeFont<53))row.failures.push('Desktop readout is not prominent inside arch');
      if((name.startsWith('fold-')||name==='phone-200-percent-text')&&state.embedded)row.failures.push('Narrow or enlarged text must use fallback');
      if(name.includes('night')||name==='sunset-boundary'){
        if(state.marker||!state.moon||!state.countdown.includes('until sunrise'))row.failures.push('Night state is incorrect');
      }else if(name==='fold-unavailable'||name==='phone-partial-data'){
        if(state.marker||state.moon)row.failures.push('Unreported solar position is shown');
      }else if(!state.marker||state.moon)row.failures.push('Day state is incorrect');
      if(name==='sunrise-boundary'&&!state.countdown.includes('until sunset'))row.failures.push('Sunrise countdown is incorrect');
      await page.locator('.vl-clock-group').screenshot({path:join(out,name+'.png'),animations:'disabled'});
    }catch(error){row.failures.push(String(error));}
    finally{await page.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n')}
  }
  assert.ok(report.cases.every(row=>!row.failures.length),JSON.stringify(report.cases.filter(row=>row.failures.length),null,2));
  console.log('Tall-arch Climate Clock component browser QA passed: '+report.cases.length+' scenarios.');
}finally{
  if(browser)await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  await rm(scratch,{recursive:true,force:true});
}
