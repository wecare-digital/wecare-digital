import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createPacedRequestGate, retryAfterMs } from '../src/lib/public-blog-request-gate.ts';

const fixture = (options = {}) => {
  let time = 0;
  const gate = createPacedRequestGate({
    maxInFlight: 2, minIntervalMs: 250, now: () => time,
    sleep: async ms => { time += ms; }, ...options,
  });
  return { gate, now: () => time };
};

test('fast parallel work is FIFO and cannot exceed four starts per second per worker', async () => {
  const { gate, now } = fixture();
  const starts = [];
  await Promise.all(Array.from({ length: 40 }, (_, i) => gate.run(async () => {
    starts.push([i, now()]);
  })));
  assert.deepEqual(starts.map(([i]) => i), Array.from({ length: 40 }, (_, i) => i));
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i][1] - starts[i - 1][1] >= 250);
});

test('capacity remains bounded, queued work cannot be overtaken, rejection releases capacity', async () => {
  const { gate } = fixture();
  const started = [];
  const pending = [];
  const work = i => gate.run(() => new Promise((resolve, reject) => {
    started.push(i);
    pending[i] = { resolve, reject };
  }));
  const first = work(0), second = work(1), third = work(2);
  const rejected = assert.rejects(second, /fixture failure/);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1]);
  pending[0].resolve();
  const fourth = work(3);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2]);
  pending[1].reject(new Error('fixture failure'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [0, 1, 2, 3]);
  pending[2].resolve(); pending[3].resolve();
  await Promise.all([first, rejected, third, fourth]);
});

test('429 cooldown extends the next queued start and never shortens an existing pause', async () => {
  const { gate, now } = fixture();
  const starts = [];
  await Promise.all([
    gate.run(async () => {
      starts.push(now());
      gate.defer(1500);
      gate.defer(1000);
    }),
    gate.run(async () => { starts.push(now()); }),
    gate.run(async () => { starts.push(now()); }),
  ]);
  assert.deepEqual(starts, [0, 1500, 1750]);
});

test('cooldown extended during a timer is rechecked; late timers do not cause catch-up', async () => {
  let time = 0, waits = 0;
  const gate = createPacedRequestGate({
    maxInFlight: 2, minIntervalMs: 250, now: () => time,
    sleep: async ms => {
      time += ms;
      if (++waits === 1) gate.defer(1000);
      if (waits === 2) time += 1000;
    },
  });
  const starts = [];
  await Promise.all(Array.from({ length: 4 }, () => gate.run(async () => { starts.push(time); })));
  assert.deepEqual(starts, [0, 2250, 2500, 2750]);
});

test('Retry-After handles seconds, HTTP dates and absent or invalid values', () => {
  assert.equal(retryAfterMs('3', 0), 3000);
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:00:05 GMT', 1000), 4000);
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:00:00 GMT', 1000), 0);
  assert.equal(retryAfterMs(null), null);
  assert.equal(retryAfterMs(''), null);
  assert.equal(retryAfterMs('not a date'), null);
});

test('release wires every blog fetch attempt through pacing and preserves fail-closed semantics', () => {
  const config = readFileSync(new URL('../next.config.js', import.meta.url), 'utf8');
  const source = readFileSync(new URL('../src/lib/public-blog.ts', import.meta.url), 'utf8');
  assert.match(config, /experimental:\s*\{\s*cpus:\s*3\s*\}/);
  assert.match(source, /createPacedRequestGate\(\s*\{ maxInFlight: 2, minIntervalMs: 250 \}\s*\)/);
  assert.match(source, /return requestGate\.run\( async/);
  assert.match(source, /response\.status === 429/);
  assert.match(source, /requestGate\.defer\( Math\.max\( 1000, delay \) \)/);
  assert.match(source, /response\.status === 404 \) return \{ kind: 'absent' \}/);
  assert.match(source, /invalid public post response/);
  assert.match(source, /Failing the build on purpose/);
  assert.match(source, /MAX_THROTTLED_ATTEMPTS = 8/);
});
