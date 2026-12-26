import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_STUDIO_BRIEF, formatBharatStudioBrief } from '../src/lib/bharatStudioBrief.ts';
import { readFileSync } from 'node:fs';
import * as catalogue from '../src/lib/publicCatalogueOrder.ts';
import { shopCardPrice, shopCatalogueDisplay } from '../src/content/shopCatalogueDisplay.ts';
import { shopCardDescription, SHOP_CARD_DESCRIPTION_MAX } from '../src/content/shopCardCopy.ts';
import { MATTERCOUNT_TOOLS, isMatterCountToolPath } from '../src/content/mattercountTools.ts';
import { catalogueDisplaySku, browseCatalogueSku, registeredShopSku, validateShelfDisplaySkus } from '../src/lib/catalogueDisplaySku.ts';
const row=(slug,name,href,extra={})=>({slug,name,href,blurb:name,source:'catalogue',...extra});
const menu=[{sections:[
  {heading:'',links:[{label:'Home',href:'/'}]},
  {heading:'Products',links:[{label:'New service',href:'/new/'},{label:'Atmos',children:[{label:'Nano Climate',href:'/climate/'},{label:'MatterCount',href:'/matter/'}]},{label:'Paid',href:'/paid/'}]},
  {heading:'Request',links:[{label:'Track',href:'/orders/'}]},
  {heading:'Refer & Earn',links:[{label:'Partner',children:[{label:'Referral',href:'/orders/'},{label:'Merchandise',href:'/merch/'}]}]},
  {heading:'Extras',links:[{label:'External',href:'https://example.com/',external:true}]}
]}];
const resolve=(label,href)=>href==='/orders/'?'/orders/#service='+label.toLowerCase():href;
const paid=[row('paid','Paid','/paid/',{sku:'PAIDSKU1',formattedPrice:'₹100.00'}),row('contribute','Contribute','/shop/contribute/',{sku:'DONATES1',showOnShopShelf:false}),row('climate','Nano Climate','/climate/',{sku:'CLIMATES',formattedPrice:'₹99.00'}),row('track','Track','/orders/#service=track',{sku:'TRACKSKU'}),row('merch','Merchandise','/merch/',{sku:'MERCHSKU'})];
const discovery=[row('matter','MatterCount','/matter/',{discoveryStatus:'Pricing not listed'}),row('tool','Free calculator','/matter/calculator/',{discoveryStatus:'Free tool'}),row('stale','Old Climate card','/climate',{discoveryStatus:'Pricing not listed'})];
test('catalogue follows menu and includes new products, requests and contribution, not loose tools',()=>{
  assert.equal(typeof catalogue.buildPublicShopShelf,'function');
  const result=catalogue.buildPublicShopShelf(menu,paid,discovery,resolve);
  assert.deepEqual(result.map(r=>r.href),['/new/','/climate/','/matter/','/paid/','/orders/#service=track','/orders/#service=referral','/merch/','/shop/contribute/']);
  assert.equal(result.find(r=>r.href==='/new/').discoveryStatus,'Pricing not listed');
  assert.equal(result.find(r=>r.href==='/new/').sku,undefined);
  assert.ok(!result.some(r=>r.href==='/orders/#service=subscribe'),'Subscribe only appears in Stay connected');
  assert.deepEqual(result.find(r=>r.slug==='paid'),paid[0]);
  assert.equal(result.find(r=>r.slug==='climate').formattedPrice,'₹99.00');
  assert.ok(!result.some(r=>r.slug==='stale'));
});
test('Bharat Studio is a quote-based discovery card, not a commerce product',()=>{
  const source=readFileSync(new URL('../src/lib/publicNavigation.ts',import.meta.url),'utf8');
  const menuEnd=source.indexOf("heading: 'Request'");
  const studio=source.indexOf("label: 'Bharat Studio'");
  assert.ok(studio>source.indexOf("label: 'Bharat Search'")&&studio<menuEnd);
  const studioMenu=[{sections:[{heading:'Products',links:[{label:'Bharat Studio',href:'/bharat-studio/'}]}]}];
  const result=catalogue.buildPublicShopShelf(studioMenu,[],[catalogue.BHARAT_STUDIO_LISTING],resolve);
  const card=result[0];
  assert.equal(card.slug,'bharat-studio');
  assert.equal(card.discoveryStatus,'Quote on request');
  assert.equal(card.sku,undefined);
  assert.equal(registeredShopSku(card),undefined);
  assert.equal(shopCardPrice(card.slug,registeredShopSku(card)),undefined);
  assert.match(catalogueDisplaySku(card),/^Z[A-Z0-9]{7}$/);
  assert.equal(result.at(-1).slug,'contribute');
});
test('adding a priced child replaces its discovery row without duplication or lost price',()=>{
  const newPrice=row('actual-matter','MatterCount','/matter/',{sku:'MATTER01',formattedPrice:'₹199.00'});
  const result=catalogue.buildPublicShopShelf(menu,[...paid,newPrice],discovery,resolve);
  assert.equal(result.filter(r=>r.href==='/matter/').length,1);
  assert.deepEqual(result.find(r=>r.href==='/matter/'),newPrice);
  assert.ok(!result.some(r=>r.slug==='tool'));
});
test('menu insertion, removal and reordering update automatically without retaining stale records',()=>{
  const reordered=[{sections:[{heading:'Products',links:[{label:'Paid',href:'/paid/'},{label:'Future',href:'/future/'}]}]}];
  const rows=catalogue.buildPublicShopShelf(reordered,paid,discovery,resolve);
  assert.deepEqual(rows.map(r=>r.href),['/paid/','/future/','/shop/contribute/']);
  assert.ok(!rows.some(r=>r.slug==='climate'||r.slug==='matter'||r.slug==='tool'||r.slug==='track'));
});

