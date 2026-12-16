// Contract for the shared table query model, honest pagination, export provenance and the
// accessible Table / FilterToolbar / QueryTable markup.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { has } = createRequire(import.meta.url)('./lib/source_match.cjs');
const q = await import('../src/lib/dataQuery.ts');
const x = await import('../src/lib/dataExport.ts');
const ids = list => list.map(r => r.id);

const rows = [
  { id: 'a', name: 'Asha Rao', status: 'paid', amount: 1200, when: 1700000000, phone: '+919800000001' },
  { id: 'b', name: 'bharat Patel', status: 'due', amount: 90, when: 1700100000, phone: '+919800000002' },
  { id: 'c', name: 'Chitra 10', status: 'paid', amount: null, when: null, phone: '=cmd|calc' },
  { id: 'd', name: 'Chitra 2', status: 'due', amount: 5, when: 1600000000, phone: '+919800000004' },
  { id: 'e', name: 'Esha', status: ['paid', 'due'], amount: 7, when: '2023-01-01T00:00:00Z', phone: '' },
];
const schema = {
  searchText: r => [r.name, r.phone].join(' '),
  filters: { status: { label: 'Status', accessor: r => r.status, options: [{ value: 'paid', label: 'Paid' }, { value: 'due', label: 'Due' }] } },
  sorts: { name: { accessor: r => r.name }, amount: { accessor: r => r.amount, type: 'number' }, when: { accessor: r => r.when, type: 'date' } },
};

// ── normalisation ─────────────────────────────────────────────────────────────────────────
const bad = q.normalizeQuery({ search: '  a   b  ', filters: { status: [' paid ', 'paid', '', 3], nope: ['x'], other: 'x' }, sort: { key: 'ghost', direction: 'asc' }, page: -4, pageSize: 99999 }, schema);
assert.deepEqual(bad.filters, { status: ['paid', '3'] });
assert.equal(bad.search, 'a b');
assert.equal(bad.sort, null);
assert.equal(bad.page, 1);
assert.equal(bad.pageSize, q.MAX_PAGE_SIZE);
assert.equal(q.normalizeQuery(null).pageSize, q.DEFAULT_PAGE_SIZE);

// ── search, filter, sort ──────────────────────────────────────────────────────────────────
const base = q.emptyQuery(2);
assert.deepEqual(ids(q.matchRows(rows, q.withSearch(base, 'chitra'), schema)), ['c', 'd']);
assert.deepEqual(ids(q.matchRows(rows, q.withSearch(base, 'ASHA rao'), schema)), ['a']);
assert.deepEqual(ids(q.matchRows(rows, q.withFilter(base, 'status', ['due']), schema)), ['b', 'd', 'e']);
assert.deepEqual(ids(q.matchRows(rows, q.withFilter(q.withSearch(base, 'chitra'), 'status', ['paid']), schema)), ['c']);
const byName = q.nextSort(base, 'name');
assert.deepEqual(ids(q.matchRows(rows, byName, schema)), ['a', 'b', 'd', 'c', 'e'], 'case-insensitive, numeric-aware: Chitra 2 before Chitra 10');
const byAmountDesc = q.nextSort(q.nextSort(base, 'amount'), 'amount');
assert.equal(byAmountDesc.sort.direction, 'desc');
assert.deepEqual(ids(q.matchRows(rows, byAmountDesc, schema)), ['a', 'b', 'e', 'd', 'c'], 'missing values sort last in both directions');
assert.deepEqual(ids(q.matchRows(rows, q.nextSort(base, 'amount'), schema)), ['d', 'e', 'b', 'a', 'c']);
assert.equal(q.nextSort(byAmountDesc, 'amount').sort, null, 'third activation clears the sort');
assert.equal(q.sortDirectionFor(byName, 'name'), 'asc');
assert.equal(q.sortDirectionFor(byName, 'amount'), null);
assert.deepEqual(ids(q.matchRows(rows, q.nextSort(base, 'when'), schema)), ['d', 'e', 'a', 'b', 'c'], 'date sort mixes epoch seconds and ISO strings');
// criteria changes go back to page 1
assert.equal(q.withSearch({ ...base, page: 4 }, 'x').page, 1);
assert.equal(q.withFilter({ ...base, page: 4 }, 'status', ['paid']).page, 1);
assert.equal(q.nextSort({ ...base, page: 4 }, 'name').page, 1);
assert.equal(q.withPage(base, 3).page, 3);
assert.deepEqual(q.clearCriteria(q.withFilter(q.withSearch(base, 'z'), 'status', ['paid'])).filters, {});
assert.deepEqual(q.activeFilters(q.withFilter(base, 'status', ['paid']), schema), [{ key: 'status', label: 'Status', value: 'paid', valueLabel: 'Paid' }]);

