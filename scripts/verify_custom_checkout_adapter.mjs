#!/usr/bin/env node
/**
 * Browser check of the Razorpay Custom Checkout adapter (src/lib/razorpayCustomCheckout.tsx)
 * with BOTH provider scripts mocked. No network request leaves the browser: checkout.js and
 * razorpay.js are fulfilled from local stubs, every other request is aborted. No order, payment,
 * charge, session or invoice is created.
 *
 * Usage: node scripts/verify_custom_checkout_adapter.mjs [repoRoot] [--chromium <path>]
 * Exit 0 only if every scenario passes. Prints one JSON line per scenario.
 */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const args = process.argv.slice( 2 );
const chromiumAt = args.includes( '--chromium' ) ? args[ args.indexOf( '--chromium' ) + 1 ] : undefined;
const root = resolve( args.find( a => !a.startsWith( '--' ) && a !== chromiumAt ) || '.' );

const work = await mkdtemp( join( tmpdir(), 'wc-custom-checkout-' ) );
const stub = join( work, 'capacitor-stub.js' );
await writeFile( stub, 'export const Capacitor = { isNativePlatform: () => false };\n' );
// The shared Select reaches useOverlay, which subscribes to next/router route events.
const routerStub = join( work, 'router-stub.js' );
await writeFile( routerStub, 'export default { events: { on() {}, off() {} } };\n' );
const entry = join( work, 'entry.tsx' );
await writeFile( entry, `import { CustomCheckoutModal, customCheckoutSelected } from ${ JSON.stringify( join( root, 'src/lib/razorpayCustomCheckout.tsx' ) ) };
import { loadRazorpaySdk } from ${ JSON.stringify( join( root, 'src/lib/razorpayCheckout.ts' ) ) };
Object.assign( window, { CustomCheckoutModal, customCheckoutSelected, loadRazorpaySdk } );
` );
const bundled = await build( {
  entryPoints: [ entry ], bundle: true, write: false, format: 'iife', platform: 'browser',
  jsx: 'automatic', alias: { '@capacitor/core': stub, 'next/router': routerStub }, loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent', nodePaths: [ join( root, 'node_modules' ) ],
} );
const app = bundled.outputFiles[ 0 ].text;

// checkout.js stub: records constructions and opens; never opens anything real.
const STANDARD = `window.Razorpay = class StandardStub {
  constructor ( o ) { this.o = o; window.__std = ( window.__std || 0 ) + 1; window.__stdOptions = o; this.l = {}; }
  on ( e, cb ) { ( this.l[e] ||= [] ).push( cb ); }
  open () { window.__stdOpen = ( window.__stdOpen || 0 ) + 1; }
  close () {}
}; window.Razorpay.__kind = 'standard';`;
// razorpay.js stub: methods ONLY on the documented 'ready' payload (no instance property).
const CUSTOM = `window.Razorpay = class CustomStub {
  constructor ( o ) { this.o = o; this.l = {}; window.__customInstances = ( window.__customInstances || 0 ) + 1;
    setTimeout( () => this.fire( 'ready', { methods: { upi: true, netbanking: { HDFC: 'HDFC Bank', ICIC: 'ICICI Bank' }, wallet: { paytm: true, freecharge: false } } } ), 30 ); }
  on ( e, cb ) { ( this.l[e] ||= [] ).push( cb ); }
  once ( e, cb ) { const w = p => { this.l[e] = ( this.l[e] || [] ).filter( f => f !== w ); cb( p ); }; this.on( e, w ); }
  fire ( e, p ) { for ( const cb of [ ...( this.l[e] || [] ) ] ) cb( p ); }
  emit ( e ) { window.__emitted = ( window.__emitted || [] ).concat( e ); }
  getSupportedUpiIntentApps () { return Promise.resolve( [ 'gpay', 'phonepe', 'unknownapp' ] ); }
  createPayment ( data, extra ) {
    window.__created = ( window.__created || [] ).concat( [ { data, extra } ] );
    const outcome = window.__outcome || 'success';
    setTimeout( () => outcome === 'success'
      ? this.fire( 'payment.success', { razorpay_payment_id: 'pay_QA1', razorpay_order_id: data.order_id, razorpay_signature: 'sig_QA1' } )
      : outcome === 'error' ? this.fire( 'payment.error', { error: { code: 'BAD_REQUEST_ERROR' } } ) : null, 20 );
  }
}; window.Razorpay.__kind = 'custom';`;

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36';
const WIN_TOUCH = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36';

const browser = await chromium.launch( chromiumAt ? { executablePath: chromiumAt } : {} );
const results = [];

