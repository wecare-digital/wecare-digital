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
  invoice: ['invoiceId', 'referenceId'],
  submission: ['submissionId', 'submissionNumber', 'orderId', 'phone'],
} as const;
export type ExactField = typeof EXACT_FIELDS[StaffSearchDomain][number];
export type StaffContinuation = { cursor: string | null };
type Failure = { kind: string; status?: number | null; retryable?: boolean };
export type StaffPageResult = { ok: true; data: StaffRecordPage } | { ok: false; failure: Failure };
export type StaffPageFetcher = (domain: StaffSearchDomain, query: string,
  options: { cursor?: string; exact?: string; limit?: number; signal?: AbortSignal }) => Promise<StaffPageResult>;
const KEY_LIKE = /^[A-Za-z0-9][A-Za-z0-9_.:#-]{5,119}$/;
const PHONE_LIKE = /^\+?\d{8,15}$/;
/** Exact lookups worth trying for this query. Free text yields none and goes straight to the scan page. */
export function exactLookups(domain: StaffSearchDomain, rawQuery: string): { field: ExactField; value: string }[] {
  const query = rawQuery.trim();
  if (query.length < 2 || query.length > 120) return [];
  const out: { field: ExactField; value: string }[] = [];
  const compact = query.replace(/[\s()-]/g, '');
  if (domain === 'submission' && PHONE_LIKE.test(compact)) {
    const digits = compact.replace(/^\+/, '');
    // A bare number is a phone, not a key: at most two indexed phone lookups.
    for (const value of compact.startsWith('+') ? [compact] : [digits, '+' + digits]) out.push({ field: 'phone', value });
    return out;
  }
  if (KEY_LIKE.test(query)) for (const field of EXACT_FIELDS[domain]) if (field !== 'phone') out.push({ field, value: query });
  return out;
}
const restrictedKind = (failure: Failure) => failure.kind === 'forbidden' || failure.kind === 'unauthenticated';
/** One source page. `continuation === null` starts a query; otherwise it resumes the scan. */
export async function staffQuickSearchPage(
  fetchPage: StaffPageFetcher, domain: StaffSearchDomain, query: string,
  continuation: StaffContinuation | null, signal: AbortSignal, limit = 8,
): Promise<SourcePage<Record<string, string>, StaffContinuation>> {
  const key = domain === 'invoice' ? 'invoiceId' : 'submissionId';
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
  if (continuation) return scan(continuation.cursor);
  const lookups = exactLookups(domain, query);
  const found: Record<string, string>[] = [];
  if (lookups.length) {
    const settled = await Promise.all(lookups.map(lookup => fetchPage(domain, lookup.value, { exact: lookup.field, limit, signal })));
    if (signal.aborted) throw new SearchSourceError('cancelled', false);
    for (const result of settled) {
      if (result.ok) { found.push(...result.data.records); continue; }
      if (restrictedKind(result.failure)) throw new SearchSourceError(result.failure.kind, false);
      // Exact lookups only accelerate; the scan page below reports its own coverage and failures.
    }
  }
  const unique = [...new Map(found.map(row => [row[key], row])).values()].slice(0, limit);
  // An exact record is the answer for an identifier. Broader scanning is explicit.
  if (unique.length) return { rows: unique, coverage: 'partial', continuation: { cursor: null } };
  return scan(null);
}
