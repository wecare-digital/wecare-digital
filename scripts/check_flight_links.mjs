import assert from 'node:assert/strict';
import { parseSearchToken as parse, datesStillValid } from '../src/components/flight/link.ts';

const token = 'r~lcy-DEL-20280229_DEL-lcy-20280301~1.0.0.0~E';
const search = parse(token);
assert.deepEqual(search.legs, [{ from: 'LCY+', to: 'DEL', date: '2028-02-29' }]);
assert.equal(search.returnDate, '2028-03-01');
assert.equal(datesStillValid(search, '2028-02-29'), true);
assert.equal(datesStillValid(search, '2028-03-01'), false);
for (const [part, replacement] of [
  ['r~', 'constructor~'], ['~E', '~__proto__'], ['lcy', 'LcY'], ['DEL', 'DE1'],
  ['20280229', '20270229'], ['20280301', '20280228'], ['_DEL', '_BOM'],
]) assert.equal(parse(token.replace(part, replacement)), null, replacement);
