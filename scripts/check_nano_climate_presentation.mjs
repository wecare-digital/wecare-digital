import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const source = readFileSync('src/components/VayuLokLive.tsx', 'utf8');
const root = source.indexOf('  return (\n    <section className={ LEGACY_MAP_ENABLED ?');
assert.ok(root >= 0);
for (const cls of ['vl-live-current-grid','vl-live-air-pollutant-list','vl-live-air-aqi-number','vl-live-wx-grid']) {
  assert.ok(source.indexOf('className="' + cls) > root, cls + ' must be inside the styled JSX tree');
}
assert.ok(!/const current(Air|Weather)Readings\s*=/.test(source));
assert.ok(source.includes('useState<AirHeatmapType | null>( null )'));
assert.ok(!/MAP_ACCESS_ENABLED|MAP_TILES_ENABLED|mapUserRequested|mapMountRequested/.test(source));
assert.ok(source.includes('fetchVayuLokReading( mode === \'air\' ? \'air_current\' : \'weather_current\', target, signal )'));
assert.ok(source.includes('CLIMATE_UNITS_KEY'));
assert.ok(source.includes('historicalAirChange( air, airHistory'));
assert.ok(source.includes('weatherStateFromApiData( d )'));
assert.ok(source.includes('const displayAir = air;'));
assert.ok(!source.includes('aria-label="Air quality index scale"'));
assert.ok(source.includes('reportedAirColor( displayAir )'));
assert.ok(source.includes('vl-live-air-dial-arc'));
assert.ok(source.includes('currentAirDial( displayAir.indexCode, displayAir.aqi )'));
assert.ok(source.includes('className="vl-v10-gauge-number nc-v13-reading-number"'));
assert.ok(source.includes('className="vl-v10-range-track"'));
assert.ok(source.includes("todayWeather = weatherDaily.find( day => day.time === todayCivil )"));
assert.ok(source.includes('dailyRowsForLocation( weatherDailyResult, weatherDailyLocation )'));
assert.ok(source.includes('setWeatherDailyResult( { key, rows: cached.rows } )'));
assert.ok(source.includes('if ( !ac.signal.aborted ) setWeatherDailyResult( { key, rows } )'));
assert.ok(source.includes('setWeatherDailyResult( null );'));
assert.ok(source.includes('setLayer( null );'));
assert.ok(source.includes("weatherRange = todayRange || pastDayRange"));
assert.ok(source.includes("weatherRange.fraction !== null"));
assert.ok(source.includes('formatPollutantValue( p.value, true )'));
assert.ok(source.includes('Snowfall · past hour') && source.includes('Snowfall · past 24h'));
assert.ok(source.includes('Precipitation · past hour') && source.includes('Precipitation · past 24h'));
assert.ok(source.includes('grid-template-areas:\'icon value\' \'icon label\''));
assert.ok(source.includes('vl-live-map-layer-tabs[role=group]{display:grid'));
assert.ok(source.includes('Number( b.code === displayAir.dominant ) - Number( a.code === displayAir.dominant )'));
const currentStart = source.indexOf('<section className="vl-live-current-slot vl-v10-current-panel nc-v13-current"');
const mapStart = source.indexOf('<aside className="vl-live-side-map"');
const guidanceStart = source.indexOf('className="vl-live-current-guidance nc-v13-health"');
const contextStart = source.indexOf('<article className="nc-v13-context"');
const block03 = source.slice(currentStart,source.indexOf('<div className="vl-live-shell">'));
assert.ok(currentStart > 0 && currentStart < mapStart && mapStart < guidanceStart && guidanceStart < contextStart);
const referencePanel = source.slice(currentStart,mapStart);
assert.ok(referencePanel.includes('>AQI</b>'));
assert.ok(referencePanel.includes('viewBox="0 0 300 16"'));
assert.ok(referencePanel.includes('airDial.segments[i].color'));
assert.ok(referencePanel.includes('displayAir.aqi / airDial.maximum * 300'));
assert.ok(block03.includes('nc-v13-context-rows'));
assert.ok(block03.includes('nc-v13-pollutant-layout'));
assert.ok(block03.includes('peakFraction( p )') && block03.includes('Not a severity scale.'));
assert.ok(referencePanel.indexOf('vl-v10-gauge-number') < referencePanel.indexOf('vl-v10-category'));
assert.ok(referencePanel.includes('{ currentAirCategory }'));
assert.ok(referencePanel.includes('Dominant pollutant:'));
assert.ok(referencePanel.includes('PM2.5 concentration') && referencePanel.includes('formatPollutantValue( currentPm25.value, true )') && referencePanel.includes('{ currentPm25.unit }'));
assert.ok(!referencePanel.includes('vl-live-bento-air'));
assert.ok(source.includes("displayAir?.pollutants.find( pollutant => pollutant.code === 'pm25' && Number.isFinite( pollutant.value ) )"));
assert.ok(referencePanel.includes("typeof weather.isDaytime === 'boolean'"));
assert.ok(referencePanel.includes("measure( weather.temp, '°C' )"));
assert.ok(referencePanel.includes('Relative humidity') && referencePanel.includes('Wind speed'));
assert.ok(referencePanel.includes('weatherRange.fraction !== null'));
assert.ok(block03.indexOf('className="vl-live-side-map-stage"') < block03.indexOf('className="vl-live-map-toolbar"'));
assert.ok(source.includes('grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) minmax(0,.91fr) minmax(0,.91fr)'));
assert.ok(source.includes('min-height:280px;height:auto;max-height:none;border-radius:var(--nc-radius)'));
assert.ok(source.includes('grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) minmax(0,1fr)'));
assert.ok(source.includes('max-width:calc(var(--public-content-max) + var(--public-safe-gutter-left) + var(--public-safe-gutter-right))'));
assert.ok(!/Universal AQI|India AQI|Local AQI|NAQI|UAQI|pointUniversal|indexName/.test(block03));
assert.ok(block03.includes('setLayer( activeAirLayer ? null : chosenAirLayer )'));
assert.ok(source.includes('const mapType = layer;'));
assert.ok(source.includes('airHeatmapLayers( place.regionCode ).some( item => item.key === layer )'));
const mapLayerControl = readFileSync('src/components/VayuLokMapLayerControl.tsx','utf8');
assert.ok(mapLayerControl.includes('role="switch"') && mapLayerControl.includes('aria-checked={ active }'));
assert.ok(mapLayerControl.includes('PublicSearchDropdown') && mapLayerControl.includes('aria-label="Heatmap opacity"'));
assert.ok(mapLayerControl.includes('padding:7px 0;border:0;box-shadow:none;background:transparent;'));
assert.ok(mapLayerControl.includes('background:#e0e5db;border:0;box-sizing:border-box'));
assert.ok(mapLayerControl.includes('( opacity - 20 ) * 1.25'));
for (const part of ['::-webkit-slider-runnable-track','::-webkit-slider-thumb','::-moz-range-track','::-moz-range-progress','::-moz-range-thumb']) {
  const start = mapLayerControl.indexOf(part + '{');
  assert.ok(start >= 0,part);
  const rule = mapLayerControl.slice(start + part.length + 1).split('}')[0];
  assert.ok(rule.includes('border:0') && rule.includes('box-shadow:none'),part);
}
assert.ok(mapLayerControl.includes('var(--public-brand-lime,#d1f470) 0 var(--nc-opacity-progress)'));
assert.ok(mapLayerControl.includes('input::-moz-range-progress{height:7px;border:0;box-shadow:none;border-radius:99px;background:var(--public-brand-lime,#d1f470)'));
for (const part of ['::-webkit-slider-thumb','::-moz-range-thumb']) {
  const start = mapLayerControl.indexOf(part + '{');
  assert.ok(start >= 0,part);
  const rule = mapLayerControl.slice(start + part.length + 1).split('}')[0];
  assert.ok(rule.includes('width:16px;height:16px') && rule.includes('border-radius:50%') && rule.includes('radial-gradient(circle at center,var(--public-brand-green,#1a3a2a) 0 2px,var(--public-brand-lime,#d1f470) 2.5px)'),part);
}
assert.ok(mapLayerControl.includes('.nc-map-switch:focus-visible,.nc-map-opacity input:focus-visible'));
assert.ok(source.includes("setPrecipitationLocation( '' );"));
assert.ok(!source.includes('vl-live-provider-uaqi'));
assert.ok(source.includes('streetViewVisible )'));
assert.ok(source.includes("'Past 24h range'"));
assert.ok(source.includes('streetViewControl: false'));
assert.ok(source.includes('enableCloseButton: true'));
assert.ok(!block03.includes('Close Street View'));
assert.ok(!block03.includes('onClick={ toggleStreetView }'));
assert.ok(!source.includes("importLibrary?.( 'streetView' )"));
assert.ok(!source.includes("getPanorama("));
assert.ok(!source.includes('panorama.setPano( pano )'));
assert.ok(!source.includes('panorama.setVisible( true )'));
assert.ok(source.includes("mapTypeId: 'roadmap'"));
assert.ok(source.includes("panorama.setVisible?.( false )"));
assert.ok(!source.includes('panorama.setPosition( { lat: place.lat, lng: place.lng } )'));
assert.ok(source.includes("panorama.addListener( 'status_changed'"));
assert.ok(!block03.includes('<details'));
assert.ok(!source.includes('<VayuLokSessionAlerts'));
assert.ok(block03.includes('vl-live-environment-details'));
assert.ok(block03.includes('vl-live-current-guidance'));
assert.ok(block03.includes('vl-v10-temperature') && block03.includes('vl-v10-panel-rule'));
assert.ok(!source.includes('vl-live-side-map-controls'));
assert.ok(!source.includes('Weather map and location readings'));
assert.ok(block03.includes("detailTab === 'air' || precipitationAvailable"));
assert.ok(block03.includes("setPrecipitationLocation( weatherMapLayer === 'precipitation' ? '' : weatherLayerLocation )"));
assert.ok(source.includes('grid-template-columns:repeat(2,minmax(0,1fr));gap:16px'));
assert.ok(source.includes('LEGACY_MAP_ENABLED && extraWeatherRows.length > 0'));
assert.ok(source.includes('aria-label="Metric units (Celsius)"'));
assert.ok(source.includes('aria-label="Imperial units (Fahrenheit)"'));
assert.ok(source.includes('Number.isFinite( weather.stormProb ) ?'));
assert.ok(!source.includes('setWeatherMapLayer'));

