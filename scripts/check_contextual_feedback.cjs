/**
 * Offline behaviour checks for the contextual feedback hooks. No jest or DOM is
 * available, so the real TypeScript hooks are transpiled with esbuild and run
 * against a minimal synchronous React hook runtime with manual timers.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Minimal hook runtime
function createRuntime() {
  const slots = []; let idx = 0; let cleanups = []; let pending = [];
  let unmounted = false; let render = () => {};
  const react = {
    useState(init) {
      const i = idx++;
      if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init;
      return [slots[i], (v) => { if (unmounted) return; slots[i] = typeof v === 'function' ? v(slots[i]) : v; render(); }];
    },
    useRef(init) { const i = idx++; if (!(i in slots)) slots[i] = { current: init }; return slots[i]; },
    useMemo(fn, deps) { return memo(fn, deps); },
    useCallback(fn, deps) { return memo(() => fn, deps); },
    useEffect(fn, deps) {
      const i = idx++; const prev = slots[i];
      if (!prev || !deps || deps.some((d, k) => d !== prev.deps[k])) {
        slots[i] = { deps };
        pending.push(() => { if (prev && prev.cleanup) prev.cleanup(); const c = fn(); slots[i].cleanup = c; });
      }
    },
  };
  react.createElement = (t, p) => ({ t, p });
  react.default = react;
  function memo(fn, deps) {
    const i = idx++; const prev = slots[i];
    if (prev && deps && deps.every((d, k) => d === prev.deps[k])) return prev.value;
    slots[i] = { deps, value: fn() }; return slots[i].value;
  }
  function mount(hook) {
    const out = { current: null };
    render = () => { idx = 0; out.current = hook(); const effects = pending; pending = []; effects.forEach((e) => e()); };
    render();
    out.unmount = () => { unmounted = true; slots.forEach((s) => s && s.cleanup && s.cleanup()); };
    return out;
  }
  return { react, mount };
}

// Manual timers
function createClock() {
  let now = 0; let seq = 0; const timers = new Map();
  return {
    setTimeout(fn, ms) { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout(id) { timers.delete(id); },
    advance(ms) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
    },
  };
}

function load(file, rt, clock, extra = {}) {
  const code = esbuild.transformSync(read(file), { loader: file.endsWith('x') ? 'tsx' : 'ts', format: 'cjs', jsx: 'transform' }).code;
  const mod = { exports: {} };
  const req = (n) => {
    if (n === 'react') return rt.react;
    if (extra[n]) return extra[n];
    if (n === '../lib/publicActionNotices') return load('src/lib/publicActionNotices.ts', rt, clock);
    if (n === '../lib/actionOutcome') return load('src/lib/actionOutcome.ts', rt, clock);
    throw new Error('Unexpected import ' + n + ' in ' + file);
  };
  vm.runInNewContext(code, { module: mod, exports: mod.exports, require: req, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, navigator: extra.navigator, Object, Promise, Error }, { filename: file });
  return mod.exports;
}
const flush = () => new Promise((r) => setImmediate(r));
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

(async () => {
  // useContextualFeedback
  {
    const rt = createRuntime(); const clock = createClock();
    const { useContextualFeedback } = load('src/hooks/useContextualFeedback.ts', rt, clock);
    const h = rt.mount(() => useContextualFeedback());
    assert.equal(h.current.status, 'idle');
    assert.equal(await h.current.run(async () => {}), true);
    assert.equal(h.current.status, 'success');
    clock.advance(3999); assert.equal(h.current.status, 'success');
    clock.advance(1); assert.equal(h.current.status, 'idle', 'success reverts after 4s');

    // timer reset: a new success restarts the countdown
    await h.current.run(async () => {}); clock.advance(3000);
    await h.current.run(async () => {}); clock.advance(3000);
    assert.equal(h.current.status, 'success', 'second run restarts the revert timer');
    clock.advance(1000); assert.equal(h.current.status, 'idle');

    // errors persist without errorResetMs
    assert.equal(await h.current.run(async () => { throw new Error('x'); }), false);
    clock.advance(60000); assert.equal(h.current.status, 'error');

    // stale result after a newer run is ignored
    const slow = deferred();
    const first = h.current.run(() => slow.promise.then(() => false));
    await h.current.run(async () => {});
    slow.resolve(); await first;
    assert.equal(h.current.status, 'success', 'stale failure must not overwrite a newer success');

    // stale result after unmount is ignored (no state write)
    const late = deferred();
    const pendingRun = h.current.run(() => late.promise);
    h.unmount(); late.resolve(); await pendingRun; await flush();
  }
  {
    const rt = createRuntime(); const clock = createClock();
    const { useContextualFeedback } = load('src/hooks/useContextualFeedback.ts', rt, clock);
    const h = rt.mount(() => useContextualFeedback({ errorResetMs: 4000 }));
    await h.current.run(async () => false);
    assert.equal(h.current.status, 'error');
    clock.advance(4000); assert.equal(h.current.status, 'idle', 'error reverts when errorResetMs is set');
  }

  // Shared 'unknown outcome' model: an uncertain write blocks resubmission until reconciled.
  {
    const rt = createRuntime(); const clock = createClock();
    const { useContextualFeedback } = load('src/hooks/useContextualFeedback.ts', rt, clock);
    const h = rt.mount(() => useContextualFeedback({ errorResetMs: 10 }));
    let sends = 0;
    const uncertain = { ok: false, failure: { kind: 'timeout', outcomeUnknown: true, retryable: false } };
    assert.equal(await h.current.run(async () => { sends++; return uncertain; }), false);
    assert.equal(h.current.status, 'unknown'); assert.equal(h.current.reconciliationRequired, true);
    clock.advance(60000); assert.equal(h.current.status, 'unknown', 'unknown never auto-clears');
    assert.equal(await h.current.run(async () => { sends++; return true; }), false);
    assert.equal(sends, 1, 'a second submission must not run while the outcome is unknown');
    h.current.reset(); assert.equal(h.current.status, 'unknown', 'reset must not dismiss an unconfirmed outcome');
    assert.equal(await h.current.reconcile(async () => 'unknown'), false);
    assert.equal(h.current.status, 'unknown');
    assert.equal(await h.current.reconcile(async () => 'not-applied'), true);
    assert.equal(h.current.status, 'idle');
    assert.equal(await h.current.run(async () => { sends++; return true; }), true); assert.equal(sends, 2);
    // A thrown explicit uncertain outcome is also unknown; a plain throw is an error.
    await h.current.run(async () => { throw { outcomeUnknown: true }; });
    assert.equal(h.current.status, 'unknown');
    await h.current.reconcile(async () => 'applied');
    await h.current.run(async () => { throw new Error('x'); });
    assert.equal(h.current.status, 'error');
  }
  {
    const rt = createRuntime(); const clock = createClock();
    const action = load('src/hooks/useActionStatus.ts', rt, clock);
    const outcome = load('src/lib/actionOutcome.ts', rt, clock);
    const h = rt.mount(() => action.useActionStatus());
    for (const [result, expected] of [[true, 'done'], [undefined, 'done'], [false, 'failed'], [{ ok: false, failure: { outcomeUnknown: true } }, 'unknown']]) {
      assert.equal(outcome.classifyActionResult(result), expected === 'done' ? 'done' : expected);
    }
    await h.current.execute(async () => ({ ok: false, failure: { outcomeUnknown: true } }));
    assert.equal(h.current.status, 'unknown');
    await assert.rejects(h.current.execute(async () => { throw { outcomeUnknown: true }; }));
    assert.equal(h.current.status, 'unknown');
    assert.equal(outcome.classifyActionError(new Error('x')), 'failed');
  }
  // Shared operation result semantics and retry callback identity.
  {
    const rt = createRuntime(); const clock = createClock();
    const action = load('src/hooks/useActionStatus.ts', rt, clock);
    const h = rt.mount(() => action.useActionStatus());
    for (const rejected of [false, {ok:false}]) {
      assert.equal(await h.current.execute(async () => rejected), rejected);
      assert.equal(h.current.status, 'failed');
      clock.advance(60000); assert.equal(h.current.status, 'failed');
    }
    await h.current.execute(async () => ({ok:true}));
    assert.equal(h.current.status, 'done');
    clock.advance(2500); assert.equal(h.current.status, 'idle');
  }
  {
    const rt = createRuntime(); const clock = createClock();
    const action = load('src/hooks/useActionStatus.ts', rt, clock);
    const {useAsyncAction} = load('src/hooks/useAsyncAction.ts', rt, clock, {'./useActionStatus':action});
    let current = 'first'; const seen = [];
    const h = rt.mount(() => {
      const submitted = current;
      return useAsyncAction(async () => { seen.push(submitted); return false; });
    });
    await h.current.run();
    current = 'second';
    // A state update rerenders the hook with a new draft.
    await h.current.retry();
    assert.deepEqual(seen, ['first','first']);
    await h.current.run();
    assert.deepEqual(seen, ['first','first','second']);
    h.current.reset();
    await h.current.retry();
    assert.equal(seen.length, 3);
  }

  // Structured uncertain and non-retryable outcomes never repeat the callback.
  for (const failure of [{outcomeUnknown:true,retryable:true},{retryable:false}]) {
    const rt=createRuntime(),clock=createClock();
    const action=load('src/hooks/useActionStatus.ts',rt,clock);
    const {useAsyncAction}=load('src/hooks/useAsyncAction.ts',rt,clock,{'./useActionStatus':action});
    let calls=0;
    const h=rt.mount(()=>useAsyncAction(async()=>{calls++;return {ok:false,failure};}));
    await h.current.run();assert.equal(h.current.status,failure.outcomeUnknown?'unknown':'failed');
    await h.current.retry();assert.equal(calls,1,'Refused or uncertain action is not retried');
    if (failure.outcomeUnknown) {
      h.current.reset();await h.current.run();assert.equal(calls,1);assert.equal(h.current.status,'unknown');
      assert.equal(await h.current.reconcile(async()=> 'unknown'),false);
      assert.equal(await h.current.reconcile(async()=> {throw Error('unavailable');}),false);
      assert.equal(h.current.reconciliationRequired,true);
      assert.equal(await h.current.reconcile(async()=> 'not-applied'),true);
      assert.equal(calls,1,'Reconciliation never replays a write');assert.equal(h.current.status,'idle');
    }
  }

  // Shared mutation wrapper claims synchronously; a reset is not cancellation.
  {
    const rt=createRuntime(),clock=createClock();
    const action=load('src/hooks/useActionStatus.ts',rt,clock);
    const {useAsyncAction}=load('src/hooks/useAsyncAction.ts',rt,clock,{'./useActionStatus':action});
    const gate=deferred();let calls=0;
    const h=rt.mount(()=>useAsyncAction(async()=>{calls++;await gate.promise;return {ok:true};}));
    const first=h.current.run();
    assert.equal(h.current.status,'processing');
    assert.equal(await h.current.run(),undefined);
    h.current.reset();assert.equal(h.current.status,'processing');
    assert.equal(await h.current.retry(),undefined);assert.equal(calls,1);
    gate.resolve();await first;
    assert.equal(h.current.status,'done');await h.current.retry();assert.equal(calls,1,'Confirmed success cannot be retried');
    h.current.reset();await h.current.run();assert.equal(calls,2,'A deliberate new submission is still allowed');
  }

  // useActionCopy: success and failure are scoped to the copied value and revert
  {
    const rt = createRuntime(); const clock = createClock();
    const fb = load('src/hooks/useContextualFeedback.ts', rt, clock);
    let fail = false;
    const navigator = { clipboard: { writeText: async () => { if (fail) throw new Error('denied'); } } };
    const { useActionCopy } = load('src/hooks/useActionCopy.ts', rt, clock, { './useContextualFeedback': fb, navigator });
    const h = rt.mount(() => useActionCopy());
    await h.current('A');
    assert.ok(h.current.isCopied('A') && !h.current.isCopied('B'), 'Copied is scoped to the value');
    fail = true;
    await h.current('B');
    assert.ok(h.current.isFailed('B'), 'failed value reports failure');
    assert.ok(!h.current.isFailed('A') && !h.current.isCopied('A'), 'other controls are unaffected by a failure');
    clock.advance(4000);
    assert.ok(!h.current.isFailed('B'), 'failure label reverts');
  }

  // useInlineNotice: replacement, persistence of errors, auto-clear of success
  {
    const rt = createRuntime(); const clock = createClock();
    const fb = load('src/hooks/useContextualFeedback.ts', rt, clock);
    const publicText = load('src/lib/publicActionNotices.ts', rt, clock);
    const normalization = load('src/lib/actionNotificationText.ts', rt, clock, {'./publicActionNotices':publicText});
    const { useInlineNotice } = load('src/hooks/useInlineNotice.tsx', rt, clock, {
      '../lib/actionNotificationText': normalization,
      '../components/ui/ContextualFeedback': { ContextualFeedback: 'CF' },
      './useContextualFeedback': fb,
    });
    const h = rt.mount(() => useInlineNotice());
    assert.equal(h.current.feedback, null);
    h.current.toast.error('Boom');
    assert.equal(h.current.feedback.p.title, 'Boom');
    clock.advance(60000); assert.ok(h.current.feedback, 'errors persist');
    h.current.toast.success('Done');
    assert.equal(h.current.feedback.p.title, 'Done', 'a later notice replaces the earlier one');
    clock.advance(4000); assert.equal(h.current.feedback, null, 'success auto-clears');
    h.current.toast.success('   '); assert.equal(h.current.feedback, null, 'blank successes are suppressed');
    h.current.toast.error('Bearer abcdefghijklmnop'); assert.equal(h.current.feedback.p.title, publicText.publicActionText('failure'));
    h.current.toast.success('undefined'); assert.equal(h.current.feedback.p.title, publicText.publicActionText('failure'), 'invalid success does not hide error');
  }

  // Source contracts for accessibility and the payment alert
  const journey = read('src/components/orders/SubmitRequestJourney.tsx');
  assert.match(journey, /gatewayFailed && <p ref=\{ gatewayAlertRef \} className="sr-journey-alert" role="alert"/, 'Payment failure is a persistent alert');
  assert.match(journey, /gatewayAlertRef\.current\.scrollIntoView/, 'Payment alert scrolls into view');
  assert.equal((journey.match(/setGatewayFailed\( false \)/g) || []).length >= 2, true, 'Payment alert clears on retry and confirmed payment');
  for (const f of ['src/components/ContactCardBubble.tsx', 'src/components/workspace/commerce/Orders.tsx', 'src/components/workspace/whatsapp/calling.tsx', 'src/components/wa/copy.tsx']) {
    const src = read(f);
    assert.match(src, /<CopyAnnouncer/, 'Fixed aria-label copy buttons need a sibling live region: ' + f);
    assert.doesNotMatch(src, /aria-live="polite"\s*\n?\s*(?:aria-label|title)=\{? ?[`"]Copy/, 'No aria-live on fixed aria-label buttons: ' + f);
  }
  assert.doesNotMatch(read('src/components/workspace/commerce/Orders.tsx'), /\? 'Copy failed' : display/, 'Order ID stays visible after a failed copy');
  assert.match(read('src/hooks/useCustomerMenuQuickSend.ts'), /setNotice\( customerMenuNotice\( 'accepted' \)\.message \)/, 'Confirmed send must be announced in the existing in-flow region');

  // The floating-toast adapters are retired: nothing in src may reference them.
  for (const gone of ['src/contexts/ToastContext.tsx', 'src/components/public/PublicToastProvider.tsx']) {
    assert.equal(fs.existsSync(path.join(ROOT, gone)), false, 'Retired toast adapter must stay deleted: ' + gone);
  }
  const retired = /useToastContext|useOptionalToastContext|usePublicToast|useOptionalPublicToast|PublicToastProvider|ToastProvider|contexts\/ToastContext/;
  const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = dir + '/' + e.name;
    return e.isDirectory() ? walk(rel) : /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(e.name) ? [rel] : [];
  });
  const offenders = walk('src').filter((f) => retired.test(read(f)));
  assert.deepEqual(offenders, [], 'Retired toast adapter referenced in: ' + offenders.join(', '));

  console.log('Contextual feedback checks passed.');
})().catch((e) => { console.error(e); process.exit(1); });
