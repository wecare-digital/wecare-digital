/**
 * Canonical record identity and deep links.
 *
 * Every searchable record type has one key and one destination, declared here once. Search
 * surfaces ask this registry instead of building paths inline, so a record found through
 * quick search, the messaging page or a sidebar opens the same place.
 *
 * Audience is part of the identity. A staff path cannot be resolved for a public or customer
 * audience (and vice versa); the resolver returns null instead of guessing a nearby route.
 */
export type RecordAudience = 'public' | 'customer' | 'staff';
export type RecordType = 'contact' | 'message' | 'order' | 'invoice' | 'service' | 'link' | 'page' | 'post';
export interface RecordRef { type: RecordType; id: string }
interface Entry {
  audience: RecordAudience;
  /** Path for a record. `hint` is the human reference the destination page filters by. */
  path: (id: string, hint?: string) => string;
}
const enc = encodeURIComponent;

/** Flow responses are a WhatsApp tool inside Communications, not a top-level section. */
export function wsFlightSubmissionPath(id: string): string {
  return '/ws/operations/communications?view=manage&section=whatsapp&tool=flow-responses&flow=F009&submission=' + enc(id);
}
/** Canonical WS Orders deep link for WS-owned callers. The global staff registry
 * stays on legacy destinations until each record type passes migration parity. */
export function wsOrderRecordPath(reference: string | null | undefined): string | null {
  if (typeof reference !== 'string' || !reference.trim()) return null;
  return `/ws/commerce?view=orders&search=${enc(reference)}`;
}
const REGISTRY: Record<RecordType, Entry> = {
  contact: { audience: 'staff', path: id => `/ws/customers?contact=${enc(id)}` },
  message: { audience: 'staff', path: id => `/ws/inbox?contactId=${enc(id)}` },
  order: { audience: 'staff', path: (id, hint) => `/ws/commerce?view=orders&search=${enc(hint || id)}` },
  invoice: { audience: 'staff', path: (id, hint) => `/ws/operations/payments?view=ledger&ledger=invoices&search=${enc(hint || id)}` },
  service: { audience: 'staff', path: (id, hint) => `/ws/operations/service?view=requests&search=${enc(hint || id)}` },
  link: { audience: 'staff', path: () => '/ws/operations/communications?view=manage&section=links' },
  page: { audience: 'staff', path: id => id },
  post: { audience: 'public', path: id => `/post/${enc(id)}/` },
};
export const recordAudience = (type: RecordType): RecordAudience => REGISTRY[type].audience;
/** Stable identity used for de-duplication and keyboard selection. Local and remote contact ids collapse. */
export function recordKey(type: string, id: string): string {
  return type + ':' + (type === 'contact' ? id.replace(/^contact-(?:local-)?/, '') : id);
}
/** Strip the display prefix a search row carries (for example `invoice-INV1` -> `INV1`). */
export function rawRecordId(type: string, rowId: string): string {
  const prefix = type === 'service' ? 'service-' : type + '-';
  return rowId.startsWith(prefix) ? rowId.slice(prefix.length) : rowId;
}
/** Deep link for a record, or null when the audience may not be sent there. */
export function recordPath(type: RecordType, id: string, audience: RecordAudience, hint?: string): string | null {
  const entry = REGISTRY[type];
  if (!entry || entry.audience !== audience || typeof id !== 'string' || !id) return null;
  const path = entry.path(id, hint);
  return path.startsWith('/') && !path.startsWith('//') ? path : null;
}