// ── paging over loaded rows ───────────────────────────────────────────────────────────────
const page2 = q.applyQuery(rows, q.withPage(base, 2), schema);
assert.deepEqual(ids(page2.rows), ['c', 'd']);
assert.deepEqual([page2.page, page2.pages, page2.first, page2.last, page2.matched, page2.loaded], [2, 3, 3, 4, 5, 5]);
assert.equal(q.applyQuery(rows, q.withPage(base, 99), schema).page, 3, 'an out-of-range page is clamped');
const none = q.applyQuery(rows, q.withSearch(base, 'zzz'), schema);
assert.deepEqual([none.rows.length, none.matched, none.first, none.last, none.pages], [0, 0, 0, 0, 1]);

// ── URL round trip ────────────────────────────────────────────────────────────────────────
const full = q.withPage(q.nextSort(q.nextSort(q.withFilter(q.withSearch(q.emptyQuery(10), 'chitra'), 'status', ['paid', 'due']), 'amount'), 'amount'), 3);
const params = q.queryToSearchParams(full);
assert.equal(params.toString(), 'q=chitra&f.status=paid%2Cdue&sort=-amount&page=3&size=10');
assert.deepEqual(q.queryFromSearchParams(new URLSearchParams(params.toString()), schema), full);
assert.equal(q.queryToSearchParams(q.emptyQuery()).toString(), '', 'defaults serialise to nothing');
assert.deepEqual(q.queryFromSearchParams(new URLSearchParams('f.evil=1&sort=bogus&page=abc&size=0'), schema), q.emptyQuery(), 'unknown keys and junk are dropped');

// ── honest coverage ───────────────────────────────────────────────────────────────────────
const win = { matched: 140, page: 2, pages: 6, first: 26, last: 50 };
const complete = q.describeCoverage({ loaded: 140, authoritativeTotal: 140 }, win, false);
assert.equal(complete.complete, true);
assert.equal(complete.rangeText, 'Showing 26\u201350 of 140');
assert.equal(complete.pageText, 'Page 2 of 6');
assert.equal(complete.note, null);
const finalPage = q.describeCoverage({ loaded: 140, hasMore: false }, win, false);
assert.equal(finalPage.complete, true, 'hasMore=false with no total still means every record is loaded');
const partial = q.describeCoverage({ loaded: 140, authoritativeTotal: 1234 }, win, false);
assert.equal(partial.complete, false);
assert.equal(partial.pageText, 'Page 2 of 6 loaded');
assert.equal(partial.rangeText, 'Showing 26\u201350 of 140 loaded records');
assert.equal(partial.total, 1234);
assert.match(partial.note, /Loaded 140 of 1,234 records/);
const unknown = q.describeCoverage({ loaded: 140 }, win, false);
assert.equal(unknown.complete, false, 'an unknown total is never presented as complete');
assert.equal(unknown.total, null);
assert.match(unknown.note, /More records may exist/);
const more = q.describeCoverage({ loaded: 140, authoritativeTotal: 140, hasMore: true }, win, false);
assert.equal(more.complete, false, 'a continuation token overrides a total equal to the loaded count');
const contradiction = q.describeCoverage({ loaded: 140, authoritativeTotal: 100 }, win, false);
assert.equal(contradiction.total, null, 'a total below the loaded count contradicts itself and is not shown');
assert.equal(q.describeCoverage({ loaded: 140, authoritativeTotal: 1234 }, win, true).rangeText, 'Showing 26\u201350 of 140 matching loaded records');
assert.equal(q.describeCoverage({ loaded: 0, authoritativeTotal: 0 }, { matched: 0, page: 1, pages: 1, first: 0, last: 0 }, false).rangeText, 'No matching records');

