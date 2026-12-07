import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { editorialCardSlot, PUBLIC_SHELF_CARD_PALETTE } from '../src/lib/publicHeroRotation.ts';
import { auditPostHtml } from './blog_archive_audit.mjs';
import { cleanReadingText, parseReadingText, readingText, readingSections, readingContents } from '../src/lib/blog-reading.ts';

test('known migration spaces and hard breaks disappear without decoding arbitrary HTML',()=>{
  assert.equal(cleanReadingText('one&#x20;two&amp;#32;three&nbsp;four'),'one two three four');
  assert.equal(cleanReadingText('&lt;script&gt; &amp; other'),'&lt;script&gt; &amp; other');
  const blocks=parseReadingText('First.\\\n\\\n&#x20;\nSecond C:\\notes.');
  assert.deepEqual(blocks.map(readingText),['First.','Second C:\\notes.']);
});
test('only actual headings create sections and all body blocks stay ordered',()=>{
  const content='Introduction\n## **First section**\nOne\nTwo\n### Smaller heading\nThree\n## Last section\nFour';
  const sections=readingSections([],content,'Original title','Author');
  assert.deepEqual(sections.map(s=>s.heading),['','First section','Last section']);
  assert.deepEqual(sections.flatMap(s=>s.blocks.map(readingText)),parseReadingText(content).map(readingText));
  assert.equal(readingSections([], 'One paragraph\nAnother paragraph','Title','Author').length,1);
});
test('long articles retain every paragraph and get real section anchors',()=>{
  const text=Array.from({length:9},(_,i)=>'## Section '+i+'\n'+Array.from({length:100},(_,j)=>'Paragraph '+i+' '+j).join('\n')).join('\n');
  const sections=readingSections([],text,'Title','Author');
  assert.equal(sections.length,9);
  assert.equal(sections.flatMap(s=>s.blocks).length,909);
  assert.equal(readingContents(sections).length,9);
  assert.equal(new Set(sections.map(s=>s.id)).size,9);
});
test('native list and quote blocks preserve text and ordered-list start',()=>{
  const blocks=parseReadingText('- First\n- Second\n\n3. Third\n4. Fourth\n\n> Quote one\n> Quote two');
  assert.deepEqual(blocks.map(b=>b.type),['BULLETED_LIST','ORDERED_LIST','BLOCKQUOTE']);
  assert.equal(blocks[1].orderedListData.start,3);
  assert.deepEqual(blocks[0].nodes.map(readingText),['First','Second']);
  assert.deepEqual(blocks[2].nodes.map(readingText),['Quote one','Quote two']);
});
test('rich text decoration survives and only exact edge identities are removed',()=>{
  const p=(text,decorations=[])=>({type:'PARAGRAPH',nodes:[{type:'TEXT',textData:{text,decorations}}]});
  const rich=[p('**Title**'),p('**Anew by WECARE.DIGITAL**'),p('A linked phrase',[{type:'LINK',linkData:{link:{url:'https://wecare.digital/'}}}]),p('Anew by WECARE.DIGITAL is mentioned in the article.'),p('**Anew by WECARE.DIGITAL**')];
  const sections=readingSections(rich,'unused fallback','Title','Anew by WECARE.DIGITAL');
  const blocks=sections.flatMap(s=>s.blocks);
  assert.equal(blocks.length,2);
  assert.equal(blocks[0].nodes[0].textData.decorations[0].type,'LINK');
  assert.match(readingText(blocks[1]),/mentioned in the article/);
  assert.equal(rich.length,5);
});

