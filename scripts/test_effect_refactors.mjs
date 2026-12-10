/**
 * Behaviour and contract checks for the set-state-in-effect refactors in
 * useAutomaticPaymentRead, useProductCataloguePrice and SubmitRequestJourney.
 * The repo has no JS test runner, so the hooks run on a tiny React stand-in
 * (state, ref, effect with dependency comparison and cleanups) under node:test.
 */
import assert from 'node:assert/strict';
import { mock, test, beforeEach, afterEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve( dirname( fileURLToPath( import.meta.url ) ), '..' );
const read = file => readFileSync( resolve( ROOT, file ), 'utf8' );

// ---- Minimal hook runtime -------------------------------------------------
function createRuntime () {
  const slots = [];
  const queue = [];
  let index = 0;
  let dirty = false;
  const same = ( a, b ) => a && b && a.length === b.length && a.every( ( item, i ) => Object.is( item, b[ i ] ) );
  const react = {
    useState ( initial ) {
      const i = index++;
      if ( !( i in slots ) ) slots[ i ] = { value: typeof initial === 'function' ? initial() : initial };
      const slot = slots[ i ];
      return [ slot.value, next => {
        const value = typeof next === 'function' ? next( slot.value ) : next;
        if ( !Object.is( value, slot.value ) ) { slot.value = value; dirty = true; }
      } ];
    },
    useRef ( initial ) {
      const i = index++;
      if ( !( i in slots ) ) slots[ i ] = { current: initial };
      return slots[ i ];
    },
    useEffect ( effect, deps ) {
      const i = index++;
      const slot = slots[ i ] ??= { deps: undefined, cleanup: undefined, ran: false };
      if ( slot.ran && same( slot.deps, deps ) ) return;
      queue.push( { slot, effect, deps } );
    },
  };
  function renderHook ( hook, getArgs ) {
    let result;
    const pass = () => {
      index = 0; dirty = false;
      result = hook( ...getArgs() );
      const pending = queue.splice( 0 );
      for ( const { slot } of pending ) { const c = slot.cleanup; slot.cleanup = undefined; c?.(); }
      for ( const { slot, effect, deps } of pending ) { slot.cleanup = effect(); slot.deps = deps; slot.ran = true; }
    };
    const flush = () => { let guard = 0; do { pass(); } while ( dirty && ++guard < 20 ); assert.ok( guard < 20, 'render loop' ); };
    flush();
    return {
      get result () { return result; },
      rerender: flush,
      unmount () { for ( const s of slots ) { const c = s?.cleanup; if ( s ) s.cleanup = undefined; c?.(); } },
    };
  }
  return { react, renderHook };
}

function load ( file, mocks ) {
  const out = ts.transpileModule( read( file ), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.Preserve } } ).outputText;
  const mod = { exports: {} };
  new Function( 'require', 'module', 'exports', out )( name => {
    if ( name in mocks ) return mocks[ name ];
    throw new Error( `unmocked import ${ name } from ${ file }` );
  }, mod, mod.exports );
  return mod.exports;
}

// ---- Fake browser globals -------------------------------------------------
function installBrowser () {
  const listeners = { window: new Map(), document: new Map() };
  const target = key => ( {
    addEventListener: ( type, fn ) => { ( listeners[ key ].get( type ) ?? listeners[ key ].set( type, new Set() ).get( type ) ).add( fn ); },
    removeEventListener: ( type, fn ) => { listeners[ key ].get( type )?.delete( fn ); },
  } );
  const win = { ...target( 'window' ), setInterval: ( ...a ) => setInterval( ...a ), clearInterval: id => clearInterval( id ), setTimeout: ( ...a ) => setTimeout( ...a ), clearTimeout: id => clearTimeout( id ) };
  const doc = { ...target( 'document' ), visibilityState: 'visible' };
  globalThis.window = win; globalThis.document = doc;
  return { doc, listeners, count: ( key, type ) => listeners[ key ].get( type )?.size ?? 0, fire: ( key, type ) => [ ...( listeners[ key ].get( type ) ?? [] ) ].forEach( fn => fn() ) };
}

let browser;
beforeEach( () => { mock.timers.enable( { apis: [ 'setInterval', 'setTimeout', 'Date' ], now: 1_000_000 } ); browser = installBrowser(); } );
afterEach( () => { mock.timers.reset(); delete globalThis.window; delete globalThis.document; } );

const settle = async () => { for ( let i = 0; i < 5; i++ ) await Promise.resolve(); };

// ---- useAutomaticPaymentRead ----------------------------------------------
function paymentHook ( args, read ) {
  const runtime = createRuntime();
  const { useAutomaticPaymentRead } = load( 'src/hooks/useAutomaticPaymentRead.ts', { react: runtime.react } );
  const props = { ...args };
  const view = runtime.renderHook( useAutomaticPaymentRead, () => [ props.active, props.context, read ] );
  return { view, props };
}

test( 'useAutomaticPaymentRead does nothing while inactive', () => {
  let reads = 0;
  const { view } = paymentHook( { active: false, context: 'a' }, () => { reads++; } );
  mock.timers.tick( 10 * 60 * 1000 );
  assert.equal( reads, 0 );
  assert.equal( view.result, false );
  assert.equal( browser.count( 'window', 'focus' ), 0 );
} );

