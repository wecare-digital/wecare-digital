/**
 * Staff quick search over the existing staff-record-v1 read routes.
 *
 * Exact-key lookups use the keys the backend already indexes (invoiceId, referenceId,
 * submissionId, submissionNumber, orderId, phone) and run automatically. The broader scan page
 * runs when no exact record was found, and "Search more records" continues it with the cursor
 * the server returned. Nothing here lists a collection: every request is one bounded page.
 * Server search activation is unchanged: responses must satisfy the strict staff-record-v1
 * contract, otherwise the source is unavailable (never empty).
 */
import type { StaffRecordPage, StaffSearchDomain } from './staffRecordSearchContract';
import { SearchSourceError, type SourcePage } from './searchCoordinator';
export const EXACT_FIELDS = {
  contact: ['email', 'bsuid'], // canonical phone lookup is handled by the contact route itself
  order: ['orderId', 'shortId', 'customerPhone'],
  link: ['shortCode'],
  invoice: ['invoiceId', 'referenceId'],
  submission: ['submissionId', 'submissionNumber', 'orderId', 'phone'],
} as const;
export type ExactField = typeof EXACT_FIELDS[StaffSearchDomain][number];
type ExactCursor = { field: ExactField; value: string; cursor: string };
export type StaffContinuation = { cursor: string | null; exact?: ExactCursor[]; pending?: Record<string, string>[] };
type Failure = { kind: string; status?: number | null; retryable?: boolean };
export type StaffPageResult = { ok: true; data: StaffRecordPage } | { ok: false; failure: Failure };
export type StaffPageFetcher = (domain: StaffSearchDomain, query: string,
  options: { cursor?: string; exact?: string; limit?: number; signal?: AbortSignal }) => Promise<StaffPageResult>;
const KEY_LIKE = /^[A-Za-z0-9][A-Za-z0-9_.:#-]{5,119}$/;
const BSUID_LIKE = /^[A-Za-z]{2}\.[A-Za-z0-9_-]{6,100}$/;
const PHONE_LIKE = /^\+?\d{8,15}$/;
/** Exact lookups worth trying for this query. Free text yields none and goes straight to the scan page. */
export function exactLookups(domain: StaffSearchDomain, rawQuery: string): { field: ExactField; value: string }[] {
  const query = rawQuery.trim();
  if (query.length < 2 || query.length > 120) return [];
  const out: { field: ExactField; value: string }[] = [];
  const compact = query.replace(/[\s()-]/g, '');
  if (domain === 'contact') {
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(query)) return [{ field: 'email', value: query.toLowerCase() }];
    // Business-scoped user ids are case-sensitive, so the value is sent as typed.
    return BSUID_LIKE.test(query) ? [{ field: 'bsuid', value: query }] : [];
  }
  if (domain === 'link') return /^[A-Za-z0-9_-]{2,64}$/.test(query) ? [{ field: 'shortCode', value: query }] : [];
  if ((domain === 'submission' || domain === 'order') && PHONE_LIKE.test(compact)) {
    const digits = compact.replace(/^\+/, '');
    // A bare number is a phone, not a key: at most two indexed phone lookups.
    for (const value of compact.startsWith('+') ? [compact] : [digits, '+' + digits]) out.push({ field: domain === 'order' ? 'customerPhone' : 'phone', value });
    return out;
  }
  if (KEY_LIKE.test(query)) for (const field of EXACT_FIELDS[domain]) if (field !== 'phone' && field !== 'customerPhone') out.push({ field, value: query });
  return out;
}
const restrictedKind = (failure: Failure) => failure.kind === 'forbidden' || failure.kind === 'unauthenticated';
/** One bounded source page. Exact spill and indexed cursors are exhausted before broader scanning. */
export async function staffQuickSearchPage(
  fetchPage: StaffPageFetcher, domain: StaffSearchDomain, query: string,
  continuation: StaffContinuation | null, signal: AbortSignal, limit = 8,
): Promise<SourcePage<Record<string, string>, StaffContinuation>> {
  const key = domain === 'invoice' ? 'invoiceId' : domain === 'contact' ? 'id' : domain === 'order' ? 'orderId' : domain === 'link' ? 'shortCode' : 'submissionId';
  const scan = async (cursor: string | null) => {
    const result = await fetchPage(domain, query, { limit, signal, ...(cursor ? { cursor } : {}) });
    if (!result.ok) throw new SearchSourceError(result.failure.kind, result.failure.retryable !== false);
    const page = result.data;
    return {
      rows: page.records,
      coverage: page.coverage,
      continuation: page.nextCursor ? { cursor: page.nextCursor } : null,
    };
  };
  const exactPage = (rows: Record<string, string>[], exact: ExactCursor[]) => {
    const unique = [...new Map(rows.map(row => [row[key], row])).values()];
    const pending = unique.slice(limit);
    return {
      rows: unique.slice(0, limit),
      coverage: 'partial' as const,
      continuation: { cursor: null, ...(exact.length ? { exact } : {}), ...(pending.length ? { pending } : {}) },
    };
  };
  if (continuation) {
    if (continuation.pending?.length) return exactPage(continuation.pending, continuation.exact ?? []);
    const [next, ...remaining] = continuation.exact ?? [];
    if (!next) return scan(continuation.cursor);
    const result = await fetchPage(domain, next.value, { exact: next.field, cursor: next.cursor, limit, signal });
    if (signal.aborted) throw new SearchSourceError('cancelled', false);
    if (!result.ok) throw new SearchSourceError(result.failure.kind, !restrictedKind(result.failure) && result.failure.retryable !== false);
    const page = result.data;
    if (page.nextCursor === next.cursor) throw new SearchSourceError('unavailable', false);
    return exactPage(page.records, [...(page.nextCursor ? [{ ...next, cursor: page.nextCursor }] : []), ...remaining]);
  }
  const lookups = exactLookups(domain, query);
  const found: Record<string, string>[] = [];
  const exact: ExactCursor[] = [];
  if (lookups.length) {
    const settled = await Promise.all(lookups.map(lookup => fetchPage(domain, lookup.value, { exact: lookup.field, limit, signal })));
    if (signal.aborted) throw new SearchSourceError('cancelled', false);
    for (const [index, result] of settled.entries()) {
      if (result.ok) {
        found.push(...result.data.records);
        if (result.data.nextCursor) exact.push({ ...lookups[index], cursor: result.data.nextCursor });
        continue;
      }
      if (domain === 'contact' && result.failure.status !== 400) throw new SearchSourceError(result.failure.kind, !restrictedKind(result.failure) && result.failure.retryable !== false);
      if (restrictedKind(result.failure)) throw new SearchSourceError(result.failure.kind, false);
      // Exact lookups only accelerate; the scan reports its own coverage and failures.
    }
    // A successful email lookup, including a miss, leaves broader matching behind Search more.
    if (domain === 'contact' && settled.every(result => result.ok)) return exactPage(found, exact);
  }
  if (found.length || exact.length) return exactPage(found, exact);
  return scan(null);
}
