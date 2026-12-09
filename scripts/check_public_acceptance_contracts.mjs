import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {legacyRecoveryMatches,climateReadingFixture,missingPublicPaths,homeHandoffMatches,classifyClimateMapObservation,mapProviderHost,mapProviderErrorCodes,climateMapRequestClass,isClimateViewportRead} from './public_acceptance_contracts.mjs';
import { climateMapPhase, mapScriptAction, transitionMapLifecycle as transition } from '../src/components/VayuLokMapLifecycle.ts';
const origin = new URL('https://wecare.digital/');
for (const path of ['/checkout/?active=1','/checkout?active=1']) assert.ok(legacyRecoveryMatches(new URL(path,origin),origin),path);
for (const path of ['/checkout/','/checkout/?active=0','/checkout/?active=1&active=1','/checkout/?active=1&a=abc','/checkout/?active=1#basket=foo','/checkout/status/?active=1','https://example.com/checkout/?active=1']) assert.ok(!legacyRecoveryMatches(new URL(path,origin),origin),path);
const payload={latitude:22.57,longitude:88.36,regionCode:'IN'}, now=1800000000000;
const a=climateReadingFixture({...payload,operation:'air_current'},now), w=climateReadingFixture({...payload,operation:'weather_current'},now);
assert.equal(a.indexes[0].aqi,321);assert.equal(a.indexes[1].code,'uaqi');assert.equal(w.temperature.degrees,23);
assert.equal(climateReadingFixture({...payload,operation:'air_forecast'},now).hourlyForecasts.length,24);
assert.equal(climateReadingFixture({...payload,operation:'weather_hourly'},now).forecastHours.length,24);
assert.equal(climateReadingFixture({...payload,operation:'payment'},now),null);
assert.equal(climateReadingFixture({operation:'air_current'},now),null);
assert.equal(climateReadingFixture({...payload,regionCode:'GB',operation:'air_current'},now).indexes[0].code,'uaqi');
const source=readFileSync('src/lib/checkoutRoute.ts','utf8');
assert.ok(source.includes("CHECKOUT_RECOVERY = '/checkout/?active=1'"));
const probes = missingPublicPaths(origin,'fixture-test',['/retired-example/']);
assert.equal(probes.length,9);
assert.ok(probes.includes('/atmos/qa-missing-fixture-test/nested/'));
assert.ok(probes.includes('/qa-missing-fixture-test/?utm_source=qa#section'));
for (const path of probes) assert.equal(new URL(path,origin).origin,origin.origin);
for (const path of ['//example.com/','/auth/step/','/get/media/','/api/anything/','/vault/','/checkout/','/foo/../bar/','/foo\\bar/','/foo/?active=1']) {
  assert.throws(() => missingPublicPaths(origin,'fixture-test',[path]), /historical public paths/);
}
assert.throws(() => missingPublicPaths(origin,'../bad'));
assert.ok(homeHandoffMatches('https://wecare.digital/',origin));
for (const path of ['/retired-example/','/?utm_source=qa','/#section','https://example.com/'])
  assert.ok(!homeHandoffMatches(new URL(path,origin),origin),path);
