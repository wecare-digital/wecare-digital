import { useState } from 'react';
import Button from '../../ui/Button';
import Table, { type Column } from '../../ui/Table';
import { PAGE_SIZE, TREE_MAX_DEPTH, firstRowSet, pageSlice, toJsonExport, toSafeCsv, treeEntries } from '../../../lib/wsAiAccess';
const cell = (v: unknown) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? ''));
/** Client-side download. The text exists only in memory and the object URL is revoked straight away. */
export function downloadText(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}
const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 64) || 'result';
/** Collapsible JSON tree. Values render as React text (never HTML); depth and fan-out are bounded. */
function Tree({ label, value, depth }: { label: string; value: unknown; depth: number }) {
  const kids = treeEntries(value);
  const isContainer = value !== null && typeof value === 'object';
  if (!isContainer) return <li><span className="aiw-k">{label}</span>: <span>{typeof value === 'string' ? JSON.stringify(value) : String(value)}</span></li>;
  const total = Array.isArray(value) ? value.length : Object.keys(value as object).length;
  return <li>
    <details open={depth < 2}>
      <summary><span className="aiw-k">{label}</span> {Array.isArray(value) ? `[${total}]` : `{${total}}`}</summary>
      {depth >= TREE_MAX_DEPTH ? <p className="aiw-meta">Nested deeper than {TREE_MAX_DEPTH} levels. Export JSON to see all of it.</p> :
        <ul>{kids.map(([k, v]) => <Tree key={k} label={k} value={v} depth={depth + 1} />)}
          {total > kids.length && <li className="aiw-meta">{total - kids.length} more not shown. Export JSON to see all of it.</li>}</ul>}
    </details>
  </li>;
}
/** Result preview: a table for the first array of objects, a JSON tree for everything, plus JSON and CSV export. */
export default function AiResult({ data, name }: { data: unknown; name: string }) {
  const [page, setPage] = useState(0);
  const rowSet = firstRowSet(data);
  const paged = rowSet ? pageSlice(rowSet.rows, page) : null;
  const columns: Column<Record<string, unknown>>[] = Object.keys(paged?.rows[0] ?? {}).map(k => ({ key: k, header: k, render: (r: Record<string, unknown>) => cell(r[k]) }));
  return <div>
    <p>
      <Button size="sm" icon="download" onClick={() => downloadText(`${safeName(name)}.json`, toJsonExport(data), 'application/json;charset=utf-8')}>Export JSON</Button>{' '}
      {rowSet && <Button size="sm" icon="download" onClick={() => downloadText(`${safeName(name)}.csv`, toSafeCsv(rowSet.rows), 'text/csv;charset=utf-8')}>Export CSV</Button>}
    </p>
    {paged && rowSet && <>
      <Table<Record<string, unknown>> ariaLabel={`${rowSet.key} results`} caption={`${rowSet.key} (${rowSet.rows.length} rows)`}
        keyField="__row" columns={columns} data={paged.rows.map((r, i) => ({ ...r, __row: `${paged.page}-${i}` }))} />
      <Button size="sm" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)}>Previous</Button>{' '}
      <span>Page {paged.page + 1} of {paged.pages} ({PAGE_SIZE} per page)</span>{' '}
      <Button size="sm" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)}>Next</Button>
    </>}
    <h4>JSON</h4>
    <ul className="aiw-tree" aria-label="Result as a JSON tree"><Tree label="result" value={data} depth={0} /></ul>
    <style jsx>{`
      .aiw-tree,.aiw-tree :global(ul){list-style:none;margin:0;padding-left:16px;overflow:auto;font-family:var(--font-mono,monospace);font-size:.9em}
      .aiw-tree :global(.aiw-k){font-weight:600}
      .aiw-tree :global(summary){cursor:pointer;min-height:28px}
    `}</style>
  </div>;
}
