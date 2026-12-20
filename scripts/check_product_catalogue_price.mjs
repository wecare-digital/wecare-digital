import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchProductPrice, matchShopProductPrice } from '../src/lib/productPriceMatch.ts';
const live={available:true,sku:'ETR6M3K8',paise:12345,rupees:'123.45',breakdown:{itemSubtotalPaise:12345,totalPayablePaise:20000}};
test('product price follows backend changes and matches the canonical variant',()=>{
  assert.deepEqual(matchProductPrice(live,'ETR6M3K8'),{state:'ready',paise:12345,singleTotalPaise:20000,formattedPrice:'₹123.45'});
  assert.equal(matchProductPrice({...live,paise:20000,breakdown:{...live.breakdown,itemSubtotalPaise:20000}},'ETR6M3K8').formattedPrice,'₹200.00');
  for(const row of [undefined,{available:false},{...live,sku:'Z17MZGIL'},{...live,paise:1},{...live,breakdown:undefined}]) assert.equal(matchProductPrice(row,'ETR6M3K8').state,'unavailable');
});
test('Contribute separates the base and current total and rejects legacy gross quotes',()=>{
  const row={...live,sku:undefined,paise:30000,breakdown:{itemSubtotalPaise:30000,totalPayablePaise:41307}};
  assert.equal(matchProductPrice(row,'CNT5Q2M8',true).formattedPrice,'₹300.00');
  assert.equal(matchProductPrice(row,'CNT5Q2M8',true).singleTotalPaise,41307);
  assert.equal(matchProductPrice({...row,breakdown:{itemSubtotalPaise:20645,totalPayablePaise:30000}},'CNT5Q2M8',true).state,'unavailable');
  assert.equal(matchProductPrice(row,'CNT5Q2M8').state,'unavailable');
});

test('current slug can resolve a single exact stable SKU during catalogue rename',()=>{
  const renamed={ 'current-slug':live };
  assert.equal(matchShopProductPrice(renamed,'current-slug','ETR6M3K8').state,'ready');
  assert.equal(matchShopProductPrice(renamed,'new-slug','ETR6M3K8').state,'ready');
  assert.equal(matchShopProductPrice({a:live,b:live},'new-slug','ETR6M3K8').state,'unavailable');
  assert.equal(matchShopProductPrice({...renamed,'new-slug':{...live,sku:'WRONGSKU'}},'new-slug','ETR6M3K8').state,'unavailable');
  assert.equal(matchShopProductPrice(renamed,'new-slug','OTHER123').state,'unavailable');
  assert.equal(matchShopProductPrice(renamed,'new-slug','').state,'unavailable');
});
