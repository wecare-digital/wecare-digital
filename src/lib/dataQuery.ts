/**
 * Shared query model for staff data tables: search, filters, sort and page, plus an honest
 * description of how much of the data the table actually holds.
 *
 * The model is pure (no React, no DOM) so a list screen, the filter toolbar, the pagination
 * summary and the export all read one object. It works on rows already loaded in the browser.
 * When the source is paged by a server, loaded rows are NOT the whole dataset, and every count
 * this module produces says so (see describeCoverage) instead of presenting "Page 1 of 3" as if
 * three pages were all that existed.
 */
import { epochMs } from './formatting.ts';
import { loadedPageWindow } from './recordPresentation.ts';

export type SortDirection = 'asc' | 'desc';

export interface DataQuery {
  search: string;
  /** Filter key to the selected values. A row matches a filter when it has ANY selected value. */
  filters: Record<string, string[]>;
  sort: { key: string; direction: SortDirection } | null;
  page: number;
  pageSize: number;
}

export interface FilterDefinition<T> {
  label: string;
  /** The value(s) a row has for this filter. Missing values never match a selected value. */
  accessor: (row: T) => string | number | boolean | null | undefined | ReadonlyArray<string | number | boolean | null | undefined>;
  /** Display labels for known values. Unlisted values display as themselves. */
  options?: ReadonlyArray<{ value: string; label: string }>;
}

export interface SortDefinition<T> {
  accessor: (row: T) => string | number | null | undefined;
  /** 'number' and 'date' compare numerically (dates by epoch). 'text' uses a numeric-aware collator. */
  type?: 'text' | 'number' | 'date';
}

export interface DataSchema<T> {
  /** Text a row is searched by. Omit to search nothing. */
  searchText?: (row: T) => string;
  filters?: Record<string, FilterDefinition<T>>;
  sorts?: Record<string, SortDefinition<T>>;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 500;

export function emptyQuery(pageSize: number = DEFAULT_PAGE_SIZE): DataQuery {
  return { search: '', filters: {}, sort: null, page: 1, pageSize: clampPageSize(pageSize) };
}

function clampPageSize(value: unknown): number {
  const n = typeof value === 'number' ? Math.trunc(value) : Number.NaN;
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;
}

function cleanValues(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue;
    const text = String(value).trim();
    if (text) seen.add(text);
  }
  return [...seen];
}

/** Repairs anything a URL, storage or a caller can hand over, and drops unknown keys when a schema is given. */
export function normalizeQuery<T>(input: Partial<DataQuery> | null | undefined, schema?: DataSchema<T>): DataQuery {
  const base = emptyQuery(clampPageSize(input?.pageSize));
  const filters: Record<string, string[]> = {};
  for (const [key, values] of Object.entries(input?.filters ?? {})) {
    if (schema?.filters && !Object.prototype.hasOwnProperty.call(schema.filters, key)) continue;
    const cleaned = cleanValues(values);
    if (cleaned.length) filters[key] = cleaned;
  }
  const sort = input?.sort;
  const sortable = sort && typeof sort.key === 'string' && (sort.direction === 'asc' || sort.direction === 'desc')
    && (!schema?.sorts || Object.prototype.hasOwnProperty.call(schema.sorts, sort.key));
  const page = typeof input?.page === 'number' && Number.isSafeInteger(input.page) && input.page >= 1 ? input.page : 1;
  return {
    ...base,
    search: typeof input?.search === 'string' ? input.search.trim().replace(/\s+/g, ' ').slice(0, 200) : '',
    filters,
    sort: sortable ? { key: sort.key, direction: sort.direction } : null,
    page,
  };
}

// Every mutation returns a new query and goes back to page 1, because the page the viewer was on
// may not exist under the new criteria.
export function withSearch(query: DataQuery, search: string): DataQuery {
  return normalizeQuery({ ...query, search, page: 1 });
}

export function withFilter(query: DataQuery, key: string, values: readonly string[]): DataQuery {
  return normalizeQuery({ ...query, filters: { ...query.filters, [key]: [...values] }, page: 1 });
}

export function withoutFilter(query: DataQuery, key: string): DataQuery {
  const rest = Object.fromEntries(Object.entries(query.filters).filter(([name]) => name !== key));
  return normalizeQuery({ ...query, filters: rest, page: 1 });
}

