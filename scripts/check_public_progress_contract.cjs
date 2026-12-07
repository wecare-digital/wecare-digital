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
  if(name!=='ShopListingView') assert.ok(source.includes('<PublicProgressSlider'),name);
  assert.ok(!source.includes(forbidden),name+' redundant control');
}
const shop=read('src/components/ShopListingView.tsx');
assert.ok(shop.includes('className="shop-grid"') && /\.shop-grid\{\s*display:flex;flex-wrap:nowrap;/.test(shop) && /overflow-x:\s*auto/.test(shop),'Shop uses a single scrollable product row');
assert.ok(shop.includes('<PublicProgressSlider') && shop.includes('aria-label="Scroll product catalogue"') && shop.includes('onScroll={ measureShelf }'),'Shop uses the shared native progress control with scroll readback');
assert.ok(!/shop-pager|shop-arrow/.test(shop),'Shop has no duplicate catalogue arrows or pager');
assert.ok(shop.includes('<BrandLockup compact iconOnly />') && shop.includes('className="shop-card-mark"'),'Catalogue cards reuse the exact Home brand mark');
assert.ok(shop.includes('PUBLIC_SHELF_CARD_PALETTE') && shop.includes('cardPaletteBySlug.get( listing.slug )') && shop.includes('background:var(--shop-card-fill,var(--public-home-surface))'),'Catalogue derives stable hero-palette fills from the unfiltered shelf');
assert.match(shop,/\.shop-card-mark\{[^}]*background:transparent/,'Header mark sits directly on the card base');
assert.ok(shop.includes('background:var(--shop-card-accent,var(--public-brand-lime))'),'Open uses the matching card accent');
for(const name of ['VayuLokClimateClock','VayuLokLive','VayuLokReferenceTimeline']) assert.ok(read('src/components/'+name+'.tsx').includes('<PublicProgressIndicator'),name);

const blog=read('src/components/BlogIndexView.tsx');
const palette=read('src/lib/publicHeroRotation.ts');
assert.ok(blog.includes('className="post-grid"') && /\.post-grid\{\s*display:flex;flex-wrap:nowrap;/.test(blog) && /overflow-x:\s*auto/.test(blog),'Blog has one horizontal shelf');
assert.ok(blog.includes('<PublicProgressSlider') && blog.includes('aria-label="Scroll published posts"') && blog.includes('onScroll={ measureShelf }'),'Blog shares the real scroll control');
assert.ok(!blog.includes('<Pager') && !blog.includes('Choose page') && !blog.includes('Page { page } of'),'No visible numbered pager');
assert.ok(blog.includes('PUBLIC_SHELF_CARD_PALETTE') && blog.includes('cardPaletteBySlug.get( post.slug )') && palette.includes('SHELF_CARD_ACCENTS') && palette.includes('var(--public-home-surface)'),'Blog uses the same five stable palette slots as shop');
assert.ok(blog.includes('hasFullShelf') && blog.includes('posts.every( post => slugs.has( post.slug ) )') && blog.includes('firstPageSlug') && blog.includes('rel="prev"') && blog.includes('rel="next"'),'Preserve legacy anchors and crawlable fallback');
assert.ok(read('scripts/generate-blog-search-index.js').includes('card.authorName = post.authorName'),'Hydration preserves blog authors');
const perspectives=read('src/components/ProductBlogPanel.tsx');
assert.ok(perspectives.includes('className="pbp-track"') && /\.pbp-track\{display:flex;flex-wrap:nowrap;/.test(perspectives) && perspectives.includes('onScroll={ measureShelf }'),'Anew has a continuous native shelf');
assert.ok(perspectives.includes('aria-label="Scroll perspectives"') && perspectives.includes('<PublicProgressSlider') && !/CARDS_PER_PAGE|Choose perspective page|className="pbp-page"|scroll-snap-type:x mandatory/.test(perspectives),'Anew slider measures actual scroll rather than pages');
assert.ok(perspectives.includes('PUBLIC_SHELF_CARD_PALETTE') && perspectives.includes('cardPaletteBySlug.get( card.slug )') && perspectives.includes('loadBlogCardIndex( attempt > 0 )'),'Anew shares palette and index with retry');
console.log('Shared public progress contract passed.');
