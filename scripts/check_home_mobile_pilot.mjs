import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publicMenuGeometry, menuViewportWithinPane } from '../src/lib/publicMenuGeometry.ts';
import { authCountryPanelGeometry } from '../src/lib/authCountryPanelGeometry.ts';
import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
const base={viewport:{left:0,top:0,width:720,height:900},anchor:{left:180,right:226,bottom:72},headerBottom:96,direction:'ltr',safeLeft:16,safeRight:16,safeBottom:0};
const segments=[{left:0,width:350},{left:370,width:350}];
const left=publicMenuGeometry({...base,horizontalSegments:segments});
assert.equal(left.columns,1);assert.equal(left.left,16);assert.equal(left.left+left.width,334,'Menu must end inside left fold pane');
const right=publicMenuGeometry({...base,direction:'rtl',anchor:{left:494,right:540,bottom:72},horizontalSegments:segments});
assert.equal(right.left,386);assert.equal(right.left+right.width,704);
const zoom=publicMenuGeometry({...base,viewport:{left:400,top:0,width:200,height:400},horizontalSegments:segments});
assert.equal(zoom.left,416);assert.equal(zoom.left+zoom.width,584);
const normal=publicMenuGeometry(base);assert.equal(normal.width,688);
for(const width of [768,820,844,900,1024,1440]){
  const g=publicMenuGeometry({...base,viewport:{...base.viewport,width}});
  assert.equal(g.columns,3,`Wide unfolded viewport ${width} retains all three columns`);
  assert.ok(g.left>=0&&g.left+g.width<=width);
}
const invalid=publicMenuGeometry({...base,horizontalSegments:[{left:0,width:0},{left:NaN,width:350}]});
assert.deepEqual(invalid,normal);
const foldViewport={left:0,top:0,width:740,height:900};
const foldPanes=[{left:0,width:358},{left:382,width:358}];
for(const [anchor,expected] of [[{left:220,right:264,top:250,bottom:294},[0,358]],[{left:520,right:564,top:250,bottom:294},[382,740]]]){
  const v=menuViewportWithinPane(foldViewport,anchor,foldPanes);
  const popup=authCountryPanelGeometry({layoutWidth:740,layoutHeight:900,viewportLeft:v.left,viewportTop:v.top,viewportWidth:v.width,viewportHeight:v.height,anchor,rtl:false});
  assert.ok(popup.left>=expected[0]&&popup.left+popup.width<=expected[1],'Order Action popup must not cross a fold hinge');
}
assert.deepEqual(menuViewportWithinPane(foldViewport,{left:100,right:144},[]),foldViewport);
console.log('Fold-pane geometry: Header and Orders action popup scenarios passed');

const header=readFileSync('src/components/Header.tsx','utf8');
const pilot=readFileSync('src/components/public/HomeMobilePilotStyles.tsx','utf8');
const tokens=readFileSync('src/styles/tokens.css','utf8');
const actionMenu=readFileSync('src/components/orders/OrderActionsMenu.tsx','utf8');
for(const source of [header,actionMenu]){
  assert.ok(has(source, 'font-size:var(--public-menu-row-size)'),'Both menus consume the same row scale');
  assert.ok(has(source, 'font-size:var(--public-menu-search-size)'),'Both menus consume the same search scale');
  assert.ok(has(source, 'var(--public-menu-row-height)'),'Both menus consume the same minimum row height');
}
assert.ok(has(tokens, '--public-menu-row-size: 1.375rem;')&&has(tokens, '--public-menu-row-size: 1.25rem;')&&has(tokens, '--public-menu-row-size: 1.1875rem;'));
assert.ok(has(header, "'nav-item nav-family-label nav-section-toggle'") && has(header, "'nav-group-label nav-category-disclosure'"),'Interactive section disclosures are navigation rows');
assert.ok(has(header, '--public-nav-heading-size:17px'),'Only genuine category labels retain the category scale');
assert.doesNotMatch(pilot,/header\.hdr \.nav-menu/,'Navigation must be shared, not Home route-local');
assert.doesNotMatch(header,/const horizontalSegments = router\.pathname/,'Public navigation must use fold pane geometry on every route');
console.log('Unified public menu source contracts passed');

const verticalSegments=[{top:0,height:420},{top:450,height:450}];
const upper=publicMenuGeometry({...base,verticalSegments});
assert.ok(upper.top+upper.maxHeight<=420 && upper.maxHeight>0);
const lower=publicMenuGeometry({...base,verticalSegments,anchor:{...base.anchor,top:480,bottom:526}});
assert.ok(lower.top>=450 && lower.top+lower.maxHeight<=900);
assert.deepEqual(publicMenuGeometry({...base,verticalSegments:[{top:NaN,height:0}]}),normal);
