#!/usr/bin/env node
/**
 * Default static-export editorial audit. Heuristics are advisory: proper names,
 * quotations and regional vocabulary require human review. No live customer
 * data, translation service, external API or automatic content rewriting.
 */
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve,relative} from 'node:path';
import {tmpdir} from 'node:os';
import {exportedRoutes,extractExportLinks,reviewExportLinks} from './export_link_review.mjs';
import {editorialText,repeatedWords,americanEnglishReview} from './export_editorial_text.mjs';
import {auditPostHtml} from './blog_archive_audit.mjs';

const root=resolve(process.argv[2]||'out');
const typos=/\b(?:recieve|recieved|seperate|occured|definately|sucessful|sucessfully|adress|grammer|accomodation|enviroment|tommorow)\b/gi;


const findings=[];
let pages=0;
const files=[],pageLinks=[],blogRows=[];
function report(path,kind,pattern,value) {
  const words=[...value.matchAll(pattern)].map(m=>m[0].toLowerCase());
  if(words.length) findings.push({path,kind,count:words.length,terms:[...new Set(words)].sort()});
}
async function walk(dir) {
  for(const entry of await readdir(dir,{withFileTypes:true})) {
    const file=join(dir,entry.name);
    if(entry.isDirectory()) {
      if(!['_next','node_modules'].includes(entry.name)) await walk(file);
      continue;
    }
    if(!entry.isFile()) continue;
    const path=relative(root,file).split('\\').join('/');
    files.push(path);
    if(!entry.name.endsWith('.html')) continue;
    pages++;
    const html=await readFile(file,'utf8');
    if(/^post\/[^/]+\/index\.html$/.test(path)) blogRows.push(auditPostHtml(html,path));
    const clean=html.replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|pre|code|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
    pageLinks.push({path,links:extractExportLinks(clean)});
    const labels=[...clean.matchAll(/\b(?:aria-label|placeholder|alt|title|content)=["']([^"']*)["']/gi)].map(m=>m[1]);
    const copy=clean.replace(/<[^>]*>/g,' ');
    const values=[copy,...labels].map(s=>editorialText(s).replace(/\b(?:https?:\/\/|mailto:)\S+/gi,' '));
    for(const value of values) {
      report(path,'spelling',typos,value);
      report(path,'repeated word',repeatedWords,value);
      report(path,'American English review',americanEnglishReview,value);
    }
  }
}
await walk(root);
if(!pages) throw new Error('No exported HTML pages to audit');
const routes=exportedRoutes(files);
const linkReview=pageLinks.map(({path,links})=>({path,...reviewExportLinks(path,links,routes)}));
const unresolvedPages=linkReview.filter(row=>row.unresolved.length).length;
const output=process.env.PUBLIC_COPY_REPORT||join(tmpdir(),'wecare-copy-report.json');
await writeFile(output,JSON.stringify({pages,findings,linkReview,unresolvedPages,reviewRequired:findings.length>0||unresolvedPages>0},null,2));
console.log('Static editorial audit: '+JSON.stringify({pages,findings:findings.length,unresolvedPages,report:output}));

const blogFailures=blogRows.filter(row=>row.failures.length);
const blogReport={posts:blogRows.length,failures:blogFailures,review:blogRows.filter(row=>row.review.length).map(({path,review})=>({path,review})),rows:blogRows};
const blogOutput=process.env.PUBLIC_BLOG_STATIC_REPORT||join(tmpdir(),'wecare-blog-static-report.json');
await writeFile(blogOutput,JSON.stringify(blogReport,null,2));
console.log('Blog archive static audit: '+JSON.stringify({posts:blogRows.length,failures:blogFailures.length,review:blogReport.review.length,examples:blogFailures.slice(0,8),report:blogOutput}));
if(!blogRows.length||blogFailures.length)throw new Error('Blog archive static audit failed');
if(unresolvedPages){
  const examples=linkReview.filter(row=>row.unresolved.length).slice(0,12).map(({path,unresolved})=>({path,unresolved}));
  console.error('Unresolved exported destinations: '+JSON.stringify(examples));
  throw new Error('Resolve or remove unverified internal and unsafe links before release');
}