export function withPage(query: DataQuery, page: number): DataQuery {
  return normalizeQuery({ ...query, page });
}

export function clearCriteria(query: DataQuery): DataQuery {
  return { ...emptyQuery(query.pageSize), sort: query.sort };
}

/** none -> ascending -> descending -> none, the order assistive technology announces as aria-sort. */
export function nextSort(query: DataQuery, key: string): DataQuery {
  const current = query.sort?.key === key ? query.sort.direction : null;
  const sort = current === null ? { key, direction: 'asc' as const } : current === 'asc' ? { key, direction: 'desc' as const } : null;
  return normalizeQuery({ ...query, sort, page: 1 });
}

export function sortDirectionFor(query: DataQuery, key: string): SortDirection | null {
  return query.sort?.key === key ? query.sort.direction : null;
}

export function hasCriteria(query: DataQuery): boolean {
  return query.search !== '' || Object.keys(query.filters).length > 0;
}

export interface ActiveFilter {
  key: string;
  label: string;
  value: string;
  valueLabel: string;
}

export function activeFilters<T>(query: DataQuery, schema: DataSchema<T>): ActiveFilter[] {
  const out: ActiveFilter[] = [];
  for (const [key, values] of Object.entries(query.filters)) {
    const definition = schema.filters?.[key];
    if (!definition) continue;
    for (const value of values) {
      out.push({ key, label: definition.label, value, valueLabel: definition.options?.find(option => option.value === value)?.label ?? value });
    }
  }
  return out;
}

const collator = new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' });

function comparable(value: string | number | null | undefined, type: SortDefinition<unknown>['type']): string | number | null {
  if (value === null || value === undefined || value === '') return null;
  // Dates normalise epoch seconds, epoch milliseconds and ISO strings to one unit before comparing.
  if (type === 'date') return epochMs(value);
  if (type === 'number') {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return String(value);
}

function rowValues(value: ReturnType<FilterDefinition<unknown>['accessor']>): string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.filter(item => item !== null && item !== undefined).map(item => String(item));
}

/** Rows that match the search and every filter, sorted, with no paging applied. */
export function matchRows<T>(rows: readonly T[], query: DataQuery, schema: DataSchema<T>): T[] {
  const terms = query.search.toLowerCase().split(' ').filter(Boolean);
  const filters = Object.entries(query.filters).flatMap(([key, selected]) => {
    const definition = schema.filters?.[key];
    return definition ? [{ definition, selected }] : [];
  });
  let matched = rows.filter(row => {
    if (terms.length && schema.searchText) {
      const haystack = schema.searchText(row).toLowerCase();
      if (!terms.every(term => haystack.includes(term))) return false;
    }
    return filters.every(({ definition, selected }) => {
      const have = rowValues(definition.accessor(row));
      return selected.some(value => have.includes(value));
    });
  });
  const sort = query.sort ? { ...query.sort, definition: schema.sorts?.[query.sort.key] } : null;
  if (sort?.definition) {
    const { definition, direction } = sort;
    const sign = direction === 'asc' ? 1 : -1;
    // Index tiebreak keeps the sort stable for equal keys; missing values always sort last.
    matched = matched.map((row, index) => ({ row, index, key: comparable(definition.accessor(row), definition.type) }))
      .sort((a, b) => {
        if (a.key === null || b.key === null) return a.key === b.key ? a.index - b.index : a.key === null ? 1 : -1;
        const order = typeof a.key === 'number' && typeof b.key === 'number' ? a.key - b.key : collator.compare(String(a.key), String(b.key));
        return order === 0 ? a.index - b.index : order * sign;
      })
      .map(entry => entry.row);
  }
  return matched;
}

export interface QueryResult<T> {
  /** Rows on the requested page of the loaded, matching rows. */
  rows: T[];
  /** Loaded rows that match the search and filters. */
  matched: number;
  /** Rows the table holds before any criteria. */
  loaded: number;
  page: number;
  pages: number;
  first: number;
  last: number;
}