// ── export: permissions, scope, provenance ────────────────────────────────────────────────
const columns = [
  { key: 'id', header: 'ID', value: r => r.id },
  { key: 'name', header: 'Name', value: r => r.name },
  { key: 'phone', header: 'Phone', value: r => r.phone, requires: 'contact.phone' },
  { key: 'amount', header: 'Amount', value: r => r.amount },
];
const filteredQuery = q.withFilter(q.withSearch(base, 'chitra'), 'status', ['paid']);
const request = {
  title: 'Customer list', scope: 'filtered', rows: rows.slice(2, 3), columns, query: filteredQuery, schema,
  coverage: { loaded: 5, authoritativeTotal: 400 }, matched: 1,
  provenance: { source: 'Workspace customers (loaded in this browser)', dataset: 'contacts.list', loadedAt: 1700000000 },
  permissions: { export: true, exportAll: true, fields: ['contact.phone'] }, now: Date.UTC(2026, 0, 2, 3, 4, 5),
};
const built = x.buildCsvExport(request);
assert.equal(built.ok, true);
assert.equal(built.filename, 'customer-list_2026-01-02.csv');
const lines = built.content.split('\r\n');
assert.equal(lines[0], '# Customer list');
assert.ok(lines.includes('# Exported: 2026-01-02T03:04:05.000Z'));
assert.ok(lines.includes('# Scope: all loaded rows matching the criteria'));
assert.ok(lines.includes('# Loaded rows matching criteria: 1 of 5 loaded'));
assert.ok(lines.includes('# Dataset total (server-confirmed): 400'));
assert.ok(lines.some(l => l.startsWith('# Completeness: INCOMPLETE')), 'a partial dataset is flagged inside the file');
assert.ok(lines.includes('# Search: chitra'));
assert.ok(lines.includes('# Filters: Status = Paid'));
assert.ok(lines.includes('# Source: Workspace customers (loaded in this browser) (contacts.list)'));
assert.ok(lines.includes('# Data loaded: 2023-11-14T22:13:20.000Z'));
assert.ok(lines.includes('ID,Name,Phone,Amount'));
assert.ok(lines.includes("c,Chitra 10,'=cmd|calc,"), 'formula-looking cells are neutralised: ' + lines.join('|'));
assert.equal(built.manifest.complete, false);
assert.deepEqual([built.manifest.rowCount, built.manifest.loaded, built.manifest.authoritativeTotal, built.manifest.scope], [1, 5, 400, 'filtered']);
assert.deepEqual(built.manifest.columns, ['ID', 'Name', 'Phone', 'Amount']);
const completeFile = x.buildCsvExport({ ...request, coverage: { loaded: 5, authoritativeTotal: 5 } });
assert.equal(completeFile.manifest.complete, true);
assert.ok(completeFile.content.includes('# Completeness: complete'));
// permissions
assert.equal(x.buildCsvExport({ ...request, permissions: { export: false } }).ok, false, 'no export permission, no file');
const noAll = x.buildCsvExport({ ...request, permissions: { export: true, fields: [] } });
assert.equal(noAll.ok, false, 'exporting every matching row needs exportAll');
const pageOnly = x.buildCsvExport({ ...request, scope: 'page', permissions: { export: true, fields: [] } });
assert.equal(pageOnly.ok, true);
assert.ok(pageOnly.content.split('\r\n').includes('ID,Name,Amount'), 'a column the caller may not see is withheld from the header');
assert.ok(!pageOnly.content.includes('=cmd'), 'withheld values never reach the file');
assert.deepEqual(pageOnly.manifest.withheldColumns, ['Phone']);
assert.ok(pageOnly.content.includes('# Columns withheld by permission: Phone'));
assert.equal(x.buildCsvExport({ ...request, columns: [columns[2]], permissions: { export: true, exportAll: true, fields: [] } }).ok, false);
assert.equal(x.exportDenied({ permissions: { export: true }, scope: 'selected' }), null);
// cell quoting and injection
assert.equal(x.csvCell('a,b'), '"a,b"');
assert.equal(x.csvCell('say "hi"'), '"say ""hi"""');
assert.equal(x.csvCell('line\nbreak'), '"line\nbreak"');
for (const lead of ['=1+1', '+1', '-1', '@SUM(A1)', '\tx']) assert.equal(x.csvCell(lead).startsWith("'"), true, lead);
assert.equal(x.csvCell(-5), '-5', 'a real negative number is not rewritten');
assert.equal(x.csvCell(null), '');
// provenance lines cannot be broken out of by user-controlled text
const injected = x.buildCsvExport({ ...request, scope: 'page', query: q.withSearch(base, 'x\r\n=HYPERLINK("http://e")'), permissions: { export: true, fields: [] } });
assert.ok(injected.content.split('\r\n').every(line => !line.startsWith('=HYPERLINK')), 'a newline in the search text cannot start a new row');