test('nested menu links retain their declared order rather than catalogue data order',()=>{
  const tree=[{sections:[{heading:'Products',links:[{label:'Family',href:'/family/',children:[{label:'Second',href:'/family/b/'},{label:'First',href:'/family/a/'}]}]}]}];
  const rows=[row('a','First','/family/a/'),row('b','Second','/family/b/'),row('root','Family','/family/')];
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,[],resolve).map(r=>r.slug),['root','b','a','contribute']);
});

test('non-navigable families and retired catalogue identities do not create Shop cards',()=>{
  const tree=[{sections:[{heading:'Products',links:[
    {label:'Niji Setu',children:[{label:'Parichay',href:'/niji-setu/parichay/'},{label:'Khata',href:'/niji-setu/khata/'}]},
    {label:'Other',href:'/other/'},
  ]}]}];
  const rows=[row('niji-setu','Niji Setu','/shop/',{sku:'NJS5K8Q3'}),row('old','Old','/niji-setu/old/'),row('other','Other','/other/')];
  const discovery=[row('niji-setu-parichay','Niji Setu · Parichay','/niji-setu/parichay/',{discoveryStatus:'Pricing not listed'}),row('niji-setu-khata','Niji Setu · Khata','/niji-setu/khata/',{discoveryStatus:'Pricing not listed'})];
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,discovery,resolve).map(r=>r.slug),['niji-setu-parichay','niji-setu-khata','other','contribute']);
  tree[0].sections[0].links.shift();
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,rows,discovery,resolve).map(r=>r.slug),['other','contribute']);
});
test('contribution is unique and last even if in the menu',()=>{
  const tree=[{sections:[{heading:'Products',links:[
    {label:'Contribute',href:'/shop/contribute/'},
    {label:'Parent',href:'/family/'},
    {label:'Next',href:'/next/'},{label:'Tool',href:'/family/tool/'},
    {label:'Contribute',href:'/checkout/?contribute=1'},
  ]}]}];
  const rows=[row('contribute','Contribute','/shop/contribute/',{sku:'DONATES1',showOnShopShelf:false}),row('tool','Tool','/family/tool/'),row('next','Next','/next/')];
  const result=catalogue.buildPublicShopShelf(tree,rows,[],resolve);
  assert.deepEqual(result.map(r=>r.href),['/family/','/next/','/family/tool/','/shop/contribute/']);
  assert.equal(result.at(-1),rows[0]);
  assert.deepEqual(catalogue.pinContributionLast([result.at(-1),result[2],result[1]]),[result[2],result[1],result.at(-1)]);
  assert.deepEqual(catalogue.pinContributionLast([]),[]);
});

