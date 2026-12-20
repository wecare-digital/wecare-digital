import {tableRowShortcut} from '../../lib/recordPresentation';
/**
 * Reusable Table Component
 */

import React from 'react';
import DataLoading from './DataLoading';
import EmptyState from './EmptyState';
import Checkbox from './Checkbox';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  /** Accessible name for the header cell, for columns with an empty or icon-only header. */
  headerAriaLabel?: string;
  render?: (item: T, index: number) => React.ReactNode;
  width?: string;
  /** Staff data columns opt in to logical-end alignment and tabular digits. */
  align?: 'start' | 'end';
  /** Optional class names for the header and body cells of this column. */
  headerClassName?: string;
  cellClassName?: string;
  /** Renders this column's body cells as row headers (th scope="row"). */
  rowHeader?: boolean;
  /** Optional accessible name for a row-header cell. */
  cellAriaLabel?: (item: T) => string | undefined;
  /** Adds data-label (the header text) to body cells, for stacked mobile layouts. */
  dataLabel?: boolean;
  /** Makes the header a sort button. Pair with sortDirection so the header exposes aria-sort. */
  onSort?: () => void;
  sortDirection?: 'asc' | 'desc' | null;
  /** Draws the shared sort glyph (hidden from assistive technology; aria-sort carries the state). Leave off when the header already draws its own. */
  sortIndicator?: boolean;
  /** Plain-text column name for the sort announcement when the header is not a string. */
  sortLabel?: string;
  /** Extra attributes for this column's body cells (title, onDoubleClick, onClick, style). */
  cellProps?: (item: T) => React.TdHTMLAttributes<HTMLTableCellElement>;
}

export interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
  keyField: keyof T;
  selectable?: boolean;
  selectedIds?: Set<string>;
  onSelect?: (id: string) => void;
  onSelectAll?: (selected: boolean) => void;
  /** Pass null when the caller renders its own state outside the table. */
  emptyMessage?: React.ReactNode;
  loading?: boolean;
  appearance?: 'workspace' | 'public';
  ariaLabel?: string;
  /** Optional class names for the scroll region, table and body rows. */
  regionClassName?: string;
  tableClassName?: string;
  rowClassName?: (item: T) => string | undefined;
  /** Optional pointer shortcut for opening a row. Keep a keyboard path inside the row too. */
  onRowClick?: (item: T) => void;
  /** Optional detail row rendered directly below a data row. Return null/false for rows that are collapsed. */
  renderExpandedRow?: (item: T) => React.ReactNode;
  /** Optional class name for the detail row. */
  expandedRowClassName?: string;
  /** Optional class name for the empty and loading state cell. */
  stateClassName?: string;
  /** Optional text for the loading state. Defaults to "Loading...". */
  loadingMessage?: string;
  /** Optional visible table caption. */
  caption?: React.ReactNode;
  captionClassName?: string;
  /** Keeps the header row for assistive technology but hides it visually (key/value tables). */
  hideHeader?: boolean;
  /** Optional footer cell content rendered in a tfoot row spanning every column. */
  footer?: React.ReactNode;
  footerClassName?: string;
  /** Accessible name for a row selection checkbox, so it reads "Select Asha Rao" rather than "Select row 7f3a...". */
  rowLabel?: (item: T) => string | undefined;
}

