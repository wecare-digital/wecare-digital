/**
 * Shared search lifecycle: per-source status and coverage, cancellation, retry of only the
 * failed source, continuation, and keyboard selection that survives late results.
 *
 * Framework-free so every search surface (workspace palette, messaging search, blog archive,
 * sidebar section finder, header menu) shares one definition of "searching", "failed",
 * "partial" and "empty". A source that failed or was refused is never reported as empty.
 */
import { resolveDataState, type DataCoverage, type DataState } from './dataState';
export type SourceStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'restricted';
export interface SourceFailure { kind: string; retryable: boolean }
export interface SourcePage<T, C = unknown> {
  rows: T[];
  coverage: DataCoverage;
  /** Opaque state that `more()` hands back to the source; null when nothing remains. */
  continuation: C | null;
}
export interface SourceContext<C> { query: string; continuation: C | null; signal: AbortSignal }
export interface SearchSource<T, C = unknown> {
  id: string;
  label: string;
  /** Maximum rows accepted from one response. Explicitly requested pages are retained. */
  maxRows?: number;
  run: (context: SourceContext<C>) => Promise<SourcePage<T, C>>;
}
export interface SourceSnapshot<T> {
  id: string;
  label: string;
  status: SourceStatus;
  rows: T[];
  coverage: DataCoverage;
  canContinue: boolean;
  loadingMore: boolean;
  failure: SourceFailure | null;
  state: DataState;
}
export interface SearchSnapshot<T> {
  query: string;
  rows: T[];
  sources: SourceSnapshot<T>[];
  searching: boolean;
  /** At least one source failed, was refused, or covers only part of its records. */
  incomplete: boolean;
  failedSourceIds: string[];
  continuableSourceIds: string[];
}
/** Errors thrown by a source run. Anything else is treated as a retryable failure. */
export class SearchSourceError extends Error {
  constructor(public kind: string, public retryable = true) { super('Search source ' + kind); }
}
export const isAbort = (error: unknown): boolean =>
  !!error && typeof error === 'object' && ((error as { name?: string }).name === 'AbortError' || (error as { kind?: string }).kind === 'cancelled');
