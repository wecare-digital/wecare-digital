/**
 * QueryTable: the existing Table, driven by one DataQuery.
 *
 * It composes FilterToolbar (search, filters, chips), Table (accessible sort headers) and
 * Pagination (honest counts) over rows that are already loaded, and optionally offers an export
 * that records what it contains. It adds no data fetching. A server-paged source tells it how
 * much exists through `coverage`, and every count it shows says "loaded" unless the dataset is
 * complete.
 *
 * Export is offered only when the caller passes `exportConfig`, and each scope is offered only
 * when `permissions` allow it. The built file carries scope, filters, timestamp and provenance
 * (src/lib/dataExport.ts); `onExported` receives the manifest so the page can write an audit entry.
 */
import React, { useMemo, useState } from 'react';
import Button from './Button';
import FilterToolbar from './FilterToolbar';
import Pagination from './Pagination';
import Table, { type Column } from './Table';
import {
  applyQuery, describeCoverage, hasCriteria, matchRows, nextSort, sortDirectionFor, withPage,
  type DataCoverage, type DataQuery, type DataSchema,
} from '../../lib/dataQuery';
import {
  buildCsvExport, exportDenied, type ExportColumn, type ExportManifest, type ExportPermissions, type ExportProvenance, type ExportScope,
} from '../../lib/dataExport';

export type QueryColumn<T> = Omit<Column<T>, 'onSort' | 'sortDirection'> & {
  /** Key into schema.sorts. Present means the header is a sort button. */
  sortKey?: string;
};

export interface QueryTableExport<T> {
  title: string;
  columns: ReadonlyArray<ExportColumn<T>>;
  provenance: ExportProvenance;
  permissions: ExportPermissions;
  /** Called with the manifest after a file is produced, for an audit record. Never receives row data. */
  onExported?: (manifest: ExportManifest) => void;
}

export interface QueryTableProps<T extends Record<string, unknown>> {
  rows: readonly T[];
  keyField: keyof T;
  columns: ReadonlyArray<QueryColumn<T>>;
  schema: DataSchema<T>;
  query: DataQuery;
  onQueryChange: (query: DataQuery) => void;
  coverage: DataCoverage;
  ariaLabel: string;
  loading?: boolean;
  emptyMessage?: React.ReactNode;
  searchLabel?: string;
  searchPlaceholder?: string;
  selectedIds?: Set<string>;
  onSelect?: (id: string) => void;
  onSelectAll?: (selected: boolean) => void;
  rowLabel?: (row: T) => string | undefined;
  exportConfig?: QueryTableExport<T>;
}

function download(filename: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function QueryTable<T extends Record<string, unknown>>({
  rows, keyField, columns, schema, query, onQueryChange, coverage, ariaLabel, loading = false, emptyMessage,
  searchLabel, searchPlaceholder, selectedIds, onSelect, onSelectAll, rowLabel, exportConfig,
}: QueryTableProps<T>) {
  const [exportNote, setExportNote] = useState<{ kind: 'status' | 'alert'; text: string } | null>(null);
  const result = useMemo(() => applyQuery(rows, query, schema), [rows, query, schema]);
  const filtered = hasCriteria(query);
  const summary = describeCoverage({ ...coverage, loaded: rows.length }, result, filtered);
  const tableColumns: Column<T>[] = columns.map(({ sortKey, ...column }) => sortKey
    ? { ...column, sortIndicator: column.sortIndicator ?? true, onSort: () => onQueryChange(nextSort(query, sortKey)), sortDirection: sortDirectionFor(query, sortKey) }
    : column);

  const selectedRows = selectedIds?.size ? matchRows(rows, query, schema).filter(row => selectedIds.has(String(row[keyField]))) : [];
  const runExport = (scope: ExportScope) => {
    if (!exportConfig) return;
    const matchedRows = scope === 'page' ? result.rows
      : scope === 'selected' ? selectedRows
        : matchRows(rows, query, schema);
    const built = buildCsvExport({
      title: exportConfig.title, scope, rows: matchedRows, columns: exportConfig.columns, query, schema,
      coverage: { ...coverage, loaded: rows.length }, matched: result.matched,
      provenance: exportConfig.provenance, permissions: exportConfig.permissions,
    });
    if (!built.ok) { setExportNote({ kind: 'alert', text: built.reason }); return; }
    download(built.filename, built.content, built.mimeType);
    exportConfig.onExported?.(built.manifest);
    setExportNote({
      kind: 'status',
      text: 'Exported ' + built.manifest.rowCount + ' row' + (built.manifest.rowCount === 1 ? '' : 's') + ' to ' + built.filename
        + (built.manifest.complete ? '.' : '. The file is marked incomplete: it holds loaded records only.'),
    });
  };

  const may = (scope: ExportScope) => !!exportConfig && exportDenied({ permissions: exportConfig.permissions, scope }) === null;
  const selectedCount = selectedRows.length;
  const actions = exportConfig && may('page') ? (
    <>
      <Button variant="secondary" size="sm" glyph={false} disabled={loading || result.rows.length === 0} onClick={() => runExport('page')}>Export page</Button>
      {selectedCount > 0 && may('selected') && <Button variant="secondary" size="sm" glyph={false} disabled={loading} onClick={() => runExport('selected')}>Export {selectedCount} selected</Button>}
      {may('filtered') && <Button variant="secondary" size="sm" glyph={false} disabled={loading || result.matched === 0} onClick={() => runExport('filtered')}>
        Export all {summary.complete ? '' : 'loaded '}matching
      </Button>}
    </>
  ) : undefined;

  return (
    <div data-query-table="">
      <FilterToolbar schema={schema} query={query} onChange={onQueryChange} ariaLabel={ariaLabel + ' filters'}
        searchLabel={searchLabel} searchPlaceholder={searchPlaceholder} statusText={loading ? '' : summary.rangeText} actions={actions} disabled={loading} />
      {exportNote && <p role={exportNote.kind === 'alert' ? 'alert' : 'status'} data-export-note="" style={{ margin: '8px 0 0', fontSize: 'var(--text-sm)' }}>{exportNote.text}</p>}
      <Table<T> columns={tableColumns} data={result.rows as T[]} keyField={keyField} ariaLabel={ariaLabel} loading={loading}
        emptyMessage={emptyMessage ?? (filtered ? 'No loaded records match these filters' : summary.complete ? 'No records' : 'No records in the loaded data')}
        selectable={!!onSelectAll} selectedIds={selectedIds} onSelect={onSelect} onSelectAll={onSelectAll} rowLabel={rowLabel} />
      {!loading && (result.pages > 1 || summary.note) && (
        <div style={{ marginTop: 12 }}>
          <Pagination currentPage={result.page} totalPages={result.pages} summary={summary} ariaLabel={ariaLabel + ' pagination'}
            onPageChange={page => onQueryChange(withPage(query, page))} />
        </div>
      )}
    </div>
  );
}

export default QueryTable;
