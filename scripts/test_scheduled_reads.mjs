/** Provider-free checks for cancellation, cleanup and selection changes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scheduleRequest } from '../src/lib/scheduleRequest.ts';
import { useInputsChanged } from '../src/lib/useInputsChanged.ts';
import { useHydrated } from '../src/lib/useHydrated.ts';

test('an unmounted or superseded read never starts', async () => {
  const seen = [];
  const old = scheduleRequest(() => { seen.push('old'); });
  old();
  const current = scheduleRequest(() => {
    seen.push('new');
    return () => { seen.push('closed'); };
  });
  assert.deepEqual(seen, []);
  await Promise.resolve();
  current();
  current();
  assert.deepEqual(seen, ['new', 'closed']);
});

test('synchronous unmount during setup releases resources exactly once', async () => {
  let releases = 0;
  const cancel = scheduleRequest(() => {
    cancel();
    return () => { releases++; };
  });
  await Promise.resolve();
  cancel();
  assert.equal(releases, 1);
});

test('a changed customer clears selection before rendering children', () => {
  const seen = [];
  function Child({id, selection}) {
    seen.push([id, selection]);
    return null;
  }
  function Picker() {
    const [id, setId] = useState('A');
    const [selection, setSelection] = useState('A-invoice');
    const changed = useInputsChanged(id, 1);
    if (id === 'A') setId('B');
    if (changed) setSelection(null);
    return createElement(Child, {id, selection});
  }
  renderToStaticMarkup(createElement(Picker));
  assert.deepEqual(seen, [['B', null]]);
});

test('portals stay out of the server render', () => {
  function Portal() { return useHydrated() ? 'mounted' : 'server'; }
  assert.equal(renderToStaticMarkup(createElement(Portal)), 'server');
});
