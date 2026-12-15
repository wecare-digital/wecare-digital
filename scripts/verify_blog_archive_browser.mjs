#!/usr/bin/env node
/** All sitemap posts at desktop and phone widths, revision-pinned static Chromium.
 * JS disabled for the complete archive pass; dedicated JS-enabled motion checks
 * run separately. Only read-only GET/HEAD requests to the fixed export origin.
 * No production crawl, customer data, checkout action, screenshots or new dependencies. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {writeFile} from 'node:fs/promises';
import {get} from 'node:https';
import {fileURLToPath} from 'node:url';
import {verifyQaRevision,snapshotOrigin,canonicalOrigin} from './public_qa_origin.mjs';

async function readSitemap(origin){
  return new Promise((resolve,reject)=>{
    const req=get(new URL('/sitemap.xml',origin),{rejectUnauthorized:origin.href!==snapshotOrigin.href,timeout:15000},response=>{
      if(response.statusCode!==200){response.resume();reject(new Error('Sitemap HTTP '+response.statusCode));return;}
      let xml='';
      response.setEncoding('utf8');
      response.on('data',chunk=>{xml+=chunk;if(xml.length>16*1024*1024){response.destroy();reject(new Error('Sitemap too large'));}});
      response.on('end',()=>resolve(xml));
      response.on('error',reject);
    });
    req.on('timeout',()=>req.destroy(new Error('Sitemap timeout')));
    req.on('error',reject);
  });
}

export async function verifyBlogArchive({chromium,origin,revision}){
  assert.equal(origin.href,snapshotOrigin.href,'Use immutable loopback export, not production');
  assert.match(revision||'',/^[a-f0-9]{40}$/);
  await verifyQaRevision(origin,revision);
  const xml=await readSitemap(origin);
  const paths=[...new Set([...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].flatMap(m=>{
    const u=new URL(m[1].replaceAll('&amp;','&'));
    return u.origin===canonicalOrigin.origin&&!u.search&&!u.hash&&/^\/post\/[a-z0-9-]+\/$/.test(u.pathname)?[u.pathname]:[];
  }))];
  assert.ok(paths.length,'No published article paths');
  const deadline=Date.now()+18*60*1000;
  const results=[],samples=[];
  const browser=await chromium.launch({headless:true});
  const guard=async context=>context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    return url.origin===origin.origin&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
  });
  try{
    for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
      const context=await browser.newContext({viewport,hasTouch:viewport.width<768,javaScriptEnabled:false,reducedMotion:'reduce',ignoreHTTPSErrors:true,serviceWorkers:'block'});
      await guard(context);
      let cursor=0;
      const worker=async()=>{
        const page=await context.newPage();
        try{
          while(cursor<paths.length){
            if(Date.now()>deadline)throw new Error('Archive browser deadline; no complete audit claimed');
            const path=paths[cursor++];
            let row;
            try{
              const response=await page.goto(new URL(path,origin).href,{waitUntil:'load',timeout:25000});
              assert.equal(response?.status(),200);
              assert.equal(new URL(page.url()).pathname,path);
              row=await page.evaluate(()=>{
                const failures=[],review=[];
                const article=document.querySelector('article.article-shell');
                const content=article?.querySelector('[data-public-reading-cards]');
                const forest='rgb(26, 58, 42)';
                if(!article||!content)return {failures:['Missing article or reading content'],review};
                const cards=[...content.querySelectorAll('.reading-card')];
                const headings=[...content.querySelectorAll('h2,h3,h4,h5,h6')];
                const paragraphs=[...content.querySelectorAll('p')];
                const related=[...article.querySelectorAll('.post-related-card')];
                const root=article.getBoundingClientRect();
                if(document.querySelectorAll('h1').length!==1||!article.querySelector('h1.post-title')?.textContent?.trim())failures.push('Primary heading');
                if(!cards.length||!content.textContent?.trim())failures.push('Empty article');
                if(root.width>700.5||root.left< -2||root.right>document.documentElement.clientWidth+2||article.scrollWidth>article.clientWidth+2||content.scrollWidth>content.clientWidth+2)failures.push('Reading column overflow');
                const colors=['rgb(254, 243, 199)','rgb(237, 233, 254)','rgb(224, 247, 200)','rgb(219, 234, 254)','rgba(209, 244, 112, 0.22)'];
                for(const card of [...cards,...related]){
                  const s=getComputedStyle(card),r=card.getBoundingClientRect(),slot=Number(card.getAttribute('data-article-card-slot')??card.getAttribute('data-post-card-slot'));
                  if(colors[slot]!==s.backgroundColor||s.borderTopLeftRadius!=='13px')failures.push('Card palette/geometry');
                  if(r.width<1||r.height<1||card.scrollWidth>card.clientWidth+2||s.visibility==='hidden'||Number(s.opacity)!==1)failures.push('Card overflow or hidden text');
                  if(card.matches('.post-related-card')&&(s.minHeight!=='0px'||r.width>302))failures.push('Oversized recommendation');
                  for(const n of [card,...card.querySelectorAll('h2,h3,h4,h5,h6,p,li,a,span,strong,em,blockquote')]){
                    if(n.textContent?.trim()&&getComputedStyle(n).color!==forest)failures.push('Non-forest article text');
                  }
                }
                for(const group of [cards,related]){
                  const slots=group.map(c=>Number(c.getAttribute('data-article-card-slot')??c.getAttribute('data-post-card-slot')));
                  if(slots.some((s,i)=>i>0&&s!==(slots[i-1]+1)%5))failures.push('Nonsequential five-color cycle');
                }
                for(const n of [...paragraphs,...headings]){
                  const value=n.textContent?.trim()||'';
                  if(!value||/^(?:(?:#{1,6}|[-+*]|\d+[.)]|>)\s*)?(?:[*_#\\\s]*)$/.test(value))review.push('Formatting marker or empty block');
                }
                const wordCount=(content.textContent||'').trim().split(/\s+/).filter(Boolean).length;
                if(wordCount>=700&&!headings.length)review.push('Long article without authored headings');
                if(wordCount>=140&&paragraphs.length===1&&!headings.length)review.push('Long single paragraph');
                if(getComputedStyle(article.querySelector('h1.post-title')).animationName!=='none')failures.push('Reduced motion title animation');
                return {failures:[...new Set(failures)],review:[...new Set(review)],cards:cards.length,paragraphs:paragraphs.length,headings:headings.length};
              });
            }catch(e){row={failures:[String(e.message||e).slice(0,300)],review:[]};}
            results.push({path,viewport:viewport.width,...row});
            if(viewport.width===1440&&row.cards>1&&samples.length<5)samples.push(path);
            if(results.length%100===0)console.log('Blog archive browser progress '+results.length+'/'+(paths.length*2));
          }
        }finally{await page.close();}
      };
      try{await Promise.all(Array.from({length:4},()=>worker()));}finally{await context.close();}
    }
    assert.equal(results.length,paths.length*2,'Every sitemap article at both widths');
    // Actual interactive animation checks with JavaScript enabled, no hidden content.
    const sample=samples[0]||paths[0];
    for(const motion of ['no-preference','reduce']){
      const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:motion,ignoreHTTPSErrors:true,serviceWorkers:'block'});
      await guard(context);
      await context.addInitScript(()=>{
        window.__blogStarts=[];
        document.addEventListener('animationstart',e=>{
          if(e.animationName.includes('blog-')&&e.target instanceof HTMLElement)window.__blogStarts.push({name:e.animationName,id:e.target.id||'',pseudo:e.pseudoElement});
        },true);
      });
      try{
        const page=await context.newPage();
        await page.goto(new URL(sample,origin).href,{waitUntil:'load'});
        await page.locator('.reading-card').first().waitFor({state:'visible'});
        const title=page.locator('.post-title');
        const t=await title.evaluate(el=>({name:getComputedStyle(el).animationName,duration:getComputedStyle(el).animationDuration,opacity:getComputedStyle(el).opacity}));
        assert.equal(t.opacity,'1','Title is immediately readable');
        if(motion==='reduce')assert.equal(t.name,'none');
        else{assert.match(t.name,/blog-title-enter/);assert.equal(t.duration,'0.32s');}
        // Wait for hydration to install the observer, not for a content reveal.
        await page.waitForFunction(()=>!!document.querySelector('#__NEXT_DATA__')&&document.readyState==='complete');
        const card=page.locator('.reading-card').last();
        const initial=await card.evaluate(el=>({opacity:getComputedStyle(el).opacity,below:el.getBoundingClientRect().top>=innerHeight}));
        assert.equal(initial.opacity,'1');
        await card.scrollIntoViewIfNeeded();
        if(motion==='no-preference'&&initial.below){
          await card.evaluate(async el=>{await new Promise(resolve=>{const start=performance.now();function frame(){if(el.hasAttribute('data-reading-entered')||performance.now()-start>3000)return resolve();requestAnimationFrame(frame);}frame();});});
          assert.equal(await card.getAttribute('data-reading-entered'),'true','Below-fold entrance armed once');
          await card.evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));});
          const id=await card.getAttribute('id');
          const before=await page.evaluate(id=>window.__blogStarts.filter(x=>x.id===id&&x.name.includes('blog-card-enter')&&!x.pseudo).length,id);
          await page.evaluate(()=>scrollTo(0,0));await card.scrollIntoViewIfNeeded();
          assert.equal(await page.evaluate(id=>window.__blogStarts.filter(x=>x.id===id&&x.name.includes('blog-card-enter')&&!x.pseudo).length,id),before,'No replay');
          assert.equal(before,1,'Exactly one card animation');
        }
        if(motion==='reduce')assert.equal(await page.evaluate(()=>window.__blogStarts.length),0);
        assert.equal(await card.evaluate(el=>getComputedStyle(el).opacity),'1','Content stays visible');
        console.log('Blog motion pass '+JSON.stringify({sample,motion}));
      }finally{await context.close();}
    }
  }finally{
    await browser.close();
    const report={revision,posts:paths.length,viewportChecks:results.length,complete:results.length===paths.length*2,failures:results.filter(r=>r.failures.length),review:results.filter(r=>r.review.length)};
    const output=process.env.PUBLIC_BLOG_BROWSER_REPORT||join(tmpdir(),'wecare-blog-browser-report.json');
    await writeFile(output,JSON.stringify(report,null,2));
    console.log('Blog archive browser audit '+JSON.stringify({posts:report.posts,viewportChecks:report.viewportChecks,complete:report.complete,failures:report.failures.length,review:report.review.length,examples:report.failures.slice(0,8),output}));
  }
  await verifyQaRevision(origin,revision);
  assert.equal(results.filter(r=>r.failures.length).length,0,'Archive browser presentation failures');
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const require=createRequire(import.meta.url);
  assert.ok(process.env.PUBLIC_MOTION_QA_DEPS,'Use the existing release QA Playwright install');
  const {chromium}=require(join(process.env.PUBLIC_MOTION_QA_DEPS,'node_modules/playwright'));
  await verifyBlogArchive({chromium,origin:snapshotOrigin,revision:process.env.PUBLIC_QA_REVISION});
}
