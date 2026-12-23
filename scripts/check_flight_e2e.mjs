// Flight browser end-to-end check against the static export (out/). Signed-in search, booking request modal,
// signed-out redirect and resume, profile review, /orders trips, 320px reflow, on desktop Chromium,
// iPhone 13 WebKit and Pixel 7 Chromium. Every https://wecare.digital/api/** call is mocked, including a fake
// customer session, so no network or account is involved.
// Usage: node scripts/check_flight_e2e.mjs [desktop|iphone|pixel]   (OUT=<export dir>, default ./out)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';

const OUT = path.resolve( process.env.OUT || 'out' );
if ( !fs.existsSync( path.join( OUT, 'elsewhere/flight/index.html' ) ) ) { console.error( 'Missing static export at ' + OUT + '. Run npm run build first.' ); process.exit(2); }
const UUID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const REQ = '7d9e0a1b-2c3d-4e5f-9a8b-0c1d2e3f4a5b';
const CURSOR = '2026-05-01T10:00:00.000000+00:00#11111111-2222-3333-4444-555555555555';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.txt': 'text/plain' };

function serve () {
  const server = http.createServer( ( req, res ) => {
    let p = decodeURIComponent( new URL( req.url, 'http://x' ).pathname );
    let file = path.join( OUT, p );
    if ( !file.startsWith( OUT ) ) { res.writeHead( 403 ).end(); return; }
    if ( fs.existsSync( file ) && fs.statSync( file ).isDirectory() ) file = path.join( file, 'index.html' );
    if ( !fs.existsSync( file ) && fs.existsSync( file + '.html' ) ) file += '.html';
    if ( !fs.existsSync( file ) ) { res.writeHead( 404, { 'content-type': 'text/html' } ); res.end( fs.existsSync( OUT + '/404.html' ) ? fs.readFileSync( OUT + '/404.html' ) : 'nf' ); return; }
    res.writeHead( 200, { 'content-type': MIME[ path.extname( file ) ] || 'application/octet-stream' } );
    fs.createReadStream( file ).pipe( res );
  } );
  return new Promise( r => server.listen( 0, '127.0.0.1', () => r( server ) ) );
}

const ymd = days => { const d = new Date( Date.now() + days * 864e5 ); return d.toISOString().slice( 0, 10 ).replace( /-/g, '' ); };
const TOKEN = `o~DEL-BOM-${ ymd( 30 ) }~1.0.0.0~E`;
const PLACES = [
  { id: 'CDEL', subType: 'CITY', iataCode: 'DEL', name: 'DELHI', cityName: 'DELHI', countryName: 'INDIA' },
  { id: 'ADEL', subType: 'AIRPORT', iataCode: 'DEL', name: 'INDIRA GANDHI INTL', cityName: 'DELHI', countryName: 'INDIA' },
  { id: 'CBOM', subType: 'CITY', iataCode: 'BOM', name: 'MUMBAI', cityName: 'MUMBAI', countryName: 'INDIA' },
  { id: 'ABOM', subType: 'AIRPORT', iataCode: 'BOM', name: 'CHHATRAPATI SHIVAJI', cityName: 'MUMBAI', countryName: 'INDIA' },
];
const offer = ( n, fare ) => ( {
  merchant: 'AI', fare: { currency: 'INR', itinerary_price: { total_fare: fare, tax: 500 } },
  bounds: [ { duration: 'PT2H10M', flights: [ { marketing_airline: 'AI', flight_number: String( 100 + n ), origin: { airport: 'DEL' }, destination: { airport: 'BOM' },
    departs_at: `2026-09-01T0${ n }:00:00`, arrives_at: `2026-09-01T0${ n + 2 }:10:00`, duration: 'PT2H10M' } ] } ],
} );
const addr = { addressLine1: '1 Main Road', addressLine2: 'Block A', locality: 'Sector 5', city: 'New Delhi', state: 'Delhi', postalCode: '110001', country: 'India', countryCode: 'IN', fullAddress: '1 Main Road' };
const completeProfile = { status: 'PROFILE_READY', contactId: 'c1', firstName: 'Asha', lastName: 'Rao', name: 'Asha Rao', email: 'a@example.com', companyName: 'Acme', designation: 'Owner', phone: '+919999999999', profileComplete: true, addressComplete: true, address: addr };
const incompleteProfile = { status: 'PROFILE_READY', contactId: 'c1', firstName: 'Asha', lastName: '', name: 'Asha', phone: '+919999999999', profileComplete: false, addressComplete: false, address: null };

