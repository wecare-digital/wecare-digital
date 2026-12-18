/** Exhaustive SSR archive inspection. No external requests or content mutations. */
import { readingSections, cleanReadingText, readingText } from '../src/lib/blog-reading.ts';
import { editorialCardSlot, PUBLIC_SHELF_CARD_PALETTE } from '../src/lib/publicHeroRotation.ts';

const decode = s => s.replace(/&(?:#(x[0-9a-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (m,n)=>{
  if(n){const code=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return code>=0&&code<=0x10ffff?String.fromCodePoint(code):m;}
  return ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' '})[m.toLowerCase()]||m;
});
const removeAll=(s,re)=>{let prev;do{prev=s;s=s.replace(re,'');}while(s!==prev);return s;};
const strip = s => decode(removeAll(removeAll(s,/<!--[\s\S]*?-->/g),/<[^>]*>/g));
const norm = s => cleanReadingText(s).replace(/\s+/g,' ').trim();
const attrs = (tag,name) => new RegExp('(?:^|\\s)'+name+'="([^"]*)"').exec(tag)?.[1]??null;
const tags = html => [...html.matchAll(/<[a-z][\w:-]*\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)].map(m=>m[0]);
function innerElement(html,predicate){
  const all=/<(\/?)([a-z][\w:-]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  let start=-1,kind='',depth=0;
  for(const m of html.matchAll(all)){
    const closing=!!m[1],name=m[2].toLowerCase();
    if(start<0){if(!closing&&predicate(m[0])){start=m.index+m[0].length;kind=name;depth=1;}continue;}
    if(name===kind){depth+=closing?-1:1;if(depth===0)return html.slice(start,m.index);}
  }
  return null;
}
const hasAttr=(tag,name)=>attrs(tag,name)!==null;
const hasClass=(tag,name)=>(attrs(tag,'class')||'').split(/\s+/).includes(name);
const markerOnly = value => /^(?:(?:#{1,6}|[-+*]|\d+[.)]|>)\s*)?(?:[*_#\\\s]*)$/.test(value);
const words = value=>norm(value).split(/\s+/).filter(Boolean).length;

export function auditPostHtml(html,path){
  const failures=[],review=[];
  const fail=(s)=>failures.push(s);
  let post;
  try{
    const data=html.match(/<script\b[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
    post=JSON.parse(data?.[1]||'{}')?.props?.pageProps?.post;
  }catch{fail('Invalid Next page data');}
  const expectedSlug=path.split('/')[1];
  if(!post||post.slug!==expectedSlug)return {path,failures:[...failures,'Missing or incorrect article payload'],review};
  const clean=removeAll(html,/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi);
  const article=innerElement(clean,tag=>hasClass(tag,'article-shell'));
  if(article===null)return {path,failures:[...failures,'Missing article shell'],review};
  const content=innerElement(article,tag=>hasAttr(tag,'data-public-reading-cards'));
  if(content===null)return {path,failures:[...failures,'Missing reading content'],review};
  const title=innerElement(article,tag=>/^<h1\b/i.test(tag)&&hasClass(tag,'post-title'));
  if(title===null||norm(strip(title))!==norm(post.title||''))fail('Primary article title mismatch');
  const sections=readingSections(post.richContent?.nodes||[],post.content||'',post.title,cleanReadingText(post.authorName||'Anew by WECARE.DIGITAL').trim()||'Anew by WECARE.DIGITAL');
  const cards=tags(content).filter(tag=>hasAttr(tag,'data-article-card-slot'));
  if(!cards.length||cards.length!==sections.length)fail('Missing or extra article cards');
  for(const [index,card] of cards.entries()){
    const slot=editorialCardSlot(post.slug,index),pair=PUBLIC_SHELF_CARD_PALETTE[slot],style=attrs(card,'style')||'';
    if(Number(attrs(card,'data-article-card-slot'))!==slot||!style.includes('--blog-card-fill:'+pair.fill)||!style.includes('--blog-card-accent:'+pair.accent))fail('Incorrect article color slot '+index);
  }
  const visible=norm(strip(content.replace(/<\/(?:p|h[2-6]|li|blockquote|div)>/gi,' ')));
  if(!visible)fail('Empty rendered body');
  const paragraphCount=tags(content).filter(t=>/^<p\b/i.test(t)).length;
  const headings=tags(content).filter(t=>/^<h[2-6]\b/i.test(t)).length;
  const bodyWords=words(visible);
  if(bodyWords>=140&&paragraphCount===1&&!headings)review.push('Long single paragraph');
  if(bodyWords>=700&&!headings)review.push('Long article without authored section headings');
  for(const m of content.matchAll(/<(p|h[2-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)){
    if(markerOnly(norm(strip(m[2]))))review.push('Empty or literal formatting marker');
  }
  // A comparison with the actual section model detects possible missing text,
  // while leaving punctuation/inline Markdown differences for editorial review.
  const expected=norm(sections.flatMap(section=>section.blocks.map(readingText)).join(' '));
  const lexical=s=>s.toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+/gu)?.join(' ')||'';
  if(lexical(expected)!==lexical(visible))review.push('Rendered text versus section-model token comparison requires review');
  const related=tags(article).filter(tag=>hasClass(tag,'post-related-card'));
  for(const [i,card] of related.entries()){
    if(Number(attrs(card,'data-post-card-slot'))!==editorialCardSlot(post.slug,sections.length+2+i))fail('Incorrect recommendation color slot');
  }
  return {path,words:bodyWords,paragraphs:paragraphCount,headings,cards:cards.length,related:related.length,failures,review:[...new Set(review)]};
}
