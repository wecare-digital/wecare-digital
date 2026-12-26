const { has } = require('./lib/source_match.cjs');
// Dependency-free release contract for shared public progress controls.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const read = path => readFileSync(path,'utf8');
const control=read('src/components/PublicProgress.tsx');
const tokens=read('src/styles/tokens.css');
for (const token of ['--public-progress-height: 8px;','--public-progress-gap: 4px;','--public-progress-track: #e9ede4;','--public-progress-handle-width: 8px;','--public-progress-handle-height: 20px;','--public-progress-handle-radius: 3px;']) assert.ok(has(tokens, token),token);
assert.ok(has(control, 'className="public-progress-native" type="range"'));
assert.ok(has(control, 'aria-label={ label } aria-valuetext={ valueText }'));
assert.ok(has(control, 'public-progress-native:focus-visible+.public-progress-visual'));
assert.ok(has(control, 'min-height:44px'));
assert.ok(has(control, 'var(--public-progress-handle-radius,3px);border:0;box-shadow:none'));
assert.ok(has(control, 'forced-colors:active'));
assert.ok(has(control, 'start > 0 &&') && has(control, 'fill > 0 &&') && has(control, 'end > 0 &&'));
for(const [name,forbidden] of [['ProductBlogPanel','className="pbp-arrow"'],['NanoClimateForecastRail','vl-forecast-arrow'],['NanoClimateTimeSlider','aria-label="Previous reading"'],['NanoClimateMapLayerControl','type="range"']]) {
  const source=read('src/components/'+name+'.tsx');
  if(name!=='ShopListingView') assert.ok(has(source, '<PublicProgressSlider'),name);
  assert.ok(!source.includes(forbidden),name+' redundant control');
}
const shop=(read('src/components/ShopListingView.tsx')+read('src/components/ShopCard.tsx'));
const shelfFoundation=read('src/components/public/PublicPageFoundation.tsx');
assert.match(shelfFoundation,/\[data-public-shelf-track\]\{\s*display:flex;flex-wrap:nowrap;[\s\S]*?overflow-x:auto/,'Shared shelf remains a single native horizontal row');
assert.match(shelfFoundation,/\[data-public-shelf-track\]\[data-progress-ready="true"\]\{scrollbar-width:none\}/,'Keep the native scrollbar until a measured replacement is ready');
assert.ok(has(shop, 'className="shop-grid" data-public-shelf-track=""') && has(shop, 'data-public-shelf-card=""'),'Shop uses the shared scrollable row and card geometry');
assert.ok(has(shop, '<PublicProgressSlider') && has(shop, 'aria-label="Scroll product catalogue"') && has(shop, 'onScroll={ measureShelf }'),'Shop uses the shared native progress control with scroll readback');
assert.ok(!/shop-pager|shop-arrow/.test(shop),'Shop has no duplicate catalogue arrows or pager');
assert.ok(has(shop, 'className="shop-card-art"') && has(shop, 'data-shop-art-slot={slot + 1}') && has(read('src/components/public/HomeShopSpotlight.tsx'), '<ShopCard listing={listing}'),'Home and Shop reuse the same decorative artwork and card renderer');
assert.ok(has(shop, 'PUBLIC_SHELF_CARD_PALETTE') && has(shop, 'cardPaletteBySlug.get( listing.slug )') && has(shop, 'data-public-shelf-palette="commerce"') && has(shelfFoundation, 'background:var(--shop-card-fill,var(--public-home-surface));border:1px solid var(--shop-card-accent,var(--public-brand-lime))'),'Catalogue derives stable hero-palette fills from the unfiltered shelf');
assert.ok(has(shop, 'const CARD_ART: Record<ShopCardMark, React.ReactNode>') && has(shop, '{CARD_ART[mark]}') && has(shop, 'SHOP_CARD_TABLE[slot]') && has(shop, 'SHOP_CARD_SLOTS'),'colours and marks come from the one card table');
assert.ok(has(shop, '--wc-action-fill:var(--shop-card-accent,var(--public-brand-lime));') && has(shop, '--wc-action-hover:var(--shop-card-accent,var(--public-brand-lime));') && has(shop, '--wc-action-glyph-fill:var(--shop-card-glyph-fill,var(--public-action-primary-glyph-fill));') && has(tokens, '--public-title-stroke-width: 36px;') && has(tokens, '--public-title-stroke-height: 3px;') && has(shop, 'width:var(--public-title-stroke-width);max-width:100%;height:var(--public-title-stroke-height);margin-top:4px;border-radius:999px;background:var(--shop-card-accent,var(--public-brand-lime))'),'Shop Open and title accent use their matching five-colour pair through V6 tokens');
assert.ok(has(shop, 'flex-direction:column;gap:10px;padding:22px;min-height:330px;') && has(shop, 'font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:1.45'),'Shared card uses readable typography and stable shelf geometry');
for(const name of ['NanoClimateClimateClock','NanoClimateLive','NanoClimateReferenceTimeline']) assert.ok(read('src/components/'+name+'.tsx').includes('<PublicProgressIndicator'),name);

const blog=read('src/components/BlogIndexView.tsx');
const palette=read('src/lib/publicHeroRotation.ts');
assert.ok(has(blog, 'className="post-grid" data-public-shelf-track=""') && has(blog, 'data-public-shelf-card=""'),'Blog uses the shared horizontal shelf and card geometry');
assert.ok(has(blog, '<PublicProgressSlider') && has(blog, 'aria-label="Scroll published posts"') && has(blog, 'onScroll={ measureShelf }'),'Blog shares the real scroll control');
assert.ok(!blog.includes('<Pager') && !blog.includes('Choose page') && !blog.includes('Page { page } of'),'No visible numbered pager');
assert.ok(has(blog, 'PUBLIC_SHELF_CARD_PALETTE') && has(blog, 'cardPaletteBySlug.get( post.slug )') && has(palette, 'SHELF_CARD_ACCENTS') && has(palette, 'var(--public-home-surface)'),'Blog uses the same five stable palette slots as shop');
assert.ok(has(blog, 'hasFullShelf') && has(blog, 'posts.every( post => slugs.has( post.slug ) )') && has(blog, 'firstPageSlug'),'Keep the full shelf only when every prerendered post is present');
assert.ok(has(read('scripts/generate-blog-search-index.js'), 'card.authorName = post.authorName'),'Hydration preserves blog authors');
const perspectives=read('src/components/ProductBlogPanel.tsx');
assert.ok(has(perspectives, 'className="pbp-track" data-public-shelf-track=""') && has(perspectives, 'data-public-shelf-card=""') && has(perspectives, 'onScroll={ measureShelf }'),'Anew uses the shared continuous native shelf');
assert.ok(has(perspectives, 'aria-label="Scroll perspectives"') && has(perspectives, '<PublicProgressSlider') && !/CARDS_PER_PAGE|Choose perspective page|className="pbp-page"|scroll-snap-type:x mandatory/.test(perspectives),'Anew slider measures actual scroll rather than pages');
assert.ok(has(perspectives, 'PUBLIC_SHELF_CARD_PALETTE') && has(perspectives, 'cardPaletteBySlug.get( card.slug )') && has(perspectives, 'loadBlogCardIndex( attempt > 0 )'),'Anew shares palette and index with retry');
console.log('Shared public progress contract passed.');

