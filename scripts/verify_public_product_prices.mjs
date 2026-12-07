/** Immutable snapshot price presentation regression; never access a provider. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { qaOrigin, canonicalOrigin, verifyQaRevision } from './public_qa_origin.mjs';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';
const {origin,snapshot}=qaOrigin();
assert.ok(snapshot,'Product price regression must run against the loopback snapshot');
await verifyQaRevision(origin);
const browser=await chromium.launch({headless:true});
try {
  const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});
  let variant='ETR6M3K8', available=true, paise=89900, apiReads=0;
  function row(sku) {
    const supplyGstPaise=Math.round(paise*0.18), delightPaise=0, expressPaise=4900;
    const collectionBeforeConveniencePaise=paise+supplyGstPaise+expressPaise;
    const convenienceFeePaise=Math.round(collectionBeforeConveniencePaise*0.025);
    const convenienceGstPaise=Math.round(convenienceFeePaise*0.18);
    return {available,sku,paise,breakdown:{itemSubtotalPaise:paise,supplyGstPaise,delightPaise,expressPaise,collectionBeforeConveniencePaise,convenienceFeePaise,convenienceGstPaise,totalPayablePaise:collectionBeforeConveniencePaise+convenienceFeePaise+convenienceGstPaise,supplyGstBps:1800,convenienceGstBps:1800}};
  }
  const paths=new Set(['/elsewhere/trip/','/shop/guided-resolution/']);
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url()), method=route.request().method();
    if ((url.origin===origin.origin||url.origin===canonicalOrigin.origin) && url.pathname==='/api/ecommerce/service-prices' && method==='GET') {
      apiReads++;
      return route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin.origin},body:JSON.stringify({currency:'INR',prices:{},shopPrices:{'elsewhere-trip':row(variant),'guided-resolution':row('CGR9N6M4')}})});
    }
    if (['GET','HEAD'].includes(method) && (allowedCheckoutStatic(url,origin)||url.origin===origin.origin&&(paths.has(url.pathname)||/^\\/_next\\/data\\/[^/]+\\/(?:elsewhere\\/trip|shop\\/guided-resolution)\\.json$/.test(url.pathname)))) return route.continue();
    return route.abort();
  });
  const page=await context.newPage();
  await page.goto(new URL('/elsewhere/trip/',origin).href);
  const buy=page.locator('.pbb');
  await buy.getByText('₹899.00',{exact:true}).waitFor();
  assert.equal(await buy.getByRole('button',{name:'Checkout',exact:true}).count(),1);
  paise=99900;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await buy.getByText('₹999.00',{exact:true}).waitFor();
  variant='WRONG-SKU';
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await buy.getByText('Price at checkout',{exact:true}).waitFor();
  assert.equal(await buy.locator('.pbb-price').count(),0);
  await page.goto(new URL('/shop/guided-resolution/',origin).href);
  await page.locator('.shopd-price').getByText('₹999.00',{exact:true}).waitFor();
  available=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.locator('.shopd-price').getByText('Price at checkout',{exact:true}).waitFor();
  assert.ok(apiReads>=5,'Every tested change must read live price data');
  console.log('PASS: exact SKU price, staff price update, mismatched SKU, unavailable price and shared checkout action');
} finally {await browser.close();}
