import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as search from '../src/lib/navigationSearch.ts';
const rows = [
  { label: 'Visa', searchText: 'visa travel documents ভিসা वीज़ा', group: 'Elsewhere' },
  { label: 'Vista', searchText: 'vista views', group: 'Other' },
  { label: 'Khata', searchText: 'invoice billing bill', group: 'Niji Setu' },
  { label: 'Orders', searchText: 'orders order history', group: 'Request' },
  { label: 'Track', searchText: 'track shipments parcels', group: 'Shipments' },
  { label: 'Nano Climate', searchText: 'weather forecast', group: 'Atmos' },
  { label: 'Terms', searchText: 'refund money back', group: 'Policies' },
];
const labels = list => list.map(row => row.label);
test('strong matches suppress spelling-only distractions', () => {
  assert.deepEqual(labels(search.rankNavigation(rows, 'visa')), ['Visa']);
  assert.deepEqual(labels(search.rankNavigation(rows, 'vi')), ['Visa', 'Vista']);
});
test('misspellings and multilingual aliases still work', () => {
  assert.equal(search.rankNavigation(rows, 'inovice')[0]?.label, 'Khata');
  assert.deepEqual(labels(search.rankNavigation(rows, 'ভিসা')), ['Visa']);
  assert.deepEqual(labels(search.rankNavigation(rows, 'वीज़ा')), ['Visa']);
  assert.deepEqual(search.rankNavigation(rows, 'zzzzzzzzzz'), []);
});
test('natural language maps to the correct existing navigation action, not a guessed URL', () => {
  assert.equal(typeof search.rankMenuNavigation, 'function');
  for (const [query, expected] of [['how do I track my order','Orders'], ['track my parcel','Track'], ['how to apply for a visa','Visa'], ['make an invoice','Khata'], ['how do I get my money back','Terms'], ['what is today’s weather','Nano Climate']]) {
    assert.equal(search.rankMenuNavigation(rows, query)[0]?.label, expected, query);
  }
  assert.deepEqual(search.rankMenuNavigation(rows, 'visa medical appointment'), []);
  assert.deepEqual(search.rankMenuNavigation(rows.filter(row => row.label !== 'Orders'), 'track my order'), []);
});
test('grouping keeps the best result first and every distinct action exactly once', () => {
  assert.equal(typeof search.groupNavigationResults, 'function');
  const matches = [rows[3], rows[4], rows[0], {...rows[3], label:'Request Amendment'}];
  const grouped = search.groupNavigationResults(matches, 'orders');
  assert.equal(grouped[0].heading, 'Best match');
  assert.deepEqual(labels(grouped[0].items), ['Orders']);
  assert.deepEqual(labels(grouped.flatMap(g => g.items)).sort(), labels(matches).sort());
  assert.deepEqual(search.groupNavigationResults([], 'orders'), []);
});
test('highlighting preserves original text and does not mark unrelated or invented words', () => {
  assert.equal(typeof search.searchHighlightParts, 'function');
  const text = 'Travel Visa · ভিসা';
  const parts = search.searchHighlightParts(text, 'visa');
  assert.equal(parts.map(p => p.text).join(''), text);
  assert.deepEqual(parts.filter(p => p.match).map(p => p.text), ['Visa']);
  assert.deepEqual(search.searchHighlightParts('Visa', 'visaa').filter(p => p.match), []);
  assert.deepEqual(search.searchHighlightParts('বাংলা ভিসা', 'ভিসা').filter(p => p.match).map(p => p.text), ['ভিসা']);
});

test('picker ranking retains exact codes, partial words and typo recovery without invented options', () => {
  const rows = [{key:'INR',label:'Indian Rupee'},{key:'USD',label:'US Dollar'},{key:'CAD',label:'Canadian Dollar'}];
  const rank = query => search.rankPickerOptions(rows,query,row=>row.label,row=>[],row=>row.key).map(row=>row.key);
  assert.deepEqual(rank(''),['INR','USD','CAD']);
  assert.equal(rank('USD')[0],'USD');
  assert.equal(rank('rupee')[0],'INR');
  assert.equal(rank('dollra')[0],'USD');
  assert.deepEqual(rank('adian'),['CAD']);
  assert.deepEqual(rank('zzzzzzzzzz'),[]);
});

test('AI menu appends WhatsApp using the same canonical contact destination as the support widget', () => {
  const nav = readFileSync('src/lib/publicNavigation.ts','utf8');
  const widget = readFileSync('src/components/SupportWidget.tsx','utf8');
  const shared = readFileSync('src/config/share.ts','utf8');
  assert.match(nav, /label: 'Gemini'[^\n]*\n\s*\{ label: 'WhatsApp', href: WHATSAPP_CONTACT_URL, external: true/);
  assert.match(widget, /className="wc-wa"\s+href=\{ WHATSAPP_CONTACT_URL \}/);
  assert.match(shared, /WHATSAPP_CONTACT_URL = 'https:\/\/wa\.me\/message\/APDM5HUWH26SG1'/);
  assert.match(readFileSync('src/lib/navigationSearch.ts','utf8'), /WhatsApp: \[ 'Chat with us on WhatsApp'/);
});