test('standalone Markdown markers and whitespace entities never create blank cards or numbered items',()=>{
  const text='###\n1.\n-\n&#x20;\n### ** **\n1. ** **\n## Real heading\nFirst paragraph\n\nSecond paragraph\n1. First item\n\n1. Second item\n###\n';
  const sections=readingSections([],text,'Title','Author');
  assert.equal(sections.length,1);
  assert.equal(sections[0].heading,'Real heading');
  assert.deepEqual(sections[0].blocks.map(b=>b.type),['HEADING','PARAGRAPH','PARAGRAPH','ORDERED_LIST']);
  assert.deepEqual(sections[0].blocks[3].nodes.map(readingText),['First item','Second item']);
});
test('rich split Markdown prefixes and paragraph breaks preserve decorations',()=>{
  const t=(text,decorations=[])=>({type:'TEXT',textData:{text,decorations}});
  const p=(...nodes)=>({type:'PARAGRAPH',nodes});
  const rich=[p(t('## '),t('Actual subtitle',[{type:'BOLD'}])),p(t('A linked phrase',[{type:'LINK',linkData:{link:{url:'https://wecare.digital/'}}}]),t('\n\nNext paragraph')),p(t('#'),t('##')),p(t('1.')),p(t('2. '),t('List item',[{type:'ITALIC'}])),p(t('3. Another item'))];
  const sections=readingSections(rich,'unused','Title','Author');
  assert.equal(sections[0].heading,'Actual subtitle');
  const blocks=sections[0].blocks;
  assert.deepEqual(blocks.map(b=>b.type),['HEADING','PARAGRAPH','PARAGRAPH','ORDERED_LIST']);
  assert.equal(blocks[0].nodes[0].textData.decorations[0].type,'BOLD');
  assert.equal(blocks[1].nodes[0].textData.decorations[0].type,'LINK');
  assert.equal(readingText(blocks[2]),'Next paragraph');
  assert.equal(blocks[3].orderedListData.start,2);
  assert.equal(blocks[3].nodes.length,2);
  assert.equal(blocks[3].nodes[0].nodes[0].nodes[0].textData.decorations[0].type,'ITALIC');
});
test('empty rich wrappers vanish, authored h4 stays below h3 and list paragraphs remain separate',()=>{
  const t=text=>({type:'TEXT',textData:{text}});
  const p=text=>({type:'PARAGRAPH',nodes:[t(text)]});
  const h=(level,text)=>({type:'HEADING',headingData:{level},nodes:[t(text)]});
  const rich=[h(3,'###'),{type:'ORDERED_LIST',nodes:[{type:'LIST_ITEM',nodes:[p('1.')]}]},h(3,'Main section'),h(4,'Actual subheading'),{type:'ORDERED_LIST',orderedListData:{start:5},nodes:[{type:'LIST_ITEM',nodes:[p('First paragraph'),p('Second paragraph')]},{type:'LIST_ITEM',nodes:[p('&#x20;')]}]}];
  const sections=readingSections(rich,'unused','Title','Author');
  assert.equal(sections.length,1);
  assert.equal(sections[0].heading,'Main section');
  assert.equal(sections[0].blocks[1].headingData.level,4);
  const list=sections[0].blocks[2];
  assert.equal(list.orderedListData.start,5);
  assert.equal(list.nodes.length,1);
  assert.equal(list.nodes[0].nodes.length,2);
  assert.deepEqual(readingSections([h(2,'###')],'Actual fallback','Title','Author')[0].blocks.map(readingText),['Actual fallback']);
});

test('stable varied post starts use all five pairs exactly once per cycle',()=>{
  const slugs=Array.from({length:100},(_,i)=>'editorial-article-'+i);
  assert.equal(new Set(slugs.map(slug=>editorialCardSlot(slug,0))).size,5);
  for(const slug of slugs){
    const slots=Array.from({length:10},(_,index)=>editorialCardSlot(slug,index));
    assert.equal(new Set(slots.slice(0,5)).size,5);
    assert.deepEqual(slots.slice(0,5),slots.slice(5));
    assert.deepEqual(slots,Array.from({length:10},(_,i)=>editorialCardSlot(slug,i)));
    for(let i=1;i<slots.length;i++)assert.notEqual(slots[i-1],slots[i]);
  }
});
test('editorial pastel fills clear AAA and accent-backed labels clear AA with shared forest ink',()=>{
  const css=readFileSync(new URL('../src/styles/tokens.css',import.meta.url),'utf8');
  const token=name=>css.match(new RegExp(name+':\\s*([^;]+);'))?.[1].trim();
  const resolve=value=>value?.startsWith('var(')?resolve(token(value.slice(4,-1))):value;
  const rgb=value=>{
    const v=resolve(value);
    if(v.startsWith('#'))return v.slice(1).match(/../g).map(x=>parseInt(x,16));
    const m=v.match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
    assert.ok(m,'Expected a shared color: '+v);
    const alpha=Number(m[4]??1),background=rgb(token('--bg'));
    return [1,2,3].map((n,i)=>Number(m[n])*alpha+background[i]*(1-alpha));
  };
  const luminance=c=>c.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
  const ink=rgb(token('--public-text'));
  assert.deepEqual(ink,[26,58,42]);
  for(const role of ['--public-heading','--public-body','--public-brand-green'])assert.deepEqual(rgb(token(role)),ink);
  for(const pair of PUBLIC_SHELF_CARD_PALETTE){
    assert.ok(contrast(ink,rgb(pair.fill))>=7,'Insufficient AAA fill contrast '+pair.fill);
    assert.ok(contrast(ink,rgb(pair.accent))>=4.5,'Insufficient AA accent-label contrast '+pair.accent);
  }
});

