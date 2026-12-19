#!/usr/bin/env node
/**
 * Browser check: a server-confirmed retry in the paid request journeys (Submit Request and
 * Request Amendment) is ONE side-by-side Cancel / Pay row at every width, and nothing on that
 * screen starts a payment by itself. Synthetic responses only, against the immutable loopback
 * export (scripts/serve_public_qa.mjs). Every non-static request is aborted; no session, OTP,
 * Razorpay order, charge or invoice is created. Not part of PR CI (needs a browser).
 *
 *   PUBLIC_QA_SNAPSHOT=1 PUBLIC_QA_BASE=https://127.0.0.1:4173/ node scripts/verify_retry_action_rows.mjs [--chromium <path>]
 * Env: PUBLIC_QA_OUTPUT (screenshots, default /tmp/wecare-retry-rows).
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { canonicalOrigin, qaOrigin } from './public_qa_origin.mjs';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';
const { origin, snapshot } = qaOrigin();
assert.ok( snapshot, 'Run against the loopback export only' );
const args = process.argv.slice( 2 );
const executablePath = args.includes( '--chromium' ) ? args[ args.indexOf( '--chromium' ) + 1 ] : undefined;
const out = process.env.PUBLIC_QA_OUTPUT || '/tmp/wecare-retry-rows';
await mkdir( out, { recursive: true } );
const cors = { 'access-control-allow-origin': origin.origin, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type, x-customer-csrf', 'cache-control': 'no-store' };
const json = ( route, data, status = 200 ) => route.fulfill( { status, contentType: 'application/json', headers: cors, body: JSON.stringify( data ) } );
const apiPaths = new Set( [ '/api/ecommerce/customer-session', '/api/ecommerce/prepare-checkout', '/api/customer/profile', '/api/ecommerce/checkout', '/api/ecommerce/my-orders', '/api/ecommerce/checkout/status' ] );
const isApi = url => ( url.origin === origin.origin || url.origin === canonicalOrigin.origin ) && apiPaths.has( url.pathname );
const profile = { status: 'PROFILE_READY', contactId: 'qa-contact', name: 'Synthetic Customer', firstName: 'Synthetic', lastName: 'Customer', profileComplete: true, addressComplete: true, legalAccepted: true,
  address: { addressLine1: 'Synthetic street', locality: 'Synthetic area', city: 'Kolkata', state: 'West Bengal', postalCode: '700001', country: 'India', countryCode: 'IN', fullAddress: 'Synthetic street, Kolkata' }, phone: '', email: '' };
const number = 'WD-ORD-7ZTSG8X7', amount = 10968, requestKey = 'a'.repeat( 32 );
const browser = await chromium.launch( executablePath ? { executablePath } : {} );
const results = [];
for ( const [ service, prefix ] of [ [ 'submit-request', 'request-service-web-' ], [ 'request-amendment', 'request-amendment-web-' ] ] ) {
  for ( const width of [ 320, 360, 390, 768, 1024, 1440 ] ) {
    const name = `${ service } retry row at ${ width }px`;
    const context = await browser.newContext( { viewport: { width, height: width >= 768 ? 900 : 844 }, hasTouch: width < 768, reducedMotion: 'reduce', serviceWorkers: 'block', ignoreHTTPSErrors: true } );
    const calls = [];
    try {
      await context.addInitScript( () => localStorage.setItem( 'wecare.customer.sessionHint', JSON.stringify( { csrfToken: 'qa-csrf', expiresAt: Date.now() + 3600000, persistent: false } ) ) );
      await context.route( '**/*', async route => {
        const req = route.request(), url = new URL( req.url() ), method = req.method();
        if ( url.href === 'https://checkout.razorpay.com/v1/checkout.js' ) {
          return route.fulfill( { contentType: 'application/javascript', body: 'window.Razorpay=class{constructor(o){this.o=o;}on(){}open(){window.__opened=(window.__opened||0)+1;}close(){}};' } );
        }
        if ( method === 'OPTIONS' && isApi( url ) ) return route.fulfill( { status: 204, headers: cors } );
        if ( url.origin !== origin.origin && !isApi( url ) ) return route.abort();
        if ( url.pathname === '/api/ecommerce/customer-session' ) return json( route, { accessToken: 'qa-only-not-a-real-token', expiresAt: Date.now() + 3600000 } );
        if ( url.pathname === '/api/customer/profile' || ( url.pathname === '/api/ecommerce/prepare-checkout' && req.postDataJSON()?.action === 'profile' ) ) return json( route, profile );
        if ( url.pathname === '/api/ecommerce/my-orders' ) return json( route, { orders: [ { orderNumber: number, referenceId: 'qa-order-ref', createdAt: 1700000000, amountPaise: 30000, currency: 'INR', currencyUnexpected: false, status: 'captured' } ], cursor: '' } );
        if ( url.pathname === '/api/ecommerce/checkout' && method === 'POST' ) {
          const body = req.postDataJSON() || {};
          calls.push( body.action );
          if ( body.action === prefix + 'status' ) {
            return json( route, { ...( service === 'request-amendment' ? { serviceCode: 'REQUEST_AMENDMENT' } : {} ), state: 'pending', orderNumber: number, requestKey,
              amountPaise: amount, resumeAvailable: true, supportReference: 'WD-PAY-FIXTURE', ...( body.reconcile ? { paymentCheck: 'not_captured' } : {} ) } );
          }
          if ( body.action === 'customer-dues-list' ) return json( route, { invoices: [] } );
          if ( body.action === 'request-linked-receipts' ) return json( route, { orderNumber: number, linkedReceipts: [], complete: true } );
          if ( body.action === 'request-service-web-summaries' ) return json( route, { requestsByOrder: { [ number ]: [] }, servicePaymentsByOrder: { [ number ]: [] } } );
          if ( body.action === 'drop-docs-web-history' ) return json( route, { contract: 'F003-website-v1', orderNumber: number, documents: [], responses: [], cursor: '' } );
          return json( route, { error: 'UNEXPECTED' }, 400 );
        }
        if ( method === 'GET' && allowedCheckoutStatic( url, origin ) ) return route.continue();
        return route.abort();
      } );
      const page = await context.newPage();
      await page.goto( new URL( `/orders/request/#action=${ service }&order=${ number }`, origin ).href, { waitUntil: 'domcontentloaded' } );
      const form = page.locator( '.sr-form' );
      const pay = form.getByRole( 'button', { name: /^Pay ₹/ } );
      await pay.waitFor( { timeout: 20000 } );
      const m = await page.evaluate( () => {
        const row = document.querySelector( '.sr-form .sr-actions' );
        const buttons = [ ...row.querySelectorAll( 'button' ) ];
        const [ cancel, payBtn ] = buttons.map( b => b.getBoundingClientRect() );
        return { labels: buttons.map( b => b.textContent.trim() ), sameRow: Math.abs( cancel.top - payBtn.top ) < 1 && cancel.right <= payBtn.left + 0.5,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, minHeight: Math.min( cancel.height, payBtn.height ) };
      } );
      assert.deepEqual( m.labels, [ 'Cancel', `Pay ₹${ ( amount / 100 ).toFixed( 2 ) }` ] );
      assert.equal( m.sameRow, true, 'Cancel and Pay share one row' );
      assert.ok( m.overflow <= 0, `no horizontal overflow (${ m.overflow })` );
      assert.ok( m.minHeight >= 44, 'touch targets at least 44px' );
      await page.waitForTimeout( 300 );
      assert.equal( await page.evaluate( () => window.__opened || 0 ), 0, 'nothing opens a payment window without a click' );
      assert.ok( !calls.some( a => a?.endsWith( 'prepare' ) || a?.endsWith( 'resume' ) ), 'no prepare or resume without a click' );
      await page.screenshot( { path: join( out, `${ service }-retry-${ width }.png` ), fullPage: false } );
      results.push( { scenario: name, pass: true } );
    } catch ( error ) {
      results.push( { scenario: name, pass: false, error: String( error?.message || error ).slice( 0, 300 ) } );
    } finally { await context.close(); }
  }
}
await browser.close();
for ( const r of results ) console.log( JSON.stringify( r ) );
const failed = results.filter( r => !r.pass ).length;
console.log( JSON.stringify( { scenarios: results.length, passed: results.length - failed, failed, screenshots: out } ) );
process.exit( failed ? 1 : 0 );
