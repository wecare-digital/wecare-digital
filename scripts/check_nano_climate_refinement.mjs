import { build } from 'esbuild';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// World time, currency and route were retired; the tools section keeps only the history offer.
const source = readFileSync('src/components/NanoClimateLive.tsx', 'utf8');
const globe = readFileSync('public/nano-climate-globe.html', 'utf8');
const localSource = readFileSync('src/components/NanoClimateLocalCities.ts', 'utf8');
const localRows = JSON.parse(localSource.split('const LOCAL_CITIES = ')[1].split(' as const;')[0]);
const globeRows = [...globe.matchAll(/\{id:'([^']+)',\s+name:'([^']+)',\s+lat:\s*([-\d.]+),\s+lon:\s*([-\d.]+),\s+timeZone:'([^']+)'/g)];
assert.equal(localRows.length, globeRows.length);
assert.deepEqual(localRows.map(({name,lat,lng,timeZone})=>[name,lat,lng,timeZone]),globeRows.map(m=>[m[2],Number(m[3]),Number(m[4]),m[5]]));
const toolsStart = source.indexOf('<section className="vl-live-tools"');
const utilities = source.slice(toolsStart, source.indexOf('</section>', toolsStart));
assert.ok(!/World time|vl-live-world|Time difference/.test(source),'World time is removed from Nano Climate');
assert.doesNotMatch(source,/\b(?:worldSource|worldDestination|swapWorldPlaces|resolveUtilityPlace|UtilityPlaceSlot|utilityQueries)\b/);
assert.ok(source.includes('locationDateTimeInput'),'location time zone still drives labels');
assert.ok(!utilities.includes('vl-live-currency-title') && !utilities.includes('Check route'));
assert.ok(utilities.includes('<NanoClimateHistoryOffer'));
assert.doesNotMatch(source,/\b(?:loadFxRate|checkRoute|FX_API_BASE|currencyPanelRef)\b/);
assert.ok(!utilities.includes('role="tabpanel"'));
assert.ok(!utilities.includes('Local time &amp; currency'));
assert.ok(!utilities.includes('<span>From place</span>'));
assert.ok(!utilities.includes('<span>To place</span>'));
assert.ok(!source.includes('const [ toolTab,'));
assert.ok(source.includes('data-nc-combined='));
assert.ok(!source.includes('Weather warnings unavailable.'));
assert.ok(source.includes("weatherAlertStatus === 'active' && weatherAlerts.length > 0"));
for (const [path, cls] of [['NanoClimateAirTimeline.tsx','vl-air-reading'],['NanoClimateWeatherTimeline.tsx','vl-timeline-selected']]) {
  const timeline = readFileSync('src/components/' + path, 'utf8');
  assert.ok(timeline.includes('>Metric</span>'));
  assert.ok(timeline.includes('history || !forecastStrip'));
  assert.ok(timeline.includes('onPointerDown={ chooseChartTime }'));
  assert.ok(timeline.includes(cls));
  assert.ok(!timeline.includes('Reading details'));
  assert.ok(timeline.includes('metricKey'));
}
assert.ok(source.includes('metricKey={ airForecastMetric }'));
assert.ok(source.includes('metricKey={ weatherHistoryMetric }'));
assert.ok(source.includes('<NanoClimateHealthGuidance recommendations={ air.healthRecommendations }'));
// One guidance panel for the connected workspace and one for the legacy map layout.
assert.equal((source.match(/<NanoClimateHealthGuidance\b/g) || []).length, 2);
assert.ok(!source.includes('Health guidance for selected hour'));
assert.ok(!source.includes('Choose a time range to load history.'));
assert.ok(!source.includes('>Load history<'));
assert.equal((source.match(/ref=\{ airHistoryPanelRef \}/g) || []).length, 1);
assert.equal((source.match(/ref=\{ weatherHistoryPanelRef \}/g) || []).length, 1);
assert.ok(source.includes("rootMargin: '320px 0px'"));
assert.ok(source.includes('vl-live-history-card'));
assert.ok(source.includes("useState<24 | 168 | 720>( 24 )"));
const healthSource = readFileSync('src/components/NanoClimateHealthGuidance.tsx', 'utf8');
assert.ok(healthSource.includes('groups.length > 1 &&'));
assert.ok(healthSource.includes('label="Health guidance group"'));
assert.ok(!healthSource.includes('vl-health-rail'));
assert.ok(source.includes('formatDay={ timelineDay }'));
assert.ok(source.includes('selectedDay?.time === day.time'));
assert.ok(source.includes('weatherRequestHours'));
assert.ok(source.includes('forecastStore.hourlyComplete'));
assert.ok(source.includes('!airHistoryRequested ||'));
assert.ok(source.includes('!weatherHistoryRequested ||'));
assert.ok(source.indexOf('const local = localCityResults( text )') < source.indexOf('const lib = await ensurePlacesLibrary()', source.indexOf('const runSearch =')));
 // Keep section display type out of dense reading grids and ensure reflow is
 // based on available card width rather than the outer screen breakpoint.
 assert.ok(source.includes('grid-template-columns:repeat(auto-fit,minmax(min(100%,136px),1fr))'));
 assert.ok(source.includes('.vl-live-wx-grid-v{font-size:var(--public-card-size);font-weight:var(--public-card-weight)'));
 assert.ok(!source.includes('>Source: Google Weather.</p>'));
 assert.ok(source.includes('<NanoClimateAttribution type="weather" regionCode={ place.regionCode } />'),'Weather source-credit and region are required');
 assert.ok(!source.includes('>Source: Google Weather.</p>'));
 assert.ok(source.includes("k: 'Wind', v:"));
 assert.ok(source.includes('vl-live-wx-grid-detail'));
 assert.ok(source.includes('grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr))'));
 assert.ok(source.includes('@container (max-width:540px)'));
 // Current reading elements must be emitted inside the root styled-jsx tree.
 // Hoisted JSX variables lose the generated class, leaving raw lists and controls.
 const scopedRender = source.indexOf('  return (\n    <section className={ LEGACY_MAP_ENABLED ?');
 assert.ok(scopedRender >= 0);
 for (const cls of ['vl-live-current-grid','vl-live-air-pollutant-list','vl-live-air-aqi-number','vl-live-wx-grid']) {
   const first = source.indexOf('className="' + cls);
   assert.ok(first > scopedRender, cls + ' must render inside the scoped JSX tree');
 }
 assert.ok(!/const current(Air|Weather)Readings\s*=/.test(source));
 assert.equal((source.match(/aria-label="Weather alerts"/g) || []).length, 1);
 assert.ok(source.includes('Lower is better'));
 assert.ok(source.includes('Higher is better'));
 assert.ok(!source.includes('vl-live-provider-uaqi'));
 assert.ok(source.includes('airHeatmapLayers( place.regionCode ).some( item => item.key === layer )'));
 assert.ok(source.includes('const mapType = layer;'));
 assert.ok(source.includes('vl-live-air-dial-arc'));
 assert.ok(readFileSync('src/components/NanoClimateMapLayerControl.tsx','utf8').includes('aria-label="Heatmap opacity"'));
 assert.ok(source.includes('setOpacity?.( next / 100 )'));
 assert.ok(source.includes('opacity: heatmapOpacityRef.current / 100'));
 assert.ok(!source.includes('aria-label="Toggle full screen map"'));
  assert.ok(source.includes('streetViewControl: false'));
 assert.ok(!source.includes('vl-live-side-map-controls'));
 assert.ok(source.includes("panorama.addListener( 'visible_changed'"));
 assert.ok(source.includes('Update time unavailable'));
 assert.ok(source.includes('Older reading · '));
 assert.ok(source.includes('vl-live-dominant-tag'));
 assert.ok(source.includes('vl-live-location-label'));
  assert.ok(source.includes('<NanoClimateLocationActions'));
 assert.ok(source.includes("window.addEventListener( 'hashchange', openShared )"));
 assert.ok(source.includes("gestureHandling: LEGACY_MAP_ENABLED ? 'none' : 'cooperative'"));
 assert.ok(source.includes("mapWithEvents.addListener( 'click'"));
 assert.ok(source.includes('View readings here'));
 assert.ok(source.includes("setMapCandidate( candidate )"));
 assert.ok(!source.includes('CLIMATE_AQI_KEY'));
 assert.ok(!source.includes('aria-label="Air quality index scale"'));
 assert.ok(source.includes('const displayAir = air;'));
 assert.ok(!source.includes('rememberPlace( next )'));
 const locationActions = readFileSync('src/components/NanoClimateLocationActions.tsx', 'utf8');
 assert.ok(!locationActions.includes('Save location'));
 assert.ok(locationActions.includes('Copy location link'));
 assert.ok(!locationActions.includes('Clear recent locations'));
 assert.ok(!locationActions.includes('localStorage.setItem'));
 assert.ok(locationActions.includes('ariaLabel="Copy location link"'));
 assert.ok(locationActions.includes('navigator.clipboard.writeText'));

 const weatherTimeline = readFileSync('src/components/NanoClimateWeatherTimeline.tsx', 'utf8');
 assert.ok(weatherTimeline.includes('const hourValue = metric ? timelineValue( hour, metric.key ) : null'));
 assert.ok(weatherTimeline.includes('Sum of reported hourly amounts'));
 for (const path of ['NanoClimateAirTimeline.tsx','NanoClimateWeatherTimeline.tsx']) {
   const timeline = readFileSync('src/components/' + path, 'utf8');
   assert.ok(timeline.includes('summarizeTimelineValues'));
   assert.ok(timeline.includes('First-to-last change'));
   assert.ok(timeline.includes('Mean of reported readings'));
 }
 assert.ok(source.includes('vl-live-wx-daily-list{display:flex;align-items:stretch;width:max-content'));
 assert.ok(source.includes('vl-live-wx-daily-list>li{width:112px;'));
 assert.equal((source.match(/id="vl-live-weather-forecast-title"/g) || []).length, 1);
 assert.ok(source.indexOf('label="Daily weather forecast"') < source.indexOf('rows={ selectedDayHours }'));
 assert.ok(source.indexOf('rows={ selectedDayHours }') < source.indexOf('aria-labelledby="vl-live-weather-history-title"'));
 assert.ok(!source.includes('aria-label="Weather forecast range"'));
 assert.ok(!source.includes('>Next 24 hours<'));
 assert.ok(!source.includes('NanoClimateWeatherInsights'));
 assert.ok(!source.includes('vl-live-daily-heading'));
 assert.ok(source.includes('weatherHoursOnDay( weatherHourly, selectedDayKey, displayTimeZoneId )'));
 assert.ok(source.includes('neededWeatherHours > weatherHours'));
 assert.ok(source.includes('day.time >= todayCivil'));
  assert.ok(readFileSync('src/styles/tokens.css', 'utf8').includes('--public-hero-size:'));
 assert.ok(source.includes('formatDisplayTime={ selectedDay ? timelineHour : timelineCompact }'));
 assert.ok(source.includes('useState<AirHeatmapType | null>( null )'));
 assert.ok(source.includes('mapCanvasRequested && hasMapBrowserKey && <div key={ mapInitNonce }'));
 assert.ok(source.includes('const target = sideMapRegionRef.current'));
 assert.ok(source.includes('if ( !MAPS_KEY || !mapCanvasRequested || typeof window'));
 assert.ok(source.includes('if ( !MAPS_KEY || !mapViewRequested || !hasSelection'));
 assert.ok(source.includes('<h2 id="nc-v13-current-title">'));
 assert.ok(!source.includes('<h3>Time difference</h3>'));
 assert.ok(!/MAP_ACCESS_ENABLED|MAP_TILES_ENABLED|mapUserRequested|mapMountRequested/.test(source));
 assert.ok(source.includes("weatherMapLayer !== 'precipitation'"));
 assert.ok(source.includes('weatherPrecipitationMapType( place )'));
 assert.ok(!source.includes('pointUniversal'));
 assert.ok(source.includes('NanoClimateMapLayerControl'));
 assert.ok(!source.includes('Weather map and location readings'));
 assert.ok(source.includes("detailTab === 'air' || precipitationAvailable"));
 assert.ok(source.includes('weatherLayerLocation'));
 assert.ok(source.includes("setPrecipitationLocation( weatherMapLayer === 'precipitation' ? '' : weatherLayerLocation )"));
 assert.ok(!source.includes('>Map view<'));
 assert.ok(source.includes('<NanoClimateAttribution type="air" regionCode={place.regionCode}/>') && source.includes('<NanoClimateAttribution type="weather" regionCode={place.regionCode}/>'),'Both current and detailed readings retain source-credit');
 assert.ok(source.includes('height:clamp(320px,30vw,440px);min-height:240px'));
 assert.ok(!source.includes("grid-template-areas:'hero map'"));
 assert.ok(source.includes('vl-live-freshness,.vl-live-clock-layout .vl-live-data-age.is-stale'));
 const rail = readFileSync('src/components/NanoClimateForecastRail.tsx', 'utf8');
 assert.ok(rail.includes('overflow-x:auto'));
 assert.ok(rail.includes('el.scrollBy('));
 for (const path of ['NanoClimateAirTimeline.tsx','NanoClimateWeatherTimeline.tsx']) {
   const timeline = readFileSync('src/components/' + path, 'utf8');
   assert.ok(timeline.includes('rows.map( ( hour, hourIndex )'));
   assert.ok(timeline.includes('forecastStrip && !history'));
   assert.ok(timeline.includes('NanoClimateForecastRail'));
   assert.ok(!timeline.includes('rows.slice( stripStart'));
 }
 const page = readFileSync('src/pages/atmos/nano-climate.tsx', 'utf8');
 assert.ok(page.includes('const cycleWords = nanoClimateHeroWords();'));
 assert.ok(page.includes('words={ cycleWords }') && !page.includes('pillKey'));
 assert.ok(source.includes('dailyForecastTemperatureRanges( forecastDays )'));
 assert.ok(source.includes('forecastStrip={ !LEGACY_MAP_ENABLED }'));
 assert.ok(readFileSync('src/components/NanoClimateWeatherTimeline.tsx', 'utf8').includes('forecastStrip && !history'));
 assert.ok(source.includes('vl-live-wx-daily-choice:focus-visible{outline:2px'));
 assert.ok(source.includes('vl-live-fx-picker :global(.public-picker-panel){width:100%;min-width:0;max-width:100%'));
 assert.ok(source.includes('@container (max-width:300px)'));
 assert.ok(source.includes('.vl-live-time-input .vl-live-amount-line{display:grid;grid-template-columns:minmax(0,1fr) max-content'));
 assert.ok(source.includes('.vl-live-time-input .vl-live-amount-line>small{display:block;justify-self:end;white-space:nowrap'));
 assert.ok(!source.includes("grid-template-areas:'day icon cond temps rain'"));
 assert.equal((source.match(/<NanoClimateAttribution type="weather"/g) || []).length, 5);
 assert.ok(source.includes('.vl-live-wx-daily-choice>*{min-width:0;max-width:100%}'));
 const credit = readFileSync('src/components/NanoClimateAttribution.tsx', 'utf8');
 assert.ok(credit.includes('Source: Includes weather data from Google.'));
 assert.ok(credit.includes('Source: Includes air quality data from Google'));
 assert.ok(credit.includes('気象データ提供：株式会社ウェザーニューズ'));
 assert.ok(credit.includes('날씨 정보 제공: 웨더뉴스'));
 assert.ok(credit.includes('translate="no"'));
 assert.ok(credit.includes('.vl-credit-maps{white-space:nowrap;'));

 assert.ok(source.includes('<NanoClimateAttribution type="air" />'),'Air source-credit is required');
 for (const path of ['NanoClimateAirTimeline.tsx','NanoClimateWeatherTimeline.tsx']) {
   const timeline = readFileSync('src/components/' + path, 'utf8');
   assert.ok(timeline.includes('repeat(auto-fit,minmax(min(100%,116px),1fr))'));
   assert.ok(timeline.includes('white-space:normal;overflow-wrap:anywhere;word-break:normal'));
 }

const pollenSource = readFileSync('src/components/NanoClimatePollen.tsx', 'utf8');
assert.ok(pollenSource.includes("fetchNanoClimateReading( 'pollen_forecast'"),'pollen loads through the queued client');
assert.ok(pollenSource.includes("state.status === 'unavailable' ) return null"),'pollen collapses when unavailable');
assert.ok(pollenSource.includes("prev.key === key && prev.status === 'loading'"),'pollen resets an aborted loading state so the tab refetches');
assert.ok(source.includes('weatherForecastWanted'),'alert-region weather forecast does not restart on first Forecast open');
assert.ok(pollenSource.includes('if ( !active ||'),'pollen loads lazily');
assert.ok(source.includes("<NanoClimatePollen place={ place } active={ climateTab === 'forecast' } />"));
execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['scripts/check_nano_climate_gateway.py'], {stdio:'inherit'});