test('MatterCount tools are detail-only even if metadata or menu rows are supplied',()=>{
  assert.equal(MATTERCOUNT_TOOLS.length,14);
  assert.ok(MATTERCOUNT_TOOLS.some(t=>t.id==='scope-3-inventory'));
  assert.ok(MATTERCOUNT_TOOLS.some(t=>t.id==='overview'));
  const parent=row('mattercount','MatterCount','/atmos/mattercount/');
  const tools=MATTERCOUNT_TOOLS.map((tool,index)=>row('tool-'+index,tool.label,tool.href,{sku:'TOOL000'+index}));
  const tree=[{sections:[{heading:'Products',links:[
    {label:'MatterCount',href:parent.href,children:MATTERCOUNT_TOOLS.map(tool=>({label:tool.label,href:tool.href}))},
    {label:'Next',href:'/next/'},
  ]}]}];
  assert.deepEqual(catalogue.buildPublicShopShelf(tree,[parent,...tools],[],resolve).map(r=>r.href),[parent.href,'/next/','/shop/contribute/']);
  assert.ok(MATTERCOUNT_TOOLS.every(tool=>isMatterCountToolPath(tool.href)));
  assert.ok(!isMatterCountToolPath('/atmos/mattercount/new-product/'));
});
test('palette automatically reflows in five slots on insertion, deletion, and reordering',()=>{
  const links=Array.from({length:12},(_,i)=>({label:'Product '+i,href:'/p'+i+'/'}));
  const tree=[{sections:[{heading:'Products',links}]}];
  const palette=['amber','purple','green','blue','lime'];
  const verify=()=>{
    const rows=catalogue.buildPublicShopShelf(tree,[],[],resolve);
    const colours=catalogue.cataloguePaletteBySlug(rows,palette);
    assert.equal(rows.at(-1).slug,'contribute');
    assert.deepEqual([...colours.values()],rows.map((_,i)=>palette[i%5]));
    return {rows,colours};
  };
  const before=verify();
  links.splice(2,0,{label:'Inserted',href:'/inserted/'});
  const after=verify();
  assert.notEqual(before.colours.get('browse:/p2'),after.colours.get('browse:/p2'));
  links.splice(1,2);
  const removed=verify();
  assert.ok(!removed.colours.has('browse:/inserted'));
  links.unshift(links.pop());
  verify();
});

test('every card has a unique eight-character display SKU; browse references cannot enter commerce',()=>{
  const rows=catalogue.buildPublicShopShelf(menu,paid,discovery,resolve);
  const refs=rows.map(catalogueDisplaySku);
  assert.ok(refs.every(s=>/^[A-Z0-9]{8}$/.test(s)));
  assert.equal(new Set(refs).size,rows.length);
  const browse=rows.find(r=>r.href==='/new/');
  assert.equal(browse.sku,undefined);
  assert.equal(catalogueDisplaySku(browse),browseCatalogueSku('/new'));
  assert.ok(catalogueDisplaySku(browse).startsWith('Z'));
  assert.equal(catalogueDisplaySku(paid[0]),paid[0].sku);
  assert.throws(()=>validateShelfDisplaySkus([row('a','A','/a/',{sku:'Z1234567'})]));
  assert.throws(()=>validateShelfDisplaySkus([row('a','A','/a/',{sku:'DUPL1234'}),row('b','B','/b/',{sku:'DUPL1234'})]));
});

test('Flight is the next slot after Trip; the five-colour cycle and Contribute reflow',()=>{
  const links=['visa','trip','flight','activities','rail','cruise'].map(s=>({label:s,href:'/elsewhere/'+s+'/'}));
  const tree=[{sections:[{heading:'Products',links}]}];
  const rows=catalogue.buildPublicShopShelf(tree,[],[],resolve);
  assert.equal(rows[2].href,'/elsewhere/flight/');
  assert.equal(rows.at(-1).slug,'contribute');
  assert.deepEqual([...catalogue.cataloguePaletteBySlug(rows,[1,2,3,4,5]).values()],[1,2,3,4,5,1,2]);
});

