'use strict';
// Unified search lifecycle, exact-key quick search, record identity and data-state contracts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const esbuild = require('esbuild');
const { has } = require('./lib/source_match.cjs');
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
  // Explicit pagination beyond the historical four-page limit, retry at the failed cursor,
  // and authorization revocation clear all previously returned records.
  let failNext = false, denyNext = false;
  const paged = new SearchCoordinator([{id:'p',label:'Paged',maxRows:1,run:async({continuation})=>{
    if (denyNext) throw new SearchSourceError('forbidden', false);
    if (failNext) throw new SearchSourceError('timeout');
    const n = continuation?.n ?? 0;
    return {rows:[row('p'+n)],coverage:'partial',continuation:{n:n+1}};
  }}], x=>x.id);
  paged.start('query'); await tick(5);
  for(let n=1;n<7;n++){paged.more();await tick(5);}
  assert.equal(paged.snapshot().rows.length,7);
  failNext=true; paged.more(); await tick(5);
  assert.equal(paged.snapshot().rows.length,7);
  failNext=false; paged.retry('p'); await tick(5);
  assert.deepEqual(paged.snapshot().rows.map(x=>x.id),Array.from({length:8},(_,n)=>'p'+n));
  denyNext=true; paged.more(); await tick(5);
  assert.equal(paged.snapshot().rows.length,0);
  assert.equal(paged.snapshot().sources[0].state,'access-restricted');
  assert.equal(paged.snapshot().continuableSourceIds.length,0);
  denyNext=false; paged.start('old'); await tick(5);
  paged.cancel(); assert.equal(paged.snapshot().rows.length,0);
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
  // A source that cancels independently must settle rather than leave the UI spinning.
  const abortive = new SearchCoordinator([{ id: 'z', label: 'Z', run: async () => { throw new SearchSourceError('cancelled', false); } }], x => x.id);
  abortive.start('q'); await tick(5); assert.equal(abortive.snapshot().searching, false); assert.equal(abortive.snapshot().sources[0].failure.kind, 'cancelled');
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
  assert.deepEqual(quick.exactLookups('order','1234567890').map(x=>x.field),['customerPhone','customerPhone']);
  assert.deepEqual(quick.exactLookups('link','ab'),[{field:'shortCode',value:'ab'}]);
  assert.deepEqual(quick.exactLookups('contact','1234567890'),[]);
  const fetched = [];
  const page = (records, coverage = 'complete', nextCursor = null) => ({ ok: true, data: { searchContract: 'staff-record-v1', records, count: records.length, coverage, nextCursor } });
  const signal = new AbortController().signal;
  const contactCalls = [];
  const emailPage = async (domain, q, o) => { contactCalls.push({domain, q, ...o}); return page([]); };
  const emailMiss = await quick.staffQuickSearchPage(emailPage, 'contact', 'Test@Example.invalid', null, signal);
  assert.equal(contactCalls.length, 1);
  assert.equal(contactCalls[0].exact, 'email');
  assert.equal(contactCalls[0].q, 'test@example.invalid');
  assert.equal(emailMiss.coverage, 'partial');
  await quick.staffQuickSearchPage(emailPage, 'contact', 'Test@Example.invalid', emailMiss.continuation, signal);
  assert.equal(contactCalls.length, 2);
  assert.equal(contactCalls[1].exact, undefined);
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

  // All exact-index rows remain available even when several indexes yield full pages.
  const exactCalls=[];
  const manyExact=async(d,q,o)=>{
    exactCalls.push(o);
    if(!o.exact)return page([{submissionId:'scan'}]);
    if(o.cursor==='phone-next')return page([{submissionId:'last-phone'}]);
    return page(Array.from({length:2},(_,i)=>({submissionId:q+'-'+i})),'partial',q.startsWith('+')?'phone-next':'bare-next');
  };
  const exactFetcher=async(d,q,o)=>o.cursor==='bare-next'?page([{submissionId:'last-bare'}]):manyExact(d,q,o);
  let exact=await quick.staffQuickSearchPage(exactFetcher,'submission','9876543210',null,signal,2);
  let exactRows=[...exact.rows];
  assert.equal(exact.rows.length,2);
  assert.ok(exact.continuation.pending.length);
  for(let n=0;n<4;n++){
    exact=await quick.staffQuickSearchPage(exactFetcher,'submission','9876543210',exact.continuation,signal,2);
    exactRows.push(...exact.rows);
  }
  assert.equal(new Set(exactRows.map(x=>x.submissionId)).size,7);
  assert.equal(exact.coverage,'complete');
  assert.equal(exact.continuation,null);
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
  // 7. Staff server-search contract pins (role gate, query-bound cursor, projection, coverage, cancellation, writes).
  {
    const contract = loadTs('src/lib/staffRecordSearchContract.ts');
    const inv = read('amplify/functions/payments/invoice-engine/handler.py');
    const wa = read('amplify/functions/messaging/whatsapp-business-api/handler.py');
    const contacts = read('amplify/functions/core/contacts/handler.py');
    const orders = read('amplify/functions/core/service-api/handler.py');
    const links = read('amplify/functions/core/url-shortener/handler.py');
    const srv = read('amplify/functions/shared/lambda_utils/staff_record_search.py');
    const core = read('src/api/core.ts'), commerce = read('src/api/domains/commerce.ts');
    const at = (src, needle) => { assert.ok(has(src, needle), 'missing: ' + needle); return src.indexOf(needle); };
    // Role checks stay in front of the search branch; the helper itself performs no authentication.
    assert.ok(at(inv, "required_role = 'Admin' if method in ('POST', 'PUT', 'DELETE') else 'Viewer'") < at(inv, 'return list_invoices(params, request_id)'), 'invoice role gate precedes search');
    assert.ok(has(inv, "from lambda_utils.staff_record_search import search_page") && inv.split('staff_record_search import').length === 2, 'invoice search entered only from list_invoices');
    assert.ok(has(wa, "OPERATOR_PATH_FRAGMENTS = ('/documents', '/flow-submissions'"), 'service-request search stays Operator-only');
    assert.ok(at(wa, 'operator_denied = _require_operator(event, path)') < at(wa, 'return _list_flow_submissions(params)'), 'operator gate precedes submission search');
    assert.ok(has(wa, "floor_role = 'Viewer' if str(method or '').upper() == 'GET' else 'Operator'") && wa.split('staff_record_search import').length === 2);
    assert.ok(has(srv, 'Handlers MUST enforce their existing staff roles before calling this helper.'));
    assert.ok(at(contacts,"require_auth(event, required_role='Viewer')") < at(contacts,'return _search(query_params, request_id, origin)'));
    assert.ok(has(contacts,'staff_record_search.contact_text_page(table, params, _active_contact_filter(), _matches)'));
    assert.ok(at(orders,'_auth = require_auth(event, required_role=required_role)') < at(orders,'return _list_orders(params)'));
    assert.ok(has(orders,"search_page(table, 'order', params)"));
    assert.ok(at(links,'auth_failure = require_auth(event, required_role=required_role)') < at(links,'search_page(links_table, "link", params)'));
    // Continuation is bound to domain + normalised query (and to the exact field), never a bare key.
    for (const needle of ["hashlib.sha256((domain + '\\n' + query).encode())", "payload['q'] != fingerprint", "cursor_domain = domain + ':exact:' + field", "re.fullmatch(r'[A-Za-z0-9_-]+', raw)", 'len(raw) > 2048'])
      assert.ok(has(srv, needle), 'cursor binding: ' + needle);
    assert.ok(has(read('scripts/test_staff_record_search.py'), 'test_invalid_scope_query_limit_cursor_never_reads'));
    // Display projection is an allow-list on both sides: server emits only these fields, client rejects any other.
    for (const needle of ["('invoiceId', 'invoiceNumber', 'orderId', 'customerName', 'paymentStatus')", "('submissionId', 'submissionNumber', 'requestId', 'referenceId', 'subject',\n         'customerName', 'senderName', 'status')", 'for field in display_fields', 'for name in display_fields'])
      assert.ok(has(srv, needle), 'projection: ' + needle);
    assert.ok(!/records\.append\(item\)|matches\.append\(item\)/.test(srv), 'never emit the whole scanned item');
    const ok = (extra = {}) => ({ searchContract: 'staff-record-v1', records: [], count: 0, coverage: 'complete', nextCursor: null, ...extra });
    for (const field of ['customerPhone', 'customerEmail', 'paymentId', 'referenceId'])
      assert.throws(() => contract.parseStaffRecordPage(ok({ records: [{ invoiceId: 'I', [field]: 'x' }], count: 1 }), 'invoice'), /Invalid search record/, 'invoice ' + field);
    for (const field of ['phone', 'orderId', 'invoiceId', 'customerUuid', 'formData'])
      assert.throws(() => contract.parseStaffRecordPage(ok({ records: [{ submissionId: 'S', [field]: 'x' }], count: 1 }), 'submission'), /Invalid search record/, 'submission ' + field);
    for (const field of ['tags','bsuid','shippingAddress','billingAddress','whatsappMarketingConsent'])
      assert.throws(() => contract.parseStaffRecordPage(ok({records:[{id:'C',[field]:'x'}],count:1}),'contact'),/Invalid search record/);
    for (const [domain,id,field] of [['order','orderId','customerEmail'],['link','shortCode','recentClicks']])
      assert.throws(()=>contract.parseStaffRecordPage(ok({records:[{[id]:'X',[field]:'private'}],count:1}),domain),/Invalid search record/);
    // Coverage is explicit and consistent; a partial page without rows or a cursor is refused, never "complete".
    for (const bad of [ok({ coverage: 'partial' }), ok({ coverage: 'partial', nextCursor: 'bad cursor' }), ok({ nextCursor: 'abc' }), ok({ coverage: undefined }), ok({ coverage: 'unknown' }), ok({ searchContract: 'v0' }), ok({ records: new Array(21).fill({ invoiceId: 'x' }), count: 21 })])
      assert.throws(() => contract.parseStaffRecordPage(bad, 'invoice'), /Search contract unavailable/);
    assert.equal(contract.parseStaffRecordPage(ok({ coverage: 'partial', nextCursor: 'abc_-9' }), 'invoice').coverage, 'partial');
    // Never "no results" unless complete and successful: zero rows + partial/failed/refused/cancelled-by-failure are not empty.
    const probe = async (run) => { const c = new SearchCoordinator([{ id: 'p', label: 'P', run }], x => x.id); c.start('qq'); await tick(5); return c.snapshot(); };
    assert.equal((await probe(async () => ({ rows: [], coverage: 'complete', continuation: null }))).sources[0].state, 'empty');
    const partialZero = await probe(async () => ({ rows: [], coverage: 'partial', continuation: { cursor: 'c' } }));
    assert.notEqual(partialZero.sources[0].state, 'empty'); assert.equal(partialZero.sources[0].state, 'unavailable'); assert.equal(partialZero.sources[0].canContinue, true);
    const failedProbe = await probe(async () => { throw new Error('boom'); });
    assert.equal(failedProbe.sources[0].state, 'unavailable'); assert.equal(failedProbe.incomplete, true); assert.deepEqual(failedProbe.failedSourceIds, ['p']);
    const modalSrc = read('src/components/SearchModal.tsx');
    assert.ok(has(modalSrc, "coverageLimited ? 'No matches in this search page. More records may exist.' : 'No results found in searched records'"), 'partial coverage never renders as no results');
    assert.ok(has(modalSrc, "partial ? ( results.length ? 'Some search sources are unavailable.' : 'Search incomplete. Some sources are unavailable.' )"), 'failed source never renders as no results');
    assert.equal((modalSrc.match(/role="status"/g) || []).length, 1, 'one status region');
    assert.ok(has(modalSrc, 'role="status" aria-live="polite" aria-atomic="true"'), 'search status is an always-mounted polite live region');
    assert.ok(!has(modalSrc, "( searching || partial || results.length === 0 ) && <p"), 'live region is not conditionally mounted');
    assert.ok(has(modalSrc, "`${ results.length } quick ${ results.length === 1 ? 'match' : 'matches' }`"), 'result count is announced');
    // A malformed or failed server answer is a failure kind, not an empty page.
    assert.ok(has(commerce, "catch{return {ok:false,failure:{kind:'server',status:null,message:'Staff search response unavailable'"));
    assert.ok(has(srv, "'coverage': 'partial' if next_key else 'complete'"));
    assert.ok(has(inv, "return _resp(503, {'error': 'Search unavailable'})") && has(wa, "return _resp(503, {'error': 'Search unavailable'})"), 'handler failure is 503, not an empty page');
    // Cancellation: abort during exact lookups ends the search without the follow-up scan; the signal reaches fetch.
    const ctl = new AbortController(), seen = [];
    const abortingFetch = async (d, q, o) => { seen.push(o); if (o.exact) ctl.abort(); return page([]); };
    await assert.rejects(quick.staffQuickSearchPage(abortingFetch, 'invoice', 'INV-001', null, ctl.signal), e => e.kind === 'cancelled' && e.retryable === false);
    assert.ok(seen.length > 0 && seen.every(o => o.exact), 'no scan after cancellation');
    assert.ok(seen.every(o => o.signal === ctl.signal), 'abort signal is forwarded to every request');
    assert.ok(has(commerce, "apiCallResult<unknown>(endpoint+'?'+qs.toString(),{signal:options.signal},0,8000,false)"), 'search read: signal forwarded, no automatic retry');
    // Unknown write outcome is surfaced once and never replayed automatically (no retry, no 401 resend, not marked retryable).
    assert.ok(has(core, "const RETRY_SAFE_METHODS: ReadonlySet<string> = new Set( [ 'GET', 'HEAD' ] );"));
    assert.ok(has(core, 'const outcomeUnknown = write && UNCERTAIN_WRITE_KINDS.has( kind );') && has(core, 'retryable: RETRYABLE_KINDS.has( kind ) && !outcomeUnknown,'));
    assert.ok(has(core, "response.status === 401 && token && !isWriteMethod( request ) && !request.signal?.aborted"), 'writes are not resent after 401');
    const coord = read('src/lib/searchCoordinator.ts');
    assert.ok(has(coord, "if (!slot || slot.status !== 'failed' || !slot.failure?.retryable) return;"), 'only retryable failed reads are re-run');
  }
  console.log('Unified search coordinator, exact-key quick search, record identity and data-state fixtures passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
