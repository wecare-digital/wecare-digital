import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  descriptionBlocks, errorMessage, formatPrice, imageAllowedByCsp, keyedActivities, leadImage, locatorFor,
  recommendBody, safeBookingUrl, sortedGallery, splitList, teaser, topActivitiesQuery,
} from '../src/lib/activities.ts';

test('galleryImages are sorted by order, https only, stable for ties', () => {
  const images = [
    { url: 'https://i.example/c.jpg', order: 2 }, { url: 'http://i.example/x.jpg', order: 0 },
    { url: 'https://i.example/a.jpg', order: 0 }, { url: 'https://i.example/b.jpg', order: 1 },
    { url: 'https://i.example/d.jpg', order: 2 }, { url: 'https://i.example/none.jpg' }, null, { order: 3 },
  ];
  assert.deepEqual(sortedGallery(images).map(i => i.url.split('/').pop()), ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'none.jpg']);
  assert.equal(leadImage({ galleryImages: images }).url, 'https://i.example/a.jpg');
  assert.deepEqual(sortedGallery(undefined), []);
});

test('list-like fields split on the literal /n, not on a newline', () => {
  assert.deepEqual(splitList('fees/nTour guide/n /nLunch'), ['fees', 'Tour guide', 'Lunch']);
  assert.deepEqual(splitList('one\ntwo'), ['one\ntwo']);
  assert.deepEqual(splitList(undefined), []);
  assert.deepEqual(splitList(''), []);
});

test('description markup never survives: scripts, handlers and tags become plain text', () => {
  const html = '<div><p>Hello &amp; welcome</p><script>alert(1)</script><img src=x onerror=alert(1)><ul><li>One</li><li>Two</li></ul><a href="javascript:alert(1)">link</a><!-- hidden --></div>';
  const blocks = descriptionBlocks(html);
  assert.deepEqual(blocks, [
    { kind: 'p', text: 'Hello & welcome' }, { kind: 'li', text: 'One' }, { kind: 'li', text: 'Two' }, { kind: 'p', text: 'link' },
  ]);
  const flat = blocks.map(b => b.text).join(' ');
  assert.ok(!/[<>]/.test(flat) && !flat.includes('alert') && !flat.includes('onerror'));
  // Entities decode once, and an encoded tag stays text (React escapes it on render).
  assert.equal(descriptionBlocks('&lt;b&gt;x&lt;/b&gt; &amp;lt;')[0].text, '<b>x</b> &lt;');
  assert.deepEqual(descriptionBlocks('<p>A</p><p>B</p>').map(b => b.text), ['A', 'B']);
  assert.deepEqual(descriptionBlocks(undefined), []);
});

test('teaser truncates sanitized text and has no shortDescription fallback', () => {
  assert.equal(teaser('<p>Short</p>'), 'Short');
  const long = teaser('<p>' + 'word '.repeat(100) + '</p>', 60);
  assert.ok(long.length <= 61 && long.endsWith('…') && !long.includes('<'));
});

test('bookingUrl is the CTA only when present and https', () => {
  assert.equal(safeBookingUrl('https://to.discover-exp.com/x?y=1'), 'https://to.discover-exp.com/x?y=1');
  for (const bad of [undefined, null, '', 'http://x.example/a', 'javascript:alert(1)', 'data:text/html,x', '//x.example', 'https://user:pw@x.example/', 42]) {
    assert.equal(safeBookingUrl(bad), undefined, String(bad));
  }
});

test('productId is the identity: duplicates collapse, records without an integer productId are dropped', () => {
  const kept = keyedActivities([
    { productId: 1, id: 99, title: 'A' }, { productId: 1, id: 100, title: 'A again' }, { id: 5, title: 'no productId' },
    { productId: '7', title: 'string id' }, { productId: 2.5 }, null, { productId: 3 },
  ]);
  assert.deepEqual(kept.map(a => a.productId), [1, 3]);
  assert.deepEqual(keyedActivities({}), []);
});

test('locator sends exactly one of iataCode, coordinates with radius, or city name', () => {
  assert.deepEqual(locatorFor({ name: 'Paris', iataCode: 'par', lat: 1, lon: 2 }), { iataCode: 'PAR' });
  assert.deepEqual(locatorFor({ name: 'Antibes', lat: 43.58, lon: 7.12 }), { lat: 43.58, lon: 7.12, radius: 20 });
  assert.deepEqual(locatorFor({ name: 'Antibes' }), { cityName: 'Antibes' });
  assert.deepEqual(locatorFor({ name: 'Bad', iataCode: 'GN)' }), { cityName: 'Bad' });
  assert.equal(topActivitiesQuery({ iataCode: 'MAD' }, 'EUR'), 'iataCode=MAD&currency=EUR');
  assert.equal(topActivitiesQuery({ cityName: 'Saint Malo' }, ''), 'cityName=Saint+Malo');
});

test('recommend body omits empty fields and bounds interests', () => {
  assert.deepEqual(recommendBody({ iataCode: 'MAD' }, { interests: '', travelerType: '', maxPrice: '', currency: '' }), { iataCode: 'MAD' });
  assert.deepEqual(
    recommendBody({ iataCode: 'MAD' }, { interests: 'food, art ; x, live music', travelerType: 'couple', maxPrice: '150', currency: 'EUR' }),
    { iataCode: 'MAD', interests: ['food', 'art', 'live music'], travelerType: 'couple', maxPrice: 150, currency: 'EUR' });
  assert.equal(recommendBody({ cityName: 'Rome' }, { interests: '', travelerType: '', maxPrice: '0', currency: '' }).maxPrice, undefined);
  assert.equal(recommendBody({ cityName: 'Rome' }, { interests: Array.from({ length: 20 }, (_, i) => 'topic' + i).join(','), travelerType: '', maxPrice: '', currency: '' }).interests.length, 8);
});

test('prices, errors and image hosts', () => {
  assert.equal(formatPrice({ minPrice: 44, maxPrice: 44, priceCurrency: 'EUR' }, 'en-GB'), '€44');
  assert.equal(formatPrice({ minPrice: 44, maxPrice: 60, priceCurrency: 'EUR' }, 'en-GB'), '€44 to €60');
  assert.equal(formatPrice({ minPrice: 44 }), '');
  assert.match(errorMessage(429, 'daily_cap_exceeded'), /tomorrow/);
  assert.match(errorMessage(404, 'destination_not_covered'), /nearby larger city/);
  assert.match(errorMessage(502, 'activities_unavailable'), /unavailable/);
  assert.equal(imageAllowedByCsp('https://images.holibob.tech/a.jpg'), false);
  assert.equal(imageAllowedByCsp('https://d1.cloudfront.net/a.jpg'), true);
});

test('component contract: no raw HTML, no key, exempt form, productId keys, booking guard', () => {
  const ui = readFileSync(new URL('../src/components/ActivitySearch.tsx', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../src/lib/activities.ts', import.meta.url), 'utf8');
  assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(ui + lib));
  assert.ok(!/x-api-key|AMADEUS|api\.amadeus\.com/i.test(ui + lib));
  assert.ok(ui.includes('data-public-task-frame-exempt="Read-only activity search'));
  assert.ok(ui.includes('key={ item.productId }') && ui.includes('safeBookingUrl( activity.bookingUrl )'));
  assert.ok(ui.includes('rel="noopener noreferrer"'));
  const page = readFileSync(new URL('../src/pages/elsewhere/activities.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('<ActivitySearch />') && page.includes('ElsewhereTravelAssistant'));
});