test('Shop shows verified registered draft or published SKU, never a fabricated reference',()=>{
  const register=JSON.parse(readFileSync(new URL('../src/content/cataloguePricing20261207.json',import.meta.url),'utf8'));
  // Owner decision 2026-12-18: the eight former drafts are registered paid products.
  const former=['atmos-mattercount','elsewhere-flight','elsewhere-rail','elsewhere-cruise','niji-setu-parichay','niji-setu-khata','udyam-bids','get-kosh'];
  const drafts=register.filter(r=>former.includes(r.slug));
  assert.equal(drafts.length,8);
  assert.ok(drafts.every(r=>r.status==='registered'&&r.basePaise>0),'former drafts are registered paid products');
  assert.equal(register.filter(r=>r.status==='draft').length,0,'no draft register rows remain');
  for(const r of drafts){
    const discovery=row(r.slug,r.name,'/'+r.slug+'/',{discoveryStatus:'Pricing not listed'});
    assert.equal(registeredShopSku(discovery),r.sku,r.slug);
    assert.equal(discovery.sku,undefined,'draft does not become a published SKU');
  }
  for(const r of register.filter(r=>r.sku.startsWith('Z'))) assert.equal(registeredShopSku(row(r.slug,r.name,'/orders/')),undefined,r.slug);
  assert.equal(registeredShopSku(row('actual','Actual','/actual/',{sku:'PAIDSKU1'})),'PAIDSKU1');
  assert.equal(registeredShopSku(row('legacy','Legacy','/legacy/',{sku:'legacy-long-id',displaySku:'LEGACY01'})),'LEGACY01');
  assert.equal(registeredShopSku(row('elsewhere-flight','Published Flight','/flight/',{sku:'NEWPAID1'})),'NEWPAID1');
  assert.equal(registeredShopSku(row('unknown','Unknown','/new/')),undefined);
  assert.throws(()=>validateShelfDisplaySkus([row('elsewhere-flight','Flight','/flight/'),row('other','Other','/other/',{sku:'EFL8M3Q7'})]));
});

test('eight Bharat Search destinations stay free information tools with registered draft price metadata',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../src/content/bharatSearchCatalogue.json',import.meta.url),'utf8'));
  const pages=JSON.parse(readFileSync(new URL('../src/content/bharatSearch.json',import.meta.url),'utf8')).pages;
  const discovery=catalogue.bharatSearchDiscoveryListings();
  assert.deepEqual(manifest.map(r=>r.pageId),pages.map(r=>r.id));
  assert.equal(discovery.length,8);
  const tree=[{sections:[{heading:'Products',links:[{label:'Bharat Search',children:pages.map(p=>({label:p.name,href:'/bharat-search/'+p.id+'/'}))}]}]}];
  const shelf=catalogue.buildPublicShopShelf(tree,[],discovery,resolve);
  assert.deepEqual(shelf.slice(0,-1),discovery);
  assert.equal(shelf.at(-1).slug,'contribute');
  for(let i=0;i<discovery.length;i++){
    const r=discovery[i],page=pages[i];
    assert.equal(r.name,'Bharat Search · '+page.name);
    assert.equal(r.blurb,page.description);
    assert.equal(r.discoveryStatus,'Free tool');
    assert.equal(r.sku,undefined);
    assert.equal(r.formattedPrice,undefined); // Discovery never supplies a payable amount.
    assert.equal(manifest[i].priceMinor,4900);
    assert.equal(registeredShopSku(r),manifest[i].sku);
    assert.ok(!r.href.includes('/intellect/'));
  }
});

test('display prices match registered catalogue records; every registered Bharat Search item shows its purchasable price',()=>{
  const prices=JSON.parse(readFileSync(new URL('../src/content/shopCatalogueDisplay.json',import.meta.url),'utf8'));
  assert.equal(new Set(prices.map(r=>r.slug)).size,prices.length);
  for(const r of prices){
    assert.ok(Number.isInteger(r.priceMinor)&&r.priceMinor>=0);
    assert.deepEqual(shopCatalogueDisplay(r.slug),r);
    assert.equal(shopCardPrice(r.slug,undefined),undefined,'No price for navigation-only reference');
  }
  for(const r of catalogue.bharatSearchDiscoveryListings()){
    assert.equal(shopCardPrice(r.slug,registeredShopSku(r)),'Base price: ₹49.00');
    assert.equal(r.discoveryStatus,'Free tool');
    assert.equal(r.sku,undefined);
  }
  assert.equal(shopCardPrice('elsewhere-trip','ETR6M3K8'),'Base price: ₹899.00');
  assert.equal(shopCardPrice('contribute','CNT5Q2M8'),'Base price: ₹300.00');
  assert.equal(shopCardPrice('atmos-nano-climate','NCL8K4M2'),'Report price: ₹299.00');
  assert.equal(shopCardPrice('shipments-track','SHT8M5P3'),'Free');
  assert.equal(shopCardPrice('niji-setu','NJS5K8Q3'),undefined);
  assert.equal(shopCardPrice('browse:/orders/',undefined),undefined);
});