interface Slot<T, C> {
  source: SearchSource<T, C>;
  status: SourceStatus;
  rows: T[];
  coverage: DataCoverage;
  continuation: C | null;
  loadingMore: boolean;
  failure: SourceFailure | null;
  controller: AbortController | null;
  /** Bumped for every request on this source; late results from older ones are dropped. */
  generation: number;
}
export class SearchCoordinator<T, C = unknown> {
  private slots: Slot<T, C>[];
  private query = '';
  private order: T[] = [];
  private listeners = new Set<() => void>();
  constructor(sources: SearchSource<T, C>[], private keyOf: (row: T) => string, private seed: T[] = []) {
    this.slots = sources.map(source => ({
      source, status: 'idle', rows: [], coverage: 'complete', continuation: null, loadingMore: false, failure: null, controller: null, generation: 0,
    }));
  }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private revision = 0;
  /** Changes whenever the snapshot changes; lets React subscribe without re-deriving it. */
  version(): number { return this.revision; }
  private emit() { this.revision += 1; this.listeners.forEach(listener => listener()); }
  /** Local rows shown immediately, before any source answers. */
  setSeed(rows: T[]) { this.seed = rows; this.rebuild(); this.emit(); }
  /** Begin a new query: cancels everything in flight and starts every source. */
  start(query: string) {
    this.cancel(false);
    this.query = query;
    this.order = [];
    for (const slot of this.slots) {
      slot.rows = []; slot.continuation = null; slot.coverage = 'complete'; slot.failure = null; slot.loadingMore = false;
    }
    this.rebuild();
    for (const slot of this.slots) this.execute(slot, null, false);
    this.emit();
  }
  /** Re-run only a failed source for the current query. Refused sources are not retried. */
  retry(id: string) {
    const slot = this.slots.find(item => item.source.id === id);
    if (!slot || slot.status !== 'failed' || !slot.failure?.retryable) return;
    this.execute(slot, slot.continuation, slot.continuation !== null);
    this.emit();
  }
  /** Retry every retryable failed source, leaving healthy sources untouched. */
  retryFailed() { for (const slot of this.slots) this.retry(slot.source.id); }
  /** Fetch the next page for one source (or all that can continue). */
  more(id?: string) {
    for (const slot of this.slots) {
      if (id && slot.source.id !== id) continue;
      if (slot.status !== 'ready' || slot.continuation === null || slot.loadingMore) continue;
      this.execute(slot, slot.continuation, true);
    }
    this.emit();
  }
  /** Abort all in-flight work and discard rows/cursors for the abandoned query. */
  cancel(emit = true) {
    for (const slot of this.slots) {
      slot.generation += 1;
      slot.controller?.abort();
      slot.controller = null;
      slot.loadingMore = false;
      slot.status = 'idle'; slot.rows = []; slot.continuation = null;
      slot.coverage = 'complete'; slot.failure = null;
    }
    this.query = ''; this.order = []; this.rebuild();
    if (emit) this.emit();
  }
  private execute(slot: Slot<T, C>, continuation: C | null, append: boolean) {
    slot.controller?.abort();
    const controller = new AbortController();
    const generation = ++slot.generation;
    slot.controller = controller;
    slot.failure = null;
    if (append) { slot.loadingMore = true; slot.status = 'ready'; } else slot.status = 'loading';
    const query = this.query;
    const current = () => generation === slot.generation && !controller.signal.aborted && query === this.query;
    let request: Promise<SourcePage<T, C>>;
    try { request = slot.source.run({ query, continuation, signal: controller.signal }); } catch (error) { request = Promise.reject(error); }
    request.then(page => {
      if (!current()) return;
      const cap = slot.source.maxRows ?? 50;
      if (page.rows.length > cap) throw new SearchSourceError('unavailable');
      const rows = append ? [...slot.rows, ...page.rows] : page.rows;
      slot.rows = this.unique(rows);
      slot.coverage = page.coverage;
      slot.continuation = page.continuation;
      slot.status = 'ready'; slot.loadingMore = false; slot.failure = null;
    }).catch(error => {
      if (!current()) return;
      const kind = isAbort(error) ? 'cancelled' : error instanceof SearchSourceError ? error.kind : 'unavailable';
      const restricted = kind === 'forbidden' || kind === 'unauthenticated';
      slot.failure = { kind, retryable: !restricted && (error instanceof SearchSourceError ? error.retryable : true) };
      slot.loadingMore = false;
      // Revoked access clears prior records. Other continuation failures preserve rows and cursor for retry.
      slot.status = restricted ? 'restricted' : 'failed';
      if (restricted) { slot.rows = []; slot.continuation = null; }
      if (append) slot.coverage = 'partial';
    }).finally(() => {
      if (generation === slot.generation && slot.controller === controller) slot.controller = null;
      if (current() || generation === slot.generation) { this.rebuild(); this.emit(); }
    });
  }
  private unique(rows: T[]): T[] {
    const seen = new Set<string>(); const out: T[] = [];
    for (const row of rows) { const key = this.keyOf(row); if (!seen.has(key)) { seen.add(key); out.push(row); } }
    return out;
  }
  /** Rows keep the position they were first shown at; late arrivals append. */
  private rebuild() {
    const known = new Set(this.order.map(this.keyOf));
    const incoming = [...this.seed, ...this.slots.flatMap(slot => slot.rows)];
    const next: T[] = [];
    const wanted = new Map<string, T>();
    for (const row of incoming) if (!wanted.has(this.keyOf(row))) wanted.set(this.keyOf(row), row);
    for (const row of this.order) { const key = this.keyOf(row); if (wanted.has(key)) { next.push(wanted.get(key)!); wanted.delete(key); } }
    for (const [key, row] of wanted) if (!known.has(key)) next.push(row);
    this.order = next;
  }
  snapshot(): SearchSnapshot<T> {
    const sources: SourceSnapshot<T>[] = this.slots.map(slot => ({
      id: slot.source.id, label: slot.source.label, status: slot.status, rows: slot.rows, coverage: slot.coverage,
      canContinue: slot.status === 'ready' && slot.continuation !== null, loadingMore: slot.loadingMore, failure: slot.failure,
      state: resolveDataState({
        loading: slot.status === 'loading', rowCount: slot.rows.length, coverage: slot.coverage,
        failure: slot.failure, restricted: slot.status === 'restricted',
      }),
    }));
    const searching = this.slots.some(slot => slot.status === 'loading' || slot.loadingMore);
    return {
      query: this.query, rows: this.order, sources, searching,
      incomplete: sources.some(source => source.state === 'partial' || source.state === 'unavailable' || source.state === 'access-restricted'),
      failedSourceIds: sources.filter(source => source.status === 'failed').map(source => source.id),
      continuableSourceIds: sources.filter(source => source.canContinue).map(source => source.id),
    };
  }
}
/** Index of the selected row. Selection follows the row's key, so late results cannot move it. */
export function selectionIndex(keys: readonly string[], selectedKey: string | null, fallbackIndex = 0): number {
  if (!keys.length) return -1;
  if (selectedKey !== null) { const found = keys.indexOf(selectedKey); if (found >= 0) return found; }
  return Math.max(0, Math.min(keys.length - 1, fallbackIndex));
}
/** Local, synchronous source (menu, sidebar sections): same state vocabulary, no network. */
export function localSearchState(rowCount: number, query: string): DataState {
  if (!query.trim()) return 'ready';
  return resolveDataState({ rowCount, coverage: 'complete' });
}
