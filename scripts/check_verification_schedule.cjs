'use strict';
/**
 * Executes the payment verification schedule (src/lib/verificationSchedule.ts) under a fake clock.
 * Offline. No network, credentials or payment side effects.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '..');
const code = esbuild.transformSync(fs.readFileSync(path.join(ROOT, 'src/lib/verificationSchedule.ts'), 'utf8'),
  { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { createVerificationLoop, nextDelay, FIRST_DELAY_MS, MAX_DELAY_MS, SLOW_DELAY_MS, TOTAL_MS, ACTIVE_MS } = mod.exports;

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

function harness(readImpl, options = {}) {
  let clock = 0;
  let nextId = 1;
  let hidden = false;
  const timers = new Map();
  const log = [];
  const scheduled = [];
  const reads = { count: 0, concurrent: 0, maxConcurrent: 0 };
  const loop = createVerificationLoop({
    read: async signal => {
      reads.count += 1; reads.concurrent += 1; reads.maxConcurrent = Math.max(reads.maxConcurrent, reads.concurrent);
      log.push('read');
      try { return await readImpl(reads.count, signal); } finally { reads.concurrent -= 1; }
    },
    onWindowEnd: () => log.push('end'),
    now: () => clock,
    setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { at: clock + ms, fn }); scheduled.push(ms); return id; },
    clearTimer: id => { timers.delete(id); },
    isHidden: () => hidden,
    ...options,
  });
  const advance = async ms => {
    const target = clock + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      clock = Math.max(clock, due[1].at);
      due[1].fn();
      await flush();
    }
    clock = target;
    await flush();
  };
  return { loop, advance, log, reads, scheduled, timers, setHidden: v => { hidden = v; }, get clock() { return clock; } };
}

(async () => {
  // 1. Backoff: 1.5s growing by 1.6x, capped at 10s, never negative.
  {
    assert.equal(FIRST_DELAY_MS, 1500);
    assert.equal(nextDelay(1500, false), 2400);
    assert.equal(nextDelay(9000, false), MAX_DELAY_MS);
    assert.equal(nextDelay(MAX_DELAY_MS, true), SLOW_DELAY_MS);
    const h = harness(async () => false);
    h.loop.start(); await flush();
    await advance10(h, 60000);
    assert.deepEqual(h.scheduled.slice(0, 6), [1500, 2400, 3840, 6144, 9830, 10000], 'exponential backoff then cap');
    h.loop.stop();
  }
  async function advance10(h, ms) { await h.advance(ms); }

  // 2. Single flight: a wake while a read is outstanding never starts a second read.
  {
    let release;
    const h = harness(() => new Promise(resolve => { release = () => resolve(false); }));
    h.loop.start(); await flush();
    h.loop.wake(); h.loop.wake(); h.loop.wake(); await flush();
    assert.equal(h.reads.count, 1);
    release(); await flush();
    assert.equal(h.reads.maxConcurrent, 1);
    h.loop.stop();
  }

  // 3. A done read stops scheduling.
  {
    const h = harness(async () => true);
    h.loop.start(); await flush();
    await h.advance(TOTAL_MS);
    assert.equal(h.reads.count, 1);
    assert.equal(h.timers.size, 0);
  }

  // 4. Scheduled reads stop at totalMs, but every wake-up after it performs exactly one read.
  {
    const h = harness(async () => false);
    h.loop.start(); await flush();
    await h.advance(TOTAL_MS + 60000);
    const settled = h.reads.count;
    assert.equal(h.timers.size, 0, 'nothing is scheduled once totalMs has passed');
    await h.advance(120000);
    assert.equal(h.reads.count, settled, 'no scheduled reads after totalMs');
    h.loop.wake(); await flush();
    assert.equal(h.reads.count, settled + 1, 'focus/visibility/online after totalMs does one read');
    assert.equal(h.timers.size, 0, 'a wake after totalMs does not restart polling');
    h.loop.wake(); await flush();
    assert.equal(h.reads.count, settled + 2, 'each later wake does one more read');
    h.loop.stop();
  }

  // 5. onWindowEnd fires once, only after a completed read, never before the first read after a long hide.
  {
    const h = harness(async () => false);
    h.setHidden(true);
    h.loop.start(); await flush();
    await h.advance(ACTIVE_MS + 30000);
    assert.equal(h.reads.count, 0, 'no reads while hidden');
    assert.deepEqual(h.log, [], 'no window end while hidden');
    h.setHidden(false);
    h.loop.wake(); await flush();
    assert.deepEqual(h.log.slice(0, 2), ['read', 'end'], 'read first, then the window end');
    await h.advance(120000);
    assert.equal(h.log.filter(entry => entry === 'end').length, 1, 'window end fires once');
    h.loop.stop();
  }

  // 6. A read that confirms the payment on return never flashes the pending window.
  {
    const h = harness(async () => true);
    h.setHidden(true);
    h.loop.start(); await flush();
    await h.advance(ACTIVE_MS + 30000);
    h.setHidden(false);
    h.loop.wake(); await flush();
    assert.deepEqual(h.log, ['read'], 'confirmed on the first read: no window end');
  }

  // 7. A thrown read is not an outcome: it neither ends the window nor stops the schedule.
  {
    const h = harness(async n => { if (n < 3) throw new Error('offline'); return false; });
    h.loop.start(); await flush();
    await h.advance(ACTIVE_MS + 5000);
    assert.ok(h.reads.count >= 3, 'reading continues after failures');
    assert.equal(h.log.indexOf('end') > h.log.lastIndexOf('read', 2), true);
    h.loop.stop();
  }

  // 8. stop() aborts the in-flight read and clears the timer.
  {
    let aborted = false;
    const h = harness((n, signal) => new Promise(resolve => { signal.addEventListener('abort', () => { aborted = true; resolve(true); }); }));
    h.loop.start(); await flush();
    h.loop.stop(); await flush();
    assert.equal(aborted, true);
    h.loop.wake(); await flush();
    assert.equal(h.reads.count, 1, 'a stopped loop never reads again');
  }
  console.log('verification schedule behaviour passed');
})().catch(error => { console.error(error); process.exit(1); });