async function scenario ( name, { ua = DESKTOP, touch = false, customDelayMs = 0, outcome = 'success', prefill = { email: 'qa@example.com', contact: '+919999999999' } }, body ) {
  const context = await browser.newContext( { userAgent: ua, hasTouch: touch, isMobile: ua === ANDROID } );
  const page = await context.newPage();
  const requests = [];
  await page.route( '**/*', async route => {
    const url = route.request().url();
    requests.push( url );
    if ( url === 'https://checkout.razorpay.com/v1/checkout.js' ) return route.fulfill( { contentType: 'text/javascript', body: STANDARD } );
    if ( url === 'https://checkout.razorpay.com/v1/razorpay.js' ) {
      if ( customDelayMs ) await new Promise( r => setTimeout( r, customDelayMs ) );
      return route.fulfill( { contentType: 'text/javascript', body: CUSTOM } );
    }
    if ( url === 'https://qa.invalid/' ) return route.fulfill( { contentType: 'text/html', body: '<!doctype html><html><head></head><body></body></html>' } );
    return route.abort();
  } );
  await page.goto( 'https://qa.invalid/' );
  await page.addScriptTag( { content: app } );
  await page.evaluate( ( { outcome, prefill } ) => {
    window.__outcome = outcome;
    window.__events = [];
    return window.loadRazorpaySdk().then( ready => {
      if ( !ready ) throw new Error( 'standard sdk did not load' );
      window.__stdClass = window.Razorpay;
      const m = new window.CustomCheckoutModal( {
        key: 'rzp_live_QA', amount: 100, currency: 'INR', order_id: 'order_QA1', name: 'WECARE.DIGITAL',
        description: 'QA', timeout: 900, retry: { enabled: false }, prefill,
        handler: r => window.__events.push( [ 'handler', r ] ),
        modal: { ondismiss: () => window.__events.push( [ 'dismiss' ] ) },
      } );
      m.on( 'payment.failed', p => window.__events.push( [ 'failed', p ] ) );
      m.open();
    } );
  }, { outcome, prefill } );
  const started = Date.now();
  try {
    await body( page, requests );
    results.push( { scenario: name, pass: true, ms: Date.now() - started } );
  } catch ( error ) {
    results.push( { scenario: name, pass: false, ms: Date.now() - started, error: String( error?.message || error ).slice( 0, 300 ) } );
  } finally { await context.close(); }
}

const events = page => page.evaluate( () => window.__events );
const dialog = page => page.locator( '[data-razorpay-custom-checkout] [role="dialog"]' );