execFileSync(process.execPath, ['gcp/vayulok-weather-insights/weather-data.test.mjs'], {stdio:'inherit'});
const directory = mkdtempSync(join(process.cwd(), '.nano-climate-qa-'));
try {
  // Stage the same canonical standalone package used by the gated production build.
  execFileSync(process.platform === 'win32' ? 'python' : 'python3', [
    'scripts/stage_nano_climate_package.py', '--commit', '0'.repeat(40), '--output', join(directory, 'environment-release')
  ], {stdio:'inherit'});
  const manifest = JSON.parse(readFileSync(join(directory, 'environment-release', 'manifest.json'), 'utf8'));
  assert.equal(manifest.function, 'wecare-vayulok-environment');
  assert.deepEqual(manifest.members, ['handler.py']);
  assert.match(manifest.sourceBlobSha, /^[a-f0-9]{40}$/);
  const outfile = join(directory, 'regression.cjs');
  await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import assert from 'node:assert/strict';
      import { n, apiTimestamp, weatherHourFromApi, airPointFromApi, airStateFromApiData, pruneReadingCache, formatPollutantValue, timelineIndexAtFraction, airStateForIndex, airForecastOutlook, formatTimelinePointLabel, formatTimelineDayLabel, formatTimelineHourLabel, formatLocationDate, formatLocationClock, formatReferenceDate, weatherHoursOnDay, weatherHoursForDay, weatherForecastDayLabel, dailyForecastTemperatureRanges, weatherPrecipitationMapType, summarizeTimelineValues, parsePollenForecast } from './src/components/NanoClimateLive.helpers';
      import PublicSearchDropdown, { filterPublicOptions } from './src/components/PublicSearchDropdown';
      import { climateLocationRef, climateLocationResult, climateShareHash, parseClimateShareHash, climateBookmarks, bookmarkLabel } from './src/components/NanoClimateLocationLinks';
      const registryPlace = { name:'New Delhi',addr:'Delhi, India',lat:28.6139,lng:77.209,regionCode:'IN' };
      assert.equal(climateLocationRef(registryPlace),'city:New Delhi');
      assert.equal(climateLocationResult('city:New Delhi').place.regionCode,'IN');
      assert.equal(climateLocationRef({...registryPlace,placeId:'ChIJ_test-123'}),'id:ChIJ_test-123');
      assert.equal(climateLocationResult('id:ChIJ_test-123').prediction.placeId,'ChIJ_test-123');
      assert.equal(climateLocationResult('id:ChIJ_test-123').place,undefined);
      assert.equal(climateLocationRef({name:'Not in registry',addr:'Provider address',lat:10,lng:20}),null);
      assert.equal(climateLocationRef({name:'10, 20',addr:'Coordinates',lat:10,lng:20}),'point:10,20');
      assert.equal(climateLocationResult('point:-33.85,151.2').place.lat,-33.85);
      assert.equal(climateLocationResult('point:91,0'),null);
      assert.equal(climateLocationResult('point:0,181'),null);
      assert.equal(climateLocationResult('point:NaN,0'),null);
      assert.equal(climateLocationResult('point:0,Infinity'),null);
      assert.equal(climateLocationResult('id:bad/id'),null);
      assert.equal(climateLocationResult('city:unrecognized'),null);
      assert.deepEqual(parseClimateShareHash(climateShareHash('city:New Delhi','weather')),{ref:'city:New Delhi',mode:'weather'});
      assert.deepEqual(parseClimateShareHash(climateShareHash('point:0,-20','air')),{ref:'point:0,-20',mode:'air'});
      assert.equal(parseClimateShareHash('#climate=id%3Abad%2Fid&mode=weather'),null);
      assert.equal(parseClimateShareHash('#climate=city%3ANew+Delhi&mode=bad'),null);
      assert.equal(parseClimateShareHash('#other=1'),null);
      assert.equal(climateShareHash('bad:ref','air'),'');
      assert.deepEqual(climateBookmarks([{ref:'city:New Delhi',label:' Home ',addr:'Do not store'},{ref:'city:New Delhi',label:'duplicate'},{ref:'point:100,0'},{ref:'id:ChIJ_test-123',label:'Office'}],8),[{ref:'city:New Delhi',label:'Home'},{ref:'id:ChIJ_test-123',label:'Office'}]);
      assert.equal(climateBookmarks([{ref:'point:0,0'},{ref:'point:1,1'}],1).length,1);
      assert.equal(bookmarkLabel({ref:'city:New Delhi',label:''},'Fallback'),'New Delhi');
      assert.equal(bookmarkLabel({ref:'id:ChIJ_test-123',label:''},'Fallback'),'Fallback');

      assert.deepEqual(parsePollenForecast(null),[]);
      assert.deepEqual(parsePollenForecast({regionCode:'IN'}),[]);
      assert.deepEqual(parsePollenForecast({dailyInfo:[{date:{year:2026,month:3,day:4}}]}),[]);
      const pollenDays = parsePollenForecast({dailyInfo:[{date:{year:2026,month:3,day:4},pollenTypeInfo:[
        {code:'GRASS',inSeason:true,indexInfo:{value:3,category:'Moderate'},healthRecommendations:['Keep windows closed.',7]},
        {code:'TREE',indexInfo:{value:0,category:'None'}},{code:'MOLD',indexInfo:{value:5,category:'High'}},{code:'WEED'}]}]});
      assert.equal(pollenDays.length,1);
      assert.equal(pollenDays[0].date,'2026-03-04');
      assert.deepEqual(pollenDays[0].types.map(t=>[t.kind,t.label,t.value,t.category,t.inSeason]),[['GRASS','Grass',3,'Moderate',true],['TREE','Tree',0,'None',false]]);
      assert.deepEqual(pollenDays[0].types[0].advice,['Keep windows closed.']);

      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import NanoClimateTimeSlider from './src/components/NanoClimateTimeSlider';
      import NanoClimateHealthGuidance from './src/components/NanoClimateHealthGuidance';
      import NanoClimateAttribution from './src/components/NanoClimateAttribution';
      const weatherCredit = renderToStaticMarkup(React.createElement(NanoClimateAttribution,{type:'weather',regionCode:'JP',omitGoogle:false}));
      assert.ok(weatherCredit.includes('Google Maps'));
      assert.ok(weatherCredit.includes('Source: Includes weather data from Google.'));
      assert.ok(weatherCredit.includes('気象データ提供：株式会社ウェザーニューズ'));
      assert.ok(!weatherCredit.includes('날씨 정보 제공'));
      const airCredit = renderToStaticMarkup(React.createElement(NanoClimateAttribution,{type:'air',regionCode:'KR',omitGoogle:false}));
      assert.ok(airCredit.includes('Source: Includes air quality data from Google'));
      assert.ok(!airCredit.includes('날씨 정보 제공'));
       for (const type of ['air','weather']) {
         const standard = renderToStaticMarkup(React.createElement(NanoClimateAttribution,{type,regionCode:'IN',omitGoogle:false}));
         assert.ok(standard.includes('Google Maps'));
         assert.equal(renderToStaticMarkup(React.createElement(NanoClimateAttribution,{type,regionCode:'IN',omitGoogle:true})), '');
       }
       for (const [regionCode,creditText] of [['JP','気象データ提供：株式会社ウェザーニューズ'],['KR','날씨 정보 제공: 웨더뉴스']]) {
         assert.ok(renderToStaticMarkup(React.createElement(NanoClimateAttribution,{type:'weather',regionCode,omitGoogle:false})).includes(creditText));
         assert.equal(renderToStaticMarkup(React.createElement(NanoClimateAttribution,{type:'weather',regionCode,omitGoogle:true})), '');
       }
      import { readingPayload, readingRetrySeconds, fetchNanoClimateReading } from './src/components/NanoClimateReadingClient';
      import { localCityResults, localCityTimeZone } from './src/components/NanoClimateLocalCities';
      import { coordinatePlace } from './src/components/NanoClimateLive.helpers';
      import { daylightPosition } from './src/components/NanoClimateClimateClock';
      import { airChartSeries, airHistoryAreaPath } from './src/components/NanoClimateAirTimeline';
      import { weatherTimelineSeries } from './src/components/NanoClimateWeatherTimeline';
      for (const value of [null, undefined, '', false, '0', NaN, Infinity]) assert.ok(Number.isNaN(n(value)));
      assert.equal(n(0), 0);
      assert.ok(Number.isNaN(apiTimestamp('2026-02-30T00:00:00Z')));
      assert.ok(Number.isNaN(apiTimestamp(undefined)));
      assert.equal(weatherHourFromApi({temperature:{degrees:20}}), null);
      const time = '2026-11-29T00:00:00Z';
      const w = weatherHourFromApi({interval:{startTime:time}, relativeHumidity:null, precipitation:{qpf:{quantity:0}}});
      assert.equal(w.humidity, undefined);
      assert.equal(w.rainMm, 0);
      assert.equal(airPointFromApi({indexes:[{code:'uaqi',aqi:55}]}), null);
      const idx = [{code:'uaqi',aqi:55}];
      assert.equal(airPointFromApi({dateTime:time,indexes:idx}).word, 'Category unavailable');
      assert.equal(airStateFromApiData({indexes:idx}).sev, 'unknown');
      assert.equal(airStateFromApiData({indexes:[{code:'ind_cpcb',aqi:150}]}).word, 'Moderate');
      assert.notEqual(formatPollutantValue(0.00001), '0');
      const opts=[{key:'temp',label:'Temperature',unit:'°C'},{key:'rainMm',label:'Precipitation',unit:'mm',searchText:'rain amount'},{key:'rainProb',label:'Rain chance',unit:'%'}];
      assert.equal(filterPublicOptions(opts, '').length, 3);
      assert.equal(filterPublicOptions(opts, 'RAIN').length, 2);
      assert.equal(filterPublicOptions(opts, 'rain amount')[0].key, 'rainMm');
      assert.equal(filterPublicOptions(opts, 'bogus').length, 0);
      const pickerMarkup=renderToStaticMarkup(React.createElement(PublicSearchDropdown,{label:'Weather metric',options:opts,value:'temp',onChange:()=>{}}));
      const nameRefs=pickerMarkup.match(/aria-labelledby="([^"]+)"/);
      assert.ok(nameRefs, 'Dropdown must use a name linked to its rendered text');
      const ids=nameRefs[1].split(' ');
      assert.equal(ids.length,3);
      assert.ok(ids[0].endsWith('-context') && ids[1].endsWith('-value') && ids[2].endsWith('-count'));
      for(const id of ids) assert.ok(pickerMarkup.includes('id="'+id+'"'));
      assert.ok(pickerMarkup.includes('Weather metric'));
      assert.ok(pickerMarkup.includes('Temperature'));
      assert.ok(pickerMarkup.includes('°C'));
      assert.ok(pickerMarkup.includes('options'));
      const currencies=[{key:'USD',label:'US Dollar',unit:'USD'},{key:'INR',label:'Indian Rupee',unit:'INR'},{key:'XAF',label:'Central African CFA Franc',unit:'XAF'}];
      const currencyMarkup=renderToStaticMarkup(React.createElement(PublicSearchDropdown,{label:'Base currency',options:currencies,value:'XAF',compactCurrency:true,onChange:()=>{}}));
      assert.ok(currencyMarkup.includes('is-compact-currency'));
      assert.ok(currencyMarkup.includes('public-picker-currency-code'));
      assert.ok(currencyMarkup.includes('Central African CFA Franc'));
      assert.ok(currencyMarkup.includes('3 options'));
      assert.ok(currencyMarkup.includes('title="Central African CFA Franc"'));
      // Actual text nodes must separate visual code/name/count. A CSS gap does
      // not contribute a separator to speech, textContent or label-in-name.
      const currencyButton=currencyMarkup.slice(currencyMarkup.indexOf('<button'),currencyMarkup.indexOf('</button>'));
      const currencyText=currencyButton.replace(/<[^>]+>/g,'').split(' ').filter(Boolean).join(' ').trim();
      assert.ok(currencyText.includes('XAF Central African CFA Franc 3 options'),currencyText);
      const metricButton=pickerMarkup.slice(pickerMarkup.indexOf('<button'),pickerMarkup.indexOf('</button>'));
      assert.ok(metricButton.replace(/<[^>]+>/g,'').split(' ').filter(Boolean).join(' ').includes('Temperature °C 3 options'));
      assert.equal(filterPublicOptions(currencies,'Central African')[0].key,'XAF');
      assert.equal(filterPublicOptions(currencies,'XAF')[0].key,'XAF');
      const cache={old:{ts:0},a:{ts:90},b:{ts:91},c:{ts:92},future:{ts:101}};
      pruneReadingCache(cache,x=>x.ts,50,100,2);
      assert.deepEqual(Object.keys(cache).sort(),['b','c']);
      const t=Date.parse(time);
      assert.equal(daylightPosition(t+6*3600000,time,'2026-11-29T12:00:00Z').minutes,720);
      assert.equal(daylightPosition(t,'invalid',time),null);
      const a=[{time:t,aqi:55,indexCode:'uaqi',word:'Good'},{time:t+3600000,aqi:55,indexCode:'ind_cpcb',word:'Satisfactory'}];
      assert.equal(airChartSeries(a,{key:'aqi',label:'AQI',unit:'AQI'}).commonScale,false);
      const observedAir = [
        {time:t,aqi:50,indexCode:'ind_cpcb',word:'Satisfactory'},
        {time:t+3600000,aqi:60,indexCode:'ind_cpcb',word:'Satisfactory'},
        {time:t+7200000,aqi:NaN,indexCode:'ind_cpcb',word:''},
        {time:t+10800000,aqi:70,indexCode:'ind_cpcb',word:'Satisfactory'},
        {time:t+14400000,aqi:80,indexCode:'ind_cpcb',word:'Satisfactory'}
      ];
      const observedSeries=airChartSeries(observedAir,{key:'aqi',label:'AQI',unit:'AQI'});
      assert.deepEqual(summarizeTimelineValues(observedSeries.values),{count:4,mean:65,total:260,change:30});
      assert.deepEqual(summarizeTimelineValues([null,0,2,NaN]),{count:2,mean:1,total:2,change:null});
      assert.deepEqual(summarizeTimelineValues([]),{count:0,mean:null,total:null,change:null});
      assert.deepEqual(summarizeTimelineValues([0]),{count:1,mean:0,total:0,change:null});
      assert.equal(summarizeTimelineValues([1,null,4]).change,3);
      assert.equal(summarizeTimelineValues(airChartSeries(a,{key:'aqi',label:'AQI',unit:'AQI'}).values).mean,null);
      assert.equal(observedSeries.points[2],null);
      assert.equal((observedSeries.path.match(/M /g)||[]).length,2);
      assert.equal((airHistoryAreaPath(observedSeries.path).match(/Z/g)||[]).length,2);
      assert.equal(airHistoryAreaPath('M 42.00 58.00'),'');
      assert.equal(airHistoryAreaPath(''),'');
      assert.equal(timelineIndexAtFraction([{time:t},{time:t+3600000},{time:t+7200000*2}], .5), 1);
      assert.equal(timelineIndexAtFraction([{time:t},{time:t+3600000},{time:t+7200000*2}], .9), 2);
      assert.equal(timelineIndexAtFraction([], .5), null);
      const local=[{time:t,aqi:180,indexCode:'ind_cpcb',word:'Moderate'},{time:t+3600000,aqi:120,indexCode:'ind_cpcb',word:'Moderate'}];
      assert.equal(airForecastOutlook(local).aqi,120);
      const uaqi=local.map((row,i)=>({...row,indexCode:'uaqi',aqi:40+i*20}));
      assert.equal(airForecastOutlook(uaqi).aqi,60);
      assert.equal(airForecastOutlook(a),null);
      const both=airStateFromApiData({indexes:[{code:'ind_cpcb',aqi:170,category:'Moderate'},{code:'uaqi',aqi:42,category:'Low air quality'}]});
      assert.equal(airStateForIndex(both,'uaqi').aqi,42);
      assert.equal(airStateForIndex(both,'uaqi').word,'Low air quality');
      assert.equal(airStateForIndex(both,'missing').aqi,170);
      assert.equal(airChartSeries(a,{key:'universal-aqi',label:'Universal AQI',unit:'AQI'}).values[1],null);
      assert.ok(formatTimelinePointLabel(t,'Asia/Kolkata','IST').includes('29 Nov'));
      const midnightIndia=Date.parse('2026-11-30T19:00:00Z');
      assert.equal(formatTimelineDayLabel(midnightIndia,'Asia/Kolkata'),'1 Dec');
      assert.equal(formatLocationDate(midnightIndia,'Asia/Kolkata'),'Tue, 1 Dec 2026');
      assert.equal(formatLocationClock(midnightIndia,'Asia/Kolkata'),'12:30 AM');
      assert.equal(formatTimelineHourLabel(Date.parse('2026-12-01T00:30:00Z'),'Asia/Kolkata'),'6 AM');
      assert.equal(formatReferenceDate('2026-12-01'),'1 Dec 2026');
      const localDay=Date.UTC(2026,11,1), localNow=Date.parse('2026-12-01T00:30:00Z');
      const testHours=Array.from({length:72},(_,i)=>({time:localNow+i*3600000,temp:i}));
      assert.equal(weatherHoursOnDay(testHours,localDay,'Asia/Kolkata').length,18);
      assert.equal(weatherHoursOnDay(testHours,localDay+86400000,'Asia/Kolkata').length,24);
      assert.equal(weatherHoursOnDay(testHours,localDay+86400000,'Asia/Kolkata')[0].temp,18);
      assert.equal(weatherHoursForDay(localDay,localNow,'Asia/Kolkata',true,false),24);
      assert.equal(weatherHoursForDay(localDay+86400000,localNow,'Asia/Kolkata',true,false),48);
      assert.equal(weatherHoursForDay(localDay+2*86400000,localNow,'Asia/Kolkata',true,false),96);
      assert.equal(weatherHoursForDay(localDay+2*86400000,localNow,'Asia/Kolkata',false,false),24*2);
      assert.equal(weatherHoursForDay(localDay+2*86400000,localNow,'Asia/Kolkata',true,true),72);
      assert.equal(weatherHoursForDay(localDay+9*86400000,localNow,'Asia/Kolkata',true,false),240);
      assert.equal(weatherHoursForDay(localDay+9*86400000,localNow,'Asia/Kolkata',true,true),null);
      const dstDay=Date.UTC(2026,10,1), dstStart=Date.parse('2026-11-01T04:00:00Z');
      assert.equal(weatherHoursOnDay(Array.from({length:26},(_,i)=>({time:dstStart+i*3600000})),dstDay,'America/New_York').length,25);
      assert.equal(weatherHoursForDay(dstDay,dstStart,'America/New_York',true,false),48);
      assert.equal(weatherForecastDayLabel(Date.UTC(2026,11,1),midnightIndia,'Asia/Kolkata'),'Today');
      assert.equal(weatherForecastDayLabel(Date.UTC(2026,10,30),midnightIndia,'Asia/Kolkata'),'Mon');
      assert.equal(weatherForecastDayLabel(Date.UTC(2026,11,1),midnightIndia,'America/New_York'),'Tue');
      assert.equal(weatherForecastDayLabel(Date.UTC(2026,11,1),null),'Tue');
      assert.ok(formatTimelinePointLabel(Date.parse('2026-07-01T12:00:00Z'),'America/New_York','EST').endsWith('EDT'));
      assert.ok(formatTimelinePointLabel(Date.parse('2026-12-01T12:00:00Z'),'America/New_York','EDT').endsWith('EST'));
      assert.deepEqual(dailyForecastTemperatureRanges([{min:-10,max:10},{min:0,max:30},{min:0,max:10}]), [
        {offset:0,width:50},{offset:25,width:75},{offset:25,width:25}
      ]);
      assert.deepEqual(dailyForecastTemperatureRanges([{min:5,max:5},{min:5,max:5},{min:0},{max:10},{min:8,max:2},{min:NaN,max:5}]), [
        {offset:50,width:0},{offset:50,width:0},null,null,null,null
      ]);
      assert.deepEqual(dailyForecastTemperatureRanges([]),[]);
      assert.equal(weatherPrecipitationMapType({lat:28.6139,lng:77.209,regionCode:'IN'}), null);
      assert.equal(weatherPrecipitationMapType({lat:40.7,lng:-74,regionCode:'US'}), 'US_PRECIPITATION_CURRENT');
      assert.equal(weatherPrecipitationMapType({lat:51.5,lng:-0.12,regionCode:'GB'}), 'EU_PRECIPITATION_CURRENT');
      assert.equal(weatherPrecipitationMapType({lat:-33.9,lng:151.2,regionCode:'AU'}), null);
      assert.deepEqual(dailyForecastTemperatureRanges([{min:undefined,max:5}]),[null]);
      assert.deepEqual(coordinatePlace('28.6, 77.2'), {name:'28.6, 77.2',addr:'Coordinates',lat:28.6,lng:77.2});
      assert.equal(coordinatePlace('91, 77'),null);
      assert.equal(coordinatePlace('Delhi'),null);
      assert.equal(coordinatePlace('28, '),null);
      assert.equal(coordinatePlace('0, 0').lat,0);
      assert.equal(readingRetrySeconds(null),300);
      assert.equal(readingRetrySeconds('120'),120);
      assert.equal(readingRetrySeconds('900000'),86400);
      assert.equal(readingRetrySeconds('not a number'),300);
      const place={lat:28.6,lng:77.2,regionCode:'IN'};
      assert.equal(readingPayload('weather_hourly',place,{hours:24}).hours,24);
      assert.equal(readingPayload('weather_hourly',place,{hours:48}).hours,undefined);
      assert.equal(localCityResults('Bangalore')[0].name,'Bengaluru');
      assert.equal(localCityResults('Sao Paulo')[0].name,'São Paulo');
      assert.equal(localCityResults('unknown place').length,0);
      assert.equal(localCityResults('110001').length,0);
      assert.equal(localCityTimeZone(localCityResults('Tokyo')[0].place),'Asia/Tokyo');
      assert.equal(localCityTimeZone({lat:0,lng:0}),undefined);
      assert.equal(readingPayload('weather_hourly',place,{hours:240}).hours,240);
      const noAdvice=renderToStaticMarkup(React.createElement(NanoClimateHealthGuidance,{selectedId:'general',onSelect:()=>{}}));
      assert.equal(noAdvice,'');
      const guidance=renderToStaticMarkup(React.createElement(NanoClimateHealthGuidance,{recommendations:{children:'Provider text'},selectedId:'general',onSelect:()=>{}}));
      assert.ok(guidance.includes('Provider text'));
      assert.ok(guidance.includes('Children'));
      assert.ok(!guidance.includes('Everyone'));
      const multipleGuidance=renderToStaticMarkup(React.createElement(NanoClimateHealthGuidance,{recommendations:{generalPopulation:'Current provider advice',children:'Child provider advice'},selectedId:'general',onSelect:()=>{}}));
      assert.ok(multipleGuidance.includes('Health guidance group'));
      assert.equal((multipleGuidance.match(/class="[^"]*vl-health-recommendation[^"]*"/g)||[]).length,1);
      assert.ok(!multipleGuidance.includes('Child provider advice'));
      const rain=weatherTimelineSeries([{time:t,rainMm:1},{time:t+3600000},{time:t+7200000,rainMm:0}],'rainMm');
      assert.equal(rain.low,0);assert.equal(rain.points[1],null);assert.equal(rain.points[2].y,100);
      const sliderMarkup=renderToStaticMarkup(React.createElement(NanoClimateTimeSlider,{index:3,count:7,onSelect:()=>{},valueText:'3 PM'}));
      assert.ok(sliderMarkup.includes('type="range"'));
      assert.ok(sliderMarkup.includes('aria-valuetext="3 PM"'));
      assert.ok(sliderMarkup.includes('max="6"'));
      assert.ok(sliderMarkup.includes('value="3"'));
      assert.ok(sliderMarkup.includes('--public-progress-position:calc(50% - 4px)'));
      assert.ok(!sliderMarkup.includes('<button'));
      const singleSlider=renderToStaticMarkup(React.createElement(NanoClimateTimeSlider,{index:0,count:1,onSelect:()=>{},valueText:'Now'}));
      assert.ok(singleSlider.includes('disabled=""'));
      (async () => {
        const original = globalThis.fetch;
        let calls = 0;
        try {
          globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ok:true})); };
          const a = new AbortController(), b = new AbortController();
          const first = fetchNanoClimateReading('weather_current',place,a.signal);
          const second = fetchNanoClimateReading('weather_current',place,b.signal);
          const caught = first.catch(error => error.name);
          a.abort();
          assert.equal(await caught,'AbortError');
          assert.deepEqual(await (await second).json(),{ok:true});
          assert.equal(calls,1);
          const c = new AbortController(), d = new AbortController();
          const pair = await Promise.all([fetchNanoClimateReading('air_current',place,c.signal),fetchNanoClimateReading('air_current',place,d.signal)]);
          assert.deepEqual(await pair[0].json(),{ok:true});
          assert.deepEqual(await pair[1].json(),{ok:true});
          assert.equal(calls,2);
          console.log('Nano Climate: offline refinement regression tests passed.');
        } finally { globalThis.fetch = original; }
      })().catch(error => { console.error(error); process.exitCode = 1; });
    ` },
    bundle: true, platform: 'node', format: 'cjs', packages: 'external', outfile, logLevel: 'silent'
  });
  execFileSync(process.execPath, [outfile], { stdio: 'inherit' });
} finally {
  rmSync(directory, { recursive: true, force: true });
}
