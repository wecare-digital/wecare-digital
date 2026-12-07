#!/usr/bin/env node
/**
 * Exhaustive SEO check of the local static export. No production crawling,
 * private page access or customer data. Build with the repository's npm build.
 */
import assert from 'node:assert/strict';
import {access,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const dir=resolve(process.argv[2]||'out');
const xml=await readFile(join(dir,'sitemap.xml'),'utf8');
const urls=[...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m=>m[1].replaceAll('&amp;','&'));
const failures=[];
const origin='https://wecare.digital';
const seen=new Set();
const pageReviews=[];
const titleOwners=new Map();
const linkCache=new Map();
function tags(html,name){return [...html.matchAll(new RegExp('<'+name+'\\b[^>]*>','gi'))].map(m=>m[0]);}
function attr(tag,name){return new RegExp('\\b'+name+'=["\\x27]([^"\\x27]*)["\\x27]','i').exec(tag)?.[1]||'';}
async function check(html,url,indexable){
  const errors=[];
  const htmlTag=tags(html,'html')[0]||'';
  if(!/^en(?:-IN)?$/i.test(attr(htmlTag,'lang'))||attr(htmlTag,'dir')!=='ltr') errors.push('default language/direction');
  if(html.includes('\uFFFD')) errors.push('invalid UTF-8 replacement character');
  const titles=[...html.matchAll(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/gi)];
  const desc=tags(html,'meta').filter(tag=>attr(tag,'name').toLowerCase()==='description');
  const robot=tags(html,'meta').filter(tag=>attr(tag,'name').toLowerCase()==='robots').map(tag=>attr(tag,'content')).join(' ');
  const canon=tags(html,'link').filter(tag=>attr(tag,'rel').toLowerCase()==='canonical');
  if(titles.length!==1||!titles[0][1].trim()) errors.push('title');
  if(indexable&&(desc.length!==1||!attr(desc[0],'content').trim())) errors.push('description');
  const editorial=[titles[0]?.[1]||'',...desc.map(tag=>attr(tag,'content'))];
  if(editorial.some(value=>/\uFFFD|\b(?:undefined|null|lorem ipsum|insert title here|placeholder title)\b|\[object Object\]|\{\{[^}]+\}\}|\b(?:TODO|TBD):/i.test(value))) errors.push('unfinished editorial metadata');
  if(indexable&&(canon.length!==1||attr(canon[0],'href')!==url)) errors.push('canonical');
  if(indexable===/\b(?:noindex|none)\b/i.test(robot)) errors.push('robots');
  if((html.match(/<h1\b/gi)||[]).length!==1) errors.push('h1');
  for(const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{JSON.parse(m[1]);}catch{errors.push('JSON-LD');}
  }
  if(indexable){
    // Review hints only: the export cannot establish translation fidelity or
    // decide whether an intentional quote/brand name is a spelling error.
    const body=(html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)||[])[1]||'';
    const content=(body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)||[])[1]||body;
    const words=content.replace(/<(script|style|template|noscript|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|amp|quot|apos|#\d+);/gi,' ').replace(/\s+/g,' ').trim();
    const copyWarnings=[];
    for(const match of words.matchAll(/\b(?:teh|recieve|recieved|seperate|occured|adress|definately|alot|lorem ipsum)\b/gi))copyWarnings.push({kind:'possible spelling or unfinished copy',text:match[0]});
    for(const match of words.matchAll(/\b([A-Za-z]{3,})\s+\1\b/gi))copyWarnings.push({kind:'possible repeated word',text:match[0]});
    const title=titles[0]?.[1]?.trim()||'';
    if(title){const first=titleOwners.get(title);if(first)copyWarnings.push({kind:'duplicate title',otherPage:first});else titleOwners.set(title,url);}
    const links=new Set();
    for(const tag of tags(content,'a')){
      const href=attr(tag,'href').replaceAll('&amp;','&');
      if(!href||href.startsWith('#'))continue;
      try{
        const link=new URL(href,url);
        if(link.origin!==origin||link.pathname.startsWith('/api/')||link.pathname.includes('%')||link.pathname.includes('..'))continue;
        links.add(link.pathname);
      }catch{/* invalid link remains a human review candidate */}
    }
    const unresolved=[];
    for(const path of links){
      if(!linkCache.has(path)){
        const relative=path.replace(/^\/+/,'').replace(/\/+$/,'');
        const files=[join(dir,relative,'index.html'),join(dir,relative+'.html')];
        if(/\.[a-z0-9]+$/i.test(relative))files.push(join(dir,relative));
        const exists=await Promise.any(files.map(file=>access(file).then(()=>true))).catch(()=>false);
        linkCache.set(path,exists);
      }
      if(!linkCache.get(path))unresolved.push(path);
    }
    pageReviews.push({url,title,descriptionLength:attr(desc[0]||'','content').length,wordCount:words.split(/\s+/).filter(Boolean).length,internalLinks:links.size,unresolvedExportLinks:unresolved,copyWarnings:copyWarnings.slice(0,30)});
  }
  if(errors.length) failures.push({url,errors});
}
for(const url of urls){
  const parsed=new URL(url);
  assert.equal(parsed.origin,origin);
  assert.ok(!parsed.search&&!parsed.hash&&!parsed.pathname.includes('..'));
  if(seen.has(url)) failures.push({url,errors:['duplicate sitemap URL']});
  seen.add(url);
  try{await check(await readFile(join(dir,parsed.pathname.replace(/^\/+/,'').replace(/\/?$/,'/'),'index.html'),'utf8'),url,true);}
  catch(e){failures.push({url,errors:['missing export']});}
}
for(const path of ['/auth/','/checkout/','/checkout/status/','/checkout/success/','/orders/request/']){
  try{check(await readFile(join(dir,path.slice(1),'index.html'),'utf8'),origin+path,false);}
  catch{failures.push({url:origin+path,errors:['missing protected export']});}
}
const report={sitemapUrls:urls.length,unique:seen.size,failures,editorialReview:{pages:pageReviews.length,copyWarningPages:pageReviews.filter(p=>p.copyWarnings.length).length,unresolvedLinkPages:pageReviews.filter(p=>p.unresolvedExportLinks.length).length,notes:'Review hints only; unresolved export links can be valid edge redirects. Full linguistic and translated copy review is not automated.',pagesDetail:pageReviews}};
assert.ok(urls.length>0);
await writeFile(process.env.PUBLIC_SEO_REPORT||'/tmp/wecare-seo-report.json',JSON.stringify(report,null,2));
console.log('Static SEO acceptance: '+JSON.stringify({sitemapUrls:urls.length,unique:seen.size,failures:failures.length,examples:failures.slice(0,10)}));
assert.equal(failures.length,0);