test('Shop card descriptions are concise display-only copy for every registered product',()=>{
  assert.equal(SHOP_CARD_DESCRIPTION_MAX,50);
  const prices=JSON.parse(readFileSync(new URL('../src/content/shopCatalogueDisplay.json',import.meta.url),'utf8'));
  for(const r of prices){
    const label=shopCardDescription({slug:r.slug,href:'/shop/'+r.slug+'/',blurb:r.descriptionHtml});
    assert.ok(label&&label.length<=SHOP_CARD_DESCRIPTION_MAX,r.slug);
    assert.equal(label,shopCardDescription({slug:r.slug,href:'/shop/'+r.slug+'/',blurb:''}),r.slug+' has authored card copy');
    assert.ok(!/[<>\n]/.test(label),r.slug);
  }
  for(const r of catalogue.bharatSearchDiscoveryListings()){
    assert.ok(shopCardDescription(r).length<=SHOP_CARD_DESCRIPTION_MAX,r.slug);
    assert.equal(r.discoveryStatus,'Free tool');
  }
  assert.equal(shopCardDescription({slug:'hilos',href:'/hilos/',blurb:''}),'Workflow consulting');
  assert.equal(shopCardDescription({slug:'niji-setu',href:'/shop/',blurb:'Private QR bridge'}),'Currently unavailable');
  assert.equal(shopCardDescription({slug:'browse:/orders/',href:'/orders/',blurb:''}),'View your order history');
  assert.equal(shopCardDescription({slug:'new',href:'/new/',blurb:'New service'}),'New service');
  assert.equal(shopCardDescription({slug:'new',href:'/new/',blurb:'x'.repeat(50)}),'x'.repeat(50));
  assert.equal(shopCardDescription({slug:'new',href:'/new/',blurb:'x'.repeat(51)}),'View details and availability');
  for(const href of ['/orders/','/orders/#service=leave-review','/orders/#service=referral']){
    const label=shopCardDescription({slug:'browse:'+href,href,blurb:''});
    assert.ok(label&&label.length<=50,href);
  }
  assert.equal(shopCardDescription({slug:'new',href:'/new/',blurb:'Long catalogue text '.repeat(20)}),'View details and availability');
});