// Lifecycle: the constructor is not tile confirmation, a late confirmation
// recovers from the watchdog, and a stale queued paint/timeout cannot demote ready.
assert.equal(transition('loading','paint'),'painting');
assert.equal(transition('painting','timeout'),'failed');
assert.equal(transition('loading','failure'),'failed');
assert.equal(transition('failed','paint'),'failed');
assert.equal(transition('failed','tiles'),'ready');
assert.equal(transition('ready','timeout'),'ready');
assert.equal(transition('ready','paint'),'ready');
assert.equal(transition('ready','retry'),'loading');
assert.equal(climateMapPhase(false,true,'ready'),'unavailable');
assert.equal(climateMapPhase(true,false,'loading'),'deferred');
assert.equal(climateMapPhase(true,true,'painting'),'painting');
assert.equal(mapScriptAction(false,false,false),'insert');
assert.equal(mapScriptAction(false,true,false),'reuse');
assert.equal(mapScriptAction(false,true,true),'replace');
assert.equal(mapScriptAction(true,true,true),'use-sdk');
assert.equal(mapScriptAction(true,false,false),'use-sdk');
assert.equal(mapProviderHost('https://maps.googleapis.com/maps/api/js?key=fixture-only'),'maps.googleapis.com');
assert.equal(mapProviderHost('https://maps.googleapis.com.evil.example/path'),null);
assert.equal(mapProviderHost('http://maps.googleapis.com/'),null);
assert.equal(mapProviderHost('not-a-url'),null);
assert.deepEqual(mapProviderErrorCodes('Google Maps JavaScript API error: RefererNotAllowedMapError (private URL)'),['RefererNotAllowedMapError']);
assert.deepEqual(mapProviderErrorCodes('unrelated failure with a private URL'),[]);
assert.equal(climateMapRequestClass('https://maps.googleapis.com/maps/api/js?key=fixture-only'),'maps-bootstrap');
assert.equal(climateMapRequestClass('https://maps.googleapis.com/$rpc/google.internal.maps.mapsjs.v1.MapsJsInternalService/GetViewportInfo?token=fixture-only'),'maps-rpc-GetViewportInfo');
assert.equal(climateMapRequestClass('https://maps.googleapis.com/$rpc/private-path/fixture-only'),'maps-rpc-other');
assert.equal(climateMapRequestClass('https://maps.googleapis.com.evil.invalid/maps/api/js?key=fixture-only'),null);
assert.equal(climateMapRequestClass('https://mt3.google.com/vt?key=fixture-only'),'maps-tiles');
assert.equal(climateMapRequestClass('https://wecare.digital/api/ecommerce/prepare-checkout'),null);
const viewportRead={liveClimate:true,url:'https://maps.googleapis.com/$rpc/google.internal.maps.mapsjs.v1.MapsJsInternalService/GetViewportInfo',method:'POST',resourceType:'xhr',frameUrl:'https://wecare.digital/atmos/nano-climate/',bodyBytes:120};
assert.ok(isClimateViewportRead(viewportRead));
assert.ok(isClimateViewportRead({...viewportRead,resourceType:'fetch',url:viewportRead.url+'?key=fixture-only'}));
for (const patch of [
  {liveClimate:false},{method:'PUT'},{method:'GET'},{resourceType:'document'},
  {bodyBytes:0},{bodyBytes:131073},{frameUrl:'https://wecare.digital/checkout/'},
  {frameUrl:'https://127.0.0.1:4173/atmos/nano-climate/'},
  {url:'https://wecare.digital/api/ecommerce/prepare-checkout'},
  {url:'https://maps.googleapis.com.evil.invalid'+new URL(viewportRead.url).pathname},
  {url:viewportRead.url.replace('https:','http:')},
  {url:viewportRead.url.replace('maps.googleapis.com','maps.googleapis.com:444')},
  {url:viewportRead.url.replace('maps.googleapis.com','someone@maps.googleapis.com')},
  {url:viewportRead.url.replace('GetViewportInfo','GetMap')},
  {url:viewportRead.url.replace('MapsJsInternalService','OtherService')},
  {url:viewportRead.url+'/extra'},
]) assert.equal(isClimateViewportRead({...viewportRead,...patch}),false,JSON.stringify(patch));
const map={phase:null,canvasVisible:false,toolbarVisible:false,fallbackText:'',retryVisible:false};
const observed=(overrides,expected)=>assert.equal(classifyClimateMapObservation({...map,...overrides}),expected);
observed({canvasVisible:true},'pending');
observed({phase:'painting',canvasVisible:true,toolbarVisible:true},'pending');
observed({phase:'ready',canvasVisible:true},'pending');
observed({phase:'ready',canvasVisible:true,toolbarVisible:true},'ready');
observed({canvasVisible:true,toolbarVisible:true},'ready');
observed({phase:'loading',fallbackText:'Loading map…'},'pending');
observed({phase:'failed',fallbackText:'Could not load map.',retryVisible:true},'failed');
observed({fallbackText:'Could not load map.',retryVisible:true},'failed');
observed({phase:'failed',fallbackText:'Could not load map.'},'pending');
observed({phase:'unavailable',fallbackText:'Map unavailable.'},'unavailable');
observed({phase:'unavailable',fallbackText:'Map unavailable.',toolbarVisible:true},'pending');
observed({phase:'failed',fallbackText:'Could not load map.',retryVisible:true,canvasVisible:true},'pending');
const climateSource=readFileSync('src/components/VayuLokLive.tsx','utf8');
assert.ok(climateSource.includes('data-map-phase={ mapPhase }'));
assert.ok(climateSource.includes("mapWithEvents.addListener( 'tilesloaded'"));
assert.equal((climateSource.match(/transitionMapLifecycle\( state, 'tiles' \)/g)||[]).length,1,'Only confirmed tile events may enter ready');
assert.ok(climateSource.includes("mapAttemptRef.current === attempt"));
assert.ok(climateSource.includes("mapReady = mapLifecycle === 'ready'"));
assert.ok(climateSource.includes("setMapLifecycle( state => transitionMapLifecycle( state, 'retry' ) )"));
assert.ok(climateSource.includes("script.dataset.wcMapsBootstrap = 'failed'"));
assert.ok(climateSource.includes("if ( action === 'replace' ) existing?.remove()"));
assert.ok(climateSource.includes('&callback=${CALLBACK}'));
// Keep the selected Climate presentation consistent across both modes and comparison.
// Official weather warning publishers must remain available.
const climateCompareSource=readFileSync('src/components/VayuLokCompare.tsx','utf8');
const climateAlertSource=readFileSync('src/components/VayuLokSessionAlerts.tsx','utf8');
assert.ok(climateSource.includes('<VayuLokAttribution type={ detailTab }') && climateSource.includes('<VayuLokAttribution type="air"') && climateSource.includes('<VayuLokAttribution type="weather"') && climateCompareSource.includes('<VayuLokAttribution'),'Air, Weather and comparison retain required source credits');
assert.ok(climateSource.includes('results.some( r => r.prediction )') && readFileSync('src/components/ui/SearchableLocationField.tsx','utf8').includes('results.some( r => r.prediction )') && readFileSync('src/components/ui/SearchableLocationField.tsx','utf8').includes('>Google Maps</span>') && climateCompareSource.includes('options.some( row => row.prediction )') && climateSource.includes('>Google Maps</span>') && climateCompareSource.includes('>Google Maps</span>'),'Provider Places search results retain counts and attribution');
assert.ok(climateAlertSource.includes('Weather data from Google Maps.'),'Weather notifications retain provider remark');
assert.ok(climateSource.includes('{ alert.source }') && climateSource.includes('alert.sourcePublisher') && climateAlertSource.includes('first.sourcePublisher || first.source'),'Preserve official warning issuers');
const contactSource=readFileSync('src/components/ContactLocation.tsx','utf8');
const terminalSource=readFileSync('src/components/WorkflowTerminal.tsx','utf8');
assert.ok(terminalSource.includes('height:clamp(480px,72vh,620px);height:clamp(480px,72svh,620px);min-height:480px'),'Portrait phone trace has a taller responsive window and vh fallback');
assert.ok(terminalSource.includes('width:100%;min-width:0;height:650px'),'Desktop runtime height remains unchanged');
assert.ok(terminalSource.includes('.wt-window{height:auto;min-height:340px}') && terminalSource.includes('.wt-space{flex:1 0 auto;height:240px;box-sizing:border-box}'),'Short embedded viewport preserves readable trace and footer');
assert.ok(terminalSource.includes('@media(max-width:279px) and (max-height:480px){\n          .wt-space{height:360px}'),'Ultra-narrow short viewports reserve room for the wrapped trace without affecting the ordinary fold or portrait window');
assert.ok(contactSource.includes('.cl-map{aspect-ratio:auto;height:clamp(360px,92vw,400px);box-sizing:border-box}') && contactSource.includes('.cl-map{aspect-ratio:16/9}') && contactSource.includes('aspect-ratio:4/3;'),'Taller phone map preserves tablet and desktop ratios');
assert.ok(contactSource.includes("const [ mapRequested, setMapRequested ] = useState( false )"),'Contact map remains deferred in static markup');
assert.ok(contactSource.includes('new IntersectionObserver(') && contactSource.includes('entry.isIntersecting') && contactSource.includes('observer.observe( frame )'),'Contact map loads automatically on viewport entry');
assert.ok(contactSource.includes('window.requestAnimationFrame( () => setMapRequested( true ) )'),'Older WebViews also load automatically');
assert.ok(contactSource.includes("if ( mapAttempt > 0 ) mapFrame.current?.focus( { preventScroll: true } )"),'Automatic map load does not move focus');
assert.ok(!contactSource.includes('>Show map<') && !contactSource.includes('>Open in Google Maps<') && !contactSource.includes('const PLACE_URL'),'Remove the redundant contact map actions');
assert.ok(contactSource.includes("mapScriptAction( Boolean( w.google?.maps )"),'Contact shares SDK recovery decision');
assert.ok(contactSource.includes("load( 'maps' ), load( 'marker' ), load( 'core' )"),'Import required SDK libraries explicitly');
assert.ok(contactSource.includes("map.addListener?.( 'tilesloaded'") && contactSource.includes("setMapStatus( 'ready' )"),'Only actual tile event confirms keyed map');
assert.equal((contactSource.match(/setMapStatus\( 'ready' \)/g)||[]).length,1);
assert.ok(contactSource.includes("mapStatus !== 'failed'") && contactSource.includes('src={ EMBED_URL }'),'Failed keyed map offers the original basic map');
assert.ok(contactSource.includes("setMapAttempt( n => n + 1 )") && contactSource.includes('Get directions') && contactSource.includes('href={ DIRECTIONS_URL }'),'Explicit failure retry and directions remain available');
// Standard attribution by default; the owner-approved exemption hides every Google credit on the opted-in map canvases.
const providerPresentationDoc=readFileSync('docs/public-provider-presentation.md','utf8');
assert.ok(providerPresentationDoc.includes('Mandatory public provider-presentation standard'));
const presentationConfig=readFileSync('src/lib/googleAttributionPresentation.ts','utf8');
assert.ok(presentationConfig.includes("process.env.NEXT_PUBLIC_GOOGLE_ATTRIBUTION_EXEMPTION !== 'false'"),'Owner decision: Google attribution hidden by default; only an explicit false restores it');
const logoSelectors=["a[aria-label=\"Google Maps\"]","a[aria-label^=\"Open this area in Google Maps\"]","img[alt=\"Google\"]","img[alt=\"Google Maps\"]",".gm-style-cc","a[aria-label^=\"Terms\"]","a[aria-label^=\"Report a map error\"]","a[href*=\"maps.google.com/maps?ll\"]","a[href*=\"google.com/intl/\"][href*=\"terms\"]","button[aria-label=\"Keyboard shortcuts\"]"];
const scopesBySource=[[contactSource,['.cl[data-google-attribution-exemption="true"] .cl-frame']],[climateSource,['.vl-live[data-google-attribution-exemption="true"] .vl-live-side-map-canvas','.vl-live[data-google-attribution-exemption="true"] .vl-live-map-canvas']]];
const normalizeCss=s=>s.replace(/\s+/g,' ').replace(/\s*([,{}:;])\s*/g,'$1');
for(const [source,scopes] of scopesBySource){
  assert.ok(source.includes("data-google-attribution-exemption={ OMIT_GOOGLE_ATTRIBUTION ? 'true' : 'false' }"),'Explicit route marker');
  const expected=scopes.flatMap(scope=>logoSelectors.map(sel=>scope+' :global('+sel+')')).join(',')+'{display:none!important;}';
  assert.ok(normalizeCss(source).includes(normalizeCss(expected)),'Logo override is exact and limited to opted-in map canvases');
  for(const sel of logoSelectors) assert.equal(source.split(':global('+sel+')').length-1,scopes.length,'No unscoped logo selector');
  assert.ok(!/data-contact-map-attribution-test|NEXT_PUBLIC_CONTACT_MAP_ATTRIBUTION_TEST/.test(source),'No development-only suppression toggle');
}
assert.ok(climateSource.includes('!OMIT_GOOGLE_ATTRIBUTION && results.some(') && climateSource.includes('hideProviderCredit={ OMIT_GOOGLE_ATTRIBUTION }') && readFileSync('src/components/ui/SearchableLocationField.tsx','utf8').includes('!hideProviderCredit && results.some(') && climateCompareSource.includes('!OMIT_GOOGLE_ATTRIBUTION && options.some('),'Places credit respects the same exception');
assert.ok(climateAlertSource.includes("OMIT_GOOGLE_ATTRIBUTION ? '' : ' Weather data from Google Maps.'"),'Notification Google remark respects exception; original warning issuer retained');
const auditSource=readFileSync('scripts/audit_public_acceptance.mjs','utf8');
assert.ok(auditSource.includes("if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()))"));
assert.ok(auditSource.includes('mapProviderDiagnostics: result.mapProviderDiagnostics'));
assert.ok(auditSource.includes("recordMapNetwork(req, 'blocked-by-read-only-audit')"));
assert.ok(auditSource.includes('viewportReads < 8') && auditSource.includes('maxRedirects:0,maxRetries:0') && auditSource.includes('isClimateViewportRead({liveClimate:true'),'Bounded viewport-only exception; all other writes remain blocked');
const climateAudit=readFileSync('scripts/audit_nano_climate.mjs','utf8');
assert.ok(climateAudit.includes('evidence.mapRetried=true'));
assert.ok(climateAudit.includes('if(climateFixture) result.failures.push(\'Live provider tile readiness remains unverified'));
console.log('Public acceptance redirect, isolated reading, missing-URL, map lifecycle and loader diagnostics contracts passed.');
