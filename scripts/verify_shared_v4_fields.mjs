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
import Switch from './src/components/ui/Switch';
import WorkspaceSearchField from './src/components/ui/WorkspaceSearchField';
import Checkbox from './src/components/ui/Checkbox';
import Tabs from './src/components/ui/Tabs';
window.__sharedFieldFixture={submitted:[],forbiddenChanges:0};
function TabExample({variant}){
 const [tab,setTab]=useState('overview');
 return <Tabs variant={variant} ariaLabel={variant+' sections'} items={[{id:'overview',label:'Overview'},{id:'orders',label:'Orders'},{id:'activity',label:'Activity'}]} activeTab={tab} onChange={setTab}/>;
}
function Fixture(){
 const [choice,setChoice]=useState('a'),[publicChoice,setPublicChoice]=useState('a'),[date,setDate]=useState('2026-12-04'),[time,setTime]=useState('09:07'),[color,setColor]=useState('#d1f470'),[email,setEmail]=useState('bad@'),[invalid,setInvalid]=useState(true),[checked,setChecked]=useState(false),[query,setQuery]=useState('');
 const ws=window.__sharedFixtureShell==='ws';
 return <div className={ws?'ws-shell':'layout workspace-shell'}><main className={ws?'ws-main':'workspace-main main-content'}><form id="fixture" onSubmit={e=>e.preventDefault()} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr)',gap:12,width:'100%',maxWidth:360}}>
 <div className="form-group"><label htmlFor="name">Name</label><input id="name" placeholder="Legacy hint"/></div>
 <div data-public-integrated-field=""><label htmlFor="first-name">First name</label><input id="first-name" placeholder="First name" data-public-neutral-placeholder=""/></div>
 <FieldFeedbackFrame state={invalid?'invalid':undefined} message={invalid?'Enter a complete email address.':undefined} id="email-error"><div data-public-integrated-field=""><label htmlFor="email">Email</label><input id="email" value={email} aria-invalid={invalid||undefined} aria-describedby={invalid?'email-error':undefined} onChange={e=>{setEmail(e.target.value);setInvalid(false)}}/></div></FieldFeedbackFrame>
 <Select name="filter" label="Filter" value={choice} onChange={setChoice} options={[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}]}/>
 <Select name="searchableFilter" label="Searchable filter" menuClassName="public-checkout-select" value={publicChoice} onChange={setPublicChoice} options={[{value:'a',label:'Alpha'},{value:'b',label:'Beta'}]}/>
 <DateField name="date" label="Date" value={date} onChange={setDate}/>
 <TimeField name="time" label="Time" value={time} onChange={setTime}/>
 <ColorField name="colour" label="Colour" value={color} onChange={setColor}/>
 <Switch checked={checked} onChange={setChecked}>Map layer</Switch>
 <Switch appearance="workspace" checked={checked} onChange={setChecked}>History</Switch>
 <Switch checked={false} disabled onChange={()=>window.__sharedFieldFixture.forbiddenChanges++}>Unavailable layer</Switch>
 <WorkspaceSearchField label="Search records" value={query} onChange={setQuery} name="query" inputMode="search" maxLength={12} aria-describedby="search-help" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();window.__sharedFieldFixture.submitted.push(e.currentTarget.value);}}}/>
 <span id="search-help">Search the synthetic records.</span>
 <WorkspaceSearchField label="Read only records" value="fixed" onChange={()=>window.__sharedFieldFixture.forbiddenChanges++} readOnly/>
 <WorkspaceSearchField label="Unavailable records" value="blocked" onChange={()=>window.__sharedFieldFixture.forbiddenChanges++} disabled/>
 <div><label htmlFor="native-value">Native value</label><input id="native-value" name="nativeValue" defaultValue="Native text"/></div>
 <div><label htmlFor="native-note">Native note</label><textarea id="native-note" name="nativeNote" maxLength={100} defaultValue="Native multiline text"/></div>
 <div><label htmlFor="native-invalid">Native invalid</label><input id="native-invalid" aria-invalid="true" aria-describedby="native-error" defaultValue="invalid"/><span id="native-error">Correct the sample value.</span></div>
 <label data-public-integrated-field=""><span>Read only native</span><input data-public-ui="" name="readOnlyNative" readOnly value="Protected value"/></label>
 <fieldset disabled><legend>Disabled preview</legend>
 <label data-public-integrated-field=""><span>Disabled native</span><input data-public-ui="" name="disabledNative" required defaultValue="Protected preview"/></label>
 <label data-public-integrated-field=""><span>Disabled note</span><textarea data-public-ui="" name="disabledNote" defaultValue="Protected note"/></label>
 <label data-public-integrated-field=""><span>Disabled choice</span><select name="disabledChoice" defaultValue="a"><option value="a">Alpha</option></select></label>
 <label><Checkbox name="disabledConsent" required/>Disabled consent</label>
 </fieldset>
 <input type="hidden" name="hiddenRecord" value="synthetic-record"/>
 <TabExample variant="main"/>
 <TabExample variant="sub"/>
 </form></main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[nextStubs]});
 for(const device of ['workspace','ws'].flatMap(shell=>[{width:1440,height:900},{width:390,height:844},{width:280,height:653,rtl:true}].map(size=>({...size,shell})))){
  const ctx=await browser.newContext({viewport:{width:device.width,height:device.height},reducedMotion:'reduce',serviceWorkers:'block'});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await ctx.route('**/*',r=>r.abort());
  try{
   await page.setContent('<!doctype html><html dir="'+(device.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>');
   await page.addStyleTag({content:css});
   await page.addStyleTag({content:'html,body{margin:0}.workspace-shell,.ws-shell{display:block;width:100%;min-width:0}.workspace-shell .workspace-main,.ws-shell .ws-main{width:100%;min-width:0;max-width:none;box-sizing:border-box;margin:0;padding:8px;overflow:visible;height:auto}'});
   await page.evaluate(shell=>window.__sharedFixtureShell=shell,device.shell);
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
   const skin=await filter.evaluate(inspect);assert.equal(skin.border,'0px 0px');assert.equal(skin.shadow,'none');
   assert.ok(skin.left>=0&&skin.right<=device.width+1,JSON.stringify({device,skin,overflow:await page.locator('#fixture > *').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {tag:el.tagName,text:el.textContent?.slice(0,70),left:r.left,right:r.right,minWidth:getComputedStyle(el).minWidth};}).filter(r=>r.left<0||r.right>innerWidth))}));
   await filter.focus();
   await page.waitForFunction(()=>getComputedStyle(document.querySelector('.ui-select-trigger').closest('[data-shared-field]')).backgroundColor==='rgb(235, 245, 210)');
   assert.equal((await filter.evaluate(inspect)).outline,'none');
   // Record the first visible animation frame, before a late passive positioning
   // effect can hide an opening-frame scope or placement defect from this check.
   const armPopoverFirstFrame=async()=>page.evaluate(()=>{
    window.__sharedFieldFixture.firstPopoverFrame=null;
    const inspectFrame=()=>{
     const popup=document.querySelector('[data-ui-popover]');
     if(!popup?.isConnected){requestAnimationFrame(inspectFrame);return;}
     const r=popup.getBoundingClientRect(),s=getComputedStyle(popup);
     if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)===0||!r.width||!r.height){requestAnimationFrame(inspectFrame);return;}
     window.__sharedFieldFixture.firstPopoverFrame={workspace:popup.getAttribute('data-workspace-popover'),left:r.left,right:r.right,top:r.top,bottom:r.bottom,inlineTop:popup.style.top,inlineLeft:popup.style.left,transitionProperty:s.transitionProperty,transitionDuration:s.transitionDuration};
    };
    const observer=new MutationObserver(()=>{
     if(!document.querySelector('[data-ui-popover]'))return;
     observer.disconnect();requestAnimationFrame(inspectFrame);
    });
    observer.observe(document.body,{childList:true,subtree:true});
   });
   const assertStaffPopover=async()=>{
    const popup=page.locator('[data-ui-popover]');await popup.waitFor();
    assert.equal(await popup.getAttribute('data-workspace-popover'),device.shell,'CSS-owned staff trigger retains its staff portal');
    await page.waitForFunction(()=>window.__sharedFieldFixture.firstPopoverFrame!==null,undefined,{timeout:3000});
    const firstFrame=await page.evaluate(()=>window.__sharedFieldFixture.firstPopoverFrame);
    assert.equal(firstFrame.workspace,device.shell,'Staff popup owns its shell on its first visible frame');
    assert.ok(firstFrame.left>=7&&firstFrame.right<=device.width-7&&firstFrame.top>=7&&firstFrame.bottom<=device.height-7,'Staff popup is positioned within the viewport on its first visible frame: '+JSON.stringify(firstFrame));
    // Popover measures once on mount and again on the next animation frame.
    await page.waitForFunction(()=>{const el=document.querySelector('[data-ui-popover]');if(!el)return false;const r=el.getBoundingClientRect();return r.left>=7&&r.right<=innerWidth-7&&r.top>=7&&r.bottom<=innerHeight-7;},undefined,{timeout:3000});
    const bounds=await popup.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};});
    assert.ok(bounds.left>=7&&bounds.right<=device.width-7&&bounds.top>=7&&bounds.bottom<=device.height-7,JSON.stringify(bounds));
    return popup;
   };
   await armPopoverFirstFrame();await filter.click();await assertStaffPopover();await page.getByRole('option',{name:'Beta',exact:true}).click();
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('filter')),'b');
   const searchableFilter=page.getByRole('combobox',{name:'Searchable filter',exact:true});
   await searchableFilter.click();const publicPopup=page.locator('[data-ui-popover].public-checkout-select');await publicPopup.waitFor({state:'visible'});
   const pickerSearch=publicPopup.getByRole('combobox',{name:'Search searchable filter',exact:true});
   const pickerFrame=publicPopup.locator('[data-public-picker-search]');
   assert.equal(await pickerFrame.locator(':scope > [data-public-field-label-row]').count(),1,'Public Select search keeps its connected label');
   const assertPickerRadii=async state=>assert.deepEqual(await pickerSearch.evaluate(el=>({frame:getComputedStyle(el.closest('[data-public-picker-search]')).borderRadius,input:getComputedStyle(el).borderRadius})),{frame:'13px',input:'10px'},'Public Select search geometry: '+state);
   await assertPickerRadii('empty');
   await pickerSearch.fill('Beta');assert.equal(await publicPopup.getByRole('option').count(),1);await assertPickerRadii('filtered');
   await publicPopup.getByRole('button',{name:'Clear search',exact:true}).click();
   assert.equal(await pickerSearch.inputValue(),'');await assertPickerRadii('cleared');
   await pickerSearch.fill('Beta');await pickerSearch.press('Enter');
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('searchableFilter')),'b');
   assert.ok(await searchableFilter.evaluate(el=>el===document.activeElement),'Search selection restores trigger focus');
   // The accessible name toggles show/hide details, so hold the button by its stable hook.
   await page.getByRole('button',{name:'Correction required — show details'}).waitFor();
   const info=page.locator('button[data-field-feedback-icon]');
   assert.equal(await info.locator('[data-field-feedback-glyph]').evaluate(el=>getComputedStyle(el).borderRadius),'50%');
   const feedbackTarget=await info.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {width:r.width,height:r.height,border:s.borderWidth,padding:s.padding};});
   assert.deepEqual(feedbackTarget,{width:44,height:44,border:'0px',padding:'0px'},'Legacy Workspace button rules cannot repaint the field accessory');
   await info.click();await page.locator('[data-field-feedback-detail]').waitFor({state:'visible'});assert.equal(await info.getAttribute('aria-label'),'Correction required — hide details');await info.press('Escape');
   await page.locator('[data-field-feedback-detail]').waitFor({state:'hidden'});
   await page.getByLabel('Email',{exact:true}).fill('name@example.com');await info.waitFor({state:'detached'});
   const date=page.getByLabel('Date',{exact:true});assert.equal(await date.getAttribute('placeholder'),'DD/MM/YYYY');
   const dateTrigger=page.getByRole('button',{name:'Choose date'});
   const dateGeometry=await dateTrigger.evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return {width:r.width,height:r.height,padding:s.paddingInlineStart,radius:s.borderRadius,border:s.borderWidth,clip:s.backgroundClip};});
   assert.deepEqual(dateGeometry,{width:44,height:44,padding:'6px',radius:'50%',border:'0px',clip:'content-box'},'Date accessory keeps its 32px disc in a 44px target');
   await date.fill('06/12/2026');await date.press('Enter');
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('date')),'2026-12-06');
   await armPopoverFirstFrame();await dateTrigger.click();const datePopup=await assertStaffPopover();await page.keyboard.press('Escape');await datePopup.waitFor({state:'hidden'});
   assert.ok(await dateTrigger.evaluate(el=>el===document.activeElement),'Calendar restores trigger focus');
   const colour=page.getByRole('button',{name:'Colour',exact:true});
   assert.equal((await colour.evaluate(inspect)).border,'0px 0px');
   assert.equal(await colour.locator('.shared-color-arrow').evaluate(el=>getComputedStyle(el).width),'32px');
   await armPopoverFirstFrame();await colour.click();const colourPopup=await assertStaffPopover();
   const hex=page.getByRole('textbox',{name:'Hex',exact:true});
   await hex.fill('#123456');await hex.press('Enter');
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('colour')),'#123456','Colour hex remains a controlled string');
   await page.keyboard.press('Escape');await colourPopup.waitFor({state:'hidden'});
   assert.ok(await colour.evaluate(el=>el===document.activeElement),'Colour panel restores trigger focus');
   for(const label of ['Map layer','History']){
    const control=page.getByRole('switch',{name:label,exact:true});
    assert.equal(await control.evaluate(el=>getComputedStyle(el).borderWidth),'0px','Shared switch excludes legacy Workspace button chrome');
    const track=control.locator('[class$="-track"]');
    const geometry=await track.evaluate(el=>{const r=el.getBoundingClientRect(),t=el.firstElementChild.getBoundingClientRect();return {width:r.width,height:r.height,thumbWidth:t.width,thumbHeight:t.height};});
    assert.deepEqual(geometry,{width:50,height:28,thumbWidth:22,thumbHeight:22});
    const before=await control.getAttribute('aria-checked');await control.focus();await control.press('Space');
    assert.notEqual(await control.getAttribute('aria-checked'),before,'Keyboard toggles the controlled switch');
   }
   assert.equal(await page.getByRole('switch',{name:'Unavailable layer'}).isDisabled(),true);
   const search=page.getByRole('searchbox',{name:'Search records',exact:true});
   assert.equal(await search.getAttribute('inputmode'),'search');assert.equal(await search.getAttribute('maxlength'),'12');
   assert.equal(await search.getAttribute('aria-describedby'),'search-help');
   await search.fill('synthetic');await search.press('Enter');
   assert.deepEqual(await page.evaluate(()=>window.__sharedFieldFixture.submitted),['synthetic'],'Search forwards the owner Enter handler');
   assert.equal(await page.locator('#fixture').evaluate(el=>new FormData(el).get('query')),'synthetic');
   await search.locator('xpath=..').getByRole('button',{name:'Clear search'}).click();
   assert.equal(await search.inputValue(),'');assert.ok(await search.evaluate(el=>el===document.activeElement),'Clear restores native search focus');
   const readonly=page.getByRole('searchbox',{name:'Read only records'}),disabled=page.getByRole('searchbox',{name:'Unavailable records'});
   assert.equal(await readonly.getAttribute('readonly'),'');assert.equal(await disabled.isDisabled(),true);
   assert.equal(await readonly.locator('xpath=..').getByRole('button').count(),0,'Read-only search cannot be cleared');
   assert.equal(await disabled.locator('xpath=..').getByRole('button').count(),0,'Disabled search has no active accessories');
   await readonly.focus();await readonly.press('x');assert.equal(await readonly.inputValue(),'fixed');
   assert.equal(await page.evaluate(()=>window.__sharedFieldFixture.forbiddenChanges),0);
   const native=page.getByRole('textbox',{name:'Native value',exact:true});
   const nativeSkin=el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {width:r.width,height:r.height,border:s.borderWidth,color:s.borderColor,style:s.borderStyle,radius:s.borderRadius,background:s.backgroundColor,font:s.fontSize,mark:s.backgroundSize,outline:s.outlineStyle};};
   const nativeRest=await native.evaluate(nativeSkin);
   assert.equal(nativeRest.radius,'13px');assert.equal(nativeRest.border,'2px');assert.ok(nativeRest.height>=44);
   assert.equal(nativeRest.background,'rgb(243, 249, 224)');
   assert.equal(nativeRest.font,await search.evaluate(el=>getComputedStyle(el).fontSize),'Native and search typography agree');
   assert.equal(nativeRest.font,device.width===1440?'20px':'18px','Shared text keeps desktop and mobile sizing');
   await native.focus();const nativeFocused=await native.evaluate(nativeSkin);
   assert.equal(nativeFocused.background,'rgb(235, 245, 210)');assert.equal(nativeFocused.color,'rgb(209, 244, 112)');
   assert.equal(nativeFocused.mark,'24px 2px');assert.equal(nativeFocused.outline,'none');
   assert.equal(nativeFocused.width,nativeRest.width);assert.equal(nativeFocused.height,nativeRest.height);
   const nativeNote=page.getByRole('textbox',{name:'Native note',exact:true});
   assert.ok(await nativeNote.evaluate(el=>el.getBoundingClientRect().height>=116));
   assert.equal(await nativeNote.evaluate(el=>getComputedStyle(el).resize),'vertical');
   const nativeInvalid=page.getByRole('textbox',{name:'Native invalid',exact:true});
   assert.equal((await nativeInvalid.evaluate(nativeSkin)).style,'dashed','Unframed invalid field has a non-colour cue');
   await nativeInvalid.focus();assert.equal((await nativeInvalid.evaluate(nativeSkin)).color,'rgb(209, 244, 112)');
   const locked=page.getByRole('textbox',{name:'Read only native',exact:true});
   await locked.focus();await locked.press('x');assert.equal(await locked.inputValue(),'Protected value');
   assert.equal(await locked.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgb(232, 238, 215)','Read-only fields retain their protected surface');
   for(const [role,label] of [['textbox','Disabled native'],['textbox','Disabled note'],['combobox','Disabled choice'],['checkbox','Disabled consent']]){
    const field=page.getByRole(role,{name:label,exact:true});assert.equal(await field.isDisabled(),true,label+' inherits its fieldset');
    assert.equal(await field.evaluate(el=>el.willValidate),false,label+' is excluded from native validation');
   }
   const integratedTextarea=page.getByRole('textbox',{name:'Disabled note',exact:true});
   assert.deepEqual(await integratedTextarea.evaluate(el=>{const s=getComputedStyle(el);return {minimum:s.minBlockSize,padding:s.paddingBlockStart,resize:s.resize};}),{minimum:'116px',padding:'10px',resize:'vertical'},'Integrated textarea preserves multiline geometry inside its label frame');
   const formData=await page.locator('#fixture').evaluate(el=>Object.fromEntries(new FormData(el)));
   assert.equal(formData.readOnlyNative,'Protected value');assert.equal(formData.hiddenRecord,'synthetic-record');
   for(const key of ['disabledNative','disabledNote','disabledChoice','disabledConsent'])assert.equal(Object.hasOwn(formData,key),false,'Disabled preview never submits '+key);
   assert.equal(await page.locator('input[name="hiddenRecord"]').evaluate(el=>getComputedStyle(el).display),'none','Hidden values stay hidden');
   const escaped=await page.locator('#fixture input,#fixture textarea,#fixture select,#fixture button').evaluateAll(nodes=>nodes.filter(el=>el.getClientRects().length).map(el=>{const r=el.getBoundingClientRect();return {tag:el.tagName,name:el.getAttribute('name'),left:r.left,right:r.right};}).filter(r=>r.left<0||r.right>innerWidth+1));
   assert.deepEqual(escaped,[],'Native fields and inherited-disabled preview remain within the viewport');
   // Exercise the real shared Tabs inside each staff shell. Legacy active-button
   // rules must not change segment geometry when pointer or keyboard selection moves.
   for(const variant of ['main','sub']){
    const list=page.getByRole('tablist',{name:variant+' sections',exact:true});
    const assertTabs=async selected=>{
     // Selection changes retain the existing colour transition; assert its settled fill.
     await page.waitForFunction(({variant,selected})=>{
      const tab=document.querySelector('[role="tablist"][aria-label="'+variant+' sections"] [aria-selected="true"]');
      return tab?.textContent===selected&&getComputedStyle(tab).backgroundColor==='rgb(209, 244, 112)';
     },{variant,selected},{timeout:3000});
     const skin=await list.evaluate(el=>{
      const corners=node=>{const s=getComputedStyle(node);return [s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomRightRadius,s.borderBottomLeftRadius];};
      return {radii:corners(el),tabs:[...el.querySelectorAll('[role="tab"]')].map(tab=>({label:tab.textContent,selected:tab.getAttribute('aria-selected')==='true',tabIndex:tab.tabIndex,radii:corners(tab),height:tab.getBoundingClientRect().height,background:getComputedStyle(tab).backgroundColor}))};
     });
     const context=device.shell+' '+device.width+' '+variant+' tabs ('+selected+')';
     assert.deepEqual(skin.radii,['10px','10px','10px','10px'],context+' group corners');
     assert.equal(skin.tabs.length,3,context+' complete tab set');
     assert.deepEqual(skin.tabs.filter(tab=>tab.selected).map(tab=>tab.label),[selected],context+' selected state');
     for(const tab of skin.tabs){
      assert.deepEqual(tab.radii,['8px','8px','8px','8px'],context+' '+tab.label+' segment corners');
      assert.ok(tab.height>=44,context+' '+tab.label+' 44px minimum target');
      assert.equal(tab.tabIndex,tab.selected?0:-1,context+' '+tab.label+' roving focus');
      if(tab.selected)assert.equal(tab.background,'rgb(209, 244, 112)',context+' lime selected fill');
     }
    };
    const overview=list.getByRole('tab',{name:'Overview',exact:true}),orders=list.getByRole('tab',{name:'Orders',exact:true}),activity=list.getByRole('tab',{name:'Activity',exact:true});
    const focused=async tab=>assert.ok(await tab.evaluate(el=>el===document.activeElement),'Shared '+variant+' Tabs move keyboard focus with selection');
    await assertTabs('Overview');
    await orders.click();await assertTabs('Orders');
    await orders.press('End');await focused(activity);await assertTabs('Activity');
    await activity.press('Home');await focused(overview);await assertTabs('Overview');
    await overview.press(device.rtl?'ArrowLeft':'ArrowRight');await focused(orders);await assertTabs('Orders');
   }
   await page.emulateMedia({forcedColors:'active'});await name.focus();await page.keyboard.press('Tab');await page.keyboard.press('Tab');
   await filter.focus();assert.equal(await filter.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
   await native.focus();assert.equal(await native.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
   assert.ok(await native.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=2),'Native system focus remains visible');
   await neutral.focus();assert.equal(await neutral.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
   // Integrated fields declare `transition: all`, so outline-width is read as 0px until the first
   // animation frames after focus. Settle two frames, then measure the resolved forced-colours ring.
   await neutral.evaluate(el=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.ok(await neutral.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=2),'Integrated system focus remains visible');
   assert.deepEqual(errors,[]);
   console.log('SHARED_V4_FIELDS_PASS',device.shell,device.width,device.rtl?'rtl':'ltr');
  }finally{await ctx.close()}
 }
}
