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

test('MatterCount file fields and report tables use shared public styles',()=>{
  const read=path=>readFileSync(path,'utf8');
  for(const path of ['src/components/greenLedger/EnergyCalculator.tsx','src/components/greenLedger/CbamPack.tsx','src/components/greenLedger/PermitTracker.tsx','src/components/greenLedger/Scope12Inventory.tsx','src/components/greenLedger/Scope3Inventory.tsx','src/components/greenLedger/ResourceLedger.tsx','src/components/mattercount/CasesWorkspace.tsx','src/components/mattercount/CloudCasesPanel.tsx','src/components/mattercount/CloudRecordsPanel.tsx','src/components/mattercount/DocumentReview.tsx','src/components/mattercount/FactorEstimate.tsx','src/components/mattercount/IndustrialWorkspace.tsx','src/components/mattercount/ReportingWorkspace.tsx','src/components/mattercount/EnvironmentalProgramme.tsx','src/components/mattercount/CbamCalculation.tsx','src/components/mattercount/CbamCertificate.tsx']){
    const src=read(path);
    assert.match(src,/<div className="public-outlined-field" data-public-integrated-field=""><label[^>]*>[^<]*<\/label>\s*<input\b(?=[\s\S]*?type="file")/,path);
  }
  assert.match(read('src/components/greenLedger/Scope3QuantityHelper.tsx'),/<Select[^>]*label="Quantity method"/);
  const styles=read('src/components/greenLedger/GreenLedgerStyles.tsx');
  assert.match(styles,/\[data-public-table-frame\]/);
  assert.doesNotMatch(styles,/\.gl-table thead th\{background:var\(--gl-forest\)/);
  assert.match(styles,/\.gl-table\.gl-table-wide\{min-width:0!important\}/);
});
