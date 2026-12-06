/** Provider-free browser evidence for the real staff data-region primitive. */
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function verifyWorkspaceDataRegion({browser,root,output,AxeBuilder}) {
  const code=(await build({absWorkingDir:root,stdin:{contents:`
import React from 'react';
import {createRoot} from 'react-dom/client';
import WorkspaceDataRegion from './src/components/ui/WorkspaceDataRegion';
window.__actions=[];
const rows=[{id:'sample-001',status:'NOT_TRACKED',gap:'Not measurable'},{id:'sample-002',status:'DISPATCH_UNKNOWN',gap:'17 seconds'}];
function Fixture(){return <main><h1>Staff data presentation</h1><article style={{border:'1px solid #d1d5db',borderRadius:16,minWidth:0,maxWidth:'100%'}}>
<WorkspaceDataRegion label="Synthetic staff records"><table style={{width:'100%',minWidth:640,borderCollapse:'collapse'}}>
<thead><tr>{['Record','Provider status','Observed gap','Actions'].map(label=><th scope="col" key={label} style={{padding:12,textAlign:'start'}}>{label}</th>)}</tr></thead>
<tbody>{rows.map(row=><tr key={row.id}><td style={{padding:12}}>{row.id}</td><td style={{padding:12}}>{row.status}</td><td style={{padding:12}}>{row.gap}</td><td style={{padding:12}}><button type="button" aria-label={'Inspect '+row.id} onClick={()=>window.__actions.push(row.id)}>Inspect</button></td></tr>)}</tbody>
</table></WorkspaceDataRegion></article></main>}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})).outputFiles[0].text;
  const evidence=[];
  for(const width of [280,390,768,1440,3840]){
    for(const rtl of width===280?[false,true]:[false]){
      const context=await browser.newContext({viewport:{width,height:width===3840?2160:900},reducedMotion:'reduce',serviceWorkers:'block'});
      const page=await context.newPage(),requests=[],errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await context.route('**/*',r=>{requests.push(r.request().method()+' '+new URL(r.request().url()).origin);return r.abort();});
      if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
      const name=width+(rtl?'-rtl':'');
      try{
        await page.setContent('<!doctype html><html lang="en" dir="'+(rtl?'rtl':'ltr')+'"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Staff data presentation fixture</title></head><body><div id="root"></div></body></html>');
        await page.addStyleTag({content:'html,body{margin:0;color:#171717;background:#fff;font:14px system-ui}main{box-sizing:border-box;width:100%;min-width:0;padding:12px}button{min-height:44px;color:#171717;background:#fff;border:1px solid #555;border-radius:8px}h1{font-size:20px}'});
        await page.addScriptTag({content:code});
        const region=page.getByRole('region',{name:'Synthetic staff records'});
        await region.waitFor();
        const geometry=await region.evaluate(n=>({rail:n.clientWidth,content:n.scrollWidth,page:document.documentElement.scrollWidth,viewport:innerWidth}));
        assert.ok(geometry.page<=geometry.viewport+1,'No document horizontal overflow');
        assert.ok(geometry.rail<=width,'Rail stays within viewport');
        assert.equal(geometry.content>geometry.rail,width<640,'Only narrow layouts need an intentional rail');
        await page.keyboard.press('Tab');
        assert.equal(await region.evaluate(n=>n===document.activeElement),true,'Rail is a keyboard stop');
        if(width<640){
          await page.keyboard.press(rtl?'ArrowLeft':'ArrowRight');
          await page.waitForFunction(()=>Math.abs(document.querySelector('[data-workspace-data-region]').scrollLeft)>0);
        }
        const action=page.getByRole('button',{name:'Inspect sample-001'});
        await page.keyboard.press('Tab');
        assert.equal(await action.evaluate(n=>n===document.activeElement),true,'Action remains keyboard reachable');
        await action.press('Enter');
        assert.deepEqual(await page.evaluate(()=>window.__actions),['sample-001']);
        assert.equal(await page.getByRole('cell',{name:'NOT_TRACKED',exact:true}).count(),1);
        assert.equal(await page.getByRole('cell',{name:'Not measurable',exact:true}).count(),1);
        assert.equal(await page.getByRole('cell',{name:'DISPATCH_UNKNOWN',exact:true}).count(),1);
        assert.equal(await page.getByRole('cell',{name:'17 seconds',exact:true}).count(),1);
        const axe=await new AxeBuilder({page}).include('main').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
        const violations=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
        assert.deepEqual(violations,[]);
        assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
        await page.screenshot({path:join(output,'workspace-data-region-'+name+'.png'),animations:'disabled'});
        evidence.push({width,rtl,geometry,violations,syntheticOnly:true});
        console.log('Workspace data region '+name+': containment, keyboard scroll/action, exact values and accessibility passed');
      }catch(error){await page.screenshot({path:join(output,'workspace-data-region-'+name+'-failure.png'),fullPage:true}).catch(()=>{});throw error;}
      finally{await context.close();}
    }
  }
  await writeFile(join(output,'workspace-data-region.json'),JSON.stringify(evidence,null,2));
}
