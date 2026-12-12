import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { readActivityMode, readMatterCountTool, publicControlShareUrl } from '../src/lib/publicControlRoutes.ts';
import { MATTERCOUNT_TOOLS } from '../src/content/mattercountTools.ts';
import { rankPickerOptions } from '../src/lib/navigationSearch.ts';

const origin = 'https://wecare.digital';
test('share only a valid public tool or travel mode; strip all other inputs', () => {
  for (const tool of MATTERCOUNT_TOOLS) {
    const base = origin + '/atmos/mattercount/';
    assert.equal(publicControlShareUrl(base, base + '?tool=' + tool.id + '&case=private&query=secret#draft'), base + '?tool=' + tool.id);
  }
  const travel = origin + '/elsewhere/activities/';
  assert.equal(publicControlShareUrl(travel, travel + '?mode=car&query=private'), travel + '?mode=car');
  for (const query of ['?mode=bus','?mode=car&mode=hotels','?mode=private','?query=private']) assert.equal(publicControlShareUrl(travel, travel + query), travel);
  assert.equal(publicControlShareUrl(origin + '/orders/', origin + '/orders/?tool=cases&order=private'), origin + '/orders/');
  assert.equal(publicControlShareUrl(travel, origin + '/atmos/mattercount/?tool=cases'), travel);
  assert.equal(readActivityMode('?mode=hotels'), 'hotels');
  assert.equal(readActivityMode('?mode=bus'), 'activities');
  assert.equal(readActivityMode('?mode=car&mode=hotels'), 'activities');
  assert.equal(readMatterCountTool('?tool=scope-3-inventory'), 'scope-3-inventory');
  assert.equal(readMatterCountTool('?tool=cases&tool=reports'), 'overview');
  assert.equal(readMatterCountTool('?tool=private'), 'overview');
});
test('local navigation ranks known features rather than querying a provider', () => {
  const items = [{id:'scope',label:'Scope 3',description:'Value chain',keywords:['carbon','supply chain']},{id:'energy',label:'Energy',description:'Energy savings',keywords:['electricity']}];
  const matches = rankPickerOptions(items,'carbon',item=>item.label,item=>[item.description,...item.keywords],item=>item.id);
  assert.deepEqual(matches.map(item=>item.id), ['scope']);
});
test('products and gallery reuse one shelf; old grid rules are removed', () => {
  const read = path => readFileSync(path,'utf8');
  const shelf = read('src/components/public/PublicControlShelf.tsx');
  const css = read('src/styles/public-interactions.css');
  for (const source of ['src/pages/atmos/mattercount.tsx','src/components/ElsewhereTravelAssistant.tsx','src/components/workspace/platform/PublicDesignReference.tsx']) assert.match(read(source), /<PublicControlShelf/);
  assert.match(shelf,/PUBLIC_SHELF_CARD_PALETTE/);
  assert.match(shelf,/PublicSearchAccessories/);
  assert.match(shelf,/PublicProgressSlider/);
  assert.match(shelf,/rankPickerOptions/);
  assert.match(shelf,/<PublicSearchLabel>\{item.contextLabel\}<\/PublicSearchLabel>/);
  assert.match(shelf,/pcs-tab-name[\s\S]*\{item.label\}/);
  assert.match(shelf,/\[item.contextLabel, item.description/);
  assert.match(shelf,/preventScroll: true/);
  assert.match(css,/\.pcs-track\{display:flex;flex-wrap:nowrap/);
  assert.match(css,/\.tab-btn\[aria-selected="true"\]::after/);
  assert.doesNotMatch(read('src/pages/atmos/mattercount.tsx'),/\.mc-tabs/);
  assert.doesNotMatch(read('src/components/ElsewhereTravelAssistant.tsx'),/\.eta-tabs/);
});
