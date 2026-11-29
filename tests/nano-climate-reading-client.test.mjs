import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTsxModule } from './helpers/loadTsx.mjs';

const source = path => readFileSync( new URL( '../src/components/' + path, import.meta.url ), 'utf8' );

test( 'gateway payload carries only the committed location and supported operation fields', () => {
  const { exports: { readingPayload } } = loadTsxModule( { file: 'src/components/VayuLokReadingClient.ts', globals: { require: () => ( { API_BASE: 'https://unit-test.invalid' } ) } } );
  const place = { lat: 22.57, lng: 88.36, regionCode: 'IN', name: 'Kolkata' };
  assert.deepEqual( JSON.parse( JSON.stringify( readingPayload( 'air_current', place, { hours: 168, pageToken: 'ignored' } ) ) ), { operation:'air_current', latitude:22.57, longitude:88.36, regionCode:'IN' } );
  assert.deepEqual( JSON.parse( JSON.stringify( readingPayload( 'air_history', place, { hours: 168, pageToken: 'next' } ) ) ), { operation:'air_history', latitude:22.57, longitude:88.36, regionCode:'IN', hours:168, pageToken:'next' } );
  assert.equal( readingPayload( 'weather_hourly', place, { pageToken:'next' } ).pageToken, 'next' );
});

test( 'reading requests use gateway POST, abort before dispatch and never fall back to Google', async () => {
  const calls = [];
  const { exports: { fetchVayuLokReading } } = loadTsxModule( { file: 'src/components/VayuLokReadingClient.ts', globals: { require: () => ( { API_BASE:'https://unit-test.invalid' } ), fetch: async ( url, init ) => { calls.push( {url,init} ); return {ok:true,status:200}; } } } );
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects( fetchVayuLokReading( 'air_current', { lat:22, lng:88 }, cancelled.signal ), { name:'AbortError' } );
  assert.equal( calls.length, 0 );
  const controller = new AbortController();
  await fetchVayuLokReading( 'weather_current', { lat:23, lng:87 }, controller.signal );
  assert.equal( calls.length,1 );
  assert.equal( calls[0].url,'https://unit-test.invalid/vayulok/environment' );
  assert.equal( calls[0].init.method,'POST' );
  assert.equal( calls[0].init.signal,controller.signal );
  assert.equal( JSON.parse( calls[0].init.body ).latitude,23 );
});

test( 'public page removes extended source calls and resets readings before selected-place changes', () => {
  const live = source( 'VayuLokLive.tsx' );
  assert.doesNotMatch( live, /useVayuLokEnvironmentData|extraContext|Regional solar potential|SPARTAN research observations/ );
  assert.equal( ( live.match( /resetLocationReadings\(\);\n    setPlace\( next \);/g ) || [] ).length, 2 );
  assert.doesNotMatch( live, /if \( !atlas \) return/ );
  assert.doesNotMatch( live, /https:\/\/(?:weather|airquality)\.googleapis\.com\/v1\/(?:currentConditions|forecast|history|publicAlerts)/ );
  assert.match( live, /gestureHandling: 'cooperative'/ );
  assert.match( live, /if \( seq !== selectionSeqRef.current \) return/ );
  assert.match( live, /fetchVayuLokReading\( 'air_current', place, ac.signal \)/ );
  assert.match( live, /fetchVayuLokReading\( 'weather_current', place, ac.signal \)/ );
});

test( 'typed and voice searches invalidate stale selections and retain the deferred loader', () => {
  const live = source( 'VayuLokLive.tsx' );
  assert.match( live, /const applyPlaceQuery = \( v: string \) => \{\s*\+\+searchRequestSeqRef\.current;\s*\+\+selectionSeqRef\.current;\s*setQuery\( v \);\s*setResults\( \[\] \);/ );
  assert.match( live, /onTranscript=\{ transcript => \{\s*autocompleteTokenRef\.current = null;\s*applyPlaceQuery\( transcript \);/ );
  assert.match( live, /setMapViewRequested\( true \);\s*setSearchStatus\( 'searching' \);/ );
  assert.match( live, /for \( let attempt = 0; attempt < 50[^\n]*\) \{\s*if \( requestSeq !== searchRequestSeqRef\.current \) return;/ );
});

test( 'rate-limited current AQI does not dispatch extended Air readings or cache a failure', () => {
  const live = source( 'VayuLokLive.tsx' );
  assert.match( live, /const airCanLoadExtended = detailTab !== 'air' \|\| Boolean\( air \);/ );
  assert.equal( ( live.match( /!airCanLoadExtended \|\| typeof window/g ) || [] ).length, 2 );
  assert.match( live, /store\.airRateLimited = res\.status === 429/ );
  assert.match( live, /if \( store\.air && store\.weather \) cache\.current/ );
  assert.match( live, /delete cache\.current\[ key \];\s*setDataLoading\( true \);\s*setRefreshNonce/ );
  assert.match( live, /airRateLimited \? 'Air quality requests are temporarily rate-limited/ );
});