test( 'useAutomaticPaymentRead reads status every four seconds, only while visible and not overlapping', async () => {
  let reads = 0;
  let release;
  const { view } = paymentHook( { active: true, context: 'a' }, () => { reads++; return new Promise( r => { release = r; } ); } );
  mock.timers.tick( 3999 );
  assert.equal( reads, 0 );
  mock.timers.tick( 1 );
  assert.equal( reads, 1 );
  mock.timers.tick( 4000 );
  assert.equal( reads, 1, 'a read still in flight blocks the next tick' );
  release(); await settle();
  browser.doc.visibilityState = 'hidden';
  mock.timers.tick( 4000 );
  assert.equal( reads, 1, 'hidden tab does not read' );
  browser.doc.visibilityState = 'visible';
  browser.fire( 'window', 'focus' );
  assert.equal( reads, 2, 'focus triggers a read' );
  view.unmount();
} );

test( 'useAutomaticPaymentRead exhausts after five minutes and resets when context changes or it unmounts', async () => {
  let reads = 0;
  const { view, props } = paymentHook( { active: true, context: 'a' }, () => { reads++; } );
  mock.timers.tick( 5 * 60 * 1000 );
  view.rerender();
  assert.equal( view.result, true );
  const readsAtExhaustion = reads;
  mock.timers.tick( 60_000 );
  assert.equal( reads, readsAtExhaustion, 'the interval stops at the deadline' );

  props.context = 'b';
  view.rerender();
  assert.equal( view.result, false, 'a new context clears exhaustion' );
  assert.equal( browser.count( 'window', 'focus' ), 1, 'old listeners were removed, new ones added once' );
  mock.timers.tick( 4000 );
  assert.equal( reads, readsAtExhaustion + 1 );

  mock.timers.tick( 5 * 60 * 1000 );
  view.rerender();
  assert.equal( view.result, true );
  props.active = false;
  view.rerender();
  assert.equal( view.result, false, 'going inactive clears exhaustion' );
  assert.equal( browser.count( 'window', 'focus' ), 0 );
  assert.equal( browser.count( 'document', 'visibilitychange' ), 0 );
  const after = reads;
  mock.timers.tick( 60_000 );
  assert.equal( reads, after );
} );

test( 'useAutomaticPaymentRead keeps polling after a failed status read and uses the latest callback', async () => {
  const calls = [];
  const runtime = createRuntime();
  const { useAutomaticPaymentRead } = load( 'src/hooks/useAutomaticPaymentRead.ts', { react: runtime.react } );
  let read = () => { calls.push( 'first' ); throw new Error( 'network' ); };
  const view = runtime.renderHook( useAutomaticPaymentRead, () => [ true, 'a', read ] );
  mock.timers.tick( 4000 ); await settle();
  read = () => { calls.push( 'second' ); };
  view.rerender();
  mock.timers.tick( 4000 ); await settle();
  assert.deepEqual( calls, [ 'first', 'second' ] );
  view.unmount();
} );

// ---- useProductCataloguePrice ---------------------------------------------
const liveRow = { available: true, sku: 'ETR6M3K8', paise: 12345, rupees: '123.45', breakdown: { itemSubtotalPaise: 12345, totalPayablePaise: 20000 } };

function priceHook ( props ) {
  const runtime = createRuntime();
  const fetches = [];
  const servicePricing = { fetchShopCataloguePrices: signal => new Promise( ( resolveFetch, rejectFetch ) => fetches.push( { signal, resolveFetch, rejectFetch } ) ) };
  const match = load( 'src/lib/productPriceMatch.ts', {} );
  const { useProductCataloguePrice } = load( 'src/lib/productCataloguePrice.ts', { react: runtime.react, './servicePricing': servicePricing, './productPriceMatch': match } );
  const view = runtime.renderHook( useProductCataloguePrice, () => [ props.slug, props.variantId, props.contribution ] );
  return { view, fetches, props };
}
const data = { shop: { widget: liveRow }, requests: { contribute: { ...liveRow, sku: undefined } } };

test( 'useProductCataloguePrice returns unavailable for a missing slug or variant without fetching', () => {
  const missingSlug = priceHook( { slug: '', variantId: 'ETR6M3K8' } );
  assert.deepEqual( missingSlug.view.result, { state: 'unavailable' } );
  assert.equal( missingSlug.fetches.length, 0 );
  const missingVariant = priceHook( { slug: 'widget', variantId: '' } );
  assert.deepEqual( missingVariant.view.result, { state: 'unavailable' } );
  assert.equal( missingVariant.fetches.length, 0 );
} );

test( 'useProductCataloguePrice loads once on mount, then resolves to the matched price', async () => {
  const { view, fetches } = priceHook( { slug: 'widget', variantId: 'ETR6M3K8' } );
  assert.deepEqual( view.result, { state: 'loading' } );
  assert.equal( fetches.length, 1, 'exactly one read on mount' );
  fetches[ 0 ].resolveFetch( data ); await settle(); view.rerender();
  assert.deepEqual( view.result, { state: 'ready', paise: 12345, formattedPrice: '₹123.45' } );
} );

