const { has } = require('./lib/source_match.cjs');
// Phase 2 source contract; does not replace compiled browser/visual checks.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const required = [
  ["src/components/ElsewhereTravelAssistant.tsx", ".eta-keyhint{margin-inline-end:4px;color:var(--public-muted);font-size:12px}"],
  ["src/components/BlogIndexView.tsx", ".meta{margin-top:auto;font-size:max(var(--public-meta-size),var(--public-phone-text-floor));font-weight:600;line-height:var(--public-body-leading);color:var(--public-text)}"],
  ["src/components/ShopCard.tsx", ' + listing.name }>Open</Link>'],

  ["src/styles/tokens.css", "--public-muted: var(--text-secondary);"],
  ["src/components/orders/OrdersPage.tsx", ".ord-list{padding:0;border-radius:var(--public-card-radius)}"],
  ["scripts/verify_checkout_fixture.mjs", "assert.equal(tableFrame.radius,'16px'"],

  [
    "src/styles/tokens.css",
    "--public-card-radius: 16px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-feature-radius: 20px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-control-radius: var(--public-picker-option-radius);"
  ],
  [
    "src/styles/tokens.css",
    "--public-weather-surface: #edf5fc;"
  ],
  [
    "src/styles/tokens.css",
    "--public-progress-height: 8px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-progress-gap: 4px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-picker-radius: 8px;"
  ],
  [
    "src/styles/tokens.css",
    "--public-picker-option-radius: 6px;"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state] > button:focus-visible"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state=\"error\"]"
  ],
  [
    "src/styles/public-interactions.css",
    "[data-public-state] { background: Canvas; color: CanvasText; border-color: CanvasText; }"
  ],
  [
    "src/styles/public-button-theme.css",
    ":root:has([data-public-auth-button-theme=\"active\"])"
  ],
  [
    "src/styles/public-button-theme.css",
    "--public-action-radius: var(--public-cta-radius);"
  ],
  [
    "src/components/public/PublicPageFoundation.tsx",
    "background:var(--blog-card-fill,var(--public-home-surface));border:1px solid var(--blog-card-accent,var(--public-brand-lime))"
  ],
  [
    "src/components/BlogIndexView.tsx",
    "data-public-state={ searching ? resolveDataState( { loading: indexState === 'loading', failure: indexState === 'failed' ? { kind: 'unavailable', retryable: true } : null, rowCount: 0 } ) : 'empty' }"
  ],
  [
    "src/components/BlogIndexView.tsx",
    "aria-current=\"page\""
  ],
  [
    "src/components/BlogIndexView.tsx",
    "onClick={ () => { requested.current = false; setAttempt( n => n + 1 ); } }"
  ],
  [
    "src/components/ShopListingView.tsx",
    "data-public-state=\"empty\""
  ],
  [
    "src/components/public/PublicPageFoundation.tsx",
    "background:var(--shop-card-fill,var(--public-home-surface));border:1px solid var(--shop-card-accent,var(--public-brand-lime))"
  ],
  [
    "src/components/ShopCard.tsx",
    "href={ listing.href } prefetch={ false }"
  ],
  [
    "src/components/ProductBlogPanel.tsx",
    "data-public-state={ failed ? 'error' : undefined }"
  ],
  [
    "src/components/ProductBlogPanel.tsx",
    "onClick={ () => setAttempt( value => value + 1 ) }"
  ],
  [
    "src/components/RssIcon.tsx",
    "width:var(--tap-min);height:var(--tap-min);border-radius:50%"
  ],
  [
    "src/components/NanoClimateUiPrimitives.tsx",
    ".vl-ui-compact-pill:focus-visible,.vl-ui-data-card:focus-visible,.vl-ui-icon-action:focus-visible"
  ],
  [
    "src/pages/atmos/nano-climate.tsx",
    "--nc-card-radius:var(--public-card-radius)"
  ],
  [
    "src/pages/atmos/nano-climate.tsx",
    "--nc-weather-surface:var(--public-weather-surface)"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "font-size:var(--public-reading-size);font-variant-numeric:tabular-nums"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "data-public-state=\"loading\""
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "background:var(--public-skeleton-surface)"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "airDial.segments[i].color"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "#6ba557 0 20%,#d4cc48 20% 40%"
  ],
  [
    "src/components/NanoClimateCompare.tsx",
    "var(--public-measure-large-size)"
  ],
  [
    "src/components/NanoClimateClimateClock.tsx",
    "border-radius:var(--public-feature-radius)"
  ],
  [
    "src/components/NanoClimateReferenceTimeline.tsx",
    "button[aria-pressed=true]{background:var(--public-brand-lime);border:1px solid var(--public-brand-green);box-shadow:none}"
  ],
  [
    "src/components/public/PublicNotice.tsx",
    "role={ role }"
  ],
  [
    "src/components/public/PublicNotice.tsx",
    "aria-atomic=\"true\""
  ]
];
const forbidden = [
  ["src/components/orders/OrdersPage.tsx", ".ord-list{padding:0;border-radius:14px}"],

  [
    "src/components/BlogIndexView.tsx",
    ".post-card:hover{border-color:"
  ],
  [
    "src/components/ShopCard.tsx",
    "border-color:var(--public-brand-lime);transform:translateY(-2px);box-shadow:"
  ],
  [
    "src/pages/atmos/nano-climate.tsx",
    "--nc-card-radius:19px"
  ],
  [
    "src/components/NanoClimateLive.tsx",
    "background:linear-gradient(145deg,#fff,#fbfcf6)"
  ]
];
const sources = new Map();
function read(path) {
  if (!sources.has(path)) sources.set(path, readFileSync(path, 'utf8'));
  return sources.get(path);
}
for (const [path, needle] of required) assert.ok(has(read(path), needle), path + ': missing ' + needle);
for (const [path, needle] of forbidden) assert.ok(!read(path).includes(needle), path + ': obsolete ' + needle);
const post = read('src/pages/post/[slug].tsx');
assert.ok(has(post, 'PUBLIC_SHELF_CARD_PALETTE') && has(post, 'background:var(--blog-card-fill,var(--public-home-surface))') && !post.includes('.post-related-card:hover{border-color:'),'Related blog cards use flat shared palette fills');
const postCss = post.slice(post.indexOf('<style jsx>{`'),post.lastIndexOf('`}</style>'));
assert.ok(has(post, 'data-public-post-type="home"') && has(postCss, 'max-width:var(--public-reading-max);margin:0 auto;color:var(--public-text);font-family:var(--font-sans)'),'Article uses the Home shell, font and reading measure');
for (const [selector, roles] of [
  ['.content :global(li)', ['--public-body-size','--public-body-weight','--public-body-leading','--public-body-tracking','--public-body']],
  ['.content :global(h2)', ['--public-section-size','--public-section-weight','--public-section-leading','--public-section-tracking','--public-heading']],
  ['.content :global(h3)', ['--public-feature-heading-size','--public-card-weight','--public-card-leading','--public-card-tracking','--public-heading']],
  ['.content :global(blockquote)', ['--public-body-size','--public-body-leading','--public-body']],
  ['.post-title', ['--public-section-size','--public-section-weight','--public-section-leading','--public-section-tracking','--public-heading']],
  ['.byline', ['--public-meta-size','--public-text']],
  ['.post-related-card h3', ['--public-feature-heading-size','--public-heading']],
  ['.post-nav :global(.post-nav-name)', ['--public-feature-heading-size','--public-card-leading']],
]) {
  const rule=postCss.split(selector+'{')[1]?.split('}')[0] || '';
  for (const role of roles) assert.ok(has(rule, 'var('+role+')'),'Article '+selector+' missing '+role);
}
assert.ok(!/color:\s*(?:#000\b|#1a1a1a\b|rgba\(0,0,0,)/i.test(postCss),'No legacy black article ink');
assert.ok(!postCss.includes('line-height:1.55') && !postCss.includes('-webkit-line-clamp'),'No private article leading or clipped adjacent titles');
assert.ok(has(postCss, '@media(max-width:767px),(horizontal-viewport-segments:2)') && has(postCss, 'grid-template-columns:minmax(0,1fr)') && has(postCss, 'flex-wrap:wrap;overflow:visible'),'Fold-aware article furniture and wrapping tags');
assert.ok(has(postCss, '--public-mobile-form-font-size') && has(postCss, '--public-card-padding-reflow') && has(postCss, 'prefers-reduced-motion:reduce') && has(postCss, 'forced-colors:active'),'Preserve mobile, extreme reflow and accessibility states');
assert.ok(has(post, 'editorialCardSlot(post.slug,index)') && has(post, 'data-article-card-slot={ readingSlot(index) } style={ postCardStyle(readingSlot(index)) }') && has(post, 'data-post-card-slot={ newerSlot } style={ postCardStyle(newerSlot) } rel="prev"') && has(post, 'data-post-card-slot={ olderSlot } style={ postCardStyle(olderSlot) } rel="next"') && has(post, 'data-post-card-slot={ relatedSlot(index) } style={ postCardStyle(relatedSlot(index)) }'),'Article, adjacent and related cards share a stable per-post five-colour sequence');
assert.ok(has(post, 'const newerSlot = readingSlot(sections.length)') && has(post, 'const olderSlot = readingSlot(sections.length + 1)') && has(post, 'readingSlot(sections.length + 2 + index)'),'Tail continues the five-color cycle');
assert.ok(has(postCss, '.reading-card{box-sizing:border-box;min-width:0;max-width:100%;color:var(--public-text)') && has(postCss, '.post-related-card{display:flex;min-width:0;color:var(--public-text)'),'Every reading card inherits the same forest ink');
assert.ok(has(post, 'background:var(--blog-card-fill,var(--public-card-surface));border:1px solid var(--blog-card-accent,var(--public-card-hairline));border-radius:var(--public-editorial-card-radius)'),'Adjacent cards use the shared fill and edge geometry');
assert.ok(!post.includes('tailRef') && !postCss.includes('article.is-armed'),'Reading navigation paints settled without a hydration reveal');
assert.ok(has(read('src/components/RssIcon.tsx'), 'background:var(--public-brand-lime);color:var(--public-brand-green)'),'RSS circle uses the brand fill and ink');
const tags = read('src/components/BlogTags.tsx');
assert.ok(has(tags, 'color:var(--public-text)') && has(tags, 'PUBLIC_SHELF_CARD_PALETTE[slot]') && has(tags, 'background:var(--blog-tag-fill,var(--public-home-surface))') && has(tags, 'return h % PUBLIC_SHELF_CARD_PALETTE.length') && !tags.includes('transform:translateY(-2px)'),'Editorial tags use stable five-colour pairs, forest roles and no decorative lift');
const editorialHero=read('src/components/BlogHero.tsx');
const index=read('src/components/BlogIndexView.tsx');
assert.ok(has(index, '<BlogHero>') && has(post, '<BlogHero articleTitle={ post.title }>'),'Blog and all posts consume a single shared masthead');
assert.ok(has(editorialHero, 'badgeLabel="Blog"') && has(editorialHero, 'frame="Notes on"') && has(editorialHero, "homeHeroWords(['clarity', 'practice', 'meaning', 'change'])") && has(editorialHero, 'headingInContent={ articleTitle !== undefined }'),'Shared masthead keeps the same identity and words');
assert.ok(has(read('src/components/RotatingHero.tsx'), "const Head = headingInContent ? 'div' : subordinate ? 'h2' : 'h1'"),'Article owns its unique semantic h1');
assert.ok(has(post, '<h1 className="post-title">{ post.title }</h1>') && !post.includes('frame={ post.title }'),'Article title lives in the centered reading column');
assert.ok(has(post, '<section className="post-related" aria-labelledby="post-related-title">') && has(post, 'related.length > 0 && <ul'),'Keep category navigation even without recommendations');
assert.ok(!editorialHero.includes('sub=') && !post.includes('className="post-deck"') && has(post, 'content={ description }'),'Descriptions remain metadata only, not duplicated in the visible hero/body');
assert.ok(has(post, 'readingSections(') && has(post, 'readingContents(') && has(post, 'data-public-reading-cards=""') && has(post, 'data-article-card-slot=') && has(post, 'className="byline-mark"'),'Complete vertical reading cards, native contents anchors and shared signature');
assert.ok(has(post, '>Continue reading</h2>') && has(post, 'data-public-shelf-track=""') && has(post, 'usePublicShelf<HTMLUListElement>( related )') && has(post, '<PublicProgressSlider value={ shelfProgress } step={ 0.1 } onChange={ scrollShelf } aria-label="Scroll recommended posts" />'),'Continue reading uses the shared native shelf and real scroll progress');
assert.ok(has(post, 'canScrollShelf && <div className="post-related-progress"') && !post.includes('grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;min-width:0}\n        .post-related-list'),'Only show progress for real shelf overflow');
assert.ok(has(post, 'data-public-reading-shelf=""') && has(postCss, '.post-related-list[data-public-reading-shelf] > .post-related-card{flex:0 0 min(100%,300px);min-height:0;height:auto}'),'Title-only recommendations are wider and content-height, independent of Shop product geometry');
assert.ok(has(post, "as 'h2'|'h3'|'h4'|'h5'|'h6'") && has(postCss, '.content :global(h4),.content :global(h5),.content :global(h6)') && has(postCss, '.content :global(li p + p)'),'Preserve authored subtitle levels and paragraph breaks inside lists');
assert.ok(has(post, 'new IntersectionObserver(entries =>') && has(post, "observer.unobserve(entry.target)") && has(post, "card.getBoundingClientRect().top >= window.innerHeight") && has(post, "motion.matches") && has(post, "observer.disconnect()"),'Article-only motion is one-shot, below-fold and reduced-motion aware');
assert.ok(has(postCss, 'blog-title-enter .32s') && has(postCss, 'blog-meta-enter .24s') && has(postCss, '@keyframes blog-card-enter{from{transform:translateY(8px)}to{transform:none}}') && has(postCss, '@keyframes blog-accent-enter{from{transform:scaleX(.4)}to{transform:none}}'),'Approved finite editorial motion');
assert.ok(!postCss.includes('opacity:0;') && !postCss.includes('visibility:hidden') && !postCss.includes('content-visibility:hidden'),'Never hide article text before or during enhancement');
assert.ok(has(read('scripts/audit_export_copy.mjs'), 'blogRows.push(auditPostHtml(html,path))'),'Every exported article is statically audited during normal build');
const shop = (read('src/components/ShopListingView.tsx')+read('src/components/ShopCard.tsx'));
assert.ok(has(shop, 'data-shop-sku={ spotlight ? undefined : listing.displaySku || listing.sku }'), 'Shop search keeps catalogue identity');
assert.ok(has(shop, 'data-shop-display-sku={ spotlight ? undefined : sku }') && has(shop, '{ !spotlight && sku && <p className="shop-card-sku"') && has(shop, '<strong>{ sku }</strong>') && !shop.includes('SKU (reference)'), 'Shop displays registered product SKUs only; non-product navigation has no fabricated code');
assert.ok(has(shop, 'cataloguePaletteBySlug( shelfListings, SHOP_CARD_SLOTS )'), 'Palette reflows against the complete current shelf');
// 26 Dec owner approval: browse cards hide price and REF; explicitly priced detail shelves retain their own price.
assert.ok(!shop.includes('shopCardPrice(') && !shop.includes('data-shop-reference=') && has(shop,'!spotlight && price && <p className="shop-card-price"') && !shop.slice(0,shop.indexOf('export default ShopListingView;')).includes('price={'), 'Home/Shop hide base prices and reference codes; detail caller may supply explicit price');
assert.ok(has(shop, 'Free public information tools') && has(shop, 'Applicable taxes and fees are shown at checkout'), 'Distinguish free discovery and disclose checkout charges');
for (const retired of ['<CheckoutAction','fetchShopCataloguePrices','className="shop-card-category"']) assert.ok(!shop.includes(retired), 'Shop browse shelf must not restore '+retired);
const orders = read('src/components/orders/OrdersPage.tsx');
const historyStart = orders.indexOf('<section className="ord-list"');
const historyEnd = orders.indexOf('</section>', historyStart);
assert.ok(historyStart >= 0 && historyEnd > historyStart, 'Orders history must render');
const requestPage = read('src/pages/orders/request.tsx');
for (const selector of ['<OrderServiceForm ', '<OrderInvoiceChooser ', '<OrderDueChooser ', '<SubmitRequestJourney ']) {
  assert.ok(!orders.includes(selector), 'Orders history must not render ' + selector);
  assert.ok(has(requestPage, selector), 'Request page must render ' + selector);
}
assert.ok(!requestPage.includes('className="ord-table"'), 'No history table in Request');
console.log('Public presentation source contract passed (' + (required.length + forbidden.length) + ' assertions).');

assert.ok(has(tags, 'border-radius:var(--public-editorial-card-radius)') && !/border-radius:999px/.test(tags), 'Editorial topic links use the shared radius, not decorative capsules');
assert.ok(!/\.category\{[^}]*border-radius:/.test(postCss), 'Article category is plain metadata');

// All shelf palette consumers share one paint rule without changing assignments or reading geometry.
for (const [file,role,property] of [["src/components/BlogIndexView.tsx","editorial","--blog-card-fill"],["src/components/ProductBlogPanel.tsx","editorial","--blog-card-fill"],["src/components/ShopCard.tsx","commerce","--shop-card-fill"],["src/pages/post/[slug].tsx","editorial","--blog-card-fill"]]) {
  const source=read(file);
  assert.ok(has(source, 'data-public-shelf-card="" data-public-shelf-palette="'+role+'"') && has(source, property),'Shared shelf palette: '+file);
}
assert.ok(has(read('src/components/public/PublicPageFoundation.tsx'), '@media(forced-colors:active){[data-public-shelf-card][data-public-shelf-palette]{border:1px solid CanvasText}}'),'Shared shelf forced-colour boundary');

assert.ok(has(index,'This does not mean no posts match.'),'Unavailable archive must not be classified as globally empty');