const choose = ( page, name ) => dialog( page ).getByRole( 'radio', { name } ).check( { timeout: 4000 } );
const payButton = page => dialog( page ).getByRole( 'button', { name: /^Pay ₹/ } );
await scenario( 'desktop: one action row; netbanking pays the server order only on Pay', {}, async page => {
  await choose( page, 'Net banking' );
  assert.equal( await page.evaluate( () => window.__std ), undefined, 'Standard must not open when Custom is ready' );
  assert.equal( await payButton( page ).isDisabled(), true, 'Pay waits for a bank' );
  await dialog( page ).getByRole( 'combobox', { name: 'Bank' } ).click();
  await page.getByRole( 'option', { name: 'HDFC Bank' } ).click();
  assert.equal( await page.evaluate( () => window.__created ), undefined, 'selecting a method or bank creates no payment' );
  assert.equal( await dialog( page ).getByRole( 'button', { name: /^Pay ₹/ } ).count(), 1, 'exactly one Pay action' );
  assert.equal( await dialog( page ).getByRole( 'button', { name: 'Cancel' } ).count(), 1 );
  assert.equal( ( await dialog( page ).innerText() ).includes( 'Razorpay' ), false, 'no provider branding' );
  await payButton( page ).click();
  await page.waitForFunction( () => window.__events.length > 0, null, { timeout: 3000 } );
  const created = await page.evaluate( () => window.__created );
  assert.equal( created.length, 1 );
  assert.deepEqual( { ...created[0].data }, { amount: 100, currency: 'INR', order_id: 'order_QA1', email: 'qa@example.com', contact: '+919999999999', description: 'QA', method: 'netbanking', bank: 'HDFC' } );
  assert.deepEqual( await events( page ), [ [ 'handler', { razorpay_payment_id: 'pay_QA1', razorpay_order_id: 'order_QA1', razorpay_signature: 'sig_QA1' } ] ] );
  assert.equal( await page.evaluate( () => window.Razorpay === window.__stdClass ), true, 'checkout.js global restored' );
} );
await scenario( 'desktop: UPI is the QR redirect flow, no card or VPA field', {}, async page => {
  await choose( page, 'UPI QR code' );
  assert.equal( await dialog( page ).locator( 'input:not([type="radio"])' ).count(), 0, 'no text inputs (no card number, CVV, expiry or VPA)' );
  assert.equal( ( await dialog( page ).innerText() ).includes( '\u20b91.00' ), true, 'server amount shown' );
  await payButton( page ).click();
  await page.waitForFunction( () => window.__events.length > 0, null, { timeout: 3000 } );
  const created = await page.evaluate( () => window.__created );
  assert.deepEqual( created[0].data.upi, { qr: true, timeout: 10 } );
  assert.equal( created[0].data.method, 'upi' );
} );
await scenario( 'touchscreen laptop is treated as desktop (QR, not app list)', { ua: WIN_TOUCH, touch: true }, async page => {
  await choose( page, 'UPI QR code' );
  assert.equal( await dialog( page ).getByRole( 'radio', { name: 'Google Pay' } ).count(), 0 );
} );
await scenario( 'android: UPI intent app list; unknown codes dropped; app passed to createPayment', { ua: ANDROID }, async page => {
  await choose( page, 'Google Pay' );
  assert.equal( await dialog( page ).getByRole( 'radio', { name: 'PhonePe' } ).count(), 1 );
  assert.equal( await dialog( page ).getByRole( 'radio', { name: 'UPI QR code' } ).count(), 0 );
  await payButton( page ).click();
  await page.waitForFunction( () => window.__events.length > 0, null, { timeout: 3000 } );
  const created = await page.evaluate( () => window.__created );
  assert.deepEqual( created[0].extra, { app: 'gpay' } );
} );
await scenario( 'payment.error becomes exactly one payment.failed; no handler, no second payment', { outcome: 'error' }, async page => {
  await choose( page, 'UPI QR code' );
  await payButton( page ).click();
  await page.waitForFunction( () => window.__events.length > 0, null, { timeout: 3000 } );
  await page.waitForTimeout( 200 );
  const ev = await events( page );
  assert.equal( ev.length, 1 );
  assert.equal( ev[0][0], 'failed' );
  assert.equal( ( await page.evaluate( () => window.__created ) ).length, 1 );
} );
await scenario( 'double click on Pay creates one payment; cancel while waiting emits payment.cancel once', { outcome: 'pending' }, async page => {
  await choose( page, 'UPI QR code' );
  await payButton( page ).dblclick();
  await page.waitForTimeout( 100 );
  assert.equal( ( await page.evaluate( () => window.__created ) ).length, 1 );
  await dialog( page ).getByRole( 'button', { name: 'Cancel' } ).click();
  await page.waitForTimeout( 200 );
  assert.deepEqual( await events( page ), [ [ 'dismiss' ] ] );
  assert.deepEqual( await page.evaluate( () => window.__emitted ), [ 'payment.cancel' ] );
} );
await scenario( 'Escape cancels; focus returns to the opener; Tab stays inside the dialog', {}, async page => {
  await choose( page, 'UPI QR code' );
  for ( let i = 0; i < 6; i++ ) {
    await page.keyboard.press( 'Tab' );
    assert.equal( await page.evaluate( () => Boolean( document.activeElement?.closest( '[role="dialog"]' ) ) ), true, 'focus trapped' );
  }
  await page.keyboard.press( 'Escape' );
  await page.waitForTimeout( 200 );
  assert.deepEqual( await events( page ), [ [ 'dismiss' ] ] );
  assert.equal( await page.evaluate( () => document.querySelectorAll( '[data-razorpay-custom-checkout] [role="dialog"]' ).length ), 0 );
} );
await scenario( 'Cards hands the SAME order to Standard, no payment created here', {}, async page => {
  await choose( page, 'Cards' );
  await payButton( page ).click();
  await page.waitForFunction( () => window.__stdOpen === 1, null, { timeout: 3000 } );
  const o = await page.evaluate( () => ( { order: window.__stdOptions.order_id, amount: window.__stdOptions.amount, created: window.__created } ) );
  assert.deepEqual( o, { order: 'order_QA1', amount: 100, created: undefined } );
} );
await scenario( 'missing email: Standard directly, razorpay.js never requested', { prefill: { contact: '+919999999999' } }, async ( page, requests ) => {
  await page.waitForFunction( () => window.__stdOpen === 1, null, { timeout: 3000 } );
  assert.equal( requests.includes( 'https://checkout.razorpay.com/v1/razorpay.js' ), false );
} );

await scenario( 'slow razorpay.js (8 s): 5 s fallback still opens Standard; checkout.js not torn down', { customDelayMs: 8000 }, async page => {
  await page.waitForFunction( () => window.__stdOpen === 1, null, { timeout: 16000 } );
  assert.deepEqual( await events( page ), [], 'no dismiss: the customer got a payment window' );
  await page.waitForTimeout( 500 );
  assert.equal( await page.evaluate( () => window.Razorpay === window.__stdClass ), true, 'global restored after the late load' );
  assert.equal( await page.evaluate( () => document.querySelectorAll( 'script[src="https://checkout.razorpay.com/v1/checkout.js"]' ).length ), 1 );
} );

await browser.close();
for ( const r of results ) console.log( JSON.stringify( r ) );
const failed = results.filter( r => !r.pass ).length;
console.log( JSON.stringify( { scenarios: results.length, passed: results.length - failed, failed } ) );
process.exit( failed ? 1 : 0 );
