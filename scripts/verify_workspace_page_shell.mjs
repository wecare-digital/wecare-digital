/** Isolated actual PageShell render. No staff login, network or production state. */
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
export async function verifyWorkspacePageShell({browser,root,output,AxeBuilder}) {
  const {workspace:css}=require('./generate-global-css.cjs').compileGlobalStyles(root);
  const code=buildSync({absWorkingDir:root,stdin:{contents:`
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import PageShell from './src/components/PageShell';
const tabs=[{id:'a',label:'Overview'},{id:'b',label:'Records',icon:'R'},{id:'c',label:'History'},{id:'d',label:'Configuration and settings'}];
function Fixture(){
 const [selected,setSelected]=useState('a');
 const [changes,setChanges]=useState(0);
 return <div className="layout workspace-shell"><main className="main-content workspace-main"><div className="inner-content-container">
  <PageShell title="Workspace example" subtitle="Synthetic records only." tabs={tabs} activeTab={selected} onTabChange={id=>{setSelected(id);setChanges(n=>n+1);}} actions={<button type="button" onClick={()=>setSelected('c')}>External selection</button>}>
   {id=><section><p id="active-value">{id}</p><p id="changes">{changes}</p><button type="button">Panel action</button><label htmlFor="type-fixture">Record name</label><input id="type-fixture" type="text" /></section>}
  </PageShell>
  <PageShell title="Embedded" tabs={tabs} showChrome={false}>{id=><p id="embedded-value">{id}</p>}</PageShell>
 </div></main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}}).outputFiles[0].text;
  const evidence=[];
  for(const scenario of [{name:'desktop',width:1440,height:900},{name:'phone',width:390,height:844},{name:'fold',width:280,height:653},{name:'small-phone',width:320,height:740},{name:'touch-tablet',width:720,height:900},{name:'touch-landscape',width:844,height:390},{name:'rtl',width:390,height:844,rtl:true},{name:'forced-colors',width:390,height:844,forcedColors:'active'}]){
    const context=await browser.newContext({viewport:{width:scenario.width,height:scenario.height},hasTouch:scenario.width<=1024,reducedMotion:'reduce',forcedColors:scenario.forcedColors||'none',serviceWorkers:'block'});
    const page=await context.newPage(), requests=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',r=>{requests.push(r.request().method()+' '+new URL(r.request().url()).origin);return r.abort();});
    if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
    try{
      await page.setContent('<!doctype html><html lang="en" dir="'+(scenario.rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Workspace shell fixture</title></head><body><div id="root"></div></body></html>');
      await page.addStyleTag({content:css});
      // Only the isolated host frame; PageShell controls use actual production CSS.
      await page.addStyleTag({content:'html,body{margin:0} .workspace-shell{display:block;min-width:0;width:100%} .workspace-shell .workspace-main{width:100%;margin:0;box-sizing:border-box;padding:12px;height:auto;min-width:0;max-width:none;overflow:visible} .workspace-shell .inner-content-container{min-width:0}'});
      await page.addScriptTag({content:code});
      const list=page.getByRole('tablist',{name:'Workspace example sections'});
      const a=list.getByRole('tab',{name:'Overview',exact:true}), b=list.getByRole('tab',{name:'Records',exact:true}), c=list.getByRole('tab',{name:'History',exact:true}), d=list.getByRole('tab',{name:'Configuration and settings',exact:true});
      await a.waitFor();
      const type=await page.evaluate(()=>Object.fromEntries(Object.entries({title:'.ps-title',narrative:'.ps-subtitle',tab:'.ps-tab',input:'#type-fixture',label:'label[for=type-fixture]'}).map(([role,selector])=>[role,parseFloat(getComputedStyle(document.querySelector(selector)).fontSize)])));
      if(scenario.width>=280&&scenario.width<=1024){
        assert.ok(Math.abs(type.title-Math.min(44,Math.max(30,scenario.width*.103)))<.06,scenario.name+' title '+JSON.stringify(type));
        assert.equal(type.narrative,22);assert.equal(type.tab,scenario.width<=340?20:22);assert.equal(type.input,18);assert.equal(type.label,16);
      }
      const waitSelected=async(tab,value,changes)=>{
        await page.waitForFunction(v=>document.querySelector('#active-value')?.textContent===v.value&&document.querySelector('#changes')?.textContent===String(v.changes),{value,changes});
        assert.equal(await tab.getAttribute('aria-selected'),'true');
        assert.equal(await page.getByRole('tabpanel').getAttribute('aria-labelledby'),await tab.getAttribute('id'));
      };
      const focused=async(tab)=>assert.equal(await tab.evaluate(el=>el===document.activeElement),true);
      await waitSelected(a,'a',0);
      await a.focus();
      await a.press(scenario.rtl?'ArrowLeft':'ArrowRight');await focused(b);
      await waitSelected(a,'a',0);
      assert.equal(await b.getAttribute('tabindex'),'0');
      await b.press('Enter');await waitSelected(b,'b',1);
      await b.press('End');await focused(d);await waitSelected(b,'b',1);
      await d.press('Space');await waitSelected(d,'d',2);
      await d.press('Home');await focused(a);await waitSelected(d,'d',2);
      await a.press('Tab');await focused(page.getByRole('tabpanel'));
      assert.equal(await d.getAttribute('tabindex'),'0');
      assert.equal(await a.getAttribute('tabindex'),'-1');
      await page.getByRole('button',{name:'External selection'}).click();
      await waitSelected(c,'c',2);
      assert.equal(await c.getAttribute('tabindex'),'0');
      assert.equal(await page.getByRole('tabpanel').count(),1);
      const geometry=await list.evaluate(el=>{
        const rail=el.parentElement;return {width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,railWidth:rail.clientWidth,railScroll:rail.scrollWidth,buttons:[...el.querySelectorAll('button')].map(b=>{const r=b.getBoundingClientRect();return {width:r.width,height:r.height}})};
      });
      assert.ok(geometry.scroll<=geometry.width+2,scenario.name+' document overflow '+JSON.stringify(geometry));
      assert.ok(geometry.buttons.every(b=>b.width>=43.5&&b.height>=43.5),scenario.name+' undersized tabs');
      const axe=await new AxeBuilder({page}).include('.page-shell').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
      const violations=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
      await writeFile(join(output,'workspace-'+scenario.name+'-accessibility.json'),JSON.stringify(violations,null,2));
      assert.deepEqual(violations,[],scenario.name+' Workspace accessibility');
      assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
      await page.screenshot({path:join(output,'workspace-'+scenario.name+'.png'),animations:'disabled'});
      evidence.push({...scenario,geometry,type,violations});
      console.log('Workspace '+scenario.name+': manual activation, focus, panel association, controlled state, geometry and accessibility passed');
    }catch(error){await page.screenshot({path:join(output,'workspace-'+scenario.name+'-failure.png'),fullPage:true}).catch(()=>{});throw error;}
    finally{await context.close();}
  }
  await writeFile(join(output,'workspace-navigation.json'),JSON.stringify(evidence,null,2));
}
