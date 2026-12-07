import assert from 'node:assert/strict';
import { test } from 'node:test';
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
