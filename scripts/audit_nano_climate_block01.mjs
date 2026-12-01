#!/usr/bin/env node
/**
 * Render the actual Clock component and its inline stylesheet in an isolated
 * browser, with deterministic synthetic snapshots and the site's token file.
 * This is component-layout evidence, not a hydrated Next page or live data.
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
const report={revision:process.env.GITHUB_SHA || null,scope:'actual component markup and CSS with synthetic data; isolated browser',limitations:['No full Next page, hydration, live API, or actual site webfont verification.'],cases:[]};
let browser;
try {
  const outfile=join(scratch,'fixture.cjs');
  await build({
    stdin:{resolveDir:cwd,loader:'tsx',contents:`
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import Clock from './src/components/VayuLokClimateClock';
      export function render(data) { return renderToStaticMarkup(React.createElement(Clock,{data})); }
    `},
    outfile,bundle:true,platform:'node',format:'cjs',
    external:['react','react-dom/server'],logLevel:'warning'
  });
  const {render}=createRequire(import.meta.url)(outfile);
  const tokens=await readFile(join(cwd,'src/styles/tokens.css'),'utf8');
  const base={
    now:Date.parse('2026-12-01T06:40:00Z'),timeZoneId:'Asia/Kolkata',zoneLabel:'IST',
    placeName:'New Delhi',sunrise:'2026-12-01T01:27:00Z',sunset:'2026-12-01T11:54:00Z',
    nextSunrise:'2026-12-02T01:28:00Z',moonPhase:'LAST_QUARTER'
  };
  const night={...base,now:Date.parse('2026-12-01T16:00:00Z')};
  const long={...base,placeName:'A very long selected location with multiple neighbourhood and district names'};
  const scenarios=[
    ['desktop-day',1440,900,520,base,1],
    ['desktop-night',1440,900,520,night,1],
    ['small-desktop-day',1025,768,420,base,1],
    ['tablet-day',768,1024,520,base,1],
    ['phone-day',390,844,350,base,1],
    ['phone-night',390,844,350,night,1],
    ['fold-long-location',280,653,240,long,1],
    ['fold-unavailable',280,653,240,null,1],
    ['phone-partial-data',390,844,350,{...base,sunrise:undefined},1],
    ['landscape-day',844,390,520,base,1],
    ['phone-200-percent-text',390,844,350,long,2],
    ['sunrise-boundary',390,844,350,{...base,now:Date.parse(base.sunrise)},1],
    ['sunset-boundary',390,844,350,{...base,now:Date.parse(base.sunset)},1],
  ];
  browser=await chromium.launch({headless:true});
  for(const [name,width,height,measure,data,textScale] of scenarios){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
    const row={name,width,height,measure,textScale,failures:[]};
    report.cases.push(row);
    try {
      await page.route('**/*',route=>route.abort());
      await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+tokens+'</style><style>*{box-sizing:border-box}body{margin:0;background:var(--public-bg);font-family:var(--font-sans);color:var(--public-heading)}main{width:min(calc(100% - 32px),'+measure+'px);margin:24px auto;min-width:0}</style></head><body><main>'+render(data)+'</main></body></html>',{waitUntil:'domcontentloaded'});
      if(textScale>1) await page.evaluate(scale=>{
        const nodes=[...document.querySelectorAll('.vl-clock-readout *, .vl-clock-horizon-heading *, .vl-clock-events dt, .vl-clock-events dd, .vl-clock-countdown-line > *')].filter(el=>!el.closest('svg')&&el.tagName!=='svg');
        const sizes=nodes.map(el=>parseFloat(getComputedStyle(el).fontSize));
        nodes.forEach((el,i)=>{el.style.fontSize=sizes[i]*scale+'px'});
      },textScale);
      await page.locator('.vl-clock-group').waitFor({state:'visible'});
      const state=await page.locator('.vl-clock-group').evaluate(root=>{
        const failures=[];
        const r=el=>el.getBoundingClientRect();
        const readout=root.querySelector('.vl-clock-readout'), horizon=root.querySelector('.vl-clock-horizon'), arch=root.querySelector('.vl-clock-arch'), events=root.querySelector('.vl-clock-events'), countdown=root.querySelector('.vl-clock-countdown-line'), extra=root.querySelector('.vl-clock-extra');
        if(!readout||!horizon||!arch||!events||!countdown||!extra)return {failures:['Missing clock layout']};
        for(const [left,right] of [[readout,horizon],[arch,events],[events,countdown],[countdown,extra]])if(r(left).bottom>r(right).top+1)failures.push('Normal-flow rows overlap: '+left.className+' / '+right.className);
        for(const el of [root,readout,horizon,events,countdown,extra,...root.querySelectorAll('time,dt,dd,.vl-clock-location-line,.vl-clock-state,.vl-clock-place')])if(el.scrollWidth>el.clientWidth+2)failures.push('Horizontal overflow: '+el.className+' '+el.tagName);
        if(document.documentElement.scrollWidth>window.innerWidth+2)failures.push('Page horizontal overflow');
        const box=arch.getBBox(),view=arch.viewBox.baseVal;
        if(box.x<view.x-1||box.y<view.y-1||box.x+box.width>view.x+view.width+1||box.y+box.height>view.y+view.height+1)failures.push('Drawing outside SVG');
        if(arch.querySelector('text'))failures.push('Readout text inside SVG');
        return {failures,time:root.querySelector('.vl-clock-time').textContent,state:root.querySelector('.vl-clock-state').textContent,elapsed:root.querySelector('.vl-clock-elapsed')?.textContent||null,countdown:root.querySelector('.vl-clock-countdown').textContent,marker:!!arch.querySelector('.vl-clock-sun-marker'),moon:!!root.querySelector('.vl-clock-night-symbol'),timeFont:parseFloat(getComputedStyle(root.querySelector('.vl-clock-time')).fontSize),renderWidth:r(root).width};
      });
      Object.assign(row,state);
      if(name==='desktop-day'&&state.timeFont<60)row.failures.push('Desktop clock did not achieve prominent typography');
      if(name.includes('night')||name==='sunset-boundary'){
        if(state.marker||!state.moon||!state.state.includes('Nighttime')||!state.countdown.includes('until sunrise'))row.failures.push('Night state is incorrect');
      }else if(name==='fold-unavailable'||name==='phone-partial-data'){
        if(state.marker||state.moon||state.elapsed!==null)row.failures.push('Unreported solar path or state is shown');
      }else if(!state.marker||state.moon||!state.state.includes('Daylight'))row.failures.push('Day state is incorrect');
      if(name==='sunrise-boundary'&&!state.countdown.includes('until sunset'))row.failures.push('Sunrise countdown is incorrect');
      await page.locator('.vl-clock-group').screenshot({path:join(out,name+'.png'),animations:'disabled'});
    }catch(error){row.failures.push(String(error));}
    finally{await page.close();await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n')}
  }
  assert.ok(report.cases.every(row=>!row.failures.length),JSON.stringify(report.cases.filter(row=>row.failures.length),null,2));
  console.log('Horizon Clock component browser QA passed: '+report.cases.length+' scenarios.');
}finally{
  if(browser)await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  await rm(scratch,{recursive:true,force:true});
}