// The retired product must not survive as a registered SKU, route or pricing alias.
test('Flight has one canonical registered identity and no legacy catalogue alias',()=>{
  const rows=JSON.parse(readFileSync(new URL('../src/content/cataloguePricing20261207.json',import.meta.url),'utf8'));
  const register=JSON.parse(readFileSync(new URL('./shop_express_register_20261207.json',import.meta.url),'utf8')).items;
  const drafts=JSON.parse(readFileSync(new URL('./catalogue_drafts_20261207.json',import.meta.url),'utf8')).products;
  assert.deepEqual(drafts,[],'no unpublished draft plan remains');
  const flight=register.filter(d=>d.slug==='elsewhere-flight');
  assert.equal(flight.length,1);
  assert.deepEqual(flight[0],{productId:'native:elsewhere-flight',variantId:'EFL8M3Q7',slug:'elsewhere-flight',basePricePaise:89900,expressPaise:4900});
  const price=rows.find(r=>r.slug==='elsewhere-flight');
  assert.equal(price?.status,'registered');
  assert.equal(price?.sku,flight[0].variantId);
  assert.equal(price?.referenceSku,browseCatalogueSku('/elsewhere/flight/'));
  assert.equal(price?.name,'Elsewhere · Flight');
  assert.equal(price?.basePaise,flight[0].basePricePaise);
  assert.equal(registeredShopSku(row('elsewhere-flight','Flight','/elsewhere/flight/')),'EFL8M3Q7');
  assert.equal(registeredShopSku(row('elsewhere-air','Retired product','/elsewhere/air/')),undefined);
  assert.equal(shopCatalogueDisplay('elsewhere-air'),undefined);
  assert.equal(shopCatalogueDisplay('elsewhere-flight')?.status,'active');
  assert.equal(shopCatalogueDisplay('elsewhere-flight')?.descriptionHtml,'Flight planning service fee; excludes fares and third-party bookings.');
  assert.doesNotMatch(JSON.stringify([rows,register,drafts]),/elsewhere-air|\/elsewhere\/air(?:\/|")|Elsewhere · Air|EAI8M3Q7|Z0E3I1WP/);
});
// Execute the exact production projection; every standalone Shop detail must
// have its own explicit canonical destination. Rows with dedicated pages
// remain in the catalogue for prices/cart, but cannot acquire duplicate URLs.
test('only canonical Shop products receive standalone detail exports', async () => {
  const { build } = await import('esbuild');
  const result = await build({entryPoints:['src/content/shop.ts'],bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
  const {SHOP_PRODUCTS, SHOP_DETAIL_PRODUCTS, shopRoutePath, KNOWN_CATALOGUE_PRODUCT_IDS} =
    await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
  const expected = SHOP_PRODUCTS.filter(product => product.canonicalPath === shopRoutePath(product));
  assert.deepEqual(SHOP_DETAIL_PRODUCTS.map(shopRoutePath).sort(), expected.map(shopRoutePath).sort());
  assert.ok(SHOP_DETAIL_PRODUCTS.length > 0 && SHOP_PRODUCTS.length > SHOP_DETAIL_PRODUCTS.length);
  for (const product of SHOP_PRODUCTS.filter(product => product.canonicalPath !== shopRoutePath(product))) {
    assert.ok(!SHOP_DETAIL_PRODUCTS.some(detail => detail.id === product.id), product.name + ': no duplicate detail');
    assert.ok(KNOWN_CATALOGUE_PRODUCT_IDS.has(product.id.toLowerCase()), product.name + ': preserve commerce identity');
  }
  const menuSource = readFileSync('src/lib/publicNavigation.ts','utf8');
  const menuShopLinks = [...menuSource.matchAll(/href:\s*'\/shop\/([a-z0-9-]+)\/'/g)].map(m => m[1]);
  assert.deepEqual(SHOP_DETAIL_PRODUCTS.map(product => product.slug).sort(), [...new Set(menuShopLinks)].sort(), 'Only actual menu Shop destinations should render');
});

// Arogya Yatra has one canonical slug; the legacy product slug must not return in any product identity file.
test('Arogya Yatra keeps its UUID, SKU and public URL under the canonical slug, with no legacy slug',()=>{
  const files=['src/content/cataloguePricing20261207.json','src/content/shopCatalogueDisplay.json','scripts/native_catalog_seed_products.json',
    'scripts/shop_express_register_20261207.json','scripts/shop_express_register_20261102.json','src/content/catalogSnapshot.ts',
    'src/content/shopProducts.ts','src/content/productCommerce.ts','src/content/shopCardCopy.ts','src/content/shopHeroWords.ts',
    'src/config/productCheckout.ts','src/pages/elsewhere/arogya-yatra.tsx','scripts/generate_shop_listings.py','scripts/render_catalogue_v4_review.py'];
  for(const f of files) assert.doesNotMatch(readFileSync(new URL('../'+f,import.meta.url),'utf8'),/['"\\]sehat['"\\]/i,f+': legacy sehat product slug');
  const rows=JSON.parse(readFileSync(new URL('../src/content/cataloguePricing20261207.json',import.meta.url),'utf8'));
  const price=rows.find(r=>r.slug==='elsewhere-arogya-yatra');
  assert.equal(price?.sku,'BRX5N8Q3');
  assert.equal(rows.filter(r=>r.sku==='BRX5N8Q3').length,1);
  assert.equal(shopCatalogueDisplay('sehat'),undefined);
  assert.equal(shopCatalogueDisplay('elsewhere-arogya-yatra')?.status,'active');
  const snap=readFileSync(new URL('../src/content/catalogSnapshot.ts',import.meta.url),'utf8');
  assert.match(snap,/id:'032039ce-c4ec-5d44-8fdb-d4d9ffb91f02', name:'Arogya Yatra', slug:'elsewhere-arogya-yatra'/);
  assert.match(snap,/canonicalPath:'\/elsewhere\/arogya-yatra\/'/);
});


test('pending menu leaves are discoverable, uniquely referenced and remain disabled until a route is added',()=>{
  const tree=[{sections:[{heading:'Products',links:[{label:'Elsewhere',children:[{label:'Rail',children:[{label:'PNR Status',pending:true},{label:'Journey Planner',href:'/elsewhere/rail/'}]}]}]}]}];
  const pending=catalogue.buildPublicShopShelf(tree,[],[],resolve);
  assert.equal(pending[0].discoveryStatus,'Coming soon');
  assert.equal(pending[0].sku,undefined);
  assert.equal(catalogueDisplaySku(pending[0]),browseCatalogueSku('/elsewhere/rail/pnr-status/'));
  assert.deepEqual([...catalogue.cataloguePaletteBySlug(pending,[1,2,3,4,5]).values()],[1,2,3]);
  tree[0].sections[0].links[0].children[0].children[0]={label:'PNR Status',href:'/elsewhere/rail/pnr-status/'};
  const active=catalogue.buildPublicShopShelf(tree,[],[],resolve);
  assert.equal(active[0].discoveryStatus,'Pricing not listed');
  assert.equal(catalogueDisplaySku(active[0]),catalogueDisplaySku(pending[0]));
});
test('all Visa destination names and SKUs resolve from the manifest without adding separate Shop cards',()=>{
  const guides=JSON.parse(readFileSync(new URL('../src/content/visaProducts.json',import.meta.url),'utf8'));
  for(const guide of guides){
    assert.ok(catalogue.findVisaDestinations(guides,guide.name).some(match=>match.sku===guide.sku),guide.name);
    assert.deepEqual(catalogue.findVisaDestinations(guides,guide.sku),[guide]);
  }
  const tree=[{sections:[{heading:'Products',links:[{label:'Elsewhere',children:[{label:'Visa',children:guides.map(guide=>({label:guide.name,href:guide.path}))}]}]}]}];
  const result=catalogue.buildPublicShopShelf(tree,[],[],resolve);
  assert.deepEqual(result.map(row=>row.href),['/elsewhere/visa/','/shop/contribute/']);
});


test('Rail submenu links all resolve to registered static service pages without enabling enquiries', () => {
  const nav = readFileSync('src/lib/publicNavigation.ts', 'utf8');
  const rail = nav.split("label: 'Rail'")[1].split('] },')[0];
  const expected = ["pnr-status","live-train-status","seat-availability","trains-between-stations","train-schedule","train-fare","live-station-status","coach-position"];
  const registry = JSON.parse(readFileSync('config/public-pages.json','utf8'));
  for (const id of expected) {
    const path = '/elsewhere/rail/' + id;
    assert.ok(rail.includes("href: '" + path + "/'"));
    assert.ok(registry.pages.some(page => page.path === path));
    assert.ok(readFileSync('src/pages' + path + '.tsx','utf8').includes('service="' + id + '"'));
  }
  assert.ok(!rail.includes('pending: true'));
  assert.ok(rail.includes("href: '/elsewhere/rail/'"));
  const view = readFileSync('src/components/elsewhere/RailServicePage.tsx','utf8');
  assert.ok(view.includes('Live enquiry not yet available'));
  for (const forbidden of ['<form', '<input', '<button', 'fetch(']) assert.ok(!view.includes(forbidden), forbidden);
});

test('all approved WhatsApp Flows have a unique catalogue SKU or non-commerce reference', () => {
  const assets = JSON.parse(readFileSync(new URL('../src/content/whatsappFlowAssets.json', import.meta.url), 'utf8')).current;
  assert.equal(assets.length, 57);
  assert.equal(new Set(assets.map(asset => asset.displaySku)).size, 57);
  assert.equal(assets.filter(asset => asset.skuKind === 'registered').length, 41);
  const source = readFileSync(new URL('../src/content/shopProducts.ts', import.meta.url), 'utf8')
    + readFileSync(new URL('../src/config/services.ts', import.meta.url), 'utf8')
    + readFileSync(new URL('../src/components/ShopListingView.tsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../src/config/subscribe.ts', import.meta.url), 'utf8');
  for (const asset of assets) {
    assert.match(asset.displaySku, /^[A-Z0-9]{8}$/);
    if (asset.skuKind === 'reference') {
      assert.equal(asset.displaySku, browseCatalogueSku(asset.referencePath));
      assert.equal(registeredShopSku({ slug: 'browse:' + asset.referencePath }), undefined);
    } else {
      assert.equal(asset.skuKind, 'registered');
      assert.ok(!asset.displaySku.startsWith('Z'));
      assert.ok(source.includes("'" + asset.displaySku + "'"), asset.flowName);
      assert.equal(asset.referencePath, undefined);
    }
  }
  assert.equal(assets[0].status, 'PUBLISHED');
  // Subscribe v3 remains draft; only Flight is published.
  assert.equal(assets[53].flowName, '54-WA-WD-Subscribe-v3');
  assert.equal(assets[53].flowId, '4476960405769910');
  assert.equal(assets[53].status, 'DRAFT');
  assert.ok(assets.slice(1).every(asset => asset.status === 'DRAFT'));
});

test('Bharat Studio brief validates allowed options, whitespace and limits before review',()=>{
  const brief={ ...EMPTY_STUDIO_BRIEF, service:'Custom software', business:' Example ', brief:' Build a portal ' };
  assert.equal(formatBharatStudioBrief(EMPTY_STUDIO_BRIEF),null);
  assert.equal(formatBharatStudioBrief({...brief,service:'Unknown'}),null);
  assert.equal(formatBharatStudioBrief({...brief,business:'   '}),null);
  assert.equal(formatBharatStudioBrief({...brief,brief:'x'.repeat(501)}),null);
  assert.equal(formatBharatStudioBrief({...brief,budget:'Invented'}),null);
  assert.match(formatBharatStudioBrief(brief), /Business or project: Example\nRequirements: Build a portal/);
});

// Card colour and mark follow shelf position, whatever the menu does.
const { SHOP_CARD_TABLE, shopCardSlotIndex } = await import('../src/lib/shopCardSlots.ts');
const slotRows = SHOP_CARD_TABLE.map((entry, slot) => ({ ...entry, slot }));
const shelfFor = names => catalogue.buildPublicShopShelf(
  [{ sections: [{ heading: 'Products', links: names.map(n => ({ label: n, href: '/' + n + '/' })) }] }], [], [], resolve);
const assertDealt = rows => {
  const dealt = catalogue.cataloguePaletteBySlug(rows, slotRows);
  rows.forEach((card, i) => assert.equal(dealt.get(card.slug).slot, shopCardSlotIndex(i), card.slug));
  rows.slice(1).forEach((card, i) => assert.notEqual(dealt.get(card.slug).mark, dealt.get(rows[i].slug).mark));
  return dealt;
};
const permutations = items => items.length < 2 ? [items]
  : items.flatMap((item, i) => permutations(items.filter((_, j) => j !== i)).map(rest => [item, ...rest]));

test('the card table has five distinct rows', () => {
  assert.equal(SHOP_CARD_TABLE.length, 5);
  for (const key of ['colour', 'ink', 'mark']) assert.equal(new Set(SHOP_CARD_TABLE.map(r => r[key])).size, 5);
});
test('every menu order deals colours and marks 1-2-3-4-5 by position', () => {
  const orders = permutations(['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(orders.length, 720);
  for (const order of orders) assertDealt(shelfFor(order));
});
test('adding or removing a product anywhere re-deals only the cards after it', () => {
  const names = Array.from({ length: 12 }, (_, i) => 'p' + i);
  const before = assertDealt(shelfFor(names));
  for (let at = 0; at <= names.length; at++) {
    const after = assertDealt(shelfFor([...names.slice(0, at), 'new', ...names.slice(at)]));
    names.forEach((n, i) => assert.equal(after.get('browse:/' + n).slot, shopCardSlotIndex(i < at ? i : i + 1)));
    if (at < names.length) assertDealt(shelfFor(names.filter((_, i) => i !== at)));
  }
  assert.equal(before.size, names.length + 1); // plus Contribute, always last
});
test('Home and Shop deal from the same function and table', () => {
  for (const file of ['ShopListingView.tsx', 'public/HomeShopSpotlight.tsx']) {
    const source = readFileSync(new URL('../src/components/' + file, import.meta.url), 'utf8');
    assert.match(source, /cataloguePaletteBySlug\(\s*\w+,\s*SHOP_CARD_SLOTS\s*\)/);
  }
});