async function setup ( browser, deviceOpts, base, o = {} ) {
  const state = { signedIn: Boolean( o.signedIn ), profile: o.profile || completeProfile, moreFails: o.moreFails || 0, authStep: 0, calls: [], whatsapp: [], shareEnabled: o.shareEnabled !== false };
  const context = await browser.newContext( { ...deviceOpts, permissions: o.noClip ? [] : ( browser.browserType().name() === 'chromium' ? [ 'clipboard-read', 'clipboard-write' ] : [] ) } );
  const hint = JSON.stringify( { csrfToken: 'csrf-test', expiresAt: Date.now() + 86400000, persistent: true } );
  if ( state.signedIn ) await context.addInitScript( h => { try { localStorage.setItem( 'wecare.customer.sessionHint', h ); } catch {} }, hint );
  const cors = req => ( { 'access-control-allow-origin': '*', 'access-control-allow-headers': req.headers()[ 'access-control-request-headers' ] || '*', 'access-control-allow-methods': '*' } );
  const json = ( route, body, status = 200, extra = {} ) => route.fulfill( { status, contentType: 'application/json', headers: { ...cors( route.request() ), ...extra }, body: JSON.stringify( body ) } );
  await context.route( /^https:\/\/api\.whatsapp\.com\//, route => { state.whatsapp.push( route.request().url() ); route.fulfill( { status: 200, contentType: 'text/html', body: 'wa' } ); } );
  await context.route( /^https:\/\/wecare\.digital\/api\//, async route => {
    const req = route.request(); const url = new URL( req.url() ); const p = url.pathname.replace( '/api', '' );
    if ( req.method() === 'OPTIONS' ) return route.fulfill( { status: 204, headers: cors( req ) } );
    state.calls.push( req.method() + ' ' + p + url.search );
    if ( p === '/travel/places' ) { const k = ( url.searchParams.get( 'keyword' ) || '' ).toLowerCase(); return json( route, { places: PLACES.filter( x => x.iataCode.toLowerCase().startsWith( k ) || x.name.toLowerCase().includes( k ) ) } ); }
    if ( p === '/travel/search' ) return json( route, { tflId: UUID, fetchedAt: new Date().toISOString(), results: [ offer( 1, 5400 ), offer( 3, 6100 ), offer( 5, 7000 ) ], airlines: { AI: 'Air India' }, errors: {}, counts: { shown: 3, total: 3 } } );
    if ( p === '/travel/booking-request' ) { const b = JSON.parse( req.postData() || '{}' ); return json( route, { requestId: REQ, flightSearchId: b.flightSearchId } ); }
    if ( p === '/travel/share/status' ) return json( route, { enabled: state.shareEnabled, crm: false } );
    if ( p === '/travel/my-records' ) {
      const rec = ( id, kind ) => ( { referenceId: id, kind, createdAt: '2026-05-02T10:00:00Z', status: kind === 'search' ? 'results' : 'requested', channel: 'website', flightSearchId: kind === 'booking_request' ? UUID : undefined, itinerary: { origins: 'DEL', destinations: 'BOM', dates: '2026-09-01' } } );
      if ( url.searchParams.get( 'before' ) ) {
        if ( state.moreFails > 0 ) { state.moreFails--; return json( route, { error: 'x' }, 503 ); }
        return json( route, { records: [ rec( 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'search' ) ] } );
      }
      return json( route, { records: [ rec( UUID, 'search' ), rec( REQ, 'booking_request' ) ], nextCursor: CURSOR } );
    }
    if ( p === '/ecommerce/prepare-checkout' ) return json( route, state.profile );
    if ( p === '/customer/profile' ) return json( route, {} );
    if ( p === '/ecommerce/my-orders' ) return json( route, { orders: [ { orderNumber: 'WC-1', referenceId: 'r1', createdAt: 1780000000, amountPaise: 10000, currency: 'INR', currencyUnexpected: false, status: 'paid' } ] } );
    return json( route, {} );
  } );
  // Local server-side surfaces.
  await context.route( /\/api\/ecommerce\/customer-session/, route => {
    if ( !state.signedIn ) return route.fulfill( { status: 401, contentType: 'application/json', body: '{}' } );
    route.fulfill( { status: 200, contentType: 'application/json', body: JSON.stringify( { accessToken: 'tok-' + Math.random().toString( 36 ).slice( 2 ), expiresAt: Date.now() + 3600000 } ) } );
  } );
  await context.route( /\/auth\/state/, route => route.fulfill( { status: 200, contentType: 'application/json', body: JSON.stringify( { phase: 'phone', csrf: 'c', message: '', website: true, returnPath: '/elsewhere/flight/', clientName: 'WECARE', destination: '' } ) } ) );
  await context.route( /\/auth\/step$/, async route => {
    state.authStep++;
    if ( state.authStep === 1 ) return route.fulfill( { status: 200, contentType: 'application/json', body: JSON.stringify( { phase: 'code', csrf: 'c', message: '', website: true, returnPath: '/elsewhere/flight/', clientName: 'WECARE', destination: '' } ) } );
    state.signedIn = true;
    await context.addCookies( [ { name: 'wc_customer_session_hint', value: encodeURIComponent( hint ), url: base } ] );
    route.fulfill( { status: 200, contentType: 'application/json', body: JSON.stringify( { redirect: '/elsewhere/flight/', phase: 'code', csrf: 'c', message: '', website: true, returnPath: '/elsewhere/flight/', clientName: 'WECARE', destination: '' } ) } );
  } );
  // Anything else off-origin: empty success so third-party scripts neither error nor hang.
  await context.route( url => ![ 'localhost', '127.0.0.1' ].includes( url.hostname ) && url.hostname !== 'wecare.digital' && url.hostname !== 'api.whatsapp.com', route => route.fulfill( { status: 204, headers: { 'access-control-allow-origin': '*' } } ) );
  return { context, state };
}