test( 'useProductCataloguePrice reports unavailable when the read fails', async () => {
  const { view, fetches } = priceHook( { slug: 'widget', variantId: 'ETR6M3K8' } );
  fetches[ 0 ].rejectFetch( new Error( 'offline' ) ); await settle(); view.rerender();
  assert.deepEqual( view.result, { state: 'unavailable' } );
} );

test( 'useProductCataloguePrice aborts the old read and shows loading when the key changes', async () => {
  const { view, fetches, props } = priceHook( { slug: 'widget', variantId: 'ETR6M3K8' } );
  fetches[ 0 ].resolveFetch( data ); await settle(); view.rerender();
  assert.equal( view.result.state, 'ready' );
  props.variantId = 'OTHER000';
  view.rerender();
  assert.equal( view.result.state, 'loading', 'stale result is never shown for a new key' );
  assert.equal( fetches.length, 2 );
  assert.equal( fetches[ 0 ].signal.aborted, true );
  fetches[ 1 ].resolveFetch( data ); await settle(); view.rerender();
  assert.equal( view.result.state, 'unavailable', 'variant mismatch is not priced' );
} );

test( 'useProductCataloguePrice refetches on focus only while visible, ignores aborted reads and cleans up', async () => {
  const { view, fetches } = priceHook( { slug: 'widget', variantId: 'ETR6M3K8' } );
  fetches[ 0 ].resolveFetch( data ); await settle(); view.rerender();
  browser.doc.visibilityState = 'hidden';
  browser.fire( 'window', 'focus' );
  assert.equal( fetches.length, 1 );
  browser.doc.visibilityState = 'visible';
  browser.fire( 'window', 'focus' );
  assert.equal( fetches.length, 2 );
  assert.equal( fetches[ 0 ].signal.aborted, true );
  view.rerender();
  assert.equal( view.result.state, 'loading', 'a focus refresh announces loading' );
  view.unmount();
  assert.equal( fetches[ 1 ].signal.aborted, true );
  assert.equal( browser.count( 'window', 'focus' ), 0 );
} );

// ---- SubmitRequestJourney (source contract) -------------------------------
function effectBody ( source, deps ) {
  const end = source.indexOf( `}, ${ deps } );` );
  assert.ok( end > 0, `effect with deps ${ deps } exists` );
  const start = source.lastIndexOf( 'useEffect( () => {', end );
  return source.slice( start, end );
}

test( 'SubmitRequestJourney keeps effect dependencies and call ordering unchanged', () => {
  const source = read( 'src/components/orders/SubmitRequestJourney.tsx' );
  // checkStatus keeps its original reads and no longer depends on changePhase (the body never calls it).
  const checkStart = source.indexOf( 'const checkStatus = useCallback(' );
  const checkEnd = source.indexOf( '}, [ applyState, call, orderNumber ] );' );
  assert.ok( checkStart > 0 && checkEnd > checkStart, 'checkStatus dependencies are applyState, call, orderNumber' );
  assert.ok( !source.slice( checkStart, checkEnd ).includes( 'changePhase' ), 'checkStatus body does not use changePhase' );

  const polling = effectBody( source, '[ checkStatus, paymentState, canSubmitAnother ]' );
  const order = [
    'if ( paymentState !== \'pending\' && paymentState !== \'saving\'',
    'let lastProviderRead = 0;',
    'const first = window.setTimeout( refresh, 0 );',
    'const interval = window.setInterval( refresh, 4000 );',
    'const timeout = window.setTimeout( () => { window.clearInterval( interval ); setAutomaticReadExpired( true ); }, 5 * 60 * 1000 );',
    'window.addEventListener( \'focus\', refresh );',
    'document.addEventListener( \'visibilitychange\', refresh );',
    'return () => {',
    'window.clearTimeout( first );',
    'window.clearInterval( interval );',
    'window.clearTimeout( timeout );',
    'window.removeEventListener( \'focus\', refresh );',
    'document.removeEventListener( \'visibilitychange\', refresh );',
    'setAutomaticReadExpired( false );',
  ];
  let at = -1;
  for ( const part of order ) {
    const next = polling.indexOf( part, at + 1 );
    assert.ok( next > at, `polling effect keeps "${ part }" in order` );
    at = next;
  }
  assert.equal( polling.split( 'setAutomaticReadExpired( false )' ).length - 1, 1, 'reset happens once, in the cleanup' );
  assert.ok( polling.includes( 'void checkStatus( false, reconcile );' ), 'status read call is unchanged' );
  assert.ok( polling.includes( 'now - lastProviderRead >= 60_000' ), 'provider reconcile throttle is unchanged' );
  assert.ok( !/prepare|resume|capture|openCheckout|Razorpay/i.test( polling ), 'polling effect never starts a payment' );

  const mount = effectBody( source, '[ checkStatus ]' );
  assert.ok( mount.indexOf( 'mounted.current = true;' ) < mount.indexOf( 'void checkStatus( true );' ), 'mount flag is set before the first read' );
} );
