import { useMemo, useState } from 'react';
import Button from '../../ui/Button';
import Table, { type Column } from '../../ui/Table';
import { PAGE_SIZE, TREE_MAX_CHILDREN, TREE_MAX_DEPTH, firstRowSet, maskSensitive, pageSlice, toJsonExport, toSafeCsv, treeEntries } from '../../../lib/wsAiAccess';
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
const EXPORT_MAX_CHARS = 2_000_000;
/** Result preview for untrusted tool output. Secret-looking values are masked first; the table, the JSON tree and both exports all use the masked copy. */
export default function AiResult({ data, name, truncated = false }: { data: unknown; name: string; truncated?: boolean }) {
  const [page, setPage] = useState(0);
  const [mode, setMode] = useState<'table' | 'json'>('table');
  const masked = useMemo(() => maskSensitive(data), [data]);
  const rowSet = useMemo(() => firstRowSet(masked), [masked]);
  const jsonText = useMemo(() => toJsonExport(masked, EXPORT_MAX_CHARS + 1), [masked]);
  const exportClipped = jsonText.length > EXPORT_MAX_CHARS;
  const paged = rowSet ? pageSlice(rowSet.rows, page) : null;
  const showTable = mode === 'table' && !!rowSet && !!paged;
  const columns: Column<Record<string, unknown>>[] = Object.keys(paged?.rows[0] ?? {}).map(k => ({ key: k, header: k, render: (r: Record<string, unknown>) => cell(r[k]) }));
  return <div aria-label="Result preview">
    {truncated && <p role="status" className="aiw-banner">The server truncated this output. Narrow the request to see the rest.</p>}
    {exportClipped && <p role="status" className="aiw-banner">This result is larger than {EXPORT_MAX_CHARS.toLocaleString()} characters, so Export JSON is turned off. Narrow the request.</p>}
    <p>
      {rowSet && <><Button size="sm" aria-pressed={showTable} onClick={() => setMode('table')}>Table</Button>{' '}</>}
      <Button size="sm" aria-pressed={!showTable} onClick={() => setMode('json')}>JSON</Button>{' '}
      <Button size="sm" icon="download" disabled={exportClipped} onClick={() => downloadText(`${safeName(name)}.json`, jsonText, 'application/json;charset=utf-8')}>Export JSON</Button>{' '}
      {rowSet && <Button size="sm" icon="download" onClick={() => downloadText(`${safeName(name)}.csv`, toSafeCsv(rowSet.rows), 'text/csv;charset=utf-8')}>Export CSV</Button>}
    </p>
    {showTable && paged && rowSet && <>
      <Table<Record<string, unknown>> ariaLabel={`${rowSet.key} results`} caption={`${rowSet.key} (${rowSet.rows.length} rows)`}
        keyField="__row" columns={columns} data={paged.rows.map((r, i) => ({ ...r, __row: `${paged.page}-${i}` }))} />
      <Button size="sm" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)}>Previous</Button>{' '}
      <span>Page {paged.page + 1} of {paged.pages} ({PAGE_SIZE} per page)</span>{' '}
      <Button size="sm" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)}>Next</Button>
    </>}
    {!showTable && <ul className="aiw-tree" aria-label="Result as a JSON tree"><Tree label="result" value={masked} depth={0} /></ul>}
    <p className="aiw-meta">Tree view shows up to {TREE_MAX_CHILDREN} entries per level and {TREE_MAX_DEPTH} levels. Export JSON contains everything.</p>
    <style jsx>{`
      .aiw-tree,.aiw-tree :global(ul){list-style:none;margin:0;padding-left:16px;overflow:auto;font-family:var(--font-mono,monospace);font-size:.9em}
      .aiw-tree :global(.aiw-k){font-weight:600}
      .aiw-tree :global(summary){cursor:pointer;min-height:28px}
    `}</style>
  </div>;
}
