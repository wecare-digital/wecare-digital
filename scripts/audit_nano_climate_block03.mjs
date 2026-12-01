#!/usr/bin/env node
/**
 * Block 03 browser acceptance on an immutable, locally served Next export.
 * All readings and Google map objects are test fixtures. No external requests,
 * credentials, provider charges or production mutations. Screenshots are
 * evidence of actual application layout, not of real Google tiles or imagery.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const requireQA = createRequire(process.env.NANO_QA_PACKAGE_JSON || import.meta.url);
const { chromium } = requireQA('playwright');
const { AxeBuilder } = requireQA('@axe-core/playwright');
const origin = 'http://127.0.0.1:4173';
const out = process.env.NANO_QA_OUTPUT || 'nano-block03-qa';
const profiles = [
  ['desktop',1440,900], ['wide',2560,1440], ['tablet',768,1024],
  ['phone',390,844], ['fold',280,653], ['landscape',844,390],
];
await mkdir(out,{recursive:true});
const report={mode:'immutable-export / synthetic readings and map SDK',revision:process.env.GITHUB_SHA || null,
  limitations:['No native Google tile or panorama verification.','No live measurement or provider coverage verification.','Automated accessibility checks do not certify manual accessibility.'],profiles:[]};
const browser=await chromium.launch({headless:true});
const save=async()=>writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,message,timeout=20000){
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await fn())return;await delay(100);}
  throw new Error(message);
}
const currentIcon='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><circle cx="36" cy="35" r="18" fill="#e6bd55"/><path d="M22 71a14 14 0 0 1 0-28 20 20 0 0 1 35-4 16 16 0 1 1 9 32Z" fill="#b9cfdb"/></svg>';
const civilDate=zone=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()).filter(p=>['year','month','day'].includes(p.type)).map(p=>[p.type,Number(p.value)]));
function city(body){
  if(Math.abs(body.latitude-12.9716)<.01)return {temp:31,low:27,high:34,zone:'Asia/Kolkata',delayDaily:true};
  if(Math.abs(body.latitude-51.5072)<.01)return {temp:8,low:4,high:11,zone:'Europe/London'};
  return {temp:23,low:18,high:25,zone:'Asia/Kolkata'};
}
function installMapFixture(){
  class Events {
    constructor(){this.listeners=new Map();}
    addListener(name,fn){
      if(!this.listeners.has(name))this.listeners.set(name,new Set());
      this.listeners.get(name).add(fn);
      return {remove:()=>this.listeners.get(name)?.delete(fn)};
    }
    emit(name,value){for(const f of this.listeners.get(name)||[])f(value);}
  }
  class ImageMapType{
    constructor(opts){this.opts=opts;}
    setOpacity(value){this.opts.opacity=value;}
  }
  class MapFixture extends Events {
    constructor(host,opts){
      super();this.opts=opts;this.overlays=[];
      this.overlayMapTypes={push:v=>this.overlays.push(v),getLength:()=>this.overlays.length,getAt:i=>this.overlays[i],removeAt:i=>this.overlays.splice(i,1)};
      this.panorama=new Events();
      this.panorama.visible=false;
      this.panorama.getVisible=()=>this.panorama.visible;
      this.panorama.setVisible=v=>{this.panorama.visible=v;button.textContent=v?'Exit fixture panorama':'Fixture Street View';this.panorama.emit('visible_changed');};
      const label=document.createElement('div');
      label.textContent='QA map fixture — no live tiles';
      label.style.cssText='position:absolute;inset:0;display:grid;place-items:center;background:#edf1eb;color:#1a3a2a;font:600 14px sans-serif;text-align:center;padding:12px';
      const button=document.createElement('button');
      button.type='button';button.textContent='Fixture Street View';
      button.style.cssText='position:absolute;right:8px;bottom:8px;min-height:44px;max-width:calc(100% - 16px);padding:4px 8px;background:white;color:#1a3a2a;border:1px solid #a8b7ac;border-radius:4px';
      button.addEventListener('click',()=>this.panorama.setVisible(!this.panorama.visible));
      host.append(label,button);
      this.getStreetView=()=>this.panorama;
      window.__nanoMapFixture=this;
      setTimeout(()=>this.emit('tilesloaded'),40);
    }
    setCenter(p){this.center=p;}
    setZoom(z){this.zoom=z;}
    fitBounds(){}
  }
  class Marker{setMap(){}setPosition(){}setTitle(){}}
  class Size{constructor(width,height){this.width=width;this.height=height;}}
  const maps={Map:MapFixture,Marker,Size,ImageMapType};
  maps.importLibrary=async()=>maps;
  window.google={maps};
}
try{
  for(const [name,width,height] of profiles){
    const result={name,width,height,status:'fail',checks:[],screenshots:[]};
    report.profiles.push(result);
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,serviceWorkers:'block',reducedMotion:'reduce'});
    let releaseDaily;
    const delayed=new Promise(resolve=>{releaseDaily=resolve;});
    let dailyRequested=false,dailyFinished=false,allowDubaiReadings=false;
    const page=await context.newPage();
    page.setDefaultTimeout(20000);
    const check=(condition,label)=>{assert.ok(condition,label);result.checks.push(label);};
    try{
      await context.addInitScript(installMapFixture);
      await context.route('**/*',async route=>{
        const req=route.request(),u=new URL(req.url());
        if(u.pathname.endsWith('/vayulok/environment')){
          const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'content-type','content-type':'application/json'};
          if(req.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
          if(req.method()!=='POST')return route.abort();
          const body=req.postDataJSON(),c=city(body),now=new Date().toISOString();
          let sample=null,status=200;
          if(body.regionCode==='AE'&&!allowDubaiReadings){
            return route.fulfill({status:503,headers,body:JSON.stringify({error:'fixture_unavailable'})});
          }
          if(body.operation==='air_current'){
            sample={dateTime:body.regionCode==='AE'?new Date(Date.now()-2*3600000).toISOString():now,regionCode:body.regionCode||'IN',indexes:[
              ...(body.regionCode==='IN'?[{code:'ind_cpcb',displayName:'India AQI',aqi:321,aqiDisplay:'321',category:'Very poor',color:{red:1},dominantPollutant:'pm25'}]:[]),
              {code:'uaqi',displayName:'Universal AQI',aqi:24,aqiDisplay:'24',category:'Low air quality',dominantPollutant:'pm25'}],
              pollutants:['pm25','pm10','no2','o3','so2','co'].map((code,i)=>({code,displayName:['PM2.5','PM10','NO2','O3','SO2','CO'][i],concentration:{value:[120,218,31,18,9,680][i],units:'MICROGRAMS_PER_CUBIC_METER'}}))};
          }else if(body.operation==='weather_current'){
            sample={currentTime:now,temperature:{degrees:c.temp},relativeHumidity:60,feelsLikeTemperature:{degrees:c.temp+1},
              weatherCondition:{description:{text:'Partly cloudy (fixture)'},iconBaseUri:origin+'/__nano-qa/weather'},
              currentConditionsHistory:{minTemperature:{degrees:c.low-1},maxTemperature:{degrees:c.high+1}},
              wind:{speed:{value:9,unit:'KILOMETERS_PER_HOUR'},direction:{degrees:90},gust:{value:13}},
              visibility:{distance:5},precipitation:{probability:{percent:10},qpf:{quantity:0}},uvIndex:4,airPressure:{meanSeaLevelMillibars:1015},cloudCover:35};
          }else if(body.operation==='weather_daily'){
            if(c.delayDaily){dailyRequested=true;await delayed;status=503;sample={error:'fixture_unavailable'};dailyFinished=true;}
            else sample={forecastDays:[{displayDate:civilDate(c.zone),minTemperature:{degrees:c.low},maxTemperature:{degrees:c.high}}]};
          }else if(body.operation==='weather_hourly')sample={forecastHours:[]};
          else if(body.operation==='air_forecast'||body.operation==='air_history')sample={hoursInfo:[]};
          else if(body.operation==='weather_history')sample={historyHours:[]};
          else if(body.operation==='weather_alerts')sample={weatherAlerts:[]};
          else return route.abort();
          await route.fulfill({status,headers,body:JSON.stringify(sample)}).catch(error=>{if(!context.pages().includes(page)||page.isClosed())return;throw error;});
          return;
        }
        if(u.origin!==origin||!['GET','HEAD','OPTIONS'].includes(req.method()))return route.abort();
        if(u.pathname==='/__nano-qa/weather.png')return route.fulfill({status:200,contentType:'image/svg+xml',body:currentIcon});
        return route.continue();
      });
      const response=await page.goto(origin+'/atmos/nano-climate/',{waitUntil:'domcontentloaded',timeout:45000});
      check(response?.ok(),'Built Nano Climate route returned success');
      const current=page.locator('.vl-live-current-slot');
      const map=page.getByRole('complementary',{name:'Location map',exact:true});
      const region=page.getByRole('region',{name:'Nano Climate conditions',exact:true});
      const air=region.getByRole('tab',{name:'Air',exact:true});
      const weather=region.getByRole('tab',{name:'Weather',exact:true});
      await region.getByRole('region',{name:'Selected climate location',exact:true}).scrollIntoViewIfNeeded();
      const number=current.locator('.vl-live-air-aqi-number');
      const range=current.locator('.vl-live-current-temp-range');
      const mapButton=map.getByRole('button',{name:'Map',exact:true});
      const pm=map.getByRole('button',{name:'PM2.5',exact:true});
      const opacity=map.getByRole('slider',{name:'Heatmap opacity',exact:true});
      const overlays=()=>page.evaluate(()=>window.__nanoMapFixture?.overlays.map(o=>({name:o.opts.name,opacity:o.opts.opacity,tile:o.opts.getTileUrl({x:0,y:0},0)}))||[]);
      async function reading(text){await until(async()=>await number.count()===1&&(await number.textContent()).trim()===text,'Reading not shown: '+text);}
      async function rangeText(label,low,high){
        await until(async()=>await range.count()===1&&(await range.textContent()).includes(label)&&(await range.textContent()).includes(low)&&(await range.textContent()).includes(high),'Incorrect range: '+label+' '+low+'–'+high);
      }
      async function screenshot(mode){
        for(const [part,locator] of [['readings',current],['map',map]]){
          const path=join(out,name+'-'+mode+'-'+part+'.png');
          await locator.screenshot({path,animations:'disabled',timeout:15000});
          result.screenshots.push(path);
        }
      }
      async function layout(mode){
        const problems=await current.evaluate((node,mode)=>{
          const problems=[];
          const grid=node.querySelector('.vl-live-current-grid'),map=node.parentElement.querySelector('.vl-live-side-map');
          if(!grid||!map)return ['Current or map panel absent'];
          for(const el of [node,grid,...grid.querySelectorAll('.vl-live-air-dial,.vl-live-air-dial-readout,.vl-live-air-pollutant-row,.vl-live-wx-grid-item,.vl-live-current-temp-track')]){
            if(el.scrollWidth>el.clientWidth+2)problems.push('Clipped '+el.className);
          }
          const a=node.getBoundingClientRect(),b=map.getBoundingClientRect();
          if(window.innerWidth>=1101&&Math.abs(a.width-b.width)>2)problems.push('Unbalanced desktop columns');
          if(window.innerWidth<1101&&a.bottom>b.top+2)problems.push('Mobile map precedes or overlaps current readings');
          if(mode==='air'){
            const marker=grid.querySelector('.vl-live-air-dial-marker'),readout=grid.querySelector('.vl-live-air-dial-readout');
            if(!marker||!readout)problems.push('Dial marker or readout absent');
            else{
              const m=marker.getBoundingClientRect(),r=readout.getBoundingClientRect(),x=(m.left+m.right)/2,y=(m.top+m.bottom)/2;
              if(Math.hypot(Math.max(r.left-x,x-r.right,0),Math.max(r.top-y,y-r.bottom,0))<Math.max(m.width,m.height)/2)problems.push('Marker intersects readout');
            }
          }
          if(mode==='weather'){
            const metrics=grid.querySelector('.vl-live-wx-grid');
            if(!metrics)problems.push('Atmospheric metrics absent');
            else if(node.clientWidth>300&&getComputedStyle(metrics).gridTemplateColumns.split(/\s+/).length!==2)problems.push('Expected two-column metric grid');
          }
          return problems;
        },mode);
        check(problems.length===0,mode+' layout: '+(problems.join('; ')||'no clipping or overlap'));
        const controls=await map.locator('.vl-live-map-layer-tabs').evaluate(node=>[...node.querySelectorAll('button')].every(b=>b.clientHeight>=44&&b.scrollWidth<=b.clientWidth+2&&b.getBoundingClientRect().right<=node.getBoundingClientRect().right+2));
        check(controls,mode+' map controls fit and meet 44px touch target');
      }
      async function accessibility(mode){
        const axe=await new AxeBuilder({page}).include('.vl-live-current-slot').include('.vl-live-map-layer-tabs').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
        const violations=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
        result[mode+'Accessibility']=violations;
        check(!violations.length,mode+' scoped axe: '+(violations.map(v=>v.id).join(', ')||'no automated violations'));
      }
      await reading('321');
      // Block 02 uses the public unified input unchanged; verify actual computed
      // styles and touch-target geometry before testing environmental panels.
      const search=region.locator('.vl-live-map-search');
      const location=region.getByRole('region',{name:'Selected climate location',exact:true});
      const header=location.locator('.vl-live-reading-header');
      const searchProblems=await search.evaluate(root=>{
        const issues=[],field=root.querySelector('[data-public-search-field="compact"]'),input=field?.querySelector('input[type="search"]'),mic=field?.querySelector('button.voice-search-mic');
        if(!field||!input||!mic)return ['Shared search field, input or microphone missing'];
        const style=getComputedStyle(input),r=input.getBoundingClientRect(),m=mic.getBoundingClientRect(),f=field.getBoundingClientRect();
        if(getComputedStyle(field).display!=='flex'||style.backgroundColor!=='rgba(0, 0, 0, 0)'||style.borderBottomColor!=='rgb(209, 244, 112)'||parseFloat(style.borderBottomWidth)!==2||parseFloat(style.minHeight)<46||parseFloat(style.borderTopWidth)!==0||parseFloat(style.borderLeftWidth)!==0||parseFloat(style.borderRightWidth)!==0)issues.push('Search does not match the unified compact underline');
        if(m.width<44||m.height<44||r.left<f.left-1||r.right>f.right+1||m.left<f.left-1||m.right>f.right+1||root.scrollWidth>root.clientWidth+2)issues.push('Search or microphone overflows or has a small touch target');
        if(Math.min(r.right,m.right)-Math.max(r.left,m.left)>1&&Math.min(r.bottom,m.bottom)-Math.max(r.top,m.top)>1)issues.push('Microphone overlaps editable input');
        return issues;
      });
      check(!searchProblems.length,'Block 02 shared search: '+(searchProblems.join('; ')||'unified input and mic fit'));
      const verifyLocation=async(mode)=>{
        const issues=await header.evaluate((root,mode)=>{
          const issues=[],title=root.querySelector('.nc-location-title'),name=title?.querySelector('strong'),link=title?.querySelector('.nc-location-share'),address=root.querySelector('.nc-location-detail'),tabs=root.querySelector('.vl-live-air-toggle'),buttons=[...root.querySelectorAll('.vl-live-air-toggle-btn')];
          if(!title||!name||!link||!tabs||buttons.length!==2)return ['Location title, share or mode controls missing'];
          const rect=el=>el.getBoundingClientRect(),r=rect(root),t=rect(title),l=rect(link),n=rect(name),b=rect(tabs);
          const overlap=(a,c)=>Math.min(a.right,c.right)-Math.max(a.left,c.left)>1&&Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top)>1;
          const fits=a=>a.left>=r.left-1&&a.right<=r.right+1;
          if(l.width<44||l.height<44||overlap(n,l)||!fits(l)||!fits(b)||overlap(rect(root.querySelector('.vl-live-air-context')),b))issues.push('Location title, share or mode controls overlap or overflow');
          if(address&&(rect(address).top<t.bottom-1||!fits(rect(address))))issues.push('Address is not on a separate full-width line');
          if(root.scrollWidth>root.clientWidth+2||title.scrollWidth>title.clientWidth+2)issues.push('Location row clips long text');
          for(const button of buttons){
            const q=rect(button),s=getComputedStyle(button),selected=button.id==='vl-live-'+mode+'-tab';
            if(Math.abs(q.width-44)>1||Math.abs(q.height-44)>1||!fits(q)||button.textContent.trim()||!button.getAttribute('aria-label')||!button.querySelector('svg')||parseFloat(s.borderTopWidth)!==0||button.getAttribute('aria-selected')!==String(selected)||button.tabIndex!==(selected?0:-1))issues.push('Mode target, icon or selected state is incorrect');
            if(selected?s.backgroundColor!=='rgb(209, 244, 112)':!['rgba(0, 0, 0, 0)','rgb(242, 249, 222)'].includes(s.backgroundColor))issues.push('Mode styling is not lime-active/transparent-inactive');
          }
          return issues;
        },mode);
        check(!issues.length,'Block 02 '+mode+' location: '+(issues.join('; ')||'name, address, link and mode fit'));
      };
      await verifyLocation('air');
      const searchPath=join(out,name+'-block02-search.png'),locationPath=join(out,name+'-block02-location.png');
      await search.screenshot({path:searchPath,animations:'disabled',timeout:15000});
      await header.screenshot({path:locationPath,animations:'disabled',timeout:15000});
      result.screenshots.push(searchPath,locationPath);
      await until(async()=>await pm.isEnabled(),'Map fixture failed to become ready');
      check(!/India AQI|Universal AQI|Local AQI|NAQI|UAQI/.test(await current.textContent()+' '+await map.textContent()),'Only the single unnamed Air score appears in Block 03');
      check((await mapButton.textContent()).trim()==='Map'&&await mapButton.getAttribute('aria-pressed')==='true','Visible Map label and standard map default');
      check(!(await overlays()).length&&!(await opacity.count()),'No default overlay or opacity slider');
      await layout('air');await screenshot('air');await accessibility('air');
      await pm.click();
      await until(async()=>(await overlays()).length===1,'PM2.5 layer did not attach');
      check((await overlays())[0].tile.includes('/PM25_INDIGO_PERSIAN/'),'PM2.5 provider tile product only (fixture URL, no request)');
      await opacity.focus();await opacity.press('Home');await opacity.press('ArrowRight');
      await until(async()=>Math.abs((await overlays())[0]?.opacity-.21)<.001,'Opacity was not forwarded to map layer');
      check(await opacity.getAttribute('aria-valuetext')==='21%','Keyboard opacity control and value agree');
      await map.getByRole('button',{name:'Fixture Street View',exact:true}).click();
      await until(async()=>!(await overlays()).length&&!(await opacity.count()),'Panorama did not detach overlay');
      check(await map.getByText('Street View',{exact:true}).isVisible(),'Panorama state shows no overlay controls (SDK fixture)');
      await map.getByRole('button',{name:'Exit fixture panorama',exact:true}).click();
      await until(async()=>(await overlays()).length===1,'Exiting panorama did not restore selected overlay');
      await mapButton.click();
      await until(async()=>!(await overlays()).length,'Base map did not detach overlay');
      await weather.click();await reading('23°');await rangeText("Today's forecast range",'18°C','25°C');
      check(await weather.getAttribute('aria-selected')==='true','Weather mode selected');
      await verifyLocation('weather');
      check(!(await map.getByRole('button',{name:'Precipitation',exact:true}).count()),'No unsupported precipitation in India');
      await layout('weather');await screenshot('weather');await accessibility('weather');
      await current.getByRole('button',{name:'Imperial units (Fahrenheit)',exact:true}).click();
      await reading('73.4°');await rangeText("Today's forecast range",'64.4°F','77°F');
      await current.getByRole('button',{name:'Metric units (Celsius)',exact:true}).click();
      await reading('23°');
      check(true,'Actual displayed temperature and endpoints convert between Celsius and Fahrenheit');
      if(name==='desktop'){
        const picker=region.getByRole('combobox',{name:'Search a city or place',exact:true});
        async function select(cityName){await picker.fill(cityName);await region.getByRole('option',{name:cityName,exact:true}).click();}
        await select('Bengaluru');await reading('31°');
        await until(()=>dailyRequested,'Delayed Bengaluru daily request did not start');
        await rangeText('Past 24 hours','26°C','35°C');
        releaseDaily();await until(()=>dailyFinished,'Failed daily fixture did not finish');
        await rangeText('Past 24 hours','26°C','35°C');
        check(true,'Delayed and failed new-location forecast cannot reuse Delhi range');
        await select('London');await reading('8°');await rangeText("Today's forecast range",'4°C','11°C');
        const precip=map.getByRole('button',{name:'Precipitation',exact:true});
        await precip.waitFor();check((await precip.textContent()).trim()==='Precipitation','Supported regional control has a visible name');
        await precip.click();await until(async()=>(await overlays()).length===1,'Precipitation overlay did not attach');
        check((await overlays())[0].tile.includes('EU_PRECIPITATION_CURRENT'),'European precipitation tile product only (fixture URL)');
        await weather.focus();await weather.press('Home');await reading('24');
        check((await current.locator('.vl-live-air-dial-ends').textContent()).includes('100')&&(await current.textContent()).includes('Higher is better'),'Alternate returned scale has its own bounds and direction without naming an index');
        check(await air.getAttribute('aria-selected')==='true','Keyboard mode change works');
        await pm.click();await until(async()=>(await overlays()).length===1,'Air overlay did not attach');
        await select('New Delhi');await reading('321');
        await until(async()=>!(await overlays()).length&&await mapButton.getAttribute('aria-pressed')==='true','New location did not reset Air overlay');
        check(true,'A new location always returns to the standard map');
        await select('Dubai');
        await current.getByText('Data unavailable.',{exact:true}).waitFor({state:'visible'});
        check(!(await current.locator('.vl-live-air-dial').count()),'Failed reading never renders a synthetic gauge');
        allowDubaiReadings=true;
        await current.getByRole('button',{name:'Try again',exact:true}).click();await reading('24');
        check(await current.locator('.vl-live-data-age.is-stale').count()>0,'A recovered but older provider reading is visibly marked stale');
      }
      result.status='pass';
    }catch(error){
      result.error=String(error.stack||error).slice(0,3000);
      try{await page.screenshot({path:join(out,name+'-failure.png'),fullPage:false,timeout:10000});}catch{/* retain original failure */}
    }finally{
      releaseDaily();await context.close();await save();
      console.log(JSON.stringify(result));
    }
  }
}finally{await browser.close();await save();}
if(report.profiles.some(p=>p.status!=='pass'))process.exitCode=1;
