import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assistanceSummary } from '../src/components/flight/assistance.ts';
import { shareText } from '../src/components/flight/share.ts';

const offer = { deep_link: 'https://airline.invalid/private', bounds: [
  { flights: [ { origin: { airport: 'CCU' }, destination: { airport: 'DEL' }, marketing_airline: 'AI',
    flight_number: '123', departs_at: '2027-01-28T08:00:00' } ] },
] };
test('assistance uses the selected trip and excludes external booking links', () => {
  const text = assistanceSummary(offer, {trip:'oneway', adults:2, children:0, infants:0, infantSeats:1, cabin:'PREMIUM_ECONOMY'});
  assert.match(text, /One-way\n2027-01-28 08:00 CCU → DEL AI123/);
  assert.match(text, /Adults 2\nInfants with seats 1/);
  assert.doesNotMatch(text, /http|Children/);
  assert.doesNotMatch(shareText([offer], {}, '', () => '₹4000'), /airline/i);
});
test('result cards use the public share helper and assisted request', () => {
  const source = readFileSync(new URL('../src/components/FlightSearch.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(source, /offer\.deep_link|flight-book/);
  assert.match(source, /whatsappShareHref\(/);
  assert.match(source, /Assisted booking · ₹899/);
  assert.match(source, /setSort\( 'price' \)/);
});

import { applyFlightFilters, EMPTY_FILTERS, lowestVisibleFare, selectStops } from '../src/components/flight/filters.ts';
test('the price summary follows the filtered offers and never compares mixed currencies', () => {
  const priced = (price, currency='INR') => ({fare:{currency,itinerary_price:{total_fare:price}}});
  const offers = [priced(4500),priced(2900),priced(6000)];
  const filtered = applyFlightFilters(offers,{...EMPTY_FILTERS,price:[4000,6500]});
  assert.deepEqual(lowestVisibleFare(filtered),{amount:4500,currency:'INR'});
  assert.equal(lowestVisibleFare([]),null);
  assert.equal(lowestVisibleFare([...offers,priced(40,'USD')]),null);
});
test('selecting exact stops replaces the up-to-one-stop shortcut and vice versa', () => {
  const shortcut = selectStops({...EMPTY_FILTERS, stops:[2]},'upto1');
  assert.deepEqual(shortcut.stops,[]);
  assert.equal(shortcut.upTo1,true);
  const exact = selectStops(shortcut,2);
  assert.equal(exact.upTo1,false);
  assert.deepEqual(exact.stops,[2]);
});
