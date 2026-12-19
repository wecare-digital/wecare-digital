import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distanceText, geoIssue, issueText, nearbyLabel, nearestQuery, parseNearest, statusIssue } from '../src/components/flight/nearest.ts';

test('query carries only lat and lon in the shape the Lambda accepts', () => {
  assert.equal(nearestQuery(28.5562, 77.1), 'lat=28.556200&lon=77.100000');
  assert.equal(nearestQuery(-33.9, -70.5), 'lat=-33.900000&lon=-70.500000');
  assert.equal(nearestQuery(-0.0000001, 0), 'lat=0.000000&lon=0.000000');
  for (const [a, b] of [[NaN, 1], [1, Infinity], [91, 0], [0, 181]]) assert.equal(nearestQuery(a, b), null);
  assert.ok(/^lat=-?\d{1,2}\.\d{6}&lon=-?\d{1,3}\.\d{6}$/.test(nearestQuery(89.9999999, -179.9999999)));
});

test('parse keeps order, uppercases codes, drops malformed and duplicate rows', () => {
  const rows = parseNearest({ airports: [
    { id: 'DEL', iataCode: 'del', name: 'INDIRA GANDHI INTL', cityName: 'NEW DELHI', countryName: 'INDIA', distanceKm: 12.6 },
    { iataCode: 'DEL', name: 'dup' }, { iataCode: 'X1' }, null, 'x', { iataCode: 'HDO', distanceKm: 'far' },
    { iataCode: 'JAI', name: ' ', distanceKm: -3 },
  ] });
  assert.deepEqual(rows.map(r => r.place.iataCode), ['DEL', 'HDO', 'JAI']);
  assert.equal(rows[0].distanceKm, 13);
  assert.equal(rows[0].place.subType, 'AIRPORT');
  assert.equal(rows[1].distanceKm, null);
  assert.equal(rows[2].place.name, 'JAI');
  assert.equal(rows[2].distanceKm, null);
  for (const bad of [null, undefined, {}, { airports: 'x' }, []]) assert.deepEqual(parseNearest(bad), []);
});

test('distance is straight-line km text, empty when unknown', () => {
  assert.equal(distanceText(12), '12 km away');
  assert.equal(distanceText(0), '0 km away');
  assert.equal(distanceText(null), '');
  assert.ok(!/drive|min/i.test(distanceText(30)));
});

test('labels and issues are friendly', () => {
  assert.equal(nearbyLabel(parseNearest({ airports: [{ iataCode: 'DEL', name: 'X', cityName: 'NEW DELHI' }] })[0]), 'New Delhi (DEL)');
  assert.equal(geoIssue(1), 'denied');
  assert.equal(geoIssue(2), 'unavailable');
  assert.equal(geoIssue(3), 'unavailable');
  assert.equal(geoIssue(undefined), 'unavailable');
  assert.equal(statusIssue(429), 'busy');
  assert.equal(statusIssue(502), 'error');
  for (const i of ['denied', 'unavailable', 'none', 'busy', 'error']) assert.match(issueText(i), /type|Type/);
});
