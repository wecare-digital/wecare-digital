import assert from 'node:assert/strict';
import fs from 'node:fs';
import {isIndexableHtml} from '../public-sitemap-policy.mjs';
const read = path => fs.readFileSync(path,'utf8');
const data = JSON.parse(read('src/content/visaProducts.json'));
const sitemap = read('out/sitemap.xml');
const directory = read('out/elsewhere/visa/index.html');
const mappings = read('src/config/productCheckout.ts');
function checkLandmark(html,path) {
  assert.equal((html.match(/<main(?:\s|>)/g)||[]).length,1,path);
  assert.match(html,/<main[^>]*>[\s\S]*?<h1[ >][\s\S]*?<\/main>/,path);
}
checkLandmark(directory,'Visa directory');
assert.equal(data.length,250);
for (const key of ['path','sku','slug','productId','title','meta']) {
  assert.equal(new Set(data.map(row=>row[key])).size,250,key);
}
for(const p of data){
  const html=read('out'+p.path+'index.html');
  checkLandmark(html,p.path);
  assert.match(p.sku,/^[A-Z0-9]{8}$/);
  assert.ok(mappings.includes(`'${p.slug}': line( '${p.productId}', '${p.slug}', '${p.sku}'`),p.sku);
  assert.ok(directory.includes('href="'+p.path+'"'),p.path);
  assert.ok(sitemap.includes('<loc>https://wecare.digital'+p.path+'</loc>'),p.path);
  assert.ok(isIndexableHtml(html,p.path.slice(0,-1)),p.path);
  assert.ok(html.includes(p.sku) && html.includes('Order your guide') && !html.includes('Online orders are closed.'),p.path);
  assert.ok(/class="(?:[^"]* )?pbb"/.test(html) && !html.includes('jetsave.in/'),p.path);
}
console.log('250 unique product, checkout and SEO mappings. All guide pages have an order panel.');
