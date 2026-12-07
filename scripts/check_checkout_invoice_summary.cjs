const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const output = esbuild.buildSync({
  entryPoints: [path.join(root,'src/components/cart/CheckoutReceipt.tsx')],
  bundle: true, platform: 'node', format: 'cjs', external: ['react'], write: false,
  jsx: 'automatic',
});
const m = new Module(path.join(root,'checkout-receipt-fixture.cjs'), module);
m.filename = path.join(root,'checkout-receipt-fixture.cjs');
m.paths = Module._nodeModulePaths(root);
m._compile(output.outputFiles[0].text, m.filename);
const Receipt = m.exports.default;
function rows(charges) {
  const quote = {currency:'INR', items:[{name:'QA',quantity:1,unitPricePaise:charges.merchandisePaise,totalPaise:charges.merchandisePaise}],charges};
  const html = renderToStaticMarkup(React.createElement(Receipt, {quote,invoiceSummary:true}));
  assert.doesNotMatch(html, /<ul[^>]*aria-label="Order items"/, 'Cart already lists its items');
  return [...html.matchAll(/<dt>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g)].map(x=>[x[1],x[2]]);
}
assert.deepEqual(rows({merchandisePaise:99,discountPaise:1,deliveryPaise:0,supplyGstPaise:0,convenienceFeePaise:2,convenienceGstPaise:0,totalPaise:100,discountLabel:'Delight'}),[
  ['Items Subtotal','₹0.99'],['Delight','−₹0.01'],['Convenience Fee','₹0.02'],['Amount payable','₹1.00']
], 'Invoice summary must omit zero rows and duplicate total wording');
assert.deepEqual(rows({merchandisePaise:10000,discountPaise:50,deliveryPaise:2500,supplyGstPaise:1800,convenienceFeePaise:356,convenienceGstPaise:64,totalPaise:14670,discountLabel:'Delight',deliveryLabel:'Express'}),[
  ['Items Subtotal','₹100.00'],['Delight','−₹0.50'],['Express','₹25.00'],['Convenience Fee','₹3.56'],['GST','₹18.64'],['Amount payable','₹146.70']
], 'Invoice summary must retain all nonzero charges and combine GST');
console.log('INVOICE_SUMMARY_PASS');

// Paid request receipts use the same rows as the cart; the service row carries only identity.
const requestQuote = {currency:'INR',items:[{name:'Submit Request',quantity:1,unitPricePaise:4900,totalPaise:4900}],charges:{merchandisePaise:4900,discountPaise:28,deliveryPaise:4900,supplyGstPaise:882,convenienceFeePaise:266,convenienceGstPaise:48,totalPaise:10968,discountLabel:'Delight',deliveryLabel:'Express'}};
const requestHtml = renderToStaticMarkup(React.createElement(Receipt,{quote:requestQuote,requestSummary:true,itemSku:'RSR7M2P9'}));
assert.match(requestHtml,/SKU: <span[^>]*>RSR7M2P9<\/span>/);
assert.equal((requestHtml.match(/₹49\.00/g)||[]).length,2,'One subtotal and one equal Express charge');
assert.deepEqual([...requestHtml.matchAll(/<dt>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g)].map(x=>[x[1],x[2]]),[['Items Subtotal','₹49.00'],['Delight','−₹0.28'],['Express','₹49.00'],['Convenience Fee','₹2.66'],['GST','₹9.30'],['Amount payable','₹109.68']]);
console.log('REQUEST_INVOICE_SUMMARY_PASS');

const tripQuote = {currency:'INR',items:[{name:'Elsewhere · Trip',quantity:1,unitPricePaise:89900,totalPaise:89900}],charges:{merchandisePaise:89900,discountPaise:530,deliveryPaise:4900,supplyGstPaise:16182,convenienceFeePaise:2761,convenienceGstPaise:497,totalPaise:113710,discountLabel:'Delight',deliveryLabel:'Express'}};
assert.deepEqual(rows(tripQuote.charges),[['Items Subtotal','₹899.00'],['Delight','−₹5.30'],['Express','₹49.00'],['Convenience Fee','₹27.61'],['GST','₹166.79'],['Amount payable','₹1,137.10']],'Trip checkout shows exact approved price breakdown');