test('a long migrated one-paragraph article gets readable sentence-boundary paragraphs with no invented headings',()=>{
  const sentences=Array.from({length:14},(_,i)=>'Sentence '+(i+1)+' explains why a person can consider different perspectives and make a choice without changing the original meaning.');
  const original=sentences.join(' ');
  const sections=readingSections([],original,'Article title','Author');
  assert.equal(sections.length,1);
  assert.equal(sections[0].heading,'');
  const blocks=sections[0].blocks;
  assert.ok(blocks.length>=3);
  assert.ok(blocks.every(b=>b.type==='PARAGRAPH'));
  assert.equal(blocks.map(readingText).join(' '),original);
  assert.equal(blocks[0].nodes[0].textData.text.includes('Sentence 1 '),true);
  const rich=[{type:'PARAGRAPH',nodes:[{type:'TEXT',textData:{text:original,decorations:[]}}]}];
  assert.deepEqual(readingSections(rich,'unused','Article title','Author').flatMap(s=>s.blocks.map(readingText)),blocks.map(readingText));
});
test('authored paragraph boundaries, headings, links, and short or non-prose content are not reflowed',()=>{
  const long=Array.from({length:14},(_,i)=>'Sentence '+(i+1)+' is a sufficiently long example of continuous prose with several words and a clear ending.').join(' ');
  const structured=readingSections([], '## Actual heading\n'+long+'\nSecond authored paragraph.','Title','Author');
  assert.equal(structured[0].heading,'Actual heading');
  assert.equal(structured[0].blocks.length,3);
  assert.equal(readingText(structured[0].blocks[1]),long);
  const linked=[{type:'PARAGRAPH',nodes:[{type:'TEXT',textData:{text:long,decorations:[{type:'LINK',linkData:{link:{url:'https://wecare.digital/'}}}]}}]}];
  assert.equal(readingSections(linked,'unused','Title','Author')[0].blocks.length,1);
  assert.equal(readingSections([], 'Short text. Second sentence.','Title','Author')[0].blocks.length,1);
  const noStops=Array.from({length:160},()=> 'word').join(' ');
  assert.equal(readingSections([],noStops,'Title','Author')[0].blocks.length,1);
});
test('long plain prose reflow does not break abbreviations or lose punctuation',()=>{
  const sentence='Dr. Morgan considers a decision carefully before making it. A separate sentence gives the reader a complete explanation.';
  const original=Array.from({length:9},()=>sentence).join(' ');
  const blocks=readingSections([],original,'Title','Author')[0].blocks;
  assert.ok(blocks.length>1);
  assert.equal(blocks.map(readingText).join(' '),original);
  assert.ok(blocks.every(b=>!readingText(b).endsWith('Dr.')));
});

test('static archive audit checks source identity, card count and actual palette without treating no subheading as a failure',()=>{
  const slug='sample-editorial';
  const pair=PUBLIC_SHELF_CARD_PALETTE[editorialCardSlot(slug,0)];
  const post={slug,title:'A & B',content:'First paragraph.\nSecond paragraph.'};
  const html='<article class="article-shell"><h1 class="post-title">A &amp; B</h1><div data-public-reading-cards=""><div class="reading-card" data-article-card-slot="'+editorialCardSlot(slug,0)+'" style="--blog-card-fill:'+pair.fill+';--blog-card-accent:'+pair.accent+'"><p>First paragraph.</p><p>Second paragraph.</p></div></div></article><script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{post}}})+'</script>';
  const row=auditPostHtml(html,'post/'+slug+'/index.html');
  assert.deepEqual(row.failures,[]);
  assert.deepEqual(row.review,[]);
  assert.equal(row.paragraphs,2);
  assert.equal(row.cards,1);
  assert.ok(auditPostHtml(html.replace('--blog-card-fill:'+pair.fill,'--blog-card-fill:#000000'),'post/'+slug+'/index.html').failures.length);
  assert.ok(auditPostHtml(html,'post/wrong/index.html').failures.length);
});
