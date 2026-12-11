/** Provider-free real Modal and ConfirmProvider interactions. */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
export async function verifyWorkspaceDialogs({browser,root,output,AxeBuilder}){
 const {workspace:css}=require('./generate-global-css.cjs').compileGlobalStyles(root);
 const code=(await build({absWorkingDir:root,stdin:{contents:[
 "import React,{useEffect,useState} from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import Modal from './src/components/ui/Modal';",
 "import Select from './src/components/ui/Select';",
 "import {ConfirmProvider,useConfirm,usePromptDialog} from './src/contexts/ConfirmContext';",
 "function Fixture(){",
 " const confirm=useConfirm(),prompt=usePromptDialog();",
 " const [open,setOpen]=useState(false),[nested,setNested]=useState(false),[empty,setEmpty]=useState(false),[text,setText]=useState(''),[result,setResult]=useState('pending'),[country,setCountry]=useState('in'),[hostEscapes,setHostEscapes]=useState(0);",
 " const countries=[{value:'in',label:'+91 — India'},{value:'ae',label:'+971 — United Arab Emirates'},{value:'gb',label:'+44 — United Kingdom'}];",
 " useEffect(()=>{if(!open)return;const handler=event=>{if(event.key==='Escape'&&event.target instanceof Element&&event.target.closest('[role=combobox]')){setHostEscapes(n=>n+1);setOpen(false);}};document.addEventListener('keydown',handler);window.addEventListener('keydown',handler);return()=>{document.removeEventListener('keydown',handler);window.removeEventListener('keydown',handler);};},[open]);",
 " const ask=()=>{setResult('pending');void confirm({title:'Synthetic confirmation',message:'Approve the example?',danger:true,confirmText:'Approve example'}).then(value=>setResult(String(value)));};",
 " const exact=()=>{setResult('pending');void confirm({title:'Synthetic typed approval',message:'Type the example word.',confirmInput:'EXAMPLE',danger:true,confirmText:'Approve example'}).then(value=>setResult(String(value)));};",
 " const reason=()=>{setResult('pending');void prompt({title:'Synthetic reason',label:'Example reason',minLength:4,multiline:true,confirmText:'Save example'}).then(value=>setResult(value===null?'cancelled':value));};",
 " return <div className='layout workspace-shell'><main className='main-content workspace-main'><div className='inner-content-container'>",
 " <h1>Workspace dialogs fixture</h1><button type='button' onClick={()=>setOpen(true)}>Open editor</button><button type='button' onClick={()=>setEmpty(true)}>Open empty dialog</button>",
 " <button type='button' onClick={ask}>Open confirmation</button><button type='button' onClick={exact}>Open typed approval</button><button type='button' onClick={reason}>Open reason</button><p id='result'>{result}</p><output id='host-escapes'>{hostEscapes}</output>",
 " <Modal isOpen={open} title='Synthetic editor' onClose={()=>setOpen(false)} footer={<button type='button' onClick={()=>setOpen(false)}>Done editing</button>}>",
 " <button type='button' hidden>Hidden action</button><button type='button' disabled>Disabled action</button><label htmlFor='example-field'>Example field</label><input id='example-field' value={text} onChange={e=>setText(e.target.value)}/><div style={{width:96,marginInlineStart:'auto'}}><Select label='Country code' name='country' value={country} onChange={setCountry} options={countries} layer='overlay'/><Select label='Searchable country code' name='public-country' value={country} onChange={setCountry} options={countries} menuClassName='public-checkout-select' layer='overlay'/></div><button type='button' onClick={()=>setNested(true)}>Open nested editor</button><button type='button' onClick={ask}>Ask approval</button></Modal>",
 " <Modal isOpen={nested} title='Nested editor' onClose={()=>setNested(false)}><p>Local example only.</p></Modal>",
 " <Modal isOpen={empty} title='No actions' showCloseButton={false} onClose={()=>setEmpty(false)}><p>Read-only example.</p></Modal>",
 " </div></main></div>;",
 "}",
 "createRoot(document.getElementById('root')).render(<ConfirmProvider><Fixture/></ConfirmProvider>);"
 ].join('\n'),resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{
  name:'dialog-fixture-router',setup(builder){
   builder.onResolve({filter:/^next\/router$/},()=>({path:'router',namespace:'dialog-fixture'}));
   builder.onLoad({filter:/^router$/,namespace:'dialog-fixture'},()=>({contents:'const router={events:{on(){},off(){}}};export default router;'}));
  }
 }]})).outputFiles[0].text;
 const evidence=[];
 for(const scenario of [{name:'desktop',width:1440,height:900},{name:'phone',width:390,height:844},{name:'fold-rtl',width:280,height:653,rtl:true},{name:'forced-colors',width:390,height:844,forcedColors:'active'}]){
  const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height},reducedMotion:'reduce',forcedColors:scenario.forcedColors||'none',serviceWorkers:'block'});
  const page=await context.newPage(),requests=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',route=>{requests.push(route.request().method()+' '+new URL(route.request().url()).origin);return route.abort();});
  if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
  try{
   await page.setContent('<!doctype html><html lang="en" dir="'+(scenario.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dialog fixture</title></head><body><div id="root"></div></body></html>');
   await page.addStyleTag({content:css});
   await page.addStyleTag({content:'html,body{margin:0} .workspace-shell{display:block;min-width:0;width:100%} .workspace-shell .workspace-main{width:100%;margin:0;box-sizing:border-box;padding:12px;height:auto;min-width:0;max-width:none;overflow:visible} .workspace-shell .inner-content-container{min-width:0}'});
   await page.addScriptTag({content:code});
   const focused=async locator=>{await locator.waitFor();await page.waitForFunction(el=>document.activeElement===el,await locator.elementHandle());};
   const locked=async value=>{await page.waitForFunction(v=>(document.documentElement.style.overflow==='hidden'&&document.body.style.overflow==='hidden')===v,value);};
   const result=async value=>await page.waitForFunction(v=>document.querySelector('#result')?.textContent===v,value);
   const waitClosed=async dialog=>await dialog.waitFor({state:'detached'});
   const opener=page.getByRole('button',{name:'Open editor',exact:true});
   await opener.click();
   const modal=page.getByRole('dialog',{name:'Synthetic editor',exact:true}),close=modal.getByRole('button',{name:'Close modal'}),field=modal.getByRole('textbox',{name:'Example field'}),done=modal.getByRole('button',{name:'Done editing'});
   await focused(close);await locked(true);
   await close.press('Shift+Tab');await focused(done);await done.press('Tab');await focused(close);
   await field.fill('retained text');await field.press('End');
   await page.waitForTimeout(100);await focused(field);assert.equal(await field.inputValue(),'retained text');
   // A compact trigger must open a readable, viewport-clamped menu. Its Escape
   // belongs to the picker, even when host pages register their own native closers.
   const pickerEvidence=[];
   for(const label of ['Country code','Searchable country code']){
    const picker=modal.getByRole('combobox',{name:label,exact:true});
    const previousValue=await picker.innerText();
    await picker.press('Enter');
    const list=page.getByRole('listbox',{name:label,exact:true});await list.waitFor();
    const panel=list.locator('..');
    const geometry=await panel.evaluate(el=>{const r=el.getBoundingClientRect(),option=el.querySelector('[role="option"]');return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,viewportWidth:innerWidth,viewportHeight:innerHeight,firstOptionHeight:option?.getBoundingClientRect().height};});
    assert.ok(geometry.width>=Math.min(240,geometry.viewportWidth-16)-1,label+' readable minimum: '+JSON.stringify(geometry));
    assert.ok(geometry.left>=7&&geometry.right<=geometry.viewportWidth-7&&geometry.top>=7&&geometry.bottom<=geometry.viewportHeight-7,label+' viewport bounds: '+JSON.stringify(geometry));
    assert.ok(geometry.firstOptionHeight>=43.5&&geometry.firstOptionHeight<=72,label+' readable country row: '+JSON.stringify(geometry));
    const escapeTarget=label==='Country code'?picker:page.getByRole('combobox',{name:'Search searchable country code',exact:true});
    await escapeTarget.press('Escape');await list.waitFor({state:'detached'});
    assert.equal(await modal.isVisible(),true,label+' Escape must preserve the parent editor');
    assert.equal(await page.locator('#host-escapes').innerText(),'0',label+' Escape must not reach document/window page shortcuts');
    await focused(picker);assert.equal(await picker.innerText(),previousValue);assert.equal(await field.inputValue(),'retained text');
    pickerEvidence.push({label,geometry,parentRetained:true,valueRetained:true,focusRestored:true});
   }
   const nestedOpen=modal.getByRole('button',{name:'Open nested editor'});
   await nestedOpen.click();
   const inner=page.getByRole('dialog',{name:'Nested editor',exact:true});
   const innerClose=inner.getByRole('button',{name:'Close modal'});
   await focused(innerClose);await innerClose.press('Tab');await focused(innerClose);
   await innerClose.press('Escape');await waitClosed(inner);await focused(nestedOpen);await locked(true);
   const ask=modal.getByRole('button',{name:'Ask approval'});await ask.click();
   const approval=page.getByRole('dialog',{name:'Synthetic confirmation',exact:true});
   const cancel=approval.getByRole('button',{name:'Cancel',exact:true}),approve=approval.getByRole('button',{name:'Approve example'});
   await focused(cancel);
   await cancel.press('Shift+Tab');await focused(approve);await approve.press('Tab');await focused(cancel);
   await cancel.press('Enter');await waitClosed(approval);await result('false');await focused(ask);await locked(true);
   await ask.click();await focused(cancel);await cancel.press('Escape');await waitClosed(approval);await result('false');await locked(true);
   await field.focus();await field.press('Escape');await waitClosed(modal);await focused(opener);await locked(false);
   await opener.click();await focused(close);
   await modal.getByRole('combobox',{name:'Country code',exact:true}).press('Escape');
   await waitClosed(modal);await focused(opener);await locked(false);
   const emptyOpen=page.getByRole('button',{name:'Open empty dialog'});await emptyOpen.click();
   const empty=page.getByRole('dialog',{name:'No actions'});await focused(empty);await empty.press('Tab');await focused(empty);await empty.press('Escape');await waitClosed(empty);await focused(emptyOpen);
   const confirmOpen=page.getByRole('button',{name:'Open confirmation'});await confirmOpen.click();await focused(cancel);
   await approve.press('Enter');await waitClosed(approval);await result('true');await focused(confirmOpen);await locked(false);
   const typedOpen=page.getByRole('button',{name:'Open typed approval'});await typedOpen.click();
   const typed=page.getByRole('dialog',{name:'Synthetic typed approval'}),input=typed.getByRole('textbox',{name:/Type "EXAMPLE" to confirm/}),typedApprove=typed.getByRole('button',{name:'Approve example'});
   await focused(input);assert.equal(await typedApprove.isDisabled(),true);
   await input.fill('example');await input.press('Enter');assert.equal(await typed.isVisible(),true);assert.equal(await typedApprove.isDisabled(),true);
   await input.fill('EXAMPLE');assert.equal(await typedApprove.isEnabled(),true);
   await typed.getByRole('button',{name:'Cancel',exact:true}).press('Enter');await waitClosed(typed);await result('false');
   await typedOpen.click();await focused(input);await input.fill('EXAMPLE');await input.press('Enter');await waitClosed(typed);await result('true');
   const reasonOpen=page.getByRole('button',{name:'Open reason'});await reasonOpen.click();
   const reason=page.getByRole('dialog',{name:'Synthetic reason'}),area=reason.getByRole('textbox',{name:'Example reason'}),save=reason.getByRole('button',{name:'Save example'});
   await focused(area);assert.equal(await save.isDisabled(),true);await area.fill('  note  ');await area.press('End');await area.press('Enter');
   assert.equal(await reason.isVisible(),true);assert.match(await area.inputValue(),/\n/);
   await save.press('Enter');await waitClosed(reason);await result('note');await focused(reasonOpen);
   await confirmOpen.click();await focused(cancel);
   const dimensions=await approval.evaluate(el=>{const panel=el.firstElementChild,r=panel.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,actions:[...panel.querySelectorAll('[data-confirm-action]')].map(b=>({width:b.getBoundingClientRect().width,height:b.getBoundingClientRect().height}))};});
   assert.ok(dimensions.left>=0&&dimensions.right<=dimensions.width+1&&dimensions.top>=0&&dimensions.bottom<=dimensions.height+1,JSON.stringify(dimensions));
   assert.ok(dimensions.actions.every(b=>b.width>=43.5&&b.height>=43.5));
   const axe=await new AxeBuilder({page}).include('[data-workspace-confirm-dialog]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
   const violations=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));assert.deepEqual(violations,[]);
   await page.screenshot({path:join(output,'workspace-dialog-'+scenario.name+'.png'),animations:'disabled'});
   await cancel.press('Escape');await waitClosed(approval);await result('false');await locked(false);
   assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
   evidence.push({...scenario,dimensions,pickerEvidence,violations,nativeCancel:true,typedValidation:true,retainedFocus:true,syntheticOnly:true});
   console.log('Workspace dialogs '+scenario.name+': native cancel, typed approval, multiline validation, nested focus and scroll restoration passed');
  }catch(error){await page.screenshot({path:join(output,'workspace-dialog-'+scenario.name+'-failure.png'),fullPage:true}).catch(()=>{});throw error;}
  finally{await context.close();}
 }
 await writeFile(join(output,'workspace-dialogs.json'),JSON.stringify(evidence,null,2));
}
