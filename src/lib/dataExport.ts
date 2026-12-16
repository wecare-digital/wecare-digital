/**
 * Table export that says what it contains.
 *
 * A CSV copied out of a screen loses the screen: which rows, under which filters, how complete,
 * from where, and when. Every export built here starts with a provenance block (lines beginning
 * "# ") that records scope, search, filters, sort, row counts against loaded and authoritative
 * totals, the export time and the data source. A `manifest` with the same facts is returned so
 * the caller can write an audit record.
 *
 * Permissions are checked here, not left to the button. Without `export` permission nothing is
 * produced. A column that names a `requires` permission is omitted unless the caller holds it,
 * and the manifest lists what was withheld. Cells that a spreadsheet would execute as a formula
 * are neutralised.
 *
 * This module never reads a customer record itself; it formats rows the caller already holds
 * and is permitted to show.
 */
import { describeCoverage, activeFilters, type DataCoverage, type DataQuery, type DataSchema } from './dataQuery.ts';
import { isoTimestamp } from './formatting.ts';

/** What is exported: the rows on screen, the rows the user ticked, or every loaded row matching the criteria. */
export type ExportScope = 'page' | 'selected' | 'filtered';

export interface ExportPermissions {
  /** May export at all. */
  export: boolean;
  /** Named field permissions held, matched against ExportColumn.requires. */
  fields?: readonly string[];
  /** May export beyond the visible page (scope 'filtered'). */
  exportAll?: boolean;
}

export interface ExportColumn<T> {
  key: string;
  header: string;
  value: (row: T) => unknown;
  /** The field permission this column needs, such as 'contact.phone'. Omitted when not held. */
  requires?: string;
}

export interface ExportProvenance {
  /** Human-readable source, for example "Workspace customers (loaded in this browser)". */
  source: string;
  /** When the rows were fetched, as epoch ms or seconds or an ISO string. */
  loadedAt?: unknown;
  /** A stable identifier of the dataset or API operation, never a credential or a customer identifier. */
  dataset?: string;
}

export interface ExportRequest<T> {
  title: string;
  scope: ExportScope;
  /** Rows for the scope, already narrowed by the caller (page rows, selected rows, or all matching loaded rows). */
  rows: readonly T[];
  columns: ReadonlyArray<ExportColumn<T>>;
  query: DataQuery;
  schema: DataSchema<T>;
  coverage: DataCoverage;
  /** Loaded rows matching the criteria, before scope narrowing. */
  matched: number;
  provenance: ExportProvenance;
  permissions: ExportPermissions;
  /** Epoch ms for the export time. Injectable for tests. */
  now?: number;
}

export interface ExportManifest {
  title: string;
  scope: ExportScope;
  exportedAt: string;
  rowCount: number;
  matchedLoaded: number;
  loaded: number;
  authoritativeTotal: number | null;
  /** False when the dataset has records that are not in this file. */
  complete: boolean;
  search: string;
  filters: Array<{ label: string; value: string }>;
  sort: string | null;
  columns: string[];
  withheldColumns: string[];
  provenance: { source: string; dataset: string | null; loadedAt: string | null };
}

export type ExportResult =
  | { ok: true; filename: string; mimeType: 'text/csv;charset=utf-8'; content: string; manifest: ExportManifest }
  | { ok: false; reason: string };

const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV cell: formula-safe, quoted when it contains a delimiter, quote or newline. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  // A leading apostrophe stops spreadsheets running the cell as a formula. Plain negative numbers stay numbers.
  if (FORMULA_START.test(text) && !(typeof value === 'number' && Number.isFinite(value))) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** Provenance lines are single-line comments; collapse anything that could end the line. */
function commentValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function filenameFor(title: string, exportedAt: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'export';
  return slug + '_' + exportedAt.slice(0, 10) + '.csv';
}

export function exportDenied<T>(request: Pick<ExportRequest<T>, 'permissions' | 'scope'>): string | null {
  if (!request.permissions.export) return 'You do not have permission to export this data.';
  if (request.scope === 'filtered' && !request.permissions.exportAll) return 'You may export the visible page or your selection, not every matching record.';
  return null;
}

export function buildCsvExport<T>(request: ExportRequest<T>): ExportResult {
  const denied = exportDenied(request);
  if (denied) return { ok: false, reason: denied };
  const held = new Set(request.permissions.fields ?? []);
  const columns = request.columns.filter(column => !column.requires || held.has(column.requires));
  const withheld = request.columns.filter(column => column.requires && !held.has(column.requires)).map(column => column.header);
  if (!columns.length) return { ok: false, reason: 'No exportable columns are permitted for this view.' };
  const exportedAt = isoTimestamp(request.now ?? Date.now());
  const summary = describeCoverage(request.coverage, { matched: request.matched, page: 1, pages: 1, first: 0, last: 0 }, false);
  const filters = activeFilters(request.query, request.schema).map(f => ({ label: f.label, value: f.valueLabel }));
  const sort = request.query.sort ? request.query.sort.key + ' ' + request.query.sort.direction : null;
  const loadedAt = request.provenance.loadedAt === undefined ? null : isoTimestamp(request.provenance.loadedAt) || null;
  const manifest: ExportManifest = {
    title: request.title, scope: request.scope, exportedAt,
    rowCount: request.rows.length, matchedLoaded: request.matched, loaded: summary.loaded,
    authoritativeTotal: summary.total, complete: summary.complete && request.scope === 'filtered' && request.rows.length === request.matched,
    search: request.query.search, filters, sort,
    columns: columns.map(column => column.header), withheldColumns: withheld,
    provenance: { source: request.provenance.source, dataset: request.provenance.dataset ?? null, loadedAt },
  };
  const scopeText = request.scope === 'page' ? 'visible page only' : request.scope === 'selected' ? 'selected rows only' : 'all loaded rows matching the criteria';
  const lines = [
    '# ' + commentValue(request.title),
    '# Exported: ' + exportedAt,
    '# Scope: ' + scopeText,
    '# Rows in this file: ' + request.rows.length,
    '# Loaded rows matching criteria: ' + request.matched + ' of ' + summary.loaded + ' loaded',
    '# Dataset total (server-confirmed): ' + (summary.total !== null ? summary.total : summary.complete ? summary.loaded + ' (all loaded)' : 'not confirmed'),
    '# Completeness: ' + (manifest.complete ? 'complete' : 'INCOMPLETE. This file does not hold every record in the dataset.'),
    '# Search: ' + (commentValue(request.query.search) || 'none'),
    '# Filters: ' + (filters.length ? filters.map(f => commentValue(f.label + ' = ' + f.value)).join('; ') : 'none'),
    '# Sort: ' + (sort ?? 'none'),
    '# Source: ' + commentValue(request.provenance.source) + (request.provenance.dataset ? ' (' + commentValue(request.provenance.dataset) + ')' : ''),
    '# Data loaded: ' + (loadedAt ?? 'unknown'),
  ];
  if (withheld.length) lines.push('# Columns withheld by permission: ' + withheld.map(commentValue).join(', '));
  lines.push('');
  lines.push(columns.map(column => csvCell(column.header)).join(','));
  for (const row of request.rows) lines.push(columns.map(column => csvCell(column.value(row))).join(','));
  return { ok: true, filename: filenameFor(request.title, exportedAt), mimeType: 'text/csv;charset=utf-8', content: lines.join('\r\n') + '\r\n', manifest };
}
