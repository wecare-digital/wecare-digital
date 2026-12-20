#!/usr/bin/env node
/**
 * Exhaustive SEO check of the local static export. No production crawling,
 * private page access or customer data. Build with the repository's npm build.
 */
import assert from 'node:assert/strict';
import {readFile,writeFile,lstat,stat,readdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {isPublicRoute,isIndexableHtml} from './public-sitemap-policy.mjs';
const dir=resolve(process.argv[2]||'out');
// These retired discovery files must never be published again. The normal
// missing-file route supplies HTTP 404 and the browser's Home handoff.
for(const name of ['llms.txt','llms-full.txt']){
  try{await lstat(join(dir,name));}
  catch(error){if(error.code==='ENOENT')continue;throw error;}
  throw new Error('Retired discovery artifact found in export: '+name);
}
// The removed route must not exist as a static page or a redirect artifact.
for(const name of ['elsewhere/air','elsewhere/air.html','relay-os','relay-os.html','sutra','sutra.html','shop/elsewhere-air','shop/elsewhere-air.html','shop/file-assist','shop/file-assist.html']){
  try{await lstat(join(dir,name));}
  catch(error){if(error.code==='ENOENT')continue;throw error;}
  throw new Error('Retired Flight predecessor artifact found in export: '+name);
}
const xml=await readFile(join(dir,'sitemap.xml'),'utf8');
assert.doesNotMatch(xml,/\/elsewhere\/air(?:\/|<)|\/relay-os(?:\/|<)|\/sutra(?:\/|<)|\/shop\/elsewhere-air(?:\/|<)|\/shop\/file-assist(?:\/|<)/);
const urls=[...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map(m=>m[1].replaceAll('&amp;','&'));
const failures=[];
const origin='https://wecare.digital';
const seen=new Set();
const catalogue=JSON.parse(await readFile(new URL('../config/public-pages.json',import.meta.url),'utf8'));
const registered=new Set(catalogue.pages.map(p=>p.path.replace(/\/$/,'')||'/'));
assert.ok(registered.size>=5,'Public registration unexpectedly empty');
for(const route of registered){
  assert.ok(isPublicRoute(route,registered),'Non-public registered route: '+route);
  assert.ok((await stat(join(dir,route.slice(1),'index.html'))).isFile(),'Missing registered export: '+route);
}
function tags(html,name){return [...html.matchAll(new RegExp('<'+name+'\\b[^>]*>','gi'))].map(m=>m[0]);}
function attr(tag,name){return new RegExp('\\b'+name+'=["\\x27]([^"\\x27]*)["\\x27]','i').exec(tag)?.[1]||'';}
function check(html,url,indexable,requireMetadata=indexable){
  const errors=[];
  const titles=[...html.matchAll(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/gi)];
  const desc=tags(html,'meta').filter(tag=>attr(tag,'name').toLowerCase()==='description');
  const robot=tags(html,'meta').filter(tag=>attr(tag,'name').toLowerCase()==='robots').map(tag=>attr(tag,'content')).join(' ');
  const canon=tags(html,'link').filter(tag=>attr(tag,'rel').toLowerCase()==='canonical');
  if(titles.length!==1||!titles[0][1].trim()) errors.push('title');
  const roots=tags(html,'html');
  if(roots.length!==1||!/^en(?:-IN)?$/i.test(attr(roots[0],'lang'))||attr(roots[0],'dir')!=='ltr') errors.push('default page language');
  const editorial=[...titles.map(m=>m[1]),...desc.map(tag=>attr(tag,'content'))];
  // Metadata must never contain broken encodings or template tokens. General
  // grammar/translation quality still needs human review; do not guess names.
  if(editorial.some(value=>/\uFFFD|\b(?:undefined|null)\b|\[object Object\]|\{\{[^}]+\}\}/i.test(value))) errors.push('editorial metadata');
  if(requireMetadata&&(desc.length!==1||!attr(desc[0],'content').trim())) errors.push('description');
  if(requireMetadata&&(canon.length!==1||attr(canon[0],'href')!==url)) errors.push('canonical');
  if(indexable===/\b(?:noindex|none)\b/i.test(robot)) errors.push('robots');
  if((html.match(/<h1\b/gi)||[]).length!==1) errors.push('h1');
  for(const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{JSON.parse(m[1]);}catch{errors.push('JSON-LD');}
  }
  if(errors.length) failures.push({url,errors});
}
for(const url of urls){
  const parsed=new URL(url);
  assert.equal(parsed.origin,origin);
  assert.ok(!parsed.search&&!parsed.hash&&!parsed.pathname.includes('..'));
  const route=parsed.pathname.replace(/\/$/,'')||'/';
  if(!isPublicRoute(route,registered)) failures.push({url,errors:['not a current public route']});
  if(seen.has(url)) failures.push({url,errors:['duplicate sitemap URL']});
  seen.add(url);
  try{
    const html=await readFile(join(dir,parsed.pathname.replace(/^\/+/,'').replace(/\/?$/,'/'),'index.html'),'utf8');
    if(!isIndexableHtml(html,route)) failures.push({url,errors:['not a self-canonical indexable page']});
    check(html,url,true);
  }
  catch(e){failures.push({url,errors:['missing export']});}
}
for(const route of registered){
  const url=origin+(route==='/'?'/':route+'/');
  if(!seen.has(url)) failures.push({url,errors:['registered public page missing from sitemap']});
}
// Public discovery and editorial verification are independent. Compare the
// sitemap against the whole catalogue, including any accidentally omitted page.
const guides=JSON.parse(await readFile(new URL('../src/content/visaProducts.json',import.meta.url),'utf8'));
const guideUrls=new Set(guides.map(g=>origin+g.path));
assert.equal(guides.length,250);
assert.equal(guideUrls.size,250,'Expected 250 distinct Visa guides');
for(const {path} of guides){
  assert.match(path,/^\/elsewhere\/visa\/[a-z0-9][a-z0-9-]*\/$/);
  const url=origin+path;
  if(!seen.has(url)) failures.push({url,errors:['public Visa guide missing from sitemap']});
  const html=await readFile(join(dir,path.slice(1),'index.html'),'utf8');
  if(!seen.has(url)) check(html,url,true,true);
  const directives=tags(html,'meta').filter(tag=>attr(tag,'name').toLowerCase()==='robots').map(tag=>attr(tag,'content'));
  if(directives.length!==1||!/^index, follow(?:,|$)/.test(directives[0])) failures.push({url,errors:['expected one public robots directive']});
  if(!html.includes('Guide review pending.')) failures.push({url,errors:['missing pending-review notice']});
}
for(const file of await readdir(dir,{recursive:true})){
  if(!file.endsWith('/index.html')) continue;
  const route='/'+file.slice(0,-'/index.html'.length);
  const url=origin+route+'/';
  if(isPublicRoute(route,registered)&&!seen.has(url)) failures.push({url,errors:['public export omitted from sitemap']});
  if(/^\/(?:ws|vault)(?:\/|$)/.test(route)){
    const html=await readFile(join(dir,file),'utf8');
    if(!tags(html,'meta').some(tag=>attr(tag,'name').toLowerCase()==='robots'&&/\bnoindex\b/i.test(attr(tag,'content')))){
      failures.push({url,errors:['protected export missing noindex']});
    }
  }
}
// Verify the whole Shop export, even HTML excluded from the sitemap. A
// duplicate with a canonical tag to another page used to pass the sitemap
// check; now every emitted Shop detail must be self-canonical and listed.
for (const entry of await readdir(join(dir,'shop'),{withFileTypes:true})) {
  if (entry.isFile() && entry.name.endsWith('.html') && entry.name !== 'index.html') {
    failures.push({url:origin+'/shop/'+entry.name,errors:['unexpected Shop HTML export']});
    continue;
  }
  if (!entry.isDirectory()) continue;
  const route='/shop/'+entry.name;
  try {
    const html=await readFile(join(dir,'shop',entry.name,'index.html'),'utf8');
    if (!isIndexableHtml(html,route) || !seen.has(origin+route+'/')) {
      failures.push({url:origin+route+'/',errors:['duplicate or unregistered Shop detail export']});
    }
  } catch (error) {
    if (error.code!=='ENOENT') throw error;
    failures.push({url:origin+route+'/',errors:['unexpected Shop export directory']});
  }
}
for(const path of ['/auth/','/checkout/','/checkout/status/','/checkout/success/','/orders/request/']){
  if(seen.has(origin+path)) failures.push({url:origin+path,errors:['private page in sitemap']});
  try{check(await readFile(join(dir,path.slice(1),'index.html'),'utf8'),origin+path,false);}
  catch{failures.push({url:origin+path,errors:['missing protected export']});}
}
const report={sitemapUrls:urls.length,unique:seen.size,failures};
assert.ok(urls.length>0);
await writeFile(process.env.PUBLIC_SEO_REPORT||join(tmpdir(),'wecare-seo-report.json'),JSON.stringify(report,null,2));
console.log('Static SEO acceptance: '+JSON.stringify({sitemapUrls:urls.length,unique:seen.size,failures:failures.length,examples:failures.slice(0,10)}));
assert.equal(failures.length,0);
