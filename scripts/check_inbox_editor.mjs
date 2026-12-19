import assert from 'node:assert/strict';
import test from 'node:test';
import { formats, formatSelection, previewParts } from '../src/components/ws/inbox/messageFormat.ts';

for (const {name, mark, tag} of formats) {
  test(name + ' preserves selection, Unicode and line breaks and toggles off', () => {
    const text = 'Hi 👋\nHello!';
    const result = formatSelection(text, 6, 11, mark);
    assert.equal(result.text, 'Hi 👋\n' + mark + 'Hello' + mark + '!');
    assert.deepEqual(previewParts(result.text)[1], {tag, text: 'Hello'});
    assert.deepEqual(formatSelection(result.text, result.start, result.end, mark), {text, start: 6, end: 11});
    assert.deepEqual(formatSelection('', 0, 0, mark), {text: mark + mark, start: mark.length, end: mark.length});
  });
}
test('preview keeps markup as literal text and leaves unfinished formatting visible', () => {
  assert.deepEqual(previewParts('<img> *unfinished'), [{tag: 'span', text: '<img> *unfinished'}]);
});