const page = readFileSync('src/pages/atmos/nano-climate.tsx','utf8');
assert.ok(page.includes('<RotatingHero insideMain mobileFoundation compact pillAfterFrame'));
assert.ok(page.indexOf('<VayuLokLive mode=') < page.indexOf('<RotatingHero'));
assert.ok(page.includes('heroClock={ <div className="vl-hero-visual"><VayuLokClimateClock'));
assert.ok(source.includes('<div className="nc-v13-hero-copy">{ hero }</div>'));
assert.ok(source.includes('<div className="nc-v13-hero-clock">{ heroClock }</div>'));
assert.ok(!page.includes('.vl-live-connected-workspace .rh-'));
assert.ok(source.includes("grid-template-areas:'ncHero ncHero ncHero ncHero' 'current map guidance context'"));
assert.ok(source.includes('className="nc-v15-hero-frame"') && source.includes('grid-template-columns:minmax(0,1.06fr) minmax(0,.98fr)'));
assert.ok(source.includes("grid-template-areas:'ncHero' 'current' 'map' 'guidance' 'context'"));
assert.ok(!source.includes("grid-template-areas:'hero map'"));
assert.ok(!source.includes('grid-area:hero;'));
assert.ok(source.includes('grid-area:details'));
assert.ok(!source.includes('--public-body-size:15px'));
assert.ok(source.includes('grid-template-columns:repeat(auto-fit,minmax(min(100%,156px),1fr))'));
assert.ok(readFileSync('src/components/VayuLokAirTimeline.tsx','utf8').includes('vl-air-analysis-layout'));
assert.ok(readFileSync('src/components/VayuLokWeatherTimeline.tsx','utf8').includes('vl-weather-analysis-layout'));
const clockSource = readFileSync('src/components/VayuLokClimateClock.tsx','utf8');
assert.ok(clockSource.indexOf('className="vl-clock-readout"') < clockSource.indexOf('className="vl-clock-arch"'));
assert.ok(clockSource.includes('CLOCK_SAFE'));
assert.ok(clockSource.includes('nc-v13-solar-duration'));
assert.ok(clockSource.includes('nc-v13-day-progress-track'));
assert.ok(clockSource.includes('Math.round( daylight.phase * 100 )'));
assert.ok(!/fetch\(/.test(clockSource));
assert.ok(!clockSource.includes('<text '));
assert.ok(clockSource.includes('background:linear-gradient(125deg,#f1f5e0,#f9f9ed 65%,#f2f6de)'));
assert.ok(clockSource.includes('font-size:clamp(44px,5vw,62px)'));
assert.ok(clockSource.includes('className="vl-clock-track" d="M20 180 A180 165 0 0 1 380 180"'));
assert.ok(!clockSource.includes('vl-clock-solar-fill'));
assert.ok(clockSource.includes('padding:17px 0 0;align-items:center'));
assert.ok(!clockSource.includes('vl-clock-horizon-heading'));
assert.ok(!clockSource.includes('vl-clock-countdown-line'));

const locationActions = readFileSync('src/components/VayuLokLocationActions.tsx','utf8');
assert.ok(!/Save location|Saved &amp; recent|localStorage\.setItem/.test(locationActions));
assert.ok(locationActions.includes('aria-label="Copy location link"'));
assert.ok(locationActions.includes('title="Copy location link"'));
assert.ok(source.includes('const detailTab = controlledMode ? mode : localDetailTab;'));
assert.ok(source.includes("selectDetailTab( 'air' )") && source.includes("selectDetailTab( 'weather' )"));
assert.ok(source.includes('data-public-search-field="compact"'));
const primarySearchStart = source.indexOf('<div className="vl-live-search-field" data-public-search-field="compact">');
const primarySearchEnd = source.indexOf('<div className="vl-live-suggestion-panel"',primarySearchStart);
assert.ok(primarySearchStart >= 0 && primarySearchEnd > primarySearchStart);
const primarySearch = source.slice(primarySearchStart,primarySearchEnd);
assert.ok(primarySearch.includes('id="vl-live-search"') && primarySearch.includes('type="search"') && primarySearch.includes('role="combobox"'));
assert.ok(primarySearch.includes('<SearchClearButton') && primarySearch.includes('<VoiceSearchMic'));
assert.ok(!primarySearch.includes('<svg') && !primarySearch.includes('style={'));
assert.ok(source.includes('border-bottom:2px solid var(--public-search-underline)'));
assert.ok(source.includes('min-height:var(--public-search-compact-height)'));
assert.match(source, /searchStatus === 'no-results'[^\n]*0 results\. Try another city, PIN code or latitude, longitude\./);
assert.match(source, /searchStatus === 'unavailable'[^\n]*publicActionText\( 'blocked' \)/);
assert.ok(source.includes('className="vl-live-location-address"'));
assert.ok(source.includes('font-size:clamp(24px,6cqw,32px)'));
assert.ok(source.includes('@container(max-width:540px){.vl-live-clock-layout .vl-live-reading-header'));
assert.ok(source.includes('@media(max-width:600px){.vl-live-clock-layout .vl-live-reading-header'));
assert.ok(source.includes('className="vl-live-mode-indicator" aria-hidden="true"'));
assert.ok(source.includes('data-selected-mode={ detailTab }'));
assert.ok(source.includes('min-height:48px;padding:8px 6px'));
assert.ok(source.includes('background:var(--public-hover-surface);box-shadow:none}'));
assert.ok(source.includes('transition:inset-inline-start .2s ease'));
// Air/Weather is a selection-only switch: hovering must not imply selection.
const switchHoverRules = [...source.matchAll(/\.vl-live-air-toggle-btn:hover:not\(\.is-active\)\{([^}]*)\}/g)];
assert.equal(switchHoverRules.length, 2);
assert.ok(switchHoverRules.every(([, declarations]) => declarations.includes('background:transparent') && declarations.includes('box-shadow:none')));
assert.ok(source.includes('.vl-live-clock-layout .vl-live-reading-header .vl-live-air-toggle-btn:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:-2px}'));
assert.ok(source.includes("document.addEventListener( 'visibilitychange', resumeClock )"));
assert.ok(source.includes("window.addEventListener( 'pageshow', resumeClock )"));
assert.ok(locationActions.includes('climateShareUrl( ref, mode )') && !locationActions.includes('window.location.origin'));
assert.ok(page.includes('main.vl-page .nc-v13-hero-copy .rh-layout{padding:0'));
assert.ok(clockSource.includes('@container(max-width:280px)'));
assert.ok(clockSource.includes('font-size:clamp(44px,5vw,62px)'));
assert.ok(locationActions.includes('className="nc-location-title"'));
assert.ok(locationActions.indexOf('className="nc-location-share"') < locationActions.indexOf('className="nc-location-detail"'));
assert.ok(locationActions.includes('width:44px;height:44px;min-width:44px;min-height:44px'));
assert.ok(source.includes('grid-template-columns:repeat(2,minmax(0,1fr));justify-self:end;width:264px'));
for (const [id, label] of [['air','Air'], ['weather','Weather']]) {
  const start = source.indexOf('id="vl-live-' + id + '-tab"');
  const end = source.indexOf('</button>', start);
  assert.ok(start >= 0 && end > start);
  const tab = source.slice(start, end);
  assert.ok(tab.includes('aria-label="' + label + '"'));
  assert.ok(tab.includes('title='));
  assert.ok(tab.includes('<svg') && tab.includes('aria-hidden="true"'));
  assert.ok(tab.includes('<span className="vl-live-mode-label">' + label + '</span>'));
}
assert.ok(!source.includes('flex-basis:200px'));
const comparison = readFileSync('src/components/VayuLokCompare.tsx','utf8');
assert.ok(!/readClimateBookmarks|CLIMATE_FAVOURITES_KEY|CLIMATE_RECENTS_KEY/.test(comparison));
assert.ok(comparison.includes('await load( other, mode, ac.signal )'));
assert.ok(comparison.includes('controller.current?.abort()'));
assert.ok(comparison.includes('samePoint( place, other )'));
assert.ok(!comparison.includes('localStorage.setItem'));
// Require the active reference presentation, not just unused CSS.
const refTimeline = readFileSync('src/components/VayuLokReferenceTimeline.tsx','utf8');
assert.ok(block03.includes('nc-v10-measure-grid'));
assert.ok(source.includes('<VayuLokReferenceDaily'));
assert.ok(source.includes('periodControl='));
assert.ok(source.includes('className="nc-v10-utility-grid"'));
assert.ok(comparison.includes('<section className="nc-compare"'));
assert.ok(!comparison.includes('<details className="nc-compare"'));
assert.ok(refTimeline.includes('grid-template-columns:minmax(0,1.58fr) minmax(0,1fr)'));
assert.ok(refTimeline.includes('className="nc-v13-selected-forecast"'));
assert.ok(refTimeline.includes('className="nc-v13-forecast-rail-card"'));
assert.ok(source.indexOf('<section className="vl-live-tools"') < source.indexOf('<VayuLokCompare key='));
// V13.1 follows the shared white canvas and keeps semantic colours separate.
assert.ok(page.includes('main.vl-page{background:var(--public-bg);color:var(--public-body);font-family:var(--font-sans)'));
assert.ok(page.includes('font-size:var(--public-hero-size);font-weight:var(--public-hero-weight)'));
assert.ok(!page.includes('#faf9f4'));
assert.ok(page.includes('--nc-weather-surface:#edf5fc') && page.includes('--nc-weather-soft:#f4f8ff'));
assert.ok(source.includes('[data-v13-mode=weather]>.nc-v13-current,.vl-live-connected-workspace[data-v13-mode=air]>.nc-v13-context{background:var(--nc-weather-surface,#eff6ff)'));
assert.ok(source.includes('grid-area:guidance;background:var(--nc-health-surface,#f2f7e1)'));
assert.ok(referencePanel.includes('role="group" aria-label="Weather measurement units"'));
assert.ok(!block03.includes('className="vl-v10-scene-heading nc-v13-unitbar"'));
assert.ok(source.includes('const groupedWeatherMeasurements') && block03.includes('groupedWeatherMeasurements.map'));
assert.ok(clockSource.includes('.vl-clock:after') && clockSource.includes('viewBox="0 0 400 200"'));
assert.ok(refTimeline.includes('value={ selectedMetric.key }'));
assert.ok(refTimeline.includes('No measurements loaded'));
assert.ok(refTimeline.includes('[data-v13-mode=weather] .nc-v13-selected-forecast'));
assert.ok(comparison.includes('universal( air )') && comparison.includes('universal( result.reading.air )'));
assert.ok(comparison.includes('data-public-search-field="compact"') && comparison.includes('<SearchClearButton') && comparison.includes('<VoiceSearchMic'));
assert.ok(comparison.includes('searchPlaces( search, ac.signal, session.current )'));
assert.ok(comparison.includes('void compare( item )') && !comparison.includes("busy ? 'Loading…' : 'Compare'"));
assert.ok(comparison.includes('data-compare-mode={ mode }') && comparison.includes('grid-template-columns:minmax(0,1fr);gap:12px;align-items:start'));
assert.ok(comparison.includes('M20 10c0 6-8 12-8 12') && comparison.includes('Current temperature'));
assert.ok(refTimeline.includes('nc-v13-forecast-category') && refTimeline.includes('background:var(--nc-weather-soft,#f4f8ff)'));
assert.ok(refTimeline.includes('grid-template-columns:minmax(0,.85fr) minmax(0,1.9fr)') && refTimeline.includes('min-height:184px'));
assert.ok(refTimeline.includes('grid-template-columns:minmax(0,.82fr) minmax(0,2.55fr)') && refTimeline.includes('flex:0 0 128px;width:128px'));
assert.ok(refTimeline.includes('grid-template-rows:minmax(31px,auto) 24px minmax(42px,auto) minmax(32px,auto) 6px'));
assert.ok(comparison.includes('data-has-comparison={ Boolean( result ) }') && comparison.includes('nc-compare-difference'));
assert.ok(source.includes('background:linear-gradient(145deg,#fff,#fbfcf6)') && source.includes('padding-inline:10px;box-shadow:none'));
assert.ok(source.includes('--nc-gutter:clamp(16px,2.3vw,30px)') && source.includes('--nc-gutter:16px'));
assert.ok(refTimeline.includes('WeatherForecastIcon') && refTimeline.includes('card.progress.offset'));
assert.ok(!readFileSync('src/components/VayuLokTimeSlider.tsx','utf8').includes('aria-label="Previous reading"'));
assert.ok(readFileSync('src/components/VayuLokForecastRail.tsx','utf8').includes('className="vl-forecast-progress" type="range"'));
assert.ok(!readFileSync('src/components/VayuLokForecastRail.tsx','utf8').includes('vl-forecast-arrow'));
assert.ok(refTimeline.includes('nc-v13-history-delta'));
assert.ok(page.includes('--nc-card-radius:19px') && page.includes('--nc-card-radius:16px'));
assert.ok(!source.includes('Currency conversion and exchange rate'));
const manifest = JSON.parse(readFileSync('public/manifest.json','utf8'));
assert.equal(manifest.start_url,'/');
assert.ok(manifest.shortcuts.some(row => row.url === '/atmos/nano-climate/'));

