import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.HOME_QA_PLAYWRIGHT);
const root=resolve('out');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff'};
const server=createServer(async(req,res)=>{
  try {
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
    const url=new URL(req.url,'http://127.0.0.1');
    let file=resolve(root,'.'+decodeURIComponent(url.pathname));
    assert(file===root||file.startsWith(root+sep));
    if((await stat(file)).isDirectory())file=resolve(file,'index.html');
    const data=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(req.method==='HEAD'?undefined:data);
  }catch{res.writeHead(404);res.end();}
});
await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.HOME_QA_CHROME,headless:true});
 const sizes=[[1440,900,false,16],[1280,800,false,16],[1024,768,false,16],[768,1024,true,18],[430,932,true,18],[390,844,true,18],[360,800,true,18],[320,568,true,18],[280,653,true,18],[320,180,true,18],[280,180,true,18],[160,480,true,16],[160,180,true,16]];
 for(const [width,height,touch,expected] of sizes){
   const context=await browser.newContext({viewport:{width,height},hasTouch:touch,reducedMotion:'reduce',deviceScaleFactor:1});
   await context.route('**/*',r=>r.request().url().startsWith(origin+'/')&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort());
   const page=await context.newPage();
   try{
     await page.goto(origin+'/',{waitUntil:'load'});
     await page.locator('.wt-wrap .wt-play').waitFor({state:'visible',timeout:20000});
     await page.evaluate(()=>document.fonts.ready);
     const info=await page.locator('.home-flow-panel .wt-window').evaluate(el=>{
       const q=s=>el.querySelector(s);
       const sz=s=>parseFloat(getComputedStyle(q(s)).fontSize);
       const bounds=el.getBoundingClientRect(),area=q('.wt-space').getBoundingClientRect(),foot=q('.wt-foot').getBoundingClientRect(),bar=q('.wt-bar').getBoundingClientRect();
       const title=q('.wt-bar-title'),dot=q('.wt-state-dot'),state=q('.wt-bar-state'),play=el.parentElement.querySelector('.wt-play');
       const tr=title.getBoundingClientRect(),dr=dot.getBoundingClientRect(),pr=play.getBoundingClientRect();
       const blocks=[...el.querySelectorAll('.wt-code,.wt-request,.wt-lanes,.wt-lane')];
       const clipped=[...el.querySelectorAll('.wt-line,.wt-request,.wt-lane-name,.wt-lane-detail')].filter(n=>{
         const r=document.createRange();r.selectNodeContents(n);
         return [...r.getClientRects()].some(b=>b.width>0&&(b.left<area.left-2||b.right>area.right+2));
       }).map(n=>n.textContent.slice(0,160));
       return {title:title.textContent.trim(),titleSize:sz('.wt-bar-title'),titleFits:title.scrollWidth<=title.clientWidth+2,
         stateText:state.textContent.trim(),hasDot:!!dot,dotVisible:getComputedStyle(dot).display!=='none',
         dotFits:dr.right<=pr.left+2,playFits:pr.top>=bar.top-2&&pr.bottom<=bar.bottom+2&&pr.right<=bounds.right+2,
         titleClear:tr.right<=pr.left+2,rows:el.querySelectorAll('.wt-step').length,
         product:[...el.querySelectorAll('.wt-line-text')].some(n=>n.textContent==='item resolved · available'),
         oldDemo:el.textContent.includes('demo_product'),call:sz('.wt-call-text'),time:sz('.wt-time'),
         status:sz('.wt-foot-left'),count:sz('.wt-foot-right'),progress:q('.wt-foot-right').textContent.trim(),
         footerFits:area.bottom<=foot.top+2&&foot.bottom<=bounds.bottom+2,
         panelFits:bounds.left>=-2&&bounds.right<=document.documentElement.clientWidth+2,
         pageFits:document.documentElement.scrollWidth<=document.documentElement.clientWidth+2,
         overflow:blocks.filter(b=>b.scrollWidth>b.clientWidth+2).map(b=>b.textContent.slice(0,160)),clipped,
         height:bounds.height,bodyHeight:area.height,footerHeight:foot.height};
     });
     console.log(JSON.stringify({width,height,touch,expected,...info}));
     assert.equal(info.title,'platform');assert.equal(info.stateText,'');assert(info.hasDot);
     assert.equal(info.rows,21);assert(info.product&&!info.oldDemo);
     assert.equal(info.call,expected);assert.equal(info.time,info.call);assert.equal(info.status,info.call);assert.equal(info.count,info.call);
     assert.equal(info.progress,'21 / 21');
     assert(info.footerFits&&info.panelFits&&info.pageFits&&info.playFits&&info.titleClear);
     assert(info.bodyHeight>=120);
     assert.equal(info.overflow.length,0,'Overflow in runtime code');assert.equal(info.clipped.length,0,'Clipped runtime code');
     if(width>=320){assert(info.titleFits);assert(info.dotVisible&&info.dotFits);}
     if(width>=1024&&!touch){assert(Math.abs(info.height-650)<4);assert.equal(info.titleSize,15);}
     if(width>=280&&width<=767&&height>480){assert(Math.abs(info.height-Math.max(480,Math.min(620,height*.72)))<4);}
     if(width===1440||width===390){
       const play=page.locator('.wt-wrap .wt-play');
       assert.match(await play.getAttribute('aria-label'),/^Play /);
       await play.click();
       await page.waitForFunction(()=>document.querySelector('.wt-wrap .wt-play')?.getAttribute('aria-label')?.startsWith('Pause '));
       await page.waitForFunction(()=>document.querySelector('.wt-foot-right')?.textContent?.trim()!=='21 / 21');
       await play.click();
       await page.waitForFunction(()=>document.querySelector('.wt-wrap .wt-play')?.getAttribute('aria-label')?.startsWith('Play '));
       const progress=await page.locator('.wt-foot-right').textContent();
       await page.waitForTimeout(1200);
       assert.equal(await page.locator('.wt-foot-right').textContent(),progress,'Pause must freeze progress');
     }
   }finally{await context.close();}
 }
 console.log('PASS: exported homepage terminal desktop/mobile/fold/stress typography, wording, geometry and playback checks.');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
