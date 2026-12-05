import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {legacyRecoveryMatches,climateReadingFixture,missingPublicPaths,homeHandoffMatches} from './public_acceptance_contracts.mjs';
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
console.log('Public acceptance redirect, isolated reading and missing-URL contracts passed.');
