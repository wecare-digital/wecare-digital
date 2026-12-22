'use strict';
/** Offline checks for the shared API client: deadline, cancellation, retries, errors, caches. */
const assert = require('node:assert/strict'), fs = require('node:fs'), esbuild = require('esbuild');
const read = p => fs.readFileSync(p, 'utf8');
function load(path, requires, fetchImpl) {
  const code = esbuild.transformSync(read(path), { loader: 'ts', format: 'cjs' }).code, mod = { exports: {} };
  new Function('require', 'module', 'exports', 'fetch', code)(name => {
    if (Object.prototype.hasOwnProperty.call(requires, name)) return requires[name];
    throw Error('Unexpected import ' + name);
  }, mod, mod.exports, fetchImpl);
  return mod.exports;
}
const cache = load('src/lib/scopedReadCache.ts', {});
let fetches = 0, auths = 0, behaviour, authBehaviour = 'ok';
const BASE = 'https://fixture.invalid/api';
const logs = [], out = console.log, err = console.error;
for (const level of ['error', 'debug', 'warn', 'log']) console[level] = (...a) => logs.push(a.map(String).join(' '));
const reqs = {
  '../config/constants': { API_BASE: BASE, RETRY_CONFIG: { maxRetries: 5, baseDelayMs: 1, maxDelayMs: 2 } },
  '../lib/amplifyConfig': {}, '../lib/scopedReadCache': cache,
  'aws-amplify/auth': { fetchAuthSession: async ({ forceRefresh } = {}) => {
    auths++;
    if (authBehaviour === 'stall') return new Promise(() => {});
    return { tokens: { accessToken: { toString: () => forceRefresh ? 'fixture-fresh-token' : 'fixture-token' } } };
  } },
};
const api = load('src/api/core.ts', reqs, (url, init) => { fetches++; return behaviour(url, init); });
const abortable = init => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
const status = code => new Response(JSON.stringify({ message: 'secret\nraw detail' }), { status: code });
const reset = () => { fetches = 0; auths = 0; authBehaviour = 'ok'; logs.length = 0; };
const U = BASE + '/contacts';
(async () => {
  // Shared browser fallback: timeout aborts the actual request, cancellation stops an ignored signal.
  const { withBrowserDeadline } = load('src/lib/browserDeadline.ts', {});
  let requestSignal;
  await assert.rejects(withBrowserDeadline(signal => { requestSignal = signal; return new Promise(() => {}); }, 10), /timed out/);
  assert.equal(requestSignal.aborted, true);
  const parent = new AbortController();
  const pending = withBrowserDeadline(signal => { requestSignal = signal; return new Promise(() => {}); }, 5000, parent.signal);
  parent.abort(); await assert.rejects(pending, /cancelled/); assert.equal(requestSignal.aborted, true);
  const controllerType = global.AbortController;
  try { global.AbortController = undefined; await assert.rejects(withBrowserDeadline(() => new Promise(() => {}), 10), /timed out/); }
  finally { global.AbortController = controllerType; }
  // 1. Deadline covers a stalled body.
  reset();
  behaviour = async (_u, init) => { const r = new Response('{}', { status: 200 }); r.json = () => abortable(init); return r; };
  let started = Date.now();
  let r = await api.apiCallResult(U + '?q=private-name', { signal: undefined }, 0, 20, false);

  assert.equal(r.ok, false); assert.equal(r.failure.kind, 'timeout'); assert.ok(Date.now() - started < 1000);
  // ...even when the body reader ignores the abort signal.
  behaviour = async () => { const x = new Response('{}', { status: 200 }); x.json = () => new Promise(() => {}); return x; };
  r = await api.apiCallResult(U, undefined, 0, 20, false); assert.equal(r.failure.kind, 'timeout');
  // 2. Deadline covers a stalled auth lookup.
  reset(); authBehaviour = 'stall'; behaviour = async () => status(200);
  r = await api.apiCallResult(U, undefined, 0, 20, false); assert.equal(r.failure.kind, 'timeout'); assert.equal(fetches, 0);
  // 3. Caller cancellation: stops during auth, during body read and during a retry delay.
  reset(); authBehaviour = 'stall'; let c = new AbortController();
  let p = api.apiCallResult(U, { signal: c.signal }, 0, 5000, true); setTimeout(() => c.abort(), 5);
  started = Date.now(); r = await p; assert.equal(r.failure.kind, 'cancelled'); assert.ok(Date.now() - started < 1000);
  reset(); c = new AbortController();
  behaviour = async (_u, init) => { const x = new Response('{}', { status: 200 }); x.json = () => abortable(init); return x; };
  p = api.apiCallResult(U, { signal: c.signal }, 0, 5000, true); setTimeout(() => c.abort(), 5); r = await p;
  assert.equal(r.failure.kind, 'cancelled'); assert.equal(fetches, 1);
  // Long backoff: swap config so the delay would be seconds, then abort mid-delay.
  const slow = load('src/api/core.ts', { ...reqs, '../config/constants': { API_BASE: BASE, RETRY_CONFIG: { maxRetries: 1, baseDelayMs: 60000, maxDelayMs: 60000 } } }, async () => { fetches++; return status(503); });
  reset(); c = new AbortController(); p = slow.apiCallResult(U, { signal: c.signal });
  setTimeout(() => c.abort(), 20); started = Date.now(); r = await p;
  assert.equal(r.failure.kind, 'cancelled'); assert.ok(Date.now() - started < 2000, 'abort must end the retry delay'); assert.equal(fetches, 1);
  // 4. Retries are bounded (ceiling of 2 even if config says 5) and reads only.
  reset(); behaviour = async () => status(503);
  r = await api.apiCallResult(U, undefined, 0, 1000, true); assert.equal(r.failure.kind, 'unavailable'); assert.equal(fetches, 3);
  reset(); r = await api.apiCallResult(U, undefined, 99, 1000, true); assert.equal(fetches, 1, 'caller cannot raise the retry count');
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    reset(); behaviour = async () => status(503);
    r = await api.apiCallResult(BASE + '/payments/pay', { method, body: '{}' });
    assert.equal(fetches, 1, method + ' must never be re-sent'); assert.equal(r.failure.outcomeUnknown, true); assert.equal(r.failure.retryable, false);
    reset(); behaviour = async () => { throw new TypeError('net'); };
    r = await api.apiCallResult(BASE + '/payments/pay', { method, body: '{}' }); assert.equal(fetches, 1);
    reset(); behaviour = async () => status(429); r = await api.apiCallResult(BASE + '/payments/pay', { method, body: '{}' }); assert.equal(fetches, 1);
  }
  // A 401 is a definitive refusal, but handlers may not be uniformly side-effect free.
  // Never replay a write, even when a fresh session is available.
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    reset(); behaviour = async () => status(401);
    r = await api.apiCallResult(BASE + '/payments/pay', { method, body: '{}' });
    assert.equal(fetches, 1, method + ' 401 must never replay a mutation');
    assert.equal(auths, 1, method + ' must not refresh to replay a mutation');
    assert.equal(r.failure.kind, 'unauthenticated');
    assert.equal(r.failure.retryable, false);
  }
  // A successful read refresh still gets one retry and uses the returned fresh token.
  reset(); const sentTokens = [];
  behaviour = async (_u, init) => {
    sentTokens.push(init.headers.Authorization);
    return fetches === 1 ? status(401) : new Response('{}', { status: 200 });
  };
  r = await api.apiCallResult(U, undefined, 0, 1000, false);
  assert.equal(r.ok, true); assert.equal(fetches, 2); assert.equal(auths, 2);
  assert.deepEqual(sentTokens, ['Bearer fixture-token', 'Bearer fixture-fresh-token']);
  reset(); behaviour = async () => status(401);
  r = await api.apiCallResult(U, undefined, 0, 1000, true);
  assert.equal(r.failure.kind, 'unauthenticated'); assert.equal(fetches, 2);
  reset(); behaviour = async () => { authBehaviour = 'stall'; return status(401); };
  r = await api.apiCallResult(U, undefined, 0, 40, true);
  assert.equal(r.failure.kind, 'timeout'); assert.equal(fetches, 1);

  // The caller's deadline covers all attempts and backoff, not just the first attempt.
  const deadlineApi = load('src/api/core.ts', { ...reqs, '../config/constants': { API_BASE: BASE,
    RETRY_CONFIG: { maxRetries: 2, baseDelayMs: 1000, maxDelayMs: 1000 } } }, async () => { fetches++; return status(503); });
  reset(); started = Date.now();
  r = await Promise.race([
    deadlineApi.apiCallResult(U, undefined, 0, 40, true),
    new Promise((_, reject) => { const timer = setTimeout(() => reject(Error('read exceeded entire deadline')), 750); timer.unref(); }),
  ]);
  assert.equal(r.failure.kind, 'timeout'); assert.equal(fetches, 1);
  assert.ok(Date.now() - started < 750, 'backoff must not restart the request deadline');
  reset(); behaviour = async (_u, init) => abortable(init);
  r = await api.apiCallResult(U, undefined, 0, 40, true);
  assert.equal(r.failure.kind, 'timeout'); assert.equal(fetches, 1, 'expired fetch cannot be retried');
  // 5. Sanitized errors: no query text or raw detail in failures or logs.
  reset(); behaviour = async () => new Response(JSON.stringify({ error: 'bad\u0000 thing\nsecret '.repeat(40) }), { status: 400 });
  r = await api.apiCallResult(U + '?search=Jane%20Doe&phone=9999', undefined, 0, 1000, true);
  assert.ok(!r.failure.url.includes('?') && !r.failure.url.includes('Jane') && r.failure.url.endsWith('/contacts'));
  assert.ok(!/[\u0000-\u001f]/.test(r.failure.message) && r.failure.message.length <= 220);
  reset(); behaviour = async () => { const x = new Response('{', { status: 200 }); return x; };
  r = await api.apiCallResult(U + '?q=Jane', undefined, 0, 1000, false);
  assert.equal(r.failure.message, 'Response could not be read');
  reset(); behaviour = async () => { throw new Error('token abc123 leaked'); };
  r = await api.apiCallResult(U + '?q=Jane', undefined, 0, 1000, false);
  assert.ok(!JSON.stringify(r.failure).includes('abc123') && !api.getConnectionStatus().lastError.includes('abc123'));
  assert.ok(!logs.join('\n').match(/Jane|abc123|private/), 'logs must not carry query text or raw error detail');
  // Request-specific collection: another component's failure is not attributed.
  reset(); let other;
  behaviour = async (url) => url.includes('/other') ? status(500) : status(200).clone();
  behaviour = async (url) => url.includes('/other') ? status(500) : new Response('[]', { status: 200 });
  const wrapper = () => api.apiCallResult(U, undefined, 0, 1000, false);
  const unrelated = api.apiCallResult(BASE + '/other', undefined, 0, 1000, false);
  const collected = await api.collectApiFailures(wrapper);
  await unrelated;
  assert.equal(collected.failures.length, 0, 'an unrelated request must not appear in this load');
  behaviour = async () => status(500);
  const mine = await api.collectApiFailures(() => api.apiCallResult(U, undefined, 0, 1000, false));
  assert.equal(mine.failures.length, 1); assert.equal(mine.failures[0].kind, 'server');
  // 6. Scoped caches: separate, bounded, invalidated on session expiry.
  cache.writeCache('public', 'k', 'pub'); cache.writeCache('customer', 'k', 'cust'); cache.writeCache('staff', 'k', 'staff');
  assert.deepEqual(['public', 'customer', 'staff'].map(s => cache.readCache(s, 'k')), ['pub', 'cust', 'staff']);
  cache.invalidateScope('customer');
  assert.equal(cache.readCache('customer', 'k'), undefined); assert.equal(cache.readCache('staff', 'k'), 'staff'); assert.equal(cache.readCache('public', 'k'), 'pub');
  cache.writeCache('public', 'ttl', 1, 10, 0); assert.equal(cache.readCache('public', 'ttl', 5), 1); assert.equal(cache.readCache('public', 'ttl', 10), undefined);
  for (let i = 0; i < 150; i++) cache.writeCache('public', 'b' + i, i); assert.equal(cache.readCache('public', 'b0'), undefined); assert.equal(cache.readCache('public', 'b149'), 149);
  // A refused staff session empties the staff cache only.
  cache.writeCache('staff', 'x', 1); cache.writeCache('customer', 'x', 1);
  behaviour = async () => status(401); r = await api.apiCallResult(U, undefined, 0, 1000, false);
  assert.equal(r.failure.kind, 'unauthenticated'); assert.equal(cache.readCache('staff', 'x'), undefined); assert.equal(cache.readCache('customer', 'x'), 1);
  // A slow load that finishes after invalidation does not repopulate the cache.
  let release; const gate = new Promise(res => { release = res; });
  const loading = cache.cachedRead('staff', 'late', async () => { await gate; return 'stale'; });
  cache.invalidateScope('staff'); release(); assert.equal(await loading, 'stale'); assert.equal(cache.readCache('staff', 'late'), undefined);
  out('API deadline, cancellation, retry, error and scoped-cache checks passed.');
})().catch(e => { err(e); process.exitCode = 1; });
