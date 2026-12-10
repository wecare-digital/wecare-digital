// Provider-free, actual shared controls; executed by the required browser gate.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
// This fixture bundles shared controls outside Next. Any next/* import (for example
// Popover's Router.events) would otherwise pull Next's Node-only internals (fs, zlib)
// into a browser bundle. Replace them with inert browser stubs so new framework
// imports in shared controls never break this gate.
const nextStubs={name:'next-browser-stubs',setup(b){
 b.onResolve({filter:/^next(\/.*)?$/},args=>({path:args.path,namespace:'next-stub'}));
 b.onLoad({filter:/.*/,namespace:'next-stub'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
import React from 'react';
const events={on(){},off(){},emit(){}};
const router={events,pathname:'/',asPath:'/',query:{},route:'/',isReady:true,push:async()=>true,replace:async()=>true,prefetch:async()=>{},back(){},reload(){}};
export const useRouter=()=>router;
export const withRouter=C=>C;
export const useSearchParams=()=>new URLSearchParams();
export const usePathname=()=>'/';
const Passthrough=({children,href,...rest})=>href!==undefined?React.createElement('a',{href:typeof href==='string'?href:'/',...rest},children):(children??null);
export default Object.assign(Passthrough,router);
`}));
}};
export async function verifySharedV4Fields(browser){
 const {workspace:css}=require('./generate-global-css.cjs').compileGlobalStyles(process.cwd());
 const {outputFiles}=await build({stdin:{contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import Select from './src/components/ui/Select';
import DateField from './src/components/ui/DateField';
import TimeField from './src/components/ui/TimeField';
import ColorField from './src/components/ui/ColorField';
import FieldFeedbackFrame from './src/components/ui/FieldFeedback';
function Fixture(){
 const [choice,setChoice]=useState('a'),[date,setDate]=useState('2026-12-04'),[time,setTime]=useState('09:07'),[color,setColor]=useState('#d1f470'),[email,setEmail]=useState('bad@'),[invalid,setInvalid]=useState(true);
 return <div className="layout workspace-shell"><main className="workspace-main main-content"><form id="fixture" onSubmit={e=>e.preventDefault()} style={{display:'grid',gap:12,width:'100%',maxWidth:360}}>
 <div className="form-group"><label htmlFor="name">Name</label><input id="name" placeholder="Legacy hint"/></div>
 <div data-public-integrated-field=""><label htmlFor="first-name">First name</label><input id="first-name" placeholder="First name" data-public-neutral-placeholder=""/></div>
 <FieldFeedbackFrame state={invalid?'invalid':undefined} message={invalid?'Enter a complete email address.':undefined} id="email-error"><div data-public-integrated-field=""><label htmlFor="email">Email</label><input id="email" value={email} aria-invalid={invalid||undefined} aria-describedby={invalid?'email-error':undefined} onChange={e=>{setEmail(e.target.value);setInvalid(false)}}/></div></FieldFeedbackFrame>
 <Select name="filter" label="Filter" value={choice} onChange={setChoice} options={[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}]}/>
 <DateField name="date" label="Date" value={date} onChange={setDate}/>
 <TimeField name="time" label="Time" value={time} onChange={setTime}/>
 <ColorField label="Colour" value={color} onChange={setColor}/>
 </form></main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[nextStubs]});
 for(const device of [{width:1440,height:900},{width:390,height:844},{width:280,height:653,rtl:true}]){
  const ctx=await browser.newContext({viewport:{width:device.width,height:device.height},reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await ctx.route('**/*',r=>r.abort());
  try{
   await page.setContent('<!doctype html><html dir="'+(device.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>');
   await page.addStyleTag({content:css});
   await page.addStyleTag({content:'html,body{margin:0}.workspace-shell{display:block;width:100%;min-width:0}.workspace-shell .workspace-main{width:100%;min-width:0;max-width:none;box-sizing:border-box;margin:0;padding:8px;overflow:visible;height:auto}'});
   await page.addScriptTag({content:outputFiles[0].text});
   const name=page.getByLabel('Name',{exact:true});await name.waitFor();
   const inspect=el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {border:s.borderTopWidth+' '+s.borderBottomWidth,shadow:s.boxShadow,outline:s.outlineStyle,width:r.width,left:r.left,right:r.right}};
   assert.equal(await name.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'0');
   const neutral=page.getByLabel('First name',{exact:true});
   assert.equal(await neutral.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'1');
   assert.equal(await neutral.evaluate(el=>getComputedStyle(el,'::placeholder').color),'rgb(82, 99, 90)');
   const tab=await neutral.evaluate(el=>{const r=el.parentElement.getBoundingClientRect(),l=el.parentElement.firstElementChild.getBoundingClientRect(),style=getComputedStyle(el.parentElement.firstElementChild);return {top:l.top-r.top,start:el.matches(':dir(rtl)')?r.right-l.right:l.left-r.left,padding:style.paddingBlockStart};});
   assert.ok(Math.abs(tab.top)<=1&&Math.abs(tab.start)<=1,'Connected native label');assert.equal(tab.padding,'2px');
   assert.equal(await name.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgb(243, 249, 224)');
   const filter=page.getByRole('combobox',{name:'Filter',exact:true});
   assert.equal(await filter.locator('.public-lime-arrow').evaluate(el=>getComputedStyle(el).borderRadius),'50%');
   assert.equal(await filter.locator('.public-lime-arrow').evaluate(el=>getComputedStyle(el).width),'32px');
   assert.equal(await filter.evaluate(el=>getComputedStyle(el.closest('[data-shared-field]')).backgroundColor),'rgb(243, 249, 224)');
   const skin=await filter.evaluate(inspect);assert.equal(skin.border,'0px 0px');assert.equal(skin.shadow,'none');assert.ok(skin.left>=0&&skin.right<=device.width+1);
   await filter.focus();
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ui-select-trigger').closest('[data-shared-field]')).backgroundColor==='rgb(235, 245, 210)');
   assert.equal((await filter.evaluate(inspect)).outline,'none');
   await filter.click();await page.getByRole('option',{name:'Beta',exact:true}).click();
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('filter')),'b');
   // The accessible name toggles show/hide details, so hold the button by its stable hook.
   await page.getByRole('button',{name:'Correction required — show details'}).waitFor();
   const info=page.locator('button[data-field-feedback-icon]');
   assert.equal(await info.locator('[data-field-feedback-glyph]').evaluate(el=>getComputedStyle(el).borderRadius),'50%');
   await info.click();await page.locator('[data-field-feedback-detail]').waitFor({state:'visible'});assert.equal(await info.getAttribute('aria-label'),'Correction required — hide details');await info.press('Escape');
   await page.locator('[data-field-feedback-detail]').waitFor({state:'hidden'});
   await page.getByLabel('Email',{exact:true}).fill('name@example.com');await info.waitFor({state:'detached'});
   const date=page.getByLabel('Date',{exact:true});assert.equal(await date.getAttribute('placeholder'),'DD/MM/YYYY');
   assert.equal(await page.getByRole('button',{name:'Choose date'}).evaluate(el=>getComputedStyle(el).paddingInlineStart),'6px');
   await date.fill('06/12/2026');await date.press('Enter');
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('date')),'2026-12-06');
   await page.emulateMedia({forcedColors:'active'});await name.focus();await page.keyboard.press('Tab');await page.keyboard.press('Tab');
   await filter.focus();assert.equal(await filter.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
   assert.deepEqual(errors,[]);
   console.log('SHARED_V4_FIELDS_PASS',device.width,device.rtl?'rtl':'ltr');
  }finally{await ctx.close()}
 }
}
