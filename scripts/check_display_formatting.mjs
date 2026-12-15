// Contract for src/lib/formatting.ts: Indian numbering, currency precision, date handling.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const f = await import('../src/lib/formatting.ts');

// numbers: Indian grouping, no float artefacts, no NaN
assert.equal(f.formatNumber(1234567), '12,34,567');
assert.equal(f.formatNumber(1234567.456, { maximumFractionDigits: 2 }), '12,34,567.46');
assert.equal(f.formatNumber(5, { minimumFractionDigits: 2 }), '5.00');
assert.equal(f.formatNumber('1000'), '1,000');
for (const v of [NaN, Infinity, '', '  ', 'abc', null, undefined, {}]) assert.equal(f.formatNumber(v), '\u2014', String(v));
assert.equal(f.formatNumber(undefined, { unavailable: 'n/a' }), 'n/a');
// money from integer paise: exact, grouped, refuses other currencies and non-integers
assert.equal(f.formatMoneyPaise(10000000), '\u20B91,00,000.00');
assert.equal(f.formatMoneyPaise(5), '\u20B90.05');
assert.equal(f.formatMoneyPaise(0), '\u20B90.00');
assert.equal(f.formatMoneyPaise(123456789012), '\u20B91,23,45,67,890.12');
assert.equal(f.formatMoneyPaise(-250), '\u2212\u20B92.50', 'a credit keeps its sign');
assert.equal(f.formatMoneyPaise(Number.MAX_SAFE_INTEGER), '\u20B99,00,71,99,25,47,409.91');
for (const v of [1.5, NaN, null, undefined, '100', 2 ** 60]) assert.equal(f.formatMoneyPaise(v), '\u2014', String(v));
assert.equal(f.formatMoneyPaise(100, 'USD'), '\u2014', 'a foreign currency is never shown behind a rupee sign');
assert.equal(f.formatMoneyPaise(100, 'INR'), '\u20B91.00');
assert.equal(f.formatMoneyPaise(null, 'INR', { unavailable: 'Amount unavailable' }), 'Amount unavailable');
// major-unit amounts use the currency's own precision
assert.equal(f.formatMoneyMajor(1234.5, 'INR'), '\u20B91,234.50');
assert.match(f.formatMoneyMajor(1234.5, 'JPY'), /1,235$/, 'JPY has no minor unit');
assert.match(f.formatMoneyMajor(1.5, 'KWD'), /1\.500$/, 'KWD has three');
assert.equal(f.formatMoneyMajor('abc', 'INR'), '\u2014');
assert.equal(f.formatMoneyMajor(5, 'rupees'), '\u2014');
// dates
assert.equal(f.epochMs(1700000000), 1700000000000, 'seconds');
assert.equal(f.epochMs(1700000000000), 1700000000000, 'milliseconds');
assert.equal(f.epochMs('1700000000'), 1700000000000);
assert.equal(f.epochMs('2023-11-14T22:13:20Z'), 1700000000000);
for (const v of [0, -1, NaN, '', null, undefined, 'nonsense', true, {}, new Date(NaN)]) assert.equal(f.epochMs(v), null, String(v));
assert.equal(f.formatDate(1700000000), '15 Nov 2023', 'rendered in Asia/Kolkata, not the machine zone');
assert.equal(f.formatDate(1700000000, { shortYear: true }), '15 Nov 23');
assert.equal(f.formatDateTime(1700000000), '15 Nov 2023, 03:43 am');
assert.equal(f.formatDate('2023-11-14T20:00:00Z'), '15 Nov 2023', 'late UTC evening is already the next day in India');
assert.equal(f.formatDate('2023-11-14T20:00:00Z', { timeZone: 'UTC' }), '14 Nov 2023');
assert.equal(f.formatDate(undefined), '\u2014');
assert.equal(f.formatDateTime('x', { unavailable: '' }), '');
assert.equal(f.isoTimestamp(1700000000), '2023-11-14T22:13:20.000Z');
assert.equal(f.isoTimestamp('bad'), '');

// the shared helpers are the ones in use, and the retired local copies stay gone
const read = p => readFileSync(p, 'utf8');
for (const file of ['src/components/workspace/commerce/Orders.tsx', 'src/components/workspace/customers/ConsentPanel.tsx', 'src/components/ws/customers/CustomerList.tsx', 'src/components/workspace/commerce/Catalog.tsx']) {
  const source = read(file);
  assert.match(source, /lib\/formatting'/, file + ' imports the shared formatter');
  assert.doesNotMatch(source, /toLocale(?:Date)?String\('en-IN'/, file + ' keeps no local locale formatting');
}
assert.doesNotMatch(read('src/components/workspace/commerce/Catalog.tsx'), /new Intl\.NumberFormat\('en-IN'/);
console.log('Display formatting: Indian numbering, currency precision, refusal of unknown currency and IST dates passed.');
