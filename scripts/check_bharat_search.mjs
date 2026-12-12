import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import directory from '../src/content/bharatSearch.json' with { type: 'json' };
import { publicControlShareUrl } from '../src/lib/publicControlRoutes.ts';

const read = path => readFileSync(path, 'utf8');
test('publisher review reconciles the complete source directory without granting ingestion rights', () => {
  const review = JSON.parse(read('docs/execution/bharat-search-publisher-review-20261212.json'));
  const entries = review.entries;
  const ids = entries.map(entry => entry.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate publisher review');
  assert.deepEqual([...ids].sort(), Object.keys(directory.sources).sort(), 'publisher review coverage');
  assert.equal(review.sourceCount, entries.length);
  const counts = {initial_content_response: 0, retry_content_response: 0, direct_probe_unresolved: 0};
  for (const entry of entries) {
    const source = directory.sources[entry.id];
    assert.equal(entry.url, source.url, entry.id + ' reviewed URL');
    assert.equal(entry.name, source.name, entry.id + ' reviewed name');
    assert.ok(Object.hasOwn(counts, entry.probe), entry.id + ' review status');
    counts[entry.probe]++;
    assert.equal(entry.redistribution, 'not_approved_for_ingestion', entry.id + ' review is link-only');
    assert.ok(entry.policyGroup === null || Object.hasOwn(review.policyGroups, entry.policyGroup), entry.id + ' policy reference');
  }
  assert.equal(review.initialContentResponses, counts.initial_content_response);
  assert.equal(review.retryContentResponses, counts.retry_content_response);
  assert.equal(review.totalContentResponses, counts.initial_content_response + counts.retry_content_response);
  assert.equal(review.unresolvedDirectProbes, counts.direct_probe_unresolved);
});
test('approved eight pages, 126 tabs, no research route; every tab identifies a known HTTPS publisher', () => {
  assert.deepEqual(directory.pages.map(p=>p.id), ['indices','economy','jan-suvidha','registry','yojana','ip','geography','statistics']);
  assert.deepEqual(directory.pages.map(p=>p.tabs.length), [14,12,19,12,17,9,27,16]);
  for (const p of directory.pages) {
    assert.equal(new Set(p.tabs.map(t=>t.id)).size,p.tabs.length);
    const path='/bharat-search/'+p.id;
    assert.ok(existsSync('src/pages'+path+'.tsx'));
    for (const file of ['src/pages/_app.tsx','scripts/generate-sitemap.js','scripts/generate-public-pages.js','src/lib/publicNavigation.ts']) assert.ok(read(file).includes(path),file+' '+path);
    for (const tab of p.tabs) {
      assert.ok(tab.description && tab.contextLabel && tab.sourceIds.length);
      for (const id of tab.sourceIds) {
        const source=directory.sources[id];
        assert.ok(source && source.name && source.description);
        const url=new URL(source.url);
        assert.equal(url.protocol,'https:');
        assert.ok(!url.username && !url.password && !url.hash);
      }
    }
    const canonical='https://wecare.digital'+path+'/';
    const tab=p.tabs[1].id;
    assert.equal(publicControlShareUrl(canonical,canonical+'?tab='+tab+'&query=private#private'),canonical+'?tab='+tab);
    assert.equal(publicControlShareUrl(canonical,canonical+'?tab=private'),canonical);
    assert.equal(publicControlShareUrl(canonical,canonical+'?tab='+tab+'&tab='+p.tabs[0].id),canonical);
  }
});
test('on-page results reuse V14 without redirects or private record collection',()=>{
  const source=read('src/components/public/BharatSearchPage.tsx');
  assert.match(source,/<PublicControlShelf/);
  assert.match(source,/rankPickerOptions/);
  assert.match(source,/queryValue=\{query\}/);
  assert.match(source,/<PublicDataResults/);
  assert.match(source,/state:'unpublished'/);
  assert.doesNotMatch(source,/<ActionLink|href=|window\.open/);
  const panel=read('src/components/public/PublicDataResults.tsx');
  assert.match(panel,/appearance="public"/);
  assert.match(panel,/No published data yet/);
  assert.doesNotMatch(panel,/href=|\bfetch\s*\(/);
  assert.match(source,/independent WECARE.DIGITAL information platform/);
  assert.doesNotMatch(source,/\bfetch\s*\(|localStorage|sessionStorage|dangerouslySetInnerHTML/);
  assert.equal(directory.pages.find(p=>p.id==='yojana').tabs.length,17);
  assert.equal(directory.pages.find(p=>p.id==='jan-suvidha').tabs.length,19);
});

test('IP route and Geography product and tourism topics',()=>{
  assert.ok(!existsSync('src/pages/bharat-search/intellect.tsx'));
  for(const file of ['src/pages/_app.tsx','scripts/generate-sitemap.js','scripts/generate-public-pages.js','src/lib/publicNavigation.ts','src/content/breadcrumbTrails.ts','src/content/publicPolicyDetails.ts','config/public-pages.json']) assert.ok(!read(file).includes('/bharat-search/intellect'),file+' retired route');
  const nav=read('src/lib/publicNavigation.ts');
  assert.ok(nav.indexOf("label: 'Bharat Search'")>nav.indexOf("label: 'GetKosh'"));
  const ip=directory.pages.find(p=>p.id==='ip');
  assert.equal(ip.name,'IP');
  assert.ok(ip.tabs.some(t=>t.id==='gi-tags'&&t.sourceIds.includes('gi-register')));
  const geo=directory.pages.find(p=>p.id==='geography');
  assert.deepEqual(geo.tabs.slice(-3).map(t=>[t.id,t.label]),[['odop','District Product'],['tourism','Tourism'],['maps','Maps']]);
  const district=geo.tabs.find(t=>t.id==='odop');
  assert.ok(district.sourceIds.includes('odop')&&district.sourceIds.includes('gi-register'));
  assert.ok(district.keywords.includes('GI products'));
  assert.equal(district.description,'Discover local products, crafts and industries across Bharat.');
  assert.match(read('src/components/public/BharatStateProfile.tsx'),/fields:\[\x27Languages\x27,\x27Heritage\x27,\x27Tourism\x27,\x27District Product\x27\]/);
  assert.ok(!geo.tabs.some(t=>['gi-products','product-trails','one-product-one-destination'].includes(t.id)));
  const c='https://wecare.digital/bharat-search/geography/';
  assert.equal(publicControlShareUrl(c,c+'?tab=odop'),c+'?tab=odop');
  assert.equal(publicControlShareUrl(c,c+'?tab=tourism'),c+'?tab=tourism');
  assert.equal(publicControlShareUrl('https://wecare.digital/bharat-search/ip/','https://wecare.digital/bharat-search/ip/?tab=gi-tags&state=west-bengal&query=private'),'https://wecare.digital/bharat-search/ip/?tab=gi-tags&state=west-bengal');
});
