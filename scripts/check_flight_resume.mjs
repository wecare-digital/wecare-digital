import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeFlightResume, saveFlightResume, takeFlightResume } from '../src/components/flight/resume.ts';
import { parseSearchToken } from '../src/components/flight/link.ts';

const trip = { trip: 'return', legs: [{ from: 'CCU+', to: 'DEL', date: '2027-02-15' }],
  returnDate: '2027-02-20', adults: 2, children: 0, infants: 0, infantSeats: 0, cabin: 'ECONOMY' };
test('return itinerary round-trips preserving airport specificity', () => {
  assert.deepEqual(parseSearchToken(encodeFlightResume(trip)), trip);
});
test('malformed and invalid itinerary rejected', () => {
  assert.equal(encodeFlightResume({ ...trip, adults: 0 }), null);
  assert.equal(encodeFlightResume({ ...trip, returnDate: '2027-02-01' }), null);
});
test('session storage is one-use and contains no profile or prompt', () => {
  const values = new Map();
  globalThis.sessionStorage = { setItem: (k, v) => values.set(k, v), getItem: k => values.get(k), removeItem: k => values.delete(k) };
  saveFlightResume({ ...trip, prompt: 'private', accessToken: 'secret' }, 'INR');
  assert.equal(values.size, 1);
  assert.doesNotMatch([...values.values()][0], /private|secret/);
  assert.deepEqual(takeFlightResume(), { search: trip, currency: 'INR' });
  assert.equal(takeFlightResume(), null);
});
test('blocked storage is an editable manual fallback', () => {
  globalThis.sessionStorage = { setItem: () => { throw Error('blocked'); }, getItem: () => { throw Error('blocked'); } };
  assert.doesNotThrow(() => saveFlightResume(trip, 'INR'));
  assert.equal(takeFlightResume(), null);
});
