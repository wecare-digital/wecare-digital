/**
 * Shared filter toolbar for staff data tables. It renders a DataQuery (src/lib/dataQuery.ts):
 * a search field, one select per filter that lists options, removable chips for what is active,
 * a clear-all action, and a polite status line for the result count.
 *
 * It owns no data. Every change goes through `onChange` as a new query, which resets the page.
 * The count text comes from the caller (describeCoverage) so the toolbar cannot overstate it.
 */
import React from 'react';
import Button from './Button';
import Select from './Select';
import WorkspaceSearchField from './WorkspaceSearchField';
import {
  activeFilters, clearCriteria, hasCriteria, withFilter, withoutFilter, withSearch,
  type DataQuery, type DataSchema,
} from '../../lib/dataQuery';

export interface FilterToolbarProps<T> {
  schema: DataSchema<T>;
  query: DataQuery;
  onChange: (query: DataQuery) => void;
  /** Accessible name for the whole toolbar, such as "Customer filters". */
  ariaLabel: string;
  searchLabel?: string;
  searchPlaceholder?: string;
  /** Result count text announced politely, for example summary.rangeText. */
  statusText?: string;
  /** Right-hand actions, such as an export button. */
  actions?: React.ReactNode;
  disabled?: boolean;
}

function FilterToolbar<T>({ schema, query, onChange, ariaLabel, searchLabel = 'Search', searchPlaceholder, statusText, actions, disabled = false }: FilterToolbarProps<T>) {
  const chips = activeFilters(query, schema);
  const selectable = Object.entries(schema.filters ?? {}).filter(([, definition]) => definition.options?.length);
  return (
    <div role="search" aria-label={ariaLabel} data-filter-toolbar="">
      <div data-filter-toolbar-row="" style={rowStyle}>
        {schema.searchText && (
          <WorkspaceSearchField label={searchLabel} placeholder={searchPlaceholder} value={query.search} disabled={disabled}
            onChange={value => onChange(withSearch(query, value))} style={{ flex: '1 1 240px', minWidth: 0 }} />
        )}
        {selectable.map(([key, definition]) => (
          <Select key={key} label={definition.label} value={query.filters[key]?.[0] ?? ''} disabled={disabled}
            style={{ flex: '0 1 200px', minWidth: 0 }}
            options={[{ value: '', label: 'All ' + definition.label.toLowerCase() }, ...(definition.options ?? [])]}
            onChange={value => onChange(value ? withFilter(query, key, [value]) : withoutFilter(query, key))} />
        ))}
        {actions ? <div data-filter-toolbar-actions="" style={{ marginInlineStart: 'auto', display: 'flex', gap: 8 }}>{actions}</div> : null}
      </div>
      {chips.length > 0 && (
        <ul aria-label="Active filters" data-filter-chips="" style={chipListStyle}>
          {chips.map(chip => (
            <li key={chip.key + '=' + chip.value}>
              <Button variant="secondary" size="sm" glyph={false} disabled={disabled}
                ariaLabel={'Remove filter ' + chip.label + ': ' + chip.valueLabel}
                onClick={() => onChange(withFilter(query, chip.key, (query.filters[chip.key] ?? []).filter(value => value !== chip.value)))}>
                {chip.label}: {chip.valueLabel} <span aria-hidden="true">{'\u00D7'}</span>
              </Button>
            </li>
          ))}
          <li>
            <Button variant="ghost" size="sm" glyph={false} disabled={disabled} onClick={() => onChange(clearCriteria(query))}>Clear all</Button>
          </li>
        </ul>
      )}
      {chips.length === 0 && hasCriteria(query) && (
        <p style={{ margin: '8px 0 0' }}><Button variant="ghost" size="sm" glyph={false} disabled={disabled} onClick={() => onChange(clearCriteria(query))}>Clear search</Button></p>
      )}
      {statusText !== undefined && <p role="status" aria-live="polite" aria-atomic="true" data-filter-status="" style={statusStyle}>{statusText}</p>}
    </div>
  );
}

const rowStyle: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 };
const chipListStyle: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, listStyle: 'none', margin: '8px 0 0', padding: 0 };
const statusStyle: React.CSSProperties = { margin: '8px 0 0', fontSize: 'var(--text-sm)', color: 'var(--text-muted)' };

export default FilterToolbar;
