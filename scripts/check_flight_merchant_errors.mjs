import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyMessage, issueOf, summarizeMerchantErrors } from '../src/components/flight/merchantErrors.ts';

const airlines = { AI: 'Air India', '6E': 'Indigo', BA: 'British Airways', TU: 'Tunisair', QR: 'Qatar Airways' };

test('upstream codes map to the documented issue kinds', () => {
  for (const code of ['120', '866', '977', '987', '995']) assert.equal(issueOf(`${code} - nothing`), 'no-route', code);
  assert.equal(issueOf('931 - No itinerary found'), 'window');
  for (const code of ['123', '126']) assert.equal(issueOf(`${code} - rate`), 'busy', code);
  for (const code of ['117', '118', '871']) assert.equal(issueOf(`${code} - x`), 'unsupported', code);
  for (const raw of ['99 - technical', '-1 - technical', 'Unknown or unauthorized merchant', '', undefined]) assert.equal(issueOf(raw), 'other', String(raw));
});

test('notes group airlines by issue and use display names, never upstream text', () => {
  const { notes } = summarizeMerchantErrors({
    AI: '120 - No flight found on this route for merchant AI', '6E': '120 - No flight found', BA: '931 - No itinerary found', ZZ: '99 - tech',
  }, airlines);
  assert.deepEqual(notes.map(n => n.issue), ['window', 'no-route', 'other']);
  assert.equal(notes[0].text, "British Airways: these dates are outside the airline's booking window.");
  assert.equal(notes[1].text, 'No flights on this route from Air India and Indigo.');
  assert.equal(notes[2].text, 'No results from ZZ.');
  assert.ok(!notes.some(n => /merchant|No itinerary found|technical/i.test(n.text)), 'upstream wording must not leak');
});

test('long lists are shortened and duplicates collapse', () => {
  const errors = Object.fromEntries(['AI', '6E', 'BA', 'TU', 'QR'].map(c => [c, '120 - x']));
  const [note] = summarizeMerchantErrors(errors, airlines).notes;
  assert.equal(note.text, 'No flights on this route from Air India, Indigo, British Airways and 2 more.');
});

test('a whole-search "*" error reads naturally', () => {
  const summary = summarizeMerchantErrors({ '*': '126 - rate limit' }, airlines);
  assert.equal(summary.notes[0].text, 'Some airlines could not be reached just now; try again in a minute.');
  assert.equal(summary.allBusy, true);
});

test('no errors means no notes, and empty-state messages tell "no flights" from "could not search"', () => {
  const none = summarizeMerchantErrors({}, airlines);
  assert.deepEqual(none.notes, []);
  assert.equal(none.allBusy, false);
  assert.equal(summarizeMerchantErrors(undefined, undefined).notes.length, 0);
  assert.match(emptyMessage(none), /^No flights found/);
  assert.match(emptyMessage(summarizeMerchantErrors({ AI: '123 - x', BA: '126 - y' }, airlines)), /busy right now/);
  assert.match(emptyMessage(summarizeMerchantErrors({ AI: '931 - x', BA: '931 - y' }, airlines)), /further ahead/);
  assert.match(emptyMessage(summarizeMerchantErrors({ AI: '931 - x', BA: '120 - y' }, airlines)), /^No flights found/);
});
