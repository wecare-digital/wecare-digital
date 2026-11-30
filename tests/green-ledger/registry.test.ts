// Registry checks: bundle integrity, SYN- guard, use-time checks 1 to 7, historical validity.
// Entries are SYNTHETIC (tests/fixtures/green-ledger/synthetic/syn-registry.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTION_BUNDLE } from '../../src/lib/greenLedger/registry/productionBundle.ts';
import { bundleHashOf, checkBundle, resolveFactor } from '../../src/lib/greenLedger/registry/loader.ts';
import type { UseRequest } from '../../src/lib/greenLedger/registry/types.ts';
import { loadSynRegistry } from './helpers.ts';

const REQ: UseRequest = {
  activity_type: 'electricity',
  activity_unit: 'kWh',
  period_start: '2024-01-01',
  period_end: '2024-12-31',
  geography: 'ZZ',
  method_id: 'SYN-METHOD',
  method_version: '1',
  gwp_basis: 'SYN-GWP',
};
const ALLOW = { allowSynthetic: true };

const codeFor = (override: Record<string, unknown>, req: Partial<UseRequest> = {}) => {
  const r = resolveFactor(loadSynRegistry([override]), { ...REQ, ...req }, ALLOW);
  return r.ok ? 'OK' : r.code;
};

test('production bundle ships with zero factors and no SYN- entry, and its hash matches', () => {
  assert.equal(PRODUCTION_BUNDLE.entries.length, 0);
  assert.deepEqual(checkBundle(PRODUCTION_BUNDLE, 'production'), []);
  assert.equal(PRODUCTION_BUNDLE.bundleHash, bundleHashOf(PRODUCTION_BUNDLE));
  assert.ok(!PRODUCTION_BUNDLE.entries.some((e) => e.id.startsWith('SYN-') || e.synthetic === true));
});

test('bundle check fails if any SYN- entry is in a production bundle', () => {
  const syn = loadSynRegistry();
  const problems = checkBundle(syn, 'production');
  assert.ok(problems.some((p) => p.code === 'SYNTHETIC_IN_PRODUCTION'));
  assert.deepEqual(checkBundle(syn, 'test'), []);
  // A synthetic flag without the prefix is caught too, and so is the prefix without the flag.
  assert.ok(checkBundle(loadSynRegistry([{ id: 'F-1', synthetic: true }]), 'production').some((p) => p.code === 'SYNTHETIC_IN_PRODUCTION'));
  assert.ok(checkBundle(loadSynRegistry([{ synthetic: false }]), 'production').some((p) => p.code === 'SYNTHETIC_IN_PRODUCTION'));
});

test('bundle hash mismatch, duplicate and invalid entries are reported', () => {
  const syn = loadSynRegistry();
  assert.ok(checkBundle({ ...syn, bundleHash: '0'.repeat(64) }, 'test').some((p) => p.code === 'BUNDLE_HASH_MISMATCH'));
  const dup = { ...syn, entries: [syn.entries[0], syn.entries[0]] };
  dup.bundleHash = bundleHashOf(dup);
  assert.ok(checkBundle(dup, 'test').some((p) => p.code === 'DUPLICATE_ENTRY'));
  const bad = loadSynRegistry([{ factor_value: '1e3', valid_from: '2020-13-01', licence: '' }]);
  const codes = checkBundle(bad, 'test').filter((p) => p.code === 'ENTRY_INVALID').map((p) => p.message);
  assert.ok(codes.some((m) => m.includes('factor_value')));
  assert.ok(codes.some((m) => m.includes('valid_from')));
  assert.ok(codes.some((m) => m.includes('licence')));
});

test('a synthetic entry is refused unless the test option is set', () => {
  const r = resolveFactor(loadSynRegistry(), REQ);
  assert.ok(!r.ok && r.code === 'SYNTHETIC_NOT_ALLOWED');
});

test('an ACTIVE in-window entry with matching unit, geography, method and GWP resolves', () => {
  assert.equal(codeFor({}), 'OK');
});

test('no entry for the activity gives NO_AUTHORISED_FACTOR (no nearest fallback)', () => {
  const r = resolveFactor(loadSynRegistry(), { ...REQ, activity_type: 'diesel' }, ALLOW);
  assert.ok(!r.ok && r.code === 'NO_AUTHORISED_FACTOR');
});

test('check 1: UNVERIFIED, BLOCKED_LICENSE and plain SUPERSEDED are NOT_ACTIVE', () => {
  assert.equal(codeFor({ status: 'UNVERIFIED' }), 'NOT_ACTIVE');
  assert.equal(codeFor({ status: 'BLOCKED_LICENSE' }), 'NOT_ACTIVE');
  assert.equal(codeFor({ status: 'SUPERSEDED', superseded_by: 'SYN-F-NEW' }), 'NOT_ACTIVE');
});

test('check 1: SUPERSEDED is usable when a report is pinned to it, for its own window', () => {
  const sup = { status: 'SUPERSEDED', superseded_by: 'SYN-F-NEW' };
  assert.equal(codeFor(sup, { pinned: { id: 'SYN-F-ACTIVE', version: '1' } }), 'OK');
  assert.equal(codeFor(sup, { pinned: { id: 'SYN-F-ACTIVE', version: '2' } }), 'NOT_ACTIVE');
  assert.equal(codeFor(sup, { pinned: { id: 'SYN-F-ACTIVE', version: '1' }, period_start: '2035-01-01', period_end: '2035-12-31' }), 'FACTOR_EXPIRED');
});

test('check 1: DEPRECATED is usable with a warning', () => {
  const r = resolveFactor(loadSynRegistry([{ status: 'DEPRECATED' }]), REQ, ALLOW);
  assert.ok(r.ok && r.warnings.length === 1 && r.warnings[0].includes('DEPRECATED'));
});

