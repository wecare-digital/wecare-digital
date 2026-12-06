// Dependency-free release contract for shared public progress controls.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const read = path => readFileSync(path,'utf8');
const control=read('src/components/PublicProgress.tsx');
const tokens=read('src/styles/tokens.css');
for (const token of ['--public-progress-height: 8px;','--public-progress-gap: 4px;','--public-progress-track: #e9ede4;','--public-progress-handle-width: 8px;','--public-progress-handle-height: 20px;','--public-progress-handle-radius: 3px;']) assert.ok(tokens.includes(token),token);
assert.ok(control.includes('className="public-progress-native" type="range"'));
assert.ok(control.includes('aria-label={ label } aria-valuetext={ valueText }'));
assert.ok(control.includes('public-progress-native:focus-visible+.public-progress-visual'));
assert.ok(control.includes('min-height:44px'));
assert.ok(control.includes('var(--public-progress-handle-radius,3px);border:0;box-shadow:none'));
assert.ok(control.includes('forced-colors:active'));
assert.ok(control.includes('start > 0 &&') && control.includes('fill > 0 &&') && control.includes('end > 0 &&'));
const pager=read('src/components/Pager.tsx');
assert.ok(pager.includes('<PublicProgressIndicator') && pager.includes('<details className="pager-picker">') && pager.includes('href={ hrefFor( n ) }'));
assert.ok(pager.includes("rel={ n === page - 1 ? 'prev' : n === page + 1 ? 'next'"));
assert.ok(!pager.includes('className="pager-arrow"'));
for(const [name,forbidden] of [['ProductBlogPanel','className="pbp-arrow"'],['VayuLokForecastRail','vl-forecast-arrow'],['VayuLokTimeSlider','aria-label="Previous reading"'],['VayuLokMapLayerControl','type="range"']]) {
  const source=read('src/components/'+name+'.tsx');
  assert.ok(source.includes('<PublicProgressSlider'),name);
  assert.ok(!source.includes(forbidden),name+' redundant control');
}
// Shop now uses the approved responsive catalogue grid rather than a scroll rail.
// Keep its search, catalogue semantics and crawlable detail links under regression coverage.
const shop=read('src/components/ShopListingView.tsx');
for (const fragment of ['<BlogSearch','className="shop-grid"','display:grid;grid-template-columns:repeat(auto-fit','visible.map( listing =>','className="shop-card-action" href={ listing.href }','aria-label={ filtering ? \'Matching products\' : \'Catalogue\' }']) assert.ok(shop.includes(fragment),'Shop catalogue: '+fragment);
for (const retired of ['<PublicProgressSlider','className="shop-arrow"']) assert.ok(!shop.includes(retired),'Shop retired rail: '+retired);
for(const name of ['VayuLokClimateClock','VayuLokLive','VayuLokReferenceTimeline']) assert.ok(read('src/components/'+name+'.tsx').includes('<PublicProgressIndicator'),name);
console.log('Shared public progress contract passed.');