export function applyQuery<T>(rows: readonly T[], query: DataQuery, schema: DataSchema<T>): QueryResult<T> {
  const matched = matchRows(rows, query, schema);
  const window = loadedPageWindow(matched.length, query.pageSize, query.page);
  return {
    rows: matched.slice(window.first ? window.first - 1 : 0, window.last),
    matched: matched.length,
    loaded: rows.length,
    page: window.page,
    pages: window.pages,
    first: window.first,
    last: window.last,
  };
}

/** Default is page 1, no criteria, no sort: only the differences are serialised. */
export function queryToSearchParams(query: DataQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.search) params.set('q', query.search);
  for (const key of Object.keys(query.filters).sort()) params.set('f.' + key, query.filters[key].join(','));
  if (query.sort) params.set('sort', (query.sort.direction === 'desc' ? '-' : '') + query.sort.key);
  if (query.page > 1) params.set('page', String(query.page));
  if (query.pageSize !== DEFAULT_PAGE_SIZE) params.set('size', String(query.pageSize));
  return params;
}

export function queryFromSearchParams<T>(params: URLSearchParams, schema?: DataSchema<T>): DataQuery {
  const filters: Record<string, string[]> = {};
  params.forEach((value, name) => {
    if (name.startsWith('f.') && name.length > 2) filters[name.slice(2)] = value.split(',');
  });
  const rawSort = params.get('sort');
  const sort = rawSort ? { key: rawSort.replace(/^-/, ''), direction: rawSort.startsWith('-') ? 'desc' as const : 'asc' as const } : null;
  return normalizeQuery({
    search: params.get('q') ?? '', filters, sort,
    page: Number(params.get('page') ?? 1), pageSize: Number(params.get('size') ?? DEFAULT_PAGE_SIZE),
  }, schema);
}

/* ── Honest coverage ─────────────────────────────────────────────────────────────────────── */

export interface DataCoverage {
  /** Records the table holds in memory. */
  loaded: number;
  /**
   * The total the SERVER confirmed for the whole dataset, or null when it did not say.
   * A count of loaded rows is never passed here.
   */
  authoritativeTotal?: number | null;
  /** The source reported another page (a continuation token or `hasMore`). */
  hasMore?: boolean;
}

export interface PaginationSummary {
  /** True when every record in the dataset is loaded, so the counts below describe the dataset. */
  complete: boolean;
  matched: number;
  loaded: number;
  total: number | null;
  page: number;
  pages: number;
  first: number;
  last: number;
  /** "Showing 1-25 of 140" when complete; "Showing 1-25 of 140 loaded records" otherwise. */
  rangeText: string;
  /** "Page 2 of 6" when complete; "Page 2 of 6 loaded" otherwise. */
  pageText: string;
  /** Present whenever the counts do not describe the whole dataset. */
  note: string | null;
}

const count = (n: number) => n.toLocaleString('en-IN');

export function describeCoverage(coverage: DataCoverage, result: Pick<QueryResult<unknown>, 'matched' | 'page' | 'pages' | 'first' | 'last'>, filtered: boolean): PaginationSummary {
  const loaded = Math.max(0, Math.trunc(coverage.loaded));
  const total = typeof coverage.authoritativeTotal === 'number' && Number.isSafeInteger(coverage.authoritativeTotal) && coverage.authoritativeTotal >= loaded
    ? coverage.authoritativeTotal : null;
  // A total below what is loaded contradicts itself; treat it as unknown rather than trust it.
  const complete = coverage.hasMore === true ? false : total !== null ? total === loaded : coverage.hasMore === false;
  const range = result.matched === 0 ? 'No matching records' : 'Showing ' + count(result.first) + '\u2013' + count(result.last) + ' of ' + count(result.matched);
  let note: string | null = null;
  if (!complete) {
    note = total !== null
      ? 'Loaded ' + count(loaded) + ' of ' + count(total) + ' records. Counts, pages and filters cover the loaded records only.'
      : 'More records may exist than are loaded (' + count(loaded) + '). Counts, pages and filters cover the loaded records only.';
  }
  const rangeText = result.matched === 0 ? range
    : complete ? range
      : range + (filtered ? ' matching loaded records' : ' loaded records');
  return {
    complete, matched: result.matched, loaded, total,
    page: result.page, pages: result.pages, first: result.first, last: result.last,
    rangeText,
    pageText: 'Page ' + count(result.page) + ' of ' + count(result.pages) + (complete ? '' : ' loaded'),
    note,
  };
}
