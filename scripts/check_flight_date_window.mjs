import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignDates, maxBookingDate, minForNext } from '../src/components/flight/dateWindow.ts';
test('max booking date is 11 calendar months ahead, clamped to month length', () => {
  assert.equal(maxBookingDate('2026-01-15'), '2026-12-15');
  assert.equal(maxBookingDate('2026-03-31'), '2027-02-28');
  assert.equal(maxBookingDate('2027-03-31'), '2028-02-29');
  assert.equal(maxBookingDate('2026-02-01'), '2027-01-01');
  assert.equal(maxBookingDate('2026-12-31'), '2027-11-30');
  assert.equal(maxBookingDate('nope'), '');
});
test('window stays inside the ~354 day airline limit', () => {
  const days = (Date.parse(maxBookingDate('2026-03-01') + 'T00:00Z') - Date.parse('2026-03-01T00:00Z')) / 864e5;
  assert.ok(days <= 340, String(days));
});
test('minForNext never goes below today', () => {
  assert.equal(minForNext('2026-05-01'), '2026-05-01');
  assert.equal(minForNext('2026-05-01', '2026-04-01'), '2026-05-01');
  assert.equal(minForNext('2026-05-01', '2026-06-01'), '2026-06-01');
});
test('alignDates pulls a return forward when departure moves past it', () => {
  assert.deepEqual(alignDates(['2026-06-10', '2026-06-05'], '2026-05-01', '2027-04-01'), ['2026-06-10', '2026-06-10']);
});
test('alignDates keeps legs ordered, clamps to the window and ignores blanks', () => {
  const min = '2026-05-01', max = '2027-04-01';
  assert.deepEqual(alignDates(['2026-07-01', '', '2026-06-01'], min, max), ['2026-07-01', '', '2026-07-01']);
  assert.deepEqual(alignDates(['2026-01-01', '2028-01-01', '2026-09-01'], min, max), [min, max, max]);
  assert.deepEqual(alignDates(['bad'], min, max), ['']);
});