// ── source contract: accessible markup ────────────────────────────────────────────────────
const read = p => readFileSync(p, 'utf8');
const table = read('src/components/ui/Table.tsx');
assert.ok(has(table, 'aria-sort={col.onSort ?'), 'sortable headers expose aria-sort');
assert.ok(has(table, 'data-table-sort-status') && has(table, 'role="status"'), 'sort changes are announced');
assert.ok(has(table, 'rowLabel?.(item)'), 'row checkboxes can carry a human name');
assert.ok(has(table, 'aria-hidden="true" data-sort-indicator'), 'the sort glyph is decorative');
const pagination = read('src/components/ui/Pagination.tsx');
assert.ok(has(pagination, 'summary.pageText') && has(pagination, 'summary?.note') && has(pagination, 'summary.rangeText'));
const toolbar = read('src/components/ui/FilterToolbar.tsx');
assert.ok(has(toolbar, 'role="search"') && has(toolbar, 'aria-label={ariaLabel}'));
assert.ok(has(toolbar, "ariaLabel={'Remove filter ' + chip.label + ': ' + chip.valueLabel}"), 'filter chips name what they remove');
assert.ok(has(toolbar, 'role="status"') && has(toolbar, 'aria-live="polite"'));
assert.ok(has(toolbar, 'aria-label="Active filters"'));
assert.doesNotMatch(toolbar, /<button[\s>]/, 'FilterToolbar uses the shared Button');
const queryTable = read('src/components/ui/QueryTable.tsx');
assert.ok(has(queryTable, 'describeCoverage(') && has(queryTable, 'buildCsvExport(') && has(queryTable, 'exportDenied('));
assert.ok(has(queryTable, "role={exportNote.kind === 'alert' ? 'alert' : 'status'}"));
assert.ok(has(queryTable, 'const selectedCount = selectedRows.length;'), 'selection exports count only matching loaded rows');
assert.ok(has(queryTable, "summary.complete ? 'No records' : 'No records in the loaded data'"), 'partial empty data has explicit scope');
assert.ok(has(queryTable, 'onExported?.(built.manifest)'), 'the manifest, not row data, goes to the audit callback');
assert.doesNotMatch(queryTable, /<button[\s>]/);
const index = read('src/components/ui/index.ts');
assert.ok(has(index, "FilterToolbar } from './FilterToolbar'") && has(index, "QueryTable } from './QueryTable'"));
console.log('Data tables: query model, honest coverage, export provenance and permissions, accessible markup passed.');
