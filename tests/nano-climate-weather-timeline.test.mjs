import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTsxModule } from './helpers/loadTsx.mjs';

const { exports: { timelineValue, weatherTimelineSeries, selectedTimelineIndex } } = loadTsxModule( { file: 'src/components/VayuLokWeatherTimeline.tsx' } );

test( 'hourly chart preserves zero and distinguishes precipitation amount from probability', () => {
  const row = { time: 0, rainMm: 0, rainProb: 80, uv: 0 };
  assert.equal( timelineValue( row, 'rainMm' ), 0 );
  assert.equal( timelineValue( row, 'rainProb' ), 80 );
  assert.equal( timelineValue( row, 'uv' ), 0 );
  assert.equal( timelineValue( row, 'temp' ), null );
  assert.equal( timelineValue( { ...row, temp: null }, 'temp' ), null );
  assert.equal( timelineValue( { ...row, temp: NaN }, 'temp' ), null );
  assert.equal( timelineValue( { ...row, windSpeed: 10, windUnit: 'm/s' }, 'windSpeed' ), 36 );
});

test( 'chart does not join missing hours or missing measurements', () => {
  const hour = 3600000;
  const data = [{time:0,temp:20},{time:hour,temp:22},{time:2*hour},{time:3*hour,temp:21},{time:6*hour,temp:23}];
  const chart = weatherTimelineSeries( data, 'temp' );
  assert.equal( chart.points[2], null );
  assert.equal( chart.low, 20 );
  assert.equal( chart.high, 23 );
  assert.equal( ( chart.path.match( /M/g ) || [] ).length, 3 );
  assert.equal( ( chart.path.match( /L/g ) || [] ).length, 1 );
  assert.equal( weatherTimelineSeries( [{time:0}], 'temp' ).hasValues, false );
  const flat = weatherTimelineSeries( [{time:0,temp:0}], 'temp' );
  assert.equal( flat.points[0].value, 0 );
  assert.equal( Number.isFinite( flat.points[0].y ), true );
});

test( 'hour inspection selects a real returned row and clamps to shorter ranges', () => {
  assert.equal( selectedTimelineIndex( 0, 0, true ), null );
  assert.equal( selectedTimelineIndex( 24, null, true ), 23 );
  assert.equal( selectedTimelineIndex( 24, null, false ), 0 );
  assert.equal( selectedTimelineIndex( 24, 95, false ), 23 );
  assert.equal( selectedTimelineIndex( 24, -3, false ), 0 );
});

test( 'weather views reuse existing forecast and history without new provider requests', () => {
  const live = readFileSync( new URL( '../src/components/VayuLokLive.tsx', import.meta.url ), 'utf8' );
  const timeline = readFileSync( new URL( '../src/components/VayuLokWeatherTimeline.tsx', import.meta.url ), 'utf8' );
  assert.match( live, /rows=\{ weatherHourly.slice\( 0, weatherHours \) \}/ );
  assert.match( live, /rows=\{ weatherHistory \}/ );
  assert.match( live, /hidden=\{ weatherView !== 'today' \}/ );
  assert.match( live, /hidden=\{ weatherView !== 'forecast' \}/ );
  assert.match( live, /hidden=\{ weatherView !== 'history' \}/ );
  assert.doesNotMatch( timeline, /\bfetch\s*\(|\bXMLHttpRequest\b|\bsetInterval\s*\(/ );
  assert.match( live, /getJson\( 'weather_hourly', pageToken \)/ );
  assert.match( live, /fetchVayuLokReading\( 'weather_history', place, ac.signal \)/ );
  assert.match( live, /page < 2 && !ac.signal.aborted/ );
  assert.equal( ( live.match( /ref=\{ mapHost \}/g ) || [] ).length, 1 );
});