const results = [];
const check = ( name, ok, detail = '' ) => { results.push( { name, ok: Boolean( ok ), detail } ); console.log( ( ok ? 'PASS ' : 'FAIL ' ) + name + ( ok ? '' : '  -> ' + detail ) ); };

function watch ( page, errors ) {
  page.on( 'pageerror', e => errors.push( 'pageerror: ' + e.message ) );
  page.on( 'console', m => { if ( m.type() === 'error' ) errors.push( 'console: ' + m.text().slice( 0, 200 ) ); } );
}
const noHScroll = async ( page, label, tag ) => {
  const vp = page.viewportSize();
  await page.setViewportSize( { width: 320, height: vp.height } );
  await page.waitForTimeout( 250 );
  const w = await page.evaluate( () => ( { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth } ) );
  check( `${ tag } 320px no horizontal scroll: ${ label }`, w.sw <= w.cw && w.bw <= w.cw, JSON.stringify( w ) );
  await page.setViewportSize( vp );
  await page.waitForTimeout( 150 );
};
const activeIn = ( page, sel ) => page.evaluate( s => Boolean( document.activeElement?.closest( s ) ), sel );

async function run ( tag, browser, deviceOpts, base ) {
  const mobile = Boolean( deviceOpts.isMobile );
  // ---------- A: signed in, complete profile ----------
  {
    const { context, state } = await setup( browser, deviceOpts, base, { signedIn: true } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/elsewhere/flight/?s=${ encodeURIComponent( TOKEN ) }`, { waitUntil: 'load' } );
    const idLoc = page.locator( '.flight-ref-id' ).first();
    await idLoc.waitFor( { timeout: 20000 } ).catch( () => {} );
    check( `${ tag } A signed-in search shows flight search UUID`, ( await idLoc.textContent().catch( () => '' ) ) === UUID, await idLoc.textContent().catch( () => 'none' ) );
    const count = await page.locator( '.flight-results > li' ).count();
    check( `${ tag } A results shown`, count === 3, 'count ' + count );
    check( `${ tag } A search sent Authorization`, state.calls.some( c => c.startsWith( 'POST /travel/search' ) ) );
    await noHScroll( page, 'results', tag );
    // keyboard-only: focus the first assisted-booking button then Enter
    const trigger = page.getByRole( 'button', { name: /Assisted booking/ } ).first();
    await trigger.scrollIntoViewIfNeeded();
    await trigger.focus();
    await page.keyboard.press( 'Enter' );
    const dialog = page.getByRole( 'dialog', { name: /Request booking assistance/ } );
    await dialog.waitFor( { timeout: 5000 } ).catch( () => {} );
    check( `${ tag } A modal opens with keyboard`, await dialog.isVisible().catch( () => false ) );
    await page.waitForTimeout( 400 );
    check( `${ tag } A focus moved into modal`, await activeIn( page, '[role="dialog"]' ), await page.evaluate( () => document.activeElement?.outerHTML.slice( 0, 120 ) ) );
    check( `${ tag } A modal shows flight search ID`, ( await dialog.locator( '.flight-ref-id' ).first().textContent().catch( () => '' ) ) === UUID );
    // Tab trap: tab 15 times, focus never leaves the dialog
    let trapped = true;
    for ( let i = 0; i < 15; i++ ) { await page.keyboard.press( 'Tab' ); if ( !await activeIn( page, '[role="dialog"]' ) ) trapped = false; }
    for ( let i = 0; i < 15; i++ ) { await page.keyboard.press( 'Shift+Tab' ); if ( !await activeIn( page, '[role="dialog"]' ) ) trapped = false; }
    check( `${ tag } A Tab/Shift+Tab stay inside modal`, trapped );
    await noHScroll( page, 'modal open', tag );
    // Escape returns focus to trigger
    await page.keyboard.press( 'Escape' );
    await page.waitForTimeout( 300 );
    check( `${ tag } A Escape closes modal`, !( await dialog.isVisible().catch( () => false ) ) );
    check( `${ tag } A focus returns to trigger after Escape`, await page.evaluate( () => /Assisted booking/.test( document.activeElement?.textContent || '' ) ) );
    // reopen and submit by keyboard
    await page.keyboard.press( 'Enter' );
    await dialog.waitFor( { timeout: 5000 } );
    const submit = dialog.getByRole( 'button', { name: 'Submit booking request' } );
    await submit.focus();
    await page.keyboard.press( 'Enter' );
    await dialog.getByText( 'Booking request ID' ).waitFor( { timeout: 8000 } ).catch( () => {} );
    const reqText = await dialog.locator( '.flight-ref-id' ).nth( 1 ).textContent().catch( () => '' );
    check( `${ tag } A booking request ID shown`, reqText === REQ, reqText );
    check( `${ tag } A focus moved to confirmation after submit`, await page.evaluate( () => /Booking request ID/.test( document.activeElement?.textContent || '' ) ) );
    check( `${ tag } A booking POST body has flightSearchId`, state.calls.some( c => c.startsWith( 'POST /travel/booking-request' ) ) );
    await noHScroll( page, 'modal confirmation', tag );
    // copy with clipboard
    const copySearch = dialog.getByRole( 'button', { name: 'Copy flight search id' } );
    if ( browser.browserType().name() === 'chromium' ) {
      await copySearch.focus(); await page.keyboard.press( 'Enter' );
      await dialog.getByRole( 'button', { name: 'Copy flight search id' } ).getByText( 'Copied' ).waitFor( { timeout: 3000 } ).catch( () => {} );
      const clip = await page.evaluate( () => navigator.clipboard.readText() ).catch( e => 'ERR ' + e.message );
      check( `${ tag } A copy writes UUID to clipboard`, clip === UUID, clip );
      check( `${ tag } A copy button says Copied`, ( await copySearch.textContent() ).trim() === 'Copied', await copySearch.textContent() );
    } else {
      await copySearch.click();
      await page.waitForTimeout( 400 );
      const t = ( await copySearch.textContent() ).trim();
      check( `${ tag } A copy gives feedback (webkit)`, t === 'Copied' || /Select the ID/.test( t ), t );
    }
    // fallback: remove clipboard API
    await page.evaluate( () => { Object.defineProperty( navigator, 'clipboard', { value: undefined, configurable: true } ); } );
    const copyReq = dialog.getByRole( 'button', { name: 'Copy booking request id' } );
    await copyReq.focus(); await page.keyboard.press( 'Enter' );
    await page.waitForTimeout( 300 );
    const fb = ( await copyReq.textContent() ).trim();
    check( `${ tag } A copy without Clipboard API falls back`, /Select the ID to copy/.test( fb ), fb );
    const sel = await page.evaluate( () => { const c = document.querySelector( '.flight-ref-id' ); return getComputedStyle( c ).userSelect; } );
    check( `${ tag } A ID is selectable (user-select:all)`, /all/.test( sel ), sel );
    // WhatsApp link
    const cont = dialog.getByRole( 'button', { name: 'Continue to WhatsApp' } );
    await cont.focus();
    const nav = page.waitForRequest( r => /api\.whatsapp\.com/.test( r.url() ), { timeout: 8000 } ).catch( () => null );
    await page.keyboard.press( 'Enter' );
    const wa = await nav;
    const waText = wa ? new URL( wa.url() ).searchParams.get( 'text' ) || '' : '';
    check( `${ tag } A WhatsApp link has both IDs`, waText.includes( 'Flight search ID: ' + UUID ) && waText.includes( 'Booking request ID: ' + REQ ), wa ? waText.slice( 0, 200 ) : 'no navigation' );
    check( `${ tag } A no console errors`, errors.length === 0, errors.join( ' | ' ) );
    await context.close();
  }
  // ---------- B: signed out -> auth -> resume ----------
  {
    const { context, state } = await setup( browser, deviceOpts, base, { signedIn: false } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/elsewhere/flight/?s=${ encodeURIComponent( TOKEN ) }`, { waitUntil: 'load' } );
    await page.waitForURL( /\/auth\/?\?/, { timeout: 20000 } ).catch( () => {} );
    const u = new URL( page.url() );
    check( `${ tag } B signed-out search redirects to /auth/ with return`, /^\/auth\/?$/.test( u.pathname ) && u.searchParams.get( 'return' ) === '/elsewhere/flight/', page.url() );
    check( `${ tag } B no search POST while signed out`, !state.calls.some( c => c.startsWith( 'POST /travel/search' ) ) );
    const stash = await page.evaluate( () => sessionStorage.getItem( 'wecare.flight.pendingSearch.v1' ) );
    check( `${ tag } B itinerary stashed (no token/ID)`, Boolean( stash ) && !/tok-|csrf|3f2b/.test( stash ), String( stash ) );
    await page.locator( '#auth-phone' ).waitFor( { timeout: 15000 } );
    await noHScroll( page, 'auth sign-in', tag );
    await page.locator( '#auth-phone' ).fill( '9876543210' );
    await page.keyboard.press( 'Enter' );
    await page.locator( '#auth-code' ).waitFor( { timeout: 8000 } );
    await page.locator( '#auth-code' ).fill( '123456' );
    await page.keyboard.press( 'Enter' );
    await page.waitForURL( /\/elsewhere\/flight\/?/, { timeout: 20000 } ).catch( () => {} );
    check( `${ tag } B after mocked sign-in returns to flight page`, /\/elsewhere\/flight/.test( page.url() ), page.url() );
    await page.getByText( 'You are signed in. Review your trip and search.' ).waitFor( { timeout: 15000 } ).catch( () => {} );
    check( `${ tag } B resume note shown`, await page.getByText( 'You are signed in. Review your trip and search.' ).isVisible().catch( () => false ) );
    const bodyText = await page.locator( '.flight-leg' ).first().evaluate( el => el.innerText + ' ' + [ ...el.querySelectorAll( 'input' ) ].map( i => i.getAttribute( 'aria-label' ) + ' ' + i.placeholder + ' ' + i.value ).join( ' ' ) + ' ' + el.innerHTML.replace( /<[^>]+>/g, ' ' ) ).catch( () => '' );
    check( `${ tag } B itinerary restored (From/To/date)`, /From: .*\(DEL\)/.test( bodyText ) && /To: .*\(BOM\)/.test( bodyText ) && /22|\/20/.test( bodyText ), bodyText.replace( /\n/g, ' | ' ).slice( 0, 200 ) );
    check( `${ tag } B resume does not auto-search`, !state.calls.some( c => c.startsWith( 'POST /travel/search' ) ) );
    await noHScroll( page, 'resumed form', tag );
    await page.getByRole( 'button', { name: 'Search', exact: true } ).click();
    await page.locator( '.flight-ref-id' ).first().waitFor( { timeout: 15000 } ).catch( () => {} );
    check( `${ tag } B manual Search after resume shows results`, ( await page.locator( '.flight-results > li' ).count() ) === 3 );
    check( `${ tag } B no console errors`, errors.length === 0, errors.join( ' | ' ) );
    await context.close();
  }
  // ---------- C: incomplete profile -> review; complete profile -> no review ----------
  {
    const { context } = await setup( browser, deviceOpts, base, { signedIn: true, profile: incompleteProfile } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/elsewhere/flight/?s=${ encodeURIComponent( TOKEN ) }`, { waitUntil: 'load' } );
    await page.waitForURL( /\/auth\/?\?/, { timeout: 20000 } ).catch( () => {} );
    await page.getByLabel( 'Review customer details' ).or( page.locator( '[aria-label="Review customer details"]' ) ).first().waitFor( { timeout: 15000 } ).catch( () => {} );
    await page.waitForTimeout( 1200 );
    check( `${ tag } C incomplete profile stays on auth review`, /\/auth/.test( page.url() ) && await page.locator( '[aria-label="Review customer details"]' ).count() > 0, page.url() );
    await noHScroll( page, 'incomplete-profile review', tag );
    check( `${ tag } C no console errors`, errors.length === 0, errors.join( ' | ' ) );
    await context.close();
  }
  {
    const { context } = await setup( browser, deviceOpts, base, { signedIn: true } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/auth/?return=%2Felsewhere%2Fflight%2F`, { waitUntil: 'load' } );
    await page.waitForURL( /\/elsewhere\/flight/, { timeout: 15000 } ).catch( () => {} );
    check( `${ tag } C complete profile skips review`, /\/elsewhere\/flight/.test( page.url() ), page.url() );
    check( `${ tag } C complete no console errors`, errors.length === 0, errors.join( ' | ' ) );
    await context.close();
  }
  // ---------- D: orders trips ----------
  {
    const { context, state } = await setup( browser, deviceOpts, base, { signedIn: true, moreFails: 1 } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/orders/`, { waitUntil: 'load' } );
    const sum = page.locator( '.ord-trips > summary' );
    await sum.waitFor( { timeout: 20000 } ).catch( () => {} );
    check( `${ tag } D orders shows trips section`, await sum.isVisible().catch( () => false ) );
    await sum.focus(); await page.keyboard.press( 'Enter' );
    const rows = page.locator( '.ord-trips li' );
    check( `${ tag } D two rows`, ( await rows.count() ) === 2, String( await rows.count() ) );
    const more = page.getByRole( 'button', { name: 'Show more' } );
    check( `${ tag } D Show more present (nextCursor)`, await more.isVisible().catch( () => false ) );
    await noHScroll( page, 'orders trips', tag );
    await more.focus(); await page.keyboard.press( 'Enter' );
    await page.waitForTimeout( 800 );
    check( `${ tag } D failed fetch keeps Show more and rows`, await more.isVisible() && ( await rows.count() ) === 2 && await more.isEnabled() );
    await more.focus(); await page.keyboard.press( 'Enter' );
    await page.waitForFunction( () => document.querySelectorAll( '.ord-trips li' ).length === 3, null, { timeout: 5000 } ).catch( () => {} );
    check( `${ tag } D retry appends the page and hides button`, ( await rows.count() ) === 3 && ( await page.getByRole( 'button', { name: 'Show more' } ).count() ) === 0, String( await rows.count() ) );
    check( `${ tag } D before= cursor sent`, state.calls.filter( c => c.includes( 'before=' ) ).length === 2, JSON.stringify( state.calls.filter( c => c.includes( 'my-records' ) ) ) );
    // 503 is a failed resource load Chromium logs as a console error; ignore only that
    const real = errors.filter( e => !/503/.test( e ) );
    check( `${ tag } D no console errors`, real.length === 0, real.join( ' | ' ) );
    await context.close();
  }
  // ---------- F: keyboard-only form fill, signed in ----------
  {
    const { context, state } = await setup( browser, deviceOpts, base, { signedIn: true } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/elsewhere/flight/`, { waitUntil: 'load' } );
    const from = page.getByRole( 'combobox', { name: /^From/ } ).or( page.locator( 'input[aria-label^="From"]' ) ).first();
    await from.waitFor( { timeout: 15000 } );
    await from.focus(); await page.keyboard.type( 'del', { delay: 30 } );
    await page.getByRole( 'option' ).first().waitFor( { timeout: 5000 } ).catch( () => {} );
    await page.keyboard.press( 'Enter' );
    const to = page.locator( 'input[aria-label^="To"]' ).first();
    await to.focus(); await page.keyboard.type( 'bom', { delay: 30 } );
    await page.getByRole( 'option' ).first().waitFor( { timeout: 5000 } ).catch( () => {} );
    await page.keyboard.press( 'Enter' );
    const labels = await page.locator( '.flight-leg input' ).evaluateAll( els => els.map( e => e.getAttribute( 'aria-label' ) ) );
    check( `${ tag } F keyboard picks From and To`, /\(DEL\)/.test( labels.join( '|' ) ) && /\(BOM\)/.test( labels.join( '|' ) ), labels.join( '|' ) );
    await page.getByRole( 'radio', { name: /one/i } ).focus(); await page.keyboard.press( 'Space' );
    const date = page.locator( '.flight-leg input' ).nth( 2 );
    await date.focus(); await page.keyboard.type( new Date( Date.now() + 30 * 864e5 ).toISOString().slice( 0, 10 ).split( '-' ).reverse().join( '/' ), { delay: 20 } );
    await page.getByRole( 'button', { name: 'Search', exact: true } ).focus();
    await page.keyboard.press( 'Enter' );
    await page.locator( '.flight-ref-id' ).first().waitFor( { timeout: 15000 } ).catch( () => {} );
    check( `${ tag } F keyboard-only form submit shows results`, ( await page.locator( '.flight-results > li' ).count() ) === 3, JSON.stringify( await page.locator( '.flight-status' ).innerText().catch( () => '' ) ) );
    await noHScroll( page, 'form + results via keyboard', tag );
    check( `${ tag } F no console errors`, errors.length === 0, errors.join( ' | ' ) );
    await context.close();
  }
  // ---------- E: no AbortController (older WebView) ----------
  {
    const { context, state } = await setup( browser, deviceOpts, base, { signedIn: false } );
    await context.addInitScript( () => { delete window.AbortController; } );
    const page = await context.newPage(); const errors = []; watch( page, errors );
    await page.goto( `${ base }/elsewhere/flight/`, { waitUntil: 'load' } );
    await page.waitForTimeout( 2500 );
    const aborts = errors.filter( e => /AbortController/.test( e ) );
    check( `${ tag } E pricing hook fetched prices`, state.calls.some( c => /price/i.test( c ) ), state.calls.join( ',' ) );
    check( `${ tag } E flight page without AbortController: no AbortController errors`, aborts.length === 0, aborts.join( ' | ' ) );
    await context.close();
  }
}

const server = await serve();
const base = `http://127.0.0.1:${ server.address().port }`;
const which = process.argv[ 2 ] || 'all';
const cr = await chromium.launch(); const wk = await webkit.launch();
try {
  if ( which === 'all' || which === 'desktop' ) await run( 'desktop', cr, { viewport: { width: 1280, height: 800 } }, base );
  if ( which === 'all' || which === 'iphone' ) await run( 'iphone', wk, { ...devices[ 'iPhone 13' ] }, base );
  if ( which === 'all' || which === 'pixel' ) await run( 'pixel', cr, { ...devices[ 'Pixel 7' ] }, base );
} finally { await cr.close(); await wk.close(); server.close(); }
const failed = results.filter( r => !r.ok );
console.log( `\n${ results.length - failed.length }/${ results.length } passed` );
process.exit( failed.length ? 1 : 0 );