test('check 1: RESTRICTED is usable only when the licence flags allow the use', () => {
  assert.equal(codeFor({ status: 'RESTRICTED', commercial_use_allowed: 'no' }), 'NOT_ACTIVE');
  assert.equal(codeFor({ status: 'RESTRICTED' }), 'OK');
  assert.equal(codeFor({ status: 'RESTRICTED', commercial_use_allowed: 'no' }, { use: { commercial: false } }), 'OK');
});

test('check 2: expired and not-yet-valid entries give FACTOR_EXPIRED', () => {
  assert.equal(codeFor({ valid_to: '2023-12-31' }), 'FACTOR_EXPIRED');
  assert.equal(codeFor({ valid_from: '2025-01-01' }), 'FACTOR_EXPIRED');
  assert.equal(codeFor({ valid_to: '2024-06-30' }), 'FACTOR_EXPIRED'); // period ends after the window
});

test('check 2: open-ended valid_to is accepted', () => {
  assert.equal(codeFor({ valid_to: null }), 'OK');
});

test('historical factor stays valid for its own period although it is long past today', () => {
  // Window 2020 to 2021. Today is later than both. A 2021 activity period is accepted, a 2024 one is not.
  const past = { valid_from: '2020-01-01', valid_to: '2021-12-31' };
  assert.equal(codeFor(past, { period_start: '2021-01-01', period_end: '2021-12-31' }), 'OK');
  assert.equal(codeFor(past, { period_start: '2020-01-01', period_end: '2020-06-30' }), 'OK');
  assert.equal(codeFor(past), 'FACTOR_EXPIRED');
});

test('a future-dated period uses the same rule, not the system clock', () => {
  const future = { valid_from: '2090-01-01', valid_to: '2090-12-31' };
  assert.equal(codeFor(future, { period_start: '2090-03-01', period_end: '2090-03-31' }), 'OK');
});

test('newer version does not invalidate an older one for its own period', () => {
  const syn = loadSynRegistry();
  const older = { ...syn.entries[0], version: '1', valid_from: '2020-01-01', valid_to: '2021-12-31' };
  const newer = { ...syn.entries[0], version: '2', valid_from: '2022-01-01', valid_to: '2030-12-31', factor_value: '3' };
  const bundle = { ...syn, entries: [older, newer] };
  const r2021 = resolveFactor(bundle, { ...REQ, period_start: '2021-01-01', period_end: '2021-12-31' }, ALLOW);
  assert.ok(r2021.ok && r2021.entry.version === '1');
  const r2024 = resolveFactor(bundle, REQ, ALLOW);
  assert.ok(r2024.ok && r2024.entry.version === '2');
});

test('two entries passing every check is FACTOR_AMBIGUOUS', () => {
  const syn = loadSynRegistry();
  const bundle = { ...syn, entries: [syn.entries[0], { ...syn.entries[0], version: '2' }] };
  const r = resolveFactor(bundle, REQ, ALLOW);
  assert.ok(!r.ok && r.code === 'FACTOR_AMBIGUOUS');
});

test('check 3: unknown and restricted licence flags', () => {
  assert.equal(codeFor({ commercial_use_allowed: 'unknown' }), 'FACTOR_LICENCE_UNKNOWN');
  assert.equal(codeFor({ derivative_use_allowed: 'unknown' }), 'FACTOR_LICENCE_UNKNOWN');
  assert.equal(codeFor({ redistribution_allowed: 'unknown' }), 'FACTOR_LICENCE_UNKNOWN');
  assert.equal(codeFor({ commercial_use_allowed: 'no' }), 'FACTOR_LICENCE_RESTRICTED');
  assert.equal(codeFor({ redistribution_allowed: 'no', derivative_use_allowed: 'unknown' }), 'FACTOR_LICENCE_RESTRICTED');
  assert.equal(codeFor({ commercial_use_allowed: 'unknown' }, { use: { commercial: false } }), 'OK');
});

test('check 4: wrong unit is UNIT_INCOMPATIBLE; kWh and MWh convert through the registry', () => {
  assert.equal(codeFor({ unit_in: 'litre' }), 'UNIT_INCOMPATIBLE');
  assert.equal(codeFor({ unit_in: 'MWh' }), 'OK');
  assert.equal(codeFor({}, { activity_unit: 'litre' }), 'UNIT_INCOMPATIBLE');
  assert.equal(codeFor({ unit_in: 'GJ' }), 'UNIT_INCOMPATIBLE');
});

test('check 5: geography must match or be declared as contained', () => {
  assert.equal(codeFor({ geography: 'YY' }), 'GEOGRAPHY_MISMATCH');
  assert.equal(codeFor({ geography: 'YY', geography_contains: ['ZZ'] }), 'OK');
  assert.equal(codeFor({ geography: 'YY', geography_contains: ['XX'] }), 'GEOGRAPHY_MISMATCH');
});

test('check 6: method id and version', () => {
  assert.equal(codeFor({ calculation_method: 'SYN-OTHER' }), 'METHOD_MISMATCH');
  assert.equal(codeFor({ calculation_method_version: '2' }), 'METHOD_MISMATCH');
});

test('check 7: GWP basis', () => {
  assert.equal(codeFor({ gwp_basis: 'SYN-GWP-OTHER' }), 'GWP_MISMATCH');
});

test('invalid activity period', () => {
  assert.equal(codeFor({}, { period_start: '2024-02-30' }), 'INVALID_PERIOD');
  assert.equal(codeFor({}, { period_start: '2024-12-31', period_end: '2024-01-01' }), 'INVALID_PERIOD');
});