const directory = mkdtempSync(join(process.cwd(),'.nano-presentation-qa-'));
try {
  const outfile = join(directory,'presentation.cjs');
  await build({
    stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
      import assert from 'node:assert/strict';
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import { climateMeasure, formatClimateMeasure, airIndexValue, airForecastHighlights, weatherForecastHighlights, historicalAirChange, historicalWeatherChange, currentAirDial, currentTemperatureRange, dailyRowsForLocation, humidityPercent, windCompass, uvIndicator } from './src/components/VayuLokPresentation';
      import { weatherStateFromApiData, airStateFromApiData, reportedAirColor, weatherPrecipitationMapType, airHeatmapLayers, AIR_HEATMAP_LAYERS, formatPollutantValue, POLLUTANT_LABELS } from './src/components/VayuLokLive.helpers';
      import { activeNotificationAlerts } from './src/components/VayuLokSessionAlerts';
      import { climateLocationResult, climateLocationRef, climateShareHash, climateShareUrl, parseClimateShareHash } from './src/components/VayuLokLocationLinks';
      import VayuLokAirTimeline from './src/components/VayuLokAirTimeline';
      import VayuLokWeatherTimeline from './src/components/VayuLokWeatherTimeline';
      import VayuLokCompare, { comparisonDifference, additionalComparisonMetrics } from './src/components/VayuLokCompare';
      import VayuLokReferenceDaily, { forecastCivilDate } from './src/components/VayuLokReferenceDaily';
      import VayuLokLocationActions from './src/components/VayuLokLocationActions';
      import VayuLokClimateClock, { daylightPosition, CLOCK_VIEW, CLOCK_SAFE, CLOCK_MARKER_RADIUS } from './src/components/VayuLokClimateClock';
      import { climateComparisonCities } from './src/components/VayuLokLocalCities';

      assert.deepEqual(climateMeasure(0,'°C','imperial'),{value:32,unit:'°F'});
      assert.deepEqual(climateMeasure(100,'°C','imperial'),{value:212,unit:'°F'});
      assert.deepEqual(climateMeasure(-40,'°C','imperial'),{value:-40,unit:'°F'});
      assert.deepEqual(climateMeasure(10,'°C','imperial',true),{value:18,unit:'°F'});
      assert.equal(climateMeasure(1.609344,'km','imperial').value,1);
      assert.equal(climateMeasure(25.4,'mm','imperial').value,1);
      assert.equal(climateMeasure(1,'m/s','metric').value,3.6);
      assert.equal(climateMeasure(1,'mph','metric').value,1.609344);
      assert.equal(climateMeasure(33.8638866667,'hPa','imperial').value,1);
      assert.equal(climateMeasure(50,'%','imperial').value,50);
      assert.equal(formatClimateMeasure(undefined,'°C','imperial'),'—');
      assert.equal(formatClimateMeasure(NaN,'mm','metric'),'—');
      assert.equal(formatClimateMeasure(0,'°C','imperial'),'32°F');
      assert.equal(formatClimateMeasure(10,'°C','imperial',true),'18°F');
      assert.notEqual(formatClimateMeasure(.01,'mm','imperial'),'0 in');
      const current = weatherStateFromApiData({temperature:{degrees:0},relativeHumidity:0,precipitation:{qpf:{quantity:0}},currentTime:'2026-12-01T03:00:00Z',wind:{speed:{value:10,unit:'MILES_PER_HOUR'}}});
      assert.equal(current.temp,0);assert.equal(current.humidity,0);assert.equal(current.rainMm,0);assert.equal(current.windUnit,'mph');
      assert.equal(weatherStateFromApiData({temperature:{degrees:null}}),null);
      const completeWeather=weatherStateFromApiData({
        temperature:{degrees:23.4},feelsLikeTemperature:{degrees:24.6},dewPoint:{degrees:12.3},
        timeZone:{id:'Asia/Kolkata'},weatherCondition:{type:'PARTLY_CLOUDY'},isDaytime:false,
        wind:{speed:{value:9.3,unit:'KILOMETERS_PER_HOUR'},direction:{cardinal:'EAST'},gust:{value:10.5,unit:'MILES_PER_HOUR'}},
        precipitation:{probability:{percent:0,type:'NONE'},qpf:{quantity:0,unit:'MILLIMETERS'},snowQpf:{quantity:0.2,unit:'INCHES'}},
        currentConditionsHistory:{minTemperature:{degrees:17.5},maxTemperature:{degrees:26.3},temperatureChange:{degrees:0},qpf:{quantity:1,unit:'INCHES'},snowQpf:{quantity:0,unit:'MILLIMETERS'}}
      });
      assert.equal(completeWeather.temp,23.4);
      assert.equal(completeWeather.feelsLike,24.6);
      assert.equal(completeWeather.dewPoint,12.3);
      assert.equal(completeWeather.windSpeed,9.3);
      assert.equal(completeWeather.windDir,'E');
      assert.equal(completeWeather.windGust,10.5);
      assert.equal(completeWeather.windGustUnit,'mph');
      assert.equal(completeWeather.rainMm,0);
      assert.equal(completeWeather.rainProb,0);
      assert.ok(Math.abs(completeWeather.snowMm-5.08)<1e-8);
      assert.equal(completeWeather.recentQpf,25.4);
      assert.equal(completeWeather.recentSnowMm,0);
      assert.equal(completeWeather.dayMin,17.5);
      assert.equal(completeWeather.dayMax,26.3);
      assert.equal(completeWeather.temperatureChange,0);
      assert.equal(completeWeather.timeZoneId,'Asia/Kolkata');
      assert.equal(completeWeather.conditionCode,'PARTLY_CLOUDY');
      assert.equal(completeWeather.isDaytime,false);
      const partialWeather=weatherStateFromApiData({temperature:{degrees:10},timeZone:{id:'Not/A_Time_Zone'},precipitation:{snowQpf:{quantity:0,unit:'UNIT_UNSPECIFIED'}}});
      assert.equal(partialWeather.timeZoneId,undefined);
      assert.equal(partialWeather.snowMm,undefined);
      assert.equal(partialWeather.recentSnowMm,undefined);
      assert.equal(partialWeather.rainMm,undefined);
      for(const code of ['co','c6h6','ox','o3','nh3','nmhc','no','nox','no2','p25','pm25','pm10','so2','trs']) assert.ok(POLLUTANT_LABELS[code],code);
      const extraPollutants=airStateFromApiData({indexes:[{code:'uaqi',aqi:40}],pollutants:[
        {code:'nh3',concentration:{value:0,units:'PARTS_PER_BILLION'}},
        {code:'c6h6',concentration:{value:2.13,units:'MICROGRAMS_PER_CUBIC_METER'}},
        {code:'future_pollutant',concentration:{value:1.25,units:'PARTS_PER_BILLION'}},
        {code:'missing',concentration:{value:null}},null]});
      assert.deepEqual(extraPollutants.pollutants.map(p=>p.code),['nh3','c6h6','future_pollutant']);
      assert.equal(extraPollutants.pollutants[0].value,0);
      assert.equal(extraPollutants.pollutants[1].value,2.13);
      assert.equal(extraPollutants.pollutants[2].label,'future_pollutant');
      assert.equal(formatPollutantValue(2.13,true),'2.13');
      assert.equal(formatPollutantValue(2.13),'2');
      assert.equal(formatPollutantValue(0,true),'0');
      const localReading=airStateFromApiData({indexes:[
        {code:'uaqi',aqi:18,category:'Poor air quality',color:{red:1}},
        {code:'ind_cpcb',aqi:312,aqiDisplay:'312',category:'Very poor air quality',color:{red:1},dominantPollutant:'pm25'}
      ],pollutants:[{code:'pm25',displayName:'PM2.5',concentration:{value:141,units:'MICROGRAMS_PER_CUBIC_METER'}}]});
      assert.equal(localReading.indexCode,'ind_cpcb');
      assert.equal(localReading.aqi,312);
      assert.equal(localReading.universalIndex.aqi,18);
      assert.equal(localReading.dominant,'pm25');
      assert.equal(localReading.pollutants[0].unit,'µg/m³');
      assert.equal(reportedAirColor(localReading),'rgb(255,0,0)');
      const universalReading=airStateFromApiData({indexes:[{code:'uaqi',aqi:0,aqiDisplay:'0',color:{red:128,alpha:255},category:'Poor air quality'}]});
      assert.equal(universalReading.indexCode,'uaqi');
      assert.equal(universalReading.aqi,0);
      assert.equal(reportedAirColor(universalReading),'rgb(128,0,0)');
      assert.equal(reportedAirColor(airStateFromApiData({indexes:[{code:'uaqi',aqi:89,color:{red:48,green:175,blue:55,alpha:255}}]})),'rgb(48,175,55)');
      assert.equal(reportedAirColor(airStateFromApiData({indexes:[{code:'uaqi',aqi:50,color:{red:-1}}]})),null);
      assert.equal(reportedAirColor(airStateFromApiData({indexes:[{code:'uaqi',aqi:50}]})),null);
      assert.equal(weatherPrecipitationMapType({lat:28.6139,lng:77.209,regionCode:'IN'}),null);
      assert.equal(new Set(AIR_HEATMAP_LAYERS.map(x=>x.key)).size,8);
      const globalLayers=['PM25_INDIGO_PERSIAN','UAQI_RED_GREEN','UAQI_INDIGO_PERSIAN'];
      assert.deepEqual(airHeatmapLayers('IN').map(x=>x.key),globalLayers);
      assert.deepEqual(airHeatmapLayers().map(x=>x.key),globalLayers);
      for (const [region,type] of [['GB','GBR_DEFRA'],['DE','DEU_UBA'],['CA','CAN_EC'],['FR','FRA_ATMO'],['US','US_AQI']]) assert.deepEqual(airHeatmapLayers(region).map(x=>x.key),[...globalLayers,type]);
      assert.equal(weatherPrecipitationMapType({lat:40.7,lng:-74,regionCode:'US'}),'US_PRECIPITATION_CURRENT');
      assert.equal(weatherPrecipitationMapType({lat:51.5,lng:-0.12,regionCode:'GB'}),'EU_PRECIPITATION_CURRENT');
      for(const [code,max,direction] of [['ind_cpcb',500,'Lower is better'],['uaqi',100,'Higher is better']]){
        for(let value=0;value<=max;value++){
          const dial=currentAirDial(code,value);
          assert.equal(dial.maximum,max);
          assert.equal(dial.direction,direction);
          assert.equal(dial.segments.length,6);
          assert.ok(Math.abs(Math.hypot(dial.marker.x-160,dial.marker.y-158)-136)<1e-7);
          assert.ok(dial.marker.x>=24-1e-7 && dial.marker.x<=296+1e-7 && dial.marker.y>=22-1e-7 && dial.marker.y<=158+1e-7);
          const dx=Math.max(73.6-dial.marker.x,dial.marker.x-246.4,0),dy=Math.max(74-dial.marker.y,dial.marker.y-170,0);
          assert.ok(Math.hypot(dx,dy)>=10,'Marker intersects protected readout');
        }
        assert.equal(currentAirDial(code,-1),null);
        assert.equal(currentAirDial(code,max+1),null);
      }
      assert.equal(currentAirDial('us_epa',120),null);
      assert.equal(currentAirDial('ind_cpcb',NaN),null);
      const delhiDaily={key:'28.6139,77.2090:IN',rows:[{time:1000,min:18,max:25}]};
      const mumbaiDaily={key:'19.0760,72.8777:IN',rows:[{time:1000,min:26,max:32}]};
      assert.deepEqual(dailyRowsForLocation(null,mumbaiDaily.key),[]);
      assert.deepEqual(dailyRowsForLocation(delhiDaily,mumbaiDaily.key),[]);
      assert.equal(dailyRowsForLocation(mumbaiDaily,mumbaiDaily.key),mumbaiDaily.rows);
      assert.deepEqual(dailyRowsForLocation(delhiDaily,mumbaiDaily.key),[],'A late old-city response must remain excluded');
      assert.deepEqual(dailyRowsForLocation(delhiDaily,'28.6139,77.2090:XX'),[]);
      assert.deepEqual(currentTemperatureRange(23,18,25),{low:18,high:25,fraction:5/7});
      assert.deepEqual(currentTemperatureRange(27,18,25),{low:18,high:25,fraction:null});
      assert.deepEqual(currentTemperatureRange(20,20,20),{low:20,high:20,fraction:null});
      assert.deepEqual(currentTemperatureRange(undefined,0,25),{low:0,high:25,fraction:null});
      assert.equal(currentTemperatureRange(23,25,18),null);
      assert.equal(currentTemperatureRange(23,undefined,25),null);
      const hour = 3600000, t = Date.parse('2026-12-01T00:00:00Z');
      const sunrise=new Date(t).toISOString(), sunset=new Date(t+12*hour).toISOString();
      for(let i=0;i<=14400;i++){
        const sun=daylightPosition(t+12*hour*i/14400,sunrise,sunset);
        const r=CLOCK_MARKER_RADIUS;
        assert.ok(sun && sun.daytime && sun.x-r>=0 && sun.x+r<=CLOCK_VIEW.width && sun.y-r>=0 && sun.y+r<=CLOCK_VIEW.height);
        const dx=Math.max(CLOCK_SAFE.x-sun.x,sun.x-(CLOCK_SAFE.x+CLOCK_SAFE.width),0);
        const dy=Math.max(CLOCK_SAFE.y-sun.y,sun.y-(CLOCK_SAFE.y+CLOCK_SAFE.height),0);
        assert.ok(Math.hypot(dx,dy)>=r+1,'Sun enters protected clock text region');
        assert.ok(Math.abs(sun.phase-i/14400)<1e-8);
      }
      assert.equal(daylightPosition(NaN,sunrise,sunset),null);
      assert.equal(daylightPosition(t-hour,sunrise,sunset).daytime,false);
      assert.equal(daylightPosition(t-hour,sunrise,sunset).phase,0);
      assert.equal(daylightPosition(t+13*hour,sunrise,sunset).phase,1);
      const clockData={now:t+3*hour,timeZoneId:'Asia/Kolkata',placeName:'New Delhi',zoneLabel:'IST',sunrise,sunset,moonPhase:'LAST_QUARTER'};
      const clockHtml=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:clockData}));
      const svgStart=clockHtml.indexOf('<svg'), svgEnd=clockHtml.indexOf('</svg>',svgStart);
      assert.ok(svgStart>0 && svgEnd>svgStart);
      assert.ok(clockHtml.indexOf('vl-clock-readout')<svgStart);
      assert.ok(clockHtml.includes('Daylight progress'));
      assert.ok(clockHtml.includes('vl-clock-safe-zone'));
      assert.ok(clockHtml.includes('vl-clock-sun-marker'));
      assert.ok(clockHtml.includes('vl-clock-sun-halo'));
      assert.ok(!clockHtml.slice(svgStart,svgEnd).includes('vl-clock-night-symbol'));
      assert.ok(clockHtml.includes('<time'));
      assert.ok(clockHtml.includes('M12 9V3M9 6l3-3 3 3'));
      assert.ok(clockHtml.includes('M12 3v6M9 6l3 3 3-3'));
      assert.ok(clockHtml.includes('vl-clock-progress'));
      assert.ok(clockHtml.includes('vl-clock-meridiem'));
      assert.ok(clockHtml.includes('Last quarter'));
      assert.equal(humidityPercent(0),0);
      assert.equal(humidityPercent(100),100);
      assert.equal(humidityPercent(101),null);
      assert.equal(humidityPercent(undefined),null);
      assert.equal(windCompass(360),0);
      assert.equal(windCompass(315),315);
      assert.equal(windCompass(-1),null);
      assert.equal(uvIndicator(0).label,'Low');
      assert.equal(uvIndicator(4).label,'Moderate');
      assert.equal(uvIndicator(6).label,'High');
      assert.equal(uvIndicator(9).label,'Very high');
      assert.equal(uvIndicator(14).label,'Extreme');
      assert.equal(uvIndicator(undefined),null);
      const lunarHtml=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,moonrise:new Date(clockData.now).toISOString(),moonset:new Date(clockData.now+hour).toISOString()}}));
      assert.ok(lunarHtml.includes('>Moonrise</dt>') && lunarHtml.includes('>Moonset</dt>'));
      assert.ok(!clockHtml.includes('>Moonrise</dt>'));
      assert.deepEqual(additionalComparisonMetrics('weather',{air:null,weather:{humidity:0,uv:4}},{air:null,weather:{humidity:70,uv:5}}).map(x=>x.key),['humidity','uv']);
      assert.deepEqual(additionalComparisonMetrics('air',{air:{pollutants:[{code:'pm25',label:'PM2.5',unit:'a',value:10}]},weather:null},{air:{pollutants:[{code:'pm25',label:'PM2.5',unit:'b',value:20}]},weather:null}),[]);
      assert.ok(!clockHtml.slice(svgStart,svgEnd).includes('<text'));
      assert.ok(clockHtml.includes('until sunset'));
      const nightHtml=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,now:t+13*hour}}));
      assert.ok(nightHtml.includes('Nighttime') && nightHtml.includes('is-night'));
      assert.ok(!nightHtml.slice(0,nightHtml.indexOf('</svg>')).includes('vl-clock-sun-marker'));
      assert.ok(nightHtml.slice(0,nightHtml.indexOf('</svg>')).includes('vl-clock-night-symbol'));
      assert.ok(!nightHtml.slice(0,nightHtml.indexOf('</svg>')).includes('vl-clock-progress'));
      const nextSunrise=new Date(t+24*hour).toISOString();
      const nextRiseHtml=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,now:t+13*hour,nextSunrise}}));
      assert.ok(nextRiseHtml.includes('11h 0m until sunrise'));
      const beforeRiseHtml=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,now:t-hour}}));
      assert.ok(beforeRiseHtml.includes('1h 0m until sunrise'));
      assert.ok(beforeRiseHtml.slice(0,beforeRiseHtml.indexOf('</svg>')).includes('vl-clock-night-symbol'));
      assert.ok(!beforeRiseHtml.slice(0,beforeRiseHtml.indexOf('</svg>')).includes('vl-clock-progress'));
      const emptyClock=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:null}));
      assert.ok(emptyClock.includes('Local time unavailable'));
      assert.ok(!emptyClock.slice(0,emptyClock.indexOf('</svg>')).includes('vl-clock-night-symbol'));
      const sunsetBoundary=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,now:t+12*hour,nextSunrise}}));
      assert.ok(sunsetBoundary.includes('12h 0m until sunrise'));
      assert.ok(!sunsetBoundary.slice(0,sunsetBoundary.indexOf('</svg>')).includes('vl-clock-sun-marker'));
      const sunriseBoundary=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,now:t,nextSunrise}}));
      assert.ok(sunriseBoundary.includes('12h 0m until sunset'));
      const invalidZone=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,timeZoneId:'Invalid/Zone'}}));
      assert.ok(invalidZone.includes('Local time unavailable'));
      assert.ok(invalidZone.includes('Sun times unavailable'));
      const partial=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,sunrise:undefined}}));
      assert.ok(partial.includes('9h 0m until sunset'));
      assert.ok(!partial.slice(0,partial.indexOf('</svg>')).includes('vl-clock-sun-marker'));
      const reversed=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,sunrise:sunset,sunset:sunrise}}));
      assert.ok(reversed.includes('Sun times unavailable'));
      const invalidNext=renderToStaticMarkup(React.createElement(VayuLokClimateClock,{data:{...clockData,now:t+13*hour,nextSunrise:sunrise}}));
      assert.ok(invalidNext.includes('Nighttime'));
      assert.ok(!invalidNext.includes('until sunrise'));
      const a = [
        {time:t-hour,aqi:0,indexCode:'ind_cpcb',universalAqi:100,word:'Good'},
        {time:t,aqi:320,indexCode:'ind_cpcb',universalAqi:20,word:'Very poor'},
        {time:t+hour,aqi:350,indexCode:'ind_cpcb',universalAqi:10,word:'Very poor'},
        {time:t+2*hour,aqi:310,indexCode:'ind_cpcb',universalAqi:25,word:'Very poor'},
        {time:t+3*hour,aqi:80,indexCode:'us_epa',universalAqi:30,word:'Unknown'}
      ];
      const local = airForecastHighlights(a,'ind_cpcb',t);
      assert.equal(local.best.value,310);assert.equal(local.worst.value,350);assert.equal(local.best.index,3);assert.equal(local.count,3);
      const universal = airForecastHighlights(a,'uaqi',t);
      assert.equal(universal.best.value,30);assert.equal(universal.worst.value,10);
      assert.equal(airIndexValue(a[4],'ind_cpcb'),null);
      assert.equal(airForecastHighlights(a,'us_epa',t),null);
      assert.equal(airForecastHighlights(a,'ind_cpcb',t+4*hour),null);
      assert.equal(airForecastHighlights(a.slice(0,2),'ind_cpcb',t),null);
      const w = [
        {time:t-hour,temp:99,rainMm:100},
        {time:t,temp:10,rainMm:1,rainProb:50,humidity:40,windSpeed:10,windUnit:'km/h'},
        {time:t+hour,temp:12,rainMm:2,rainProb:70,humidity:60,windSpeed:10,windUnit:'mph'},
        {time:t+hour,temp:100,rainMm:50},
        {time:t+2*hour,temp:14},
        {time:t+3*hour,temp:16,rainMm:1,rainProb:40,windSpeed:3,windUnit:'m/s'},
        {time:t+4*hour,temp:NaN,rainMm:0},
        {time:NaN,temp:-99}
      ];
      const outlook=weatherForecastHighlights(w,t);
      assert.equal(outlook.count,5);assert.equal(outlook.temp.low.value,10);assert.equal(outlook.temp.high.value,16);
      assert.equal(outlook.humidity.high.value,60);assert.equal(outlook.rain.high.value,70);
      assert.equal(outlook.wind.high.value,16.09344);
      assert.deepEqual(outlook.rainWindows,[{start:t,end:t+2*hour,hours:2},{start:t+3*hour,end:t+4*hour,hours:1}]);
      assert.equal(weatherForecastHighlights(w,t+5*hour).count,0);
      const c=airStateFromApiData({dateTime:'2026-12-01T03:00:00Z',indexes:[{code:'ind_cpcb',aqi:330},{code:'uaqi',aqi:20}]});
      assert.equal(historicalAirChange(c,a.slice(1),'ind_cpcb').change,10);
      assert.equal(historicalAirChange(c,a.slice(2),'uaqi').change,10);
      assert.equal(historicalAirChange({...c,updatedAt:undefined},a,'ind_cpcb'),null);
      assert.equal(historicalWeatherChange(current,w.slice(1),'temp').change,-10);
      const alert = {id:'a',title:'Official test warning',source:'Test authority',startTime:'2026-12-01T00:00:00Z',expires:'2026-12-01T02:00:00Z'};
      assert.equal(activeNotificationAlerts([alert],t).length,1);
      assert.equal(activeNotificationAlerts([alert],t+2*hour).length,0);
      assert.equal(activeNotificationAlerts([{...alert,source:undefined}],t).length,0);
      assert.equal(activeNotificationAlerts([{...alert,expires:undefined}],t).length,0);

      const cities=climateComparisonCities();
      assert.equal(cities.length,11);
      const delhi=cities.find(city=>city.name==='New Delhi');
      assert.ok(delhi);
      assert.equal(climateLocationRef(delhi),'city:New Delhi');
      assert.equal(climateLocationResult('point:91,0'),null);
      assert.deepEqual(parseClimateShareHash(climateShareHash('city:New Delhi','weather')),{ref:'city:New Delhi',mode:'weather'});
      assert.equal(climateShareUrl('city:New Delhi','weather'),'https://wecare.digital/atmos/nano-climate/'+climateShareHash('city:New Delhi','weather'));
      assert.equal(climateShareUrl('point:91,0','air'),'');
      const timelineProps={selectedIndex:0,onSelect:()=>{},formatTime:timestamp=>new Date(timestamp).toISOString(),forecastStrip:true};
      const airHtml=renderToStaticMarkup(React.createElement(VayuLokAirTimeline,{...timelineProps,rows:a.slice(1,4),now:t,metricKey:'aqi'}));
      assert.ok(airHtml.includes('Relatively better hour'));
      assert.ok(airHtml.includes('not a safe-outdoor-activity recommendation'));
      const weatherHtml=renderToStaticMarkup(React.createElement(VayuLokWeatherTimeline,{...timelineProps,rows:[{time:t,temp:0},{time:t+hour,temp:10}],now:t,units:'imperial'}));
      assert.ok(weatherHtml.includes('32°F'));assert.ok(weatherHtml.includes('50°F'));
      assert.ok(weatherHtml.includes('18°F'));assert.ok(weatherHtml.includes('Forecast outlook'));
      const shareHtml=renderToStaticMarkup(React.createElement(VayuLokLocationActions,{place:delhi,mode:'air',enabled:true},React.createElement('span',null,'New Delhi')));
      const shareButton=shareHtml.match(/<button[^>]*>[\\s\\S]*?<\\/button>/)?.[0] || '';
      assert.ok(shareButton.includes('aria-label="Copy location link"'));
      assert.ok(shareButton.includes('<svg'));
      assert.ok(!shareButton.includes('>Copy location link<'));
      assert.ok(!shareHtml.includes('Save location') && !shareHtml.includes('<details'));
      const compareHtml=renderToStaticMarkup(React.createElement(VayuLokCompare,{place:delhi,mode:'air',air:c,weather:null,units:'metric',resolve:async()=>{throw Error('unexpected geocoding');},load:async()=>{throw Error('unexpected reading request');}}));
      assert.ok(compareHtml.includes('Compare locations'));
      assert.ok(!compareHtml.includes('Compare now'));
      assert.ok(compareHtml.includes('data-compare-mode="air"') && !compareHtml.includes('>Compare</button>'));
      const firstWeather={air:null,weather:{temp:21.8}}; const secondWeather={air:null,weather:{temp:25.2}};
      assert.equal(comparisonDifference('weather',firstWeather,secondWeather,'metric','Kolkata'),'3.4°C warmer in Kolkata');
      assert.equal(comparisonDifference('weather',firstWeather,secondWeather,'imperial','Kolkata'),'6.12°F warmer in Kolkata');
      assert.equal(comparisonDifference('weather',firstWeather,firstWeather,'metric','Kolkata'),'Same temperature');
      assert.equal(comparisonDifference('air',{air:null,weather:null},{air:null,weather:null},'metric','Kolkata'),null);
      assert.equal(forecastCivilDate(Date.UTC(2026,11,2),'fallback'),'Wed, 2 Dec');
      assert.equal(forecastCivilDate(NaN,'fallback'),'fallback');
      const dailyHtml=renderToStaticMarkup(React.createElement(VayuLokReferenceDaily,{days:[{time:Date.UTC(2026,11,2),label:'Wed',dateLabel:'2 Dec',min:11.4,max:23.5,dayDetails:{condition:'Mostly cloudy'}},{time:Date.UTC(2026,11,3),label:'Thu',dateLabel:'3 Dec',min:10.9,max:23,dayDetails:{condition:'Clear'}}],selectedTime:Date.UTC(2026,11,2),onSelect:()=>{},period:React.createElement('span',null,'10 days'),units:'metric',formatEvent:String}));
      assert.ok(dailyHtml.includes('Wed, 2 Dec') && dailyHtml.includes('Thu, 3 Dec'));
      assert.ok(dailyHtml.includes('11.4°C – 23.5°C') && dailyHtml.includes('nc-v13-forecast-category') && dailyHtml.includes('Mostly cloudy'));
      assert.ok(dailyHtml.includes('nc-v10-card-progress') && dailyHtml.includes('data-forecast-kind="daily"'));
      console.log('Nano Climate presentation: offline conversion, forecast, comparison and notification regression checks passed.');
    `},
    bundle:true,platform:'node',format:'cjs',packages:'external',outfile,logLevel:'silent'
  });
  execFileSync(process.execPath,[outfile],{stdio:'inherit'});
} finally { rmSync(directory,{recursive:true,force:true}); }
