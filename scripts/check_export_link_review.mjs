import assert from 'node:assert/strict';
import {exportedRoutes,extractExportLinks,pageExportUrl,reviewExportLinks} from './export_link_review.mjs';
const routes=exportedRoutes(['index.html','shop/index.html','shop/item/index.html','terms.html','downloads/guide.pdf','café/index.html']);
assert.equal(pageExportUrl('shop/item/index.html').href,'https://wecare.digital/shop/item/');
assert.equal(pageExportUrl('index.html').href,'https://wecare.digital/');
const links=extractExportLinks('<a href="../">Shop</a><a href="/terms?source=shop&amp;one=1">Terms</a><a href="/downloads/guide.pdf">Guide</a><a href="/café/">Café</a><a href="/missing/">Missing</a><a href="#form">Fragment</a><a href="/api/download">API</a><a href="https://example.com/">External</a><a data-href="/not-a-link">Not a link</a>');
assert.equal(links[1],'/terms?source=shop&one=1');
assert.deepEqual(reviewExportLinks('shop/item/index.html',links,routes),{checked:5,external:1,dynamic:1,unresolved:['/missing']});
console.log('Static export-link review contract passed');

assert.deepEqual(reviewExportLinks('index.html',['javascript:alert(1)','data:text/html,hello','https://user:pass@example.com/','tel:+12025550123','mailto:hello@example.com','https://example.com/'],routes),{checked:0,external:3,dynamic:0,unresolved:['Unsafe link protocol or credentials']});

// The verified S3-hosted sample is routed by the existing CDN, not a static page.
const sample='/get/secure/d/public/nano-climate/historical-report-sample.html';
assert.deepEqual(reviewExportLinks('atmos/nano-climate/index.html',[sample,'https://wecare.digital'+sample],routes),{checked:0,external:0,dynamic:2,unresolved:[]});
assert.deepEqual(reviewExportLinks('atmos/nano-climate/index.html',[sample+'?unexpected=1',sample+'#unexpected','/get/secure/u/mattercount/evidence/v1/private.pdf','/get/secure/d/public/nano-climate/unknown.html'],routes),{checked:3,external:0,dynamic:0,unresolved:['/get/secure/d/public/nano-climate/historical-report-sample.html','/get/secure/d/public/nano-climate/unknown.html','/get/secure/u/mattercount/evidence/v1/private.pdf']});
