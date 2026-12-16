'use strict';
// Node 24. Exercise the actual functions with provider-free dependencies.
const assert = require('node:assert/strict');
const { stripTypeScriptTypes } = require('node:module');
const read = path => require('node:fs').readFileSync(path, 'utf8');
function bind(source, deps, expression) {
  return new Function(...Object.keys(deps), stripTypeScriptTypes(source) + '\nreturn ' + expression)(...Object.values(deps));
}
async function main() {
  const modal = read('src/components/SearchModal.tsx');
  const change = modal.match(/const changeQuery = [\s\S]*?\n  };/)[0];
  let cancelled = 0, value, waiting = false;
  const edit = bind(change, { trimmed: 'abc', coordinator: { cancel() { cancelled++; } },
    setQuery: v => value = v, setSelectedKey() {}, setLocalLimit() {}, setDebouncing: v => waiting = v }, 'changeQuery');
  edit('abc ');
  assert.equal(value, 'abc ');
  assert.equal(cancelled, 0);
  assert.equal(waiting, false);
  edit('abcd');
  assert.equal(cancelled, 1);
  assert.equal(waiting, true);
  const merge = bind(read('src/lib/workspaceControlContracts.ts').replaceAll('export ', ''), {}, 'mergeWorkspaceMatches');
  const rows = Array.from({length: 60}, (_, i) => ({id: String(i), type: 'invoice'}));
  const expr = modal.match(/const results = useMemo\( \(\) => (.*), \[ local,/)[1];
  const shown = bind('', { local: rows.slice(0, 40), localLimit: 40, active: true,
    snapshot: { rows: rows.slice(39) }, mergeWorkspaceMatches: merge }, expr);
  assert.deepEqual(shown, rows);
  const failureListeners = new Set();
  const collect = bind(read('src/api/core.ts').match(/async function collectApiFailures[\s\S]*?\n}/)[0],
    { failureListeners, startingCollector: null }, 'collectApiFailures');
  for (const load of [() => { throw Error('sync'); }, async () => { throw Error('async'); }]) {
    await assert.rejects(collect(load));
    assert.equal(failureListeners.size, 0);
  }
  const create = read('src/api/domains/commerce.ts').match(/async function createInvoiceEngineResult[\s\S]*?\n}/)[0];
  for (const status of [null, 200, 408, 502, 403, 201]) {
    let calls = 0;
    const authFetch = async () => {
      calls++;
      if (!status) throw Error('offline');
      return {status, ok: status < 300, json: async () => status === 201 ? {invoiceId:'fixture'} : {}};
    };
    const result = await bind(create, {authFetch, INVOICE_BASE:'fixture', console:{error(){}}}, 'createInvoiceEngineResult')({});
    assert.equal(calls, 1);
    assert.equal(result.ok, status === 201);
    if (!result.ok) {
      assert.equal(result.retryable, false);
      assert.equal(result.outcomeUnknown, status !== 403);
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
