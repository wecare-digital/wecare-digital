import assert from 'node:assert/strict';
import fs from 'node:fs';
import {isIndexableHtml} from '../public-sitemap-policy.mjs';
const read = path => fs.readFileSync(path,'utf8');
const data = JSON.parse(read('src/content/visaProducts.json'));
const sitemap = read('out/sitemap.xml');
const directory = read('out/elsewhere/visa/index.html');
const officialSources = JSON.parse(read('src/content/visaOfficialSources.json'));
const mappings = read('src/config/productCheckout.ts');
function checkLandmark(html,path) {
  assert.equal((html.match(/<main(?:\s|>)/g)||[]).length,1,path);
  assert.match(html,/<main[^>]*>[\s\S]*?<h1[ >][\s\S]*?<\/main>/,path);
}
checkLandmark(directory,'Visa directory');
assert.equal(data.length,250);
assert.match(directory,/data-public-search-field="standard"/);
assert.ok(!directory.includes('All destinations A–Z'));
assert.match(directory,/Filter by continent/);
assert.ok(isIndexableHtml(directory,'/elsewhere/visa'), 'The parent directory remains discoverable');
assert.ok(sitemap.includes('<loc>https://wecare.digital/elsewhere/visa/</loc>'));
const index = directory.replace(/<noscript[\s\S]*?<\/noscript>/g,'').split('id="guide-directory"')[1];
assert.ok(index, 'Missing server-rendered alphabetical directory');
const targets = [...index.matchAll(/<a\b[^>]* href="([^"]+)"/g)].map(m=>m[1]).filter(href=>href.startsWith('/elsewhere/visa/'));
assert.deepEqual(targets.sort(),data.map(p=>p.path).sort(),'One direct link per destination, independent of the pager');
assert.match(directory,/data-workspace-pagination/);
assert.match(directory,/<nav[^>]*aria-label="Destinations"/);
for (const label of ['Previous page','Next page','Sort destinations','Filter by continent']) assert.ok(directory.includes(label),label);
assert.equal((directory.match(/data-shop-slug="visa-/g)||[]).length,4);
for (const key of ['path','sku','slug','productId','title','meta']) {
  assert.equal(new Set(data.map(row=>row[key])).size,250,key);
}
for (const path of ['/elsewhere/visa/', ...data.map(p => p.path)]) {
  const html = read('out' + path + 'index.html');
  let previous = -1;
  for (const marker of [/>Policy details</g, />Stay connected</g, /<footer class="[^"]*\bft-footer\b/g]) {
    const matches = [...html.matchAll(marker)];
    assert.equal(matches.length, 1, path + ' ' + marker);
    assert.ok(matches[0].index > previous, path + ' misplaced ' + marker);
    previous = matches[0].index;
  }
}
for(const p of data){
  const html=read('out'+p.path+'index.html');
  checkLandmark(html,p.path);
  assert.equal((html.match(/<meta[^>]*name="robots"/g)||[]).length,1,p.path);
  assert.ok(html.includes('rel="canonical" href="https://wecare.digital'+p.path+'"'),p.path);
  for(const copy of ['Requirements for ','are pending verification. No reviewer or review date is available for this guide.', 'The guide price excludes official fees.', 'Get your guide in Vault via a WhatsApp link after review.','Guide review pending. Buying the kit does not submit a visa application or guarantee approval.','Check requirements before ordering','Document checklist','Filing instructions','Taxes and charges appear at checkout.','Which documents may be required?','What are the fees and processing times?','Where can an application be submitted?','Is filing included in the kit?','How is the guide delivered?','Assisted filing costs extra.']) assert.ok(html.includes(copy),p.path+' '+copy);
  // React separates adjacent text nodes with invisible comment markers.
  const content = html.replaceAll('<!-- -->','');
  assert.ok(p.question?.trim(),p.path);
  const question=p.question.replaceAll('&','&amp;').replaceAll("'",'&#x27;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const documents=content.split('<summary>Which documents may be required?</summary>')[1]?.split('</details>')[0];
  assert.ok(documents,p.path);
  assert.match(p.question, /\?$/, p.path);
  const guidance=content.split('id="before-you-apply"')[1].split('</main>')[0];
  assert.doesNotMatch(guidance, /\b(?:tell us|we (?:can )?check|apply now|book now|guaranteed approval)\b/i, p.path);
  if (p.code==='SG') {
    assert.ok(!content.includes('Transiting through Changi?')&&!documents.includes('<p><strong>Trip details to consider</strong> '+question+'</p>'),p.path);
  } else {
    assert.ok(documents.includes('<p><strong>Trip details to consider</strong> '+question+'</p>'),p.path);
  }
  assert.ok(content.includes(' tourist guide in Vault.'),p.path);
  const graph=[...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map(m=>JSON.parse(m[1]));
  const trails=graph.filter(node=>node['@type']==='BreadcrumbList');
  assert.equal(trails.length,1,p.path);
  assert.deepEqual(trails[0].itemListElement.map(item=>[item.position,item.name,item.item]),[
    [1,'Home','https://wecare.digital/'],[2,'Visa','https://wecare.digital/elsewhere/visa/'],[3,p.name,'https://wecare.digital'+p.path],
  ],p.path);
  assert.ok(graph.some(node=>node['@type']==='Service' && node.identifier===p.sku && node.url==='https://wecare.digital'+p.path),p.path);
  assert.match(html,/aria-label="Breadcrumb"/);
  assert.match(p.sku,/^[A-Z0-9]{8}$/);
  assert.ok(mappings.includes(`'${p.slug}': line( '${p.productId}', '${p.slug}', '${p.sku}'`),p.sku);
  assert.ok(html.includes('Choose visa type') && html.includes('Tourist') && html.includes('Work'),p.path);
  assert.ok(!html.includes('Review total') && !html.includes('Check availability'),p.path);
  assert.match(html, /<meta[^>]*name="robots"[^>]*content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"/);
  assert.ok(sitemap.includes('<loc>https://wecare.digital'+p.path+'</loc>'),p.path);
  assert.ok(isIndexableHtml(html,p.path.slice(0,-1)),p.path);
  assert.ok(html.includes(p.sku) && html.includes('Order your guide') && !html.includes('Online orders are closed.'),p.path);
  assert.ok(/class="(?:[^"]* )?pbb"/.test(html) && !html.includes('jetsave.in/'),p.path);
}
const slugs = new Set(data.map(p=>p.slug));
assert.deepEqual(new Set(Object.keys(officialSources)),slugs,'Every guide needs a reference');
// European Commission Schengen area and consular directory, checked 20 December 2026.
const schengen = new Set('AT BE BG HR CZ DK EE FI FR DE GR HU IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE CH'.split(' '));
assert.equal(data.filter(p=>schengen.has(p.code)).length,29);
for (const [slug,entry] of Object.entries(officialSources)) {
  assert.ok(slugs.has(slug),'Official sources key is not a real slug: '+slug);
  assert.ok(Array.isArray(entry.sources) && entry.sources.length>0,slug);
  assert.match(entry.lastReviewed,/^\d{4}-\d{2}-\d{2}$/,slug);
  const reviewed = new Date(entry.lastReviewed+'T00:00:00Z');
  assert.ok(!Number.isNaN(reviewed.getTime()) && reviewed.toISOString().slice(0,10)===entry.lastReviewed,'Invalid lastReviewed for '+slug);
  const product = data.find(p=>p.slug===slug);
  const html = read('out'+product.path+'index.html');
  assert.ok(!html.includes('your reviewed guide') && !html.includes('your reviewed checklist'),slug);
  assert.ok(html.indexOf('Guide review pending.') < html.indexOf('aria-label="Order your guide"'),slug);
  assert.ok(html.includes('href="#before-you-apply"') && html.includes('id="before-you-apply"'),slug);
  const hosts = new Set(entry.sources.map(source=>new URL(source.url).hostname));
  assert.equal(hosts.has('home-affairs.ec.europa.eu'),schengen.has(product.code),slug);
  assert.equal(product.question.includes('Schengen'),schengen.has(product.code),slug);
  assert.equal(html.includes('For a short visit across several Schengen countries'),schengen.has(product.code),slug);
  assert.equal(html.includes('These contacts are for referrals.'),entry.sources.some(s=>s.label.includes('territorial enquiries')),slug);
  assert.ok(html.includes('data-purpose-check="Tourist"') && html.includes('check entry and transit rules'),slug);
  if (entry.sources.some(s=>s.url.startsWith('https://www.mea.gov.in/indian-mission?'))) {
    assert.equal(html.split('href="https://www.mea.gov.in/indian-mission-abroad"').length-1,1,slug+' mission fallback');
  }
  if (hosts.has('idprotocolmea.gov.in')) {
    assert.ok(hosts.has('www.mea.gov.in'),slug+' needs a separate mission contact resource');
    assert.ok(html.includes('If the directory asks for validation'),slug);
  }
  assert.equal(new Set(entry.sources.map(source=>source.url)).size,entry.sources.length,slug);
  assert.match(html,/<section[^>]*aria-label="Official sources"/,slug);
  assert.ok(html.includes('Last reviewed '+entry.lastReviewed) && html.includes('Check the official source for current rules.'),slug);
  for (const {label,url} of entry.sources) {
    assert.ok(label,slug);
    assert.ok(new URL(url).protocol==='https:' && url.startsWith('https://'),'Official source must be https: '+url);
    assert.ok(html.includes('href="'+url+'"'),slug+' is missing '+url);
  }
}
console.log('250 unique product, checkout and SEO mappings. All guide pages have an order panel.');
