import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyFlightError, describeFlightErrors, errorCode, groupFlightErrors } from '../src/components/flightErrors.ts';
const airlines = { AI: 'Air India', '6E': 'IndiGo' };
test('codes map to reasons', () => {
  assert.equal(errorCode('931 - No itinerary found'), '931');
  assert.equal(errorCode('-1 - Technical error'), '-1');
  assert.equal(classifyFlightError('931 - x'), 'window');
  for (const c of ['120', '866', '977']) assert.equal(classifyFlightError(c + ' - x'), 'no-route');
  for (const c of ['123', '126']) assert.equal(classifyFlightError(c + ' - x'), 'busy');
  for (const raw of ['920 - x', '987 - x', 'Unknown or unauthorized merchant', '', undefined]) assert.equal(classifyFlightError(raw), 'generic');
});
test('names fall back to the code; whole-search key is labelled', () => {
  const notes = describeFlightErrors({ AI: '931 - x', ZZ: '120 - x', '*': '126 - Rate limit', QQ: 'Unknown or unauthorized merchant' }, airlines);
  const by = Object.fromEntries(notes.map(n => [n.merchant, n.text]));
  assert.equal(by.AI, "Air India: outside this airline's booking window");
  assert.equal(by.ZZ, 'ZZ: no flights on this route');
  assert.equal(by['*'], 'All airlines: busy, retry later');
  assert.equal(by.QQ, 'No results from QQ');
});
test('grouping and empty input', () => {
  const groups = groupFlightErrors(describeFlightErrors({ AI: '120 - x', '6E': '866 - x', QQ: '99 - x' }, airlines));
  assert.deepEqual(groups.map(g => [g.reason, g.names]), [['no flights on this route', ['Air India', 'IndiGo']], ['no results', ['QQ']]]);
  assert.deepEqual(describeFlightErrors(undefined, undefined), []);
});
