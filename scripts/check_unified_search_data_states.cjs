'use strict';
// Unified search lifecycle, exact-key quick search, record identity and data-state contracts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const esbuild = require('esbuild');
const req = createRequire(process.cwd() + '/package.json');
const read = p => fs.readFileSync(p, 'utf8');
function loadTs(path, mocks = {}) {
  const code = esbuild.transformSync(read(path), { loader: 'ts', format: 'cjs' }).code, mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => (name in mocks ? mocks[name] : req(name)), mod, mod.exports);
  return mod.exports;
}
async function bundle(entry) {
  const out = await esbuild.build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom', 'next/*', 'styled-jsx*'], loader: { '.css': 'empty', '.svg': 'text' }, logLevel: 'error' });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports);
  return mod.exports;
}
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const state = loadTs('src/lib/dataState.ts');
const coordinatorModule = loadTs('src/lib/searchCoordinator.ts', { './dataState': state });
const identity = loadTs('src/lib/recordIdentity.ts');
const quick = loadTs('src/lib/staffQuickSearch.ts', { './searchCoordinator': coordinatorModule });
(async () => {
  // 1. A failed, refused, partial or stale read is never "empty".
  const r = state.resolveDataState;
  assert.equal(r({ rowCount: 0 }), 'empty');
  assert.equal(r({ rowCount: 0, loading: true }), 'loading');
  assert.equal(r({ rowCount: 0, failure: { kind: 'timeout' } }), 'unavailable');
  assert.equal(r({ rowCount: 0, failure: { kind: 'network' } }), 'unavailable');
  assert.equal(r({ rowCount: 3, failure: { kind: 'timeout' } }), 'partial');
  assert.equal(r({ rowCount: 0, failure: { kind: 'forbidden' } }), 'access-restricted');
  assert.equal(r({ rowCount: 0, failure: { kind: 'unauthenticated' } }), 'access-restricted');
  assert.equal(r({ rowCount: 0, restricted: true }), 'access-restricted');
  assert.equal(r({ rowCount: 0, coverage: 'partial' }), 'unavailable');
  assert.equal(r({ rowCount: 0, coverage: 'unknown' }), 'unavailable');
  assert.equal(r({ rowCount: 2, coverage: 'partial' }), 'partial');
  assert.equal(r({ rowCount: 2, stale: true }), 'stale');
  assert.equal(r({ rowCount: 0, stale: true }), 'unavailable');
  assert.equal(r({ rowCount: 2 }), 'ready');
  assert.equal(state.dataStateCopy('unavailable').role, 'alert');
  assert.match(state.dataStateCopy('unavailable').description, /not the same as no matches/);
  assert.equal(state.localSearchState, undefined);
  assert.equal(coordinatorModule.localSearchState(0, '  '), 'ready');
  assert.equal(coordinatorModule.localSearchState(0, 'abc'), 'empty');
  assert.equal(coordinatorModule.localSearchState(2, 'abc'), 'ready');

  // 2. Coordinator: independent sources, retry only the failed one, cancellation, continuation.
  const { SearchCoordinator, SearchSourceError, selectionIndex } = coordinatorModule;
  const calls = { a: 0, b: 0, c: 0 }; let failB = true, signals = [];
  const row = (id, n) => ({ id, n });
  const sources = [
    { id: 'a', label: 'A', run: async ({ signal }) => { calls.a++; signals.push(signal); return { rows: [row('a1')], coverage: 'complete', continuation: null }; } },
    { id: 'b', label: 'B', run: async () => { calls.b++; if (failB) throw new SearchSourceError('timeout'); return { rows: [row('b1')], coverage: 'complete', continuation: null }; } },
    { id: 'c', label: 'C', run: async ({ continuation }) => { calls.c++; const page = continuation ? continuation.page : 0;
      return { rows: [row('c' + page)], coverage: page < 2 ? 'partial' : 'complete', continuation: page < 2 ? { page: page + 1 } : null }; } },
  ];
  const co = new SearchCoordinator(sources, x => x.id);
  co.start('query'); await tick(5);
  let snap = co.snapshot();
  assert.deepEqual(snap.rows.map(x => x.id), ['a1', 'c0']);
  assert.equal(snap.incomplete, true);
  assert.deepEqual(snap.failedSourceIds, ['b']);
  assert.equal(snap.sources[1].state, 'unavailable', 'failed source with no rows is unavailable, not empty');
  assert.deepEqual(snap.continuableSourceIds, ['c']);
  failB = false; co.retryFailed(); await tick(5);
  assert.deepEqual({ ...calls }, { a: 1, b: 2, c: 1 }, 'only the failed source reruns');
  snap = co.snapshot();
  assert.deepEqual(snap.rows.map(x => x.id), ['a1', 'c0', 'b1'], 'late rows append; earlier rows keep position');
  assert.equal(snap.failedSourceIds.length, 0);
  co.more(); await tick(5);
  assert.deepEqual(co.snapshot().rows.map(x => x.id), ['a1', 'c0', 'b1', 'c1']);
  assert.equal(calls.a, 1, 'continuation does not re-query other sources');
  co.more('c'); await tick(5);
  assert.equal(co.snapshot().continuableSourceIds.length, 0);
  assert.equal(co.snapshot().sources[2].coverage, 'complete');
  // Refused sources are surfaced as access-restricted and are not retried.
  let denied = 0;
  const gated = new SearchCoordinator([{ id: 'x', label: 'X', run: async () => { denied++; throw new SearchSourceError('forbidden', false); } }], x => x.id);
  gated.start('q'); await tick(5); gated.retryFailed(); await tick(5);
  assert.equal(denied, 1); assert.equal(gated.snapshot().sources[0].state, 'access-restricted');
  assert.equal(gated.snapshot().sources[0].status, 'restricted');
  // Cancellation aborts in-flight requests and drops late results.
  let release; const slowSignals = [];
  const slow = new SearchCoordinator([{ id: 's', label: 'S', run: ({ signal }) => { slowSignals.push(signal); return new Promise(res => { release = () => res({ rows: [row('late')], coverage: 'complete', continuation: null }); }); } }], x => x.id);
  slow.start('one'); assert.equal(slow.snapshot().searching, true);
  slow.start('two'); assert.equal(slowSignals[0].aborted, true, 'previous query aborted');
  slow.cancel(); assert.equal(slowSignals[1].aborted, true); assert.equal(slow.snapshot().searching, false);
  release(); await tick(5);
  assert.equal(slow.snapshot().rows.length, 0, 'cancelled result is ignored');
  // Aborts are never reported as failures.
  const abortive = new SearchCoordinator([{ id: 'z', label: 'Z', run: async () => { throw new SearchSourceError('cancelled', false); } }], x => x.id);
  abortive.start('q'); await tick(5); assert.equal(abortive.snapshot().failedSourceIds.length, 0);
  // Stable keyboard selection follows the key, not the index.
  assert.equal(selectionIndex(['a', 'b', 'c'], 'b'), 1);
  assert.equal(selectionIndex(['x', 'a', 'b', 'c'], 'b'), 2, 'rows inserted above do not move selection');
  assert.equal(selectionIndex(['a', 'c'], 'b', 1), 1, 'vanished row falls back to a valid index');
  assert.equal(selectionIndex([], 'b'), -1);

  // 3. Quick search: exact keys automatically, scan only when nothing exact matched, explicit continuation.
  assert.deepEqual(quick.exactLookups('invoice', 'INV-2026-0001').map(x => x.field), ['invoiceId', 'referenceId']);
  assert.deepEqual(quick.exactLookups('submission', 'SUB-100234').map(x => x.field), ['submissionId', 'submissionNumber', 'orderId']);
  assert.deepEqual(quick.exactLookups('submission', '+91 98765 43210').map(x => x.value), ['+919876543210']);
  assert.deepEqual(quick.exactLookups('submission', '9876543210').map(x => x.value), ['9876543210', '+9876543210']);
  assert.deepEqual(quick.exactLookups('invoice', '9876543210').map(x => x.field), ['invoiceId', 'referenceId'], 'invoices have no phone index');
  assert.deepEqual(quick.exactLookups('invoice', 'john smith'), [], 'free text never triggers exact lookups');
  assert.deepEqual(quick.exactLookups('invoice', 'ab'), []);
  const fetched = [];
  const page = (records, coverage = 'complete', nextCursor = null) => ({ ok: true, data: { searchContract: 'staff-record-v1', records, count: records.length, coverage, nextCursor } });
  const signal = new AbortController().signal;
  let hit = true;
  const fetcher = async (domain, q, o) => { fetched.push({ domain, q, ...o }); if (o.exact) return o.exact === 'invoiceId' && hit ? page([{ invoiceId: 'INV-1' }]) : page([]); return page([{ invoiceId: 'S' + (o.cursor || '0') }], 'partial', 'next-' + (o.cursor || '0')); };
  let result = await quick.staffQuickSearchPage(fetcher, 'invoice', 'INV-001', null, signal);
  assert.deepEqual(result.rows, [{ invoiceId: 'INV-1' }]);
  assert.ok(fetched.every(f => f.exact), 'exact hit does not scan');
  assert.deepEqual(result.continuation, { cursor: null }, 'scan remains available behind "Search more records"');
  assert.equal(result.coverage, 'partial');
  fetched.length = 0; hit = false;
  result = await quick.staffQuickSearchPage(fetcher, 'invoice', 'INV-001', null, signal);
  assert.equal(fetched.filter(f => !f.exact).length, 1, 'no exact record: one bounded scan page');
  assert.deepEqual(result.continuation, { cursor: 'next-0' });
  fetched.length = 0;
  result = await quick.staffQuickSearchPage(fetcher, 'invoice', 'INV-001', { cursor: 'next-0' }, signal);
  assert.deepEqual(fetched.map(f => f.cursor), ['next-0'], 'continuation sends the server cursor only');
  assert.ok(!fetched[0].exact);
  fetched.length = 0;
  result = await quick.staffQuickSearchPage(fetcher, 'invoice', 'john smith', null, signal);
  assert.ok(fetched.length === 1 && !fetched[0].exact);
  const denyExact = async (d, q, o) => o.exact ? { ok: false, failure: { kind: 'forbidden' } } : page([]);
  await assert.rejects(quick.staffQuickSearchPage(denyExact, 'invoice', 'INV-001', null, signal), e => e.kind === 'forbidden' && e.retryable === false);
  const flakyExact = async (d, q, o) => o.exact ? { ok: false, failure: { kind: 'http', status: 400 } } : page([{ invoiceId: 'Z' }]);
  assert.deepEqual((await quick.staffQuickSearchPage(flakyExact, 'invoice', 'INV-001', null, signal)).rows, [{ invoiceId: 'Z' }], 'unsupported exact route falls back to one scan page');
  const scanFails = async (d, q, o) => o.exact ? page([]) : { ok: false, failure: { kind: 'timeout', retryable: true } };
  await assert.rejects(quick.staffQuickSearchPage(scanFails, 'invoice', 'INV-001', null, signal), e => e.kind === 'timeout', 'a failed scan is a failure, not an empty page');

  // 4. Record identity: one key and one destination per record; audiences stay separate.
  assert.equal(identity.recordKey('contact', 'contact-local-7'), identity.recordKey('contact', 'contact-7'));
  assert.equal(identity.recordPath('invoice', 'I1', 'staff', 'INV 1'), '/workspace/payments?view=ledger&ledger=invoices&search=INV%201');
  assert.equal(identity.recordPath('order', 'O1', 'staff'), '/workspace/commerce?view=orders&search=O1');
  assert.equal(identity.recordPath('service', 'S1', 'staff', 'SUB-1'), '/workspace/service?view=requests&search=SUB-1');
  assert.equal(identity.recordPath('contact', 'C 1', 'staff'), '/workspace/customers?contact=C%201');
  for (const type of ['contact', 'message', 'order', 'invoice', 'service', 'link']) {
    assert.equal(identity.recordPath(type, 'x', 'public'), null, type + ' has no public route');
    assert.equal(identity.recordPath(type, 'x', 'customer'), null, type + ' has no customer route');
  }
  assert.equal(identity.recordPath('post', 'a-post', 'public'), '/post/a-post/');
  assert.equal(identity.recordPath('post', 'a-post', 'staff'), null);
  assert.equal(identity.recordPath('page', '//evil.example', 'staff'), null, 'no protocol-relative redirects');
  assert.equal(identity.recordPath('invoice', '', 'staff'), null);

  // 5. Rendered states: failure never reads as empty; unified data-state markers.
  const origError = console.error; console.error = () => {};
  const React = req('react'), { renderToStaticMarkup: html } = req('react-dom/server');
  const { default: ServiceDataState } = await bundle('src/components/service/ServiceDataState.tsx');
  const { default: PublicDataResults } = await bundle('src/components/public/PublicDataResults.tsx');
  const { default: DataLoading } = await bundle('src/components/ui/DataLoading.tsx');
  const { SkeletonRegion } = await bundle('src/components/Skeleton.tsx');
  const sds = props => html(React.createElement(ServiceDataState, { loading: false, empty: false, ...props }, React.createElement('i', null, 'ROWS')));
  assert.match(sds({ empty: true }), /data-data-state="empty"/);
  const failed = sds({ empty: true, failure: { kind: 'timeout', retryable: true, message: 'x' }, onRetry() {} });
  assert.match(failed, /data-data-state="unavailable"/); assert.match(failed, /Timed out/); assert.doesNotMatch(failed, /No results/);
  const denied403 = sds({ empty: true, failure: { kind: 'forbidden', retryable: false, message: 'x' } });
  assert.match(denied403, /data-data-state="access-restricted"/); assert.doesNotMatch(denied403, /No results/);
  assert.match(sds({ empty: true, partial: true }), /data-data-state="unavailable"/);
  assert.match(sds({ empty: true, stale: true }), /Last results unavailable/);
  assert.match(sds({ empty: false, stale: true }), /Earlier results/);
  assert.match(sds({ empty: false, partial: true }), /ROWS/);
  assert.match(sds({ empty: false, failure: { kind: 'timeout', retryable: true, message: 'x' } }), /Partial results[\s\S]*ROWS/);
  assert.match(sds({ loading: true, empty: true }), /data-data-state="loading"/);
  const pdr = data => html(React.createElement(PublicDataResults, { title: 'T', data }));
  assert.match(pdr({ state: 'empty' }), /data-result-state="empty"/);
  assert.match(pdr({ state: 'unavailable', message: 'down' }), /data-result-state="unavailable"/);
  assert.match(pdr({ state: 'error', message: 'down' }), /data-result-state="unavailable"/);
  assert.match(pdr({ state: 'access-restricted' }), /data-result-state="access-restricted"/);
  assert.match(pdr({ state: 'partial', message: 'm', records: [] }), /data-result-state="unavailable"/);
  assert.match(pdr({ state: 'stale', message: 'm', records: [] }), /Last published results unavailable/);
  assert.doesNotMatch(pdr({ state: 'partial', message: 'm', records: [] }), /No matching results/);
  assert.match(html(React.createElement(DataLoading, { label: 'L' })), /data-data-state="loading"/);
  assert.match(html(React.createElement(SkeletonRegion, { label: 'Loading rows' }, React.createElement('b', null))), /role="status"[^>]*aria-busy="true"/);
  console.error = origError;

  // 6. Source contracts: shared lifecycle everywhere, no broad downloads in search surfaces.
  const modal = read('src/components/SearchModal.tsx'), messaging = read('src/components/workspace/messaging/Search.tsx');
  for (const src of [modal, messaging]) {
    assert.ok(src.includes('useSearchCoordinator'), 'search surface uses the shared coordinator');
    assert.ok(!/api\.(listMessages|listInvoices|listInvoicesEngine|listFlowSubmissions|listContacts)\(/.test(src), 'no broad list reads in search');
  }
  assert.ok(modal.includes('Search more records') && modal.includes('coordinator.more()') && modal.includes('coordinator.retry(') && modal.includes('selectionIndex'));
  assert.ok(modal.includes('staffQuickSearchPage') && !modal.includes("limit: 2000"));
  assert.ok(/limit:100/.test(messaging) && messaging.includes("coordinator.retry('messages')") && messaging.includes("coordinator.retry('contacts')"));
  assert.ok(read('src/api/domains/commerce.ts').includes("qs.set('exact',options.exact)"));
  const blog = read('src/components/BlogIndexView.tsx');
  assert.ok(blog.includes('This does not mean no posts match.') && blog.includes('resolveDataState'));
  assert.ok(read('src/components/Header.tsx').includes('localSearchState') && read('src/components/ws/WsShell.tsx').includes('localSearchState'));
  // The server mode itself is unchanged and stays fail-closed on the strict envelope.
  assert.ok(read('src/lib/staffRecordSearchContract.ts').includes("'staff-record-v1'"));
  console.log('Unified search coordinator, exact-key quick search, record identity and data-state fixtures passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