function Table<T extends Record<string, any>>({
  columns,
  data,
  keyField,
  selectable = false,
  selectedIds = new Set(),
  onSelect,
  onSelectAll,
  emptyMessage = 'No data found',
  loading = false,
  appearance = 'workspace',
  ariaLabel = 'Data table',
  regionClassName,
  tableClassName,
  rowClassName,
  onRowClick,
  renderExpandedRow,
  expandedRowClassName,
  stateClassName,
  loadingMessage = 'Loading...',
  caption,
  captionClassName,
  hideHeader = false,
  footer,
  footerClassName,
  rowLabel,
}: TableProps<T>) {
  const publicAppearance = appearance === 'public';
  const allSelected = data.length > 0 && data.every(item => selectedIds.has(String(item[keyField])));
  const mixed = !publicAppearance && !loading && !allSelected && data.some(item => selectedIds.has(String(item[keyField])));
  const selectionDisabled = loading || !data.length || !onSelectAll;
  const alignment = (col: Column<T>) => !publicAppearance ? col.align : undefined;
  // aria-sort changes are not announced by themselves. One polite status line names the active sort.
  const sorted = columns.find(col => col.onSort && col.sortDirection);
  const sortAnnouncement = columns.some(col => col.onSort)
    ? sorted ? 'Sorted by ' + (sorted.sortLabel ?? sorted.headerAriaLabel ?? (typeof sorted.header === 'string' ? sorted.header : sorted.key)) + ', ' + (sorted.sortDirection === 'asc' ? 'ascending' : 'descending') : 'Not sorted'
    : '';

  return (
    <div data-workspace-table-frame={publicAppearance ? undefined : ''} data-public-table-frame={publicAppearance ? '' : undefined} style={publicAppearance ? undefined : { background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
      <div data-workspace-table-region={publicAppearance ? undefined : ''} data-public-table-region={publicAppearance ? '' : undefined} role="region" className={regionClassName} aria-label={ariaLabel} tabIndex={0} style={{ overflowX: 'auto' }}>
        <table className={tableClassName} data-workspace-table={publicAppearance ? undefined : ''} data-public-table={publicAppearance ? 'standard' : undefined} aria-label={ariaLabel} aria-busy={publicAppearance ? undefined : loading} style={publicAppearance ? { minWidth: 'min(100%, 280px)' } : { width: '100%', borderCollapse: 'collapse', minWidth: '600px' }}>
          {caption ? <caption className={captionClassName}>{caption}</caption> : null}
          <thead style={hideHeader ? visuallyHidden : undefined}>
            <tr style={publicAppearance ? undefined : { background: 'var(--status-queued-bg)' }}>
              {selectable && (
                <th scope="col" style={publicAppearance ? undefined : thStyle}>
                  <Checkbox aria-label="Select all rows" checked={allSelected}
                    disabled={selectionDisabled || undefined} indeterminate={mixed}
                    onChange={e => onSelectAll?.(e.target.checked)} />
                </th>
              )}
              {columns.map(col => (
                <th scope="col" key={col.key} className={col.headerClassName} aria-label={col.headerAriaLabel} aria-sort={col.onSort ? (col.sortDirection === 'asc' ? 'ascending' : col.sortDirection === 'desc' ? 'descending' : 'none') : undefined} data-workspace-align={alignment(col)} style={{ ...(publicAppearance ? {} : thStyle), width: col.width }}>{col.onSort ? <button type="button" data-public-ui="" onClick={col.onSort} style={sortButtonStyle}>{col.header}{col.sortIndicator ? <span aria-hidden="true" data-sort-indicator={col.sortDirection ?? 'none'} style={sortIndicatorStyle}>{col.sortDirection === 'asc' ? '\u25B2' : col.sortDirection === 'desc' ? '\u25BC' : '\u21C5'}</span> : null}</button> : col.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns.length + (selectable ? 1 : 0)} className={stateClassName} style={stateClassName ? undefined : emptyStyle}><DataLoading label={loadingMessage} /></td></tr>
            ) : data.length === 0 && emptyMessage !== null ? (
              <tr><td colSpan={columns.length + (selectable ? 1 : 0)} className={stateClassName} style={stateClassName ? undefined : emptyStyle}>{typeof emptyMessage === 'string' && !stateClassName ? <EmptyState title={emptyMessage} compact /> : emptyMessage}</td></tr>
            ) : (
              data.map((item, rowIndex) => {
                const expanded = renderExpandedRow?.(item);
                return (
                <React.Fragment key={String(item[keyField])}>
                <tr className={rowClassName?.(item)} onClick={onRowClick ? event => { if (tableRowShortcut(event)) onRowClick(item); } : undefined} style={publicAppearance ? undefined : { borderBottom: '1px solid var(--border)', ...(onRowClick ? { cursor: 'pointer' } : {}) }}>
                  {selectable && (
                    <td style={publicAppearance ? undefined : tdStyle} onClick={onRowClick ? e => e.stopPropagation() : undefined}>
                      <Checkbox aria-label={rowLabel?.(item) ? 'Select ' + rowLabel(item) : "Select row " + String(item[keyField])} checked={selectedIds.has(String(item[keyField]))} disabled={!onSelect || undefined} onChange={() => onSelect?.(String(item[keyField]))} />
                    </td>
                  )}
                  {columns.map(col => {
                    const content = col.render ? col.render(item, rowIndex) : item[col.key];
                    const extra = col.cellProps?.(item);
                    const className = [col.cellClassName,extra?.className].filter(Boolean).join(' ') || undefined;
                    const style = publicAppearance ? extra?.style : {...tdStyle,...extra?.style};
                    return col.rowHeader
                      ? <th scope="row" key={col.key} {...extra} className={className} aria-label={col.cellAriaLabel?.(item) ?? extra?.['aria-label']} data-label={col.dataLabel && typeof col.header === 'string' ? col.header : undefined} data-workspace-align={alignment(col)} style={style}>{content}</th>
                      : <td key={col.key} {...extra} className={className} data-label={col.dataLabel && typeof col.header === 'string' ? col.header : undefined} data-workspace-align={alignment(col)} style={style}>{content}</td>;
                  })}
                </tr>
                {expanded ? <tr className={expandedRowClassName}><td colSpan={columns.length + (selectable ? 1 : 0)} style={publicAppearance ? undefined : tdStyle}>{expanded}</td></tr> : null}
                </React.Fragment>
                );
              })
            )}
          </tbody>
          {footer ? <tfoot className={footerClassName}><tr><td colSpan={columns.length + (selectable ? 1 : 0)}>{footer}</td></tr></tfoot> : null}
        </table>
      </div>
      {sortAnnouncement ? <div role="status" aria-live="polite" aria-atomic="true" data-table-sort-status="" style={visuallyHidden}>{sortAnnouncement}</div> : null}
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '12px 16px', textAlign: 'start', borderBottom: '1px solid var(--border)',
  fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase',
};

const tdStyle: React.CSSProperties = {
  padding: '12px 16px', fontSize: 'var(--text-md)',
};

const visuallyHidden: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0,
};

const sortButtonStyle: React.CSSProperties = {
  font: 'inherit', color: 'inherit', textTransform: 'inherit', fontWeight: 'inherit', background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'inherit',
};

const sortIndicatorStyle: React.CSSProperties = {
  marginInlineStart: 6, fontSize: '0.75em', opacity: 0.7,
};
const emptyStyle: React.CSSProperties = {
  padding: '40px', textAlign: 'center', color: 'var(--text-muted)',
};

export default Table;
